import { OffscreenCanvas, type CanvasRenderingContext2D } from "nsh";
import { QUICK_EMOJIS } from "./emojis";
import { DEFAULT_ANNOTATION_COLORS } from "./theme";
import type {
  Annotation,
  AnnotationTool,
  CapturePreferences,
  MosaicTiles,
  NumberSequenceStyle,
  Rect,
} from "./types";

export const ANNOTATION_COLORS = [...DEFAULT_ANNOTATION_COLORS];
export const EMOJI_STICKERS = QUICK_EMOJIS;

export interface SliderSpec {
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  unit: string;
  label: string;
}

export const TOOL_SLIDER_SPEC: Record<AnnotationTool, SliderSpec> = {
  rect: { min: 1, max: 12, step: 0.5, defaultValue: 3, unit: "px", label: "边框宽度" },
  circle: { min: 1, max: 12, step: 0.5, defaultValue: 3, unit: "px", label: "边框宽度" },
  triangle: { min: 1, max: 12, step: 0.5, defaultValue: 3, unit: "px", label: "边框宽度" },
  arrow: { min: 1.5, max: 10, step: 0.5, defaultValue: 3.5, unit: "px", label: "箭头粗细" },
  highlighter: { min: 8, max: 40, step: 2, defaultValue: 18, unit: "px", label: "荧光笔宽" },
  spotlight: { min: 20, max: 85, step: 5, defaultValue: 58, unit: "%", label: "压暗浓度" },
  number: { min: 18, max: 38, step: 2, defaultValue: 24, unit: "px", label: "序号大小" },
  mosaic: { min: 8, max: 36, step: 2, defaultValue: 18, unit: "px", label: "打码粒度" },
  text: { min: 12, max: 40, step: 1, defaultValue: 18, unit: "px", label: "文字字号" },
  emoji: { min: 20, max: 64, step: 2, defaultValue: 34, unit: "px", label: "表情大小" },
};

export const NUMBER_STYLE_OPTIONS: { value: NumberSequenceStyle; title: string; shortLabel: string }[] = [
  { value: "numeric", title: "1 2 3", shortLabel: "123" },
  { value: "lower", title: "a b c", shortLabel: "abc" },
  { value: "upper", title: "A B C", shortLabel: "ABC" },
  { value: "roman", title: "Ⅰ Ⅱ Ⅲ", shortLabel: "ⅠⅡⅢ" },
];

export function defaultToolSizes(): Record<AnnotationTool, number> {
  const out = {} as Record<AnnotationTool, number>;
  for (const k of Object.keys(TOOL_SLIDER_SPEC) as AnnotationTool[]) out[k] = TOOL_SLIDER_SPEC[k].defaultValue;
  return out;
}

export function defaultCapturePrefs(): CapturePreferences {
  return {
    cornerRadius: 0,
    toolSizes: defaultToolSizes(),
    annotColor: DEFAULT_ANNOTATION_COLORS[0],
    shapeKind: "rect",
    spotlightShape: "rect",
    numberStyle: "numeric",
    selectedEmoji: QUICK_EMOJIS[0],
    recentEmojis: [...QUICK_EMOJIS],
    mosaicMode: "mosaic",
    mosaicRadius: 0,
  };
}

