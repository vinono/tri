//! Native screenshot, window bounds detection, scrolling stitch, GIF recording,
//! offline macOS Vision OCR, and local history module for TRI.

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
use std::sync::{Arc, Condvar, Mutex, OnceLock};
use std::time::{SystemTime, UNIX_EPOCH};

enum CapturedPixels {
    Heap(Vec<u8>),
    #[cfg(target_os = "macos")]
    Mmap { ptr: *mut u8, len: usize },
}

unsafe impl Send for CapturedPixels {}
unsafe impl Sync for CapturedPixels {}

impl std::ops::Deref for CapturedPixels {
    type Target = [u8];
    fn deref(&self) -> &[u8] {
        match self {
            Self::Heap(v) => v.as_slice(),
            #[cfg(target_os = "macos")]
            Self::Mmap { ptr, len } if !ptr.is_null() && *len > 0 => unsafe { std::slice::from_raw_parts(*ptr, *len) },
            #[cfg(target_os = "macos")]
            Self::Mmap { .. } => &[],
        }
    }
}

impl Drop for CapturedPixels {
    fn drop(&mut self) {
        #[cfg(target_os = "macos")]
        if let Self::Mmap { ptr, len } = *self {
            if !ptr.is_null() && len > 0 { unsafe { vonono_munmap(ptr.cast(), len) }; }
        }
    }
}

type CapturedImage = image::ImageBuffer<image::Rgba<u8>, CapturedPixels>;

#[derive(Default)]
struct CaptureCacheState {
    active_path: Option<String>,
    pending_path: Option<String>,
    cached: Option<(String, Arc<CapturedImage>)>,
}

static CAPTURED_IMAGE_STATE: OnceLock<(Mutex<CaptureCacheState>, Condvar)> = OnceLock::new();
fn capture_state() -> &'static (Mutex<CaptureCacheState>, Condvar) {
    CAPTURED_IMAGE_STATE.get_or_init(|| (Mutex::new(CaptureCacheState::default()), Condvar::new()))
}

#[cfg(target_os = "macos")]
struct SendCgImage(*const std::ffi::c_void);
#[cfg(target_os = "macos")]
unsafe impl Send for SendCgImage {}

#[native_module("vonono-native")]
fn native(registry: &mut Registry) { registry.module::<ScreenCapture>(); }

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct WindowBound { id: i64, owner: String, title: String, x: i32, y: i32, width: i32, height: i32 }

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct CaptureResult {
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")] image_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")] image_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")] pixel_width: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")] pixel_height: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")] display_x: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")] display_y: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")] display_width: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")] display_height: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")] scale_factor: Option<f64>,
    windows: Vec<WindowBound>,
    #[serde(skip_serializing_if = "Option::is_none")] error: Option<String>,
}
impl CaptureResult {
    fn err(msg: impl Into<String>) -> Self { Self { error: Some(msg.into()), ..Default::default() } }
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct CropResult {
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")] data_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")] saved_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")] pixel_width: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")] pixel_height: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")] error: Option<String>,
}
impl CropResult {
    fn err(msg: impl Into<String>) -> Self { Self { error: Some(msg.into()), ..Default::default() } }
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
struct MosaicGridResult {
    ok: bool, cols: u32, rows: u32, block: f64, colors: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")] error: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct PixelGridResult {
    ok: bool, grid_size: u32, pixel_x: u32, pixel_y: u32, hex: String, r: u8, g: u8, b: u8,
    colors: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")] error: Option<String>,
}
impl PixelGridResult {
    fn err(msg: String) -> Self {
        Self { ok: false, grid_size: 0, pixel_x: 0, pixel_y: 0, hex: "#000000".into(), r: 0, g: 0, b: 0, colors: Vec::new(), error: Some(msg) }
    }
}

#[cfg(target_os = "macos")]
#[link(name = "CoreGraphics", kind = "framework")]
unsafe extern "C" {
    fn CGPreflightScreenCaptureAccess() -> bool;
    fn CGImageRelease(image: *const std::ffi::c_void);
    fn vonono_choose_directory(initial_dir: *const std::os::raw::c_char) -> *mut std::os::raw::c_char;
    fn vonono_free_cstring(ptr: *mut std::os::raw::c_char);
    fn vonono_release_malloc_memory();
    fn vonono_munmap(ptr: *mut std::ffi::c_void, len: usize);
    fn vonono_copy_png_bytes_to_clipboard(bytes: *const u8, len: usize) -> bool;
    fn vonono_active_display_info(
        out_display_id: *mut u32,
        out_x: *mut f64,
        out_y: *mut f64,
        out_w: *mut f64,
        out_h: *mut f64,
        out_scale: *mut f64,
    ) -> bool;
    fn vonono_display_for_point(
        px: f64,
        py: f64,
        out_display_id: *mut u32,
        out_x: *mut f64,
        out_y: *mut f64,
        out_w: *mut f64,
        out_h: *mut f64,
        out_scale: *mut f64,
    ) -> bool;
    fn vonono_capture_display_cgimage(
        display_id: u32,
        has_rect: bool,
        rx: f64,
        ry: f64,
        rw: f64,
        rh: f64,
    ) -> *const std::ffi::c_void;
    fn vonono_write_cgimage_jpeg(
        cg_image: *const std::ffi::c_void,
        jpeg_path: *const std::os::raw::c_char,
        out_w: *mut u32,
        out_h: *mut u32,
    ) -> bool;
    fn vonono_cgimage_to_mmap(
        cg_image: *const std::ffi::c_void,
        out_ptr: *mut *mut std::ffi::c_void,
        out_len: *mut usize,
        out_w: *mut u32,
        out_h: *mut u32,
    ) -> bool;
}

#[cfg(all(target_os = "linux", target_env = "gnu"))]
unsafe extern "C" { fn malloc_trim(pad: usize) -> std::os::raw::c_int; }

const LOW_MEM_DECODED_BUDGET_BYTES: usize = 1024 * 1024;
const LOW_MEM_ENCODED_BUDGET_BYTES: usize = 256 * 1024;

fn configure_low_memory_budget() {
    nsh_core::image::budget().set_limit(LOW_MEM_DECODED_BUDGET_BYTES);
    nsh_core::image::loader::loader().set_encoded_limit(LOW_MEM_ENCODED_BUDGET_BYTES);
}

pub(crate) fn release_os_allocator_memory() {
    #[cfg(target_os = "macos")]
    unsafe { vonono_release_malloc_memory(); }
    #[cfg(all(target_os = "linux", target_env = "gnu"))]
    unsafe { let _ = malloc_trim(0); }
}

fn read_png_dimensions_fast(bytes: &[u8]) -> Option<(u32, u32)> {
    if bytes.len() >= 24 && &bytes[0..8] == b"\x89PNG\r\n\x1a\n" && &bytes[12..16] == b"IHDR" {
        return Some((
            u32::from_be_bytes([bytes[16], bytes[17], bytes[18], bytes[19]]),
            u32::from_be_bytes([bytes[20], bytes[21], bytes[22], bytes[23]]),
        ));
    }
    None
}

fn to_json<T: Serialize>(val: &T) -> String {
    serde_json::to_string(val).unwrap_or_else(|e| format!(r#"{{"ok":false,"error":"serialize error: {e}"}}"#))
}

pub(crate) fn unix_millis() -> u128 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0)
}

static CACHE_ROOT_DIR: OnceLock<Mutex<Option<PathBuf>>> = OnceLock::new();

pub(crate) fn app_cache_dir() -> PathBuf {
    if let Some(lock) = CACHE_ROOT_DIR.get() {
        if let Ok(g) = lock.lock() {
            if let Some(ref dir) = *g {
                let _ = std::fs::create_dir_all(dir);
                return dir.clone();
            }
        }
    }
    let dir = if let Ok(home) = std::env::var("HOME").or_else(|_| std::env::var("USERPROFILE")) {
        #[cfg(target_os = "macos")]
        { PathBuf::from(home).join("Library/Caches/com.tri.screenshot") }
        #[cfg(target_os = "windows")]
        {
            std::env::var("LOCALAPPDATA")
                .map(|p| PathBuf::from(p).join("com.tri.screenshot").join("cache"))
                .unwrap_or_else(|_| PathBuf::from(home).join("AppData/Local/com.tri.screenshot/cache"))
        }
        #[cfg(not(any(target_os = "macos", target_os = "windows")))]
        {
            std::env::var("XDG_CACHE_HOME")
                .map(|p| PathBuf::from(p).join("com.tri.screenshot"))
                .unwrap_or_else(|_| PathBuf::from(home).join(".cache/com.tri.screenshot"))
        }
    } else {
        std::env::temp_dir().join("tri-cache")
    };
    let _ = std::fs::create_dir_all(&dir);
    dir
}

pub(crate) fn app_temp_dir() -> PathBuf {
    let dir = app_cache_dir().join("tmp");
    let _ = std::fs::create_dir_all(&dir);
    dir
}

pub(crate) fn expand_tilde(path: &str) -> PathBuf {
    if let Some(rest) = path.strip_prefix("~/") {
        if let Ok(home) = std::env::var("HOME").or_else(|_| std::env::var("USERPROFILE")) {
            return PathBuf::from(home).join(rest);
        }
    } else if path == "~" {
        if let Ok(home) = std::env::var("HOME").or_else(|_| std::env::var("USERPROFILE")) {
            return PathBuf::from(home);
        }
    }
    PathBuf::from(path)
}

pub(crate) fn path_to_file_url(path: &Path) -> String {
    let encoded: String = path.to_string_lossy().bytes().map(|b| match b {
        b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'/' | b'-' | b'_' | b'.' | b'~' => (b as char).to_string(),
        _ => format!("%{b:02X}"),
    }).collect();
    if encoded.starts_with('/') { format!("file://{encoded}") } else { format!("file:///{encoded}") }
}

pub(crate) fn decode_data_url_bytes(data_url: &str) -> Result<Vec<u8>, String> {
    let encoded = data_url.split_once("base64,").map(|(_, b)| b).ok_or_else(|| "无效的 PNG data URL".to_owned())?;
    base64::engine::general_purpose::STANDARD.decode(encoded).map_err(|e| format!("解码 PNG 数据失败: {e}"))
}

/// Native cross-platform screen capture, scrolling stitch, pure-Rust GIF, offline OCR/QR, and local history engine.
#[module]
pub struct ScreenCapture;

#[module]
impl ScreenCapture {
    /// Configures the cross-platform cache directory from NSH `process.cacheDir`.
    pub fn set_cache_dir(dir: String) {
        let trimmed = dir.trim();
        if trimmed.is_empty() { return; }
        let p = PathBuf::from(trimmed);
        let _ = std::fs::create_dir_all(&p);
        let lock = CACHE_ROOT_DIR.get_or_init(|| Mutex::new(None));
        if let Ok(mut g) = lock.lock() {
            *g = Some(p);
        }
    }

