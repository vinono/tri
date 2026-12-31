import { effect, Image, Scroll, signal, Text, View, type KeyEvent, type ViewProps, type ViewRef } from "nsh";
import { Input } from "nsh/base";
import appIcon from "../assets/app-icon.svg";
import { getStrings, type Strings } from "./i18n";
import { AppIcon, type IconName } from "./icons";
import {
  COLOR_MODE_OPTIONS,
  DEFAULT_ANNOTATION_COLORS,
  FONT_MONO,
  formatHotkeyLabel,
  PRESET_COLOR_SWATCHES,
  resolveThemePalette,
  THEME_STYLE_OPTIONS,
  type SystemAccentColors,
  type ThemePalette,
} from "./theme";
import { TOOLBAR_BUTTON_META } from "./toolbarConfig";
import {
  ALL_TOOLBAR_KEYS,
  type AppSettings,
  type ColorMode,
  type LanguageMode,
  type ResolvedLanguage,
  type ThemeStyle,
  type ToolbarToggleKey,
} from "./types";

type PrefsTabKey = "general" | "appearance" | "toolbar" | "about";
type HotkeyTarget = "capture" | "record" | "history";

export interface PreferencesWindowProps {
  settings: () => AppSettings;
  palette: () => ThemePalette;
  systemScheme: () => "light" | "dark";
  systemAccent?: () => SystemAccentColors | null;
  lang?: () => ResolvedLanguage;
  strings?: () => Strings;
  hasScreenPermission: () => boolean;
  hotkeyRegistered: () => boolean;
  recordHotkeyRegistered: () => boolean;
  historyHotkeyRegistered: () => boolean;
  version?: string;
  checkingUpdate?: () => boolean;
  updateMessage?: () => string | null;
  onCheckUpdates?: () => void;
  onChangeColorMode: (mode: ColorMode) => void;
  onChangeThemeStyle: (style: ThemeStyle) => void;
  onChangeLanguage?: (lang: LanguageMode) => void;
  onChangeCustomColor?: (index: number, hex: string) => void;
  onResetCustomColors?: () => void;
  onChangeHotkey: (hotkey: string) => void;
  onChangeRecordHotkey: (hotkey: string) => void;
  onChangeHistoryHotkey: (hotkey: string) => void;
  onRecordingHotkeyChange?: (recording: boolean) => void;
  onToggleDoubleClickCopy: () => void;
  onToggleToolbarItem: (key: ToolbarToggleKey) => void;
  onSelectAllToolbarItems: () => void;
  onOpenSaveDir: () => void;
  onChooseSaveDir?: () => void;
  onOpenPermissionSettings: () => void;
}

const MOD_ONLY = new Set(["meta", "shift", "control", "alt", "super", "command", "option"]);
const KEY_MAP: Record<string, string> = { " ": "space", "+": "plus", "-": "minus", ",": ",", ".": ".", "/": "/" };

function normalizeRecordedKey(raw: string): string | null {
  if (!raw) return null;
  if (KEY_MAP[raw]) return KEY_MAP[raw];
  const lower = raw.toLowerCase();
  if (lower === "printscreen" || lower === "prtsc" || lower === "snapshot") return "printscreen";
  if (/^[a-z0-9]$/.test(lower) || /^f([1-9]|1[0-2])$/.test(lower)) return lower;
  return lower === "space" || lower === "tab" || lower === "enter" ? lower : null;
}

function normalizeHexInput(raw: string): string | null {
  const s = raw.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{6}$/.test(s)) return `#${s.toLowerCase()}`;
  if (/^[0-9a-fA-F]{3}$/.test(s)) return `#${s[0]}${s[0]}${s[1]}${s[1]}${s[2]}${s[2]}`.toLowerCase();
  return null;
}

