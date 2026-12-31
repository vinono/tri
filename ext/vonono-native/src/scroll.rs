//! Native scrolling screenshot (high-precision bidirectional overlap stitching) engine for TRI.

use crate::{expand_tilde, path_to_file_url, release_os_allocator_memory, unix_millis};
use base64::Engine as _;
use image::codecs::png::{CompressionType, FilterType as PngFilterType, PngEncoder};
use image::{ColorType, ImageEncoder, RgbaImage};
use serde::Serialize;
use std::collections::HashMap;
#[cfg(target_os = "macos")]
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex, OnceLock};

const MAX_STITCHED_HEIGHT: u32 = 32_000;
const PROFILE_COLS: usize = 64;

struct ScrollSession {
    x: i32, y: i32, width: i32, height: i32,
    stitched: RgbaImage,
    prev_frame: RgbaImage,
    first_frame_h: u32,
    viewport_y: i32,
    sticky_top: u32,
    sticky_bottom: u32,
    active_x_band: Option<(u32, u32)>,
    scrollbar_band: Option<(u32, u32)>,
    frame_count: u32,
    last_preview_ms: u128,
}

static SCROLL_SESSIONS: OnceLock<Mutex<HashMap<String, ScrollSession>>> = OnceLock::new();
static SCROLL_STEP_BUSY: OnceLock<Arc<AtomicBool>> = OnceLock::new();
static SCROLL_PENDING_RESULT: OnceLock<Mutex<Option<ScrollStepResult>>> = OnceLock::new();

fn sessions() -> &'static Mutex<HashMap<String, ScrollSession>> { SCROLL_SESSIONS.get_or_init(|| Mutex::new(HashMap::new())) }
fn step_busy_flag() -> &'static Arc<AtomicBool> { SCROLL_STEP_BUSY.get_or_init(|| Arc::new(AtomicBool::new(false))) }
fn pending_step_slot() -> &'static Mutex<Option<ScrollStepResult>> { SCROLL_PENDING_RESULT.get_or_init(|| Mutex::new(None)) }

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ScrollMatch { pub signed_dy: i32, pub sticky_top: u32, pub sticky_bottom: u32 }

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScrollStepResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")] pub session_id: Option<String>,
    pub appended: bool,
    pub direction: String,
    pub total_width: u32,
    pub total_height: u32,
    pub frame_count: u32,
    #[serde(skip_serializing_if = "Option::is_none")] pub preview_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")] pub error: Option<String>,
}
impl ScrollStepResult {
    fn err(session_id: Option<String>, msg: impl Into<String>) -> Self {
        Self { ok: false, session_id, appended: false, direction: "none".into(), total_width: 0, total_height: 0, frame_count: 0, preview_url: None, error: Some(msg.into()) }
    }
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScrollFinishResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")] pub data_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")] pub saved_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")] pub file_url: Option<String>,
    pub pixel_width: u32,
    pub pixel_height: u32,
    #[serde(skip_serializing_if = "Option::is_none")] pub error: Option<String>,
}
impl ScrollFinishResult {
    fn err(pw: u32, ph: u32, msg: impl Into<String>) -> Self {
        Self { pixel_width: pw, pixel_height: ph, error: Some(msg.into()), ..Default::default() }
    }
}

#[cfg(any(not(target_os = "macos"), test))]
fn monitor_contains_logical_point(
    lx: f64,
    ly: f64,
    mon_x_px: i32,
    mon_y_px: i32,
    mon_w_px: u32,
    mon_h_px: u32,
    scale: f64,
) -> bool {
    let s = scale.max(0.5);
    let dx = (mon_x_px as f64 / s).round();
    let dy = (mon_y_px as f64 / s).round();
    let dw = (mon_w_px as f64 / s).round().max(1.0);
    let dh = (mon_h_px as f64 / s).round().max(1.0);
    lx >= dx && lx < dx + dw && ly >= dy && ly < dy + dh
}

#[cfg(any(not(target_os = "macos"), test))]
fn logical_region_to_monitor_pixels(
    x: i32,
    y: i32,
    width: i32,
    height: i32,
    mon_x_px: i32,
    mon_y_px: i32,
    mon_w_px: u32,
    mon_h_px: u32,
    scale: f64,
) -> (u32, u32, u32, u32) {
    let s = scale.max(0.5);
    let dx = (mon_x_px as f64 / s).round();
    let dy = (mon_y_px as f64 / s).round();
    let max_x = mon_w_px.saturating_sub(1);
    let max_y = mon_h_px.saturating_sub(1);
    let rx = (((x as f64 - dx) * s).round().max(0.0) as u32).min(max_x);
    let ry = (((y as f64 - dy) * s).round().max(0.0) as u32).min(max_y);
    let rw = ((width as f64 * s).round().max(1.0) as u32).min(mon_w_px.saturating_sub(rx).max(1));
    let rh = ((height as f64 * s).round().max(1.0) as u32).min(mon_h_px.saturating_sub(ry).max(1));
    (rx, ry, rw, rh)
}

pub(crate) fn capture_region_image(x: i32, y: i32, width: i32, height: i32) -> Result<RgbaImage, String> {
    #[cfg(target_os = "macos")]
    {
        if let Some(img) = crate::capture_macos_region_rgba(x, y, width, height) { return Ok(img); }
        let tmp = crate::app_temp_dir().join(format!("tri-scroll-{}-{}.png", unix_millis(), std::process::id()));
        let status = Command::new("/usr/sbin/screencapture").args(["-x", "-t", "png", "-R", &format!("{x},{y},{width},{height}")]).arg(&tmp).status().map_err(|e| format!("调用区域抓屏失败: {e}"))?;
        if !status.success() || !tmp.exists() { let _ = std::fs::remove_file(&tmp); return Err("区域抓屏失败，请检查屏幕录制权限".into()); }
        let img = image::open(&tmp).map(|d| d.to_rgba8()).map_err(|e| format!("解码长截图帧失败: {e}"));
        let _ = std::fs::remove_file(&tmp);
        img
    }
    #[cfg(not(target_os = "macos"))]
    {
        let monitors = xcap::Monitor::all().map_err(|e| format!("获取显示器失败: {e}"))?;
        let cx = x as f64 + width as f64 * 0.5;
        let cy = y as f64 + height as f64 * 0.5;
        let mon = monitors.iter().find(|m| {
            monitor_contains_logical_point(
                cx,
                cy,
                m.x().unwrap_or(0),
                m.y().unwrap_or(0),
                m.width().unwrap_or(0),
                m.height().unwrap_or(0),
                m.scale_factor().unwrap_or(1.0) as f64,
            )
        }).cloned()
            .or_else(|| monitors.iter().find(|m| m.is_primary().unwrap_or(false)).cloned())
            .or_else(|| monitors.into_iter().next())
            .ok_or_else(|| "未找到可用显示器".to_owned())?;
        let (mx, my, mw, mh, s) = (
            mon.x().unwrap_or(0),
            mon.y().unwrap_or(0),
            mon.width().unwrap_or(1),
            mon.height().unwrap_or(1),
            mon.scale_factor().unwrap_or(1.0) as f64,
        );
        let (rx, ry, rw, rh) = logical_region_to_monitor_pixels(x, y, width, height, mx, my, mw, mh, s);
        let cap = mon.capture_region(rx, ry, rw, rh).map_err(|e| format!("区域抓屏失败: {e}"))?;
        let (cw, ch) = (cap.width(), cap.height());
        RgbaImage::from_raw(cw, ch, cap.into_raw()).ok_or_else(|| "转换区域截图缓冲失败".into())
    }
}

fn encode_preview_data_url(img: &RgbaImage, direction: &str) -> Option<String> {
    let (w, h) = (img.width().max(1), img.height().max(1));
    let max_src_h = (w as f64 * 2.8).round().max(480.0) as u32;
    let slice_y = if h > max_src_h && direction != "up" { h - max_src_h } else { 0 };
    let slice_h = h.min(max_src_h);
    let cropped = image::imageops::crop_imm(img, 0, slice_y, w, slice_h).to_image();
    let scale = (180.0 / w as f64).min(500.0 / slice_h as f64).min(1.0);
    let (tw, th) = (((w as f64 * scale).round() as u32).max(1), ((slice_h as f64 * scale).round() as u32).max(1));
    let thumb = image::imageops::resize(&cropped, tw, th, image::imageops::FilterType::Nearest);
    let mut buf = Vec::with_capacity((tw * th * 2) as usize);
    PngEncoder::new_with_quality(&mut buf, CompressionType::Fast, PngFilterType::NoFilter)
        .write_image(thumb.as_raw(), tw, th, ColorType::Rgba8.into()).ok()?;
    Some(format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(&buf)))
}

