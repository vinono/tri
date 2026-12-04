//! Native scrolling screenshot (high-precision bidirectional overlap stitching) engine for TRI.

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
const PROFILE_COLS: usize = 64;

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
    last_preview_ms: u128,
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
/// and encodes a compact thumbnail with Fast PNG so live preview never stalls scrolling.
fn encode_preview_data_url(img: &RgbaImage, direction: &str) -> Option<String> {
    let w = img.width().max(1);
    let h = img.height().max(1);
    let max_src_h = ((w as f64) * 2.8).round().max(480.0) as u32;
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

    let max_w = 180.0_f64;
    let max_h = 500.0_f64;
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

/// Precomputed compact per-row luma & texture profile for ultra-fast, high-accuracy matching.
struct FrameProfile {
    height: usize,
    cols: usize,
    /// Flattened `height * cols` grayscale samples (0..=255).
    luma: Vec<u8>,
    /// Per-row horizontal gradient energy (high for text/edges, ~0 for flat background).
    h_energy: Vec<f32>,
}

fn sample_columns(width: u32) -> Vec<u32> {
    let x_start = ((width as f64) * 0.04).round() as u32;
    let x_end = ((width as f64) * 0.88).round() as u32;
    if x_end <= x_start + 8 {
        let step = (width / 32).max(1) as usize;
        return (0..width).step_by(step).collect();
    }
    let span = x_end - x_start;
    let count = (span as usize).min(PROFILE_COLS);
    (0..count)
        .map(|i| x_start + ((i as u64 * (span - 1) as u64) / (count.saturating_sub(1).max(1) as u64)) as u32)
        .collect()
}

fn build_profile(img: &RgbaImage, cols: &[u32]) -> FrameProfile {
    let w = img.width() as usize;
    let h = img.height() as usize;
    let raw = img.as_raw();
    let nc = cols.len();
    let mut luma = vec![0u8; h * nc];
    let mut h_energy = vec![0f32; h];

    for y in 0..h {
        let row_off = y * w * 4;
        let out_off = y * nc;
        let mut prev_l = 0i32;
        let mut energy = 0u32;
        for (ci, &x) in cols.iter().enumerate() {
            let p = row_off + (x as usize) * 4;
            // Fast integer Rec.601 luma
            let l = ((raw[p] as u32 * 77 + raw[p + 1] as u32 * 150 + raw[p + 2] as u32 * 29) >> 8) as u8;
            luma[out_off + ci] = l;
            if ci > 0 {
                energy += (l as i32 - prev_l).unsigned_abs();
            }
            prev_l = l as i32;
        }
        h_energy[y] = if nc > 1 {
            energy as f32 / (nc - 1) as f32
        } else {
            0.0
        };
    }

    FrameProfile {
        height: h,
        cols: nc,
        luma,
        h_energy,
    }
}

#[inline]
fn profile_row_mad(a: &FrameProfile, ay: usize, b: &FrameProfile, by: usize) -> f32 {
    let nc = a.cols;
    if nc == 0 {
        return 255.0;
    }
    let ra = &a.luma[ay * nc..(ay + 1) * nc];
    let rb = &b.luma[by * nc..(by + 1) * nc];
    let mut sum = 0u32;
    for i in 0..nc {
        sum += (ra[i] as i32 - rb[i] as i32).unsigned_abs();
    }
    sum as f32 / nc as f32
}

fn rgb_row_mad(a: &RgbaImage, ay: u32, b: &RgbaImage, by: u32, cols: &[u32]) -> f64 {
    if cols.is_empty() {
        return 255.0;
    }
    let wa = a.width() as usize;
    let wb = b.width() as usize;
    let ra = a.as_raw();
    let rb = b.as_raw();
    let oa = ay as usize * wa * 4;
    let ob = by as usize * wb * 4;
    let mut sum = 0u64;
    for &x in cols {
        let ix = x as usize * 4;
        let pa = oa + ix;
        let pb = ob + ix;
        sum += (ra[pa] as i32 - rb[pb] as i32).unsigned_abs() as u64
            + (ra[pa + 1] as i32 - rb[pb + 1] as i32).unsigned_abs() as u64
            + (ra[pa + 2] as i32 - rb[pb + 2] as i32).unsigned_abs() as u64;
    }
    sum as f64 / (cols.len() as f64 * 3.0)
}

/// Computes combined horizontal + vertical texture richness of a candidate anchor band.
fn band_texture_score(prof: &FrameProfile, y0: usize, strip_h: usize) -> f32 {
    if strip_h < 6 || prof.cols == 0 || y0 + strip_h > prof.height {
        return 0.0;
    }
    let mut h_sum = 0.0f32;
    let mut v_sum = 0.0f32;
    let mut v_cnt = 0u32;
    for r in 0..strip_h {
        h_sum += prof.h_energy[y0 + r];
        if r + 2 < strip_h {
            v_sum += profile_row_mad(prof, y0 + r, prof, y0 + r + 2);
            v_cnt += 1;
        }
    }
    let h_avg = h_sum / strip_h as f32;
    let v_avg = if v_cnt > 0 { v_sum / v_cnt as f32 } else { 0.0 };
    h_avg * 0.65 + v_avg * 0.35
}

/// Normalized Cross-Correlation (NCC) on a matched strip in `[-1.0, 1.0]`.
/// Rejects flat/shifted coincidences that might accidentally have a small MAD.
fn strip_ncc(
    a: &FrameProfile,
    ay0: usize,
    b: &FrameProfile,
    by0: usize,
    strip_h: usize,
    row_step: usize,
) -> f64 {
    let nc = a.cols;
    let mut sum_a = 0.0f64;
    let mut sum_b = 0.0f64;
    let mut n = 0usize;
    let mut r = 0usize;
    while r < strip_h {
        let ra = &a.luma[(ay0 + r) * nc..(ay0 + r + 1) * nc];
        let rb = &b.luma[(by0 + r) * nc..(by0 + r + 1) * nc];
        for i in 0..nc {
            sum_a += ra[i] as f64;
            sum_b += rb[i] as f64;
        }
        n += nc;
        r += row_step;
    }
    if n == 0 {
        return 0.0;
    }
    let mean_a = sum_a / n as f64;
    let mean_b = sum_b / n as f64;

    let mut num = 0.0f64;
    let mut den_a = 0.0f64;
    let mut den_b = 0.0f64;
    r = 0;
    while r < strip_h {
        let ra = &a.luma[(ay0 + r) * nc..(ay0 + r + 1) * nc];
        let rb = &b.luma[(by0 + r) * nc..(by0 + r + 1) * nc];
        for i in 0..nc {
            let da = ra[i] as f64 - mean_a;
            let db = rb[i] as f64 - mean_b;
            num += da * db;
            den_a += da * da;
            den_b += db * db;
        }
        r += row_step;
    }
    let denom = (den_a * den_b).sqrt();
    if denom < 1e-3 {
        return 0.0;
    }
    num / denom
}

/// Evaluates full-overlap consistency across the entire overlapping zone between `prev` and `next`.
/// Returns `(mean_rgb_mad, matching_row_ratio)` if overlap is sufficient.
fn verify_full_overlap(
    prev: &RgbaImage,
    next: &RgbaImage,
    prev_start: u32,
    next_start: u32,
    overlap_h: u32,
    cols: &[u32],
) -> Option<(f64, f64)> {
    if overlap_h < 20 {
        return None;
    }
    let step = (overlap_h / 36).max(1);
    let mut total_mad = 0.0f64;
    let mut good_rows = 0u32;
    let mut count = 0u32;
    let mut r = 0u32;
    while r < overlap_h {
        let m = rgb_row_mad(prev, prev_start + r, next, next_start + r, cols);
        total_mad += m;
        if m <= 9.0 {
            good_rows += 1;
        }
        count += 1;
        r += step;
    }
    if count == 0 {
        return None;
    }
    Some((total_mad / count as f64, good_rows as f64 / count as f64))
}

#[derive(Debug, Clone, Copy)]
struct DirMatch {
    dy: u32,
    score: f64,
}

fn search_direction(
    prev: &RgbaImage,
    next: &RgbaImage,
    p_prev: &FrameProfile,
    p_next: &FrameProfile,
    scroll_top: u32,
    scroll_bottom: u32,
    cols: &[u32],
    downward: bool,
) -> Option<DirMatch> {
    let active_h = scroll_bottom.saturating_sub(scroll_top) as usize;
    if active_h < 48 {
        return None;
    }

    let strip_h = (active_h / 5).clamp(28, 96);
    let st = scroll_top as usize;
    let sb = scroll_bottom as usize;

    // Pick the richest-texture anchor band in the half that maximizes searchable scroll range:
    // - downward scroll: anchor near lower half of `prev` (matches higher up in `next`)
    // - upward scroll: anchor near upper half of `prev` (matches lower down in `next`)
    let (band_lo, band_hi) = if downward {
        (st + active_h / 3, sb.saturating_sub(strip_h))
    } else {
        (st, st + (active_h * 2) / 3 - strip_h.min((active_h * 2) / 3))
    };
    if band_hi < band_lo {
        return None;
    }

    let mut best_anchor = if downward { band_hi } else { band_lo };
    let mut best_tex = -1.0f32;
    let scan_step = (strip_h / 4).max(4);
    let mut y = band_lo;
    while y <= band_hi {
        let tex = band_texture_score(p_prev, y, strip_h);
        // Slightly bias toward the edge (more travel range) when texture is similarly strong
        let edge_bonus = if downward {
            (y - band_lo) as f32 / (band_hi - band_lo).max(1) as f32 * 0.35
        } else {
            (band_hi - y) as f32 / (band_hi - band_lo).max(1) as f32 * 0.35
        };
        let weighted = tex + edge_bonus;
        if weighted > best_tex {
            best_tex = weighted;
            best_anchor = y;
        }
        y += scan_step;
    }
    // Reject nearly blank frames where overlap matching would be guesswork
    if band_texture_score(p_prev, best_anchor, strip_h) < 2.2 {
        return None;
    }

    let min_dy = 4usize;
    let max_dy = if downward {
        best_anchor.saturating_sub(st).min((active_h * 82) / 100)
    } else {
        sb.saturating_sub(best_anchor + strip_h).min((active_h * 82) / 100)
    };
    if max_dy <= min_dy + 4 {
        return None;
    }

    let eval_luma = |dy: usize, row_step: usize| -> f32 {
        let next_y0 = if downward { best_anchor - dy } else { best_anchor + dy };
        let mut sum = 0.0f32;
        let mut cnt = 0u32;
        let mut r = 0usize;
        while r < strip_h {
            sum += profile_row_mad(p_prev, best_anchor + r, p_next, next_y0 + r);
            cnt += 1;
            r += row_step;
        }
        if cnt == 0 { 255.0 } else { sum / cnt as f32 }
    };

    // Coarse pass at step=2 collecting up to 4 distinct local minima (prevents periodic trap)
    let coarse_row_step = (strip_h / 14).max(2);
    let mut candidates: Vec<(usize, f32)> = Vec::new();
    let mut dy = min_dy;
    while dy <= max_dy {
        let err = eval_luma(dy, coarse_row_step);
        candidates.push((dy, err));
        dy += 2;
    }
    candidates.sort_by(|a, b| a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal));

    let mut top_seeds: Vec<usize> = Vec::new();
    for (c_dy, c_err) in candidates {
        if c_err > 18.0 && !top_seeds.is_empty() {
            break;
        }
        if top_seeds.iter().all(|&s| s.abs_diff(c_dy) >= 10) {
            top_seeds.push(c_dy);
            if top_seeds.len() >= 4 {
                break;
            }
        }
    }

    // Fine verification around each seed: require strict RGB MAD + NCC + full-overlap ratio
    let mut valid_matches: Vec<DirMatch> = Vec::new();
    for seed in top_seeds {
        let lo = seed.saturating_sub(3).max(min_dy);
        let hi = (seed + 3).min(max_dy);
        let mut best_local_dy = seed;
        let mut best_local_err = f32::MAX;
        for cand in lo..=hi {
            let err = eval_luma(cand, 1);
            if err < best_local_err {
                best_local_err = err;
                best_local_dy = cand;
            }
        }
        if best_local_err > 8.5 {
            continue;
        }

        let next_y0 = if downward {
            best_anchor - best_local_dy
        } else {
            best_anchor + best_local_dy
        };
        let ncc = strip_ncc(p_prev, best_anchor, p_next, next_y0, strip_h, 2);
        if ncc < 0.88 {
            continue;
        }

        // Full overlap verification across the entire overlapping window
        let overlap_h = active_h.saturating_sub(best_local_dy) as u32;
        let (ov_prev_y, ov_next_y) = if downward {
            (scroll_top + best_local_dy as u32, scroll_top)
        } else {
            (scroll_top, scroll_top + best_local_dy as u32)
        };
        let Some((ov_mad, good_ratio)) =
            verify_full_overlap(prev, next, ov_prev_y, ov_next_y, overlap_h, cols)
        else {
            continue;
        };

        if ov_mad <= 7.8 && good_ratio >= 0.82 {
            // Composite error: lower is better (rewards both low RGB MAD and high NCC)
            let score = ov_mad + (1.0 - ncc) * 20.0;
            valid_matches.push(DirMatch {
                dy: best_local_dy as u32,
                score,
            });
        }
    }

    if valid_matches.is_empty() {
        return None;
    }

    valid_matches.sort_by(|a, b| a.score.partial_cmp(&b.score).unwrap_or(std::cmp::Ordering::Equal));
    let best = valid_matches[0];
    // If another strictly smaller displacement is practically tied in score (repeating pattern),
    // prefer the smaller continuous step so we never over-skip or duplicate a repeating list.
    for other in valid_matches.iter().skip(1) {
        if other.dy < best.dy && other.score <= best.score + 0.65 {
            return Some(*other);
        }
    }
    Some(best)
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
    let p_prev = build_profile(prev, &cols);
    let p_next = build_profile(next, &cols);

    // 1. Skip static/unchanged frames quickly
    let mid_start = (h as usize) / 6;
    let mid_end = (h as usize * 5) / 6;
    let mid_step = ((mid_end - mid_start) / 20).max(1);
    let mut mid_mad = 0.0f32;
    let mut mid_rows = 0u32;
    let mut y = mid_start;
    while y < mid_end {
        mid_mad += profile_row_mad(&p_prev, y, &p_next, y);
        mid_rows += 1;
        y += mid_step;
    }
    if mid_rows > 0 && (mid_mad / mid_rows as f32) < 1.6 {
        return None;
    }

    // 2. Detect true sticky top header & sticky bottom footer (capped tightly so flat margins
    //    never swallow the active scrollable area)
    let max_sticky_top = ((h as usize) * 20) / 100;
    let mut sticky_top = 0usize;
    while sticky_top < max_sticky_top && profile_row_mad(&p_prev, sticky_top, &p_next, sticky_top) < 1.5 {
        sticky_top += 1;
    }
    // Only treat top band as a sticky header if it actually contains non-blank UI content
    if sticky_top > 0 && band_texture_score(&p_prev, 0, sticky_top) < 1.2 {
        sticky_top = 0;
    }

    let max_sticky_bottom = ((h as usize) * 16) / 100;
    let mut sticky_bottom = 0usize;
    while sticky_bottom < max_sticky_bottom
        && profile_row_mad(
            &p_prev,
            h as usize - 1 - sticky_bottom,
            &p_next,
            h as usize - 1 - sticky_bottom,
        ) < 1.5
    {
        sticky_bottom += 1;
    }
    if sticky_bottom > 0 && band_texture_score(&p_prev, h as usize - sticky_bottom, sticky_bottom) < 1.2 {
        sticky_bottom = 0;
    }

    let scroll_top = sticky_top as u32;
    let scroll_bottom = h.saturating_sub(sticky_bottom as u32);
    if scroll_bottom <= scroll_top + 48 {
        return None;
    }

    let down = search_direction(prev, next, &p_prev, &p_next, scroll_top, scroll_bottom, &cols, true);
    let up = search_direction(prev, next, &p_prev, &p_next, scroll_top, scroll_bottom, &cols, false);

    match (down, up) {
        (Some(d), Some(u)) => {
            if d.score <= u.score {
                Some(ScrollMatch {
                    signed_dy: d.dy as i32,
                    sticky_top: sticky_top as u32,
                    sticky_bottom: sticky_bottom as u32,
                })
            } else {
                Some(ScrollMatch {
                    signed_dy: -(u.dy as i32),
                    sticky_top: sticky_top as u32,
                    sticky_bottom: sticky_bottom as u32,
                })
            }
        }
        (Some(d), None) => Some(ScrollMatch {
            signed_dy: d.dy as i32,
            sticky_top: sticky_top as u32,
            sticky_bottom: sticky_bottom as u32,
        }),
        (None, Some(u)) => Some(ScrollMatch {
            signed_dy: -(u.dy as i32),
            sticky_top: sticky_top as u32,
            sticky_bottom: sticky_bottom as u32,
        }),
        (None, None) => None,
    }
}

