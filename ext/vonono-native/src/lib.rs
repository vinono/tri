//! Native screenshot, window bounds detection, scrolling stitch, GIF recording,
//! offline macOS Vision OCR, and local history module for Vonono.

mod gif_rec;
mod history;
mod ocr;
mod scroll;

use base64::Engine as _;
use image::ImageEncoder;
use nsh_core::prelude::*;
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

static CAPTURED_IMAGE_CACHE: OnceLock<Mutex<Option<(String, Arc<image::RgbaImage>)>>> =
    OnceLock::new();

/// What the nshm exports to TSX, imported from `vonono-native`.
#[native_module("vonono-native")]
fn native(registry: &mut Registry) {
    registry.module::<ScreenCapture>();
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct WindowBound {
    id: i64,
    owner: String,
    title: String,
    x: i32,
    y: i32,
    width: i32,
    height: i32,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct CaptureResult {
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    image_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    image_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pixel_width: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pixel_height: Option<u32>,
    windows: Vec<WindowBound>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct CropResult {
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    data_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    saved_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pixel_width: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pixel_height: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct MosaicGridResult {
    ok: bool,
    cols: u32,
    rows: u32,
    block: f64,
    colors: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct PixelGridResult {
    ok: bool,
    grid_size: u32,
    pixel_x: u32,
    pixel_y: u32,
    hex: String,
    r: u8,
    g: u8,
    b: u8,
    colors: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<String>,
}

#[cfg(target_os = "macos")]
unsafe extern "C" {
    fn vonono_system_accent_json() -> *mut std::os::raw::c_char;
    fn vonono_free_cstring(ptr: *mut std::os::raw::c_char);
}

/// Cross-platform native screen capture & window probing helpers (macOS-first v0.1).
#[module]
pub struct ScreenCapture;

#[module]
impl ScreenCapture {
    /// Returns the OS-configured live accent colors for light and dark appearances
    /// as JSON `{"light":"#rrggbb","dark":"#rrggbb"}` (reads `NSColor.controlAccentColor` on macOS).
    pub fn get_system_accent_colors() -> String {
        #[cfg(target_os = "macos")]
        {
            let ptr = unsafe { vonono_system_accent_json() };
            if !ptr.is_null() {
                let s = unsafe { std::ffi::CStr::from_ptr(ptr) }
                    .to_string_lossy()
                    .into_owned();
                unsafe { vonono_free_cstring(ptr) };
                if s.starts_with('{') {
                    return s;
                }
            }
        }
        r##"{"light":"#007aff","dark":"#0a84ff"}"##.to_owned()
    }

    /// Whether the app currently has screen capture permission (macOS CGPreflightScreenCaptureAccess).
    pub fn has_screen_permission() -> bool {
        platform_has_screen_permission()
    }

    /// Opens the OS Screen Recording privacy settings pane on macOS.
    pub fn open_screen_permission_settings() -> bool {
        #[cfg(target_os = "macos")]
        {
            Command::new("open")
                .arg("x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture")
                .status()
                .map(|s| s.success())
                .unwrap_or(false)
        }
        #[cfg(not(target_os = "macos"))]
        {
            false
        }
    }

    /// Default screenshot output directory (`~/Pictures/TRI`).
    pub fn default_save_dir() -> String {
        let dir = resolve_default_save_dir();
        let _ = std::fs::create_dir_all(&dir);
        dir.to_string_lossy().to_string()
    }

    /// Opens a directory in the system file manager.
    pub fn open_directory(path: String) -> bool {
        let expanded = expand_tilde(&path);
        let _ = std::fs::create_dir_all(&expanded);
        #[cfg(target_os = "macos")]
        {
            Command::new("open")
                .arg(&expanded)
                .status()
                .map(|s| s.success())
                .unwrap_or(false)
        }
        #[cfg(target_os = "linux")]
        {
            Command::new("xdg-open")
                .arg(&expanded)
                .status()
                .map(|s| s.success())
                .unwrap_or(false)
        }
        #[cfg(target_os = "windows")]
        {
            Command::new("explorer")
                .arg(&expanded)
                .status()
                .map(|s| s.success())
                .unwrap_or(false)
        }
    }

    /// Reveals a saved screenshot file in Finder / Explorer.
    pub fn reveal_in_finder(path: String) -> bool {
        #[cfg(target_os = "macos")]
        {
            Command::new("open")
                .arg("-R")
                .arg(&path)
                .status()
                .map(|s| s.success())
                .unwrap_or(false)
        }
        #[cfg(not(target_os = "macos"))]
        {
            if let Some(parent) = Path::new(&path).parent() {
                return Self::open_directory(parent.to_string_lossy().to_string());
            }
            false
        }
    }

    /// Captures the primary display to a temporary PNG and enumerates visible windows.
    /// Returns a JSON-encoded `CaptureResult`.
    pub fn capture_screen() -> String {
        let result = capture_screen_impl();
        serde_json::to_string(&result).unwrap_or_else(|e| {
            format!(r#"{{"ok":false,"windows":[],"error":"serialize error: {e}"}}"#)
        })
    }

    /// Crops the captured PNG at full Retina resolution, pixelates any mosaic
    /// regions (JSON array of {x,y,width,height} in points relative to the
    /// selection; empty string = none), and returns a base64 PNG data URL in JSON.
    pub fn crop_to_data_url(
        image_path: String,
        x: f64,
        y: f64,
        width: f64,
        height: f64,
        screen_width: f64,
        screen_height: f64,
        mosaics_json: String,
    ) -> String {
        let res = match crop_region_png(
            &image_path,
            x,
            y,
            width,
            height,
            screen_width,
            screen_height,
            &mosaics_json,
        ) {
            Ok((png_bytes, pw, ph)) => {
                let encoded = base64::engine::general_purpose::STANDARD.encode(&png_bytes);
                CropResult {
                    ok: true,
                    data_url: Some(format!("data:image/png;base64,{encoded}")),
                    saved_path: None,
                    pixel_width: Some(pw),
                    pixel_height: Some(ph),
                    error: None,
                }
            }
            Err(err) => CropResult {
                ok: false,
                data_url: None,
                saved_path: None,
                pixel_width: None,
                pixel_height: None,
                error: Some(err),
            },
        };
        serde_json::to_string(&res).unwrap_or_else(|e| {
            format!(r#"{{"ok":false,"error":"serialize error: {e}"}}"#)
        })
    }

    /// Crops the captured PNG at full Retina resolution, pixelates any mosaic
    /// regions, and saves it into `save_dir`.
    pub fn crop_and_save(
        image_path: String,
        x: f64,
        y: f64,
        width: f64,
        height: f64,
        screen_width: f64,
        screen_height: f64,
        save_dir: String,
        mosaics_json: String,
    ) -> String {
        let res = match crop_region_png(
            &image_path,
            x,
            y,
            width,
            height,
            screen_width,
            screen_height,
            &mosaics_json,
        ) {
            Ok((png_bytes, pw, ph)) => {
                let dir = expand_tilde(&save_dir);
                if let Err(e) = std::fs::create_dir_all(&dir) {
                    CropResult {
                        ok: false,
                        data_url: None,
                        saved_path: None,
                        pixel_width: None,
                        pixel_height: None,
                        error: Some(format!("创建保存目录失败: {e}")),
                    }
                } else {
                    let ts = unix_millis();
                    let filename = format!("tri-{ts}.png");
                    let target = dir.join(filename);
                    match std::fs::write(&target, png_bytes) {
                        Ok(()) => CropResult {
                            ok: true,
                            data_url: None,
                            saved_path: Some(target.to_string_lossy().to_string()),
                            pixel_width: Some(pw),
                            pixel_height: Some(ph),
                            error: None,
                        },
                        Err(e) => CropResult {
                            ok: false,
                            data_url: None,
                            saved_path: None,
                            pixel_width: None,
                            pixel_height: None,
                            error: Some(format!("写入 PNG 文件失败: {e}")),
                        },
                    }
                }
            }
            Err(err) => CropResult {
                ok: false,
                data_url: None,
                saved_path: None,
                pixel_width: None,
                pixel_height: None,
                error: Some(err),
            },
        };
        serde_json::to_string(&res).unwrap_or_else(|e| {
            format!(r#"{{"ok":false,"error":"serialize error: {e}"}}"#)
        })
    }

    /// Saves a base64 `data:image/png;base64,...` URL (e.g. an annotated
    /// composite) as a PNG into `save_dir`. Returns a JSON `CropResult`.
    pub fn save_data_url_png(data_url: String, save_dir: String) -> String {
        let res = (|| -> Result<CropResult, String> {
            let encoded = data_url
                .split_once("base64,")
                .map(|(_, b)| b)
                .ok_or_else(|| "无效的 PNG data URL".to_owned())?;
            let bytes = base64::engine::general_purpose::STANDARD
                .decode(encoded)
                .map_err(|e| format!("解码 PNG 数据失败: {e}"))?;
            let (pw, ph) = image::load_from_memory(&bytes)
                .map(|img| (img.width(), img.height()))
                .unwrap_or((0, 0));
            let dir = expand_tilde(&save_dir);
            std::fs::create_dir_all(&dir).map_err(|e| format!("创建保存目录失败: {e}"))?;
            let target = dir.join(format!("tri-{}.png", unix_millis()));
            std::fs::write(&target, bytes).map_err(|e| format!("写入 PNG 文件失败: {e}"))?;
            Ok(CropResult {
                ok: true,
                data_url: None,
                saved_path: Some(target.to_string_lossy().to_string()),
                pixel_width: Some(pw),
                pixel_height: Some(ph),
                error: None,
            })
        })()
        .unwrap_or_else(|err| CropResult {
            ok: false,
            data_url: None,
            saved_path: None,
            pixel_width: None,
            pixel_height: None,
            error: Some(err),
        });
        serde_json::to_string(&res).unwrap_or_else(|e| {
            format!(r#"{{"ok":false,"error":"serialize error: {e}"}}"#)
        })
    }

    /// Samples opaque averaged color tiles from the captured screen image for
    /// real-time WYSIWYG mosaic rendering on the editing canvas.
    pub fn sample_mosaic_tiles(
        image_path: String,
        screen_x: f64,
        screen_y: f64,
        width: f64,
        height: f64,
        screen_width: f64,
        screen_height: f64,
        block_pt: f64,
    ) -> String {
        let block = block_pt.clamp(8.0, 48.0);
        let res = match get_cached_capture(&image_path) {
            Ok(img) => match sample_mosaic_grid_from_image(
                &img,
                screen_x,
                screen_y,
                width,
                height,
                screen_width,
                screen_height,
                block,
            ) {
                Ok((cols, rows, colors)) => MosaicGridResult {
                    ok: true,
                    cols,
                    rows,
                    block,
                    colors,
                    error: None,
                },
                Err(err) => MosaicGridResult {
                    ok: false,
                    cols: 0,
                    rows: 0,
                    block,
                    colors: Vec::new(),
                    error: Some(err),
                },
            },
            Err(err) => MosaicGridResult {
                ok: false,
                cols: 0,
                rows: 0,
                block,
                colors: Vec::new(),
                error: Some(err),
            },
        };
        serde_json::to_string(&res).unwrap_or_else(|e| {
            format!(r#"{{"ok":false,"cols":0,"rows":0,"block":18,"colors":[],"error":"serialize error: {e}"}}"#)
        })
    }

    /// Samples a `(2*radius+1)×(2*radius+1)` physical pixel neighborhood around
    /// `(screen_x, screen_y)` for the live magnifier & `#HEX` / `RGB` color picker.
    pub fn sample_pixel_grid(
        image_path: String,
        screen_x: f64,
        screen_y: f64,
        screen_width: f64,
        screen_height: f64,
        radius: i32,
    ) -> String {
        let r = radius.clamp(2, 7);
        let res = match get_cached_capture(&image_path) {
            Ok(img) => match sample_pixel_grid_from_image(
                &img,
                screen_x,
                screen_y,
                screen_width,
                screen_height,
                r,
            ) {
                Ok(ok_res) => ok_res,
                Err(err) => PixelGridResult {
                    ok: false,
                    grid_size: 0,
                    pixel_x: 0,
                    pixel_y: 0,
                    hex: "#000000".to_owned(),
                    r: 0,
                    g: 0,
                    b: 0,
                    colors: Vec::new(),
                    error: Some(err),
                },
            },
            Err(err) => PixelGridResult {
                ok: false,
                grid_size: 0,
                pixel_x: 0,
                pixel_y: 0,
                hex: "#000000".to_owned(),
                r: 0,
                g: 0,
                b: 0,
                colors: Vec::new(),
                error: Some(err),
            },
        };
        serde_json::to_string(&res).unwrap_or_else(|e| {
            format!(
                r##"{{"ok":false,"gridSize":0,"pixelX":0,"pixelY":0,"hex":"#000000","r":0,"g":0,"b":0,"colors":[],"error":"serialize error: {e}"}}"##
            )
        })
    }

    /// Removes a temporary capture PNG created by `capture_screen`.
    pub fn cleanup_capture(image_path: String) {
        if let Some(lock) = CAPTURED_IMAGE_CACHE.get() {
            if let Ok(mut guard) = lock.lock() {
                if guard.as_ref().is_some_and(|(p, _)| p == &image_path) {
                    *guard = None;
                }
            }
        }
        let path = Path::new(&image_path);
        if let Some(name) = path.file_name().and_then(|n| n.to_str()) {
            if name.starts_with("vonono-capture-") && name.ends_with(".png") {
                let _ = std::fs::remove_file(path);
            }
        }
    }

    // --- Stage 1: Scrolling long screenshot ---

    /// Starts a scrolling capture session for screen rect `(x, y, width, height)` in points.
    pub fn start_scroll_capture(x: f64, y: f64, width: f64, height: f64) -> String {
        let res = scroll::start_scroll_capture(x, y, width, height);
        serde_json::to_string(&res).unwrap_or_else(|e| {
            format!(r#"{{"ok":false,"appended":false,"totalWidth":0,"totalHeight":0,"frameCount":0,"error":"serialize error: {e}"}}"#)
        })
    }

    /// Captures the next frame for an active scrolling session and stitches downward overlap.
    pub fn step_scroll_capture(session_id: String) -> String {
        let res = scroll::step_scroll_capture(&session_id);
        serde_json::to_string(&res).unwrap_or_else(|e| {
            format!(r#"{{"ok":false,"appended":false,"totalWidth":0,"totalHeight":0,"frameCount":0,"error":"serialize error: {e}"}}"#)
        })
    }

    /// Triggers a non-blocking background scroll capture step so UI scrolling never lags.
    pub fn trigger_scroll_step_async(session_id: String) -> bool {
        scroll::trigger_scroll_step_async(&session_id)
    }

    /// Polls for a completed background scroll step result (returns empty string if none ready).
    pub fn poll_scroll_step(session_id: String) -> String {
        match scroll::poll_scroll_step(&session_id) {
            Some(res) => serde_json::to_string(&res).unwrap_or_default(),
            None => String::new(),
        }
    }

    /// Finishes the scrolling session, optionally saving to `save_dir` (empty string = skip save),
    /// and returns the stitched PNG as a data URL.
    pub fn finish_scroll_capture(session_id: String, save_dir: String) -> String {
        let dir = if save_dir.trim().is_empty() {
            None
        } else {
            Some(save_dir.as_str())
        };
        let res = scroll::finish_scroll_capture(&session_id, dir);
        serde_json::to_string(&res).unwrap_or_else(|e| {
            format!(r#"{{"ok":false,"pixelWidth":0,"pixelHeight":0,"error":"serialize error: {e}"}}"#)
        })
    }

    /// Cancels an active scrolling capture session and frees memory.
    pub fn cancel_scroll_capture(session_id: String) {
        scroll::cancel_scroll_capture(&session_id);
    }

    // --- Stage 2: Region GIF recording ---

    /// Starts recording screen region `(x, y, width, height)` for GIF export at `fps`.
    pub fn start_gif_recording(x: f64, y: f64, width: f64, height: f64, fps: i32) -> String {
        let res = gif_rec::start_gif_recording(x, y, width, height, fps);
        serde_json::to_string(&res).unwrap_or_else(|e| {
            format!(r#"{{"ok":false,"fps":12,"maxSeconds":60,"error":"serialize error: {e}"}}"#)
        })
    }

    /// Stops recording, encodes a palette-optimized `.gif` into `save_dir`, and copies file to clipboard.
    pub fn stop_gif_recording(save_dir: String) -> String {
        let res = gif_rec::stop_gif_recording(&save_dir);
        serde_json::to_string(&res).unwrap_or_else(|e| {
            format!(r#"{{"ok":false,"sizeBytes":0,"durationMs":0,"width":0,"height":0,"copiedFile":false,"error":"serialize error: {e}"}}"#)
        })
    }

    /// Stops GIF recording and encodes on a background thread so the UI never freezes.
    pub fn stop_gif_recording_async(save_dir: String) -> bool {
        gif_rec::stop_gif_recording_async(&save_dir)
    }

    /// Polls background GIF encode status (`{"done":false}` or `{"done":true,"result":{...}}`).
    pub fn poll_gif_encode_result() -> String {
        let res = gif_rec::poll_gif_encode_result();
        serde_json::to_string(&res).unwrap_or_else(|_| r#"{"done":true}"#.to_owned())
    }

    /// Cancels an active GIF recording and cleans up temporary video files.
    pub fn cancel_gif_recording() {
        gif_rec::cancel_gif_recording();
    }

    /// Copies a local file reference (e.g. `.gif` or `.png`) onto the macOS clipboard.
    pub fn copy_file_to_clipboard(path: String) -> bool {
        gif_rec::copy_file_to_clipboard(Path::new(&path))
    }

    // --- Stage 3: Fast Offline macOS Vision OCR & QR Code Scanner ---

    /// Crops the selected region directly as raw RGBA pixels (zero PNG roundtrip)
    /// and runs fast offline macOS Vision OCR.
    pub fn ocr_crop_region(
        image_path: String,
        x: f64,
        y: f64,
        width: f64,
        height: f64,
        screen_width: f64,
        screen_height: f64,
    ) -> String {
        let res = match crop_region_rgba(
            &image_path,
            x,
            y,
            width,
            height,
            screen_width,
            screen_height,
        ) {
            Ok(cropped) => ocr::recognize_rgba_image(&cropped),
            Err(err) => ocr::OcrResult {
                ok: false,
                text: String::new(),
                line_count: 0,
                elapsed_ms: 0,
                error: Some(err),
            },
        };
        serde_json::to_string(&res).unwrap_or_else(|e| {
            format!(r#"{{"ok":false,"text":"","lineCount":0,"elapsedMs":0,"error":"serialize error: {e}"}}"#)
        })
    }

    /// Scans the selected region offline for one or more QR codes via macOS Vision,
    /// returning each code's payload and bounding box in points relative to the selection.
    pub fn scan_qr_crop_region(
        image_path: String,
        x: f64,
        y: f64,
        width: f64,
        height: f64,
        screen_width: f64,
        screen_height: f64,
    ) -> String {
        let res = match crop_region_rgba(
            &image_path,
            x,
            y,
            width,
            height,
            screen_width,
            screen_height,
        ) {
            Ok(cropped) => ocr::scan_qr_rgba_image(&cropped, width, height),
            Err(err) => ocr::QrScanResult {
                ok: false,
                codes: Vec::new(),
                elapsed_ms: 0,
                error: Some(err),
            },
        };
        serde_json::to_string(&res).unwrap_or_else(|e| {
            format!(r#"{{"ok":false,"codes":[],"elapsedMs":0,"error":"serialize error: {e}"}}"#)
        })
    }

    // --- Stage 4: Local lightweight capture history ---

    /// Lists up to 20 locally cached recent captures (screenshots, scroll captures, GIFs).
    pub fn list_history() -> String {
        let res = history::list_history();
        serde_json::to_string(&res).unwrap_or_else(|e| {
            format!(r#"{{"ok":false,"items":[],"error":"serialize error: {e}"}}"#)
        })
    }

    /// Caches a PNG data URL into local history and prunes entries beyond 20 items.
    pub fn record_history_data_url(
        kind: String,
        data_url: String,
        width: i32,
        height: i32,
        label: String,
    ) -> String {
        let res = history::record_history_data_url(
            &kind,
            &data_url,
            width.max(1) as u32,
            height.max(1) as u32,
            &label,
        );
        serde_json::to_string(&res).unwrap_or_else(|e| {
            format!(r#"{{"ok":false,"error":"serialize error: {e}"}}"#)
        })
    }

    /// Records an existing saved PNG/GIF file path into local history.
    pub fn record_history_file(
        kind: String,
        file_path: String,
        width: i32,
        height: i32,
        label: String,
    ) -> String {
        let res = history::record_history_file(
            &kind,
            &file_path,
            width.max(1) as u32,
            height.max(1) as u32,
            &label,
        );
        serde_json::to_string(&res).unwrap_or_else(|e| {
            format!(r#"{{"ok":false,"error":"serialize error: {e}"}}"#)
        })
    }

    /// Reads a cached history item back as a base64 data URL for re-copying or re-pinning.
    pub fn read_history_data_url(id: String) -> String {
        let res = history::read_history_data_url(&id);
        serde_json::to_string(&res).unwrap_or_else(|e| {
            format!(r#"{{"ok":false,"error":"serialize error: {e}"}}"#)
        })
    }

    /// Deletes a single local history item and removes its owned cache file if applicable.
    pub fn delete_history_item(id: String) -> String {
        let res = history::delete_history_item(&id);
        serde_json::to_string(&res).unwrap_or_else(|e| {
            format!(r#"{{"ok":false,"items":[],"error":"serialize error: {e}"}}"#)
        })
    }

    /// Clears all local history entries and removes owned cache files.
    pub fn clear_history() -> String {
        let res = history::clear_history();
        serde_json::to_string(&res).unwrap_or_else(|e| {
            format!(r#"{{"ok":false,"items":[],"error":"serialize error: {e}"}}"#)
        })
    }
}

fn unix_millis() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

fn resolve_default_save_dir() -> PathBuf {
    if let Ok(home) = std::env::var("HOME") {
        return PathBuf::from(home).join("Pictures").join("TRI");
    }
    std::env::temp_dir().join("TRI")
}

fn expand_tilde(path: &str) -> PathBuf {
    if let Some(rest) = path.strip_prefix("~/") {
        if let Ok(home) = std::env::var("HOME") {
            return PathBuf::from(home).join(rest);
        }
    }
    PathBuf::from(path)
}

fn path_to_file_url(path: &Path) -> String {
    let raw = path.to_string_lossy();
    let encoded = raw.replace(' ', "%20");
    if encoded.starts_with('/') {
        format!("file://{encoded}")
    } else {
        format!("file:///{encoded}")
    }
}

fn compute_pixel_crop(
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    screen_width: f64,
    screen_height: f64,
    img_width: u32,
    img_height: u32,
) -> Result<(u32, u32, u32, u32), String> {
    if screen_width <= 0.0 || screen_height <= 0.0 || img_width == 0 || img_height == 0 {
        return Err("无效的屏幕或图片尺寸".to_owned());
    }
    let sx = (img_width as f64) / screen_width;
    let sy = (img_height as f64) / screen_height;

    let px = (x * sx).round().max(0.0) as u32;
    let py = (y * sy).round().max(0.0) as u32;
    let max_x = img_width.saturating_sub(1);
    let max_y = img_height.saturating_sub(1);
    let cx = px.min(max_x);
    let cy = py.min(max_y);

    let pw = (width * sx).round().max(1.0) as u32;
    let ph = (height * sy).round().max(1.0) as u32;
    let cw = pw.min(img_width.saturating_sub(cx)).max(1);
    let ch = ph.min(img_height.saturating_sub(cy)).max(1);
    Ok((cx, cy, cw, ch))
}

fn inside_rounded_rect(x: u32, y: u32, rx: u32, ry: u32, rw: u32, rh: u32, rad: f64) -> bool {
    if rad <= 0.5 {
        return true;
    }
    let lx = (x as f64) - (rx as f64) + 0.5;
    let ly = (y as f64) - (ry as f64) + 0.5;
    let w = rw as f64;
    let h = rh as f64;
    let r = rad.min(w * 0.5).min(h * 0.5);
    let dx = if lx < r {
        r - lx
    } else if lx > w - r {
        lx - (w - r)
    } else {
        0.0
    };
    let dy = if ly < r {
        r - ly
    } else if ly > h - r {
        ly - (h - r)
    } else {
        0.0
    };
    dx * dx + dy * dy <= r * r
}

/// Pixelates one region of an RGBA image in place (with optional rounded-corner clipping).
fn pixelate_region(img: &mut image::RgbaImage, rx: u32, ry: u32, rw: u32, rh: u32, block: u32) {
    pixelate_region_rounded(img, rx, ry, rw, rh, block, 0.0);
}

fn pixelate_region_rounded(
    img: &mut image::RgbaImage,
    rx: u32,
    ry: u32,
    rw: u32,
    rh: u32,
    block: u32,
    radius: f64,
) {
    let (iw, ih) = img.dimensions();
    let x0 = rx.min(iw);
    let y0 = ry.min(ih);
    let x1 = (rx.saturating_add(rw)).min(iw);
    let y1 = (ry.saturating_add(rh)).min(ih);
    let block = block.max(2);
    let mut by = y0;
    while by < y1 {
        let by_end = (by + block).min(y1);
        let mut bx = x0;
        while bx < x1 {
            let bx_end = (bx + block).min(x1);
            let mut sums = [0u64; 4];
            let mut count = 0u64;
            for yy in by..by_end {
                for xx in bx..bx_end {
                    let p = img.get_pixel(xx, yy).0;
                    for c in 0..4 {
                        sums[c] += p[c] as u64;
                    }
                    count += 1;
                }
            }
            if count > 0 {
                let avg = [
                    (sums[0] / count) as u8,
                    (sums[1] / count) as u8,
                    (sums[2] / count) as u8,
                    (sums[3] / count) as u8,
                ];
                for yy in by..by_end {
                    for xx in bx..bx_end {
                        if inside_rounded_rect(xx, yy, x0, y0, x1 - x0, y1 - y0, radius) {
                            img.put_pixel(xx, yy, image::Rgba(avg));
                        }
                    }
                }
            }
            bx = bx_end;
        }
        by = by_end;
    }
}

/// Applies a fast 3-pass separable box blur (smooth Gaussian approximation) to a region,
/// optionally clipped to rounded corners.
fn blur_region_rounded(
    img: &mut image::RgbaImage,
    rx: u32,
    ry: u32,
    rw: u32,
    rh: u32,
    blur_radius_px: u32,
    corner_radius: f64,
) {
    let (iw, ih) = img.dimensions();
    let x0 = rx.min(iw);
    let y0 = ry.min(ih);
    let x1 = (rx.saturating_add(rw)).min(iw);
    let y1 = (ry.saturating_add(rh)).min(ih);
    let cw = x1.saturating_sub(x0) as usize;
    let ch = y1.saturating_sub(y0) as usize;
    if cw < 2 || ch < 2 {
        return;
    }
    let rad = (blur_radius_px.clamp(2, 48)) as usize;
    let mut buf: Vec<[u8; 4]> = Vec::with_capacity(cw * ch);
    for yy in y0..y1 {
        for xx in x0..x1 {
            buf.push(img.get_pixel(xx, yy).0);
        }
    }
    let mut tmp = vec![[0u8; 4]; cw * ch];

    for _pass in 0..3 {
        // Horizontal pass with sliding window
        for y in 0..ch {
            let row = y * cw;
            let mut sum = [0u64; 4];
            let win = (rad * 2 + 1) as u64;
            for k in -(rad as isize)..=(rad as isize) {
                let idx = k.clamp(0, (cw - 1) as isize) as usize;
                let p = buf[row + idx];
                for c in 0..4 {
                    sum[c] += p[c] as u64;
                }
            }
            for x in 0..cw {
                tmp[row + x] = [
                    (sum[0] / win) as u8,
                    (sum[1] / win) as u8,
                    (sum[2] / win) as u8,
                    (sum[3] / win) as u8,
                ];
                let out_x = (x as isize - rad as isize).clamp(0, (cw - 1) as isize) as usize;
                let in_x = (x as isize + rad as isize + 1).clamp(0, (cw - 1) as isize) as usize;
                let po = buf[row + out_x];
                let pi = buf[row + in_x];
                for c in 0..4 {
                    sum[c] = sum[c] + pi[c] as u64 - po[c] as u64;
                }
            }
        }
        // Vertical pass with sliding window
        for x in 0..cw {
            let mut sum = [0u64; 4];
            let win = (rad * 2 + 1) as u64;
            for k in -(rad as isize)..=(rad as isize) {
                let idx = k.clamp(0, (ch - 1) as isize) as usize;
                let p = tmp[idx * cw + x];
                for c in 0..4 {
                    sum[c] += p[c] as u64;
                }
            }
            for y in 0..ch {
                buf[y * cw + x] = [
                    (sum[0] / win) as u8,
                    (sum[1] / win) as u8,
                    (sum[2] / win) as u8,
                    (sum[3] / win) as u8,
                ];
                let out_y = (y as isize - rad as isize).clamp(0, (ch - 1) as isize) as usize;
                let in_y = (y as isize + rad as isize + 1).clamp(0, (ch - 1) as isize) as usize;
                let po = tmp[out_y * cw + x];
                let pi = tmp[in_y * cw + x];
                for c in 0..4 {
                    sum[c] = sum[c] + pi[c] as u64 - po[c] as u64;
                }
            }
        }
    }

    for y in 0..ch {
        for x in 0..cw {
            let gx = x0 + x as u32;
            let gy = y0 + y as u32;
            if inside_rounded_rect(gx, gy, x0, y0, cw as u32, ch as u32, corner_radius) {
                img.put_pixel(gx, gy, image::Rgba(buf[y * cw + x]));
            }
        }
    }
}

fn put_cached_capture(image_path: &str, img: Arc<image::RgbaImage>) {
    let lock = CAPTURED_IMAGE_CACHE.get_or_init(|| Mutex::new(None));
    if let Ok(mut guard) = lock.lock() {
        *guard = Some((image_path.to_owned(), img));
    }
}

fn write_fast_png(img: &image::RgbaImage, out_path: &Path) -> Result<(), String> {
    use image::codecs::png::{CompressionType, FilterType as PngFilterType, PngEncoder};
    use image::{ColorType, ImageEncoder};

    let file = std::fs::File::create(out_path)
        .map_err(|e| format!("创建临时截图文件失败: {e}"))?;
    let mut writer = std::io::BufWriter::new(file);
    let enc = PngEncoder::new_with_quality(&mut writer, CompressionType::Fast, PngFilterType::NoFilter);
    enc.write_image(img.as_raw(), img.width(), img.height(), ColorType::Rgba8.into())
        .map_err(|e| format!("写入 PNG 失败: {e}"))
}

fn get_cached_capture(image_path: &str) -> Result<Arc<image::RgbaImage>, String> {
    let lock = CAPTURED_IMAGE_CACHE.get_or_init(|| Mutex::new(None));
    if let Ok(guard) = lock.lock() {
        if let Some((ref p, ref img)) = *guard {
            if p == image_path {
                return Ok(Arc::clone(img));
            }
        }
    }
    let decoded = Arc::new(
        image::open(image_path)
            .map_err(|e| format!("读取截屏图像失败: {e}"))?
            .to_rgba8(),
    );
    if let Ok(mut guard) = lock.lock() {
        *guard = Some((image_path.to_owned(), Arc::clone(&decoded)));
    }
    Ok(decoded)
}

fn sample_mosaic_grid_from_image(
    img: &image::RgbaImage,
    screen_x: f64,
    screen_y: f64,
    width: f64,
    height: f64,
    screen_width: f64,
    screen_height: f64,
    block_pt: f64,
) -> Result<(u32, u32, Vec<String>), String> {
    let (iw, ih) = img.dimensions();
    if screen_width <= 0.0 || screen_height <= 0.0 || iw == 0 || ih == 0 {
        return Err("无效的屏幕或图片尺寸".to_owned());
    }
    let w = width.max(1.0);
    let h = height.max(1.0);
    let block = block_pt.clamp(8.0, 48.0);
    let cols = (w / block).ceil().max(1.0) as u32;
    let rows = (h / block).ceil().max(1.0) as u32;
    let sx = iw as f64 / screen_width;
    let sy = ih as f64 / screen_height;

    let mut colors = Vec::with_capacity((cols * rows) as usize);
    for r in 0..rows {
        let ty0 = screen_y + (r as f64) * block;
        let ty1 = (ty0 + block).min(screen_y + h);
        let py0 = ((ty0 * sy).floor().max(0.0) as u32).min(ih.saturating_sub(1));
        let py1 = ((ty1 * sy).ceil().max(1.0) as u32).min(ih).max(py0 + 1);
        for c in 0..cols {
            let tx0 = screen_x + (c as f64) * block;
            let tx1 = (tx0 + block).min(screen_x + w);
            let px0 = ((tx0 * sx).floor().max(0.0) as u32).min(iw.saturating_sub(1));
            let px1 = ((tx1 * sx).ceil().max(1.0) as u32).min(iw).max(px0 + 1);

            let step_x = ((px1 - px0) / 8).max(1) as usize;
            let step_y = ((py1 - py0) / 8).max(1) as usize;
            let mut sum_r = 0u64;
            let mut sum_g = 0u64;
            let mut sum_b = 0u64;
            let mut count = 0u64;
            let mut yy = py0;
            while yy < py1 {
                let mut xx = px0;
                while xx < px1 {
                    let p = img.get_pixel(xx, yy).0;
                    sum_r += p[0] as u64;
                    sum_g += p[1] as u64;
                    sum_b += p[2] as u64;
                    count += 1;
                    xx = xx.saturating_add(step_x as u32);
                }
                yy = yy.saturating_add(step_y as u32);
            }
            if count > 0 {
                colors.push(format!(
                    "#{:02x}{:02x}{:02x}",
                    (sum_r / count) as u8,
                    (sum_g / count) as u8,
                    (sum_b / count) as u8,
                ));
            } else {
                colors.push("#343746".to_owned());
            }
        }
    }
    Ok((cols, rows, colors))
}

fn sample_pixel_grid_from_image(
    img: &image::RgbaImage,
    screen_x: f64,
    screen_y: f64,
    screen_width: f64,
    screen_height: f64,
    radius: i32,
) -> Result<PixelGridResult, String> {
    let (iw, ih) = img.dimensions();
    if screen_width <= 0.0 || screen_height <= 0.0 || iw == 0 || ih == 0 {
        return Err("无效的屏幕或图片尺寸".to_owned());
    }
    let sx = iw as f64 / screen_width;
    let sy = ih as f64 / screen_height;
    let cx = ((screen_x * sx).floor() as i64).clamp(0, (iw - 1) as i64) as i32;
    let cy = ((screen_y * sy).floor() as i64).clamp(0, (ih - 1) as i64) as i32;

    let grid_size = (radius * 2 + 1) as u32;
    let mut colors = Vec::with_capacity((grid_size * grid_size) as usize);
    for dy in -radius..=radius {
        let py = cy + dy;
        for dx in -radius..=radius {
            let px = cx + dx;
            if px >= 0 && px < iw as i32 && py >= 0 && py < ih as i32 {
                let p = img.get_pixel(px as u32, py as u32).0;
                colors.push(format!("#{:02x}{:02x}{:02x}", p[0], p[1], p[2]));
            } else {
                colors.push("#090b10".to_owned());
            }
        }
    }
    let center = img.get_pixel(cx as u32, cy as u32).0;
    let hex = format!("#{:02X}{:02X}{:02X}", center[0], center[1], center[2]);
    Ok(PixelGridResult {
        ok: true,
        grid_size,
        pixel_x: cx as u32,
        pixel_y: cy as u32,
        hex,
        r: center[0],
        g: center[1],
        b: center[2],
        colors,
        error: None,
    })
}

/// Applies mosaic regions (JSON `[{x,y,width,height,block?}]` in points relative to
/// the crop) to the cropped image at pixel resolution.
fn apply_mosaics(img: &mut image::RgbaImage, mosaics_json: &str, sx: f64, sy: f64) {
    if mosaics_json.trim().is_empty() || sx <= 0.0 || sy <= 0.0 {
        return;
    }
    let Ok(value) = serde_json::from_str::<serde_json::Value>(mosaics_json) else {
        return;
    };
    let Some(regions) = value.as_array() else {
        return;
    };
    for region in regions {
        let get = |key: &str| region.get(key).and_then(|v| v.as_f64()).unwrap_or(0.0);
        let rw = (get("width") * sx).round().max(0.0) as u32;
        let rh = (get("height") * sy).round().max(0.0) as u32;
        if rw == 0 || rh == 0 {
            continue;
        }
        let rx = (get("x") * sx).round().max(0.0) as u32;
        let ry = (get("y") * sy).round().max(0.0) as u32;
        // Heavy fixed block size in points (default 18pt -> 36px on Retina) so even narrow
        // single-line text strips are completely obliterated and unreadable.
        let raw_block_pt = get("block");
        let block_pt = if raw_block_pt > 0.0 {
            raw_block_pt.clamp(8.0, 48.0)
        } else {
            18.0
        };
        let radius_px = (get("radius").max(0.0) * sx).round();
        let mode = region
            .get("mode")
            .and_then(|v| v.as_str())
            .unwrap_or("mosaic");
        if mode == "blur" {
            let blur_px = ((block_pt * 0.65) * sx).round().clamp(4.0, 42.0) as u32;
            blur_region_rounded(img, rx, ry, rw, rh, blur_px, radius_px);
        } else {
            let block = (block_pt * sx).round().clamp(16.0, 96.0) as u32;
            pixelate_region_rounded(img, rx, ry, rw, rh, block, radius_px);
        }
    }
}

fn crop_region_rgba(
    image_path: &str,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    screen_width: f64,
    screen_height: f64,
) -> Result<image::RgbaImage, String> {
    let img = get_cached_capture(image_path)?;
    let (cx, cy, cw, ch) = compute_pixel_crop(
        x,
        y,
        width,
        height,
        screen_width,
        screen_height,
        img.width(),
        img.height(),
    )?;
    Ok(image::imageops::crop_imm(&*img, cx, cy, cw, ch).to_image())
}

fn crop_region_png(
    image_path: &str,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    screen_width: f64,
    screen_height: f64,
    mosaics_json: &str,
) -> Result<(Vec<u8>, u32, u32), String> {
    let img = get_cached_capture(image_path)?;
    let (cx, cy, cw, ch) = compute_pixel_crop(
        x,
        y,
        width,
        height,
        screen_width,
        screen_height,
        img.width(),
        img.height(),
    )?;
    let mut cropped = image::imageops::crop_imm(&*img, cx, cy, cw, ch).to_image();
    let sx = img.width() as f64 / screen_width;
    let sy = img.height() as f64 / screen_height;
    apply_mosaics(&mut cropped, mosaics_json, sx, sy);
    let rgb = image::DynamicImage::ImageRgba8(cropped).to_rgb8();
    let mut out = Vec::with_capacity((cw as usize * ch as usize) / 2);
    let enc = image::codecs::png::PngEncoder::new_with_quality(
        &mut out,
        image::codecs::png::CompressionType::Default,
        image::codecs::png::FilterType::Adaptive,
    );
    enc.write_image(rgb.as_raw(), cw, ch, image::ColorType::Rgb8.into())
        .map_err(|e| format!("编码 PNG 失败: {e}"))?;
    Ok((out, cw, ch))
}

#[cfg(target_os = "macos")]
#[link(name = "CoreGraphics", kind = "framework")]
unsafe extern "C" {
    fn CGPreflightScreenCaptureAccess() -> bool;
}

fn platform_has_screen_permission() -> bool {
    #[cfg(target_os = "macos")]
    {
        unsafe { CGPreflightScreenCaptureAccess() }
    }
    #[cfg(not(target_os = "macos"))]
    {
        true
    }
}

#[cfg(target_os = "macos")]
fn capture_macos_display_rgba() -> Option<image::RgbaImage> {
    use core_graphics::display::CGDisplay;

    let cg = CGDisplay::main().image()?;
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
    for y in 0..h {
        let row_src = &src[y * bpr..y * bpr + w * 4];
        let row_dst = &mut rgba[y * w * 4..(y + 1) * w * 4];
        for x in 0..w {
            let i = x * 4;
            // CoreGraphics display pixels are BGRA (little-endian 32-bit); swap B <-> R
            row_dst[i] = row_src[i + 2];
            row_dst[i + 1] = row_src[i + 1];
            row_dst[i + 2] = row_src[i];
            row_dst[i + 3] = 255;
        }
    }
    image::RgbaImage::from_raw(w as u32, h as u32, rgba)
}

#[cfg(not(target_os = "macos"))]
fn list_xcap_windows(mon_x: i32, mon_y: i32, scale: f64) -> Vec<WindowBound> {
    let my_pid = std::process::id();
    let safe_scale = if scale > 0.1 { scale } else { 1.0 };
    let Ok(windows) = xcap::Window::all() else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for win in windows {
        if win.pid().ok() == Some(my_pid) {
            continue;
        }
        if win.is_minimized().unwrap_or(false) {
            continue;
        }
        let Ok(wx) = win.x() else { continue };
        let Ok(wy) = win.y() else { continue };
        let Ok(ww) = win.width() else { continue };
        let Ok(wh) = win.height() else { continue };
        if ww < 24 || wh < 24 {
            continue;
        }
        let id = win.id().unwrap_or(0) as i64;
        let owner = win.app_name().unwrap_or_default();
        let title = win.title().unwrap_or_default();
        out.push(WindowBound {
            id,
            owner,
            title,
            x: ((wx - mon_x) as f64 / safe_scale).round() as i32,
            y: ((wy - mon_y) as f64 / safe_scale).round() as i32,
            width: (ww as f64 / safe_scale).round() as i32,
            height: (wh as f64 / safe_scale).round() as i32,
        });
    }
    out
}

fn capture_screen_impl() -> CaptureResult {
    let ts = unix_millis();
    let out_path = std::env::temp_dir().join(format!("vonono-capture-{ts}.png"));

    #[cfg(target_os = "macos")]
    {
        let windows = list_macos_windows();
        // Fast path: direct CoreGraphics in-memory display grab (no subprocess spawn + instant cache prime)
        if let Some(rgba) = capture_macos_display_rgba() {
            let pw = rgba.width();
            let ph = rgba.height();
            if write_fast_png(&rgba, &out_path).is_ok() {
                let path_str = out_path.to_string_lossy().to_string();
                put_cached_capture(&path_str, Arc::new(rgba));
                return CaptureResult {
                    ok: true,
                    image_path: Some(path_str),
                    image_url: Some(path_to_file_url(&out_path)),
                    pixel_width: Some(pw),
                    pixel_height: Some(ph),
                    windows,
                    error: None,
                };
            }
        }

        // Fallback path: system screencapture CLI
        let status = Command::new("/usr/sbin/screencapture")
            .args(["-x", "-m", "-t", "png"])
            .arg(&out_path)
            .status();

        match status {
            Ok(st) if st.success() && out_path.exists() => {
                match image::image_dimensions(&out_path) {
                    Ok((pw, ph)) => {
                        let preload_path = out_path.to_string_lossy().to_string();
                        std::thread::spawn(move || {
                            let _ = get_cached_capture(&preload_path);
                        });
                        CaptureResult {
                            ok: true,
                            image_path: Some(out_path.to_string_lossy().to_string()),
                            image_url: Some(path_to_file_url(&out_path)),
                            pixel_width: Some(pw),
                            pixel_height: Some(ph),
                            windows,
                            error: None,
                        }
                    }
                    Err(e) => CaptureResult {
                        ok: false,
                        image_path: None,
                        image_url: None,
                        pixel_width: None,
                        pixel_height: None,
                        windows: Vec::new(),
                        error: Some(format!("解析截屏尺寸失败: {e}")),
                    },
                }
            }
            Ok(st) => CaptureResult {
                ok: false,
                image_path: None,
                image_url: None,
                pixel_width: None,
                pixel_height: None,
                windows: Vec::new(),
                error: Some(format!(
                    "系统抓屏未成功（退出码 {:?}），请检查「系统设置 → 隐私与安全性 → 屏幕录制」是否已授权",
                    st.code()
                )),
            },
            Err(e) => CaptureResult {
                ok: false,
                image_path: None,
                image_url: None,
                pixel_width: None,
                pixel_height: None,
                windows: Vec::new(),
                error: Some(format!("调用 screencapture 失败: {e}")),
            },
        }
    }

    #[cfg(not(target_os = "macos"))]
    {
        let monitors = match xcap::Monitor::all() {
            Ok(m) if !m.is_empty() => m,
            Ok(_) => {
                return CaptureResult {
                    ok: false,
                    image_path: None,
                    image_url: None,
                    pixel_width: None,
                    pixel_height: None,
                    windows: Vec::new(),
                    error: Some("未检测到可用显示器".to_owned()),
                };
            }
            Err(e) => {
                return CaptureResult {
                    ok: false,
                    image_path: None,
                    image_url: None,
                    pixel_width: None,
                    pixel_height: None,
                    windows: Vec::new(),
                    error: Some(format!("获取显示器失败: {e}")),
                };
            }
        };
        let primary = monitors
            .iter()
            .find(|m| m.is_primary().unwrap_or(false))
            .unwrap_or(&monitors[0]);
        let mon_x = primary.x().unwrap_or(0);
        let mon_y = primary.y().unwrap_or(0);
        let scale = primary.scale_factor().unwrap_or(1.0) as f64;
        let windows = list_xcap_windows(mon_x, mon_y, scale);

        match primary.capture_image() {
            Ok(cap) => {
                let pw = cap.width();
                let ph = cap.height();
                let Some(rgba) = image::RgbaImage::from_raw(pw, ph, cap.into_raw()) else {
                    return CaptureResult {
                        ok: false,
                        image_path: None,
                        image_url: None,
                        pixel_width: None,
                        pixel_height: None,
                        windows: Vec::new(),
                        error: Some("转换屏幕图像缓冲失败".to_owned()),
                    };
                };
                if let Err(err) = write_fast_png(&rgba, &out_path) {
                    return CaptureResult {
                        ok: false,
                        image_path: None,
                        image_url: None,
                        pixel_width: None,
                        pixel_height: None,
                        windows: Vec::new(),
                        error: Some(err),
                    };
                }
                let path_str = out_path.to_string_lossy().to_string();
                put_cached_capture(&path_str, Arc::new(rgba));
                CaptureResult {
                    ok: true,
                    image_path: Some(path_str),
                    image_url: Some(path_to_file_url(&out_path)),
                    pixel_width: Some(pw),
                    pixel_height: Some(ph),
                    windows,
                    error: None,
                }
            }
            Err(e) => CaptureResult {
                ok: false,
                image_path: None,
                image_url: None,
                pixel_width: None,
                pixel_height: None,
                windows: Vec::new(),
                error: Some(format!("抓取屏幕失败: {e}")),
            },
        }
    }
}

#[cfg(target_os = "macos")]
fn list_macos_windows() -> Vec<WindowBound> {
    use core_foundation::array::CFArray;
    use core_foundation::base::{CFType, TCFType};
    use core_foundation::dictionary::CFDictionary;
    use core_foundation::number::CFNumber;
    use core_foundation::string::CFString;
    use core_graphics::display::{
        CGWindowListCopyWindowInfo, kCGNullWindowID, kCGWindowListExcludeDesktopElements,
        kCGWindowListOptionOnScreenOnly,
    };
    use std::ffi::c_void;

    let my_pid = std::process::id() as i64;
    let options = kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements;
    let list_ptr = unsafe { CGWindowListCopyWindowInfo(options, kCGNullWindowID) };
    if list_ptr.is_null() {
        return Vec::new();
    }

    let array: CFArray<CFDictionary<CFString, CFType>> =
        unsafe { CFArray::wrap_under_create_rule(list_ptr as *const _) };

    let k_layer = CFString::new("kCGWindowLayer");
    let k_pid = CFString::new("kCGWindowOwnerPID");
    let k_id = CFString::new("kCGWindowNumber");
    let k_owner = CFString::new("kCGWindowOwnerName");
    let k_name = CFString::new("kCGWindowName");
    let k_bounds = CFString::new("kCGWindowBounds");
    let k_alpha = CFString::new("kCGWindowAlpha");
    let k_x = CFString::new("X");
    let k_y = CFString::new("Y");
    let k_w = CFString::new("Width");
    let k_h = CFString::new("Height");

    let mut windows = Vec::new();

    for i in 0..array.len() {
        let Some(dict) = array.get(i) else {
            continue;
        };

        let layer = dict
            .find(&k_layer)
            .and_then(|v| v.downcast::<CFNumber>())
            .and_then(|n| n.to_i64())
            .unwrap_or(-1);
        if layer != 0 {
            continue;
        }

        let pid = dict
            .find(&k_pid)
            .and_then(|v| v.downcast::<CFNumber>())
            .and_then(|n| n.to_i64())
            .unwrap_or(0);
        if pid == my_pid {
            continue;
        }

        let alpha = dict
            .find(&k_alpha)
            .and_then(|v| v.downcast::<CFNumber>())
            .and_then(|n| n.to_f64())
            .unwrap_or(1.0);
        if alpha <= 0.05 {
            continue;
        }

        let id = dict
            .find(&k_id)
            .and_then(|v| v.downcast::<CFNumber>())
            .and_then(|n| n.to_i64())
            .unwrap_or(i as i64);

        let owner = dict
            .find(&k_owner)
            .and_then(|v| v.downcast::<CFString>())
            .map(|s| s.to_string())
            .unwrap_or_default();

        if owner == "Window Server" || owner == "Dock" || owner == "Control Center" {
            continue;
        }

        let title = dict
            .find(&k_name)
            .and_then(|v| v.downcast::<CFString>())
            .map(|s| s.to_string())
            .unwrap_or_default();

        let Some(bounds_val) = dict.find(&k_bounds) else {
            continue;
        };
        let bounds_dict: CFDictionary<CFString, CFType> = unsafe {
            CFDictionary::wrap_under_get_rule(bounds_val.as_CFTypeRef() as *const c_void as *const _)
        };

        let get_f64 = |key: &CFString| -> f64 {
            bounds_dict
                .find(key)
                .and_then(|v| v.downcast::<CFNumber>())
                .and_then(|n| n.to_f64())
                .unwrap_or(0.0)
        };

        let x = get_f64(&k_x).round() as i32;
        let y = get_f64(&k_y).round() as i32;
        let width = get_f64(&k_w).round() as i32;
        let height = get_f64(&k_h).round() as i32;

        if width < 48 || height < 48 {
            continue;
        }

        windows.push(WindowBound {
            id,
            owner,
            title,
            x,
            y,
            width,
            height,
        });
    }

    windows
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scales_retina_crop_bounds_accurately() {
        let (x, y, w, h) = compute_pixel_crop(100.0, 50.0, 400.0, 200.0, 1512.0, 982.0, 3024, 1964)
            .expect("valid crop");
        assert_eq!((x, y, w, h), (200, 100, 800, 400));
    }

    #[test]
    fn clamps_crop_to_image_edges() {
        let (x, y, w, h) = compute_pixel_crop(1400.0, 900.0, 500.0, 500.0, 1512.0, 982.0, 3024, 1964)
            .expect("clamped crop");
        assert_eq!(x, 2800);
        assert_eq!(y, 1800);
        assert_eq!(w, 224);
        assert_eq!(h, 164);
    }

    #[test]
    fn pixelates_region_to_block_averages() {
        let mut img = image::RgbaImage::from_fn(20, 20, |x, _| {
            if x < 10 {
                image::Rgba([0, 0, 0, 255])
            } else {
                image::Rgba([200, 100, 50, 255])
            }
        });
        pixelate_region(&mut img, 0, 0, 20, 20, 10);
        // Each 10×10 block becomes its average color
        assert_eq!(img.get_pixel(0, 0).0, [0, 0, 0, 255]);
        assert_eq!(img.get_pixel(9, 9).0, [0, 0, 0, 255]);
        assert_eq!(img.get_pixel(10, 0).0, [200, 100, 50, 255]);
        assert_eq!(img.get_pixel(19, 19).0, [200, 100, 50, 255]);
    }

    #[test]
    fn mosaic_json_scales_points_to_pixels() {
        let mut img = image::RgbaImage::from_fn(40, 40, |x, _| {
            image::Rgba([if x % 2 == 0 { 0 } else { 255 }, 0, 0, 255])
        });
        // 10×10 points at 2× scale → 20×20 px region at (10,10) points → (20,20) px
        apply_mosaics(&mut img, r#"[{"x":10,"y":10,"width":10,"height":10}]"#, 2.0, 2.0);
        // Inside the region, alternating stripes are averaged into solid tiles
        let p = img.get_pixel(20, 20).0;
        assert_eq!(p, img.get_pixel(21, 20).0);
        // Outside the region stays untouched
        assert_eq!(img.get_pixel(0, 0).0, [0, 0, 0, 255]);
        assert_eq!(img.get_pixel(1, 0).0, [255, 0, 0, 255]);
    }

    #[test]
    fn samples_opaque_mosaic_grid_for_live_canvas() {
        let img = image::RgbaImage::from_fn(200, 100, |x, _| {
            if x < 100 {
                image::Rgba([20, 40, 60, 255])
            } else {
                image::Rgba([200, 120, 40, 255])
            }
        });
        let (cols, rows, colors) =
            sample_mosaic_grid_from_image(&img, 0.0, 0.0, 100.0, 50.0, 100.0, 50.0, 25.0)
                .expect("mosaic grid");
        assert_eq!((cols, rows), (4, 2));
        assert_eq!(colors.len(), 8);
        assert_eq!(colors[0], "#14283c");
        assert_eq!(colors[2], "#c87828");
    }

    #[test]
    fn samples_pixel_grid_and_center_hex_for_magnifier() {
        let img = image::RgbaImage::from_fn(20, 20, |x, y| {
            if x == 10 && y == 10 {
                image::Rgba([0xbd, 0x93, 0xf9, 255])
            } else {
                image::Rgba([0x28, 0x2a, 0x36, 255])
            }
        });
        let grid = sample_pixel_grid_from_image(&img, 5.0, 5.0, 10.0, 10.0, 2).expect("grid");
        assert!(grid.ok);
        assert_eq!(grid.grid_size, 5);
        assert_eq!((grid.pixel_x, grid.pixel_y), (10, 10));
        assert_eq!(grid.hex, "#BD93F9");
        assert_eq!((grid.r, grid.g, grid.b), (0xbd, 0x93, 0xf9));
        assert_eq!(grid.colors.len(), 25);
        assert_eq!(grid.colors[12], "#bd93f9");
        assert_eq!(grid.colors[0], "#282a36");
    }

    #[test]
    fn blur_and_pixelate_respect_rounded_corners() {
        let mut img = image::RgbaImage::from_fn(40, 40, |x, _| {
            image::Rgba([if x < 20 { 0 } else { 250 }, 50, 100, 255])
        });
        apply_mosaics(
            &mut img,
            r#"[{"x":0,"y":0,"width":40,"height":40,"block":12,"mode":"blur","radius":14}]"#,
            1.0,
            1.0,
        );
        // Outer corner (0,0) lies outside the r=14 rounded rect and stays untouched
        assert_eq!(img.get_pixel(0, 0).0, [0, 50, 100, 255]);
        assert_eq!(img.get_pixel(39, 0).0, [250, 50, 100, 255]);
        // Center seam (20,20) inside the rounded rect is smoothly blurred between 0 and 250
        let center_r = img.get_pixel(20, 20).0[0];
        assert!(center_r > 40 && center_r < 210, "expected blurred midpoint, got {center_r}");
    }
}
