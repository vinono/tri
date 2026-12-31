import { Image, keymap, Text, View } from "nsh";
import { getStrings, type Strings } from "./i18n";
import { AppIcon, type IconName } from "./icons";
import { FONT_MONO, type ThemePalette } from "./theme";

export interface ScrollCaptureStats {
  totalWidth: number;
  totalHeight: number;
  frameCount: number;
  previewUrl: string | null;
  busy: boolean;
  statusText: string;
  lastDirection?: "down" | "up" | "none";
}

export interface ScrollCaptureWindowProps {
  stats: () => ScrollCaptureStats;
  palette: () => ThemePalette;
  strings?: () => Strings;
  onFinishCopy: () => void | Promise<void>;
  onFinishSave: () => void | Promise<void>;
  onFinishPin: () => void | Promise<void>;
  onCancel: () => void;
}

export const SCROLL_HUD_PAD = 10;
export const SCROLL_BAR_WIDTH = 256;
export const SCROLL_BAR_HEIGHT = 40;
export const SCROLL_WIN_WIDTH = SCROLL_BAR_WIDTH + SCROLL_HUD_PAD * 2;
export const SCROLL_WIN_HEIGHT = SCROLL_BAR_HEIGHT + SCROLL_HUD_PAD * 2;

export const SCROLL_PREVIEW_PAD = 10;
export const SCROLL_PREVIEW_WIDTH = 148;
export const SCROLL_PREVIEW_WIN_WIDTH = SCROLL_PREVIEW_WIDTH + SCROLL_PREVIEW_PAD * 2;

export interface ScrollPreviewWindowProps {
  stats: () => ScrollCaptureStats;
  palette: () => ThemePalette;
  strings?: () => Strings;
  panelHeight: number;
}

