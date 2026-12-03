import type { IconName } from "./icons";
import { ALL_TOOLBAR_KEYS, type ToolbarToggleKey } from "./types";

export interface ToolbarButtonMeta {
  key: ToolbarToggleKey;
  group: "annotate" | "capture" | "export";
  icon: IconName;
  label: string;
  shortcut: string;
}

export const TOOLBAR_BUTTON_META: ToolbarButtonMeta[] = [
  { key: "shape", group: "annotate", icon: "rect", label: "图形", shortcut: "R" },
  { key: "arrow", group: "annotate", icon: "arrow", label: "箭头", shortcut: "A" },
  { key: "highlighter", group: "annotate", icon: "highlighter", label: "荧光笔", shortcut: "H" },
  { key: "spotlight", group: "annotate", icon: "spotlight", label: "聚光灯", shortcut: "L" },
  { key: "number", group: "annotate", icon: "number", label: "序号", shortcut: "N" },
  { key: "mosaic", group: "annotate", icon: "mosaic", label: "马赛克", shortcut: "M" },
  { key: "text", group: "annotate", icon: "text", label: "文字", shortcut: "T" },
  { key: "emoji", group: "annotate", icon: "emoji", label: "表情", shortcut: "E" },
  { key: "scroll", group: "capture", icon: "scroll", label: "长截图", shortcut: "G" },
  { key: "gif", group: "capture", icon: "gif", label: "录 GIF", shortcut: "V" },
  { key: "ocr", group: "capture", icon: "ocr", label: "OCR", shortcut: "O" },
  { key: "qr", group: "capture", icon: "qr", label: "二维码", shortcut: "Q" },
  { key: "pin", group: "export", icon: "pin", label: "贴图", shortcut: "P" },
  { key: "save", group: "export", icon: "save", label: "保存", shortcut: "S" },
];

export function sanitizeToolbarItems(raw: unknown): ToolbarToggleKey[] {
  if (!Array.isArray(raw)) return [...ALL_TOOLBAR_KEYS];
  const validSet = new Set<string>(ALL_TOOLBAR_KEYS);
  const filtered = raw.filter((v): v is ToolbarToggleKey => typeof v === "string" && validSet.has(v));
  return Array.from(new Set(filtered));
}

/**
 * Computes exact rendered pixel width of the primary floating toolbar pill for
 * any enabled subset of buttons + mandatory Undo & Copy controls + active dividers.
 */
export function computeDockWidth(enabled: ToolbarToggleKey[]): number {
  const set = new Set<ToolbarToggleKey>(enabled);
  const annotateCount = TOOLBAR_BUTTON_META.filter((m) => m.group === "annotate" && set.has(m.key)).length;
  const captureCount = TOOLBAR_BUTTON_META.filter((m) => m.group === "capture" && set.has(m.key)).length;
  const exportCount = TOOLBAR_BUTTON_META.filter((m) => m.group === "export" && set.has(m.key)).length;

  // Mandatory buttons: Undo (28px) + Copy (32px + 2px margin)
  const buttonCount = annotateCount + captureCount + exportCount + 2;
  let dividerCount = 0;
  if (annotateCount > 0) dividerCount += 1; // divider between annotate & undo/capture
  if (captureCount > 0) dividerCount += 1; // divider between capture & export/copy

  const children = buttonCount + dividerCount;
  const buttonsW = (buttonCount - 1) * 28 + 34; // last CTA copy is 32 + 2 marginLeft
  const dividersW = dividerCount * 7; // 1px line + 6px horizontal margin
  const gapsW = Math.max(0, children - 1) * 2;
  return 12 + buttonsW + dividersW + gapsW;
}
