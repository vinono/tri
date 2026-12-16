import { Canvas, Text, View } from "nsh";
import { Tooltip } from "nsh/base";
import { FONT_MONO, type ThemePalette } from "./theme";

export type IconName =
  | "rect" | "circle" | "triangle" | "arrow" | "highlighter" | "spotlight" | "number" | "mosaic"
  | "text" | "emoji" | "rounded" | "backdrop" | "scroll" | "gif" | "ocr" | "qr" | "history"
  | "play" | "stop" | "trash" | "folder" | "undo" | "pin" | "reselect" | "save" | "copy"
  | "check" | "close" | "plus" | "opacity" | "sliders" | "toolbar" | "info" | "search" | "ghost";

export interface AppIconProps {
  name: IconName;
  size?: number;
  color: string;
  strokeWidth?: number;
  active?: boolean;
}

type Pt = readonly [number, number];
interface IconDef {
  sq?: boolean; // square cap + miter join for primary strokes
  polys?: readonly Pt[][]; // closed stroked polygons
  fpolys?: readonly Pt[][]; // closed filled polygons
  lines?: readonly Pt[][]; // open stroked polylines
  rlines?: readonly Pt[][]; // open round-cap polylines (used after sq strokes)
  srects?: readonly (readonly [number, number, number, number])[];
  frects?: readonly (readonly [number, number, number, number])[];
  circles?: readonly (readonly [number, number, number])[]; // stroked circles
  dots?: readonly (readonly [number, number, number, string?])[]; // filled dots
  arc?: readonly [number, number, number, number, number];
  qpath?: boolean; // special rounded-corner icon
}

const OCT: Pt[] = [[7.8,3.2],[16.2,3.2],[20.8,7.8],[20.8,16.2],[16.2,20.8],[7.8,20.8],[3.2,16.2],[3.2,7.8]];
const OCT_SM: Pt[] = [[7.8,3.4],[16.2,3.4],[20.6,7.8],[20.6,16.2],[16.2,20.6],[7.8,20.6],[3.4,16.2],[3.4,7.8]];

