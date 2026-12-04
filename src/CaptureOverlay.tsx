import {
  Canvas,
  Clipboard,
  computed,
  Image,
  keymap,
  signal,
  Text,
  View,
  type GestureResponderEvent,
  type KeyEvent,
  type MouseEvent,
  type PressEvent,
  type ViewRef,
} from "nsh";
import { Input } from "nsh/base";
import { ScreenCapture } from "vonono-native";
import {
  ANNOTATION_COLORS,
  buildFallbackMosaicTiles,
  defaultCapturePrefs,
  drawAnnotations,
  drawAnnotationSelection,
  hitTestAnnotation,
  measureAnnotationTextWidth,
  mosaicBlockForWidth,
  textSizeForWidth,
  TOOL_SLIDER_SPEC,
  translateAnnotation,
} from "./annotate";
import {
  AnnotationSubBar,
  EMOJI_PICKER_HEIGHT,
  EMOJI_PICKER_WIDTH,
  EmojiPickerPanel,
  NUMBER_MENU_HEIGHT,
  NUMBER_SUBBAR_WIDTH,
  NumberStyleDropdown,
} from "./AnnotationSubBar";
import { getStrings, type Strings } from "./i18n";
import { AppIcon, renderHintTooltip, type IconName } from "./icons";
import { FONT_MONO, formatHotkeyLabel, type ThemePalette } from "./theme";
import { computeDockWidth } from "./toolbarConfig";
import {
  ALL_TOOLBAR_KEYS,
  type Annotation,
  type AnnotationTool,
  type CapturePreferences,
  type CaptureSession,
  type DetectedQrCode,
  type ExportStyle,
  type MosaicMode,
  type MosaicTiles,
  type NumberSequenceStyle,
  type PixelSampleGrid,
  type QrScanPayload,
  type Rect,
  type ResolvedLanguage,
  type ShapeKind,
  type ToolbarToggleKey,
  type WindowBound,
} from "./types";

export interface CaptureOverlayProps {
  session: () => CaptureSession;
  palette: () => ThemePalette;
  doubleClickCopy: () => boolean;
  initialAction?: "capture" | "fullscreen" | "gif";
  enabledToolbarItems?: () => ToolbarToggleKey[];
  /** Restored capture preferences (cornerRadius, toolSizes, annotColor, mosaicMode, etc.). */
  initialPrefs?: () => CapturePreferences;
  /** Called whenever the user changes a persistent capture preference. */
  onUpdatePrefs?: (patch: Partial<CapturePreferences>) => void;
  /** User's 5 customizable annotation palette colors. */
  customColors?: () => string[];
  lang?: () => ResolvedLanguage;
  strings?: () => Strings;
  onCopy: (rect: Rect, annotations: Annotation[], exportStyle: ExportStyle) => void | Promise<void>;
  onSave: (rect: Rect, annotations: Annotation[], exportStyle: ExportStyle) => void | Promise<void>;
  onPin: (rect: Rect, annotations: Annotation[], exportStyle: ExportStyle) => void | Promise<void>;
  onScrollCapture?: (rect: Rect) => void | Promise<void>;
  onGifRecord?: (rect: Rect) => void | Promise<void>;
  onOcr?: (rect: Rect) => void | Promise<void>;
  onScanQr?: (rect: Rect) => Promise<QrScanPayload> | QrScanPayload;
  onQrCopy?: (payload: string) => void | Promise<void>;
  onPickColor?: (colorText: string) => void | Promise<void>;
  onCancel: () => void;
}

type CaptureMode = "hover" | "dragging" | "selected";
type HandleCode = "tl" | "tm" | "tr" | "ml" | "mr" | "bl" | "bm" | "br";
type CornerCode = "tl" | "tr" | "bl" | "br";

const HANDLES: {
  code: HandleCode;
  fx: number;
  fy: number;
  cursor: "nwse-resize" | "nesw-resize" | "ns-resize" | "ew-resize";
}[] = [
  { code: "tl", fx: 0, fy: 0, cursor: "nwse-resize" },
  { code: "tm", fx: 0.5, fy: 0, cursor: "ns-resize" },
  { code: "tr", fx: 1, fy: 0, cursor: "nesw-resize" },
  { code: "ml", fx: 0, fy: 0.5, cursor: "ew-resize" },
  { code: "mr", fx: 1, fy: 0.5, cursor: "ew-resize" },
  { code: "bl", fx: 0, fy: 1, cursor: "nesw-resize" },
  { code: "bm", fx: 0.5, fy: 1, cursor: "ns-resize" },
  { code: "br", fx: 1, fy: 1, cursor: "nwse-resize" },
];

const CORNERS: {
  code: CornerCode;
  fx: 0 | 1;
  fy: 0 | 1;
  sx: 1 | -1;
  sy: 1 | -1;
  cursor: "nwse-resize" | "nesw-resize";
}[] = [
  { code: "tl", fx: 0, fy: 0, sx: 1, sy: 1, cursor: "nwse-resize" },
  { code: "tr", fx: 1, fy: 0, sx: -1, sy: 1, cursor: "nesw-resize" },
  { code: "bl", fx: 0, fy: 1, sx: 1, sy: -1, cursor: "nesw-resize" },
  { code: "br", fx: 1, fy: 1, sx: -1, sy: -1, cursor: "nwse-resize" },
];

const MIN_SELECTION = 20;
const MAG_RADIUS = 5;
const MAG_CELL_PX = 9;
const CORNER_PROXIMITY_PX = 56;

const ANNOT_TOOLBAR_SLOTS: {
  key: ToolbarToggleKey;
  testID: string;
  toolKind: "shape" | AnnotationTool;
  icon: IconName;
  shortcut: string;
}[] = [
  { key: "shape", testID: "tool-rect", toolKind: "shape", icon: "rect", shortcut: "R" },
  { key: "arrow", testID: "tool-arrow", toolKind: "arrow", icon: "arrow", shortcut: "A" },
  { key: "highlighter", testID: "tool-highlighter", toolKind: "highlighter", icon: "highlighter", shortcut: "H" },
  { key: "spotlight", testID: "tool-spotlight", toolKind: "spotlight", icon: "spotlight", shortcut: "L" },
  { key: "number", testID: "tool-number", toolKind: "number", icon: "number", shortcut: "N" },
  { key: "mosaic", testID: "tool-mosaic", toolKind: "mosaic", icon: "mosaic", shortcut: "M" },
  { key: "text", testID: "tool-text", toolKind: "text", icon: "text", shortcut: "T" },
  { key: "emoji", testID: "tool-emoji", toolKind: "emoji", icon: "emoji", shortcut: "E" },
];

function buildFallbackPixelGrid(px: number, py: number, scaleFactor: number): PixelSampleGrid {
  const gridSize = MAG_RADIUS * 2 + 1;
  const colors: string[] = [];
  for (let row = 0; row < gridSize; row++) {
    for (let col = 0; col < gridSize; col++) {
      if (row === MAG_RADIUS && col === MAG_RADIUS) {
        colors.push("#bd93f9");
      } else if ((row + col) % 2 === 0) {
        colors.push("#282a36");
      } else {
        colors.push("#343746");
      }
    }
  }
  return {
    gridSize,
    pixelX: Math.max(0, Math.round(px * scaleFactor)),
    pixelY: Math.max(0, Math.round(py * scaleFactor)),
    hex: "#BD93F9",
    r: 189,
    g: 147,
    b: 249,
    colors,
  };
}

function hitTestWindow(windows: WindowBound[], x: number, y: number): WindowBound | null {
  for (let i = 0; i < windows.length; i++) {
    const w = windows[i];
    if (x >= w.x && x <= w.x + w.width && y >= w.y && y <= w.y + w.height) {
      return w;
    }
  }
  return null;
}

function clampRect(rect: Rect, maxW: number, maxH: number): Rect {
  const x = Math.max(0, Math.min(maxW - 1, Math.round(rect.x)));
  const y = Math.max(0, Math.min(maxH - 1, Math.round(rect.y)));
  const width = Math.max(1, Math.min(maxW - x, Math.round(rect.width)));
  const height = Math.max(1, Math.min(maxH - y, Math.round(rect.height)));
  return { x, y, width, height };
}

function pointInRect(x: number, y: number, r: Rect): boolean {
  return x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height;
}

