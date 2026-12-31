//! Pure-local lightweight capture history store (max 20 items, zero cloud sync).

use crate::{decode_data_url_bytes, path_to_file_url, unix_millis};
use base64::Engine as _;
use image::codecs::png::{CompressionType, FilterType, PngEncoder};
use image::{imageops, ImageEncoder};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};

static HISTORY_LOCK: OnceLock<Mutex<()>> = OnceLock::new();
static HISTORY_SEQ: AtomicU64 = AtomicU64::new(1);
fn history_lock() -> &'static Mutex<()> { HISTORY_LOCK.get_or_init(|| Mutex::new(())) }
fn next_history_id(ts: u64) -> String {
    let seq = HISTORY_SEQ.fetch_add(1, Ordering::Relaxed);
    format!("h-{ts}-{seq}")
}

const MAX_HISTORY_ITEMS: usize = 100;
const THUMB_MAX_DIM: u32 = 420;
const MAX_OCR_TEXT_CHARS: usize = 4096;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryItem {
    pub id: String,
    pub kind: String,
    pub file_path: String,
    pub file_url: String,
    #[serde(default, skip_serializing_if = "Option::is_none")] pub thumb_url: Option<String>,
    pub width: u32,
    pub height: u32,
    pub created_at: u64,
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")] pub ocr_text: Option<String>,
    #[serde(default)] pub owned_file: bool,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryListResult {
    pub ok: bool,
    pub items: Vec<HistoryItem>,
    #[serde(skip_serializing_if = "Option::is_none")] pub error: Option<String>,
}

#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryDataResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")] pub item: Option<HistoryItem>,
    #[serde(skip_serializing_if = "Option::is_none")] pub data_url: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")] pub error: Option<String>,
}

impl HistoryDataResult {
    fn from_item(res: Result<HistoryItem, String>) -> Self {
        match res {
            Ok(item) => Self { ok: true, item: Some(item), ..Default::default() },
            Err(err) => Self { error: Some(err), ..Default::default() },
        }
    }
}

pub fn default_history_dir() -> PathBuf {
    crate::app_cache_dir().join("history")
}

fn thumb_path_for(dir: &Path, id: &str) -> PathBuf { dir.join("thumbs").join(format!("{id}.png")) }

fn remove_item_files(dir: &Path, it: &HistoryItem) {
    if it.owned_file { let _ = std::fs::remove_file(&it.file_path); }
    let _ = std::fs::remove_file(thumb_path_for(dir, &it.id));
}

fn ensure_thumb_in(dir: &Path, id: &str, src_path: &Path) -> Option<String> {
    let thumb_path = thumb_path_for(dir, id);
    if thumb_path.exists() { return Some(path_to_file_url(&thumb_path)); }
    let rgba = image::open(src_path).ok()?.to_rgba8();
    let (w, h) = rgba.dimensions();
    if w == 0 || h == 0 { return None; }
    let resized = if w > THUMB_MAX_DIM || h > THUMB_MAX_DIM {
        let s = (THUMB_MAX_DIM as f32 / w as f32).min(THUMB_MAX_DIM as f32 / h as f32);
        imageops::resize(&rgba, ((w as f32 * s).round() as u32).max(1), ((h as f32 * s).round() as u32).max(1), imageops::FilterType::Triangle)
    } else { rgba };
    std::fs::create_dir_all(dir.join("thumbs")).ok()?;
    let mut buf = Vec::with_capacity((resized.width() * resized.height()) as usize);
    PngEncoder::new_with_quality(&mut buf, CompressionType::Fast, FilterType::Sub)
        .write_image(resized.as_raw(), resized.width(), resized.height(), image::ExtendedColorType::Rgba8).ok()?;
    std::fs::write(&thumb_path, buf).ok()?;
    Some(path_to_file_url(&thumb_path))
}

fn save_items_in(dir: &Path, items: &[HistoryItem]) -> Result<(), String> {
    std::fs::create_dir_all(dir).map_err(|e| format!("创建历史缓存目录失败: {e}"))?;
    let json = serde_json::to_string_pretty(items).map_err(|e| format!("序列化历史记录失败: {e}"))?;
    std::fs::write(dir.join("history.json"), json).map_err(|e| format!("写入历史索引失败: {e}"))
}