/// Fast row-block memcpy helper (50x faster than pixel-by-pixel loops).
#[inline]
fn copy_row_block(
    src: &RgbaImage,
    src_y: u32,
    dst: &mut [u8],
    dst_y: u32,
    rows: u32,
    width: u32,
) {
    if rows == 0 || width == 0 {
        return;
    }
    let row_bytes = width as usize * 4;
    let total_bytes = rows as usize * row_bytes;
    let s_off = src_y as usize * row_bytes;
    let d_off = dst_y as usize * row_bytes;
    dst[d_off..d_off + total_bytes].copy_from_slice(&src.as_raw()[s_off..s_off + total_bytes]);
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

    let mut raw = vec![0u8; w as usize * new_total_h as usize * 4];
    copy_row_block(stitched, 0, &mut raw, 0, keep_body_h, w);
    copy_row_block(next, src_new_start, &mut raw, keep_body_h, append_dy, w);
    copy_row_block(
        next,
        scroll_bottom,
        &mut raw,
        keep_body_h + append_dy,
        next_sticky_bottom,
        w,
    );
    RgbaImage::from_raw(w, new_total_h, raw)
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

    let mut raw = vec![0u8; w as usize * new_total_h as usize * 4];
    copy_row_block(next, 0, &mut raw, 0, next_sticky_top, w);
    copy_row_block(next, next_sticky_top, &mut raw, next_sticky_top, prepend_dy, w);
    copy_row_block(
        stitched,
        tail_start,
        &mut raw,
        next_sticky_top + prepend_dy,
        tail_h,
        w,
    );
    RgbaImage::from_raw(w, new_total_h, raw)
}

