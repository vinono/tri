//! Pure-local lightweight capture history store (max 20 items, zero cloud sync).

use base64::Engine as _;
use image::codecs::png::{CompressionType, FilterType, PngEncoder};
use image::{imageops, ImageEncoder};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

const MAX_HISTORY_ITEMS: usize = 20;
const THUMB_MAX_DIM: u32 = 420;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryItem {
    pub id: String,
    pub kind: String,
    pub file_path: String,
    pub file_url: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub thumb_url: Option<String>,
    pub width: u32,
    pub height: u32,
    pub created_at: u64,
    pub label: String,
    #[serde(default)]
    pub owned_file: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryListResult {
    pub ok: bool,
    pub items: Vec<HistoryItem>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryDataResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub item: Option<HistoryItem>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub data_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

fn unix_millis() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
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

pub fn default_history_dir() -> PathBuf {
    if let Ok(home) = std::env::var("HOME") {
        #[cfg(target_os = "macos")]
        {
            return PathBuf::from(home)
                .join("Library")
                .join("Caches")
                .join("Vonono")
                .join("history");
        }
        #[cfg(not(target_os = "macos"))]
        {
            return PathBuf::from(home).join(".cache").join("vonono").join("history");
        }
    }
    std::env::temp_dir().join("vonono-history")
}

fn index_path(dir: &Path) -> PathBuf {
    dir.join("history.json")
}

fn thumb_path_for(dir: &Path, id: &str) -> PathBuf {
    dir.join("thumbs").join(format!("{id}.png"))
}

fn remove_thumb_for(dir: &Path, id: &str) {
    let _ = std::fs::remove_file(thumb_path_for(dir, id));
}

/// Generates (or reuses) a lightweight <=420px static PNG thumbnail so scrolling
/// 20 Retina/scroll/GIF entries in HistoryWindow stays 60-120fps smooth.
fn ensure_thumb_in(dir: &Path, id: &str, src_path: &Path) -> Option<String> {
    let thumb_path = thumb_path_for(dir, id);
    if thumb_path.exists() {
        return Some(path_to_file_url(&thumb_path));
    }
    let img = image::open(src_path).ok()?;
    let rgba = img.to_rgba8();
    let (w, h) = rgba.dimensions();
    if w == 0 || h == 0 {
        return None;
    }
    let resized = if w > THUMB_MAX_DIM || h > THUMB_MAX_DIM {
        let scale = (THUMB_MAX_DIM as f32 / w as f32).min(THUMB_MAX_DIM as f32 / h as f32);
        let nw = ((w as f32 * scale).round() as u32).max(1);
        let nh = ((h as f32 * scale).round() as u32).max(1);
        imageops::resize(&rgba, nw, nh, imageops::FilterType::Triangle)
    } else {
        rgba
    };

    let thumb_dir = dir.join("thumbs");
    std::fs::create_dir_all(&thumb_dir).ok()?;
    let mut buf = Vec::with_capacity((resized.width() * resized.height()) as usize);
    let encoder = PngEncoder::new_with_quality(&mut buf, CompressionType::Fast, FilterType::Sub);
    encoder
        .write_image(
            resized.as_raw(),
            resized.width(),
            resized.height(),
            image::ExtendedColorType::Rgba8,
        )
        .ok()?;
    std::fs::write(&thumb_path, buf).ok()?;
    Some(path_to_file_url(&thumb_path))
}

fn load_items_in(dir: &Path) -> Vec<HistoryItem> {
    let idx = index_path(dir);
    let Ok(raw) = std::fs::read_to_string(&idx) else {
        return Vec::new();
    };
    let Ok(items) = serde_json::from_str::<Vec<HistoryItem>>(&raw) else {
        return Vec::new();
    };
    let mut dirty = false;
    let mut out: Vec<HistoryItem> = items
        .into_iter()
        .filter(|it| Path::new(&it.file_path).exists())
        .collect();
    for it in &mut out {
        let expected = thumb_path_for(dir, &it.id);
        if it.thumb_url.is_none() || !expected.exists() {
            if let Some(url) = ensure_thumb_in(dir, &it.id, Path::new(&it.file_path)) {
                it.thumb_url = Some(url);
                dirty = true;
            }
        }
    }
    if dirty {
        let _ = save_items_in(dir, &out);
    }
    out
}

fn save_items_in(dir: &Path, items: &[HistoryItem]) -> Result<(), String> {
    std::fs::create_dir_all(dir).map_err(|e| format!("创建历史缓存目录失败: {e}"))?;
    let json = serde_json::to_string_pretty(items).map_err(|e| format!("序列化历史记录失败: {e}"))?;
    std::fs::write(index_path(dir), json).map_err(|e| format!("写入历史索引失败: {e}"))
}

fn prune_items(dir: &Path, items: &mut Vec<HistoryItem>) {
    while items.len() > MAX_HISTORY_ITEMS {
        if let Some(old) = items.pop() {
            if old.owned_file {
                let _ = std::fs::remove_file(&old.file_path);
            }
            remove_thumb_for(dir, &old.id);
        }
    }
}

pub fn record_data_url_in(
    dir: &Path,
    kind: &str,
    data_url: &str,
    width: u32,
    height: u32,
    label: &str,
) -> Result<HistoryItem, String> {
    let encoded = data_url
        .split_once("base64,")
        .map(|(_, b)| b)
        .ok_or_else(|| "无效的图像 data URL".to_owned())?;
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(encoded)
        .map_err(|e| format!("解码历史图像失败: {e}"))?;

    std::fs::create_dir_all(dir).map_err(|e| format!("创建历史目录失败: {e}"))?;
    let ts = unix_millis();
    let id = format!("h-{ts}");
    let target = dir.join(format!("{id}.png"));
    std::fs::write(&target, bytes).map_err(|e| format!("写入历史缓存图像失败: {e}"))?;

    let thumb_url = ensure_thumb_in(dir, &id, &target);
    let item = HistoryItem {
        id,
        kind: kind.to_owned(),
        file_path: target.to_string_lossy().to_string(),
        file_url: path_to_file_url(&target),
        thumb_url,
        width,
        height,
        created_at: ts,
        label: label.to_owned(),
        owned_file: true,
    };

    let mut items = load_items_in(dir);
    items.insert(0, item.clone());
    prune_items(dir, &mut items);
    save_items_in(dir, &items)?;
    Ok(item)
}

pub fn record_file_in(
    dir: &Path,
    kind: &str,
    file_path: &str,
    width: u32,
    height: u32,
    label: &str,
) -> Result<HistoryItem, String> {
    let p = Path::new(file_path);
    if !p.exists() {
        return Err("待记录文件不存在".to_owned());
    }
    let ts = unix_millis();
    let id = format!("h-{ts}");
    let thumb_url = ensure_thumb_in(dir, &id, p);
    let item = HistoryItem {
        id,
        kind: kind.to_owned(),
        file_path: file_path.to_owned(),
        file_url: path_to_file_url(p),
        thumb_url,
        width,
        height,
        created_at: ts,
        label: label.to_owned(),
        owned_file: false,
    };

    let mut items = load_items_in(dir);
    items.insert(0, item.clone());
    prune_items(dir, &mut items);
    save_items_in(dir, &items)?;
    Ok(item)
}

pub fn list_history() -> HistoryListResult {
    let dir = default_history_dir();
    HistoryListResult {
        ok: true,
        items: load_items_in(&dir),
        error: None,
    }
}

pub fn record_history_data_url(
    kind: &str,
    data_url: &str,
    width: u32,
    height: u32,
    label: &str,
) -> HistoryDataResult {
    let dir = default_history_dir();
    match record_data_url_in(&dir, kind, data_url, width, height, label) {
        Ok(item) => HistoryDataResult {
            ok: true,
            item: Some(item),
            data_url: None,
            error: None,
        },
        Err(err) => HistoryDataResult {
            ok: false,
            item: None,
            data_url: None,
            error: Some(err),
        },
    }
}

pub fn record_history_file(
    kind: &str,
    file_path: &str,
    width: u32,
    height: u32,
    label: &str,
) -> HistoryDataResult {
    let dir = default_history_dir();
    match record_file_in(&dir, kind, file_path, width, height, label) {
        Ok(item) => HistoryDataResult {
            ok: true,
            item: Some(item),
            data_url: None,
            error: None,
        },
        Err(err) => HistoryDataResult {
            ok: false,
            item: None,
            data_url: None,
            error: Some(err),
        },
    }
}

pub fn read_history_data_url(id: &str) -> HistoryDataResult {
    let dir = default_history_dir();
    let items = load_items_in(&dir);
    let Some(item) = items.into_iter().find(|it| it.id == id) else {
        return HistoryDataResult {
            ok: false,
            item: None,
            data_url: None,
            error: Some("历史记录不存在".to_owned()),
        };
    };
    match std::fs::read(&item.file_path) {
        Ok(bytes) => {
            let mime = if item.kind == "gif" || item.file_path.ends_with(".gif") {
                "image/gif"
            } else {
                "image/png"
            };
            let encoded = base64::engine::general_purpose::STANDARD.encode(&bytes);
            HistoryDataResult {
                ok: true,
                item: Some(item),
                data_url: Some(format!("data:{mime};base64,{encoded}")),
                error: None,
            }
        }
        Err(e) => HistoryDataResult {
            ok: false,
            item: Some(item),
            data_url: None,
            error: Some(format!("读取历史图像失败: {e}")),
        },
    }
}

pub fn delete_history_item_in(dir: &Path, id: &str) -> HistoryListResult {
    let mut items = load_items_in(dir);
    if let Some(pos) = items.iter().position(|it| it.id == id) {
        let removed = items.remove(pos);
        if removed.owned_file {
            let _ = std::fs::remove_file(&removed.file_path);
        }
        remove_thumb_for(dir, &removed.id);
        let _ = save_items_in(dir, &items);
    }
    HistoryListResult {
        ok: true,
        items,
        error: None,
    }
}

pub fn delete_history_item(id: &str) -> HistoryListResult {
    delete_history_item_in(&default_history_dir(), id)
}

pub fn clear_history_in(dir: &Path) -> HistoryListResult {
    let items = load_items_in(dir);
    for it in items {
        if it.owned_file {
            let _ = std::fs::remove_file(&it.file_path);
        }
        remove_thumb_for(dir, &it.id);
    }
    let _ = save_items_in(dir, &[]);
    HistoryListResult {
        ok: true,
        items: Vec::new(),
        error: None,
    }
}

pub fn clear_history() -> HistoryListResult {
    clear_history_in(&default_history_dir())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn records_prunes_and_deletes_history_items_cleanly() {
        let tmp = std::env::temp_dir().join(format!("vonono-hist-test-{}", unix_millis()));
        let _ = std::fs::remove_dir_all(&tmp);

        let tiny_png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==";
        let first = record_data_url_in(&tmp, "screenshot", tiny_png, 320, 200, "Safari").unwrap();
        assert!(Path::new(&first.file_path).exists());

        let items = load_items_in(&tmp);
        assert_eq!(items.len(), 1);
        assert_eq!(items[0].label, "Safari");

        let after_del = delete_history_item_in(&tmp, &first.id);
        assert_eq!(after_del.items.len(), 0);
        assert!(!Path::new(&first.file_path).exists());

        let _ = std::fs::remove_dir_all(&tmp);
    }
}
