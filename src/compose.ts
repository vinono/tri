import { OffscreenCanvas } from "nsh";
import { drawAnnotations } from "./annotate";
import type { Annotation, ExportStyle } from "./types";

function bytesToDataUrl(bytes: Uint8Array): string {
  let binary = "";
  const CHUNK = 8192;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  }
  return `data:image/png;base64,${btoa(binary)}`;
}

export interface ComposedResult {
  dataUrl: string;
  width: number;
  height: number;
}

/**
 * Composites vector / circle / highlighter / spotlight / emoji annotations plus
 * optional transparent-background rounded-corner clipping onto the cropped Retina PNG.
 * Mosaic regions are already pixelated by the native crop at physical resolution.
 */
export async function composeAnnotated(
  croppedDataUrl: string,
  width: number,
  height: number,
  pixelWidth: number,
  annotations: Annotation[],
  exportStyle?: ExportStyle,
): Promise<ComposedResult> {
  const nonMosaic = annotations.filter((a) => a.tool !== "mosaic");
  const radius = Math.max(0, Math.min(exportStyle?.cornerRadius ?? 0, width / 2, height / 2));

  if ((nonMosaic.length === 0 && radius === 0) || width <= 0 || height <= 0) {
    return { dataUrl: croppedDataUrl, width, height };
  }

  const scale = Math.max(1, pixelWidth / width);
  const canvas = new OffscreenCanvas(width, height);
  const cx = canvas.getContext("2d");

  if (radius > 0) {
    cx.save();
    cx.beginPath();
    cx.roundRect(0, 0, width, height, radius);
    cx.clip();
  }

  cx.drawImage(croppedDataUrl, 0, 0, width, height);
  if (nonMosaic.length > 0) {
    drawAnnotations(cx, nonMosaic, { width, height });
  }

  if (radius > 0) {
    cx.restore();
  }

  const blob = await canvas.convertToBlob({ type: "image/png", scale });
  const buf = await blob.arrayBuffer();
  return {
    dataUrl: bytesToDataUrl(new Uint8Array(buf)),
    width,
    height,
  };
}