struct FrameProfile { height: usize, cols: usize, luma: Vec<u8>, h_energy: Vec<f32> }

fn sample_columns_in_range(x0: u32, x1: u32) -> Vec<u32> {
    let span_w = x1.saturating_sub(x0);
    if span_w == 0 { return Vec::new(); }
    let (xs, xe) = (
        x0 + (span_w as f64 * 0.04).round() as u32,
        x0 + (span_w as f64 * 0.88).round() as u32,
    );
    if xe <= xs + 8 {
        return (x0..x1).step_by((span_w / 32).max(1) as usize).collect();
    }
    let (span, count) = (xe - xs, ((xe - xs) as usize).min(PROFILE_COLS));
    (0..count).map(|i| xs + ((i as u64 * (span - 1) as u64) / count.saturating_sub(1).max(1) as u64) as u32).collect()
}

fn min_static_side_width(w: u32) -> u32 {
    (w / 20).clamp(16, 28)
}

fn column_frame_mad(prev: &RgbaImage, next: &RgbaImage, x: u32, y0: u32, y1: u32) -> (f32, f32) {
    let h = y1.saturating_sub(y0) as usize;
    if h == 0 || x >= prev.width() { return (0.0, 1.0); }
    let step = (h / 32).max(1);
    let (mut sum, mut static_cnt, mut cnt) = (0u64, 0u32, 0u32);
    for y in (y0..y1).step_by(step) {
        let d = rgb_l1(pixel_rgb(prev, x, y), pixel_rgb(next, x, y));
        sum += d as u64;
        if d <= 8 { static_cnt += 1; }
        cnt += 1;
    }
    if cnt == 0 { return (0.0, 1.0); }
    (sum as f32 / (cnt as f32 * 3.0), static_cnt as f32 / cnt as f32)
}

/// Detects the primary horizontal scrolling pane `[ax0, ax1]` when part of the capture
/// region is static (e.g., split-screen sidebar, fixed panel, or accidentally framed edge).
/// Returns `None` if the frame has no meaningful scroll or is full-width scrolling.
fn detect_active_x_range(prev: &RgbaImage, next: &RgbaImage) -> Option<(u32, u32)> {
    let (w, h) = prev.dimensions();
    if (w, h) != next.dimensions() || w < 64 || h < 48 { return None; }
    let (y0, y1) = (h / 8, (h * 7) / 8);
    if y1 <= y0 + 16 { return None; }

    let bins = (w as usize).min(64);
    let mut moving = vec![false; bins];
    for b in 0..bins {
        let bx0 = (b as u32 * w) / bins as u32;
        let bx1 = (((b + 1) as u32 * w) / bins as u32).max(bx0 + 1).min(w);
        let cx1 = bx0 + (bx1 - bx0) / 3;
        let cx2 = bx0 + ((bx1 - bx0) * 2) / 3;
        let (m1, s1) = column_frame_mad(prev, next, cx1, y0, y1);
        let (m2, s2) = if cx2 != cx1 && cx2 < w { column_frame_mad(prev, next, cx2, y0, y1) } else { (m1, s1) };
        let mad = m1.max(m2);
        let static_f = s1.min(s2);
        moving[b] = mad >= 2.2 || static_f < 0.92;
    }

    // Bridge tiny internal static gaps (<= 3 bins, e.g., column gutter inside a table)
    let mut bridged = moving.clone();
    let mut i = 0usize;
    while i < bins {
        if !moving[i] {
            let start = i;
            while i < bins && !moving[i] { i += 1; }
            if start > 0 && i < bins && (i - start) <= 3 {
                for slot in &mut bridged[start..i] { *slot = true; }
            }
        } else {
            i += 1;
        }
    }

    // Pick the widest contiguous moving run
    let mut best: Option<(usize, usize)> = None;
    let mut j = 0usize;
    while j < bins {
        if !bridged[j] { j += 1; continue; }
        let s = j;
        while j < bins && bridged[j] { j += 1; }
        if best.is_none_or(|(bs, be)| (j - s) > (be - bs)) { best = Some((s, j)); }
    }
    let (bs, be) = best?;
    let approx_x0 = (bs as u32 * w) / bins as u32;
    let approx_x1 = (be as u32 * w) / bins as u32;
    if approx_x1.saturating_sub(approx_x0) < (w / 5).max(32) { return None; }

    let bin_w = (w / bins as u32).max(2);
    let mut ax0 = approx_x0;
    if approx_x0 > 0 {
        let lo = approx_x0.saturating_sub(bin_w);
        let hi = (approx_x0 + bin_w).min(approx_x1.saturating_sub(1));
        ax0 = (lo..=hi).find(|&x| {
            let (m, sf) = column_frame_mad(prev, next, x, y0, y1);
            m >= 2.0 || sf < 0.93
        }).unwrap_or(approx_x0);
    }
    let mut ax1 = approx_x1;
    if approx_x1 < w {
        let lo = approx_x1.saturating_sub(bin_w).max(ax0 + 1);
        let hi = (approx_x1 + bin_w).min(w);
        ax1 = (lo..hi).rev().find(|&x| {
            let (m, sf) = column_frame_mad(prev, next, x, y0, y1);
            m >= 2.0 || sf < 0.93
        }).map(|x| (x + 1).min(w)).unwrap_or(approx_x1);
    }

    let min_side = min_static_side_width(w);
    if ax0 < min_side { ax0 = 0; }
    if w.saturating_sub(ax1) < min_side { ax1 = w; }
    if ax0 == 0 && ax1 == w { return None; }
    if ax1.saturating_sub(ax0) < (w / 5).max(32) { return None; }
    Some((ax0, ax1))
}

fn build_profile(img: &RgbaImage, cols: &[u32]) -> FrameProfile {
    let (w, h, nc, raw) = (img.width() as usize, img.height() as usize, cols.len(), img.as_raw());
    let (mut luma, mut h_energy) = (vec![0u8; h * nc], vec![0f32; h]);
    for y in 0..h {
        let (roff, ooff) = (y * w * 4, y * nc);
        let (mut prev_l, mut energy) = (0i32, 0u32);
        for (ci, &x) in cols.iter().enumerate() {
            let p = roff + x as usize * 4;
            let l = ((raw[p] as u32 * 77 + raw[p + 1] as u32 * 150 + raw[p + 2] as u32 * 29) >> 8) as u8;
            luma[ooff + ci] = l;
            if ci > 0 { energy += (l as i32 - prev_l).unsigned_abs(); }
            prev_l = l as i32;
        }
        if nc > 1 { h_energy[y] = energy as f32 / (nc - 1) as f32; }
    }
    FrameProfile { height: h, cols: nc, luma, h_energy }
}

#[inline]
fn profile_row_mad(a: &FrameProfile, ay: usize, b: &FrameProfile, by: usize) -> f32 {
    if a.cols == 0 { return 255.0; }
    let (ra, rb) = (&a.luma[ay * a.cols..(ay + 1) * a.cols], &b.luma[by * a.cols..(by + 1) * a.cols]);
    let sum: u32 = ra.iter().zip(rb).map(|(&x, &y)| (x as i32 - y as i32).unsigned_abs()).sum();
    sum as f32 / a.cols as f32
}

fn rgb_row_mad(a: &RgbaImage, ay: u32, b: &RgbaImage, by: u32, cols: &[u32]) -> f64 {
    if cols.is_empty() { return 255.0; }
    let (ra, rb, oa, ob) = (a.as_raw(), b.as_raw(), ay as usize * a.width() as usize * 4, by as usize * b.width() as usize * 4);
    let sum: u64 = cols.iter().map(|&x| {
        let (pa, pb) = (oa + x as usize * 4, ob + x as usize * 4);
        (ra[pa] as i32 - rb[pb] as i32).unsigned_abs() as u64
            + (ra[pa + 1] as i32 - rb[pb + 1] as i32).unsigned_abs() as u64
            + (ra[pa + 2] as i32 - rb[pb + 2] as i32).unsigned_abs() as u64
    }).sum();
    sum as f64 / (cols.len() as f64 * 3.0)
}

fn band_texture_score(prof: &FrameProfile, y0: usize, strip_h: usize) -> f32 {
    if strip_h < 6 || prof.cols == 0 || y0 + strip_h > prof.height { return 0.0; }
    let h_avg = prof.h_energy[y0..y0 + strip_h].iter().sum::<f32>() / strip_h as f32;
    let v_cnt = strip_h.saturating_sub(2);
    let v_avg = if v_cnt > 0 { (0..v_cnt).map(|r| profile_row_mad(prof, y0 + r, prof, y0 + r + 2)).sum::<f32>() / v_cnt as f32 } else { 0.0 };
    h_avg * 0.65 + v_avg * 0.35
}

