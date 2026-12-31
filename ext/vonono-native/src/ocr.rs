//! Fast offline macOS Vision OCR (out-of-process helper) & cross-platform QR recognition for TRI.

use image::RgbaImage;
use serde::{Deserialize, Serialize};
use std::sync::{Mutex, OnceLock};
use std::time::Instant;

const MAX_VISION_EDGE: u32 = 1280;

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OcrResult {
    pub ok: bool,
    pub text: String,
    pub line_count: usize,
    pub elapsed_ms: u64,
    #[serde(skip_serializing_if = "Option::is_none")] pub error: Option<String>,
}
impl OcrResult {
    pub fn err(elapsed_ms: u64, msg: impl Into<String>) -> Self {
        Self { elapsed_ms, error: Some(msg.into()), ..Default::default() }
    }
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OcrPollResult {
    pub done: bool,
    #[serde(skip_serializing_if = "Option::is_none")] pub result: Option<OcrResult>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectedQrCode { pub index: usize, pub payload: String, pub x: f64, pub y: f64, pub width: f64, pub height: f64 }

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QrScanResult {
    pub ok: bool,
    pub codes: Vec<DetectedQrCode>,
    pub elapsed_ms: u64,
    #[serde(skip_serializing_if = "Option::is_none")] pub error: Option<String>,
}
impl QrScanResult {
    pub fn err(elapsed_ms: u64, msg: impl Into<String>) -> Self {
        Self { elapsed_ms, error: Some(msg.into()), ..Default::default() }
    }
}

#[cfg(target_os = "macos")]
#[derive(Debug, Deserialize)]
struct RawNormalizedQr { payload: String, x: f64, y: f64, width: f64, height: f64 }

static OCR_ASYNC_SLOT: OnceLock<Mutex<Option<Option<OcrResult>>>> = OnceLock::new();
fn ocr_slot() -> &'static Mutex<Option<Option<OcrResult>>> { OCR_ASYNC_SLOT.get_or_init(|| Mutex::new(None)) }

#[cfg(target_os = "macos")]
fn resolve_vision_helper() -> Option<std::path::PathBuf> {
    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            let bundled = dir.join("tri-vision");
            if bundled.exists() { return Some(bundled); }
        }
    }
    if let Some(compiled) = option_env!("TRI_VISION_HELPER_PATH") {
        let p = std::path::PathBuf::from(compiled);
        if p.exists() { return Some(p); }
    }
    None
}

#[cfg(target_os = "macos")]
struct VisionDaemon {
    child: std::process::Child,
    stdin: std::process::ChildStdin,
    stdout: std::process::ChildStdout,
}

