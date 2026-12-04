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

/** The default 5 annotation colors offered in the toolbar (customizable in Preferences). */
export const ANNOTATION_COLORS = [...DEFAULT_ANNOTATION_COLORS];

/** Curated high-frequency Emoji stickers for quick access in the sub-bar. */
export const EMOJI_STICKERS = QUICK_EMOJIS;

export interface SliderSpec {
  min: number;
  max: number;
  step: number;
  defaultValue: number;
  unit: string;
  label: string;
}

/** Unified continuous slider configuration for every annotation tool. */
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
  return {
    rect: TOOL_SLIDER_SPEC.rect.defaultValue,
    circle: TOOL_SLIDER_SPEC.circle.defaultValue,
    triangle: TOOL_SLIDER_SPEC.triangle.defaultValue,
    arrow: TOOL_SLIDER_SPEC.arrow.defaultValue,
    highlighter: TOOL_SLIDER_SPEC.highlighter.defaultValue,
    spotlight: TOOL_SLIDER_SPEC.spotlight.defaultValue,
    number: TOOL_SLIDER_SPEC.number.defaultValue,
    mosaic: TOOL_SLIDER_SPEC.mosaic.defaultValue,
    text: TOOL_SLIDER_SPEC.text.defaultValue,
    emoji: TOOL_SLIDER_SPEC.emoji.defaultValue,
  };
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

export function formatSequenceLabel(n: number, style: NumberSequenceStyle = "numeric"): string {
  const idx = Math.max(1, Math.floor(n));
  if (style === "lower" || style === "upper") {
    let val = idx;
    let out = "";
    const base = style === "upper" ? 65 : 97;
    while (val > 0) {
      val -= 1;
      out = String.fromCharCode(base + (val % 26)) + out;
      val = Math.floor(val / 26);
    }
    return out;
  }
  if (style === "roman") {
    const pairs: [number, string][] = [
      [1000, "M"],
      [900, "CM"],
      [500, "D"],
      [400, "CD"],
      [100, "C"],
      [90, "XC"],
      [50, "L"],
      [40, "XL"],
      [10, "X"],
      [9, "IX"],
      [5, "V"],
      [4, "IV"],
      [1, "I"],
    ];
    let rem = Math.min(3999, idx);
    let out = "";
    for (const [v, sym] of pairs) {
      while (rem >= v) {
        out += sym;
        rem -= v;
      }
    }
    return out;
  }
  return String(idx);
}

export function textSizeForWidth(value: number): number {
  return Math.max(12, Math.min(48, Math.round(value)));
}

export function mosaicBlockForWidth(value: number): number {
  return Math.max(8, Math.min(48, Math.round(value)));
}

export function highlighterWidthForWidth(value: number): number {
  return Math.max(6, Math.min(48, value));
}

export function spotlightDimForWidth(value: number): number {
  // Slider stores percentage (20..85); clamp smoothly to [0.18, 0.88]
  const pct = value > 1 ? value / 100 : value;
  return Math.max(0.18, Math.min(0.88, pct));
}

let cachedMeasureCtx: CanvasRenderingContext2D | null | undefined;

/**
 * Measures rendered single-line text width using Canvas 2D metrics so the
 * inline text annotation input hugs actual glyph bounds without trailing blanks.
 */
export function measureAnnotationTextWidth(text: string, fontSize: number): number {
  if (!text) return 0;
  try {
    if (cachedMeasureCtx === undefined) {
      const oc = new OffscreenCanvas(1, 1);
      cachedMeasureCtx = oc.getContext("2d");
    }
    if (cachedMeasureCtx) {
      cachedMeasureCtx.font = `600 ${fontSize}px sans-serif`;
      const w = cachedMeasureCtx.measureText(text).width;
      if (Number.isFinite(w) && w > 0) {
        return w;
      }
    }
  } catch {
    // Fallback below if OffscreenCanvas is unavailable in the current runtime
  }
  let units = 0;
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    units += cp > 0x2e7f ? 1.0 : 0.58;
  }
  return units * fontSize;
}

