# TRI

**Native Rust-powered Screenshot, Scrolling Capture, GIF, Offline OCR & Pin Studio.**
Built with [Native Shell (`nsh`)](https://github.com/longbridge/nsh) (TSX UI + Rust `nshm` native engine).

---

## Install

### macOS (Homebrew)

```bash
brew install --cask vinono/tap/tri
```

If Homebrew reports `untrusted tap`, trust the cask first and retry:

```bash
brew trust --cask vinono/tap/tri
brew install --cask vinono/tap/tri
```

Upgrade or uninstall later:

```bash
brew upgrade --cask tri
brew uninstall --cask tri
```

> If macOS Gatekeeper warns on first launch (ad-hoc signed build), run `xattr -dr com.apple.quarantine /Applications/TRI.app`.

### Direct Downloads

Download prebuilt installers from [GitHub Releases](https://github.com/vinono/tri/releases/latest):

- **macOS (Apple Silicon)**: `TRI-<version>-macos-arm64.dmg` / `.app.zip`
- **Windows (x64)**: `TRI-<version>-windows-x64.zip`
- **Linux (x64)**: `TRI-<version>-linux-x64.deb` / `.tar.gz`

## Highlights

- **Multi-Monitor Capture & Direct Corner Radius**: Captures the active display under your cursor across heterogeneous DPI setups (macOS `ScreenCaptureKit` with dynamic fallback, Windows/Linux via `xcap`), snaps display-local windows, and pulls inner corner handles for real anti-aliased transparent rounded corners.
- **Full Parameter Persistence**: Automatically remembers your last corner radius, per-tool stroke width/size, active color, shape style, step sequence format, recent emojis, and mosaic/blur mode & radius across sessions.
- **Rich Non-Destructive Annotations**:
  - **Shapes** (`△` / `□` / `○`), **Arrow**, **Highlighter** (hold `Shift` for straight line), **Spotlight** (multi-union highlight cutout), **Step Counter** (`1 2 3` / `a b c` / `A B C` / `Ⅰ Ⅱ Ⅲ`), **Text** (with full CJK IME `isComposing` protection), and **Emoji Stickers** (quick recents + full searchable 8-category 400+ Emoji picker).
  - **Dual-Mode Privacy Redaction**: Switch between crisp **Pixel Mosaic** and **3-Pass Gaussian Blur**, both supporting independent corner radius at full Retina resolution.
  - Click any existing annotation (even in Step / Emoji / Text mode) to select, drag, or press `Backspace`/`Delete` to remove.
- **Bidirectional Scroll Capture + Real-Time Side Preview**: Scroll up or down seamlessly; background Rust thread stitching with constant-time viewport slicing keeps the live right-side preview smooth even on 15,000px+ pages.
- **Zero-Dependency Pure-Rust GIF Recording**: Dedicated global shortcut (`⌘ ⇧ R` / `Ctrl+Shift+R`) and sleek `32px` floating capsule; streams frames with live deduplication through pure-Rust GIF encoding (zero external `ffmpeg`, works on macOS, Windows, and Linux X11/Wayland).
- **Offline OCR, Full-Text History Search & Multi-QR Badges**: 100% local text recognition (macOS out-of-process Vision daemon / Windows built-in WinRT OCR); local history stores up to 100 captures with silent background OCR indexing and instant full-text search (`⌘ ⇧ H` / `Ctrl+Shift+H`); multiple QR codes receive clickable `1 / 2 / 3` badges.
- **Floating Pin Window (Click-Through + Direct OCR)**: Always-on-top across all spaces with two-finger pinch / wheel zoom (pixelated rendering above `150%`), `20%–100%` opacity slider, one-click offline OCR directly from the pin, **mouse click-through mode** (unlockable anytime from the tray menu), and middle-click or double-click to dismiss.
- **Studio Optics Themes & Customization**: System accent adaptation + 5 developer themes (`Dracula`, `Tokyo Night`, `Catppuccin`, `Nord`, `One Dark`), 5 user-customizable annotation swatches, customizable floating toolbar with live preview, and bilingual Chinese / English UI (`zh` / `en`) with 3-platform shortcut formatting (`macOS` / `Windows` / `Linux`).

## Keyboard Shortcuts

| Action | Default Shortcut (macOS / Win & Linux) |
|---|---|
| Capture Screen | `⌘ ⇧ A` / `Ctrl+Shift+A` (customizable) |
| Quick Record GIF | `⌘ ⇧ R` / `Ctrl+Shift+R` (customizable) |
| Copy Selection | `Enter` or double-click selection |
| Save PNG / Pin | `S` / `P` |
| Scroll Capture / GIF | `G` / `V` |
| Offline OCR / Scan QR | `O` / `Q` |
| Tools (`Shape`, `Arrow`, `Highlighter`, `Spotlight`, `Step`, `Mosaic/Blur`, `Text`, `Emoji`) | `R` `A` `H` `L` `N` `M` `T` `E` |
| Color Picker (in hover) | `C` to copy, `Tab` to toggle `HEX` / `RGB` |
| Undo / Delete Selected | `⌘ Z` (`Ctrl+Z`) / `Backspace` |
| Exit Capture | `Esc` |

## Project Structure

```text
tri/
├── App.tsx                        # App entry: tray, global shortcuts, window orchestration & persistence
├── App.test.tsx                   # Headless UI tests for Preferences, i18n, themes & hotkeys
├── nsh.json                       # NSH app metadata, permissions & native module linkage
├── assets/
│   ├── app-icon.svg               # TRI Viewfinder + △ □ ○ vector app icon
│   └── tray-icon.svg              # Monochrome menu bar icon
├── Casks/
│   └── tri.rb                     # Homebrew Cask definition (mirrored to vinono/homebrew-tap)
├── docs/
│   └── landing/index.html         # Self-contained bilingual product landing page
├── src/
│   ├── CaptureOverlay.tsx         # Full-screen frozen capture canvas, handles, toolbar & popovers
│   ├── AnnotationSubBar.tsx       # Secondary property bar, 3-item sequence dropdown & 400+ Emoji picker
│   ├── PreferencesWindow.tsx      # 4-tab Preferences (General / Appearance / Toolbar / History)
│   ├── PinWindow.tsx              # Floating glass pin window with pinch zoom & opacity
│   ├── ScrollCaptureWindow.tsx    # L2 scroll HUD pill & right-side live preview window
│   ├── GifRecordWindow.tsx        # 32px floating GIF recording capsule
│   ├── OcrResultWindow.tsx        # Floating offline OCR result sheet
│   ├── annotate.ts / compose.ts   # Live Canvas & Retina OffscreenCanvas annotation renderer
│   ├── i18n.ts / emojis.ts        # Bilingual zh/en dictionary & categorized macOS Emoji dataset
│   └── theme.ts / types.ts        # System accent + 5 developer themes & shared types
└── ext/vonono-native/             # Rust nshm native engine (capture, scroll stitch, GIF, Vision OCR/QR, history)
```

## Development

Prerequisites: Rust toolchain and [NSH CLI (`nsh`)](https://github.com/longbridge/nsh) (zero external `ffmpeg` required — GIF recording & encoding runs in pure Rust).

```bash
# Run native macOS dev app with hot reload
nsh run

# TypeScript + Rust check
nsh check

# Run Rust unit tests + headless TSX UI tests
nsh test

# Run full invariant verification gate (static checks + Rust golden tests + NSH JSON check + UI suite)
./scripts/verify.sh

# Package installable macOS .app (NSH 0.10.0 requires explicit --sign)
nsh package --target macos --arch arm64 --sign - --icon assets/app-icon.png --out .nsh/out
```

## macOS Screen Recording Permission

On first launch, grant **Screen Recording** permission in `System Settings → Privacy & Security → Screen Recording` so TRI can capture screen pixels and window bounds.

## License

[MIT](./LICENSE)