export function PreferencesWindow(props: PreferencesWindowProps) {
  const activeTab = signal<PrefsTabKey>("general");
  const recordingTarget = signal<HotkeyTarget | null>(null);
  const recordHint = signal<string | null>(null);
  const selectedColorSlot = signal<number>(0);
  const hexDraft = signal<string>(props.settings().customColors?.[0] ?? DEFAULT_ANNOTATION_COLORS[0]);
  const keyRefs: Record<HotkeyTarget, ViewRef | null> = { capture: null, record: null, history: null };

  const cfg = () => props.settings();
  const pal = () => props.palette();
  const lang = () => (props.lang ? props.lang() : "zh");
  const t = () => (props.strings ? props.strings() : getStrings(lang()));
  const enabledSet = () => new Set<ToolbarToggleKey>(cfg().toolbarItems);
  const customColors = () => (cfg().customColors?.length === 5 ? cfg().customColors : DEFAULT_ANNOTATION_COLORS);

  effect(() => () => { props.onRecordingHotkeyChange?.(false); });

  const selectColorSlot = (idx: number) => {
    selectedColorSlot.set(idx);
    hexDraft.set(customColors()[idx] ?? DEFAULT_ANNOTATION_COLORS[idx]);
  };

  const applyColorToSlot = (hex: string) => {
    const idx = selectedColorSlot();
    hexDraft.set(hex);
    props.onChangeCustomColor?.(idx, hex);
  };

  const setRecording = (target: HotkeyTarget | null) => {
    recordingTarget.set(target);
    recordHint.set(null);
    props.onRecordingHotkeyChange?.(target !== null);
    if (target) setTimeout(() => { try { keyRefs[target]?.focus(); } catch { /* ignore */ } }, 16);
  };

  const handleRecordKeyDown = (e: KeyEvent) => {
    const target = recordingTarget();
    if (!target) return;
    if (e.key.toLowerCase() === "escape") { setRecording(null); return; }
    const hasAnyMod = e.modifiers.platform || e.modifiers.control || e.modifiers.alt || e.modifiers.shift;
    const key = normalizeRecordedKey(e.key);
    if (!key || MOD_ONLY.has(key)) return;
    if (!hasAnyMod && key !== "printscreen" && !/^f([1-9]|1[0-2])$/.test(key)) { recordHint.set(t().recordNeedModifier); return; }

    const parts: string[] = [];
    if (e.modifiers.platform) parts.push("mod");
    if (e.modifiers.control) parts.push("ctrl");
    if (e.modifiers.alt) parts.push("alt");
    if (e.modifiers.shift) parts.push("shift");
    parts.push(key);
    const combo = parts.join("+");

    const cur = { capture: cfg().hotkey, record: cfg().recordHotkey, history: cfg().historyHotkey };
    if (Object.entries(cur).some(([k, v]) => k !== target && v === combo)) {
      recordHint.set(t().recordConflict);
      return;
    }
    if (target === "capture") props.onChangeHotkey(combo);
    else if (target === "record") props.onChangeRecordHotkey(combo);
    else props.onChangeHistoryHotkey(combo);
    setRecording(null);
  };

  const effectiveScheme = (): "light" | "dark" => {
    const cm = cfg().colorMode;
    return cm === "system" ? props.systemScheme() : cm;
  };
  const effectiveIsLight = () => effectiveScheme() === "light";

  const colorModeLabel = (val: ColorMode) =>
    val === "system" ? t().appearanceSystem : val === "light" ? t().appearanceLight : t().appearanceDark;

  const currentAppearanceSummary = () => {
    const themeMeta = THEME_STYLE_OPTIONS.find((o) => o.value === cfg().themeStyle) ?? THEME_STYLE_OPTIONS[0];
    const modeText = cfg().colorMode === "system"
      ? `${t().followSystemPrefix} (${effectiveIsLight() ? t().appearanceLight : t().appearanceDark})`
      : colorModeLabel(cfg().colorMode);
    return `${themeMeta.label} · ${modeText}`;
  };

  const groupItems = (g: "annotate" | "capture" | "export") =>
    TOOLBAR_BUTTON_META.filter((m) => m.group === g && enabledSet().has(m.key));

  const sectionDivider = () => (
    <View style={{ height: 1, backgroundColor: pal().borderHairline, marginVertical: 16 }} />
  );

  // Classic macOS 2-column form row: right-aligned quiet label + left-aligned control
  const formRow = (label: string, content: ViewProps["children"], alignTop = false, labelWidth = 104) => (
    <View style={{
      flexDirection: "row",
      alignItems: alignTop ? "flex-start" : "center",
      gap: 18,
    }}>
      <View style={{ width: labelWidth, alignItems: "flex-end", paddingTop: alignTop ? 4 : 0 }}>
        <Text style={{ fontSize: 12.5, fontWeight: "500", color: pal().inkSecondary, textAlign: "right" }}>
          {label}
        </Text>
      </View>
      <View style={{ flex: 1, alignItems: "flex-start" }}>{content}</View>
    </View>
  );

  const renderHotkeyRow = (
    target: HotkeyTarget,
    testID: string,
    registered: () => boolean,
    labelOk: () => string,
    labelConflict: () => string,
    shortcut: () => string,
  ) => {
    const isRec = () => recordingTarget() === target;
    return (
      <View style={{ width: "100%", flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
        <View style={{ flex: 1, flexDirection: "column", gap: 2 }}>
          <Text style={{ fontSize: 12.5, fontWeight: "500", color: pal().inkPrimary }}>
            {labelOk()}
          </Text>
          <If when={!registered()}>
            <Text style={{ fontSize: 11, color: "#f59e0b" }}>{labelConflict()}</Text>
          </If>
          <If when={isRec() && recordHint() !== null}>
            <Text style={{ fontSize: 11, color: "#ff453a" }}>{recordHint() ?? ""}</Text>
          </If>
        </View>
        <View
          ref={(node) => { keyRefs[target] = node; }}
          role="button"
          focusable={true}
          captureKeys={isRec() ? "all" : "none"}
          testID={testID}
          accessibilityLabel={labelOk()}
          onPress={() => setRecording(isRec() ? null : target)}
          hoverStyle={{ borderColor: pal().accent }}
          activeStyle={{ scale: 0.97 }}
          style={{
            width: 124, height: 28, paddingHorizontal: 10, borderRadius: 7,
            justifyContent: "center", alignItems: "center", cursor: "pointer",
            backgroundColor: isRec() ? pal().accentSoft : pal().kbdBg,
            borderWidth: 1,
            borderColor: isRec() ? pal().accent : pal().kbdBorder,
          }}
        >
          <Text style={{
            fontFamily: FONT_MONO, fontSize: 11.5, fontWeight: "600",
            color: isRec() ? pal().accent : pal().kbdInk, fontVariant: ["tabular-nums"],
          }}>
            {isRec() ? t().recordingPrompt : formatHotkeyLabel(shortcut())}
          </Text>
        </View>
      </View>
    );
  };

  const renderPreviewIcon = (testID: string, icon: IconName) => (
    <View testID={testID} style={{ width: 25, height: 25, borderRadius: 6, justifyContent: "center", alignItems: "center" }}>
      <AppIcon name={icon} size={14.5} color={pal().inkPrimary} />
    </View>
  );

  const navItems: { key: PrefsTabKey; icon: IconName; label: () => string }[] = [
    { key: "general", icon: "sliders", label: () => t().tabGeneral },
    { key: "appearance", icon: "spotlight", label: () => t().tabAppearance },
    { key: "toolbar", icon: "toolbar", label: () => t().tabToolbar },
    { key: "about", icon: "info", label: () => t().tabAbout },
  ];
  const langOptions: { value: LanguageMode; label: () => string }[] = [
    { value: "system", label: () => t().langSystem },
    { value: "zh", label: () => t().langZh },
    { value: "en", label: () => t().langEn },
  ];
  const toolGroups: { id: "annotate" | "capture" | "export"; title: () => string }[] = [
    { id: "annotate", title: () => t().groupAnnotate },
    { id: "capture", title: () => t().groupCapture },
    { id: "export", title: () => t().groupExport },
  ];
  const checking = () => (props.checkingUpdate ? props.checkingUpdate() : false);
  const statusMsg = () => (props.updateMessage ? props.updateMessage() : null);

  return (
    <View
      captureKeys={recordingTarget() !== null ? "all" : "none"}
      onKeyDown={handleRecordKeyDown}
      style={{ flex: 1, flexDirection: "column", backgroundColor: pal().surfaceWindow }}
    >
      {/* TOP NATIVE MACOS ICON-TAB TOOLBAR */}
      <View
        desktop={{ windowDrag: true }}
        style={{
          height: 64, paddingHorizontal: 18,
          backgroundColor: pal().surfaceSidebar,
          borderBottomWidth: 1, borderBottomColor: pal().borderHairline,
          flexDirection: "row", alignItems: "center", justifyContent: "space-between",
        }}
      >
        {/* Left balance spacer clearing macOS traffic lights */}
        <View style={{ width: 92 }} />

        {/* Centered Icon-Over-Label Tab Strip */}
        <View role="tablist" style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          {navItems.map((tab) => {
            const active = () => activeTab() === tab.key;
            return (
              <View
                role="tab"
                testID={`prefs-tab-${tab.key}`}
                accessibilityState={{ selected: active() }}
                onPress={() => { if (recordingTarget() !== null) setRecording(null); activeTab.set(tab.key); }}
                hoverStyle={{ backgroundColor: active() ? pal().segActive : pal().surfaceHover }}
                activeStyle={{ scale: 0.96 }}
                style={{
                  minWidth: 68, height: 48, paddingHorizontal: 12, borderRadius: 9,
                  flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 3,
                  cursor: "pointer",
                  backgroundColor: active() ? pal().segActive : "transparent",
                }}
              >
                <AppIcon
                  name={tab.icon}
                  size={17}
                  strokeWidth={active() ? 2.05 : 1.75}
                  color={active() ? pal().accent : pal().inkSecondary}
                />
                <Text style={{
                  fontSize: 11,
                  fontWeight: active() ? "600" : "500",
                  color: active() ? pal().inkPrimary : pal().inkSecondary,
                }}>
                  {tab.label()}
                </Text>
              </View>
            );
          })}
        </View>

        {/* Right balance area: hidden when permission granted; subtle amber pill when missing */}
        <View style={{ width: 92, alignItems: "flex-end" }}>
          <If when={!props.hasScreenPermission()}>
            <View
              role="button"
              testID="prefs-perm-warning"
              onPress={() => props.onOpenPermissionSettings()}
              hoverStyle={{ backgroundColor: "rgba(245, 158, 11, 0.20)" }}
              activeStyle={{ scale: 0.96 }}
              style={{
                paddingHorizontal: 8, paddingVertical: 4, borderRadius: 99,
                backgroundColor: "rgba(245, 158, 11, 0.13)",
                borderWidth: 1, borderColor: "rgba(245, 158, 11, 0.35)",
                flexDirection: "row", alignItems: "center", gap: 5, cursor: "pointer",
              }}
            >
              <View style={{ width: 6, height: 6, borderRadius: 99, backgroundColor: "#f59e0b" }} />
              <Text style={{ fontSize: 10.5, fontWeight: "600", color: "#f59e0b" }}>{t().btnAuthorize}</Text>
            </View>
          </If>
        </View>
      </View>

      {/* CALM FLAT FORM CANVAS (Zero nested card boxes) */}
      <Scroll style={{ flex: 1 }}>
        <View style={{ paddingHorizontal: 36, paddingVertical: 26 }}>

          {/* TAB 1: GENERAL (Consistent left-label / right-control alignment across every row) */}
          <If when={activeTab() === "general"}>
            <View style={{ flexDirection: "column" }}>
              <View style={{ gap: 15 }}>
                <View style={{ width: "100%", flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
                  <Text style={{ fontSize: 12.5, fontWeight: "500", color: pal().inkPrimary }}>
                    {t().sectionLanguage}
                  </Text>
                  <View
                    role="radiogroup"
                    style={{
                      flexDirection: "row", alignItems: "center", padding: 2, borderRadius: 8,
                      backgroundColor: pal().segTrack, gap: 2,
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
                            paddingVertical: 4, paddingHorizontal: 12, borderRadius: 6, cursor: "pointer",
                            backgroundColor: checked() ? pal().segActive : "transparent",
                          }}
                        >
                          <Text style={{
                            fontSize: 12,
                            fontWeight: checked() ? "600" : "500",
                            color: checked() ? pal().inkPrimary : pal().inkSecondary,
                          }}>
                            {opt.label()}
                          </Text>
                        </View>
                      );
                    })}
                  </View>
                </View>

                <View style={{ width: "100%", flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 16 }}>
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
                      width: 34, height: 19, borderRadius: 99, padding: 2, cursor: "pointer",
                      backgroundColor: cfg().doubleClickCopy ? pal().accent : pal().toggleOff,
                      justifyContent: "center",
                      alignItems: cfg().doubleClickCopy ? "flex-end" : "flex-start",
                    }}
                  >
                    <View style={{ width: 15, height: 15, borderRadius: 99, backgroundColor: "#ffffff" }} />
                  </View>
                </View>
              </View>

              {sectionDivider()}

              <View style={{ gap: 13 }}>
                {renderHotkeyRow("capture", "hotkey-cycle-btn", props.hotkeyRegistered, () => t().labelCaptureHotkey, () => t().labelCaptureHotkeyConflict, () => cfg().hotkey)}
                {renderHotkeyRow("record", "record-hotkey-cycle-btn", props.recordHotkeyRegistered, () => t().labelRecordHotkey, () => t().labelRecordHotkeyConflict, () => cfg().recordHotkey)}
                {renderHotkeyRow("history", "history-hotkey-cycle-btn", props.historyHotkeyRegistered, () => t().labelHistoryHotkey, () => t().labelHistoryHotkeyConflict, () => cfg().historyHotkey)}
              </View>

              {sectionDivider()}

              <View style={{ gap: 13 }}>
                <View style={{ width: "100%", flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 14 }}>
                  <View style={{ flex: 1, flexDirection: "column", gap: 2 }}>
                    <Text style={{ fontSize: 12.5, fontWeight: "500", color: pal().inkPrimary }}>
                      {t().labelSaveDir}
                    </Text>
                    <Text testID="save-dir-text" style={{ fontFamily: FONT_MONO, fontSize: 11, color: pal().inkMuted, numberOfLines: 1 }}>
                      {cfg().saveDir}
                    </Text>
                  </View>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
                    <If when={props.onChooseSaveDir !== undefined}>
                      <View
                        role="button"
                        testID="save-dir-choose-btn"
                        onPress={() => props.onChooseSaveDir?.()}
                        hoverStyle={{ backgroundColor: pal().surfaceHover }}
                        activeStyle={{ scale: 0.97 }}
                        style={{
                          height: 26, paddingHorizontal: 10, borderRadius: 6.5,
                          justifyContent: "center", alignItems: "center", cursor: "pointer",
                          backgroundColor: pal().surfaceSubtle, borderWidth: 1, borderColor: pal().borderHairline,
                        }}
                      >
                        <Text style={{ fontSize: 11.5, fontWeight: "500", color: pal().inkPrimary }}>{t().btnChange}</Text>
                      </View>
                    </If>
                    <View
                      role="button"
                      testID="save-dir-open-btn"
                      onPress={() => props.onOpenSaveDir()}
                      hoverStyle={{ backgroundColor: pal().surfaceHover }}
                      activeStyle={{ scale: 0.97 }}
                      style={{
                        height: 26, paddingHorizontal: 10, borderRadius: 6.5,
                        justifyContent: "center", alignItems: "center", cursor: "pointer",
                        backgroundColor: pal().surfaceSubtle, borderWidth: 1, borderColor: pal().borderHairline,
                      }}
                    >
                      <Text style={{ fontSize: 11.5, fontWeight: "500", color: pal().inkPrimary }}>{t().btnOpen}</Text>
                    </View>
                  </View>
                </View>

                <If when={!props.hasScreenPermission()}>
                  <View style={{ width: "100%", flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 14 }}>
                    <View style={{ flex: 1, flexDirection: "column", gap: 2 }}>
                      <Text style={{ fontSize: 12.5, fontWeight: "500", color: pal().inkPrimary }}>
                        {t().obPermTitle}
                      </Text>
                      <Text style={{ fontSize: 11.5, color: "#f59e0b" }}>{t().needPermission}</Text>
                    </View>
                    <View
                      role="button"
                      onPress={() => props.onOpenPermissionSettings()}
                      activeStyle={{ scale: 0.97 }}
                      style={{
                        height: 26, paddingHorizontal: 11, borderRadius: 6.5,
                        justifyContent: "center", alignItems: "center", cursor: "pointer",
                        backgroundColor: pal().accent,
                      }}
                    >
                      <Text style={{ fontSize: 11.5, fontWeight: "600", color: pal().ctaInk }}>{t().btnAuthorize}</Text>
                    </View>
                  </View>
                </If>
              </View>
            </View>
          </If>

          {/* TAB 2: APPEARANCE */}
          <If when={activeTab() === "appearance"}>
            <View style={{ flexDirection: "column" }}>
              <View style={{ gap: 18 }}>
                {/* Mode: Clean Native Inline Radio Buttons */}
                {formRow(
                  t().labelSystem,
                  <View style={{ width: "100%", flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                    <View role="radiogroup" accessibilityLabel={t().labelSystem} style={{ flexDirection: "row", alignItems: "center", gap: 18 }}>
                      {COLOR_MODE_OPTIONS.map((opt) => {
                        const checked = () => cfg().colorMode === opt.value;
                        return (
                          <View
                            role="radio"
                            testID={`colormode-${opt.value}`}
                            accessibilityState={{ checked: checked() }}
                            onPress={() => props.onChangeColorMode(opt.value)}
                            activeStyle={{ scale: 0.97 }}
                            style={{ flexDirection: "row", alignItems: "center", gap: 7, cursor: "pointer", paddingVertical: 2 }}
                          >
                            <View style={{
                              width: 15, height: 15, borderRadius: 99,
                              justifyContent: "center", alignItems: "center",
                              backgroundColor: checked() ? pal().accent : "transparent",
                              borderWidth: checked() ? 0 : 1.5,
                              borderColor: pal().borderStrong,
                            }}>
                              <If when={checked()}>
                                <View style={{ width: 5.5, height: 5.5, borderRadius: 99, backgroundColor: pal().ctaInk }} />
                              </If>
                            </View>
                            <Text style={{
                              fontSize: 12.5,
                              fontWeight: checked() ? "500" : "400",
                              color: checked() ? pal().inkPrimary : pal().inkSecondary,
                            }}>
                              {colorModeLabel(opt.value)}
                            </Text>
                          </View>
                        );
                      })}
                    </View>
                    <Text testID="appearance-summary" style={{ fontFamily: FONT_MONO, fontSize: 10.5, color: pal().inkMuted }}>
                      {currentAppearanceSummary()}
                    </Text>
                  </View>,
                  false,
                  76,
                )}

                {/* Themes: Apple-Style Miniature Window Thumbnails with Centered Captions */}
                {formRow(
                  t().labelThemes,
                  <View role="radiogroup" accessibilityLabel={t().labelThemes} style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
                    {THEME_STYLE_OPTIONS.map((opt) => {
                      const checked = () => cfg().themeStyle === opt.value;
                      const preview = () => resolveThemePalette(cfg().colorMode, opt.value, props.systemScheme(), props.systemAccent?.());
                      return (
                        <View
                          role="radio"
                          testID={`themestyle-${opt.value}`}
                          accessibilityState={{ checked: checked() }}
                          onPress={() => props.onChangeThemeStyle(opt.value)}
                          activeStyle={{ scale: 0.97 }}
                          style={{ width: 132, alignItems: "center", gap: 5, cursor: "pointer" }}
                        >
                          <View style={{
                            width: 132, height: 54, borderRadius: 9, overflow: "hidden",
                            backgroundColor: preview().surfaceWindow,
                            borderWidth: checked() ? 2 : 1,
                            borderColor: checked() ? pal().accent : pal().borderHairline,
                          }}>
                            {/* Miniature top bar with subtle window dots */}
                            <View style={{
                              height: 14, paddingHorizontal: 7, backgroundColor: preview().surfaceSidebar,
                              borderBottomWidth: 1, borderBottomColor: preview().borderHairline,
                              flexDirection: "row", alignItems: "center", gap: 3.5,
                            }}>
                              <View style={{ width: 4, height: 4, borderRadius: 99, backgroundColor: "#ff5f57", opacity: 0.8 }} />
                              <View style={{ width: 4, height: 4, borderRadius: 99, backgroundColor: "#febc2e", opacity: 0.8 }} />
                              <View style={{ width: 4, height: 4, borderRadius: 99, backgroundColor: "#28c840", opacity: 0.8 }} />
                            </View>
                            {/* Miniature content lines + accent pill */}
                            <View style={{ flex: 1, paddingHorizontal: 9, paddingVertical: 8, justifyContent: "space-between" }}>
                              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                                <View style={{ width: 46, height: 4.5, borderRadius: 99, backgroundColor: preview().inkPrimary, opacity: 0.72 }} />
                                <View style={{ width: 22, height: 8, borderRadius: 4, backgroundColor: preview().accent }} />
                              </View>
                              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                                <View style={{ width: 32, height: 4, borderRadius: 99, backgroundColor: preview().inkMuted, opacity: 0.55 }} />
                                <View style={{ width: 20, height: 4, borderRadius: 99, backgroundColor: preview().inkMuted, opacity: 0.35 }} />
                              </View>
                            </View>
                          </View>
                          <Text style={{
                            fontSize: 11,
                            fontWeight: checked() ? "600" : "500",
                            color: checked() ? pal().inkPrimary : pal().inkSecondary,
                          }}>
                            {opt.label}
                          </Text>
                        </View>
                      );
                    })}
                  </View>,
                  true,
                  76,
                )}
              </View>

              {sectionDivider()}

              {/* Custom Annotation Palette (Unboxed, Quiet & Tactile) */}
              {formRow(
                t().labelAnnotColors,
                <View style={{ width: "100%", gap: 12 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                    <View style={{ flexDirection: "row", alignItems: "center", gap: 14 }}>
                      {customColors().map((hex, i) => {
                        const active = () => selectedColorSlot() === i;
                        return (
                          <View
                            role="button"
                            testID={`custom-color-slot-${i}`}
                            accessibilityLabel={t().colorSlotLabel(i + 1, hex)}
                            accessibilityState={{ selected: active() }}
                            onPress={() => selectColorSlot(i)}
                            activeStyle={{ scale: 0.92 }}
                            style={{ alignItems: "center", gap: 4, cursor: "pointer" }}
                          >
                            <View style={{
                              width: 28, height: 28, borderRadius: 99,
                              justifyContent: "center", alignItems: "center",
                              borderWidth: 1.5,
                              borderColor: active() ? pal().accent : "transparent",
                            }}>
                              <View style={{
                                width: 20, height: 20, borderRadius: 99, backgroundColor: hex,
                                borderWidth: 1, borderColor: pal().borderHairline,
                              }} />
                            </View>
                            <Text style={{
                              fontFamily: FONT_MONO, fontSize: 9.5,
                              fontWeight: active() ? "600" : "500",
                              color: active() ? pal().inkPrimary : pal().inkMuted,
                            }}>
                              {hex.toUpperCase()}
                            </Text>
                          </View>
                        );
                      })}
                    </View>
                    <View
                      role="button"
                      testID="custom-colors-reset"
                      onPress={() => { props.onResetCustomColors?.(); hexDraft.set(DEFAULT_ANNOTATION_COLORS[selectedColorSlot()] ?? "#ff5555"); }}
                      style={{ cursor: "pointer", paddingVertical: 4 }}
                    >
                      <Text style={{ fontSize: 11.5, fontWeight: "500", color: pal().accent }}>{t().btnResetColors}</Text>
                    </View>
                  </View>

                  {/* Curated Swatches + Inline HEX Input */}
                  <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                    <View style={{ flex: 1, flexDirection: "row", flexWrap: "wrap", gap: 5 }}>
                      {PRESET_COLOR_SWATCHES.map((swatch, idx) => {
                        const isCur = () => customColors()[selectedColorSlot()]?.toLowerCase() === swatch.toLowerCase();
                        return (
                          <View
                            role="button"
                            testID={`preset-swatch-${idx}`}
                            accessibilityLabel={`Preset ${swatch}`}
                            onPress={() => applyColorToSlot(swatch)}
                            activeStyle={{ scale: 0.88 }}
                            style={{
                              width: 20, height: 20, borderRadius: 99, justifyContent: "center", alignItems: "center",
                              cursor: "pointer",
                              borderWidth: isCur() ? 1.5 : 0,
                              borderColor: isCur() ? pal().inkPrimary : "transparent",
                            }}
                          >
                            <View style={{
                              width: 14, height: 14, borderRadius: 99, backgroundColor: swatch,
                              borderWidth: 1, borderColor: pal().borderHairline,
                            }} />
                          </View>
                        );
                      })}
                    </View>

                    <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                      <View style={{
                        width: 14, height: 14, borderRadius: 99,
                        backgroundColor: customColors()[selectedColorSlot()] ?? "#ff5555",
                        borderWidth: 1, borderColor: pal().borderStrong,
                      }} />
                      <Input
                        testID="custom-color-hex-input"
                        value={hexDraft()}
                        placeholder="#ff5555"
                        onChange={(e) => {
                          hexDraft.set(e.value);
                          const valid = normalizeHexInput(e.value);
                          if (valid) props.onChangeCustomColor?.(selectedColorSlot(), valid);
                        }}
                        style={{
                          width: 84, height: 26, paddingHorizontal: 8, borderRadius: 6.5,
                          backgroundColor: pal().surfaceSubtle, borderWidth: 1, borderColor: pal().borderHairline,
                          fontFamily: FONT_MONO, fontSize: 11, color: pal().inkPrimary,
                        }}
                      />
                    </View>
                  </View>
                </View>,
                true,
                76,
              )}
            </View>
          </If>

          {/* TAB 3: TOOLBAR (Calm Preview Stage + Clean Native Checkbox Matrix) */}
          <If when={activeTab() === "toolbar"}>
            <View style={{ flexDirection: "column" }}>
              {/* Live Floating Toolbar Preview Stage */}
              <View style={{
                paddingTop: 10, paddingBottom: 18, paddingHorizontal: 14,
                borderRadius: 12, backgroundColor: pal().surfaceSidebar,
                borderWidth: 1, borderColor: pal().borderHairline,
                gap: 12,
              }}>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                  <Text style={{ fontSize: 11, fontWeight: "500", color: pal().inkMuted }}>{t().sectionToolbar}</Text>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                    <Text style={{ fontFamily: FONT_MONO, fontSize: 10.5, color: pal().inkMuted, fontVariant: ["tabular-nums"] }}>
                      {`${cfg().toolbarItems.length}/${ALL_TOOLBAR_KEYS.length}`}
                    </Text>
                    <If when={cfg().toolbarItems.length < ALL_TOOLBAR_KEYS.length}>
                      <View role="button" testID="toolbar-select-all" onPress={() => props.onSelectAllToolbarItems()} style={{ cursor: "pointer" }}>
                        <Text style={{ fontSize: 11, fontWeight: "600", color: pal().accent }}>{t().btnRestoreAll}</Text>
                      </View>
                    </If>
                  </View>
                </View>

                <View style={{ alignItems: "center", justifyContent: "center" }}>
                  <View
                    testID="toolbar-live-preview"
                    style={{
                      height: 36, flexDirection: "row", alignItems: "center", gap: 1, paddingHorizontal: 6,
                      borderRadius: 10, backgroundColor: pal().surfaceDock, borderWidth: 1, borderColor: pal().borderStrong,
                      boxShadow: pal().shadowDock,
                    }}
                  >
                    {groupItems("annotate").map((m) => renderPreviewIcon(`preview-btn-${m.key}`, m.icon))}
                    <If when={groupItems("annotate").length > 0}>
                      <View style={{ width: 1, height: 15, backgroundColor: pal().borderHairline, marginHorizontal: 2 }} />
                    </If>
                    {renderPreviewIcon("preview-btn-undo", "undo")}
                    <If when={groupItems("capture").length > 0}>
                      <View style={{ width: 1, height: 15, backgroundColor: pal().borderHairline, marginHorizontal: 2 }} />
                    </If>
                    {groupItems("capture").map((m) => renderPreviewIcon(`preview-btn-${m.key}`, m.icon))}
                    {groupItems("export").map((m) => renderPreviewIcon(`preview-btn-${m.key}`, m.icon))}
                    <View
                      testID="preview-btn-copy"
                      style={{
                        width: 28, height: 25, marginLeft: 2, borderRadius: 6,
                        backgroundColor: pal().ctaBg, justifyContent: "center", alignItems: "center",
                      }}
                    >
                      <AppIcon name="copy" size={14} color={pal().ctaInk} />
                    </View>
                  </View>
                </View>
              </View>

              {sectionDivider()}

              {/* Clean 2-Column Native Checkbox Groups — Zero glowing blue boxes */}
              <View style={{ gap: 16 }}>
                {toolGroups.map((grp) => formRow(
                  grp.title(),
                  <View style={{ flexDirection: "row", flexWrap: "wrap", rowGap: 6, columnGap: 4 }}>
                    {TOOLBAR_BUTTON_META.filter((m) => m.group === grp.id).map((m) => {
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
                          activeStyle={{ scale: 0.97 }}
                          style={{
                            width: 106, height: 28, paddingHorizontal: 6, borderRadius: 6,
                            flexDirection: "row", alignItems: "center", gap: 7, cursor: "pointer",
                          }}
                        >
                          <View style={{
                            width: 15, height: 15, borderRadius: 4.5,
                            justifyContent: "center", alignItems: "center",
                            backgroundColor: checked() ? pal().accent : "transparent",
                            borderWidth: checked() ? 0 : 1.5,
                            borderColor: pal().borderStrong,
                          }}>
                            <If when={checked()}>
                              <AppIcon name="check" size={9.5} color={pal().ctaInk} strokeWidth={2.8} />
                            </If>
                          </View>
                          <AppIcon name={m.icon} size={13} color={checked() ? pal().inkSecondary : pal().inkMuted} />
                          <Text style={{
                            fontSize: 12, fontWeight: "500",
                            color: checked() ? pal().inkPrimary : pal().inkMuted,
                          }}>
                            {lbl()}
                          </Text>
                        </View>
                      );
                    })}
                  </View>,
                  true,
                  88,
                ))}
              </View>
            </View>
          </If>

          {/* TAB 4: ABOUT & UPDATES */}
          <If when={activeTab() === "about"}>
            <View style={{ alignItems: "center", paddingTop: 28, gap: 12 }}>
              <Image src={appIcon} fadeDuration={0} style={{ width: 68, height: 68, borderRadius: 16 }} />
              <View style={{ alignItems: "center", gap: 5 }}>
                <Text style={{ fontSize: 19, fontWeight: "700", color: pal().inkPrimary }}>{t().appName}</Text>
                <Text style={{ fontFamily: FONT_MONO, fontSize: 11, fontWeight: "500", color: pal().inkMuted }}>
                  {`v${props.version ?? "1.1.0"} · Rust Native`}
                </Text>
              </View>
              <Text style={{ fontSize: 12.5, color: pal().inkSecondary, textAlign: "center", paddingHorizontal: 24 }}>
                {t().aboutTagline}
              </Text>

              <View style={{ flexDirection: "row", alignItems: "center", gap: 10, marginTop: 10 }}>
                <If when={props.onCheckUpdates !== undefined}>
                  <View
                    role="button"
                    testID="prefs-check-updates"
                    onPress={() => { if (!checking()) props.onCheckUpdates?.(); }}
                    hoverStyle={{ backgroundColor: pal().ctaBgHover }}
                    activeStyle={{ scale: 0.97 }}
                    style={{
                      height: 30, paddingHorizontal: 14, borderRadius: 7,
                      backgroundColor: pal().ctaBg,
                      justifyContent: "center", alignItems: "center",
                      cursor: checking() ? "default" : "pointer",
                      opacity: checking() ? 0.65 : 1,
                    }}
                  >
                    <Text style={{ fontSize: 12, fontWeight: "600", color: pal().ctaInk }}>
                      {checking() ? t().aboutCheckingUpdates : t().aboutCheckUpdates}
                    </Text>
                  </View>
                </If>
              </View>

              <If when={statusMsg() !== null}>
                <Text testID="prefs-update-status" style={{ fontSize: 11.5, color: pal().inkSecondary, marginTop: 4 }}>
                  {statusMsg() ?? ""}
                </Text>
              </If>
            </View>
          </If>

        </View>
      </Scroll>
    </View>
  );
}
