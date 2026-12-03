import { platform } from "nsh";
import type { AppearanceMode, ColorMode, ResolvedTheme, ThemeStyle } from "./types";

/**
 * T1 Native Dual-Track typography: resolves to macOS native SF Mono via system monospace.
 */
export const FONT_MONO = "monospace";

/** Default 5 annotation palette colors (user-customizable in Preferences). */
export const DEFAULT_ANNOTATION_COLORS: string[] = [
  "#ff5555",
  "#ffb86c",
  "#50fa7b",
  "#8be9fd",
  "#bd93f9",
];

/** 16 curated color swatches for the Preferences 5-color customizer. */
export const PRESET_COLOR_SWATCHES: string[] = [
  "#ff5555",
  "#ff3b30",
  "#ff79c6",
  "#ff9f0a",
  "#ffb86c",
  "#ffd60a",
  "#50fa7b",
  "#30d158",
  "#34d399",
  "#8be9fd",
  "#0a84ff",
  "#38bdf8",
  "#bd93f9",
  "#af52de",
  "#f8f8f2",
  "#1d1d1f",
];

/**
 * Layer 1 — Official developer palettes exported as first-class constants so
 * themes, brushes, badges, and export backdrops can reference canonical colors.
 */
export const DRACULA_PALETTE = {
  background: "#282a36",
  surfaceElevated: "#343746",
  currentLine: "#44475a",
  deep: "#21222c",
  foreground: "#f8f8f2",
  comment: "#6272a4",
  cyan: "#8be9fd",
  green: "#50fa7b",
  orange: "#ffb86c",
  pink: "#ff79c6",
  purple: "#bd93f9",
  red: "#ff5555",
  yellow: "#f1fa8c",
} as const;

export const TOKYO_NIGHT_PALETTE = {
  background: "#1a1b26",
  surfaceElevated: "#24283b",
  currentLine: "#2f3549",
  deep: "#16161e",
  foreground: "#c0caf5",
  comment: "#565f89",
  blue: "#7aa2f7",
  cyan: "#7dcfff",
  green: "#9ece6a",
  purple: "#bb9af7",
  red: "#f7768e",
  orange: "#ff9e64",
} as const;

export const CATPPUCCIN_MOCHA_PALETTE = {
  background: "#1e1e2e",
  surfaceElevated: "#2a2b3d",
  currentLine: "#313244",
  deep: "#181825",
  foreground: "#cdd6f4",
  comment: "#6c7086",
  mauve: "#cba6f7",
  pink: "#f5c2e7",
  sky: "#89dceb",
  green: "#a6e3a1",
  peach: "#fab387",
  red: "#f38ba8",
} as const;

export const NORD_PALETTE = {
  background: "#2e3440",
  surfaceElevated: "#3b4252",
  currentLine: "#434c5e",
  deep: "#242933",
  foreground: "#eceff4",
  comment: "#7b88a1",
  frost: "#88c0d0",
  frostBlue: "#81a1c1",
  green: "#a3be8c",
  yellow: "#ebcb8b",
  red: "#bf616a",
  purple: "#b48ead",
} as const;

export const ONE_DARK_PALETTE = {
  background: "#282c34",
  surfaceElevated: "#323842",
  currentLine: "#3e4451",
  deep: "#21252b",
  foreground: "#abb2bf",
  comment: "#5c6370",
  blue: "#61afef",
  cyan: "#56b6c2",
  green: "#98c379",
  purple: "#c678dd",
  red: "#e06c75",
  orange: "#d19a66",
} as const;

/**
 * Layer 2 — Semantic UI Design Tokens consumed by all Vonono views and icons.
 */
export interface ThemePalette {
  name: ResolvedTheme;
  label: string;
  surfaceWindow: string;
  surfaceSubtle: string;
  surfaceDock: string;
  surfaceHover: string;
  surfaceTitlebar: string;
  surfaceTooltip: string;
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
  /** True when the resolved palette is light-mode (used for segmented controls & shadows). */
  isLight?: boolean;
  /** Gradient backdrop colors for rounded beautify export. */
  backdropFrom: string;
  backdropTo: string;
}

/**
 * Layer 3 — Theme Registry mapping resolved theme IDs to semantic palettes.
 */
