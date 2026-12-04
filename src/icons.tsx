import { Canvas, Text, View } from "nsh";
import { Tooltip } from "nsh/base";
import { FONT_MONO, type ThemePalette } from "./theme";

export type IconName =
  | "rect"
  | "circle"
  | "triangle"
  | "arrow"
  | "highlighter"
  | "spotlight"
  | "number"
  | "mosaic"
  | "text"
  | "emoji"
  | "rounded"
  | "backdrop"
  | "scroll"
  | "gif"
  | "ocr"
  | "qr"
  | "history"
  | "play"
  | "stop"
  | "trash"
  | "folder"
  | "undo"
  | "pin"
  | "reselect"
  | "save"
  | "copy"
  | "check"
  | "close"
  | "plus"
  | "opacity";

export interface AppIconProps {
  name: IconName;
  size?: number;
  color: string;
  strokeWidth?: number;
  /** Slightly strengthens stroke weight when active for tactile clarity. */
  active?: boolean;
}

/**
 * Unified 24x24 Pure Precision Hardware Linear vector icon system (Scheme D)
 * rendered natively via NSH Canvas:
 * - Uniform ~2.0px open linear stroke weight across every icon (zero heavy solid blobs)
 * - Clean 45-deg industrial chamfers, sharp rangefinder corners, and subtle calibration dots
 * - Tight optical grid (2.8..21.2) so icons read large, airy, and razor-sharp at 19px.
 */