/** Fallback 100% opaque mosaic tile palette when no screenshot file is on disk (e.g. headless tests). */
const FALLBACK_MOSAIC_SHADES = ["#282a36", "#383b4c", "#484c62", "#313442"];

export function buildFallbackMosaicTiles(width: number, height: number, block: number): MosaicTiles {
  const b = Math.max(8, block);
  const cols = Math.max(1, Math.ceil(width / b));
  const rows = Math.max(1, Math.ceil(height / b));
  const colors: string[] = [];
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      colors.push(FALLBACK_MOSAIC_SHADES[(r * 3 + c * 5) % FALLBACK_MOSAIC_SHADES.length]);
    }
  }
  return { cols, rows, block: b, colors };
}

function drawArrow(
  cx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  color: string,
  lineWidth: number,
) {
  const angle = Math.atan2(y2 - y1, x2 - x1);
  const headLen = Math.max(10, lineWidth * 3.8);
  cx.strokeStyle = color;
  cx.fillStyle = color;
  cx.lineWidth = lineWidth;
  cx.lineCap = "round";
  cx.lineJoin = "round";
  const shaftEndX = x2 - Math.cos(angle) * headLen * 0.6;
  const shaftEndY = y2 - Math.sin(angle) * headLen * 0.6;
  cx.beginPath();
  cx.moveTo(x1, y1);
  cx.lineTo(shaftEndX, shaftEndY);
  cx.stroke();
  cx.beginPath();
  cx.moveTo(x2, y2);
  cx.lineTo(
    x2 - Math.cos(angle - Math.PI / 7) * headLen,
    y2 - Math.sin(angle - Math.PI / 7) * headLen,
  );
  cx.lineTo(
    x2 - Math.cos(angle + Math.PI / 7) * headLen,
    y2 - Math.sin(angle + Math.PI / 7) * headLen,
  );
  cx.closePath();
  cx.fill();
}

function drawHighlighter(cx: CanvasRenderingContext2D, a: Annotation) {
  const pts =
    a.points && a.points.length >= 2
      ? a.points
      : [
          { x: a.x1, y: a.y1 },
          { x: a.x2, y: a.y2 },
        ];
  cx.save();
  cx.globalAlpha = 0.36;
  cx.strokeStyle = a.color;
  cx.lineWidth = highlighterWidthForWidth(a.lineWidth);
  cx.lineCap = "round";
  cx.lineJoin = "round";
  cx.beginPath();
  cx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    cx.lineTo(pts[i].x, pts[i].y);
  }
  cx.stroke();
  cx.restore();
}

interface SpotlightCutout {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  w: number;
  h: number;
  shape: "triangle" | "rect" | "circle";
  lineWidth: number;
}

function traceSpotlightShape(cx: CanvasRenderingContext2D, r: SpotlightCutout) {
  if (r.shape === "circle") {
    const rx = r.w / 2;
    const ry = r.h / 2;
    const centerX = r.x1 + rx;
    const centerY = r.y1 + ry;
    cx.moveTo(centerX + rx, centerY);
    cx.ellipse(centerX, centerY, rx, ry, 0, 0, Math.PI * 2);
  } else if (r.shape === "triangle") {
    cx.moveTo(r.x1 + r.w / 2, r.y1);
    cx.lineTo(r.x2, r.y2);
    cx.lineTo(r.x1, r.y2);
    cx.closePath();
  } else {
    cx.rect(r.x1, r.y1, r.w, r.h);
  }
}

/**
 * Computes the exact dimmed complement of the UNION of all spotlight shapes
 * (rect / circle / triangle) using De Morgan's Law via iterative even-odd clips:
 *   B \ (S1 ∪ S2 ∪ ... ∪ Sn) = (B \ S1) ∩ (B \ S2) ∩ ... ∩ (B \ Sn)
 * Overlapping spotlight intersections ALWAYS stay 100% bright with smooth curves,
 * and outer highlight rims never cross inside bright intersection regions.
 */
