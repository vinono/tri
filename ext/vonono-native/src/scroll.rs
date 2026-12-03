//! Native scrolling screenshot (bidirectional vertical overlap stitching) engine for Vonono.

use base64::Engine as _;
use image::codecs::png::{CompressionType, FilterType as PngFilterType, PngEncoder};
use image::{ColorType, ImageEncoder, RgbaImage};
use serde::Serialize;
use std::collections::HashMap;
use std::path::PathBuf;
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

const MAX_STITCHED_HEIGHT: u32 = 32_000;

struct ScrollSession {
    x: i32,
    y: i32,
    width: i32,
    height: i32,
    stitched: RgbaImage,
    prev_frame: RgbaImage,
    /// Current viewport top offset inside `stitched` (tracks back-and-forth scrolling without duplicates).
    viewport_y: i32,
    sticky_top: u32,
    sticky_bottom: u32,
    frame_count: u32,
}

static SCROLL_SESSIONS: OnceLock<Mutex<HashMap<String, ScrollSession>>> = OnceLock::new();
static SCROLL_STEP_BUSY: OnceLock<Arc<AtomicBool>> = OnceLock::new();
static SCROLL_PENDING_RESULT: OnceLock<Mutex<Option<ScrollStepResult>>> = OnceLock::new();

fn sessions() -> &'static Mutex<HashMap<String, ScrollSession>> {
    SCROLL_SESSIONS.get_or_init(|| Mutex::new(HashMap::new()))
}

fn step_busy_flag() -> &'static Arc<AtomicBool> {
    SCROLL_STEP_BUSY.get_or_init(|| Arc::new(AtomicBool::new(false)))
}

