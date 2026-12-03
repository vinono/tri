//! Fast offline macOS Vision OCR & QR code recognition for Vonono.

use image::RgbaImage;
use serde::{Deserialize, Serialize};
use std::time::Instant;

const MAX_VISION_EDGE: u32 = 1600;

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OcrResult {
    pub ok: bool,
    pub text: String,
    pub line_count: usize,
    pub elapsed_ms: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DetectedQrCode {
    pub index: usize,
    pub payload: String,
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct QrScanResult {
    pub ok: bool,
    pub codes: Vec<DetectedQrCode>,
    pub elapsed_ms: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Deserialize)]
struct RawNormalizedQr {
    payload: String,
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

#[cfg(target_os = "macos")]
unsafe extern "C" {
    fn vonono_vision_ocr_rgba(
        rgba: *const u8,
        width: usize,
        height: usize,
        err_out: *mut *mut std::ffi::c_char,
    ) -> *mut std::ffi::c_char;
    fn vonono_vision_qr_rgba(
        rgba: *const u8,
        width: usize,
        height: usize,
        err_out: *mut *mut std::ffi::c_char,
    ) -> *mut std::ffi::c_char;
    fn vonono_free_cstring(ptr: *mut std::ffi::c_char);
}

fn prepare_vision_rgba(img: &RgbaImage) -> (Vec<u8>, u32, u32) {
    let w = img.width();
    let h = img.height();
    let max_dim = w.max(h);
    if max_dim <= MAX_VISION_EDGE {
        return (img.as_raw().clone(), w, h);
    }
    let scale = MAX_VISION_EDGE as f64 / max_dim as f64;
    let nw = ((w as f64 * scale).round() as u32).max(1);
    let nh = ((h as f64 * scale).round() as u32).max(1);
    let resized = image::imageops::resize(img, nw, nh, image::imageops::FilterType::Triangle);
    (resized.into_raw(), nw, nh)
}

pub fn recognize_rgba_image(img: &RgbaImage) -> OcrResult {
    let started = Instant::now();

    #[cfg(target_os = "macos")]
    {
        use std::ffi::CStr;

        let (buf, w, h) = prepare_vision_rgba(img);
        let mut err_ptr: *mut std::ffi::c_char = std::ptr::null_mut();
        let out_ptr = unsafe {
            vonono_vision_ocr_rgba(buf.as_ptr(), w as usize, h as usize, &mut err_ptr)
        };
        let elapsed_ms = started.elapsed().as_millis() as u64;

        if !err_ptr.is_null() {
            let err_msg = unsafe { CStr::from_ptr(err_ptr).to_string_lossy().into_owned() };
            unsafe { vonono_free_cstring(err_ptr) };
            if !out_ptr.is_null() {
                unsafe { vonono_free_cstring(out_ptr) };
            }
            return OcrResult {
                ok: false,
                text: String::new(),
                line_count: 0,
                elapsed_ms,
                error: Some(err_msg),
            };
        }

        if out_ptr.is_null() {
            return OcrResult {
                ok: false,
                text: String::new(),
                line_count: 0,
                elapsed_ms,
                error: Some("Vision OCR 返回空结果".to_owned()),
            };
        }

        let raw_text = unsafe { CStr::from_ptr(out_ptr).to_string_lossy().into_owned() };
        unsafe { vonono_free_cstring(out_ptr) };
        let trimmed = raw_text.trim().to_owned();
        let line_count = if trimmed.is_empty() {
            0
        } else {
            trimmed.lines().count()
        };

        OcrResult {
            ok: true,
            text: trimmed,
            line_count,
            elapsed_ms,
            error: None,
        }
    }

    #[cfg(not(target_os = "macos"))]
    {
        let _ = img;
        OcrResult {
            ok: false,
            text: String::new(),
            line_count: 0,
            elapsed_ms: started.elapsed().as_millis() as u64,
            error: Some("离线 OCR 当前基于 macOS Vision 实现".to_owned()),
        }
    }
}

pub fn scan_qr_rgba_image(img: &RgbaImage, region_w_pt: f64, region_h_pt: f64) -> QrScanResult {
    let started = Instant::now();

    #[cfg(target_os = "macos")]
    {
        use std::ffi::CStr;

        let (buf, w, h) = prepare_vision_rgba(img);
        let mut err_ptr: *mut std::ffi::c_char = std::ptr::null_mut();
        let out_ptr = unsafe {
            vonono_vision_qr_rgba(buf.as_ptr(), w as usize, h as usize, &mut err_ptr)
        };
        let elapsed_ms = started.elapsed().as_millis() as u64;

        if !err_ptr.is_null() {
            let err_msg = unsafe { CStr::from_ptr(err_ptr).to_string_lossy().into_owned() };
            unsafe { vonono_free_cstring(err_ptr) };
            if !out_ptr.is_null() {
                unsafe { vonono_free_cstring(out_ptr) };
            }
            return QrScanResult {
                ok: false,
                codes: Vec::new(),
                elapsed_ms,
                error: Some(err_msg),
            };
        }

        if out_ptr.is_null() {
            return QrScanResult {
                ok: false,
                codes: Vec::new(),
                elapsed_ms,
                error: Some("二维码识别返回空结果".to_owned()),
            };
        }

        let raw_json = unsafe { CStr::from_ptr(out_ptr).to_string_lossy().into_owned() };
        unsafe { vonono_free_cstring(out_ptr) };

        let parsed: Vec<RawNormalizedQr> = serde_json::from_str(&raw_json).unwrap_or_default();
        let codes = parsed
            .into_iter()
            .enumerate()
            .map(|(i, q)| DetectedQrCode {
                index: i + 1,
                payload: q.payload,
                x: (q.x * region_w_pt).max(0.0),
                y: (q.y * region_h_pt).max(0.0),
                width: (q.width * region_w_pt).max(16.0),
                height: (q.height * region_h_pt).max(16.0),
            })
            .collect();

        QrScanResult {
            ok: true,
            codes,
            elapsed_ms,
            error: None,
        }
    }

    #[cfg(not(target_os = "macos"))]
    {
        let _ = (img, region_w_pt, region_h_pt);
        QrScanResult {
            ok: false,
            codes: Vec::new(),
            elapsed_ms: started.elapsed().as_millis() as u64,
            error: Some("离线二维码识别当前基于 macOS Vision 实现".to_owned()),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn handles_blank_rgba_for_ocr_and_qr_fast() {
        let img = RgbaImage::from_pixel(160, 64, image::Rgba([255, 255, 255, 255]));
        let ocr_res = recognize_rgba_image(&img);
        assert!(ocr_res.ok, "expected Vision OCR ok, got: {:?}", ocr_res.error);
        assert_eq!(ocr_res.line_count, 0);

        let qr_res = scan_qr_rgba_image(&img, 160.0, 64.0);
        assert!(qr_res.ok, "expected Vision QR ok, got: {:?}", qr_res.error);
        assert!(qr_res.codes.is_empty());
    }
}