function drawSpotlights(
  cx: CanvasRenderingContext2D,
  spotlights: Annotation[],
  bounds?: { width: number; height: number },
) {
  if (spotlights.length === 0 || !bounds || bounds.width <= 0 || bounds.height <= 0) return;

  const cutouts: SpotlightCutout[] = spotlights
    .map((a) => {
      const x1 = Math.max(0, Math.min(bounds.width, Math.min(a.x1, a.x2)));
      const y1 = Math.max(0, Math.min(bounds.height, Math.min(a.y1, a.y2)));
      const x2 = Math.max(0, Math.min(bounds.width, Math.max(a.x1, a.x2)));
      const y2 = Math.max(0, Math.min(bounds.height, Math.max(a.y1, a.y2)));
      return {
        x1,
        y1,
        x2,
        y2,
        w: x2 - x1,
        h: y2 - y1,
        shape: a.spotlightShape ?? "rect",
        lineWidth: a.lineWidth,
      };
    })
    .filter((r) => r.w >= 2 && r.h >= 2);
  if (cutouts.length === 0) return;

  const dimAlpha = spotlightDimForWidth(cutouts[cutouts.length - 1].lineWidth);

  // 1. Dim everything outside the union of all spotlight shapes
  cx.save();
  for (const r of cutouts) {
    cx.beginPath();
    cx.rect(0, 0, bounds.width, bounds.height);
    traceSpotlightShape(cx, r);
    cx.clip("evenodd");
  }
  cx.fillStyle = `rgba(9, 11, 16, ${dimAlpha})`;
  cx.fillRect(0, 0, bounds.width, bounds.height);
  cx.restore();

  // 2. Subtle white highlight rim strictly along the outer union boundary
  cx.save();
  cx.strokeStyle = "rgba(255, 255, 255, 0.56)";
  cx.lineWidth = 1.25;
  cx.lineJoin = "round";
  for (let i = 0; i < cutouts.length; i++) {
    cx.save();
    for (let j = 0; j < cutouts.length; j++) {
      if (i === j) continue;
      cx.beginPath();
      cx.rect(0, 0, bounds.width, bounds.height);
      traceSpotlightShape(cx, cutouts[j]);
      cx.clip("evenodd");
    }
    cx.beginPath();
    traceSpotlightShape(cx, cutouts[i]);
    cx.stroke();
    cx.restore();
  }
  cx.restore();
}

function drawNumber(cx: CanvasRenderingContext2D, a: Annotation) {
  const diameter = Math.max(18, Math.min(44, a.lineWidth || 24));
  const r = diameter / 2;
  const label = formatSequenceLabel(a.n ?? 1, a.numberStyle ?? "numeric");
  const fontSize = label.length >= 3 ? Math.round(diameter * 0.40) : Math.round(diameter * 0.54);
  cx.fillStyle = a.color;
  cx.beginPath();
  cx.arc(a.x1, a.y1, r, 0, Math.PI * 2);
  cx.fill();
  cx.fillStyle = "#ffffff";
  cx.font = `700 ${Math.max(10, fontSize)}px sans-serif`;
  cx.textAlign = "center";
  cx.textBaseline = "middle";
  cx.fillText(label, a.x1, a.y1 + 0.5);
}

function drawEmoji(cx: CanvasRenderingContext2D, a: Annotation) {
  const glyph = a.emoji || "👍";
  const size = Math.max(18, Math.min(72, Math.round(a.lineWidth || 34)));
  cx.font = `${size}px "Apple Color Emoji", sans-serif`;
  cx.textAlign = "center";
  cx.textBaseline = "middle";
  cx.fillText(glyph, a.x1, a.y1 + 1);
}

function drawText(cx: CanvasRenderingContext2D, a: Annotation) {
  if (!a.text) return;
  const size = textSizeForWidth(a.lineWidth);
  cx.font = `600 ${size}px sans-serif`;
  cx.textAlign = "left";
  cx.textBaseline = "top";
  cx.lineWidth = 3;
  cx.lineJoin = "round";
  cx.strokeStyle = "rgba(0,0,0,0.55)";
  cx.strokeText(a.text, a.x1, a.y1);
  cx.fillStyle = a.color;
  cx.fillText(a.text, a.x1, a.y1);
}