fn load_items_in(dir: &Path) -> Vec<HistoryItem> {
    let Ok(raw) = std::fs::read_to_string(dir.join("history.json")) else { return Vec::new() };
    let Ok(items) = serde_json::from_str::<Vec<HistoryItem>>(&raw) else { return Vec::new() };
    let mut dirty = false;
    let mut out: Vec<HistoryItem> = items.into_iter().filter(|it| Path::new(&it.file_path).exists()).collect();
    for it in &mut out {
        if it.thumb_url.is_none() || !thumb_path_for(dir, &it.id).exists() {
            if let Some(url) = ensure_thumb_in(dir, &it.id, Path::new(&it.file_path)) {
                it.thumb_url = Some(url);
                dirty = true;
            }
        }
    }
    if dirty { let _ = save_items_in(dir, &out); }
    out
}

fn push_item_in(dir: &Path, id: String, ts: u64, kind: &str, path: &Path, width: u32, height: u32, label: &str, owned_file: bool) -> Result<HistoryItem, String> {
    let thumb_url = ensure_thumb_in(dir, &id, path);
    let item = HistoryItem {
        id, kind: kind.to_owned(), file_path: path.to_string_lossy().to_string(), file_url: path_to_file_url(path),
        thumb_url, width, height, created_at: ts, label: label.to_owned(), ocr_text: None, owned_file,
    };
    let mut items = load_items_in(dir);
    items.insert(0, item.clone());
    while items.len() > MAX_HISTORY_ITEMS {
        if let Some(old) = items.pop() { remove_item_files(dir, &old); }
    }
    save_items_in(dir, &items)?;
    Ok(item)
}

pub fn record_data_url_in(dir: &Path, kind: &str, data_url: &str, width: u32, height: u32, label: &str) -> Result<HistoryItem, String> {
    let bytes = decode_data_url_bytes(data_url)?;
    std::fs::create_dir_all(dir).map_err(|e| format!("创建历史目录失败: {e}"))?;
    let ts = unix_millis() as u64;
    let id = next_history_id(ts);
    let target = dir.join(format!("{id}.png"));
    std::fs::write(&target, bytes).map_err(|e| format!("写入历史缓存图像失败: {e}"))?;
    push_item_in(dir, id, ts, kind, &target, width, height, label, true)
}

pub fn record_file_in(dir: &Path, kind: &str, file_path: &str, width: u32, height: u32, label: &str) -> Result<HistoryItem, String> {
    let p = Path::new(file_path);
    if !p.exists() { return Err("待记录文件不存在".to_owned()); }
    let ts = unix_millis() as u64;
    let id = next_history_id(ts);
    // If the file is an ephemeral temp file (e.g. copy/pin scroll capture), copy it into
    // history storage so History stays valid after the temp file is cleaned up.
    let is_temp = p.starts_with(std::env::temp_dir()) || p.starts_with(crate::app_temp_dir());
    if is_temp {
        std::fs::create_dir_all(dir).map_err(|e| format!("创建历史目录失败: {e}"))?;
        let ext = p.extension().and_then(|e| e.to_str()).unwrap_or("png");
        let owned_target = dir.join(format!("{id}.{ext}"));
        std::fs::copy(p, &owned_target).map_err(|e| format!("复制历史缓存图像失败: {e}"))?;
        push_item_in(dir, id, ts, kind, &owned_target, width, height, label, true)
    } else {
        push_item_in(dir, id, ts, kind, p, width, height, label, false)
    }
}

pub fn list_history() -> HistoryListResult {
    let _g = history_lock().lock();
    HistoryListResult { ok: true, items: load_items_in(&default_history_dir()), error: None }
}

pub fn record_history_data_url(kind: &str, data_url: &str, width: u32, height: u32, label: &str) -> HistoryDataResult {
    let dir = default_history_dir();
    let res = {
        let _g = history_lock().lock();
        record_data_url_in(&dir, kind, data_url, width, height, label)
    };
    if let Ok(ref item) = res {
        spawn_background_ocr_index(dir, item.id.clone(), item.kind.clone(), item.file_path.clone());
    }
    HistoryDataResult::from_item(res)
}

