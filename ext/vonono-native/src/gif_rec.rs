//! Native region screen-to-GIF recorder for TRI (screencapture / ffmpeg + palettegen).

use crate::{expand_tilde, path_to_file_url, unix_millis};
use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

const MAX_RECORD_SECONDS: u32 = 60;

struct GifSession { child: Child, mov_path: PathBuf, fps: u32, width: i32, height: i32, started_at: Instant }

static GIF_SESSION: OnceLock<Mutex<Option<GifSession>>> = OnceLock::new();
static GIF_ENCODE_SLOT: OnceLock<Mutex<Option<Option<GifFinishResult>>>> = OnceLock::new();

fn session_slot() -> &'static Mutex<Option<GifSession>> { GIF_SESSION.get_or_init(|| Mutex::new(None)) }
fn encode_slot() -> &'static Mutex<Option<Option<GifFinishResult>>> { GIF_ENCODE_SLOT.get_or_init(|| Mutex::new(None)) }

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GifPollResult {
    pub done: bool,
    #[serde(skip_serializing_if = "Option::is_none")] pub result: Option<GifFinishResult>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GifStartResult {
    pub ok: bool,
    pub fps: u32,
    pub max_seconds: u32,
    #[serde(skip_serializing_if = "Option::is_none")] pub error: Option<String>,
}
impl GifStartResult {
    fn err(fps: u32, msg: impl Into<String>) -> Self { Self { ok: false, fps, max_seconds: MAX_RECORD_SECONDS, error: Some(msg.into()) } }
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GifFinishResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")] pub saved_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")] pub file_url: Option<String>,
    pub size_bytes: u64,
    pub duration_ms: u64,
    pub width: i32,
    pub height: i32,
    pub copied_file: bool,
    #[serde(skip_serializing_if = "Option::is_none")] pub error: Option<String>,
}
impl GifFinishResult {
    fn err(duration_ms: u64, width: i32, height: i32, msg: impl Into<String>) -> Self {
        Self { duration_ms, width, height, error: Some(msg.into()), ..Default::default() }
    }
}

pub fn find_ffmpeg() -> Option<PathBuf> {
    #[cfg(target_os = "windows")]
    let (which_cmd, candidates) = ("where", [r"C:\Program Files\ffmpeg\bin\ffmpeg.exe", r"C:\ffmpeg\bin\ffmpeg.exe"].as_slice());
    #[cfg(not(target_os = "windows"))]
    let (which_cmd, candidates) = ("/usr/bin/which", ["/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/usr/bin/ffmpeg"].as_slice());

    for c in candidates {
        let p = PathBuf::from(c);
        if p.exists() { return Some(p); }
    }
    let out = Command::new(which_cmd).arg("ffmpeg").output().ok()?;
    out.status.success().then(|| String::from_utf8_lossy(&out.stdout).lines().next().map(str::trim).filter(|s| !s.is_empty()).map(PathBuf::from)).flatten()
}

pub fn build_palette_filter(fps: u32, max_width: u32) -> String {
    let (safe_fps, safe_w) = (fps.clamp(5, 24), max_width.clamp(240, 1440));
    format!("fps={safe_fps},scale='min({safe_w},iw)':-1:flags=bilinear,split[s0][s1];[s0]palettegen=max_colors=128:stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle")
}

fn stop_child_gracefully(child: &mut Child) {
    use std::io::Write;
    if let Some(ref mut stdin) = child.stdin { let _ = stdin.write_all(b"q\n"); let _ = stdin.flush(); }
    #[cfg(any(target_os = "macos", target_os = "linux"))]
    let _ = Command::new("/bin/kill").args(["-INT", &child.id().to_string()]).status();
    let deadline = Instant::now() + Duration::from_secs(4);
    while Instant::now() < deadline {
        if matches!(child.try_wait(), Ok(Some(_))) { return; }
        std::thread::sleep(Duration::from_millis(40));
    }
    let _ = child.kill();
    let _ = child.wait();
}

#[cfg(target_os = "macos")]
unsafe extern "C" {
    fn vonono_copy_file_to_clipboard(utf8_path: *const std::os::raw::c_char) -> bool;
    fn vonono_copy_image_file_to_clipboard(utf8_path: *const std::os::raw::c_char) -> bool;
}

pub fn copy_image_file_to_clipboard(path: &Path) -> bool {
    if !path.exists() { return false; }
    #[cfg(target_os = "macos")]
    {
        if let Ok(cp) = std::ffi::CString::new(path.to_string_lossy().as_bytes()) {
            return unsafe { vonono_copy_image_file_to_clipboard(cp.as_ptr()) };
        }
        false
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = path;
        false
    }
}