fn pending_step_slot() -> &'static Mutex<Option<ScrollStepResult>> {
    SCROLL_PENDING_RESULT.get_or_init(|| Mutex::new(None))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ScrollMatch {
    /// Positive = scrolled downward (new content at bottom); negative = scrolled upward (new content at top).
    pub signed_dy: i32,
    pub sticky_top: u32,
    pub sticky_bottom: u32,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScrollStepResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub session_id: Option<String>,
    pub appended: bool,
    /// `"down"` | `"up"` | `"none"`
    pub direction: String,
    pub total_width: u32,
    pub total_height: u32,
    pub frame_count: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub preview_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScrollFinishResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub saved_path: Option<String>,
    pub pixel_width: u32,
    pub pixel_height: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

fn unix_millis() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

#[cfg(target_os = "macos")]
fn capture_macos_region_cg(x: i32, y: i32, width: i32, height: i32) -> Option<RgbaImage> {
    use core_graphics::display::{CGDisplay, CGPoint, CGRect, CGSize};

    let rect = CGRect::new(
        &CGPoint::new(x as f64, y as f64),
        &CGSize::new(width as f64, height as f64),
    );
    let cg = CGDisplay::main().image_for_rect(rect)?;
    let w = cg.width();
    let h = cg.height();
    let bpp = cg.bits_per_pixel();
    let bpr = cg.bytes_per_row();
    if w == 0 || h == 0 || bpp != 32 || bpr < w * 4 {
        return None;
    }
    let data = cg.data();
    let src = data.bytes();
    if src.len() < bpr * h {
        return None;
    }
    let mut rgba = vec![0u8; w * h * 4];
    for row in 0..h {
        let row_src = &src[row * bpr..row * bpr + w * 4];
        let row_dst = &mut rgba[row * w * 4..(row + 1) * w * 4];
        for col in 0..w {
            let i = col * 4;
            row_dst[i] = row_src[i + 2];
            row_dst[i + 1] = row_src[i + 1];
            row_dst[i + 2] = row_src[i];
            row_dst[i + 3] = 255;
        }
    }
    RgbaImage::from_raw(w as u32, h as u32, rgba)
}

fn capture_region_image(x: i32, y: i32, width: i32, height: i32) -> Result<RgbaImage, String> {
    #[cfg(target_os = "macos")]
    {
        if let Some(img) = capture_macos_region_cg(x, y, width, height) {
            return Ok(img);
        }
        let ts = unix_millis();
        let tmp =
            std::env::temp_dir().join(format!("vonono-scroll-{ts}-{}.png", std::process::id()));
        let rect_arg = format!("{x},{y},{width},{height}");
        let status = Command::new("/usr/sbin/screencapture")
            .args(["-x", "-t", "png", "-R"])
            .arg(&rect_arg)
            .arg(&tmp)
            .status()
            .map_err(|e| format!("调用区域抓屏失败: {e}"))?;
        if !status.success() || !tmp.exists() {
            let _ = std::fs::remove_file(&tmp);
            return Err("区域抓屏失败，请检查屏幕录制权限".to_owned());
        }
        let img = image::open(&tmp)
            .map(|d| d.to_rgba8())
            .map_err(|e| format!("解码长截图帧失败: {e}"));
        let _ = std::fs::remove_file(&tmp);
        img
    }
    #[cfg(not(target_os = "macos"))]
    {
        let monitors = xcap::Monitor::all().map_err(|e| format!("获取显示器失败: {e}"))?;
        let mon = xcap::Monitor::from_point(x + width / 2, y + height / 2)
            .ok()
            .or_else(|| monitors.into_iter().find(|m| m.is_primary().unwrap_or(false)))
            .ok_or_else(|| "未找到可用显示器".to_owned())?;
        let mx = mon.x().unwrap_or(0);
        let my = mon.y().unwrap_or(0);
        let scale = mon.scale_factor().unwrap_or(1.0) as f64;
        let lx = (((x - mx) as f64) * scale).round().max(0.0) as u32;
        let ly = (((y - my) as f64) * scale).round().max(0.0) as u32;
        let lw = ((width as f64) * scale).round().max(1.0) as u32;
        let lh = ((height as f64) * scale).round().max(1.0) as u32;
        let cap = mon
            .capture_region(lx, ly, lw, lh)
            .map_err(|e| format!("区域抓屏失败: {e}"))?;
        let cw = cap.width();
        let ch = cap.height();
        RgbaImage::from_raw(cw, ch, cap.into_raw())
            .ok_or_else(|| "转换区域截图缓冲失败".to_owned())
    }
}

/// Fast constant-time preview encoder: crops only the latest stitched viewport window
/// (bottom for downward scroll, top for upward scroll) and encodes with fast PNG so
/// even 15,000px+ long screenshots never lag the live preview.
fn encode_preview_data_url(img: &RgbaImage, direction: &str) -> Option<String> {
    let w = img.width().max(1);
    let h = img.height().max(1);
    let max_src_h = ((w as f64) * 3.0).round().max(480.0) as u32;
    let slice_y = if h > max_src_h {
        if direction == "up" {
            0
        } else {
            h - max_src_h
        }
    } else {
        0
    };
    let slice_h = h.min(max_src_h);
    let cropped = image::imageops::crop_imm(img, 0, slice_y, w, slice_h).to_image();

    let max_w = 216.0_f64;
    let max_h = 640.0_f64;
    let scale = (max_w / w as f64).min(max_h / slice_h as f64).min(1.0);
    let tw = ((w as f64 * scale).round() as u32).max(1);
    let th = ((slice_h as f64 * scale).round() as u32).max(1);
    let thumb = image::imageops::resize(&cropped, tw, th, image::imageops::FilterType::Nearest);

    let mut buf = Vec::with_capacity((tw * th * 2) as usize);
    let enc = PngEncoder::new_with_quality(&mut buf, CompressionType::Fast, PngFilterType::NoFilter);
    enc.write_image(thumb.as_raw(), tw, th, ColorType::Rgba8.into())
        .ok()?;
    let encoded = base64::engine::general_purpose::STANDARD.encode(&buf);
    Some(format!("data:image/png;base64,{encoded}"))
}

fn sample_columns(width: u32) -> Vec<u32> {
    let x_start = ((width as f64) * 0.04).round() as u32;
    let x_end = ((width as f64) * 0.88).round() as u32;
    if x_end <= x_start + 4 {
        return (0..width).step_by(2).collect();
    }
    let span = x_end - x_start;
    let step = (span / 48).max(1);
    (x_start..x_end).step_by(step as usize).collect()
}

fn row_mad(a: &RgbaImage, ay: u32, b: &RgbaImage, by: u32, cols: &[u32]) -> f64 {
    if cols.is_empty() {
        return 255.0;
    }
    let mut sum = 0u64;
    for &x in cols {
        let pa = a.get_pixel(x, ay).0;
        let pb = b.get_pixel(x, by).0;
        sum += (pa[0] as i32 - pb[0] as i32).unsigned_abs() as u64
            + (pa[1] as i32 - pb[1] as i32).unsigned_abs() as u64
            + (pa[2] as i32 - pb[2] as i32).unsigned_abs() as u64;
    }
    sum as f64 / (cols.len() as f64 * 3.0)
}

fn strip_texture_variance(img: &RgbaImage, y0: u32, strip_h: u32, cols: &[u32]) -> f64 {
    if strip_h < 4 || cols.is_empty() {
        return 0.0;
    }
    let row_step = (strip_h / 12).max(1);
    let mut total_diff = 0u64;
    let mut count = 0u64;
    let mut y = y0;
    while y + row_step < y0 + strip_h {
        for &x in cols {
            let p1 = img.get_pixel(x, y).0;
            let p2 = img.get_pixel(x, y + row_step).0;
            total_diff += (p1[0] as i32 - p2[0] as i32).unsigned_abs() as u64
                + (p1[1] as i32 - p2[1] as i32).unsigned_abs() as u64
                + (p1[2] as i32 - p2[2] as i32).unsigned_abs() as u64;
            count += 3;
        }
        y += row_step;
    }
    if count == 0 {
        0.0
    } else {
        total_diff as f64 / count as f64
    }
}

fn search_downward(
    prev: &RgbaImage,
    next: &RgbaImage,
    scroll_top: u32,
    scroll_bottom: u32,
    cols: &[u32],
) -> Option<(u32, f64)> {
    let active_h = scroll_bottom.saturating_sub(scroll_top);
    let strip_h = (active_h / 4).clamp(24, 96);
    let mut anchor_y = scroll_bottom.saturating_sub(strip_h);
    let min_anchor_y = scroll_top + (active_h / 3);
    while anchor_y > min_anchor_y && strip_texture_variance(prev, anchor_y, strip_h, cols) < 2.5 {
        anchor_y = anchor_y.saturating_sub(strip_h / 2);
    }

    let min_dy = (active_h / 40).max(6);
    let max_dy = anchor_y.saturating_sub(scroll_top);
    if max_dy <= min_dy {
        return None;
    }

    let eval_dy = |dy: u32, row_step: u32| -> f64 {
        let mut total = 0.0;
        let mut cnt = 0u32;
        let mut r = 0u32;
        while r < strip_h {
            total += row_mad(prev, anchor_y + r, next, anchor_y - dy + r, cols);
            cnt += 1;
            r += row_step;
        }
        if cnt == 0 { 255.0 } else { total / cnt as f64 }
    };

    let coarse_row_step = (strip_h / 12).max(2);
    let mut best_coarse_dy = min_dy;
    let mut best_coarse_err = f64::MAX;
    let mut dy = min_dy;
    while dy <= max_dy {
        let err = eval_dy(dy, coarse_row_step);
        if err < best_coarse_err {
            best_coarse_err = err;
            best_coarse_dy = dy;
        }
        dy += 4;
    }

    let fine_lo = best_coarse_dy.saturating_sub(6).max(min_dy);
    let fine_hi = (best_coarse_dy + 6).min(max_dy);
    let fine_row_step = (strip_h / 24).max(1);
    let mut best_dy = best_coarse_dy;
    let mut best_err = f64::MAX;
    for cand in fine_lo..=fine_hi {
        let err = eval_dy(cand, fine_row_step);
        if err < best_err {
            best_err = err;
            best_dy = cand;
        }
    }

    if best_err > 14.0 {
        return None;
    }

    // Wider overlap verification
    let verify_h = (active_h.saturating_sub(best_dy)).min(strip_h * 2);
    if verify_h > strip_h && scroll_bottom >= verify_h + best_dy {
        let vy_prev = scroll_bottom - verify_h;
        let vy_next = vy_prev - best_dy;
        if vy_next >= scroll_top {
            let vstep = (verify_h / 20).max(1);
            let mut vsum = 0.0;
            let mut vcnt = 0u32;
            let mut r = 0u32;
            while r < verify_h {
                vsum += row_mad(prev, vy_prev + r, next, vy_next + r, cols);
                vcnt += 1;
                r += vstep;
            }
            if vcnt > 0 && (vsum / vcnt as f64) > 18.0 {
                return None;
            }
        }
    }

    Some((best_dy, best_err))
}

fn search_upward(
    prev: &RgbaImage,
    next: &RgbaImage,
    scroll_top: u32,
    scroll_bottom: u32,
    cols: &[u32],
) -> Option<(u32, f64)> {
    let active_h = scroll_bottom.saturating_sub(scroll_top);
    let strip_h = (active_h / 4).clamp(24, 96);
    let mut anchor_y = scroll_top;
    let max_anchor_y = scroll_bottom.saturating_sub(strip_h + active_h / 3);
    while anchor_y < max_anchor_y && strip_texture_variance(prev, anchor_y, strip_h, cols) < 2.5 {
        anchor_y = (anchor_y + strip_h / 2).min(max_anchor_y);
    }

    let min_dy = (active_h / 40).max(6);
    let max_dy = scroll_bottom.saturating_sub(anchor_y + strip_h);
    if max_dy <= min_dy {
        return None;
    }

    let eval_dy = |dy: u32, row_step: u32| -> f64 {
        let mut total = 0.0;
        let mut cnt = 0u32;
        let mut r = 0u32;
        while r < strip_h {
            total += row_mad(prev, anchor_y + r, next, anchor_y + dy + r, cols);
            cnt += 1;
            r += row_step;
        }
        if cnt == 0 { 255.0 } else { total / cnt as f64 }
    };

    let coarse_row_step = (strip_h / 12).max(2);
    let mut best_coarse_dy = min_dy;
    let mut best_coarse_err = f64::MAX;
    let mut dy = min_dy;
    while dy <= max_dy {
        let err = eval_dy(dy, coarse_row_step);
        if err < best_coarse_err {
            best_coarse_err = err;
            best_coarse_dy = dy;
        }
        dy += 4;
    }

    let fine_lo = best_coarse_dy.saturating_sub(6).max(min_dy);
    let fine_hi = (best_coarse_dy + 6).min(max_dy);
    let fine_row_step = (strip_h / 24).max(1);
    let mut best_dy = best_coarse_dy;
    let mut best_err = f64::MAX;
    for cand in fine_lo..=fine_hi {
        let err = eval_dy(cand, fine_row_step);
        if err < best_err {
            best_err = err;
            best_dy = cand;
        }
    }

    if best_err > 14.0 {
        return None;
    }

    // Wider overlap verification
    let verify_h = (active_h.saturating_sub(best_dy)).min(strip_h * 2);
    if verify_h > strip_h && scroll_top + verify_h + best_dy <= scroll_bottom {
        let vy_prev = scroll_top;
        let vy_next = scroll_top + best_dy;
        let vstep = (verify_h / 20).max(1);
        let mut vsum = 0.0;
        let mut vcnt = 0u32;
        let mut r = 0u32;
        while r < verify_h {
            vsum += row_mad(prev, vy_prev + r, next, vy_next + r, cols);
            vcnt += 1;
            r += vstep;
        }
        if vcnt > 0 && (vsum / vcnt as f64) > 18.0 {
            return None;
        }
    }

    Some((best_dy, best_err))
}

/// Detects either downward (`signed_dy > 0`) or upward (`signed_dy < 0`) scroll
/// between `prev` and `next`, ignoring static sticky headers/footers and right-side scrollbars.
pub fn find_bidirectional_scroll_delta(prev: &RgbaImage, next: &RgbaImage) -> Option<ScrollMatch> {
    let w = prev.width();
    let h = prev.height();
    if w != next.width() || h != next.height() || h < 48 || w < 24 {
        return None;
    }

    let cols = sample_columns(w);

    // 1. Skip static/unchanged frames quickly
    let mid_start = h / 5;
    let mid_end = (h * 4) / 5;
    let mid_step = ((mid_end - mid_start) / 16).max(1);
    let mut mid_mad = 0.0;
    let mut mid_rows = 0u32;
    let mut y = mid_start;
    while y < mid_end {
        mid_mad += row_mad(prev, y, next, y, &cols);
        mid_rows += 1;
        y += mid_step;
    }
    if mid_rows > 0 && (mid_mad / mid_rows as f64) < 2.2 {
        return None;
    }

    // 2. Detect sticky top header & sticky bottom footer
    let max_sticky_top = (h * 22) / 100;
    let mut sticky_top = 0u32;
    while sticky_top < max_sticky_top && row_mad(prev, sticky_top, next, sticky_top, &cols) < 2.0 {
        sticky_top += 1;
    }

    let max_sticky_bottom = (h * 16) / 100;
    let mut sticky_bottom = 0u32;
    while sticky_bottom < max_sticky_bottom
        && row_mad(
            prev,
            h - 1 - sticky_bottom,
            next,
            h - 1 - sticky_bottom,
            &cols,
        ) < 2.0
    {
        sticky_bottom += 1;
    }

    let scroll_top = sticky_top;
    let scroll_bottom = h.saturating_sub(sticky_bottom);
    if scroll_bottom <= scroll_top + 48 {
        return None;
    }

    let down = search_downward(prev, next, scroll_top, scroll_bottom, &cols);
    let up = search_upward(prev, next, scroll_top, scroll_bottom, &cols);

    match (down, up) {
        (Some((dy_d, err_d)), Some((dy_u, err_u))) => {
            if err_d <= err_u {
                Some(ScrollMatch {
                    signed_dy: dy_d as i32,
                    sticky_top,
                    sticky_bottom,
                })
            } else {
                Some(ScrollMatch {
                    signed_dy: -(dy_u as i32),
                    sticky_top,
                    sticky_bottom,
                })
            }
        }
        (Some((dy_d, _)), None) => Some(ScrollMatch {
            signed_dy: dy_d as i32,
            sticky_top,
            sticky_bottom,
        }),
        (None, Some((dy_u, _))) => Some(ScrollMatch {
            signed_dy: -(dy_u as i32),
            sticky_top,
            sticky_bottom,
        }),
        (None, None) => None,
    }
}

/// Appends `append_dy` newly revealed bottom rows of `next` onto the bottom of `stitched`.
pub fn append_bottom_rows(
    stitched: &RgbaImage,
    prev_sticky_bottom: u32,
    next: &RgbaImage,
    append_dy: u32,
    next_sticky_bottom: u32,
) -> Option<RgbaImage> {
    let w = stitched.width();
    let h_next = next.height();
    if w != next.width() || append_dy == 0 || append_dy >= h_next {
        return None;
    }

    let keep_body_h = stitched.height().saturating_sub(prev_sticky_bottom);
    let scroll_bottom = h_next.saturating_sub(next_sticky_bottom);
    if scroll_bottom < append_dy {
        return None;
    }
    let src_new_start = scroll_bottom - append_dy;
    let new_total_h = keep_body_h + append_dy + next_sticky_bottom;
    if new_total_h > MAX_STITCHED_HEIGHT {
        return None;
    }

    let mut out = RgbaImage::new(w, new_total_h);
    for y in 0..keep_body_h {
        for x in 0..w {
            out.put_pixel(x, y, *stitched.get_pixel(x, y));
        }
    }
    for r in 0..append_dy {
        let src_y = src_new_start + r;
        let dst_y = keep_body_h + r;
        for x in 0..w {
            out.put_pixel(x, dst_y, *next.get_pixel(x, src_y));
        }
    }
    for r in 0..next_sticky_bottom {
        let src_y = scroll_bottom + r;
        let dst_y = keep_body_h + append_dy + r;
        for x in 0..w {
            out.put_pixel(x, dst_y, *next.get_pixel(x, src_y));
        }
    }
    Some(out)
}

/// Prepends `prepend_dy` newly revealed top rows of `next` onto the top of `stitched`
/// (preserving any sticky top header cleanly at the very top).
pub fn prepend_top_rows(
    stitched: &RgbaImage,
    prev_sticky_top: u32,
    next: &RgbaImage,
    prepend_dy: u32,
    next_sticky_top: u32,
) -> Option<RgbaImage> {
    let w = stitched.width();
    let h_next = next.height();
    if w != next.width() || prepend_dy == 0 || next_sticky_top + prepend_dy > h_next {
        return None;
    }

    let tail_start = prev_sticky_top.min(stitched.height());
    let tail_h = stitched.height().saturating_sub(tail_start);
    let new_total_h = next_sticky_top + prepend_dy + tail_h;
    if new_total_h > MAX_STITCHED_HEIGHT {
        return None;
    }

    let mut out = RgbaImage::new(w, new_total_h);
    // 1. Sticky top header from latest frame
    for r in 0..next_sticky_top {
        for x in 0..w {
            out.put_pixel(x, r, *next.get_pixel(x, r));
        }
    }
    // 2. Newly revealed top rows right below sticky top header
    for r in 0..prepend_dy {
        let src_y = next_sticky_top + r;
        let dst_y = next_sticky_top + r;
        for x in 0..w {
            out.put_pixel(x, dst_y, *next.get_pixel(x, src_y));
        }
    }
    // 3. Existing stitched body below previous sticky top header
    for r in 0..tail_h {
        let src_y = tail_start + r;
        let dst_y = next_sticky_top + prepend_dy + r;
        for x in 0..w {
            out.put_pixel(x, dst_y, *stitched.get_pixel(x, src_y));
        }
    }
    Some(out)
}

/// Applies one newly captured frame to an existing scroll state with bidirectional
/// stitching + viewport-offset anti-duplication. Returns `Some("down" | "up")` if pixels grew.
fn apply_next_frame(s: &mut ScrollSession, next_frame: RgbaImage) -> Option<&'static str> {
    let m = find_bidirectional_scroll_delta(&s.prev_frame, &next_frame)?;
    let frame_h = next_frame.height() as i32;
    let new_viewport_y = s.viewport_y + m.signed_dy;
    let bottom_limit = (s.stitched.height() as i32) - frame_h;
    // On the very first stitch, stitched == prev_frame, so its sticky bands match m's detected bands
    let prev_sticky_top = if s.frame_count == 1 { m.sticky_top } else { s.sticky_top };
    let prev_sticky_bottom = if s.frame_count == 1 {
        m.sticky_bottom
    } else {
        s.sticky_bottom
    };

    if m.signed_dy > 0 {
        if new_viewport_y > bottom_limit {
            let append_dy = (new_viewport_y - bottom_limit) as u32;
            if let Some(next_stitched) = append_bottom_rows(
                &s.stitched,
                prev_sticky_bottom,
                &next_frame,
                append_dy,
                m.sticky_bottom,
            ) {
                s.stitched = next_stitched;
                s.prev_frame = next_frame;
                s.viewport_y = (s.stitched.height() as i32) - frame_h;
                s.sticky_top = m.sticky_top;
                s.sticky_bottom = m.sticky_bottom;
                s.frame_count += 1;
                return Some("down");
            }
        } else {
            // Moving back down inside already-stitched territory: track viewport without duplicating
            s.viewport_y = new_viewport_y;
            s.prev_frame = next_frame;
        }
    } else if m.signed_dy < 0 {
        if new_viewport_y < 0 {
            let prepend_dy = (-new_viewport_y) as u32;
            if let Some(next_stitched) = prepend_top_rows(
                &s.stitched,
                prev_sticky_top,
                &next_frame,
                prepend_dy,
                m.sticky_top,
            ) {
                s.stitched = next_stitched;
                s.prev_frame = next_frame;
                s.viewport_y = 0;
                s.sticky_top = m.sticky_top;
                s.sticky_bottom = m.sticky_bottom;
                s.frame_count += 1;
                return Some("up");
            }
        } else {
            // Moving slightly back up inside already-stitched territory: track viewport without duplicating
            s.viewport_y = new_viewport_y;
            s.prev_frame = next_frame;
        }
    }
    None
}

