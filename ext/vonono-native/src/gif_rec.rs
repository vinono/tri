//! Pure-Rust zero-dependency region screen-to-GIF recorder & streaming encoder for TRI.
//! Works natively across macOS (ScreenCaptureKit / CoreGraphics), Windows (DXGI/GDI via xcap),
//! and Linux (X11 + Wayland PipeWire via xcap) without requiring external `ffmpeg`.

use crate::{expand_tilde, path_to_file_url, unix_millis};
use image::codecs::gif::{GifEncoder, Repeat};
use image::{Delay, Frame, RgbaImage};
use serde::Serialize;
use std::fs::File;
use std::io::BufWriter;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{mpsc, Arc, Mutex, OnceLock};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

const MAX_RECORD_SECONDS: u32 = 60;
const MAX_GIF_WIDTH: u32 = 800;
const MAX_GIF_FRAMES: usize = 450;

struct GifSession {
    stop_flag: Arc<AtomicBool>,
    cancel_flag: Arc<AtomicBool>,
    capture_thread: Option<JoinHandle<Result<EncodedGifMeta, String>>>,
    temp_gif_path: PathBuf,
    width: i32,
    height: i32,
    started_at: Instant,
}

#[derive(Debug, Clone)]
struct EncodedGifMeta {
    frame_count: usize,
    out_width: u32,
    out_height: u32,
}

static GIF_SESSION: OnceLock<Mutex<Option<GifSession>>> = OnceLock::new();
static GIF_ENCODE_SLOT: OnceLock<Mutex<Option<Option<GifFinishResult>>>> = OnceLock::new();

