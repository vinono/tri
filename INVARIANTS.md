# TRI Engineering Invariants

These invariants are machine-enforced by `scripts/verify.sh` on every change and agent loop.

## 1. Build & Diagnostics
- `nsh check --format json` must return `ok: true` and `errors: 0`.
- `nsh.json` must contain **zero** `nsh-fs-root` cross-platform warnings (no Unix-only `/tmp` or `/var/folders` capability roots; use `${cacheDir}`, `${dataDir}`, `${homeDir}`).
- `cargo test --manifest-path ext/vonono-native/Cargo.toml` must compile with **zero** compiler warnings (`RUSTFLAGS="-D warnings"`).
- `nsh test` must pass 100% of suites (all Rust unit/golden tests + all TSX UI/layout tests).
- Application components must use `computed` / `linkedSignal` rather than synchronously writing derived signals inside `effect()`.

## 2. Cross-Platform Core Guarantees
- **Multi-monitor**: Active display selection follows the cursor display; window bounds are clipped and translated to display-local logical coordinates (including negative secondary monitor coordinates).
- **macOS capture**: Uses `ScreenCaptureKit` (`SCScreenshotManager`) on macOS 14+ with dynamic CoreGraphics fallback (no direct static linkage to obsoleted `CGDisplayCreateImage` in `lib.rs`).
- **Zero external `ffmpeg`**: GIF recording & encoding runs in pure Rust (`image::codecs::gif::GifEncoder`) with streaming frame deduplication on macOS, Windows, and Linux (X11 + Wayland).
- **Offline OCR**: macOS uses out-of-process `tri-vision`; Windows uses built-in `Windows.Media.Ocr` WinRT before `tesseract` fallback.

## 3. Pixel & Layout Accuracy
- **Multi-DPI crop**: Across `1.0x`, `1.5x`, and `2.0x` scale factors, output PNG width/height error must be `<= 1px`, rounded corners must have `alpha == 0` at `(0, 0)` and `alpha == 255` at center.
- **Scroll stitching**: Synthetic sticky header + footer ground-truth MAE `< 2.0`; solid blank pages must never duplicate height; non-overlapping jumps must be rejected.
- **UI layout**: Floating capture toolbar and sub-bar must remain unclipped (`clipped === false`) inside viewport bounds on both window and fullscreen selections.
- **i18n**: English dictionary must contain zero CJK characters (except the native `"简体中文"` language label).
