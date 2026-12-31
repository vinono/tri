import { Scroll, signal, Text, View } from "nsh";
import { Input, Slider } from "nsh/base";
import { ANNOTATION_COLORS, NUMBER_STYLE_OPTIONS, TOOL_SLIDER_SPEC } from "./annotate";
import { MACOS_EMOJI_CATEGORIES, QUICK_EMOJIS } from "./emojis";
import { getStrings, type Strings } from "./i18n";
import { AppIcon } from "./icons";
import { FONT_MONO, type ThemePalette } from "./theme";
import type { AnnotationTool, MosaicMode, NumberSequenceStyle, ResolvedLanguage, ShapeKind } from "./types";

const SHAPES: readonly ShapeKind[] = ["triangle", "rect", "circle"];

export const NUMBER_SUBBAR_WIDTH = 358;
export const NUMBER_MENU_HEIGHT = 120;
export const EMOJI_PICKER_WIDTH = 304;
export const EMOJI_PICKER_HEIGHT = 276;

const Sep = (p: { pal: () => ThemePalette; mx?: number }) => (
  <View style={{ width: 1, height: 16, backgroundColor: p.pal().borderHairline, marginHorizontal: p.mx ?? 2 }} />
);

const chipStyle = (pal: ThemePalette, active: boolean, w: number | undefined, h = 22) => ({
  ...(w ? { width: w } : { paddingHorizontal: 7 }),
  height: h, borderRadius: 6, justifyContent: "center" as const, alignItems: "center" as const, cursor: "pointer" as const,
  backgroundColor: active ? pal.accentSoft : "transparent",
  borderWidth: 1, borderColor: active ? pal.accentBorder : "transparent",
});

function CompactSlider(p: {
  testID: string;
  label: string;
  min: number;
  max: number;
  step: number;
  value: () => number;
  width: number;
  onChange: (v: number) => void;
  pal: () => ThemePalette;
}) {
  return (
    <Slider
      testID={p.testID}
      accessibilityLabel={p.label}
      min={p.min}
      max={p.max}
      step={p.step}
      value={p.value()}
      onChange={(e) => {
        if (typeof e.value === "number" && Number.isFinite(e.value)) p.onChange(e.value);
      }}
      trackStyle={{ width: p.width, height: 22, justifyContent: "center", cursor: "pointer" }}
      indicatorStyle={{ width: p.width, height: 4, borderRadius: 99, backgroundColor: p.pal().toggleOff }}
      rangeStyle={{ height: 4, borderRadius: 99, backgroundColor: p.pal().accent }}
      thumbStyle={{
        width: 12, height: 12, borderRadius: 99, backgroundColor: p.pal().handleBg,
        borderWidth: 2, borderColor: p.pal().accent, boxShadow: "0 1px 3px rgba(0, 0, 0, 0.28)",
      }}
    />
  );
}

export interface NumberStyleDropdownProps {
  numberStyle: () => NumberSequenceStyle;
  onSelect: (style: NumberSequenceStyle) => void;
  palette: () => ThemePalette;
  strings?: () => Strings;
}

