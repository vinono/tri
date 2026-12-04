import { Clipboard, Image, keymap, signal, Text, View, type PinchEvent, type WheelEvent } from "nsh";
import { Slider } from "nsh/base";
import { AppIcon } from "./icons";
import { FONT_MONO, type ThemePalette } from "./theme";

export interface PinWindowProps {
  /** Composited PNG data URL of the pinned region. */
  dataUrl: string;
  /** Logical size of the pinned region (points). */
  width: number;
  height: number;
  /** Optional rounded corner radius to match rounded-export captures. */
  cornerRadius?: number;
  palette: () => ThemePalette;
  /** Requests a window resize to the given content size (zoom). */
  onResize: (width: number, height: number) => void;
  onClose: () => void;
}

export const PIN_BAR_HEIGHT = 28;
export const PIN_MIN_WIDTH = 220;
const MIN_SCALE = 0.25;
const MAX_SCALE = 3;

/**
 * A frameless always-on-top pinned screenshot: spring pop-in animation,
 * drag anywhere to move, two-finger trackpad pinch or wheel to zoom (with
 * transient zoom badge), true see-through opacity slider with exact opacity %,
 * and clean tooltip-free pure-icon controls.
 */
export function PinWindow(props: PinWindowProps) {
  const scale = signal<number>(1);
  const opacity = signal<number>(1);
  const copied = signal<boolean>(false);
  const mounted = signal<boolean>(false);
  const showZoomBadge = signal<boolean>(false);
  let zoomBadgeTimer: ReturnType<typeof setTimeout> | null = null;

  setTimeout(() => mounted.set(true), 16);

  const imageWidth = () => Math.max(24, Math.round(props.width * scale()));
  const imageHeight = () => Math.max(24, Math.round(props.height * scale()));
  const windowWidth = () => Math.max(PIN_MIN_WIDTH, imageWidth());
  const windowHeight = () => imageHeight() + PIN_BAR_HEIGHT;

  const flashZoomBadge = () => {
    showZoomBadge.set(true);
    if (zoomBadgeTimer) clearTimeout(zoomBadgeTimer);
    zoomBadgeTimer = setTimeout(() => {
      showZoomBadge.set(false);
      zoomBadgeTimer = null;
    }, 1100);
  };

  const applyScale = (next: number) => {
    const clamped = Math.max(MIN_SCALE, Math.min(MAX_SCALE, next));
    if (Math.abs(clamped - scale()) < 0.002) return;
    scale.set(clamped);
    flashZoomBadge();
    const nextImgW = Math.max(24, Math.round(props.width * clamped));
    const nextImgH = Math.max(24, Math.round(props.height * clamped));
    props.onResize(Math.max(PIN_MIN_WIDTH, nextImgW), nextImgH + PIN_BAR_HEIGHT);
  };

  const handleWheel = (e: WheelEvent) => {
    const factor = e.deltaMode === "lines" ? 0.08 : 0.01;
    applyScale(scale() * (1 - e.delta.y * factor));
  };

  const handlePinch = (e: PinchEvent) => {
    if (typeof e.delta === "number" && Number.isFinite(e.delta) && e.delta !== 0) {
      applyScale(scale() * (1 + e.delta));
    }
  };

  keymap.bind(
    {
      "mod+=": () => applyScale(scale() * 1.15),
      "mod+plus": () => applyScale(scale() * 1.15),
      "mod+-": () => applyScale(scale() / 1.15),
      "mod+0": () => applyScale(1),
    },
    { when: "always" },
  );

  const handleCopyPin = async () => {
    try {
      await Clipboard.writeImage(props.dataUrl);
      copied.set(true);
      setTimeout(() => copied.set(false), 1200);
    } catch {
      // Ignore clipboard error
    }
  };

  const pal = () => props.palette();

  return (
    <View
      testID="pin-root"
      onPinch={handlePinch}
      onWheel={handleWheel}
      style={{
        width: windowWidth(),
        height: windowHeight(),
        flexDirection: "column",
        backgroundColor: "transparent",
        borderWidth: 1.5,
        borderColor: pal().pinRing,
        borderRadius: props.cornerRadius ? Math.min(props.cornerRadius, 18) : 6,
        overflow: "hidden",
        opacity: mounted() ? 1 : 0,
        scale: mounted() ? 1 : 0.94,
        transitionProperty: "opacity, transform",
        transitionDuration: "220ms",
        transitionTimingFunction: "spring(420, 30)",
      }}
    >
      {/* Image area: drag moves the window, double-click closes, pinch or wheel zooms */}
      <View
        testID="pin-image-area"
        desktop={{ windowDrag: true }}
        onPress={(e) => {
          if (e.clickCount >= 2) props.onClose();
        }}
        style={{
          position: "relative",
          width: windowWidth(),
          height: imageHeight(),
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "transparent",
          opacity: opacity(),
          cursor: "grab",
          overflow: "hidden",
        }}
      >
        <Image
          src={props.dataUrl}
          fadeDuration={0}
          style={{
            width: imageWidth(),
            height: imageHeight(),
            objectFit: "fill",
            pointerEvents: "none",
          }}
        />

        {/* Transient zoom pill (fades in briefly during pinch / wheel zoom) */}
        <View
          style={{
            position: "absolute",
            top: 8,
            right: 8,
            paddingHorizontal: 7,
            paddingVertical: 2.5,
            borderRadius: 99,
            backgroundColor: "rgba(22, 24, 31, 0.84)",
            opacity: showZoomBadge() ? 1 : 0,
            pointerEvents: "none",
            transitionProperty: "opacity",
            transitionDuration: "180ms",
          }}
        >
          <Text
            testID="pin-scale-label"
            style={{
              fontFamily: FONT_MONO,
              fontSize: 10.5,
              fontWeight: "600",
              color: "#f5f5f7",
              fontVariant: ["tabular-nums"],
            }}
          >
            {Math.round(scale() * 100)}%
          </Text>
        </View>
      </View>

      {/* Clean tooltip-free control bar: opacity icon + slider + opacity % + copy + close */}
      <View
        style={{
          height: PIN_BAR_HEIGHT,
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          paddingHorizontal: 8,
          backgroundColor: pal().surfaceDock,
          opacity: Math.max(0.65, opacity()),
          borderTopWidth: 1,
          borderTopColor: pal().borderHairline,
        }}
      >
        <View style={{ justifyContent: "center", alignItems: "center" }}>
          <AppIcon name="opacity" size={12} color={pal().inkSecondary} />
        </View>

        <Slider
          testID="pin-opacity"
          accessibilityLabel="Opacity"
          value={opacity()}
          min={0.2}
          max={1}
          step={0.05}
          onChange={(e) => {
            const v = e.value;
            if (typeof v === "number" && Number.isFinite(v)) opacity.set(v);
          }}
          trackStyle={{
            width: 78,
            height: 20,
            justifyContent: "center",
            cursor: "pointer",
          }}
          indicatorStyle={{
            width: 78,
            height: 4,
            borderRadius: 99,
            backgroundColor: pal().toggleOff,
          }}
          rangeStyle={{
            height: 4,
            borderRadius: 99,
            backgroundColor: pal().accent,
          }}
          thumbStyle={{
            width: 11,
            height: 11,
            borderRadius: 99,
            backgroundColor: pal().handleBg,
            borderWidth: 2,
            borderColor: pal().accent,
          }}
        />

        <Text
          testID="pin-opacity-label"
          style={{
            width: 32,
            fontFamily: FONT_MONO,
            fontSize: 10.5,
            fontWeight: "600",
            color: pal().inkSecondary,
            fontVariant: ["tabular-nums"],
          }}
        >
          {Math.round(opacity() * 100)}%
        </Text>

        <View style={{ flex: 1 }} />

        <View
          role="button"
          testID="pin-copy"
          accessibilityLabel="Copy pinned image"
          onPress={() => void handleCopyPin()}
          hoverStyle={{ backgroundColor: pal().surfaceHover }}
          activeStyle={{ scale: 0.9 }}
          style={{
            width: 22,
            height: 22,
            borderRadius: 5,
            justifyContent: "center",
            alignItems: "center",
            cursor: "pointer",
          }}
        >
          <AppIcon
            name={copied() ? "check" : "copy"}
            size={12}
            color={copied() ? pal().success : pal().inkPrimary}
          />
        </View>

        <View
          role="button"
          testID="pin-close"
          accessibilityLabel="Close pin"
          onPress={() => props.onClose()}
          hoverStyle={{ backgroundColor: pal().surfaceHover }}
          activeStyle={{ scale: 0.9 }}
          style={{
            width: 22,
            height: 22,
            borderRadius: 5,
            justifyContent: "center",
            alignItems: "center",
            cursor: "pointer",
          }}
        >
          <AppIcon name="close" size={12} color={pal().inkPrimary} />
        </View>
      </View>
    </View>
  );
}
