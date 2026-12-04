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
  /** Lifts interior layer opacity when the tool button is active. */
  active?: boolean;
}

/**
 * Unified 24x24 D+B Precision Solid vector icon system rendered natively via NSH Canvas.
 * Combines 70% Precision Hardware industrial geometry (45-deg chamfers, crisp square joints,
 * reticle ticks, calibration dots) with 30% Solid Tactile volume (solid silhouettes,
 * even-odd negative cutouts, and layered translucent depth plates).
 */
export function AppIcon(props: AppIconProps) {
  const size = () => props.size ?? 19;
  const sw = () => props.strokeWidth ?? 2.25;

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
        const layerAlpha = props.active ? 0.34 : 0.24;

        const withAlpha = (alpha: number, fn: () => void) => {
          cx.save();
          cx.globalAlpha = alpha;
          fn();
          cx.restore();
        };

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
        cx.lineCap = "square";
        cx.lineJoin = "miter";

        switch (props.name) {
          case "rect": {
            // 45-deg chamfered frame + thickened solid rim (evenodd) + inner plate + diagonal anchors
            withAlpha(layerAlpha, () => {
              cx.beginPath();
              poly([
                [6.0, 4.0],
                [18.0, 4.0],
                [21.0, 7.0],
                [21.0, 17.0],
                [18.0, 20.0],
                [6.0, 20.0],
                [3.0, 17.0],
                [3.0, 7.0],
              ]);
              cx.fill();
            });
            cx.beginPath();
            poly([
              [6.0, 3.8],
              [18.0, 3.8],
              [21.2, 7.0],
              [21.2, 17.0],
              [18.0, 20.2],
              [6.0, 20.2],
              [2.8, 17.0],
              [2.8, 7.0],
            ]);
            poly([
              [7.0, 6.6],
              [5.6, 8.0],
              [5.6, 16.0],
              [7.0, 17.4],
              [17.0, 17.4],
              [18.4, 16.0],
              [18.4, 8.0],
              [17.0, 6.6],
            ]);
            cx.fill("evenodd");
            cx.fillRect(7.4, 8.2, 2.2, 2.2);
            cx.fillRect(14.4, 13.6, 2.2, 2.2);
            break;
          }

          case "circle": {
            // Solid thick ring + precision compass ticks + solid center target
            withAlpha(layerAlpha, () => {
              cx.beginPath();
              cx.arc(12, 12, 8.2, 0, Math.PI * 2);
              cx.fill();
            });
            cx.beginPath();
            cx.arc(12, 12, 8.6, 0, Math.PI * 2);
            cx.moveTo(12 + 5.8, 12);
            cx.arc(12, 12, 5.8, 0, Math.PI * 2);
            cx.fill("evenodd");

            cx.lineCap = "round";
            cx.beginPath();
            cx.moveTo(12, 1.6);
            cx.lineTo(12, 4.2);
            cx.moveTo(12, 19.8);
            cx.lineTo(12, 22.4);
            cx.moveTo(1.6, 12);
            cx.lineTo(4.2, 12);
            cx.moveTo(19.8, 12);
            cx.lineTo(22.4, 12);
            cx.stroke();

            cx.beginPath();
            cx.arc(12, 12, 2.0, 0, Math.PI * 2);
            cx.fill();
            break;
          }

          case "triangle": {
            // Sharp solid triangular rim (evenodd) + inner plate + precision target dot
            withAlpha(layerAlpha, () => {
              cx.beginPath();
              poly([
                [12, 3.4],
                [21.0, 19.8],
                [3.0, 19.8],
              ]);
              cx.fill();
            });
            cx.beginPath();
            poly([
              [12, 2.8],
              [21.6, 20.0],
              [2.4, 20.0],
            ]);
            poly([
              [12, 8.2],
              [7.1, 17.2],
              [16.9, 17.2],
            ]);
            cx.fill("evenodd");
            cx.beginPath();
            cx.arc(12, 14.3, 1.75, 0, Math.PI * 2);
            cx.fill();
            break;
          }

          case "arrow": {
            // Origin calibration dot + stout shaft + solid angular kite arrowhead
            cx.beginPath();
            cx.arc(5.2, 18.8, 2.4, 0, Math.PI * 2);
            cx.fill();

            cx.lineWidth = 2.6;
            cx.beginPath();
            cx.moveTo(6.8, 17.2);
            cx.lineTo(14.8, 9.2);
            cx.stroke();

            cx.beginPath();
            poly([
              [20.4, 3.6],
              [9.4, 5.2],
              [13.4, 9.2],
              [14.8, 10.6],
              [18.8, 14.6],
            ]);
            cx.fill();
            break;
          }

          case "highlighter": {
            // Solid chamfered marker body + translucent nib + segmented ruler stroke
            cx.beginPath();
            poly([
              [15.8, 2.8],
              [20.8, 6.6],
              [13.4, 16.4],
              [8.4, 12.6],
            ]);
            cx.fill();

            withAlpha(0.45, () => {
              cx.beginPath();
              poly([
                [8.4, 12.6],
                [13.4, 16.4],
                [9.6, 18.2],
                [5.0, 17.8],
              ]);
              cx.fill();
            });

            withAlpha(0.5, () => {
              cx.fillRect(2.8, 19.2, 12.6, 2.6);
            });
            cx.fillRect(17.2, 19.2, 4.0, 2.6);
            break;
          }

          case "spotlight": {
            // Frosted veil with circular cutout + crisp 90-deg viewfinder brackets + crosshair + focal orb
            withAlpha(props.active ? 0.38 : 0.3, () => {
              cx.beginPath();
              cx.rect(3.0, 3.0, 18.0, 18.0);
              cx.moveTo(12 + 4.8, 12);
              cx.arc(12, 12, 4.8, 0, Math.PI * 2);
              cx.fill("evenodd");
            });

            cx.beginPath();
            cx.moveTo(3.2, 8.2);
            cx.lineTo(3.2, 3.2);
            cx.lineTo(8.2, 3.2);
            cx.moveTo(15.8, 3.2);
            cx.lineTo(20.8, 3.2);
            cx.lineTo(20.8, 8.2);
            cx.moveTo(20.8, 15.8);
            cx.lineTo(20.8, 20.8);
            cx.lineTo(15.8, 20.8);
            cx.moveTo(8.2, 20.8);
            cx.lineTo(3.2, 20.8);
            cx.lineTo(3.2, 15.8);

            cx.moveTo(12, 5.4);
            cx.lineTo(12, 7.4);
            cx.moveTo(12, 16.6);
            cx.lineTo(12, 18.6);
            cx.moveTo(5.4, 12);
            cx.lineTo(7.4, 12);
            cx.moveTo(16.6, 12);
            cx.lineTo(18.6, 12);
            cx.stroke();

            cx.beginPath();
            cx.arc(12, 12, 4.0, 0, Math.PI * 2);
            cx.fill();
            break;
          }

          case "number": {
            // Octagonal hardware keycap with punched-out bold numeral "1"
            cx.beginPath();
            poly([
              [7.6, 2.8],
              [16.4, 2.8],
              [21.2, 7.6],
              [21.2, 16.4],
              [16.4, 21.2],
              [7.6, 21.2],
              [2.8, 16.4],
              [2.8, 7.6],
            ]);
            poly([
              [13.4, 6.8],
              [13.4, 15.0],
              [15.4, 15.0],
              [15.4, 17.2],
              [9.0, 17.2],
              [9.0, 15.0],
              [10.8, 15.0],
              [10.8, 10.0],
              [9.0, 11.1],
              [8.0, 9.3],
              [11.4, 6.8],
            ]);
            cx.fill("evenodd");
            break;
          }

          case "mosaic": {
            // High-contrast 3x3 industrial checkerboard (100% solid & 26% frosted tiles)
            const positions = [3.0, 9.3, 15.6];
            for (let r = 0; r < 3; r++) {
              for (let c = 0; c < 3; c++) {
                const isSolid = (r + c) % 2 === 0;
                if (isSolid) {
                  cx.fillRect(positions[c], positions[r], 5.4, 5.4);
                } else {
                  withAlpha(0.26, () => {
                    cx.fillRect(positions[c], positions[r], 5.4, 5.4);
                  });
                }
              }
            }
            break;
          }

          case "text": {
            // Chamfered hardware keyplate + stout architectural serif T
            withAlpha(props.active ? 0.3 : 0.2, () => {
              cx.beginPath();
              poly([
                [5.6, 2.8],
                [18.4, 2.8],
                [21.2, 5.6],
                [21.2, 18.4],
                [18.4, 21.2],
                [5.6, 21.2],
                [2.8, 18.4],
                [2.8, 5.6],
              ]);
              cx.fill();
            });
            cx.beginPath();
            poly([
              [6.0, 6.2],
              [18.0, 6.2],
              [18.0, 9.2],
              [15.6, 9.2],
              [15.6, 8.6],
              [13.4, 8.6],
              [13.4, 15.8],
              [15.2, 15.8],
              [15.2, 18.0],
              [8.8, 18.0],
              [8.8, 15.8],
              [10.6, 15.8],
              [10.6, 8.6],
              [8.4, 8.6],
              [8.4, 9.2],
              [6.0, 9.2],
            ]);
            cx.fill();
            break;
          }

          case "emoji": {
            // Octagonal hardware emoticon with knocked-out square eyes & angular grin
            cx.beginPath();
            poly([
              [7.6, 2.8],
              [16.4, 2.8],
              [21.2, 7.6],
              [21.2, 16.4],
              [16.4, 21.2],
              [7.6, 21.2],
              [2.8, 16.4],
              [2.8, 7.6],
            ]);
            cx.rect(7.4, 8.2, 2.8, 2.8);
            cx.rect(13.8, 8.2, 2.8, 2.8);
            poly([
              [7.2, 13.6],
              [9.8, 16.6],
              [14.2, 16.6],
              [16.8, 13.6],
              [15.2, 12.2],
              [13.2, 14.4],
              [10.8, 14.4],
              [8.8, 12.2],
            ]);
            cx.fill("evenodd");
            break;
          }

          case "undo": {
            // 45-deg chamfered mechanical return arrow + terminal registration block
            cx.beginPath();
            poly([
              [3.0, 9.4],
              [9.8, 3.6],
              [9.8, 7.8],
              [16.2, 7.8],
              [20.4, 12.0],
              [20.4, 16.4],
              [16.2, 20.6],
              [10.4, 20.6],
              [10.4, 17.6],
              [15.0, 17.6],
              [17.4, 15.2],
              [17.4, 13.2],
              [15.0, 10.8],
              [9.8, 10.8],
              [9.8, 15.2],
            ]);
            cx.fill();
            withAlpha(0.55, () => {
              cx.fillRect(4.6, 17.6, 3.2, 3.0);
            });
            break;
          }

          case "scroll": {
            // Frosted tall strip + crisp square frame + left filmstrip ruler ticks + solid down arrow
            withAlpha(0.22, () => {
              cx.fillRect(3.8, 2.6, 16.4, 18.8);
            });
            cx.beginPath();
            cx.rect(3.6, 2.4, 16.8, 19.2);
            cx.rect(6.2, 5.0, 11.6, 14.0);
            cx.fill("evenodd");

            cx.fillRect(5.8, 7.4, 2.6, 2.0);
            cx.fillRect(5.8, 11.0, 2.6, 2.0);
            cx.fillRect(5.8, 14.6, 2.6, 2.0);

            cx.beginPath();
            poly([
              [13.6, 6.6],
              [13.6, 12.6],
              [16.4, 12.6],
              [12.6, 17.2],
              [8.8, 12.6],
              [11.6, 12.6],
              [11.6, 6.6],
            ]);
            cx.fill();
            break;
          }

          case "gif": {
            // 45-deg chamfered solid camera body + circular lens cutout + tally cutout + ruby REC dot
            cx.beginPath();
            poly([
              [5.4, 4.4],
              [18.6, 4.4],
              [21.6, 7.4],
              [21.6, 16.6],
              [18.6, 19.6],
              [5.4, 19.6],
              [2.4, 16.6],
              [2.4, 7.4],
            ]);
            cx.moveTo(12 + 4.5, 12);
            cx.arc(12, 12, 4.5, 0, Math.PI * 2);
            cx.rect(17.4, 7.0, 2.0, 2.0);
            cx.fill("evenodd");

            cx.beginPath();
            cx.arc(12, 12, 3.1, 0, Math.PI * 2);
            cx.fillStyle = "#ff5564";
            cx.fill();
            break;
          }

          case "ocr": {
            // Frosted scan area + 90-deg brackets + full-width laser scan bar + bold text bars
            withAlpha(0.16, () => {
              cx.fillRect(3.2, 3.2, 17.6, 17.6);
            });
            cx.beginPath();
            cx.moveTo(3.2, 8.0);
            cx.lineTo(3.2, 3.2);
            cx.lineTo(8.0, 3.2);
            cx.moveTo(16.0, 3.2);
            cx.lineTo(20.8, 3.2);
            cx.lineTo(20.8, 8.0);
            cx.moveTo(20.8, 16.0);
            cx.lineTo(20.8, 20.8);
            cx.lineTo(16.0, 20.8);
            cx.moveTo(8.0, 20.8);
            cx.lineTo(3.2, 20.8);
            cx.lineTo(3.2, 16.0);
            cx.stroke();

            cx.fillRect(6.6, 7.0, 10.8, 2.3);
            cx.fillRect(2.4, 10.85, 19.2, 2.3);
            cx.fillRect(6.6, 14.7, 7.2, 2.3);
            break;
          }

          case "qr": {
            // 3 crisp right-angle knocked-out QR finder squares + 2-tone data modules
            const finders: ReadonlyArray<readonly [number, number]> = [
              [2.8, 2.8],
              [13.6, 2.8],
              [2.8, 13.6],
            ];
            for (const [fx, fy] of finders) {
              cx.beginPath();
              cx.rect(fx, fy, 7.6, 7.6);
              cx.rect(fx + 2.4, fy + 2.4, 2.8, 2.8);
              cx.fill("evenodd");
            }
            cx.fillRect(13.6, 13.6, 3.4, 3.4);
            cx.fillRect(17.8, 17.8, 3.4, 3.4);
            withAlpha(0.42, () => {
              cx.fillRect(17.8, 13.6, 3.4, 3.4);
              cx.fillRect(13.6, 17.8, 3.4, 3.4);
            });
            break;
          }

          case "pin": {
            // Sharp architectural pushpin silhouette with circular pinhead cutout + stout needle
            cx.beginPath();
            poly([
              [14.2, 2.6],
              [21.4, 9.8],
              [18.8, 12.4],
              [16.2, 11.4],
              [12.6, 15.0],
              [13.4, 18.2],
              [11.4, 20.2],
              [3.8, 12.6],
              [5.8, 10.6],
              [9.0, 11.4],
              [12.6, 7.8],
              [11.6, 5.2],
            ]);
            cx.moveTo(15.8 + 1.4, 8.4);
            cx.arc(15.8, 8.4, 1.4, 0, Math.PI * 2);
            cx.fill("evenodd");

            cx.lineWidth = 2.5;
            cx.beginPath();
            cx.moveTo(7.6, 16.4);
            cx.lineTo(3.0, 21.0);
            cx.stroke();
            break;
          }

          case "save": {
            // Square docking tray (46% base + outer U-bracket) + plump solid downward arrow
            withAlpha(0.46, () => {
              cx.beginPath();
              poly([
                [3.0, 13.8],
                [6.0, 13.8],
                [6.0, 17.8],
                [18.0, 17.8],
                [18.0, 13.8],
                [21.0, 13.8],
                [21.0, 20.8],
                [3.0, 20.8],
              ]);
              cx.fill();
            });
            cx.beginPath();
            cx.moveTo(3.6, 14.4);
            cx.lineTo(3.6, 20.4);
            cx.lineTo(20.4, 20.4);
            cx.lineTo(20.4, 14.4);
            cx.stroke();

            cx.beginPath();
            poly([
              [10.4, 3.0],
              [13.6, 3.0],
              [13.6, 10.2],
              [16.8, 10.2],
              [12.0, 15.6],
              [7.2, 10.2],
              [10.4, 10.2],
            ]);
            cx.fill();
            break;
          }

          case "copy": {
            // Frosted back sheet + solid chamfered front sheet with knocked-out registration square
            withAlpha(0.34, () => {
              cx.fillRect(3.0, 3.0, 12.4, 12.4);
            });
            cx.beginPath();
            poly([
              [8.6, 7.8],
              [18.6, 7.8],
              [21.0, 10.2],
              [21.0, 21.0],
              [8.6, 21.0],
            ]);
            cx.rect(13.4, 13.0, 2.8, 2.8);
            cx.fill("evenodd");
            break;
          }

          case "history": {
            // Soft clock face + open ring arc + solid rewind arrow + square hands + axle dot
            withAlpha(0.18, () => {
              cx.beginPath();
              cx.arc(12.4, 12, 8.0, 0, Math.PI * 2);
              cx.fill();
            });
            cx.lineCap = "round";
            cx.beginPath();
            cx.arc(12.4, 12, 8.4, -Math.PI * 0.72, Math.PI * 0.78);
            cx.stroke();

            cx.beginPath();
            poly([
              [2.6, 5.4],
              [5.0, 10.4],
              [10.0, 8.2],
            ]);
            cx.fill();

            cx.lineCap = "square";
            cx.beginPath();
            cx.moveTo(12.4, 7.4);
            cx.lineTo(12.4, 12.4);
            cx.lineTo(16.2, 14.4);
            cx.stroke();

            cx.beginPath();
            cx.arc(12.4, 12.4, 1.5, 0, Math.PI * 2);
            cx.fill();
            break;
          }

          case "rounded": {
            // Corner-radius precision icon with curved top-left quadrant + solid center anchor
            withAlpha(0.22, () => {
              cx.beginPath();
              cx.moveTo(4.0, 11.4);
              cx.lineTo(4.0, 9.2);
              cx.quadraticCurveTo(4.0, 4.0, 9.2, 4.0);
              cx.lineTo(20.0, 4.0);
              cx.lineTo(20.0, 20.0);
              cx.lineTo(4.0, 20.0);
              cx.closePath();
              cx.fill();
            });
            cx.beginPath();
            cx.moveTo(4.0, 13.0);
            cx.lineTo(4.0, 9.4);
            cx.quadraticCurveTo(4.0, 4.0, 9.4, 4.0);
            cx.lineTo(20.0, 4.0);
            cx.lineTo(20.0, 20.0);
            cx.lineTo(4.0, 20.0);
            cx.lineTo(4.0, 16.4);
            cx.stroke();

            cx.beginPath();
            cx.arc(10.0, 10.0, 2.2, 0, Math.PI * 2);
            cx.fill();
            break;
          }

          case "opacity": {
            // Octagonal bezel with 20% left / 100% solid right split
            withAlpha(0.2, () => {
              cx.beginPath();
              poly([
                [7.6, 3.0],
                [16.4, 3.0],
                [21.0, 7.6],
                [21.0, 16.4],
                [16.4, 21.0],
                [7.6, 21.0],
                [3.0, 16.4],
                [3.0, 7.6],
              ]);
              cx.fill();
            });
            cx.beginPath();
            poly([
              [7.6, 3.0],
              [16.4, 3.0],
              [21.0, 7.6],
              [21.0, 16.4],
              [16.4, 21.0],
              [7.6, 21.0],
              [3.0, 16.4],
              [3.0, 7.6],
            ]);
            cx.stroke();

            cx.beginPath();
            poly([
              [12.0, 3.0],
              [16.4, 3.0],
              [21.0, 7.6],
              [21.0, 16.4],
              [16.4, 21.0],
              [12.0, 21.0],
            ]);
            cx.fill();
            break;
          }

          case "trash": {
            // Solid bar lid + handle + tapered bin with vertical negative cutouts
            cx.fillRect(4.0, 6.2, 16.0, 2.2);
            cx.beginPath();
            poly([
              [8.6, 3.0],
              [15.4, 3.0],
              [16.4, 6.2],
              [7.6, 6.2],
            ]);
            cx.fill();

            withAlpha(0.88, () => {
              cx.beginPath();
              poly([
                [5.6, 8.4],
                [18.4, 8.4],
                [17.4, 21.0],
                [6.6, 21.0],
              ]);
              cx.rect(9.4, 11.0, 1.6, 7.0);
              cx.rect(13.0, 11.0, 1.6, 7.0);
              cx.fill("evenodd");
            });
            break;
          }

          case "folder": {
            // Sharp industrial folder with solid rim (evenodd) + inner bar
            withAlpha(0.28, () => {
              cx.beginPath();
              poly([
                [2.8, 5.2],
                [9.6, 5.2],
                [11.8, 7.8],
                [21.2, 7.8],
                [21.2, 19.4],
                [2.8, 19.4],
              ]);
              cx.fill();
            });
            cx.beginPath();
            poly([
              [2.8, 5.0],
              [9.6, 5.0],
              [11.8, 7.6],
              [21.2, 7.6],
              [21.2, 19.6],
              [2.8, 19.6],
            ]);
            cx.rect(5.2, 10.2, 13.6, 7.0);
            cx.fill("evenodd");
            cx.fillRect(6.8, 12.6, 5.2, 2.2);
            break;
          }

          case "close": {
            cx.lineWidth = Math.max(sw(), 2.6);
            cx.beginPath();
            cx.moveTo(5.6, 5.6);
            cx.lineTo(18.4, 18.4);
            cx.moveTo(18.4, 5.6);
            cx.lineTo(5.6, 18.4);
            cx.stroke();
            break;
          }

          case "check": {
            cx.lineWidth = Math.max(sw(), 2.8);
            cx.beginPath();
            cx.moveTo(4.2, 12.6);
            cx.lineTo(9.4, 17.8);
            cx.lineTo(20.0, 6.4);
            cx.stroke();
            break;
          }

          case "play": {
            cx.beginPath();
            poly([
              [6.4, 4.2],
              [19.6, 12.0],
              [6.4, 19.8],
            ]);
            cx.fill();
            break;
          }

          case "stop": {
            cx.beginPath();
            poly([
              [6.6, 4.8],
              [17.4, 4.8],
              [19.2, 6.6],
              [19.2, 17.4],
              [17.4, 19.2],
              [6.6, 19.2],
              [4.8, 17.4],
              [4.8, 6.6],
            ]);
            cx.fill();
            break;
          }

          case "plus": {
            cx.lineWidth = Math.max(sw(), 2.6);
            cx.beginPath();
            cx.moveTo(12, 4.6);
            cx.lineTo(12, 19.4);
            cx.moveTo(4.6, 12);
            cx.lineTo(19.4, 12);
            cx.stroke();
            break;
          }

          case "backdrop": {
            // Legacy icon kept for compatibility, rendered in D+B chamfered frame style
            cx.beginPath();
            cx.rect(3.0, 3.8, 18.0, 16.4);
            cx.rect(5.4, 6.2, 13.2, 11.6);
            cx.fill("evenodd");
            withAlpha(0.32, () => {
              cx.fillRect(7.4, 8.0, 9.2, 8.0);
            });
            break;
          }

          case "reselect": {
            // Legacy crop icon kept for compatibility, rendered in crisp D+B style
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
