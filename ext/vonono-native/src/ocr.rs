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
        use std::process::Command;

        let tmp = std::env::temp_dir().join(format!(
            "tri-ocr-{}.png",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_millis())
                .unwrap_or(0)
        ));
        if let Err(e) = img.save(&tmp) {
            return OcrResult {
                ok: false,
                text: String::new(),
                line_count: 0,
                elapsed_ms: started.elapsed().as_millis() as u64,
                error: Some(format!("保存 OCR 临时图失败: {e}")),
            };
        }
        let run_tess = |lang: &str| {
            Command::new("tesseract")
                .arg(&tmp)
                .arg("stdout")
                .args(["-l", lang])
                .output()
        };
        let out = run_tess("chi_sim+eng").or_else(|_| run_tess("eng"));
        let _ = std::fs::remove_file(&tmp);
        let elapsed_ms = started.elapsed().as_millis() as u64;
        match out {
            Ok(o) if o.status.success() => {
                let text = String::from_utf8_lossy(&o.stdout).trim().to_owned();
                let line_count = text.lines().filter(|l| !l.trim().is_empty()).count();
                OcrResult {
                    ok: true,
                    text,
                    line_count,
                    elapsed_ms,
                    error: None,
                }
            }
            Ok(o) => OcrResult {
                ok: false,
                text: String::new(),
                line_count: 0,
                elapsed_ms,
                error: Some(format!(
                    "Tesseract OCR 失败: {}",
                    String::from_utf8_lossy(&o.stderr).trim()
                )),
            },
            Err(_) => OcrResult {
                ok: false,
                text: String::new(),
                line_count: 0,
                elapsed_ms,
                error: Some("未检测到 tesseract，安装后即可开启离线 OCR".to_owned()),
            },
        }
    }
}

/// Pure-Rust cross-platform multi-QR code scanner powered by `rqrr`.
pub fn scan_qr_with_rqrr(img: &RgbaImage, region_w_pt: f64, region_h_pt: f64) -> QrScanResult {
    let started = Instant::now();
    let iw = img.width() as usize;
    let ih = img.height() as usize;
    if iw == 0 || ih == 0 {
        return QrScanResult {
            ok: true,
            codes: Vec::new(),
            elapsed_ms: 0,
            error: None,
        };
    }

    let mut prepared = rqrr::PreparedImage::prepare_from_greyscale(iw, ih, |x, y| {
        let p = img.get_pixel(x as u32, y as u32).0;
        ((0.299 * p[0] as f32) + (0.587 * p[1] as f32) + (0.114 * p[2] as f32))
            .round()
            .clamp(0.0, 255.0) as u8
    });

    let grids = prepared.detect_grids();
    let sx = region_w_pt / (iw as f64);
    let sy = region_h_pt / (ih as f64);
    let mut codes = Vec::new();
    for grid in grids {
        if let Ok((_meta, content)) = grid.decode() {
            let trimmed = content.trim().to_owned();
            if trimmed.is_empty() {
                continue;
            }
            let min_x = grid.bounds.iter().map(|p| p.x).min().unwrap_or(0).max(0) as f64;
            let max_x = grid.bounds.iter().map(|p| p.x).max().unwrap_or(0).max(0) as f64;
            let min_y = grid.bounds.iter().map(|p| p.y).min().unwrap_or(0).max(0) as f64;
            let max_y = grid.bounds.iter().map(|p| p.y).max().unwrap_or(0).max(0) as f64;
            codes.push(DetectedQrCode {
                index: codes.len() + 1,
                payload: trimmed,
                x: (min_x * sx).max(0.0),
                y: (min_y * sy).max(0.0),
                width: ((max_x - min_x) * sx).max(16.0),
                height: ((max_y - min_y) * sy).max(16.0),
            });
        }
    }

    QrScanResult {
        ok: true,
        codes,
        elapsed_ms: started.elapsed().as_millis() as u64,
        error: None,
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
        let _ = started;
        scan_qr_with_rqrr(img, region_w_pt, region_h_pt)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn handles_blank_rgba_for_ocr_and_qr_fast() {
        let img = RgbaImage::from_pixel(160, 64, image::Rgba([255, 255, 255, 255]));
        #[cfg(target_os = "macos")]
        {
            let ocr_res = recognize_rgba_image(&img);
            assert!(ocr_res.ok, "expected Vision OCR ok, got: {:?}", ocr_res.error);
            assert_eq!(ocr_res.line_count, 0);
        }

        let qr_res = scan_qr_rgba_image(&img, 160.0, 64.0);
        assert!(qr_res.ok, "expected QR scan ok, got: {:?}", qr_res.error);
        assert!(qr_res.codes.is_empty());

        let rqrr_res = scan_qr_with_rqrr(&img, 160.0, 64.0);
        assert!(rqrr_res.ok);
        assert!(rqrr_res.codes.is_empty());
    }
}