pub fn start_scroll_capture(x: f64, y: f64, width: f64, height: f64) -> ScrollStepResult {
    let rx = x.round() as i32;
    let ry = y.round() as i32;
    let rw = (width.round() as i32).max(20);
    let rh = (height.round() as i32).max(48);

    match capture_region_image(rx, ry, rw, rh) {
        Ok(first) => {
            let total_width = first.width();
            let total_height = first.height();
            let preview_url = encode_preview_data_url(&first, "down");
            let session_id = format!("scroll-{}", unix_millis());
            let session = ScrollSession {
                x: rx,
                y: ry,
                width: rw,
                height: rh,
                prev_frame: first.clone(),
                stitched: first,
                viewport_y: 0,
                sticky_top: 0,
                sticky_bottom: 0,
                frame_count: 1,
            };
            if let Ok(mut map) = sessions().lock() {
                map.clear();
                map.insert(session_id.clone(), session);
            }
            ScrollStepResult {
                ok: true,
                session_id: Some(session_id),
                appended: true,
                direction: "none".to_owned(),
                total_width,
                total_height,
                frame_count: 1,
                preview_url,
                error: None,
            }
        }
        Err(err) => ScrollStepResult {
            ok: false,
            session_id: None,
            appended: false,
            direction: "none".to_owned(),
            total_width: 0,
            total_height: 0,
            frame_count: 0,
            preview_url: None,
            error: Some(err),
        },
    }
}

