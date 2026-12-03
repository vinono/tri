import { Image, Scroll, signal, Text, View, type KeyEvent, type ViewRef } from "nsh";
import { HoverCard, Input } from "nsh/base";
import appIcon from "../assets/app-icon.svg";
import { getStrings, type Strings } from "./i18n";
import { AppIcon } from "./icons";
import {
  APPEARANCE_OPTIONS,
  DEFAULT_ANNOTATION_COLORS,
  FONT_MONO,
  formatHotkeyLabel,
  PRESET_COLOR_SWATCHES,
  type ThemePalette,
} from "./theme";
import { TOOLBAR_BUTTON_META } from "./toolbarConfig";
import {
  ALL_TOOLBAR_KEYS,
  type AppearanceMode,
  type AppSettings,
  type CaptureHistoryItem,
  type LanguageMode,
  type LastActionInfo,
  type ResolvedLanguage,
  type ToolbarToggleKey,
} from "./types";

export type PrefsTabKey = "general" | "appearance" | "toolbar" | "history";

export interface PreferencesWindowProps {
  settings: () => AppSettings;
  palette: () => ThemePalette;
  systemScheme: () => "light" | "dark";
  lang?: () => ResolvedLanguage;
  strings?: () => Strings;
  hasScreenPermission: () => boolean;
  hotkeyRegistered: () => boolean;
  recordHotkeyRegistered: () => boolean;
  lastAction: () => LastActionInfo | null;
  historyItems: () => CaptureHistoryItem[];
  onChangeAppearance: (mode: AppearanceMode) => void;
  onChangeLanguage?: (mode: LanguageMode) => void;
  onChangeCustomColor?: (index: number, hex: string) => void;
  onResetCustomColors?: () => void;
  onChangeHotkey: (shortcut: string) => void;
  onChangeRecordHotkey: (shortcut: string) => void;
  onRecordingHotkeyChange?: (recording: boolean) => void;
  onToggleDoubleClickCopy: () => void;
  onToggleToolbarItem: (key: ToolbarToggleKey) => void;
  onSelectAllToolbarItems: () => void;
  onStartCapture: () => void;
  onStartQuickRecord: () => void;
  onOpenSaveDir: () => void;
  onOpenPermissionSettings: () => void;
  onRevealPath: (path: string) => void;
  onCopyHistoryItem: (item: CaptureHistoryItem) => void | Promise<void>;
  onPinHistoryItem: (item: CaptureHistoryItem) => void | Promise<void>;
  onDeleteHistoryItem: (id: string) => void;
  onClearHistory: () => void;
}

const BASE_APPEARANCE_OPTIONS = APPEARANCE_OPTIONS.filter((o) => o.group === "base");
const DEVELOPER_APPEARANCE_OPTIONS = APPEARANCE_OPTIONS.filter((o) => o.group === "developer");

const MODIFIER_ONLY_KEYS = new Set([
  "meta",
  "shift",
  "control",
  "alt",
  "super",
  "os",
  "capslock",
  "dead",
  "unidentified",
  "",
]);

function normalizeShortcutKey(e: KeyEvent): string {
  const code = e.code || "";
  if (/^Key[A-Z]$/.test(code)) return code.slice(3).toLowerCase();
  if (/^Digit[0-9]$/.test(code)) return code.slice(5);
  if (/^F([1-9]|1[0-2])$/.test(code)) return code.toLowerCase();
  const codeMap: Record<string, string> = {
    Space: "space",
    Minus: "-",
    Equal: "=",
    BracketLeft: "[",
    BracketRight: "]",
    Backslash: "\\",
    Semicolon: ";",
    Quote: "'",
    Backquote: "`",
    Comma: ",",
    Period: ".",
    Slash: "/",
    ArrowUp: "up",
    ArrowDown: "down",
    ArrowLeft: "left",
    ArrowRight: "right",
    Escape: "escape",
    Tab: "tab",
    Enter: "enter",
    Backspace: "backspace",
    Delete: "delete",
  };
  if (code in codeMap) return codeMap[code];
  const raw = (e.key || "").toLowerCase();
  if (raw === " ") return "space";
  if (raw === "arrowup") return "up";
  if (raw === "arrowdown") return "down";
  if (raw === "arrowleft") return "left";
  if (raw === "arrowright") return "right";
  return raw;
}

function previewBoxFor(w: number, h: number, maxW = 264, maxH = 196): { width: number; height: number } {
  const sw = Math.max(1, w);
  const sh = Math.max(1, h);
  const scale = Math.min(maxW / sw, maxH / sh, 1);
  return {
    width: Math.max(72, Math.round(sw * scale)),
    height: Math.max(48, Math.round(sh * scale)),
  };
}

function formatRelativeTime(createdAt: number, t: Strings): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - createdAt) / 1000));
  if (diffSec < 60) return t.justNow;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return t.minutesAgo(mins);
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return t.hoursAgo(hrs);
  return t.daysAgo(Math.floor(hrs / 24));
}

function kindBadgeLabel(kind: CaptureHistoryItem["kind"], t: Strings): string {
  if (kind === "scroll") return t.kindScroll;
  if (kind === "gif") return t.kindGif;
  return t.kindPng;
}

function normalizeHexInput(raw: string): string | null {
  const clean = raw.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return `#${clean.toLowerCase()}`;
  }
  return null;
}

