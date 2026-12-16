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
  initialPrefs?: () => CapturePreferences;
  onUpdatePrefs?: (patch: Partial<CapturePreferences>) => void;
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

const HANDLES: { code: HandleCode; fx: number; fy: number; cursor: "nwse-resize" | "nesw-resize" | "ns-resize" | "ew-resize" }[] = [
  { code: "tl", fx: 0, fy: 0, cursor: "nwse-resize" },
  { code: "tm", fx: 0.5, fy: 0, cursor: "ns-resize" },
  { code: "tr", fx: 1, fy: 0, cursor: "nesw-resize" },
  { code: "ml", fx: 0, fy: 0.5, cursor: "ew-resize" },
  { code: "mr", fx: 1, fy: 0.5, cursor: "ew-resize" },
  { code: "bl", fx: 0, fy: 1, cursor: "nesw-resize" },
  { code: "bm", fx: 0.5, fy: 1, cursor: "ns-resize" },
  { code: "br", fx: 1, fy: 1, cursor: "nwse-resize" },
];

const CORNERS: { code: CornerCode; fx: 0 | 1; fy: 0 | 1; sx: 1 | -1; sy: 1 | -1; cursor: "nwse-resize" | "nesw-resize" }[] = [
  { code: "tl", fx: 0, fy: 0, sx: 1, sy: 1, cursor: "nwse-resize" },
  { code: "tr", fx: 1, fy: 0, sx: -1, sy: 1, cursor: "nesw-resize" },
  { code: "bl", fx: 0, fy: 1, sx: 1, sy: -1, cursor: "nesw-resize" },
  { code: "br", fx: 1, fy: 1, sx: -1, sy: -1, cursor: "nwse-resize" },
];

const ANNOT_SLOTS: { key: ToolbarToggleKey; testID: string; toolKind: "shape" | AnnotationTool; icon: IconName; shortcut: string }[] = [
  { key: "shape", testID: "tool-rect", toolKind: "shape", icon: "rect", shortcut: "R" },
  { key: "arrow", testID: "tool-arrow", toolKind: "arrow", icon: "arrow", shortcut: "A" },
  { key: "highlighter", testID: "tool-highlighter", toolKind: "highlighter", icon: "highlighter", shortcut: "H" },
  { key: "spotlight", testID: "tool-spotlight", toolKind: "spotlight", icon: "spotlight", shortcut: "L" },
  { key: "number", testID: "tool-number", toolKind: "number", icon: "number", shortcut: "N" },
  { key: "mosaic", testID: "tool-mosaic", toolKind: "mosaic", icon: "mosaic", shortcut: "M" },
  { key: "text", testID: "tool-text", toolKind: "text", icon: "text", shortcut: "T" },
  { key: "emoji", testID: "tool-emoji", toolKind: "emoji", icon: "emoji", shortcut: "E" },
];

const CAPTURE_KEYS = [
  "escape", "enter", "tab", "backspace", "delete",
  "c", "s", "z", "r", "a", "h", "l", "n", "m", "t", "e", "p", "g", "v", "o", "q",
  "1", "2", "3", "4", "5", "6", "7", "8", "9",
];

const MIN_SEL = 20, MAG_R = 5, MAG_CELL = 9, CORNER_PROX = 56;
const clampNum = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const pointInRect = (x: number, y: number, r: Rect) => x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height;
const hitTestWindow = (wins: WindowBound[], x: number, y: number) => wins.find((w) => pointInRect(x, y, w)) ?? null;
const clampRect = (r: Rect, maxW: number, maxH: number): Rect => {
  const x = clampNum(Math.round(r.x), 0, maxW - 1), y = clampNum(Math.round(r.y), 0, maxH - 1);
  return { x, y, width: clampNum(Math.round(r.width), 1, maxW - x), height: clampNum(Math.round(r.height), 1, maxH - y) };
};

function buildFallbackPixelGrid(px: number, py: number, scaleFactor: number): PixelSampleGrid {
  const gridSize = MAG_R * 2 + 1;
  const colors: string[] = [];
  for (let r = 0; r < gridSize; r++) {
    for (let c = 0; c < gridSize; c++) {
      colors.push(r === MAG_R && c === MAG_R ? "#bd93f9" : (r + c) % 2 === 0 ? "#282a36" : "#343746");
    }
  }
  return {
    gridSize, pixelX: Math.max(0, Math.round(px * scaleFactor)), pixelY: Math.max(0, Math.round(py * scaleFactor)),
    hex: "#BD93F9", r: 189, g: 147, b: 249, colors,
  };
}