fn session_slot() -> &'static Mutex<Option<GifSession>> {
    GIF_SESSION.get_or_init(|| Mutex::new(None))
}
fn encode_slot() -> &'static Mutex<Option<Option<GifFinishResult>>> {
    GIF_ENCODE_SLOT.get_or_init(|| Mutex::new(None))
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GifPollResult {
    pub done: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub result: Option<GifFinishResult>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GifStartResult {
    pub ok: bool,
    pub fps: u32,
    pub max_seconds: u32,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}
impl GifStartResult {
    #[allow(dead_code)]
    fn err(fps: u32, msg: impl Into<String>) -> Self {
        Self { ok: false, fps, max_seconds: MAX_RECORD_SECONDS, error: Some(msg.into()) }
    }
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GifFinishResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub saved_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file_url: Option<String>,
    pub size_bytes: u64,
    pub duration_ms: u64,
    pub width: i32,
    pub height: i32,
    pub copied_file: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}
impl GifFinishResult {
    fn err(duration_ms: u64, width: i32, height: i32, msg: impl Into<String>) -> Self {
        Self { duration_ms, width, height, error: Some(msg.into()), ..Default::default() }
    }
}

/// Computes downscaled target dimensions while preserving aspect ratio.
pub fn compute_gif_dimensions(src_w: u32, src_h: u32, max_width: u32) -> (u32, u32) {
    let w = src_w.max(1);
    let h = src_h.max(1);
    let cap = max_width.clamp(120, 1440);
    if w <= cap {
        return (w, h);
    }
    let scale = cap as f64 / w as f64;
    (cap, ((h as f64 * scale).round() as u32).max(1))
}

fn downscale_gif_frame(img: RgbaImage, max_width: u32) -> RgbaImage {
    let (tw, th) = compute_gif_dimensions(img.width(), img.height(), max_width);
    if tw == img.width() && th == img.height() {
        img
    } else {
        image::imageops::resize(&img, tw, th, image::imageops::FilterType::Triangle)
    }
}

/// Fast strided comparison to deduplicate consecutive static frames without full scan overhead.
pub fn frames_nearly_identical(a: &RgbaImage, b: &RgbaImage) -> bool {
    if a.dimensions() != b.dimensions() {
        return false;
    }
    let ra = a.as_raw();
    let rb = b.as_raw();
    let total_px = (a.width() as usize) * (a.height() as usize);
    if total_px == 0 {
        return true;
    }
    let step = (total_px / 1024).max(1);
    let mut changed = 0usize;
    let mut checked = 0usize;
    let mut i = 0usize;
    while i < total_px {
        let off = i * 4;
        let diff = (ra[off] as i32 - rb[off] as i32).abs()
            + (ra[off + 1] as i32 - rb[off + 1] as i32).abs()
            + (ra[off + 2] as i32 - rb[off + 2] as i32).abs();
        if diff > 12 {
            changed += 1;
            if changed > 4 {
                return false;
            }
        }
        checked += 1;
        i += step;
    }
    checked > 0 && changed <= 4
}

/// Pure-Rust animated GIF encoder with frame deduplication and NeuQuant palette quantization.
#[cfg_attr(not(test), allow(dead_code))]
pub fn encode_rgba_frames_to_gif(frames: &[(RgbaImage, u32)], out_path: &Path, max_width: u32) -> Result<(usize, u32, u32), String> {
    if frames.is_empty() {
        return Err("没有可编码的视频帧".into());
    }
    let file = File::create(out_path).map_err(|e| format!("创建 GIF 文件失败: {e}"))?;
    let mut writer = BufWriter::new(file);
    let mut encoder = GifEncoder::new_with_speed(&mut writer, 10);
    encoder.set_repeat(Repeat::Infinite).map_err(|e| format!("设置 GIF 循环失败: {e}"))?;

    let mut written = 0usize;
    let mut out_w = 0u32;
    let mut out_h = 0u32;
    let mut pending: Option<(RgbaImage, u32)> = None;

    for (raw_img, delay_ms) in frames {
        let scaled = downscale_gif_frame(raw_img.clone(), max_width);
        let d_ms = (*delay_ms).clamp(20, 5000);
        if let Some((ref prev_img, ref mut prev_delay)) = pending {
            if frames_nearly_identical(prev_img, &scaled) && *prev_delay < 3000 {
                *prev_delay = (*prev_delay + d_ms).min(4000);
                continue;
            }
        }
        if let Some((prev_img, prev_delay)) = pending.take() {
            out_w = prev_img.width();
            out_h = prev_img.height();
            let frame = Frame::from_parts(prev_img, 0, 0, Delay::from_numer_denom_ms(prev_delay, 1));
            encoder.encode_frame(frame).map_err(|e| format!("编码 GIF 帧失败: {e}"))?;
            written += 1;
        }
        pending = Some((scaled, d_ms));
    }
    if let Some((last_img, last_delay)) = pending.take() {
        out_w = last_img.width();
        out_h = last_img.height();
        let frame = Frame::from_parts(last_img, 0, 0, Delay::from_numer_denom_ms(last_delay, 1));
        encoder.encode_frame(frame).map_err(|e| format!("编码 GIF 尾帧失败: {e}"))?;
        written += 1;
    }
    drop(encoder);
    Ok((written, out_w, out_h))
}

#[cfg(target_os = "macos")]
unsafe extern "C" {
    fn vonono_copy_file_to_clipboard(utf8_path: *const std::os::raw::c_char) -> bool;
    fn vonono_copy_image_file_to_clipboard(utf8_path: *const std::os::raw::c_char) -> bool;
}

pub fn copy_image_file_to_clipboard(path: &Path) -> bool {
    if !path.exists() {
        return false;
    }
    #[cfg(target_os = "macos")]
    {
        if let Ok(cp) = std::ffi::CString::new(path.to_string_lossy().as_bytes()) {
            return unsafe { vonono_copy_image_file_to_clipboard(cp.as_ptr()) };
        }
        false
    }
    #[cfg(target_os = "windows")]
    {
        let esc = path.to_string_lossy().replace('\'', "''");
        let ps = format!(
            "Add-Type -AssemblyName System.Windows.Forms; Add-Type -AssemblyName System.Drawing; $img = [System.Drawing.Image]::FromFile('{esc}'); try {{ [System.Windows.Forms.Clipboard]::SetImage($img) }} finally {{ $img.Dispose() }}"
        );
        Command::new("powershell")
            .args(["-NoProfile", "-STA", "-Command", &ps])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map(|s| s.success())
            .unwrap_or(false)
    }
    #[cfg(target_os = "linux")]
    {
        let Ok(bytes) = std::fs::read(path) else { return false };
        use std::io::Write;
        for (bin, args) in [
            ("wl-copy", ["--type", "image/png"].as_slice()),
            ("xclip", ["-selection", "clipboard", "-t", "image/png"].as_slice()),
        ] {
            if let Ok(mut ch) = Command::new(bin)
                .args(args)
                .stdin(Stdio::piped())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .spawn()
            {
                if let Some(ref mut s) = ch.stdin {
                    let _ = s.write_all(&bytes);
                }
                if ch.wait().map(|s| s.success()).unwrap_or(false) {
                    return true;
                }
            }
        }
        false
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
    {
        let _ = path;
        false
    }
}

pub fn copy_file_to_clipboard(path: &Path) -> bool {
    if !path.exists() {
        return false;
    }
    #[cfg(target_os = "macos")]
    {
        if let Ok(cp) = std::ffi::CString::new(path.to_string_lossy().as_bytes()) {
            if unsafe { vonono_copy_file_to_clipboard(cp.as_ptr()) } {
                return true;
            }
        }
        let esc = path.to_string_lossy().replace('\\', "\\\\").replace('"', "\\\"");
        Command::new("/usr/bin/osascript")
            .args(["-e", &format!("set the clipboard to (POSIX file \"{esc}\")")])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map(|s| s.success())
            .unwrap_or(false)
    }
    #[cfg(target_os = "windows")]
    {
        let esc = path.to_string_lossy().replace('\'', "''");
        Command::new("powershell")
            .args(["-NoProfile", "-Command", &format!("Set-Clipboard -Path '{esc}'")])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map(|s| s.success())
            .unwrap_or(false)
    }
    #[cfg(target_os = "linux")]
    {
        use std::io::Write;
        let uri = format!("{}\n", path_to_file_url(path));
        for (bin, args) in [
            ("wl-copy", ["--type", "text/uri-list"].as_slice()),
            ("xclip", ["-selection", "clipboard", "-t", "text/uri-list"].as_slice()),
        ] {
            if let Ok(mut ch) = Command::new(bin)
                .args(args)
                .stdin(Stdio::piped())
                .stdout(Stdio::null())
                .stderr(Stdio::null())
                .spawn()
            {
                if let Some(ref mut s) = ch.stdin {
                    let _ = s.write_all(uri.as_bytes());
                }
                if ch.wait().map(|s| s.success()).unwrap_or(false) {
                    return true;
                }
            }
        }
        false
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
    {
        let _ = path;
        false
    }
}

pub fn start_gif_recording(x: f64, y: f64, width: f64, height: f64, fps: i32) -> GifStartResult {
    cancel_gif_recording();
    let safe_fps = (fps as u32).clamp(5, 20);
    let rx = x.round() as i32;
    let ry = y.round() as i32;
    let rw = (width.round() as i32).max(24);
    let rh = (height.round() as i32).max(24);
    let temp_gif_path = crate::app_temp_dir().join(format!("tri-rec-{}-{}.gif", unix_millis(), std::process::id()));

    let stop_flag = Arc::new(AtomicBool::new(false));
    let cancel_flag = Arc::new(AtomicBool::new(false));
    let stop_c = Arc::clone(&stop_flag);
    let cancel_c = Arc::clone(&cancel_flag);
    let enc_path = temp_gif_path.clone();

    let handle = std::thread::spawn(move || -> Result<EncodedGifMeta, String> {
        let (tx, rx_frames) = mpsc::sync_channel::<(RgbaImage, u32)>(8);
        let cancel_enc = Arc::clone(&cancel_c);
        let enc_out = enc_path.clone();

        // Streaming GIF encoder thread: keeps memory flat (~15 MB) even for 60s recordings
        let encoder_thread = std::thread::spawn(move || -> Result<EncodedGifMeta, String> {
            let file = File::create(&enc_out).map_err(|e| format!("创建 GIF 临时文件失败: {e}"))?;
            let mut writer = BufWriter::new(file);
            let mut encoder = GifEncoder::new_with_speed(&mut writer, 10);
            encoder.set_repeat(Repeat::Infinite).map_err(|e| format!("初始化 GIF 编码器失败: {e}"))?;
            let mut frame_count = 0usize;
            let mut out_width = 0u32;
            let mut out_height = 0u32;

            while let Ok((img, delay_ms)) = rx_frames.recv() {
                if cancel_enc.load(Ordering::Relaxed) {
                    break;
                }
                out_width = img.width();
                out_height = img.height();
                let frame = Frame::from_parts(img, 0, 0, Delay::from_numer_denom_ms(delay_ms.clamp(20, 4000), 1));
                encoder.encode_frame(frame).map_err(|e| format!("GIF 帧编码失败: {e}"))?;
                frame_count += 1;
            }
            drop(encoder);
            Ok(EncodedGifMeta { frame_count, out_width, out_height })
        });

        let frame_interval = Duration::from_millis((1000 / safe_fps.max(1)) as u64);
        let deadline = Instant::now() + Duration::from_secs(MAX_RECORD_SECONDS as u64);
        let mut pending: Option<(RgbaImage, u32)> = None;
        let mut emitted = 0usize;
        let mut last_tick = Instant::now();

        while !stop_c.load(Ordering::Relaxed) && !cancel_c.load(Ordering::Relaxed) && Instant::now() < deadline && emitted < MAX_GIF_FRAMES {
            let tick_start = Instant::now();
            if let Ok(raw) = crate::scroll::capture_region_image(rx, ry, rw, rh) {
                let scaled = downscale_gif_frame(raw, MAX_GIF_WIDTH);
                let elapsed_ms = last_tick.elapsed().as_millis().clamp(25, 1000) as u32;
                last_tick = tick_start;
                if let Some((ref prev_img, ref mut prev_delay)) = pending {
                    if frames_nearly_identical(prev_img, &scaled) && *prev_delay < 3000 {
                        *prev_delay = (*prev_delay + elapsed_ms).min(4000);
                    } else if let Some(to_send) = pending.replace((scaled, elapsed_ms)) {
                        if tx.send(to_send).is_err() {
                            break;
                        }
                        emitted += 1;
                    }
                } else {
                    pending = Some((scaled, frame_interval.as_millis() as u32));
                }
            }
            let spent = tick_start.elapsed();
            if spent < frame_interval {
                std::thread::sleep(frame_interval - spent);
            }
        }

        if !cancel_c.load(Ordering::Relaxed) {
            if let Some(last) = pending.take() {
                let _ = tx.send(last);
            }
        }
        drop(tx);

        encoder_thread.join().map_err(|_| "GIF 编码线程异常退出".to_owned())?
    });

    if let Ok(mut g) = session_slot().lock() {
        *g = Some(GifSession {
            stop_flag,
            cancel_flag,
            capture_thread: Some(handle),
            temp_gif_path,
            width: rw,
            height: rh,
            started_at: Instant::now(),
        });
    }
    GifStartResult { ok: true, fps: safe_fps, max_seconds: MAX_RECORD_SECONDS, error: None }
}

fn finish_gif_session(mut s: GifSession, save_dir: &str) -> GifFinishResult {
    let ms = s.started_at.elapsed().as_millis() as u64;
    s.stop_flag.store(true, Ordering::SeqCst);

    let fail = |msg: String| {
        let _ = std::fs::remove_file(&s.temp_gif_path);
        GifFinishResult::err(ms, s.width, s.height, msg)
    };

    let meta = match s.capture_thread.take() {
        Some(h) => match h.join() {
            Ok(Ok(m)) => m,
            Ok(Err(e)) => return fail(e),
            Err(_) => return fail("GIF 录制线程异常中止".into()),
        },
        None => return fail("GIF 录制会话缺失".into()),
    };

    if meta.frame_count == 0 || std::fs::metadata(&s.temp_gif_path).map(|m| m.len()).unwrap_or(0) < 64 {
        return fail("录制时间过短或未录到有效画面，请稍长一点再停止".into());
    }

    let dir = expand_tilde(save_dir);
    if let Err(e) = std::fs::create_dir_all(&dir) {
        return fail(format!("创建保存目录失败: {e}"));
    }

    let out_gif = dir.join(format!("tri-{}.gif", unix_millis()));
    if std::fs::rename(&s.temp_gif_path, &out_gif).is_err() {
        if let Err(e) = std::fs::copy(&s.temp_gif_path, &out_gif) {
            return fail(format!("保存 GIF 文件失败: {e}"));
        }
        let _ = std::fs::remove_file(&s.temp_gif_path);
    }

    let size_bytes = std::fs::metadata(&out_gif).map(|m| m.len()).unwrap_or(0);
    GifFinishResult {
        ok: true,
        saved_path: Some(out_gif.to_string_lossy().to_string()),
        file_url: Some(path_to_file_url(&out_gif)),
        size_bytes,
        duration_ms: ms,
        width: if meta.out_width > 0 { meta.out_width as i32 } else { s.width },
        height: if meta.out_height > 0 { meta.out_height as i32 } else { s.height },
        copied_file: copy_file_to_clipboard(&out_gif),
        error: None,
    }
}

pub fn stop_gif_recording(save_dir: &str) -> GifFinishResult {
    match session_slot().lock().ok().and_then(|mut g| g.take()) {
        Some(s) => finish_gif_session(s, save_dir),
        None => GifFinishResult::err(0, 0, 0, "当前没有进行中的 GIF 录制"),
    }
}

pub fn stop_gif_recording_async(save_dir: &str) -> bool {
    let Some(s) = session_slot().lock().ok().and_then(|mut g| g.take()) else {
        return false;
    };
    if let Ok(mut slot) = encode_slot().lock() {
        *slot = Some(None);
    }
    let dir = save_dir.to_owned();
    std::thread::spawn(move || {
        let res = finish_gif_session(s, &dir);
        if let Ok(mut slot) = encode_slot().lock() {
            *slot = Some(Some(res));
        }
    });
    true
}

pub fn poll_gif_encode_result() -> GifPollResult {
    let Ok(mut slot) = encode_slot().lock() else {
        return GifPollResult { done: true, result: None };
    };
    match slot.as_ref() {
        Some(Some(_)) => GifPollResult { done: true, result: slot.take().flatten() },
        Some(None) => GifPollResult { done: false, result: None },
        None => GifPollResult { done: true, result: None },
    }
}

pub fn cancel_gif_recording() {
    if let Some(mut s) = session_slot().lock().ok().and_then(|mut g| g.take()) {
        s.cancel_flag.store(true, Ordering::SeqCst);
        s.stop_flag.store(true, Ordering::SeqCst);
        if let Some(h) = s.capture_thread.take() {
            let _ = h.join();
        }
        let _ = std::fs::remove_file(&s.temp_gif_path);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::codecs::gif::GifDecoder;
    use image::AnimationDecoder;

    #[test]
    fn computes_clamped_gif_dimensions_preserving_aspect() {
        assert_eq!(compute_gif_dimensions(400, 300, 800), (400, 300));
        assert_eq!(compute_gif_dimensions(1600, 800, 800), (800, 400));
        assert_eq!(compute_gif_dimensions(3000, 1500, 9999), (1440, 720));
    }

    #[test]
    fn encodes_synthetic_frames_into_valid_animated_gif_with_dedup() {
        let f1 = RgbaImage::from_pixel(64, 48, image::Rgba([220, 40, 60, 255]));
        let f2 = f1.clone(); // duplicate static frame -> should merge delay
        let f3 = RgbaImage::from_pixel(64, 48, image::Rgba([40, 180, 240, 255]));
        let tmp = std::env::temp_dir().join(format!("tri-pure-gif-test-{}.gif", std::process::id()));
        let (written, w, h) = encode_rgba_frames_to_gif(&[(f1, 80), (f2, 80), (f3, 100)], &tmp, 800).unwrap();
        assert_eq!((written, w, h), (2, 64, 48));

        let file = File::open(&tmp).unwrap();
        let decoder = GifDecoder::new(std::io::BufReader::new(file)).unwrap();
        let decoded: Vec<_> = decoder.into_frames().collect_frames().unwrap();
        assert_eq!(decoded.len(), 2);
        assert_eq!(decoded[0].buffer().dimensions(), (64, 48));
        // Merged frame 1+2 should have >= 150ms delay (160ms quantized to 10ms GIF units)
        let (num, den) = decoded[0].delay().numer_denom_ms();
        assert!(num / den.max(1) >= 150, "expected merged delay >= 150ms, got {num}/{den}");
        let _ = std::fs::remove_file(&tmp);
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn copies_existing_gif_file_to_macos_pasteboard() {
        assert!(!copy_file_to_clipboard(Path::new("/tmp/vonono-does-not-exist-99999.gif")));
        let tmp = std::env::temp_dir().join(format!("vonono-pb-test-{}.gif", std::process::id()));
        std::fs::write(&tmp, b"GIF89a\x01\x00\x01\x00\x80\x00\x00\x00\x00\x00\xff\xff\xff!\xf9\x04\x01\x00\x00\x00\x00,\x00\x00\x00\x00\x01\x00\x01\x00\x00\x02\x02D\x01\x00;").unwrap();
        let ok = copy_file_to_clipboard(&tmp);
        let _ = std::fs::remove_file(&tmp);
        assert!(ok);
    }
}