export const THEME_PALETTES: Record<ResolvedTheme, ThemePalette> = {
  light: {
    name: "light",
    label: "浅色（系统）",
    surfaceWindow: "#f5f5f7",
    surfaceSubtle: "#ffffff",
    surfaceDock: "rgba(246, 246, 248, 0.94)",
    surfaceHover: "rgba(0, 0, 0, 0.06)",
    surfaceTitlebar: "#ececef",
    surfaceTooltip: "rgba(28, 28, 30, 0.94)",
    borderHairline: "rgba(0, 0, 0, 0.09)",
    borderStrong: "rgba(0, 0, 0, 0.16)",
    inkPrimary: "#1d1d1f",
    inkSecondary: "#6e6e73",
    inkMuted: "#86868b",
    accent: "#007aff",
    accentSoft: "rgba(0, 122, 255, 0.12)",
    accentBorder: "rgba(0, 122, 255, 0.34)",
    snapDot: "#007aff",
    ctaBg: "#007aff",
    ctaBgHover: "#0066d6",
    ctaInk: "#ffffff",
    radioBg: "#d1d1d6",
    radioDot: "#ffffff",
    toggleOff: "#d1d1d6",
    selBorder: "#007aff",
    handleBg: "#ffffff",
    handleBorder: "#007aff",
    pinRing: "rgba(0, 122, 255, 0.72)",
    success: "#28cd41",
    kbdBg: "#ffffff",
    kbdBorder: "rgba(0, 0, 0, 0.14)",
    kbdInk: "#1d1d1f",
    backdropFrom: "#dbeafe",
    backdropTo: "#ede9fe",
  },
  dark: {
    name: "dark",
    label: "深色（系统）",
    surfaceWindow: "#1e1e1e",
    surfaceSubtle: "#28282a",
    surfaceDock: "rgba(36, 36, 38, 0.94)",
    surfaceHover: "rgba(255, 255, 255, 0.09)",
    surfaceTitlebar: "#242426",
    surfaceTooltip: "rgba(44, 44, 46, 0.97)",
    borderHairline: "rgba(255, 255, 255, 0.10)",
    borderStrong: "rgba(255, 255, 255, 0.18)",
    inkPrimary: "#f5f5f7",
    inkSecondary: "#98989d",
    inkMuted: "#636366",
    accent: "#0a84ff",
    accentSoft: "rgba(10, 132, 255, 0.20)",
    accentBorder: "rgba(10, 132, 255, 0.44)",
    snapDot: "#0a84ff",
    ctaBg: "#0a84ff",
    ctaBgHover: "#3399ff",
    ctaInk: "#ffffff",
    radioBg: "#48484a",
    radioDot: "#ffffff",
    toggleOff: "#48484a",
    selBorder: "#0a84ff",
    handleBg: "#ffffff",
    handleBorder: "#0a84ff",
    pinRing: "rgba(10, 132, 255, 0.78)",
    success: "#30d158",
    kbdBg: "#2c2c2e",
    kbdBorder: "rgba(255, 255, 255, 0.14)",
    kbdInk: "#f5f5f7",
    backdropFrom: "#1c1c1e",
    backdropTo: "#2c2c2e",
  },
  dracula: {
    name: "dracula",
    label: "Dracula",
    surfaceWindow: DRACULA_PALETTE.background,
    surfaceSubtle: DRACULA_PALETTE.surfaceElevated,
    surfaceDock: "rgba(40, 42, 54, 0.96)",
    surfaceHover: DRACULA_PALETTE.currentLine,
    surfaceTitlebar: DRACULA_PALETTE.deep,
    surfaceTooltip: "rgba(33, 34, 44, 0.98)",
    borderHairline: "rgba(98, 114, 164, 0.42)",
    borderStrong: "rgba(189, 147, 249, 0.48)",
    inkPrimary: DRACULA_PALETTE.foreground,
    inkSecondary: "#b4bedf",
    inkMuted: "#8b96bd",
    accent: DRACULA_PALETTE.purple,
    accentSoft: "rgba(189, 147, 249, 0.20)",
    accentBorder: "rgba(189, 147, 249, 0.48)",
    snapDot: DRACULA_PALETTE.cyan,
    ctaBg: DRACULA_PALETTE.purple,
    ctaBgHover: "#caa6ff",
    ctaInk: "#1e1f29",
    radioBg: DRACULA_PALETTE.currentLine,
    radioDot: "#1e1f29",
    toggleOff: DRACULA_PALETTE.currentLine,
    selBorder: DRACULA_PALETTE.purple,
    handleBg: DRACULA_PALETTE.foreground,
    handleBorder: DRACULA_PALETTE.purple,
    pinRing: "rgba(189, 147, 249, 0.85)",
    success: DRACULA_PALETTE.green,
    kbdBg: DRACULA_PALETTE.deep,
    kbdBorder: "rgba(98, 114, 164, 0.55)",
    kbdInk: DRACULA_PALETTE.pink,
    backdropFrom: "#432c7a",
    backdropTo: "#8d3b72",
  },
  "tokyo-night": {
    name: "tokyo-night",
    label: "Tokyo Night",
    surfaceWindow: TOKYO_NIGHT_PALETTE.background,
    surfaceSubtle: TOKYO_NIGHT_PALETTE.surfaceElevated,
    surfaceDock: "rgba(26, 27, 38, 0.96)",
    surfaceHover: TOKYO_NIGHT_PALETTE.currentLine,
    surfaceTitlebar: TOKYO_NIGHT_PALETTE.deep,
    surfaceTooltip: "rgba(22, 22, 30, 0.98)",
    borderHairline: "rgba(86, 95, 137, 0.42)",
    borderStrong: "rgba(122, 162, 247, 0.50)",
    inkPrimary: TOKYO_NIGHT_PALETTE.foreground,
    inkSecondary: "#9aa5ce",
    inkMuted: "#737aa2",
    accent: TOKYO_NIGHT_PALETTE.blue,
    accentSoft: "rgba(122, 162, 247, 0.20)",
    accentBorder: "rgba(122, 162, 247, 0.48)",
    snapDot: TOKYO_NIGHT_PALETTE.cyan,
    ctaBg: TOKYO_NIGHT_PALETTE.blue,
    ctaBgHover: "#92b5ff",
    ctaInk: "#15161e",
    radioBg: TOKYO_NIGHT_PALETTE.currentLine,
    radioDot: "#15161e",
    toggleOff: TOKYO_NIGHT_PALETTE.currentLine,
    selBorder: TOKYO_NIGHT_PALETTE.blue,
    handleBg: TOKYO_NIGHT_PALETTE.foreground,
    handleBorder: TOKYO_NIGHT_PALETTE.blue,
    pinRing: "rgba(122, 162, 247, 0.85)",
    success: TOKYO_NIGHT_PALETTE.green,
    kbdBg: TOKYO_NIGHT_PALETTE.deep,
    kbdBorder: "rgba(86, 95, 137, 0.55)",
    kbdInk: TOKYO_NIGHT_PALETTE.purple,
    backdropFrom: "#1f2b5c",
    backdropTo: "#4a337a",
  },
  catppuccin: {
    name: "catppuccin",
    label: "Catppuccin Mocha",
    surfaceWindow: CATPPUCCIN_MOCHA_PALETTE.background,
    surfaceSubtle: CATPPUCCIN_MOCHA_PALETTE.surfaceElevated,
    surfaceDock: "rgba(30, 30, 46, 0.96)",
    surfaceHover: CATPPUCCIN_MOCHA_PALETTE.currentLine,
    surfaceTitlebar: CATPPUCCIN_MOCHA_PALETTE.deep,
    surfaceTooltip: "rgba(24, 24, 37, 0.98)",
    borderHairline: "rgba(108, 112, 134, 0.40)",
    borderStrong: "rgba(203, 166, 247, 0.50)",
    inkPrimary: CATPPUCCIN_MOCHA_PALETTE.foreground,
    inkSecondary: "#bac2de",
    inkMuted: "#9399b2",
    accent: CATPPUCCIN_MOCHA_PALETTE.mauve,
    accentSoft: "rgba(203, 166, 247, 0.20)",
    accentBorder: "rgba(203, 166, 247, 0.48)",
    snapDot: CATPPUCCIN_MOCHA_PALETTE.sky,
    ctaBg: CATPPUCCIN_MOCHA_PALETTE.mauve,
    ctaBgHover: "#d8bdfc",
    ctaInk: "#181825",
    radioBg: CATPPUCCIN_MOCHA_PALETTE.currentLine,
    radioDot: "#181825",
    toggleOff: CATPPUCCIN_MOCHA_PALETTE.currentLine,
    selBorder: CATPPUCCIN_MOCHA_PALETTE.mauve,
    handleBg: CATPPUCCIN_MOCHA_PALETTE.foreground,
    handleBorder: CATPPUCCIN_MOCHA_PALETTE.mauve,
    pinRing: "rgba(203, 166, 247, 0.85)",
    success: CATPPUCCIN_MOCHA_PALETTE.green,
    kbdBg: CATPPUCCIN_MOCHA_PALETTE.deep,
    kbdBorder: "rgba(108, 112, 134, 0.52)",
    kbdInk: CATPPUCCIN_MOCHA_PALETTE.pink,
    backdropFrom: "#4b3869",
    backdropTo: "#7c4569",
  },
  nord: {
    name: "nord",
    label: "Nord",
    surfaceWindow: NORD_PALETTE.background,
    surfaceSubtle: NORD_PALETTE.surfaceElevated,
    surfaceDock: "rgba(46, 52, 64, 0.96)",
    surfaceHover: NORD_PALETTE.currentLine,
    surfaceTitlebar: NORD_PALETTE.deep,
    surfaceTooltip: "rgba(36, 41, 51, 0.98)",
    borderHairline: "rgba(123, 136, 161, 0.38)",
    borderStrong: "rgba(136, 192, 208, 0.52)",
    inkPrimary: NORD_PALETTE.foreground,
    inkSecondary: "#d8dee9",
    inkMuted: "#9aa7be",
    accent: NORD_PALETTE.frost,
    accentSoft: "rgba(136, 192, 208, 0.20)",
    accentBorder: "rgba(136, 192, 208, 0.48)",
    snapDot: NORD_PALETTE.frost,
    ctaBg: NORD_PALETTE.frost,
    ctaBgHover: "#9dd1e0",
    ctaInk: "#242933",
    radioBg: NORD_PALETTE.currentLine,
    radioDot: "#242933",
    toggleOff: NORD_PALETTE.currentLine,
    selBorder: NORD_PALETTE.frost,
    handleBg: NORD_PALETTE.foreground,
    handleBorder: NORD_PALETTE.frostBlue,
    pinRing: "rgba(136, 192, 208, 0.85)",
    success: NORD_PALETTE.green,
    kbdBg: NORD_PALETTE.deep,
    kbdBorder: "rgba(123, 136, 161, 0.50)",
    kbdInk: NORD_PALETTE.frost,
    backdropFrom: "#2e4057",
    backdropTo: "#4c6a82",
  },
  "one-dark": {
    name: "one-dark",
    label: "One Dark",
    surfaceWindow: ONE_DARK_PALETTE.background,
    surfaceSubtle: ONE_DARK_PALETTE.surfaceElevated,
    surfaceDock: "rgba(40, 44, 52, 0.96)",
    surfaceHover: ONE_DARK_PALETTE.currentLine,
    surfaceTitlebar: ONE_DARK_PALETTE.deep,
    surfaceTooltip: "rgba(33, 37, 43, 0.98)",
    borderHairline: "rgba(92, 99, 112, 0.44)",
    borderStrong: "rgba(97, 175, 239, 0.50)",
    inkPrimary: "#e6ebf5",
    inkSecondary: ONE_DARK_PALETTE.foreground,
    inkMuted: "#828997",
    accent: ONE_DARK_PALETTE.blue,
    accentSoft: "rgba(97, 175, 239, 0.20)",
    accentBorder: "rgba(97, 175, 239, 0.48)",
    snapDot: ONE_DARK_PALETTE.cyan,
    ctaBg: ONE_DARK_PALETTE.blue,
    ctaBgHover: "#7cc0f7",
    ctaInk: "#1d2026",
    radioBg: ONE_DARK_PALETTE.currentLine,
    radioDot: "#1d2026",
    toggleOff: ONE_DARK_PALETTE.currentLine,
    selBorder: ONE_DARK_PALETTE.blue,
    handleBg: "#ffffff",
    handleBorder: ONE_DARK_PALETTE.blue,
    pinRing: "rgba(97, 175, 239, 0.85)",
    success: ONE_DARK_PALETTE.green,
    kbdBg: ONE_DARK_PALETTE.deep,
    kbdBorder: "rgba(92, 99, 112, 0.55)",
    kbdInk: ONE_DARK_PALETTE.purple,
    backdropFrom: "#233247",
    backdropTo: "#4a2c59",
  },
};

