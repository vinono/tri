import { View } from "nsh";
import type { ThemePalette } from "./theme";

export const REGION_FRAME_PAD = 3;

export interface RegionFrameWindowProps {
  width: number;
  height: number;
  mode: "scroll" | "gif";
  recording?: () => boolean;
  palette: () => ThemePalette;
}

/**
 * Click-through transparent outer border frame positioned 3pt OUTSIDE the
 * capture/recording region so the border never leaks into stitched PNGs or GIFs.
 */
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
        width: props.width + REGION_FRAME_PAD * 2,
        height: props.height + REGION_FRAME_PAD * 2,
        borderWidth: 2.5,
        borderStyle: props.mode === "gif" && props.recording?.() ? "solid" : "dashed",
        borderColor: borderColor(),
        borderRadius: 4,
        backgroundColor: "transparent",
        pointerEvents: "none",
      }}
    />
  );
}