/**
 * Renders 100% opaque pixelated mosaic blocks OR soft Gaussian-like frosted blur
 * with optional rounded corners, matching the Retina-resolution native export.
 */
function drawMosaicSolid(cx: CanvasRenderingContext2D, a: Annotation) {
  const x = Math.min(a.x1, a.x2);
  const y = Math.min(a.y1, a.y2);
  const w = Math.abs(a.x2 - a.x1);
  const h = Math.abs(a.y2 - a.y1);
  if (w < 1 || h < 1) return;

  const block = mosaicBlockForWidth(a.lineWidth);
  const rad = Math.max(0, Math.min(a.mosaicRadius ?? 0, w / 2, h / 2));
  const mode = a.mosaicMode ?? "mosaic";
  const grid =
    a.tiles && a.tiles.cols > 0 && a.tiles.rows > 0 && a.tiles.colors.length > 0
      ? a.tiles
      : buildFallbackMosaicTiles(w, h, block);

  cx.save();
  cx.beginPath();
  if (rad > 0) {
    cx.roundRect(x, y, w, h, rad);
  } else {
    cx.rect(x, y, w, h);
  }
  cx.clip();

  cx.fillStyle = grid.colors[0] ?? "#282a36";
  cx.fillRect(x, y, w, h);

  const b = grid.block;
  if (mode === "blur") {
    // Soft diffused preview: base tiles + overlapping feathered half-step circles + frosted glaze
    for (let r = 0; r < grid.rows; r++) {
      const ty = y + r * b;
      if (ty >= y + h) break;
      for (let c = 0; c < grid.cols; c++) {
        const tx = x + c * b;
        if (tx >= x + w) break;
        cx.fillStyle = grid.colors[r * grid.cols + c] ?? grid.colors[0] ?? "#282a36";
        cx.fillRect(tx, ty, b + 0.8, b + 0.8);
      }
    }
    cx.globalAlpha = 0.42;
    for (let r = 0; r < grid.rows; r++) {
      const cy = y + (r + 0.5) * b;
      if (cy - b > y + h) break;
      for (let c = 0; c < grid.cols; c++) {
        const cx0 = x + (c + 0.5) * b;
        if (cx0 - b > x + w) break;
        cx.fillStyle = grid.colors[r * grid.cols + c] ?? grid.colors[0] ?? "#282a36";
        cx.beginPath();
        cx.arc(cx0, cy, b * 0.92, 0, Math.PI * 2);
        cx.fill();
      }
    }
    cx.globalAlpha = 0.24;
    for (let r = 0; r < grid.rows; r++) {
      const cy = y + (r + 0.5) * b;
      if (cy - b * 1.4 > y + h) break;
      for (let c = 0; c < grid.cols; c++) {
        const cx0 = x + (c + 0.5) * b;
        if (cx0 - b * 1.4 > x + w) break;
        cx.fillStyle = grid.colors[r * grid.cols + c] ?? grid.colors[0] ?? "#282a36";
        cx.beginPath();
        cx.arc(cx0, cy, b * 1.38, 0, Math.PI * 2);
        cx.fill();
      }
    }
    cx.globalAlpha = 1;
    cx.fillStyle = "rgba(255, 255, 255, 0.08)";
    cx.fillRect(x, y, w, h);
  } else {
    for (let r = 0; r < grid.rows; r++) {
      const ty = y + r * b;
      if (ty >= y + h) break;
      for (let c = 0; c < grid.cols; c++) {
        const tx = x + c * b;
        if (tx >= x + w) break;
        cx.fillStyle = grid.colors[r * grid.cols + c] ?? grid.colors[0] ?? "#282a36";
        cx.fillRect(tx, ty, b + 0.8, b + 0.8);
      }
    }
  }
  cx.restore();
}