    /// Expands a `~/` path into an absolute filesystem path for `nsh/desktop` APIs.
    pub fn resolve_path(path: String) -> String {
        let expanded = expand_tilde(&path);
        let _ = std::fs::create_dir_all(&expanded);
        expanded.to_string_lossy().to_string()
    }

    /// Returns whether macOS Screen Recording permission is currently granted (always true on Win/Linux).
    pub fn has_screen_permission() -> bool {
        #[cfg(target_os = "macos")] { unsafe { CGPreflightScreenCaptureAccess() } }
        #[cfg(not(target_os = "macos"))] { true }
    }

    /// Opens macOS Screen Recording privacy settings pane.
    pub fn open_screen_permission_settings() -> bool {
        #[cfg(target_os = "macos")]
        { Command::new("open").arg("x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture").status().map(|s| s.success()).unwrap_or(false) }
        #[cfg(not(target_os = "macos"))] { false }
    }

    /// Returns and creates the default screenshot output directory.
    pub fn default_save_dir() -> String {
        configure_low_memory_budget();
        let dir = std::env::var("HOME")
            .or_else(|_| std::env::var("USERPROFILE"))
            .map(|h| PathBuf::from(h).join("Pictures").join("TRI"))
            .unwrap_or_else(|_| app_cache_dir().join("Pictures"));
        let _ = std::fs::create_dir_all(&dir);
        dir.to_string_lossy().to_string()
    }

    /// Applies low-memory image decode/cache limits to the NSH runtime.
    pub fn configure_memory_budget() { configure_low_memory_budget(); }

    /// Releases cached decoded images and asks the OS allocator to reclaim pages.
    pub fn trim_memory(clear_capture_cache: bool) -> String {
        configure_low_memory_budget();
        if clear_capture_cache {
            if let Some((lock, cvar)) = CAPTURED_IMAGE_STATE.get() {
                if let Ok(mut g) = lock.lock() {
                    g.active_path = None;
                    g.cached = None;
                    cvar.notify_all();
                }
            }
        }
        nsh_core::image::budget().clear();
        nsh_core::image::loader::loader().clear();
        release_os_allocator_memory();
        format!(r#"{{"ok":true,"imageCacheUsed":{},"imageCacheLimit":{}}}"#, nsh_core::image::budget().used(), nsh_core::image::budget().limit())
    }

    /// Saves a PNG data URL to an ephemeral cache file for a floating Pin window.
    pub fn save_temp_pin(data_url: String) -> String {
        let res = (|| -> Result<(String, String), String> {
            let bytes = decode_data_url_bytes(&data_url)?;
            let out_path = app_temp_dir().join(format!("tri-pin-{}.png", unix_millis()));
            std::fs::write(&out_path, bytes).map_err(|e| format!("写入贴图临时文件失败: {e}"))?;
            Ok((out_path.to_string_lossy().to_string(), path_to_file_url(&out_path)))
        })();
        match res {
            Ok((fp, fu)) => serde_json::json!({ "ok": true, "filePath": fp, "fileUrl": fu }).to_string(),
            Err(err) => serde_json::json!({ "ok": false, "error": err }).to_string(),
        }
    }

    /// Reads a local PNG file and returns it as a base64 data URL.
    pub fn read_file_data_url(file_path: String) -> String {
        match std::fs::read(&file_path) {
            Ok(bytes) => serde_json::json!({ "ok": true, "dataUrl": format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(&bytes)) }).to_string(),
            Err(e) => serde_json::json!({ "ok": false, "error": format!("读取图片失败: {e}") }).to_string(),
        }
    }

    /// Removes an ephemeral Pin image file created by `save_temp_pin`.
    pub fn cleanup_temp_pin(file_path: String) {
        let path = Path::new(&file_path);
        if path.file_name().and_then(|n| n.to_str()).is_some_and(|n| (n.starts_with("tri-pin-") || n.starts_with("vonono-pin-")) && n.ends_with(".png")) {
            let _ = std::fs::remove_file(path);
        }
    }

    /// Fallback native folder opener for directories outside NSH fs capability roots.
    pub fn open_directory(path: String) -> bool {
        let expanded = expand_tilde(&path);
        let _ = std::fs::create_dir_all(&expanded);
        #[cfg(target_os = "macos")] let cmd = "open";
        #[cfg(target_os = "linux")] let cmd = "xdg-open";
        #[cfg(target_os = "windows")] let cmd = "explorer";
        Command::new(cmd).arg(&expanded).status().map(|s| s.success()).unwrap_or(false)
    }