fn strip_ncc(a: &FrameProfile, ay0: usize, b: &FrameProfile, by0: usize, strip_h: usize, step: usize) -> f64 {
    let nc = a.cols;
    let (mut sa, mut sb, mut n) = (0.0f64, 0.0f64, 0usize);
    for r in (0..strip_h).step_by(step) {
        let (ra, rb) = (&a.luma[(ay0 + r) * nc..(ay0 + r + 1) * nc], &b.luma[(by0 + r) * nc..(by0 + r + 1) * nc]);
        for i in 0..nc { sa += ra[i] as f64; sb += rb[i] as f64; }
        n += nc;
    }
    if n == 0 { return 0.0; }
    let (ma, mb) = (sa / n as f64, sb / n as f64);
    let (mut num, mut da2, mut db2) = (0.0f64, 0.0f64, 0.0f64);
    for r in (0..strip_h).step_by(step) {
        let (ra, rb) = (&a.luma[(ay0 + r) * nc..(ay0 + r + 1) * nc], &b.luma[(by0 + r) * nc..(by0 + r + 1) * nc]);
        for i in 0..nc {
            let (da, db) = (ra[i] as f64 - ma, rb[i] as f64 - mb);
            num += da * db; da2 += da * da; db2 += db * db;
        }
    }
    let denom = (da2 * db2).sqrt();
    if denom < 1e-3 { 0.0 } else { num / denom }
}

fn verify_full_overlap(prev: &RgbaImage, next: &RgbaImage, ps: u32, ns: u32, ov_h: u32, cols: &[u32]) -> Option<(f64, f64)> {
    if ov_h < 20 { return None; }
    let step = (ov_h / 36).max(1) as usize;
    let (mut total, mut good, mut cnt) = (0.0f64, 0u32, 0u32);
    for r in (0..ov_h).step_by(step) {
        let m = rgb_row_mad(prev, ps + r, next, ns + r, cols);
        total += m;
        if m <= 9.0 { good += 1; }
        cnt += 1;
    }
    (cnt > 0).then(|| (total / cnt as f64, good as f64 / cnt as f64))
}

#[derive(Debug, Clone, Copy)]
struct DirMatch { dy: u32, score: f64 }

fn search_direction(prev: &RgbaImage, next: &RgbaImage, pp: &FrameProfile, pn: &FrameProfile, scroll_top: u32, scroll_bottom: u32, cols: &[u32], downward: bool) -> Option<DirMatch> {
    let active_h = scroll_bottom.saturating_sub(scroll_top) as usize;
    if active_h < 48 { return None; }
    let (strip_h, st, sb) = ((active_h / 5).clamp(28, 96), scroll_top as usize, scroll_bottom as usize);
    let (lo, hi) = if downward { (st + active_h / 3, sb.saturating_sub(strip_h)) } else { (st, st + (active_h * 2) / 3 - strip_h.min((active_h * 2) / 3)) };
    if hi < lo { return None; }
    let (pref_lo, pref_hi) = if downward {
        ((st + active_h / 2).min(hi), hi)
    } else {
        (lo, (st + active_h / 2).saturating_sub(strip_h).max(lo).min(hi))
    };

    let pick_anchor = |a_lo: usize, a_hi: usize| -> (usize, f32) {
        let (mut best_a, mut best_w) = (if downward { a_hi } else { a_lo }, -1.0f32);
        for y in (a_lo..=a_hi).step_by((strip_h / 4).max(4)) {
            let edge = (if downward { y - a_lo } else { a_hi - y }) as f32 / (a_hi - a_lo).max(1) as f32 * 0.35;
            let w = band_texture_score(pp, y, strip_h) + edge;
            if w > best_w { best_w = w; best_a = y; }
        }
        (best_a, band_texture_score(pp, best_a, strip_h))
    };
    let (mut best_anchor, mut best_tex) = pick_anchor(pref_lo, pref_hi);
    if best_tex < 2.2 { (best_anchor, best_tex) = pick_anchor(lo, hi); }
    if best_tex < 2.2 { return None; }

    let min_dy = 4usize;
    let max_dy = (if downward { best_anchor.saturating_sub(st) } else { sb.saturating_sub(best_anchor + strip_h) }).min((active_h * 82) / 100);
    if max_dy <= min_dy + 4 { return None; }

    let eval_luma = |dy: usize, step: usize| -> f32 {
        let ny0 = if downward { best_anchor - dy } else { best_anchor + dy };
        let (mut sum, mut cnt) = (0.0f32, 0u32);
        for r in (0..strip_h).step_by(step) { sum += profile_row_mad(pp, best_anchor + r, pn, ny0 + r); cnt += 1; }
        if cnt == 0 { 255.0 } else { sum / cnt as f32 }
    };

    let mut cands: Vec<(usize, f32)> = (min_dy..=max_dy).step_by(2).map(|dy| (dy, eval_luma(dy, (strip_h / 14).max(2)))).collect();
    cands.sort_by(|a, b| a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal));
    let mut seeds = Vec::new();
    for (dy, err) in cands {
        if err > 18.0 && !seeds.is_empty() { break; }
        if seeds.iter().all(|&s: &usize| s.abs_diff(dy) >= 10) {
            seeds.push(dy);
            if seeds.len() >= 4 { break; }
        }
    }

    let mut matches = Vec::new();
    for seed in seeds {
        let (best_dy, best_err) = (seed.saturating_sub(3).max(min_dy)..=(seed + 3).min(max_dy))
            .map(|c| (c, eval_luma(c, 1)))
            .min_by(|a, b| a.1.partial_cmp(&b.1).unwrap_or(std::cmp::Ordering::Equal))
            .unwrap_or((seed, f32::MAX));
        if best_err > 8.5 { continue; }
        let ny0 = if downward { best_anchor - best_dy } else { best_anchor + best_dy };
        let ncc = strip_ncc(pp, best_anchor, pn, ny0, strip_h, 2);
        if ncc < 0.88 { continue; }
        let (op, on) = if downward { (scroll_top + best_dy as u32, scroll_top) } else { (scroll_top, scroll_top + best_dy as u32) };
        if let Some((ov_mad, good)) = verify_full_overlap(prev, next, op, on, active_h.saturating_sub(best_dy) as u32, cols) {
            if ov_mad <= 7.8 && good >= 0.82 {
                matches.push(DirMatch { dy: best_dy as u32, score: ov_mad + (1.0 - ncc) * 20.0 });
            }
        }
    }
    matches.sort_by(|a, b| a.score.partial_cmp(&b.score).unwrap_or(std::cmp::Ordering::Equal));
    let best = *matches.first()?;
    for other in matches.iter().skip(1) {
        if other.dy < best.dy && other.score <= best.score + 0.65 { return Some(*other); }
    }
    Some(best)
}

pub fn find_bidirectional_scroll_delta(prev: &RgbaImage, next: &RgbaImage) -> Option<ScrollMatch> {
    find_bidirectional_scroll_delta_in_x(prev, next, None)
}

fn find_bidirectional_scroll_delta_in_x(prev: &RgbaImage, next: &RgbaImage, x_range: Option<(u32, u32)>) -> Option<ScrollMatch> {
    let (w, h) = prev.dimensions();
    if (w, h) != next.dimensions() || h < 48 || w < 24 { return None; }
    let (rx0, rx1) = x_range.unwrap_or((0, w));
    let cols = sample_columns_in_range(rx0, rx1);
    if cols.is_empty() { return None; }
    let (pp, pn) = (build_profile(prev, &cols), build_profile(next, &cols));

    let (ms, me) = (h as usize / 6, h as usize * 5 / 6);
    let mid_rows: Vec<usize> = (ms..me).step_by(((me - ms) / 20).max(1)).collect();
    if !mid_rows.is_empty() && mid_rows.iter().map(|&y| profile_row_mad(&pp, y, &pn, y)).sum::<f32>() / (mid_rows.len() as f32) < 1.6 {
        return None;
    }

    let mut sticky_top = (0..(h as usize * 20) / 100).take_while(|&y| profile_row_mad(&pp, y, &pn, y) < 1.5).count();
    if sticky_top > 0 && band_texture_score(&pp, 0, sticky_top) < 1.2 { sticky_top = 0; }
    let mut sticky_bottom = (0..(h as usize * 16) / 100).take_while(|&i| profile_row_mad(&pp, h as usize - 1 - i, &pn, h as usize - 1 - i) < 1.5).count();
    if sticky_bottom > 0 && band_texture_score(&pp, h as usize - sticky_bottom, sticky_bottom) < 1.2 { sticky_bottom = 0; }

    let (st, sb) = (sticky_top as u32, h.saturating_sub(sticky_bottom as u32));
    if sb <= st + 48 { return None; }
    let down = search_direction(prev, next, &pp, &pn, st, sb, &cols, true);
    let up = search_direction(prev, next, &pp, &pn, st, sb, &cols, false);
    let signed_dy = match (down, up) {
        (Some(d), Some(u)) => if d.score <= u.score { d.dy as i32 } else { -(u.dy as i32) },
        (Some(d), None) => d.dy as i32,
        (None, Some(u)) => -(u.dy as i32),
        (None, None) => return None,
    };
    Some(ScrollMatch { signed_dy, sticky_top: st, sticky_bottom: sticky_bottom as u32 })
}

