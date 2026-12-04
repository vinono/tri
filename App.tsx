import {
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
import {
  GIF_WIN_HEIGHT,
  GIF_WIN_WIDTH,
  type GifRecordState,
  GifRecordWindow,
} from "./src/GifRecordWindow";
import {
  HISTORY_PREVIEW_WIN_HEIGHT,
  HISTORY_PREVIEW_WIN_WIDTH,
  HISTORY_WIN_HEIGHT,
  HISTORY_WIN_WIDTH,
  HistoryPreviewWindow,
  HistoryWindow,
} from "./src/HistoryWindow";
import { getStrings, resolveLanguage } from "./src/i18n";
import { OCR_WIN_HEIGHT, OCR_WIN_WIDTH, OcrResultWindow } from "./src/OcrResultWindow";
import { PIN_BAR_HEIGHT, PIN_MIN_WIDTH, PinWindow } from "./src/PinWindow";
import { PreferencesWindow } from "./src/PreferencesWindow";
import { REGION_FRAME_PAD, RegionFrameWindow } from "./src/RegionFrameWindow";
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
  THEME_STYLE_OPTIONS,
} from "./src/theme";
import { sanitizeToolbarItems } from "./src/toolbarConfig";
import {
  ALL_TOOLBAR_KEYS,
  type Annotation,
  type AppSettings,
  type CaptureHistoryItem,
  type CapturePreferences,
  type CaptureSession,
  type ColorMode,
  type ExportStyle,
  type LanguageMode,
  type LastActionInfo,
  type MosaicRegion,
  type OcrResultPayload,
  type Rect,
  type ThemeStyle,
  type ToolbarToggleKey,
  type WindowBound,
} from "./src/types";

const SETTINGS_KEY = "vonono.settings.v1";

interface NativeCapturePayload {
  ok: boolean;
  imagePath?: string;
  imageUrl?: string;
  pixelWidth?: number;
  pixelHeight?: number;
  windows: WindowBound[];
  error?: string;
}

interface NativeCropPayload {
  ok: boolean;
  dataUrl?: string;
  savedPath?: string;
  pixelWidth?: number;
  pixelHeight?: number;
  error?: string;
}

interface NativeScrollStepPayload {
  ok: boolean;
  sessionId?: string;
  appended: boolean;
  direction?: "down" | "up" | "none";
  totalWidth: number;
  totalHeight: number;
  frameCount: number;
  previewUrl?: string;
  error?: string;
}

interface NativeScrollFinishPayload {
  ok: boolean;
  dataUrl?: string;
  savedPath?: string;
  pixelWidth: number;
  pixelHeight: number;
  error?: string;
}

interface NativeGifStartPayload {
  ok: boolean;
  fps: number;
  maxSeconds: number;
  error?: string;
}

interface NativeGifFinishPayload {
  ok: boolean;
  savedPath?: string;
  fileUrl?: string;
  sizeBytes: number;
  durationMs: number;
  width: number;
  height: number;
  copiedFile: boolean;
  error?: string;
}

interface NativeGifPollPayload {
  done: boolean;
  result?: NativeGifFinishPayload;
}

interface NativeHistoryListPayload {
  ok: boolean;
  items: CaptureHistoryItem[];
  error?: string;
}

interface NativeHistoryDataPayload {
  ok: boolean;
  item?: CaptureHistoryItem;
  dataUrl?: string;
  error?: string;
}

function clampHudPosition(
  rectX: number,
  rectY: number,
  rectW: number,
  rectH: number,
  hudW: number,
  hudH: number,
  originX: number,
  originY: number,
  screenW: number,
  screenH: number,
): { x: number; y: number } {
  const margin = 12;
  let y = rectY + rectH + 12;
  if (y + hudH > originY + screenH - margin) {
    const above = rectY - hudH - 12;
    if (above >= originY + margin) {
      y = above;
    } else {
      y = Math.max(originY + margin, originY + screenH - hudH - margin);
    }
  }
  let x = rectX + Math.round((rectW - hudW) / 2);
  x = Math.max(originX + margin, Math.min(originX + screenW - hudW - margin, x));
  return { x: Math.round(x), y: Math.round(y) };
}

function getInitialSaveDir(): string {
  try {
    return ScreenCapture.defaultSaveDir();
  } catch {
    return "~/Pictures/TRI";
  }
}

function isValidLanguageMode(value: unknown): value is LanguageMode {
  return value === "system" || value === "zh" || value === "en";
}

function sanitizeCustomColors(raw: unknown): string[] {
  if (!Array.isArray(raw) || raw.length !== 5) return [...DEFAULT_ANNOTATION_COLORS];
  return raw.map((c, idx) =>
    typeof c === "string" && /^#[0-9a-fA-F]{6}$/.test(c.trim())
      ? c.trim().toLowerCase()
      : DEFAULT_ANNOTATION_COLORS[idx],
  );
}

function sanitizeCapturePrefs(raw: unknown): CapturePreferences {
  const def = defaultCapturePrefs();
  if (!raw || typeof raw !== "object") return def;
  const p = raw as Partial<CapturePreferences>;
  return {
    cornerRadius:
      typeof p.cornerRadius === "number" && Number.isFinite(p.cornerRadius) && p.cornerRadius >= 0
        ? Math.min(120, Math.round(p.cornerRadius))
        : def.cornerRadius,
    toolSizes: {
      ...def.toolSizes,
      ...(p.toolSizes && typeof p.toolSizes === "object" ? p.toolSizes : {}),
    },
    annotColor:
      typeof p.annotColor === "string" && /^#[0-9a-fA-F]{6}$/.test(p.annotColor.trim())
        ? p.annotColor.trim().toLowerCase()
        : def.annotColor,
    shapeKind:
      p.shapeKind === "triangle" || p.shapeKind === "rect" || p.shapeKind === "circle"
        ? p.shapeKind
        : def.shapeKind,
    numberStyle:
      p.numberStyle === "numeric" ||
      p.numberStyle === "lower" ||
      p.numberStyle === "upper" ||
      p.numberStyle === "roman"
        ? p.numberStyle
        : def.numberStyle,
    selectedEmoji:
      typeof p.selectedEmoji === "string" && p.selectedEmoji.length > 0
        ? p.selectedEmoji
        : def.selectedEmoji,
    recentEmojis:
      Array.isArray(p.recentEmojis) && p.recentEmojis.length > 0
        ? p.recentEmojis.filter((e): e is string => typeof e === "string" && e.length > 0).slice(0, 8)
        : def.recentEmojis,
    mosaicMode: p.mosaicMode === "blur" ? "blur" : "mosaic",
    mosaicRadius:
      typeof p.mosaicRadius === "number" && Number.isFinite(p.mosaicRadius) && p.mosaicRadius >= 0
        ? Math.min(40, Math.round(p.mosaicRadius))
        : def.mosaicRadius,
  };
}