pub fn step_scroll_capture(session_id: &str) -> ScrollStepResult {
    let coords = {
        let Ok(map) = sessions().lock() else {
            return ScrollStepResult {
                ok: false,
                session_id: Some(session_id.to_owned()),
                appended: false,
                direction: "none".to_owned(),
                total_width: 0,
                total_height: 0,
                frame_count: 0,
                preview_url: None,
                error: Some("长截图状态锁异常".to_owned()),
            };
        };
        let Some(s) = map.get(session_id) else {
            return ScrollStepResult {
                ok: false,
                session_id: Some(session_id.to_owned()),
                appended: false,
                direction: "none".to_owned(),
                total_width: 0,
                total_height: 0,
                frame_count: 0,
                preview_url: None,
                error: Some("长截图会话已结束".to_owned()),
            };
        };
        (s.x, s.y, s.width, s.height)
    };

    let next_frame = match capture_region_image(coords.0, coords.1, coords.2, coords.3) {
        Ok(img) => img,
        Err(err) => {
            return ScrollStepResult {
                ok: false,
                session_id: Some(session_id.to_owned()),
                appended: false,
                direction: "none".to_owned(),
                total_width: 0,
                total_height: 0,
                frame_count: 0,
                preview_url: None,
                error: Some(err),
            };
        }
    };

    let Ok(mut map) = sessions().lock() else {
        return ScrollStepResult {
            ok: false,
            session_id: Some(session_id.to_owned()),
            appended: false,
            direction: "none".to_owned(),
            total_width: 0,
            total_height: 0,
            frame_count: 0,
            preview_url: None,
            error: Some("长截图状态锁异常".to_owned()),
        };
    };
    let Some(s) = map.get_mut(session_id) else {
        return ScrollStepResult {
            ok: false,
            session_id: Some(session_id.to_owned()),
            appended: false,
            direction: "none".to_owned(),
            total_width: 0,
            total_height: 0,
            frame_count: 0,
            preview_url: None,
            error: Some("长截图会话已结束".to_owned()),
        };
    };

    let grew_dir = apply_next_frame(s, next_frame);
    let appended = grew_dir.is_some();
    let dir_str = grew_dir.unwrap_or("none");
    let preview_url = if appended {
        encode_preview_data_url(&s.stitched, dir_str)
    } else {
        None
    };

    ScrollStepResult {
        ok: true,
        session_id: Some(session_id.to_owned()),
        appended,
        direction: dir_str.to_owned(),
        total_width: s.stitched.width(),
        total_height: s.stitched.height(),
        frame_count: s.frame_count,
        preview_url,
        error: None,
    }
}