export function AppIcon(props: AppIconProps) {
  const size = () => props.size ?? 19;
  const sw = () => props.strokeWidth ?? (props.active ? 2.15 : 1.95);

  return (
    <Canvas
      style={{
        width: size(),
        height: size(),
        pointerEvents: "none",
      }}
      draw={(cx) => {
        const s = size() / 24;
        const color = props.color;

        const poly = (pts: ReadonlyArray<readonly [number, number]>, close = true) => {
          if (pts.length === 0) return;
          cx.moveTo(pts[0][0], pts[0][1]);
          for (let i = 1; i < pts.length; i++) {
            cx.lineTo(pts[i][0], pts[i][1]);
          }
          if (close) cx.closePath();
        };

        cx.save();
        cx.scale(s, s);
        cx.strokeStyle = color;
        cx.fillStyle = color;
        cx.lineWidth = sw();
        cx.lineCap = "round";
        cx.lineJoin = "round";

        switch (props.name) {
          case "rect": {
            // 45-deg chamfered precision rectangle + subtle diagonal calibration dots
            cx.lineCap = "square";
            cx.lineJoin = "miter";
            cx.beginPath();
            poly([
              [6.0, 4.2],
              [18.0, 4.2],
              [20.8, 7.0],
              [20.8, 17.0],
              [18.0, 19.8],
              [6.0, 19.8],
              [3.2, 17.0],
              [3.2, 7.0],
            ]);
            cx.stroke();
            cx.beginPath();
            cx.arc(6.6, 7.6, 1.15, 0, Math.PI * 2);
            cx.arc(17.4, 16.4, 1.15, 0, Math.PI * 2);
            cx.fill();
            break;
          }

          case "circle": {
            // Precision open circle + 4 subtle compass ticks + center dot
            cx.beginPath();
            cx.arc(12, 12, 8.1, 0, Math.PI * 2);
            cx.stroke();
            cx.beginPath();
            cx.moveTo(12, 2.0);
            cx.lineTo(12, 4.1);
            cx.moveTo(12, 19.9);
            cx.lineTo(12, 22.0);
            cx.moveTo(2.0, 12);
            cx.lineTo(4.1, 12);
            cx.moveTo(19.9, 12);
            cx.lineTo(22.0, 12);
            cx.stroke();
            cx.beginPath();
            cx.arc(12, 12, 1.45, 0, Math.PI * 2);
            cx.fill();
            break;
          }

          case "triangle": {
            // Crisp open equilateral triangle + precision center anchor dot
            cx.beginPath();
            poly([
              [12, 3.6],
              [20.6, 19.4],
              [3.4, 19.4],
            ]);
            cx.stroke();
            cx.beginPath();
            cx.arc(12, 14.3, 1.45, 0, Math.PI * 2);
            cx.fill();
            break;
          }

          case "arrow": {
            // Origin calibration dot + crisp diagonal shaft + open 90-deg mechanical arrowhead
            cx.beginPath();
            cx.arc(5.2, 18.8, 1.9, 0, Math.PI * 2);
            cx.fill();
            cx.beginPath();
            cx.moveTo(6.8, 17.2);
            cx.lineTo(19.2, 4.8);
            cx.stroke();
            cx.lineCap = "square";
            cx.lineJoin = "miter";
            cx.beginPath();
            cx.moveTo(11.4, 4.4);
            cx.lineTo(19.6, 4.4);
            cx.lineTo(19.6, 12.6);
            cx.stroke();
            break;
          }

          case "highlighter": {
            // Pure linear chisel stylus + collar mark + segmented ruler baseline
            cx.beginPath();
            poly([
              [9.0, 14.0],
              [16.6, 3.6],
              [20.2, 6.4],
              [12.6, 16.8],
              [6.2, 18.0],
            ]);
            cx.moveTo(14.0, 7.2);
            cx.lineTo(17.4, 9.8);
            cx.stroke();
            cx.lineCap = "square";
            cx.beginPath();
            cx.moveTo(3.4, 20.6);
            cx.lineTo(13.8, 20.6);
            cx.moveTo(17.2, 20.6);
            cx.lineTo(20.6, 20.6);
            cx.stroke();
            break;
          }

          case "spotlight": {
            // Clean 90-deg rangefinder corners + open center aperture + 4 reticle ticks
            cx.lineCap = "square";
            cx.lineJoin = "miter";
            cx.beginPath();
            cx.moveTo(3.2, 7.8);
            cx.lineTo(3.2, 3.2);
            cx.lineTo(7.8, 3.2);
            cx.moveTo(16.2, 3.2);
            cx.lineTo(20.8, 3.2);
            cx.lineTo(20.8, 7.8);
            cx.moveTo(20.8, 16.2);
            cx.lineTo(20.8, 20.8);
            cx.lineTo(16.2, 20.8);
            cx.moveTo(7.8, 20.8);
            cx.lineTo(3.2, 20.8);
            cx.lineTo(3.2, 16.2);
            cx.stroke();

            cx.lineCap = "round";
            cx.beginPath();
            cx.arc(12, 12, 4.0, 0, Math.PI * 2);
            cx.stroke();
            cx.beginPath();
            cx.moveTo(12, 5.8);
            cx.lineTo(12, 7.4);
            cx.moveTo(12, 16.6);
            cx.lineTo(12, 18.2);
            cx.moveTo(5.8, 12);
            cx.lineTo(7.4, 12);
            cx.moveTo(16.6, 12);
            cx.lineTo(18.2, 12);
            cx.stroke();
            break;
          }

          case "number": {
            // Open octagonal hardware keycap + crisp geometric numeral 1
            cx.lineCap = "square";
            cx.lineJoin = "miter";
            cx.beginPath();
            poly([
              [7.8, 3.2],
              [16.2, 3.2],
              [20.8, 7.8],
              [20.8, 16.2],
              [16.2, 20.8],
              [7.8, 20.8],
              [3.2, 16.2],
              [3.2, 7.8],
            ]);
            cx.stroke();
            cx.lineCap = "round";
            cx.lineJoin = "round";
            cx.beginPath();
            cx.moveTo(10.0, 9.6);
            cx.lineTo(12.3, 7.6);
            cx.lineTo(12.3, 16.2);
            cx.moveTo(9.8, 16.2);
            cx.lineTo(14.8, 16.2);
            cx.stroke();
            break;
          }

          case "mosaic": {
            // Crisp open square frame + airy 5-cell checkerboard dots
            cx.lineCap = "square";
            cx.lineJoin = "miter";
            cx.strokeRect(3.4, 3.4, 17.2, 17.2);
            const cell = 3.1;
            cx.fillRect(6.2, 6.2, cell, cell);
            cx.fillRect(14.7, 6.2, cell, cell);
            cx.fillRect(10.45, 10.45, cell, cell);
            cx.fillRect(6.2, 14.7, cell, cell);
            cx.fillRect(14.7, 14.7, cell, cell);
            break;
          }

          case "text": {
            // Architectural drafting T with clean serif ticks
            cx.lineCap = "square";
            cx.lineJoin = "miter";
            cx.beginPath();
            cx.moveTo(4.4, 7.2);
            cx.lineTo(4.4, 4.4);
            cx.lineTo(19.6, 4.4);
            cx.lineTo(19.6, 7.2);
            cx.moveTo(12, 4.4);
            cx.lineTo(12, 19.6);
            cx.moveTo(8.2, 19.6);
            cx.lineTo(15.8, 19.6);
            cx.stroke();
            break;
          }

          case "emoji": {
            // Open octagonal emoticon with crisp square eyes & clean smile
            cx.lineCap = "square";
            cx.lineJoin = "miter";
            cx.beginPath();
            poly([
              [7.8, 3.2],
              [16.2, 3.2],
              [20.8, 7.8],
              [20.8, 16.2],
              [16.2, 20.8],
              [7.8, 20.8],
              [3.2, 16.2],
              [3.2, 7.8],
            ]);
            cx.stroke();
            cx.fillRect(7.8, 8.8, 2.2, 2.2);
            cx.fillRect(14.0, 8.8, 2.2, 2.2);
            cx.lineCap = "round";
            cx.lineJoin = "round";
            cx.beginPath();
            cx.moveTo(8.2, 14.6);
            cx.lineTo(10.2, 16.2);
            cx.lineTo(13.8, 16.2);
            cx.lineTo(15.8, 14.6);
            cx.stroke();
            break;
          }

          case "undo": {
            // Mechanical 45-deg chamfered undo path + terminal calibration dot
            cx.beginPath();
            cx.moveTo(8.8, 4.8);
            cx.lineTo(4.4, 9.2);
            cx.lineTo(8.8, 13.6);
            cx.moveTo(5.0, 9.2);
            cx.lineTo(16.0, 9.2);
            cx.lineTo(19.6, 12.8);
            cx.lineTo(19.6, 16.0);
            cx.lineTo(16.0, 19.6);
            cx.lineTo(10.2, 19.6);
            cx.stroke();
            cx.beginPath();
            cx.arc(6.4, 19.6, 1.35, 0, Math.PI * 2);
            cx.fill();
            break;
          }

          case "scroll": {
            // Open filmstrip scroll frame + 3 delicate left ruler ticks + clean down arrow
            cx.lineCap = "square";
            cx.lineJoin = "miter";
            cx.strokeRect(4.2, 3.0, 15.6, 18.0);
            cx.lineCap = "round";
            cx.beginPath();
            cx.moveTo(4.2, 7.5);
            cx.lineTo(6.4, 7.5);
            cx.moveTo(4.2, 12.0);
            cx.lineTo(6.4, 12.0);
            cx.moveTo(4.2, 16.5);
            cx.lineTo(6.4, 16.5);
            cx.moveTo(13.0, 7.0);
            cx.lineTo(13.0, 16.4);
            cx.moveTo(9.8, 13.4);
            cx.lineTo(13.0, 16.6);
            cx.lineTo(16.2, 13.4);
            cx.stroke();
            break;
          }

          case "gif": {
            // Open 45-deg chamfered camera frame + crisp ruby REC dot + subtle tally tick
            cx.lineCap = "square";
            cx.lineJoin = "miter";
            cx.beginPath();
            poly([
              [5.4, 4.8],
              [18.6, 4.8],
              [21.2, 7.4],
              [21.2, 16.6],
              [18.6, 19.2],
              [5.4, 19.2],
              [2.8, 16.6],
              [2.8, 7.4],
            ]);
            cx.stroke();
            cx.beginPath();
            cx.arc(17.8, 8.4, 1.05, 0, Math.PI * 2);
            cx.fill();
            cx.beginPath();
            cx.arc(12, 12, 3.2, 0, Math.PI * 2);
            cx.fillStyle = "#ff4d5a";
            cx.fill();
            break;
          }

          case "ocr": {
            // Crisp 90-deg scanner corners + full-width laser scan line + recognized text lines
            cx.lineCap = "square";
            cx.lineJoin = "miter";
            cx.beginPath();
            cx.moveTo(3.2, 7.6);
            cx.lineTo(3.2, 3.2);
            cx.lineTo(7.6, 3.2);
            cx.moveTo(16.4, 3.2);
            cx.lineTo(20.8, 3.2);
            cx.lineTo(20.8, 7.6);
            cx.moveTo(20.8, 16.4);
            cx.lineTo(20.8, 20.8);
            cx.lineTo(16.4, 20.8);
            cx.moveTo(7.6, 20.8);
            cx.lineTo(3.2, 20.8);
            cx.lineTo(3.2, 16.4);
            cx.moveTo(6.8, 8.0);
            cx.lineTo(17.2, 8.0);
            cx.moveTo(6.8, 16.0);
            cx.lineTo(13.8, 16.0);
            cx.stroke();
            cx.lineCap = "round";
            cx.beginPath();
            cx.moveTo(2.8, 12.0);
            cx.lineTo(21.2, 12.0);
            cx.stroke();
            break;
          }

          case "qr": {
            // 3 crisp open QR finder squares + tiny center dots + clean bottom-right data cluster
            cx.lineCap = "square";
            cx.lineJoin = "miter";
            cx.strokeRect(3.4, 3.4, 6.4, 6.4);
            cx.strokeRect(14.2, 3.4, 6.4, 6.4);
            cx.strokeRect(3.4, 14.2, 6.4, 6.4);
            cx.fillRect(5.7, 5.7, 1.8, 1.8);
            cx.fillRect(16.5, 5.7, 1.8, 1.8);
            cx.fillRect(5.7, 16.5, 1.8, 1.8);
            cx.fillRect(13.8, 13.8, 2.3, 2.3);
            cx.fillRect(18.3, 13.8, 2.3, 2.3);
            cx.fillRect(16.05, 16.05, 2.3, 2.3);
            cx.fillRect(13.8, 18.3, 2.3, 2.3);
            cx.fillRect(18.3, 18.3, 2.3, 2.3);
            break;
          }

          case "pin": {
            // Open architectural diagonal pushpin + sharp needle + pinhead dot
            cx.beginPath();
            poly([
              [14.2, 3.4],
              [20.6, 9.8],
              [18.2, 12.2],
              [15.6, 11.4],
              [12.0, 15.0],
              [12.8, 18.0],
              [11.2, 19.6],
              [4.4, 12.8],
              [6.0, 11.2],
              [9.0, 12.0],
              [12.6, 8.4],
              [11.8, 5.8],
            ]);
            cx.moveTo(7.8, 16.2);
            cx.lineTo(3.4, 20.6);
            cx.stroke();
            cx.beginPath();
            cx.arc(15.8, 8.2, 1.2, 0, Math.PI * 2);
            cx.fill();
            break;
          }

          case "save": {
            // Clean square docking tray + crisp downward arrow + top anchor dot
            cx.lineCap = "square";
            cx.lineJoin = "miter";
            cx.beginPath();
            cx.moveTo(3.8, 14.6);
            cx.lineTo(3.8, 20.2);
            cx.lineTo(20.2, 20.2);
            cx.lineTo(20.2, 14.6);
            cx.stroke();
            cx.lineCap = "round";
            cx.lineJoin = "round";
            cx.beginPath();
            cx.moveTo(12, 4.0);
            cx.lineTo(12, 15.0);
            cx.moveTo(7.8, 10.8);
            cx.lineTo(12, 15.2);
            cx.lineTo(16.2, 10.8);
            cx.stroke();
            break;
          }

          case "copy": {
            // Crisp open stepped dual sheets + subtle registration center dot
            cx.lineCap = "square";
            cx.lineJoin = "miter";
            cx.beginPath();
            cx.moveTo(15.2, 7.6);
            cx.lineTo(15.2, 3.6);
            cx.lineTo(3.6, 3.6);
            cx.lineTo(3.6, 15.2);
            cx.lineTo(7.6, 15.2);
            cx.stroke();
            cx.strokeRect(8.8, 8.8, 11.6, 11.6);
            cx.beginPath();
            cx.arc(14.6, 14.6, 1.3, 0, Math.PI * 2);
            cx.fill();
            break;
          }

          case "history": {
            // Clean open clock arc + sharp rewind arrowhead + square hands
            cx.beginPath();
            cx.arc(12.4, 12, 8.0, -Math.PI * 0.72, Math.PI * 0.88);
            cx.stroke();
            cx.beginPath();
            cx.moveTo(4.0, 5.8);
            cx.lineTo(4.8, 9.8);
            cx.lineTo(8.8, 9.0);
            cx.stroke();
            cx.lineCap = "square";
            cx.beginPath();
            cx.moveTo(12.4, 7.4);
            cx.lineTo(12.4, 12.2);
            cx.lineTo(15.8, 14.0);
            cx.stroke();
            break;
          }

          case "rounded": {
            // Clean open corner-radius frame with curved top-left + center anchor dot
            cx.beginPath();
            cx.moveTo(4.0, 19.6);
            cx.lineTo(4.0, 10.0);
            cx.quadraticCurveTo(4.0, 4.0, 10.0, 4.0);
            cx.lineTo(19.6, 4.0);
            cx.lineTo(19.6, 19.6);
            cx.closePath();
            cx.stroke();
            cx.beginPath();
            cx.arc(10.0, 10.0, 1.6, 0, Math.PI * 2);
            cx.fill();
            break;
          }

          case "opacity": {
            // Open octagonal bezel with crisp solid right half
            cx.lineCap = "square";
            cx.lineJoin = "miter";
            cx.beginPath();
            poly([
              [7.8, 3.4],
              [16.2, 3.4],
              [20.6, 7.8],
              [20.6, 16.2],
              [16.2, 20.6],
              [7.8, 20.6],
              [3.4, 16.2],
              [3.4, 7.8],
            ]);
            cx.stroke();
            cx.beginPath();
            poly([
              [12.0, 3.4],
              [16.2, 3.4],
              [20.6, 7.8],
              [20.6, 16.2],
              [16.2, 20.6],
              [12.0, 20.6],
            ]);
            cx.fill();
            break;
          }

          case "trash": {
            // Clean open architectural trash bin with crisp inner lines
            cx.lineCap = "square";
            cx.lineJoin = "miter";
            cx.beginPath();
            cx.moveTo(4.4, 6.4);
            cx.lineTo(19.6, 6.4);
            cx.moveTo(8.8, 6.4);
            cx.lineTo(9.4, 3.8);
            cx.lineTo(14.6, 3.8);
            cx.lineTo(15.2, 6.4);
            cx.moveTo(6.4, 6.4);
            cx.lineTo(7.4, 20.2);
            cx.lineTo(16.6, 20.2);
            cx.lineTo(17.6, 6.4);
            cx.moveTo(10.2, 10.4);
            cx.lineTo(10.4, 16.6);
            cx.moveTo(13.8, 10.4);
            cx.lineTo(13.6, 16.6);
            cx.stroke();
            break;
          }

          case "folder": {
            // Open sharp industrial folder
            cx.lineCap = "square";
            cx.lineJoin = "miter";
            cx.beginPath();
            poly([
              [3.2, 5.4],
              [9.4, 5.4],
              [11.4, 7.8],
              [20.8, 7.8],
              [20.8, 19.2],
              [3.2, 19.2],
            ]);
            cx.stroke();
            break;
          }

          case "close": {
            cx.lineCap = "square";
            cx.beginPath();
            cx.moveTo(6.0, 6.0);
            cx.lineTo(18.0, 18.0);
            cx.moveTo(18.0, 6.0);
            cx.lineTo(6.0, 18.0);
            cx.stroke();
            break;
          }

          case "check": {
            cx.lineCap = "square";
            cx.lineJoin = "miter";
            cx.beginPath();
            cx.moveTo(4.6, 12.6);
            cx.lineTo(9.6, 17.6);
            cx.lineTo(19.6, 6.6);
            cx.stroke();
            break;
          }

          case "play": {
            cx.beginPath();
            poly([
              [6.8, 4.6],
              [19.2, 12.0],
              [6.8, 19.4],
            ]);
            cx.stroke();
            break;
          }

          case "stop": {
            cx.lineCap = "square";
            cx.lineJoin = "miter";
            cx.strokeRect(6.2, 6.2, 11.6, 11.6);
            break;
          }

          case "plus": {
            cx.lineCap = "square";
            cx.beginPath();
            cx.moveTo(12, 5.0);
            cx.lineTo(12, 19.0);
            cx.moveTo(5.0, 12);
            cx.lineTo(19.0, 12);
            cx.stroke();
            break;
          }

          case "backdrop": {
            cx.lineCap = "square";
            cx.lineJoin = "miter";
            cx.strokeRect(3.2, 4.0, 17.6, 16.0);
            cx.strokeRect(7.0, 7.6, 10.0, 8.8);
            break;
          }

          case "reselect": {
            cx.lineCap = "square";
            cx.lineJoin = "miter";
            cx.beginPath();
            cx.moveTo(7.4, 3.2);
            cx.lineTo(7.4, 16.6);
            cx.lineTo(20.8, 16.6);
            cx.moveTo(3.2, 7.4);
            cx.lineTo(16.6, 7.4);
            cx.lineTo(16.6, 20.8);
            cx.stroke();
            break;
          }
        }
        cx.restore();
      }}
    />
  );
}

