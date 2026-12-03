//! Native region screen-to-GIF recorder for Vonono (macOS screencapture + ffmpeg palettegen).

use serde::Serialize;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

const MAX_RECORD_SECONDS: u32 = 60;

struct GifSession {
    child: Child,
    mov_path: PathBuf,
    fps: u32,
    width: i32,
    height: i32,
    started_at: Instant,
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

#[derive(Debug, Serialize)]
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

fn unix_millis() -> u128 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis())
        .unwrap_or(0)
}

fn expand_tilde_path(raw: &str) -> PathBuf {
    if let Some(rest) = raw.strip_prefix("~/") {
        if let Ok(home) = std::env::var("HOME") {
            return PathBuf::from(home).join(rest);
        }
    }
    PathBuf::from(raw)
}

fn path_to_file_url(path: &Path) -> String {
    let raw = path.to_string_lossy();
    let encoded: String = raw
        .bytes()
        .map(|b| match b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'/' | b'-' | b'_' | b'.' | b'~' => {
                (b as char).to_string()
            }
            _ => format!("%{b:02X}"),
        })
        .collect();
    format!("file://{encoded}")
}

pub fn find_ffmpeg() -> Option<PathBuf> {
    for candidate in [
        "/opt/homebrew/bin/ffmpeg",
        "/usr/local/bin/ffmpeg",
        "/usr/bin/ffmpeg",
    ] {
        let p = PathBuf::from(candidate);
        if p.exists() {
            return Some(p);
        }
    }
    if let Ok(out) = Command::new("/usr/bin/which").arg("ffmpeg").output() {
        if out.status.success() {
            let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
            if !s.is_empty() {
                return Some(PathBuf::from(s));
            }
        }
    }
    None
}

pub fn build_palette_filter(fps: u32, max_width: u32) -> String {
    let safe_fps = fps.clamp(5, 24);
    let safe_w = max_width.clamp(240, 1440);
    format!(
        "fps={safe_fps},scale='min({safe_w},iw)':-1:flags=lanczos,split[s0][s1];[s0]palettegen=max_colors=192:stats_mode=diff[p];[s1][p]paletteuse=dither=bayer:bayer_scale=3"
    )
}

fn stop_child_gracefully(child: &mut Child) {
    let pid = child.id();
    #[cfg(target_os = "macos")]
    {
        // Send SIGINT so macOS screencapture flushes the QuickTime .mov moov atom cleanly
        let _ = Command::new("/bin/kill")
            .args(["-INT", &pid.to_string()])
            .status();
    }
    let deadline = Instant::now() + Duration::from_secs(4);
    while Instant::now() < deadline {
        if let Ok(Some(_)) = child.try_wait() {
            return;
        }
        std::thread::sleep(Duration::from_millis(40));
    }
    let _ = child.kill();
    let _ = child.wait();
}

#[cfg(target_os = "macos")]
unsafe extern "C" {
    fn vonono_copy_file_to_clipboard(utf8_path: *const std::os::raw::c_char) -> bool;
}

/// Copies a local file reference (and native `com.compuserve.gif` / `public.png` payload)
/// to the macOS clipboard via AppKit `NSPasteboard` so ⌘V works in Finder, chats, and editors.
pub fn copy_file_to_clipboard(path: &Path) -> bool {
    if !path.exists() {
        return false;
    }
    #[cfg(target_os = "macos")]
    {
        if let Ok(c_path) = std::ffi::CString::new(path.to_string_lossy().as_bytes()) {
            let ok = unsafe { vonono_copy_file_to_clipboard(c_path.as_ptr()) };
            if ok {
                return true;
            }
        }
        // Fallback to AppleScript POSIX file if NSPasteboard ever rejects
        let escaped = path
            .to_string_lossy()
            .replace('\\', "\\\\")
            .replace('"', "\\\"");
        let script = format!("set the clipboard to (POSIX file \"{escaped}\")");
        Command::new("/usr/bin/osascript")
            .args(["-e", &script])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map(|s| s.success())
            .unwrap_or(false)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = path;
        false
    }
}