/** Returns the selection-relative bounding box for any annotation (for hit-testing & selection highlight). */
export function getAnnotationBounds(a: Annotation): Rect {
  switch (a.tool) {
    case "number": {
      const r = Math.max(11, (a.lineWidth || 24) / 2);
      return { x: a.x1 - r, y: a.y1 - r, width: r * 2, height: r * 2 };
    }
    case "emoji": {
      const r = Math.max(14, (a.lineWidth || 34) * 0.58);
      return { x: a.x1 - r, y: a.y1 - r, width: r * 2, height: r * 2 };
    }
    case "text": {
      const fs = textSizeForWidth(a.lineWidth);
      const w = Math.max(20, Math.ceil(measureAnnotationTextWidth(a.text ?? "", fs)));
      return { x: a.x1 - 2, y: a.y1 - 2, width: w + 4, height: fs + 6 };
    }
    case "highlighter": {
      const pts =
        a.points && a.points.length >= 2
          ? a.points
          : [
              { x: a.x1, y: a.y1 },
              { x: a.x2, y: a.y2 },
            ];
      let minX = pts[0].x;
      let maxX = pts[0].x;
      let minY = pts[0].y;
      let maxY = pts[0].y;
      for (const p of pts) {
        if (p.x < minX) minX = p.x;
        if (p.x > maxX) maxX = p.x;
        if (p.y < minY) minY = p.y;
        if (p.y > maxY) maxY = p.y;
      }
      const pad = highlighterWidthForWidth(a.lineWidth) / 2;
      return {
        x: minX - pad,
        y: minY - pad,
        width: Math.max(8, maxX - minX + pad * 2),
        height: Math.max(8, maxY - minY + pad * 2),
      };
    }
    default: {
      const x = Math.min(a.x1, a.x2);
      const y = Math.min(a.y1, a.y2);
      const w = Math.max(8, Math.abs(a.x2 - a.x1));
      const h = Math.max(8, Math.abs(a.y2 - a.y1));
      return { x, y, width: w, height: h };
    }
  }
}

function pointToSegmentDist(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 0.001) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

