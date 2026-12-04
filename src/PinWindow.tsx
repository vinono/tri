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

export const PIN_BAR_HEIGHT = 0;
export const PIN_MIN_WIDTH = 48;
const MIN_SCALE = 0.25;
const MAX_SCALE = 3;

/**
 * Scheme 1A frameless always-on-top pinned screenshot:
 * - Window size and clip radius match the exact image bounds & rounded corner radius
 *   (scaled live during zoom) — zero crescent gaps or transparent bottom wedges.
 * - Controls live inside a floating translucent pill HUD that fades in smoothly on hover.
 * - Drag anywhere to move, double-click to close, two-finger trackpad pinch / wheel / ⌘± to zoom.
 */
export function PinWindow(props: PinWindowProps) {
  const scale = signal<number>(1);
  const opacity = signal<number>(1);
  const copied = signal<boolean>(false);
  const mounted = signal<boolean>(false);
  const hovered = signal<boolean>(false);
  const showZoomBadge = signal<boolean>(false);
  let zoomBadgeTimer: ReturnType<typeof setTimeout> | null = null;
  let hoverHideTimer: ReturnType<typeof setTimeout> | null = null;

  setTimeout(() => mounted.set(true), 16);

  const imageWidth = () => Math.max(PIN_MIN_WIDTH, Math.round(props.width * scale()));
  const imageHeight = () => Math.max(48, Math.round(props.height * scale()));
  const effectiveRadius = () => {
    const raw = (props.cornerRadius ?? 0) * scale();
    const maxR = Math.floor(Math.min(imageWidth(), imageHeight()) / 2);
    return Math.max(0, Math.min(Math.round(raw), maxR));
  };

  const setHoveredSafe = (next: boolean) => {
    if (hoverHideTimer) {
      clearTimeout(hoverHideTimer);
      hoverHideTimer = null;
    }
    if (next) {
      hovered.set(true);
    } else {
      hoverHideTimer = setTimeout(() => {
        hovered.set(false);
        hoverHideTimer = null;
      }, 140);
    }
  };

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
    const nextW = Math.max(PIN_MIN_WIDTH, Math.round(props.width * clamped));
    const nextH = Math.max(48, Math.round(props.height * clamped));
    props.onResize(nextW, nextH);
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
  const showFullHud = () => imageWidth() >= 224;
  const showCompactSlider = () => !showFullHud() && imageWidth() >= 142;

  return (
    <View
      testID="pin-root"
      onPinch={handlePinch}
      onWheel={handleWheel}
      onMouseEnter={() => setHoveredSafe(true)}
      onMouseLeave={() => setHoveredSafe(false)}
      style={{
        position: "relative",
        width: imageWidth(),
        height: imageHeight(),
        backgroundColor: "transparent",
        borderRadius: effectiveRadius(),
        overflow: "hidden",
        opacity: mounted() ? 1 : 0,
        scale: mounted() ? 1 : 0.94,
        transitionProperty: "opacity, transform",
        transitionDuration: "220ms",
        transitionTimingFunction: "spring(420, 30)",
      }}
    >
      {/* Pure image area: drag moves the window, double-click closes, pinch/wheel zooms */}
      <View
        testID="pin-image-area"
        desktop={{ windowDrag: true }}
        onPress={(e) => {
          if (e.clickCount >= 2) props.onClose();
        }}
        style={{
          width: imageWidth(),
          height: imageHeight(),
          backgroundColor: "transparent",
          opacity: opacity(),
          cursor: "grab",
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
      </View>

      {/* Edge-accurate perimeter ring matching exact rounded corner radius (never clips or gaps) */}
      <View
        style={{
          position: "absolute",
          top: 0,
          left: 0,
          right: 0,
          bottom: 0,
          borderRadius: effectiveRadius(),
          borderWidth: hovered() ? 1.5 : 1,
          borderColor: hovered() ? pal().pinRing : "rgba(128, 134, 150, 0.24)",
          pointerEvents: "none",
          transitionProperty: "border-color",
          transitionDuration: "140ms",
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

      {/* Floating hover capsule HUD centered along bottom inside the pinned image */}
      <View
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          bottom: 8,
          alignItems: "center",
          justifyContent: "center",
          pointerEvents: "box-none",
        }}
      >
        <View
          testID="pin-hover-hud"
          onMouseEnter={() => setHoveredSafe(true)}
          style={{
            height: 28,
            flexDirection: "row",
            alignItems: "center",
            gap: 6,
            paddingHorizontal: 9,
            borderRadius: 99,
            backgroundColor: pal().surfaceDock,
            borderWidth: 1,
            borderColor: pal().borderStrong,
            boxShadow: "0 6px 18px rgba(0, 0, 0, 0.36)",
            opacity: hovered() ? 1 : 0,
            pointerEvents: hovered() ? "auto" : "none",
            transitionProperty: "opacity",
            transitionDuration: "150ms",
          }}
        >
          <If when={showFullHud() || showCompactSlider()}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
              <If when={showFullHud()}>
                <View style={{ justifyContent: "center", alignItems: "center" }}>
                  <AppIcon name="opacity" size={12} color={pal().inkSecondary} />
                </View>
              </If>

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
                  width: showFullHud() ? 72 : 52,
                  height: 20,
                  justifyContent: "center",
                  cursor: "pointer",
                }}
                indicatorStyle={{
                  width: showFullHud() ? 72 : 52,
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

              <If when={showFullHud()}>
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
              </If>

              <View
                style={{
                  width: 1,
                  height: 12,
                  backgroundColor: pal().borderHairline,
                  marginHorizontal: 1,
                }}
              />
            </View>
          </If>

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
              borderRadius: 99,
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
              borderRadius: 99,
              justifyContent: "center",
              alignItems: "center",
              cursor: "pointer",
            }}
          >
            <AppIcon name="close" size={12} color={pal().inkPrimary} />
          </View>
        </View>
      </View>
    </View>
  );
}