    /// Opens the OS native directory picker dialog and returns the selected directory path.
    pub fn choose_directory(initial_dir: String) -> String {
        let expanded = expand_tilde(&initial_dir);
        let picked: Option<String> = {
            #[cfg(target_os = "macos")]
            {
                let c_init = std::ffi::CString::new(expanded.to_string_lossy().as_bytes()).ok();
                let ptr = unsafe {
                    vonono_choose_directory(c_init.as_ref().map_or(std::ptr::null(), |c| c.as_ptr()))
                };
                if ptr.is_null() {
                    None
                } else {
                    let s = unsafe { std::ffi::CStr::from_ptr(ptr) }.to_string_lossy().into_owned();
                    unsafe { vonono_free_cstring(ptr) };
                    if s.is_empty() { None } else { Some(s) }
                }
            }
            #[cfg(target_os = "windows")]
            {
                let init_esc = expanded.to_string_lossy().replace('\'', "''");
                let ps = format!(
                    "Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.FolderBrowserDialog; $d.SelectedPath = '{}'; if ($d.ShowDialog() -eq 'OK') {{ Write-Output $d.SelectedPath }}",
                    init_esc
                );
                Command::new("powershell")
                    .args(["-NoProfile", "-STA", "-Command", &ps])
                    .output()
                    .ok()
                    .filter(|o| o.status.success())
                    .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_owned())
                    .filter(|s| !s.is_empty())
            }
            #[cfg(target_os = "linux")]
            {
                let init_str = expanded.to_string_lossy().into_owned();
                Command::new("zenity")
                    .args(["--file-selection", "--directory", "--filename", &format!("{}/", init_str.trim_end_matches('/'))])
                    .output()
                    .ok()
                    .filter(|o| o.status.success())
                    .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_owned())
                    .filter(|s| !s.is_empty())
                    .or_else(|| {
                        Command::new("kdialog")
                            .args(["--getexistingdirectory", &init_str])
                            .output()
                            .ok()
                            .filter(|o| o.status.success())
                            .map(|o| String::from_utf8_lossy(&o.stdout).trim().to_owned())
                            .filter(|s| !s.is_empty())
                    })
            }
        };
        match picked {
            Some(p) => {
                if let Ok(h) = std::env::var("HOME") {
                    if p == h {
                        return "~".to_owned();
                    }
                    if let Some(rest) = p.strip_prefix(&format!("{}/", h.trim_end_matches('/'))) {
                        return format!("~/{rest}");
                    }
                }
                p
            }
            None => String::new(),
        }
    }

    /// Fallback native file-manager reveal for paths outside NSH fs capability roots.
    pub fn reveal_in_finder(path: String) -> bool {
        #[cfg(target_os = "macos")]
        { Command::new("open").args(["-R", &path]).status().map(|s| s.success()).unwrap_or(false) }
        #[cfg(not(target_os = "macos"))]
        { Path::new(&path).parent().is_some_and(|p| Self::open_directory(p.to_string_lossy().to_string())) }
    }

    /// Captures the active monitor under the cursor along with display-local window bounds.
    pub fn capture_screen() -> String { to_json(&capture_screen_impl()) }

    /// Crops the cached screen capture and applies mosaic/blur redactions, returning a PNG data URL.
    pub fn crop_to_data_url(image_path: String, x: f64, y: f64, width: f64, height: f64, screen_width: f64, screen_height: f64, mosaics_json: String) -> String {
        let res = match crop_region_png_ex(&image_path, x, y, width, height, screen_width, screen_height, 0.0, &mosaics_json) {
            Ok((png, pw, ph)) => CropResult { ok: true, data_url: Some(format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(&png))), pixel_width: Some(pw), pixel_height: Some(ph), ..Default::default() },
            Err(err) => CropResult::err(err),
        };
        to_json(&res)
    }

    /// Fast-path native crop directly to clipboard and async local history (with OCR indexing).
    pub fn crop_copy_fast(image_path: String, x: f64, y: f64, width: f64, height: f64, screen_width: f64, screen_height: f64, corner_radius: f64, mosaics_json: String, history_label: String) -> String {
        match crop_region_png_ex(&image_path, x, y, width, height, screen_width, screen_height, corner_radius, &mosaics_json) {
            Ok((png, pw, ph)) => {
                let lw = width.round().max(1.0) as u32;
                let lh = height.round().max(1.0) as u32;
                #[cfg(target_os = "macos")]
                let copied = unsafe { vonono_copy_png_bytes_to_clipboard(png.as_ptr(), png.len()) };
                #[cfg(not(target_os = "macos"))]
                let copied = false;
                if copied {
                    if !history_label.is_empty() {
                        history::record_png_bytes_async("screenshot".to_owned(), png, lw, lh, history_label);
                    }
                    serde_json::json!({ "ok": true, "copied": true, "pixelWidth": pw, "pixelHeight": ph }).to_string()
                } else {
                    let data_url = format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(&png));
                    if !history_label.is_empty() {
                        history::record_png_bytes_async("screenshot".to_owned(), png, lw, lh, history_label);
                    }
                    serde_json::json!({ "ok": true, "copied": false, "dataUrl": data_url, "pixelWidth": pw, "pixelHeight": ph }).to_string()
                }
            }
            Err(err) => to_json(&CropResult::err(err)),
        }
    }

    /// Crops and saves a rectangular region directly to disk as PNG.
    pub fn crop_and_save(image_path: String, x: f64, y: f64, width: f64, height: f64, screen_width: f64, screen_height: f64, save_dir: String, mosaics_json: String) -> String {
        Self::crop_save_fast(image_path, x, y, width, height, screen_width, screen_height, 0.0, save_dir, mosaics_json, String::new())
    }

    /// Fast-path native crop with rounded corners and redactions directly to disk and history.
    pub fn crop_save_fast(image_path: String, x: f64, y: f64, width: f64, height: f64, screen_width: f64, screen_height: f64, corner_radius: f64, save_dir: String, mosaics_json: String, history_label: String) -> String {
        let res = (|| -> Result<CropResult, String> {
            let (png, pw, ph) = crop_region_png_ex(&image_path, x, y, width, height, screen_width, screen_height, corner_radius, &mosaics_json)?;
            let dir = expand_tilde(&save_dir);
            std::fs::create_dir_all(&dir).map_err(|e| format!("创建保存目录失败: {e}"))?;
            let target = dir.join(format!("tri-{}.png", unix_millis()));
            std::fs::write(&target, png).map_err(|e| format!("写入 PNG 文件失败: {e}"))?;
            let saved_str = target.to_string_lossy().to_string();
            if !history_label.is_empty() {
                let lw = width.round().max(1.0) as u32;
                let lh = height.round().max(1.0) as u32;
                history::record_history_file_async("screenshot".to_owned(), saved_str.clone(), lw, lh, history_label);
            }
            Ok(CropResult { ok: true, saved_path: Some(saved_str), pixel_width: Some(pw), pixel_height: Some(ph), ..Default::default() })
        })().unwrap_or_else(CropResult::err);
        to_json(&res)
    }

    /// Saves a composed PNG data URL to the target directory.
    pub fn save_data_url_png(data_url: String, save_dir: String) -> String {
        let res = (|| -> Result<CropResult, String> {
            let bytes = decode_data_url_bytes(&data_url)?;
            let (pw, ph) = read_png_dimensions_fast(&bytes).unwrap_or_else(|| image::load_from_memory(&bytes).map(|i| (i.width(), i.height())).unwrap_or((0, 0)));
            let dir = expand_tilde(&save_dir);
            std::fs::create_dir_all(&dir).map_err(|e| format!("创建保存目录失败: {e}"))?;
            let target = dir.join(format!("tri-{}.png", unix_millis()));
            std::fs::write(&target, bytes).map_err(|e| format!("写入 PNG 文件失败: {e}"))?;
            Ok(CropResult { ok: true, saved_path: Some(target.to_string_lossy().to_string()), pixel_width: Some(pw), pixel_height: Some(ph), ..Default::default() })
        })().unwrap_or_else(CropResult::err);
        to_json(&res)
    }

    /// Samples block-averaged colors for live mosaic preview on the overlay canvas.
    pub fn sample_mosaic_tiles(image_path: String, screen_x: f64, screen_y: f64, width: f64, height: f64, screen_width: f64, screen_height: f64, block_pt: f64) -> String {
        let block = block_pt.clamp(8.0, 48.0);
        let res = get_cached_capture(&image_path)
            .and_then(|img| sample_mosaic_grid_from_image(&img, screen_x, screen_y, width, height, screen_width, screen_height, block))
            .map(|(cols, rows, colors)| MosaicGridResult { ok: true, cols, rows, block, colors, error: None })
            .unwrap_or_else(|e| MosaicGridResult { block, error: Some(e), ..Default::default() });
        to_json(&res)
    }

    /// Samples a pixel neighborhood around the cursor as JSON for the magnifier loupe.
    pub fn sample_pixel_grid(image_path: String, screen_x: f64, screen_y: f64, screen_width: f64, screen_height: f64, radius: i32) -> String {
        let res = get_cached_capture(&image_path)
            .and_then(|img| sample_pixel_grid_from_image(&img, screen_x, screen_y, screen_width, screen_height, radius.clamp(2, 7)))
            .unwrap_or_else(PixelGridResult::err);
        to_json(&res)
    }

    /// Non-blocking packed string pixel sampler for zero-jank 60fps magnifier tracking.
    pub fn sample_pixel_grid_packed(image_path: String, screen_x: f64, screen_y: f64, screen_width: f64, screen_height: f64, radius: i32) -> String {
        match try_get_cached_capture_nonblocking(&image_path) {
            Some(img) => sample_pixel_grid_packed_from_image(&img, screen_x, screen_y, screen_width, screen_height, radius.clamp(2, 7)).unwrap_or_default(),
            None => String::new(),
        }
    }

    /// Releases the active screen capture cache and removes its temporary image file.
    pub fn cleanup_capture(image_path: String) {
        let (lock, cvar) = capture_state();
        if let Ok(mut g) = lock.lock() {
            if image_path.is_empty() || g.active_path.as_deref() == Some(image_path.as_str()) {
                g.active_path = None;
            }
            if image_path.is_empty() || g.cached.as_ref().is_some_and(|(p, _)| p == &image_path) {
                g.cached = None;
            }
            cvar.notify_all();
        }
        let path = Path::new(&image_path);
        if path.file_name().and_then(|n| n.to_str()).is_some_and(|n| (n.starts_with("tri-capture-") || n.starts_with("vonono-capture-")) && (n.ends_with(".png") || n.ends_with(".jpg"))) {
            let _ = std::fs::remove_file(path);
        }
        nsh_core::image::budget().clear();
        nsh_core::image::loader::loader().clear();
        release_os_allocator_memory();
    }

    /// Starts a bidirectional scrolling capture session for the given screen rectangle.
    pub fn start_scroll_capture(x: f64, y: f64, width: f64, height: f64) -> String { to_json(&scroll::start_scroll_capture(x, y, width, height)) }
    /// Captures and stitches one scroll frame synchronously.
    pub fn step_scroll_capture(session_id: String) -> String { to_json(&scroll::step_scroll_capture(&session_id)) }
    /// Triggers one asynchronous scroll capture stitch step in the background.
    pub fn trigger_scroll_step_async(session_id: String) -> bool { scroll::trigger_scroll_step_async(&session_id) }
    /// Polls the latest completed async scroll stitch step result.
    pub fn poll_scroll_step(session_id: String) -> String { scroll::poll_scroll_step(&session_id).map(|r| to_json(&r)).unwrap_or_default() }
    /// Finalizes and exports the stitched scrolling capture image.
    pub fn finish_scroll_capture(session_id: String, save_dir: String) -> String {
        to_json(&scroll::finish_scroll_capture(&session_id, (!save_dir.trim().is_empty()).then_some(save_dir.as_str())))
    }
    /// Cancels an active scrolling capture session and frees its memory.
    pub fn cancel_scroll_capture(session_id: String) { scroll::cancel_scroll_capture(&session_id); }

    /// Starts pure-Rust streaming GIF recording for the specified screen region.
    pub fn start_gif_recording(x: f64, y: f64, width: f64, height: f64, fps: i32) -> String { to_json(&gif_rec::start_gif_recording(x, y, width, height, fps)) }
    /// Stops GIF recording synchronously and writes the encoded file to `save_dir`.
    pub fn stop_gif_recording(save_dir: String) -> String { to_json(&gif_rec::stop_gif_recording(&save_dir)) }
    /// Stops GIF recording asynchronously so the recording UI dismisses immediately.
    pub fn stop_gif_recording_async(save_dir: String) -> bool { gif_rec::stop_gif_recording_async(&save_dir) }
    /// Polls the completion status of an async GIF stop/finalize operation.
    pub fn poll_gif_encode_result() -> String { serde_json::to_string(&gif_rec::poll_gif_encode_result()).unwrap_or_else(|_| r#"{"done":true}"#.into()) }
    /// Cancels an active GIF recording and deletes temporary output.
    pub fn cancel_gif_recording() { gif_rec::cancel_gif_recording(); }
    /// Copies a file path (e.g. GIF) to the OS clipboard across macOS/Windows/Linux.
    pub fn copy_file_to_clipboard(path: String) -> bool { gif_rec::copy_file_to_clipboard(Path::new(&path)) }
    /// Copies an image file's pixel data to the OS clipboard across macOS/Windows/Linux.
    pub fn copy_image_file_to_clipboard(path: String) -> bool { gif_rec::copy_image_file_to_clipboard(Path::new(&path)) }

    /// Runs offline OCR synchronously on a cropped region of the active capture.
    pub fn ocr_crop_region(image_path: String, x: f64, y: f64, width: f64, height: f64, screen_width: f64, screen_height: f64) -> String {
        let res = match crop_region_rgba(&image_path, x, y, width, height, screen_width, screen_height) {
            Ok(img) => ocr::recognize_rgba_image(&img),
            Err(err) => ocr::OcrResult::err(0, err),
        };
        to_json(&res)
    }

    /// Starts asynchronous offline OCR on a cropped region of the active capture.
    pub fn start_ocr_crop_region_async(image_path: String, x: f64, y: f64, width: f64, height: f64, screen_width: f64, screen_height: f64) -> bool {
        match crop_region_rgba(&image_path, x, y, width, height, screen_width, screen_height) {
            Ok(img) => ocr::start_ocr_async(img),
            Err(_) => false,
        }
    }

    /// Starts asynchronous offline OCR directly on an image file (e.g. a pinned screenshot).
    pub fn start_ocr_image_file_async(file_path: String) -> bool {
        match image::open(&file_path).map(|img| img.to_rgba8()) {
            Ok(img) => ocr::start_ocr_async(img),
            Err(_) => false,
        }
    }

    /// Polls the latest asynchronous offline OCR job result.
    pub fn poll_ocr_result() -> String {
        serde_json::to_string(&ocr::poll_ocr_result()).unwrap_or_else(|_| r#"{"done":true}"#.into())
    }

    /// Scans a cropped capture region for one or more QR codes offline.
    pub fn scan_qr_crop_region(image_path: String, x: f64, y: f64, width: f64, height: f64, screen_width: f64, screen_height: f64) -> String {
        let res = match crop_region_rgba(&image_path, x, y, width, height, screen_width, screen_height) {
            Ok(img) => ocr::scan_qr_rgba_image(&img, width, height),
            Err(err) => ocr::QrScanResult::err(0, err),
        };
        to_json(&res)
    }

    /// Lists all locally stored capture history items (newest first).
    pub fn list_history() -> String { to_json(&history::list_history()) }
    /// Searches local capture history across OCR text, label, and kind.
    pub fn search_history(query: String) -> String { to_json(&history::search_history(&query)) }
    /// Updates cached offline OCR text for a local history item.
    pub fn update_history_ocr(id: String, text: String) -> bool { history::update_history_ocr(&id, &text) }
    /// Records a PNG data URL into local history synchronously.
    pub fn record_history_data_url(kind: String, data_url: String, width: i32, height: i32, label: String) -> String {
        to_json(&history::record_history_data_url(&kind, &data_url, width.max(1) as u32, height.max(1) as u32, &label))
    }
    /// Records a PNG data URL into local history asynchronously and triggers background OCR indexing.
    pub fn record_history_data_url_async(kind: String, data_url: String, width: i32, height: i32, label: String) {
        history::record_history_data_url_async(kind, data_url, width.max(1) as u32, height.max(1) as u32, label);
    }
    /// Records an existing image/GIF file into local history synchronously.
    pub fn record_history_file(kind: String, file_path: String, width: i32, height: i32, label: String) -> String {
        to_json(&history::record_history_file(&kind, &file_path, width.max(1) as u32, height.max(1) as u32, &label))
    }
    /// Records an existing image/GIF file into local history asynchronously and triggers background OCR indexing.
    pub fn record_history_file_async(kind: String, file_path: String, width: i32, height: i32, label: String) {
        history::record_history_file_async(kind, file_path, width.max(1) as u32, height.max(1) as u32, label);
    }
    /// Reads a history item's image back as a base64 data URL.
    pub fn read_history_data_url(id: String) -> String { to_json(&history::read_history_data_url(&id)) }
    /// Deletes a single item (and owned cache files) from local history.
    pub fn delete_history_item(id: String) -> String { to_json(&history::delete_history_item(&id)) }
    /// Clears all local capture history and deletes owned cache files.
    pub fn clear_history() -> String { to_json(&history::clear_history()) }
}

fn compute_pixel_crop(x: f64, y: f64, width: f64, height: f64, screen_w: f64, screen_h: f64, img_w: u32, img_h: u32) -> Result<(u32, u32, u32, u32), String> {
    if screen_w <= 0.0 || screen_h <= 0.0 || img_w == 0 || img_h == 0 {
        return Err("无效的屏幕或图片尺寸".to_owned());
    }
    let (sx, sy) = (img_w as f64 / screen_w, img_h as f64 / screen_h);
    let cx = ((x * sx).round().max(0.0) as u32).min(img_w.saturating_sub(1));
    let cy = ((y * sy).round().max(0.0) as u32).min(img_h.saturating_sub(1));
    let cw = ((width * sx).round().max(1.0) as u32).min(img_w.saturating_sub(cx)).max(1);
    let ch = ((height * sy).round().max(1.0) as u32).min(img_h.saturating_sub(cy)).max(1);
    Ok((cx, cy, cw, ch))
}

fn inside_rounded_rect(x: u32, y: u32, rx: u32, ry: u32, rw: u32, rh: u32, rad: f64) -> bool {
    if rad <= 0.5 { return true; }
    let (lx, ly, w, h) = (x as f64 - rx as f64 + 0.5, y as f64 - ry as f64 + 0.5, rw as f64, rh as f64);
    let r = rad.min(w * 0.5).min(h * 0.5);
    let dx = if lx < r { r - lx } else if lx > w - r { lx - (w - r) } else { 0.0 };
    let dy = if ly < r { r - ly } else if ly > h - r { ly - (h - r) } else { 0.0 };
    dx * dx + dy * dy <= r * r
}

fn pixelate_region_rounded(img: &mut image::RgbaImage, rx: u32, ry: u32, rw: u32, rh: u32, block: u32, radius: f64) {
    let (iw, ih) = img.dimensions();
    let (x0, y0, x1, y1, block) = (rx.min(iw), ry.min(ih), rx.saturating_add(rw).min(iw), ry.saturating_add(rh).min(ih), block.max(2));
    for by in (y0..y1).step_by(block as usize) {
        let by_end = (by + block).min(y1);
        for bx in (x0..x1).step_by(block as usize) {
            let bx_end = (bx + block).min(x1);
            let (mut sums, mut count) = ([0u64; 4], 0u64);
            for yy in by..by_end {
                for xx in bx..bx_end {
                    let p = img.get_pixel(xx, yy).0;
                    for c in 0..4 { sums[c] += p[c] as u64; }
                    count += 1;
                }
            }
            if count > 0 {
                let avg = image::Rgba([(sums[0] / count) as u8, (sums[1] / count) as u8, (sums[2] / count) as u8, (sums[3] / count) as u8]);
                for yy in by..by_end {
                    for xx in bx..bx_end {
                        if inside_rounded_rect(xx, yy, x0, y0, x1 - x0, y1 - y0, radius) { img.put_pixel(xx, yy, avg); }
                    }
                }
            }
        }
    }
}

fn blur_axis(src: &[[u8; 4]], dst: &mut [[u8; 4]], outer: usize, inner: usize, rad: usize, idx: impl Fn(usize, usize) -> usize) {
    let win = (rad * 2 + 1) as u64;
    let hi = (inner - 1) as isize;
    for o in 0..outer {
        let mut sum = [0u64; 4];
        for k in -(rad as isize)..=(rad as isize) {
            let p = src[idx(o, k.clamp(0, hi) as usize)];
            for c in 0..4 { sum[c] += p[c] as u64; }
        }
        for i in 0..inner {
            dst[idx(o, i)] = [(sum[0] / win) as u8, (sum[1] / win) as u8, (sum[2] / win) as u8, (sum[3] / win) as u8];
            let po = src[idx(o, (i as isize - rad as isize).clamp(0, hi) as usize)];
            let pi = src[idx(o, (i as isize + rad as isize + 1).clamp(0, hi) as usize)];
            for c in 0..4 { sum[c] = sum[c] + pi[c] as u64 - po[c] as u64; }
        }
    }
}

fn blur_region_rounded(img: &mut image::RgbaImage, rx: u32, ry: u32, rw: u32, rh: u32, blur_radius_px: u32, corner_radius: f64) {
    let (iw, ih) = img.dimensions();
    let (x0, y0, x1, y1) = (rx.min(iw), ry.min(ih), rx.saturating_add(rw).min(iw), ry.saturating_add(rh).min(ih));
    let (cw, ch) = (x1.saturating_sub(x0) as usize, y1.saturating_sub(y0) as usize);
    if cw < 2 || ch < 2 { return; }
    let rad = blur_radius_px.clamp(2, 48) as usize;
    let mut buf: Vec<[u8; 4]> = (y0..y1).flat_map(|yy| (x0..x1).map(move |xx| (xx, yy))).map(|(xx, yy)| img.get_pixel(xx, yy).0).collect();
    let mut tmp = vec![[0u8; 4]; cw * ch];
    for _ in 0..3 {
        blur_axis(&buf, &mut tmp, ch, cw, rad, |y, x| y * cw + x);
        blur_axis(&tmp, &mut buf, cw, ch, rad, |x, y| y * cw + x);
    }
    for y in 0..ch {
        for x in 0..cw {
            let (gx, gy) = (x0 + x as u32, y0 + y as u32);
            if inside_rounded_rect(gx, gy, x0, y0, cw as u32, ch as u32, corner_radius) {
                img.put_pixel(gx, gy, image::Rgba(buf[y * cw + x]));
            }
        }
    }
}

#[cfg(not(target_os = "macos"))]
fn put_cached_capture(image_path: &str, img: Arc<CapturedImage>) {
    let (lock, cvar) = capture_state();
    if let Ok(mut g) = lock.lock() {
        g.active_path = Some(image_path.to_owned());
        g.pending_path = None;
        g.cached = Some((image_path.to_owned(), img));
        cvar.notify_all();
    }
}

#[cfg_attr(target_os = "macos", allow(dead_code))]
fn write_fast_png(img: &image::RgbaImage, out_path: &Path) -> Result<(), String> {
    use image::codecs::png::{CompressionType, FilterType, PngEncoder};
    let (w, h) = img.dimensions();
    let mut rgb = Vec::with_capacity((w as usize) * (h as usize) * 3);
    for px in img.as_raw().chunks_exact(4) { rgb.extend_from_slice(&px[..3]); }
    let mut writer = std::io::BufWriter::new(std::fs::File::create(out_path).map_err(|e| format!("创建临时截图文件失败: {e}"))?);
    PngEncoder::new_with_quality(&mut writer, CompressionType::Fast, FilterType::Sub)
        .write_image(&rgb, w, h, image::ColorType::Rgb8.into())
        .map_err(|e| format!("写入 PNG 失败: {e}"))
}

fn try_get_cached_capture_nonblocking(image_path: &str) -> Option<Arc<CapturedImage>> {
    let (lock, _) = capture_state();
    if let Ok(g) = lock.lock() {
        if let Some((ref p, ref img)) = g.cached {
            if p == image_path { return Some(Arc::clone(img)); }
        }
        if g.pending_path.as_deref() == Some(image_path) {
            return None;
        }
    }
    get_cached_capture(image_path).ok()
}

fn get_cached_capture(image_path: &str) -> Result<Arc<CapturedImage>, String> {
    let (lock, cvar) = capture_state();
    if let Ok(mut g) = lock.lock() {
        while g.pending_path.as_deref() == Some(image_path) && !g.cached.as_ref().is_some_and(|(p, _)| p == image_path) {
            g = match cvar.wait(g) {
                Ok(next) => next,
                Err(poisoned) => poisoned.into_inner(),
            };
        }
        if let Some((ref p, ref img)) = g.cached {
            if p == image_path { return Ok(Arc::clone(img)); }
        }
    }
    let rgba = image::open(image_path).map_err(|e| format!("读取截屏图像失败: {e}"))?.to_rgba8();
    let (w, h) = rgba.dimensions();
    let decoded = Arc::new(CapturedImage::from_raw(w, h, CapturedPixels::Heap(rgba.into_raw())).ok_or_else(|| "构造截屏缓存失败".to_owned())?);
    if let Ok(mut g) = lock.lock() {
        g.cached = Some((image_path.to_owned(), Arc::clone(&decoded)));
        cvar.notify_all();
    }
    Ok(decoded)
}

fn sample_mosaic_grid_from_image<C: std::ops::Deref<Target = [u8]>>(
    img: &image::ImageBuffer<image::Rgba<u8>, C>,
    screen_x: f64, screen_y: f64, width: f64, height: f64, screen_w: f64, screen_h: f64, block_pt: f64,
) -> Result<(u32, u32, Vec<String>), String> {
    let (iw, ih) = img.dimensions();
    if screen_w <= 0.0 || screen_h <= 0.0 || iw == 0 || ih == 0 { return Err("无效的屏幕或图片尺寸".to_owned()); }
    let (w, h, block) = (width.max(1.0), height.max(1.0), block_pt.clamp(8.0, 48.0));
    let (cols, rows) = ((w / block).ceil().max(1.0) as u32, (h / block).ceil().max(1.0) as u32);
    let (sx, sy) = (iw as f64 / screen_w, ih as f64 / screen_h);
    let mut colors = Vec::with_capacity((cols * rows) as usize);
    for r in 0..rows {
        let ty0 = screen_y + r as f64 * block;
        let py0 = ((ty0 * sy).floor().max(0.0) as u32).min(ih.saturating_sub(1));
        let py1 = (((ty0 + block).min(screen_y + h) * sy).ceil().max(1.0) as u32).min(ih).max(py0 + 1);
        for c in 0..cols {
            let tx0 = screen_x + c as f64 * block;
            let px0 = ((tx0 * sx).floor().max(0.0) as u32).min(iw.saturating_sub(1));
            let px1 = (((tx0 + block).min(screen_x + w) * sx).ceil().max(1.0) as u32).min(iw).max(px0 + 1);
            let (stx, sty) = (((px1 - px0) / 8).max(1) as usize, ((py1 - py0) / 8).max(1) as usize);
            let (mut sr, mut sg, mut sb, mut cnt) = (0u64, 0u64, 0u64, 0u64);
            for yy in (py0..py1).step_by(sty) {
                for xx in (px0..px1).step_by(stx) {
                    let p = img.get_pixel(xx, yy).0;
                    sr += p[0] as u64; sg += p[1] as u64; sb += p[2] as u64; cnt += 1;
                }
            }
            colors.push(if cnt > 0 { format!("#{:02x}{:02x}{:02x}", (sr / cnt) as u8, (sg / cnt) as u8, (sb / cnt) as u8) } else { "#343746".into() });
        }
    }
    Ok((cols, rows, colors))
}

fn sample_pixel_grid_from_image<C: std::ops::Deref<Target = [u8]>>(
    img: &image::ImageBuffer<image::Rgba<u8>, C>,
    screen_x: f64, screen_y: f64, screen_w: f64, screen_h: f64, radius: i32,
) -> Result<PixelGridResult, String> {
    let (iw, ih) = img.dimensions();
    if screen_w <= 0.0 || screen_h <= 0.0 || iw == 0 || ih == 0 { return Err("无效的屏幕或图片尺寸".to_owned()); }
    let cx = ((screen_x * iw as f64 / screen_w).floor() as i64).clamp(0, (iw - 1) as i64) as i32;
    let cy = ((screen_y * ih as f64 / screen_h).floor() as i64).clamp(0, (ih - 1) as i64) as i32;
    let grid_size = (radius * 2 + 1) as u32;
    let mut colors = Vec::with_capacity((grid_size * grid_size) as usize);
    for dy in -radius..=radius {
        for dx in -radius..=radius {
            let (px, py) = (cx + dx, cy + dy);
            if px >= 0 && px < iw as i32 && py >= 0 && py < ih as i32 {
                let p = img.get_pixel(px as u32, py as u32).0;
                colors.push(format!("#{:02x}{:02x}{:02x}", p[0], p[1], p[2]));
            } else { colors.push("#090b10".into()); }
        }
    }
    let c = img.get_pixel(cx as u32, cy as u32).0;
    Ok(PixelGridResult { ok: true, grid_size, pixel_x: cx as u32, pixel_y: cy as u32, hex: format!("#{:02X}{:02X}{:02X}", c[0], c[1], c[2]), r: c[0], g: c[1], b: c[2], colors, error: None })
}

fn sample_pixel_grid_packed_from_image<C: std::ops::Deref<Target = [u8]>>(
    img: &image::ImageBuffer<image::Rgba<u8>, C>,
    screen_x: f64, screen_y: f64, screen_w: f64, screen_h: f64, radius: i32,
) -> Option<String> {
    use std::fmt::Write as _;
    const HEX_LO: &[u8; 16] = b"0123456789abcdef";
    let (iw, ih) = img.dimensions();
    if screen_w <= 0.0 || screen_h <= 0.0 || iw == 0 || ih == 0 { return None; }
    let cx = ((screen_x * iw as f64 / screen_w).floor() as i64).clamp(0, (iw - 1) as i64) as i32;
    let cy = ((screen_y * ih as f64 / screen_h).floor() as i64).clamp(0, (ih - 1) as i64) as i32;
    let grid_size = (radius * 2 + 1) as u32;
    let c = img.get_pixel(cx as u32, cy as u32).0;
    let mut out = String::with_capacity(48 + (grid_size * grid_size * 6) as usize);
    let _ = write!(out, "{grid_size}|{cx}|{cy}|#{:02X}{:02X}{:02X}|{}|{}|{}|", c[0], c[1], c[2], c[0], c[1], c[2]);
    let raw = img.as_raw();
    let stride = (iw as usize) * 4;
    for dy in -radius..=radius {
        let py = cy + dy;
        let row_ok = py >= 0 && py < ih as i32;
        let row_off = if row_ok { (py as usize) * stride } else { 0 };
        for dx in -radius..=radius {
            let px = cx + dx;
            if row_ok && px >= 0 && px < iw as i32 {
                let off = row_off + (px as usize) * 4;
                let (r, g, b) = (raw[off], raw[off + 1], raw[off + 2]);
                out.push(HEX_LO[(r >> 4) as usize] as char);
                out.push(HEX_LO[(r & 0x0f) as usize] as char);
                out.push(HEX_LO[(g >> 4) as usize] as char);
                out.push(HEX_LO[(g & 0x0f) as usize] as char);
                out.push(HEX_LO[(b >> 4) as usize] as char);
                out.push(HEX_LO[(b & 0x0f) as usize] as char);
            } else {
                out.push_str("090b10");
            }
        }
    }
    Some(out)
}

fn apply_mosaics(img: &mut image::RgbaImage, mosaics_json: &str, sx: f64, sy: f64) {
    if mosaics_json.trim().is_empty() || sx <= 0.0 || sy <= 0.0 { return; }
    let Ok(serde_json::Value::Array(regions)) = serde_json::from_str::<serde_json::Value>(mosaics_json) else { return };
    for r in regions {
        let get = |k: &str| r.get(k).and_then(|v| v.as_f64()).unwrap_or(0.0);
        let (rw, rh) = ((get("width") * sx).round().max(0.0) as u32, (get("height") * sy).round().max(0.0) as u32);
        if rw == 0 || rh == 0 { continue; }
        let (rx, ry) = ((get("x") * sx).round().max(0.0) as u32, (get("y") * sy).round().max(0.0) as u32);
        let block_pt = { let b = get("block"); if b > 0.0 { b.clamp(8.0, 48.0) } else { 18.0 } };
        let radius_px = (get("radius").max(0.0) * sx).round();
        if r.get("mode").and_then(|v| v.as_str()) == Some("blur") {
            blur_region_rounded(img, rx, ry, rw, rh, ((block_pt * 0.65) * sx).round().clamp(4.0, 42.0) as u32, radius_px);
        } else {
            pixelate_region_rounded(img, rx, ry, rw, rh, (block_pt * sx).round().clamp(16.0, 96.0) as u32, radius_px);
        }
    }
}

fn crop_region_rgba(image_path: &str, x: f64, y: f64, width: f64, height: f64, screen_w: f64, screen_h: f64) -> Result<image::RgbaImage, String> {
    let img = get_cached_capture(image_path)?;
    let (cx, cy, cw, ch) = compute_pixel_crop(x, y, width, height, screen_w, screen_h, img.width(), img.height())?;
    Ok(image::imageops::crop_imm(&*img, cx, cy, cw, ch).to_image())
}

fn apply_rounded_corners_aa(img: &mut image::RgbaImage, radius_px: f64) {
    let (w, h) = img.dimensions();
    let r = radius_px.min(w as f64 * 0.5).min(h as f64 * 0.5);
    if r <= 0.5 || w == 0 || h == 0 { return; }
    let r_ceil = (r.ceil() as u32).min(w).min(h);
    let wf = w as f64;
    let hf = h as f64;
    // Process only the 4 corner r×r squares for O(r^2) speed
    let corners = [
        (0..r_ceil, 0..r_ceil, r, r),
        (w.saturating_sub(r_ceil)..w, 0..r_ceil, wf - r, r),
        (0..r_ceil, h.saturating_sub(r_ceil)..h, r, hf - r),
        (w.saturating_sub(r_ceil)..w, h.saturating_sub(r_ceil)..h, wf - r, hf - r),
    ];
    for (xr, yr, cx, cy) in corners {
        for y in yr {
            let dy = (y as f64 + 0.5) - cy;
            for x in xr.clone() {
                let dx = (x as f64 + 0.5) - cx;
                let dist = (dx * dx + dy * dy).sqrt() - r;
                if dist >= 0.5 {
                    img.get_pixel_mut(x, y).0[3] = 0;
                } else if dist > -0.5 {
                    let cov = (0.5 - dist).clamp(0.0, 1.0);
                    let px = img.get_pixel_mut(x, y);
                    px.0[3] = ((px.0[3] as f64) * cov).round() as u8;
                }
            }
        }
    }
}

fn crop_region_png_ex(image_path: &str, x: f64, y: f64, width: f64, height: f64, screen_w: f64, screen_h: f64, corner_radius_pt: f64, mosaics_json: &str) -> Result<(Vec<u8>, u32, u32), String> {
    use image::codecs::png::{CompressionType, FilterType, PngEncoder};
    let img = get_cached_capture(image_path)?;
    let (cx, cy, cw, ch) = compute_pixel_crop(x, y, width, height, screen_w, screen_h, img.width(), img.height())?;
    let sx = img.width() as f64 / screen_w;
    let sy = img.height() as f64 / screen_h;
    let mut cropped = image::imageops::crop_imm(&*img, cx, cy, cw, ch).to_image();
    apply_mosaics(&mut cropped, mosaics_json, sx, sy);
    let rad_px = (corner_radius_pt.max(0.0) * sx).min(cw as f64 * 0.5).min(ch as f64 * 0.5);
    let mut out = Vec::with_capacity((cw as usize * ch as usize) / 2);
    if rad_px > 0.5 {
        apply_rounded_corners_aa(&mut cropped, rad_px);
        PngEncoder::new_with_quality(&mut out, CompressionType::Fast, FilterType::Sub)
            .write_image(cropped.as_raw(), cw, ch, image::ColorType::Rgba8.into())
            .map_err(|e| format!("编码 PNG 失败: {e}"))?;
    } else {
        let mut rgb = Vec::with_capacity((cw as usize) * (ch as usize) * 3);
        for px in cropped.as_raw().chunks_exact(4) { rgb.extend_from_slice(&px[..3]); }
        PngEncoder::new_with_quality(&mut out, CompressionType::Fast, FilterType::Sub)
            .write_image(&rgb, cw, ch, image::ColorType::Rgb8.into())
            .map_err(|e| format!("编码 PNG 失败: {e}"))?;
    }
    Ok((out, cw, ch))
}

/// Clips and translates global window bounds into display-local coordinates for multi-monitor capture.
fn clip_window_to_display(mut win: WindowBound, dx: i32, dy: i32, dw: i32, dh: i32) -> Option<WindowBound> {
    if dw <= 0 || dh <= 0 {
        return None;
    }
    let x0 = (win.x - dx).max(0);
    let y0 = (win.y - dy).max(0);
    let x1 = (win.x + win.width - dx).min(dw);
    let y1 = (win.y + win.height - dy).min(dh);
    let w = x1 - x0;
    let h = y1 - y0;
    if w < 24 || h < 24 {
        return None;
    }
    win.x = x0;
    win.y = y0;
    win.width = w;
    win.height = h;
    Some(win)
}

#[cfg(target_os = "macos")]
pub(crate) fn capture_macos_region_rgba(x: i32, y: i32, width: i32, height: i32) -> Option<image::RgbaImage> {
    if width <= 0 || height <= 0 {
        return None;
    }
    let (mut did, mut dx, mut dy, mut dw, mut dh, mut scale) = (0u32, 0.0, 0.0, 0.0, 0.0, 1.0);
    unsafe {
        vonono_display_for_point(
            x as f64 + width as f64 * 0.5,
            y as f64 + height as f64 * 0.5,
            &mut did,
            &mut dx,
            &mut dy,
            &mut dw,
            &mut dh,
            &mut scale,
        );
    }
    let cg_ptr = unsafe { vonono_capture_display_cgimage(did, true, x as f64, y as f64, width as f64, height as f64) };
    if cg_ptr.is_null() {
        return None;
    }
    let (mut ptr, mut len, mut mw, mut mh) = (std::ptr::null_mut(), 0usize, 0u32, 0u32);
    let mapped = unsafe { vonono_cgimage_to_mmap(cg_ptr, &mut ptr, &mut len, &mut mw, &mut mh) };
    unsafe { CGImageRelease(cg_ptr) };
    if !mapped || ptr.is_null() || len == 0 || mw == 0 || mh == 0 {
        return None;
    }
    let bytes = unsafe { std::slice::from_raw_parts(ptr.cast::<u8>(), len) }.to_vec();
    unsafe { vonono_munmap(ptr, len) };
    image::RgbaImage::from_raw(mw, mh, bytes)
}

#[cfg(target_os = "macos")]
fn capture_macos_display_jpeg_and_async_mmap(display_id: u32, jpeg_path: &Path) -> Option<(u32, u32)> {
    let cg_ptr = unsafe { vonono_capture_display_cgimage(display_id, false, 0.0, 0.0, 0.0, 0.0) };
    if cg_ptr.is_null() { return None; }
    let Ok(c_path) = std::ffi::CString::new(jpeg_path.to_string_lossy().as_ref()) else {
        unsafe { CGImageRelease(cg_ptr) }; return None;
    };
    let (mut w, mut h) = (0u32, 0u32);
    let ok = unsafe { vonono_write_cgimage_jpeg(cg_ptr, c_path.as_ptr(), &mut w, &mut h) };
    if !ok || w == 0 || h == 0 {
        unsafe { CGImageRelease(cg_ptr) };
        return None;
    }
    let path_str = jpeg_path.to_string_lossy().to_string();
    {
        let (lock, _) = capture_state();
        if let Ok(mut g) = lock.lock() {
            g.active_path = Some(path_str.clone());
            g.pending_path = Some(path_str.clone());
            g.cached = None;
        }
    }
    let send_cg = SendCgImage(cg_ptr);
    std::thread::spawn(move || {
        let send_cg = send_cg;
        let (mut ptr, mut len, mut mw, mut mh) = (std::ptr::null_mut(), 0usize, 0u32, 0u32);
        let mapped = unsafe { vonono_cgimage_to_mmap(send_cg.0, &mut ptr, &mut len, &mut mw, &mut mh) };
        unsafe { CGImageRelease(send_cg.0) };
        let img = if mapped && !ptr.is_null() && len > 0 && mw > 0 && mh > 0 {
            CapturedImage::from_raw(mw, mh, CapturedPixels::Mmap { ptr: ptr.cast::<u8>(), len }).map(Arc::new)
        } else {
            None
        };
        let (lock, cvar) = capture_state();
        if let Ok(mut g) = lock.lock() {
            if g.pending_path.as_deref() == Some(path_str.as_str()) {
                g.pending_path = None;
            }
            if g.active_path.as_deref() == Some(path_str.as_str()) {
                if let Some(captured) = img {
                    g.cached = Some((path_str, captured));
                }
            }
            cvar.notify_all();
        }
    });
    Some((w, h))
}

#[cfg(target_os = "windows")]
fn cursor_point_windows() -> Option<(i32, i32)> {
    #[repr(C)]
    struct Point { x: i32, y: i32 }
    #[link(name = "user32")]
    unsafe extern "system" {
        fn GetCursorPos(lp_point: *mut Point) -> i32;
    }
    let mut pt = Point { x: 0, y: 0 };
    if unsafe { GetCursorPos(&mut pt) } != 0 {
        Some((pt.x, pt.y))
    } else {
        None
    }
}

#[cfg(not(target_os = "macos"))]
fn list_xcap_windows(mon_x: i32, mon_y: i32, mon_w_pt: i32, mon_h_pt: i32, scale: f64) -> Vec<WindowBound> {
    let (my_pid, s) = (std::process::id(), if scale > 0.1 { scale } else { 1.0 });
    let Ok(windows) = xcap::Window::all() else { return Vec::new() };
    windows.into_iter().filter_map(|win| {
        if win.pid().ok() == Some(my_pid) || win.is_minimized().unwrap_or(false) { return None; }
        let (wx, wy, ww, wh) = (win.x().ok()?, win.y().ok()?, win.width().ok()?, win.height().ok()?);
        if ww < 24 || wh < 24 { return None; }
        let local = WindowBound {
            id: win.id().unwrap_or(0) as i64,
            owner: win.app_name().unwrap_or_default(),
            title: win.title().unwrap_or_default(),
            x: ((wx - mon_x) as f64 / s).round() as i32,
            y: ((wy - mon_y) as f64 / s).round() as i32,
            width: (ww as f64 / s).round() as i32,
            height: (wh as f64 / s).round() as i32,
        };
        clip_window_to_display(local, 0, 0, mon_w_pt, mon_h_pt)
    }).collect()
}

fn capture_screen_impl() -> CaptureResult {
    configure_low_memory_budget();
    let ts = unix_millis();
    let out_path = app_temp_dir().join(format!("tri-capture-{ts}.png"));

    #[cfg(target_os = "macos")]
    {
        let (mut did, mut dx, mut dy, mut dw, mut dh, mut scale) = (0u32, 0.0, 0.0, 0.0, 0.0, 2.0);
        unsafe { vonono_active_display_info(&mut did, &mut dx, &mut dy, &mut dw, &mut dh, &mut scale); }
        let windows = list_macos_windows_for_display(dx.round() as i32, dy.round() as i32, dw.round() as i32, dh.round() as i32);
        let jpg_path = app_temp_dir().join(format!("tri-capture-{ts}.jpg"));
        if let Some((pw, ph)) = capture_macos_display_jpeg_and_async_mmap(did, &jpg_path) {
            let path_str = jpg_path.to_string_lossy().to_string();
            return CaptureResult {
                ok: true,
                image_path: Some(path_str),
                image_url: Some(path_to_file_url(&jpg_path)),
                pixel_width: Some(pw),
                pixel_height: Some(ph),
                display_x: Some(dx),
                display_y: Some(dy),
                display_width: (dw > 0.0).then_some(dw),
                display_height: (dh > 0.0).then_some(dh),
                scale_factor: Some(scale),
                windows,
                error: None,
            };
        }
        let rect_arg = format!("{},{},{},{}", dx.round() as i32, dy.round() as i32, dw.round().max(1.0) as i32, dh.round().max(1.0) as i32);
        match Command::new("/usr/sbin/screencapture").args(["-x", "-t", "png", "-R", &rect_arg]).arg(&out_path).status() {
            Ok(st) if st.success() && out_path.exists() => match image::image_dimensions(&out_path) {
                Ok((pw, ph)) => {
                    let path_str = out_path.to_string_lossy().to_string();
                    let preload = path_str.clone();
                    std::thread::spawn(move || { let _ = get_cached_capture(&preload); });
                    CaptureResult {
                        ok: true,
                        image_path: Some(path_str),
                        image_url: Some(path_to_file_url(&out_path)),
                        pixel_width: Some(pw),
                        pixel_height: Some(ph),
                        display_x: Some(dx),
                        display_y: Some(dy),
                        display_width: (dw > 0.0).then_some(dw),
                        display_height: (dh > 0.0).then_some(dh),
                        scale_factor: Some(scale),
                        windows,
                        error: None,
                    }
                }
                Err(e) => CaptureResult::err(format!("解析截屏尺寸失败: {e}")),
            },
            Ok(st) => CaptureResult::err(format!("系统抓屏未成功（退出码 {:?}），请检查「系统设置 → 隐私与安全性 → 屏幕录制」是否已授权", st.code())),
            Err(e) => CaptureResult::err(format!("调用 screencapture 失败: {e}")),
        }
    }

    #[cfg(not(target_os = "macos"))]
    {
        let monitors = match xcap::Monitor::all() {
            Ok(m) if !m.is_empty() => m,
            Ok(_) => return CaptureResult::err("未检测到可用显示器"),
            Err(e) => return CaptureResult::err(format!("获取显示器失败: {e}")),
        };
        #[cfg(target_os = "windows")]
        let active_from_cursor = cursor_point_windows().and_then(|(cx, cy)| xcap::Monitor::from_point(cx, cy).ok());
        #[cfg(not(target_os = "windows"))]
        let active_from_cursor: Option<xcap::Monitor> = None;

        let target = active_from_cursor.unwrap_or_else(|| {
            monitors.iter().find(|m| m.is_primary().unwrap_or(false)).cloned().unwrap_or_else(|| monitors[0].clone())
        });
        let mx = target.x().unwrap_or(0);
        let my = target.y().unwrap_or(0);
        let scale = (target.scale_factor().unwrap_or(1.0) as f64).max(0.5);
        match target.capture_image() {
            Ok(cap) => {
                let (pw, ph) = (cap.width(), cap.height());
                let dw = (pw as f64 / scale).round();
                let dh = (ph as f64 / scale).round();
                let dx = (mx as f64 / scale).round();
                let dy = (my as f64 / scale).round();
                let windows = list_xcap_windows(mx, my, dw as i32, dh as i32, scale);
                let Some(rgba) = image::RgbaImage::from_raw(pw, ph, cap.into_raw()) else { return CaptureResult::err("转换屏幕图像缓冲失败"); };
                if let Err(err) = write_fast_png(&rgba, &out_path) { return CaptureResult::err(err); }
                let path_str = out_path.to_string_lossy().to_string();
                if let Some(c) = CapturedImage::from_raw(pw, ph, CapturedPixels::Heap(rgba.into_raw())) { put_cached_capture(&path_str, Arc::new(c)); }
                CaptureResult {
                    ok: true,
                    image_path: Some(path_str),
                    image_url: Some(path_to_file_url(&out_path)),
                    pixel_width: Some(pw),
                    pixel_height: Some(ph),
                    display_x: Some(dx),
                    display_y: Some(dy),
                    display_width: Some(dw),
                    display_height: Some(dh),
                    scale_factor: Some(scale),
                    windows,
                    error: None,
                }
            }
            Err(e) => CaptureResult::err(format!("抓取屏幕失败: {e}")),
        }
    }
}

#[cfg(target_os = "macos")]
fn list_macos_windows_for_display(dx: i32, dy: i32, dw: i32, dh: i32) -> Vec<WindowBound> {
    use core_foundation::{array::CFArray, base::{CFType, TCFType}, dictionary::CFDictionary, number::CFNumber, string::CFString};
    use core_graphics::display::{CGWindowListCopyWindowInfo, kCGNullWindowID, kCGWindowListExcludeDesktopElements, kCGWindowListOptionOnScreenOnly};

    let list_ptr = unsafe { CGWindowListCopyWindowInfo(kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements, kCGNullWindowID) };
    if list_ptr.is_null() { return Vec::new(); }
    let array: CFArray<CFDictionary<CFString, CFType>> = unsafe { CFArray::wrap_under_create_rule(list_ptr as *const _) };
    let my_pid = std::process::id() as i64;
    let [k_layer, k_pid, k_id, k_owner, k_name, k_bounds, k_alpha, k_x, k_y, k_w, k_h] =
        ["kCGWindowLayer", "kCGWindowOwnerPID", "kCGWindowNumber", "kCGWindowOwnerName", "kCGWindowName", "kCGWindowBounds", "kCGWindowAlpha", "X", "Y", "Width", "Height"].map(CFString::new);

    let cf_i64 = |d: &CFDictionary<CFString, CFType>, k: &CFString| d.find(k).and_then(|v| v.downcast::<CFNumber>()).and_then(|n| n.to_i64());
    let cf_f64 = |d: &CFDictionary<CFString, CFType>, k: &CFString| d.find(k).and_then(|v| v.downcast::<CFNumber>()).and_then(|n| n.to_f64());
    let cf_str = |d: &CFDictionary<CFString, CFType>, k: &CFString| d.find(k).and_then(|v| v.downcast::<CFString>()).map(|s| s.to_string()).unwrap_or_default();

    let mut windows = Vec::new();
    for i in 0..array.len() {
        let Some(dict) = array.get(i) else { continue };
        if cf_i64(&dict, &k_layer).unwrap_or(-1) != 0 || cf_i64(&dict, &k_pid).unwrap_or(0) == my_pid || cf_f64(&dict, &k_alpha).unwrap_or(1.0) <= 0.05 { continue; }
        let owner = cf_str(&dict, &k_owner);
        if matches!(owner.as_str(), "Window Server" | "Dock" | "Control Center") { continue; }
        let Some(bounds_val) = dict.find(&k_bounds) else { continue };
        let b: CFDictionary<CFString, CFType> = unsafe { CFDictionary::wrap_under_get_rule(bounds_val.as_CFTypeRef() as *const std::ffi::c_void as *const _) };
        let (x, y, w, h) = (cf_f64(&b, &k_x).unwrap_or(0.0).round() as i32, cf_f64(&b, &k_y).unwrap_or(0.0).round() as i32, cf_f64(&b, &k_w).unwrap_or(0.0).round() as i32, cf_f64(&b, &k_h).unwrap_or(0.0).round() as i32);
        if w >= 48 && h >= 48 {
            let raw = WindowBound { id: cf_i64(&dict, &k_id).unwrap_or(i as i64), owner, title: cf_str(&dict, &k_name), x, y, width: w, height: h };
            if dw > 0 && dh > 0 {
                if let Some(clipped) = clip_window_to_display(raw, dx, dy, dw, dh) {
                    windows.push(clipped);
                }
            } else {
                windows.push(raw);
            }
        }
    }
    windows
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scales_retina_crop_bounds_accurately() {
        assert_eq!(compute_pixel_crop(100.0, 50.0, 400.0, 200.0, 1512.0, 982.0, 3024, 1964).unwrap(), (200, 100, 800, 400));
    }

    #[test]
    fn clamps_crop_to_image_edges() {
        assert_eq!(compute_pixel_crop(1400.0, 900.0, 500.0, 500.0, 1512.0, 982.0, 3024, 1964).unwrap(), (2800, 1800, 224, 164));
    }

    #[test]
    fn pixelates_region_to_block_averages() {
        let mut img = image::RgbaImage::from_fn(20, 20, |x, _| if x < 10 { image::Rgba([0, 0, 0, 255]) } else { image::Rgba([200, 100, 50, 255]) });
        pixelate_region_rounded(&mut img, 0, 0, 20, 20, 10, 0.0);
        assert_eq!(img.get_pixel(0, 0).0, [0, 0, 0, 255]);
        assert_eq!(img.get_pixel(9, 9).0, [0, 0, 0, 255]);
        assert_eq!(img.get_pixel(10, 0).0, [200, 100, 50, 255]);
        assert_eq!(img.get_pixel(19, 19).0, [200, 100, 50, 255]);
    }

    #[test]
    fn mosaic_json_scales_points_to_pixels() {
        let mut img = image::RgbaImage::from_fn(40, 40, |x, _| image::Rgba([if x % 2 == 0 { 0 } else { 255 }, 0, 0, 255]));
        apply_mosaics(&mut img, r#"[{"x":10,"y":10,"width":10,"height":10}]"#, 2.0, 2.0);
        assert_eq!(img.get_pixel(20, 20).0, img.get_pixel(21, 20).0);
        assert_eq!(img.get_pixel(0, 0).0, [0, 0, 0, 255]);
        assert_eq!(img.get_pixel(1, 0).0, [255, 0, 0, 255]);
    }

    #[test]
    fn samples_opaque_mosaic_grid_for_live_canvas() {
        let img = image::RgbaImage::from_fn(200, 100, |x, _| if x < 100 { image::Rgba([20, 40, 60, 255]) } else { image::Rgba([200, 120, 40, 255]) });
        let (cols, rows, colors) = sample_mosaic_grid_from_image(&img, 0.0, 0.0, 100.0, 50.0, 100.0, 50.0, 25.0).unwrap();
        assert_eq!((cols, rows, colors.len()), (4, 2, 8));
        assert_eq!((colors[0].as_str(), colors[2].as_str()), ("#14283c", "#c87828"));
    }

    #[test]
    fn samples_pixel_grid_and_center_hex_for_magnifier() {
        let img = image::RgbaImage::from_fn(20, 20, |x, y| if x == 10 && y == 10 { image::Rgba([0xbd, 0x93, 0xf9, 255]) } else { image::Rgba([0x28, 0x2a, 0x36, 255]) });
        let g = sample_pixel_grid_from_image(&img, 5.0, 5.0, 10.0, 10.0, 2).unwrap();
        assert!(g.ok && g.grid_size == 5 && (g.pixel_x, g.pixel_y) == (10, 10) && g.hex == "#BD93F9");
        assert_eq!((g.r, g.g, g.b, g.colors.len(), g.colors[12].as_str(), g.colors[0].as_str()), (0xbd, 0x93, 0xf9, 25, "#bd93f9", "#282a36"));
    }

    #[test]
    fn blur_and_pixelate_respect_rounded_corners() {
        let mut img = image::RgbaImage::from_fn(40, 40, |x, _| image::Rgba([if x < 20 { 0 } else { 250 }, 50, 100, 255]));
        apply_mosaics(&mut img, r#"[{"x":0,"y":0,"width":40,"height":40,"block":12,"mode":"blur","radius":14}]"#, 1.0, 1.0);
        assert_eq!(img.get_pixel(0, 0).0, [0, 50, 100, 255]);
        assert_eq!(img.get_pixel(39, 0).0, [250, 50, 100, 255]);
        let center_r = img.get_pixel(20, 20).0[0];
        assert!(center_r > 40 && center_r < 210);
    }

    #[test]
    fn configures_tight_image_cache_budget_and_trims_memory() {
        ScreenCapture::configure_memory_budget();
        assert_eq!(nsh_core::image::budget().limit(), LOW_MEM_DECODED_BUDGET_BYTES);
        assert_eq!(nsh_core::image::loader::loader().encoded_limit(), LOW_MEM_ENCODED_BUDGET_BYTES);
        let parsed: serde_json::Value = serde_json::from_str(&ScreenCapture::trim_memory(true)).unwrap();
        assert_eq!(parsed["ok"], true);
        assert_eq!(parsed["imageCacheLimit"].as_u64(), Some(LOW_MEM_DECODED_BUDGET_BYTES as u64));
    }

    #[test]
    fn temp_pin_roundtrip_and_fast_png_header_dimensions() {
        let img = image::RgbaImage::from_pixel(12, 8, image::Rgba([10, 20, 30, 255]));
        let mut png_bytes = Vec::new();
        image::codecs::png::PngEncoder::new(&mut png_bytes).write_image(img.as_raw(), 12, 8, image::ColorType::Rgba8.into()).unwrap();
        assert_eq!(read_png_dimensions_fast(&png_bytes), Some((12, 8)));
        let data_url = format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(&png_bytes));
        let saved: serde_json::Value = serde_json::from_str(&ScreenCapture::save_temp_pin(data_url.clone())).unwrap();
        let path = saved["filePath"].as_str().unwrap().to_owned();
        assert!(saved["ok"] == true && Path::new(&path).exists());
        let read_back: serde_json::Value = serde_json::from_str(&ScreenCapture::read_file_data_url(path.clone())).unwrap();
        assert_eq!(read_back["dataUrl"].as_str(), Some(data_url.as_str()));
        ScreenCapture::cleanup_temp_pin(path.clone());
        assert!(!Path::new(&path).exists());
    }

    #[test]
    fn packed_pixel_grid_and_aa_rounded_corners_work_accurately() {
        let img = image::RgbaImage::from_fn(20, 20, |x, y| if x == 10 && y == 10 { image::Rgba([0xbd, 0x93, 0xf9, 255]) } else { image::Rgba([0x28, 0x2a, 0x36, 255]) });
        let packed = sample_pixel_grid_packed_from_image(&img, 5.0, 5.0, 10.0, 10.0, 2).unwrap();
        let parts: Vec<&str> = packed.split('|').collect();
        assert_eq!(parts.len(), 8);
        assert_eq!((parts[0], parts[1], parts[2], parts[3]), ("5", "10", "10", "#BD93F9"));
        assert_eq!(parts[7].len(), 25 * 6);
        assert_eq!(&parts[7][12 * 6..13 * 6], "bd93f9");

        let mut rounded = image::RgbaImage::from_pixel(40, 40, image::Rgba([100, 150, 200, 255]));
        apply_rounded_corners_aa(&mut rounded, 10.0);
        assert_eq!(rounded.get_pixel(0, 0).0[3], 0);
        assert_eq!(rounded.get_pixel(39, 0).0[3], 0);
        assert_eq!(rounded.get_pixel(0, 39).0[3], 0);
        assert_eq!(rounded.get_pixel(39, 39).0[3], 0);
        assert_eq!(rounded.get_pixel(20, 20).0[3], 255);
    }

    #[test]
    fn clips_and_translates_windows_for_secondary_and_negative_displays() {
        let win_on_left_monitor = WindowBound {
            id: 1, owner: "Code".into(), title: "main.rs".into(),
            x: -1800, y: 100, width: 1200, height: 800,
        };
        let clipped = clip_window_to_display(win_on_left_monitor, -1920, 0, 1920, 1080).unwrap();
        assert_eq!((clipped.x, clipped.y, clipped.width, clipped.height), (120, 100, 1200, 800));

        // Window straddling monitor boundary gets clipped cleanly to local display rect
        let straddling = WindowBound {
            id: 2, owner: "Safari".into(), title: "Docs".into(),
            x: -200, y: 50, width: 600, height: 400,
        };
        let on_primary = clip_window_to_display(straddling, 0, 0, 1512, 982).unwrap();
        assert_eq!((on_primary.x, on_primary.y, on_primary.width, on_primary.height), (0, 50, 400, 400));

        // Window completely on another display is filtered out
        let far_win = WindowBound {
            id: 3, owner: "Terminal".into(), title: "zsh".into(),
            x: 1600, y: 0, width: 800, height: 600,
        };
        assert!(clip_window_to_display(far_win, 0, 0, 1512, 982).is_none());
    }

    #[test]
    fn golden_multi_dpi_crop_mosaic_blur_and_rounded_aa() {
        for (scale, sw, sh) in [(1.0_f64, 200.0_f64, 120.0_f64), (1.5, 200.0, 120.0), (2.0, 200.0, 120.0)] {
            let iw = (sw * scale).round() as u32;
            let ih = (sh * scale).round() as u32;
            let src = image::RgbaImage::from_fn(iw, ih, |x, _y| {
                if x < iw / 2 { image::Rgba([20, 60, 220, 255]) } else { image::Rgba([240, 180, 30, 255]) }
            });
            let tmp = std::env::temp_dir().join(format!("tri-dpi-golden-{}-{}.png", (scale * 10.0) as u32, std::process::id()));
            src.save(&tmp).unwrap();
            let path_s = tmp.to_string_lossy().to_string();

            let (png, pw, ph) = crop_region_png_ex(
                &path_s,
                20.0, 10.0, 100.0, 60.0,
                sw, sh,
                12.0,
                r#"[{"x":0,"y":0,"width":50,"height":30,"block":10,"mode":"mosaic","radius":4},{"x":50,"y":30,"width":50,"height":30,"block":12,"mode":"blur","radius":6}]"#,
            ).unwrap();
            let _ = std::fs::remove_file(&tmp);
            ScreenCapture::cleanup_capture(path_s);

            let expected_w = (100.0 * scale).round() as u32;
            let expected_h = (60.0 * scale).round() as u32;
            assert!((pw as i32 - expected_w as i32).abs() <= 1, "scale={scale}: pw={pw} vs {expected_w}");
            assert!((ph as i32 - expected_h as i32).abs() <= 1, "scale={scale}: ph={ph} vs {expected_h}");

            let decoded = image::load_from_memory(&png).unwrap().to_rgba8();
            assert_eq!(decoded.dimensions(), (pw, ph));
            // Rounded corner cut at (0,0) must be fully transparent, center must be opaque
            assert_eq!(decoded.get_pixel(0, 0).0[3], 0);
            assert_eq!(decoded.get_pixel(pw - 1, ph - 1).0[3], 0);
            assert_eq!(decoded.get_pixel(pw / 2, ph / 2).0[3], 255);
        }
    }
}