#[inline]
fn copy_rows(src: &RgbaImage, src_y: u32, dst: &mut [u8], dst_y: u32, rows: u32, w: u32) {
    if rows == 0 || w == 0 { return; }
    let rb = w as usize * 4;
    let len = rows as usize * rb;
    dst[dst_y as usize * rb..dst_y as usize * rb + len].copy_from_slice(&src.as_raw()[src_y as usize * rb..src_y as usize * rb + len]);
}

pub fn prepend_top_rows(stitched: &RgbaImage, prev_st: u32, next: &RgbaImage, prepend_dy: u32, next_st: u32) -> Option<RgbaImage> {
    let (w, hn) = (stitched.width(), next.height());
    if w != next.width() || prepend_dy == 0 || next_st + prepend_dy > hn { return None; }
    let tail_start = prev_st.min(stitched.height());
    let tail_h = stitched.height().saturating_sub(tail_start);
    let total_h = next_st + prepend_dy + tail_h;
    if total_h > MAX_STITCHED_HEIGHT { return None; }
    let mut raw = vec![0u8; w as usize * total_h as usize * 4];
    copy_rows(next, 0, &mut raw, 0, next_st + prepend_dy, w);
    copy_rows(stitched, tail_start, &mut raw, next_st + prepend_dy, tail_h, w);
    RgbaImage::from_raw(w, total_h, raw)
}

fn append_bottom_rows_in_place(stitched: &mut RgbaImage, prev_sb: u32, next: &RgbaImage, append_dy: u32, next_sb: u32) -> bool {
    let (w, hn) = (stitched.width(), next.height());
    if w != next.width() || append_dy == 0 || append_dy >= hn { return false; }
    let (keep_h, scroll_b) = (stitched.height().saturating_sub(prev_sb), hn.saturating_sub(next_sb));
    let total_h = keep_h + append_dy + next_sb;
    if scroll_b < append_dy || total_h > MAX_STITCHED_HEIGHT { return false; }
    let rb = w as usize * 4;
    let mut raw = std::mem::replace(stitched, RgbaImage::new(1, 1)).into_raw();
    raw.truncate(keep_h as usize * rb);
    raw.reserve((append_dy + next_sb) as usize * rb);
    let src = next.as_raw();
    let app_start = (scroll_b - append_dy) as usize * rb;
    let app_end = app_start + append_dy as usize * rb;
    raw.extend_from_slice(&src[app_start..app_end]);
    if next_sb > 0 {
        let sb_start = scroll_b as usize * rb;
        let sb_end = sb_start + next_sb as usize * rb;
        raw.extend_from_slice(&src[sb_start..sb_end]);
    }
    if let Some(updated) = RgbaImage::from_raw(w, total_h, raw) {
        *stitched = updated;
        return true;
    }
    false
}

#[inline]
fn rgb_l1(a: [u8; 3], b: [u8; 3]) -> u32 {
    (a[0] as i32 - b[0] as i32).unsigned_abs()
        + (a[1] as i32 - b[1] as i32).unsigned_abs()
        + (a[2] as i32 - b[2] as i32).unsigned_abs()
}

#[inline]
fn pixel_rgb(img: &RgbaImage, x: u32, y: u32) -> [u8; 3] {
    let p = img.get_pixel(x, y).0;
    [p[0], p[1], p[2]]
}

fn column_track_rgb(img: &RgbaImage, x: u32, y0: u32, y1: u32) -> [u8; 3] {
    let h = y1.saturating_sub(y0) as usize;
    if h == 0 || x >= img.width() { return [0, 0, 0]; }
    let mut rs = [0u8; 48];
    let mut gs = [0u8; 48];
    let mut bs = [0u8; 48];
    let n = h.min(48);
    for i in 0..n {
        let y = y0 + ((i * (h - 1)) / n.saturating_sub(1).max(1)) as u32;
        let rgb = pixel_rgb(img, x, y);
        rs[i] = rgb[0]; gs[i] = rgb[1]; bs[i] = rgb[2];
    }
    rs[..n].sort_unstable();
    gs[..n].sort_unstable();
    bs[..n].sort_unstable();
    [rs[n / 2], gs[n / 2], bs[n / 2]]
}

fn detect_scrollbar_band(prev: &RgbaImage, next: &RgbaImage, st: u32, sb: u32, signed_dy: i32, pane_x1: u32) -> Option<(u32, u32)> {
    let (w, h) = prev.dimensions();
    let right = pane_x1.min(w);
    if (w, h) != next.dimensions() || right < 64 || sb <= st + 48 || signed_dy == 0 { return None; }
    let active_h = (sb - st) as usize;
    let max_sb_w = (right / 10).clamp(18, 48);
    let scan_x0 = right.saturating_sub(max_sb_w);
    let mut flags = vec![false; (right - scan_x0) as usize];
    let mut bgs = vec![[0u8; 3]; (right - scan_x0) as usize];

    for x in scan_x0..right {
        let idx = (x - scan_x0) as usize;
        let bg = column_track_rgb(next, x, st, sb);
        bgs[idx] = bg;
        let bg_prev = column_track_rgb(prev, x, st, sb);
        if rgb_l1(bg, bg_prev) > 24 { continue; }

        let (mut bg_next, mut th_prev, mut th_next) = (0usize, 0usize, 0usize);
        let (mut prev_y_sum, mut next_y_sum) = (0f64, 0f64);
        let (mut runs_prev, mut runs_next, mut in_prev, mut in_next) = (0u32, 0u32, false, false);
        let (mut shift_err, mut static_err, mut cmp_cnt) = (0u64, 0u64, 0u64);

        for y in st..sb {
            let pp = pixel_rgb(prev, x, y);
            let np = pixel_rgb(next, x, y);
            let dp = rgb_l1(pp, bg);
            let dn = rgb_l1(np, bg);
            if dn <= 24 { bg_next += 1; }
            let is_tp = dp >= 36;
            let is_tn = dn >= 36;
            if is_tp {
                th_prev += 1; prev_y_sum += y as f64;
                if !in_prev { runs_prev += 1; in_prev = true; }
            } else { in_prev = false; }
            if is_tn {
                th_next += 1; next_y_sum += y as f64;
                if !in_next { runs_next += 1; in_next = true; }
            } else { in_next = false; }

            let ny = y as i32 - signed_dy;
            if ny >= st as i32 && ny < sb as i32 {
                let np_shifted = pixel_rgb(next, x, ny as u32);
                let is_t_shifted = rgb_l1(np_shifted, bg) >= 36;
                if is_tp || is_t_shifted {
                    shift_err += rgb_l1(pp, np_shifted) as u64;
                    static_err += rgb_l1(pp, np) as u64;
                    cmp_cnt += 1;
                }
            }
        }

        let bg_frac = bg_next as f64 / active_h as f64;
        let max_th_frac = th_prev.max(th_next) as f64 / active_h as f64;
        if bg_frac < 0.38 || max_th_frac < 0.03 || max_th_frac > 0.55 || cmp_cnt < 4 { continue; }
        let dom_runs = if th_next >= th_prev { runs_next } else { runs_prev };
        if dom_runs == 0 || dom_runs > 2 { continue; }

        let mean_shift = shift_err as f64 / (cmp_cnt as f64 * 3.0);
        if mean_shift < 10.0 { continue; }
        if th_prev >= 6 && th_next >= 6 {
            let prev_c = prev_y_sum / th_prev as f64;
            let next_c = next_y_sum / th_next as f64;
            let moved_opposite_or_still = (next_c - prev_c) * (signed_dy as f64).signum() >= -(signed_dy.abs() as f64 * 0.35);
            if shift_err as f64 <= static_err as f64 * 1.15 && !moved_opposite_or_still { continue; }
        }
        flags[idx] = true;
    }

    let mut best: Option<(u32, u32)> = None;
    let mut i = 0usize;
    while i < flags.len() {
        if !flags[i] { i += 1; continue; }
        let start = i;
        let mut end = i;
        while end + 1 < flags.len() && (flags[end + 1] || (end + 2 < flags.len() && flags[end + 2])) {
            end += 1;
        }
        let cw = (end - start + 1) as u32;
        if (3..=34).contains(&cw) {
            best = Some((scan_x0 + start as u32, scan_x0 + end as u32 + 1));
        }
        i = end + 1;
    }
    let (mut x0, mut x1) = best?;
    let ref_bg = bgs[(x0 - scan_x0) as usize];
    if x0 > scan_x0 && rgb_l1(bgs[(x0 - 1 - scan_x0) as usize], ref_bg) <= 30 { x0 -= 1; }
    if x1 < right && rgb_l1(bgs[(x1 - scan_x0) as usize], ref_bg) <= 30 { x1 += 1; }
    Some((x0, x1))
}