export function NumberStyleDropdown(props: NumberStyleDropdownProps) {
  const pal = () => props.palette();
  const t = () => (props.strings ? props.strings() : getStrings("zh"));
  return (
    <View
      testID="number-style-menu"
      style={{
        width: 100, padding: 4, gap: 2, borderRadius: 11, backgroundColor: pal().surfaceDock,
        borderWidth: 1, borderColor: pal().borderStrong, boxShadow: pal().shadowDock,
      }}
    >
      {NUMBER_STYLE_OPTIONS.map((opt) => {
        const active = () => props.numberStyle() === opt.value;
        return (
          <View
            role="button"
            testID={`number-style-opt-${opt.value}`}
            accessibilityLabel={`${t().numberStyleLabel} ${opt.title}`}
            accessibilityState={{ selected: active() }}
            onPress={() => props.onSelect(opt.value)}
            hoverStyle={{ backgroundColor: pal().surfaceHover }}
            style={{
              height: 26, paddingHorizontal: 8, borderRadius: 6, flexDirection: "row",
              alignItems: "center", justifyContent: "space-between",
              backgroundColor: active() ? pal().accentSoft : "transparent", cursor: "pointer",
            }}
          >
            <Text style={{ fontFamily: FONT_MONO, fontSize: 11, fontWeight: "600", color: active() ? pal().accent : pal().inkPrimary, fontVariant: ["tabular-nums"] }}>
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

export function EmojiPickerPanel(props: EmojiPickerPanelProps) {
  const activeCatId = signal<string>(MACOS_EMOJI_CATEGORIES[0].id);
  const query = signal<string>("");
  const pal = () => props.palette();
  const lang = () => (props.lang ? props.lang() : "zh");
  const t = () => (props.strings ? props.strings() : getStrings(lang()));
  const activeCat = () => MACOS_EMOJI_CATEGORIES.find((c) => c.id === activeCatId()) ?? MACOS_EMOJI_CATEGORIES[0];

  const filteredItems = () => {
    const q = query().trim().toLowerCase();
    if (!q) return activeCat().items;
    return MACOS_EMOJI_CATEGORIES.flatMap((c) =>
      c.items.filter((it) => it.glyph.includes(q) || it.keywords.toLowerCase().includes(q)),
    );
  };

  return (
    <View
      testID="emoji-picker-panel"
      style={{
        width: EMOJI_PICKER_WIDTH, height: EMOJI_PICKER_HEIGHT, padding: 8, gap: 6, borderRadius: 12,
        backgroundColor: pal().surfaceDock, borderWidth: 1, borderColor: pal().borderStrong,
        boxShadow: pal().shadowDock, flexDirection: "column",
      }}
    >
      <Input
        testID="emoji-search-input"
        value={query()}
        placeholder={t().emojiSearchPlaceholder}
        onChange={(e) => query.set(e.value)}
        style={{
          height: 26, paddingHorizontal: 8, borderRadius: 6, backgroundColor: pal().surfaceSubtle,
          borderWidth: 1, borderColor: pal().borderHairline, fontSize: 11.5, color: pal().inkPrimary,
        }}
      />
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 2, paddingBottom: 3, borderBottomWidth: 1, borderColor: pal().borderHairline }}>
        {MACOS_EMOJI_CATEGORIES.map((cat) => {
          const isActive = () => !query().trim() && activeCatId() === cat.id;
          return (
            <View
              role="button"
              testID={`emoji-cat-${cat.id}`}
              accessibilityLabel={lang() === "en" ? cat.labelEn : cat.labelZh}
              onPress={() => { query.set(""); activeCatId.set(cat.id); }}
              hoverStyle={{ backgroundColor: pal().surfaceHover }}
              style={chipStyle(pal(), isActive(), 32, 24)}
            >
              <Text style={{ fontSize: 13 }}>{cat.icon}</Text>
            </View>
          );
        })}
      </View>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 2 }}>
        <Text style={{ fontSize: 10.5, fontWeight: "600", color: pal().inkSecondary }}>
          {query().trim() ? `${t().emojiPickerTitle} (${filteredItems().length})` : lang() === "en" ? activeCat().labelEn : activeCat().labelZh}
        </Text>
      </View>
      <Scroll style={{ flex: 1 }}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 2, paddingBottom: 4 }}>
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
                style={{ width: 30, height: 30, borderRadius: 6, justifyContent: "center", alignItems: "center", cursor: "pointer", backgroundColor: active() ? pal().accentSoft : "transparent" }}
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
  spotlightShape?: () => ShapeKind;
  onChangeSpotlightShape?: (kind: ShapeKind) => void;
  color: () => string;
  onChangeColor: (color: string) => void;
  colors?: () => string[];
  sizeValue: () => number;
  onChangeSizeValue: (val: number) => void;
  numberStyle: () => NumberSequenceStyle;
  onChangeNumberStyle: (style: NumberSequenceStyle) => void;
  numberMenuOpen?: () => boolean;
  onNumberMenuOpenChange?: (open: boolean) => void;
  externalNumberMenu?: boolean;
  mosaicMode?: () => MosaicMode;
  onChangeMosaicMode?: (mode: MosaicMode) => void;
  mosaicRadius?: () => number;
  onChangeMosaicRadius?: (radius: number) => void;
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

export function AnnotationSubBar(props: AnnotationSubBarProps) {
  const internalMenuOpen = signal(false);
  const internalEmojiOpen = signal(false);
  const menuOpen = () => (props.numberMenuOpen ? props.numberMenuOpen() : internalMenuOpen());
  const setMenuOpen = (o: boolean) => (props.onNumberMenuOpenChange ? props.onNumberMenuOpenChange(o) : internalMenuOpen.set(o));
  const emojiOpen = () => (props.emojiPickerOpen ? props.emojiPickerOpen() : internalEmojiOpen());
  const setEmojiOpen = (o: boolean) => (props.onEmojiPickerOpenChange ? props.onEmojiPickerOpenChange(o) : internalEmojiOpen.set(o));

  const pal = () => props.palette();
  const lang = () => (props.lang ? props.lang() : "zh");
  const t = () => (props.strings ? props.strings() : getStrings(lang()));
  const tool = () => props.tool();
  const spec = () => TOOL_SLIDER_SPEC[tool()];
  const isShapeTool = () => tool() === "rect" || tool() === "circle" || tool() === "triangle";
  const showColors = () => tool() !== "mosaic" && tool() !== "spotlight" && tool() !== "emoji";
  const colorPalette = () => {
    const custom = props.colors ? props.colors() : ANNOTATION_COLORS;
    return custom.length === 5 ? custom : ANNOTATION_COLORS;
  };
  const quickEmojiList = () => {
    const list = props.recentEmojis ? props.recentEmojis() : [...QUICK_EMOJIS];
    const base = (list.length > 0 ? list : QUICK_EMOJIS).slice(0, 7);
    const cur = props.selectedEmoji();
    return cur && !base.includes(cur) ? [cur, ...base.slice(0, 6)] : base;
  };
  const curMosaicMode = (): MosaicMode => (props.mosaicMode ? props.mosaicMode() : "mosaic");
  const curMosaicRadius = (): number => (props.mosaicRadius ? props.mosaicRadius() : 0);
  const curSpotlightShape = (): ShapeKind => (props.spotlightShape ? props.spotlightShape() : "rect");
  const formattedVal = () => {
    const v = props.sizeValue();
    const s = spec();
    return `${Number.isInteger(v) ? String(v) : v.toFixed(1)}${s.unit === "px" ? "" : s.unit}`;
  };
  const currentNumOpt = () => NUMBER_STYLE_OPTIONS.find((o) => o.value === props.numberStyle()) ?? NUMBER_STYLE_OPTIONS[0];

  const renderShapeRow = (prefix: string, labelPrefix: string, current: () => ShapeKind, onPick: (k: ShapeKind) => void) => (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
      {SHAPES.map((sk) => {
        const active = () => current() === sk;
        const shapeName = t().shapeNames[sk];
        const a11y = labelPrefix ? (lang() === "en" ? `${labelPrefix} ${shapeName}` : `${labelPrefix}${shapeName}`) : shapeName;
        return (
          <View
            role="button"
            testID={`${prefix}-${sk}`}
            accessibilityLabel={a11y}
            accessibilityState={{ selected: active() }}
            onPress={() => onPick(sk)}
            hoverStyle={{ backgroundColor: pal().surfaceHover }}
            activeStyle={{ scale: 0.9 }}
            style={chipStyle(pal(), active(), 24)}
          >
            <AppIcon name={sk} size={14.5} active={active()} color={active() ? pal().accent : pal().inkPrimary} />
          </View>
        );
      })}
      <Sep pal={pal} />
    </View>
  );

  const monoReadout = (width: number) => ({
    width, fontFamily: FONT_MONO, fontSize: 10.5, fontWeight: "600" as const,
    color: pal().inkPrimary, fontVariant: ["tabular-nums" as const], textAlign: "right" as const,
  });

  return (
    <View style={{ flexDirection: "column", alignItems: "flex-start", gap: 4, pointerEvents: "box-none" }}>
      <View
        testID="capture-subtoolbar"
        style={{
          height: 34, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 9,
          borderRadius: 11, backgroundColor: pal().surfaceDock, borderWidth: 1,
          borderColor: pal().borderStrong, boxShadow: pal().shadowDock,
        }}
      >
        <If when={isShapeTool()}>{renderShapeRow("shape", "", props.shapeKind, props.onChangeShapeKind)}</If>
        <If when={tool() === "spotlight"}>
          {renderShapeRow("spotlight-shape", t().spotlightPrefix, curSpotlightShape, (sk) => props.onChangeSpotlightShape?.(sk))}
        </If>

        <If when={tool() === "mosaic"}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
            {(["mosaic", "blur"] as const).map((m) => {
              const active = () => curMosaicMode() === m;
              const lbl = m === "mosaic" ? t().modeMosaic : t().modeBlur;
              return (
                <View
                  role="button"
                  testID={`mosaic-mode-${m}`}
                  accessibilityLabel={lbl}
                  accessibilityState={{ selected: active() }}
                  onPress={() => props.onChangeMosaicMode?.(m)}
                  hoverStyle={{ backgroundColor: pal().surfaceHover }}
                  style={chipStyle(pal(), active(), undefined)}
                >
                  <Text style={{ fontSize: 11, fontWeight: active() ? "600" : "500", color: active() ? pal().accent : pal().inkPrimary }}>
                    {lbl}
                  </Text>
                </View>
              );
            })}
            <Sep pal={pal} />
          </View>
        </If>

        <If when={tool() === "number"}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <View
              role="button"
              testID="number-style-trigger"
              accessibilityLabel={t().numberStyleLabel}
              accessibilityState={{ expanded: menuOpen() }}
              onPress={() => setMenuOpen(!menuOpen())}
              hoverStyle={{ backgroundColor: pal().surfaceHover }}
              style={{
                width: 68, height: 24, paddingHorizontal: 7, borderRadius: 6, cursor: "pointer",
                backgroundColor: menuOpen() ? pal().accentSoft : pal().surfaceSubtle,
                borderWidth: 1, borderColor: menuOpen() ? pal().accentBorder : pal().borderHairline,
                flexDirection: "row", alignItems: "center", justifyContent: "space-between",
              }}
            >
              <Text style={{ fontFamily: FONT_MONO, fontSize: 10.5, fontWeight: "600", color: pal().inkPrimary, fontVariant: ["tabular-nums"] }}>
                {currentNumOpt().title}
              </Text>
              <Text style={{ fontSize: 9, color: pal().inkMuted }}>{menuOpen() ? "▴" : "▾"}</Text>
            </View>
            <Sep pal={pal} />
          </View>
        </If>

        <If when={tool() === "emoji"}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
            {quickEmojiList().map((em, i) => {
              const active = () => props.selectedEmoji() === em;
              return (
                <View
                  role="button"
                  testID={`emoji-pick-${i}`}
                  accessibilityLabel={`${t().emojiPrefix} ${em}`}
                  onPress={() => { props.onChangeEmoji(em); setEmojiOpen(false); }}
                  hoverStyle={{ backgroundColor: pal().surfaceHover }}
                  activeStyle={{ scale: 0.88 }}
                  style={chipStyle(pal(), active(), 24, 24)}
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
                ...chipStyle(pal(), emojiOpen(), 24, 24),
                backgroundColor: emojiOpen() ? pal().accentSoft : pal().surfaceSubtle,
                borderColor: emojiOpen() ? pal().accentBorder : pal().borderHairline,
              }}
            >
              <AppIcon name="plus" size={13.5} color={emojiOpen() ? pal().accent : pal().inkPrimary} strokeWidth={2.4} />
            </View>
            <Sep pal={pal} mx={3} />
          </View>
        </If>

        <If when={showColors()}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
            {colorPalette().map((c, i) => {
              const selected = () => props.color().toLowerCase() === c.toLowerCase();
              return (
                <View
                  role="button"
                  testID={`annot-color-${i}`}
                  accessibilityLabel={`${t().colorPrefix}: ${t().colorNames[i] ?? c}`}
                  onPress={() => props.onChangeColor(c)}
                  activeStyle={{ scale: 0.85 }}
                  style={{
                    width: 22, height: 22, borderRadius: 6, justifyContent: "center", alignItems: "center",
                    cursor: "pointer", backgroundColor: selected() ? pal().surfaceHover : "transparent",
                  }}
                >
                  <View style={{
                    width: 13.5, height: 13.5, borderRadius: 99, backgroundColor: c,
                    borderWidth: selected() ? 2 : 1, borderColor: selected() ? pal().inkPrimary : "rgba(0, 0, 0, 0.14)",
                    boxShadow: selected() ? "0 1px 4px rgba(0, 0, 0, 0.28)" : undefined,
                  }} />
                </View>
              );
            })}
            <Sep pal={pal} mx={3} />
          </View>
        </If>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <CompactSlider
            testID="annot-size-slider"
            label={t().sliderLabels[tool()] ?? spec().label}
            min={spec().min}
            max={spec().max}
            step={spec().step}
            value={props.sizeValue}
            width={tool() === "mosaic" ? 66 : 86}
            onChange={props.onChangeSizeValue}
            pal={pal}
          />
          <Text testID="annot-size-value" style={monoReadout(26)}>{formattedVal()}</Text>
        </View>

        <If when={tool() === "mosaic"}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 5 }}>
            <Sep pal={pal} mx={1} />
            <AppIcon name="rounded" size={14} color={pal().inkSecondary} />
            <CompactSlider
              testID="mosaic-radius-slider"
              label={t().mosaicRadiusLabel}
              min={0}
              max={32}
              step={2}
              value={curMosaicRadius}
              width={56}
              onChange={(v) => props.onChangeMosaicRadius?.(v)}
              pal={pal}
            />
            <Text testID="mosaic-radius-value" style={monoReadout(20)}>{String(curMosaicRadius())}</Text>
          </View>
        </If>
      </View>

      <If when={!props.externalNumberMenu && tool() === "number" && menuOpen()}>
        <View style={{ marginLeft: 9 }}>
          <NumberStyleDropdown
            numberStyle={props.numberStyle}
            onSelect={(st) => { props.onChangeNumberStyle(st); setMenuOpen(false); }}
            palette={props.palette}
            strings={props.strings}
          />
        </View>
      </If>
      <If when={!props.externalEmojiPicker && tool() === "emoji" && emojiOpen()}>
        <View style={{ marginLeft: 9 }}>
          <EmojiPickerPanel
            selectedEmoji={props.selectedEmoji}
            onSelect={(em) => { props.onChangeEmoji(em); setEmojiOpen(false); }}
            palette={props.palette}
            lang={props.lang}
            strings={props.strings}
          />
        </View>
      </If>
    </View>
  );
}