/// Schedules one scroll capture + stitch step on a background thread (non-blocking).
pub fn trigger_scroll_step_async(session_id: &str) -> bool {
    let busy = step_busy_flag();
    if busy.swap(true, Ordering::AcqRel) {
        return false;
    }
    let sid = session_id.to_owned();
    let busy_clone = Arc::clone(busy);
    std::thread::spawn(move || {
        let res = step_scroll_capture(&sid);
        if let Ok(mut slot) = pending_step_slot().lock() {
            *slot = Some(res);
        }
        busy_clone.store(false, Ordering::Release);
    });
    true
}

/// Drains the latest completed background scroll capture step result if available.
pub fn poll_scroll_step(session_id: &str) -> Option<ScrollStepResult> {
    let Ok(mut slot) = pending_step_slot().lock() else {
        return None;
    };
    let matches = slot
        .as_ref()
        .and_then(|r| r.session_id.as_deref())
        .is_some_and(|s| s == session_id);
    if matches {
        slot.take()
    } else {
        None
    }
}

pub fn finish_scroll_capture(session_id: &str, save_dir: Option<&str>) -> ScrollFinishResult {
    let session = sessions()
        .lock()
        .ok()
        .and_then(|mut map| map.remove(session_id));

    let Some(s) = session else {
        return ScrollFinishResult {
            ok: false,
            data_url: None,
            saved_path: None,
            pixel_width: 0,
            pixel_height: 0,
            error: Some("长截图会话不存在或已取消".to_owned()),
        };
    };

    let pw = s.stitched.width();
    let ph = s.stitched.height();
    // Strip opaque alpha channel (RGBA8 -> RGB8) and use Best + Adaptive PNG compression:
    // 100% lossless at full Retina resolution while shrinking file size by ~35-45%.
    let rgb = image::DynamicImage::ImageRgba8(s.stitched).to_rgb8();
    let mut bytes = Vec::with_capacity((pw as usize * ph as usize) / 2);
    let enc = PngEncoder::new_with_quality(&mut bytes, CompressionType::Best, PngFilterType::Adaptive);
    if let Err(e) = enc.write_image(rgb.as_raw(), pw, ph, ColorType::Rgb8.into()) {
        return ScrollFinishResult {
            ok: false,
            data_url: None,
            saved_path: None,
            pixel_width: pw,
            pixel_height: ph,
            error: Some(format!("编码长截图 PNG 失败: {e}")),
        };
    }
    let mut saved_path = None;

    if let Some(dir_str) = save_dir {
        if !dir_str.trim().is_empty() {
            let dir = expand_tilde_path(dir_str);
            if let Err(e) = std::fs::create_dir_all(&dir) {
                return ScrollFinishResult {
                    ok: false,
                    data_url: None,
                    saved_path: None,
                    pixel_width: pw,
                    pixel_height: ph,
                    error: Some(format!("创建保存目录失败: {e}")),
                };
            }
            let target = dir.join(format!("tri-scroll-{}.png", unix_millis()));
            if let Err(e) = std::fs::write(&target, &bytes) {
                return ScrollFinishResult {
                    ok: false,
                    data_url: None,
                    saved_path: None,
                    pixel_width: pw,
                    pixel_height: ph,
                    error: Some(format!("保存长截图失败: {e}")),
                };
            }
            saved_path = Some(target.to_string_lossy().to_string());
        }
    }

    let encoded = base64::engine::general_purpose::STANDARD.encode(&bytes);
    ScrollFinishResult {
        ok: true,
        data_url: Some(format!("data:image/png;base64,{encoded}")),
        saved_path,
        pixel_width: pw,
        pixel_height: ph,
        error: None,
    }
}