export function ScrollPreviewWindow(props: ScrollPreviewWindowProps) {
  const pal = () => props.palette(), st = () => props.stats();
  const t = () => (props.strings ? props.strings() : getStrings("zh"));
  const headerH = 26, imgPad = 6, imgW = SCROLL_PREVIEW_WIDTH - imgPad * 2 - 2;
  const viewportH = Math.max(80, props.panelHeight - headerH - imgPad * 2 - 2);
  const imgDisplayH = () => {
    const w = Math.max(1, st().totalWidth), h = Math.max(1, st().totalHeight);
    return Math.max(40, Math.round(imgW * (Math.min(h, w * 3) / w)));
  };

  return (
    <View style={{ width: SCROLL_PREVIEW_WIN_WIDTH, height: props.panelHeight + SCROLL_PREVIEW_PAD * 2, padding: SCROLL_PREVIEW_PAD, backgroundColor: "transparent" }}>
      <View
        testID="scroll-preview-panel"
        style={{
          width: SCROLL_PREVIEW_WIDTH, height: props.panelHeight, borderRadius: 12, backgroundColor: pal().surfaceDock,
          borderWidth: 1, borderColor: pal().borderStrong, boxShadow: pal().shadowDock, overflow: "hidden", flexDirection: "column",
        }}
      >
        <View style={{ height: headerH, paddingHorizontal: 8, flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: pal().surfaceTitlebar, borderBottomWidth: 1, borderBottomColor: pal().borderHairline }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
            <View style={{ width: 10, height: 10, borderRadius: 99, backgroundColor: "rgba(52, 199, 89, 0.22)", justifyContent: "center", alignItems: "center" }}>
              <View style={{ width: 5.5, height: 5.5, borderRadius: 99, backgroundColor: pal().success }} />
            </View>
            <Text style={{ fontSize: 10.5, fontWeight: "600", color: pal().inkPrimary }}>{t().scrollPreviewTitle}</Text>
          </View>
          <Text testID="scroll-preview-frames" style={{ fontFamily: FONT_MONO, fontSize: 10, fontWeight: "600", color: pal().inkSecondary, fontVariant: ["tabular-nums"] }}>
            {`${st().frameCount} ${t().scrollFramesSuffix}`}
          </Text>
        </View>
        <View style={{ flex: 1, padding: imgPad, backgroundColor: pal().surfaceWindow }}>
          <View style={{
            width: imgW, height: viewportH, borderRadius: 6, overflow: "hidden", backgroundColor: pal().surfaceSubtle,
            borderWidth: 1, borderColor: pal().borderHairline, alignItems: "center",
            justifyContent: imgDisplayH() > viewportH ? (st().lastDirection === "up" ? "flex-start" : "flex-end") : "flex-start",
          }}>
            <If when={st().previewUrl !== null}>
              <Image testID="scroll-preview-image" src={st().previewUrl ?? ""} fadeDuration={0} style={{ width: imgW, height: imgDisplayH(), objectFit: "fill" }} />
            </If>
            <If when={st().previewUrl === null}>
              <Text style={{ fontSize: 10.5, color: pal().inkMuted, marginTop: 24 }}>{t().scrollWaiting}</Text>
            </If>
          </View>
        </View>
      </View>
    </View>
  );
}

export function ScrollCaptureWindow(props: ScrollCaptureWindowProps) {
  const pal = () => props.palette(), st = () => props.stats();
  keymap.bind({
    escape: () => props.onCancel(),
    enter: () => void props.onFinishCopy(),
    s: () => void props.onFinishSave(),
    p: () => void props.onFinishPin(),
  }, { when: "always" });

  const pillBtn = (testID: string, label: string, icon: IconName, onPress: () => void, primary = false, dimOnBusy = true, color?: string) => (
    <View
      role="button" testID={testID} accessibilityLabel={label} onPress={onPress}
      hoverStyle={{ backgroundColor: primary ? pal().ctaBgHover : pal().surfaceHover }} activeStyle={{ scale: 0.92 }}
      style={{
        width: primary ? 30 : 24, height: primary ? 26 : 24, borderRadius: 99, justifyContent: "center", alignItems: "center",
        cursor: "pointer", backgroundColor: primary ? pal().ctaBg : "transparent", opacity: dimOnBusy && st().busy ? 0.55 : 1,
      }}
    >
      <AppIcon name={icon} size={12.5} color={primary ? pal().ctaInk : (color ?? pal().inkPrimary)} strokeWidth={primary ? 2.2 : undefined} />
    </View>
  );

  return (
    <View style={{ width: SCROLL_WIN_WIDTH, height: SCROLL_WIN_HEIGHT, padding: SCROLL_HUD_PAD, justifyContent: "center", alignItems: "center", backgroundColor: "transparent" }}>
      <View
        testID="scroll-capture-hud" desktop={{ windowDrag: true }}
        style={{
          width: SCROLL_BAR_WIDTH, height: SCROLL_BAR_HEIGHT, flexDirection: "row", alignItems: "center", justifyContent: "space-between",
          paddingLeft: 11, paddingRight: 7, borderRadius: 99, backgroundColor: pal().surfaceDock,
          borderWidth: 1, borderColor: pal().borderStrong, boxShadow: pal().shadowDock,
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
          <View style={{ width: 12, height: 12, borderRadius: 99, backgroundColor: "rgba(52, 199, 89, 0.22)", justifyContent: "center", alignItems: "center" }}>
            <View style={{ width: 6.5, height: 6.5, borderRadius: 99, backgroundColor: pal().success }} />
          </View>
          <Text testID="scroll-capture-size" style={{ fontFamily: FONT_MONO, fontSize: 11.5, fontWeight: "700", color: pal().inkPrimary, fontVariant: ["tabular-nums"] }}>
            {`${st().totalWidth} × ${st().totalHeight}`}
          </Text>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          <View style={{ width: 1, height: 16, backgroundColor: pal().borderHairline, marginRight: 2 }} />
          {pillBtn("scroll-finish-copy", "Copy scroll capture (Enter)", "check", () => void props.onFinishCopy(), true)}
          {pillBtn("scroll-finish-save", "Save scroll capture (S)", "save", () => void props.onFinishSave())}
          {pillBtn("scroll-finish-pin", "Pin scroll capture (P)", "pin", () => void props.onFinishPin())}
          {pillBtn("scroll-cancel", "Cancel scroll capture (Esc)", "close", () => props.onCancel(), false, false, pal().inkSecondary)}
        </View>
      </View>
    </View>
  );
}