#[cfg(target_os = "macos")]
impl Drop for VisionDaemon {
    fn drop(&mut self) {
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

#[cfg(target_os = "macos")]
static VISION_DAEMON: OnceLock<Mutex<Option<VisionDaemon>>> = OnceLock::new();

#[cfg(target_os = "macos")]
fn spawn_vision_daemon(helper: &std::path::Path) -> Result<VisionDaemon, String> {
    use std::process::{Command, Stdio};
    let mut child = Command::new(helper)
        .arg("--daemon")
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("启动离线识别进程失败: {e}"))?;
    let stdin = child.stdin.take().ok_or_else(|| "打开识别通道失败".to_owned())?;
    let stdout = child.stdout.take().ok_or_else(|| "打开识别输出失败".to_owned())?;
    Ok(VisionDaemon { child, stdin, stdout })
}

#[cfg(target_os = "macos")]
fn call_vision_daemon(daemon: &mut VisionDaemon, mode_byte: u8, w: u32, h: u32, raw_rgba: &[u8]) -> Result<Result<String, String>, ()> {
    use std::io::{Read, Write};
    let mut header = [0u8; 9];
    header[0] = mode_byte;
    header[1..5].copy_from_slice(&w.to_ne_bytes());
    header[5..9].copy_from_slice(&h.to_ne_bytes());
    if daemon.stdin.write_all(&header).is_err() || daemon.stdin.write_all(raw_rgba).is_err() || daemon.stdin.flush().is_err() {
        return Err(());
    }
    let mut resp_head = [0u8; 5];
    if daemon.stdout.read_exact(&mut resp_head).is_err() {
        return Err(());
    }
    let ok = resp_head[0] == 1;
    let rlen = u32::from_ne_bytes([resp_head[1], resp_head[2], resp_head[3], resp_head[4]]) as usize;
    if rlen > 16 * 1024 * 1024 {
        return Err(());
    }
    let mut buf = vec![0u8; rlen];
    if rlen > 0 && daemon.stdout.read_exact(&mut buf).is_err() {
        return Err(());
    }
    let text = String::from_utf8_lossy(&buf).into_owned();
    Ok(if ok { Ok(text) } else { Err(if text.trim().is_empty() { "macOS Vision 识别失败".into() } else { text }) })
}

#[cfg(target_os = "macos")]
fn run_vision_helper(mode: &str, img: &RgbaImage) -> (Result<String, String>, u64) {
    let started = Instant::now();
    let Some(helper) = resolve_vision_helper() else {
        return (Err("未找到离线 Vision 识别组件（tri-vision）".into()), 0);
    };
    let mode_byte: u8 = if mode == "ocr" { 1 } else if mode == "qr" { 2 } else { return (Err("unknown mode".into()), 0); };

    // Downscale oversized Retina crops directly in memory (zero PNG encode/decode!)
    let (w, h) = img.dimensions();
    let max_dim = w.max(h);
    let owned;
    let src = if max_dim <= MAX_VISION_EDGE {
        img
    } else {
        let s = MAX_VISION_EDGE as f64 / max_dim as f64;
        owned = image::imageops::resize(
            img,
            ((w as f64 * s).round() as u32).max(1),
            ((h as f64 * s).round() as u32).max(1),
            image::imageops::FilterType::Triangle,
        );
        &owned
    };
    let (sw, sh) = src.dimensions();
    let raw = src.as_raw();

    let lock = VISION_DAEMON.get_or_init(|| Mutex::new(None));
    let Ok(mut guard) = lock.lock() else {
        return (Err("识别引擎锁异常".into()), started.elapsed().as_millis() as u64);
    };

    // Try warm daemon first; if it exited after 15s idle timeout, seamlessly respawn once.
    for attempt in 0..2 {
        if guard.is_none() {
            match spawn_vision_daemon(&helper) {
                Ok(d) => *guard = Some(d),
                Err(e) => return (Err(e), started.elapsed().as_millis() as u64),
            }
        }
        if let Some(ref mut daemon) = *guard {
            match call_vision_daemon(daemon, mode_byte, sw, sh, raw) {
                Ok(result) => return (result, started.elapsed().as_millis() as u64),
                Err(()) => {
                    *guard = None;
                    if attempt == 1 {
                        return (Err("离线识别子进程连接中断，请重试".into()), started.elapsed().as_millis() as u64);
                    }
                }
            }
        }
    }
    (Err("离线识别失败".into()), started.elapsed().as_millis() as u64)
}

pub fn recognize_rgba_image(img: &RgbaImage) -> OcrResult {
    #[cfg(target_os = "macos")]
    {
        let (res, elapsed_ms) = run_vision_helper("ocr", img);
        match res {
            Ok(raw) => {
                let text = raw.trim().to_owned();
                let line_count = if text.is_empty() { 0 } else { text.lines().count() };
                OcrResult { ok: true, text, line_count, elapsed_ms, error: None }
            }
            Err(e) => OcrResult::err(elapsed_ms, e),
        }
    }
    #[cfg(target_os = "windows")]
    {
        let started = Instant::now();
        let tmp = crate::app_temp_dir().join(format!("tri-ocr-{}.png", crate::unix_millis()));
        if let Err(e) = img.save(&tmp) {
            return OcrResult::err(started.elapsed().as_millis() as u64, format!("保存 OCR 临时图失败: {e}"));
        }
        let esc = tmp.to_string_lossy().replace('\'', "''");
        let ps_script = format!(
            r#"$ErrorActionPreference='Stop';
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8;
Add-Type -AssemblyName System.Runtime.WindowsRuntime;
$asTaskGeneric = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {{ $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' }})[0];
function Await($WinRtTask, $ResultType) {{
  $asTask = $asTaskGeneric.MakeGenericMethod($ResultType);
  $netTask = $asTask.Invoke($null, @($WinRtTask));
  $netTask.Wait(-1) | Out-Null;
  $netTask.Result;
}}
[Windows.Storage.StorageFile,Windows.Storage,ContentType=WindowsRuntime] | Out-Null;
[Windows.Storage.Streams.IRandomAccessStream,Windows.Storage.Streams,ContentType=WindowsRuntime] | Out-Null;
[Windows.Graphics.Imaging.BitmapDecoder,Windows.Graphics.Imaging,ContentType=WindowsRuntime] | Out-Null;
[Windows.Graphics.Imaging.SoftwareBitmap,Windows.Graphics.Imaging,ContentType=WindowsRuntime] | Out-Null;
[Windows.Media.Ocr.OcrEngine,Windows.Media.Ocr,ContentType=WindowsRuntime] | Out-Null;
[Windows.Media.Ocr.OcrResult,Windows.Media.Ocr,ContentType=WindowsRuntime] | Out-Null;
$file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync('{esc}')) ([Windows.Storage.StorageFile]);
$stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream]);
$decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder]);
$bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap]);
$engine = [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages();
if (-not $engine) {{ throw 'Windows OCR engine unavailable'; }}
$res = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult]);
$res.Lines | ForEach-Object {{ $_.Text }};"#
        );
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        let winrt_out = std::process::Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-WindowStyle", "Hidden", "-Command", &ps_script])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
        if let Ok(o) = winrt_out {
            if o.status.success() {
                let _ = std::fs::remove_file(&tmp);
                let ms = started.elapsed().as_millis() as u64;
                let text = String::from_utf8_lossy(&o.stdout).trim().to_owned();
                let line_count = text.lines().filter(|l| !l.trim().is_empty()).count();
                return OcrResult { ok: true, text, line_count, elapsed_ms: ms, error: None };
            }
        }
        // Fallback to tesseract if Windows OCR language pack is absent
        let run = |lang: &str| std::process::Command::new("tesseract").arg(&tmp).arg("stdout").args(["-l", lang]).output();
        let out = run("chi_sim+eng").or_else(|_| run("eng"));
        let _ = std::fs::remove_file(&tmp);
        let ms = started.elapsed().as_millis() as u64;
        match out {
            Ok(o) if o.status.success() => {
                let text = String::from_utf8_lossy(&o.stdout).trim().to_owned();
                let line_count = text.lines().filter(|l| !l.trim().is_empty()).count();
                OcrResult { ok: true, text, line_count, elapsed_ms: ms, error: None }
            }
            Ok(o) => OcrResult::err(ms, format!("Windows OCR / Tesseract 失败: {}", String::from_utf8_lossy(&o.stderr).trim())),
            Err(_) => OcrResult::err(ms, "Windows 离线 OCR 不可用，请检查系统语言包或安装 tesseract"),
        }
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    {
        let started = Instant::now();
        let tmp = crate::app_temp_dir().join(format!("tri-ocr-{}.png", crate::unix_millis()));
        if let Err(e) = img.save(&tmp) { return OcrResult::err(started.elapsed().as_millis() as u64, format!("保存 OCR 临时图失败: {e}")); }
        let run = |lang: &str| std::process::Command::new("tesseract").arg(&tmp).arg("stdout").args(["-l", lang]).output();
        let out = run("chi_sim+eng").or_else(|_| run("eng"));
        let _ = std::fs::remove_file(&tmp);
        let ms = started.elapsed().as_millis() as u64;
        match out {
            Ok(o) if o.status.success() => {
                let text = String::from_utf8_lossy(&o.stdout).trim().to_owned();
                let line_count = text.lines().filter(|l| !l.trim().is_empty()).count();
                OcrResult { ok: true, text, line_count, elapsed_ms: ms, error: None }
            }
            Ok(o) => OcrResult::err(ms, format!("Tesseract OCR 失败: {}", String::from_utf8_lossy(&o.stderr).trim())),
            Err(_) => OcrResult::err(ms, "未检测到 tesseract，安装后即可开启离线 OCR"),
        }
    }
}