export const THEME_REGISTRY = THEME_PALETTES;

/**
 * Orthogonal Light-Mode counterparts for the 5 developer themes so
 * ColorMode (system / light / dark) × ThemeStyle (classic / dracula / tokyo-night / catppuccin / nord / one-dark)
 * are 100% independent and never overwrite each other.
 */
export const DEVELOPER_LIGHT_PALETTES: Record<Exclude<ThemeStyle, "classic">, ThemePalette> = {
  dracula: {
    // Official Dracula Alucard (Light)
    name: "dracula",
    label: "Dracula",
    isLight: true,
    surfaceWindow: "#fffbeb",
    surfaceSubtle: "#f7f3e3",
    surfaceDock: "rgba(255, 251, 235, 0.96)",
    surfaceHover: "rgba(100, 74, 201, 0.10)",
    surfaceTitlebar: "#efe9d5",
    surfaceTooltip: "rgba(31, 31, 31, 0.96)",
    borderHairline: "rgba(108, 102, 75, 0.22)",
    borderStrong: "rgba(100, 74, 201, 0.42)",
    inkPrimary: "#1f1f1f",
    inkSecondary: "#544f3d",
    inkMuted: "#6c664b",
    accent: "#644ac9",
    accentSoft: "rgba(100, 74, 201, 0.14)",
    accentBorder: "rgba(100, 74, 201, 0.40)",
    snapDot: "#036a96",
    ctaBg: "#644ac9",
    ctaBgHover: "#5238b5",
    ctaInk: "#ffffff",
    radioBg: "#d8d1ba",
    radioDot: "#ffffff",
    toggleOff: "#cfc7ad",
    selBorder: "#644ac9",
    handleBg: "#ffffff",
    handleBorder: "#644ac9",
    pinRing: "rgba(100, 74, 201, 0.78)",
    success: "#14710a",
    kbdBg: "#ffffff",
    kbdBorder: "rgba(108, 102, 75, 0.28)",
    kbdInk: "#a3144d",
    backdropFrom: "#efe7ff",
    backdropTo: "#fde8f2",
  },
  "tokyo-night": {
    // Official Tokyo Night Day
    name: "tokyo-night",
    label: "Tokyo Night",
    isLight: true,
    surfaceWindow: "#e1e2e7",
    surfaceSubtle: "#edeef2",
    surfaceDock: "rgba(233, 234, 238, 0.96)",
    surfaceHover: "rgba(46, 125, 233, 0.10)",
    surfaceTitlebar: "#d5d6db",
    surfaceTooltip: "rgba(26, 27, 38, 0.96)",
    borderHairline: "rgba(97, 114, 176, 0.22)",
    borderStrong: "rgba(46, 125, 233, 0.40)",
    inkPrimary: "#3760bf",
    inkSecondary: "#6172b0",
    inkMuted: "#848cb5",
    accent: "#2e7de9",
    accentSoft: "rgba(46, 125, 233, 0.14)",
    accentBorder: "rgba(46, 125, 233, 0.40)",
    snapDot: "#007197",
    ctaBg: "#2e7de9",
    ctaBgHover: "#1f6bd6",
    ctaInk: "#ffffff",
    radioBg: "#c4c8da",
    radioDot: "#ffffff",
    toggleOff: "#c4c8da",
    selBorder: "#2e7de9",
    handleBg: "#ffffff",
    handleBorder: "#2e7de9",
    pinRing: "rgba(46, 125, 233, 0.78)",
    success: "#587539",
    kbdBg: "#ffffff",
    kbdBorder: "rgba(97, 114, 176, 0.28)",
    kbdInk: "#7847bd",
    backdropFrom: "#dbe7ff",
    backdropTo: "#e6dcff",
  },
  catppuccin: {
    // Official Catppuccin Latte
    name: "catppuccin",
    label: "Catppuccin",
    isLight: true,
    surfaceWindow: "#eff1f5",
    surfaceSubtle: "#ffffff",
    surfaceDock: "rgba(239, 241, 245, 0.96)",
    surfaceHover: "rgba(136, 57, 239, 0.10)",
    surfaceTitlebar: "#e6e9ef",
    surfaceTooltip: "rgba(30, 30, 46, 0.96)",
    borderHairline: "rgba(140, 143, 161, 0.24)",
    borderStrong: "rgba(136, 57, 239, 0.38)",
    inkPrimary: "#4c4f69",
    inkSecondary: "#5c5f77",
    inkMuted: "#7c7f93",
    accent: "#8839ef",
    accentSoft: "rgba(136, 57, 239, 0.13)",
    accentBorder: "rgba(136, 57, 239, 0.38)",
    snapDot: "#04a5e5",
    ctaBg: "#8839ef",
    ctaBgHover: "#752ad6",
    ctaInk: "#ffffff",
    radioBg: "#ccd0da",
    radioDot: "#ffffff",
    toggleOff: "#ccd0da",
    selBorder: "#8839ef",
    handleBg: "#ffffff",
    handleBorder: "#8839ef",
    pinRing: "rgba(136, 57, 239, 0.76)",
    success: "#40a02b",
    kbdBg: "#ffffff",
    kbdBorder: "rgba(140, 143, 161, 0.30)",
    kbdInk: "#ea76cb",
    backdropFrom: "#efe5ff",
    backdropTo: "#ffe4f4",
  },
  nord: {
    // Official Nord Snow Storm (Light)
    name: "nord",
    label: "Nord",
    isLight: true,
    surfaceWindow: "#eceff4",
    surfaceSubtle: "#f8fafc",
    surfaceDock: "rgba(236, 239, 244, 0.96)",
    surfaceHover: "rgba(94, 129, 172, 0.11)",
    surfaceTitlebar: "#e5e9f0",
    surfaceTooltip: "rgba(46, 52, 64, 0.96)",
    borderHairline: "rgba(76, 86, 106, 0.18)",
    borderStrong: "rgba(94, 129, 172, 0.42)",
    inkPrimary: "#2e3440",
    inkSecondary: "#4c566a",
    inkMuted: "#6c7a96",
    accent: "#5e81ac",
    accentSoft: "rgba(94, 129, 172, 0.15)",
    accentBorder: "rgba(94, 129, 172, 0.42)",
    snapDot: "#81a1c1",
    ctaBg: "#5e81ac",
    ctaBgHover: "#4d6f99",
    ctaInk: "#ffffff",
    radioBg: "#d8dee9",
    radioDot: "#ffffff",
    toggleOff: "#d8dee9",
    selBorder: "#5e81ac",
    handleBg: "#ffffff",
    handleBorder: "#5e81ac",
    pinRing: "rgba(94, 129, 172, 0.78)",
    success: "#6b8e55",
    kbdBg: "#ffffff",
    kbdBorder: "rgba(76, 86, 106, 0.24)",
    kbdInk: "#5e81ac",
    backdropFrom: "#dce7f2",
    backdropTo: "#e7eef6",
  },
  "one-dark": {
    // Official Atom One Light
    name: "one-dark",
    label: "One Dark",
    isLight: true,
    surfaceWindow: "#fafafa",
    surfaceSubtle: "#ffffff",
    surfaceDock: "rgba(250, 250, 250, 0.96)",
    surfaceHover: "rgba(64, 120, 242, 0.09)",
    surfaceTitlebar: "#f0f0f1",
    surfaceTooltip: "rgba(40, 44, 52, 0.96)",
    borderHairline: "rgba(56, 58, 66, 0.12)",
    borderStrong: "rgba(64, 120, 242, 0.36)",
    inkPrimary: "#383a42",
    inkSecondary: "#696c77",
    inkMuted: "#a0a1a7",
    accent: "#4078f2",
    accentSoft: "rgba(64, 120, 242, 0.12)",
    accentBorder: "rgba(64, 120, 242, 0.36)",
    snapDot: "#0184bc",
    ctaBg: "#4078f2",
    ctaBgHover: "#2f66de",
    ctaInk: "#ffffff",
    radioBg: "#d4d5d8",
    radioDot: "#ffffff",
    toggleOff: "#d4d5d8",
    selBorder: "#4078f2",
    handleBg: "#ffffff",
    handleBorder: "#4078f2",
    pinRing: "rgba(64, 120, 242, 0.75)",
    success: "#50a14f",
    kbdBg: "#ffffff",
    kbdBorder: "rgba(56, 58, 66, 0.18)",
    kbdInk: "#a626a4",
    backdropFrom: "#e5efff",
    backdropTo: "#f4e6ff",
  },
};