fn clean_scrollbar_in_stitched(
    stitched: &mut RgbaImage,
    next_frame: &RgbaImage,
    band: (u32, u32),
    st: u32,
    sb: u32,
    new_vy: u32,
    overlap_y0: u32,
    overlap_y1: u32,
    fresh_y0: u32,
    fresh_y1: u32,
    stale_y0: u32,
    stale_y1: u32,
) {
    let (sw, sh) = stitched.dimensions();
    let (x0, x1) = (band.0.min(sw), band.1.min(sw));
    if x0 >= x1 || sb <= st { return; }

    for x in x0..x1 {
        let bg = column_track_rgb(next_frame, x, st, sb);
        let bg_px = image::Rgba([bg[0], bg[1], bg[2], 255]);

        for sy in stale_y0.min(sh)..stale_y1.min(sh) {
            if rgb_l1(pixel_rgb(stitched, x, sy), bg) >= 20 {
                stitched.put_pixel(x, sy, bg_px);
            }
        }
        for sy in overlap_y0.min(sh)..overlap_y1.min(sh) {
            let ny = sy.saturating_sub(new_vy);
            if ny >= next_frame.height() { continue; }
            let sp = pixel_rgb(stitched, x, sy);
            let np = pixel_rgb(next_frame, x, ny);
            let ds = rgb_l1(sp, bg);
            let dn = rgb_l1(np, bg);
            if ds >= 24 && dn >= 24 {
                stitched.put_pixel(x, sy, bg_px);
            } else if ds > dn + 12 {
                stitched.put_pixel(x, sy, *next_frame.get_pixel(x, ny));
            }
        }
        for sy in fresh_y0.min(sh)..fresh_y1.min(sh) {
            if rgb_l1(pixel_rgb(stitched, x, sy), bg) >= 20 {
                stitched.put_pixel(x, sy, bg_px);
            }
        }
    }
}

fn region_dominant_rgb(img: &RgbaImage, x0: u32, x1: u32, y0: u32, y1: u32) -> [u8; 3] {
    let (w, h) = (x1.saturating_sub(x0), y1.saturating_sub(y0));
    if w == 0 || h == 0 { return [0, 0, 0]; }
    let mut rs = Vec::with_capacity(64);
    let mut gs = Vec::with_capacity(64);
    let mut bs = Vec::with_capacity(64);
    let sx = (w / 8).max(1) as usize;
    let sy = (h / 8).max(1) as usize;
    for y in (y0..y1).step_by(sy) {
        for x in (x0..x1).step_by(sx) {
            let p = pixel_rgb(img, x, y);
            rs.push(p[0]); gs.push(p[1]); bs.push(p[2]);
        }
    }
    if rs.is_empty() { return [0, 0, 0]; }
    rs.sort_unstable(); gs.sort_unstable(); bs.sort_unstable();
    let mid = rs.len() / 2;
    [rs[mid], gs[mid], bs[mid]]
}

fn is_uniform_vertical_column(img: &RgbaImage, x: u32, y0: u32, y1: u32, med: [u8; 3]) -> bool {
    let h = y1.saturating_sub(y0);
    if h == 0 || x >= img.width() { return false; }
    let step = (h / 24).max(1) as usize;
    let (mut ok, mut cnt) = (0u32, 0u32);
    for y in (y0..y1).step_by(step) {
        if rgb_l1(pixel_rgb(img, x, y), med) <= 12 { ok += 1; }
        cnt += 1;
    }
    cnt > 0 && (ok as f32 / cnt as f32) >= 0.80
}

/// Strategy A for static side panes: keep the static side intact once at the top
/// (`0..first_h - sticky_bottom`), never repeat-slice it during scrolling, and extend
/// below using continuous vertical borders + dominant panel background color.
fn preserve_static_side_pane(
    stitched: &mut RgbaImage,
    next_frame: &RgbaImage,
    sx0: u32,
    sx1: u32,
    first_h: u32,
    sticky_bottom: u32,
    reset_top_from_next: bool,
) {
    let (sw, sh) = stitched.dimensions();
    let (x0, x1) = (sx0.min(sw), sx1.min(sw));
    if x0 >= x1 || sh <= first_h { return; }
    let body_end = first_h.saturating_sub(sticky_bottom).min(sh).min(next_frame.height());
    let new_body_end = sh.saturating_sub(sticky_bottom);
    if body_end == 0 || new_body_end <= body_end { return; }

    if reset_top_from_next {
        for y in 0..body_end {
            for x in x0..x1 {
                stitched.put_pixel(x, y, *next_frame.get_pixel(x, y));
            }
        }
    }

    let bottom_band_y0 = body_end.saturating_sub(14);
    let panel_bg = region_dominant_rgb(stitched, x0, x1, bottom_band_y0, body_end);
    for x in x0..x1 {
        let col_med = column_track_rgb(stitched, x, 0, body_end);
        let fill_rgb = if is_uniform_vertical_column(stitched, x, 0, body_end, col_med) {
            col_med
        } else {
            panel_bg
        };
        let fill_px = image::Rgba([fill_rgb[0], fill_rgb[1], fill_rgb[2], 255]);
        for y in body_end..new_body_end {
            stitched.put_pixel(x, y, fill_px);
        }
    }
    if sticky_bottom > 0 && next_frame.height() >= sticky_bottom {
        let src_start = next_frame.height() - sticky_bottom;
        for row in 0..sticky_bottom {
            for x in x0..x1 {
                stitched.put_pixel(x, new_body_end + row, *next_frame.get_pixel(x, src_start + row));
            }
        }
    }
}

fn boundary_seam_contrast(img: &RgbaImage, side_x: u32, pane_x: u32, y0: u32, y1: u32) -> f32 {
    let h = y1.saturating_sub(y0);
    if h == 0 || side_x >= img.width() || pane_x >= img.width() { return 0.0; }
    let step = (h / 24).max(1) as usize;
    let (mut sum, mut cnt) = (0u64, 0u32);
    for y in (y0..y1).step_by(step) {
        sum += rgb_l1(pixel_rgb(img, side_x, y), pixel_rgb(img, pane_x, y)) as u64;
        cnt += 1;
    }
    if cnt == 0 { 0.0 } else { sum as f32 / (cnt as f32 * 3.0) }
}

/// Strategy C finalizer: automatically crops narrow contrasting extraneous edges
/// (Strategy B, e.g. accidentally framed desktop strip <= 18% width with a crisp
/// contrasting seam) while preserving full UI sidebars and symmetric page margins (Strategy A).
fn finalize_stitched_image(s: &ScrollSession) -> RgbaImage {
    let (w, h) = s.stitched.dimensions();
    let Some((ax0, ax1)) = s.active_x_band else { return s.stitched.clone(); };
    if s.frame_count < 2 || ax1 <= ax0 || ax1 > w { return s.stitched.clone(); }

    let min_side = min_static_side_width(w);
    let max_crop_w = (w * 18) / 100;
    let left_w = ax0;
    let right_w = w.saturating_sub(ax1);
    let y0 = s.sticky_top.min(s.first_frame_h.saturating_sub(1));
    let y1 = s.first_frame_h.saturating_sub(s.sticky_bottom).max(y0 + 1).min(h);

    // Protect symmetric centered webpage margins (similar width & background on both sides)
    if left_w >= min_side && right_w >= min_side {
        let sym_tol = (w / 15).max(16);
        if left_w.abs_diff(right_w) <= sym_tol {
            let lbg = region_dominant_rgb(&s.stitched, 0, left_w, y0, y1);
            let rbg = region_dominant_rgb(&s.stitched, ax1, w, y0, y1);
            if rgb_l1(lbg, rbg) <= 24 {
                return s.stitched.clone();
            }
        }
    }

    let mut crop_x0 = 0u32;
    let mut crop_x1 = w;
    if left_w >= min_side && left_w <= max_crop_w {
        let side_x = ax0.saturating_sub(3);
        let pane_x = (ax0 + 3).min(ax1.saturating_sub(1));
        if boundary_seam_contrast(&s.stitched, side_x, pane_x, y0, y1) >= 32.0 {
            crop_x0 = ax0;
        }
    }
    if right_w >= min_side && right_w <= max_crop_w {
        let pane_x = ax1.saturating_sub(4).max(ax0);
        let side_x = (ax1 + 3).min(w.saturating_sub(1));
        if boundary_seam_contrast(&s.stitched, side_x, pane_x, y0, y1) >= 32.0 {
            crop_x1 = ax1;
        }
    }

    if crop_x0 == 0 && crop_x1 == w {
        return s.stitched.clone();
    }
    let cw = crop_x1.saturating_sub(crop_x0);
    if cw < 32 { return s.stitched.clone(); }
    image::imageops::crop_imm(&s.stitched, crop_x0, 0, cw, h).to_image()
}