pub fn start_gif_recording(x: f64, y: f64, width: f64, height: f64, fps: i32) -> GifStartResult {
    // Cancel any stale session first
    cancel_gif_recording();

    let safe_fps = (fps as u32).clamp(5, 24);
    let rx = x.round() as i32;
    let ry = y.round() as i32;
    let rw = (width.round() as i32).max(24);
    let rh = (height.round() as i32).max(24);

    #[cfg(target_os = "macos")]
    {
        if find_ffmpeg().is_none() {
            return GifStartResult {
                ok: false,
                fps: safe_fps,
                max_seconds: MAX_RECORD_SECONDS,
                error: Some("未检测到 ffmpeg，无法编码 GIF（可执行 brew install ffmpeg）".to_owned()),
            };
        }

        let mov_path = std::env::temp_dir().join(format!(
            "vonono-gif-{}-{}.mov",
            unix_millis(),
            std::process::id()
        ));
        let rect_arg = format!("{rx},{ry},{rw},{rh}");

        // Note: intentionally omit `-V <sec>` because macOS `screencapture -v -V` aborts
        // without flushing the `.mov` file when stopped early via SIGINT. Duration limit is
        // enforced by Vonono's UI timer (`MAX_RECORD_SECONDS`).
        match Command::new("/usr/sbin/screencapture")
            .args(["-v", "-x", "-R"])
            .arg(&rect_arg)
            .arg(&mov_path)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
        {
            Ok(child) => {
                if let Ok(mut guard) = session_slot().lock() {
                    *guard = Some(GifSession {
                        child,
                        mov_path,
                        fps: safe_fps,
                        width: rw,
                        height: rh,
                        started_at: Instant::now(),
                    });
                }
                GifStartResult {
                    ok: true,
                    fps: safe_fps,
                    max_seconds: MAX_RECORD_SECONDS,
                    error: None,
                }
            }
            Err(e) => GifStartResult {
                ok: false,
                fps: safe_fps,
                max_seconds: MAX_RECORD_SECONDS,
                error: Some(format!("启动区域录屏失败: {e}")),
            },
        }
    }

    #[cfg(not(target_os = "macos"))]
    {
        let _ = (rx, ry, rw, rh);
        GifStartResult {
            ok: false,
            fps: safe_fps,
            max_seconds: MAX_RECORD_SECONDS,
            error: Some("区域 GIF 录制当前优先支持 macOS".to_owned()),
        }
    }
}

fn finish_gif_session(mut s: GifSession, save_dir: &str) -> GifFinishResult {
    let duration_ms = s.started_at.elapsed().as_millis() as u64;
    stop_child_gracefully(&mut s.child);

    if !s.mov_path.exists()
        || std::fs::metadata(&s.mov_path)
            .map(|m| m.len())
            .unwrap_or(0)
            < 512
    {
        let _ = std::fs::remove_file(&s.mov_path);
        return GifFinishResult {
            ok: false,
            saved_path: None,
            file_url: None,
            size_bytes: 0,
            duration_ms,
            width: s.width,
            height: s.height,
            copied_file: false,
            error: Some("录制时间过短或未录到有效画面，请稍长一点再停止".to_owned()),
        };
    }

    let Some(ffmpeg_bin) = find_ffmpeg() else {
        let _ = std::fs::remove_file(&s.mov_path);
        return GifFinishResult {
            ok: false,
            saved_path: None,
            file_url: None,
            size_bytes: 0,
            duration_ms,
            width: s.width,
            height: s.height,
            copied_file: false,
            error: Some("未找到 ffmpeg，无法编码 GIF".to_owned()),
        };
    };

    let dir = expand_tilde_path(save_dir);
    if let Err(e) = std::fs::create_dir_all(&dir) {
        let _ = std::fs::remove_file(&s.mov_path);
        return GifFinishResult {
            ok: false,
            saved_path: None,
            file_url: None,
            size_bytes: 0,
            duration_ms,
            width: s.width,
            height: s.height,
            copied_file: false,
            error: Some(format!("创建保存目录失败: {e}")),
        };
    }

    let out_gif = dir.join(format!("tri-{}.gif", unix_millis()));
    // Keep logical-1x-to-1.5x crisp width capped at 960px so GIF stays sharp & lightweight
    let target_w = ((s.width as u32) * 2).min(960).max(240);
    let vf = build_palette_filter(s.fps, target_w);

    let output = Command::new(&ffmpeg_bin)
        .args(["-y", "-i"])
        .arg(&s.mov_path)
        .args(["-vf", &vf, "-loop", "0"])
        .arg(&out_gif)
        .output();

    let _ = std::fs::remove_file(&s.mov_path);

    match output {
        Ok(res) if res.status.success() && out_gif.exists() => {
            let size_bytes = std::fs::metadata(&out_gif).map(|m| m.len()).unwrap_or(0);
            let copied_file = copy_file_to_clipboard(&out_gif);
            GifFinishResult {
                ok: true,
                saved_path: Some(out_gif.to_string_lossy().to_string()),
                file_url: Some(path_to_file_url(&out_gif)),
                size_bytes,
                duration_ms,
                width: s.width,
                height: s.height,
                copied_file,
                error: None,
            }
        }
        Ok(res) => {
            let stderr = String::from_utf8_lossy(&res.stderr);
            let tail = stderr.lines().last().unwrap_or("编码失败");
            GifFinishResult {
                ok: false,
                saved_path: None,
                file_url: None,
                size_bytes: 0,
                duration_ms,
                width: s.width,
                height: s.height,
                copied_file: false,
                error: Some(format!("GIF 编码失败: {tail}")),
            }
        }
        Err(e) => GifFinishResult {
            ok: false,
            saved_path: None,
            file_url: None,
            size_bytes: 0,
            duration_ms,
            width: s.width,
            height: s.height,
            copied_file: false,
            error: Some(format!("调用 ffmpeg 失败: {e}")),
        },
    }
}

