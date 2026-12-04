import type { LanguageMode, ResolvedLanguage, ToolbarToggleKey } from "./types";

export function resolveLanguage(mode: LanguageMode, systemLocale: string): ResolvedLanguage {
  if (mode === "zh" || mode === "en") return mode;
  return systemLocale.toLowerCase().startsWith("zh") ? "zh" : "en";
}

export interface Strings {
  appName: string;
  prefsTitle: string;
  tabGeneral: string;
  tabAppearance: string;
  tabToolbar: string;
  tabHistory: string;
  btnCapture: string;
  btnRecord: string;
  btnOpen: string;
  btnRestoreAll: string;
  btnResetColors: string;
  btnClear: string;
  btnAuthorize: string;
  sectionAppearance: string;
  appearanceSystem: string;
  appearanceLight: string;
  appearanceDark: string;
  labelSystem: string;
  labelThemes: string;
  labelAnnotColors: string;
  labelCustomHex: string;
  sectionLanguage: string;
  langSystem: string;
  langZh: string;
  langEn: string;
  sectionShortcuts: string;
  labelCaptureHotkey: string;
  labelCaptureHotkeyConflict: string;
  labelRecordHotkey: string;
  labelRecordHotkeyConflict: string;
  labelHistoryHotkey: string;
  labelHistoryHotkeyConflict: string;
  recordingPrompt: string;
  recordNeedModifier: string;
  recordConflict: string;
  labelSaveDir: string;
  labelDoubleClickCopy: string;
  needPermission: string;
  sectionToolbar: string;
  toolbarPreviewEmpty: string;
  sectionHistory: string;
  historyTitle: string;
  historyEmpty: string;
  historyEmptyHint: string;
  kindPng: string;
  kindScroll: string;
  kindGif: string;
  trayCapture: string;
  trayFullscreen: string;
  trayQuickRecord: string;
  trayHistory: string;
  trayPrefs: string;
  trayThemes: string;
  trayCheckUpdates: string;
  trayAbout: string;
  trayQuit: string;
  aboutTagline: string;
  aboutClose: string;
  aboutCheckUpdates: string;
  aboutCheckingUpdates: string;
  aboutDevModeUpdaterHint: (ver: string) => string;
  aboutUpToDateHint: (ver: string) => string;
  followSystemPrefix: string;
  currentAppearancePrefix: string;
  themeLightLabel: string;
  themeDarkLabel: string;
  // Capture overlay & tools
  freeSelection: string;
  windowSnap: string;
  fullScreen: string;
  cornerRadiusShort: string;
  hoverHintCapture: string;
  hoverHintGif: string;
  magnifierHint: string;
  noQrDetected: string;
  qrCopyPrefix: string;
  // Sub-bar
  modeMosaic: string;
  modeBlur: string;
  emojiPickerTitle: string;
  emojiSearchPlaceholder: string;
  emojiMoreLabel: string;
  // Scroll / GIF / OCR
  scrollPreviewTitle: string;
  scrollFramesSuffix: string;
  scrollWaiting: string;
  gifEncoding: string;
  // Relative time
  justNow: string;
  minutesAgo: (n: number) => string;
  hoursAgo: (n: number) => string;
  daysAgo: (n: number) => string;
  // Toolbar short labels & tooltips
  toolbarLabels: Record<ToolbarToggleKey, string>;
  toolbarTips: Record<ToolbarToggleKey | "undo" | "copy", string>;
  // Actions / status
  actionCopied: string;
  actionSaved: string;
  actionPinned: string;
}

