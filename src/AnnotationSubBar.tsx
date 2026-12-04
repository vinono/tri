import { Scroll, signal, Text, View } from "nsh";
import { Input, Slider } from "nsh/base";
import {
  ANNOTATION_COLORS,
  NUMBER_STYLE_OPTIONS,
  TOOL_SLIDER_SPEC,
} from "./annotate";
import { MACOS_EMOJI_CATEGORIES, QUICK_EMOJIS } from "./emojis";
import { getStrings, type Strings } from "./i18n";
import { AppIcon } from "./icons";
import { FONT_MONO, type ThemePalette } from "./theme";
import type {
  AnnotationTool,
  MosaicMode,
  NumberSequenceStyle,
  ResolvedLanguage,
  ShapeKind,
} from "./types";

const COLOR_LABELS = ["绯红", "暖橙", "荧光绿", "冰青", "紫罗兰"];

export const NUMBER_SUBBAR_WIDTH = 358;
export const NUMBER_MENU_HEIGHT = 120;
export const EMOJI_PICKER_WIDTH = 304;
export const EMOJI_PICKER_HEIGHT = 276;

export interface NumberStyleDropdownProps {
  numberStyle: () => NumberSequenceStyle;
  onSelect: (style: NumberSequenceStyle) => void;
  palette: () => ThemePalette;
}

/**
 * Self-contained, fixed-geometry inline dropdown menu for 3-item number sequence styles.
 * Avoids native NSPanel/VirtualList cover re-anchoring so hovering never jitters.
 */
export function NumberStyleDropdown(props: NumberStyleDropdownProps) {
  const pal = () => props.palette();
  return (
    <View
      testID="number-style-menu"
      style={{
        width: 98,
        padding: 4,
        gap: 2,
        borderRadius: 9,
        backgroundColor: pal().surfaceDock,
        borderWidth: 1,
        borderColor: pal().borderStrong,
        boxShadow: "0 10px 24px rgba(0, 0, 0, 0.34)",
      }}
    >
      {NUMBER_STYLE_OPTIONS.map((opt) => {
        const active = () => props.numberStyle() === opt.value;
        return (
          <View
            role="button"
            testID={`number-style-opt-${opt.value}`}
            accessibilityLabel={`序号样式 ${opt.title}`}
            accessibilityState={{ selected: active() }}
            onPress={() => props.onSelect(opt.value)}
            hoverStyle={{ backgroundColor: pal().surfaceHover }}
            style={{
              height: 26,
              paddingHorizontal: 8,
              borderRadius: 6,
              flexDirection: "row",
              alignItems: "center",
              justifyContent: "space-between",
              backgroundColor: active() ? pal().accentSoft : "transparent",
              cursor: "pointer",
            }}
          >
            <Text
              style={{
                fontFamily: FONT_MONO,
                fontSize: 11,
                fontWeight: "600",
                color: active() ? pal().accent : pal().inkPrimary,
                fontVariant: ["tabular-nums"],
              }}
            >
              {opt.title}
            </Text>
            <If when={active()}>
              <AppIcon name="check" size={11} color={pal().accent} strokeWidth={2.4} />
            </If>
          </View>
        );
      })}
    </View>
  );
}

export interface EmojiPickerPanelProps {
  selectedEmoji: () => string;
  onSelect: (emoji: string) => void;
  palette: () => ThemePalette;
  lang?: () => ResolvedLanguage;
  strings?: () => Strings;
}

/**
 * Full categorized macOS Emoji Picker panel (8 categories, 400+ emojis, live zh/en search).
 */