pub fn cancel_scroll_capture(session_id: &str) {
    if let Ok(mut map) = sessions().lock() {
        map.remove(session_id);
    }
}

fn expand_tilde_path(raw: &str) -> PathBuf {
    if let Some(rest) = raw.strip_prefix("~/") {
        if let Ok(home) = std::env::var("HOME") {
            return PathBuf::from(home).join(rest);
        }
    }
    PathBuf::from(raw)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_long_document(width: u32, height: u32) -> RgbaImage {
        let mut img = RgbaImage::new(width, height);
        for y in 0..height {
            let stripe = (y / 14) as u32;
            for x in 0..width {
                let r = ((stripe * 37 + y * 3 + x / 8) % 230 + 20) as u8;
                let g = ((stripe * 73 + y * 5 + (x * 2) / 9) % 220 + 25) as u8;
                let b = ((stripe * 113 + (y * 7) / 2) % 210 + 30) as u8;
                img.put_pixel(x, y, image::Rgba([r, g, b, 255]));
            }
        }
        img
    }

    fn slice_viewport(doc: &RgbaImage, scroll_y: u32, view_h: u32, sticky_header: u32) -> RgbaImage {
        let w = doc.width();
        let mut frame = RgbaImage::new(w, view_h);
        for y in 0..view_h {
            let src_y = if y < sticky_header { y } else { scroll_y + y };
            for x in 0..w {
                let mut px = *doc.get_pixel(x, src_y);
                if x >= w - 10 {
                    px = if y >= scroll_y / 3 && y < scroll_y / 3 + 30 {
                        image::Rgba([140, 140, 150, 255])
                    } else {
                        image::Rgba([40, 42, 54, 255])
                    };
                }
                frame.put_pixel(x, y, px);
            }
        }
        frame
    }

    fn make_session(first: RgbaImage) -> ScrollSession {
        ScrollSession {
            x: 0,
            y: 0,
            width: first.width() as i32,
            height: first.height() as i32,
            prev_frame: first.clone(),
            stitched: first,
            viewport_y: 0,
            sticky_top: 0,
            sticky_bottom: 0,
            frame_count: 1,
        }
    }

    #[test]
    fn stitches_downward_and_upward_frames_without_duplicates() {
        let doc = make_long_document(240, 900);

        // Start in the middle (scroll_y = 200), scroll DOWN 90px, then scroll UP back 40px (no dup),
        // then scroll UP past start to scroll_y = 120 (must prepend 80px to top!)
        let f0 = slice_viewport(&doc, 200, 260, 28);
        let mut sess = make_session(f0.clone());

        // Identical frame is skipped
        assert_eq!(apply_next_frame(&mut sess, f0), None);
        assert_eq!(sess.stitched.height(), 260);

        // Scroll DOWN 90px -> appends 90px to bottom
        let f1 = slice_viewport(&doc, 290, 260, 28);
        assert_eq!(apply_next_frame(&mut sess, f1), Some("down"));
        assert!((sess.stitched.height() as i32 - 350).abs() <= 2);

        // Scroll UP slightly by 40px (still inside captured range 200..290) -> NO duplicate growth!
        let f2 = slice_viewport(&doc, 250, 260, 28);
        let h_before = sess.stitched.height();
        assert_eq!(apply_next_frame(&mut sess, f2), None);
        assert_eq!(sess.stitched.height(), h_before);

        // Scroll UP further to 190 -> crosses above start (200) by 10px, wait use 130 so delta from 250 is 120px
        // (new_viewport_y = 50 - 120 = -70 -> prepends 70px to top!)
        let f3 = slice_viewport(&doc, 130, 260, 28);
        assert_eq!(apply_next_frame(&mut sess, f3), Some("up"));
        assert!(
            (sess.stitched.height() as i32 - (h_before as i32 + 70)).abs() <= 3,
            "expected ~{}, got {}",
            h_before + 70,
            sess.stitched.height()
        );
    }

    #[test]
    fn stitches_pure_upward_chat_scroll_cleanly() {
        let doc = make_long_document(240, 800);
        let f0 = slice_viewport(&doc, 400, 260, 24);
        let mut sess = make_session(f0);

        let f1 = slice_viewport(&doc, 310, 260, 24);
        assert_eq!(apply_next_frame(&mut sess, f1), Some("up"));
        assert!((sess.stitched.height() as i32 - 350).abs() <= 2);

        let f2 = slice_viewport(&doc, 220, 260, 24);
        assert_eq!(apply_next_frame(&mut sess, f2), Some("up"));
        assert!((sess.stitched.height() as i32 - 440).abs() <= 3);
    }
}