/// Applies one newly captured frame to an existing scroll state with bidirectional
/// stitching + viewport-offset anti-duplication. Returns `Some("down" | "up")` if pixels grew.
fn apply_next_frame(s: &mut ScrollSession, next_frame: RgbaImage) -> Option<&'static str> {
    let m = find_bidirectional_scroll_delta(&s.prev_frame, &next_frame)?;
    let frame_h = next_frame.height() as i32;
    let new_viewport_y = s.viewport_y + m.signed_dy;
    let bottom_limit = (s.stitched.height() as i32) - frame_h;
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
            let now = unix_millis();
            let session_id = format!("scroll-{now}");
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
                last_preview_ms: now,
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
    let now = unix_millis();
    let preview_url = if appended && now.saturating_sub(s.last_preview_ms) >= 180 {
        s.last_preview_ms = now;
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
    // Strip opaque alpha (RGBA8 -> RGB8) and use Fast + Sub PNG compression:
    // ~10x faster than CompressionType::Best+Adaptive (eliminating finish stutter) while
    // retaining near-optimal lossless UI compression (~30-40% smaller than raw RGBA PNG).
    let rgb = image::DynamicImage::ImageRgba8(s.stitched).to_rgb8();
    let mut bytes = Vec::with_capacity((pw as usize * ph as usize) / 2);
    let enc = PngEncoder::new_with_quality(&mut bytes, CompressionType::Fast, PngFilterType::Sub);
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
            last_preview_ms: 0,
        }
    }

    #[test]
    fn stitches_downward_and_upward_frames_without_duplicates() {
        let doc = make_long_document(240, 900);

        let f0 = slice_viewport(&doc, 200, 260, 28);
        let mut sess = make_session(f0.clone());

        // Identical frame is skipped
        assert_eq!(apply_next_frame(&mut sess, f0), None);
        assert_eq!(sess.stitched.height(), 260);

        // Scroll DOWN 90px -> appends 90px to bottom
        let f1 = slice_viewport(&doc, 290, 260, 28);
        assert_eq!(apply_next_frame(&mut sess, f1), Some("down"));
        assert!((sess.stitched.height() as i32 - 350).abs() <= 2);

        // Scroll UP slightly by 40px (still inside captured range) -> NO duplicate growth
        let f2 = slice_viewport(&doc, 250, 260, 28);
        let h_before = sess.stitched.height();
        assert_eq!(apply_next_frame(&mut sess, f2), None);
        assert_eq!(sess.stitched.height(), h_before);

        // Scroll UP further to 130 -> prepends 70px to top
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

    #[test]
    fn rejects_non_overlapping_jump_instead_of_duplicating_frame() {
        let doc = make_long_document(240, 1200);
        let f0 = slice_viewport(&doc, 0, 260, 0);
        let mut sess = make_session(f0);

        // Jump completely past the viewport (zero real overlap) -> must NOT corrupt or duplicate
        let f_far = slice_viewport(&doc, 600, 260, 0);
        assert_eq!(apply_next_frame(&mut sess, f_far), None);
        assert_eq!(sess.stitched.height(), 260);
    }
}