pub fn record_history_file(kind: &str, file_path: &str, width: u32, height: u32, label: &str) -> HistoryDataResult {
    let dir = default_history_dir();
    let res = {
        let _g = history_lock().lock();
        record_file_in(&dir, kind, file_path, width, height, label)
    };
    if let Ok(ref item) = res {
        spawn_background_ocr_index(dir, item.id.clone(), item.kind.clone(), item.file_path.clone());
    }
    HistoryDataResult::from_item(res)
}

fn normalize_ocr_snippet(raw: &str) -> Option<String> {
    let compact = raw.lines().map(str::trim).filter(|l| !l.is_empty()).collect::<Vec<_>>().join(" ");
    if compact.is_empty() {
        return None;
    }
    Some(compact.chars().take(MAX_OCR_TEXT_CHARS).collect())
}

pub fn update_history_ocr_in(dir: &Path, id: &str, raw_text: &str) -> bool {
    let mut items = load_items_in(dir);
    let Some(item) = items.iter_mut().find(|it| it.id == id) else {
        return false;
    };
    item.ocr_text = normalize_ocr_snippet(raw_text);
    save_items_in(dir, &items).is_ok()
}

pub fn update_history_ocr(id: &str, raw_text: &str) -> bool {
    let _g = history_lock().lock();
    update_history_ocr_in(&default_history_dir(), id, raw_text)
}

fn spawn_background_ocr_index(dir: PathBuf, id: String, kind: String, file_path: String) {
    if kind == "gif" {
        return;
    }
    std::thread::spawn(move || {
        let Ok(rgba) = image::open(&file_path).map(|img| img.to_rgba8()) else {
            return;
        };
        let ocr = crate::ocr::recognize_rgba_image(&rgba);
        if ocr.ok && !ocr.text.trim().is_empty() {
            let _g = history_lock().lock();
            let _ = update_history_ocr_in(&dir, &id, &ocr.text);
        }
    });
}

pub fn search_history_in(dir: &Path, query: &str) -> Vec<HistoryItem> {
    let items = load_items_in(dir);
    let tokens: Vec<String> = query
        .split_whitespace()
        .map(|s| s.to_lowercase())
        .filter(|s| !s.is_empty())
        .collect();
    if tokens.is_empty() {
        return items;
    }
    items
        .into_iter()
        .filter(|it| {
            let hay_label = it.label.to_lowercase();
            let hay_kind = it.kind.to_lowercase();
            let hay_ocr = it.ocr_text.as_deref().unwrap_or("").to_lowercase();
            tokens.iter().all(|tok| {
                hay_ocr.contains(tok) || hay_label.contains(tok) || hay_kind.contains(tok)
            })
        })
        .collect()
}

pub fn search_history(query: &str) -> HistoryListResult {
    let _g = history_lock().lock();
    HistoryListResult { ok: true, items: search_history_in(&default_history_dir(), query), error: None }
}

pub fn record_png_bytes_async(kind: String, png_bytes: Vec<u8>, width: u32, height: u32, label: String) {
    std::thread::spawn(move || {
        let dir = default_history_dir();
        let saved = {
            let _g = history_lock().lock();
            if std::fs::create_dir_all(&dir).is_err() { return; }
            let ts = unix_millis() as u64;
            let id = next_history_id(ts);
            let target = dir.join(format!("{id}.png"));
            if std::fs::write(&target, &png_bytes).is_ok() {
                push_item_in(&dir, id, ts, &kind, &target, width, height, &label, true).ok()
            } else {
                None
            }
        };
        if let Some(item) = saved {
            spawn_background_ocr_index(dir, item.id, item.kind, item.file_path);
        }
    });
}

pub fn record_history_data_url_async(kind: String, data_url: String, width: u32, height: u32, label: String) {
    std::thread::spawn(move || {
        let dir = default_history_dir();
        let saved = {
            let _g = history_lock().lock();
            record_data_url_in(&dir, &kind, &data_url, width, height, &label).ok()
        };
        if let Some(item) = saved {
            spawn_background_ocr_index(dir, item.id, item.kind, item.file_path);
        }
    });
}

pub fn record_history_file_async(kind: String, file_path: String, width: u32, height: u32, label: String) {
    std::thread::spawn(move || {
        let dir = default_history_dir();
        let saved = {
            let _g = history_lock().lock();
            record_file_in(&dir, &kind, &file_path, width, height, &label).ok()
        };
        if let Some(item) = saved {
            spawn_background_ocr_index(dir, item.id, item.kind, item.file_path);
        }
    });
}