pub fn start_ocr_async(img: RgbaImage) -> bool {
    if let Ok(mut slot) = ocr_slot().lock() { *slot = Some(None); }
    std::thread::spawn(move || {
        let res = recognize_rgba_image(&img);
        if let Ok(mut slot) = ocr_slot().lock() { *slot = Some(Some(res)); }
    });
    true
}

pub fn poll_ocr_result() -> OcrPollResult {
    let Ok(mut slot) = ocr_slot().lock() else { return OcrPollResult { done: true, result: None }; };
    match slot.as_ref() {
        Some(Some(_)) => OcrPollResult { done: true, result: slot.take().flatten() },
        Some(None) => OcrPollResult { done: false, result: None },
        None => OcrPollResult { done: true, result: None },
    }
}

#[cfg_attr(target_os = "macos", allow(dead_code))]
pub fn scan_qr_with_rqrr(img: &RgbaImage, region_w_pt: f64, region_h_pt: f64) -> QrScanResult {
    let started = Instant::now();
    let (iw, ih) = (img.width() as usize, img.height() as usize);
    if iw == 0 || ih == 0 { return QrScanResult { ok: true, ..Default::default() }; }
    let mut prepared = rqrr::PreparedImage::prepare_from_greyscale(iw, ih, |x, y| {
        let p = img.get_pixel(x as u32, y as u32).0;
        ((0.299 * p[0] as f32) + (0.587 * p[1] as f32) + (0.114 * p[2] as f32)).round().clamp(0.0, 255.0) as u8
    });
    let (sx, sy) = (region_w_pt / iw as f64, region_h_pt / ih as f64);
    let mut codes = Vec::new();
    for grid in prepared.detect_grids() {
        if let Ok((_, content)) = grid.decode() {
            let trimmed = content.trim().to_owned();
            if trimmed.is_empty() { continue; }
            let xs = grid.bounds.iter().map(|p| p.x.max(0) as f64);
            let ys = grid.bounds.iter().map(|p| p.y.max(0) as f64);
            let (min_x, max_x) = (xs.clone().fold(f64::INFINITY, f64::min), xs.fold(0.0, f64::max));
            let (min_y, max_y) = (ys.clone().fold(f64::INFINITY, f64::min), ys.fold(0.0, f64::max));
            codes.push(DetectedQrCode {
                index: codes.len() + 1, payload: trimmed,
                x: (min_x * sx).max(0.0), y: (min_y * sy).max(0.0),
                width: ((max_x - min_x) * sx).max(16.0), height: ((max_y - min_y) * sy).max(16.0),
            });
        }
    }
    QrScanResult { ok: true, codes, elapsed_ms: started.elapsed().as_millis() as u64, error: None }
}