const clampNum = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function CaptureOverlay(props: CaptureOverlayProps) {
  const initPrefs = props.initialPrefs ? props.initialPrefs() : defaultCapturePrefs();
  const lang = () => (props.lang ? props.lang() : "zh");
  const t = () => (props.strings ? props.strings() : getStrings(lang()));
  const paletteColors = () =>
    props.customColors && props.customColors().length === 5
      ? props.customColors()
      : ANNOTATION_COLORS;

  const initSession = props.session();
  const startFullscreen = props.initialAction === "fullscreen";
  const mode = signal<CaptureMode>(startFullscreen ? "selected" : "hover");
  const hoveredWin = signal<WindowBound | null>(null);
  const dragRect = signal<Rect | null>(null);
  const selectedRect = signal<Rect | null>(
    startFullscreen
      ? { x: 0, y: 0, width: initSession.screenWidth, height: initSession.screenHeight }
      : null,
  );
  const selectionLabel = signal<string>(startFullscreen ? t().fullScreen : t().freeSelection);
  const busy = signal<boolean>(false);
  // Zero-flicker reveal: keep transparent until frozen desktop PNG finishes decoding its first frame
  const imageReady = signal<boolean>(!props.session().imageUrl.startsWith("file://"));
  if (!imageReady()) {
    setTimeout(() => imageReady.set(true), 180);
  }

  // Annotation & export state (hydrated from persisted CapturePreferences)
  const annotations = signal<Annotation[]>([]);
  const undoStack = signal<Annotation[][]>([]);
  const selectedAnnotId = signal<number | null>(null);
  const activeTool = signal<AnnotationTool | null>(null);
  const shapeKind = signal<ShapeKind>(initPrefs.shapeKind ?? "rect");
  const spotlightShape = signal<ShapeKind>(initPrefs.spotlightShape ?? "rect");
  const numberStyle = signal<NumberSequenceStyle>(initPrefs.numberStyle ?? "numeric");
  const numberMenuOpen = signal<boolean>(false);
  const selectedEmoji = signal<string>(initPrefs.selectedEmoji || "👍");
  const recentEmojis = signal<string[]>(
    initPrefs.recentEmojis && initPrefs.recentEmojis.length > 0
      ? [...initPrefs.recentEmojis]
      : [...defaultCapturePrefs().recentEmojis],
  );
  const emojiPickerOpen = signal<boolean>(false);
  const mosaicMode = signal<MosaicMode>(initPrefs.mosaicMode ?? "mosaic");
  const mosaicRadius = signal<number>(initPrefs.mosaicRadius ?? 0);
  const annotColor = signal<string>(initPrefs.annotColor || paletteColors()[0]);
  const toolSizes = signal<Record<AnnotationTool, number>>({
    ...defaultCapturePrefs().toolSizes,
    ...(initPrefs.toolSizes ?? {}),
  });
  const draft = signal<Annotation | null>(null);
  const textDraft = signal<{ x: number; y: number; value: string } | null>(null);
  const cornerRadius = signal<number>(initPrefs.cornerRadius ?? 0);

  const emitPrefs = (patch: Partial<CapturePreferences>) => {
    props.onUpdatePrefs?.(patch);
  };

  // Offline QR scan overlay state
  const qrCodes = signal<DetectedQrCode[]>([]);
  const overlayNotice = signal<string | null>(null);
  let noticeTimer: ReturnType<typeof setTimeout> | null = null;

  // Live pixel magnifier & color picker state
  const cursorPos = signal<{ x: number; y: number } | null>(null);
  const pixelGrid = signal<PixelSampleGrid | null>(null);
  const colorFormat = signal<"hex" | "rgb">("hex");
  const resizing = signal<boolean>(false);
  const dragAnchor = signal<{ x: number; y: number } | null>(null);
  const activeResizeHandle = signal<HandleCode | null>(null);
  const draggingRadius = signal<CornerCode | null>(null);

  let isPointerDown = false;
  let dragOrigin: { x: number; y: number } | null = null;
  let startedFromSelected = false;
  let annotPointerDown = false;
  let annotating = false;
  let shiftHeld = false;
  let nextAnnotationId = 1;
  let lastClickAt = 0;
  let lastClickPos: { x: number; y: number } | null = null;
  let lastCornerClickAt = 0;
  let lastCornerClickCode: CornerCode | null = null;
  let rootRef: ViewRef | null = null;

  // Selection move / resize / corner-radius / annotation-move gestures
  let moveGesture: {
    startRect: Rect;
    origin: { x: number; y: number };
    base: Annotation[];
    moved: boolean;
  } | null = null;
  let resizeGesture: { handle: HandleCode; startRect: Rect; base: Annotation[] } | null = null;
  let radiusGesture: {
    corner: CornerCode;
    startRadius: number;
    startInward: number;
    moved: boolean;
  } | null = null;
  let annotMoveGesture: {
    annotId: number;
    origin: { x: number; y: number };
    base: Annotation[];
    moved: boolean;
  } | null = null;

  const enabledKeys = computed<ToolbarToggleKey[]>(() =>
    props.enabledToolbarItems ? props.enabledToolbarItems() : ALL_TOOLBAR_KEYS,
  );
  const enabledSet = computed<Set<ToolbarToggleKey>>(() => new Set(enabledKeys()));
  const hasToolbarKey = (k: ToolbarToggleKey) => enabledSet().has(k);

  const hasAnyAnnotButton = computed<boolean>(() =>
    ANNOT_TOOLBAR_SLOTS.some((s) => enabledSet().has(s.key)),
  );
  const hasAnyCaptureButton = computed<boolean>(
    () =>
      enabledSet().has("scroll") ||
      enabledSet().has("gif") ||
      enabledSet().has("ocr") ||
      enabledSet().has("qr"),
  );
  const dockWidth = computed<number>(() => computeDockWidth(enabledKeys()));

  const showNotice = (msg: string) => {
    overlayNotice.set(msg);
    if (noticeTimer) clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => {
      overlayNotice.set(null);
      noticeTimer = null;
    }, 2400);
  };

  const pushUndoSnapshot = () => {
    const snap = annotations();
    undoStack.update((st) => [...st.slice(-39), snap]);
  };

  const currentSizeFor = (tool: AnnotationTool): number => toolSizes()[tool];

  const activeToolSize = computed<number>(() => {
    const t = activeTool();
    return t ? toolSizes()[t] : TOOL_SLIDER_SPEC.rect.defaultValue;
  });

  const setActiveToolSize = (val: number) => {
    const tTool = activeTool();
    if (!tTool) return;
    const nextSizes: Record<AnnotationTool, number> =
      tTool === "rect" || tTool === "circle" || tTool === "triangle"
        ? { ...toolSizes(), rect: val, circle: val, triangle: val }
        : { ...toolSizes(), [tTool]: val };
    toolSizes.set(nextSizes);
    emitPrefs({ toolSizes: nextSizes });
    // Live-update currently selected annotation if it matches the active tool
    const sid = selectedAnnotId();
    if (sid !== null) {
      annotations.update((list) =>
        list.map((a) => {
          if (a.id !== sid) return a;
          if (a.tool === "mosaic") {
            return { ...a, lineWidth: val, tiles: sampleMosaicForRect(a.x1, a.y1, a.x2, a.y2, val) };
          }
          return { ...a, lineWidth: val };
        }),
      );
    }
  };

  const setAnnotColor = (c: string) => {
    annotColor.set(c);
    emitPrefs({ annotColor: c });
    const sid = selectedAnnotId();
    if (sid !== null) {
      annotations.update((list) =>
        list.map((a) => (a.id === sid ? { ...a, color: c } : a)),
      );
    }
  };

  const setMosaicModeVal = (m: MosaicMode) => {
    mosaicMode.set(m);
    emitPrefs({ mosaicMode: m });
    const sid = selectedAnnotId();
    if (sid !== null) {
      annotations.update((list) =>
        list.map((a) => (a.id === sid && a.tool === "mosaic" ? { ...a, mosaicMode: m } : a)),
      );
    }
  };

  const setMosaicRadiusVal = (rad: number) => {
    mosaicRadius.set(rad);
    emitPrefs({ mosaicRadius: rad });
    const sid = selectedAnnotId();
    if (sid !== null) {
      annotations.update((list) =>
        list.map((a) => (a.id === sid && a.tool === "mosaic" ? { ...a, mosaicRadius: rad } : a)),
      );
    }
  };

  const selectEmojiVal = (em: string) => {
    selectedEmoji.set(em);
    const nextRecent = [em, ...recentEmojis().filter((x) => x !== em)].slice(0, 8);
    recentEmojis.set(nextRecent);
    emitPrefs({ selectedEmoji: em, recentEmojis: nextRecent });
    const sid = selectedAnnotId();
    if (sid !== null) {
      annotations.update((list) =>
        list.map((a) => (a.id === sid && a.tool === "emoji" ? { ...a, emoji: em } : a)),
      );
    }
  };

  const selectNumberStyleVal = (st: NumberSequenceStyle) => {
    numberStyle.set(st);
    emitPrefs({ numberStyle: st });
    const sid = selectedAnnotId();
    if (sid !== null) {
      annotations.update((list) =>
        list.map((a) => (a.id === sid && a.tool === "number" ? { ...a, numberStyle: st } : a)),
      );
    }
  };

  const shiftAnnotations = (base: Annotation[], dx: number, dy: number): Annotation[] =>
    dx === 0 && dy === 0 ? base : base.map((a) => translateAnnotation(a, dx, dy));

  const currentExportStyle = (): ExportStyle => ({
    cornerRadius: cornerRadius(),
  });

  const sampleCursorPixels = (px: number, py: number) => {
    cursorPos.set({ x: px, y: py });
    if (mode() === "selected" && !resizing()) return;
    const s = props.session();
    try {
      const raw = ScreenCapture.samplePixelGrid(
        s.imagePath,
        px,
        py,
        s.screenWidth,
        s.screenHeight,
        MAG_RADIUS,
      );
      const parsed = JSON.parse(raw) as PixelSampleGrid & { ok: boolean };
      if (parsed.ok && parsed.gridSize > 0 && parsed.colors.length > 0) {
        pixelGrid.set(parsed);
        return;
      }
    } catch {
      // Fallback for headless tests without a capture PNG on disk
    }
    pixelGrid.set(buildFallbackPixelGrid(px, py, s.scaleFactor));
  };

  const showMagnifier = computed<boolean>(
    () => cursorPos() !== null && pixelGrid() !== null && (mode() !== "selected" || resizing()),
  );

  const formattedColor = computed<string>(() => {
    const g = pixelGrid();
    if (!g) return "";
    return colorFormat() === "hex" ? g.hex : `rgb(${g.r}, ${g.g}, ${g.b})`;
  });

  const magnifierLayout = computed(() => {
    const s = props.session();
    const pos = cursorPos();
    const cardW = 122;
    const cardH = 158;
    const gap = 22;
    if (!pos) return { left: 16, top: 16, width: cardW, height: cardH };

    let preferLeft = false;
    let preferTop = false;
    const anchor = dragAnchor();
    const rh = activeResizeHandle();
    if (mode() === "dragging" && anchor) {
      const dx = pos.x - anchor.x;
      const dy = pos.y - anchor.y;
      preferLeft = dx >= 0;
      preferTop = dy < 0;
    } else if (rh) {
      preferLeft = rh.includes("l");
      preferTop = rh[0] === "t";
    }

    let left = preferLeft ? pos.x - cardW - gap : pos.x + gap;
    if (left < 10) left = pos.x + gap;
    if (left + cardW > s.screenWidth - 10) left = pos.x - cardW - gap;

    let top = preferTop ? pos.y - cardH - gap : pos.y + gap;
    if (top < 10) top = pos.y + gap;
    if (top + cardH > s.screenHeight - 10) top = pos.y - cardH - gap;

    return {
      left: Math.round(clampNum(left, 10, Math.max(10, s.screenWidth - cardW - 10))),
      top: Math.round(clampNum(top, 10, Math.max(10, s.screenHeight - cardH - 10))),
      width: cardW,
      height: cardH,
    };
  });

  const pickCurrentColor = async () => {
    const colorText = formattedColor();
    if (!colorText || busy()) return;
    if (props.onPickColor) {
      busy.set(true);
      try {
        await props.onPickColor(colorText);
      } finally {
        busy.set(false);
      }
      return;
    }
    try {
      await Clipboard.writeText(colorText);
    } catch {
      // Ignore in headless test
    }
  };

  const focusRoot = () => {
    setTimeout(() => {
      try {
        rootRef?.focus();
      } catch {
        // Ignore if window is not focused yet
      }
    }, 30);
  };

  const activeRect = computed<Rect | null>(() => {
    const m = mode();
    if (m === "selected") return selectedRect();
    if (m === "dragging") return dragRect() ?? selectedRect() ?? hoveredWin();
    return hoveredWin();
  });

  const isFreeDragging = computed<boolean>(() => mode() === "dragging" && dragRect() !== null);

  const clearAnnotations = () => {
    annotations.set([]);
    undoStack.set([]);
    selectedAnnotId.set(null);
    activeTool.set(null);
    numberMenuOpen.set(false);
    emojiPickerOpen.set(false);
    draft.set(null);
    textDraft.set(null);
    qrCodes.set([]);
    radiusGesture = null;
    annotMoveGesture = null;
    draggingRadius.set(null);
    annotPointerDown = false;
    annotating = false;
  };

  const resetToHover = () => {
    isPointerDown = false;
    dragOrigin = null;
    dragAnchor.set(null);
    startedFromSelected = false;
    annotPointerDown = false;
    moveGesture = null;
    resizeGesture = null;
    radiusGesture = null;
    annotMoveGesture = null;
    resizing.set(false);
    activeResizeHandle.set(null);
    draggingRadius.set(null);
    dragRect.set(null);
    selectedRect.set(null);
    clearAnnotations();
    mode.set("hover");
  };

  const triggerCopy = async () => {
    commitTextDraft();
    selectedAnnotId.set(null);
    const sel = selectedRect();
    if (!sel || busy()) return;
    const style = currentExportStyle();
    console.log(
      "[Vonono] copy selection:",
      sel.x,
      sel.y,
      sel.width,
      sel.height,
      "annotations:",
      annotations().length,
      "radius:",
      style.cornerRadius,
    );
    busy.set(true);
    try {
      await props.onCopy(sel, annotations(), style);
    } finally {
      busy.set(false);
    }
  };

  const triggerSave = async () => {
    commitTextDraft();
    selectedAnnotId.set(null);
    const sel = selectedRect();
    if (!sel || busy()) return;
    const style = currentExportStyle();
    console.log("[Vonono] save selection:", sel.x, sel.y, sel.width, sel.height, "annotations:", annotations().length);
    busy.set(true);
    try {
      await props.onSave(sel, annotations(), style);
    } finally {
      busy.set(false);
    }
  };

  const triggerPin = async () => {
    commitTextDraft();
    selectedAnnotId.set(null);
    const sel = selectedRect();
    if (!sel || busy()) return;
    const style = currentExportStyle();
    console.log("[Vonono] pin selection:", sel.x, sel.y, sel.width, sel.height, "annotations:", annotations().length);
    busy.set(true);
    try {
      await props.onPin(sel, annotations(), style);
    } finally {
      busy.set(false);
    }
  };

  const triggerScrollCapture = async () => {
    commitTextDraft();
    const sel = selectedRect();
    if (!sel || busy() || !props.onScrollCapture) return;
    busy.set(true);
    try {
      await props.onScrollCapture(sel);
    } finally {
      busy.set(false);
    }
  };

  const triggerGifRecord = async () => {
    commitTextDraft();
    const sel = selectedRect();
    if (!sel || busy() || !props.onGifRecord) return;
    busy.set(true);
    try {
      await props.onGifRecord(sel);
    } finally {
      busy.set(false);
    }
  };

  const triggerOcr = async () => {
    commitTextDraft();
    const sel = selectedRect();
    if (!sel || busy() || !props.onOcr) return;
    busy.set(true);
    try {
      await props.onOcr(sel);
    } finally {
      busy.set(false);
    }
  };

  const copyQrPayload = async (payload: string) => {
    qrCodes.set([]);
    if (props.onQrCopy) {
      await props.onQrCopy(payload);
      return;
    }
    try {
      await Clipboard.writeText(payload);
    } catch {
      // Ignore in headless test
    }
  };

  const triggerScanQr = async () => {
    commitTextDraft();
    const sel = selectedRect();
    if (!sel || busy()) return;
    activeTool.set(null);
    selectedAnnotId.set(null);
    busy.set(true);
    try {
      let res: QrScanPayload;
      if (props.onScanQr) {
        res = await props.onScanQr(sel);
      } else {
        const s = props.session();
        const raw = ScreenCapture.scanQrCropRegion(
          s.imagePath,
          sel.x,
          sel.y,
          sel.width,
          sel.height,
          s.screenWidth,
          s.screenHeight,
        );
        res = JSON.parse(raw) as QrScanPayload;
      }
      if (!res.ok) {
        showNotice(res.error || "二维码扫描失败");
        return;
      }
      if (!res.codes || res.codes.length === 0) {
        qrCodes.set([]);
        showNotice(t().noQrDetected);
        return;
      }
      if (res.codes.length === 1) {
        await copyQrPayload(res.codes[0].payload);
        return;
      }
      // Multiple QR codes: stamp clickable 1, 2, 3... badges on each QR code
      qrCodes.set(res.codes);
      showNotice(
        lang() === "en"
          ? `Found ${res.codes.length} QR codes — click a number to copy`
          : `发现 ${res.codes.length} 个二维码，点击序号即可复制链接`,
      );
    } catch (err) {
      showNotice(`二维码扫描出错: ${String(err)}`);
    } finally {
      busy.set(false);
    }
  };

  // --- Selection resize via 8 handles ---

  const beginResize = (handle: HandleCode) => {
    const sel = selectedRect();
    if (!sel) return;
    commitTextDraft();
    annotating = false;
    annotPointerDown = false;
    draft.set(null);
    qrCodes.set([]);
    resizeGesture = { handle, startRect: sel, base: annotations() };
    activeResizeHandle.set(handle);
    resizing.set(true);
  };

  const updateResize = (px: number, py: number) => {
    const g = resizeGesture;
    if (!g) return;
    sampleCursorPixels(px, py);
    const s = props.session();
    const st = g.startRect;
    let left = st.x;
    let top = st.y;
    let right = st.x + st.width;
    let bottom = st.y + st.height;
    if (g.handle.includes("l")) left = clampNum(px, 0, right - MIN_SELECTION);
    if (g.handle.includes("r")) right = clampNum(px, left + MIN_SELECTION, s.screenWidth);
    if (g.handle[0] === "t") top = clampNum(py, 0, bottom - MIN_SELECTION);
    if (g.handle[0] === "b") bottom = clampNum(py, top + MIN_SELECTION, s.screenHeight);
    const next: Rect = {
      x: Math.round(left),
      y: Math.round(top),
      width: Math.round(right - left),
      height: Math.round(bottom - top),
    };
    selectedRect.set(next);
    annotations.set(shiftAnnotations(g.base, st.x - next.x, st.y - next.y));
  };

  const endResize = () => {
    resizeGesture = null;
    activeResizeHandle.set(null);
    resizing.set(false);
  };

  // --- Direct Figma-style corner radius handles ---

  const cornerHandleInset = (sel: Rect, radius: number): number => {
    const maxR = Math.floor(Math.min(sel.width / 2, sel.height / 2));
    const maxInset = Math.max(18, Math.floor(Math.min(sel.width / 2 - 6, sel.height / 2 - 6)));
    return clampNum(Math.max(18, Math.min(radius, maxR)), 18, maxInset);
  };

  const cornerInwardDistance = (code: CornerCode, sel: Rect, px: number, py: number): number => {
    const c = CORNERS.find((item) => item.code === code) ?? CORNERS[0];
    const vx = sel.x + sel.width * c.fx;
    const vy = sel.y + sel.height * c.fy;
    const dx = (px - vx) * c.sx;
    const dy = (py - vy) * c.sy;
    return (dx + dy) / 2;
  };

  const nearAnyCorner = computed<CornerCode | null>(() => {
    const sel = selectedRect();
    const pos = cursorPos();
    if (!sel || !pos || mode() !== "selected" || resizing() || draft() !== null || textDraft() !== null) {
      return null;
    }
    if (sel.width < 64 || sel.height < 64) return null;
    const inset = cornerHandleInset(sel, cornerRadius());
    let closest: CornerCode | null = null;
    let bestDist = CORNER_PROXIMITY_PX;
    for (const c of CORNERS) {
      const vx = sel.x + sel.width * c.fx;
      const vy = sel.y + sel.height * c.fy;
      const hx = vx + c.sx * inset;
      const hy = vy + c.sy * inset;
      const d = Math.min(Math.hypot(pos.x - vx, pos.y - vy), Math.hypot(pos.x - hx, pos.y - hy));
      if (d <= bestDist) {
        bestDist = d;
        closest = c.code;
      }
    }
    return closest;
  });

  const showCornerHandles = computed<boolean>(
    () =>
      mode() === "selected" &&
      selectedRect() !== null &&
      !resizing() &&
      draft() === null &&
      textDraft() === null &&
      qrCodes().length === 0 &&
      (draggingRadius() !== null || nearAnyCorner() !== null),
  );

  const beginRadiusDrag = (corner: CornerCode, px: number, py: number) => {
    const sel = selectedRect();
    if (!sel) return;
    commitTextDraft();
    annotating = false;
    annotPointerDown = false;
    draft.set(null);
    cursorPos.set({ x: px, y: py });
    radiusGesture = {
      corner,
      startRadius: cornerRadius(),
      startInward: cornerInwardDistance(corner, sel, px, py),
      moved: false,
    };
    draggingRadius.set(corner);
  };

  const updateRadiusDrag = (px: number, py: number, isShift = shiftHeld) => {
    const g = radiusGesture;
    const sel = selectedRect();
    if (!g || !sel) return;
    cursorPos.set({ x: px, y: py });
    const delta = cornerInwardDistance(g.corner, sel, px, py) - g.startInward;
    if (!g.moved && Math.abs(delta) < 2) return;
    g.moved = true;
    const maxR = Math.floor(Math.min(sel.width / 2, sel.height / 2));
    let next = clampNum(Math.round(g.startRadius + delta), 0, maxR);
    if (isShift) {
      next = clampNum(Math.round(next / 4) * 4, 0, maxR);
    } else if (next <= 3) {
      next = 0;
    }
    cornerRadius.set(next);
  };

  const endRadiusDrag = () => {
    const g = radiusGesture;
    radiusGesture = null;
    draggingRadius.set(null);
    if (!g) return;
    if (g.moved) {
      emitPrefs({ cornerRadius: cornerRadius() });
      return;
    }
    const now = Date.now();
    const isDoubleClick = lastCornerClickCode === g.corner && now - lastCornerClickAt <= 380;
    lastCornerClickAt = now;
    lastCornerClickCode = g.corner;
    if (isDoubleClick) {
      const next = cornerRadius() > 0 ? 0 : 14;
      cornerRadius.set(next);
      emitPrefs({ cornerRadius: next });
      lastCornerClickAt = 0;
      lastCornerClickCode = null;
    }
  };

  // --- Undo & Delete Selected Annotation ---

  const undoAnnotation = () => {
    if (draft()) {
      draft.set(null);
      annotating = false;
      return;
    }
    if (textDraft()) {
      textDraft.set(null);
      return;
    }
    const st = undoStack();
    if (st.length > 0) {
      const prev = st[st.length - 1];
      undoStack.set(st.slice(0, -1));
      annotations.set(prev);
      selectedAnnotId.set(null);
      return;
    }
    if (annotations().length > 0) {
      annotations.update((list) => list.slice(0, -1));
      selectedAnnotId.set(null);
    }
  };

  const deleteSelectedAnnotation = () => {
    const sid = selectedAnnotId();
    if (sid === null) return;
    pushUndoSnapshot();
    annotations.update((list) => list.filter((a) => a.id !== sid));
    selectedAnnotId.set(null);
  };

  const nextSequenceNumber = (): number => {
    let max = 0;
    for (const a of annotations()) {
      if (a.tool === "number" && (a.n ?? 0) > max) max = a.n ?? 0;
    }
    return max + 1;
  };

  // --- Annotation sampling, drawing, selection & movement ---

  const sampleMosaicForRect = (
    x1: number,
    y1: number,
    x2: number,
    y2: number,
    lineWidth: number,
  ): MosaicTiles => {
    const s = props.session();
    const sel = selectedRect();
    const rx = Math.min(x1, x2);
    const ry = Math.min(y1, y2);
    const rw = Math.max(1, Math.abs(x2 - x1));
    const rh = Math.max(1, Math.abs(y2 - y1));
    const block = mosaicBlockForWidth(lineWidth);
    if (sel) {
      try {
        const raw = ScreenCapture.sampleMosaicTiles(
          s.imagePath,
          sel.x + rx,
          sel.y + ry,
          rw,
          rh,
          s.screenWidth,
          s.screenHeight,
          block,
        );
        const parsed = JSON.parse(raw) as {
          ok: boolean;
          cols: number;
          rows: number;
          block: number;
          colors: string[];
        };
        if (parsed.ok && parsed.cols > 0 && parsed.rows > 0 && parsed.colors.length > 0) {
          return {
            cols: parsed.cols,
            rows: parsed.rows,
            block: parsed.block,
            colors: parsed.colors,
          };
        }
      } catch {
        // Fallback when running in headless test fixture
      }
    }
    return buildFallbackMosaicTiles(rw, rh, block);
  };

  const updateAnnotMove = (px: number, py: number) => {
    const g = annotMoveGesture;
    const sel = selectedRect();
    if (!g || !sel) return;
    const dx = px - g.origin.x;
    const dy = py - g.origin.y;
    if (!g.moved && Math.hypot(dx, dy) < 3) return;
    if (!g.moved) {
      pushUndoSnapshot();
      g.moved = true;
    }
    annotations.set(
      g.base.map((a) => (a.id === g.annotId ? translateAnnotation(a, dx, dy) : a)),
    );
  };

  const endAnnotMove = () => {
    const g = annotMoveGesture;
    annotMoveGesture = null;
    isPointerDown = false;
    annotPointerDown = false;
    if (!g || !g.moved) return;
    // Re-sample mosaic pixels at its new position after moving
    annotations.update((list) =>
      list.map((a) =>
        a.id === g.annotId && a.tool === "mosaic"
          ? { ...a, tiles: sampleMosaicForRect(a.x1, a.y1, a.x2, a.y2, a.lineWidth) }
          : a,
      ),
    );
  };

  const beginAnnotation = (px: number, py: number) => {
    if (numberMenuOpen() || emojiPickerOpen()) {
      numberMenuOpen.set(false);
      emojiPickerOpen.set(false);
      annotPointerDown = false;
      return;
    }
    const existingText = textDraft();
    if (existingText !== null) {
      if (existingText.value.trim().length > 0) {
        commitTextDraft();
        annotPointerDown = false;
        return;
      }
      textDraft.set(null);
    }

    const sel = selectedRect();
    const tool = activeTool();
    if (!sel || !tool) return;
    if (!pointInRect(px, py, sel)) return;
    const x = clampNum(px - sel.x, 0, sel.width);
    const y = clampNum(py - sel.y, 0, sel.height);

    // Hit-test existing annotations:
    // - Clicking an already-selected annotation starts moving it in any tool mode
    // - In click-to-stamp modes (number / emoji / text), clicking ANY existing annotation
    //   selects & lets you move/delete it instead of stamping on top!
    const hitId = hitTestAnnotation(annotations(), x, y);
    if (
      hitId !== null &&
      (hitId === selectedAnnotId() || tool === "number" || tool === "emoji" || tool === "text")
    ) {
      selectedAnnotId.set(hitId);
      annotMoveGesture = {
        annotId: hitId,
        origin: { x: px, y: py },
        base: annotations(),
        moved: false,
      };
      annotPointerDown = true;
      return;
    }

    selectedAnnotId.set(null);
    annotPointerDown = true;
    if (tool === "number" || tool === "text" || tool === "emoji") return;
    annotating = true;
    draft.set({
      id: nextAnnotationId,
      tool,
      color: annotColor(),
      lineWidth: currentSizeFor(tool),
      x1: x,
      y1: y,
      x2: x,
      y2: y,
      points: tool === "highlighter" ? [{ x, y }] : undefined,
      mosaicMode: tool === "mosaic" ? mosaicMode() : undefined,
      mosaicRadius: tool === "mosaic" ? mosaicRadius() : undefined,
      spotlightShape: tool === "spotlight" ? spotlightShape() : undefined,
    });
  };

  const updateAnnotation = (px: number, py: number, isShift = shiftHeld) => {
    const sel = selectedRect();
    const d = draft();
    if (!annotating || !sel || !d) return;
    const x = clampNum(px - sel.x, 0, sel.width);
    const y = clampNum(py - sel.y, 0, sel.height);
    if (d.tool === "highlighter") {
      if (isShift) {
        const dx = Math.abs(x - d.x1);
        const dy = Math.abs(y - d.y1);
        const tx = dx >= dy ? x : d.x1;
        const ty = dx >= dy ? d.y1 : y;
        draft.set({
          ...d,
          x2: tx,
          y2: ty,
          points: [
            { x: d.x1, y: d.y1 },
            { x: tx, y: ty },
          ],
        });
        return;
      }
      const prev = d.points ?? [{ x: d.x1, y: d.y1 }];
      const last = prev[prev.length - 1];
      const nextPoints =
        !last || Math.hypot(x - last.x, y - last.y) >= 2 ? [...prev, { x, y }] : prev;
      draft.set({ ...d, x2: x, y2: y, points: nextPoints });
      return;
    }
    const tiles =
      d.tool === "mosaic" && Math.abs(x - d.x1) >= 2 && Math.abs(y - d.y1) >= 2
        ? sampleMosaicForRect(d.x1, d.y1, x, y, d.lineWidth)
        : d.tiles;
    draft.set({ ...d, x2: x, y2: y, tiles });
  };

  const commitAnnotation = (px: number, py: number) => {
    if (annotMoveGesture) {
      endAnnotMove();
      return;
    }
    if (!annotPointerDown && !annotating) return;
    const wasDraggingAnnot = annotating;
    annotPointerDown = false;
    annotating = false;

    const sel = selectedRect();
    const tool = activeTool();
    if (!sel || !tool) return;

    if (wasDraggingAnnot) {
      const d = draft();
      draft.set(null);
      if (d) {
        const isLineTool = d.tool === "arrow" || d.tool === "highlighter";
        const validDrag = isLineTool
          ? Math.hypot(d.x2 - d.x1, d.y2 - d.y1) >= 4 || (d.points?.length ?? 0) >= 3
          : Math.abs(d.x2 - d.x1) >= 4 && Math.abs(d.y2 - d.y1) >= 4;
        if (validDrag) {
          const finalAnnot: Annotation =
            d.tool === "mosaic" && !d.tiles
              ? { ...d, tiles: sampleMosaicForRect(d.x1, d.y1, d.x2, d.y2, d.lineWidth) }
              : d;
          pushUndoSnapshot();
          nextAnnotationId += 1;
          annotations.update((list) => [...list, finalAnnot]);
          selectedAnnotId.set(finalAnnot.id);
        } else if (pointInRect(px, py, sel)) {
          // Click without drag on an existing annotation selects it for move/delete
          const rx = clampNum(px - sel.x, 0, sel.width);
          const ry = clampNum(py - sel.y, 0, sel.height);
          const hitId = hitTestAnnotation(annotations(), rx, ry);
          selectedAnnotId.set(hitId);
        }
      }
      return;
    }

    if (!pointInRect(px, py, sel)) return;
    const x = clampNum(px - sel.x, 0, sel.width);
    const y = clampNum(py - sel.y, 0, sel.height);

    if (tool === "number") {
      const a: Annotation = {
        id: nextAnnotationId,
        tool: "number",
        color: annotColor(),
        lineWidth: currentSizeFor("number"),
        x1: x,
        y1: y,
        x2: x,
        y2: y,
        n: nextSequenceNumber(),
        numberStyle: numberStyle(),
      };
      pushUndoSnapshot();
      nextAnnotationId += 1;
      annotations.update((list) => [...list, a]);
      selectedAnnotId.set(a.id);
      return;
    }

    if (tool === "emoji") {
      const a: Annotation = {
        id: nextAnnotationId,
        tool: "emoji",
        color: annotColor(),
        lineWidth: currentSizeFor("emoji"),
        x1: x,
        y1: y,
        x2: x,
        y2: y,
        emoji: selectedEmoji(),
      };
      pushUndoSnapshot();
      nextAnnotationId += 1;
      annotations.update((list) => [...list, a]);
      selectedAnnotId.set(a.id);
      return;
    }

    if (tool === "text") {
      textDraft.set({ x, y, value: "" });
    }
  };

  const commitTextDraft = () => {
    const td = textDraft();
    if (!td) return;
    textDraft.set(null);
    focusRoot();
    if (td.value.trim().length === 0) return;
    const a: Annotation = {
      id: nextAnnotationId,
      tool: "text",
      color: annotColor(),
      lineWidth: currentSizeFor("text"),
      x1: td.x,
      y1: td.y,
      x2: td.x,
      y2: td.y,
      text: td.value.trim(),
    };
    pushUndoSnapshot();
    nextAnnotationId += 1;
    annotations.update((list) => [...list, a]);
    selectedAnnotId.set(a.id);
  };

  const toggleTool = (tool: AnnotationTool) => {
    commitTextDraft();
    numberMenuOpen.set(false);
    emojiPickerOpen.set(false);
    draft.set(null);
    qrCodes.set([]);
    annotPointerDown = false;
    annotating = false;
    selectedAnnotId.set(null);
    activeTool.set(activeTool() === tool ? null : tool);
  };

  const toggleShapeTool = () => {
    const cur = activeTool();
    if (cur === "rect" || cur === "circle" || cur === "triangle") {
      toggleTool(cur);
    } else {
      toggleTool(shapeKind());
    }
  };

  const selectShapeKind = (kind: ShapeKind) => {
    shapeKind.set(kind);
    emitPrefs({ shapeKind: kind });
    selectedAnnotId.set(null);
    activeTool.set(kind);
  };

  const selectSpotlightShape = (kind: ShapeKind) => {
    spotlightShape.set(kind);
    emitPrefs({ spotlightShape: kind });
    selectedAnnotId.set(null);
  };

  // --- Selection gestures (pointer mode also selects & moves any existing annotation!) ---

  const beginPointerDrag = (px: number, py: number) => {
    qrCodes.set([]);
    if (mode() === "selected" && !activeTool()) {
      const sel = selectedRect();
      if (sel && pointInRect(px, py, sel)) {
        const rx = clampNum(px - sel.x, 0, sel.width);
        const ry = clampNum(py - sel.y, 0, sel.height);
        const hitId = hitTestAnnotation(annotations(), rx, ry);
        if (hitId !== null) {
          selectedAnnotId.set(hitId);
          annotMoveGesture = {
            annotId: hitId,
            origin: { x: px, y: py },
            base: annotations(),
            moved: false,
          };
          isPointerDown = true;
          return;
        }
        selectedAnnotId.set(null);
        moveGesture = { startRect: sel, origin: { x: px, y: py }, base: annotations(), moved: false };
        isPointerDown = true;
        return;
      }
    }
    selectedAnnotId.set(null);
    startedFromSelected = mode() === "selected";
    isPointerDown = true;
    dragOrigin = { x: px, y: py };
    dragAnchor.set({ x: px, y: py });
    dragRect.set(null);
    if (!startedFromSelected) {
      mode.set("dragging");
    }
    console.log("[Vonono] pointer down at", Math.round(px), Math.round(py));
  };

  const updatePointerDrag = (px: number, py: number) => {
    if (annotMoveGesture) {
      updateAnnotMove(px, py);
      return;
    }
    const s = props.session();
    if (moveGesture) {
      const g = moveGesture;
      const dx = px - g.origin.x;
      const dy = py - g.origin.y;
      if (!g.moved && Math.hypot(dx, dy) < 3) return;
      g.moved = true;
      const st = g.startRect;
      const next: Rect = {
        x: Math.round(clampNum(st.x + dx, 0, s.screenWidth - st.width)),
        y: Math.round(clampNum(st.y + dy, 0, s.screenHeight - st.height)),
        width: st.width,
        height: st.height,
      };
      selectedRect.set(next);
      annotations.set(shiftAnnotations(g.base, st.x - next.x, st.y - next.y));
      return;
    }
    if (!isPointerDown || !dragOrigin) return;
    const dx = px - dragOrigin.x;
    const dy = py - dragOrigin.y;
    if (Math.hypot(dx, dy) >= 5) {
      if (mode() !== "dragging") {
        selectedRect.set(null);
        clearAnnotations();
        mode.set("dragging");
      }
      const nextRect = clampRect(
        {
          x: Math.min(dragOrigin.x, px),
          y: Math.min(dragOrigin.y, py),
          width: Math.max(2, Math.abs(dx)),
          height: Math.max(2, Math.abs(dy)),
        },
        s.screenWidth,
        s.screenHeight,
      );
      dragRect.set(nextRect);
    }
  };

  const commitPointerDrag = (px: number, py: number) => {
    if (annotMoveGesture) {
      endAnnotMove();
      return;
    }
    if (moveGesture) {
      const moved = moveGesture.moved;
      moveGesture = null;
      isPointerDown = false;
      if (moved) {
        lastClickAt = 0;
        lastClickPos = null;
        return;
      }
      const sel = selectedRect();
      if (sel && pointInRect(px, py, sel)) {
        const now = Date.now();
        const isDoubleClick =
          lastClickPos !== null &&
          now - lastClickAt <= 380 &&
          Math.hypot(px - lastClickPos.x, py - lastClickPos.y) <= 10;
        lastClickAt = now;
        lastClickPos = { x: px, y: py };
        if (isDoubleClick && props.doubleClickCopy()) {
          void triggerCopy();
        }
      }
      return;
    }
    if (!isPointerDown && mode() !== "dragging") return;
    const s = props.session();
    const dr = dragRect();
    const hw = hoveredWin();
    const wasSelected = startedFromSelected;
    const existingSel = selectedRect();

    isPointerDown = false;
    dragOrigin = null;
    dragAnchor.set(null);
    startedFromSelected = false;

    if (dr && dr.width >= 6 && dr.height >= 6) {
      const finalRect = clampRect(dr, s.screenWidth, s.screenHeight);
      dragRect.set(null);
      if (props.initialAction === "gif" && props.onGifRecord) {
        void props.onGifRecord(finalRect);
        return;
      }
      selectedRect.set(finalRect);
      selectionLabel.set(t().freeSelection);
      clearAnnotations();
      mode.set("selected");
      lastClickAt = 0;
      lastClickPos = null;
      console.log(
        "[Vonono] free selection confirmed:",
        finalRect.x,
        finalRect.y,
        finalRect.width,
        finalRect.height,
      );
      return;
    }

    if (wasSelected && existingSel) {
      if (pointInRect(px, py, existingSel)) {
        const now = Date.now();
        const isDoubleClick =
          lastClickPos !== null &&
          now - lastClickAt <= 380 &&
          Math.hypot(px - lastClickPos.x, py - lastClickPos.y) <= 10;
        lastClickAt = now;
        lastClickPos = { x: px, y: py };
        if (isDoubleClick && props.doubleClickCopy()) {
          void triggerCopy();
        }
        return;
      }
      const outsideWin = hitTestWindow(s.windows, px, py);
      if (outsideWin) {
        const finalRect = clampRect(outsideWin, s.screenWidth, s.screenHeight);
        dragRect.set(null);
        selectedRect.set(finalRect);
        selectionLabel.set(outsideWin.owner || outsideWin.title || t().windowSnap);
        clearAnnotations();
        mode.set("selected");
        return;
      }
      resetToHover();
      return;
    }

    const targetWin = hitTestWindow(s.windows, px, py) ?? hw ?? fullscreenWindowOf(s);
    if (targetWin) {
      const finalRect = clampRect(targetWin, s.screenWidth, s.screenHeight);
      dragRect.set(null);
      if (props.initialAction === "gif" && props.onGifRecord) {
        void props.onGifRecord(finalRect);
        return;
      }
      selectedRect.set(finalRect);
      selectionLabel.set(targetWin.owner || targetWin.title || t().windowSnap);
      clearAnnotations();
      mode.set("selected");
      lastClickAt = Date.now();
      lastClickPos = { x: px, y: py };
      console.log(
        "[Vonono] window selection confirmed:",
        targetWin.owner,
        finalRect.x,
        finalRect.y,
        finalRect.width,
        finalRect.height,
      );
      return;
    }

    resetToHover();
  };

  const fullscreenWindowOf = (s: CaptureSession): WindowBound => ({
    id: -1,
    owner: t().fullScreen,
    title: t().fullScreen,
    x: 0,
    y: 0,
    width: s.screenWidth,
    height: s.screenHeight,
  });

  const selectFullScreen = () => {
    const s = props.session();
    const fullRect: Rect = { x: 0, y: 0, width: s.screenWidth, height: s.screenHeight };
    dragRect.set(null);
    if (props.initialAction === "gif" && props.onGifRecord) {
      void props.onGifRecord(fullRect);
      return;
    }
    selectedRect.set(fullRect);
    selectionLabel.set(t().fullScreen);
    clearAnnotations();
    mode.set("selected");
    lastClickAt = 0;
    lastClickPos = null;
    console.log("[Vonono] fullscreen selection confirmed:", fullRect.width, fullRect.height);
  };

  // Pointer & mouse event handlers
  const handleTouchStart = (e: GestureResponderEvent) => {
    sampleCursorPixels(e.pageX, e.pageY);
    if (resizeGesture || radiusGesture) return;
    if (mode() === "selected" && activeTool()) {
      beginAnnotation(e.pageX, e.pageY);
      return;
    }
    beginPointerDrag(e.pageX, e.pageY);
  };

  const handleTouchMove = (e: GestureResponderEvent) => {
    sampleCursorPixels(e.pageX, e.pageY);
    if (radiusGesture) {
      updateRadiusDrag(e.pageX, e.pageY, shiftHeld);
      return;
    }
    if (resizeGesture) {
      updateResize(e.pageX, e.pageY);
      return;
    }
    if (annotMoveGesture) {
      updateAnnotMove(e.pageX, e.pageY);
      return;
    }
    if (annotating) {
      updateAnnotation(e.pageX, e.pageY, shiftHeld);
      return;
    }
    updatePointerDrag(e.pageX, e.pageY);
  };

  const handleTouchEnd = (e: GestureResponderEvent) => {
    if (radiusGesture) {
      endRadiusDrag();
      return;
    }
    if (resizeGesture) {
      endResize();
      return;
    }
    if (annotMoveGesture) {
      endAnnotMove();
      return;
    }
    if (mode() === "selected" && activeTool()) {
      commitAnnotation(e.pageX, e.pageY);
      return;
    }
    commitPointerDrag(e.pageX, e.pageY);
  };

  const handleTouchCancel = (e: GestureResponderEvent) => {
    handleTouchEnd(e);
  };

  const handleMouseMove = (e: MouseEvent) => {
    const px = e.pagePosition.x;
    const py = e.pagePosition.y;
    shiftHeld = e.modifiers.shift;
    sampleCursorPixels(px, py);

    if (radiusGesture) {
      if (e.pressedButton === "left") {
        updateRadiusDrag(px, py, e.modifiers.shift);
      }
      return;
    }
    if (resizeGesture) {
      if (e.pressedButton === "left") {
        updateResize(px, py);
      }
      return;
    }
    if (annotMoveGesture) {
      if (e.pressedButton === "left") {
        updateAnnotMove(px, py);
      }
      return;
    }

    const s = props.session();

    if (annotating) {
      updateAnnotation(px, py, e.modifiers.shift);
      return;
    }

    if (isPointerDown || e.pressedButton === "left") {
      if (mode() === "selected" && activeTool()) {
        if (!annotPointerDown && !annotating) {
          beginAnnotation(px, py);
        }
        updateAnnotation(px, py, e.modifiers.shift);
        return;
      }
      if (!isPointerDown) {
        beginPointerDrag(px, py);
      }
      updatePointerDrag(px, py);
      return;
    }

    if (mode() === "hover") {
      hoveredWin.set(hitTestWindow(s.windows, px, py) ?? fullscreenWindowOf(s));
    }
  };

  const handleMouseUp = (e: MouseEvent) => {
    if (e.button === "right") return;
    if (radiusGesture) {
      endRadiusDrag();
      return;
    }
    if (resizeGesture) {
      endResize();
      return;
    }
    if (annotMoveGesture) {
      endAnnotMove();
      return;
    }
    if (annotating || (mode() === "selected" && activeTool())) {
      commitAnnotation(e.pagePosition.x, e.pagePosition.y);
      return;
    }
    if (isPointerDown || mode() === "dragging") {
      commitPointerDrag(e.pagePosition.x, e.pagePosition.y);
    }
  };

  const handlePress = (e: PressEvent) => {
    if (activeTool()) return;
    const px = e.pagePosition.x;
    const py = e.pagePosition.y;
    const sel = selectedRect();
    if (mode() === "selected" && sel) {
      if (props.doubleClickCopy() && e.clickCount >= 2 && pointInRect(px, py, sel)) {
        const rx = clampNum(px - sel.x, 0, sel.width);
        const ry = clampNum(py - sel.y, 0, sel.height);
        if (hitTestAnnotation(annotations(), rx, ry) === null) {
          void triggerCopy();
        }
      }
      return;
    }
    if (mode() === "hover") {
      const s = props.session();
      const targetWin = hitTestWindow(s.windows, px, py) ?? hoveredWin() ?? fullscreenWindowOf(s);
      if (targetWin) {
        const finalRect = clampRect(targetWin, s.screenWidth, s.screenHeight);
        if (props.initialAction === "gif" && props.onGifRecord) {
          void props.onGifRecord(finalRect);
          return;
        }
        selectedRect.set(finalRect);
        selectionLabel.set(targetWin.owner || targetWin.title || t().windowSnap);
        clearAnnotations();
        mode.set("selected");
      }
    }
  };

  // Window-scoped keyboard shortcuts (single Esc exits immediately!)
  keymap.bind("escape", () => props.onCancel(), { when: "always" });

  keymap.bind(
    {
      "mod+z": () => {
        if (!textDraft()) undoAnnotation();
      },
      backspace: () => {
        if (!textDraft() && selectedAnnotId() !== null) deleteSelectedAnnotation();
      },
      delete: () => {
        if (!textDraft() && selectedAnnotId() !== null) deleteSelectedAnnotation();
      },
      tab: () => {
        if (showMagnifier()) {
          colorFormat.set(colorFormat() === "hex" ? "rgb" : "hex");
        }
      },
      c: () => {
        if (showMagnifier()) {
          void pickCurrentColor();
        }
      },
      enter: () => {
        if (mode() === "selected" && !textDraft()) void triggerCopy();
      },
      f: () => {
        if (!textDraft()) selectFullScreen();
      },
      "mod+a": () => {
        if (!textDraft()) selectFullScreen();
      },
      s: () => {
        if (mode() === "selected" && !textDraft() && hasToolbarKey("save")) void triggerSave();
      },
      p: () => {
        if (mode() === "selected" && !textDraft() && hasToolbarKey("pin")) void triggerPin();
      },
      r: () => {
        if (mode() === "selected" && !textDraft() && hasToolbarKey("shape")) toggleShapeTool();
      },
      a: () => {
        if (mode() === "selected" && !textDraft() && hasToolbarKey("arrow")) toggleTool("arrow");
      },
      h: () => {
        if (mode() === "selected" && !textDraft() && hasToolbarKey("highlighter"))
          toggleTool("highlighter");
      },
      l: () => {
        if (mode() === "selected" && !textDraft() && hasToolbarKey("spotlight"))
          toggleTool("spotlight");
      },
      n: () => {
        if (mode() === "selected" && !textDraft() && hasToolbarKey("number")) toggleTool("number");
      },
      m: () => {
        if (mode() === "selected" && !textDraft() && hasToolbarKey("mosaic")) toggleTool("mosaic");
      },
      t: () => {
        if (mode() === "selected" && !textDraft() && hasToolbarKey("text")) toggleTool("text");
      },
      e: () => {
        if (mode() === "selected" && !textDraft() && hasToolbarKey("emoji")) toggleTool("emoji");
      },
      g: () => {
        if (mode() === "selected" && !textDraft() && hasToolbarKey("scroll"))
          void triggerScrollCapture();
      },
      v: () => {
        if (mode() === "selected" && !textDraft() && hasToolbarKey("gif")) void triggerGifRecord();
      },
      o: () => {
        if (mode() === "selected" && !textDraft() && hasToolbarKey("ocr")) void triggerOcr();
      },
      q: () => {
        if (mode() === "selected" && !textDraft() && hasToolbarKey("qr")) void triggerScanQr();
      },
    },
    { when: "notEditing", overFocused: "pointer" },
  );

  const handleKeyDown = (e: KeyEvent) => {
    shiftHeld = e.modifiers.shift;
    // Number keys 1..9 quickly select a detected QR code when multiple QR codes are shown
    const codes = qrCodes();
    if (codes.length > 1 && !textDraft()) {
      const idx = Number.parseInt(e.key, 10);
      if (idx >= 1 && idx <= codes.length) {
        void copyQrPayload(codes[idx - 1].payload);
      }
    }
  };

  const handleKeyUp = (e: KeyEvent) => {
    shiftHeld = e.modifiers.shift;
  };

  const dockLayout = computed(() => {
    const s = props.session();
    const sel = selectedRect();
    if (!sel) return { top: 0, left: 0, width: 0, height: 44 };
    const dw = Math.max(dockWidth(), activeTool() ? 380 : dockWidth());
    const dockHeight = activeTool() ? 84 : 44;
    const margin = 12;

    let top = sel.y + sel.height + 10;
    if (top + dockHeight > s.screenHeight - margin) {
      const above = sel.y - dockHeight - 10;
      if (above >= margin) {
        top = above;
      } else {
        top = Math.max(margin, sel.y + sel.height - dockHeight - 14);
      }
    }

    let left = sel.x + sel.width - dw;
    if (left < margin) {
      left = Math.max(margin, sel.x);
    }
    if (left + dw > s.screenWidth - margin) {
      left = Math.max(margin, s.screenWidth - dw - margin);
    }
    return { top, left, width: dw, height: dockHeight };
  });

  const numberMenuLayout = computed(() => {
    const s = props.session();
    const dl = dockLayout();
    const menuW = 98;
    const menuH = NUMBER_MENU_HEIGHT;
    const margin = 8;
    const subBarTop = dl.top + 50;
    const belowTop = subBarTop + 34 + 4;
    const top =
      belowTop + menuH <= s.screenHeight - margin
        ? belowTop
        : Math.max(margin, subBarTop - 4 - menuH);
    const subBarLeft = dl.left + dl.width - NUMBER_SUBBAR_WIDTH;
    const left = clampNum(
      Math.round(subBarLeft + 9),
      margin,
      Math.max(margin, s.screenWidth - menuW - margin),
    );
    return { top, left };
  });

  const emojiPickerLayout = computed(() => {
    const s = props.session();
    const dl = dockLayout();
    const menuW = EMOJI_PICKER_WIDTH;
    const menuH = EMOJI_PICKER_HEIGHT;
    const margin = 8;
    const subBarTop = dl.top + 50;
    const belowTop = subBarTop + 34 + 6;
    const top =
      belowTop + menuH <= s.screenHeight - margin
        ? belowTop
        : Math.max(margin, subBarTop - 6 - menuH);
    const left = clampNum(
      Math.round(dl.left + dl.width - menuW),
      margin,
      Math.max(margin, s.screenWidth - menuW - margin),
    );
    return { top, left };
  });

  const sizePillLayout = computed(() => {
    const s = props.session();
    const r = activeRect();
    if (!r) return { top: 12, left: 12, label: "" };
    const top = r.y >= 36 ? r.y - 30 : r.y + 10;
    const left = Math.max(10, Math.min(s.screenWidth - 260, r.x));
    let prefix = t().freeSelection;
    if (mode() === "selected") {
      prefix = selectionLabel();
    } else if (isFreeDragging()) {
      prefix = t().freeSelection;
    } else if (hoveredWin()) {
      prefix = hoveredWin()?.owner || hoveredWin()?.title || t().windowSnap;
    }
    const radiusSuffix =
      mode() === "selected" && cornerRadius() > 0 ? ` · ${t().cornerRadiusShort} ${cornerRadius()}` : "";
    return { top, left, label: `${prefix} · ${r.width} × ${r.height}${radiusSuffix}` };
  });

  return (
    <View
      ref={(node) => {
        rootRef = node;
        focusRoot();
      }}
      focusable={true}
      captureKeys={
        textDraft()
          ? ["escape"]
          : [
              "escape",
              "enter",
              "tab",
              "backspace",
              "delete",
              "c",
              "s",
              "z",
              "r",
              "a",
              "h",
              "l",
              "n",
              "m",
              "t",
              "e",
              "p",
              "g",
              "v",
              "o",
              "q",
              "1",
              "2",
              "3",
              "4",
              "5",
              "6",
              "7",
              "8",
              "9",
            ]
      }
      onKeyDown={handleKeyDown}
      onKeyUp={handleKeyUp}
      style={{
        position: "relative",
        width: props.session().screenWidth,
        height: props.session().screenHeight,
        overflow: "hidden",
        backgroundColor: "transparent",
        opacity: imageReady() ? 1 : 0,
      }}
    >
      {/* Layer 1: Frozen desktop image */}
      <Image
        src={props.session().imageUrl}
        fadeDuration={0}
        onLoad={() => imageReady.set(true)}
        onLoadEnd={() => imageReady.set(true)}
        onError={(e) => {
          imageReady.set(true);
          console.error("[TRI] Capture image failed to load:", e.message, e.code);
        }}
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: props.session().screenWidth,
          height: props.session().screenHeight,
          objectFit: "fill",
          pointerEvents: "none",
        }}
      />

      {/* Layer 2: Dim mask + transparent selection frame + size pill */}
      <If when={!activeRect()}>
        <View
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: props.session().screenWidth,
            height: props.session().screenHeight,
            backgroundColor: "rgba(9, 11, 16, 0.42)",
            pointerEvents: "none",
          }}
        />
      </If>

      <If when={activeRect()}>
        {(r) => {
          const sw = () => props.session().screenWidth;
          const sh = () => props.session().screenHeight;
          const pal = () => props.palette();
          const isHoverOnly = () =>
            mode() === "hover" || (mode() === "dragging" && !isFreeDragging());

          return (
            <View
              style={{
                position: "absolute",
                top: 0,
                left: 0,
                width: sw(),
                height: sh(),
                pointerEvents: "none",
              }}
            >
              <View
                style={{
                  position: "absolute",
                  top: 0,
                  left: 0,
                  width: sw(),
                  height: Math.max(0, r().y),
                  backgroundColor: "rgba(9, 11, 16, 0.44)",
                }}
              />
              <View
                style={{
                  position: "absolute",
                  top: r().y + r().height,
                  left: 0,
                  width: sw(),
                  height: Math.max(0, sh() - (r().y + r().height)),
                  backgroundColor: "rgba(9, 11, 16, 0.44)",
                }}
              />
              <View
                style={{
                  position: "absolute",
                  top: r().y,
                  left: 0,
                  width: Math.max(0, r().x),
                  height: r().height,
                  backgroundColor: "rgba(9, 11, 16, 0.44)",
                }}
              />
              <View
                style={{
                  position: "absolute",
                  top: r().y,
                  left: r().x + r().width,
                  width: Math.max(0, sw() - (r().x + r().width)),
                  height: r().height,
                  backgroundColor: "rgba(9, 11, 16, 0.44)",
                }}
              />

              {/* Fill the 4 outer corner spandrels so rounded selections dim seamlessly outside the curve */}
              <If when={mode() === "selected" && cornerRadius() > 0}>
                <Canvas
                  testID="rounded-corner-mask"
                  draw={(cx) => {
                    const rect = r();
                    const w = rect.width;
                    const h = rect.height;
                    const rad = Math.max(0, Math.min(cornerRadius(), w / 2, h / 2));
                    if (rad <= 0) return;
                    cx.fillStyle = "rgba(9, 11, 16, 0.44)";
                    cx.beginPath();
                    // Top-left spandrel
                    cx.moveTo(0, 0);
                    cx.lineTo(rad, 0);
                    cx.arc(rad, rad, rad, -Math.PI / 2, Math.PI, true);
                    cx.closePath();
                    // Top-right spandrel
                    cx.moveTo(w, 0);
                    cx.lineTo(w, rad);
                    cx.arc(w - rad, rad, rad, 0, -Math.PI / 2, true);
                    cx.closePath();
                    // Bottom-right spandrel
                    cx.moveTo(w, h);
                    cx.lineTo(w - rad, h);
                    cx.arc(w - rad, h - rad, rad, Math.PI / 2, 0, true);
                    cx.closePath();
                    // Bottom-left spandrel
                    cx.moveTo(0, h);
                    cx.lineTo(0, h - rad);
                    cx.arc(rad, h - rad, rad, Math.PI, Math.PI / 2, true);
                    cx.closePath();
                    cx.fill();
                  }}
                  style={{
                    position: "absolute",
                    top: r().y,
                    left: r().x,
                    width: r().width,
                    height: r().height,
                    pointerEvents: "none",
                  }}
                />
              </If>

              <View
                style={{
                  position: "absolute",
                  top: r().y,
                  left: r().x,
                  width: r().width,
                  height: r().height,
                  borderRadius: mode() === "selected" ? cornerRadius() : 0,
                  borderWidth: isHoverOnly() ? 2 : 1.5,
                  borderStyle: isHoverOnly() ? "dashed" : "solid",
                  borderColor: pal().selBorder,
                  backgroundColor: "transparent",
                }}
              />

              <View
                style={{
                  position: "absolute",
                  top: sizePillLayout().top,
                  left: sizePillLayout().left,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 5,
                  paddingHorizontal: 8,
                  paddingVertical: 3.5,
                  borderRadius: 7,
                  backgroundColor: pal().surfaceDock,
                  borderWidth: 1,
                  borderColor: pal().borderStrong,
                  boxShadow: "0 4px 14px rgba(0, 0, 0, 0.28)",
                }}
              >
                <Text
                  style={{
                    fontFamily: FONT_MONO,
                    fontSize: 10.5,
                    fontWeight: "700",
                    color: pal().success,
                  }}
                >
                  ⌜
                </Text>
                <Text
                  style={{
                    fontFamily: FONT_MONO,
                    fontSize: 10.5,
                    fontWeight: "600",
                    color: pal().inkPrimary,
                    fontVariant: ["tabular-nums"],
                  }}
                >
                  {sizePillLayout().label}
                </Text>
                <Text
                  style={{
                    fontFamily: FONT_MONO,
                    fontSize: 10.5,
                    fontWeight: "700",
                    color: pal().success,
                  }}
                >
                  ⌟
                </Text>
              </View>
            </View>
          );
        }}
      </If>

      {/* Layer 2.5: Annotation canvas + active annotation selection box */}
      <If when={mode() === "selected" && selectedRect() !== null}>
        <Canvas
          testID="annotation-canvas"
          draw={(cx) => {
            const sel = selectedRect();
            if (!sel) return;
            const list = annotations();
            const d = draft();
            const all = d ? [...list, d] : list;
            const cr = Math.min(cornerRadius(), sel.width / 2, sel.height / 2);

            if (cr > 0) {
              cx.save();
              cx.beginPath();
              cx.roundRect(0, 0, sel.width, sel.height, cr);
              cx.clip();
              drawAnnotations(cx, all, { width: sel.width, height: sel.height });
              cx.restore();

              cx.save();
              cx.beginPath();
              cx.rect(0, 0, sel.width, sel.height);
              cx.roundRect(0, 0, sel.width, sel.height, cr);
              cx.fillStyle = "rgba(9, 11, 16, 0.56)";
              cx.fill("evenodd");
              cx.restore();
            } else {
              drawAnnotations(cx, all, { width: sel.width, height: sel.height });
            }

            const sid = selectedAnnotId();
            if (sid !== null) {
              const target = list.find((a) => a.id === sid);
              if (target) {
                drawAnnotationSelection(cx, target, props.palette().accent);
              }
            }
          }}
          style={{
            position: "absolute",
            top: selectedRect()?.y ?? 0,
            left: selectedRect()?.x ?? 0,
            width: selectedRect()?.width ?? 1,
            height: selectedRect()?.height ?? 1,
            pointerEvents: "none",
            zIndex: 20,
          }}
        />
      </If>

      {/* Layer 3: Full-screen pointer interaction surface */}
      <View
        testID="capture-canvas"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchCancel}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onPress={handlePress}
        onContextMenu={() => {
          if (qrCodes().length > 0) {
            qrCodes.set([]);
          } else if (activeTool()) {
            activeTool.set(null);
            numberMenuOpen.set(false);
            emojiPickerOpen.set(false);
            draft.set(null);
            annotating = false;
          } else if (selectedAnnotId() !== null) {
            selectedAnnotId.set(null);
          } else if (mode() === "selected") {
            resetToHover();
          } else {
            props.onCancel();
          }
        }}
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          width: props.session().screenWidth,
          height: props.session().screenHeight,
          cursor: mode() === "selected" ? (activeTool() ? "crosshair" : "default") : "crosshair",
          backgroundColor: "transparent",
          zIndex: 10,
        }}
      />

      {/* Layer 3.2: Interactive 8 resize handles + Figma-style inner corner radius dots (active even when annotating) */}
      <If when={mode() === "selected" && selectedRect() !== null && !textDraft() && qrCodes().length === 0}>
        <View
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            width: props.session().screenWidth,
            height: props.session().screenHeight,
            pointerEvents: "box-none",
            zIndex: 30,
          }}
        >
          {HANDLES.map((h) => (
            <View
              role="button"
              testID={`handle-${h.code}`}
              accessibilityLabel={`调整选区 ${h.code}`}
              onTouchStart={() => beginResize(h.code)}
              onTouchMove={(e) => updateResize(e.pageX, e.pageY)}
              onTouchEnd={() => endResize()}
              onTouchCancel={() => endResize()}
              onMouseMove={(e) => {
                cursorPos.set({ x: e.pagePosition.x, y: e.pagePosition.y });
                if (resizeGesture && e.pressedButton === "left") {
                  updateResize(e.pagePosition.x, e.pagePosition.y);
                }
              }}
              onMouseUp={() => endResize()}
              style={{
                position: "absolute",
                left: (selectedRect()?.x ?? 0) + (selectedRect()?.width ?? 0) * h.fx - 8,
                top: (selectedRect()?.y ?? 0) + (selectedRect()?.height ?? 0) * h.fy - 8,
                width: 16,
                height: 16,
                justifyContent: "center",
                alignItems: "center",
                cursor: h.cursor,
              }}
            >
              <View
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 2,
                  backgroundColor: props.palette().handleBg,
                  borderWidth: 1.5,
                  borderColor: props.palette().handleBorder,
                  pointerEvents: "none",
                }}
              />
            </View>
          ))}

          <If when={showCornerHandles()}>
            {CORNERS.map((c) => {
              const handleCenter = () => {
                const sel = selectedRect();
                if (!sel) return { x: 0, y: 0 };
                const inset = cornerHandleInset(sel, cornerRadius());
                return {
                  x: sel.x + sel.width * c.fx + c.sx * inset,
                  y: sel.y + sel.height * c.fy + c.sy * inset,
                };
              };
              const isFocused = () => draggingRadius() === c.code || nearAnyCorner() === c.code;
              return (
                <View
                  role="button"
                  testID={`corner-radius-${c.code}`}
                  accessibilityLabel={`拖拽调节圆角 ${c.code}`}
                  onTouchStart={(e) => beginRadiusDrag(c.code, e.pageX, e.pageY)}
                  onTouchMove={(e) => updateRadiusDrag(e.pageX, e.pageY, shiftHeld)}
                  onTouchEnd={() => endRadiusDrag()}
                  onTouchCancel={() => endRadiusDrag()}
                  onMouseMove={(e) => {
                    shiftHeld = e.modifiers.shift;
                    cursorPos.set({ x: e.pagePosition.x, y: e.pagePosition.y });
                    if (radiusGesture && e.pressedButton === "left") {
                      updateRadiusDrag(e.pagePosition.x, e.pagePosition.y, e.modifiers.shift);
                    }
                  }}
                  onMouseUp={() => endRadiusDrag()}
                  style={{
                    position: "absolute",
                    left: handleCenter().x - 9,
                    top: handleCenter().y - 9,
                    width: 18,
                    height: 18,
                    justifyContent: "center",
                    alignItems: "center",
                    cursor: c.cursor,
                    opacity: isFocused() ? 1 : 0.78,
                  }}
                >
                  <View
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: 99,
                      backgroundColor:
                        draggingRadius() === c.code || cornerRadius() > 0
                          ? props.palette().accent
                          : props.palette().handleBg,
                      borderWidth: 2,
                      borderColor:
                        draggingRadius() === c.code || cornerRadius() > 0
                          ? props.palette().handleBg
                          : props.palette().accent,
                      boxShadow: "0 1px 4px rgba(0, 0, 0, 0.35)",
                      pointerEvents: "none",
                    }}
                  />
                </View>
              );
            })}
          </If>

          <If when={draggingRadius() !== null && cursorPos() !== null}>
            <View
              testID="corner-radius-badge"
              style={{
                position: "absolute",
                left: clampNum((cursorPos()?.x ?? 0) + 14, 10, props.session().screenWidth - 88),
                top: clampNum((cursorPos()?.y ?? 0) - 30, 10, props.session().screenHeight - 34),
                paddingHorizontal: 8,
                paddingVertical: 3,
                borderRadius: 6,
                backgroundColor: props.palette().surfaceTooltip,
                borderWidth: 1,
                borderColor: props.palette().borderStrong,
                pointerEvents: "none",
              }}
            >
              <Text
                style={{
                  fontFamily: FONT_MONO,
                  fontSize: 11,
                  fontWeight: "600",
                  color: "#ffffff",
                  fontVariant: ["tabular-nums"],
                }}
              >
                {`R ${cornerRadius()}`}
              </Text>
            </View>
          </If>
        </View>
      </If>

      {/* Layer 3.4: Multi-QR clickable 1 / 2 / 3 badges directly over detected QR codes */}
      <If when={mode() === "selected" && selectedRect() !== null && qrCodes().length > 0}>
        <View
          testID="qr-overlay-layer"
          style={{
            position: "absolute",
            top: selectedRect()?.y ?? 0,
            left: selectedRect()?.x ?? 0,
            width: selectedRect()?.width ?? 1,
            height: selectedRect()?.height ?? 1,
            pointerEvents: "box-none",
            zIndex: 55,
          }}
        >
          {qrCodes().map((code) => (
            <View
              style={{
                position: "absolute",
                left: code.x,
                top: code.y,
                width: Math.max(36, code.width),
                height: Math.max(36, code.height),
                borderWidth: 2,
                borderColor: props.palette().success,
                borderRadius: 6,
                backgroundColor: "rgba(80, 250, 123, 0.14)",
                justifyContent: "center",
                alignItems: "center",
              }}
            >
              <View
                role="button"
                testID={`qr-badge-${code.index}`}
                accessibilityLabel={`复制二维码 ${code.index}: ${code.payload}`}
                tooltip={renderHintTooltip({
                  label: `${t().qrCopyPrefix}: ${code.payload.length > 38 ? `${code.payload.slice(0, 38)}…` : code.payload}`,
                  shortcut: String(code.index),
                  palette: props.palette,
                })}
                onPress={() => void copyQrPayload(code.payload)}
                activeStyle={{ scale: 0.9 }}
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: 99,
                  backgroundColor: props.palette().accent,
                  borderWidth: 2.5,
                  borderColor: "#ffffff",
                  justifyContent: "center",
                  alignItems: "center",
                  cursor: "pointer",
                  boxShadow: "0 4px 14px rgba(0, 0, 0, 0.45)",
                }}
              >
                <Text
                  style={{
                    fontSize: 14,
                    fontWeight: "800",
                    color: props.palette().ctaInk,
                    fontVariant: ["tabular-nums"],
                  }}
                >
                  {String(code.index)}
                </Text>
              </View>
            </View>
          ))}
        </View>
      </If>

      {/* Layer 3.5: Inline WYSIWYG text annotation input */}
      <If when={textDraft() !== null && selectedRect() !== null}>
        <View
          style={{
            position: "absolute",
            top: Math.max(0, (selectedRect()?.y ?? 0) + (textDraft()?.y ?? 0) - 4),
            left: Math.max(0, (selectedRect()?.x ?? 0) + (textDraft()?.x ?? 0) - 4),
            zIndex: 60,
          }}
        >
          <Input
            testID="annotation-text-input"
            value={textDraft()?.value ?? ""}
            autoFocus={true}
            submitBehavior="submit"
            onChange={(e) => {
              const td = textDraft();
              if (td) textDraft.set({ ...td, value: e.value });
            }}
            onSubmit={() => commitTextDraft()}
            style={{
              width: (() => {
                const fs = textSizeForWidth(currentSizeFor("text"));
                const val = textDraft()?.value ?? "";
                const maxW = Math.max(32, (selectedRect()?.width ?? 240) - (textDraft()?.x ?? 0) + 4);
                const measured = Math.ceil(measureAnnotationTextWidth(val, fs));
                return Math.max(28, Math.min(maxW, measured + 20));
              })(),
              height: textSizeForWidth(currentSizeFor("text")) + 10,
              fontSize: textSizeForWidth(currentSizeFor("text")),
              fontWeight: "600",
              paddingHorizontal: 4,
              borderRadius: 4,
              borderWidth: 1,
              borderStyle: "dashed",
              borderColor: annotColor(),
              backgroundColor: "transparent",
              color: annotColor(),
              caretColor: annotColor(),
            }}
          />
        </View>
      </If>

      {/* Layer 4: Customizable single-row pure-icon Floating Action Dock + Unified Slider Sub-Bar */}
      <If when={mode() === "selected" && selectedRect() !== null}>
        <View
          testID="capture-toolbar"
          style={{
            position: "absolute",
            top: dockLayout().top,
            left: dockLayout().left,
            width: dockLayout().width,
            zIndex: 50,
            flexDirection: "column",
            alignItems: "flex-end",
            gap: 6,
            pointerEvents: "box-none",
          }}
        >
          {/* Primary single-row pure-icon toolbar (D+B Precision Solid 19px icons in 34×34 slots) */}
          <View
            style={{
              height: 44,
              flexDirection: "row",
              alignItems: "center",
              gap: 2,
              paddingHorizontal: 6,
              borderRadius: 11,
              backgroundColor: props.palette().surfaceDock,
              borderWidth: 1,
              borderColor: props.palette().borderStrong,
              boxShadow: "0 10px 28px rgba(0, 0, 0, 0.36)",
              transitionProperty: "opacity, transform",
              transitionDuration: "180ms",
              transitionTimingFunction: "spring(440, 32)",
            }}
          >
            {/* Optional Annotation Tools */}
            {ANNOT_TOOLBAR_SLOTS.map((slot) => (
              <If when={hasToolbarKey(slot.key)}>
                {() => {
                  const isActive = () =>
                    slot.toolKind === "shape"
                      ? activeTool() === "rect" ||
                        activeTool() === "circle" ||
                        activeTool() === "triangle"
                      : activeTool() === slot.toolKind;
                  const displayIcon = (): IconName =>
                    slot.toolKind === "shape" ? shapeKind() : slot.icon;
                  const tipLabel = () => t().toolbarTips[slot.key];
                  return (
                    <View
                      role="button"
                      testID={slot.testID}
                      accessibilityLabel={`${tipLabel()} (${slot.shortcut})`}
                      tooltip={renderHintTooltip({
                        label: tipLabel(),
                        shortcut: slot.shortcut,
                        palette: props.palette,
                      })}
                      onPress={() => {
                        if (slot.toolKind === "shape") {
                          toggleShapeTool();
                        } else {
                          toggleTool(slot.toolKind);
                        }
                      }}
                      hoverStyle={{ backgroundColor: props.palette().surfaceHover }}
                      activeStyle={{ scale: 0.92 }}
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: 7.5,
                        justifyContent: "center",
                        alignItems: "center",
                        cursor: "pointer",
                        backgroundColor: isActive() ? props.palette().accentSoft : "transparent",
                        borderWidth: 1,
                        borderColor: isActive() ? props.palette().accentBorder : "transparent",
                      }}
                    >
                      <AppIcon
                        name={displayIcon()}
                        size={19}
                        active={isActive()}
                        color={isActive() ? props.palette().accent : props.palette().inkPrimary}
                      />
                    </View>
                  );
                }}
              </If>
            ))}

            <If when={hasAnyAnnotButton()}>
              <View
                style={{
                  width: 1,
                  height: 18,
                  backgroundColor: props.palette().borderHairline,
                  marginHorizontal: 4,
                }}
              />
            </If>

            {/* Mandatory Undo Icon */}
            <View
              role="button"
              testID="annot-undo"
              accessibilityLabel={`${t().toolbarTips.undo} (${formatHotkeyLabel("Mod+Z")})`}
              tooltip={renderHintTooltip({
                label: t().toolbarTips.undo,
                shortcut: formatHotkeyLabel("Mod+Z"),
                palette: props.palette,
              })}
              onPress={() => undoAnnotation()}
              hoverStyle={{ backgroundColor: props.palette().surfaceHover }}
              activeStyle={{ scale: 0.92 }}
              style={{
                width: 34,
                height: 34,
                borderRadius: 7.5,
                justifyContent: "center",
                alignItems: "center",
                cursor: "pointer",
                opacity: annotations().length > 0 || undoStack().length > 0 || draft() !== null ? 1 : 0.38,
              }}
            >
              <AppIcon name="undo" size={19} color={props.palette().inkPrimary} />
            </View>

            {/* Optional Capture / Utility Actions: Scroll, GIF, OCR, QR */}
            <If when={hasAnyCaptureButton()}>
              <View
                style={{
                  width: 1,
                  height: 18,
                  backgroundColor: props.palette().borderHairline,
                  marginHorizontal: 4,
                }}
              />
            </If>

            <If when={hasToolbarKey("scroll")}>
              <View
                role="button"
                testID="tool-scroll"
                accessibilityLabel={`${t().toolbarTips.scroll} (G)`}
                tooltip={renderHintTooltip({
                  label: t().toolbarTips.scroll,
                  shortcut: "G",
                  palette: props.palette,
                })}
                onPress={() => void triggerScrollCapture()}
                hoverStyle={{ backgroundColor: props.palette().surfaceHover }}
                activeStyle={{ scale: 0.92 }}
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 7.5,
                  justifyContent: "center",
                  alignItems: "center",
                  cursor: "pointer",
                  opacity: busy() ? 0.5 : 1,
                }}
              >
                <AppIcon name="scroll" size={19} color={props.palette().inkPrimary} />
              </View>
            </If>

            <If when={hasToolbarKey("gif")}>
              <View
                role="button"
                testID="tool-gif"
                accessibilityLabel={`${t().toolbarTips.gif} (V)`}
                tooltip={renderHintTooltip({
                  label: t().toolbarTips.gif,
                  shortcut: "V",
                  palette: props.palette,
                })}
                onPress={() => void triggerGifRecord()}
                hoverStyle={{ backgroundColor: props.palette().surfaceHover }}
                activeStyle={{ scale: 0.92 }}
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 7.5,
                  justifyContent: "center",
                  alignItems: "center",
                  cursor: "pointer",
                  opacity: busy() ? 0.5 : 1,
                }}
              >
                <AppIcon name="gif" size={19} color={props.palette().inkPrimary} />
              </View>
            </If>

            <If when={hasToolbarKey("ocr")}>
              <View
                role="button"
                testID="tool-ocr"
                accessibilityLabel={`${t().toolbarTips.ocr} (O)`}
                tooltip={renderHintTooltip({
                  label: t().toolbarTips.ocr,
                  shortcut: "O",
                  palette: props.palette,
                })}
                onPress={() => void triggerOcr()}
                hoverStyle={{ backgroundColor: props.palette().surfaceHover }}
                activeStyle={{ scale: 0.92 }}
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 7.5,
                  justifyContent: "center",
                  alignItems: "center",
                  cursor: "pointer",
                  opacity: busy() ? 0.5 : 1,
                }}
              >
                <AppIcon name="ocr" size={19} color={props.palette().inkPrimary} />
              </View>
            </If>

            <If when={hasToolbarKey("qr")}>
              <View
                role="button"
                testID="tool-qr"
                accessibilityLabel={`${t().toolbarTips.qr} (Q)`}
                tooltip={renderHintTooltip({
                  label: t().toolbarTips.qr,
                  shortcut: "Q",
                  palette: props.palette,
                })}
                onPress={() => void triggerScanQr()}
                hoverStyle={{ backgroundColor: props.palette().surfaceHover }}
                activeStyle={{ scale: 0.92 }}
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 7.5,
                  justifyContent: "center",
                  alignItems: "center",
                  cursor: "pointer",
                  backgroundColor: qrCodes().length > 0 ? props.palette().accentSoft : "transparent",
                  opacity: busy() ? 0.5 : 1,
                }}
              >
                <AppIcon
                  name="qr"
                  size={19}
                  active={qrCodes().length > 0}
                  color={qrCodes().length > 0 ? props.palette().accent : props.palette().inkPrimary}
                />
              </View>
            </If>

            <If when={hasToolbarKey("pin")}>
              <View
                role="button"
                testID="capture-pin"
                accessibilityLabel={`${t().toolbarTips.pin} (P)`}
                tooltip={renderHintTooltip({
                  label: t().toolbarTips.pin,
                  shortcut: "P",
                  palette: props.palette,
                })}
                onPress={() => void triggerPin()}
                hoverStyle={{ backgroundColor: props.palette().surfaceHover }}
                activeStyle={{ scale: 0.92 }}
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 7.5,
                  justifyContent: "center",
                  alignItems: "center",
                  cursor: "pointer",
                }}
              >
                <AppIcon name="pin" size={19} color={props.palette().inkPrimary} />
              </View>
            </If>

            <If when={hasToolbarKey("save")}>
              <View
                role="button"
                testID="capture-save"
                accessibilityLabel={`${t().toolbarTips.save} (S)`}
                tooltip={renderHintTooltip({
                  label: busy() ? t().gifEncoding : t().toolbarTips.save,
                  shortcut: "S",
                  palette: props.palette,
                })}
                onPress={() => void triggerSave()}
                hoverStyle={{ backgroundColor: props.palette().surfaceHover }}
                activeStyle={{ scale: 0.92 }}
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: 7.5,
                  justifyContent: "center",
                  alignItems: "center",
                  cursor: "pointer",
                  opacity: busy() ? 0.5 : 1,
                }}
              >
                <AppIcon name="save" size={19} color={props.palette().inkPrimary} />
              </View>
            </If>

            {/* Mandatory Primary CTA Copy Icon */}
            <View
              role="button"
              testID="capture-copy"
              accessibilityLabel={`${t().toolbarTips.copy} (Enter)`}
              tooltip={renderHintTooltip({
                label: t().toolbarTips.copy,
                shortcut: "Enter",
                palette: props.palette,
              })}
              onPress={() => void triggerCopy()}
              hoverStyle={{ backgroundColor: props.palette().ctaBgHover }}
              activeStyle={{ scale: 0.92 }}
              style={{
                width: 40,
                height: 34,
                marginLeft: 2,
                borderRadius: 7.5,
                backgroundColor: props.palette().ctaBg,
                justifyContent: "center",
                alignItems: "center",
                cursor: "pointer",
                opacity: busy() ? 0.6 : 1,
              }}
            >
              <AppIcon name="copy" size={19} color={props.palette().ctaInk} />
            </View>
          </View>

          {/* Conditional Secondary Property Bar (Unified Slider + Shape/Mosaic-Blur/Number/Emoji/Colors) */}
          <If when={activeTool() !== null}>
            <AnnotationSubBar
              tool={() => activeTool() ?? "rect"}
              shapeKind={shapeKind}
              onChangeShapeKind={selectShapeKind}
              spotlightShape={spotlightShape}
              onChangeSpotlightShape={selectSpotlightShape}
              color={annotColor}
              onChangeColor={setAnnotColor}
              colors={paletteColors}
              sizeValue={activeToolSize}
              onChangeSizeValue={setActiveToolSize}
              numberStyle={numberStyle}
              onChangeNumberStyle={selectNumberStyleVal}
              numberMenuOpen={numberMenuOpen}
              onNumberMenuOpenChange={(open) => numberMenuOpen.set(open)}
              externalNumberMenu={true}
              mosaicMode={mosaicMode}
              onChangeMosaicMode={setMosaicModeVal}
              mosaicRadius={mosaicRadius}
              onChangeMosaicRadius={setMosaicRadiusVal}
              selectedEmoji={selectedEmoji}
              recentEmojis={recentEmojis}
              onChangeEmoji={selectEmojiVal}
              emojiPickerOpen={emojiPickerOpen}
              onEmojiPickerOpenChange={(open) => emojiPickerOpen.set(open)}
              externalEmojiPicker={true}
              palette={props.palette}
              lang={lang}
              strings={t}
            />
          </If>
        </View>
      </If>

      {/* Layer 4.1: Jitter-free number sequence dropdown (auto-flips above sub-bar near bottom edge) */}
      <If when={mode() === "selected" && activeTool() === "number" && numberMenuOpen()}>
        <View
          style={{
            position: "absolute",
            top: numberMenuLayout().top,
            left: numberMenuLayout().left,
            zIndex: 80,
          }}
        >
          <NumberStyleDropdown
            numberStyle={numberStyle}
            onSelect={(st) => {
              selectNumberStyleVal(st);
              numberMenuOpen.set(false);
            }}
            palette={props.palette}
          />
        </View>
      </If>

      {/* Layer 4.1b: Full categorized macOS Emoji Picker (auto-flips above sub-bar near bottom edge) */}
      <If when={mode() === "selected" && activeTool() === "emoji" && emojiPickerOpen()}>
        <View
          style={{
            position: "absolute",
            top: emojiPickerLayout().top,
            left: emojiPickerLayout().left,
            zIndex: 82,
          }}
        >
          <EmojiPickerPanel
            selectedEmoji={selectedEmoji}
            onSelect={(em) => {
              selectEmojiVal(em);
              emojiPickerOpen.set(false);
            }}
            palette={props.palette}
            lang={lang}
            strings={t}
          />
        </View>
      </If>

      {/* Layer 4.2: Borderless Spotlight notice centered inside the selected region */}
      <If when={overlayNotice() !== null && selectedRect() !== null}>
        <View
          testID="overlay-notice"
          style={{
            position: "absolute",
            top: selectedRect()?.y ?? 0,
            left: selectedRect()?.x ?? 0,
            width: selectedRect()?.width ?? 0,
            height: selectedRect()?.height ?? 0,
            borderRadius: cornerRadius(),
            backgroundColor: "rgba(9, 11, 16, 0.54)",
            justifyContent: "center",
            alignItems: "center",
            zIndex: 75,
            overflow: "hidden",
            pointerEvents: "none",
            transitionProperty: "opacity",
            transitionDuration: "160ms",
          }}
        >
          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: 7,
              paddingHorizontal: 16,
              paddingVertical: 8,
              borderRadius: 99,
              backgroundColor: "rgba(22, 24, 31, 0.88)",
              boxShadow: "0 0 36px rgba(255, 255, 255, 0.14), 0 10px 26px rgba(0, 0, 0, 0.44)",
            }}
          >
            <AppIcon name="qr" size={13.5} color="#f5f5f7" />
            <Text style={{ fontSize: 12, fontWeight: "600", color: "#f5f5f7" }}>
              {overlayNotice() ?? ""}
            </Text>
          </View>
        </View>
      </If>

      {/* Layer 4.5: Live Pixel Magnifier & Color Picker Loupe */}
      <If when={showMagnifier()}>
        <View
          testID="pixel-magnifier"
          style={{
            position: "absolute",
            top: magnifierLayout().top,
            left: magnifierLayout().left,
            width: magnifierLayout().width,
            padding: 6,
            gap: 5,
            borderRadius: 10,
            backgroundColor: props.palette().surfaceDock,
            borderWidth: 1,
            borderColor: props.palette().borderStrong,
            boxShadow: "0 10px 26px rgba(0, 0, 0, 0.38)",
            zIndex: 70,
            pointerEvents: "none",
          }}
        >
          <View
            style={{
              width: (MAG_RADIUS * 2 + 1) * MAG_CELL_PX,
              height: (MAG_RADIUS * 2 + 1) * MAG_CELL_PX,
              borderRadius: 6,
              overflow: "hidden",
              borderWidth: 1,
              borderColor: props.palette().borderHairline,
              alignSelf: "center",
            }}
          >
            <Canvas
              style={{
                width: (MAG_RADIUS * 2 + 1) * MAG_CELL_PX,
                height: (MAG_RADIUS * 2 + 1) * MAG_CELL_PX,
                pointerEvents: "none",
              }}
              draw={(cx) => {
                const g = pixelGrid();
                if (!g) return;
                const n = g.gridSize;
                const cell = MAG_CELL_PX;
                const total = n * cell;
                for (let row = 0; row < n; row++) {
                  for (let col = 0; col < n; col++) {
                    cx.fillStyle = g.colors[row * n + col] ?? "#090b10";
                    cx.fillRect(col * cell, row * cell, cell, cell);
                  }
                }
                cx.strokeStyle = "rgba(255, 255, 255, 0.14)";
                cx.lineWidth = 0.5;
                cx.beginPath();
                for (let i = 1; i < n; i++) {
                  cx.moveTo(i * cell, 0);
                  cx.lineTo(i * cell, total);
                  cx.moveTo(0, i * cell);
                  cx.lineTo(total, i * cell);
                }
                cx.stroke();

                const centerIdx = Math.floor(n / 2);
                const cx0 = centerIdx * cell;
                const cy0 = centerIdx * cell;
                cx.strokeStyle = "#000000";
                cx.lineWidth = 2;
                cx.strokeRect(cx0 + 0.5, cy0 + 0.5, cell - 1, cell - 1);
                cx.strokeStyle = props.palette().accent;
                cx.lineWidth = 1.25;
                cx.strokeRect(cx0 + 1, cy0 + 1, cell - 2, cell - 2);
              }}
            />
          </View>

          <View style={{ flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 1 }}>
            <View
              style={{
                width: 11,
                height: 11,
                borderRadius: 3,
                backgroundColor: pixelGrid()?.hex ?? "#000000",
                borderWidth: 1,
                borderColor: props.palette().borderStrong,
              }}
            />
            <Text
              testID="magnifier-color"
              style={{
                fontFamily: FONT_MONO,
                fontSize: colorFormat() === "rgb" ? 9.5 : 10.5,
                fontWeight: "600",
                color: props.palette().inkPrimary,
                fontVariant: ["tabular-nums"],
              }}
            >
              {formattedColor()}
            </Text>
          </View>

          <View
            style={{
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              paddingHorizontal: 1,
            }}
          >
            <Text
              style={{
                fontFamily: FONT_MONO,
                fontSize: 9,
                color: props.palette().inkSecondary,
                fontVariant: ["tabular-nums"],
              }}
            >
              {`${Math.round(cursorPos()?.x ?? 0)}, ${Math.round(cursorPos()?.y ?? 0)}`}
            </Text>
            <Text style={{ fontSize: 9, color: props.palette().inkMuted }}>{t().magnifierHint}</Text>
          </View>
        </View>
      </If>

      {/* Bottom-center onboarding hint while in hover state (notch-safe, auto-hides near bottom) */}
      <If
        when={
          mode() === "hover" &&
          (cursorPos() === null ||
            (cursorPos()?.y ?? 0) < props.session().screenHeight - 96)
        }
      >
        <View
          style={{
            position: "absolute",
            top: Math.max(64, props.session().screenHeight - 58),
            left: Math.max(16, (props.session().screenWidth - 360) / 2),
            width: 360,
            zIndex: 40,
            paddingHorizontal: 14,
            paddingVertical: 7,
            borderRadius: 9,
            backgroundColor: props.palette().surfaceDock,
            borderWidth: 1,
            borderColor: props.palette().borderHairline,
            alignItems: "center",
            pointerEvents: "none",
          }}
        >
          <Text style={{ fontSize: 12, fontWeight: "500", color: props.palette().inkPrimary }}>
            {props.initialAction === "gif" ? t().hoverHintGif : t().hoverHintCapture}
          </Text>
        </View>
      </If>
    </View>
  );
}