/** Scheme D Pure Precision Hardware Linear icon geometry on a 24×24 grid. */
const ICON_DEFS: Record<IconName, IconDef> = {
  rect: {
    sq: true,
    polys: [[[6,4.2],[18,4.2],[20.8,7],[20.8,17],[18,19.8],[6,19.8],[3.2,17],[3.2,7]]],
    dots: [[6.6,7.6,1.15],[17.4,16.4,1.15]],
  },
  circle: {
    circles: [[12,12,8.1]],
    lines: [[[12,2],[12,4.1]],[[12,19.9],[12,22]],[[2,12],[4.1,12]],[[19.9,12],[22,12]]],
    dots: [[12,12,1.45]],
  },
  triangle: {
    polys: [[[12,3.6],[20.6,19.4],[3.4,19.4]]],
    dots: [[12,14.3,1.45]],
  },
  arrow: {
    sq: true,
    lines: [[[11.4,4.4],[19.6,4.4],[19.6,12.6]]],
    rlines: [[[6.8,17.2],[19.2,4.8]]],
    dots: [[5.2,18.8,1.9]],
  },
  highlighter: {
    sq: true,
    lines: [[[3.4,20.6],[13.8,20.6]],[[17.2,20.6],[20.6,20.6]]],
    rlines: [[[9,14],[16.6,3.6],[20.2,6.4],[12.6,16.8],[6.2,18],[9,14]],[[14,7.2],[17.4,9.8]]],
  },
  spotlight: {
    sq: true,
    lines: [
      [[3.2,7.8],[3.2,3.2],[7.8,3.2]], [[16.2,3.2],[20.8,3.2],[20.8,7.8]],
      [[20.8,16.2],[20.8,20.8],[16.2,20.8]], [[7.8,20.8],[3.2,20.8],[3.2,16.2]],
    ],
    circles: [[12,12,4]],
    rlines: [[[12,5.8],[12,7.4]],[[12,16.6],[12,18.2]],[[5.8,12],[7.4,12]],[[16.6,12],[18.2,12]]],
  },
  number: {
    sq: true, polys: [OCT],
    rlines: [[[10,9.6],[12.3,7.6],[12.3,16.2]],[[9.8,16.2],[14.8,16.2]]],
  },
  mosaic: {
    sq: true, srects: [[3.4,3.4,17.2,17.2]],
    frects: [[6.2,6.2,3.1,3.1],[14.7,6.2,3.1,3.1],[10.45,10.45,3.1,3.1],[6.2,14.7,3.1,3.1],[14.7,14.7,3.1,3.1]],
  },
  text: {
    sq: true,
    lines: [[[4.4,7.2],[4.4,4.4],[19.6,4.4],[19.6,7.2]],[[12,4.4],[12,19.6]],[[8.2,19.6],[15.8,19.6]]],
  },
  emoji: {
    sq: true, polys: [OCT],
    frects: [[7.8,8.8,2.2,2.2],[14,8.8,2.2,2.2]],
    rlines: [[[8.2,14.6],[10.2,16.2],[13.8,16.2],[15.8,14.6]]],
  },
  undo: {
    lines: [[[8.8,4.8],[4.4,9.2],[8.8,13.6]],[[5,9.2],[16,9.2],[19.6,12.8],[19.6,16],[16,19.6],[10.2,19.6]]],
    dots: [[6.4,19.6,1.35]],
  },
  scroll: {
    sq: true, srects: [[4.2,3,15.6,18]],
    rlines: [
      [[4.2,7.5],[6.4,7.5]],[[4.2,12],[6.4,12]],[[4.2,16.5],[6.4,16.5]],
      [[13,7],[13,16.4]],[[9.8,13.4],[13,16.6],[16.2,13.4]],
    ],
  },
  gif: {
    sq: true,
    polys: [[[5.4,4.8],[18.6,4.8],[21.2,7.4],[21.2,16.6],[18.6,19.2],[5.4,19.2],[2.8,16.6],[2.8,7.4]]],
    dots: [[17.8,8.4,1.05],[12,12,3.2,"#ff4d5a"]],
  },
  ocr: {
    sq: true,
    lines: [
      [[3.2,7.6],[3.2,3.2],[7.6,3.2]], [[16.4,3.2],[20.8,3.2],[20.8,7.6]],
      [[20.8,16.4],[20.8,20.8],[16.4,20.8]], [[7.6,20.8],[3.2,20.8],[3.2,16.4]],
      [[6.8,8],[17.2,8]], [[6.8,16],[13.8,16]],
    ],
    rlines: [[[2.8,12],[21.2,12]]],
  },
  qr: {
    sq: true,
    srects: [[3.4,3.4,6.4,6.4],[14.2,3.4,6.4,6.4],[3.4,14.2,6.4,6.4]],
    frects: [
      [5.7,5.7,1.8,1.8],[16.5,5.7,1.8,1.8],[5.7,16.5,1.8,1.8],
      [13.8,13.8,2.3,2.3],[18.3,13.8,2.3,2.3],[16.05,16.05,2.3,2.3],[13.8,18.3,2.3,2.3],[18.3,18.3,2.3,2.3],
    ],
  },
  pin: {
    polys: [[[14.2,3.4],[20.6,9.8],[18.2,12.2],[15.6,11.4],[12,15],[12.8,18],[11.2,19.6],[4.4,12.8],[6,11.2],[9,12],[12.6,8.4],[11.8,5.8]]],
    lines: [[[7.8,16.2],[3.4,20.6]]],
    dots: [[15.8,8.2,1.2]],
  },
  save: {
    sq: true,
    lines: [[[3.8,14.6],[3.8,20.2],[20.2,20.2],[20.2,14.6]]],
    rlines: [[[12,4],[12,15]],[[7.8,10.8],[12,15.2],[16.2,10.8]]],
  },
  copy: {
    sq: true,
    lines: [[[15.2,7.6],[15.2,3.6],[3.6,3.6],[3.6,15.2],[7.6,15.2]]],
    srects: [[8.8,8.8,11.6,11.6]],
    dots: [[14.6,14.6,1.3]],
  },
  history: {
    arc: [12.4,12,8,-Math.PI * 0.72,Math.PI * 0.88],
    lines: [[[4,5.8],[4.8,9.8],[8.8,9]],[[12.4,7.4],[12.4,12.2],[15.8,14]]],
  },
  rounded: { qpath: true, dots: [[10,10,1.6]] },
  opacity: { sq: true, polys: [OCT_SM], fpolys: [[[12,3.4],[16.2,3.4],[20.6,7.8],[20.6,16.2],[16.2,20.6],[12,20.6]]] },
  trash: {
    sq: true,
    lines: [
      [[4.4,6.4],[19.6,6.4]], [[8.8,6.4],[9.4,3.8],[14.6,3.8],[15.2,6.4]],
      [[6.4,6.4],[7.4,20.2],[16.6,20.2],[17.6,6.4]], [[10.2,10.4],[10.4,16.6]], [[13.8,10.4],[13.6,16.6]],
    ],
  },
  folder: { sq: true, polys: [[[3.2,5.4],[9.4,5.4],[11.4,7.8],[20.8,7.8],[20.8,19.2],[3.2,19.2]]] },
  close: { sq: true, lines: [[[6,6],[18,18]],[[18,6],[6,18]]] },
  check: { sq: true, lines: [[[4.6,12.6],[9.6,17.6],[19.6,6.6]]] },
  play: { polys: [[[6.8,4.6],[19.2,12],[6.8,19.4]]] },
  stop: { sq: true, srects: [[6.2,6.2,11.6,11.6]] },
  plus: { sq: true, lines: [[[12,5],[12,19]],[[5,12],[19,12]]] },
  backdrop: { sq: true, srects: [[3.2,4,17.6,16],[7,7.6,10,8.8]] },
  reselect: { sq: true, lines: [[[7.4,3.2],[7.4,16.6],[20.8,16.6]],[[3.2,7.4],[16.6,7.4],[16.6,20.8]]] },
  sliders: {
    lines: [
      [[3.6,6.8],[7.4,6.8]], [[11.8,6.8],[20.4,6.8]],
      [[3.6,12],[12.2,12]], [[16.6,12],[20.4,12]],
      [[3.6,17.2],[7.4,17.2]], [[11.8,17.2],[20.4,17.2]],
    ],
    circles: [[9.6,6.8,2.2], [14.4,12,2.2], [9.6,17.2,2.2]],
  },
  toolbar: {
    sq: true,
    polys: [[[5.2,7],[18.8,7],[21.2,9.4],[21.2,14.6],[18.8,17],[5.2,17],[2.8,14.6],[2.8,9.4]]],
    dots: [[7.4,12,1.25], [12,12,1.25], [16.6,12,1.25]],
  },
  info: {
    circles: [[12,12,8.4]],
    lines: [[[12,11.4],[12,16.2]]],
    dots: [[12,7.8,1.25]],
  },
  search: {
    circles: [[10.6,10.6,6.4]],
    rlines: [[[15.4,15.4],[20.4,20.4]]],
  },
  ghost: {
    sq: true,
    lines: [
      [[4.2,9.2],[4.2,4.2],[9.2,4.2]],
      [[14.8,4.2],[19.8,4.2],[19.8,9.2]],
      [[19.8,14.8],[19.8,19.8],[14.8,19.8]],
      [[9.2,19.8],[4.2,19.8],[4.2,14.8]],
    ],
    rlines: [[[8.2,8.2],[16.6,16.6]], [[12.6,16.6],[16.6,16.6],[16.6,12.6]]],
  },
};

