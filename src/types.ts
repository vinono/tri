export type ColorMode = "system" | "light" | "dark";

export type ThemeStyle =
  | "classic"
  | "dracula"
  | "tokyo-night"
  | "catppuccin"
  | "nord"
  | "one-dark";

export type ResolvedTheme =
  | "light"
  | "dark"
  | "dracula"
  | "tokyo-night"
  | "catppuccin"
  | "nord"
  | "one-dark";

export type AppearanceMode = "system" | ResolvedTheme;

export type LanguageMode = "system" | "zh" | "en";
export type ResolvedLanguage = "zh" | "en";
export type MosaicMode = "mosaic" | "blur";

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface WindowBound extends Rect {
  id: number;
  owner: string;
  title: string;
}

export interface CaptureSession {
  /** Local file URL (`file:///...`) of the frozen full-screen PNG */
  imageUrl: string;
  /** Raw filesystem path of the frozen full-screen PNG */
  imagePath: string;
  /** Display logical bounds in screen points */
  screenWidth: number;
  screenHeight: number;
  /** Scale factor (e.g. 2 on Retina) */
  scaleFactor: number;
  /** Visible windows in front-to-back order (logical points relative to primary display) */
  windows: WindowBound[];
}

export type ToolbarToggleKey =
  | "shape"
  | "arrow"
  | "highlighter"
  | "spotlight"
  | "number"
  | "mosaic"
  | "text"
  | "emoji"
  | "scroll"
  | "gif"
  | "ocr"
  | "qr"
  | "pin"
  | "save";

export const ALL_TOOLBAR_KEYS: ToolbarToggleKey[] = [
  "shape",
  "arrow",
  "highlighter",
  "spotlight",
  "number",
  "mosaic",
  "text",
  "emoji",
  "scroll",
  "gif",
  "ocr",
  "qr",
  "pin",
  "save",
];

export interface CapturePreferences {
  cornerRadius: number;
  toolSizes: Record<AnnotationTool, number>;
  annotColor: string;
  shapeKind: ShapeKind;
  spotlightShape?: ShapeKind;
  numberStyle: NumberSequenceStyle;
  selectedEmoji: string;
  recentEmojis: string[];
  mosaicMode: MosaicMode;
  mosaicRadius: number;
}

export interface AppSettings {
  /** Layer 1 (orthogonal): Follow System / Light / Dark */
  colorMode: ColorMode;
  /** Layer 2 (orthogonal): Classic (native OS) or curated developer palette */
  themeStyle: ThemeStyle;
  language: LanguageMode;
  hotkey: string;
  recordHotkey: string;
  historyHotkey: string;
  saveDir: string;
  doubleClickCopy: boolean;
  /** Which optional buttons appear on the floating capture toolbar (defaults to all). */
  toolbarItems: ToolbarToggleKey[];
  /** 5 user-customizable annotation palette colors shown in the capture sub-bar. */
  customColors: string[];
  /** Persisted last-used capture & annotation parameters restored on next screenshot. */
  capturePrefs: CapturePreferences;
}

export interface LastActionInfo {
  kind: "copy" | "save" | "error" | "info";
  message: string;
  path?: string;
}

export type AnnotationTool =
  | "rect"
  | "circle"
  | "triangle"
  | "arrow"
  | "highlighter"
  | "spotlight"
  | "number"
  | "mosaic"
  | "text"
  | "emoji";

export type ShapeKind = "triangle" | "rect" | "circle";

export type NumberSequenceStyle = "numeric" | "lower" | "upper" | "roman";

export interface StrokePoint {
  x: number;
  y: number;
}

/** Opaque pixelated color grid sampled from the captured screenshot. */
export interface MosaicTiles {
  cols: number;
  rows: number;
  block: number;
  colors: string[];
}

/** Sampled N×N pixel neighborhood around the cursor for the live magnifier & color picker. */
export interface PixelSampleGrid {
  gridSize: number;
  pixelX: number;
  pixelY: number;
  hex: string;
  r: number;
  g: number;
  b: number;
  colors: string[];
}

/** Output styling applied on copy / save / pin (pure transparent-corner radius). */
export interface ExportStyle {
  /** Corner radius in logical points (0 = square). */
  cornerRadius: number;
}

/** One annotation drawn on the selection. Coordinates are in points, relative to the selection's top-left. */
export interface Annotation {
  id: number;
  tool: AnnotationTool;
  color: string;
  /** Unified continuous slider value (stroke width / font size / mosaic block / spotlight dim / emoji size). */
  lineWidth: number;
  /** rect/circle/arrow/mosaic/spotlight: start & end; number/text/emoji: anchor point. */
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  /** Freehand / straight-line points for the highlighter tool. */
  points?: StrokePoint[];
  /** Text content (text tool). */
  text?: string;
  /** Sequence index (1-based) for number tool. */
  n?: number;
  /** Sequence format for number tool (numeric / lower / upper / roman). */
  numberStyle?: NumberSequenceStyle;
  /** Emoji glyph for emoji sticker tool. */
  emoji?: string;
  /** Sampled opaque mosaic tiles for WYSIWYG live canvas & composite rendering. */
  tiles?: MosaicTiles;
  /** Privacy redaction mode: pixelated mosaic or Gaussian frosted blur. */
  mosaicMode?: MosaicMode;
  /** Optional rounded corner radius (in points) for mosaic / blur regions. */
  mosaicRadius?: number;
  /** Cutout shape for the spotlight highlight tool (rect / circle / triangle). */
  spotlightShape?: ShapeKind;
}

/** Mosaic / blur region passed to the native crop, in points relative to the selection. */
export interface MosaicRegion {
  x: number;
  y: number;
  width: number;
  height: number;
  block?: number;
  mode?: MosaicMode;
  radius?: number;
}

export type CaptureHistoryKind = "screenshot" | "scroll" | "gif";

export interface CaptureHistoryItem {
  id: string;
  kind: CaptureHistoryKind;
  filePath: string;
  fileUrl: string;
  /** Lightweight <=420px static thumbnail URL for smooth list scrolling & hover preview. */
  thumbUrl?: string;
  width: number;
  height: number;
  createdAt: number;
  label: string;
}

export interface OcrResultPayload {
  ok: boolean;
  text: string;
  lineCount: number;
  elapsedMs: number;
  error?: string;
}

export interface DetectedQrCode {
  index: number;
  payload: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface QrScanPayload {
  ok: boolean;
  codes: DetectedQrCode[];
  elapsedMs: number;
  error?: string;
}