/** Hit-tests annotations top-to-bottom in selection-relative coordinates. Returns matching annotation ID or null. */
export function hitTestAnnotation(annotations: Annotation[], px: number, py: number): number | null {
  for (let i = annotations.length - 1; i >= 0; i--) {
    const a = annotations[i];
    const tol = Math.max(8, a.lineWidth + 4);
    switch (a.tool) {
      case "number": {
        const r = Math.max(12, (a.lineWidth || 24) / 2) + 4;
        if (Math.hypot(px - a.x1, py - a.y1) <= r) return a.id;
        break;
      }
      case "emoji": {
        const r = Math.max(15, (a.lineWidth || 34) * 0.6);
        if (Math.hypot(px - a.x1, py - a.y1) <= r) return a.id;
        break;
      }
      case "text":
      case "mosaic": {
        const b = getAnnotationBounds(a);
        if (px >= b.x - 4 && px <= b.x + b.width + 4 && py >= b.y - 4 && py <= b.y + b.height + 4) {
          return a.id;
        }
        break;
      }
      case "spotlight": {
        const b = getAnnotationBounds(a);
        const shape = a.spotlightShape ?? "rect";
        if (shape === "circle") {
          const cx = b.x + b.width / 2;
          const cy = b.y + b.height / 2;
          const rx = Math.max(4, b.width / 2) + 4;
          const ry = Math.max(4, b.height / 2) + 4;
          if (Math.hypot((px - cx) / rx, (py - cy) / ry) <= 1) return a.id;
        } else if (shape === "triangle") {
          const tx = b.x + b.width / 2;
          const ty = b.y;
          const blx = b.x;
          const bly = b.y + b.height;
          const brx = b.x + b.width;
          const bry = b.y + b.height;
          const cross = (ax: number, ay: number, bx: number, by: number, cx: number, cy: number) =>
            (cx - bx) * (ay - by) - (ax - bx) * (cy - by);
          const d1 = cross(px, py, tx, ty, brx, bry);
          const d2 = cross(px, py, brx, bry, blx, bly);
          const d3 = cross(px, py, blx, bly, tx, ty);
          const hasNeg = d1 < 0 || d2 < 0 || d3 < 0;
          const hasPos = d1 > 0 || d2 > 0 || d3 > 0;
          const inside = !(hasNeg && hasPos);
          const nearEdge =
            Math.min(
              pointToSegmentDist(px, py, tx, ty, brx, bry),
              pointToSegmentDist(px, py, brx, bry, blx, bly),
              pointToSegmentDist(px, py, blx, bly, tx, ty),
            ) <= 6;
          if (inside || nearEdge) return a.id;
        } else if (
          px >= b.x - 4 &&
          px <= b.x + b.width + 4 &&
          py >= b.y - 4 &&
          py <= b.y + b.height + 4
        ) {
          return a.id;
        }
        break;
      }
      case "arrow": {
        if (pointToSegmentDist(px, py, a.x1, a.y1, a.x2, a.y2) <= tol) return a.id;
        break;
      }
      case "highlighter": {
        const pts =
          a.points && a.points.length >= 2
            ? a.points
            : [
                { x: a.x1, y: a.y1 },
                { x: a.x2, y: a.y2 },
              ];
        const hitR = highlighterWidthForWidth(a.lineWidth) / 2 + 4;
        for (let k = 0; k < pts.length - 1; k++) {
          if (pointToSegmentDist(px, py, pts[k].x, pts[k].y, pts[k + 1].x, pts[k + 1].y) <= hitR) {
            return a.id;
          }
        }
        break;
      }
      case "rect": {
        const b = getAnnotationBounds(a);
        const insideOuter =
          px >= b.x - tol && px <= b.x + b.width + tol && py >= b.y - tol && py <= b.y + b.height + tol;
        const insideInner =
          b.width > tol * 2 &&
          b.height > tol * 2 &&
          px > b.x + tol &&
          px < b.x + b.width - tol &&
          py > b.y + tol &&
          py < b.y + b.height - tol;
        if (insideOuter && !insideInner) return a.id;
        break;
      }
      case "circle": {
        const b = getAnnotationBounds(a);
        const cx = b.x + b.width / 2;
        const cy = b.y + b.height / 2;
        const rx = Math.max(4, b.width / 2);
        const ry = Math.max(4, b.height / 2);
        const norm = Math.hypot((px - cx) / rx, (py - cy) / ry);
        const edgeBand = Math.max(0.22, tol / Math.min(rx, ry));
        if (Math.abs(norm - 1) <= edgeBand || (Math.min(rx, ry) < 16 && norm <= 1.25)) {
          return a.id;
        }
        break;
      }
      case "triangle": {
        const b = getAnnotationBounds(a);
        const tx = b.x + b.width / 2;
        const ty = b.y;
        const blx = b.x;
        const bly = b.y + b.height;
        const brx = b.x + b.width;
        const bry = b.y + b.height;
        const d = Math.min(
          pointToSegmentDist(px, py, tx, ty, brx, bry),
          pointToSegmentDist(px, py, brx, bry, blx, bly),
          pointToSegmentDist(px, py, blx, bly, tx, ty),
        );
        if (d <= tol) return a.id;
        break;
      }
    }
  }
  return null;
}

export function translateAnnotation(a: Annotation, dx: number, dy: number): Annotation {
  if (dx === 0 && dy === 0) return a;
  return {
    ...a,
    x1: a.x1 + dx,
    y1: a.y1 + dy,
    x2: a.x2 + dx,
    y2: a.y2 + dy,
    points: a.points?.map((p) => ({ x: p.x + dx, y: p.y + dy })),
  };
}