pub fn copy_file_to_clipboard(path: &Path) -> bool {
    if !path.exists() { return false; }
    #[cfg(target_os = "macos")]
    {
        if let Ok(cp) = std::ffi::CString::new(path.to_string_lossy().as_bytes()) {
            if unsafe { vonono_copy_file_to_clipboard(cp.as_ptr()) } { return true; }
        }
        let esc = path.to_string_lossy().replace('\\', "\\\\").replace('"', "\\\"");
        Command::new("/usr/bin/osascript").args(["-e", &format!("set the clipboard to (POSIX file \"{esc}\")")])
            .stdout(Stdio::null()).stderr(Stdio::null()).status().map(|s| s.success()).unwrap_or(false)
    }
    #[cfg(target_os = "windows")]
    {
        let esc = path.to_string_lossy().replace('\'', "''");
        Command::new("powershell").args(["-NoProfile", "-Command", &format!("Set-Clipboard -Path '{esc}'")])
            .stdout(Stdio::null()).stderr(Stdio::null()).status().map(|s| s.success()).unwrap_or(false)
    }
    #[cfg(target_os = "linux")]
    {
        use std::io::Write;
        let uri = format!("{}\n", path_to_file_url(path));
        for (bin, args) in [("wl-copy", ["--type", "text/uri-list"].as_slice()), ("xclip", ["-selection", "clipboard", "-t", "text/uri-list"].as_slice())] {
            if let Ok(mut ch) = Command::new(bin).args(args).stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::null()).spawn() {
                if let Some(ref mut s) = ch.stdin { let _ = s.write_all(uri.as_bytes()); }
                if ch.wait().map(|s| s.success()).unwrap_or(false) { return true; }
            }
        }
        false
    }
    #[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
    { let _ = path; false }
}

pub fn start_gif_recording(x: f64, y: f64, width: f64, height: f64, fps: i32) -> GifStartResult {
    cancel_gif_recording();
    let (safe_fps, rx, ry, rw, rh) = ((fps as u32).clamp(5, 24), x.round() as i32, y.round() as i32, (width.round() as i32).max(24), (height.round() as i32).max(24));
    let Some(ffmpeg) = find_ffmpeg() else {
        return GifStartResult::err(safe_fps, "未检测到 ffmpeg，无法录制/编码 GIF（macOS 可执行 brew install ffmpeg）");
    };

    #[cfg(target_os = "macos")]
    let (mov_path, rec_w, rec_h, spawn_res) = {
        let _ = ffmpeg;
        let mov = std::env::temp_dir().join(format!("vonono-gif-{}-{}.mov", unix_millis(), std::process::id()));
        let res = Command::new("/usr/sbin/screencapture").args(["-v", "-x", "-R", &format!("{rx},{ry},{rw},{rh}")]).arg(&mov)
            .stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).spawn();
        (mov, rw, rh, res)
    };
    #[cfg(not(target_os = "macos"))]
    let (mov_path, rec_w, rec_h, spawn_res) = {
        let mov = std::env::temp_dir().join(format!("tri-gif-{}-{}.mkv", unix_millis(), std::process::id()));
        let (ew, eh) = (rw + (rw & 1), rh + (rh & 1));
        let (sz, fps_s) = (format!("{ew}x{eh}"), safe_fps.to_string());
        let mut cmd = Command::new(&ffmpeg);
        cmd.arg("-y");
        #[cfg(target_os = "windows")]
        cmd.args(["-f", "gdigrab", "-framerate", &fps_s, "-offset_x", &rx.to_string(), "-offset_y", &ry.to_string(), "-video_size", &sz, "-i", "desktop"]);
        #[cfg(target_os = "linux")]
        {
            let disp = std::env::var("DISPLAY").unwrap_or_else(|_| ":0.0".into());
            cmd.args(["-f", "x11grab", "-framerate", &fps_s, "-video_size", &sz, "-i", &format!("{disp}+{rx},{ry}")]);
        }
        let res = cmd.args(["-c:v", "libx264", "-preset", "ultrafast", "-crf", "18"]).arg(&mov)
            .stdin(Stdio::piped()).stdout(Stdio::null()).stderr(Stdio::null()).spawn();
        (mov, ew, eh, res)
    };

    match spawn_res {
        Ok(child) => {
            if let Ok(mut g) = session_slot().lock() {
                *g = Some(GifSession { child, mov_path, fps: safe_fps, width: rec_w, height: rec_h, started_at: Instant::now() });
            }
            GifStartResult { ok: true, fps: safe_fps, max_seconds: MAX_RECORD_SECONDS, error: None }
        }
        Err(e) => GifStartResult::err(safe_fps, format!("启动区域录屏失败: {e}")),
    }
}