function App() {
  const settings = signal<AppSettings>({
    colorMode: "system",
    themeStyle: "classic",
    language: "system",
    hotkey: "mod+shift+a",
    recordHotkey: "mod+shift+r",
    historyHotkey: "mod+shift+h",
    saveDir: getInitialSaveDir(),
    doubleClickCopy: true,
    toolbarItems: [...ALL_TOOLBAR_KEYS],
    customColors: [...DEFAULT_ANNOTATION_COLORS],
    capturePrefs: defaultCapturePrefs(),
  });

  const prefsOpen = signal<boolean>(true);
  const historyItems = signal<CaptureHistoryItem[]>([]);
  const captureSession = signal<CaptureSession | null>(null);
  const hasPermission = signal<boolean>(true);
  const hotkeyRegistered = signal<boolean>(true);
  const recordHotkeyRegistered = signal<boolean>(true);
  const historyHotkeyRegistered = signal<boolean>(true);
  const recordingHotkey = signal<boolean>(false);
  const lastAction = signal<LastActionInfo | null>(null);

  let captureWinRef: WindowRef | null = null;
  let historyWinRef: WindowRef | null = null;
  let aboutWinRef: WindowRef | null = null;
  let ocrWinRef: WindowRef | null = null;
  let scrollFrameWin: WindowRef | null = null;
  let scrollHudWin: WindowRef | null = null;
  let scrollPreviewWin: WindowRef | null = null;
  let scrollTimer: ReturnType<typeof setInterval> | null = null;
  let activeScrollId: string | null = null;
  let gifFrameWin: WindowRef | null = null;
  let gifHudWin: WindowRef | null = null;
  let gifTimer: ReturnType<typeof setInterval> | null = null;
  let gifPollTimer: ReturnType<typeof setInterval> | null = null;
  let captureOrigin = { x: 0, y: 0 };
  let captureScreenSize = { width: 1440, height: 900 };
  let capturePending = false;
  let restorePrefsAfterCapture = false;
  let nextPinId = 1;
  const pinWins = new Map<string, WindowRef>();

  const refreshHistory = () => {
    try {
      const raw = ScreenCapture.listHistory();
      const parsed = JSON.parse(raw) as NativeHistoryListPayload;
      if (parsed.ok) {
        historyItems.set(parsed.items ?? []);
      }
    } catch {
      // Ignore in headless test without native history cache
    }
  };

  const recordHistoryPng = (
    kind: "screenshot" | "scroll",
    dataUrl: string,
    width: number,
    height: number,
    label: string,
  ) => {
    try {
      ScreenCapture.recordHistoryDataUrl(kind, dataUrl, Math.round(width), Math.round(height), label);
      refreshHistory();
    } catch {
      // Non-critical cache failure
    }
  };

  const recordHistoryFile = (
    kind: "screenshot" | "scroll" | "gif",
    filePath: string,
    width: number,
    height: number,
    label: string,
  ) => {
    try {
      ScreenCapture.recordHistoryFile(kind, filePath, Math.round(width), Math.round(height), label);
      refreshHistory();
    } catch {
      // Non-critical cache failure
    }
  };

  // Refresh permission & local history on launch
  try {
    hasPermission.set(ScreenCapture.hasScreenPermission());
  } catch {
    hasPermission.set(true);
  }
  refreshHistory();

  // Hydrate persisted settings
  void (async () => {
    try {
      const raw = await Storage.getItem(SETTINGS_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<AppSettings> & { appearance?: unknown };
      const migrated =
        !parsed.colorMode && !parsed.themeStyle && parsed.appearance !== undefined
          ? migrateLegacyAppearance(parsed.appearance)
          : null;
      settings.update((cur) => ({
        colorMode: isValidColorMode(parsed.colorMode)
          ? parsed.colorMode
          : (migrated?.colorMode ?? cur.colorMode),
        themeStyle: isValidThemeStyle(parsed.themeStyle)
          ? parsed.themeStyle
          : (migrated?.themeStyle ?? cur.themeStyle),
        language: isValidLanguageMode(parsed.language) ? parsed.language : cur.language,
        hotkey: typeof parsed.hotkey === "string" && parsed.hotkey.length > 0 ? parsed.hotkey : cur.hotkey,
        recordHotkey:
          typeof parsed.recordHotkey === "string" && parsed.recordHotkey.length > 0
            ? parsed.recordHotkey
            : cur.recordHotkey,
        historyHotkey:
          typeof parsed.historyHotkey === "string" && parsed.historyHotkey.length > 0
            ? parsed.historyHotkey
            : cur.historyHotkey,
        saveDir: typeof parsed.saveDir === "string" && parsed.saveDir.length > 0 ? parsed.saveDir : cur.saveDir,
        doubleClickCopy: typeof parsed.doubleClickCopy === "boolean" ? parsed.doubleClickCopy : cur.doubleClickCopy,
        toolbarItems: parsed.toolbarItems ? sanitizeToolbarItems(parsed.toolbarItems) : cur.toolbarItems,
        customColors: parsed.customColors ? sanitizeCustomColors(parsed.customColors) : cur.customColors,
        capturePrefs: parsed.capturePrefs ? sanitizeCapturePrefs(parsed.capturePrefs) : cur.capturePrefs,
      }));
    } catch {
      // Ignore invalid stored payload
    }
  })();

  const saveSettings = (next: AppSettings) => {
    settings.set(next);
    void Storage.setItem(SETTINGS_KEY, JSON.stringify(next)).catch(() => {});
  };

  const setColorMode = (colorMode: ColorMode) => {
    saveSettings({ ...settings(), colorMode });
  };

  const setThemeStyle = (themeStyle: ThemeStyle) => {
    saveSettings({ ...settings(), themeStyle });
  };

  const setLanguage = (language: LanguageMode) => {
    saveSettings({ ...settings(), language });
  };

  const setCustomColor = (index: number, hex: string) => {
    if (index < 0 || index >= 5) return;
    const next = [...settings().customColors];
    const prevHex = next[index];
    next[index] = hex.toLowerCase();
    const prefs = settings().capturePrefs;
    const nextPrefs =
      prefs.annotColor.toLowerCase() === prevHex?.toLowerCase()
        ? { ...prefs, annotColor: hex.toLowerCase() }
        : prefs;
    saveSettings({ ...settings(), customColors: next, capturePrefs: nextPrefs });
  };

  const resetCustomColors = () => {
    saveSettings({
      ...settings(),
      customColors: [...DEFAULT_ANNOTATION_COLORS],
      capturePrefs: { ...settings().capturePrefs, annotColor: DEFAULT_ANNOTATION_COLORS[0] },
    });
  };

  const updateCapturePrefs = (patch: Partial<CapturePreferences>) => {
    const cur = settings();
    saveSettings({
      ...cur,
      capturePrefs: {
        ...cur.capturePrefs,
        ...patch,
        toolSizes: patch.toolSizes
          ? { ...cur.capturePrefs.toolSizes, ...patch.toolSizes }
          : cur.capturePrefs.toolSizes,
      },
    });
  };

  const resolvedLang = computed(() => resolveLanguage(settings().language, locale()));
  const strings = computed(() => getStrings(resolvedLang()));

  const setHotkey = (hotkey: string) => {
    saveSettings({ ...settings(), hotkey });
  };

  const setRecordHotkey = (recordHotkey: string) => {
    saveSettings({ ...settings(), recordHotkey });
  };

  const setHistoryHotkey = (historyHotkey: string) => {
    saveSettings({ ...settings(), historyHotkey });
  };

  const toggleDoubleClickCopy = () => {
    saveSettings({ ...settings(), doubleClickCopy: !settings().doubleClickCopy });
  };

  const toggleToolbarItem = (key: ToolbarToggleKey) => {
    const cur = settings().toolbarItems;
    const next = cur.includes(key)
      ? cur.filter((k) => k !== key)
      : ALL_TOOLBAR_KEYS.filter((k) => cur.includes(k) || k === key);
    saveSettings({ ...settings(), toolbarItems: next });
  };

  const selectAllToolbarItems = () => {
    saveSettings({ ...settings(), toolbarItems: [...ALL_TOOLBAR_KEYS] });
  };

  const systemAccent = signal<SystemAccentColors | null>(null);

  const refreshSystemAccent = () => {
    try {
      const raw = ScreenCapture.getSystemAccentColors();
      const parsed = JSON.parse(raw) as Partial<SystemAccentColors>;
      if (typeof parsed.light === "string" && typeof parsed.dark === "string") {
        systemAccent.set({ light: parsed.light, dark: parsed.dark });
      }
    } catch {
      // Headless / non-macOS fallback keeps default Apple HIG accent
    }
  };
  refreshSystemAccent();

  // Sync NSH platform color scheme directly with orthogonal ColorMode
  effect(() => {
    setColorScheme(settings().colorMode);
  });

  // Re-read macOS NSColor.controlAccentColor whenever Preferences opens or OS scheme flips
  effect(() => {
    const _open = prefsOpen();
    const _scheme = colorScheme();
    if (_open || _scheme) {
      refreshSystemAccent();
    }
  });

  const palette = computed(() =>
    resolveThemePalette(
      settings().colorMode,
      settings().themeStyle,
      colorScheme(),
      systemAccent(),
    ),
  );

  const restorePrefsIfNeeded = () => {
    if (restorePrefsAfterCapture) {
      restorePrefsAfterCapture = false;
      prefsOpen.set(true);
    }
  };

  const checkingUpdate = signal<boolean>(false);
  const updateMessage = signal<string | null>(null);

  const currentAppVersion = (): string => {
    try {
      const info = shellInfo();
      if (info?.version) return info.version;
    } catch {
      // Fallback outside desktop shell
    }
    return "1.1.0";
  };

  const handleCheckForUpdates = async () => {
    if (checkingUpdate()) return;
    checkingUpdate.set(true);
    updateMessage.set(null);
    const t = strings();
    const ver = currentAppVersion();
    try {
      // Scheme 3A: NSH native Sparkle-style update prompt handles all dialogs
      // (update available, progress, restart, up-to-date, or dev notice) directly.
      await promptForUpdate({
        locale: resolvedLang() === "zh" ? "zh-CN" : "en",
        quiet: false,
      });
      let hasPackagedShell = false;
      try {
        hasPackagedShell = Boolean(shellInfo()?.version);
      } catch {
        hasPackagedShell = false;
      }
      if (hasPackagedShell) {
        updateMessage.set(t.aboutUpToDateHint(ver));
      }
    } catch (err) {
      const msg = `检查更新失败: ${String(err)}`;
      updateMessage.set(msg);
      lastAction.set({ kind: "error", message: msg });
    } finally {
      checkingUpdate.set(false);
    }
  };

  const openAboutWindow = () => {
    if (aboutWinRef) {
      try {
        aboutWinRef.focus();
        return;
      } catch {
        aboutWinRef = null;
      }
    }
    aboutWinRef = Window.open(
      () => (
        <AboutWindow
          version={currentAppVersion()}
          palette={palette}
          strings={strings}
          checkingUpdate={checkingUpdate}
          updateMessage={updateMessage}
          onCheckUpdates={() => void handleCheckForUpdates()}
          onClose={() => {
            aboutWinRef?.close();
            aboutWinRef = null;
          }}
        />
      ),
      {
        id: "about",
        title: strings().trayAbout,
        kind: "normal",
        frame: "default",
        level: "floating",
        focusable: true,
        activate: true,
        resizable: false,
        minimizable: false,
        maximizable: false,
        movable: true,
        closeOnEscape: true,
        defaultPosition: "center",
        defaultSize: { width: ABOUT_WIN_WIDTH, height: ABOUT_WIN_HEIGHT },
      },
    );
    aboutWinRef.on("close", () => {
      aboutWinRef = null;
    });
  };

  // Esc / cancel / copy / save close the capture layer; if triggered from inside
  // Preferences (Scheme 2B), restore Preferences automatically once capture ends.
  const cleanupSessionState = () => {
    const cur = captureSession();
    if (cur) {
      ScreenCapture.cleanupCapture(cur.imagePath);
      captureSession.set(null);
    }
    captureWinRef = null;
  };

  const closeCapture = (shouldRestorePrefs = true) => {
    const win = captureWinRef;
    captureWinRef = null;
    if (win) {
      try {
        win.close();
      } catch {
        // Already closed
      }
    }
    cleanupSessionState();
    if (shouldRestorePrefs) {
      restorePrefsIfNeeded();
    }
  };

  const mosaicsJsonOf = (annotations: Annotation[]): string => {
    const regions: MosaicRegion[] = annotations
      .filter((a) => a.tool === "mosaic")
      .map((a) => ({
        x: Math.min(a.x1, a.x2),
        y: Math.min(a.y1, a.y2),
        width: Math.abs(a.x2 - a.x1),
        height: Math.abs(a.y2 - a.y1),
        block: mosaicBlockForWidth(a.lineWidth),
        mode: a.mosaicMode ?? "mosaic",
        radius: a.mosaicRadius ?? 0,
      }))
      .filter((r) => r.width >= 1 && r.height >= 1);
    return regions.length > 0 ? JSON.stringify(regions) : "";
  };

  const handleCopy = async (rect: Rect, annotations: Annotation[], exportStyle: ExportStyle) => {
    const cur = captureSession();
    if (!cur) return;
    try {
      const raw = ScreenCapture.cropToDataUrl(
        cur.imagePath,
        rect.x,
        rect.y,
        rect.width,
        rect.height,
        cur.screenWidth,
        cur.screenHeight,
        mosaicsJsonOf(annotations),
      );
      const res = JSON.parse(raw) as NativeCropPayload;
      if (!res.ok || !res.dataUrl) {
        lastAction.set({ kind: "error", message: res.error || "裁剪图像失败" });
        closeCapture();
        return;
      }
      const composed = await composeAnnotated(
        res.dataUrl,
        rect.width,
        rect.height,
        res.pixelWidth ?? rect.width * cur.scaleFactor,
        annotations,
        exportStyle,
      );
      await Clipboard.writeImage(composed.dataUrl);
      recordHistoryPng("screenshot", composed.dataUrl, composed.width, composed.height, "剪贴板截图");
      const styleNote = exportStyle.cornerRadius > 0 ? ` · 圆角${exportStyle.cornerRadius}` : "";
      lastAction.set({
        kind: "copy",
        message: `已复制到剪贴板 · ${composed.width} × ${composed.height}${styleNote}`,
      });
    } catch (err) {
      console.error("[Vonono] copy failed:", err);
      lastAction.set({ kind: "error", message: `写入剪贴板失败: ${String(err)}` });
    } finally {
      closeCapture();
    }
  };

  const handleSave = async (rect: Rect, annotations: Annotation[], exportStyle: ExportStyle) => {
    const cur = captureSession();
    if (!cur) return;
    try {
      const hasVector = annotations.some((a) => a.tool !== "mosaic");
      const needsCompose = hasVector || exportStyle.cornerRadius > 0;
      let raw: string;
      let outW = rect.width;
      let outH = rect.height;
      if (needsCompose) {
        const cropRaw = ScreenCapture.cropToDataUrl(
          cur.imagePath,
          rect.x,
          rect.y,
          rect.width,
          rect.height,
          cur.screenWidth,
          cur.screenHeight,
          mosaicsJsonOf(annotations),
        );
        const crop = JSON.parse(cropRaw) as NativeCropPayload;
        if (!crop.ok || !crop.dataUrl) {
          lastAction.set({ kind: "error", message: crop.error || "裁剪图像失败" });
          closeCapture();
          return;
        }
        const composed = await composeAnnotated(
          crop.dataUrl,
          rect.width,
          rect.height,
          crop.pixelWidth ?? rect.width * cur.scaleFactor,
          annotations,
          exportStyle,
        );
        outW = composed.width;
        outH = composed.height;
        raw = ScreenCapture.saveDataUrlPng(composed.dataUrl, settings().saveDir);
      } else {
        raw = ScreenCapture.cropAndSave(
          cur.imagePath,
          rect.x,
          rect.y,
          rect.width,
          rect.height,
          cur.screenWidth,
          cur.screenHeight,
          settings().saveDir,
          mosaicsJsonOf(annotations),
        );
      }
      const res = JSON.parse(raw) as NativeCropPayload;
      if (!res.ok || !res.savedPath) {
        lastAction.set({ kind: "error", message: res.error || "保存 PNG 失败" });
      } else {
        recordHistoryFile("screenshot", res.savedPath, outW, outH, "已保存 PNG");
        lastAction.set({
          kind: "save",
          message: `已保存 PNG · ${outW} × ${outH}`,
          path: res.savedPath,
        });
      }
    } catch (err) {
      console.error("[Vonono] save failed:", err);
      lastAction.set({ kind: "error", message: `保存失败: ${String(err)}` });
    } finally {
      closeCapture();
    }
  };

  const openPinFromDataUrl = (
    dataUrl: string,
    width: number,
    height: number,
    pinX: number,
    pinY: number,
    cornerRadius: number,
  ) => {
    const pinId = `pin-${nextPinId++}`;
    // Cap initial pin window dimensions cleanly so tall scroll captures stay manageable
    const maxW = Math.max(320, captureScreenSize.width - 80);
    const maxH = Math.max(320, captureScreenSize.height - 120);
    const scale = Math.min(1, maxW / Math.max(1, width), maxH / Math.max(1, height));
    const displayW = Math.max(48, Math.round(width * scale));
    const displayH = Math.max(48, Math.round(height * scale));

    let pinWin: WindowRef | null = null;
    pinWin = Window.open(
      () => (
        <PinWindow
          dataUrl={dataUrl}
          width={displayW}
          height={displayH}
          cornerRadius={cornerRadius}
          palette={palette}
          onResize={(w, h) => {
            pinWin?.setBounds({ size: { width: w, height: h } });
          }}
          onClose={() => {
            pinWin?.close();
          }}
        />
      ),
      {
        id: pinId,
        kind: "panel",
        frame: "none",
        level: "floating",
        focusable: true,
        activate: true,
        resizable: false,
        movable: true,
        closeOnEscape: true,
        transparent: true,
        shadow: false,
        workspaces: "all",
        defaultPosition: { x: pinX, y: pinY },
        defaultSize: {
          width: Math.max(PIN_MIN_WIDTH, displayW),
          height: displayH + PIN_BAR_HEIGHT,
        },
      },
    );
    pinWins.set(pinId, pinWin);
    pinWin.on("close", () => {
      pinWins.delete(pinId);
    });
  };

  const handlePin = async (rect: Rect, annotations: Annotation[], exportStyle: ExportStyle) => {
    const cur = captureSession();
    if (!cur) return;
    try {
      const raw = ScreenCapture.cropToDataUrl(
        cur.imagePath,
        rect.x,
        rect.y,
        rect.width,
        rect.height,
        cur.screenWidth,
        cur.screenHeight,
        mosaicsJsonOf(annotations),
      );
      const res = JSON.parse(raw) as NativeCropPayload;
      if (!res.ok || !res.dataUrl) {
        lastAction.set({ kind: "error", message: res.error || "贴图裁剪失败" });
        closeCapture();
        return;
      }
      const composed = await composeAnnotated(
        res.dataUrl,
        rect.width,
        rect.height,
        res.pixelWidth ?? rect.width * cur.scaleFactor,
        annotations,
        exportStyle,
      );
      const pinX = Math.round(captureOrigin.x + rect.x);
      const pinY = Math.round(captureOrigin.y + rect.y);
      closeCapture();
      recordHistoryPng("screenshot", composed.dataUrl, composed.width, composed.height, "贴图截图");
      openPinFromDataUrl(
        composed.dataUrl,
        composed.width,
        composed.height,
        pinX,
        pinY,
        exportStyle.cornerRadius,
      );
      lastAction.set({
        kind: "info",
        message: `已贴图到屏幕 · ${composed.width} × ${composed.height}`,
      });
    } catch (err) {
      console.error("[Vonono] pin failed:", err);
      lastAction.set({ kind: "error", message: `贴图失败: ${String(err)}` });
      closeCapture();
    }
  };

  // --- Stage 1: Scrolling Long Screenshot ---

  const closeScrollWindows = () => {
    if (scrollTimer) {
      clearInterval(scrollTimer);
      scrollTimer = null;
    }
    try {
      scrollFrameWin?.close();
    } catch {
      // ignore
    }
    try {
      scrollHudWin?.close();
    } catch {
      // ignore
    }
    try {
      scrollPreviewWin?.close();
    } catch {
      // ignore
    }
    scrollFrameWin = null;
    scrollHudWin = null;
    scrollPreviewWin = null;
  };

  const handleStartScrollCapture = (rect: Rect) => {
    const cur = captureSession();
    const scaleFactor = cur?.scaleFactor ?? 2;
    const sx = Math.round(captureOrigin.x + rect.x);
    const sy = Math.round(captureOrigin.y + rect.y);
    const sw = Math.round(rect.width);
    const sh = Math.round(rect.height);

    closeCapture(false);
    closeScrollWindows();

    setTimeout(() => {
      const startRaw = ScreenCapture.startScrollCapture(sx, sy, sw, sh);
      const startRes = JSON.parse(startRaw) as NativeScrollStepPayload;
      if (!startRes.ok || !startRes.sessionId) {
        lastAction.set({ kind: "error", message: startRes.error || "启动长截图失败" });
        return;
      }

      const sid = startRes.sessionId;
      activeScrollId = sid;
      let stepping = false;

      const stats = signal<ScrollCaptureStats>({
        totalWidth: startRes.totalWidth,
        totalHeight: startRes.totalHeight,
        frameCount: startRes.frameCount,
        previewUrl: startRes.previewUrl ?? null,
        busy: false,
        statusText: "请在选区内向上或向下滚动",
      });

      const cancelScroll = () => {
        const id = activeScrollId;
        activeScrollId = null;
        closeScrollWindows();
        if (id) ScreenCapture.cancelScrollCapture(id);
        restorePrefsIfNeeded();
      };

      const finishScroll = async (mode: "copy" | "save" | "pin") => {
        const id = activeScrollId;
        if (!id || stats().busy) return;
        stats.update((s) => ({ ...s, busy: true, statusText: "正在生成长图…" }));
        activeScrollId = null;
        if (scrollTimer) {
          clearInterval(scrollTimer);
          scrollTimer = null;
        }
        try {
          const finishRaw = ScreenCapture.finishScrollCapture(
            id,
            mode === "save" ? settings().saveDir : "",
          );
          const finishRes = JSON.parse(finishRaw) as NativeScrollFinishPayload;
          closeScrollWindows();
          restorePrefsIfNeeded();
          if (!finishRes.ok || !finishRes.dataUrl) {
            lastAction.set({ kind: "error", message: finishRes.error || "生成长截图失败" });
            return;
          }
          const lw = Math.round(finishRes.pixelWidth / scaleFactor);
          const lh = Math.round(finishRes.pixelHeight / scaleFactor);

          if (mode === "copy") {
            await Clipboard.writeImage(finishRes.dataUrl);
            recordHistoryPng("scroll", finishRes.dataUrl, lw, lh, "滚动长截图");
            lastAction.set({
              kind: "copy",
              message: `长截图已复制到剪贴板 · ${finishRes.pixelWidth} × ${finishRes.pixelHeight} px`,
            });
          } else if (mode === "save" && finishRes.savedPath) {
            recordHistoryFile("scroll", finishRes.savedPath, lw, lh, "滚动长截图");
            lastAction.set({
              kind: "save",
              message: `已保存长截图 · ${finishRes.pixelWidth} × ${finishRes.pixelHeight} px`,
              path: finishRes.savedPath,
            });
          } else if (mode === "pin") {
            recordHistoryPng("scroll", finishRes.dataUrl, lw, lh, "滚动长截图");
            openPinFromDataUrl(finishRes.dataUrl, lw, lh, sx, sy, 0);
            lastAction.set({
              kind: "info",
              message: `长截图已贴图到屏幕 · ${lw} × ${lh}`,
            });
          }
        } catch (err) {
          closeScrollWindows();
          lastAction.set({ kind: "error", message: `长截图导出失败: ${String(err)}` });
        }
      };

      scrollFrameWin = Window.open(
        () => <RegionFrameWindow width={sw} height={sh} mode="scroll" palette={palette} />,
        {
          id: "scroll-frame",
          kind: "overlay",
          frame: "none",
          level: "floating",
          focusable: false,
          activate: false,
          pointerEvents: "none",
          transparent: true,
          shadow: false,
          resizable: false,
          movable: false,
          workspaces: "all",
          defaultPosition: { x: sx - REGION_FRAME_PAD, y: sy - REGION_FRAME_PAD },
          defaultSize: { width: sw + REGION_FRAME_PAD * 2, height: sh + REGION_FRAME_PAD * 2 },
        },
      );

      const hudPos = clampHudPosition(
        sx,
        sy,
        sw,
        sh,
        SCROLL_WIN_WIDTH,
        SCROLL_WIN_HEIGHT,
        captureOrigin.x,
        captureOrigin.y,
        captureScreenSize.width,
        captureScreenSize.height,
      );

      scrollHudWin = Window.open(
        () => (
          <ScrollCaptureWindow
            stats={stats}
            palette={palette}
            strings={strings}
            onFinishCopy={() => finishScroll("copy")}
            onFinishSave={() => finishScroll("save")}
            onFinishPin={() => finishScroll("pin")}
            onCancel={cancelScroll}
          />
        ),
        {
          id: "scroll-hud",
          kind: "panel",
          frame: "none",
          level: "floating",
          focusable: true,
          activate: false,
          transparent: true,
          shadow: false,
          resizable: false,
          movable: true,
          closeOnEscape: false,
          workspaces: "all",
          defaultPosition: hudPos,
          defaultSize: { width: SCROLL_WIN_WIDTH, height: SCROLL_WIN_HEIGHT },
        },
      );

      // Right-side live stitched preview strip (flips to left if region hugs the right screen edge)
      const previewPanelH = Math.max(
        200,
        Math.min(sh, captureScreenSize.height - 96),
      );
      const previewWinH = previewPanelH + SCROLL_PREVIEW_PAD * 2;
      const rightEdge = captureOrigin.x + captureScreenSize.width;
      const bottomEdge = captureOrigin.y + captureScreenSize.height;
      let previewX = sx + sw + 8 - SCROLL_PREVIEW_PAD;
      if (previewX + SCROLL_PREVIEW_WIN_WIDTH > rightEdge - 4) {
        previewX = Math.max(
          captureOrigin.x + 4,
          sx - SCROLL_PREVIEW_WIN_WIDTH - 8 + SCROLL_PREVIEW_PAD,
        );
      }
      const previewY = Math.max(
        captureOrigin.y + 8,
        Math.min(sy - SCROLL_PREVIEW_PAD, bottomEdge - previewWinH - 8),
      );

      scrollPreviewWin = Window.open(
        () => (
          <ScrollPreviewWindow
            stats={stats}
            palette={palette}
            strings={strings}
            panelHeight={previewPanelH}
          />
        ),
        {
          id: "scroll-preview",
          kind: "overlay",
          frame: "none",
          level: "floating",
          focusable: false,
          activate: false,
          pointerEvents: "none",
          transparent: true,
          shadow: false,
          resizable: false,
          movable: false,
          workspaces: "all",
          defaultPosition: { x: previewX, y: previewY },
          defaultSize: { width: SCROLL_PREVIEW_WIN_WIDTH, height: previewWinH },
        },
      );

      // Non-blocking background scroll stitcher: triggers capture/stitch on a worker thread
      // and polls finished results every 130ms so UI scrolling stays 100% smooth.
      scrollTimer = setInterval(() => {
        if (!activeScrollId || stats().busy) return;
        const polled = ScreenCapture.pollScrollStep(activeScrollId);
        if (polled) {
          try {
            const stepRes = JSON.parse(polled) as NativeScrollStepPayload;
            if (stepRes.ok) {
              const dirText = stepRes.appended
                ? stepRes.direction === "up"
                  ? "已向上无缝拼接新内容"
                  : "已向下无缝拼接新内容"
                : "可继续向上或向下滚动";
              stats.update((prev) => ({
                ...prev,
                totalWidth: stepRes.totalWidth,
                totalHeight: stepRes.totalHeight,
                frameCount: stepRes.frameCount,
                previewUrl: stepRes.previewUrl ?? prev.previewUrl,
                statusText: dirText,
                lastDirection:
                  stepRes.appended && (stepRes.direction === "up" || stepRes.direction === "down")
                    ? stepRes.direction
                    : prev.lastDirection,
              }));
            }
          } catch {
            // ignore malformed poll payload
          }
          stepping = false;
        }
        if (!stepping && activeScrollId) {
          stepping = ScreenCapture.triggerScrollStepAsync(activeScrollId);
        }
      }, 95);
    }, 120);
  };

  // --- Stage 2: Region GIF Recording ---

  const closeGifWindows = () => {
    if (gifTimer) {
      clearInterval(gifTimer);
      gifTimer = null;
    }
    if (gifPollTimer) {
      clearInterval(gifPollTimer);
      gifPollTimer = null;
    }
    try {
      gifFrameWin?.close();
    } catch {
      // ignore
    }
    try {
      gifHudWin?.close();
    } catch {
      // ignore
    }
    gifFrameWin = null;
    gifHudWin = null;
  };

  const handleStartGifRecord = (rect: Rect) => {
    const sx = Math.round(captureOrigin.x + rect.x);
    const sy = Math.round(captureOrigin.y + rect.y);
    const sw = Math.round(rect.width);
    const sh = Math.round(rect.height);

    closeCapture(false);
    closeGifWindows();

    // Start recording immediately after the frozen capture overlay clears
    setTimeout(() => {
      const startRaw = ScreenCapture.startGifRecording(sx, sy, sw, sh, 15);
      const startRes = JSON.parse(startRaw) as NativeGifStartPayload;
      if (!startRes.ok) {
        lastAction.set({ kind: "error", message: startRes.error || "启动 GIF 录制失败" });
        return;
      }

      const gifState = signal<GifRecordState>({
        phase: "recording",
        elapsedSec: 0,
      });

      const cancelGif = () => {
        closeGifWindows();
        ScreenCapture.cancelGifRecording();
        restorePrefsIfNeeded();
      };

      const stopGif = () => {
        if (gifState().phase !== "recording") return;
        if (gifTimer) {
          clearInterval(gifTimer);
          gifTimer = null;
        }
        // Immediately dismiss the red recording border for instant tactile feedback
        try {
          gifFrameWin?.close();
        } catch {
          // ignore
        }
        gifFrameWin = null;
        gifState.update((s) => ({ ...s, phase: "encoding" }));

        // Run ffmpeg + clipboard copy off the main thread so the UI never freezes
        const started = ScreenCapture.stopGifRecordingAsync(settings().saveDir);
        if (!started) {
          closeGifWindows();
          lastAction.set({ kind: "error", message: "GIF 停止失败" });
          return;
        }

        gifPollTimer = setInterval(() => {
          try {
            const raw = ScreenCapture.pollGifEncodeResult();
            const poll = JSON.parse(raw) as NativeGifPollPayload;
            if (!poll.done) return;
            closeGifWindows();
            restorePrefsIfNeeded();
            const res = poll.result;
            if (!res || !res.ok || !res.savedPath) {
              lastAction.set({ kind: "error", message: res?.error || "GIF 导出失败" });
              return;
            }
            console.log(
              "[TRI] gif stop result:",
              res.ok,
              res.copiedFile,
              res.sizeBytes,
              res.savedPath,
            );
            recordHistoryFile("gif", res.savedPath, res.width, res.height, "GIF 录屏");
            const kb = Math.max(1, Math.round(res.sizeBytes / 1024));
            const sizeLabel = kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${kb} KB`;
            lastAction.set({
              kind: res.copiedFile ? "copy" : "save",
              message: res.copiedFile
                ? `GIF 已写入剪贴板并保存（${sizeLabel}）`
                : `GIF 已保存（${sizeLabel}，剪贴板写入失败）`,
              path: res.savedPath,
            });
          } catch (err) {
            closeGifWindows();
            lastAction.set({ kind: "error", message: `GIF 编码失败: ${String(err)}` });
          }
        }, 100);
      };

      gifTimer = setInterval(() => {
        const nextSec = gifState().elapsedSec + 1;
        gifState.update((s) => ({ ...s, elapsedSec: nextSec }));
        if (nextSec >= startRes.maxSeconds) {
          stopGif();
        }
      }, 1000);

      gifFrameWin = Window.open(
        () => (
          <RegionFrameWindow
            width={sw}
            height={sh}
            mode="gif"
            recording={() => gifState().phase === "recording"}
            palette={palette}
          />
        ),
        {
          id: "gif-frame",
          kind: "overlay",
          frame: "none",
          level: "floating",
          focusable: false,
          activate: false,
          pointerEvents: "none",
          transparent: true,
          shadow: false,
          resizable: false,
          movable: false,
          workspaces: "all",
          defaultPosition: { x: sx - REGION_FRAME_PAD, y: sy - REGION_FRAME_PAD },
          defaultSize: { width: sw + REGION_FRAME_PAD * 2, height: sh + REGION_FRAME_PAD * 2 },
        },
      );

      const hudPos = clampHudPosition(
        sx,
        sy,
        sw,
        sh,
        GIF_WIN_WIDTH,
        GIF_WIN_HEIGHT,
        captureOrigin.x,
        captureOrigin.y,
        captureScreenSize.width,
        captureScreenSize.height,
      );

      gifHudWin = Window.open(
        () => (
          <GifRecordWindow
            state={gifState}
            palette={palette}
            strings={strings}
            onStop={stopGif}
            onCancel={cancelGif}
          />
        ),
        {
          id: "gif-hud",
          kind: "panel",
          frame: "none",
          level: "floating",
          focusable: true,
          activate: false,
          transparent: true,
          shadow: false,
          resizable: false,
          movable: true,
          closeOnEscape: false,
          workspaces: "all",
          defaultPosition: hudPos,
          defaultSize: { width: GIF_WIN_WIDTH, height: GIF_WIN_HEIGHT },
        },
      );
    }, 120);
  };

  // --- Stage 3: Fast Offline macOS Vision OCR (closes overlay immediately before recognizing) ---

  const handleOcr = (rect: Rect) => {
    const cur = captureSession();
    if (!cur) return;
    const { imagePath, screenWidth, screenHeight } = cur;
    // Detach session without deleting imagePath yet, close overlay immediately for snappy UX
    captureSession.set(null);
    const win = captureWinRef;
    captureWinRef = null;
    if (win) {
      try {
        win.close();
      } catch {
        // ignore
      }
    }
    lastAction.set({ kind: "info", message: "正在离线识字…" });

    setTimeout(() => {
      void (async () => {
        try {
          const raw = ScreenCapture.ocrCropRegion(
            imagePath,
            rect.x,
            rect.y,
            rect.width,
            rect.height,
            screenWidth,
            screenHeight,
          );
          const res = JSON.parse(raw) as OcrResultPayload;
          if (!res.ok) {
            lastAction.set({ kind: "error", message: res.error || "离线 OCR 识别失败" });
            return;
          }
          if (res.text.length > 0) {
            await Clipboard.writeText(res.text);
            lastAction.set({
              kind: "copy",
              message: `OCR 已识别 ${res.lineCount} 行文字并复制（${res.elapsedMs}ms）`,
            });
          } else {
            lastAction.set({ kind: "info", message: "选区内未识别到文字" });
          }

          try {
            ocrWinRef?.close();
          } catch {
            // ignore
          }
          ocrWinRef = Window.open(
            () => (
              <OcrResultWindow
                initialText={res.text}
                lineCount={res.lineCount}
                elapsedMs={res.elapsedMs}
                palette={palette}
                onClose={() => {
                  ocrWinRef?.close();
                  ocrWinRef = null;
                }}
              />
            ),
            {
              id: "ocr-result",
              kind: "panel",
              frame: "none",
              level: "floating",
              focusable: true,
              activate: false,
              transparent: true,
              shadow: true,
              resizable: false,
              movable: true,
              closeOnEscape: true,
              workspaces: "all",
              defaultPosition: "center",
              defaultSize: { width: OCR_WIN_WIDTH, height: OCR_WIN_HEIGHT },
            },
          );
          ocrWinRef.on("close", () => {
            ocrWinRef = null;
          });
        } catch (err) {
          lastAction.set({ kind: "error", message: `OCR 执行失败: ${String(err)}` });
        } finally {
          ScreenCapture.cleanupCapture(imagePath);
        }
      })();
    }, 24);
  };

  const handleQrCopy = async (payload: string) => {
    try {
      await Clipboard.writeText(payload);
      const preview = payload.length > 44 ? `${payload.slice(0, 44)}…` : payload;
      lastAction.set({
        kind: "copy",
        message: `已复制二维码内容 · ${preview}`,
      });
    } catch (err) {
      lastAction.set({ kind: "error", message: `复制二维码内容失败: ${String(err)}` });
    } finally {
      closeCapture();
    }
  };

  // --- Stage 4: Local Lightweight Capture History actions ---

  const handleHistoryCopy = async (item: CaptureHistoryItem) => {
    try {
      if (item.kind === "gif") {
        const ok = ScreenCapture.copyFileToClipboard(item.filePath);
        lastAction.set({
          kind: ok ? "copy" : "error",
          message: ok ? `已复制 GIF 文件到剪贴板` : "复制 GIF 文件失败",
        });
        return;
      }
      const raw = ScreenCapture.readHistoryDataUrl(item.id);
      const res = JSON.parse(raw) as NativeHistoryDataPayload;
      if (res.ok && res.dataUrl) {
        await Clipboard.writeImage(res.dataUrl);
        lastAction.set({
          kind: "copy",
          message: `已重新复制历史截图 · ${item.width} × ${item.height}`,
        });
      }
    } catch (err) {
      lastAction.set({ kind: "error", message: `复制历史失败: ${String(err)}` });
    }
  };

  const handleHistoryPin = async (item: CaptureHistoryItem) => {
    try {
      const raw = ScreenCapture.readHistoryDataUrl(item.id);
      const res = JSON.parse(raw) as NativeHistoryDataPayload;
      if (res.ok && res.dataUrl) {
        openPinFromDataUrl(res.dataUrl, item.width, item.height, 120, 120, 0);
        lastAction.set({
          kind: "info",
          message: `已重新贴图 · ${item.width} × ${item.height}`,
        });
      }
    } catch (err) {
      lastAction.set({ kind: "error", message: `历史贴图失败: ${String(err)}` });
    }
  };

  const handleHistoryDelete = (id: string) => {
    try {
      const raw = ScreenCapture.deleteHistoryItem(id);
      const res = JSON.parse(raw) as NativeHistoryListPayload;
      if (res.ok) historyItems.set(res.items ?? []);
    } catch {
      // ignore
    }
  };

  const handleHistoryClearAll = () => {
    try {
      const raw = ScreenCapture.clearHistory();
      const res = JSON.parse(raw) as NativeHistoryListPayload;
      if (res.ok) historyItems.set(res.items ?? []);
    } catch {
      // ignore
    }
  };

  let historyPreviewWinRef: WindowRef | null = null;
  let lastPreviewX: number | null = null;
  let lastPreviewY: number | null = null;
  let cachedHistScreen = { x: 0, y: 0, w: 1440, h: 900 };
  let cachedHistOrigin: { x: number; y: number } | null = null;
  const hoveredHistoryItem = signal<CaptureHistoryItem | null>(null);

  const closeHistoryPreviewWindow = () => {
    hoveredHistoryItem.set(null);
    lastPreviewX = null;
    lastPreviewY = null;
    const pwin = historyPreviewWinRef;
    historyPreviewWinRef = null;
    if (pwin) {
      try {
        pwin.close();
      } catch {
        // ignore
      }
    }
  };

  const syncHistoryPreviewWindow = (item: CaptureHistoryItem | null, anchorY?: number) => {
    if (!item || !historyWinRef) {
      closeHistoryPreviewWindow();
      return;
    }
    // Skip redundant window moves when staying on the same history row
    if (hoveredHistoryItem()?.id === item.id && historyPreviewWinRef) {
      return;
    }
    hoveredHistoryItem.set(item);

    const { x: screenX, y: screenY, w: screenW, h: screenH } = cachedHistScreen;
    let histX = cachedHistOrigin?.x ?? Math.round(screenX + (screenW - HISTORY_WIN_WIDTH) / 2);
    let histY = cachedHistOrigin?.y ?? Math.round(screenY + (screenH - HISTORY_WIN_HEIGHT) / 2);
    if (!cachedHistOrigin) {
      try {
        const st = historyWinRef.state();
        if (st?.placement?.bounds) {
          histX = Math.round(st.placement.bounds.origin.x);
          histY = Math.round(st.placement.bounds.origin.y);
          cachedHistOrigin = { x: histX, y: histY };
        }
      } catch {
        // use centered fallback
      }
    }

    // Place preview cleanly to the LEFT of the history drawer, aligned on the
    // hovered row's horizontal line (repositioned once per row change for zero stutter).
    let px = histX - HISTORY_PREVIEW_WIN_WIDTH + 6;
    if (px < screenX + 6) {
      px = Math.min(screenX + screenW - HISTORY_PREVIEW_WIN_WIDTH - 6, histX + HISTORY_WIN_WIDTH - 6);
    }
    const targetCenterY =
      typeof anchorY === "number" && Number.isFinite(anchorY)
        ? histY + anchorY
        : histY + HISTORY_WIN_HEIGHT / 2;
    const py = Math.max(
      screenY + 8,
      Math.min(
        Math.round(targetCenterY - HISTORY_PREVIEW_WIN_HEIGHT / 2),
        screenY + screenH - HISTORY_PREVIEW_WIN_HEIGHT - 8,
      ),
    );

    if (historyPreviewWinRef) {
      try {
        if (lastPreviewX !== px || lastPreviewY === null || Math.abs(py - lastPreviewY) >= 4) {
          lastPreviewX = px;
          lastPreviewY = py;
          historyPreviewWinRef.setBounds({ origin: { x: px, y: py } });
        }
        return;
      } catch {
        historyPreviewWinRef = null;
      }
    }

    lastPreviewX = px;
    lastPreviewY = py;
    historyPreviewWinRef = Window.open(
      () => (
        <HistoryPreviewWindow
          item={hoveredHistoryItem}
          palette={palette}
          strings={strings}
        />
      ),
      {
        id: "history-preview",
        kind: "overlay",
        frame: "none",
        level: "floating",
        focusable: false,
        activate: false,
        pointerEvents: "none",
        transparent: true,
        shadow: false,
        resizable: false,
        movable: false,
        workspaces: "all",
        defaultPosition: { x: px, y: py },
        defaultSize: { width: HISTORY_PREVIEW_WIN_WIDTH, height: HISTORY_PREVIEW_WIN_HEIGHT },
      },
    );
  };

  const closeHistoryWindow = () => {
    closeHistoryPreviewWindow();
    const win = historyWinRef;
    historyWinRef = null;
    if (win) {
      try {
        win.close();
      } catch {
        // ignore
      }
    }
  };

  const openHistoryWindow = () => {
    refreshHistory();
    const allDisplays = displays();
    const primary = allDisplays.find((d) => d.primary) ?? allDisplays[0];
    cachedHistScreen = {
      x: primary?.bounds.origin.x ?? 0,
      y: primary?.bounds.origin.y ?? 0,
      w: primary?.bounds.size.width ?? 1440,
      h: primary?.bounds.size.height ?? 900,
    };
    cachedHistOrigin = null;
    if (historyWinRef) {
      try {
        historyWinRef.focus();
        return;
      } catch {
        historyWinRef = null;
      }
    }
    const win = Window.open(
      () => (
        <HistoryWindow
          items={historyItems}
          palette={palette}
          strings={strings}
          onHoverItem={syncHistoryPreviewWindow}
          onCopyItem={async (item) => {
            await handleHistoryCopy(item);
            closeHistoryWindow();
          }}
          onPinItem={async (item) => {
            await handleHistoryPin(item);
            closeHistoryWindow();
          }}
          onRevealItem={(item) => {
            ScreenCapture.revealInFinder(item.filePath);
            closeHistoryWindow();
          }}
          onDeleteItem={handleHistoryDelete}
          onClearAll={handleHistoryClearAll}
          onClose={closeHistoryWindow}
        />
      ),
      {
        id: "history",
        kind: "panel",
        frame: "none",
        level: "floating",
        focusable: true,
        activate: false,
        transparent: true,
        shadow: false,
        resizable: false,
        movable: true,
        closeOnEscape: true,
        closeOnBlur: true,
        workspaces: "all",
        defaultPosition: "center",
        defaultSize: { width: HISTORY_WIN_WIDTH, height: HISTORY_WIN_HEIGHT },
      },
    );
    historyWinRef = win;
    win.on("boundsChange", (ev) => {
      if (historyWinRef === win && ev?.bounds?.origin) {
        cachedHistOrigin = {
          x: Math.round(ev.bounds.origin.x),
          y: Math.round(ev.bounds.origin.y),
        };
      }
    });
    win.on("close", () => {
      if (historyWinRef === win) {
        historyWinRef = null;
        cachedHistOrigin = null;
        closeHistoryPreviewWindow();
      }
    });
    win.focus();
  };

  const toggleHistoryWindow = () => {
    if (historyWinRef) {
      closeHistoryWindow();
    } else {
      openHistoryWindow();
    }
  };

  const handlePickColor = async (colorText: string) => {
    try {
      await Clipboard.writeText(colorText);
      lastAction.set({
        kind: "copy",
        message: `已复制像素色值 · ${colorText}`,
      });
    } catch (err) {
      lastAction.set({ kind: "error", message: `复制色值失败: ${String(err)}` });
    } finally {
      closeCapture();
    }
  };

  const startCapture = (
    initialAction: "capture" | "fullscreen" | "gif" = "capture",
    hidePrefs = false,
  ) => {
    if (capturePending) return;
    if (captureWinRef || captureSession()) {
      closeCapture(false);
    }
    capturePending = true;

    // Scheme 2B: global shortcuts NEVER hide Preferences (so you can capture TRI itself);
    // only clicking the in-window Capture/Record buttons hides Preferences temporarily and restores it after.
    const shouldHidePrefs = hidePrefs && prefsOpen();
    if (shouldHidePrefs) {
      restorePrefsAfterCapture = true;
      prefsOpen.set(false);
    }

    const delayMs = shouldHidePrefs ? 150 : 12;
    setTimeout(() => {
      try {
        console.log("[TRI] startCapture invoking native captureScreen");
        const raw = ScreenCapture.captureScreen();
        const res = JSON.parse(raw) as NativeCapturePayload;
        hasPermission.set(ScreenCapture.hasScreenPermission());

        if (!res.ok || !res.imageUrl || !res.imagePath) {
          console.error("[TRI] captureScreen failed:", res.error);
          lastAction.set({
            kind: "error",
            message: res.error || "抓屏失败，请检查屏幕录制权限",
          });
          restorePrefsIfNeeded();
          return;
        }

        const allDisplays = displays();
        const primary = allDisplays.find((d) => d.primary) ?? allDisplays[0];
        const scaleFactor = primary?.scaleFactor ?? 2;
        const originX = primary?.bounds.origin.x ?? 0;
        const originY = primary?.bounds.origin.y ?? 0;
        captureOrigin = { x: originX, y: originY };
        const screenWidth =
          primary?.bounds.size.width ?? Math.round((res.pixelWidth ?? 2880) / scaleFactor);
        const screenHeight =
          primary?.bounds.size.height ?? Math.round((res.pixelHeight ?? 1800) / scaleFactor);
        captureScreenSize = { width: screenWidth, height: screenHeight };

        const session: CaptureSession = {
          imagePath: res.imagePath,
          imageUrl: res.imageUrl,
          screenWidth,
          screenHeight,
          scaleFactor,
          windows: res.windows ?? [],
        };
        captureSession.set(session);

        console.log(
          `[Vonono] opening capture window ${screenWidth}x${screenHeight} at (${originX},${originY}), windows=${session.windows.length}`,
        );

        const isLinux = (platform.os ?? "").toLowerCase() === "linux";
        const win = Window.open(
          () => (
            <CaptureOverlay
              session={() => session}
              palette={palette}
              doubleClickCopy={() => settings().doubleClickCopy}
              initialAction={initialAction}
              enabledToolbarItems={() => settings().toolbarItems}
              initialPrefs={() => settings().capturePrefs}
              onUpdatePrefs={updateCapturePrefs}
              customColors={() => settings().customColors}
              lang={resolvedLang}
              strings={strings}
              onCopy={handleCopy}
              onSave={handleSave}
              onPin={handlePin}
              onScrollCapture={handleStartScrollCapture}
              onGifRecord={handleStartGifRecord}
              onOcr={handleOcr}
              onQrCopy={handleQrCopy}
              onPickColor={handlePickColor}
              onCancel={() => closeCapture()}
            />
          ),
          {
            id: "capture",
            // On Linux X11/Wayland (XFCE/GNOME/KDE), a frameless panel window gets pushed
            // below the top desktop panel strut (e.g. +27px). True fullscreen mode covers
            // struts cleanly at (0,0), while macOS/Windows keep non-activating panel mode.
            kind: isLinux ? "normal" : "panel",
            frame: "none",
            level: "aboveDock",
            defaultMode: isLinux ? "fullScreen" : "normal",
            taskbar: false,
            focusable: true,
            activate: isLinux,
            pointerEvents: "auto",
            transparent: true,
            shadow: false,
            resizable: false,
            movable: false,
            closeOnEscape: false,
            workspaces: "all",
            defaultPosition: { x: originX, y: originY },
            defaultSize: { width: screenWidth, height: screenHeight },
          },
        );
        captureWinRef = win;
        win.on("close", () => {
          cleanupSessionState();
        });
        win.focus();
      } catch (err) {
        console.error("[Vonono] startCapture error:", err);
        cleanupSessionState();
        lastAction.set({
          kind: "error",
          message: `打开截图选区失败: ${String(err)}`,
        });
        restorePrefsIfNeeded();
      } finally {
        capturePending = false;
      }
    }, delayMs);
  };

  // Desktop-only lifecycle: stay alive in tray, register tray menu and global shortcut
  if (desktopAvailable) {
    Application.setQuitMode("explicit");
    Application.on("reopen", () => prefsOpen.set(true));

    effect(() => {
      const cfg = settings();
      const t = strings();
      const hkLabel = formatHotkeyLabel(cfg.hotkey);
      const recHkLabel = formatHotkeyLabel(cfg.recordHotkey);
      const histHkLabel = formatHotkeyLabel(cfg.historyHotkey);
      Tray.set({
        icon: trayIcon,
        tooltip: `TRI (${hkLabel} / ${recHkLabel})`,
        menu: [
          {
            label: `${t.trayCapture} (${hkLabel})`,
            onSelect: () => startCapture("capture", false),
          },
          {
            label: `${t.trayQuickRecord} (${recHkLabel})`,
            onSelect: () => startCapture("gif", false),
          },
          {
            label: `${t.trayHistory} (${histHkLabel})`,
            onSelect: () => openHistoryWindow(),
          },
          { type: "separator" },
          {
            label: t.trayPrefs,
            onSelect: () => {
              prefsOpen.set(true);
            },
          },
          {
            label: t.trayThemes,
            submenu: THEME_STYLE_OPTIONS.map((opt) => ({
              label: opt.label,
              checked: cfg.themeStyle === opt.value,
              onSelect: () => setThemeStyle(opt.value),
            })),
          },
          { type: "separator" },
          {
            label: t.trayCheckUpdates,
            onSelect: () => void handleCheckForUpdates(),
          },
          {
            label: t.trayAbout,
            onSelect: () => openAboutWindow(),
          },
          { type: "separator" },
          {
            label: t.trayQuit,
            role: "quit",
          },
        ],
      });
    });

    effect(() => {
      if (recordingHotkey()) return;
      const hk = settings().hotkey;
      let cancelled = false;
      void GlobalShortcut.register(hk, () => {
        console.log("[Vonono] global shortcut pressed:", hk);
        startCapture("capture");
      }).then((ok) => {
        console.log("[Vonono] global shortcut register:", hk, ok);
        if (!cancelled) hotkeyRegistered.set(ok);
      });
      return () => {
        cancelled = true;
        GlobalShortcut.unregister(hk);
      };
    });

    effect(() => {
      if (recordingHotkey()) return;
      const recHk = settings().recordHotkey;
      if (!recHk || recHk === settings().hotkey) return;
      let cancelled = false;
      void GlobalShortcut.register(recHk, () => {
        console.log("[Vonono] quick record shortcut pressed:", recHk);
        startCapture("gif");
      }).then((ok) => {
        console.log("[Vonono] quick record shortcut register:", recHk, ok);
        if (!cancelled) recordHotkeyRegistered.set(ok);
      });
      return () => {
        cancelled = true;
        GlobalShortcut.unregister(recHk);
      };
    });

    effect(() => {
      if (recordingHotkey()) return;
      const histHk = settings().historyHotkey;
      if (!histHk || histHk === settings().hotkey || histHk === settings().recordHotkey) return;
      let cancelled = false;
      void GlobalShortcut.register(histHk, () => {
        console.log("[TRI] history shortcut pressed:", histHk);
        toggleHistoryWindow();
      }).then((ok) => {
        console.log("[TRI] history shortcut register:", histHk, ok);
        if (!cancelled) historyHotkeyRegistered.set(ok);
      });
      return () => {
        cancelled = true;
        GlobalShortcut.unregister(histHk);
      };
    });
  }

  return (
    <Window
      id="prefs"
      title={strings().prefsTitle}
      open={prefsOpen()}
      onOpenChange={(e) => {
        if (!e.open) prefsOpen.set(false);
      }}
      defaultSize={{ width: 560, height: 496 }}
      defaultPosition="center"
      resizable={true}
    >
      <PreferencesWindow
        settings={settings}
        palette={palette}
        systemScheme={colorScheme}
        lang={resolvedLang}
        strings={strings}
        hasScreenPermission={hasPermission}
        hotkeyRegistered={hotkeyRegistered}
        recordHotkeyRegistered={recordHotkeyRegistered}
        historyHotkeyRegistered={historyHotkeyRegistered}
        onChangeColorMode={setColorMode}
        onChangeThemeStyle={setThemeStyle}
        onChangeLanguage={setLanguage}
        onChangeCustomColor={setCustomColor}
        onResetCustomColors={resetCustomColors}
        onChangeHotkey={setHotkey}
        onChangeRecordHotkey={setRecordHotkey}
        onChangeHistoryHotkey={setHistoryHotkey}
        onRecordingHotkeyChange={(rec) => recordingHotkey.set(rec)}
        onToggleDoubleClickCopy={toggleDoubleClickCopy}
        onToggleToolbarItem={toggleToolbarItem}
        onSelectAllToolbarItems={selectAllToolbarItems}
        onOpenSaveDir={() => {
          ScreenCapture.openDirectory(settings().saveDir);
        }}
        onOpenPermissionSettings={() => {
          ScreenCapture.openScreenPermissionSettings();
        }}
      />
    </Window>
  );
}

mount(App);
