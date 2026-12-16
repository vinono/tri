import { platform } from "nsh";
import type { ColorMode, ResolvedTheme, ThemeStyle } from "./types";

export const FONT_MONO = "monospace";

export const DEFAULT_ANNOTATION_COLORS: string[] = [
  "#ff5555", "#ffb86c", "#50fa7b", "#8be9fd", "#bd93f9",
];

export const PRESET_COLOR_SWATCHES: string[] = [
  "#ff5555", "#ff3b30", "#ff79c6", "#ff9f0a", "#ffb86c", "#ffd60a", "#50fa7b", "#30d158",
  "#34d399", "#8be9fd", "#0a84ff", "#38bdf8", "#bd93f9", "#af52de", "#f8f8f2", "#1d1d1f",
];

export type NativeOsFamily = "macos" | "windows" | "linux";

export interface ThemePalette {
  name: ResolvedTheme;
  label: string;
  surfaceSidebar: string;
  surfaceWindow: string;
  surfaceSubtle: string;
  surfaceDock: string;
  surfaceHover: string;
  surfaceTitlebar: string;
  surfaceTooltip: string;
  segTrack: string;
  segActive: string;
  borderHairline: string;
  borderStrong: string;
  inkPrimary: string;
  inkSecondary: string;
  inkMuted: string;
  accent: string;
  accentSoft: string;
  accentBorder: string;
  snapDot: string;
  ctaBg: string;
  ctaBgHover: string;
  ctaInk: string;
  radioBg: string;
  radioDot: string;
  toggleOff: string;
  selBorder: string;
  handleBg: string;
  handleBorder: string;
  pinRing: string;
  success: string;
  kbdBg: string;
  kbdBorder: string;
  kbdInk: string;
  isLight?: boolean;
  backdropFrom: string;
  backdropTo: string;
  shadowDock: string;
  shadowCard: string;
}

export interface SystemAccentColors {
  light: string;
  dark: string;
}

export interface ThemeStyleMeta {
  value: ThemeStyle;
  label: string;
  swatchDarkBg: string;
  swatchLightBg: string;
  swatchAccent: string;
}

