import {
  accentColor,
  Clipboard,
  colorScheme,
  computed,
  effect,
  locale,
  mount,
  platform,
  setColorScheme,
  signal,
  Storage,
} from "nsh";
import {
  Application,
  displays,
  GlobalShortcut,
  isAvailable as desktopAvailable,
  Menu,
  openPath,
  revealPath,
  Tray,
  Window,
  type WindowRef,
} from "nsh/desktop";
import { promptForUpdate, shellInfo } from "nsh/updater";
import { ScreenCapture } from "vonono-native";
import trayIcon from "./assets/tray-icon.svg";
import { ABOUT_WIN_HEIGHT, ABOUT_WIN_WIDTH, AboutWindow } from "./src/AboutWindow";
import { defaultCapturePrefs, mosaicBlockForWidth } from "./src/annotate";
import { CaptureOverlay } from "./src/CaptureOverlay";
import { composeAnnotated } from "./src/compose";
import { GIF_WIN_HEIGHT, GIF_WIN_WIDTH, type GifRecordState, GifRecordWindow } from "./src/GifRecordWindow";
import {
  HISTORY_PREVIEW_WIN_HEIGHT,
  HISTORY_PREVIEW_WIN_WIDTH,
  HISTORY_WIN_HEIGHT,
  HISTORY_WIN_WIDTH,
  HistoryPreviewWindow,
  HistoryWindow,
} from "./src/HistoryWindow";
import { getStrings, resolveLanguage } from "./src/i18n";
import { OCR_WIN_HEIGHT, OCR_WIN_WIDTH, OcrResultWindow, type OcrSheetState } from "./src/OcrResultWindow";
import { ONBOARDING_WIN_HEIGHT, ONBOARDING_WIN_WIDTH, OnboardingWindow } from "./src/OnboardingWindow";
import { PIN_BAR_HEIGHT, PIN_MIN_WIDTH, PinWindow } from "./src/PinWindow";
import { PreferencesWindow } from "./src/PreferencesWindow";
import { computeRegionFrameBounds, RegionFrameWindow } from "./src/RegionFrameWindow";
import {
  SCROLL_PREVIEW_PAD,
  SCROLL_PREVIEW_WIN_WIDTH,
  SCROLL_WIN_HEIGHT,
  SCROLL_WIN_WIDTH,
  type ScrollCaptureStats,
  ScrollCaptureWindow,
  ScrollPreviewWindow,
} from "./src/ScrollCaptureWindow";
import {
  DEFAULT_ANNOTATION_COLORS,
  formatHotkeyLabel,
  isValidColorMode,
  isValidThemeStyle,
  migrateLegacyAppearance,
  resolveThemePalette,
  type SystemAccentColors,
} from "./src/theme";
import { sanitizeToolbarItems } from "./src/toolbarConfig";
import {
  ALL_TOOLBAR_KEYS,
  type Annotation,
  type AppSettings,
  type CaptureHistoryItem,
  type CapturePreferences,
  type CaptureSession,
  type ExportStyle,
  type LanguageMode,
  type LastActionInfo,
  type MosaicRegion,
  type OcrResultPayload,
  type Rect,
  type ToolbarToggleKey,
  type WindowBound,
} from "./src/types";

const SETTINGS_KEY = "vonono.settings.v1";
const ONBOARDING_KEY = "tri.onboarded.v1";

interface NativeCapturePayload {
  ok: boolean;
  imagePath?: string;
  imageUrl?: string;
  pixelWidth?: number;
  pixelHeight?: number;
  displayX?: number;
  displayY?: number;
  displayWidth?: number;
  displayHeight?: number;
  scaleFactor?: number;
  windows: WindowBound[];
  error?: string;
}
interface NativeCropPayload { ok: boolean; copied?: boolean; dataUrl?: string; savedPath?: string; pixelWidth?: number; pixelHeight?: number; error?: string }
interface NativeScrollStepPayload { ok: boolean; sessionId?: string; appended: boolean; direction?: "down" | "up" | "none"; totalWidth: number; totalHeight: number; frameCount: number; previewUrl?: string; error?: string }
interface NativeScrollFinishPayload { ok: boolean; dataUrl?: string; savedPath?: string; fileUrl?: string; pixelWidth: number; pixelHeight: number; error?: string }
interface NativeGifStartPayload { ok: boolean; fps: number; maxSeconds: number; error?: string }
interface NativeGifFinishPayload { ok: boolean; savedPath?: string; fileUrl?: string; sizeBytes: number; durationMs: number; width: number; height: number; copiedFile: boolean; error?: string }
interface NativeGifPollPayload { done: boolean; result?: NativeGifFinishPayload }
interface NativeHistoryListPayload { ok: boolean; items: CaptureHistoryItem[]; error?: string }
interface NativeHistoryDataPayload { ok: boolean; item?: CaptureHistoryItem; dataUrl?: string; error?: string }

const HEX6_RE = /^#[0-9a-fA-F]{6}$/;
const safeClose = (win: WindowRef | null) => { if (win) { try { win.close(); } catch { /* ignore */ } } };
const primaryDisplay = () => { const all = displays(); return all.find((d) => d.primary) ?? all[0]; };
const isValidLang = (v: unknown): v is LanguageMode => v === "system" || v === "zh" || v === "en";
const getInitialSaveDir = () => { try { return ScreenCapture.defaultSaveDir(); } catch { return "~/Pictures/TRI"; } };

function clampHudPos(r: Rect, hudW: number, hudH: number, ox: number, oy: number, sw: number, sh: number) {
  const m = 12;
  let y = r.y + r.height + 12;
  if (y + hudH > oy + sh - m) {
    const above = r.y - hudH - 12;
    y = above >= oy + m ? above : Math.max(oy + m, oy + sh - hudH - m);
  }
  const x = Math.max(ox + m, Math.min(ox + sw - hudW - m, r.x + Math.round((r.width - hudW) / 2)));
  return { x: Math.round(x), y: Math.round(y) };
}

function sanitizeCustomColors(raw: unknown): string[] {
  if (!Array.isArray(raw) || raw.length !== 5) return [...DEFAULT_ANNOTATION_COLORS];
  return raw.map((c, i) => (typeof c === "string" && HEX6_RE.test(c.trim()) ? c.trim().toLowerCase() : DEFAULT_ANNOTATION_COLORS[i]));
}

function sanitizeCapturePrefs(raw: unknown): CapturePreferences {
  const def = defaultCapturePrefs();
  if (!raw || typeof raw !== "object") return def;
  const p = raw as Partial<CapturePreferences>;
  const validShape = (v: unknown) => v === "triangle" || v === "rect" || v === "circle";
  return {
    cornerRadius: typeof p.cornerRadius === "number" && Number.isFinite(p.cornerRadius) && p.cornerRadius >= 0 ? Math.min(120, Math.round(p.cornerRadius)) : def.cornerRadius,
    toolSizes: { ...def.toolSizes, ...(p.toolSizes && typeof p.toolSizes === "object" ? p.toolSizes : {}) },
    annotColor: typeof p.annotColor === "string" && HEX6_RE.test(p.annotColor.trim()) ? p.annotColor.trim().toLowerCase() : def.annotColor,
    shapeKind: validShape(p.shapeKind) ? p.shapeKind : def.shapeKind,
    spotlightShape: validShape(p.spotlightShape) ? p.spotlightShape : def.spotlightShape,
    numberStyle: p.numberStyle === "numeric" || p.numberStyle === "lower" || p.numberStyle === "upper" || p.numberStyle === "roman" ? p.numberStyle : def.numberStyle,
    selectedEmoji: typeof p.selectedEmoji === "string" && p.selectedEmoji.length > 0 ? p.selectedEmoji : def.selectedEmoji,
    recentEmojis: Array.isArray(p.recentEmojis) && p.recentEmojis.length > 0 ? p.recentEmojis.filter((e): e is string => typeof e === "string" && e.length > 0).slice(0, 8) : def.recentEmojis,
    mosaicMode: p.mosaicMode === "blur" ? "blur" : "mosaic",
    mosaicRadius: typeof p.mosaicRadius === "number" && Number.isFinite(p.mosaicRadius) && p.mosaicRadius >= 0 ? Math.min(40, Math.round(p.mosaicRadius)) : def.mosaicRadius,
  };
}

const FLOATING_OVERLAY_OPTS = {
  kind: "overlay" as const, frame: "none" as const, level: "floating" as const, focusable: false, activate: false,
  pointerEvents: "none" as const, transparent: true, shadow: false, resizable: false, movable: false, workspaces: "all" as const,
};
const FLOATING_PANEL_OPTS = {
  kind: "panel" as const, frame: "none" as const, level: "floating" as const, focusable: true, activate: false,
  transparent: true, shadow: false, resizable: false, movable: true, closeOnEscape: false, workspaces: "all" as const,
};