export function EmojiPickerPanel(props: EmojiPickerPanelProps) {
  const activeCatId = signal<string>(MACOS_EMOJI_CATEGORIES[0].id);
  const query = signal<string>("");

  const pal = () => props.palette();
  const lang = () => (props.lang ? props.lang() : "zh");
  const t = () => (props.strings ? props.strings() : getStrings(lang()));

  const activeCategory = () =>
    MACOS_EMOJI_CATEGORIES.find((c) => c.id === activeCatId()) ?? MACOS_EMOJI_CATEGORIES[0];

  const filteredItems = () => {
    const q = query().trim().toLowerCase();
    if (!q) return activeCategory().items;
    const out: { glyph: string; keywords: string }[] = [];
    for (const cat of MACOS_EMOJI_CATEGORIES) {
      for (const item of cat.items) {
        if (item.glyph.includes(q) || item.keywords.toLowerCase().includes(q)) {
          out.push(item);
        }
      }
    }
    return out;
  };

  return (
    <View
      testID="emoji-picker-panel"
      style={{
        width: EMOJI_PICKER_WIDTH,
        height: EMOJI_PICKER_HEIGHT,
        padding: 8,
        gap: 6,
        borderRadius: 11,
        backgroundColor: pal().surfaceDock,
        borderWidth: 1,
        borderColor: pal().borderStrong,
        boxShadow: "0 14px 36px rgba(0, 0, 0, 0.42)",
        flexDirection: "column",
      }}
    >
      {/* Search bar */}
      <Input
        testID="emoji-search-input"
        value={query()}
        placeholder={t().emojiSearchPlaceholder}
        onChange={(e) => query.set(e.value)}
        style={{
          height: 26,
          paddingHorizontal: 8,
          borderRadius: 6,
          backgroundColor: pal().surfaceSubtle,
          borderWidth: 1,
          borderColor: pal().borderHairline,
          fontSize: 11.5,
          color: pal().inkPrimary,
        }}
      />

      {/* Category tabs */}
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 2,
          paddingBottom: 3,
          borderBottomWidth: 1,
          borderColor: pal().borderHairline,
        }}
      >
        {MACOS_EMOJI_CATEGORIES.map((cat) => {
          const isActive = () => !query().trim() && activeCatId() === cat.id;
          return (
            <View
              role="button"
              testID={`emoji-cat-${cat.id}`}
              accessibilityLabel={lang() === "en" ? cat.labelEn : cat.labelZh}
              onPress={() => {
                query.set("");
                activeCatId.set(cat.id);
              }}
              hoverStyle={{ backgroundColor: pal().surfaceHover }}
              style={{
                width: 32,
                height: 24,
                borderRadius: 6,
                justifyContent: "center",
                alignItems: "center",
                cursor: "pointer",
                backgroundColor: isActive() ? pal().accentSoft : "transparent",
                borderWidth: 1,
                borderColor: isActive() ? pal().accentBorder : "transparent",
              }}
            >
              <Text style={{ fontSize: 13 }}>{cat.icon}</Text>
            </View>
          );
        })}
      </View>

      {/* Category title / match count */}
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 2 }}>
        <Text style={{ fontSize: 10.5, fontWeight: "600", color: pal().inkSecondary }}>
          {query().trim()
            ? `${t().emojiPickerTitle} (${filteredItems().length})`
            : lang() === "en"
              ? activeCategory().labelEn
              : activeCategory().labelZh}
        </Text>
      </View>

      {/* Scrollable emoji grid */}
      <Scroll style={{ flex: 1 }}>
        <View
          style={{
            flexDirection: "row",
            flexWrap: "wrap",
            gap: 2,
            paddingBottom: 4,
          }}
        >
          {filteredItems().map((item, idx) => {
            const active = () => props.selectedEmoji() === item.glyph;
            return (
              <View
                role="button"
                testID={idx < 12 ? `emoji-grid-item-${idx}` : undefined}
                accessibilityLabel={`Emoji ${item.glyph}`}
                onPress={() => props.onSelect(item.glyph)}
                hoverStyle={{ backgroundColor: pal().surfaceHover }}
                activeStyle={{ scale: 0.88 }}
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: 6,
                  justifyContent: "center",
                  alignItems: "center",
                  cursor: "pointer",
                  backgroundColor: active() ? pal().accentSoft : "transparent",
                }}
              >
                <Text style={{ fontSize: 17 }}>{item.glyph}</Text>
              </View>
            );
          })}
        </View>
      </Scroll>
    </View>
  );
}