pub fn scan_qr_rgba_image(img: &RgbaImage, region_w_pt: f64, region_h_pt: f64) -> QrScanResult {
    #[cfg(target_os = "macos")]
    {
        let (res, elapsed_ms) = run_vision_helper("qr", img);
        match res {
            Ok(raw_json) => {
                let parsed: Vec<RawNormalizedQr> = serde_json::from_str(&raw_json).unwrap_or_default();
                let codes = parsed.into_iter().enumerate().map(|(i, q)| DetectedQrCode {
                    index: i + 1, payload: q.payload,
                    x: (q.x * region_w_pt).max(0.0), y: (q.y * region_h_pt).max(0.0),
                    width: (q.width * region_w_pt).max(16.0), height: (q.height * region_h_pt).max(16.0),
                }).collect();
                QrScanResult { ok: true, codes, elapsed_ms, error: None }
            }
            Err(_) => scan_qr_with_rqrr(img, region_w_pt, region_h_pt),
        }
    }
    #[cfg(not(target_os = "macos"))]
    { scan_qr_with_rqrr(img, region_w_pt, region_h_pt) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn handles_blank_rgba_for_ocr_and_qr_fast() {
        let img = RgbaImage::from_pixel(160, 64, image::Rgba([255, 255, 255, 255]));
        #[cfg(target_os = "macos")]
        {
            let o = recognize_rgba_image(&img);
            assert!(o.ok && o.line_count == 0, "unexpected Vision OCR: {:?}", o.error);
        }
        assert!(scan_qr_rgba_image(&img, 160.0, 64.0).codes.is_empty());
        assert!(scan_qr_with_rqrr(&img, 160.0, 64.0).codes.is_empty());
    }
}
