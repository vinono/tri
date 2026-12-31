import { keymap, Text, View } from "nsh";
import { getStrings, type Strings } from "./i18n";
import { FONT_MONO, type ThemePalette } from "./theme";

export type GifRecordPhase = "recording" | "encoding";
export interface GifRecordState { phase: GifRecordPhase; elapsedSec: number }

export interface GifRecordWindowProps {
  state: () => GifRecordState;
  palette: () => ThemePalette;
  strings?: () => Strings;
  onStop: () => void | Promise<void>;
  onCancel: () => void;
}

export const GIF_HUD_PAD = 10;
export const GIF_BAR_WIDTH = 114;
export const GIF_BAR_HEIGHT = 32;
export const GIF_WIN_WIDTH = GIF_BAR_WIDTH + GIF_HUD_PAD * 2;
export const GIF_WIN_HEIGHT = GIF_BAR_HEIGHT + GIF_HUD_PAD * 2;

const fmtSec = (sec: number) => `${String(Math.floor(sec / 60)).padStart(2, "0")}:${String(sec % 60).padStart(2, "0")}`;

export function GifRecordWindow(props: GifRecordWindowProps) {
  const pal = () => props.palette(), st = () => props.state();
  const t = () => (props.strings ? props.strings() : getStrings("zh"));

  keymap.bind({
    escape: () => { if (st().phase === "recording") props.onCancel(); },
    space: () => { if (st().phase === "recording") void props.onStop(); },
    enter: () => { if (st().phase === "recording") void props.onStop(); },
  }, { when: "always" });

  return (
    <View style={{ width: GIF_WIN_WIDTH, height: GIF_WIN_HEIGHT, padding: GIF_HUD_PAD, justifyContent: "center", alignItems: "center", backgroundColor: "transparent" }}>
      <View
        testID="gif-record-hud" desktop={{ windowDrag: true }}
        style={{
          width: GIF_BAR_WIDTH, height: GIF_BAR_HEIGHT, flexDirection: "row", alignItems: "center", justifyContent: "center",
          gap: 8, paddingHorizontal: 10, borderRadius: 99, backgroundColor: pal().surfaceDock,
          borderWidth: 1, borderColor: pal().borderStrong, boxShadow: pal().shadowDock,
        }}
      >
        <If when={st().phase === "recording"}>
          <View style={{ width: 22, height: 22, borderRadius: 99, backgroundColor: "rgba(255, 85, 85, 0.20)", justifyContent: "center", alignItems: "center" }}>
            <View
              role="button" testID="gif-stop" accessibilityLabel={t().gifStopLabel} onPress={() => void props.onStop()} activeStyle={{ scale: 0.9 }}
              style={{ width: 17, height: 17, borderRadius: 99, backgroundColor: "#ff5555", justifyContent: "center", alignItems: "center", cursor: "pointer" }}
            >
              <View style={{ width: 6, height: 6, borderRadius: 1.5, backgroundColor: "#ffffff", pointerEvents: "none" }} />
            </View>
          </View>
          <Text testID="gif-record-timer" style={{ fontFamily: FONT_MONO, fontSize: 11.5, fontWeight: "700", color: pal().inkPrimary, fontVariant: ["tabular-nums"] }}>
            {fmtSec(st().elapsedSec)}
          </Text>
        </If>
        <If when={st().phase === "encoding"}>
          <View style={{ width: 12, height: 12, borderRadius: 99, backgroundColor: pal().accentSoft, justifyContent: "center", alignItems: "center" }}>
            <View style={{ width: 6, height: 6, borderRadius: 99, backgroundColor: pal().accent }} />
          </View>
          <Text style={{ fontSize: 11, fontWeight: "600", color: pal().inkPrimary }}>{t().gifEncoding}</Text>
        </If>
      </View>
    </View>
  );
}