pub fn read_history_data_url(id: &str) -> HistoryDataResult {
    let _g = history_lock().lock();
    let Some(item) = load_items_in(&default_history_dir()).into_iter().find(|it| it.id == id) else {
        return HistoryDataResult { error: Some("历史记录不存在".into()), ..Default::default() };
    };
    match std::fs::read(&item.file_path) {
        Ok(bytes) => {
            let mime = if item.kind == "gif" || item.file_path.ends_with(".gif") { "image/gif" } else { "image/png" };
            HistoryDataResult { ok: true, item: Some(item), data_url: Some(format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(&bytes))), error: None }
        }
        Err(e) => HistoryDataResult { ok: false, item: Some(item), data_url: None, error: Some(format!("读取历史图像失败: {e}")) },
    }
}

pub fn delete_history_item_in(dir: &Path, id: &str) -> HistoryListResult {
    let mut items = load_items_in(dir);
    if let Some(pos) = items.iter().position(|it| it.id == id) {
        let removed = items.remove(pos);
        remove_item_files(dir, &removed);
        let _ = save_items_in(dir, &items);
    }
    HistoryListResult { ok: true, items, error: None }
}

pub fn delete_history_item(id: &str) -> HistoryListResult {
    let _g = history_lock().lock();
    delete_history_item_in(&default_history_dir(), id)
}

pub fn clear_history_in(dir: &Path) -> HistoryListResult {
    for it in load_items_in(dir) { remove_item_files(dir, &it); }
    let _ = save_items_in(dir, &[]);
    HistoryListResult { ok: true, items: Vec::new(), error: None }
}

pub fn clear_history() -> HistoryListResult {
    let _g = history_lock().lock();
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
        assert_eq!((items.len(), items[0].label.as_str()), (1, "Safari"));
        assert_eq!(delete_history_item_in(&tmp, &first.id).items.len(), 0);
        assert!(!Path::new(&first.file_path).exists());
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn indexes_and_searches_history_by_ocr_text_and_label_case_insensitively() {
        let tmp = std::env::temp_dir().join(format!("tri-hist-ocr-search-{}", unix_millis()));
        let _ = std::fs::remove_dir_all(&tmp);
        let tiny_png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==";
        let a = record_data_url_in(&tmp, "screenshot", tiny_png, 400, 300, "VS Code").unwrap();
        std::thread::sleep(std::time::Duration::from_millis(2));
        let b = record_data_url_in(&tmp, "scroll", tiny_png, 640, 2000, "Browser").unwrap();

        assert!(update_history_ocr_in(&tmp, &a.id, "Error: ECONNREFUSED 127.0.0.1:5432\nPostgres failed"));
        assert!(update_history_ocr_in(&tmp, &b.id, "订单编号 20261216 报销单 Invoice"));

        assert_eq!(search_history_in(&tmp, "").len(), 2);
        let m1 = search_history_in(&tmp, "econnrefused postgres");
        assert_eq!(m1.len(), 1);
        assert_eq!(m1[0].id, a.id);

        let m2 = search_history_in(&tmp, "报销单 invoice");
        assert_eq!(m2.len(), 1);
        assert_eq!(m2[0].id, b.id);

        let m3 = search_history_in(&tmp, "vs code");
        assert_eq!(m3.len(), 1);
        assert_eq!(m3[0].id, a.id);

        assert!(search_history_in(&tmp, "nonexistent-token-xyz").is_empty());
        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn sub_millisecond_history_writes_never_collide() {
        let tmp = std::env::temp_dir().join(format!("tri-hist-unique-{}", unix_millis()));
        let _ = std::fs::remove_dir_all(&tmp);
        let tiny_png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==";
        let first = record_data_url_in(&tmp, "screenshot", tiny_png, 100, 100, "A").unwrap();
        let second = record_data_url_in(&tmp, "screenshot", tiny_png, 100, 100, "B").unwrap();
        assert_ne!(first.id, second.id);
        assert_ne!(first.file_path, second.file_path);
        assert_eq!(load_items_in(&tmp).len(), 2);
        let _ = std::fs::remove_dir_all(&tmp);
    }
}