export interface HintTooltipProps {
  label: string;
  shortcut?: string;
  palette: () => ThemePalette;
}

/**
 * Theme-aware hover tooltip capsule for icon-only toolbar buttons.
 */
export function renderHintTooltip(props: HintTooltipProps) {
  const pal = () => props.palette();
  return (
    <Tooltip
      delay={250}
      offset={7}
      placement="top"
      style={{
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 7,
        backgroundColor: pal().surfaceDock,
        borderWidth: 1,
        borderColor: pal().borderStrong,
        boxShadow: "0 6px 18px rgba(0, 0, 0, 0.28)",
      }}
    >
      <Text
        style={{
          fontSize: 11.5,
          fontWeight: "500",
          color: pal().inkPrimary,
        }}
      >
        {props.label}
      </Text>
      <If when={Boolean(props.shortcut)}>
        <View
          style={{
            paddingHorizontal: 5,
            paddingVertical: 1,
            borderRadius: 4,
            backgroundColor: pal().kbdBg,
            borderWidth: 1,
            borderColor: pal().kbdBorder,
          }}
        >
          <Text
            style={{
              fontFamily: FONT_MONO,
              fontSize: 10,
              fontWeight: "600",
              color: pal().kbdInk,
              fontVariant: ["tabular-nums"],
            }}
          >
            {props.shortcut}
          </Text>
        </View>
      </If>
    </Tooltip>
  );
}