export interface ThemeStyleMeta {
  value: ThemeStyle;
  label: string;
  swatchDarkBg: string;
  swatchLightBg: string;
  swatchAccent: string;
}

export const COLOR_MODE_OPTIONS: { value: ColorMode }[] = [
  { value: "system" },
  { value: "light" },
  { value: "dark" },
];

export const THEME_STYLE_OPTIONS: ThemeStyleMeta[] = [
  {
    value: "classic",
    label: "Classic",
    swatchDarkBg: "#1e1e1e",
    swatchLightBg: "#f5f5f7",
    swatchAccent: "#0a84ff",
  },
  {
    value: "dracula",
    label: "Dracula",
    swatchDarkBg: DRACULA_PALETTE.background,
    swatchLightBg: "#fffbeb",
    swatchAccent: DRACULA_PALETTE.purple,
  },
  {
    value: "tokyo-night",
    label: "Tokyo Night",
    swatchDarkBg: TOKYO_NIGHT_PALETTE.background,
    swatchLightBg: "#e1e2e7",
    swatchAccent: TOKYO_NIGHT_PALETTE.blue,
  },
  {
    value: "catppuccin",
    label: "Catppuccin",
    swatchDarkBg: CATPPUCCIN_MOCHA_PALETTE.background,
    swatchLightBg: "#eff1f5",
    swatchAccent: CATPPUCCIN_MOCHA_PALETTE.mauve,
  },
  {
    value: "nord",
    label: "Nord",
    swatchDarkBg: NORD_PALETTE.background,
    swatchLightBg: "#eceff4",
    swatchAccent: NORD_PALETTE.frost,
  },
  {
    value: "one-dark",
    label: "One Dark",
    swatchDarkBg: ONE_DARK_PALETTE.background,
    swatchLightBg: "#fafafa",
    swatchAccent: ONE_DARK_PALETTE.blue,
  },
];

