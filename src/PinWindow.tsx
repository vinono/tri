import { Clipboard, Image, keymap, signal, Text, View, type AuxClickEvent, type PinchEvent, type WheelEvent } from "nsh";
import { Slider } from "nsh/base";
import { getStrings, type Strings } from "./i18n";
import { AppIcon, type IconName } from "./icons";
import { FONT_MONO, type ThemePalette } from "./theme";

export interface PinWindowProps {
  dataUrl?: string;
  imageSrc?: string;
  onCopyImage?: () => Promise<void> | void;
  width: number;
  height: number;
  cornerRadius?: number;
  clickThrough?: () => boolean;
  onToggleClickThrough?: () => void;
  onOcrPin?: () => void;
  palette: () => ThemePalette;
  strings?: () => Strings;
  onResize: (width: number, height: number) => void;
  onClose: () => void;
}

export const PIN_BAR_HEIGHT = 0;
export const PIN_MIN_WIDTH = 48;

export function PinWindow(props: PinWindowProps) {
  const scale = signal(1);
  const opacity = signal(1);
  const copied = signal(false);
  const mounted = signal(false);
  const hovered = signal(false);
  const showZoomBadge = signal(false);
  let zoomTimer: ReturnType<typeof setTimeout> | null = null;
  let hoverTimer: ReturnType<typeof setTimeout> | null = null;
  let resizeTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingResize: [number, number] | null = null;
  let lastResizeAt = 0;

  setTimeout(() => mounted.set(true), 16);

  const imageWidth = () => Math.max(PIN_MIN_WIDTH, Math.round(props.width * scale()));
  const imageHeight = () => Math.max(48, Math.round(props.height * scale()));
  const effectiveRadius = () =>
    Math.max(0, Math.min(Math.round((props.cornerRadius ?? 0) * scale()), Math.floor(Math.min(imageWidth(), imageHeight()) / 2)));

  const setHoveredSafe = (next: boolean) => {
    if (hoverTimer) { clearTimeout(hoverTimer); hoverTimer = null; }
    if (next) hovered.set(true);
    else hoverTimer = setTimeout(() => { hovered.set(false); hoverTimer = null; }, 140);
  };

  const applyScale = (next: number) => {
    const clamped = Math.max(0.25, Math.min(3, next));
    if (Math.abs(clamped - scale()) < 0.002) return;
    scale.set(clamped);
    showZoomBadge.set(true);
    if (zoomTimer) clearTimeout(zoomTimer);
    zoomTimer = setTimeout(() => { showZoomBadge.set(false); zoomTimer = null; }, 1100);
    const w = Math.max(PIN_MIN_WIDTH, Math.round(props.width * clamped));
    const h = Math.max(48, Math.round(props.height * clamped));
    const now = Date.now();
    // Coalesce high-frequency trackpad wheel/pinch ticks (~30fps) to prevent IOSurface churn
    if (now - lastResizeAt >= 32) {
      lastResizeAt = now;
      pendingResize = null;
      if (resizeTimer) { clearTimeout(resizeTimer); resizeTimer = null; }
      props.onResize(w, h);
    } else {
      pendingResize = [w, h];
      if (!resizeTimer) {
        resizeTimer = setTimeout(() => {
          resizeTimer = null;
          if (pendingResize) {
            const [pw, ph] = pendingResize;
            pendingResize = null;
            lastResizeAt = Date.now();
            props.onResize(pw, ph);
          }
        }, 32);
      }
    }
  };

  keymap.bind({
    "mod+=": () => applyScale(scale() * 1.15),
    "mod+plus": () => applyScale(scale() * 1.15),
    "mod+-": () => applyScale(scale() / 1.15),
    "mod+0": () => applyScale(1),
    "mod+shift+t": () => props.onToggleClickThrough?.(),
  }, { when: "always" });

  const handleCopyPin = async () => {
    try {
      if (props.onCopyImage) await props.onCopyImage();
      else if (props.dataUrl) await Clipboard.writeImage(props.dataUrl);
      else return;
      copied.set(true);
      setTimeout(() => copied.set(false), 1200);
    } catch { /* ignore */ }
  };

  const pal = () => props.palette();
  const t = () => (props.strings ? props.strings() : getStrings("zh"));
  const isPassThrough = () => (props.clickThrough ? props.clickThrough() : false);
  const showHud = () => hovered() && !isPassThrough();
  const effectiveOpacity = () => (isPassThrough() ? Math.min(opacity(), 0.72) : opacity());
  const showFullHud = () => imageWidth() >= 248;
  const showCompactSlider = () => !showFullHud() && imageWidth() >= 156;

  const hudBtn = (testID: string, label: string, icon: IconName, color: string, onPress: () => void) => (
    <View
      role="button" testID={testID} accessibilityLabel={label} onPress={onPress}
      hoverStyle={{ backgroundColor: pal().surfaceHover }} activeStyle={{ scale: 0.9 }}
      style={{ width: 22, height: 22, borderRadius: 99, justifyContent: "center", alignItems: "center", cursor: "pointer" }}
    >
      <AppIcon name={icon} size={12} color={color} />
    </View>
  );

  return (
    <View
      testID="pin-root"
      onPinch={(e: PinchEvent) => { if (typeof e.delta === "number" && Number.isFinite(e.delta) && e.delta !== 0) applyScale(scale() * (1 + e.delta)); }}
      onWheel={(e: WheelEvent) => applyScale(scale() * (1 - e.delta.y * (e.deltaMode === "lines" ? 0.08 : 0.01)))}
      onMouseEnter={() => setHoveredSafe(true)}
      onMouseLeave={() => setHoveredSafe(false)}
      style={{
        position: "relative", width: imageWidth(), height: imageHeight(), backgroundColor: "transparent",
        borderRadius: effectiveRadius(), overflow: "hidden", opacity: mounted() ? 1 : 0, scale: mounted() ? 1 : 0.94,
        transitionProperty: "opacity, transform", transitionDuration: "220ms", transitionTimingFunction: "spring(420, 30)",
      }}
    >
      <View
        testID="pin-image-area"
        desktop={{ windowDrag: !isPassThrough() }}
        onPress={(e) => { if (!isPassThrough() && e.clickCount >= 2) props.onClose(); }}
        onAuxClick={(e: AuxClickEvent) => { if (!isPassThrough() && e.button === "middle") props.onClose(); }}
        style={{ width: imageWidth(), height: imageHeight(), backgroundColor: "transparent", opacity: effectiveOpacity(), cursor: isPassThrough() ? "default" : "grab" }}
      >
        <Image src={props.imageSrc ?? props.dataUrl ?? ""} fadeDuration={0} style={{ width: imageWidth(), height: imageHeight(), objectFit: "fill", imageRendering: scale() > 1.5 ? "pixelated" : "auto", pointerEvents: "none" }} />
      </View>

      <View style={{
        position: "absolute", top: 0, left: 0, right: 0, bottom: 0, borderRadius: effectiveRadius(),
        borderWidth: isPassThrough() ? 1.5 : hovered() ? 1.5 : 1,
        borderStyle: isPassThrough() ? "dashed" : "solid",
        borderColor: isPassThrough() ? pal().accent : hovered() ? pal().pinRing : "rgba(128, 134, 150, 0.24)",
        pointerEvents: "none", transitionProperty: "border-color", transitionDuration: "140ms",
      }} />

      <If when={isPassThrough()}>
        <View
          testID="pin-passthrough-badge"
          style={{
            position: "absolute", top: 8, left: 8, paddingHorizontal: 7, paddingVertical: 2.5, borderRadius: 99,
            backgroundColor: pal().surfaceDock, borderWidth: 1, borderColor: pal().accentBorder,
            pointerEvents: "none",
          }}
        >
          <Text style={{ fontFamily: FONT_MONO, fontSize: 9.5, fontWeight: "700", color: pal().accent }}>
            {t().pinPassBadge}
          </Text>
        </View>
      </If>

      <View style={{
        position: "absolute", top: 8, right: 8, paddingHorizontal: 7.5, paddingVertical: 3, borderRadius: 99,
        backgroundColor: "rgba(22, 24, 31, 0.86)", borderWidth: 1, borderColor: "rgba(255, 255, 255, 0.14)",
        boxShadow: pal().shadowCard, opacity: showZoomBadge() ? 1 : 0, pointerEvents: "none",
        transitionProperty: "opacity", transitionDuration: "180ms",
      }}>
        <Text testID="pin-scale-label" style={{ fontFamily: FONT_MONO, fontSize: 10.5, fontWeight: "600", color: "#f5f5f7", fontVariant: ["tabular-nums"] }}>
          {Math.round(scale() * 100)}%
        </Text>
      </View>

      <View style={{ position: "absolute", left: 0, right: 0, bottom: 8, alignItems: "center", justifyContent: "center", pointerEvents: "box-none" }}>
        <View
          testID="pin-hover-hud"
          onMouseEnter={() => setHoveredSafe(true)}
          style={{
            height: 30, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 11, borderRadius: 99,
            backgroundColor: pal().surfaceDock, borderWidth: 1, borderColor: pal().borderStrong,
            boxShadow: pal().shadowDock, opacity: showHud() ? 1 : 0, pointerEvents: showHud() ? "auto" : "none",
            transitionProperty: "opacity", transitionDuration: "150ms",
          }}
        >
          <If when={showFullHud() || showCompactSlider()}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              <If when={showFullHud()}>
                <View style={{ justifyContent: "center", alignItems: "center" }}>
                  <AppIcon name="opacity" size={12} color={pal().inkSecondary} />
                </View>
              </If>
              <View style={{ paddingHorizontal: 6, justifyContent: "center" }}>
                <Slider
                  testID="pin-opacity" accessibilityLabel={t().pinOpacity} value={opacity()} min={0.2} max={1} step={0.05}
                  onChange={(e) => { if (typeof e.value === "number" && Number.isFinite(e.value)) opacity.set(e.value); }}
                  trackStyle={{ width: showFullHud() ? 68 : 48, height: 20, justifyContent: "center", cursor: "pointer" }}
                  indicatorStyle={{ width: showFullHud() ? 68 : 48, height: 4, borderRadius: 99, backgroundColor: pal().toggleOff }}
                  rangeStyle={{ height: 4, borderRadius: 99, backgroundColor: pal().accent }}
                  thumbStyle={{
                    width: 11, height: 11, borderRadius: 99, backgroundColor: pal().handleBg,
                    borderWidth: 2, borderColor: pal().accent, boxShadow: "0 1px 3px rgba(0, 0, 0, 0.28)",
                  }}
                />
              </View>
              <If when={showFullHud()}>
                <Text testID="pin-opacity-label" style={{ width: 34, textAlign: "right", fontFamily: FONT_MONO, fontSize: 10, fontWeight: "600", color: pal().inkSecondary, fontVariant: ["tabular-nums"] }}>
                  {Math.round(opacity() * 100)}%
                </Text>
              </If>
              <View style={{ width: 1, height: 12, backgroundColor: pal().borderHairline, marginHorizontal: 2 }} />
            </View>
          </If>
          <If when={Boolean(props.onOcrPin)}>
            {hudBtn("pin-ocr", t().toolbarTips.ocr, "ocr", pal().inkPrimary, () => props.onOcrPin?.())}
          </If>
          <If when={Boolean(props.onToggleClickThrough)}>
            {hudBtn("pin-clickthrough", t().pinClickThrough, "ghost", isPassThrough() ? pal().accent : pal().inkSecondary, () => { setHoveredSafe(false); props.onToggleClickThrough?.(); })}
          </If>
          {hudBtn("pin-copy", t().pinCopy, copied() ? "check" : "copy", copied() ? pal().success : pal().inkPrimary, () => void handleCopyPin())}
          {hudBtn("pin-close", t().pinClose, "close", pal().inkPrimary, () => props.onClose())}
        </View>
      </View>
    </View>
  );
}