export function AppIcon(props: AppIconProps) {
  const size = () => props.size ?? 19;
  const sw = () => props.strokeWidth ?? (props.active ? 2.15 : 1.95);

  return (
    <Canvas
      style={{ width: size(), height: size(), pointerEvents: "none" }}
      draw={(cx) => {
        const d = ICON_DEFS[props.name];
        if (!d) return;
        const trace = (pts: readonly Pt[], close: boolean) => {
          if (!pts.length) return;
          cx.moveTo(pts[0][0], pts[0][1]);
          for (let i = 1; i < pts.length; i++) cx.lineTo(pts[i][0], pts[i][1]);
          if (close) cx.closePath();
        };
        cx.save();
        cx.scale(size() / 24, size() / 24);
        cx.strokeStyle = props.color;
        cx.fillStyle = props.color;
        cx.lineWidth = sw();
        cx.lineCap = d.sq ? "square" : "round";
        cx.lineJoin = d.sq ? "miter" : "round";

        if (d.qpath) {
          cx.beginPath();
          cx.moveTo(4, 19.6);
          cx.lineTo(4, 10);
          cx.quadraticCurveTo(4, 4, 10, 4);
          cx.lineTo(19.6, 4);
          cx.lineTo(19.6, 19.6);
          cx.closePath();
          cx.stroke();
        }
        if (d.arc) {
          cx.beginPath();
          cx.arc(d.arc[0], d.arc[1], d.arc[2], d.arc[3], d.arc[4]);
          cx.stroke();
        }
        if (d.polys || d.lines) {
          cx.beginPath();
          d.polys?.forEach((p) => trace(p, true));
          d.lines?.forEach((p) => trace(p, false));
          cx.stroke();
        }
        d.srects?.forEach(([x, y, w, h]) => cx.strokeRect(x, y, w, h));
        d.frects?.forEach(([x, y, w, h]) => cx.fillRect(x, y, w, h));
        if (d.fpolys) {
          cx.beginPath();
          d.fpolys.forEach((p) => trace(p, true));
          cx.fill();
        }
        if (d.rlines || d.circles) {
          cx.lineCap = "round";
          cx.lineJoin = "round";
          d.circles?.forEach(([x, y, r]) => { cx.beginPath(); cx.arc(x, y, r, 0, Math.PI * 2); cx.stroke(); });
          if (d.rlines) {
            cx.beginPath();
            d.rlines.forEach((p) => trace(p, false));
            cx.stroke();
          }
        }
        d.dots?.forEach(([x, y, r, fill]) => {
          cx.beginPath();
          cx.fillStyle = fill ?? props.color;
          cx.arc(x, y, r, 0, Math.PI * 2);
          cx.fill();
        });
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

export function renderHintTooltip(props: HintTooltipProps) {
  const pal = () => props.palette();
  return (
    <Tooltip
      delay={250}
      offset={7}
      placement="top"
      style={{
        flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 8, paddingVertical: 4,
        borderRadius: 7, backgroundColor: pal().surfaceDock, borderWidth: 1,
        borderColor: pal().borderStrong, boxShadow: "0 6px 18px rgba(0, 0, 0, 0.28)",
      }}
    >
      <Text style={{ fontSize: 11.5, fontWeight: "500", color: pal().inkPrimary }}>{props.label}</Text>
      <If when={Boolean(props.shortcut)}>
        <View style={{ paddingHorizontal: 5, paddingVertical: 1, borderRadius: 4, backgroundColor: pal().kbdBg, borderWidth: 1, borderColor: pal().kbdBorder }}>
          <Text style={{ fontFamily: FONT_MONO, fontSize: 10, fontWeight: "600", color: pal().kbdInk, fontVariant: ["tabular-nums"] }}>
            {props.shortcut}
          </Text>
        </View>
      </If>
    </Tooltip>
  );
}