export function isValidColorMode(value: unknown): value is ColorMode {
  return value === "system" || value === "light" || value === "dark";
}

export function isValidThemeStyle(value: unknown): value is ThemeStyle {
  return typeof value === "string" && THEME_STYLE_OPTIONS.some((opt) => opt.value === value);
}

/** Migrates legacy single-field `appearance` into orthogonal `{ colorMode, themeStyle }`. */
export function migrateLegacyAppearance(raw: unknown): { colorMode: ColorMode; themeStyle: ThemeStyle } {
  if (raw === "light") return { colorMode: "light", themeStyle: "classic" };
  if (raw === "dark") return { colorMode: "dark", themeStyle: "classic" };
  if (raw === "system") return { colorMode: "system", themeStyle: "classic" };
  if (isValidThemeStyle(raw)) return { colorMode: "dark", themeStyle: raw };
  return { colorMode: "system", themeStyle: "classic" };
}

/** Resolves the final ThemePalette from orthogonal ColorMode × ThemeStyle × OS scheme × OS accent. */
export function resolveThemePalette(
  colorMode: ColorMode,
  themeStyle: ThemeStyle,
  systemScheme: "light" | "dark",
  systemAccent?: SystemAccentColors | null,
): ThemePalette {
  const effectiveScheme: "light" | "dark" =
    colorMode === "system" ? systemScheme : colorMode;
  if (themeStyle === "classic") {
    const base = effectiveScheme === "dark" ? THEME_PALETTES.dark : { ...THEME_PALETTES.light, isLight: true };
    return applySystemAccent(base, systemAccent);
  }
  if (effectiveScheme === "light") {
    return DEVELOPER_LIGHT_PALETTES[themeStyle] ?? DEVELOPER_LIGHT_PALETTES.dracula;
  }
  return THEME_PALETTES[themeStyle] ?? THEME_PALETTES.dracula;
}