fn apply_next_frame(s: &mut ScrollSession, next_frame: RgbaImage) -> Option<&'static str> {
    let w = next_frame.width();
    let (m, used_band) = if let Some(band) = s.active_x_band {
        (find_bidirectional_scroll_delta_in_x(&s.prev_frame, &next_frame, Some(band))?, Some(band))
    } else if let Some(detected) = detect_active_x_range(&s.prev_frame, &next_frame) {
        if let Some(dm) = find_bidirectional_scroll_delta_in_x(&s.prev_frame, &next_frame, Some(detected)) {
            (dm, Some(detected))
        } else {
            (find_bidirectional_scroll_delta(&s.prev_frame, &next_frame)?, None)
        }
    } else {
        (find_bidirectional_scroll_delta(&s.prev_frame, &next_frame)?, None)
    };
    if s.active_x_band.is_none() && used_band.is_some() {
        s.active_x_band = used_band;
    }

    let frame_h = next_frame.height() as i32;
    let old_vy = s.viewport_y;
    let new_vy = old_vy + m.signed_dy;
    let bottom_limit = s.stitched.height() as i32 - frame_h;
    let prev_st = if s.frame_count == 1 { m.sticky_top } else { s.sticky_top };
    let prev_sb = if s.frame_count == 1 { m.sticky_bottom } else { s.sticky_bottom };
    let (st, sb) = (m.sticky_top, next_frame.height().saturating_sub(m.sticky_bottom));

    let pane_right = s.active_x_band.map(|(_, x1)| x1).unwrap_or(w);
    if let Some((dx0, dx1)) = detect_scrollbar_band(&s.prev_frame, &next_frame, st, sb, m.signed_dy, pane_right) {
        let min_x = pane_right.saturating_sub((pane_right / 10).clamp(18, 48));
        s.scrollbar_band = Some(match s.scrollbar_band {
            Some((ax0, ax1)) => (ax0.min(dx0).max(min_x), ax1.max(dx1).min(pane_right)),
            None => (dx0, dx1),
        });
    }

    let min_side = min_static_side_width(w);
    if m.signed_dy > 0 && new_vy > bottom_limit {
        let append_dy = (new_vy - bottom_limit) as u32;
        if append_bottom_rows_in_place(&mut s.stitched, prev_sb, &next_frame, append_dy, m.sticky_bottom) {
            let final_vy = (s.stitched.height() as i32 - frame_h).max(0) as u32;
            if let Some(band) = s.scrollbar_band {
                let stale_y0 = (old_vy.max(0) as u32) + prev_st;
                let stale_y1 = final_vy + st;
                let overlap_y0 = final_vy + st;
                let fresh_y0 = final_vy + sb.saturating_sub(append_dy);
                let fresh_y1 = final_vy + sb;
                clean_scrollbar_in_stitched(
                    &mut s.stitched, &next_frame, band, st, sb, final_vy,
                    overlap_y0, fresh_y0, fresh_y0, fresh_y1, stale_y0, stale_y1,
                );
            }
            if let Some((ax0, ax1)) = s.active_x_band {
                if ax0 >= min_side {
                    preserve_static_side_pane(&mut s.stitched, &next_frame, 0, ax0, s.first_frame_h, m.sticky_bottom, false);
                }
                if w.saturating_sub(ax1) >= min_side {
                    preserve_static_side_pane(&mut s.stitched, &next_frame, ax1, w, s.first_frame_h, m.sticky_bottom, false);
                }
            }
            s.prev_frame = next_frame; s.viewport_y = final_vy as i32;
            s.sticky_top = m.sticky_top; s.sticky_bottom = m.sticky_bottom; s.frame_count += 1;
            return Some("down");
        }
    } else if m.signed_dy < 0 && new_vy < 0 {
        let prepend_dy = (-new_vy) as u32;
        if let Some(mut st_img) = prepend_top_rows(&s.stitched, prev_st, &next_frame, prepend_dy, m.sticky_top) {
            if let Some(band) = s.scrollbar_band {
                let fresh_y0 = st;
                let fresh_y1 = (st + prepend_dy).min(sb);
                let overlap_y0 = fresh_y1;
                let overlap_y1 = sb;
                let stale_y0 = sb;
                let stale_y1 = (sb + prepend_dy).min(st_img.height().saturating_sub(m.sticky_bottom));
                clean_scrollbar_in_stitched(
                    &mut st_img, &next_frame, band, st, sb, 0,
                    overlap_y0, overlap_y1, fresh_y0, fresh_y1, stale_y0, stale_y1,
                );
            }
            if let Some((ax0, ax1)) = s.active_x_band {
                if ax0 >= min_side {
                    preserve_static_side_pane(&mut st_img, &next_frame, 0, ax0, s.first_frame_h, m.sticky_bottom, true);
                }
                if w.saturating_sub(ax1) >= min_side {
                    preserve_static_side_pane(&mut st_img, &next_frame, ax1, w, s.first_frame_h, m.sticky_bottom, true);
                }
            }
            s.stitched = st_img; s.prev_frame = next_frame; s.viewport_y = 0;
            s.sticky_top = m.sticky_top; s.sticky_bottom = m.sticky_bottom; s.frame_count += 1;
            return Some("up");
        }
    } else if m.signed_dy != 0 {
        s.viewport_y = new_vy; s.prev_frame = next_frame;
    }
    None
}

pub fn start_scroll_capture(x: f64, y: f64, width: f64, height: f64) -> ScrollStepResult {
    let (rx, ry, rw, rh) = (x.round() as i32, y.round() as i32, (width.round() as i32).max(20), (height.round() as i32).max(48));
    match capture_region_image(rx, ry, rw, rh) {
        Ok(first) => {
            let (tw, th, preview_url, now) = (first.width(), first.height(), encode_preview_data_url(&first, "down"), unix_millis());
            let sid = format!("scroll-{now}");
            let sess = ScrollSession { x: rx, y: ry, width: rw, height: rh, first_frame_h: th, prev_frame: first.clone(), stitched: first, viewport_y: 0, sticky_top: 0, sticky_bottom: 0, active_x_band: None, scrollbar_band: None, frame_count: 1, last_preview_ms: now };
            if let Ok(mut map) = sessions().lock() { map.clear(); map.insert(sid.clone(), sess); }
            ScrollStepResult { ok: true, session_id: Some(sid), appended: true, direction: "none".into(), total_width: tw, total_height: th, frame_count: 1, preview_url, error: None }
        }
        Err(err) => ScrollStepResult::err(None, err),
    }
}

pub fn step_scroll_capture(session_id: &str) -> ScrollStepResult {
    let sid = Some(session_id.to_owned());
    let coords = match sessions().lock() {
        Ok(map) => match map.get(session_id) {
            Some(s) => (s.x, s.y, s.width, s.height),
            None => return ScrollStepResult::err(sid, "长截图会话已结束"),
        },
        Err(_) => return ScrollStepResult::err(sid, "长截图状态锁异常"),
    };
    let next_frame = match capture_region_image(coords.0, coords.1, coords.2, coords.3) {
        Ok(img) => img,
        Err(err) => return ScrollStepResult::err(sid, err),
    };
    let Ok(mut map) = sessions().lock() else { return ScrollStepResult::err(sid, "长截图状态锁异常"); };
    let Some(s) = map.get_mut(session_id) else { return ScrollStepResult::err(sid, "长截图会话已结束"); };
    let grew_dir = apply_next_frame(s, next_frame);
    let (appended, dir_str, now) = (grew_dir.is_some(), grew_dir.unwrap_or("none"), unix_millis());
    let preview_url = if appended && now.saturating_sub(s.last_preview_ms) >= 360 {
        s.last_preview_ms = now;
        encode_preview_data_url(&s.stitched, dir_str)
    } else { None };
    ScrollStepResult { ok: true, session_id: sid, appended, direction: dir_str.into(), total_width: s.stitched.width(), total_height: s.stitched.height(), frame_count: s.frame_count, preview_url, error: None }
}