pub fn stop_gif_recording(save_dir: &str) -> GifFinishResult {
    let session = session_slot().lock().ok().and_then(|mut g| g.take());
    let Some(s) = session else {
        return GifFinishResult {
            ok: false,
            saved_path: None,
            file_url: None,
            size_bytes: 0,
            duration_ms: 0,
            width: 0,
            height: 0,
            copied_file: false,
            error: Some("当前没有进行中的 GIF 录制".to_owned()),
        };
    };
    finish_gif_session(s, save_dir)
}

/// Stops recording and runs ffmpeg GIF encoding + pasteboard write on a background thread
/// so the UI thread never blocks or stutters when finishing a recording.
pub fn stop_gif_recording_async(save_dir: &str) -> bool {
    let session = session_slot().lock().ok().and_then(|mut g| g.take());
    let Some(s) = session else {
        return false;
    };
    if let Ok(mut slot) = encode_slot().lock() {
        *slot = Some(None);
    }
    let dir_owned = save_dir.to_owned();
    std::thread::spawn(move || {
        let res = finish_gif_session(s, &dir_owned);
        if let Ok(mut slot) = encode_slot().lock() {
            *slot = Some(Some(res));
        }
    });
    true
}

/// Non-blocking poll for background GIF encode completion.
pub fn poll_gif_encode_result() -> GifPollResult {
    let Ok(mut slot) = encode_slot().lock() else {
        return GifPollResult {
            done: true,
            result: None,
        };
    };
    match slot.as_ref() {
        Some(Some(_)) => {
            let res = slot.take().flatten();
            GifPollResult {
                done: true,
                result: res,
            }
        }
        Some(None) => GifPollResult {
            done: false,
            result: None,
        },
        None => GifPollResult {
            done: true,
            result: None,
        },
    }
}

pub fn cancel_gif_recording() {
    let session = session_slot().lock().ok().and_then(|mut g| g.take());
    if let Some(mut s) = session {
        stop_child_gracefully(&mut s.child);
        let _ = std::fs::remove_file(&s.mov_path);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn builds_clamped_palette_filter_for_gif_encoding() {
        let vf = build_palette_filter(15, 800);
        assert!(vf.contains("fps=15"));
        assert!(vf.contains("min(800,iw)"));
        assert!(vf.contains("palettegen"));
        assert!(vf.contains("paletteuse"));

        let clamped = build_palette_filter(100, 9999);
        assert!(clamped.contains("fps=24"));
        assert!(clamped.contains("min(1440,iw)"));
    }

    #[cfg(target_os = "macos")]
    #[test]
    fn copies_existing_gif_file_to_macos_pasteboard() {
        assert!(!copy_file_to_clipboard(Path::new("/tmp/vonono-does-not-exist-99999.gif")));

        let tmp = std::env::temp_dir().join(format!("vonono-pb-test-{}.gif", std::process::id()));
        // Minimal valid 1x1 GIF89a header
        let tiny_gif: &[u8] = b"GIF89a\x01\x00\x01\x00\x80\x00\x00\x00\x00\x00\xff\xff\xff!\xf9\x04\x01\x00\x00\x00\x00,\x00\x00\x00\x00\x01\x00\x01\x00\x00\x02\x02D\x01\x00;";
        std::fs::write(&tmp, tiny_gif).expect("write temp gif");
        let ok = copy_file_to_clipboard(&tmp);
        let _ = std::fs::remove_file(&tmp);
        assert!(ok, "expected NSPasteboard write to succeed for .gif");
    }
}