export interface AppearanceOptionMeta {
  value: AppearanceMode;
  label: string;
  trayLabel: string;
  group: "base" | "developer";
  swatchBg?: string;
  swatchAccent?: string;
}

export const APPEARANCE_OPTIONS: AppearanceOptionMeta[] = [
  { value: "system", label: "系统", trayLabel: "System", group: "base" },
  { value: "light", label: "浅色", trayLabel: "Light", group: "base" },
  { value: "dark", label: "深色", trayLabel: "Dark", group: "base" },
  {
    value: "dracula",
    label: "Dracula",
    trayLabel: "Dracula",
    group: "developer",
    swatchBg: DRACULA_PALETTE.background,
    swatchAccent: DRACULA_PALETTE.purple,
  },
  {
    value: "tokyo-night",
    label: "Tokyo Night",
    trayLabel: "Tokyo Night",
    group: "developer",
    swatchBg: TOKYO_NIGHT_PALETTE.background,
    swatchAccent: TOKYO_NIGHT_PALETTE.blue,
  },
  {
    value: "catppuccin",
    label: "Catppuccin",
    trayLabel: "Catppuccin",
    group: "developer",
    swatchBg: CATPPUCCIN_MOCHA_PALETTE.background,
    swatchAccent: CATPPUCCIN_MOCHA_PALETTE.mauve,
  },
  {
    value: "nord",
    label: "Nord",
    trayLabel: "Nord",
    group: "developer",
    swatchBg: NORD_PALETTE.background,
    swatchAccent: NORD_PALETTE.frost,
  },
  {
    value: "one-dark",
    label: "One Dark",
    trayLabel: "One Dark",
    group: "developer",
    swatchBg: ONE_DARK_PALETTE.background,
    swatchAccent: ONE_DARK_PALETTE.blue,
  },
];