fn finish_gif_session(mut s: GifSession, save_dir: &str) -> GifFinishResult {
    let ms = s.started_at.elapsed().as_millis() as u64;
    stop_child_gracefully(&mut s.child);
    let fail = |msg: String| { let _ = std::fs::remove_file(&s.mov_path); GifFinishResult::err(ms, s.width, s.height, msg) };

    if std::fs::metadata(&s.mov_path).map(|m| m.len()).unwrap_or(0) < 512 {
        return fail("录制时间过短或未录到有效画面，请稍长一点再停止".into());
    }
    let Some(ffmpeg) = find_ffmpeg() else { return fail("未找到 ffmpeg，无法编码 GIF".into()); };
    let dir = expand_tilde(save_dir);
    if let Err(e) = std::fs::create_dir_all(&dir) { return fail(format!("创建保存目录失败: {e}")); }

    let out_gif = dir.join(format!("tri-{}.gif", unix_millis()));
    let vf = build_palette_filter(s.fps, (s.width as u32).clamp(240, 800));
    let output = Command::new(&ffmpeg).args(["-y", "-threads", "0", "-i"]).arg(&s.mov_path).args(["-vf", &vf, "-loop", "0"]).arg(&out_gif).output();
    let _ = std::fs::remove_file(&s.mov_path);

    match output {
        Ok(res) if res.status.success() && out_gif.exists() => GifFinishResult {
            ok: true,
            saved_path: Some(out_gif.to_string_lossy().to_string()),
            file_url: Some(path_to_file_url(&out_gif)),
            size_bytes: std::fs::metadata(&out_gif).map(|m| m.len()).unwrap_or(0),
            duration_ms: ms, width: s.width, height: s.height,
            copied_file: copy_file_to_clipboard(&out_gif), error: None,
        },
        Ok(res) => GifFinishResult::err(ms, s.width, s.height, format!("GIF 编码失败: {}", String::from_utf8_lossy(&res.stderr).lines().last().unwrap_or("编码失败"))),
        Err(e) => GifFinishResult::err(ms, s.width, s.height, format!("调用 ffmpeg 失败: {e}")),
    }
}

pub fn stop_gif_recording(save_dir: &str) -> GifFinishResult {
    match session_slot().lock().ok().and_then(|mut g| g.take()) {
        Some(s) => finish_gif_session(s, save_dir),
        None => GifFinishResult::err(0, 0, 0, "当前没有进行中的 GIF 录制"),
    }
}

pub fn stop_gif_recording_async(save_dir: &str) -> bool {
    let Some(s) = session_slot().lock().ok().and_then(|mut g| g.take()) else { return false };
    if let Ok(mut slot) = encode_slot().lock() { *slot = Some(None); }
    let dir = save_dir.to_owned();
    std::thread::spawn(move || {
        let res = finish_gif_session(s, &dir);
        if let Ok(mut slot) = encode_slot().lock() { *slot = Some(Some(res)); }
    });
    true
}

pub fn poll_gif_encode_result() -> GifPollResult {
    let Ok(mut slot) = encode_slot().lock() else { return GifPollResult { done: true, result: None }; };
    match slot.as_ref() {
        Some(Some(_)) => GifPollResult { done: true, result: slot.take().flatten() },
        Some(None) => GifPollResult { done: false, result: None },
        None => GifPollResult { done: true, result: None },
    }
}

pub fn cancel_gif_recording() {
    if let Some(mut s) = session_slot().lock().ok().and_then(|mut g| g.take()) {
        stop_child_gracefully(&mut s.child);
        let _ = std::fs::remove_file(&s.mov_path);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_clamped_palette_filter_for_gif_encoding() {
        let vf = build_palette_filter(12, 800);
        assert!(vf.contains("fps=12") && vf.contains("min(800,iw)") && vf.contains("max_colors=128") && vf.contains("bayer_scale=5") && vf.contains("diff_mode=rectangle"));
        let clamped = build_palette_filter(100, 9999);
        assert!(clamped.contains("fps=24") && clamped.contains("min(1440,iw)"));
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