function App() {
  const settings = signal<AppSettings>({
    colorMode: "system", themeStyle: "classic", language: "system",
    hotkey: "mod+shift+a", recordHotkey: "mod+shift+r", historyHotkey: "mod+shift+h",
    saveDir: getInitialSaveDir(), doubleClickCopy: true, toolbarItems: [...ALL_TOOLBAR_KEYS],
    customColors: [...DEFAULT_ANNOTATION_COLORS], capturePrefs: defaultCapturePrefs(),
  });

  const prefsOpen = signal(true);
  const historyItems = signal<CaptureHistoryItem[]>([]);
  const captureSession = signal<CaptureSession | null>(null);
  const hasPermission = signal(true);
  const hotkeyRegistered = signal(true);
  const recordHotkeyRegistered = signal(true);
  const historyHotkeyRegistered = signal(true);
  const recordingHotkey = signal(false);
  const lastAction = signal<LastActionInfo | null>(null);
  const checkingUpdate = signal(false);
  const updateMessage = signal<string | null>(null);
  const hoveredHistoryItem = signal<CaptureHistoryItem | null>(null);

  let captureWinRef: WindowRef | null = null, historyWinRef: WindowRef | null = null;
  let historyPreviewWinRef: WindowRef | null = null, aboutWinRef: WindowRef | null = null;
  let onboardingWinRef: WindowRef | null = null;
  let ocrWinRef: WindowRef | null = null, scrollFrameWin: WindowRef | null = null;
  let lastHotkeyFireAt = 0;
  let scrollHudWin: WindowRef | null = null, scrollPreviewWin: WindowRef | null = null;
  let gifFrameWin: WindowRef | null = null, gifHudWin: WindowRef | null = null;
  let scrollTimer: ReturnType<typeof setInterval> | null = null;
  let gifTimer: ReturnType<typeof setInterval> | null = null;
  let gifPollTimer: ReturnType<typeof setInterval> | null = null;
  let ocrPollTimer: ReturnType<typeof setInterval> | null = null;
  let ocrSecTimer: ReturnType<typeof setInterval> | null = null;
  let trimMemoryTimer: ReturnType<typeof setTimeout> | null = null;
  let trimMemoryFollowupTimer: ReturnType<typeof setTimeout> | null = null;
  let trimMemoryFinalTimer: ReturnType<typeof setTimeout> | null = null;
  let activeScrollId: string | null = null;
  let captureOrigin = { x: 0, y: 0 }, captureScreenSize = { width: 1440, height: 900 };
  let capturePending = false, restorePrefsAfterCapture = false, nextPinId = 1;
  let lastPreviewX: number | null = null, lastPreviewY: number | null = null;
  let cachedHistScreen = { x: 0, y: 0, w: 1440, h: 900 };
  let cachedHistOrigin: { x: number; y: number } | null = null;
  const pinWins = new Map<string, WindowRef>();
  const pinClickThroughMap = new Map<string, { sig: ReturnType<typeof signal<boolean>>; win: WindowRef }>();
  const clickThroughPinCount = signal<number>(0);

  const syncClickThroughCount = () => {
    let n = 0;
    for (const entry of pinClickThroughMap.values()) {
      if (entry.sig()) n += 1;
    }
    clickThroughPinCount.set(n);
  };

  const unlockAllClickThroughPins = () => {
    let unlocked = 0;
    for (const entry of pinClickThroughMap.values()) {
      if (entry.sig()) {
        entry.sig.set(false);
        try { entry.win.set({ pointerEvents: "auto" }); } catch { /* ignore */ }
        unlocked += 1;
      }
    }
    syncClickThroughCount();
    if (unlocked > 0) lastAction.set({ kind: "info", message: strings().msgPinsUnlocked(unlocked) });
  };

  try {
    if (typeof process !== "undefined" && process.cacheDir) {
      ScreenCapture.setCacheDir(process.cacheDir);
    }
    ScreenCapture.configureMemoryBudget();
  } catch { /* non-native test */ }
  const scheduleTrimMemory = (delayMs = 200) => {
    if (trimMemoryTimer) clearTimeout(trimMemoryTimer);
    if (trimMemoryFollowupTimer) clearTimeout(trimMemoryFollowupTimer);
    if (trimMemoryFinalTimer) clearTimeout(trimMemoryFinalTimer);
    const runTrim = () => {
      try { ScreenCapture.trimMemory(!captureSession()); } catch { /* non-native test */ }
    };
    trimMemoryTimer = setTimeout(() => {
      trimMemoryTimer = null;
      runTrim();
    }, delayMs);
    trimMemoryFollowupTimer = setTimeout(() => {
      trimMemoryFollowupTimer = null;
      runTrim();
    }, Math.max(delayMs + 1300, 1500));
    trimMemoryFinalTimer = setTimeout(() => {
      trimMemoryFinalTimer = null;
      runTrim();
    }, Math.max(delayMs + 3800, 4000));
  };

  const refreshHistory = () => {
    try {
      const p = JSON.parse(ScreenCapture.listHistory()) as NativeHistoryListPayload;
      if (p.ok) historyItems.set(p.items ?? []);
    } catch { /* headless */ }
  };
  const recordHistoryPng = (kind: "screenshot" | "scroll", dataUrl: string, w: number, h: number, label: string) => {
    try {
      ScreenCapture.recordHistoryDataUrlAsync(kind, dataUrl, Math.round(w), Math.round(h), label);
      if (historyWinRef) setTimeout(refreshHistory, 180);
    } catch { /* ignore */ }
  };
  const recordHistoryFile = (kind: "screenshot" | "scroll" | "gif", filePath: string, w: number, h: number, label: string, sync = false) => {
    try {
      if (sync) {
        ScreenCapture.recordHistoryFile(kind, filePath, Math.round(w), Math.round(h), label);
      } else {
        ScreenCapture.recordHistoryFileAsync(kind, filePath, Math.round(w), Math.round(h), label);
      }
      if (historyWinRef) setTimeout(refreshHistory, sync ? 0 : 180);
    } catch { /* ignore */ }
  };

  try { hasPermission.set(ScreenCapture.hasScreenPermission()); } catch { hasPermission.set(true); }

  void (async () => {
    try {
      const raw = await Storage.getItem(SETTINGS_KEY);
      if (!raw) return;
      const p = JSON.parse(raw) as Partial<AppSettings> & { appearance?: unknown };
      const mig = !p.colorMode && !p.themeStyle && p.appearance !== undefined ? migrateLegacyAppearance(p.appearance) : null;
      const str = (v: unknown, fb: string) => (typeof v === "string" && v.length > 0 ? v : fb);
      const nextSettings: AppSettings = {
        ...settings(),
        colorMode: isValidColorMode(p.colorMode) ? p.colorMode : (mig?.colorMode ?? settings().colorMode),
        themeStyle: isValidThemeStyle(p.themeStyle) ? p.themeStyle : (mig?.themeStyle ?? settings().themeStyle),
        language: isValidLang(p.language) ? p.language : settings().language,
        hotkey: str(p.hotkey, settings().hotkey),
        recordHotkey: str(p.recordHotkey, settings().recordHotkey),
        historyHotkey: str(p.historyHotkey, settings().historyHotkey),
        saveDir: str(p.saveDir, settings().saveDir),
        doubleClickCopy: typeof p.doubleClickCopy === "boolean" ? p.doubleClickCopy : settings().doubleClickCopy,
        toolbarItems: p.toolbarItems ? sanitizeToolbarItems(p.toolbarItems) : settings().toolbarItems,
        customColors: p.customColors ? sanitizeCustomColors(p.customColors) : settings().customColors,
        capturePrefs: p.capturePrefs ? sanitizeCapturePrefs(p.capturePrefs) : settings().capturePrefs,
      };
      settings.set(nextSettings);
      setColorScheme(nextSettings.colorMode);
    } catch { /* ignore invalid stored payload */ }
  })();

  const saveSettings = (next: AppSettings) => {
    const prevMode = settings().colorMode;
    settings.set(next);
    if (next.colorMode !== prevMode) setColorScheme(next.colorMode);
    void Storage.setItem(SETTINGS_KEY, JSON.stringify(next)).catch(() => {});
  };
  const patchSettings = (patch: Partial<AppSettings>) => saveSettings({ ...settings(), ...patch });

  const setCustomColor = (index: number, hex: string) => {
    if (index < 0 || index >= 5) return;
    const next = [...settings().customColors], prevHex = next[index];
    next[index] = hex.toLowerCase();
    const prefs = settings().capturePrefs;
    patchSettings({
      customColors: next,
      capturePrefs: prefs.annotColor.toLowerCase() === prevHex?.toLowerCase() ? { ...prefs, annotColor: hex.toLowerCase() } : prefs,
    });
  };
  const updateCapturePrefs = (patch: Partial<CapturePreferences>) => {
    const cur = settings().capturePrefs;
    patchSettings({ capturePrefs: { ...cur, ...patch, toolSizes: patch.toolSizes ? { ...cur.toolSizes, ...patch.toolSizes } : cur.toolSizes } });
  };
  const toggleToolbarItem = (key: ToolbarToggleKey) => {
    const cur = settings().toolbarItems;
    patchSettings({ toolbarItems: cur.includes(key) ? cur.filter((k) => k !== key) : ALL_TOOLBAR_KEYS.filter((k) => cur.includes(k) || k === key) });
  };

  const resolvedLang = computed(() => resolveLanguage(settings().language, locale()));
  const strings = computed(() => getStrings(resolvedLang()));
  const systemAccent = computed<SystemAccentColors | null>(() => {
    const hex = accentColor();
    return hex ? { light: hex, dark: hex } : null;
  });

  const palette = computed(() => resolveThemePalette(settings().colorMode, settings().themeStyle, colorScheme(), systemAccent()));
  const restorePrefsIfNeeded = () => { if (restorePrefsAfterCapture) { restorePrefsAfterCapture = false; prefsOpen.set(true); } };
  const currentAppVersion = () => { try { return shellInfo()?.version || "1.2.0"; } catch { return "1.2.0"; } };

  const handleCheckForUpdates = async () => {
    if (checkingUpdate()) return;
    checkingUpdate.set(true); updateMessage.set(null);
    const ver = currentAppVersion();
    try {
      await promptForUpdate({ locale: resolvedLang() === "zh" ? "zh-CN" : "en", quiet: false });
      let packaged = false;
      try { packaged = Boolean(shellInfo()?.version); } catch { /* ignore */ }
      if (packaged) updateMessage.set(strings().aboutUpToDateHint(ver));
    } catch (err) {
      const msg = strings().errUpdateCheck(String(err));
      updateMessage.set(msg); lastAction.set({ kind: "error", message: msg });
    } finally { checkingUpdate.set(false); }
  };

  const openAboutWindow = () => {
    if (aboutWinRef) { try { aboutWinRef.focus(); return; } catch { aboutWinRef = null; } }
    aboutWinRef = Window.open(
      () => <AboutWindow version={currentAppVersion()} palette={palette} strings={strings} checkingUpdate={checkingUpdate} updateMessage={updateMessage} onCheckUpdates={() => void handleCheckForUpdates()} onClose={() => { safeClose(aboutWinRef); aboutWinRef = null; }} />,
      {
        id: "about", title: strings().trayAbout, kind: "normal", frame: "default", level: "floating",
        focusable: true, activate: true, resizable: false, minimizable: false, maximizable: false,
        movable: true, closeOnEscape: true, defaultPosition: "center", defaultSize: { width: ABOUT_WIN_WIDTH, height: ABOUT_WIN_HEIGHT },
      },
    );
    aboutWinRef.on("close", () => { aboutWinRef = null; scheduleTrimMemory(200); });
  };

  const cleanupSessionState = () => {
    const cur = captureSession();
    if (cur) { ScreenCapture.cleanupCapture(cur.imagePath); captureSession.set(null); }
    captureWinRef = null; scheduleTrimMemory(200);
  };
  const closeCapture = (shouldRestore = true) => {
    const win = captureWinRef; captureWinRef = null;
    safeClose(win); cleanupSessionState();
    if (shouldRestore) restorePrefsIfNeeded();
  };

  const mosaicsJsonOf = (annotations: Annotation[]) => {
    const regions: MosaicRegion[] = annotations
      .filter((a) => a.tool === "mosaic")
      .map((a) => ({
        x: Math.min(a.x1, a.x2), y: Math.min(a.y1, a.y2),
        width: Math.abs(a.x2 - a.x1), height: Math.abs(a.y2 - a.y1),
        block: mosaicBlockForWidth(a.lineWidth), mode: a.mosaicMode ?? "mosaic", radius: a.mosaicRadius ?? 0,
      }))
      .filter((r) => r.width >= 1 && r.height >= 1);
    return regions.length ? JSON.stringify(regions) : "";
  };

  const cropAndCompose = async (cur: CaptureSession, rect: Rect, annotations: Annotation[], style: ExportStyle) => {
    const res = JSON.parse(ScreenCapture.cropToDataUrl(cur.imagePath, rect.x, rect.y, rect.width, rect.height, cur.screenWidth, cur.screenHeight, mosaicsJsonOf(annotations))) as NativeCropPayload;
    if (!res.ok || !res.dataUrl) throw new Error(res.error || strings().errCropFailed);
    return composeAnnotated(res.dataUrl, rect.width, rect.height, res.pixelWidth ?? rect.width * cur.scaleFactor, annotations, style);
  };

  const detachCaptureWindowForExport = (): CaptureSession | null => {
    const cur = captureSession();
    if (!cur) return null;
    captureSession.set(null);
    const win = captureWinRef; captureWinRef = null;
    safeClose(win);
    return cur;
  };
  const finishExportCleanup = (imagePath: string, shouldRestore = true) => {
    ScreenCapture.cleanupCapture(imagePath);
    scheduleTrimMemory(200);
    if (shouldRestore) restorePrefsIfNeeded();
  };

  const handleCopy = async (rect: Rect, annotations: Annotation[], style: ExportStyle) => {
    const cur = detachCaptureWindowForExport();
    if (!cur) return;
    try {
      const t = strings();
      const hasVectorAnnots = annotations.some((a) => a.tool !== "mosaic");
      if (!hasVectorAnnots) {
        const res = JSON.parse(ScreenCapture.cropCopyFast(
          cur.imagePath, rect.x, rect.y, rect.width, rect.height,
          cur.screenWidth, cur.screenHeight, style.cornerRadius, mosaicsJsonOf(annotations), t.historyNoteClipboard,
        )) as NativeCropPayload;
        if (!res.ok) throw new Error(res.error || t.errCropFailed);
        if (!res.copied && res.dataUrl) await Clipboard.writeImage(res.dataUrl);
        if (historyWinRef) setTimeout(refreshHistory, 180);
        lastAction.set({ kind: "copy", message: t.msgCopied(Math.round(rect.width), Math.round(rect.height), style.cornerRadius) });
      } else {
        const composed = await cropAndCompose(cur, rect, annotations, style);
        await Clipboard.writeImage(composed.dataUrl);
        recordHistoryPng("screenshot", composed.dataUrl, composed.width, composed.height, t.historyNoteClipboard);
        lastAction.set({ kind: "copy", message: t.msgCopied(composed.width, composed.height, style.cornerRadius) });
      }
    } catch (err) {
      console.error("[TRI] copy failed:", err);
      lastAction.set({ kind: "error", message: strings().errClipboardWrite(String(err)) });
    } finally { finishExportCleanup(cur.imagePath); }
  };

  const handleSave = async (rect: Rect, annotations: Annotation[], style: ExportStyle) => {
    const cur = detachCaptureWindowForExport();
    if (!cur) return;
    try {
      const t = strings();
      const hasVectorAnnots = annotations.some((a) => a.tool !== "mosaic");
      let raw: string, outW = Math.round(rect.width), outH = Math.round(rect.height);
      if (hasVectorAnnots) {
        const composed = await cropAndCompose(cur, rect, annotations, style);
        outW = composed.width; outH = composed.height;
        raw = ScreenCapture.saveDataUrlPng(composed.dataUrl, settings().saveDir);
        const res = JSON.parse(raw) as NativeCropPayload;
        if (!res.ok || !res.savedPath) lastAction.set({ kind: "error", message: res.error || t.errSavePng });
        else { recordHistoryFile("screenshot", res.savedPath, outW, outH, t.historyNoteSavedPng); lastAction.set({ kind: "save", message: t.msgSavedPng(outW, outH), path: res.savedPath }); }
      } else {
        raw = ScreenCapture.cropSaveFast(
          cur.imagePath, rect.x, rect.y, rect.width, rect.height,
          cur.screenWidth, cur.screenHeight, style.cornerRadius, settings().saveDir, mosaicsJsonOf(annotations), t.historyNoteSavedPng,
        );
        const res = JSON.parse(raw) as NativeCropPayload;
        if (!res.ok || !res.savedPath) lastAction.set({ kind: "error", message: res.error || t.errSavePng });
        else { if (historyWinRef) setTimeout(refreshHistory, 180); lastAction.set({ kind: "save", message: t.msgSavedPng(outW, outH), path: res.savedPath }); }
      }
    } catch (err) {
      console.error("[TRI] save failed:", err);
      lastAction.set({ kind: "error", message: strings().errSaveFailed(String(err)) });
    } finally { finishExportCleanup(cur.imagePath); }
  };

  const openPinWindow = (
    opts: { imageSrc: string; filePath?: string; tempFilePath?: string; fallbackDataUrl?: string },
    width: number, height: number, pinX: number, pinY: number, cornerRadius: number,
  ) => {
    const pinId = `pin-${nextPinId++}`;
    const scale = Math.min(1, Math.max(320, captureScreenSize.width - 80) / Math.max(1, width), Math.max(320, captureScreenSize.height - 120) / Math.max(1, height));
    const displayW = Math.max(48, Math.round(width * scale)), displayH = Math.max(48, Math.round(height * scale));
    const copyPinnedImage = async () => {
      if (opts.filePath) {
        if (ScreenCapture.copyImageFileToClipboard(opts.filePath)) { scheduleTrimMemory(250); return; }
        const p = JSON.parse(ScreenCapture.readFileDataUrl(opts.filePath)) as { ok?: boolean; dataUrl?: string };
        if (p.ok && p.dataUrl) { await Clipboard.writeImage(p.dataUrl); scheduleTrimMemory(250); return; }
      }
      if (opts.fallbackDataUrl) await Clipboard.writeImage(opts.fallbackDataUrl);
    };
    const clickThrough = signal<boolean>(false);
    let pinWin: WindowRef | null = null;
    const toggleClickThrough = () => {
      const next = !clickThrough();
      clickThrough.set(next);
      try { pinWin?.set({ pointerEvents: next ? "none" : "auto" }); } catch { /* ignore */ }
      syncClickThroughCount();
      if (next) lastAction.set({ kind: "info", message: strings().msgPinClickThroughOn });
    };
    pinWin = Window.open(
      () => (
        <PinWindow
          imageSrc={opts.imageSrc} dataUrl={opts.fallbackDataUrl} onCopyImage={copyPinnedImage}
          width={displayW} height={displayH} cornerRadius={cornerRadius}
          clickThrough={clickThrough} onToggleClickThrough={toggleClickThrough}
          onOcrPin={opts.filePath ? () => openOcrSheetFromAsyncStart(() => ScreenCapture.startOcrImageFileAsync(opts.filePath!)) : undefined}
          palette={palette} strings={strings}
          onResize={(w, h) => pinWin?.setBounds({ size: { width: w, height: h } })}
          onClose={() => pinWin?.close()}
        />
      ),
      {
        ...FLOATING_PANEL_OPTS, id: pinId, activate: true, closeOnEscape: true,
        defaultPosition: { x: pinX, y: pinY }, defaultSize: { width: Math.max(PIN_MIN_WIDTH, displayW), height: displayH + PIN_BAR_HEIGHT },
      },
    );
    pinWins.set(pinId, pinWin);
    pinClickThroughMap.set(pinId, { sig: clickThrough, win: pinWin });
    pinWin.on("close", () => {
      pinWins.delete(pinId);
      pinClickThroughMap.delete(pinId);
      syncClickThroughCount();
      if (opts.tempFilePath) { try { ScreenCapture.cleanupTempPin(opts.tempFilePath); } catch { /* ignore */ } }
      scheduleTrimMemory(200);
    });
  };

  const openPinFromDataUrl = (dataUrl: string, width: number, height: number, pinX: number, pinY: number, cornerRadius: number) => {
    try {
      const saved = JSON.parse(ScreenCapture.saveTempPin(dataUrl)) as { ok?: boolean; filePath?: string; fileUrl?: string };
      if (saved.ok && saved.filePath && saved.fileUrl) {
        openPinWindow({ imageSrc: saved.fileUrl, filePath: saved.filePath, tempFilePath: saved.filePath }, width, height, pinX, pinY, cornerRadius);
        return;
      }
    } catch { /* fallback */ }
    openPinWindow({ imageSrc: dataUrl, fallbackDataUrl: dataUrl }, width, height, pinX, pinY, cornerRadius);
  };

  const handlePin = async (rect: Rect, annotations: Annotation[], style: ExportStyle) => {
    const cur = detachCaptureWindowForExport();
    if (!cur) return;
    try {
      const composed = await cropAndCompose(cur, rect, annotations, style);
      const pinX = Math.round(captureOrigin.x + rect.x), pinY = Math.round(captureOrigin.y + rect.y);
      const t = strings();
      recordHistoryPng("screenshot", composed.dataUrl, composed.width, composed.height, t.historyNotePin);
      openPinFromDataUrl(composed.dataUrl, composed.width, composed.height, pinX, pinY, style.cornerRadius);
      lastAction.set({ kind: "info", message: t.msgPinned(composed.width, composed.height) });
    } catch (err) {
      console.error("[TRI] pin failed:", err);
      lastAction.set({ kind: "error", message: strings().errPinFailed(String(err)) });
    } finally { finishExportCleanup(cur.imagePath); }
  };

  // --- Scrolling Long Screenshot ---
  const closeScrollWindows = () => {
    if (scrollTimer) { clearInterval(scrollTimer); scrollTimer = null; }
    safeClose(scrollFrameWin); safeClose(scrollHudWin); safeClose(scrollPreviewWin);
    scrollFrameWin = scrollHudWin = scrollPreviewWin = null;
    scheduleTrimMemory(220);
  };

  const handleStartScrollCapture = (rect: Rect) => {
    const scaleFactor = captureSession()?.scaleFactor ?? 2;
    const sx = Math.round(captureOrigin.x + rect.x), sy = Math.round(captureOrigin.y + rect.y);
    const sw = Math.round(rect.width), sh = Math.round(rect.height);
    closeCapture(false); closeScrollWindows();

    setTimeout(() => {
      const startRes = JSON.parse(ScreenCapture.startScrollCapture(sx, sy, sw, sh)) as NativeScrollStepPayload;
      if (!startRes.ok || !startRes.sessionId) { lastAction.set({ kind: "error", message: startRes.error || strings().errScrollStart }); return; }
      activeScrollId = startRes.sessionId;
      let stepping = false;
      const stats = signal<ScrollCaptureStats>({
        totalWidth: startRes.totalWidth, totalHeight: startRes.totalHeight, frameCount: startRes.frameCount,
        previewUrl: startRes.previewUrl ?? null, busy: false, statusText: strings().scrollPromptInitial,
      });

      const cancelScroll = () => {
        const id = activeScrollId; activeScrollId = null;
        closeScrollWindows();
        if (id) ScreenCapture.cancelScrollCapture(id);
        restorePrefsIfNeeded();
      };

      const finishScroll = async (mode: "copy" | "save" | "pin") => {
        const id = activeScrollId;
        if (!id || stats().busy) return;
        const t = strings();
        stats.update((s) => ({ ...s, busy: true, statusText: t.scrollStitching }));
        activeScrollId = null;
        if (scrollTimer) { clearInterval(scrollTimer); scrollTimer = null; }
        try {
          const res = JSON.parse(ScreenCapture.finishScrollCapture(id, mode === "save" ? settings().saveDir : "")) as NativeScrollFinishPayload;
          closeScrollWindows(); restorePrefsIfNeeded();
          if (!res.ok || (!res.savedPath && !res.dataUrl)) { lastAction.set({ kind: "error", message: res.error || t.errScrollFinish }); return; }
          const lw = Math.round(res.pixelWidth / scaleFactor), lh = Math.round(res.pixelHeight / scaleFactor);
          if (mode === "copy") {
            if (res.savedPath) {
              let copied = ScreenCapture.copyImageFileToClipboard(res.savedPath);
              if (!copied) {
                const p = JSON.parse(ScreenCapture.readFileDataUrl(res.savedPath)) as { ok?: boolean; dataUrl?: string };
                if (p.ok && p.dataUrl) { await Clipboard.writeImage(p.dataUrl); copied = true; }
              }
              if (!copied && res.dataUrl) await Clipboard.writeImage(res.dataUrl);
              recordHistoryFile("scroll", res.savedPath, lw, lh, t.historyNoteScroll, true);
              ScreenCapture.cleanupTempPin(res.savedPath);
            } else if (res.dataUrl) {
              await Clipboard.writeImage(res.dataUrl);
              recordHistoryPng("scroll", res.dataUrl, lw, lh, t.historyNoteScroll);
            }
            scheduleTrimMemory(200);
            lastAction.set({ kind: "copy", message: t.msgScrollCopied(res.pixelWidth, res.pixelHeight) });
          } else if (mode === "save" && res.savedPath) {
            recordHistoryFile("scroll", res.savedPath, lw, lh, t.historyNoteScroll);
            scheduleTrimMemory(200);
            lastAction.set({ kind: "save", message: t.msgScrollSaved(res.pixelWidth, res.pixelHeight), path: res.savedPath });
          } else if (mode === "pin") {
            if (res.savedPath && res.fileUrl) {
              recordHistoryFile("scroll", res.savedPath, lw, lh, t.historyNoteScroll);
              openPinWindow({ imageSrc: res.fileUrl, filePath: res.savedPath, tempFilePath: res.savedPath }, lw, lh, sx, sy, 0);
            } else if (res.dataUrl) {
              recordHistoryPng("scroll", res.dataUrl, lw, lh, t.historyNoteScroll);
              openPinFromDataUrl(res.dataUrl, lw, lh, sx, sy, 0);
            }
            scheduleTrimMemory(200);
            lastAction.set({ kind: "info", message: t.msgScrollPinned(lw, lh) });
          }
        } catch (err) {
          closeScrollWindows(); lastAction.set({ kind: "error", message: strings().errScrollExport(String(err)) });
        }
      };

      const scrollFrame = computeRegionFrameBounds(sx, sy, sw, sh, captureOrigin.x, captureOrigin.y, captureScreenSize.width, captureScreenSize.height);
      const scrollLevel = scrollFrame.touchesMenuBar ? ("aboveDock" as const) : ("floating" as const);
      scrollFrameWin = Window.open(
        () => <RegionFrameWindow width={scrollFrame.width} height={scrollFrame.height} mode="scroll" isFullscreen={scrollFrame.isFullscreen} palette={palette} />,
        {
          ...FLOATING_OVERLAY_OPTS, id: "scroll-frame", level: scrollLevel,
          defaultPosition: { x: scrollFrame.x, y: scrollFrame.y },
          defaultSize: { width: scrollFrame.width, height: scrollFrame.height },
        },
      );
      scrollHudWin = Window.open(
        () => <ScrollCaptureWindow stats={stats} palette={palette} strings={strings} onFinishCopy={() => finishScroll("copy")} onFinishSave={() => finishScroll("save")} onFinishPin={() => finishScroll("pin")} onCancel={cancelScroll} />,
        {
          ...FLOATING_PANEL_OPTS, id: "scroll-hud", level: scrollLevel,
          defaultPosition: clampHudPos({ x: sx, y: sy, width: sw, height: sh }, SCROLL_WIN_WIDTH, SCROLL_WIN_HEIGHT, captureOrigin.x, captureOrigin.y, captureScreenSize.width, captureScreenSize.height),
          defaultSize: { width: SCROLL_WIN_WIDTH, height: SCROLL_WIN_HEIGHT },
        },
      );
      const previewPanelH = Math.max(200, Math.min(sh, captureScreenSize.height - 96));
      const previewWinH = previewPanelH + SCROLL_PREVIEW_PAD * 2;
      let previewX = sx + sw + 8 - SCROLL_PREVIEW_PAD;
      if (previewX + SCROLL_PREVIEW_WIN_WIDTH > captureOrigin.x + captureScreenSize.width - 4) {
        previewX = Math.max(captureOrigin.x + 4, sx - SCROLL_PREVIEW_WIN_WIDTH - 8 + SCROLL_PREVIEW_PAD);
      }
      const previewY = Math.max(captureOrigin.y + 8, Math.min(sy - SCROLL_PREVIEW_PAD, captureOrigin.y + captureScreenSize.height - previewWinH - 8));
      scrollPreviewWin = Window.open(
        () => <ScrollPreviewWindow stats={stats} palette={palette} strings={strings} panelHeight={previewPanelH} />,
        { ...FLOATING_OVERLAY_OPTS, id: "scroll-preview", defaultPosition: { x: previewX, y: previewY }, defaultSize: { width: SCROLL_PREVIEW_WIN_WIDTH, height: previewWinH } },
      );

      scrollTimer = setInterval(() => {
        if (!activeScrollId || stats().busy) return;
        const polled = ScreenCapture.pollScrollStep(activeScrollId);
        if (polled) {
          try {
            const step = JSON.parse(polled) as NativeScrollStepPayload;
            if (step.ok) {
              stats.update((prev) => ({
                ...prev, totalWidth: step.totalWidth, totalHeight: step.totalHeight, frameCount: step.frameCount,
                previewUrl: step.previewUrl ?? prev.previewUrl,
                statusText: step.appended ? (step.direction === "up" ? strings().scrollStitchedUp : strings().scrollStitchedDown) : strings().scrollContinueHint,
                lastDirection: step.appended && (step.direction === "up" || step.direction === "down") ? step.direction : prev.lastDirection,
              }));
            }
          } catch { /* ignore */ }
          stepping = false;
        }
        if (!stepping && activeScrollId) stepping = ScreenCapture.triggerScrollStepAsync(activeScrollId);
      }, 95);
    }, 120);
  };

  // --- Region GIF Recording ---
  const closeGifWindows = () => {
    if (gifTimer) { clearInterval(gifTimer); gifTimer = null; }
    if (gifPollTimer) { clearInterval(gifPollTimer); gifPollTimer = null; }
    safeClose(gifFrameWin); safeClose(gifHudWin);
    gifFrameWin = gifHudWin = null;
    scheduleTrimMemory(220);
  };

  const handleStartGifRecord = (rect: Rect) => {
    const sx = Math.round(captureOrigin.x + rect.x), sy = Math.round(captureOrigin.y + rect.y);
    const sw = Math.round(rect.width), sh = Math.round(rect.height);
    closeCapture(false); closeGifWindows();

    setTimeout(() => {
      const startRes = JSON.parse(ScreenCapture.startGifRecording(sx, sy, sw, sh, 15)) as NativeGifStartPayload;
      if (!startRes.ok) { lastAction.set({ kind: "error", message: startRes.error || strings().errGifStart }); return; }
      const gifState = signal<GifRecordState>({ phase: "recording", elapsedSec: 0 });
      const cancelGif = () => { closeGifWindows(); ScreenCapture.cancelGifRecording(); restorePrefsIfNeeded(); };

      const stopGif = () => {
        if (gifState().phase !== "recording") return;
        if (gifTimer) { clearInterval(gifTimer); gifTimer = null; }
        safeClose(gifFrameWin); gifFrameWin = null;
        gifState.update((s) => ({ ...s, phase: "encoding" }));
        if (!ScreenCapture.stopGifRecordingAsync(settings().saveDir)) {
          closeGifWindows(); lastAction.set({ kind: "error", message: strings().errGifStop }); return;
        }
        gifPollTimer = setInterval(() => {
          try {
            const poll = JSON.parse(ScreenCapture.pollGifEncodeResult()) as NativeGifPollPayload;
            if (!poll.done) return;
            closeGifWindows(); restorePrefsIfNeeded();
            const res = poll.result;
            const t = strings();
            if (!res?.ok || !res.savedPath) { lastAction.set({ kind: "error", message: res?.error || t.errGifExport }); return; }
            console.log("[TRI] gif stop result:", res.ok, res.copiedFile, res.sizeBytes, res.savedPath);
            recordHistoryFile("gif", res.savedPath, res.width, res.height, t.historyNoteGif);
            const kb = Math.max(1, Math.round(res.sizeBytes / 1024));
            const sizeLabel = kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${kb} KB`;
            lastAction.set({
              kind: res.copiedFile ? "copy" : "save",
              message: res.copiedFile ? t.msgGifCopiedSaved(sizeLabel) : t.msgGifSavedNoClip(sizeLabel),
              path: res.savedPath,
            });
          } catch (err) {
            closeGifWindows(); lastAction.set({ kind: "error", message: strings().errGifEncode(String(err)) });
          }
        }, 100);
      };

      gifTimer = setInterval(() => {
        const nextSec = gifState().elapsedSec + 1;
        gifState.update((s) => ({ ...s, elapsedSec: nextSec }));
        if (nextSec >= startRes.maxSeconds) stopGif();
      }, 1000);

      const gifFrame = computeRegionFrameBounds(sx, sy, sw, sh, captureOrigin.x, captureOrigin.y, captureScreenSize.width, captureScreenSize.height);
      const gifLevel = gifFrame.touchesMenuBar ? ("aboveDock" as const) : ("floating" as const);
      gifFrameWin = Window.open(
        () => <RegionFrameWindow width={gifFrame.width} height={gifFrame.height} mode="gif" isFullscreen={gifFrame.isFullscreen} recording={() => gifState().phase === "recording"} palette={palette} />,
        {
          ...FLOATING_OVERLAY_OPTS, id: "gif-frame", level: gifLevel,
          defaultPosition: { x: gifFrame.x, y: gifFrame.y },
          defaultSize: { width: gifFrame.width, height: gifFrame.height },
        },
      );
      gifHudWin = Window.open(() => <GifRecordWindow state={gifState} palette={palette} strings={strings} onStop={stopGif} onCancel={cancelGif} />, {
        ...FLOATING_PANEL_OPTS, id: "gif-hud", level: gifLevel,
        defaultPosition: clampHudPos({ x: sx, y: sy, width: sw, height: sh }, GIF_WIN_WIDTH, GIF_WIN_HEIGHT, captureOrigin.x, captureOrigin.y, captureScreenSize.width, captureScreenSize.height),
        defaultSize: { width: GIF_WIN_WIDTH, height: GIF_WIN_HEIGHT },
      });
    }, 120);
  };

  const clearOcrTimers = () => {
    if (ocrPollTimer) { clearInterval(ocrPollTimer); ocrPollTimer = null; }
    if (ocrSecTimer) { clearInterval(ocrSecTimer); ocrSecTimer = null; }
  };

  const openOcrSheetFromAsyncStart = (startFn: () => boolean) => {
    clearOcrTimers();
    let started = false;
    try {
      started = startFn();
    } catch {
      started = false;
    }

    const ocrState = signal<OcrSheetState>(
      started
        ? { loading: true, elapsedSec: 0, text: "", lineCount: 0, elapsedMs: 0, error: null }
        : { loading: false, elapsedSec: 0, text: "", lineCount: 0, elapsedMs: 0, error: strings().errOcrStart },
    );

    safeClose(ocrWinRef);
    ocrWinRef = Window.open(
      () => (
        <OcrResultWindow
          state={ocrState}
          palette={palette}
          strings={strings}
          onClose={() => {
            clearOcrTimers();
            safeClose(ocrWinRef);
            ocrWinRef = null;
          }}
        />
      ),
      { ...FLOATING_PANEL_OPTS, id: "ocr-result", activate: true, shadow: true, closeOnEscape: true, defaultPosition: "center", defaultSize: { width: OCR_WIN_WIDTH, height: OCR_WIN_HEIGHT } },
    );
    ocrWinRef.on("close", () => { clearOcrTimers(); ocrWinRef = null; scheduleTrimMemory(200); });
    ocrWinRef.focus();

    if (!started) return;

    ocrSecTimer = setInterval(() => {
      ocrState.update((s) => (s.loading ? { ...s, elapsedSec: s.elapsedSec + 1 } : s));
    }, 1000);

    ocrPollTimer = setInterval(() => {
      try {
        const poll = JSON.parse(ScreenCapture.pollOcrResult()) as { done: boolean; result?: OcrResultPayload };
        if (!poll.done) return;
        clearOcrTimers();
        const res = poll.result;
        const t = strings();
        if (!res || !res.ok) {
          const msg = res?.error || t.errOcrFailed;
          ocrState.set({ loading: false, elapsedSec: 0, text: "", lineCount: 0, elapsedMs: res?.elapsedMs ?? 0, error: msg });
          lastAction.set({ kind: "error", message: msg });
          return;
        }
        ocrState.set({ loading: false, elapsedSec: 0, text: res.text, lineCount: res.lineCount, elapsedMs: res.elapsedMs, error: null });
        if (res.text.length > 0) {
          void Clipboard.writeText(res.text).catch(() => {});
          lastAction.set({ kind: "copy", message: t.msgOcrCopied(res.lineCount, res.elapsedMs) });
        } else {
          lastAction.set({ kind: "info", message: t.msgOcrEmpty });
        }
      } catch (err) {
        clearOcrTimers();
        ocrState.set({ loading: false, elapsedSec: 0, text: "", lineCount: 0, elapsedMs: 0, error: strings().errOcrExec(String(err)) });
      }
    }, 25);
  };

  // --- Offline OCR & QR ---
  const handleOcr = (rect: Rect) => {
    const cur = captureSession();
    if (!cur) return;
    const { imagePath, screenWidth, screenHeight } = cur;
    // Start cropping & out-of-process Vision OCR BEFORE releasing full-screen capture cache
    openOcrSheetFromAsyncStart(() => {
      const ok = ScreenCapture.startOcrCropRegionAsync(imagePath, rect.x, rect.y, rect.width, rect.height, screenWidth, screenHeight);
      closeCapture(false);
      return ok;
    });
  };

  const handleQrCopy = async (payload: string) => {
    try {
      await Clipboard.writeText(payload);
      lastAction.set({ kind: "copy", message: strings().msgQrCopied(payload.length > 44 ? `${payload.slice(0, 44)}…` : payload) });
    } catch (err) {
      lastAction.set({ kind: "error", message: strings().errQrCopy(String(err)) });
    } finally { closeCapture(); }
  };

  // --- History Drawer & Hover Preview ---
  const handleHistoryCopy = async (item: CaptureHistoryItem) => {
    try {
      const t = strings();
      if (item.kind === "gif") {
        const ok = ScreenCapture.copyFileToClipboard(item.filePath);
        lastAction.set({ kind: ok ? "copy" : "error", message: ok ? t.msgGifFileCopied : t.msgGifFileCopyFailed });
        return;
      }
      const res = JSON.parse(ScreenCapture.readHistoryDataUrl(item.id)) as NativeHistoryDataPayload;
      if (res.ok && res.dataUrl) {
        await Clipboard.writeImage(res.dataUrl);
        lastAction.set({ kind: "copy", message: t.msgHistoryCopied(item.width, item.height) });
      }
    } catch (err) { lastAction.set({ kind: "error", message: strings().errHistoryCopy(String(err)) }); }
  };

  const handleHistoryPin = async (item: CaptureHistoryItem) => {
    try {
      const t = strings();
      const px = cachedHistScreen.x + 120, py = cachedHistScreen.y + 120;
      if (item.fileUrl && item.filePath && item.kind !== "gif") {
        openPinWindow({ imageSrc: item.fileUrl, filePath: item.filePath }, item.width, item.height, px, py, 0);
        lastAction.set({ kind: "info", message: t.msgHistoryPinned(item.width, item.height) });
        return;
      }
      const res = JSON.parse(ScreenCapture.readHistoryDataUrl(item.id)) as NativeHistoryDataPayload;
      if (res.ok && res.dataUrl) {
        openPinFromDataUrl(res.dataUrl, item.width, item.height, px, py, 0);
        lastAction.set({ kind: "info", message: t.msgHistoryPinned(item.width, item.height) });
      }
    } catch (err) { lastAction.set({ kind: "error", message: strings().errHistoryPin(String(err)) }); }
  };

  const mutateHistory = (rawFn: () => string) => {
    try { const res = JSON.parse(rawFn()) as NativeHistoryListPayload; if (res.ok) historyItems.set(res.items ?? []); } catch { /* ignore */ }
  };

  const closeHistoryPreviewWindow = () => {
    const wasGif = hoveredHistoryItem()?.kind === "gif";
    hoveredHistoryItem.set(null); lastPreviewX = lastPreviewY = null;
    const pwin = historyPreviewWinRef; historyPreviewWinRef = null; safeClose(pwin);
    if (wasGif) scheduleTrimMemory(300);
  };

  const syncHistoryPreviewWindow = (item: CaptureHistoryItem | null, anchorY?: number) => {
    if (!item || !historyWinRef) { closeHistoryPreviewWindow(); return; }
    const prev = hoveredHistoryItem();
    if (prev?.id === item.id && historyPreviewWinRef) return;
    hoveredHistoryItem.set(item);
    if (prev?.kind === "gif" && prev.id !== item.id) scheduleTrimMemory(300);

    const { x: sx, y: sy, w: sw, h: sh } = cachedHistScreen;
    let histX = cachedHistOrigin?.x ?? Math.round(sx + (sw - HISTORY_WIN_WIDTH) / 2);
    let histY = cachedHistOrigin?.y ?? Math.round(sy + (sh - HISTORY_WIN_HEIGHT) / 2);
    if (!cachedHistOrigin) {
      try {
        const b = historyWinRef.state()?.placement?.bounds;
        if (b) { histX = Math.round(b.origin.x); histY = Math.round(b.origin.y); cachedHistOrigin = { x: histX, y: histY }; }
      } catch { /* fallback */ }
    }
    let px = histX - HISTORY_PREVIEW_WIN_WIDTH + 6;
    if (px < sx + 6) px = Math.min(sx + sw - HISTORY_PREVIEW_WIN_WIDTH - 6, histX + HISTORY_WIN_WIDTH - 6);
    const centerY = typeof anchorY === "number" && Number.isFinite(anchorY) ? histY + anchorY : histY + HISTORY_WIN_HEIGHT / 2;
    const py = Math.max(sy + 8, Math.min(Math.round(centerY - HISTORY_PREVIEW_WIN_HEIGHT / 2), sy + sh - HISTORY_PREVIEW_WIN_HEIGHT - 8));

    if (historyPreviewWinRef) {
      try {
        if (lastPreviewX !== px || lastPreviewY === null || Math.abs(py - lastPreviewY) >= 4) {
          lastPreviewX = px; lastPreviewY = py; historyPreviewWinRef.setBounds({ origin: { x: px, y: py } });
        }
        return;
      } catch { historyPreviewWinRef = null; }
    }
    lastPreviewX = px; lastPreviewY = py;
    historyPreviewWinRef = Window.open(
      () => <HistoryPreviewWindow item={hoveredHistoryItem} palette={palette} strings={strings} />,
      { ...FLOATING_OVERLAY_OPTS, id: "history-preview", defaultPosition: { x: px, y: py }, defaultSize: { width: HISTORY_PREVIEW_WIN_WIDTH, height: HISTORY_PREVIEW_WIN_HEIGHT } },
    );
  };

  const closeHistoryWindow = () => {
    closeHistoryPreviewWindow();
    const win = historyWinRef; historyWinRef = null; safeClose(win);
    historyItems.set([]);
    scheduleTrimMemory(220);
  };

  const openHistoryWindow = () => {
    refreshHistory();
    const p = primaryDisplay();
    cachedHistScreen = { x: p?.bounds.origin.x ?? 0, y: p?.bounds.origin.y ?? 0, w: p?.bounds.size.width ?? 1440, h: p?.bounds.size.height ?? 900 };
    cachedHistOrigin = null;
    if (historyWinRef) { try { historyWinRef.focus(); return; } catch { historyWinRef = null; } }
    const win = Window.open(
      () => (
        <HistoryWindow
          items={historyItems} palette={palette} strings={strings} onHoverItem={syncHistoryPreviewWindow}
          onCopyItem={async (item) => { await handleHistoryCopy(item); closeHistoryWindow(); }}
          onCopyOcrItem={async (item) => {
            if (!item.ocrText) return;
            try {
              await Clipboard.writeText(item.ocrText);
              lastAction.set({ kind: "copy", message: strings().msgHistoryOcrCopied });
            } catch { /* ignore */ }
            closeHistoryWindow();
          }}
          onPinItem={async (item) => { await handleHistoryPin(item); closeHistoryWindow(); }}
          onRevealItem={(item) => {
            void revealPath(item.filePath).catch(() => { try { ScreenCapture.revealInFinder(item.filePath); } catch { /* ignore */ } });
            closeHistoryWindow();
          }}
          onDeleteItem={(id) => mutateHistory(() => ScreenCapture.deleteHistoryItem(id))}
          onClearAll={() => mutateHistory(() => ScreenCapture.clearHistory())}
          onClose={closeHistoryWindow}
        />
      ),
      { ...FLOATING_PANEL_OPTS, id: "history", closeOnEscape: true, closeOnBlur: true, defaultPosition: "center", defaultSize: { width: HISTORY_WIN_WIDTH, height: HISTORY_WIN_HEIGHT } },
    );
    historyWinRef = win;
    win.on("boundsChange", (ev) => {
      if (historyWinRef === win && ev?.bounds?.origin) cachedHistOrigin = { x: Math.round(ev.bounds.origin.x), y: Math.round(ev.bounds.origin.y) };
    });
    win.on("close", () => {
      if (historyWinRef === win) { historyWinRef = null; cachedHistOrigin = null; closeHistoryPreviewWindow(); scheduleTrimMemory(220); }
    });
    win.focus();
  };

  const handlePickColor = async (colorText: string) => {
    try { await Clipboard.writeText(colorText); lastAction.set({ kind: "copy", message: strings().msgColorCopied(colorText) }); }
    catch (err) { lastAction.set({ kind: "error", message: strings().errColorCopy(String(err)) }); }
    finally { closeCapture(); }
  };

  const startCapture = (initialAction: "capture" | "fullscreen" | "gif" = "capture", hidePrefs = false) => {
    if (capturePending) return;
    if (captureWinRef || captureSession()) closeCapture(false);
    capturePending = true;
    const shouldHide = hidePrefs && prefsOpen();
    if (shouldHide) { restorePrefsAfterCapture = true; prefsOpen.set(false); }

    setTimeout(() => {
      try {
        console.log("[TRI] startCapture invoking native captureScreen");
        const res = JSON.parse(ScreenCapture.captureScreen()) as NativeCapturePayload;
        hasPermission.set(ScreenCapture.hasScreenPermission());
        if (!res.ok || !res.imageUrl || !res.imagePath) {
          console.error("[TRI] captureScreen failed:", res.error);
          lastAction.set({ kind: "error", message: res.error || strings().errCaptureScreen });
          restorePrefsIfNeeded(); return;
        }
        const allDisplays = displays();
        const primary = primaryDisplay();
        const matchedDisplay =
          typeof res.displayX === "number" && typeof res.displayY === "number"
            ? allDisplays.find(
                (d) =>
                  Math.abs(d.bounds.origin.x - res.displayX!) <= 4 &&
                  Math.abs(d.bounds.origin.y - res.displayY!) <= 4,
              ) ?? primary
            : primary;
        const scaleFactor =
          typeof res.scaleFactor === "number" && res.scaleFactor > 0.2
            ? res.scaleFactor
            : (matchedDisplay?.scaleFactor ?? 2);
        const originX = typeof res.displayX === "number" ? Math.round(res.displayX) : (matchedDisplay?.bounds.origin.x ?? 0);
        const originY = typeof res.displayY === "number" ? Math.round(res.displayY) : (matchedDisplay?.bounds.origin.y ?? 0);
        captureOrigin = { x: originX, y: originY };
        const screenWidth =
          typeof res.displayWidth === "number" && res.displayWidth > 0
            ? Math.round(res.displayWidth)
            : (matchedDisplay?.bounds.size.width ?? Math.round((res.pixelWidth ?? 2880) / scaleFactor));
        const screenHeight =
          typeof res.displayHeight === "number" && res.displayHeight > 0
            ? Math.round(res.displayHeight)
            : (matchedDisplay?.bounds.size.height ?? Math.round((res.pixelHeight ?? 1800) / scaleFactor));
        captureScreenSize = { width: screenWidth, height: screenHeight };
        const session: CaptureSession = { imagePath: res.imagePath, imageUrl: res.imageUrl, screenWidth, screenHeight, scaleFactor, windows: res.windows ?? [] };
        captureSession.set(session);
        console.log(`[TRI] opening capture window ${screenWidth}x${screenHeight} at (${originX},${originY}), windows=${session.windows.length}`);
        const isLinux = (platform.os ?? "").toLowerCase() === "linux";
        const win = Window.open(
          () => (
            <CaptureOverlay
              session={() => session} palette={palette} doubleClickCopy={() => settings().doubleClickCopy}
              initialAction={initialAction} enabledToolbarItems={() => settings().toolbarItems}
              initialPrefs={() => settings().capturePrefs} onUpdatePrefs={updateCapturePrefs}
              customColors={() => settings().customColors} lang={resolvedLang} strings={strings}
              onCopy={handleCopy} onSave={handleSave} onPin={handlePin}
              onScrollCapture={handleStartScrollCapture} onGifRecord={handleStartGifRecord}
              onOcr={handleOcr} onQrCopy={handleQrCopy} onPickColor={handlePickColor}
              onCancel={() => closeCapture()}
            />
          ),
          {
            id: "capture", kind: isLinux ? "normal" : "panel", frame: "none", level: "screenSaver",
            defaultMode: isLinux ? "fullScreen" : "normal", taskbar: false, focusable: true, activate: isLinux,
            pointerEvents: "auto", transparent: true, shadow: false, resizable: false, movable: false,
            closeOnEscape: false, workspaces: "all",
            defaultPosition: { x: originX, y: originY }, defaultSize: { width: screenWidth, height: screenHeight },
          },
        );
        captureWinRef = win;
        win.on("close", () => cleanupSessionState());
        win.focus();
      } catch (err) {
        console.error("[TRI] startCapture error:", err);
        cleanupSessionState();
        lastAction.set({ kind: "error", message: strings().errOpenOverlay(String(err)) });
        restorePrefsIfNeeded();
      } finally { capturePending = false; }
    }, shouldHide ? 120 : 0);
  };

  const bindGlobalHotkey = (
    tag: string,
    getKey: () => string | null,
    statusSig: { set(v: boolean): void },
    onFire: () => void,
  ) => {
    effect(() => {
      if (recordingHotkey()) return;
      const hk = getKey();
      if (!hk) return;
      let cancelled = false;
      void GlobalShortcut.register(hk, () => { console.log(`${tag} pressed:`, hk); onFire(); }).then((ok) => {
        console.log(`${tag} register:`, hk, ok);
        if (!cancelled) statusSig.set(ok);
      });
      return () => { cancelled = true; GlobalShortcut.unregister(hk); };
    });
  };

  const triggerHotkeyAction = (kind: "capture" | "gif" | "history") => {
    if (recordingHotkey()) return;
    const now = Date.now();
    if (now - lastHotkeyFireAt < 220) return;
    lastHotkeyFireAt = now;
    if (kind === "capture") startCapture("capture");
    else if (kind === "gif") startCapture("gif");
    else if (historyWinRef) closeHistoryWindow();
    else openHistoryWindow();
  };

  const openOnboardingWindow = () => {
    if (!desktopAvailable) return;
    if (onboardingWinRef) { try { onboardingWinRef.focus(); return; } catch { onboardingWinRef = null; } }
    const finishOnboarding = (openPrefsAfter: boolean, startTryCapture = false) => {
      recordingHotkey.set(false);
      void Storage.setItem(ONBOARDING_KEY, "1").catch(() => {});
      const win = onboardingWinRef; onboardingWinRef = null; safeClose(win);
      if (openPrefsAfter) prefsOpen.set(true);
      if (startTryCapture) setTimeout(() => startCapture("capture", false), 140);
      scheduleTrimMemory(250);
    };
    onboardingWinRef = Window.open(
      () => (
        <OnboardingWindow
          settings={settings}
          palette={palette}
          lang={resolvedLang}
          strings={strings}
          hasScreenPermission={hasPermission}
          onRefreshPermission={() => {
            try { const ok = ScreenCapture.hasScreenPermission(); hasPermission.set(ok); return ok; } catch { return true; }
          }}
          onOpenPermissionSettings={() => ScreenCapture.openScreenPermissionSettings()}
          onChangeHotkey={(hotkey) => patchSettings({ hotkey })}
          onChangeRecordHotkey={(recordHotkey) => patchSettings({ recordHotkey })}
          onChangeHistoryHotkey={(historyHotkey) => patchSettings({ historyHotkey })}
          onRecordingHotkeyChange={(rec) => recordingHotkey.set(rec)}
          onTryCapture={() => finishOnboarding(false, true)}
          onFinish={() => finishOnboarding(true, false)}
        />
      ),
      {
        id: "onboarding", title: strings().appName, kind: "normal", frame: "default",
        titleBar: { style: "hidden", height: 46 },
        focusable: true, activate: true, resizable: false, minimizable: false, maximizable: false,
        movable: true, closeOnEscape: false, defaultPosition: "center",
        defaultSize: { width: ONBOARDING_WIN_WIDTH, height: ONBOARDING_WIN_HEIGHT },
      },
    );
    onboardingWinRef.on("close", () => {
      recordingHotkey.set(false);
      onboardingWinRef = null;
      void Storage.setItem(ONBOARDING_KEY, "1").catch(() => {});
      scheduleTrimMemory(250);
    });
    onboardingWinRef.focus();
  };

  if (desktopAvailable) {
    Application.setQuitMode("explicit");
    Application.on("reopen", () => prefsOpen.set(true));

    // Show native 3-step onboarding wizard once on first launch of the real packaged app
    void (async () => {
      try {
        let isPackaged = false;
        try { isPackaged = Boolean(shellInfo()?.version); } catch { /* headless test */ }
        if (!isPackaged) return;
        const done = await Storage.getItem(ONBOARDING_KEY);
        if (done !== "1") {
          prefsOpen.set(false);
          openOnboardingWindow();
        }
      } catch { /* ignore */ }
    })();

    // Left-top macOS system Application Menu (owns About, Check for Updates, Preferences, Edit, and in-app hotkey fallback)
    effect(() => {
      const cfg = settings(), t = strings(), rec = recordingHotkey();
      Menu.setApplicationMenu([
        {
          label: t.appName,
          submenu: [
            { label: t.trayAbout, onSelect: openAboutWindow },
            { label: t.trayCheckUpdates, onSelect: () => void handleCheckForUpdates() },
            { type: "separator" },
            { label: t.trayPrefs, shortcut: "mod+,", onSelect: () => prefsOpen.set(true) },
            { type: "separator" },
            { role: "hide" },
            { role: "hideOthers" },
            { role: "showAll" },
            { type: "separator" },
            { label: t.trayQuit, role: "quit" },
          ],
        },
        {
          label: t.menuCaptureGroup,
          submenu: [
            { label: t.trayCapture, shortcut: rec ? undefined : cfg.hotkey, when: "notEditing", onSelect: () => triggerHotkeyAction("capture") },
            { label: t.trayQuickRecord, shortcut: rec ? undefined : cfg.recordHotkey, when: "notEditing", onSelect: () => triggerHotkeyAction("gif") },
            { label: t.trayHistory, shortcut: rec ? undefined : cfg.historyHotkey, when: "notEditing", onSelect: () => triggerHotkeyAction("history") },
          ],
        },
        {
          label: t.menuEditGroup,
          submenu: [
            { role: "undo" },
            { role: "redo" },
            { type: "separator" },
            { role: "cut" },
            { role: "copy" },
            { role: "paste" },
            { role: "selectAll" },
          ],
        },
      ]);
    });

    // Right-top ultra-clean Tray Menu (Capture, GIF, History, optional Unlock Pins, Settings, Quit)
    effect(() => {
      const cfg = settings(), t = strings(), lockedPins = clickThroughPinCount();
      const hkLabel = formatHotkeyLabel(cfg.hotkey), recLabel = formatHotkeyLabel(cfg.recordHotkey);
      Tray.set({
        icon: trayIcon,
        tooltip: `TRI (${hkLabel} / ${recLabel})`,
        menu: [
          { label: t.trayCapture, shortcut: cfg.hotkey, onSelect: () => startCapture("capture", false) },
          { label: t.trayQuickRecord, shortcut: cfg.recordHotkey, onSelect: () => startCapture("gif", false) },
          { label: t.trayHistory, shortcut: cfg.historyHotkey, onSelect: openHistoryWindow },
          ...(lockedPins > 0 ? [{ type: "separator" as const }, { label: t.trayUnlockPins(lockedPins), onSelect: unlockAllClickThroughPins }] : []),
          { type: "separator" },
          { label: t.trayPrefs, shortcut: "mod+,", onSelect: () => prefsOpen.set(true) },
          { type: "separator" },
          { label: t.trayQuit, role: "quit" },
        ],
      });
    });

    bindGlobalHotkey("[TRI] global shortcut", () => settings().hotkey, hotkeyRegistered, () => triggerHotkeyAction("capture"));
    bindGlobalHotkey("[TRI] quick record shortcut", () => {
      const s = settings(); return s.recordHotkey && s.recordHotkey !== s.hotkey ? s.recordHotkey : null;
    }, recordHotkeyRegistered, () => triggerHotkeyAction("gif"));
    bindGlobalHotkey("[TRI] history shortcut", () => {
      const s = settings(); return s.historyHotkey && s.historyHotkey !== s.hotkey && s.historyHotkey !== s.recordHotkey ? s.historyHotkey : null;
    }, historyHotkeyRegistered, () => triggerHotkeyAction("history"));
  }

  return (
    <Window
      id="prefs"
      title={strings().prefsTitle}
      open={prefsOpen()}
      onOpenChange={(e) => { if (!e.open) { recordingHotkey.set(false); prefsOpen.set(false); scheduleTrimMemory(250); } }}
      titleBar={{ style: "hidden", height: 40 }}
      defaultSize={{ width: 616, height: 504 }}
      minSize={{ width: 576, height: 460 }}
      defaultPosition="center"
      resizable={true}
    >
      <If when={prefsOpen()}>
        <PreferencesWindow
          settings={settings} palette={palette} systemScheme={colorScheme} systemAccent={systemAccent} lang={resolvedLang} strings={strings}
          hasScreenPermission={hasPermission} hotkeyRegistered={hotkeyRegistered}
          recordHotkeyRegistered={recordHotkeyRegistered} historyHotkeyRegistered={historyHotkeyRegistered}
          version={currentAppVersion()} checkingUpdate={checkingUpdate} updateMessage={updateMessage}
          onCheckUpdates={() => void handleCheckForUpdates()}
          onChangeColorMode={(colorMode) => patchSettings({ colorMode })}
          onChangeThemeStyle={(themeStyle) => patchSettings({ themeStyle })}
          onChangeLanguage={(language) => patchSettings({ language })}
          onChangeCustomColor={setCustomColor}
          onResetCustomColors={() => patchSettings({ customColors: [...DEFAULT_ANNOTATION_COLORS], capturePrefs: { ...settings().capturePrefs, annotColor: DEFAULT_ANNOTATION_COLORS[0] } })}
          onChangeHotkey={(hotkey) => patchSettings({ hotkey })}
          onChangeRecordHotkey={(recordHotkey) => patchSettings({ recordHotkey })}
          onChangeHistoryHotkey={(historyHotkey) => patchSettings({ historyHotkey })}
          onRecordingHotkeyChange={(rec) => recordingHotkey.set(rec)}
          onToggleDoubleClickCopy={() => patchSettings({ doubleClickCopy: !settings().doubleClickCopy })}
          onToggleToolbarItem={toggleToolbarItem}
          onSelectAllToolbarItems={() => patchSettings({ toolbarItems: [...ALL_TOOLBAR_KEYS] })}
          onOpenSaveDir={() => {
            const abs = (() => { try { return ScreenCapture.resolvePath(settings().saveDir); } catch { return settings().saveDir; } })();
            void openPath(abs).catch(() => { try { ScreenCapture.openDirectory(settings().saveDir); } catch { /* ignore */ } });
          }}
          onChooseSaveDir={() => {
            try {
              const picked = ScreenCapture.chooseDirectory(settings().saveDir);
              if (picked && picked.trim().length > 0) patchSettings({ saveDir: picked.trim() });
            } catch { /* ignore */ }
          }}
          onOpenPermissionSettings={() => ScreenCapture.openScreenPermissionSettings()}
        />
      </If>
    </Window>
  );
}

mount(App);
