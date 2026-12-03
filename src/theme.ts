import { platform } from "nsh";
import type { AppearanceMode, ResolvedTheme } from "./types";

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