const ZH: Strings = {
  appName: "TRI",
  prefsTitle: "TRI 偏好设置",
  tabGeneral: "通用",
  tabAppearance: "外观",
  tabToolbar: "工具栏",
  tabHistory: "历史",
  btnCapture: "截图",
  btnRecord: "录屏",
  btnOpen: "打开",
  btnRestoreAll: "全部恢复",
  btnResetColors: "恢复默认",
  btnClear: "清空",
  btnAuthorize: "授权",
  sectionAppearance: "外观与配色",
  appearanceSystem: "系统",
  appearanceLight: "浅色",
  appearanceDark: "深色",
  labelSystem: "系统",
  labelThemes: "主题",
  labelAnnotColors: "标注 5 色板（点击可自定义）",
  labelCustomHex: "自定义色值",
  sectionLanguage: "语言",
  langSystem: "跟随系统",
  langZh: "简体中文",
  langEn: "English",
  sectionShortcuts: "快捷键与通用",
  labelCaptureHotkey: "截图快捷键",
  labelCaptureHotkeyConflict: "截图快捷键（被占用，点击重录）",
  labelRecordHotkey: "录屏快捷键",
  labelRecordHotkeyConflict: "录屏快捷键（被占用，点击重录）",
  labelHistoryHotkey: "历史快捷键",
  labelHistoryHotkeyConflict: "历史快捷键（被占用，点击重录）",
  recordingPrompt: "请按下快捷键…",
  recordNeedModifier: "请搭配修饰键组合（Esc 取消）",
  recordConflict: "与另一快捷键冲突，请换一个组合",
  labelSaveDir: "保存目录",
  labelDoubleClickCopy: "双击选区复制",
  needPermission: "需要屏幕录制权限",
  sectionToolbar: "截图工具栏",
  toolbarPreviewEmpty: "仅保留撤销与复制",
  sectionHistory: "最近记录",
  historyTitle: "本地最近截图",
  historyEmpty: "暂无本地截图历史",
  historyEmptyHint: "复制、保存、贴图、长截图或录 GIF 后自动暂存最近 20 条（纯本地）",
  kindPng: "PNG",
  kindScroll: "长图",
  kindGif: "GIF",
  trayCapture: "截图",
  trayFullscreen: "截取全屏",
  trayQuickRecord: "录 GIF",
  trayHistory: "最近历史",
  trayPrefs: "设置…",
  trayThemes: "主题",
  trayCheckUpdates: "检查更新…",
  trayAbout: "关于 TRI",
  trayQuit: "退出",
  aboutTagline: "原生跨平台截图、长截图、GIF 与贴图工作室",
  aboutClose: "关闭",
  aboutCheckUpdates: "检查更新…",
  aboutCheckingUpdates: "正在检查更新…",
  aboutDevModeUpdaterHint: (ver) => `开发版 v${ver} · 原生自动更新在正式打包版中激活`,
  aboutUpToDateHint: (ver) => `当前已是最新版本 v${ver}`,
  followSystemPrefix: "跟随系统",
  currentAppearancePrefix: "当前外观",
  themeLightLabel: "浅色（系统）",
  themeDarkLabel: "深色（系统）",
  freeSelection: "自由选区",
  windowSnap: "窗口吸附",
  fullScreen: "全屏",
  cornerRadiusShort: "圆角",
  hoverHintCapture: "单击窗口或桌面全屏 · 拖拽框选 · F 全屏 · C 取色 · Esc 退出",
  hoverHintGif: "框选或单击窗口立即开始录 GIF · Esc 退出",
  magnifierHint: "C 取色 · Tab",
  noQrDetected: "选区内未检测到二维码",
  qrCopyPrefix: "点击复制",
  modeMosaic: "马赛克",
  modeBlur: "模糊",
  emojiPickerTitle: "全部表情",
  emojiSearchPlaceholder: "搜索表情…",
  emojiMoreLabel: "更多表情",
  scrollPreviewTitle: "预览",
  scrollFramesSuffix: "段",
  scrollWaiting: "滚动以拼接…",
  gifEncoding: "生成中…",
  justNow: "刚刚",
  minutesAgo: (n) => `${n} 分钟前`,
  hoursAgo: (n) => `${n} 小时前`,
  daysAgo: (n) => `${n} 天前`,
  toolbarLabels: {
    shape: "图形",
    arrow: "箭头",
    highlighter: "荧光笔",
    spotlight: "聚光灯",
    number: "序号",
    mosaic: "马赛克",
    text: "文字",
    emoji: "表情",
    scroll: "长截图",
    gif: "录 GIF",
    ocr: "OCR",
    qr: "二维码",
    pin: "贴图",
    save: "保存",
  },
  toolbarTips: {
    shape: "图形（△ □ ○）",
    arrow: "箭头标注",
    highlighter: "荧光笔（按住 Shift 直线）",
    spotlight: "聚光灯高亮",
    number: "序号标注",
    mosaic: "马赛克 / 模糊",
    text: "文字标注",
    emoji: "表情贴图",
    undo: "撤销上一步",
    scroll: "滚动长截图",
    gif: "开始录制 GIF",
    ocr: "离线 OCR 识字",
    qr: "扫描二维码",
    pin: "贴图到屏幕",
    save: "保存为 PNG",
    copy: "复制到剪贴板",
  },
  actionCopied: "已复制",
  actionSaved: "已保存",
  actionPinned: "已贴图",
};