/** Draws a subtle dashed highlight frame around the currently selected annotation (live editor only). */
export function drawAnnotationSelection(
  cx: CanvasRenderingContext2D,
  a: Annotation,
  accentColor: string,
) {
  const b = getAnnotationBounds(a);
  const pad = 5;
  const x = b.x - pad;
  const y = b.y - pad;
  const w = b.width + pad * 2;
  const h = b.height + pad * 2;

  cx.save();
  cx.strokeStyle = accentColor;
  cx.lineWidth = 1.5;
  cx.setLineDash([4, 3]);
  cx.strokeRect(x, y, w, h);
  cx.setLineDash([]);

  const corners = [
    [x, y],
    [x + w, y],
    [x, y + h],
    [x + w, y + h],
  ];
  cx.fillStyle = "#ffffff";
  cx.strokeStyle = accentColor;
  cx.lineWidth = 1.5;
  for (const [kx, ky] of corners) {
    cx.beginPath();
    cx.rect(kx - 3, ky - 3, 6, 6);
    cx.fill();
    cx.stroke();
  }
  cx.restore();
}

/**
 * Draws annotations with a Canvas 2D context. Shared by the live editing
 * `<Canvas>` layer and the export `OffscreenCanvas` compositor, so what you
 * see is what gets copied / saved / pinned. Coordinates relative to selection.
 *
 * Layering order: mosaic → highlighter → spotlight union mask → vector callouts & emoji.
 */
export function drawAnnotations(
  cx: CanvasRenderingContext2D,
  annotations: Annotation[],
  bounds?: { width: number; height: number },
) {
  // 1. Opaque pixelation blocks sit directly on the screenshot
  for (const a of annotations) {
    if (a.tool === "mosaic") {
      cx.save();
      drawMosaicSolid(cx, a);
      cx.restore();
    }
  }

  // 2. Translucent highlighter strokes tint the underlying content
  for (const a of annotations) {
    if (a.tool === "highlighter") {
      cx.save();
      drawHighlighter(cx, a);
      cx.restore();
    }
  }

  // 3. Spotlight union cutout dims everything outside the illuminated focus union
  const spotlights = annotations.filter((a) => a.tool === "spotlight");
  if (spotlights.length > 0) {
    drawSpotlights(cx, spotlights, bounds);
  }

  // 4. Crisp callouts & emoji stickers stay bright on top
  for (const a of annotations) {
    if (a.tool === "mosaic" || a.tool === "highlighter" || a.tool === "spotlight") continue;
    cx.save();
    switch (a.tool) {
      case "rect": {
        const x = Math.min(a.x1, a.x2);
        const y = Math.min(a.y1, a.y2);
        const w = Math.abs(a.x2 - a.x1);
        const h = Math.abs(a.y2 - a.y1);
        cx.strokeStyle = a.color;
        cx.lineWidth = a.lineWidth;
        cx.lineJoin = "round";
        cx.strokeRect(x, y, w, h);
        break;
      }
      case "circle": {
        const x = Math.min(a.x1, a.x2);
        const y = Math.min(a.y1, a.y2);
        const rx = Math.abs(a.x2 - a.x1) / 2;
        const ry = Math.abs(a.y2 - a.y1) / 2;
        if (rx >= 1 && ry >= 1) {
          cx.strokeStyle = a.color;
          cx.lineWidth = a.lineWidth;
          cx.beginPath();
          cx.ellipse(x + rx, y + ry, rx, ry, 0, 0, Math.PI * 2);
          cx.stroke();
        }
        break;
      }
      case "triangle": {
        const x = Math.min(a.x1, a.x2);
        const y = Math.min(a.y1, a.y2);
        const w = Math.abs(a.x2 - a.x1);
        const h = Math.abs(a.y2 - a.y1);
        if (w >= 2 && h >= 2) {
          cx.strokeStyle = a.color;
          cx.lineWidth = a.lineWidth;
          cx.lineJoin = "round";
          cx.beginPath();
          cx.moveTo(x + w / 2, y);
          cx.lineTo(x + w, y + h);
          cx.lineTo(x, y + h);
          cx.closePath();
          cx.stroke();
        }
        break;
      }
      case "arrow":
        drawArrow(cx, a.x1, a.y1, a.x2, a.y2, a.color, a.lineWidth);
        break;
      case "number":
        drawNumber(cx, a);
        break;
      case "text":
        drawText(cx, a);
        break;
      case "emoji":
        drawEmoji(cx, a);
        break;
    }
    cx.restore();
  }
}
