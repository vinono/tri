import { Canvas, Path2D, Text, View } from "nsh";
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
  /** I2 Soft Duotone: lifts interior fill opacity from 18% to 30% when active. */
  active?: boolean;
}

const PIN_PATH = new Path2D(
  "M 12.2 3.4 L 16.6 7.8 L 15 9.4 L 13.4 8.9 L 10.6 11.7 L 11.2 14.4 L 9.6 16 L 6.9 13.3 L 3.8 16.4 M 6.9 13.3 L 4.2 10.6 L 5.8 9 L 8.5 9.6 L 11.3 6.8 L 10.8 5.2 Z",
);

const COPY_BACK_PATH = new Path2D(
  "M 12.4 7.2 L 12.4 5.2 Q 12.4 3.6 10.8 3.6 L 5.2 3.6 Q 3.6 3.6 3.6 5.2 L 3.6 11.8 Q 3.6 13.4 5.2 13.4 L 7.6 13.4",
);

const SAVE_TRAY_PATH = new Path2D(
  "M 3.8 13.0 L 3.8 14.8 Q 3.8 16.3 5.3 16.3 L 14.7 16.3 Q 16.2 16.3 16.2 14.8 L 16.2 13.0",
);

/**
 * Unified 20×20 I2 Soft Duotone vector icon component rendered natively via NSH Canvas.
 * Combines crisp 1.55px geometric outlines with subtle 18% (30% active) interior depth fill.
 */