pub fn trigger_scroll_step_async(session_id: &str) -> bool {
    let busy = step_busy_flag();
    if busy.swap(true, Ordering::AcqRel) { return false; }
    let (sid, busy_c) = (session_id.to_owned(), Arc::clone(busy));
    std::thread::spawn(move || {
        let res = step_scroll_capture(&sid);
        if let Ok(mut slot) = pending_step_slot().lock() { *slot = Some(res); }
        busy_c.store(false, Ordering::Release);
    });
    true
}

pub fn poll_scroll_step(session_id: &str) -> Option<ScrollStepResult> {
    let mut slot = pending_step_slot().lock().ok()?;
    slot.as_ref().and_then(|r| r.session_id.as_deref()).is_some_and(|s| s == session_id).then(|| slot.take()).flatten()
}

pub fn finish_scroll_capture(session_id: &str, save_dir: Option<&str>) -> ScrollFinishResult {
    let Some(s) = sessions().lock().ok().and_then(|mut m| m.remove(session_id)) else {
        return ScrollFinishResult::err(0, 0, "长截图会话不存在或已取消");
    };
    let final_img = finalize_stitched_image(&s);
    let (pw, ph) = final_img.dimensions();
    drop(s);
    if let Ok(mut slot) = pending_step_slot().lock() { *slot = None; }

    // Compact RGBA -> RGB in-place inside the existing buffer (0 extra bytes allocated!)
    let mut buf = final_img.into_raw();
    let px_count = (pw as usize) * (ph as usize);
    for i in 0..px_count {
        let src = i * 4;
        let dst = i * 3;
        buf[dst] = buf[src];
        buf[dst + 1] = buf[src + 1];
        buf[dst + 2] = buf[src + 2];
    }
    buf.truncate(px_count * 3);

    // Stream PNG directly to disk (no 10+ MB base64 string passed through QuickJS!)
    let target = if let Some(dir_str) = save_dir.filter(|d| !d.trim().is_empty()) {
        let dir = expand_tilde(dir_str);
        if let Err(e) = std::fs::create_dir_all(&dir) {
            drop(buf); release_os_allocator_memory();
            return ScrollFinishResult::err(pw, ph, format!("创建保存目录失败: {e}"));
        }
        dir.join(format!("tri-scroll-{}.png", unix_millis()))
    } else {
        crate::app_temp_dir().join(format!("tri-pin-scroll-{}.png", unix_millis()))
    };

    let encode_res = (|| -> Result<(), String> {
        let file = std::fs::File::create(&target).map_err(|e| format!("创建长截图文件失败: {e}"))?;
        let mut writer = std::io::BufWriter::with_capacity(256 * 1024, file);
        PngEncoder::new_with_quality(&mut writer, CompressionType::Fast, PngFilterType::Sub)
            .write_image(&buf, pw, ph, ColorType::Rgb8.into())
            .map_err(|e| format!("编码长截图 PNG 失败: {e}"))?;
        std::io::Write::flush(&mut writer).map_err(|e| format!("刷新长截图文件失败: {e}"))?;
        Ok(())
    })();
    drop(buf);
    release_os_allocator_memory();

    if let Err(err) = encode_res {
        let _ = std::fs::remove_file(&target);
        return ScrollFinishResult::err(pw, ph, err);
    }
    let file_url = path_to_file_url(&target);
    let saved_path = target.to_string_lossy().to_string();
    ScrollFinishResult { ok: true, data_url: None, saved_path: Some(saved_path), file_url: Some(file_url), pixel_width: pw, pixel_height: ph, error: None }
}

pub fn cancel_scroll_capture(session_id: &str) {
    if let Ok(mut map) = sessions().lock() { map.remove(session_id); }
    if let Ok(mut slot) = pending_step_slot().lock() { *slot = None; }
    release_os_allocator_memory();
}

#[cfg(test)]
mod tests {
    use super::*;

    fn make_long_document(w: u32, h: u32) -> RgbaImage {
        RgbaImage::from_fn(w, h, |x, y| {
            let s = y / 14;
            image::Rgba([((s * 37 + y * 3 + x / 8) % 230 + 20) as u8, ((s * 73 + y * 5 + (x * 2) / 9) % 220 + 25) as u8, ((s * 113 + (y * 7) / 2) % 210 + 30) as u8, 255])
        })
    }

    fn slice_viewport(doc: &RgbaImage, scroll_y: u32, view_h: u32, sticky: u32) -> RgbaImage {
        let w = doc.width();
        RgbaImage::from_fn(w, view_h, |x, y| {
            if x >= w - 10 {
                if y >= scroll_y / 3 && y < scroll_y / 3 + 30 { image::Rgba([140, 140, 150, 255]) } else { image::Rgba([40, 42, 54, 255]) }
            } else { *doc.get_pixel(x, if y < sticky { y } else { scroll_y + y }) }
        })
    }

    fn make_session(first: RgbaImage) -> ScrollSession {
        ScrollSession { x: 0, y: 0, width: first.width() as i32, height: first.height() as i32, first_frame_h: first.height(), prev_frame: first.clone(), stitched: first, viewport_y: 0, sticky_top: 0, sticky_bottom: 0, active_x_band: None, scrollbar_band: None, frame_count: 1, last_preview_ms: 0 }
    }

    #[test]
    fn stitches_downward_and_upward_frames_without_duplicates() {
        let doc = make_long_document(240, 900);
        let f0 = slice_viewport(&doc, 200, 260, 28);
        let mut sess = make_session(f0.clone());
        assert_eq!(apply_next_frame(&mut sess, f0), None);
        assert_eq!(sess.stitched.height(), 260);
        assert_eq!(apply_next_frame(&mut sess, slice_viewport(&doc, 290, 260, 28)), Some("down"));
        assert!((sess.stitched.height() as i32 - 350).abs() <= 2);
        let h_before = sess.stitched.height();
        assert_eq!(apply_next_frame(&mut sess, slice_viewport(&doc, 250, 260, 28)), None);
        assert_eq!(sess.stitched.height(), h_before);
        assert_eq!(apply_next_frame(&mut sess, slice_viewport(&doc, 130, 260, 28)), Some("up"));
        assert!((sess.stitched.height() as i32 - (h_before as i32 + 70)).abs() <= 3);
    }

    #[test]
    fn stitches_pure_upward_chat_scroll_cleanly() {
        let doc = make_long_document(240, 800);
        let mut sess = make_session(slice_viewport(&doc, 400, 260, 24));
        assert_eq!(apply_next_frame(&mut sess, slice_viewport(&doc, 310, 260, 24)), Some("up"));
        assert!((sess.stitched.height() as i32 - 350).abs() <= 2);
        assert_eq!(apply_next_frame(&mut sess, slice_viewport(&doc, 220, 260, 24)), Some("up"));
        assert!((sess.stitched.height() as i32 - 440).abs() <= 3);
    }

    #[test]
    fn rejects_non_overlapping_jump_instead_of_duplicating_frame() {
        let doc = make_long_document(240, 1200);
        let mut sess = make_session(slice_viewport(&doc, 0, 260, 0));
        assert_eq!(apply_next_frame(&mut sess, slice_viewport(&doc, 600, 260, 0)), None);
        assert_eq!(sess.stitched.height(), 260);
    }

    #[test]
    fn removes_repeating_right_scrollbar_without_altering_content() {
        let doc = make_long_document(240, 1000);
        let mut sess = make_session(slice_viewport(&doc, 0, 260, 20));
        for scroll_y in [90, 180, 270, 360] {
            assert_eq!(apply_next_frame(&mut sess, slice_viewport(&doc, scroll_y, 260, 20)), Some("down"), "failed at scroll_y={scroll_y}");
        }
        assert!(sess.scrollbar_band.is_some(), "should detect right-edge vertical scrollbar");
        let track = [40u8, 42, 54];
        let mut thumb_pixels = 0usize;
        for y in 20..sess.stitched.height() {
            for x in 230..240 {
                if rgb_l1(pixel_rgb(&sess.stitched, x, y), track) >= 24 { thumb_pixels += 1; }
            }
        }
        assert_eq!(thumb_pixels, 0, "stitched image should contain no repeating scrollbar thumbs");
    }