export interface AnnotationSubBarProps {
  tool: () => AnnotationTool;
  shapeKind: () => ShapeKind;
  onChangeShapeKind: (kind: ShapeKind) => void;
  /** Spotlight cutout shape (triangle / rect / circle). */
  spotlightShape?: () => ShapeKind;
  onChangeSpotlightShape?: (kind: ShapeKind) => void;
  color: () => string;
  onChangeColor: (color: string) => void;
  /** User's 5 customizable annotation colors (defaults to ANNOTATION_COLORS). */
  colors?: () => string[];
  sizeValue: () => number;
  onChangeSizeValue: (val: number) => void;
  numberStyle: () => NumberSequenceStyle;
  onChangeNumberStyle: (style: NumberSequenceStyle) => void;
  numberMenuOpen?: () => boolean;
  onNumberMenuOpenChange?: (open: boolean) => void;
  /** When true, caller renders `NumberStyleDropdown` in a top-level layer (for edge flip). */
  externalNumberMenu?: boolean;
  /** Mosaic / Gaussian Blur dual mode + corner radius */
  mosaicMode?: () => MosaicMode;
  onChangeMosaicMode?: (mode: MosaicMode) => void;
  mosaicRadius?: () => number;
  onChangeMosaicRadius?: (radius: number) => void;
  /** Quick/recent emojis + full macOS emoji picker toggle */
  selectedEmoji: () => string;
  recentEmojis?: () => string[];
  onChangeEmoji: (emoji: string) => void;
  emojiPickerOpen?: () => boolean;
  onEmojiPickerOpenChange?: (open: boolean) => void;
  externalEmojiPicker?: boolean;
  palette: () => ThemePalette;
  lang?: () => ResolvedLanguage;
  strings?: () => Strings;
}

/**
 * Conditional secondary property bar under the capture toolbar.
 * Uses a unified continuous Slider for every tool's stroke/size/strength,
 * shape selector (triangle/rect/circle), dual-mode mosaic/blur + corner radius,
 * jitter-free inline 3-item number dropdown, and quick/full macOS Emoji picker.
 */