export function AppIcon(props: AppIconProps) {
  const size = () => props.size ?? 14;
  const sw = () => props.strokeWidth ?? 1.55;

  return (
    <Canvas
      style={{
        width: size(),
        height: size(),
        pointerEvents: "none",
      }}
      draw={(cx) => {
        const s = size() / 20;
        const color = props.color;
        const duoAlpha = props.active ? 0.30 : 0.18;
        const fillSoft = () => {
          cx.save();
          cx.globalAlpha = duoAlpha;
          cx.fill();
          cx.restore();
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
            cx.beginPath();
            cx.roundRect(3.2, 4.4, 13.6, 11.2, 2.2);
            fillSoft();
            cx.stroke();
            break;
          }
          case "circle": {
            cx.beginPath();
            cx.arc(10, 10, 6.4, 0, Math.PI * 2);
            fillSoft();
            cx.stroke();
            break;
          }
          case "triangle": {
            cx.beginPath();
            cx.moveTo(10, 3.8);
            cx.lineTo(16.2, 15.2);
            cx.lineTo(3.8, 15.2);
            cx.closePath();
            fillSoft();
            cx.stroke();
            break;
          }
          case "emoji": {
            cx.beginPath();
            cx.arc(10, 10, 6.6, 0, Math.PI * 2);
            fillSoft();
            cx.stroke();
            cx.beginPath();
            cx.arc(7.6, 8.6, 1.0, 0, Math.PI * 2);
            cx.arc(12.4, 8.6, 1.0, 0, Math.PI * 2);
            cx.fill();
            cx.beginPath();
            cx.arc(10, 10.6, 3.1, 0.2 * Math.PI, 0.8 * Math.PI);
            cx.stroke();
            break;
          }
          case "qr": {
            // Top-left, top-right, bottom-left finder squares (soft duotone) + bottom-right dots
            cx.beginPath();
            cx.roundRect(3.2, 3.2, 5.2, 5.2, 1.0);
            cx.roundRect(11.6, 3.2, 5.2, 5.2, 1.0);
            cx.roundRect(3.2, 11.6, 5.2, 5.2, 1.0);
            fillSoft();
            cx.stroke();
            cx.fillRect(5.1, 5.1, 1.5, 1.5);
            cx.fillRect(13.5, 5.1, 1.5, 1.5);
            cx.fillRect(5.1, 13.5, 1.5, 1.5);
            cx.fillRect(11.4, 11.4, 2.0, 2.0);
            cx.fillRect(14.8, 11.4, 2.0, 2.0);
            cx.fillRect(11.4, 14.8, 2.0, 2.0);
            cx.fillRect(14.8, 14.8, 2.0, 2.0);
            break;
          }
          case "arrow": {
            cx.beginPath();
            cx.moveTo(4.8, 15.2);
            cx.lineTo(15.2, 4.8);
            cx.moveTo(8.4, 4.8);
            cx.lineTo(15.2, 4.8);
            cx.lineTo(15.2, 11.6);
            cx.stroke();
            break;
          }
          case "highlighter": {
            // Slanted chisel highlighter nib with I2 duotone fill + highlight bar below
            cx.beginPath();
            cx.moveTo(7.4, 13.4);
            cx.lineTo(14.2, 4.4);
            cx.lineTo(16.8, 6.4);
            cx.lineTo(10.0, 15.4);
            cx.closePath();
            fillSoft();
            cx.stroke();
            cx.beginPath();
            cx.moveTo(7.4, 13.4);
            cx.lineTo(5.6, 15.6);
            cx.lineTo(10.0, 15.4);
            cx.stroke();
            cx.save();
            cx.globalAlpha = 0.45;
            cx.fillRect(3.4, 15.8, 13.2, 2.0);
            cx.restore();
            break;
          }
          case "spotlight": {
            // Viewfinder brackets + glowing central focus circle with I2 duotone core
            cx.beginPath();
            cx.moveTo(3.6, 6.8);
            cx.lineTo(3.6, 4.6);
            cx.quadraticCurveTo(3.6, 3.6, 4.6, 3.6);
            cx.lineTo(6.8, 3.6);

            cx.moveTo(13.2, 3.6);
            cx.lineTo(15.4, 3.6);
            cx.quadraticCurveTo(16.4, 3.6, 16.4, 4.6);
            cx.lineTo(16.4, 6.8);

            cx.moveTo(16.4, 13.2);
            cx.lineTo(16.4, 15.4);
            cx.quadraticCurveTo(16.4, 16.4, 15.4, 16.4);
            cx.lineTo(13.2, 16.4);

            cx.moveTo(6.8, 16.4);
            cx.lineTo(4.6, 16.4);
            cx.quadraticCurveTo(3.6, 16.4, 3.6, 15.4);
            cx.lineTo(3.6, 13.2);
            cx.stroke();

            cx.beginPath();
            cx.arc(10, 10, 3.2, 0, Math.PI * 2);
            fillSoft();
            cx.stroke();
            break;
          }
          case "rounded": {
            // Rounded-corner frame with emphasized curved top-left corner
            cx.beginPath();
            cx.roundRect(3.6, 3.6, 12.8, 12.8, 4.8);
            cx.stroke();
            cx.beginPath();
            cx.arc(8.4, 8.4, 1.3, 0, Math.PI * 2);
            cx.fill();
            break;
          }
          case "backdrop": {
            // Framed card inside a beautify backdrop canvas
            cx.beginPath();
            cx.roundRect(2.8, 3.6, 14.4, 12.8, 2.4);
            cx.stroke();
            cx.save();
            cx.globalAlpha = 0.28;
            cx.beginPath();
            cx.roundRect(5.6, 6.2, 8.8, 7.6, 1.8);
            cx.fill();
            cx.restore();
            cx.beginPath();
            cx.roundRect(5.6, 6.2, 8.8, 7.6, 1.8);
            cx.stroke();
            break;
          }
          case "number": {
            cx.beginPath();
            cx.arc(10, 10, 6.8, 0, Math.PI * 2);
            fillSoft();
            cx.stroke();
            cx.beginPath();
            cx.moveTo(8.4, 8.2);
            cx.lineTo(10.3, 6.6);
            cx.lineTo(10.3, 13.4);
            cx.moveTo(8.3, 13.4);
            cx.lineTo(12.2, 13.4);
            cx.stroke();
            break;
          }
          case "mosaic": {
            cx.beginPath();
            cx.roundRect(3.4, 3.4, 13.2, 13.2, 2.0);
            fillSoft();
            cx.stroke();
            const cell = 3.2;
            const x0 = 5.2;
            const y0 = 5.2;
            cx.fillRect(x0, y0, cell, cell);
            cx.fillRect(x0 + cell * 2, y0, cell, cell);
            cx.fillRect(x0 + cell, y0 + cell, cell, cell);
            cx.fillRect(x0, y0 + cell * 2, cell, cell);
            cx.fillRect(x0 + cell * 2, y0 + cell * 2, cell, cell);
            break;
          }
          case "text": {
            cx.beginPath();
            cx.moveTo(4.5, 4.8);
            cx.lineTo(15.5, 4.8);
            cx.moveTo(4.5, 4.8);
            cx.lineTo(4.5, 7.1);
            cx.moveTo(15.5, 4.8);
            cx.lineTo(15.5, 7.1);
            cx.moveTo(10, 4.8);
            cx.lineTo(10, 15.4);
            cx.moveTo(7.4, 15.4);
            cx.lineTo(12.6, 15.4);
            cx.stroke();
            break;
          }
          case "undo": {
            cx.beginPath();
            cx.moveTo(4.2, 8.2);
            cx.lineTo(7.6, 4.8);
            cx.moveTo(4.2, 8.2);
            cx.lineTo(7.6, 11.6);
            cx.moveTo(4.4, 8.2);
            cx.lineTo(11.8, 8.2);
            cx.arc(11.8, 12.0, 3.8, -Math.PI / 2, Math.PI / 2);
            cx.lineTo(8.4, 15.8);
            cx.stroke();
            break;
          }
          case "pin": {
            cx.save();
            cx.globalAlpha = duoAlpha;
            cx.fill(PIN_PATH);
            cx.restore();
            cx.stroke(PIN_PATH);
            break;
          }
          case "reselect": {
            cx.beginPath();
            cx.moveTo(6.2, 2.8);
            cx.lineTo(6.2, 13.8);
            cx.lineTo(17.2, 13.8);
            cx.moveTo(2.8, 6.2);
            cx.lineTo(13.8, 6.2);
            cx.lineTo(13.8, 17.2);
            cx.stroke();
            break;
          }
          case "save": {
            cx.beginPath();
            cx.moveTo(10, 3.4);
            cx.lineTo(10, 12.4);
            cx.moveTo(6.5, 9.0);
            cx.lineTo(10, 12.5);
            cx.lineTo(13.5, 9.0);
            cx.stroke();
            cx.stroke(SAVE_TRAY_PATH);
            break;
          }
          case "copy": {
            cx.stroke(COPY_BACK_PATH);
            cx.beginPath();
            cx.roundRect(7.6, 7.2, 8.8, 9.2, 1.8);
            fillSoft();
            cx.stroke();
            break;
          }
          case "check": {
            cx.beginPath();
            cx.moveTo(4.2, 10.4);
            cx.lineTo(8.2, 14.4);
            cx.lineTo(16.0, 6.0);
            cx.stroke();
            break;
          }
          case "close": {
            cx.beginPath();
            cx.moveTo(5.5, 5.5);
            cx.lineTo(14.5, 14.5);
            cx.moveTo(14.5, 5.5);
            cx.lineTo(5.5, 14.5);
            cx.stroke();
            break;
          }
          case "plus": {
            cx.beginPath();
            cx.moveTo(10, 5.2);
            cx.lineTo(10, 14.8);
            cx.moveTo(5.2, 10);
            cx.lineTo(14.8, 10);
            cx.stroke();
            break;
          }
          case "opacity": {
            cx.beginPath();
            cx.arc(10, 10, 6.4, 0, Math.PI * 2);
            cx.stroke();
            cx.beginPath();
            cx.arc(10, 10, 6.4, -Math.PI / 2, Math.PI / 2);
            cx.closePath();
            cx.fill();
            break;
          }
          case "scroll": {
            // Vertical tall scroll capture frame with I2 soft fill + downward arrow
            cx.beginPath();
            cx.roundRect(4.2, 2.8, 11.6, 14.4, 2.2);
            fillSoft();
            cx.stroke();
            cx.beginPath();
            cx.moveTo(10, 6.4);
            cx.lineTo(10, 13.6);
            cx.moveTo(7.4, 11.2);
            cx.lineTo(10, 13.8);
            cx.lineTo(12.6, 11.2);
            cx.stroke();
            break;
          }
          case "gif": {
            // Unified V2 + I2 camera-frame recording icon: inherits toolbar ink + refined red rec dot
            cx.beginPath();
            cx.roundRect(3.2, 4.6, 13.6, 10.8, 2.8);
            fillSoft();
            cx.stroke();
            cx.beginPath();
            cx.arc(10, 10, 2.45, 0, Math.PI * 2);
            cx.fillStyle = "#ff5555";
            cx.fill();
            break;
          }
          case "ocr": {
            // Corner scan brackets + 3 recognized text lines
            cx.beginPath();
            cx.moveTo(3.4, 6.6);
            cx.lineTo(3.4, 4.4);
            cx.quadraticCurveTo(3.4, 3.4, 4.4, 3.4);
            cx.lineTo(6.6, 3.4);

            cx.moveTo(13.4, 3.4);
            cx.lineTo(15.6, 3.4);
            cx.quadraticCurveTo(16.6, 3.4, 16.6, 4.4);
            cx.lineTo(16.6, 6.6);

            cx.moveTo(16.6, 13.4);
            cx.lineTo(16.6, 15.6);
            cx.quadraticCurveTo(16.6, 16.6, 15.6, 16.6);
            cx.lineTo(13.4, 16.6);

            cx.moveTo(6.6, 16.6);
            cx.lineTo(4.4, 16.6);
            cx.quadraticCurveTo(3.4, 16.6, 3.4, 15.6);
            cx.lineTo(3.4, 13.4);

            cx.moveTo(6.6, 7.6);
            cx.lineTo(13.4, 7.6);
            cx.moveTo(6.6, 10.2);
            cx.lineTo(13.4, 10.2);
            cx.moveTo(6.6, 12.8);
            cx.lineTo(11.2, 12.8);
            cx.stroke();
            break;
          }
          case "history": {
            cx.beginPath();
            cx.arc(10.4, 10, 6.2, -Math.PI * 0.72, Math.PI * 1.15);
            cx.stroke();
            cx.beginPath();
            cx.moveTo(4.0, 5.2);
            cx.lineTo(4.6, 8.4);
            cx.lineTo(7.8, 7.8);
            cx.stroke();
            cx.beginPath();
            cx.moveTo(10.4, 6.8);
            cx.lineTo(10.4, 10.2);
            cx.lineTo(13.0, 11.6);
            cx.stroke();
            break;
          }
          case "play": {
            cx.beginPath();
            cx.moveTo(6.8, 5.2);
            cx.lineTo(15.2, 10.0);
            cx.lineTo(6.8, 14.8);
            cx.closePath();
            cx.fill();
            break;
          }
          case "stop": {
            cx.beginPath();
            cx.roundRect(5.6, 5.6, 8.8, 8.8, 1.8);
            cx.fill();
            break;
          }
          case "trash": {
            cx.beginPath();
            cx.moveTo(4.4, 6.0);
            cx.lineTo(15.6, 6.0);
            cx.moveTo(7.8, 6.0);
            cx.lineTo(8.4, 4.0);
            cx.lineTo(11.6, 4.0);
            cx.lineTo(12.2, 6.0);
            cx.moveTo(6.0, 6.0);
            cx.lineTo(6.8, 15.6);
            cx.quadraticCurveTo(6.9, 16.4, 7.8, 16.4);
            cx.lineTo(12.2, 16.4);
            cx.quadraticCurveTo(13.1, 16.4, 13.2, 15.6);
            cx.lineTo(14.0, 6.0);
            cx.stroke();
            break;
          }
          case "folder": {
            cx.beginPath();
            cx.moveTo(3.4, 6.4);
            cx.quadraticCurveTo(3.4, 5.2, 4.6, 5.2);
            cx.lineTo(8.2, 5.2);
            cx.lineTo(9.8, 7.0);
            cx.lineTo(15.4, 7.0);
            cx.quadraticCurveTo(16.6, 7.0, 16.6, 8.2);
            cx.lineTo(16.6, 14.4);
            cx.quadraticCurveTo(16.6, 15.6, 15.4, 15.6);
            cx.lineTo(4.6, 15.6);
            cx.quadraticCurveTo(3.4, 15.6, 3.4, 14.4);
            cx.closePath();
            fillSoft();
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