export function CaptureOverlay(props: CaptureOverlayProps) {
  const initPrefs = props.initialPrefs ? props.initialPrefs() : defaultCapturePrefs();
  const lang = () => (props.lang ? props.lang() : "zh");
  const t = () => (props.strings ? props.strings() : getStrings(lang()));
  const pal = () => props.palette();
  const paletteColors = () => (props.customColors && props.customColors().length === 5 ? props.customColors() : ANNOTATION_COLORS);

  const initSession = props.session();
  const startFull = props.initialAction === "fullscreen";
  const mode = signal<CaptureMode>(startFull ? "selected" : "hover");
  const hoveredWin = signal<WindowBound | null>(null);
  const dragRect = signal<Rect | null>(null);
  const selectedRect = signal<Rect | null>(startFull ? { x: 0, y: 0, width: initSession.screenWidth, height: initSession.screenHeight } : null);
  const selectionLabel = signal<string>(startFull ? t().fullScreen : t().freeSelection);
  const busy = signal<boolean>(false);
  const imageReady = signal<boolean>(!initSession.imageUrl.startsWith("file://"));
  if (!imageReady()) setTimeout(() => imageReady.set(true), 180);

  const annotations = signal<Annotation[]>([]);
  const undoStack = signal<Annotation[][]>([]);
  const selectedAnnotId = signal<number | null>(null);
  const activeTool = signal<AnnotationTool | null>(null);
  const shapeKind = signal<ShapeKind>(initPrefs.shapeKind ?? "rect");
  const spotlightShape = signal<ShapeKind>(initPrefs.spotlightShape ?? "rect");
  const numberStyle = signal<NumberSequenceStyle>(initPrefs.numberStyle ?? "numeric");
  const numberMenuOpen = signal<boolean>(false);
  const selectedEmoji = signal<string>(initPrefs.selectedEmoji || "👍");
  const recentEmojis = signal<string[]>(initPrefs.recentEmojis?.length ? [...initPrefs.recentEmojis] : [...defaultCapturePrefs().recentEmojis]);
  const emojiPickerOpen = signal<boolean>(false);
  const mosaicMode = signal<MosaicMode>(initPrefs.mosaicMode ?? "mosaic");
  const mosaicRadius = signal<number>(initPrefs.mosaicRadius ?? 0);
  const annotColor = signal<string>(initPrefs.annotColor || paletteColors()[0]);
  const toolSizes = signal<Record<AnnotationTool, number>>({ ...defaultCapturePrefs().toolSizes, ...(initPrefs.toolSizes ?? {}) });
  const draft = signal<Annotation | null>(null);
  const textDraft = signal<{ x: number; y: number; value: string } | null>(null);
  const cornerRadius = signal<number>(initPrefs.cornerRadius ?? 0);

  const qrCodes = signal<DetectedQrCode[]>([]);
  const overlayNotice = signal<string | null>(null);
  const cursorPos = signal<{ x: number; y: number } | null>(null);
  const pixelGrid = signal<PixelSampleGrid | null>(null);
  const colorFormat = signal<"hex" | "rgb">("hex");
  const resizing = signal<boolean>(false);
  const dragAnchor = signal<{ x: number; y: number } | null>(null);
  const activeResizeHandle = signal<HandleCode | null>(null);
  const draggingRadius = signal<CornerCode | null>(null);

  let noticeTimer: ReturnType<typeof setTimeout> | null = null;
  let isPointerDown = false, startedFromSelected = false, annotPointerDown = false, annotating = false, shiftHeld = false;
  let nextAnnotId = 1, lastClickAt = 0, lastCornerClickAt = 0;
  let dragOrigin: { x: number; y: number } | null = null;
  let lastClickPos: { x: number; y: number } | null = null;
  let lastCornerClickCode: CornerCode | null = null;
  let rootRef: ViewRef | null = null;
  let moveGesture: { startRect: Rect; origin: { x: number; y: number }; base: Annotation[]; moved: boolean } | null = null;
  let resizeGesture: { handle: HandleCode; startRect: Rect; base: Annotation[] } | null = null;
  let radiusGesture: { corner: CornerCode; startRadius: number; startInward: number; moved: boolean } | null = null;
  let annotMoveGesture: { annotId: number; origin: { x: number; y: number }; base: Annotation[]; moved: boolean } | null = null;
  let lastSampleKey = "";
  let lastMosaicSampleAt = 0;
  let lastSelectedNearCorner = false;
  let lastMoveFlushAt = 0;
  let pendingMove: { px: number; py: number; leftPressed: boolean; shift: boolean } | null = null;
  let moveRafId: number | null = null;

  const emitPrefs = (patch: Partial<CapturePreferences>) => props.onUpdatePrefs?.(patch);
  const enabledKeys = computed<ToolbarToggleKey[]>(() => (props.enabledToolbarItems ? props.enabledToolbarItems() : ALL_TOOLBAR_KEYS));
  const enabledSet = computed<Set<ToolbarToggleKey>>(() => new Set(enabledKeys()));
  const hasKey = (k: ToolbarToggleKey) => enabledSet().has(k);
  const hasAnyAnnot = computed(() => ANNOT_SLOTS.some((s) => enabledSet().has(s.key)));
  const hasAnyCapture = computed(() => (["scroll", "gif", "ocr", "qr"] as const).some((k) => enabledSet().has(k)));
  const dockWidth = computed(() => computeDockWidth(enabledKeys()));

  const showNotice = (msg: string) => {
    overlayNotice.set(msg);
    if (noticeTimer) clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => { overlayNotice.set(null); noticeTimer = null; }, 2400);
  };

  const pushUndo = () => { const snap = annotations(); undoStack.update((st) => [...st.slice(-39), snap]); };
  const addAnnot = (a: Annotation) => { pushUndo(); nextAnnotId += 1; annotations.update((l) => [...l, a]); selectedAnnotId.set(a.id); };
  const patchSelected = (fn: (a: Annotation) => Annotation) => {
    const sid = selectedAnnotId();
    if (sid !== null) annotations.update((l) => l.map((a) => (a.id === sid ? fn(a) : a)));
  };
  const shiftAnnotations = (base: Annotation[], dx: number, dy: number) =>
    dx === 0 && dy === 0 ? base : base.map((a) => translateAnnotation(a, dx, dy));

  const activeToolSize = computed(() => { const tool = activeTool(); return tool ? toolSizes()[tool] : TOOL_SLIDER_SPEC.rect.defaultValue; });
  const setActiveToolSize = (val: number) => {
    const tool = activeTool();
    if (!tool) return;
    const next = tool === "rect" || tool === "circle" || tool === "triangle"
      ? { ...toolSizes(), rect: val, circle: val, triangle: val }
      : { ...toolSizes(), [tool]: val };
    toolSizes.set(next);
    emitPrefs({ toolSizes: next });
    patchSelected((a) => (a.tool === "mosaic" ? { ...a, lineWidth: val, tiles: sampleMosaic(a.x1, a.y1, a.x2, a.y2, val) } : { ...a, lineWidth: val }));
  };
  const setAnnotColor = (c: string) => { annotColor.set(c); emitPrefs({ annotColor: c }); patchSelected((a) => ({ ...a, color: c })); };
  const setMosaicModeVal = (m: MosaicMode) => { mosaicMode.set(m); emitPrefs({ mosaicMode: m }); patchSelected((a) => (a.tool === "mosaic" ? { ...a, mosaicMode: m } : a)); };
  const setMosaicRadiusVal = (rad: number) => { mosaicRadius.set(rad); emitPrefs({ mosaicRadius: rad }); patchSelected((a) => (a.tool === "mosaic" ? { ...a, mosaicRadius: rad } : a)); };
  const selectEmojiVal = (em: string) => {
    selectedEmoji.set(em);
    const nextRecent = [em, ...recentEmojis().filter((x) => x !== em)].slice(0, 8);
    recentEmojis.set(nextRecent);
    emitPrefs({ selectedEmoji: em, recentEmojis: nextRecent });
    patchSelected((a) => (a.tool === "emoji" ? { ...a, emoji: em } : a));
  };
  const selectNumberStyleVal = (st: NumberSequenceStyle) => {
    numberStyle.set(st);
    emitPrefs({ numberStyle: st });
    patchSelected((a) => (a.tool === "number" ? { ...a, numberStyle: st } : a));
  };

  const parsePackedPixelGrid = (raw: string): PixelSampleGrid | null => {
    if (!raw) return null;
    const p = raw.split("|");
    if (p.length < 8) return null;
    const gridSize = Number.parseInt(p[0], 10);
    if (!gridSize || p[7].length < gridSize * gridSize * 6) return null;
    return {
      gridSize,
      pixelX: Number.parseInt(p[1], 10) || 0,
      pixelY: Number.parseInt(p[2], 10) || 0,
      hex: p[3],
      r: Number.parseInt(p[4], 10) || 0,
      g: Number.parseInt(p[5], 10) || 0,
      b: Number.parseInt(p[6], 10) || 0,
      colors: [],
      packedColors: p[7],
    };
  };

  const isNearCornerRaw = (sel: Rect, px: number, py: number): boolean => {
    if (sel.width < 64 || sel.height < 64) return false;
    const inset = cornerInset(sel, cornerRadius());
    for (const c of CORNERS) {
      const vx = sel.x + sel.width * c.fx, vy = sel.y + sel.height * c.fy;
      if (Math.hypot(px - vx, py - vy) <= CORNER_PROX || Math.hypot(px - (vx + c.sx * inset), py - (vy + c.sy * inset)) <= CORNER_PROX) {
        return true;
      }
    }
    return false;
  };

  const sampleCursorPixels = (px: number, py: number) => {
    if (mode() === "selected" && !resizing()) {
      const sel = selectedRect();
      const nearNow = sel !== null && !draft() && !textDraft() && isNearCornerRaw(sel, px, py);
      if (nearNow || lastSelectedNearCorner) {
        lastSelectedNearCorner = nearNow;
        cursorPos.set({ x: px, y: py });
      }
      return;
    }
    lastSelectedNearCorner = false;
    cursorPos.set({ x: px, y: py });
    const rx = Math.round(px), ry = Math.round(py);
    const key = `${rx},${ry}`;
    if (key === lastSampleKey && pixelGrid() !== null) return;
    lastSampleKey = key;
    const s = props.session();
    try {
      const packed = ScreenCapture.samplePixelGridPacked(s.imagePath, px, py, s.screenWidth, s.screenHeight, MAG_R);
      const parsed = parsePackedPixelGrid(packed);
      if (parsed) { pixelGrid.set(parsed); return; }
      // Real file-backed capture still warming mmap asynchronously: retry on next move instead of flashing fallback
      if (s.imageUrl.startsWith("file://")) { lastSampleKey = ""; return; }
    } catch { /* headless fallback */ }
    pixelGrid.set(buildFallbackPixelGrid(px, py, s.scaleFactor));
  };

  const showMagnifier = computed(() => cursorPos() !== null && pixelGrid() !== null && (mode() !== "selected" || resizing()));
  const formattedColor = computed(() => { const g = pixelGrid(); return !g ? "" : colorFormat() === "hex" ? g.hex : `rgb(${g.r}, ${g.g}, ${g.b})`; });

  const magnifierLayout = computed(() => {
    const s = props.session(), pos = cursorPos(), cardW = 128, cardH = 166, gap = 22;
    if (!pos) return { left: 16, top: 16, width: cardW, height: cardH };
    const anchor = dragAnchor(), rh = activeResizeHandle();
    const preferLeft = mode() === "dragging" && anchor ? pos.x >= anchor.x : rh ? rh.includes("l") : false;
    const preferTop = mode() === "dragging" && anchor ? pos.y < anchor.y : rh ? rh[0] === "t" : false;
    let left = preferLeft ? pos.x - cardW - gap : pos.x + gap;
    if (left < 10) left = pos.x + gap;
    if (left + cardW > s.screenWidth - 10) left = pos.x - cardW - gap;
    let top = preferTop ? pos.y - cardH - gap : pos.y + gap;
    if (top < 10) top = pos.y + gap;
    if (top + cardH > s.screenHeight - 10) top = pos.y - cardH - gap;
    return {
      left: Math.round(clampNum(left, 10, Math.max(10, s.screenWidth - cardW - 10))),
      top: Math.round(clampNum(top, 10, Math.max(10, s.screenHeight - cardH - 10))),
      width: cardW, height: cardH,
    };
  });

  const runBusy = async (fn: () => void | Promise<void>) => {
    if (busy()) return;
    busy.set(true);
    try { await fn(); } finally { busy.set(false); }
  };

  const pickCurrentColor = () => {
    const colorText = formattedColor();
    if (!colorText || busy()) return;
    if (props.onPickColor) return runBusy(() => props.onPickColor!(colorText));
    return Clipboard.writeText(colorText).catch(() => {});
  };

  const focusRoot = () => setTimeout(() => { try { rootRef?.focus(); } catch { /* ignore */ } }, 30);

  const activeRect = computed<Rect | null>(() => {
    const m = mode();
    return m === "selected" ? selectedRect() : m === "dragging" ? (dragRect() ?? selectedRect() ?? hoveredWin()) : hoveredWin();
  });
  const isFreeDragging = computed(() => mode() === "dragging" && dragRect() !== null);

  const clearAnnotations = () => {
    annotations.set([]); undoStack.set([]); selectedAnnotId.set(null); activeTool.set(null);
    numberMenuOpen.set(false); emojiPickerOpen.set(false); draft.set(null); textDraft.set(null); qrCodes.set([]);
    radiusGesture = null; annotMoveGesture = null; draggingRadius.set(null);
    annotPointerDown = false; annotating = false;
  };

  const resetToHover = () => {
    isPointerDown = false; dragOrigin = null; dragAnchor.set(null); startedFromSelected = false;
    moveGesture = null; resizeGesture = null; resizing.set(false); activeResizeHandle.set(null);
    dragRect.set(null); selectedRect.set(null); clearAnnotations(); mode.set("hover");
  };

  const runExport = (kind: "copy" | "save" | "pin", cb: (r: Rect, a: Annotation[], s: ExportStyle) => void | Promise<void>) => {
    commitTextDraft();
    selectedAnnotId.set(null);
    const sel = selectedRect();
    if (!sel || busy()) return;
    const style: ExportStyle = { cornerRadius: cornerRadius() };
    console.log(`[Vonono] ${kind} selection:`, sel.x, sel.y, sel.width, sel.height, "annotations:", annotations().length, ...(kind === "copy" ? ["radius:", style.cornerRadius] : []));
    return runBusy(() => cb(sel, annotations(), style));
  };

  const runRegionAction = (cb?: (r: Rect) => void | Promise<void>) => {
    commitTextDraft();
    const sel = selectedRect();
    if (!sel || busy() || !cb) return;
    return runBusy(() => cb(sel));
  };

  const copyQrPayload = async (payload: string) => {
    qrCodes.set([]);
    if (props.onQrCopy) { await props.onQrCopy(payload); return; }
    try { await Clipboard.writeText(payload); } catch { /* headless */ }
  };

  const triggerScanQr = () => {
    commitTextDraft();
    const sel = selectedRect();
    if (!sel || busy()) return;
    activeTool.set(null); selectedAnnotId.set(null);
    return runBusy(async () => {
      try {
        const s = props.session();
        const res: QrScanPayload = props.onScanQr
          ? await props.onScanQr(sel)
          : (JSON.parse(ScreenCapture.scanQrCropRegion(s.imagePath, sel.x, sel.y, sel.width, sel.height, s.screenWidth, s.screenHeight)) as QrScanPayload);
        if (!res.ok) { showNotice(res.error || t().qrScanFailed); return; }
        if (!res.codes?.length) { qrCodes.set([]); showNotice(t().noQrDetected); return; }
        if (res.codes.length === 1) { await copyQrPayload(res.codes[0].payload); return; }
        qrCodes.set(res.codes);
        showNotice(t().qrFoundCount(res.codes.length));
      } catch (err) {
        showNotice(t().qrScanError(String(err)));
      }
    });
  };

  // --- Selection resize & Figma-style corner radius ---
  const beginResize = (handle: HandleCode) => {
    const sel = selectedRect();
    if (!sel) return;
    commitTextDraft(); annotating = false; annotPointerDown = false; draft.set(null); qrCodes.set([]);
    resizeGesture = { handle, startRect: sel, base: annotations() };
    activeResizeHandle.set(handle); resizing.set(true);
  };

  const updateResize = (px: number, py: number) => {
    const g = resizeGesture;
    if (!g) return;
    sampleCursorPixels(px, py);
    const s = props.session(), st = g.startRect;
    let left = st.x, top = st.y, right = st.x + st.width, bottom = st.y + st.height;
    if (g.handle.includes("l")) left = clampNum(px, 0, right - MIN_SEL);
    if (g.handle.includes("r")) right = clampNum(px, left + MIN_SEL, s.screenWidth);
    if (g.handle[0] === "t") top = clampNum(py, 0, bottom - MIN_SEL);
    if (g.handle[0] === "b") bottom = clampNum(py, top + MIN_SEL, s.screenHeight);
    const next: Rect = { x: Math.round(left), y: Math.round(top), width: Math.round(right - left), height: Math.round(bottom - top) };
    selectedRect.set(next);
    annotations.set(shiftAnnotations(g.base, st.x - next.x, st.y - next.y));
  };

  const endResize = () => { resizeGesture = null; activeResizeHandle.set(null); resizing.set(false); };

  const cornerInset = (sel: Rect, r: number) =>
    clampNum(Math.max(18, Math.min(r, Math.floor(Math.min(sel.width / 2, sel.height / 2)))), 18, Math.max(18, Math.floor(Math.min(sel.width / 2 - 6, sel.height / 2 - 6))));

  const cornerInward = (code: CornerCode, sel: Rect, px: number, py: number) => {
    const c = CORNERS.find((i) => i.code === code) ?? CORNERS[0];
    return ((px - (sel.x + sel.width * c.fx)) * c.sx + (py - (sel.y + sel.height * c.fy)) * c.sy) / 2;
  };

  const nearAnyCorner = computed<CornerCode | null>(() => {
    const sel = selectedRect(), pos = cursorPos();
    if (!sel || !pos || mode() !== "selected" || resizing() || draft() || textDraft() || sel.width < 64 || sel.height < 64) return null;
    const inset = cornerInset(sel, cornerRadius());
    let closest: CornerCode | null = null, best = CORNER_PROX;
    for (const c of CORNERS) {
      const vx = sel.x + sel.width * c.fx, vy = sel.y + sel.height * c.fy;
      const d = Math.min(Math.hypot(pos.x - vx, pos.y - vy), Math.hypot(pos.x - (vx + c.sx * inset), pos.y - (vy + c.sy * inset)));
      if (d <= best) { best = d; closest = c.code; }
    }
    return closest;
  });

  const showCornerHandles = computed(() =>
    mode() === "selected" && selectedRect() !== null && !resizing() && !draft() && !textDraft() && qrCodes().length === 0 && (draggingRadius() !== null || nearAnyCorner() !== null));

  const beginRadiusDrag = (corner: CornerCode, px: number, py: number) => {
    const sel = selectedRect();
    if (!sel) return;
    commitTextDraft(); annotating = false; annotPointerDown = false; draft.set(null); cursorPos.set({ x: px, y: py });
    radiusGesture = { corner, startRadius: cornerRadius(), startInward: cornerInward(corner, sel, px, py), moved: false };
    draggingRadius.set(corner);
  };

  const updateRadiusDrag = (px: number, py: number, isShift = shiftHeld) => {
    const g = radiusGesture, sel = selectedRect();
    if (!g || !sel) return;
    cursorPos.set({ x: px, y: py });
    const delta = cornerInward(g.corner, sel, px, py) - g.startInward;
    if (!g.moved && Math.abs(delta) < 2) return;
    g.moved = true;
    const maxR = Math.floor(Math.min(sel.width / 2, sel.height / 2));
    let next = clampNum(Math.round(g.startRadius + delta), 0, maxR);
    next = isShift ? clampNum(Math.round(next / 4) * 4, 0, maxR) : next <= 3 ? 0 : next;
    cornerRadius.set(next);
  };

  const endRadiusDrag = () => {
    const g = radiusGesture;
    radiusGesture = null; draggingRadius.set(null);
    if (!g) return;
    if (g.moved) { emitPrefs({ cornerRadius: cornerRadius() }); return; }
    const now = Date.now();
    const isDbl = lastCornerClickCode === g.corner && now - lastCornerClickAt <= 380;
    lastCornerClickAt = now; lastCornerClickCode = g.corner;
    if (isDbl) {
      const next = cornerRadius() > 0 ? 0 : 14;
      cornerRadius.set(next); emitPrefs({ cornerRadius: next });
      lastCornerClickAt = 0; lastCornerClickCode = null;
    }
  };

  // --- Undo, Delete, Mosaic sampling, Annotation drawing ---
  const undoAnnotation = () => {
    if (draft()) { draft.set(null); annotating = false; return; }
    if (textDraft()) { textDraft.set(null); return; }
    const st = undoStack();
    if (st.length > 0) { undoStack.set(st.slice(0, -1)); annotations.set(st[st.length - 1]); selectedAnnotId.set(null); return; }
    if (annotations().length > 0) { annotations.update((l) => l.slice(0, -1)); selectedAnnotId.set(null); }
  };

  const deleteSelectedAnnotation = () => {
    const sid = selectedAnnotId();
    if (sid === null) return;
    pushUndo(); annotations.update((l) => l.filter((a) => a.id !== sid)); selectedAnnotId.set(null);
  };

  const sampleMosaic = (x1: number, y1: number, x2: number, y2: number, lw: number): MosaicTiles => {
    const s = props.session(), sel = selectedRect();
    const rx = Math.min(x1, x2), ry = Math.min(y1, y2), rw = Math.max(1, Math.abs(x2 - x1)), rh = Math.max(1, Math.abs(y2 - y1));
    const block = mosaicBlockForWidth(lw);
    if (sel) {
      try {
        const p = JSON.parse(ScreenCapture.sampleMosaicTiles(s.imagePath, sel.x + rx, sel.y + ry, rw, rh, s.screenWidth, s.screenHeight, block)) as MosaicTiles & { ok: boolean };
        if (p.ok && p.cols > 0 && p.rows > 0 && p.colors.length > 0) return { cols: p.cols, rows: p.rows, block: p.block, colors: p.colors };
      } catch { /* headless fallback */ }
    }
    return buildFallbackMosaicTiles(rw, rh, block);
  };

  const updateAnnotMove = (px: number, py: number) => {
    const g = annotMoveGesture;
    if (!g || !selectedRect()) return;
    const dx = px - g.origin.x, dy = py - g.origin.y;
    if (!g.moved && Math.hypot(dx, dy) < 3) return;
    if (!g.moved) { pushUndo(); g.moved = true; }
    annotations.set(g.base.map((a) => (a.id === g.annotId ? translateAnnotation(a, dx, dy) : a)));
  };

  const endAnnotMove = () => {
    const g = annotMoveGesture;
    annotMoveGesture = null; isPointerDown = false; annotPointerDown = false;
    if (!g?.moved) return;
    annotations.update((l) => l.map((a) => (a.id === g.annotId && a.tool === "mosaic" ? { ...a, tiles: sampleMosaic(a.x1, a.y1, a.x2, a.y2, a.lineWidth) } : a)));
  };

  const beginAnnotation = (px: number, py: number) => {
    if (numberMenuOpen() || emojiPickerOpen()) { numberMenuOpen.set(false); emojiPickerOpen.set(false); annotPointerDown = false; return; }
    const existing = textDraft();
    if (existing !== null) {
      if (existing.value.trim().length > 0) { commitTextDraft(); annotPointerDown = false; return; }
      textDraft.set(null);
    }
    const sel = selectedRect(), tool = activeTool();
    if (!sel || !tool || !pointInRect(px, py, sel)) return;
    const x = clampNum(px - sel.x, 0, sel.width), y = clampNum(py - sel.y, 0, sel.height);
    const hitId = hitTestAnnotation(annotations(), x, y);
    if (hitId !== null && (hitId === selectedAnnotId() || tool === "number" || tool === "emoji" || tool === "text")) {
      selectedAnnotId.set(hitId);
      annotMoveGesture = { annotId: hitId, origin: { x: px, y: py }, base: annotations(), moved: false };
      annotPointerDown = true;
      return;
    }
    selectedAnnotId.set(null);
    annotPointerDown = true;
    if (tool === "number" || tool === "text" || tool === "emoji") return;
    annotating = true;
    draft.set({
      id: nextAnnotId, tool, color: annotColor(), lineWidth: toolSizes()[tool], x1: x, y1: y, x2: x, y2: y,
      points: tool === "highlighter" ? [{ x, y }] : undefined,
      mosaicMode: tool === "mosaic" ? mosaicMode() : undefined,
      mosaicRadius: tool === "mosaic" ? mosaicRadius() : undefined,
      spotlightShape: tool === "spotlight" ? spotlightShape() : undefined,
    });
  };

  const updateAnnotation = (px: number, py: number, isShift = shiftHeld) => {
    const sel = selectedRect(), d = draft();
    if (!annotating || !sel || !d) return;
    const x = clampNum(px - sel.x, 0, sel.width), y = clampNum(py - sel.y, 0, sel.height);
    if (d.tool === "highlighter") {
      if (isShift) {
        const tx = Math.abs(x - d.x1) >= Math.abs(y - d.y1) ? x : d.x1;
        const ty = Math.abs(x - d.x1) >= Math.abs(y - d.y1) ? d.y1 : y;
        draft.set({ ...d, x2: tx, y2: ty, points: [{ x: d.x1, y: d.y1 }, { x: tx, y: ty }] });
        return;
      }
      const prev = d.points ?? [{ x: d.x1, y: d.y1 }], last = prev[prev.length - 1];
      draft.set({ ...d, x2: x, y2: y, points: !last || Math.hypot(x - last.x, y - last.y) >= 2 ? [...prev, { x, y }] : prev });
      return;
    }
    let tiles = d.tiles;
    if (d.tool === "mosaic" && Math.abs(x - d.x1) >= 2 && Math.abs(y - d.y1) >= 2) {
      const now = Date.now();
      if (!tiles || now - lastMosaicSampleAt >= 24) {
        lastMosaicSampleAt = now;
        tiles = sampleMosaic(d.x1, d.y1, x, y, d.lineWidth);
      }
    }
    draft.set({ ...d, x2: x, y2: y, tiles });
  };

  const commitAnnotation = (px: number, py: number) => {
    if (annotMoveGesture) { endAnnotMove(); return; }
    if (!annotPointerDown && !annotating) return;
    const wasDragging = annotating;
    annotPointerDown = false; annotating = false;
    const sel = selectedRect(), tool = activeTool();
    if (!sel || !tool) return;
    if (wasDragging) {
      const d = draft();
      draft.set(null);
      if (!d) return;
      const isLine = d.tool === "arrow" || d.tool === "highlighter";
      const valid = isLine ? Math.hypot(d.x2 - d.x1, d.y2 - d.y1) >= 4 || (d.points?.length ?? 0) >= 3 : Math.abs(d.x2 - d.x1) >= 4 && Math.abs(d.y2 - d.y1) >= 4;
      if (valid) {
        addAnnot(d.tool === "mosaic" ? { ...d, tiles: sampleMosaic(d.x1, d.y1, d.x2, d.y2, d.lineWidth) } : d);
      } else if (pointInRect(px, py, sel)) {
        selectedAnnotId.set(hitTestAnnotation(annotations(), clampNum(px - sel.x, 0, sel.width), clampNum(py - sel.y, 0, sel.height)));
      }
      return;
    }
    if (!pointInRect(px, py, sel)) return;
    const x = clampNum(px - sel.x, 0, sel.width), y = clampNum(py - sel.y, 0, sel.height);
    if (tool === "number") {
      const maxN = annotations().reduce((m, a) => (a.tool === "number" && (a.n ?? 0) > m ? a.n! : m), 0);
      addAnnot({ id: nextAnnotId, tool: "number", color: annotColor(), lineWidth: toolSizes().number, x1: x, y1: y, x2: x, y2: y, n: maxN + 1, numberStyle: numberStyle() });
    } else if (tool === "emoji") {
      addAnnot({ id: nextAnnotId, tool: "emoji", color: annotColor(), lineWidth: toolSizes().emoji, x1: x, y1: y, x2: x, y2: y, emoji: selectedEmoji() });
    } else if (tool === "text") {
      textDraft.set({ x, y, value: "" });
    }
  };

  const commitTextDraft = () => {
    const td = textDraft();
    if (!td) return;
    textDraft.set(null); focusRoot();
    if (!td.value.trim()) return;
    addAnnot({ id: nextAnnotId, tool: "text", color: annotColor(), lineWidth: toolSizes().text, x1: td.x, y1: td.y, x2: td.x, y2: td.y, text: td.value.trim() });
  };

  const toggleTool = (tool: AnnotationTool) => {
    commitTextDraft(); numberMenuOpen.set(false); emojiPickerOpen.set(false); draft.set(null); qrCodes.set([]);
    annotPointerDown = false; annotating = false; selectedAnnotId.set(null);
    activeTool.set(activeTool() === tool ? null : tool);
  };
  const toggleShapeTool = () => { const c = activeTool(); toggleTool(c === "rect" || c === "circle" || c === "triangle" ? c : shapeKind()); };

  // --- Selection confirmation & pointer gestures ---
  const fullscreenWindowOf = (s: CaptureSession): WindowBound => ({
    id: -1, owner: t().fullScreen, title: t().fullScreen, x: 0, y: 0, width: s.screenWidth, height: s.screenHeight,
  });

  const confirmSelection = (rect: Rect, label: string, logTag: string, clickPos?: { x: number; y: number }) => {
    dragRect.set(null);
    if (props.initialAction === "gif" && props.onGifRecord) { void props.onGifRecord(rect); return; }
    selectedRect.set(rect); selectionLabel.set(label); clearAnnotations(); mode.set("selected");
    lastClickAt = clickPos ? Date.now() : 0; lastClickPos = clickPos ?? null;
    console.log(`[Vonono] ${logTag}:`, rect.x, rect.y, rect.width, rect.height);
  };

  const selectFullScreen = () => {
    const s = props.session();
    confirmSelection({ x: 0, y: 0, width: s.screenWidth, height: s.screenHeight }, t().fullScreen, "fullscreen selection confirmed");
  };

  const checkDoubleClickCopy = (px: number, py: number) => {
    const now = Date.now();
    const isDbl = lastClickPos !== null && now - lastClickAt <= 380 && Math.hypot(px - lastClickPos.x, py - lastClickPos.y) <= 10;
    lastClickAt = now; lastClickPos = { x: px, y: py };
    if (isDbl && props.doubleClickCopy()) void runExport("copy", props.onCopy);
  };

  const beginPointerDrag = (px: number, py: number) => {
    qrCodes.set([]);
    if (mode() === "selected" && !activeTool()) {
      const sel = selectedRect();
      if (sel && pointInRect(px, py, sel)) {
        const hitId = hitTestAnnotation(annotations(), clampNum(px - sel.x, 0, sel.width), clampNum(py - sel.y, 0, sel.height));
        if (hitId !== null) {
          selectedAnnotId.set(hitId);
          annotMoveGesture = { annotId: hitId, origin: { x: px, y: py }, base: annotations(), moved: false };
        } else {
          selectedAnnotId.set(null);
          moveGesture = { startRect: sel, origin: { x: px, y: py }, base: annotations(), moved: false };
        }
        isPointerDown = true;
        return;
      }
    }
    selectedAnnotId.set(null);
    startedFromSelected = mode() === "selected";
    isPointerDown = true; dragOrigin = { x: px, y: py }; dragAnchor.set({ x: px, y: py }); dragRect.set(null);
    if (!startedFromSelected) mode.set("dragging");
    console.log("[Vonono] pointer down at", Math.round(px), Math.round(py));
  };

  const updatePointerDrag = (px: number, py: number) => {
    if (annotMoveGesture) { updateAnnotMove(px, py); return; }
    const s = props.session();
    if (moveGesture) {
      const g = moveGesture, dx = px - g.origin.x, dy = py - g.origin.y;
      if (!g.moved && Math.hypot(dx, dy) < 3) return;
      g.moved = true;
      const st = g.startRect;
      const next: Rect = { x: Math.round(clampNum(st.x + dx, 0, s.screenWidth - st.width)), y: Math.round(clampNum(st.y + dy, 0, s.screenHeight - st.height)), width: st.width, height: st.height };
      selectedRect.set(next);
      annotations.set(shiftAnnotations(g.base, st.x - next.x, st.y - next.y));
      return;
    }
    if (!isPointerDown || !dragOrigin) return;
    const dx = px - dragOrigin.x, dy = py - dragOrigin.y;
    if (Math.hypot(dx, dy) >= 5) {
      if (mode() !== "dragging") { selectedRect.set(null); clearAnnotations(); mode.set("dragging"); }
      dragRect.set(clampRect({ x: Math.min(dragOrigin.x, px), y: Math.min(dragOrigin.y, py), width: Math.max(2, Math.abs(dx)), height: Math.max(2, Math.abs(dy)) }, s.screenWidth, s.screenHeight));
    }
  };

  const commitPointerDrag = (px: number, py: number) => {
    if (annotMoveGesture) { endAnnotMove(); return; }
    if (moveGesture) {
      const moved = moveGesture.moved;
      moveGesture = null; isPointerDown = false;
      if (moved) { lastClickAt = 0; lastClickPos = null; return; }
      const sel = selectedRect();
      if (sel && pointInRect(px, py, sel)) checkDoubleClickCopy(px, py);
      return;
    }
    if (!isPointerDown && mode() !== "dragging") return;
    const s = props.session(), dr = dragRect(), hw = hoveredWin(), wasSel = startedFromSelected, existingSel = selectedRect();
    isPointerDown = false; dragOrigin = null; dragAnchor.set(null); startedFromSelected = false;

    if (dr && dr.width >= 6 && dr.height >= 6) {
      confirmSelection(clampRect(dr, s.screenWidth, s.screenHeight), t().freeSelection, "free selection confirmed");
      return;
    }
    if (wasSel && existingSel) {
      if (pointInRect(px, py, existingSel)) { checkDoubleClickCopy(px, py); return; }
      const outWin = hitTestWindow(s.windows, px, py);
      if (outWin) { confirmSelection(clampRect(outWin, s.screenWidth, s.screenHeight), outWin.owner || outWin.title || t().windowSnap, `window selection confirmed: ${outWin.owner}`); return; }
      resetToHover(); return;
    }
    const targetWin = hitTestWindow(s.windows, px, py) ?? hw ?? fullscreenWindowOf(s);
    if (targetWin) {
      confirmSelection(clampRect(targetWin, s.screenWidth, s.screenHeight), targetWin.owner || targetWin.title || t().windowSnap, `window selection confirmed: ${targetWin.owner}`, { x: px, y: py });
      return;
    }
    resetToHover();
  };

  const sameWindowBound = (a: WindowBound | null, b: WindowBound | null) =>
    a === b || (a !== null && b !== null && a.id === b.id && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height);

  const applyMouseMove = (px: number, py: number, leftPressed: boolean, isShift: boolean) => {
    shiftHeld = isShift;
    sampleCursorPixels(px, py);
    if (radiusGesture) { if (leftPressed) updateRadiusDrag(px, py, shiftHeld); return; }
    if (resizeGesture) { if (leftPressed) updateResize(px, py); return; }
    if (annotMoveGesture) { if (leftPressed) updateAnnotMove(px, py); return; }
    if (annotating) { updateAnnotation(px, py, shiftHeld); return; }
    if (isPointerDown || leftPressed) {
      if (mode() === "selected" && activeTool()) {
        if (!annotPointerDown && !annotating) beginAnnotation(px, py);
        updateAnnotation(px, py, shiftHeld);
      } else {
        if (!isPointerDown) beginPointerDrag(px, py);
        updatePointerDrag(px, py);
      }
      return;
    }
    if (mode() === "hover") {
      const next = hitTestWindow(props.session().windows, px, py) ?? fullscreenWindowOf(props.session());
      if (!sameWindowBound(hoveredWin(), next)) hoveredWin.set(next);
    }
  };

  const flushPendingMove = () => {
    if (moveRafId !== null) {
      try { cancelAnimationFrame(moveRafId); } catch { /* ignore */ }
      moveRafId = null;
    }
    const pm = pendingMove;
    pendingMove = null;
    if (pm) {
      lastMoveFlushAt = Date.now();
      applyMouseMove(pm.px, pm.py, pm.leftPressed, pm.shift);
    }
  };

  const dispatchEnd = (px: number, py: number) => {
    flushPendingMove();
    if (radiusGesture) return endRadiusDrag();
    if (resizeGesture) return endResize();
    if (annotMoveGesture) return endAnnotMove();
    if (annotating || (mode() === "selected" && activeTool())) return commitAnnotation(px, py);
    if (isPointerDown || mode() === "dragging") commitPointerDrag(px, py);
  };

  const handleTouchStart = (e: GestureResponderEvent) => {
    flushPendingMove();
    sampleCursorPixels(e.pageX, e.pageY);
    if (resizeGesture || radiusGesture) return;
    if (mode() === "selected" && activeTool()) beginAnnotation(e.pageX, e.pageY);
    else beginPointerDrag(e.pageX, e.pageY);
  };

  const handleTouchMove = (e: GestureResponderEvent) => {
    const now = Date.now();
    if (moveRafId === null && now - lastMoveFlushAt >= 8) {
      lastMoveFlushAt = now;
      sampleCursorPixels(e.pageX, e.pageY);
      if (radiusGesture) return updateRadiusDrag(e.pageX, e.pageY, shiftHeld);
      if (resizeGesture) return updateResize(e.pageX, e.pageY);
      if (annotMoveGesture) return updateAnnotMove(e.pageX, e.pageY);
      if (annotating) return updateAnnotation(e.pageX, e.pageY, shiftHeld);
      updatePointerDrag(e.pageX, e.pageY);
      return;
    }
    pendingMove = { px: e.pageX, py: e.pageY, leftPressed: true, shift: shiftHeld };
    if (moveRafId === null) {
      try { moveRafId = requestAnimationFrame(() => flushPendingMove()); } catch { flushPendingMove(); }
    }
  };

  const handleMouseMove = (e: MouseEvent) => {
    const { x: px, y: py } = e.pagePosition;
    const leftPressed = e.pressedButton === "left";
    const now = Date.now();
    if (moveRafId === null && now - lastMoveFlushAt >= 8) {
      lastMoveFlushAt = now;
      applyMouseMove(px, py, leftPressed, e.modifiers.shift);
      return;
    }
    pendingMove = { px, py, leftPressed, shift: e.modifiers.shift };
    if (moveRafId === null) {
      try { moveRafId = requestAnimationFrame(() => flushPendingMove()); } catch { flushPendingMove(); }
    }
  };

  const handlePress = (e: PressEvent) => {
    if (activeTool()) return;
    const { x: px, y: py } = e.pagePosition, sel = selectedRect();
    if (mode() === "selected" && sel) {
      if (props.doubleClickCopy() && e.clickCount >= 2 && pointInRect(px, py, sel) &&
          hitTestAnnotation(annotations(), clampNum(px - sel.x, 0, sel.width), clampNum(py - sel.y, 0, sel.height)) === null) {
        void runExport("copy", props.onCopy);
      }
      return;
    }
    if (mode() === "hover") {
      const s = props.session();
      const targetWin = hitTestWindow(s.windows, px, py) ?? hoveredWin() ?? fullscreenWindowOf(s);
      if (targetWin) confirmSelection(clampRect(targetWin, s.screenWidth, s.screenHeight), targetWin.owner || targetWin.title || t().windowSnap, `window selection confirmed: ${targetWin.owner}`);
    }
  };

  // --- Shortcuts ---
  const whenSel = (key: ToolbarToggleKey | null, fn: () => void) => () => {
    if (mode() === "selected" && !textDraft() && (!key || hasKey(key))) fn();
  };
  keymap.bind("escape", () => props.onCancel(), { when: "always" });
  keymap.bind({
    "mod+z": () => { if (!textDraft()) undoAnnotation(); },
    backspace: () => { if (!textDraft() && selectedAnnotId() !== null) deleteSelectedAnnotation(); },
    delete: () => { if (!textDraft() && selectedAnnotId() !== null) deleteSelectedAnnotation(); },
    tab: () => { if (showMagnifier()) colorFormat.set(colorFormat() === "hex" ? "rgb" : "hex"); },
    c: () => { if (showMagnifier()) void pickCurrentColor(); },
    f: () => { if (!textDraft()) selectFullScreen(); },
    "mod+a": () => { if (!textDraft()) selectFullScreen(); },
    enter: whenSel(null, () => void runExport("copy", props.onCopy)),
    s: whenSel("save", () => void runExport("save", props.onSave)),
    p: whenSel("pin", () => void runExport("pin", props.onPin)),
    r: whenSel("shape", toggleShapeTool),
    a: whenSel("arrow", () => toggleTool("arrow")),
    h: whenSel("highlighter", () => toggleTool("highlighter")),
    l: whenSel("spotlight", () => toggleTool("spotlight")),
    n: whenSel("number", () => toggleTool("number")),
    m: whenSel("mosaic", () => toggleTool("mosaic")),
    t: whenSel("text", () => toggleTool("text")),
    e: whenSel("emoji", () => toggleTool("emoji")),
    g: whenSel("scroll", () => void runRegionAction(props.onScrollCapture)),
    v: whenSel("gif", () => void runRegionAction(props.onGifRecord)),
    o: whenSel("ocr", () => void runRegionAction(props.onOcr)),
    q: whenSel("qr", () => void triggerScanQr()),
  }, { when: "notEditing", overFocused: "pointer" });

  // --- Floating dock & popup layouts ---
  const dockLayout = computed(() => {
    const s = props.session(), sel = selectedRect();
    if (!sel) return { top: 0, left: 0, width: 0, height: 44 };
    const dw = Math.max(dockWidth(), activeTool() ? 380 : dockWidth()), dh = activeTool() ? 84 : 44, m = 12;
    let top = sel.y + sel.height + 10;
    if (top + dh > s.screenHeight - m) {
      const above = sel.y - dh - 10;
      top = above >= m ? above : Math.max(m, sel.y + sel.height - dh - 14);
    }
    let left = sel.x + sel.width - dw;
    if (left < m) left = Math.max(m, sel.x);
    if (left + dw > s.screenWidth - m) left = Math.max(m, s.screenWidth - dw - m);
    return { top, left, width: dw, height: dh };
  });

  const popupPos = (menuW: number, menuH: number, targetLeft: number, gap: number) => {
    const s = props.session(), subTop = dockLayout().top + 50, below = subTop + 34 + gap, m = 8;
    return {
      top: below + menuH <= s.screenHeight - m ? below : Math.max(m, subTop - gap - menuH),
      left: clampNum(Math.round(targetLeft), m, Math.max(m, s.screenWidth - menuW - m)),
    };
  };
  const numberMenuLayout = computed(() => popupPos(98, NUMBER_MENU_HEIGHT, dockLayout().left + dockLayout().width - NUMBER_SUBBAR_WIDTH + 9, 4));
  const emojiPickerLayout = computed(() => popupPos(EMOJI_PICKER_WIDTH, EMOJI_PICKER_HEIGHT, dockLayout().left + dockLayout().width - EMOJI_PICKER_WIDTH, 6));

  const sizePillLayout = computed(() => {
    const s = props.session(), r = activeRect();
    if (!r) return { top: 12, left: 12, label: "" };
    const prefix = mode() === "selected" ? selectionLabel() : isFreeDragging() ? t().freeSelection : (hoveredWin()?.owner || hoveredWin()?.title || t().windowSnap);
    const radStr = mode() === "selected" && cornerRadius() > 0 ? ` · ${t().cornerRadiusShort} ${cornerRadius()}` : "";
    return { top: r.y >= 36 ? r.y - 30 : r.y + 10, left: Math.max(10, Math.min(s.screenWidth - 260, r.x)), label: `${prefix} · ${r.width} × ${r.height}${radStr}` };
  });

  const renderDockSep = () => <View style={{ width: 1, height: 18, backgroundColor: pal().borderHairline, marginHorizontal: 4 }} />;
  const renderDockBtn = (opts: {
    testID: string; icon: IconName; label: string; shortcut: string; onPress: () => void;
    active?: boolean; opacity?: number; primary?: boolean;
  }) => (
    <View
      role="button"
      testID={opts.testID}
      accessibilityLabel={`${opts.label} (${opts.shortcut})`}
      tooltip={renderHintTooltip({ label: opts.label, shortcut: opts.shortcut, palette: props.palette })}
      onPress={opts.onPress}
      hoverStyle={{ backgroundColor: opts.primary ? pal().ctaBgHover : pal().surfaceHover }}
      activeStyle={{ scale: 0.92 }}
      style={{
        width: opts.primary ? 40 : 34, height: 34, marginLeft: opts.primary ? 3 : 0, borderRadius: 8,
        justifyContent: "center", alignItems: "center", cursor: "pointer",
        backgroundColor: opts.primary ? pal().ctaBg : opts.active ? pal().accentSoft : "transparent",
        borderWidth: opts.primary ? 0 : 1,
        borderColor: opts.active ? pal().accentBorder : "transparent",
        boxShadow: opts.primary ? pal().shadowCard : undefined,
        opacity: opts.opacity ?? 1,
      }}
    >
      <AppIcon name={opts.icon} size={19} active={opts.active} color={opts.primary ? pal().ctaInk : opts.active ? pal().accent : pal().inkPrimary} />
    </View>
  );

  const actionSlots: { key: ToolbarToggleKey; testID: string; icon: IconName; shortcut: string; onPress: () => void; active?: () => boolean; dimOnBusy?: boolean }[] = [
    { key: "scroll", testID: "tool-scroll", icon: "scroll", shortcut: "G", onPress: () => void runRegionAction(props.onScrollCapture), dimOnBusy: true },
    { key: "gif", testID: "tool-gif", icon: "gif", shortcut: "V", onPress: () => void runRegionAction(props.onGifRecord), dimOnBusy: true },
    { key: "ocr", testID: "tool-ocr", icon: "ocr", shortcut: "O", onPress: () => void runRegionAction(props.onOcr), dimOnBusy: true },
    { key: "qr", testID: "tool-qr", icon: "qr", shortcut: "Q", onPress: () => void triggerScanQr(), active: () => qrCodes().length > 0, dimOnBusy: true },
    { key: "pin", testID: "capture-pin", icon: "pin", shortcut: "P", onPress: () => void runExport("pin", props.onPin) },
    { key: "save", testID: "capture-save", icon: "save", shortcut: "S", onPress: () => void runExport("save", props.onSave), dimOnBusy: true },
  ];

  return (
    <View
      ref={(node) => { rootRef = node; focusRoot(); }}
      focusable={true}
      captureKeys={textDraft() ? ["escape"] : CAPTURE_KEYS}
      onKeyDown={(e: KeyEvent) => {
        if (e.isComposing) return;
        shiftHeld = e.modifiers.shift;
        const codes = qrCodes();
        if (codes.length > 1 && !textDraft()) {
          const idx = Number.parseInt(e.key, 10);
          if (idx >= 1 && idx <= codes.length) void copyQrPayload(codes[idx - 1].payload);
        }
      }}
      onKeyUp={(e: KeyEvent) => { shiftHeld = e.modifiers.shift; }}
      style={{
        position: "relative", width: props.session().screenWidth, height: props.session().screenHeight,
        overflow: "hidden", backgroundColor: "transparent", opacity: imageReady() ? 1 : 0,
      }}
    >
      {/* Layer 1: Frozen desktop image */}
      <Image
        src={props.session().imageUrl}
        fadeDuration={0}
        onLoad={() => imageReady.set(true)}
        onLoadEnd={() => imageReady.set(true)}
        onError={(e) => { imageReady.set(true); console.error("[TRI] Capture image failed to load:", e.message, e.code); }}
        style={{ position: "absolute", top: 0, left: 0, width: props.session().screenWidth, height: props.session().screenHeight, objectFit: "fill", pointerEvents: "none" }}
      />

      {/* Layer 2: Dim mask + selection frame + size pill */}
      <If when={!activeRect()}>
        <View style={{ position: "absolute", top: 0, left: 0, width: props.session().screenWidth, height: props.session().screenHeight, backgroundColor: "rgba(9, 11, 16, 0.44)", pointerEvents: "none" }} />
      </If>

      <If when={activeRect()}>
        {(r) => {
          const sw = () => props.session().screenWidth, sh = () => props.session().screenHeight;
          const isHoverOnly = () => mode() === "hover" || (mode() === "dragging" && !isFreeDragging());
          const DIM_COLOR = "rgba(9, 11, 16, 0.44)";
          const dimBand = (top: number, left: number, width: number, height: number) => (
            <View style={{ position: "absolute", top, left, width: Math.max(0, width), height: Math.max(0, height), backgroundColor: DIM_COLOR }} />
          );
          return (
            <View style={{ position: "absolute", top: 0, left: 0, width: sw(), height: sh(), pointerEvents: "none" }}>
              {dimBand(0, 0, sw(), r().y)}
              {dimBand(r().y + r().height, 0, sw(), sh() - (r().y + r().height))}
              {dimBand(r().y, 0, r().x, r().height)}
              {dimBand(r().y, r().x + r().width, sw() - (r().x + r().width), r().height)}

              <If when={mode() === "selected" && cornerRadius() > 0}>
                <Canvas
                  testID="rounded-corner-mask"
                  draw={(cx) => {
                    const { width: w, height: h } = r();
                    const rad = clampNum(cornerRadius(), 0, Math.min(w, h) / 2);
                    if (rad <= 0) return;
                    cx.fillStyle = DIM_COLOR;
                    cx.beginPath();
                    cx.rect(0, 0, w, h);
                    cx.roundRect(0, 0, w, h, rad);
                    cx.fill("evenodd");
                  }}
                  style={{ position: "absolute", top: r().y, left: r().x, width: r().width, height: r().height, pointerEvents: "none" }}
                />
              </If>

              <View style={{
                position: "absolute", top: r().y, left: r().x, width: r().width, height: r().height,
                borderRadius: mode() === "selected" ? cornerRadius() : 0,
                borderWidth: isHoverOnly() ? 2 : 1.5, borderStyle: isHoverOnly() ? "dashed" : "solid",
                borderColor: pal().selBorder, backgroundColor: "transparent",
              }} />

              <View style={{
                position: "absolute", top: sizePillLayout().top, left: sizePillLayout().left,
                flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 9, paddingVertical: 4,
                borderRadius: 8, backgroundColor: pal().surfaceDock, borderWidth: 1, borderColor: pal().borderStrong,
                boxShadow: pal().shadowDock,
              }}>
                <View style={{
                  width: 10, height: 10, borderRadius: 99, justifyContent: "center", alignItems: "center",
                  backgroundColor: mode() === "selected" ? pal().accentSoft : "rgba(52, 199, 89, 0.22)",
                }}>
                  <View style={{
                    width: 5.5, height: 5.5, borderRadius: 99,
                    backgroundColor: mode() === "selected" ? pal().accent : pal().success,
                  }} />
                </View>
                <Text style={{ fontFamily: FONT_MONO, fontSize: 10.5, fontWeight: "600", color: pal().inkPrimary, fontVariant: ["tabular-nums"] }}>
                  {sizePillLayout().label}
                </Text>
              </View>
            </View>
          );
        }}
      </If>

      {/* Layer 2.5: Annotation canvas */}
      <If when={mode() === "selected" && selectedRect() !== null}>
        <Canvas
          testID="annotation-canvas"
          draw={(cx) => {
            const sel = selectedRect();
            if (!sel) return;
            const list = annotations(), d = draft(), all = d ? [...list, d] : list;
            const cr = Math.min(cornerRadius(), sel.width / 2, sel.height / 2);
            if (cr > 0) {
              cx.save(); cx.beginPath(); cx.roundRect(0, 0, sel.width, sel.height, cr); cx.clip();
              drawAnnotations(cx, all, { width: sel.width, height: sel.height }); cx.restore();
            } else {
              drawAnnotations(cx, all, { width: sel.width, height: sel.height });
            }
            const target = selectedAnnotId() !== null ? list.find((a) => a.id === selectedAnnotId()) : null;
            if (target) drawAnnotationSelection(cx, target, pal().accent);
          }}
          style={{
            position: "absolute", top: selectedRect()?.y ?? 0, left: selectedRect()?.x ?? 0,
            width: selectedRect()?.width ?? 1, height: selectedRect()?.height ?? 1, pointerEvents: "none", zIndex: 20,
          }}
        />
      </If>

      {/* Layer 3: Full-screen pointer surface */}
      <View
        testID="capture-canvas"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={(e) => dispatchEnd(e.pageX, e.pageY)}
        onTouchCancel={(e) => dispatchEnd(e.pageX, e.pageY)}
        onMouseMove={handleMouseMove}
        onMouseUp={(e) => { if (e.button !== "right") dispatchEnd(e.pagePosition.x, e.pagePosition.y); }}
        onPress={handlePress}
        onContextMenu={() => {
          if (qrCodes().length > 0) qrCodes.set([]);
          else if (activeTool()) { activeTool.set(null); numberMenuOpen.set(false); emojiPickerOpen.set(false); draft.set(null); annotating = false; }
          else if (selectedAnnotId() !== null) selectedAnnotId.set(null);
          else if (mode() === "selected") resetToHover();
          else props.onCancel();
        }}
        style={{
          position: "absolute", top: 0, left: 0, width: props.session().screenWidth, height: props.session().screenHeight,
          cursor: mode() === "selected" ? (activeTool() ? "crosshair" : "default") : "crosshair",
          backgroundColor: "transparent", zIndex: 10,
        }}
      />

      {/* Layer 3.2: 8 resize handles + Figma corner radius dots */}
      <If when={mode() === "selected" && selectedRect() !== null && !textDraft() && qrCodes().length === 0}>
        <View style={{ position: "absolute", top: 0, left: 0, width: props.session().screenWidth, height: props.session().screenHeight, pointerEvents: "box-none", zIndex: 30 }}>
          {HANDLES.map((h) => (
            <View
              role="button"
              testID={`handle-${h.code}`}
              accessibilityLabel={t().resizeHandleLabel(h.code)}
              onTouchStart={() => beginResize(h.code)}
              onTouchMove={(e) => updateResize(e.pageX, e.pageY)}
              onTouchEnd={endResize}
              onTouchCancel={endResize}
              onMouseMove={(e) => { cursorPos.set({ x: e.pagePosition.x, y: e.pagePosition.y }); if (resizeGesture && e.pressedButton === "left") updateResize(e.pagePosition.x, e.pagePosition.y); }}
              onMouseUp={endResize}
              style={{
                position: "absolute", left: (selectedRect()?.x ?? 0) + (selectedRect()?.width ?? 0) * h.fx - 8,
                top: (selectedRect()?.y ?? 0) + (selectedRect()?.height ?? 0) * h.fy - 8,
                width: 16, height: 16, justifyContent: "center", alignItems: "center", cursor: h.cursor,
              }}
            >
              <View style={{
                width: 9, height: 9, borderRadius: 99, backgroundColor: pal().handleBg,
                borderWidth: 1.75, borderColor: pal().handleBorder,
                boxShadow: "0 1px 4px rgba(0, 0, 0, 0.42)", pointerEvents: "none",
              }} />
            </View>
          ))}

          <If when={showCornerHandles()}>
            {CORNERS.map((c) => {
              const center = () => {
                const sel = selectedRect();
                if (!sel) return { x: 0, y: 0 };
                const inset = cornerInset(sel, cornerRadius());
                return { x: sel.x + sel.width * c.fx + c.sx * inset, y: sel.y + sel.height * c.fy + c.sy * inset };
              };
              const activeDot = () => draggingRadius() === c.code || cornerRadius() > 0;
              return (
                <View
                  role="button"
                  testID={`corner-radius-${c.code}`}
                  accessibilityLabel={t().cornerHandleLabel(c.code)}
                  onTouchStart={(e) => beginRadiusDrag(c.code, e.pageX, e.pageY)}
                  onTouchMove={(e) => updateRadiusDrag(e.pageX, e.pageY, shiftHeld)}
                  onTouchEnd={endRadiusDrag}
                  onTouchCancel={endRadiusDrag}
                  onMouseMove={(e) => {
                    shiftHeld = e.modifiers.shift; cursorPos.set({ x: e.pagePosition.x, y: e.pagePosition.y });
                    if (radiusGesture && e.pressedButton === "left") updateRadiusDrag(e.pagePosition.x, e.pagePosition.y, shiftHeld);
                  }}
                  onMouseUp={endRadiusDrag}
                  style={{
                    position: "absolute", left: center().x - 9, top: center().y - 9, width: 18, height: 18,
                    justifyContent: "center", alignItems: "center", cursor: c.cursor,
                    opacity: draggingRadius() === c.code || nearAnyCorner() === c.code ? 1 : 0.78,
                  }}
                >
                  <View style={{
                    width: 10, height: 10, borderRadius: 99, borderWidth: 2, pointerEvents: "none",
                    backgroundColor: activeDot() ? pal().accent : pal().handleBg,
                    borderColor: activeDot() ? pal().handleBg : pal().accent,
                    boxShadow: "0 1px 4px rgba(0, 0, 0, 0.35)",
                  }} />
                </View>
              );
            })}
          </If>

          <If when={draggingRadius() !== null && cursorPos() !== null}>
            <View
              testID="corner-radius-badge"
              style={{
                position: "absolute", left: clampNum((cursorPos()?.x ?? 0) + 14, 10, props.session().screenWidth - 88),
                top: clampNum((cursorPos()?.y ?? 0) - 30, 10, props.session().screenHeight - 34),
                paddingHorizontal: 8, paddingVertical: 3.5, borderRadius: 7, backgroundColor: pal().surfaceTooltip,
                borderWidth: 1, borderColor: pal().borderStrong, boxShadow: pal().shadowCard, pointerEvents: "none",
              }}
            >
              <Text style={{ fontFamily: FONT_MONO, fontSize: 11, fontWeight: "600", color: "#ffffff", fontVariant: ["tabular-nums"] }}>
                {`R ${cornerRadius()}`}
              </Text>
            </View>
          </If>
        </View>
      </If>

      {/* Layer 3.4: Multi-QR clickable badges */}
      <If when={mode() === "selected" && selectedRect() !== null && qrCodes().length > 0}>
        <View
          testID="qr-overlay-layer"
          style={{
            position: "absolute", top: selectedRect()?.y ?? 0, left: selectedRect()?.x ?? 0,
            width: selectedRect()?.width ?? 1, height: selectedRect()?.height ?? 1, pointerEvents: "box-none", zIndex: 55,
          }}
        >
          {qrCodes().map((code) => (
            <View style={{
              position: "absolute", left: code.x, top: code.y, width: Math.max(36, code.width), height: Math.max(36, code.height),
              borderWidth: 2, borderColor: pal().success, borderRadius: 6, backgroundColor: "rgba(80, 250, 123, 0.14)",
              justifyContent: "center", alignItems: "center",
            }}>
              <View
                role="button"
                testID={`qr-badge-${code.index}`}
                accessibilityLabel={t().copyQrItemLabel(code.index, code.payload)}
                tooltip={renderHintTooltip({
                  label: `${t().qrCopyPrefix}: ${code.payload.length > 38 ? `${code.payload.slice(0, 38)}…` : code.payload}`,
                  shortcut: String(code.index), palette: props.palette,
                })}
                onPress={() => void copyQrPayload(code.payload)}
                activeStyle={{ scale: 0.9 }}
                style={{
                  width: 32, height: 32, borderRadius: 99, backgroundColor: pal().accent, borderWidth: 2.5, borderColor: "#ffffff",
                  justifyContent: "center", alignItems: "center", cursor: "pointer", boxShadow: "0 4px 14px rgba(0, 0, 0, 0.45)",
                }}
              >
                <Text style={{ fontSize: 14, fontWeight: "800", color: pal().ctaInk, fontVariant: ["tabular-nums"] }}>{String(code.index)}</Text>
              </View>
            </View>
          ))}
        </View>
      </If>

      {/* Layer 3.5: Inline WYSIWYG text annotation input */}
      <If when={textDraft() !== null && selectedRect() !== null}>
        <View style={{ position: "absolute", top: Math.max(0, (selectedRect()?.y ?? 0) + (textDraft()?.y ?? 0) - 4), left: Math.max(0, (selectedRect()?.x ?? 0) + (textDraft()?.x ?? 0) - 4), zIndex: 60 }}>
          <Input
            testID="annotation-text-input"
            value={textDraft()?.value ?? ""}
            autoFocus={true}
            submitBehavior="submit"
            onChange={(e) => { const td = textDraft(); if (td) textDraft.set({ ...td, value: e.value }); }}
            onSubmit={commitTextDraft}
            style={{
              width: clampNum(Math.ceil(measureAnnotationTextWidth(textDraft()?.value ?? "", textSizeForWidth(toolSizes().text))) + 20, 28, Math.max(32, (selectedRect()?.width ?? 240) - (textDraft()?.x ?? 0) + 4)),
              height: textSizeForWidth(toolSizes().text) + 10, fontSize: textSizeForWidth(toolSizes().text), fontWeight: "600",
              paddingHorizontal: 4, borderRadius: 4, borderWidth: 1, borderStyle: "dashed", borderColor: annotColor(),
              backgroundColor: "transparent", color: annotColor(), caretColor: annotColor(),
            }}
          />
        </View>
      </If>

      {/* Layer 4: Floating Action Dock + Conditional Sub-Bar */}
      <If when={mode() === "selected" && selectedRect() !== null}>
        <View
          testID="capture-toolbar"
          style={{
            position: "absolute", top: dockLayout().top, left: dockLayout().left, width: dockLayout().width,
            zIndex: 50, flexDirection: "column", alignItems: "flex-end", gap: 6, pointerEvents: "box-none",
          }}
        >
          <View style={{
            height: 44, flexDirection: "row", alignItems: "center", gap: 2, paddingHorizontal: 7, borderRadius: 12,
            backgroundColor: pal().surfaceDock, borderWidth: 1, borderColor: pal().borderStrong,
            boxShadow: pal().shadowDock,
            transitionProperty: "opacity, transform", transitionDuration: "180ms", transitionTimingFunction: "spring(440, 32)",
          }}>
            {ANNOT_SLOTS.map((slot) => (
              <If when={hasKey(slot.key)}>
                {() => {
                  const isAct = slot.toolKind === "shape"
                    ? activeTool() === "rect" || activeTool() === "circle" || activeTool() === "triangle"
                    : activeTool() === slot.toolKind;
                  return renderDockBtn({
                    testID: slot.testID, icon: slot.toolKind === "shape" ? shapeKind() : slot.icon,
                    label: t().toolbarTips[slot.key], shortcut: slot.shortcut, active: isAct,
                    onPress: () => (slot.toolKind === "shape" ? toggleShapeTool() : toggleTool(slot.toolKind as AnnotationTool)),
                  });
                }}
              </If>
            ))}

            <If when={hasAnyAnnot()}>{renderDockSep()}</If>
            {renderDockBtn({
              testID: "annot-undo", icon: "undo", label: t().toolbarTips.undo, shortcut: formatHotkeyLabel("Mod+Z"),
              onPress: undoAnnotation, opacity: annotations().length > 0 || undoStack().length > 0 || draft() !== null ? 1 : 0.38,
            })}
            <If when={hasAnyCapture()}>{renderDockSep()}</If>

            {actionSlots.map((slot) => (
              <If when={hasKey(slot.key)}>
                {() => renderDockBtn({
                  testID: slot.testID, icon: slot.icon,
                  label: slot.key === "save" && busy() ? t().gifEncoding : t().toolbarTips[slot.key],
                  shortcut: slot.shortcut, onPress: slot.onPress,
                  active: slot.active?.() ?? false, opacity: slot.dimOnBusy && busy() ? 0.5 : 1,
                })}
              </If>
            ))}

            {renderDockBtn({
              testID: "capture-copy", icon: "copy", label: t().toolbarTips.copy, shortcut: "Enter",
              onPress: () => void runExport("copy", props.onCopy), primary: true, opacity: busy() ? 0.6 : 1,
            })}
          </View>

          <If when={activeTool() !== null}>
            <AnnotationSubBar
              tool={() => activeTool() ?? "rect"}
              shapeKind={shapeKind}
              onChangeShapeKind={(k) => { shapeKind.set(k); emitPrefs({ shapeKind: k }); selectedAnnotId.set(null); activeTool.set(k); }}
              spotlightShape={spotlightShape}
              onChangeSpotlightShape={(k) => { spotlightShape.set(k); emitPrefs({ spotlightShape: k }); selectedAnnotId.set(null); }}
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

      {/* Layer 4.1: Number dropdown & Emoji picker */}
      <If when={mode() === "selected" && activeTool() === "number" && numberMenuOpen()}>
        <View style={{ position: "absolute", top: numberMenuLayout().top, left: numberMenuLayout().left, zIndex: 80 }}>
          <NumberStyleDropdown numberStyle={numberStyle} onSelect={(st) => { selectNumberStyleVal(st); numberMenuOpen.set(false); }} palette={props.palette} strings={props.strings} />
        </View>
      </If>
      <If when={mode() === "selected" && activeTool() === "emoji" && emojiPickerOpen()}>
        <View style={{ position: "absolute", top: emojiPickerLayout().top, left: emojiPickerLayout().left, zIndex: 82 }}>
          <EmojiPickerPanel selectedEmoji={selectedEmoji} onSelect={(em) => { selectEmojiVal(em); emojiPickerOpen.set(false); }} palette={props.palette} lang={lang} strings={t} />
        </View>
      </If>

      {/* Layer 4.2: Spotlight notice */}
      <If when={overlayNotice() !== null && selectedRect() !== null}>
        <View
          testID="overlay-notice"
          style={{
            position: "absolute", top: selectedRect()?.y ?? 0, left: selectedRect()?.x ?? 0,
            width: selectedRect()?.width ?? 0, height: selectedRect()?.height ?? 0,
            borderRadius: cornerRadius(), backgroundColor: "rgba(9, 11, 16, 0.54)",
            justifyContent: "center", alignItems: "center", zIndex: 75, overflow: "hidden", pointerEvents: "none",
          }}
        >
          <View style={{
            flexDirection: "row", alignItems: "center", gap: 7, paddingHorizontal: 16, paddingVertical: 8, borderRadius: 99,
            backgroundColor: "rgba(22, 24, 31, 0.88)", boxShadow: "0 0 36px rgba(255, 255, 255, 0.14), 0 10px 26px rgba(0, 0, 0, 0.44)",
          }}>
            <AppIcon name="qr" size={13.5} color="#f5f5f7" />
            <Text style={{ fontSize: 12, fontWeight: "600", color: "#f5f5f7" }}>{overlayNotice() ?? ""}</Text>
          </View>
        </View>
      </If>

      {/* Layer 4.5: Live Pixel Magnifier */}
      <If when={showMagnifier()}>
        <View
          testID="pixel-magnifier"
          style={{
            position: "absolute", top: magnifierLayout().top, left: magnifierLayout().left, width: magnifierLayout().width,
            padding: 7, gap: 6, borderRadius: 12, backgroundColor: pal().surfaceDock, borderWidth: 1, borderColor: pal().borderStrong,
            boxShadow: "0 6px 18px rgba(0, 0, 0, 0.34)", zIndex: 70, pointerEvents: "none",
          }}
        >
          <View style={{
            width: (MAG_R * 2 + 1) * MAG_CELL, height: (MAG_R * 2 + 1) * MAG_CELL, borderRadius: 7, overflow: "hidden",
            borderWidth: 1, borderColor: pal().borderStrong, alignSelf: "center",
          }}>
            <Canvas
              style={{ width: (MAG_R * 2 + 1) * MAG_CELL, height: (MAG_R * 2 + 1) * MAG_CELL, pointerEvents: "none" }}
              draw={(cx) => {
                const g = pixelGrid();
                if (!g) return;
                const n = g.gridSize, total = n * MAG_CELL, packed = g.packedColors;
                for (let row = 0; row < n; row++) for (let col = 0; col < n; col++) {
                  const idx = row * n + col;
                  cx.fillStyle = packed ? `#${packed.slice(idx * 6, idx * 6 + 6)}` : (g.colors[idx] ?? "#090b10");
                  cx.fillRect(col * MAG_CELL, row * MAG_CELL, MAG_CELL, MAG_CELL);
                }
                cx.strokeStyle = "rgba(255, 255, 255, 0.14)"; cx.lineWidth = 0.5; cx.beginPath();
                for (let i = 1; i < n; i++) { cx.moveTo(i * MAG_CELL, 0); cx.lineTo(i * MAG_CELL, total); cx.moveTo(0, i * MAG_CELL); cx.lineTo(total, i * MAG_CELL); }
                cx.stroke();
                const c0 = Math.floor(n / 2) * MAG_CELL;
                cx.strokeStyle = "#000000"; cx.lineWidth = 2; cx.strokeRect(c0 + 0.5, c0 + 0.5, MAG_CELL - 1, MAG_CELL - 1);
                cx.strokeStyle = pal().accent; cx.lineWidth = 1.25; cx.strokeRect(c0 + 1, c0 + 1, MAG_CELL - 2, MAG_CELL - 2);
              }}
            />
          </View>
          <View style={{
            flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 6, paddingVertical: 3.5,
            borderRadius: 6, backgroundColor: pal().surfaceSubtle, borderWidth: 1, borderColor: pal().borderHairline,
          }}>
            <View style={{ width: 11, height: 11, borderRadius: 3.5, backgroundColor: pixelGrid()?.hex ?? "#000000", borderWidth: 1, borderColor: pal().borderStrong }} />
            <Text testID="magnifier-color" style={{ fontFamily: FONT_MONO, fontSize: colorFormat() === "rgb" ? 9.5 : 10.5, fontWeight: "600", color: pal().inkPrimary, fontVariant: ["tabular-nums"] }}>
              {formattedColor()}
            </Text>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 1 }}>
            <Text style={{ fontFamily: FONT_MONO, fontSize: 9, color: pal().inkSecondary, fontVariant: ["tabular-nums"] }}>
              {`${Math.round(cursorPos()?.x ?? 0)}, ${Math.round(cursorPos()?.y ?? 0)}`}
            </Text>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
              <View style={{ paddingHorizontal: 4, paddingVertical: 1, borderRadius: 3.5, backgroundColor: pal().surfaceSubtle, borderWidth: 1, borderColor: pal().borderHairline }}>
                <Text style={{ fontFamily: FONT_MONO, fontSize: 8.5, fontWeight: "600", color: pal().inkSecondary }}>C</Text>
              </View>
              <View style={{ paddingHorizontal: 4, paddingVertical: 1, borderRadius: 3.5, backgroundColor: pal().surfaceSubtle, borderWidth: 1, borderColor: pal().borderHairline }}>
                <Text style={{ fontFamily: FONT_MONO, fontSize: 8.5, fontWeight: "600", color: pal().inkSecondary }}>Tab</Text>
              </View>
            </View>
          </View>
        </View>
      </If>

      {/* Bottom-center hover studio keycap bar */}
      <If when={mode() === "hover" && (cursorPos() === null || (cursorPos()?.y ?? 0) < props.session().screenHeight - 96)}>
        {() => {
          const isGif = props.initialAction === "gif";
          const barW = isGif ? 360 : 464;
          const kbdChip = (cap: string, desc: string) => (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
              <View style={{
                paddingHorizontal: 5.5, paddingVertical: 1.5, borderRadius: 4.5,
                backgroundColor: pal().surfaceSubtle, borderWidth: 1, borderColor: pal().borderStrong,
                borderBottomWidth: 1.5,
              }}>
                <Text style={{ fontFamily: FONT_MONO, fontSize: 10, fontWeight: "600", color: pal().inkPrimary }}>{cap}</Text>
              </View>
              <Text style={{ fontSize: 11.5, fontWeight: "500", color: pal().inkSecondary }}>{desc}</Text>
            </View>
          );
          return (
            <View style={{
              position: "absolute", top: Math.max(64, props.session().screenHeight - 62),
              left: Math.max(16, (props.session().screenWidth - barW) / 2), width: barW, zIndex: 40,
              paddingHorizontal: 14, paddingVertical: 8, borderRadius: 99, backgroundColor: pal().surfaceDock,
              borderWidth: 1, borderColor: pal().borderStrong, boxShadow: pal().shadowDock,
              flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 12, pointerEvents: "none",
            }}>
              {isGif ? (
                <>
                  <View style={{ width: 7, height: 7, borderRadius: 99, backgroundColor: "#ff3b30" }} />
                  <Text style={{ fontSize: 11.5, fontWeight: "500", color: pal().inkPrimary }}>{t().hintGifStart}</Text>
                  <View style={{ width: 1, height: 12, backgroundColor: pal().borderHairline }} />
                  {kbdChip("Esc", t().hintExit)}
                </>
              ) : (
                <>
                  {kbdChip("Click", t().hintClickWin)}
                  {kbdChip("Drag", t().hintDrag)}
                  {kbdChip("F", t().hintFullscreen)}
                  {kbdChip("C", t().hintPick)}
                  {kbdChip("Esc", t().hintExit)}
                </>
              )}
            </View>
          );
        }}
      </If>
    </View>
  );
}