export function PreferencesWindow(props: PreferencesWindowProps) {
  const pal = () => props.palette();
  const cfg = () => props.settings();
  const lang = () => (props.lang ? props.lang() : "zh");
  const t = () => (props.strings ? props.strings() : getStrings(lang()));
  const enabledSet = () => new Set<ToolbarToggleKey>(cfg().toolbarItems);
  const customColors = () =>
    cfg().customColors && cfg().customColors.length === 5
      ? cfg().customColors
      : DEFAULT_ANNOTATION_COLORS;

  const activeTab = signal<PrefsTabKey>("general");
  const selectedColorSlot = signal<number>(0);
  const hexDraft = signal<string>(customColors()[0] ?? DEFAULT_ANNOTATION_COLORS[0]);
  const recordingTarget = signal<"capture" | "record" | null>(null);
  const recordHint = signal<string | null>(null);
  let captureKeyRef: ViewRef | null = null;
  let recordKeyRef: ViewRef | null = null;

  const selectColorSlot = (idx: number) => {
    selectedColorSlot.set(idx);
    hexDraft.set(customColors()[idx] ?? DEFAULT_ANNOTATION_COLORS[idx]);
  };

  const applyColorToSlot = (hex: string) => {
    const idx = selectedColorSlot();
    hexDraft.set(hex);
    props.onChangeCustomColor?.(idx, hex);
  };

  const setRecording = (next: "capture" | "record" | null) => {
    recordingTarget.set(next);
    recordHint.set(null);
    props.onRecordingHotkeyChange?.(next !== null);
    if (next !== null) {
      const targetRef = next === "capture" ? captureKeyRef : recordKeyRef;
      try {
        targetRef?.focus();
      } catch {
        // ignore
      }
      setTimeout(() => {
        try {
          targetRef?.focus();
        } catch {
          // ignore
        }
      }, 10);
    }
  };

  const toggleRecording = (target: "capture" | "record") => {
    setRecording(recordingTarget() === target ? null : target);
  };

  const handleRecordKeyDown = (e: KeyEvent) => {
    const target = recordingTarget();
    if (!target || e.repeat) return;

    const key = normalizeShortcutKey(e);
    const hasAnyMod =
      e.modifiers.platform || e.modifiers.control || e.modifiers.alt || e.modifiers.shift;

    if (key === "escape" && !hasAnyMod) {
      setRecording(null);
      return;
    }

    if (MODIFIER_ONLY_KEYS.has(key)) return;

    const isFnKey = /^f([1-9]|1[0-2])$/.test(key);
    if (!hasAnyMod && !isFnKey) {
      recordHint.set(t().recordNeedModifier);
      return;
    }

    const parts: string[] = [];
    if (e.modifiers.platform) parts.push("mod");
    if (e.modifiers.control) parts.push("ctrl");
    if (e.modifiers.alt) parts.push("alt");
    if (e.modifiers.shift) parts.push("shift");
    parts.push(key);
    const combo = parts.join("+");

    const other = target === "capture" ? cfg().recordHotkey : cfg().hotkey;
    if (combo === other) {
      recordHint.set(t().recordConflict);
      return;
    }

    if (target === "capture") {
      props.onChangeHotkey(combo);
    } else {
      props.onChangeRecordHotkey(combo);
    }
    setRecording(null);
  };

  const segmentTrackBg = () =>
    pal().name === "light"
      ? "#e5e5ea"
      : pal().name === "dark"
        ? "#2c2c2e"
        : pal().surfaceWindow;

  const activeSegmentBg = () =>
    pal().name === "light"
      ? "#ffffff"
      : pal().name === "dark"
        ? "#48484a"
        : pal().surfaceHover;

  const baseAppearanceLabel = (val: AppearanceMode): string => {
    if (val === "system") return t().appearanceSystem;
    if (val === "light") return t().appearanceLight;
    return t().appearanceDark;
  };

  const currentAppearanceSummary = (): string => {
    const mode = cfg().appearance;
    if (mode === "system") {
      const sysLabel = props.systemScheme() === "dark" ? t().themeDarkLabel : t().themeLightLabel;
      return `${t().followSystemPrefix}: ${sysLabel}`;
    }
    if (mode === "light") return `${t().currentAppearancePrefix}: ${t().themeLightLabel}`;
    if (mode === "dark") return `${t().currentAppearancePrefix}: ${t().themeDarkLabel}`;
    return `${t().currentAppearancePrefix}: ${pal().label}`;
  };

  const annotEnabled = () =>
    TOOLBAR_BUTTON_META.filter((m) => m.group === "annotate" && enabledSet().has(m.key));
  const captureEnabled = () =>
    TOOLBAR_BUTTON_META.filter((m) => m.group === "capture" && enabledSet().has(m.key));
  const exportEnabled = () =>
    TOOLBAR_BUTTON_META.filter((m) => m.group === "export" && enabledSet().has(m.key));

  const tabs: { key: PrefsTabKey; label: () => string }[] = [
    { key: "general", label: () => t().tabGeneral },
    { key: "appearance", label: () => t().tabAppearance },
    { key: "toolbar", label: () => t().tabToolbar },
    { key: "history", label: () => t().tabHistory },
  ];

  const langOptions: { value: LanguageMode; label: () => string }[] = [
    { value: "system", label: () => t().langSystem },
    { value: "zh", label: () => t().langZh },
    { value: "en", label: () => t().langEn },
  ];

  return (
    <View
      captureKeys={recordingTarget() !== null ? "all" : "none"}
      onKeyDown={handleRecordKeyDown}
      style={{ flex: 1, backgroundColor: pal().surfaceWindow, flexDirection: "column" }}
    >
      {/* Fixed Header + Top Segmented Tabs */}
      <View
        style={{
          paddingHorizontal: 18,
          paddingTop: 16,
          paddingBottom: 12,
          gap: 12,
          borderBottomWidth: 1,
          borderBottomColor: pal().borderHairline,
          backgroundColor: pal().surfaceWindow,
        }}
      >
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
            <Image src={appIcon} fadeDuration={0} style={{ width: 32, height: 32, borderRadius: 7 }} />
            <Text style={{ fontSize: 16, fontWeight: "700", color: pal().inkPrimary }}>
              {t().appName}
            </Text>
          </View>

          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <View
              role="button"
              testID="quick-record-btn"
              accessibilityLabel={t().trayQuickRecord}
              onPress={() => props.onStartQuickRecord()}
              hoverStyle={{ backgroundColor: pal().surfaceHover }}
              activeStyle={{ scale: 0.96 }}
              style={{
                paddingHorizontal: 11,
                height: 31,
                borderRadius: 8,
                backgroundColor: pal().surfaceSubtle,
                borderWidth: 1,
                borderColor: pal().borderHairline,
                flexDirection: "row",
                alignItems: "center",
                gap: 5,
                cursor: "pointer",
              }}
            >
              <AppIcon name="gif" size={13.5} color={pal().inkPrimary} />
              <Text style={{ fontSize: 12, fontWeight: "600", color: pal().inkPrimary }}>
                {t().btnRecord}
              </Text>
            </View>

            <View
              role="button"
              testID="start-capture-btn"
              accessibilityLabel={t().trayCapture}
              onPress={() => props.onStartCapture()}
              hoverStyle={{ backgroundColor: pal().ctaBgHover }}
              activeStyle={{ scale: 0.96 }}
              style={{
                paddingHorizontal: 13,
                height: 31,
                borderRadius: 8,
                backgroundColor: pal().ctaBg,
                justifyContent: "center",
                alignItems: "center",
                cursor: "pointer",
              }}
            >
              <Text style={{ fontSize: 12, fontWeight: "600", color: pal().ctaInk }}>
                {`${t().btnCapture} (${formatHotkeyLabel(cfg().hotkey)})`}
              </Text>
            </View>
          </View>
        </View>

        {/* Option A: Compact Top Segmented Tab Bar */}
        <View
          role="tablist"
          style={{
            flexDirection: "row",
            alignItems: "center",
            padding: 3,
            borderRadius: 9,
            backgroundColor: segmentTrackBg(),
            borderWidth: 1,
            borderColor: pal().borderHairline,
            gap: 2,
          }}
        >
          {tabs.map((tab) => {
            const active = () => activeTab() === tab.key;
            return (
              <View
                role="tab"
                testID={`prefs-tab-${tab.key}`}
                accessibilityState={{ selected: active() }}
                onPress={() => {
                  if (recordingTarget() !== null) setRecording(null);
                  activeTab.set(tab.key);
                }}
                activeStyle={{ scale: 0.98 }}
                style={{
                  flex: 1,
                  height: 28,
                  borderRadius: 6,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 5,
                  backgroundColor: active() ? activeSegmentBg() : "transparent",
                  boxShadow: active()
                    ? pal().name === "light"
                      ? "0 1px 2px rgba(0, 0, 0, 0.12)"
                      : "0 1px 2px rgba(0, 0, 0, 0.34)"
                    : undefined,
                  cursor: "pointer",
                }}
              >
                <Text
                  style={{
                    fontSize: 12,
                    fontWeight: active() ? "600" : "500",
                    color: active() ? pal().inkPrimary : pal().inkSecondary,
                  }}
                >
                  {tab.label()}
                </Text>
                <If when={tab.key === "history" && props.historyItems().length > 0}>
                  <Text
                    style={{
                      fontFamily: FONT_MONO,
                      fontSize: 10,
                      fontWeight: "600",
                      color: active() ? pal().accent : pal().inkMuted,
                      fontVariant: ["tabular-nums"],
                    }}
                  >
                    {String(props.historyItems().length)}
                  </Text>
                </If>
              </View>
            );
          })}
        </View>

        {/* Transient last action status strip */}
        <If when={props.lastAction()}>
          {(act) => (
            <View
              style={{
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                paddingHorizontal: 12,
                paddingVertical: 6,
                borderRadius: 8,
                backgroundColor: pal().surfaceSubtle,
                borderWidth: 1,
                borderColor: pal().borderHairline,
              }}
            >
              <View
                style={{
                  width: 7,
                  height: 7,
                  borderRadius: 99,
                  backgroundColor: act().kind === "error" ? "#ff453a" : pal().success,
                }}
              />
              <Text style={{ fontSize: 11.5, fontWeight: "500", color: pal().inkPrimary, flex: 1 }}>
                {act().message}
              </Text>
              <If when={act().path}>
                {(p) => (
                  <View
                    role="button"
                    onPress={() => props.onRevealPath(p())}
                    activeStyle={{ scale: 0.96 }}
                    style={{ paddingHorizontal: 8, paddingVertical: 2, cursor: "pointer" }}
                  >
                    <Text style={{ fontSize: 11.5, fontWeight: "600", color: pal().accent }}>
                      {t().btnOpen}
                    </Text>
                  </View>
                )}
              </If>
            </View>
          )}
        </If>
      </View>

      {/* Scrollable Active Tab Content */}
      <Scroll style={{ flex: 1, backgroundColor: pal().surfaceWindow }}>
        <View style={{ padding: 18, gap: 14 }}>
          {/* TAB 1: GENERAL (Language, Shortcuts, Save Dir, Double-Click, Permission) */}
          <If when={activeTab() === "general"}>
            <View style={{ gap: 14 }}>
              {/* Language Switcher */}
              <View style={{ gap: 6 }}>
                <Text style={{ fontSize: 11.5, fontWeight: "600", color: pal().inkSecondary }}>
                  {t().sectionLanguage}
                </Text>
                <View
                  style={{
                    backgroundColor: pal().surfaceSubtle,
                    borderWidth: 1,
                    borderColor: pal().borderHairline,
                    borderRadius: 10,
                    paddingHorizontal: 14,
                    paddingVertical: 10,
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                  }}
                >
                  <Text style={{ fontSize: 12.5, fontWeight: "500", color: pal().inkPrimary }}>
                    {t().sectionLanguage}
                  </Text>
                  <View
                    role="radiogroup"
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      padding: 2,
                      borderRadius: 8,
                      backgroundColor: segmentTrackBg(),
                      borderWidth: 1,
                      borderColor: pal().borderHairline,
                      gap: 2,
                    }}
                  >
                    {langOptions.map((opt) => {
                      const checked = () => cfg().language === opt.value;
                      return (
                        <View
                          role="radio"
                          testID={`lang-opt-${opt.value}`}
                          accessibilityState={{ checked: checked() }}
                          onPress={() => props.onChangeLanguage?.(opt.value)}
                          activeStyle={{ scale: 0.97 }}
                          style={{
                            paddingVertical: 4,
                            paddingHorizontal: 11,
                            borderRadius: 6,
                            backgroundColor: checked() ? activeSegmentBg() : "transparent",
                            boxShadow: checked()
                              ? pal().name === "light"
                                ? "0 1px 2px rgba(0, 0, 0, 0.12)"
                                : "0 1px 2px rgba(0, 0, 0, 0.32)"
                              : undefined,
                            cursor: "pointer",
                          }}
                        >
                          <Text
                            style={{
                              fontSize: 11.5,
                              fontWeight: checked() ? "600" : "500",
                              color: checked() ? pal().inkPrimary : pal().inkSecondary,
                            }}
                          >
                            {opt.label()}
                          </Text>
                        </View>
                      );
                    })}
                  </View>
                </View>
              </View>

              {/* Shortcuts & General Settings Card */}
              <View style={{ gap: 6 }}>
                <Text style={{ fontSize: 11.5, fontWeight: "600", color: pal().inkSecondary }}>
                  {t().sectionShortcuts}
                </Text>
                <View
                  style={{
                    backgroundColor: pal().surfaceSubtle,
                    borderWidth: 1,
                    borderColor: pal().borderHairline,
                    borderRadius: 10,
                  }}
                >
                  {/* Capture hotkey */}
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      paddingHorizontal: 14,
                      paddingVertical: 10,
                    }}
                  >
                    <View style={{ gap: 2 }}>
                      <Text style={{ fontSize: 12.5, fontWeight: "500", color: pal().inkPrimary }}>
                        {props.hotkeyRegistered()
                          ? t().labelCaptureHotkey
                          : t().labelCaptureHotkeyConflict}
                      </Text>
                      <If when={recordingTarget() === "capture" && recordHint() !== null}>
                        <Text style={{ fontSize: 10.5, color: "#ff453a" }}>
                          {recordHint() ?? ""}
                        </Text>
                      </If>
                    </View>
                    <View
                      ref={(node) => {
                        captureKeyRef = node;
                      }}
                      role="button"
                      focusable={true}
                      captureKeys={recordingTarget() === "capture" ? "all" : "none"}
                      testID="hotkey-cycle-btn"
                      accessibilityLabel={t().labelCaptureHotkey}
                      onPress={() => toggleRecording("capture")}
                      hoverStyle={{ borderColor: pal().accent }}
                      activeStyle={{ scale: 0.96 }}
                      style={{
                        minWidth: 102,
                        paddingHorizontal: 11,
                        paddingVertical: 4,
                        borderRadius: 6,
                        backgroundColor:
                          recordingTarget() === "capture" ? pal().accentSoft : pal().kbdBg,
                        borderWidth: 1,
                        borderColor:
                          recordingTarget() === "capture" ? pal().accent : pal().kbdBorder,
                        alignItems: "center",
                        cursor: "pointer",
                      }}
                    >
                      <Text
                        style={{
                          fontFamily: FONT_MONO,
                          fontSize: 11.5,
                          fontWeight: "600",
                          color: recordingTarget() === "capture" ? pal().accent : pal().kbdInk,
                          fontVariant: ["tabular-nums"],
                        }}
                      >
                        {recordingTarget() === "capture"
                          ? t().recordingPrompt
                          : formatHotkeyLabel(cfg().hotkey)}
                      </Text>
                    </View>
                  </View>

                  <View style={{ height: 1, backgroundColor: pal().borderHairline }} />

                  {/* Quick Record (GIF) hotkey */}
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      paddingHorizontal: 14,
                      paddingVertical: 10,
                    }}
                  >
                    <View style={{ gap: 2 }}>
                      <Text style={{ fontSize: 12.5, fontWeight: "500", color: pal().inkPrimary }}>
                        {props.recordHotkeyRegistered()
                          ? t().labelRecordHotkey
                          : t().labelRecordHotkeyConflict}
                      </Text>
                      <If when={recordingTarget() === "record" && recordHint() !== null}>
                        <Text style={{ fontSize: 10.5, color: "#ff453a" }}>
                          {recordHint() ?? ""}
                        </Text>
                      </If>
                    </View>
                    <View
                      ref={(node) => {
                        recordKeyRef = node;
                      }}
                      role="button"
                      focusable={true}
                      captureKeys={recordingTarget() === "record" ? "all" : "none"}
                      testID="record-hotkey-cycle-btn"
                      accessibilityLabel={t().labelRecordHotkey}
                      onPress={() => toggleRecording("record")}
                      hoverStyle={{ borderColor: pal().accent }}
                      activeStyle={{ scale: 0.96 }}
                      style={{
                        minWidth: 102,
                        paddingHorizontal: 11,
                        paddingVertical: 4,
                        borderRadius: 6,
                        backgroundColor:
                          recordingTarget() === "record" ? pal().accentSoft : pal().kbdBg,
                        borderWidth: 1,
                        borderColor:
                          recordingTarget() === "record" ? pal().accent : pal().kbdBorder,
                        alignItems: "center",
                        cursor: "pointer",
                      }}
                    >
                      <Text
                        style={{
                          fontFamily: FONT_MONO,
                          fontSize: 11.5,
                          fontWeight: "600",
                          color: recordingTarget() === "record" ? pal().accent : pal().kbdInk,
                          fontVariant: ["tabular-nums"],
                        }}
                      >
                        {recordingTarget() === "record"
                          ? t().recordingPrompt
                          : formatHotkeyLabel(cfg().recordHotkey)}
                      </Text>
                    </View>
                  </View>

                  <View style={{ height: 1, backgroundColor: pal().borderHairline }} />

                  {/* Save dir */}
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      paddingHorizontal: 14,
                      paddingVertical: 10,
                    }}
                  >
                    <View style={{ flex: 1, paddingRight: 10, gap: 1 }}>
                      <Text style={{ fontSize: 12.5, fontWeight: "500", color: pal().inkPrimary }}>
                        {t().labelSaveDir}
                      </Text>
                      <Text style={{ fontSize: 11, color: pal().inkMuted, numberOfLines: 1 }}>
                        {cfg().saveDir}
                      </Text>
                    </View>
                    <View
                      role="button"
                      onPress={() => props.onOpenSaveDir()}
                      hoverStyle={{ backgroundColor: pal().surfaceHover }}
                      activeStyle={{ scale: 0.96 }}
                      style={{
                        paddingHorizontal: 10,
                        paddingVertical: 4,
                        borderRadius: 6,
                        borderWidth: 1,
                        borderColor: pal().borderHairline,
                        backgroundColor: pal().surfaceWindow,
                        cursor: "pointer",
                      }}
                    >
                      <Text style={{ fontSize: 11.5, fontWeight: "600", color: pal().accent }}>
                        {t().btnOpen}
                      </Text>
                    </View>
                  </View>

                  <View style={{ height: 1, backgroundColor: pal().borderHairline }} />

                  {/* Double-click copy */}
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      paddingHorizontal: 14,
                      paddingVertical: 10,
                    }}
                  >
                    <Text style={{ fontSize: 12.5, fontWeight: "500", color: pal().inkPrimary }}>
                      {t().labelDoubleClickCopy}
                    </Text>
                    <View
                      role="switch"
                      testID="double-click-switch"
                      accessibilityState={{ checked: cfg().doubleClickCopy }}
                      onPress={() => props.onToggleDoubleClickCopy()}
                      activeStyle={{ scale: 0.95 }}
                      style={{
                        width: 36,
                        height: 20,
                        borderRadius: 99,
                        padding: 2,
                        backgroundColor: cfg().doubleClickCopy ? pal().accent : pal().toggleOff,
                        justifyContent: "center",
                        alignItems: cfg().doubleClickCopy ? "flex-end" : "flex-start",
                        cursor: "pointer",
                      }}
                    >
                      <View
                        style={{
                          width: 16,
                          height: 16,
                          borderRadius: 99,
                          backgroundColor: "#ffffff",
                        }}
                      />
                    </View>
                  </View>

                  <If when={!props.hasScreenPermission()}>
                    <View style={{ height: 1, backgroundColor: pal().borderHairline }} />
                    <View
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                        paddingHorizontal: 14,
                        paddingVertical: 10,
                      }}
                    >
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
                        <View
                          style={{
                            width: 7,
                            height: 7,
                            borderRadius: 99,
                            backgroundColor: "#f59e0b",
                          }}
                        />
                        <Text style={{ fontSize: 12, fontWeight: "500", color: pal().inkPrimary }}>
                          {t().needPermission}
                        </Text>
                      </View>
                      <View
                        role="button"
                        onPress={() => props.onOpenPermissionSettings()}
                        activeStyle={{ scale: 0.96 }}
                        style={{
                          paddingHorizontal: 9,
                          paddingVertical: 3,
                          borderRadius: 6,
                          backgroundColor: pal().accentSoft,
                          borderWidth: 1,
                          borderColor: pal().accentBorder,
                          cursor: "pointer",
                        }}
                      >
                        <Text style={{ fontSize: 11.5, fontWeight: "600", color: pal().accent }}>
                          {t().btnAuthorize}
                        </Text>
                      </View>
                    </View>
                  </If>
                </View>
              </View>
            </View>
          </If>

          {/* TAB 2: APPEARANCE (System / Developer Themes + Custom 5 Annotation Colors) */}
          <If when={activeTab() === "appearance"}>
            <View style={{ gap: 14 }}>
              {/* Themes card */}
              <View style={{ gap: 6 }}>
                <Text style={{ fontSize: 11.5, fontWeight: "600", color: pal().inkSecondary }}>
                  {t().sectionAppearance}
                </Text>
                <View
                  style={{
                    backgroundColor: pal().surfaceSubtle,
                    borderWidth: 1,
                    borderColor: pal().borderHairline,
                    borderRadius: 10,
                    padding: 14,
                    gap: 12,
                  }}
                >
                  <View role="radiogroup" accessibilityLabel={t().sectionAppearance} style={{ gap: 12 }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                      <Text
                        style={{ fontSize: 12.5, fontWeight: "600", color: pal().inkPrimary, width: 56 }}
                      >
                        {t().labelSystem}
                      </Text>
                      <View
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          padding: 2,
                          borderRadius: 8,
                          backgroundColor: segmentTrackBg(),
                          borderWidth: 1,
                          borderColor: pal().borderHairline,
                          gap: 2,
                        }}
                      >
                        {BASE_APPEARANCE_OPTIONS.map((opt) => {
                          const checked = () => cfg().appearance === opt.value;
                          return (
                            <View
                              role="radio"
                              testID={`appearance-${opt.value}`}
                              accessibilityState={{ checked: checked() }}
                              onPress={() => props.onChangeAppearance(opt.value)}
                              activeStyle={{ scale: 0.97 }}
                              style={{
                                paddingVertical: 4,
                                paddingHorizontal: 14,
                                borderRadius: 6,
                                backgroundColor: checked() ? activeSegmentBg() : "transparent",
                                boxShadow: checked()
                                  ? pal().name === "light"
                                    ? "0 1px 2px rgba(0, 0, 0, 0.12)"
                                    : "0 1px 2px rgba(0, 0, 0, 0.32)"
                                  : undefined,
                                cursor: "pointer",
                              }}
                            >
                              <Text
                                style={{
                                  fontSize: 12,
                                  fontWeight: checked() ? "600" : "500",
                                  color: checked() ? pal().inkPrimary : pal().inkSecondary,
                                }}
                              >
                                {baseAppearanceLabel(opt.value)}
                              </Text>
                            </View>
                          );
                        })}
                      </View>
                    </View>

                    <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 12 }}>
                      <Text
                        style={{
                          fontSize: 12.5,
                          fontWeight: "600",
                          color: pal().inkPrimary,
                          width: 56,
                          paddingTop: 5,
                        }}
                      >
                        {t().labelThemes}
                      </Text>
                      <View
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 6,
                          flexWrap: "wrap",
                          flex: 1,
                        }}
                      >
                        {DEVELOPER_APPEARANCE_OPTIONS.map((opt) => {
                          const checked = () => cfg().appearance === opt.value;
                          return (
                            <View
                              role="radio"
                              testID={`appearance-${opt.value}`}
                              accessibilityState={{ checked: checked() }}
                              onPress={() => props.onChangeAppearance(opt.value)}
                              hoverStyle={{ backgroundColor: pal().surfaceHover }}
                              activeStyle={{ scale: 0.96 }}
                              style={{
                                flexDirection: "row",
                                alignItems: "center",
                                gap: 5,
                                paddingVertical: 5,
                                paddingHorizontal: 9,
                                borderRadius: 7,
                                backgroundColor: checked() ? pal().accentSoft : pal().surfaceWindow,
                                borderWidth: 1,
                                borderColor: checked() ? pal().accentBorder : pal().borderHairline,
                                cursor: "pointer",
                              }}
                            >
                              <View
                                style={{
                                  width: 12,
                                  height: 12,
                                  borderRadius: 99,
                                  backgroundColor: opt.swatchBg ?? pal().surfaceWindow,
                                  borderWidth: 1.5,
                                  borderColor: opt.swatchAccent ?? pal().accent,
                                  justifyContent: "center",
                                  alignItems: "center",
                                }}
                              >
                                <View
                                  style={{
                                    width: 4.5,
                                    height: 4.5,
                                    borderRadius: 99,
                                    backgroundColor: opt.swatchAccent ?? pal().accent,
                                  }}
                                />
                              </View>
                              {/* Developer theme names always stay untranslated in English */}
                              <Text
                                style={{ fontSize: 12, fontWeight: "500", color: pal().inkPrimary }}
                              >
                                {opt.label}
                              </Text>
                            </View>
                          );
                        })}
                      </View>
                    </View>
                  </View>

                  <Text style={{ fontSize: 11, color: pal().inkMuted }}>
                    {currentAppearanceSummary()}
                  </Text>
                </View>
              </View>

              {/* Custom 5-Color Annotation Palette Card */}
              <View style={{ gap: 6 }}>
                <View
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "space-between",
                  }}
                >
                  <Text style={{ fontSize: 11.5, fontWeight: "600", color: pal().inkSecondary }}>
                    {t().labelAnnotColors}
                  </Text>
                  <View
                    role="button"
                    testID="custom-colors-reset"
                    onPress={() => {
                      props.onResetCustomColors?.();
                      hexDraft.set(DEFAULT_ANNOTATION_COLORS[selectedColorSlot()] ?? "#ff5555");
                    }}
                    style={{ cursor: "pointer" }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: "600", color: pal().accent }}>
                      {t().btnResetColors}
                    </Text>
                  </View>
                </View>

                <View
                  style={{
                    backgroundColor: pal().surfaceSubtle,
                    borderWidth: 1,
                    borderColor: pal().borderHairline,
                    borderRadius: 10,
                    padding: 14,
                    gap: 12,
                  }}
                >
                  {/* 5 active palette slots */}
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 8,
                    }}
                  >
                    {customColors().map((hex, i) => {
                      const active = () => selectedColorSlot() === i;
                      return (
                        <View
                          role="button"
                          testID={`custom-color-slot-${i}`}
                          accessibilityLabel={`Color slot ${i + 1}: ${hex}`}
                          accessibilityState={{ selected: active() }}
                          onPress={() => selectColorSlot(i)}
                          activeStyle={{ scale: 0.94 }}
                          style={{
                            flex: 1,
                            paddingVertical: 8,
                            borderRadius: 8,
                            alignItems: "center",
                            gap: 5,
                            backgroundColor: active() ? pal().accentSoft : pal().surfaceWindow,
                            borderWidth: 1,
                            borderColor: active() ? pal().accentBorder : pal().borderHairline,
                            cursor: "pointer",
                          }}
                        >
                          <View
                            style={{
                              width: 22,
                              height: 22,
                              borderRadius: 99,
                              backgroundColor: hex,
                              borderWidth: active() ? 2.5 : 1.5,
                              borderColor: active() ? pal().inkPrimary : pal().borderStrong,
                            }}
                          />
                          <Text
                            style={{
                              fontFamily: FONT_MONO,
                              fontSize: 9.5,
                              fontWeight: "600",
                              color: active() ? pal().inkPrimary : pal().inkMuted,
                            }}
                          >
                            {hex.toUpperCase()}
                          </Text>
                        </View>
                      );
                    })}
                  </View>

                  {/* 16 curated presets + custom HEX input */}
                  <View
                    style={{
                      flexDirection: "row",
                      flexWrap: "wrap",
                      gap: 6,
                      paddingTop: 4,
                      borderTopWidth: 1,
                      borderTopColor: pal().borderHairline,
                    }}
                  >
                    {PRESET_COLOR_SWATCHES.map((swatch, idx) => {
                      const isCur = () =>
                        customColors()[selectedColorSlot()]?.toLowerCase() === swatch.toLowerCase();
                      return (
                        <View
                          role="button"
                          testID={`preset-swatch-${idx}`}
                          accessibilityLabel={`Preset ${swatch}`}
                          onPress={() => applyColorToSlot(swatch)}
                          activeStyle={{ scale: 0.88 }}
                          style={{
                            width: 22,
                            height: 22,
                            borderRadius: 6,
                            justifyContent: "center",
                            alignItems: "center",
                            cursor: "pointer",
                            backgroundColor: isCur() ? pal().surfaceHover : "transparent",
                          }}
                        >
                          <View
                            style={{
                              width: 15,
                              height: 15,
                              borderRadius: 99,
                              backgroundColor: swatch,
                              borderWidth: isCur() ? 2 : 1,
                              borderColor: isCur() ? pal().inkPrimary : pal().borderStrong,
                            }}
                          />
                        </View>
                      );
                    })}
                  </View>

                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <Text style={{ fontSize: 11.5, fontWeight: "500", color: pal().inkSecondary }}>
                      {t().labelCustomHex}
                    </Text>
                    <Input
                      testID="custom-color-hex-input"
                      value={hexDraft()}
                      placeholder="#ff5555"
                      onChange={(e) => {
                        hexDraft.set(e.value);
                        const valid = normalizeHexInput(e.value);
                        if (valid) {
                          props.onChangeCustomColor?.(selectedColorSlot(), valid);
                        }
                      }}
                      style={{
                        width: 108,
                        height: 26,
                        paddingHorizontal: 8,
                        borderRadius: 6,
                        backgroundColor: pal().surfaceWindow,
                        borderWidth: 1,
                        borderColor: pal().borderHairline,
                        fontFamily: FONT_MONO,
                        fontSize: 11.5,
                        color: pal().inkPrimary,
                      }}
                    />
                  </View>
                </View>
              </View>
            </View>
          </If>

          {/* TAB 3: TOOLBAR (Live Preview + Clean Text-Only Checkboxes) */}
          <If when={activeTab() === "toolbar"}>
            <View style={{ gap: 6 }}>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                <Text style={{ fontSize: 11.5, fontWeight: "600", color: pal().inkSecondary }}>
                  {t().sectionToolbar}
                </Text>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <Text
                    style={{
                      fontFamily: FONT_MONO,
                      fontSize: 11,
                      color: pal().inkMuted,
                      fontVariant: ["tabular-nums"],
                    }}
                  >
                    {`${cfg().toolbarItems.length}/${ALL_TOOLBAR_KEYS.length}`}
                  </Text>
                  <If when={cfg().toolbarItems.length < ALL_TOOLBAR_KEYS.length}>
                    <View
                      role="button"
                      testID="toolbar-select-all"
                      onPress={() => props.onSelectAllToolbarItems()}
                      style={{ cursor: "pointer" }}
                    >
                      <Text style={{ fontSize: 11, fontWeight: "600", color: pal().accent }}>
                        {t().btnRestoreAll}
                      </Text>
                    </View>
                  </If>
                </View>
              </View>

              <View
                style={{
                  backgroundColor: pal().surfaceSubtle,
                  borderWidth: 1,
                  borderColor: pal().borderHairline,
                  borderRadius: 10,
                  padding: 14,
                  gap: 12,
                }}
              >
                {/* Dynamic Real-Time Floating Toolbar Preview */}
                <View
                  style={{
                    paddingVertical: 12,
                    paddingHorizontal: 8,
                    borderRadius: 8,
                    backgroundColor: pal().surfaceWindow,
                    borderWidth: 1,
                    borderColor: pal().borderHairline,
                    alignItems: "center",
                  }}
                >
                  <View
                    testID="toolbar-live-preview"
                    style={{
                      height: 36,
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 2,
                      paddingHorizontal: 5,
                      borderRadius: 10,
                      backgroundColor: pal().surfaceDock,
                      borderWidth: 1,
                      borderColor: pal().borderStrong,
                    }}
                  >
                    {annotEnabled().map((m) => (
                      <View
                        testID={`preview-btn-${m.key}`}
                        style={{
                          width: 25,
                          height: 25,
                          borderRadius: 6,
                          justifyContent: "center",
                          alignItems: "center",
                        }}
                      >
                        <AppIcon name={m.icon} size={13.5} color={pal().inkPrimary} />
                      </View>
                    ))}

                    <If when={annotEnabled().length > 0}>
                      <View
                        style={{
                          width: 1,
                          height: 14,
                          backgroundColor: pal().borderHairline,
                          marginHorizontal: 2,
                        }}
                      />
                    </If>

                    <View
                      testID="preview-btn-undo"
                      style={{
                        width: 25,
                        height: 25,
                        borderRadius: 6,
                        justifyContent: "center",
                        alignItems: "center",
                      }}
                    >
                      <AppIcon name="undo" size={13.5} color={pal().inkPrimary} />
                    </View>

                    <If when={captureEnabled().length > 0}>
                      <View
                        style={{
                          width: 1,
                          height: 14,
                          backgroundColor: pal().borderHairline,
                          marginHorizontal: 2,
                        }}
                      />
                    </If>

                    {captureEnabled().map((m) => (
                      <View
                        testID={`preview-btn-${m.key}`}
                        style={{
                          width: 25,
                          height: 25,
                          borderRadius: 6,
                          justifyContent: "center",
                          alignItems: "center",
                        }}
                      >
                        <AppIcon name={m.icon} size={13.5} color={pal().inkPrimary} />
                      </View>
                    ))}

                    {exportEnabled().map((m) => (
                      <View
                        testID={`preview-btn-${m.key}`}
                        style={{
                          width: 25,
                          height: 25,
                          borderRadius: 6,
                          justifyContent: "center",
                          alignItems: "center",
                        }}
                      >
                        <AppIcon name={m.icon} size={13.5} color={pal().inkPrimary} />
                      </View>
                    ))}

                    <View
                      testID="preview-btn-copy"
                      style={{
                        width: 28,
                        height: 25,
                        marginLeft: 2,
                        borderRadius: 6,
                        backgroundColor: pal().ctaBg,
                        justifyContent: "center",
                        alignItems: "center",
                      }}
                    >
                      <AppIcon name="copy" size={13.5} color={pal().ctaInk} />
                    </View>
                  </View>
                </View>

                {/* Text-Only Compact Checkboxes */}
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 7 }}>
                  {TOOLBAR_BUTTON_META.map((m) => {
                    const checked = () => enabledSet().has(m.key);
                    const lbl = () => t().toolbarLabels[m.key] ?? m.label;
                    return (
                      <View
                        role="checkbox"
                        testID={`toolbar-toggle-${m.key}`}
                        accessibilityLabel={lbl()}
                        accessibilityState={{ checked: checked() }}
                        onPress={() => props.onToggleToolbarItem(m.key)}
                        hoverStyle={{ backgroundColor: pal().surfaceHover }}
                        activeStyle={{ scale: 0.96 }}
                        style={{
                          flexDirection: "row",
                          alignItems: "center",
                          gap: 6,
                          paddingVertical: 5,
                          paddingHorizontal: 9,
                          borderRadius: 6,
                          backgroundColor: pal().surfaceWindow,
                          borderWidth: 1,
                          borderColor: pal().borderHairline,
                          cursor: "pointer",
                        }}
                      >
                        <View
                          style={{
                            width: 13,
                            height: 13,
                            borderRadius: 3.5,
                            backgroundColor: checked() ? pal().accent : "transparent",
                            borderWidth: 1.5,
                            borderColor: checked() ? pal().accent : pal().borderStrong,
                            justifyContent: "center",
                            alignItems: "center",
                          }}
                        >
                          <If when={checked()}>
                            <AppIcon
                              name="check"
                              size={9.5}
                              color={pal().ctaInk}
                              strokeWidth={2.4}
                            />
                          </If>
                        </View>
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: "500",
                            color: checked() ? pal().inkPrimary : pal().inkMuted,
                          }}
                        >
                          {lbl()}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              </View>
            </View>
          </If>

          {/* TAB 4: HISTORY (Spacious Scrollable Local History + Hover Preview) */}
          <If when={activeTab() === "history"}>
            <View testID="embedded-history-section" style={{ gap: 6 }}>
              <View
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                <Text style={{ fontSize: 11.5, fontWeight: "600", color: pal().inkSecondary }}>
                  {`${t().sectionHistory} (${props.historyItems().length}/20)`}
                </Text>
                <If when={props.historyItems().length > 0}>
                  <View
                    role="button"
                    testID="history-clear-all"
                    accessibilityLabel={t().btnClear}
                    onPress={() => props.onClearHistory()}
                    style={{ cursor: "pointer" }}
                  >
                    <Text style={{ fontSize: 11, fontWeight: "500", color: pal().inkMuted }}>
                      {t().btnClear}
                    </Text>
                  </View>
                </If>
              </View>

              <View
                style={{
                  backgroundColor: pal().surfaceSubtle,
                  borderWidth: 1,
                  borderColor: pal().borderHairline,
                  borderRadius: 10,
                  overflow: "hidden",
                }}
              >
                <If when={props.historyItems().length === 0}>
                  <View style={{ height: 140, justifyContent: "center", alignItems: "center" }}>
                    <Text style={{ fontSize: 12, color: pal().inkMuted }}>{t().historyEmpty}</Text>
                  </View>
                </If>

                <If when={props.historyItems().length > 0}>
                  <Scroll style={{ height: 340, padding: 8 }}>
                    <View style={{ gap: 6 }}>
                      {props.historyItems().map((item) => (
                        <View
                          testID={`history-item-${item.id}`}
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 10,
                            padding: 7,
                            borderRadius: 8,
                            backgroundColor: pal().surfaceWindow,
                            borderWidth: 1,
                            borderColor: pal().borderHairline,
                          }}
                        >
                          <HoverCard
                            openDelay={160}
                            closeDelay={100}
                            placement="top"
                            align="start"
                            offset={8}
                            popupStyle={{
                              padding: 8,
                              borderRadius: 10,
                              backgroundColor: pal().surfaceDock,
                              borderWidth: 1,
                              borderColor: pal().borderStrong,
                              boxShadow: "0 12px 30px rgba(0, 0, 0, 0.36)",
                              gap: 6,
                            }}
                            trigger={
                              <View
                                testID={`history-preview-trigger-${item.id}`}
                                style={{
                                  flex: 1,
                                  flexDirection: "row",
                                  alignItems: "center",
                                  gap: 10,
                                }}
                              >
                                <View
                                  style={{
                                    width: 62,
                                    height: 42,
                                    borderRadius: 5,
                                    overflow: "hidden",
                                    backgroundColor: pal().surfaceSubtle,
                                    borderWidth: 1,
                                    borderColor: pal().borderHairline,
                                  }}
                                >
                                  <Image
                                    src={item.fileUrl}
                                    fadeDuration={0}
                                    style={{ width: 62, height: 42, objectFit: "cover" }}
                                  />
                                </View>

                                <View style={{ flex: 1, gap: 2 }}>
                                  <View
                                    style={{ flexDirection: "row", alignItems: "center", gap: 6 }}
                                  >
                                    <View
                                      style={{
                                        paddingHorizontal: 5,
                                        paddingVertical: 1,
                                        borderRadius: 4,
                                        backgroundColor: pal().accentSoft,
                                      }}
                                    >
                                      <Text
                                        style={{
                                          fontSize: 9.5,
                                          fontWeight: "700",
                                          color: pal().accent,
                                        }}
                                      >
                                        {kindBadgeLabel(item.kind, t())}
                                      </Text>
                                    </View>
                                    <Text
                                      style={{
                                        fontSize: 12,
                                        fontWeight: "600",
                                        color: pal().inkPrimary,
                                      }}
                                    >
                                      {item.label}
                                    </Text>
                                  </View>
                                  <Text
                                    style={{
                                      fontFamily: FONT_MONO,
                                      fontSize: 10.5,
                                      color: pal().inkMuted,
                                      fontVariant: ["tabular-nums"],
                                    }}
                                  >
                                    {`${item.width}×${item.height} · ${formatRelativeTime(item.createdAt, t())}`}
                                  </Text>
                                </View>
                              </View>
                            }
                          >
                            {(() => {
                              const box = previewBoxFor(item.width, item.height);
                              return (
                                <View testID={`history-preview-${item.id}`} style={{ gap: 6 }}>
                                  <View
                                    style={{
                                      width: box.width,
                                      height: box.height,
                                      borderRadius: 6,
                                      overflow: "hidden",
                                      backgroundColor: pal().surfaceSubtle,
                                      borderWidth: 1,
                                      borderColor: pal().borderHairline,
                                      alignItems: "center",
                                      justifyContent: "center",
                                    }}
                                  >
                                    <Image
                                      src={item.fileUrl}
                                      fadeDuration={0}
                                      style={{
                                        width: box.width,
                                        height: box.height,
                                        objectFit: "contain",
                                      }}
                                    />
                                  </View>
                                  <View
                                    style={{
                                      flexDirection: "row",
                                      alignItems: "center",
                                      justifyContent: "space-between",
                                      gap: 8,
                                    }}
                                  >
                                    <Text
                                      style={{
                                        fontSize: 11,
                                        fontWeight: "600",
                                        color: pal().inkPrimary,
                                      }}
                                    >
                                      {item.label}
                                    </Text>
                                    <Text
                                      style={{
                                        fontFamily: FONT_MONO,
                                        fontSize: 10.5,
                                        color: pal().inkSecondary,
                                        fontVariant: ["tabular-nums"],
                                      }}
                                    >
                                      {`${item.width} × ${item.height}`}
                                    </Text>
                                  </View>
                                </View>
                              );
                            })()}
                          </HoverCard>

                          <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
                            <View
                              role="button"
                              testID={`history-copy-${item.id}`}
                              accessibilityLabel={t().toolbarTips.copy}
                              onPress={() => void props.onCopyHistoryItem(item)}
                              hoverStyle={{ backgroundColor: pal().surfaceHover }}
                              style={{
                                width: 26,
                                height: 26,
                                borderRadius: 6,
                                justifyContent: "center",
                                alignItems: "center",
                                cursor: "pointer",
                              }}
                            >
                              <AppIcon name="copy" size={13} color={pal().inkPrimary} />
                            </View>

                            <If when={item.kind !== "gif"}>
                              <View
                                role="button"
                                testID={`history-pin-${item.id}`}
                                accessibilityLabel={t().toolbarLabels.pin}
                                onPress={() => void props.onPinHistoryItem(item)}
                                hoverStyle={{ backgroundColor: pal().surfaceHover }}
                                style={{
                                  width: 26,
                                  height: 26,
                                  borderRadius: 6,
                                  justifyContent: "center",
                                  alignItems: "center",
                                  cursor: "pointer",
                                }}
                              >
                                <AppIcon name="pin" size={13} color={pal().inkPrimary} />
                              </View>
                            </If>

                            <View
                              role="button"
                              testID={`history-reveal-${item.id}`}
                              accessibilityLabel={t().btnOpen}
                              onPress={() => props.onRevealPath(item.filePath)}
                              hoverStyle={{ backgroundColor: pal().surfaceHover }}
                              style={{
                                width: 26,
                                height: 26,
                                borderRadius: 6,
                                justifyContent: "center",
                                alignItems: "center",
                                cursor: "pointer",
                              }}
                            >
                              <AppIcon name="folder" size={13} color={pal().inkSecondary} />
                            </View>

                            <View
                              role="button"
                              testID={`history-delete-${item.id}`}
                              accessibilityLabel="Delete"
                              onPress={() => props.onDeleteHistoryItem(item.id)}
                              hoverStyle={{ backgroundColor: pal().surfaceHover }}
                              style={{
                                width: 26,
                                height: 26,
                                borderRadius: 6,
                                justifyContent: "center",
                                alignItems: "center",
                                cursor: "pointer",
                              }}
                            >
                              <AppIcon name="trash" size={13} color={pal().inkMuted} />
                            </View>
                          </View>
                        </View>
                      ))}
                    </View>
                  </Scroll>
                </If>
              </View>
            </View>
          </If>
        </View>
      </Scroll>
    </View>
  );
}