function parseHexRgb(hex: string): [number, number, number] | null {
  const clean = hex.trim().replace(/^#/, "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return null;
  return [
    Number.parseInt(clean.slice(0, 2), 16),
    Number.parseInt(clean.slice(2, 4), 16),
    Number.parseInt(clean.slice(4, 6), 16),
  ];
}

function rgba(hex: string, alpha: number): string {
  const rgb = parseHexRgb(hex);
  return rgb ? `rgba(${rgb[0]}, ${rgb[1]}, ${rgb[2]}, ${alpha})` : hex;
}

function adjustHexBrightness(r: number, g: number, b: number, factor: number): string {
  const toHex = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return `#${toHex(r * factor)}${toHex(g * factor)}${toHex(b * factor)}`;
}

interface PaletteSpec {
  name: ResolvedTheme;
  label: string;
  isLight?: boolean;
  sidebar: string;
  win: string;
  subtle: string;
  dock: string;
  hover: string;
  bar: string;
  tip: string;
  segTrack: string;
  segActive: string;
  hair: string;
  strong?: string;
  ink: string;
  ink2: string;
  muted: string;
  accent: string;
  snap?: string;
  ctaHover: string;
  ctaInk?: string;
  track: string;
  toggleOff?: string;
  handleBg?: string;
  handleBorder?: string;
  success: string;
  kbdBg?: string;
  kbdBorder: string;
  kbdInk: string;
  from: string;
  to: string;
}

function makePalette(s: PaletteSpec): ThemePalette {
  const light = Boolean(s.isLight);
  const ctaInk = s.ctaInk ?? (light ? "#ffffff" : "#181a22");
  return {
    name: s.name,
    label: s.label,
    ...(light ? { isLight: true } : {}),
    surfaceSidebar: s.sidebar,
    surfaceWindow: s.win,
    surfaceSubtle: s.subtle,
    surfaceDock: s.dock,
    surfaceHover: s.hover,
    surfaceTitlebar: s.bar,
    surfaceTooltip: s.tip,
    segTrack: s.segTrack,
    segActive: s.segActive,
    borderHairline: s.hair,
    borderStrong: s.strong ?? rgba(s.accent, light ? 0.36 : 0.46),
    inkPrimary: s.ink,
    inkSecondary: s.ink2,
    inkMuted: s.muted,
    accent: s.accent,
    accentSoft: rgba(s.accent, light ? 0.13 : 0.2),
    accentBorder: rgba(s.accent, light ? 0.38 : 0.46),
    snapDot: s.snap ?? s.accent,
    ctaBg: s.accent,
    ctaBgHover: s.ctaHover,
    ctaInk,
    radioBg: s.track,
    radioDot: ctaInk,
    toggleOff: s.toggleOff ?? s.track,
    selBorder: s.accent,
    handleBg: s.handleBg ?? (light ? "#ffffff" : s.ink),
    handleBorder: s.handleBorder ?? s.accent,
    pinRing: rgba(s.accent, light ? 0.76 : 0.85),
    success: s.success,
    kbdBg: s.kbdBg ?? (light ? "#ffffff" : s.bar),
    kbdBorder: s.kbdBorder,
    kbdInk: s.kbdInk,
    backdropFrom: s.from,
    backdropTo: s.to,
    shadowDock: light
      ? "0 12px 32px rgba(15, 23, 42, 0.15), 0 2px 8px rgba(15, 23, 42, 0.08)"
      : "0 14px 36px rgba(0, 0, 0, 0.48), 0 2px 8px rgba(0, 0, 0, 0.28)",
    shadowCard: light
      ? "0 1px 3px rgba(15, 23, 42, 0.06)"
      : "0 2px 8px rgba(0, 0, 0, 0.24)",
  };
}

export function resolveOsFamily(osOverride?: string): NativeOsFamily {
  const os = (osOverride ?? platform.os ?? "macos").toLowerCase();
  if (os === "windows" || os === "win32" || os === "win") return "windows";
  if (os === "linux") return "linux";
  return "macos";
}

export const CLASSIC_OS_PALETTES: Record<NativeOsFamily, { light: ThemePalette; dark: ThemePalette }> = {
  macos: {
    light: makePalette({
      name: "light", label: "Classic (macOS)", isLight: true,
      sidebar: "#ececef", win: "#f5f5f7", subtle: "#ffffff", bar: "#ececef",
      segTrack: "#e4e4e7", segActive: "#ffffff", dock: "rgba(246, 246, 248, 0.95)",
      hover: "rgba(0, 0, 0, 0.055)", tip: "rgba(28, 28, 30, 0.94)",
      hair: "rgba(0, 0, 0, 0.085)", strong: "rgba(0, 0, 0, 0.16)",
      ink: "#1d1d1f", ink2: "#636366", muted: "#8e8e93",
      accent: "#007aff", ctaHover: "#0066d6", ctaInk: "#ffffff",
      track: "#d1d1d6", success: "#28cd41", kbdBg: "#ffffff", kbdBorder: "rgba(0, 0, 0, 0.14)", kbdInk: "#1d1d1f",
      from: "#dbeafe", to: "#ede9fe",
    }),
    dark: makePalette({
      name: "dark", label: "Classic (macOS)",
      sidebar: "#252527", win: "#1e1e1e", subtle: "#2a2a2c", bar: "#252527",
      segTrack: "#18181a", segActive: "#3a3a3c", dock: "rgba(36, 36, 38, 0.95)",
      hover: "rgba(255, 255, 255, 0.08)", tip: "rgba(44, 44, 46, 0.97)",
      hair: "rgba(255, 255, 255, 0.09)", strong: "rgba(255, 255, 255, 0.17)",
      ink: "#f5f5f7", ink2: "#a1a1a6", muted: "#6e6e73",
      accent: "#0a84ff", ctaHover: "#3399ff", ctaInk: "#ffffff",
      track: "#48484a", handleBg: "#ffffff", success: "#30d158",
      kbdBg: "#323234", kbdBorder: "rgba(255, 255, 255, 0.14)", kbdInk: "#f5f5f7",
      from: "#1c1c1e", to: "#2c2c2e",
    }),
  },
  windows: {
    light: makePalette({
      name: "light", label: "Classic (Windows 11)", isLight: true,
      sidebar: "#eeeeee", win: "#f3f3f3", subtle: "#fbfbfb", bar: "#eeeeee",
      segTrack: "#e6e6e6", segActive: "#ffffff", dock: "rgba(249, 249, 249, 0.96)",
      hover: "rgba(0, 0, 0, 0.045)", tip: "rgba(32, 32, 32, 0.95)",
      hair: "rgba(0, 0, 0, 0.075)", strong: "rgba(0, 0, 0, 0.14)",
      ink: "#1a1a1a", ink2: "#5c5c5c", muted: "#767676",
      accent: "#0067c0", ctaHover: "#005a9e", ctaInk: "#ffffff",
      track: "#cfcfcf", success: "#0f7b0f", kbdBg: "#ffffff", kbdBorder: "rgba(0, 0, 0, 0.12)", kbdInk: "#1a1a1a",
      from: "#e1effc", to: "#eef4fb",
    }),
    dark: makePalette({
      name: "dark", label: "Classic (Windows 11)",
      sidebar: "#1c1c1c", win: "#202020", subtle: "#2b2b2b", bar: "#1c1c1c",
      segTrack: "#181818", segActive: "#383838", dock: "rgba(44, 44, 44, 0.96)",
      hover: "rgba(255, 255, 255, 0.065)", tip: "rgba(44, 44, 44, 0.98)",
      hair: "rgba(255, 255, 255, 0.08)", strong: "rgba(255, 255, 255, 0.16)",
      ink: "#ffffff", ink2: "#cccccc", muted: "#9a9a9a",
      accent: "#60cdff", ctaHover: "#7cd6ff", ctaInk: "#001d35",
      track: "#555555", handleBg: "#ffffff", success: "#6ccb5f",
      kbdBg: "#333333", kbdBorder: "rgba(255, 255, 255, 0.13)", kbdInk: "#ffffff",
      from: "#1b1f24", to: "#252a30",
    }),
  },
  linux: {
    light: makePalette({
      name: "light", label: "Classic (Adwaita)", isLight: true,
      sidebar: "#ebebeb", win: "#fafafa", subtle: "#ffffff", bar: "#ebebeb",
      segTrack: "#e4e4e4", segActive: "#ffffff", dock: "rgba(250, 250, 250, 0.96)",
      hover: "rgba(0, 0, 0, 0.06)", tip: "rgba(36, 36, 36, 0.95)",
      hair: "rgba(0, 0, 0, 0.10)", strong: "rgba(0, 0, 0, 0.18)",
      ink: "#2e3436", ink2: "#5e5c64", muted: "#77767b",
      accent: "#3584e4", ctaHover: "#1c71d8", ctaInk: "#ffffff",
      track: "#c0bfbc", success: "#2ec27e", kbdBg: "#ffffff", kbdBorder: "rgba(0, 0, 0, 0.15)", kbdInk: "#2e3436",
      from: "#e5effb", to: "#f2f5fa",
    }),
    dark: makePalette({
      name: "dark", label: "Classic (Adwaita)",
      sidebar: "#303030", win: "#242424", subtle: "#363636", bar: "#303030",
      segTrack: "#1e1e1e", segActive: "#424242", dock: "rgba(48, 48, 48, 0.96)",
      hover: "rgba(255, 255, 255, 0.08)", tip: "rgba(54, 54, 54, 0.98)",
      hair: "rgba(255, 255, 255, 0.10)", strong: "rgba(255, 255, 255, 0.18)",
      ink: "#ffffff", ink2: "#c0bfbc", muted: "#9a9996",
      accent: "#78aeed", ctaHover: "#99c1f1", ctaInk: "#102033",
      track: "#5e5c64", handleBg: "#ffffff", success: "#57e389",
      kbdBg: "#3c3c3c", kbdBorder: "rgba(255, 255, 255, 0.14)", kbdInk: "#ffffff",
      from: "#22262b", to: "#30343a",
    }),
  },
};

export const THEME_PALETTES: Record<ResolvedTheme, ThemePalette> = {
  light: CLASSIC_OS_PALETTES.macos.light,
  dark: CLASSIC_OS_PALETTES.macos.dark,
  dracula: makePalette({
    name: "dracula", label: "Dracula",
    sidebar: "#21222c", win: "#282a36", subtle: "#313444", bar: "#21222c",
    segTrack: "#1d1e27", segActive: "#3d4054", dock: "rgba(40, 42, 54, 0.96)",
    hover: "#3d4054", tip: "rgba(33, 34, 44, 0.98)", hair: "rgba(98, 114, 164, 0.34)",
    ink: "#f8f8f2", ink2: "#bfc7e0", muted: "#8b95ba", accent: "#bd93f9", snap: "#8be9fd",
    ctaHover: "#caa6ff", ctaInk: "#191a23", track: "#44475a", success: "#50fa7b",
    kbdBg: "#252733", kbdBorder: "rgba(98, 114, 164, 0.48)", kbdInk: "#ff79c6", from: "#432c7a", to: "#8d3b72",
  }),
  "tokyo-night": makePalette({
    name: "tokyo-night", label: "Tokyo Night",
    sidebar: "#16161e", win: "#1a1b26", subtle: "#24283b", bar: "#16161e",
    segTrack: "#13141c", segActive: "#2f3549", dock: "rgba(26, 27, 38, 0.96)",
    hover: "#2f3549", tip: "rgba(22, 22, 30, 0.98)", hair: "rgba(86, 95, 137, 0.36)",
    ink: "#c0caf5", ink2: "#9aa5ce", muted: "#6c759e", accent: "#7aa2f7", snap: "#7dcfff",
    ctaHover: "#92b5ff", ctaInk: "#13141c", track: "#2f3549", success: "#9ece6a",
    kbdBg: "#1f2335", kbdBorder: "rgba(86, 95, 137, 0.48)", kbdInk: "#bb9af7", from: "#1f2b5c", to: "#4a337a",
  }),
  catppuccin: makePalette({
    name: "catppuccin", label: "Catppuccin",
    sidebar: "#181825", win: "#1e1e2e", subtle: "#28293c", bar: "#181825",
    segTrack: "#14141f", segActive: "#36374e", dock: "rgba(30, 30, 46, 0.96)",
    hover: "#313244", tip: "rgba(24, 24, 37, 0.98)", hair: "rgba(108, 112, 134, 0.34)",
    ink: "#cdd6f4", ink2: "#a6adc8", muted: "#7f849c", accent: "#cba6f7", snap: "#89dceb",
    ctaHover: "#d8bdfc", ctaInk: "#181825", track: "#313244", success: "#a6e3a1",
    kbdBg: "#232436", kbdBorder: "rgba(108, 112, 134, 0.46)", kbdInk: "#f5c2e7", from: "#4b3869", to: "#7c4569",
  }),
  nord: makePalette({
    name: "nord", label: "Nord",
    sidebar: "#242933", win: "#2e3440", subtle: "#384050", bar: "#242933",
    segTrack: "#20252e", segActive: "#434c5e", dock: "rgba(46, 52, 64, 0.96)",
    hover: "#434c5e", tip: "rgba(36, 41, 51, 0.98)", hair: "rgba(123, 136, 161, 0.32)",
    ink: "#eceff4", ink2: "#d8dee9", muted: "#93a1b8", accent: "#88c0d0",
    ctaHover: "#9dd1e0", ctaInk: "#1f242d", track: "#434c5e", handleBorder: "#81a1c1", success: "#a3be8c",
    kbdBg: "#2b313d", kbdBorder: "rgba(123, 136, 161, 0.44)", kbdInk: "#88c0d0", from: "#2e4057", to: "#4c6a82",
  }),
  "one-dark": makePalette({
    name: "one-dark", label: "Atom One",
    sidebar: "#21252b", win: "#282c34", subtle: "#313640", bar: "#21252b",
    segTrack: "#1c1f24", segActive: "#3d4350", dock: "rgba(40, 44, 52, 0.96)",
    hover: "#3d4350", tip: "rgba(33, 37, 43, 0.98)", hair: "rgba(92, 99, 112, 0.38)",
    ink: "#e6ebf5", ink2: "#abb2bf", muted: "#7d8594", accent: "#61afef", snap: "#56b6c2",
    ctaHover: "#7cc0f7", ctaInk: "#1a1e24", track: "#3e4451", handleBg: "#ffffff", success: "#98c379",
    kbdBg: "#2c313a", kbdBorder: "rgba(92, 99, 112, 0.48)", kbdInk: "#c678dd", from: "#233247", to: "#4a2c59",
  }),
};

export const DEVELOPER_LIGHT_PALETTES: Record<Exclude<ThemeStyle, "classic">, ThemePalette> = {
  dracula: makePalette({
    name: "dracula", label: "Dracula", isLight: true,
    sidebar: "#eeebf7", win: "#f6f5fb", subtle: "#ffffff", bar: "#eeebf7",
    segTrack: "#e6e2f2", segActive: "#ffffff", dock: "rgba(246, 245, 251, 0.96)",
    hover: "rgba(124, 77, 255, 0.08)", tip: "rgba(36, 33, 48, 0.96)", hair: "rgba(87, 82, 109, 0.14)",
    ink: "#242130", ink2: "#57526d", muted: "#827c99", accent: "#7c4dff", snap: "#0284c7",
    ctaHover: "#6538e6", ctaInk: "#ffffff", track: "#d5d0e6", toggleOff: "#cdc7df", success: "#1b8a4b",
    kbdBg: "#ffffff", kbdBorder: "rgba(87, 82, 109, 0.20)", kbdInk: "#b8246b", from: "#efe7ff", to: "#fde8f2",
  }),
  "tokyo-night": makePalette({
    name: "tokyo-night", label: "Tokyo Night", isLight: true,
    sidebar: "#e7eaf2", win: "#f2f4f8", subtle: "#ffffff", bar: "#e7eaf2",
    segTrack: "#dfe3ee", segActive: "#ffffff", dock: "rgba(242, 244, 248, 0.96)",
    hover: "rgba(46, 125, 233, 0.08)", tip: "rgba(26, 27, 38, 0.96)", hair: "rgba(81, 89, 122, 0.14)",
    ink: "#1f2335", ink2: "#51597a", muted: "#7a83a6", accent: "#2e7de9", snap: "#007197",
    ctaHover: "#1f6bd6", ctaInk: "#ffffff", track: "#cbd1e3", success: "#387068",
    kbdBg: "#ffffff", kbdBorder: "rgba(81, 89, 122, 0.20)", kbdInk: "#7847bd", from: "#dbe7ff", to: "#e6dcff",
  }),
  catppuccin: makePalette({
    name: "catppuccin", label: "Catppuccin", isLight: true,
    sidebar: "#e6e9ef", win: "#eff1f5", subtle: "#ffffff", bar: "#e6e9ef",
    segTrack: "#dce0e8", segActive: "#ffffff", dock: "rgba(239, 241, 245, 0.96)",
    hover: "rgba(136, 57, 239, 0.08)", tip: "rgba(30, 30, 46, 0.96)", hair: "rgba(108, 111, 133, 0.15)",
    ink: "#4c4f69", ink2: "#6c6f85", muted: "#8c8fa1", accent: "#8839ef", snap: "#04a5e5",
    ctaHover: "#752ad6", ctaInk: "#ffffff", track: "#ccd0da", success: "#40a02b",
    kbdBg: "#ffffff", kbdBorder: "rgba(108, 111, 133, 0.22)", kbdInk: "#8839ef", from: "#efe5ff", to: "#ffe4f4",
  }),
  nord: makePalette({
    name: "nord", label: "Nord", isLight: true,
    sidebar: "#e5e9f0", win: "#eceff4", subtle: "#f8fafc", bar: "#e5e9f0",
    segTrack: "#dce2ec", segActive: "#ffffff", dock: "rgba(236, 239, 244, 0.96)",
    hover: "rgba(94, 129, 172, 0.09)", tip: "rgba(46, 52, 64, 0.96)", hair: "rgba(76, 86, 106, 0.14)",
    ink: "#2e3440", ink2: "#4c566a", muted: "#728099", accent: "#5e81ac", snap: "#81a1c1",
    ctaHover: "#4c6e96", ctaInk: "#ffffff", track: "#d8dee9", success: "#5d8752",
    kbdBg: "#ffffff", kbdBorder: "rgba(76, 86, 106, 0.20)", kbdInk: "#5e81ac", from: "#dce7f2", to: "#e7eef6",
  }),
  "one-dark": makePalette({
    name: "one-dark", label: "Atom One", isLight: true,
    sidebar: "#ededee", win: "#f7f7f8", subtle: "#ffffff", bar: "#ededee",
    segTrack: "#e4e4e6", segActive: "#ffffff", dock: "rgba(247, 247, 248, 0.96)",
    hover: "rgba(64, 120, 242, 0.08)", tip: "rgba(40, 44, 52, 0.96)", hair: "rgba(44, 46, 52, 0.11)",
    ink: "#2c2e34", ink2: "#5c606c", muted: "#8b8f9c", accent: "#4078f2", snap: "#0184bc",
    ctaHover: "#2d65df", ctaInk: "#ffffff", track: "#d4d5d8", success: "#3e8e41",
    kbdBg: "#ffffff", kbdBorder: "rgba(44, 46, 52, 0.16)", kbdInk: "#a626a4", from: "#e5efff", to: "#f4e6ff",
  }),
};

export const COLOR_MODE_OPTIONS: { value: ColorMode }[] = [
  { value: "system" },
  { value: "light" },
  { value: "dark" },
];

export const THEME_STYLE_OPTIONS: ThemeStyleMeta[] = [
  { value: "classic", label: "Classic", swatchDarkBg: "#1e1e1e", swatchLightBg: "#f5f5f7", swatchAccent: "#0a84ff" },
  { value: "dracula", label: "Dracula", swatchDarkBg: "#282a36", swatchLightBg: "#f6f5fb", swatchAccent: "#bd93f9" },
  { value: "tokyo-night", label: "Tokyo Night", swatchDarkBg: "#1a1b26", swatchLightBg: "#f2f4f8", swatchAccent: "#7aa2f7" },
  { value: "catppuccin", label: "Catppuccin", swatchDarkBg: "#1e1e2e", swatchLightBg: "#eff1f5", swatchAccent: "#cba6f7" },
  { value: "nord", label: "Nord", swatchDarkBg: "#2e3440", swatchLightBg: "#eceff4", swatchAccent: "#88c0d0" },
  { value: "one-dark", label: "Atom One", swatchDarkBg: "#282c34", swatchLightBg: "#f7f7f8", swatchAccent: "#61afef" },
];

export function isValidColorMode(v: unknown): v is ColorMode {
  return v === "system" || v === "light" || v === "dark";
}

export function isValidThemeStyle(v: unknown): v is ThemeStyle {
  return typeof v === "string" && THEME_STYLE_OPTIONS.some((o) => o.value === v);
}

export function migrateLegacyAppearance(raw: unknown): { colorMode: ColorMode; themeStyle: ThemeStyle } {
  if (raw === "light" || raw === "dark" || raw === "system") return { colorMode: raw, themeStyle: "classic" };
  return isValidThemeStyle(raw) ? { colorMode: "dark", themeStyle: raw } : { colorMode: "system", themeStyle: "classic" };
}

export function applySystemAccent(base: ThemePalette, systemAccent?: SystemAccentColors | null): ThemePalette {
  if (!systemAccent || (base.name !== "light" && base.name !== "dark")) return base;
  const isDark = base.name === "dark";
  const hex = isDark ? systemAccent.dark : systemAccent.light;
  const rgb = parseHexRgb(hex);
  if (!rgb) return base;
  const [r, g, b] = rgb;
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return {
    ...base,
    accent: hex,
    accentSoft: `rgba(${r}, ${g}, ${b}, ${isDark ? 0.2 : 0.12})`,
    accentBorder: `rgba(${r}, ${g}, ${b}, ${isDark ? 0.44 : 0.34})`,
    snapDot: hex,
    ctaBg: hex,
    ctaBgHover: isDark
      ? adjustHexBrightness(Math.min(255, r + 26), Math.min(255, g + 26), Math.min(255, b + 26), 1)
      : adjustHexBrightness(r, g, b, 0.88),
    ctaInk: lum > 0.68 ? "#1d1d1f" : "#ffffff",
    selBorder: hex,
    handleBorder: hex,
    pinRing: `rgba(${r}, ${g}, ${b}, ${isDark ? 0.78 : 0.72})`,
  };
}

export function resolveThemePalette(
  colorMode: ColorMode,
  themeStyle: ThemeStyle,
  systemScheme: "light" | "dark",
  systemAccent?: SystemAccentColors | null,
  osOverride?: string,
): ThemePalette {
  const effective = colorMode === "system" ? systemScheme : colorMode;
  if (themeStyle === "classic") {
    const osFamily = resolveOsFamily(osOverride);
    const nativePair = CLASSIC_OS_PALETTES[osFamily];
    const base = effective === "dark" ? nativePair.dark : nativePair.light;
    return applySystemAccent(base, systemAccent);
  }
  return effective === "light"
    ? (DEVELOPER_LIGHT_PALETTES[themeStyle] ?? DEVELOPER_LIGHT_PALETTES.dracula)
    : (THEME_PALETTES[themeStyle] ?? THEME_PALETTES.dracula);
}

export function isApplePlatform(osOverride?: string): boolean {
  const os = (osOverride ?? platform.os ?? "macos").toLowerCase();
  return os === "macos" || os === "ios";
}

const COMMON_KEYS: Record<string, [string, string]> = {
  space: ["Space", "Space"], up: ["↑", "↑"], down: ["↓", "↓"], left: ["←", "←"], right: ["→", "→"],
  enter: ["↵", "Enter"], tab: ["⇥", "Tab"], backspace: ["⌫", "Backspace"], delete: ["⌦", "Del"],
  printscreen: ["PrtSc", "PrtSc"],
};

export function formatHotkeyLabel(shortcut: string, osOverride?: string): string {
  const os = (osOverride ?? platform.os ?? "macos").toLowerCase();
  const isMac = isApplePlatform(os);
  const parts = shortcut.split("+").map((part) => {
    const p = part.trim().toLowerCase();
    if (isMac) {
      if (p === "mod" || p === "cmd" || p === "command") return "⌘";
      if (p === "shift") return "⇧";
      if (p === "alt" || p === "opt" || p === "option") return "⌥";
      if (p === "ctrl" || p === "control") return "⌃";
    } else {
      if (p === "mod" || p === "ctrl" || p === "control") return "Ctrl";
      if (p === "cmd" || p === "command") return os === "windows" ? "Win" : "Super";
      if (p === "shift") return "Shift";
      if (p === "alt" || p === "opt" || p === "option") return "Alt";
    }
    return COMMON_KEYS[p] ? COMMON_KEYS[p][isMac ? 0 : 1] : p.toUpperCase();
  });
  return isMac ? parts.join(" ") : parts.join("+");
}