const ROMAN: [number, string][] = [
  [1000, "M"], [900, "CM"], [500, "D"], [400, "CD"], [100, "C"], [90, "XC"],
  [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"],
];

export function formatSequenceLabel(n: number, style: NumberSequenceStyle = "numeric"): string {
  const idx = Math.max(1, Math.floor(n));
  if (style === "lower" || style === "upper") {
    let val = idx, out = "";
    const base = style === "upper" ? 65 : 97;
    while (val > 0) { val -= 1; out = String.fromCharCode(base + (val % 26)) + out; val = Math.floor(val / 26); }
    return out;
  }
  if (style === "roman") {
    let rem = Math.min(3999, idx), out = "";
    for (const [v, sym] of ROMAN) while (rem >= v) { out += sym; rem -= v; }
    return out;
  }
  return String(idx);
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export const textSizeForWidth = (v: number) => clamp(Math.round(v), 12, 48);
export const mosaicBlockForWidth = (v: number) => clamp(Math.round(v), 8, 48);
export const highlighterWidthForWidth = (v: number) => clamp(v, 6, 48);
export const spotlightDimForWidth = (v: number) => clamp(v > 1 ? v / 100 : v, 0.18, 0.88);

let cachedMeasureCtx: CanvasRenderingContext2D | null | undefined;
export function measureAnnotationTextWidth(text: string, fontSize: number): number {
  if (!text) return 0;
  try {
    if (cachedMeasureCtx === undefined) cachedMeasureCtx = new OffscreenCanvas(1, 1).getContext("2d");
    if (cachedMeasureCtx) {
      cachedMeasureCtx.font = `600 ${fontSize}px sans-serif`;
      const w = cachedMeasureCtx.measureText(text).width;
      if (Number.isFinite(w) && w > 0) return w;
    }
  } catch { /* fallback below */ }
  let units = 0;
  for (const ch of text) units += (ch.codePointAt(0) ?? 0) > 0x2e7f ? 1 : 0.58;
  return units * fontSize;
}

const FALLBACK_SHADES = ["#282a36", "#383b4c", "#484c62", "#313442"];
export function buildFallbackMosaicTiles(width: number, height: number, block: number): MosaicTiles {
  const b = Math.max(8, block);
  const cols = Math.max(1, Math.ceil(width / b));
  const rows = Math.max(1, Math.ceil(height / b));
  const colors: string[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) colors.push(FALLBACK_SHADES[(r * 3 + c * 5) % 4]);
  return { cols, rows, block: b, colors };
}

const strokePts = (a: Annotation) =>
  a.points && a.points.length >= 2 ? a.points : [{ x: a.x1, y: a.y1 }, { x: a.x2, y: a.y2 }];

function traceShape(cx: CanvasRenderingContext2D, shape: "rect" | "circle" | "triangle", x: number, y: number, w: number, h: number) {
  if (shape === "circle") {
    const rx = w / 2, ry = h / 2;
    cx.moveTo(x + w, y + ry);
    cx.ellipse(x + rx, y + ry, rx, ry, 0, 0, Math.PI * 2);
  } else if (shape === "triangle") {
    cx.moveTo(x + w / 2, y);
    cx.lineTo(x + w, y + h);
    cx.lineTo(x, y + h);
    cx.closePath();
  } else {
    cx.rect(x, y, w, h);
  }
}

function drawArrow(cx: CanvasRenderingContext2D, x1: number, y1: number, x2: number, y2: number, color: string, lw: number) {
  const ang = Math.atan2(y2 - y1, x2 - x1);
  const hl = Math.max(10, lw * 3.8);
  cx.strokeStyle = cx.fillStyle = color;
  cx.lineWidth = lw;
  cx.lineCap = cx.lineJoin = "round";
  cx.beginPath();
  cx.moveTo(x1, y1);
  cx.lineTo(x2 - Math.cos(ang) * hl * 0.6, y2 - Math.sin(ang) * hl * 0.6);
  cx.stroke();
  cx.beginPath();
  cx.moveTo(x2, y2);
  cx.lineTo(x2 - Math.cos(ang - Math.PI / 7) * hl, y2 - Math.sin(ang - Math.PI / 7) * hl);
  cx.lineTo(x2 - Math.cos(ang + Math.PI / 7) * hl, y2 - Math.sin(ang + Math.PI / 7) * hl);
  cx.closePath();
  cx.fill();
}

function drawHighlighter(cx: CanvasRenderingContext2D, a: Annotation) {
  const pts = strokePts(a);
  cx.save();
  cx.globalAlpha = 0.36;
  cx.strokeStyle = a.color;
  cx.lineWidth = highlighterWidthForWidth(a.lineWidth);
  cx.lineCap = cx.lineJoin = "round";
  cx.beginPath();
  cx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) cx.lineTo(pts[i].x, pts[i].y);
  cx.stroke();
  cx.restore();
}

function drawSpotlights(cx: CanvasRenderingContext2D, spotlights: Annotation[], bounds?: { width: number; height: number }) {
  if (!spotlights.length || !bounds || bounds.width <= 0 || bounds.height <= 0) return;
  const cuts = spotlights
    .map((a) => {
      const x1 = clamp(Math.min(a.x1, a.x2), 0, bounds.width);
      const y1 = clamp(Math.min(a.y1, a.y2), 0, bounds.height);
      const x2 = clamp(Math.max(a.x1, a.x2), 0, bounds.width);
      const y2 = clamp(Math.max(a.y1, a.y2), 0, bounds.height);
      return { x: x1, y: y1, w: x2 - x1, h: y2 - y1, shape: a.spotlightShape ?? ("rect" as const), lw: a.lineWidth };
    })
    .filter((r) => r.w >= 2 && r.h >= 2);
  if (!cuts.length) return;

  const clipOut = (r: (typeof cuts)[number]) => {
    cx.beginPath();
    cx.rect(0, 0, bounds.width, bounds.height);
    traceShape(cx, r.shape, r.x, r.y, r.w, r.h);
    cx.clip("evenodd");
  };

  cx.save();
  for (const r of cuts) clipOut(r);
  cx.fillStyle = `rgba(9, 11, 16, ${spotlightDimForWidth(cuts[cuts.length - 1].lw)})`;
  cx.fillRect(0, 0, bounds.width, bounds.height);
  cx.restore();

  cx.save();
  cx.strokeStyle = "rgba(255, 255, 255, 0.56)";
  cx.lineWidth = 1.25;
  cx.lineJoin = "round";
  for (let i = 0; i < cuts.length; i++) {
    cx.save();
    for (let j = 0; j < cuts.length; j++) if (i !== j) clipOut(cuts[j]);
    cx.beginPath();
    traceShape(cx, cuts[i].shape, cuts[i].x, cuts[i].y, cuts[i].w, cuts[i].h);
    cx.stroke();
    cx.restore();
  }
  cx.restore();
}

function drawMosaicSolid(cx: CanvasRenderingContext2D, a: Annotation) {
  const x = Math.min(a.x1, a.x2), y = Math.min(a.y1, a.y2);
  const w = Math.abs(a.x2 - a.x1), h = Math.abs(a.y2 - a.y1);
  if (w < 1 || h < 1) return;

  const block = mosaicBlockForWidth(a.lineWidth);
  const rad = clamp(a.mosaicRadius ?? 0, 0, Math.min(w, h) / 2);
  const grid = a.tiles && a.tiles.cols > 0 && a.tiles.rows > 0 && a.tiles.colors.length > 0
    ? a.tiles
    : buildFallbackMosaicTiles(w, h, block);
  const b = grid.block;
  const fallback = grid.colors[0] ?? "#282a36";

  cx.save();
  cx.beginPath();
  if (rad > 0) cx.roundRect(x, y, w, h, rad);
  else cx.rect(x, y, w, h);
  cx.clip();

  cx.fillStyle = fallback;
  cx.fillRect(x, y, w, h);
  for (let r = 0; r < grid.rows; r++) {
    const ty = y + r * b;
    if (ty >= y + h) break;
    for (let c = 0; c < grid.cols; c++) {
      const tx = x + c * b;
      if (tx >= x + w) break;
      cx.fillStyle = grid.colors[r * grid.cols + c] ?? fallback;
      cx.fillRect(tx, ty, b + 0.8, b + 0.8);
    }
  }
  if ((a.mosaicMode ?? "mosaic") === "blur") {
    for (const [alpha, mul] of [[0.42, 0.92], [0.24, 1.38]] as const) {
      cx.globalAlpha = alpha;
      const radBlur = b * mul;
      for (let r = 0; r < grid.rows; r++) {
        const cy = y + (r + 0.5) * b;
        if (cy - radBlur > y + h) break;
        for (let c = 0; c < grid.cols; c++) {
          const cx0 = x + (c + 0.5) * b;
          if (cx0 - radBlur > x + w) break;
          cx.fillStyle = grid.colors[r * grid.cols + c] ?? fallback;
          cx.beginPath();
          cx.arc(cx0, cy, radBlur, 0, Math.PI * 2);
          cx.fill();
        }
      }
    }
    cx.globalAlpha = 1;
    cx.fillStyle = "rgba(255, 255, 255, 0.08)";
    cx.fillRect(x, y, w, h);
  }
  cx.restore();
}

export function getAnnotationBounds(a: Annotation): Rect {
  if (a.tool === "number" || a.tool === "emoji") {
    const r = a.tool === "number" ? Math.max(11, (a.lineWidth || 24) / 2) : Math.max(14, (a.lineWidth || 34) * 0.58);
    return { x: a.x1 - r, y: a.y1 - r, width: r * 2, height: r * 2 };
  }
  if (a.tool === "text") {
    const fs = textSizeForWidth(a.lineWidth);
    const w = Math.max(20, Math.ceil(measureAnnotationTextWidth(a.text ?? "", fs)));
    return { x: a.x1 - 2, y: a.y1 - 2, width: w + 4, height: fs + 6 };
  }
  if (a.tool === "highlighter") {
    const pts = strokePts(a);
    let minX = pts[0].x, maxX = minX, minY = pts[0].y, maxY = minY;
    for (const p of pts) {
      if (p.x < minX) minX = p.x; if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y; if (p.y > maxY) maxY = p.y;
    }
    const pad = highlighterWidthForWidth(a.lineWidth) / 2;
    return { x: minX - pad, y: minY - pad, width: Math.max(8, maxX - minX + pad * 2), height: Math.max(8, maxY - minY + pad * 2) };
  }
  return {
    x: Math.min(a.x1, a.x2),
    y: Math.min(a.y1, a.y2),
    width: Math.max(8, Math.abs(a.x2 - a.x1)),
    height: Math.max(8, Math.abs(a.y2 - a.y1)),
  };
}

function segDist(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1, dy = y2 - y1, lenSq = dx * dx + dy * dy;
  if (lenSq < 0.001) return Math.hypot(px - x1, py - y1);
  const t = clamp(((px - x1) * dx + (py - y1) * dy) / lenSq, 0, 1);
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

const inBox = (px: number, py: number, b: Rect, pad: number) =>
  px >= b.x - pad && px <= b.x + b.width + pad && py >= b.y - pad && py <= b.y + b.height + pad;

function triHit(px: number, py: number, b: Rect, tol: number, includeInterior: boolean): boolean {
  const tx = b.x + b.width / 2, ty = b.y, by = b.y + b.height, rx = b.x + b.width;
  if (Math.min(segDist(px, py, tx, ty, rx, by), segDist(px, py, rx, by, b.x, by), segDist(px, py, b.x, by, tx, ty)) <= tol) {
    return true;
  }
  if (!includeInterior) return false;
  const cross = (ax: number, ay: number, bx: number, by0: number, cx: number, cy: number) =>
    (cx - bx) * (ay - by0) - (ax - bx) * (cy - by0);
  const d1 = cross(px, py, tx, ty, rx, by), d2 = cross(px, py, rx, by, b.x, by), d3 = cross(px, py, b.x, by, tx, ty);
  return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
}

export function hitTestAnnotation(annotations: Annotation[], px: number, py: number): number | null {
  for (let i = annotations.length - 1; i >= 0; i--) {
    const a = annotations[i];
    const tol = Math.max(8, a.lineWidth + 4);
    const b = getAnnotationBounds(a);
    switch (a.tool) {
      case "number":
        if (Math.hypot(px - a.x1, py - a.y1) <= Math.max(12, (a.lineWidth || 24) / 2) + 4) return a.id;
        break;
      case "emoji":
        if (Math.hypot(px - a.x1, py - a.y1) <= Math.max(15, (a.lineWidth || 34) * 0.6)) return a.id;
        break;
      case "text":
      case "mosaic":
        if (inBox(px, py, b, 4)) return a.id;
        break;
      case "spotlight": {
        const shape = a.spotlightShape ?? "rect";
        if (shape === "circle") {
          const rx = Math.max(4, b.width / 2) + 4, ry = Math.max(4, b.height / 2) + 4;
          if (Math.hypot((px - (b.x + b.width / 2)) / rx, (py - (b.y + b.height / 2)) / ry) <= 1) return a.id;
        } else if (shape === "triangle") {
          if (triHit(px, py, b, 6, true)) return a.id;
        } else if (inBox(px, py, b, 4)) return a.id;
        break;
      }
      case "arrow":
        if (segDist(px, py, a.x1, a.y1, a.x2, a.y2) <= tol) return a.id;
        break;
      case "highlighter": {
        const pts = strokePts(a), hitR = highlighterWidthForWidth(a.lineWidth) / 2 + 4;
        for (let k = 0; k < pts.length - 1; k++) {
          if (segDist(px, py, pts[k].x, pts[k].y, pts[k + 1].x, pts[k + 1].y) <= hitR) return a.id;
        }
        break;
      }
      case "rect": {
        const inner = b.width > tol * 2 && b.height > tol * 2 && inBox(px, py, b, -tol);
        if (inBox(px, py, b, tol) && !inner) return a.id;
        break;
      }
      case "circle": {
        const rx = Math.max(4, b.width / 2), ry = Math.max(4, b.height / 2);
        const norm = Math.hypot((px - (b.x + b.width / 2)) / rx, (py - (b.y + b.height / 2)) / ry);
        if (Math.abs(norm - 1) <= Math.max(0.22, tol / Math.min(rx, ry)) || (Math.min(rx, ry) < 16 && norm <= 1.25)) {
          return a.id;
        }
        break;
      }
      case "triangle":
        if (triHit(px, py, b, tol, false)) return a.id;
        break;
    }
  }
  return null;
}

export function translateAnnotation(a: Annotation, dx: number, dy: number): Annotation {
  if (dx === 0 && dy === 0) return a;
  return {
    ...a,
    x1: a.x1 + dx, y1: a.y1 + dy, x2: a.x2 + dx, y2: a.y2 + dy,
    points: a.points?.map((p) => ({ x: p.x + dx, y: p.y + dy })),
  };
}

export function drawAnnotationSelection(cx: CanvasRenderingContext2D, a: Annotation, accentColor: string) {
  const b = getAnnotationBounds(a);
  const x = b.x - 5, y = b.y - 5, w = b.width + 10, h = b.height + 10;
  cx.save();
  cx.strokeStyle = accentColor;
  cx.lineWidth = 1.5;
  cx.setLineDash([4, 3]);
  cx.strokeRect(x, y, w, h);
  cx.setLineDash([]);
  cx.fillStyle = "#ffffff";
  for (const [kx, ky] of [[x, y], [x + w, y], [x, y + h], [x + w, y + h]]) {
    cx.beginPath();
    cx.rect(kx - 3, ky - 3, 6, 6);
    cx.fill();
    cx.stroke();
  }
  cx.restore();
}

export function drawAnnotations(cx: CanvasRenderingContext2D, annotations: Annotation[], bounds?: { width: number; height: number }) {
  for (const a of annotations) if (a.tool === "mosaic") { cx.save(); drawMosaicSolid(cx, a); cx.restore(); }
  for (const a of annotations) if (a.tool === "highlighter") { cx.save(); drawHighlighter(cx, a); cx.restore(); }
  const spotlights = annotations.filter((a) => a.tool === "spotlight");
  if (spotlights.length) drawSpotlights(cx, spotlights, bounds);

  for (const a of annotations) {
    if (a.tool === "mosaic" || a.tool === "highlighter" || a.tool === "spotlight") continue;
    cx.save();
    if (a.tool === "rect" || a.tool === "circle" || a.tool === "triangle") {
      const x = Math.min(a.x1, a.x2), y = Math.min(a.y1, a.y2);
      const w = Math.abs(a.x2 - a.x1), h = Math.abs(a.y2 - a.y1);
      if (w >= 2 && h >= 2) {
        cx.strokeStyle = a.color;
        cx.lineWidth = a.lineWidth;
        cx.lineJoin = "round";
        cx.beginPath();
        traceShape(cx, a.tool, x, y, w, h);
        cx.stroke();
      }
    } else if (a.tool === "arrow") {
      drawArrow(cx, a.x1, a.y1, a.x2, a.y2, a.color, a.lineWidth);
    } else if (a.tool === "number") {
      const d = clamp(a.lineWidth || 24, 18, 44);
      const label = formatSequenceLabel(a.n ?? 1, a.numberStyle ?? "numeric");
      cx.fillStyle = a.color;
      cx.beginPath();
      cx.arc(a.x1, a.y1, d / 2, 0, Math.PI * 2);
      cx.fill();
      cx.fillStyle = "#ffffff";
      cx.font = `700 ${Math.max(10, Math.round(d * (label.length >= 3 ? 0.4 : 0.54)))}px sans-serif`;
      cx.textAlign = "center";
      cx.textBaseline = "middle";
      cx.fillText(label, a.x1, a.y1 + 0.5);
    } else if (a.tool === "text" && a.text) {
      cx.font = `600 ${textSizeForWidth(a.lineWidth)}px sans-serif`;
      cx.textAlign = "left";
      cx.textBaseline = "top";
      cx.lineWidth = 3;
      cx.lineJoin = "round";
      cx.strokeStyle = "rgba(0,0,0,0.55)";
      cx.strokeText(a.text, a.x1, a.y1);
      cx.fillStyle = a.color;
      cx.fillText(a.text, a.x1, a.y1);
    } else if (a.tool === "emoji") {
      cx.font = `${clamp(Math.round(a.lineWidth || 34), 18, 72)}px "Apple Color Emoji", sans-serif`;
      cx.textAlign = "center";
      cx.textBaseline = "middle";
      cx.fillText(a.emoji || "👍", a.x1, a.y1 + 1);
    }
    cx.restore();
  }
}