export function isValidAppearanceMode(value: unknown): value is AppearanceMode {
  return typeof value === "string" && APPEARANCE_OPTIONS.some((opt) => opt.value === value);
}

export interface SystemAccentColors {
  light: string;
  dark: string;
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

function adjustHexBrightness(r: number, g: number, b: number, factor: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const toHex = (v: number) => clamp(v).toString(16).padStart(2, "0");
  return `#${toHex(r * factor)}${toHex(g * factor)}${toHex(b * factor)}`;
}

/**
 * Applies the live OS accent color (e.g. macOS `NSColor.controlAccentColor`,
 * supporting Blue, Graphite, Purple, Pink, Red, Orange, Yellow, Green) to
 * the native `light` / `dark` palettes while preserving developer themes as-is.
 */
export function applySystemAccent(
  base: ThemePalette,
  systemAccent?: SystemAccentColors | null,
): ThemePalette {
  if (!systemAccent || (base.name !== "light" && base.name !== "dark")) {
    return base;
  }
  const hex = base.name === "dark" ? systemAccent.dark : systemAccent.light;
  const rgb = parseHexRgb(hex);
  if (!rgb) return base;
  const [r, g, b] = rgb;
  const isDark = base.name === "dark";
  // Perceived luminance determines legible CTA ink (e.g. dark ink on Yellow accent)
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  const ctaInk = luminance > 0.68 ? "#1d1d1f" : "#ffffff";
  const ctaBgHover = isDark
    ? adjustHexBrightness(Math.min(255, r + 26), Math.min(255, g + 26), Math.min(255, b + 26), 1)
    : adjustHexBrightness(r, g, b, 0.88);
  return {
    ...base,
    accent: hex,
    accentSoft: `rgba(${r}, ${g}, ${b}, ${isDark ? 0.2 : 0.12})`,
    accentBorder: `rgba(${r}, ${g}, ${b}, ${isDark ? 0.44 : 0.34})`,
    snapDot: hex,
    ctaBg: hex,
    ctaBgHover,
    ctaInk,
    selBorder: hex,
    handleBorder: hex,
    pinRing: `rgba(${r}, ${g}, ${b}, ${isDark ? 0.78 : 0.72})`,
  };
}

export function getThemePalette(theme: ResolvedTheme): ThemePalette {
  return THEME_REGISTRY[theme] ?? THEME_REGISTRY.dracula;
}

export function resolveAppearance(
  mode: AppearanceMode,
  systemScheme: "light" | "dark",
): ResolvedTheme {
  if (mode === "system") {
    return systemScheme === "dark" ? "dark" : "light";
  }
  return mode in THEME_REGISTRY ? mode : "dracula";
}

export function isApplePlatform(osOverride?: string): boolean {
  const os = (osOverride ?? platform.os ?? "macos").toLowerCase();
  return os === "macos" || os === "ios";
}

export function formatHotkeyLabel(shortcut: string, osOverride?: string): string {
  const os = (osOverride ?? platform.os ?? "macos").toLowerCase();
  const isMac = isApplePlatform(os);
  const parts = shortcut
    .split("+")
    .map((part) => {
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
      if (p === "space") return "Space";
      if (p === "up") return "↑";
      if (p === "down") return "↓";
      if (p === "left") return "←";
      if (p === "right") return "→";
      if (p === "enter") return isMac ? "↵" : "Enter";
      if (p === "tab") return isMac ? "⇥" : "Tab";
      if (p === "backspace") return isMac ? "⌫" : "Backspace";
      if (p === "delete") return isMac ? "⌦" : "Del";
      return p.toUpperCase();
    });
  return isMac ? parts.join(" ") : parts.join("+");
}
