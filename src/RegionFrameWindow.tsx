import { View } from "nsh";
import type { ThemePalette } from "./theme";

export const REGION_FRAME_PAD = 3;

export interface RegionFrameBounds {
  x: number;
  y: number;
  width: number;
  height: number;
  touchesMenuBar: boolean;
  isFullscreen: boolean;
}

/**
 * Positions the click-through outer border 3pt outside inner capture regions so
 * it never leaks into recordings, while clamping cleanly to the display bounds
 * for edge-touching or fullscreen captures so the red frame never overflows off-screen.
 */
export function computeRegionFrameBounds(
  rx: number,
  ry: number,
  rw: number,
  rh: number,
  originX: number,
  originY: number,
  screenW: number,
  screenH: number,
): RegionFrameBounds {
  const maxRight = originX + Math.max(1, screenW);
  const maxBottom = originY + Math.max(1, screenH);
  const left = Math.max(originX, rx - REGION_FRAME_PAD);
  const top = Math.max(originY, ry - REGION_FRAME_PAD);
  const right = Math.min(maxRight, rx + rw + REGION_FRAME_PAD);
  const bottom = Math.min(maxBottom, ry + rh + REGION_FRAME_PAD);
  const x = Math.round(left);
  const y = Math.round(top);
  const width = Math.max(12, Math.round(right - left));
  const height = Math.max(12, Math.round(bottom - top));
  return {
    x,
    y,
    width,
    height,
    touchesMenuBar: y < originY + 40,
    isFullscreen: x === Math.round(originX) && y === Math.round(originY) && width >= Math.round(screenW) && height >= Math.round(screenH),
  };
}

export interface RegionFrameWindowProps {
  width: number;
  height: number;
  mode: "scroll" | "gif";
  recording?: () => boolean;
  isFullscreen?: boolean;
  palette: () => ThemePalette;
}

export function RegionFrameWindow(props: RegionFrameWindowProps) {
  const borderColor = () => {
    if (props.mode === "gif") {
      return props.recording?.() ? "#ff5555" : props.palette().accent;
    }
    return props.palette().accent;
  };

  return (
    <View
      style={{
        width: props.width,
        height: props.height,
        borderWidth: 2.5,
        borderStyle: props.mode === "gif" && props.recording?.() ? "solid" : "dashed",
        borderColor: borderColor(),
        borderRadius: props.isFullscreen ? 0 : 4,
        backgroundColor: "transparent",
        pointerEvents: "none",
      }}
    />
  );
}