export function AnnotationSubBar(props: AnnotationSubBarProps) {
  const internalMenuOpen = signal<boolean>(false);
  const internalEmojiOpen = signal<boolean>(false);

  const menuOpen = () =>
    props.numberMenuOpen ? props.numberMenuOpen() : internalMenuOpen();
  const setMenuOpen = (open: boolean) => {
    if (props.onNumberMenuOpenChange) {
      props.onNumberMenuOpenChange(open);
    } else {
      internalMenuOpen.set(open);
    }
  };

  const emojiOpen = () =>
    props.emojiPickerOpen ? props.emojiPickerOpen() : internalEmojiOpen();
  const setEmojiOpen = (open: boolean) => {
    if (props.onEmojiPickerOpenChange) {
      props.onEmojiPickerOpenChange(open);
    } else {
      internalEmojiOpen.set(open);
    }
  };

  const pal = () => props.palette();
  const lang = () => (props.lang ? props.lang() : "zh");
  const t = () => (props.strings ? props.strings() : getStrings(lang()));
  const tool = () => props.tool();
  const spec = () => TOOL_SLIDER_SPEC[tool()];
  const isShapeTool = () =>
    tool() === "rect" || tool() === "circle" || tool() === "triangle";
  const showColors = () =>
    tool() !== "mosaic" && tool() !== "spotlight" && tool() !== "emoji";
  const colorPalette = () => {
    const custom = props.colors ? props.colors() : ANNOTATION_COLORS;
    return custom.length === 5 ? custom : ANNOTATION_COLORS;
  };
  const quickEmojiList = () => {
    const list = props.recentEmojis ? props.recentEmojis() : [...QUICK_EMOJIS];
    const base = list.length > 0 ? list.slice(0, 7) : QUICK_EMOJIS.slice(0, 7);
    const cur = props.selectedEmoji();
    if (cur && !base.includes(cur)) {
      return [cur, ...base.slice(0, 6)];
    }
    return base;
  };
  const curMosaicMode = (): MosaicMode => (props.mosaicMode ? props.mosaicMode() : "mosaic");
  const curMosaicRadius = (): number => (props.mosaicRadius ? props.mosaicRadius() : 0);
  const curSpotlightShape = (): ShapeKind =>
    props.spotlightShape ? props.spotlightShape() : "rect";

  const formattedVal = () => {
    const v = props.sizeValue();
    const s = spec();
    const numStr = Number.isInteger(v) ? String(v) : v.toFixed(1);
    const suffix = s.unit === "px" ? "" : s.unit;
    return `${numStr}${suffix}`;
  };

  const currentNumberOption = () =>
    NUMBER_STYLE_OPTIONS.find((o) => o.value === props.numberStyle()) ?? NUMBER_STYLE_OPTIONS[0];

  return (
    <View
      style={{
        flexDirection: "column",
        alignItems: "flex-start",
        gap: 4,
        pointerEvents: "box-none",
      }}
    >
      <View
        testID="capture-subtoolbar"
        style={{
          height: 34,
          flexDirection: "row",
          alignItems: "center",
          gap: 6,
          paddingHorizontal: 9,
          borderRadius: 10,
          backgroundColor: pal().surfaceDock,
          borderWidth: 1,
          borderColor: pal().borderStrong,
          boxShadow: "0 8px 22px rgba(0, 0, 0, 0.30)",
        }}
      >
        {/* Shape kind toggle (Triangle / Rectangle / Circle — echoes △ □ ○ icon) */}
        <If when={isShapeTool()}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
            {(["triangle", "rect", "circle"] as const).map((sk) => {
              const active = () => props.shapeKind() === sk;
              const label = sk === "triangle" ? "三角形" : sk === "rect" ? "矩形" : "圆形";
              return (
                <View
                  role="button"
                  testID={`shape-${sk}`}
                  accessibilityLabel={label}
                  onPress={() => props.onChangeShapeKind(sk)}
                  hoverStyle={{ backgroundColor: pal().surfaceHover }}
                  activeStyle={{ scale: 0.9 }}
                  style={{
                    width: 24,
                    height: 22,
                    borderRadius: 6,
                    justifyContent: "center",
                    alignItems: "center",
                    cursor: "pointer",
                    backgroundColor: active() ? pal().accentSoft : "transparent",
                    borderWidth: 1,
                    borderColor: active() ? pal().accentBorder : "transparent",
                  }}
                >
                  <AppIcon
                    name={sk}
                    size={14.5}
                    active={active()}
                    color={active() ? pal().accent : pal().inkPrimary}
                  />
                </View>
              );
            })}

            <View
              style={{
                width: 1,
                height: 16,
                backgroundColor: pal().borderHairline,
                marginHorizontal: 2,
              }}
            />
          </View>
        </If>

        {/* Spotlight cutout shape toggle (Triangle / Rectangle / Circle — echoes TRI △ □ ○) */}
        <If when={tool() === "spotlight"}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
            {(["triangle", "rect", "circle"] as const).map((sk) => {
              const active = () => curSpotlightShape() === sk;
              const label =
                sk === "triangle"
                  ? "聚光灯三角形"
                  : sk === "rect"
                    ? "聚光灯矩形"
                    : "聚光灯圆形";
              return (
                <View
                  role="button"
                  testID={`spotlight-shape-${sk}`}
                  accessibilityLabel={label}
                  accessibilityState={{ selected: active() }}
                  onPress={() => props.onChangeSpotlightShape?.(sk)}
                  hoverStyle={{ backgroundColor: pal().surfaceHover }}
                  activeStyle={{ scale: 0.9 }}
                  style={{
                    width: 24,
                    height: 22,
                    borderRadius: 6,
                    justifyContent: "center",
                    alignItems: "center",
                    cursor: "pointer",
                    backgroundColor: active() ? pal().accentSoft : "transparent",
                    borderWidth: 1,
                    borderColor: active() ? pal().accentBorder : "transparent",
                  }}
                >
                  <AppIcon
                    name={sk}
                    size={14.5}
                    active={active()}
                    color={active() ? pal().accent : pal().inkPrimary}
                  />
                </View>
              );
            })}

            <View
              style={{
                width: 1,
                height: 16,
                backgroundColor: pal().borderHairline,
                marginHorizontal: 2,
              }}
            />
          </View>
        </If>

        {/* Dual-mode Mosaic / Blur toggle */}
        <If when={tool() === "mosaic"}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
            {(["mosaic", "blur"] as const).map((m) => {
              const active = () => curMosaicMode() === m;
              return (
                <View
                  role="button"
                  testID={`mosaic-mode-${m}`}
                  accessibilityLabel={m === "mosaic" ? t().modeMosaic : t().modeBlur}
                  accessibilityState={{ selected: active() }}
                  onPress={() => props.onChangeMosaicMode?.(m)}
                  hoverStyle={{ backgroundColor: pal().surfaceHover }}
                  style={{
                    height: 22,
                    paddingHorizontal: 7,
                    borderRadius: 6,
                    justifyContent: "center",
                    alignItems: "center",
                    cursor: "pointer",
                    backgroundColor: active() ? pal().accentSoft : "transparent",
                    borderWidth: 1,
                    borderColor: active() ? pal().accentBorder : "transparent",
                  }}
                >
                  <Text
                    style={{
                      fontSize: 11,
                      fontWeight: active() ? "600" : "500",
                      color: active() ? pal().accent : pal().inkPrimary,
                    }}
                  >
                    {m === "mosaic" ? t().modeMosaic : t().modeBlur}
                  </Text>
                </View>
              );
            })}

            <View
              style={{
                width: 1,
                height: 16,
                backgroundColor: pal().borderHairline,
                marginHorizontal: 2,
              }}
            />
          </View>
        </If>

        {/* Number sequence style trigger (1 2 3 / a b c / A B C / Ⅰ Ⅱ Ⅲ) */}
        <If when={tool() === "number"}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <View
              role="button"
              testID="number-style-trigger"
              accessibilityLabel="序号样式"
              accessibilityState={{ expanded: menuOpen() }}
              onPress={() => setMenuOpen(!menuOpen())}
              hoverStyle={{ backgroundColor: pal().surfaceHover }}
              style={{
                width: 68,
                height: 24,
                paddingHorizontal: 7,
                borderRadius: 6,
                backgroundColor: menuOpen() ? pal().accentSoft : pal().surfaceSubtle,
                borderWidth: 1,
                borderColor: menuOpen() ? pal().accentBorder : pal().borderHairline,
                flexDirection: "row",
                alignItems: "center",
                justifyContent: "space-between",
                cursor: "pointer",
              }}
            >
              <Text
                style={{
                  fontFamily: FONT_MONO,
                  fontSize: 10.5,
                  fontWeight: "600",
                  color: pal().inkPrimary,
                  fontVariant: ["tabular-nums"],
                }}
              >
                {currentNumberOption().title}
              </Text>
              <Text style={{ fontSize: 9, color: pal().inkMuted }}>
                {menuOpen() ? "▴" : "▾"}
              </Text>
            </View>

            <View
              style={{
                width: 1,
                height: 16,
                backgroundColor: pal().borderHairline,
                marginHorizontal: 2,
              }}
            />
          </View>
        </If>

        {/* Quick/recent Emoji sticker row + "+" full macOS Emoji Picker button */}
        <If when={tool() === "emoji"}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
            {quickEmojiList().map((em, i) => {
              const active = () => props.selectedEmoji() === em;
              return (
                <View
                  role="button"
                  testID={`emoji-pick-${i}`}
                  accessibilityLabel={`表情 ${em}`}
                  onPress={() => {
                    props.onChangeEmoji(em);
                    setEmojiOpen(false);
                  }}
                  hoverStyle={{ backgroundColor: pal().surfaceHover }}
                  activeStyle={{ scale: 0.88 }}
                  style={{
                    width: 24,
                    height: 24,
                    borderRadius: 6,
                    justifyContent: "center",
                    alignItems: "center",
                    cursor: "pointer",
                    backgroundColor: active() ? pal().accentSoft : "transparent",
                    borderWidth: 1,
                    borderColor: active() ? pal().accentBorder : "transparent",
                  }}
                >
                  <Text style={{ fontSize: 14 }}>{em}</Text>
                </View>
              );
            })}

            <View
              role="button"
              testID="emoji-picker-open"
              accessibilityLabel={t().emojiMoreLabel}
              accessibilityState={{ expanded: emojiOpen() }}
              onPress={() => setEmojiOpen(!emojiOpen())}
              hoverStyle={{ backgroundColor: pal().surfaceHover }}
              activeStyle={{ scale: 0.9 }}
              style={{
                width: 24,
                height: 24,
                borderRadius: 6,
                justifyContent: "center",
                alignItems: "center",
                cursor: "pointer",
                backgroundColor: emojiOpen() ? pal().accentSoft : pal().surfaceSubtle,
                borderWidth: 1,
                borderColor: emojiOpen() ? pal().accentBorder : pal().borderHairline,
              }}
            >
              <AppIcon
                name="plus"
                size={13.5}
                color={emojiOpen() ? pal().accent : pal().inkPrimary}
                strokeWidth={2.4}
              />
            </View>

            <View
              style={{
                width: 1,
                height: 16,
                backgroundColor: pal().borderHairline,
                marginHorizontal: 3,
              }}
            />
          </View>
        </If>

        {/* User-customizable 5 Color swatches */}
        <If when={showColors()}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
            {colorPalette().map((c, i) => (
              <View
                role="button"
                testID={`annot-color-${i}`}
                accessibilityLabel={`颜色: ${COLOR_LABELS[i] ?? c}`}
                onPress={() => props.onChangeColor(c)}
                activeStyle={{ scale: 0.85 }}
                style={{
                  width: 22,
                  height: 22,
                  borderRadius: 6,
                  justifyContent: "center",
                  alignItems: "center",
                  cursor: "pointer",
                  backgroundColor:
                    props.color().toLowerCase() === c.toLowerCase()
                      ? pal().surfaceHover
                      : "transparent",
                }}
              >
                <View
                  style={{
                    width: 13,
                    height: 13,
                    borderRadius: 99,
                    backgroundColor: c,
                    borderWidth: props.color().toLowerCase() === c.toLowerCase() ? 2 : 0,
                    borderColor: pal().inkPrimary,
                  }}
                />
              </View>
            ))}

            <View
              style={{
                width: 1,
                height: 16,
                backgroundColor: pal().borderHairline,
                marginHorizontal: 3,
              }}
            />
          </View>
        </If>

        {/* Global unified continuous Slider for width / size / strength (numeric readout only) */}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <Slider
            testID="annot-size-slider"
            accessibilityLabel={spec().label}
            min={spec().min}
            max={spec().max}
            step={spec().step}
            value={props.sizeValue()}
            onChange={(e) => {
              if (typeof e.value === "number" && Number.isFinite(e.value)) {
                props.onChangeSizeValue(e.value);
              }
            }}
            trackStyle={{
              width: tool() === "mosaic" ? 66 : 86,
              height: 22,
              justifyContent: "center",
              cursor: "pointer",
            }}
            indicatorStyle={{
              width: tool() === "mosaic" ? 66 : 86,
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
              width: 12,
              height: 12,
              borderRadius: 99,
              backgroundColor: pal().handleBg,
              borderWidth: 2,
              borderColor: pal().accent,
            }}
          />
          <Text
            testID="annot-size-value"
            style={{
              width: 26,
              fontFamily: FONT_MONO,
              fontSize: 10.5,
              fontWeight: "600",
              color: pal().inkPrimary,
              fontVariant: ["tabular-nums"],
              textAlign: "right",
            }}
          >
            {formattedVal()}
          </Text>
        </View>

        {/* Mosaic / Blur corner radius slider */}
        <If when={tool() === "mosaic"}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
            <View
              style={{
                width: 1,
                height: 16,
                backgroundColor: pal().borderHairline,
                marginHorizontal: 1,
              }}
            />
            <AppIcon name="rounded" size={14} color={pal().inkSecondary} />
            <Slider
              testID="mosaic-radius-slider"
              accessibilityLabel="打码圆角"
              min={0}
              max={32}
              step={2}
              value={curMosaicRadius()}
              onChange={(e) => {
                if (typeof e.value === "number" && Number.isFinite(e.value)) {
                  props.onChangeMosaicRadius?.(e.value);
                }
              }}
              trackStyle={{
                width: 56,
                height: 22,
                justifyContent: "center",
                cursor: "pointer",
              }}
              indicatorStyle={{
                width: 56,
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
                width: 12,
                height: 12,
                borderRadius: 99,
                backgroundColor: pal().handleBg,
                borderWidth: 2,
                borderColor: pal().accent,
              }}
            />
            <Text
              testID="mosaic-radius-value"
              style={{
                width: 20,
                fontFamily: FONT_MONO,
                fontSize: 10.5,
                fontWeight: "600",
                color: pal().inkPrimary,
                fontVariant: ["tabular-nums"],
                textAlign: "right",
              }}
            >
              {String(curMosaicRadius())}
            </Text>
          </View>
        </If>
      </View>

      {/* Inline jitter-free dropdown list (used when caller doesn't mount externally) */}
      <If when={!props.externalNumberMenu && tool() === "number" && menuOpen()}>
        <View style={{ marginLeft: 9 }}>
          <NumberStyleDropdown
            numberStyle={props.numberStyle}
            onSelect={(st) => {
              props.onChangeNumberStyle(st);
              setMenuOpen(false);
            }}
            palette={props.palette}
          />
        </View>
      </If>

      {/* Inline full Emoji picker (used when caller doesn't mount externally) */}
      <If when={!props.externalEmojiPicker && tool() === "emoji" && emojiOpen()}>
        <View style={{ marginLeft: 9 }}>
          <EmojiPickerPanel
            selectedEmoji={props.selectedEmoji}
            onSelect={(em) => {
              props.onChangeEmoji(em);
              setEmojiOpen(false);
            }}
            palette={props.palette}
            lang={props.lang}
            strings={props.strings}
          />
        </View>
      </If>
    </View>
  );
}
