import { Image, keymap, Text, View } from "nsh";
import { getStrings, type Strings } from "./i18n";
import { AppIcon } from "./icons";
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
  /** Visible panel height (excluding transparent shadow padding). */
  panelHeight: number;
}

/**
 * Right-side live stitched preview panel for scrolling capture.
 * Renders the latest constant-time cropped viewport strip from Rust (max 3x width tall)
 * anchored to the newest scrolled edge for buttery-smooth zero-stutter updates.
 */
export function ScrollPreviewWindow(props: ScrollPreviewWindowProps) {
  const pal = () => props.palette();
  const st = () => props.stats();
  const t = () => (props.strings ? props.strings() : getStrings("zh"));
  const headerH = 26;
  const imgPad = 6;
  const imgW = SCROLL_PREVIEW_WIDTH - imgPad * 2 - 2;
  const viewportH = Math.max(80, props.panelHeight - headerH - imgPad * 2 - 2);

  // Matches Rust `encode_preview_data_url` which crops the latest `min(h, w * 3)` region
  const imgDisplayHeight = () => {
    const w = Math.max(1, st().totalWidth);
    const h = Math.max(1, st().totalHeight);
    const croppedH = Math.min(h, w * 3);
    return Math.max(40, Math.round(imgW * (croppedH / w)));
  };

  const alignLatestEnd = () => (st().lastDirection === "up" ? "flex-start" : "flex-end");

  return (
    <View
      style={{
        width: SCROLL_PREVIEW_WIN_WIDTH,
        height: props.panelHeight + SCROLL_PREVIEW_PAD * 2,
        padding: SCROLL_PREVIEW_PAD,
        backgroundColor: "transparent",
      }}
    >
      <View
        testID="scroll-preview-panel"
        style={{
          width: SCROLL_PREVIEW_WIDTH,
          height: props.panelHeight,
          borderRadius: 11,
          backgroundColor: pal().surfaceDock,
          borderWidth: 1,
          borderColor: pal().borderStrong,
          boxShadow: "0 3px 9px rgba(0, 0, 0, 0.28)",
          overflow: "hidden",
          flexDirection: "column",
        }}
      >
        <View
          style={{
            height: headerH,
            paddingHorizontal: 8,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            borderBottomWidth: 1,
            borderBottomColor: pal().borderHairline,
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
            <View
              style={{
                width: 6,
                height: 6,
                borderRadius: 99,
                backgroundColor: pal().success,
              }}
            />
            <Text style={{ fontSize: 10.5, fontWeight: "600", color: pal().inkPrimary }}>
              {t().scrollPreviewTitle}
            </Text>
          </View>
          <Text
            testID="scroll-preview-frames"
            style={{
              fontFamily: FONT_MONO,
              fontSize: 10,
              fontWeight: "600",
              color: pal().inkSecondary,
              fontVariant: ["tabular-nums"],
            }}
          >
            {`${st().frameCount} ${t().scrollFramesSuffix}`}
          </Text>
        </View>

        <View
          style={{
            flex: 1,
            padding: imgPad,
            backgroundColor: pal().surfaceWindow,
          }}
        >
          <View
            style={{
              width: imgW,
              height: viewportH,
              borderRadius: 6,
              overflow: "hidden",
              backgroundColor: pal().surfaceSubtle,
              borderWidth: 1,
              borderColor: pal().borderHairline,
              justifyContent: imgDisplayHeight() > viewportH ? alignLatestEnd() : "flex-start",
              alignItems: "center",
            }}
          >
            <If when={st().previewUrl !== null}>
              <Image
                testID="scroll-preview-image"
                src={st().previewUrl ?? ""}
                fadeDuration={0}
                style={{
                  width: imgW,
                  height: imgDisplayHeight(),
                  objectFit: "fill",
                }}
              />
            </If>
            <If when={st().previewUrl === null}>
              <Text style={{ fontSize: 10.5, color: pal().inkMuted, marginTop: 24 }}>
                {t().scrollWaiting}
              </Text>
            </If>
          </View>
        </View>
      </View>
    </View>
  );
}

/**
 * Scheme L2 ultra-minimal single-row floating pill for live scrolling capture:
 * live green dot + clean dimensions + pure-icon Copy / Save / Pin / Cancel.
 * Wrapped in transparent padding with shadow: false on the OS window to avoid black corners.
 */
export function ScrollCaptureWindow(props: ScrollCaptureWindowProps) {
  const pal = () => props.palette();
  const st = () => props.stats();

  keymap.bind(
    {
      escape: () => props.onCancel(),
      enter: () => void props.onFinishCopy(),
      s: () => void props.onFinishSave(),
      p: () => void props.onFinishPin(),
    },
    { when: "always" },
  );

  return (
    <View
      style={{
        width: SCROLL_WIN_WIDTH,
        height: SCROLL_WIN_HEIGHT,
        padding: SCROLL_HUD_PAD,
        justifyContent: "center",
        alignItems: "center",
        backgroundColor: "transparent",
      }}
    >
      <View
        testID="scroll-capture-hud"
        desktop={{ windowDrag: true }}
        style={{
          width: SCROLL_BAR_WIDTH,
          height: SCROLL_BAR_HEIGHT,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          paddingLeft: 12,
          paddingRight: 7,
          borderRadius: 99,
          backgroundColor: pal().surfaceDock,
          borderWidth: 1,
          borderColor: pal().borderStrong,
          boxShadow: "0 3px 9px rgba(0, 0, 0, 0.28)",
        }}
      >
        {/* Live status dot + pure pixel dimensions */}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
          <View
            style={{
              width: 7,
              height: 7,
              borderRadius: 99,
              backgroundColor: pal().success,
            }}
          />
          <Text
            testID="scroll-capture-size"
            style={{
              fontFamily: FONT_MONO,
              fontSize: 11.5,
              fontWeight: "700",
              color: pal().inkPrimary,
              fontVariant: ["tabular-nums"],
            }}
          >
            {`${st().totalWidth} × ${st().totalHeight}`}
          </Text>
        </View>

        {/* Pure-icon action group (no blocking tooltips) */}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
          <View
            style={{
              width: 1,
              height: 16,
              backgroundColor: pal().borderHairline,
              marginRight: 2,
            }}
          />

          <View
            role="button"
            testID="scroll-finish-copy"
            accessibilityLabel="Copy scroll capture (Enter)"
            onPress={() => void props.onFinishCopy()}
            hoverStyle={{ backgroundColor: pal().ctaBgHover }}
            activeStyle={{ scale: 0.92 }}
            style={{
              width: 30,
              height: 26,
              borderRadius: 99,
              backgroundColor: pal().ctaBg,
              justifyContent: "center",
              alignItems: "center",
              cursor: "pointer",
              opacity: st().busy ? 0.55 : 1,
            }}
          >
            <AppIcon name="check" size={12.5} color={pal().ctaInk} strokeWidth={2.2} />
          </View>

          <View
            role="button"
            testID="scroll-finish-save"
            accessibilityLabel="Save scroll capture (S)"
            onPress={() => void props.onFinishSave()}
            hoverStyle={{ backgroundColor: pal().surfaceHover }}
            activeStyle={{ scale: 0.92 }}
            style={{
              width: 24,
              height: 24,
              borderRadius: 99,
              justifyContent: "center",
              alignItems: "center",
              cursor: "pointer",
              opacity: st().busy ? 0.55 : 1,
            }}
          >
            <AppIcon name="save" size={12.5} color={pal().inkPrimary} />
          </View>

          <View
            role="button"
            testID="scroll-finish-pin"
            accessibilityLabel="Pin scroll capture (P)"
            onPress={() => void props.onFinishPin()}
            hoverStyle={{ backgroundColor: pal().surfaceHover }}
            activeStyle={{ scale: 0.92 }}
            style={{
              width: 24,
              height: 24,
              borderRadius: 99,
              justifyContent: "center",
              alignItems: "center",
              cursor: "pointer",
              opacity: st().busy ? 0.55 : 1,
            }}
          >
            <AppIcon name="pin" size={12.5} color={pal().inkPrimary} />
          </View>

          <View
            role="button"
            testID="scroll-cancel"
            accessibilityLabel="Cancel scroll capture (Esc)"
            onPress={() => props.onCancel()}
            hoverStyle={{ backgroundColor: pal().surfaceHover }}
            activeStyle={{ scale: 0.92 }}
            style={{
              width: 24,
              height: 24,
              borderRadius: 99,
              justifyContent: "center",
              alignItems: "center",
              cursor: "pointer",
            }}
          >
            <AppIcon name="close" size={12.5} color={pal().inkSecondary} />
          </View>
        </View>
      </View>
    </View>
  );
}