    #[test]
    fn leaves_right_edge_intact_when_no_scrollbar_present() {
        let doc = make_long_document(240, 900);
        let slice_no_sb = |sy: u32| RgbaImage::from_fn(240, 260, |x, y| *doc.get_pixel(x, sy + y));
        let mut sess = make_session(slice_no_sb(0));
        assert_eq!(apply_next_frame(&mut sess, slice_no_sb(90)), Some("down"));
        assert_eq!(apply_next_frame(&mut sess, slice_no_sb(180)), Some("down"));
        assert_eq!(sess.scrollbar_band, None, "must not false-positive when real content fills right edge");
    }

    #[test]
    fn stitches_left_scroll_right_static_panel_without_repeating_right_side() {
        let doc = make_long_document(200, 1000);
        let panel_bg = image::Rgba([244, 246, 250, 255]);
        let badge = image::Rgba([220, 60, 80, 255]);
        let divider = image::Rgba([190, 196, 208, 255]);
        let frame_at = |sy: u32| {
            RgbaImage::from_fn(400, 260, |x, y| {
                if x < 200 {
                    *doc.get_pixel(x, sy + y)
                } else if x == 200 {
                    divider
                } else if (230..360).contains(&x) && (180..220).contains(&y) {
                    badge // bright static card near bottom of right panel
                } else {
                    panel_bg
                }
            })
        };
        let mut sess = make_session(frame_at(0));
        assert_eq!(apply_next_frame(&mut sess, frame_at(90)), Some("down"));
        assert_eq!(apply_next_frame(&mut sess, frame_at(180)), Some("down"));
        assert!(sess.active_x_band.is_some(), "should detect left scrolling pane");
        assert!((sess.stitched.height() as i32 - 440).abs() <= 3);
        let out = finalize_stitched_image(&sess);
        assert_eq!(out.width(), 400, "50% static UI panel should be kept via Strategy A, not cropped");
        // Badge appears at original top position y=200, NOT repeated below y=260
        assert_eq!(*out.get_pixel(280, 200), badge);
        for y in 260..out.height() {
            assert_eq!(*out.get_pixel(280, y), panel_bg, "static panel must extend cleanly without ghost repetition at y={y}");
        }
        // Vertical divider stays continuous all the way down
        assert_eq!(*out.get_pixel(200, out.height() - 10), divider);
    }

    #[test]
    fn stitches_right_scroll_left_static_sidebar_cleanly() {
        let doc = make_long_document(280, 1000);
        let side_bg = image::Rgba([30, 32, 42, 255]);
        let item_bar = image::Rgba([90, 160, 250, 255]);
        let frame_at = |sy: u32| {
            RgbaImage::from_fn(400, 260, |x, y| {
                if x < 120 {
                    if (20..100).contains(&x) && (190..210).contains(&y) { item_bar } else { side_bg }
                } else {
                    *doc.get_pixel(x - 120, sy + y)
                }
            })
        };
        let mut sess = make_session(frame_at(0));
        assert_eq!(apply_next_frame(&mut sess, frame_at(85)), Some("down"));
        assert_eq!(apply_next_frame(&mut sess, frame_at(170)), Some("down"));
        let out = finalize_stitched_image(&sess);
        assert_eq!(out.width(), 400, "30% left sidebar should be kept intact via Strategy A");
        assert_eq!(*out.get_pixel(50, 200), item_bar);
        assert_eq!(*out.get_pixel(50, out.height() - 20), side_bg);
    }

    #[test]
    fn auto_crops_narrow_contrasting_extraneous_edge() {
        let doc = make_long_document(352, 900);
        let desktop_edge = image::Rgba([250, 248, 240, 255]);
        let frame_at = |sy: u32| {
            RgbaImage::from_fn(400, 260, |x, y| {
                if x < 352 {
                    // Dark theme scrolling pane
                    let p = doc.get_pixel(x, sy + y).0;
                    image::Rgba([p[0] / 4, p[1] / 4, p[2] / 4, 255])
                } else {
                    desktop_edge // 12% bright extraneous edge outside dark window
                }
            })
        };
        let mut sess = make_session(frame_at(0));
        assert_eq!(apply_next_frame(&mut sess, frame_at(90)), Some("down"));
        assert_eq!(apply_next_frame(&mut sess, frame_at(180)), Some("down"));
        let out = finalize_stitched_image(&sess);
        assert!(out.width() <= 356, "narrow contrasting 12% extraneous edge should be auto-cropped (got {})", out.width());
    }

    #[test]
    fn keeps_symmetric_page_margins_without_false_crop() {
        let doc = make_long_document(304, 900);
        let page_white = image::Rgba([255, 255, 255, 255]);
        let frame_at = |sy: u32| {
            RgbaImage::from_fn(400, 260, |x, y| {
                if x < 48 || x >= 352 { page_white } else { *doc.get_pixel(x - 48, sy + y) }
            })
        };
        let mut sess = make_session(frame_at(0));
        assert_eq!(apply_next_frame(&mut sess, frame_at(90)), Some("down"));
        assert_eq!(apply_next_frame(&mut sess, frame_at(180)), Some("down"));
        let out = finalize_stitched_image(&sess);
        assert_eq!(out.width(), 400, "symmetric webpage margins must not be cropped");
    }

    #[test]
    fn golden_sticky_header_and_footer_match_ground_truth_pixels() {
        let doc = make_long_document(260, 960);
        let header_h = 32u32;
        let footer_h = 28u32;
        let vp_h = 260u32;
        let header_px = image::Rgba([28, 30, 40, 255]);
        let footer_px = image::Rgba([34, 38, 52, 255]);
        let frame_at = |sy: u32| {
            RgbaImage::from_fn(260, vp_h, |x, y| {
                if y < header_h {
                    if (12..80).contains(&x) && (10..22).contains(&y) { image::Rgba([120, 190, 255, 255]) } else { header_px }
                } else if y >= vp_h - footer_h {
                    if (90..170).contains(&x) && (vp_h - 18..vp_h - 8).contains(&y) { image::Rgba([80, 250, 123, 255]) } else { footer_px }
                } else {
                    *doc.get_pixel(x, sy + (y - header_h))
                }
            })
        };

        let mut sess = make_session(frame_at(0));
        for sy in [80, 160, 240, 320] {
            assert_eq!(apply_next_frame(&mut sess, frame_at(sy)), Some("down"), "sticky header+footer failed at sy={sy}");
        }
        let out = finalize_stitched_image(&sess);
        let expected_h = vp_h + 320;
        assert!((out.height() as i32 - expected_h as i32).abs() <= 4, "expected height ~{expected_h}, got {}", out.height());

        // Verify interior scrolled content matches ground truth doc with MAE < 2.0
        let content_h = (out.height() - header_h - footer_h).min(doc.height());
        let mut diff_sum = 0u64;
        let mut samples = 0u64;
        for y in (0..content_h).step_by(4) {
            for x in (10..250).step_by(4) {
                let got = pixel_rgb(&out, x, header_h + y);
                let exp = pixel_rgb(&doc, x, y);
                diff_sum += rgb_l1(got, exp) as u64;
                samples += 3;
            }
        }
        let mae = diff_sum as f64 / samples.max(1) as f64;
        assert!(mae < 2.0, "golden sticky-header+footer MAE too high: {mae:.2}");
    }

    #[test]
    fn golden_solid_blank_page_does_not_corrupt_or_duplicate() {
        let blank = RgbaImage::from_pixel(240, 260, image::Rgba([248, 249, 252, 255]));
        let mut sess = make_session(blank.clone());
        assert_eq!(apply_next_frame(&mut sess, blank.clone()), None);
        assert_eq!(sess.stitched.height(), 260);
    }

    #[test]
    fn maps_logical_region_to_hidpi_and_secondary_monitor_pixels() {
        // Secondary 1.5x HiDPI display placed to the right of a 1920px primary (mx_px = 1920 -> dx_logical = 1280)
        assert!(monitor_contains_logical_point(1400.0, 200.0, 1920, 0, 2880, 1620, 1.5));
        assert!(!monitor_contains_logical_point(400.0, 200.0, 1920, 0, 2880, 1620, 1.5));
        let (rx, ry, rw, rh) = logical_region_to_monitor_pixels(1380, 100, 400, 300, 1920, 0, 2880, 1620, 1.5);
        assert_eq!((rx, ry, rw, rh), (150, 150, 600, 450));

        // Left negative secondary display at 2.0x scale (mx_px = -2560 -> dx_logical = -1280)
        assert!(monitor_contains_logical_point(-600.0, 300.0, -2560, 0, 2560, 1440, 2.0));
        let (rx2, ry2, rw2, rh2) = logical_region_to_monitor_pixels(-1180, 50, 200, 150, -2560, 0, 2560, 1440, 2.0);
        assert_eq!((rx2, ry2, rw2, rh2), (200, 100, 400, 300));
    }
}
