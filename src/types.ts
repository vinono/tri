export type ColorMode = "system" | "light" | "dark";
export type ThemeStyle = "classic" | "dracula" | "tokyo-night" | "catppuccin" | "nord" | "one-dark";
export type ResolvedTheme = "light" | "dark" | "dracula" | "tokyo-night" | "catppuccin" | "nord" | "one-dark";
export type AppearanceMode = "system" | ResolvedTheme;
export type LanguageMode = "system" | "zh" | "en";
export type ResolvedLanguage = "zh" | "en";
export type MosaicMode = "mosaic" | "blur";
export type ShapeKind = "triangle" | "rect" | "circle";
export type NumberSequenceStyle = "numeric" | "lower" | "upper" | "roman";
export type CaptureHistoryKind = "screenshot" | "scroll" | "gif";
export type AnnotationTool = "rect" | "circle" | "triangle" | "arrow" | "highlighter" | "spotlight" | "number" | "mosaic" | "text" | "emoji";

export type ToolbarToggleKey =
  | "shape" | "arrow" | "highlighter" | "spotlight" | "number" | "mosaic" | "text" | "emoji"
  | "scroll" | "gif" | "ocr" | "qr" | "pin" | "save";

export const ALL_TOOLBAR_KEYS: ToolbarToggleKey[] = [
  "shape", "arrow", "highlighter", "spotlight", "number", "mosaic", "text", "emoji",
  "scroll", "gif", "ocr", "qr", "pin", "save",
];

export interface Rect { x: number; y: number; width: number; height: number }
export interface StrokePoint { x: number; y: number }
export interface WindowBound extends Rect { id: number; owner: string; title: string }
export interface ExportStyle { cornerRadius: number }
export interface LastActionInfo { kind: "copy" | "save" | "error" | "info"; message: string; path?: string }
export interface MosaicTiles { cols: number; rows: number; block: number; colors: string[] }
export interface MosaicRegion extends Rect { block?: number; mode?: MosaicMode; radius?: number }
export interface DetectedQrCode extends Rect { index: number; payload: string }
export interface OcrResultPayload { ok: boolean; text: string; lineCount: number; elapsedMs: number; error?: string }
export interface QrScanPayload { ok: boolean; codes: DetectedQrCode[]; elapsedMs: number; error?: string }

export interface CaptureSession {
  imageUrl: string;
  imagePath: string;
  screenWidth: number;
  screenHeight: number;
  scaleFactor: number;
  windows: WindowBound[];
}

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
  colorMode: ColorMode;
  themeStyle: ThemeStyle;
  language: LanguageMode;
  hotkey: string;
  recordHotkey: string;
  historyHotkey: string;
  saveDir: string;
  doubleClickCopy: boolean;
  toolbarItems: ToolbarToggleKey[];
  customColors: string[];
  capturePrefs: CapturePreferences;
}

export interface PixelSampleGrid {
  gridSize: number;
  pixelX: number;
  pixelY: number;
  hex: string;
  r: number;
  g: number;
  b: number;
  colors: string[];
  packedColors?: string;
}

export interface Annotation {
  id: number;
  tool: AnnotationTool;
  color: string;
  lineWidth: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  points?: StrokePoint[];
  text?: string;
  n?: number;
  numberStyle?: NumberSequenceStyle;
  emoji?: string;
  tiles?: MosaicTiles;
  mosaicMode?: MosaicMode;
  mosaicRadius?: number;
  spotlightShape?: ShapeKind;
}

export interface CaptureHistoryItem {
  id: string;
  kind: CaptureHistoryKind;
  filePath: string;
  fileUrl: string;
  thumbUrl?: string;
  width: number;
  height: number;
  createdAt: number;
  label: string;
  ocrText?: string;
}