const EN: Strings = {
  appName: "TRI",
  prefsTitle: "TRI Preferences",
  tabGeneral: "General",
  tabAppearance: "Appearance",
  tabToolbar: "Toolbar",
  tabHistory: "History",
  btnCapture: "Capture",
  btnRecord: "Record",
  btnOpen: "Open",
  btnRestoreAll: "Restore All",
  btnResetColors: "Reset",
  btnClear: "Clear",
  btnAuthorize: "Grant",
  sectionAppearance: "Appearance & Themes",
  appearanceSystem: "System",
  appearanceLight: "Light",
  appearanceDark: "Dark",
  labelSystem: "Mode",
  labelThemes: "Themes",
  labelAnnotColors: "5 Annotation Colors (click to customize)",
  labelCustomHex: "Custom HEX",
  sectionLanguage: "Language",
  langSystem: "System",
  langZh: "简体中文",
  langEn: "English",
  sectionShortcuts: "Shortcuts & General",
  labelCaptureHotkey: "Capture Shortcut",
  labelCaptureHotkeyConflict: "Capture Shortcut (conflict, click to record)",
  labelRecordHotkey: "Record GIF Shortcut",
  labelRecordHotkeyConflict: "Record GIF Shortcut (conflict, click to record)",
  labelHistoryHotkey: "History Shortcut",
  labelHistoryHotkeyConflict: "History Shortcut (conflict, click to record)",
  recordingPrompt: "Press shortcut…",
  recordNeedModifier: "Use a modifier key combo (Esc to cancel)",
  recordConflict: "Conflicts with the other shortcut",
  labelSaveDir: "Save Folder",
  labelDoubleClickCopy: "Double-click selection to copy",
  needPermission: "Screen Recording permission required",
  sectionToolbar: "Capture Toolbar",
  toolbarPreviewEmpty: "Undo & Copy only",
  sectionHistory: "Recent Captures",
  historyTitle: "Recent Captures",
  historyEmpty: "No local captures yet",
  historyEmptyHint: "Up to 20 recent screenshots, scrolls & GIFs are cached locally",
  kindPng: "PNG",
  kindScroll: "Scroll",
  kindGif: "GIF",
  trayCapture: "Capture",
  trayFullscreen: "Capture Full Screen",
  trayQuickRecord: "Record GIF",
  trayHistory: "Recent History",
  trayPrefs: "Settings…",
  trayThemes: "Theme",
  trayCheckUpdates: "Check for Updates…",
  trayAbout: "About TRI",
  trayQuit: "Quit",
  aboutTagline: "Native Screenshot, Scroll, GIF & Pin Studio",
  aboutClose: "Close",
  aboutCheckUpdates: "Check for Updates…",
  aboutCheckingUpdates: "Checking for updates…",
  aboutDevModeUpdaterHint: (ver) => `Dev build v${ver} · Native updater activates in packaged releases`,
  aboutUpToDateHint: (ver) => `You’re up to date (v${ver})`,
  followSystemPrefix: "System",
  currentAppearancePrefix: "Theme",
  themeLightLabel: "Light (System)",
  themeDarkLabel: "Dark (System)",
  freeSelection: "Region",
  windowSnap: "Window",
  fullScreen: "Full Screen",
  cornerRadiusShort: "R",
  hoverHintCapture: "Click window/desktop · Drag · F Full Screen · C Pick · Esc",
  hoverHintGif: "Select region or window to start GIF · Esc Exit",
  magnifierHint: "C Pick · Tab",
  noQrDetected: "No QR code detected",
  qrCopyPrefix: "Click to copy",
  modeMosaic: "Mosaic",
  modeBlur: "Blur",
  emojiPickerTitle: "All Emojis",
  emojiSearchPlaceholder: "Search emoji…",
  emojiMoreLabel: "More emojis",
  scrollPreviewTitle: "Preview",
  scrollFramesSuffix: "frames",
  scrollWaiting: "Scroll to stitch…",
  gifEncoding: "Encoding…",
  justNow: "Just now",
  minutesAgo: (n) => `${n}m ago`,
  hoursAgo: (n) => `${n}h ago`,
  daysAgo: (n) => `${n}d ago`,
  toolbarLabels: {
    shape: "Shapes",
    arrow: "Arrow",
    highlighter: "Marker",
    spotlight: "Spotlight",
    number: "Step",
    mosaic: "Blur",
    text: "Text",
    emoji: "Emoji",
    scroll: "Scroll",
    gif: "GIF",
    ocr: "OCR",
    qr: "QR",
    pin: "Pin",
    save: "Save",
  },
  toolbarTips: {
    shape: "Shapes (△ □ ○)",
    arrow: "Arrow",
    highlighter: "Highlighter (Shift for straight line)",
    spotlight: "Spotlight Highlight",
    number: "Step Counter",
    mosaic: "Mosaic / Blur",
    text: "Text",
    emoji: "Emoji Sticker",
    undo: "Undo",
    scroll: "Scrolling Capture",
    gif: "Record GIF",
    ocr: "Offline OCR",
    qr: "Scan QR Code",
    pin: "Pin to Screen",
    save: "Save PNG",
    copy: "Copy to Clipboard",
  },
  actionCopied: "Copied",
  actionSaved: "Saved",
  actionPinned: "Pinned",
};

export function getStrings(lang: ResolvedLanguage): Strings {
  return lang === "en" ? EN : ZH;
}
