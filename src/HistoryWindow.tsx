import { effect, Image, keymap, linkedSignal, Scroll, Text, View } from "nsh";
import { getStrings, type Strings } from "./i18n";
import { AppIcon, type IconName } from "./icons";
import { FONT_MONO, type ThemePalette } from "./theme";
import type { CaptureHistoryItem } from "./types";

export interface HistoryWindowProps {
  items: () => CaptureHistoryItem[];
  palette: () => ThemePalette;
  strings?: () => Strings;
  onCopyItem: (item: CaptureHistoryItem) => void | Promise<void>;
  onPinItem: (item: CaptureHistoryItem) => void | Promise<void>;
  onRevealItem: (item: CaptureHistoryItem) => void;
  onDeleteItem: (id: string) => void;
  onClearAll: () => void;
  onHoverItem?: (item: CaptureHistoryItem | null, anchorY?: number) => void;
  onClose: () => void;
}

export const HISTORY_WIN_PAD = 12;
export const HISTORY_CARD_WIDTH = 440;
export const HISTORY_CARD_HEIGHT = 500;
export const HISTORY_WIN_WIDTH = HISTORY_CARD_WIDTH + HISTORY_WIN_PAD * 2;
export const HISTORY_WIN_HEIGHT = HISTORY_CARD_HEIGHT + HISTORY_WIN_PAD * 2;

export const HISTORY_PREVIEW_PAD = 10;
export const HISTORY_PREVIEW_CARD_W = 304;
export const HISTORY_PREVIEW_CARD_H = 268;
export const HISTORY_PREVIEW_WIN_WIDTH = HISTORY_PREVIEW_CARD_W + HISTORY_PREVIEW_PAD * 2;
export const HISTORY_PREVIEW_WIN_HEIGHT = HISTORY_PREVIEW_CARD_H + HISTORY_PREVIEW_PAD * 2;

function previewBoxFor(w: number, h: number, maxW = 280, maxH = 212) {
  const sw = Math.max(1, w), sh = Math.max(1, h), scale = Math.min(maxW / sw, maxH / sh, 1);
  return { width: Math.max(84, Math.round(sw * scale)), height: Math.max(54, Math.round(sh * scale)) };
}

function formatRelativeTime(createdAt: number, t: Strings): string {
  const sec = Math.max(0, Math.floor((Date.now() - createdAt) / 1000));
  if (sec < 60) return t.justNow;
  const mins = Math.floor(sec / 60);
  if (mins < 60) return t.minutesAgo(mins);
  const hrs = Math.floor(mins / 60);
  return hrs < 24 ? t.hoursAgo(hrs) : t.daysAgo(Math.floor(hrs / 24));
}

const kindBadgeLabel = (kind: CaptureHistoryItem["kind"], t: Strings) =>
  kind === "scroll" ? t.kindScroll : kind === "gif" ? t.kindGif : t.kindPng;

const kindBadge = (kind: CaptureHistoryItem["kind"], t: Strings, pal: ThemePalette, playingGif = false) => {
  const label = kindBadgeLabel(kind, t);
  const colors =
    kind === "scroll"
      ? { bg: "rgba(52, 199, 89, 0.14)", border: "rgba(52, 199, 89, 0.34)", fg: pal.success }
      : kind === "gif"
        ? { bg: "rgba(255, 107, 157, 0.14)", border: "rgba(255, 107, 157, 0.34)", fg: pal.isLight ? "#d63384" : "#ff79c6" }
        : { bg: pal.accentSoft, border: pal.accentBorder, fg: pal.accent };
  return (
    <View style={{
      flexDirection: "row", alignItems: "center", gap: 4,
      paddingHorizontal: 5.5, paddingVertical: 1.5, borderRadius: 4.5,
      backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border,
    }}>
      <If when={playingGif}>
        <View style={{ width: 5, height: 5, borderRadius: 99, backgroundColor: colors.fg }} />
      </If>
      <Text style={{ fontFamily: FONT_MONO, fontSize: 9.5, fontWeight: "700", color: colors.fg }}>{label}</Text>
    </View>
  );
};

export function HistoryPreviewWindow(props: {
  item: () => CaptureHistoryItem | null;
  palette: () => ThemePalette;
  strings?: () => Strings;
}) {
  const pal = () => props.palette();
  const t = () => (props.strings ? props.strings() : getStrings("zh"));
  const cur = () => props.item();
  const box = () => { const it = cur(); return it ? previewBoxFor(it.width, it.height) : { width: 84, height: 54 }; };

  // Dwell 120ms before decoding animated GIF frames so quick mouse sweeps cost zero extra RAM/CPU.
  const playGifId = linkedSignal<string | null>(() => {
    props.item();
    return null;
  });
  let gifDwellTimer: ReturnType<typeof setTimeout> | null = null;
  effect(() => {
    const it = props.item();
    if (gifDwellTimer) { clearTimeout(gifDwellTimer); gifDwellTimer = null; }
    if (it && it.kind === "gif" && it.fileUrl) {
      const targetId = it.id;
      gifDwellTimer = setTimeout(() => {
        gifDwellTimer = null;
        if (props.item()?.id === targetId) playGifId.set(targetId);
      }, 120);
    }
    return () => { if (gifDwellTimer) { clearTimeout(gifDwellTimer); gifDwellTimer = null; } };
  });

  const isPlayingGif = () => {
    const it = cur();
    return Boolean(it && it.kind === "gif" && it.fileUrl && playGifId() === it.id);
  };
  const previewSrc = () => {
    const it = cur();
    if (!it) return "";
    if (it.kind === "gif" && playGifId() === it.id && it.fileUrl) return it.fileUrl;
    return it.thumbUrl ?? it.fileUrl ?? "";
  };

  return (
    <View style={{ width: HISTORY_PREVIEW_WIN_WIDTH, height: HISTORY_PREVIEW_WIN_HEIGHT, padding: HISTORY_PREVIEW_PAD, justifyContent: "center", alignItems: "center", backgroundColor: "transparent", pointerEvents: "none" }}>
      <If when={cur() !== null}>
        <View
          testID={cur() ? `history-preview-${cur()!.id}` : "history-preview-empty"}
          style={{
            width: HISTORY_PREVIEW_CARD_W, padding: 10, borderRadius: 13, backgroundColor: pal().surfaceDock,
            borderWidth: 1, borderColor: pal().borderStrong, boxShadow: pal().shadowDock, gap: 8, alignItems: "center",
          }}
        >
          <View style={{ width: box().width, height: box().height, borderRadius: 8, overflow: "hidden", backgroundColor: pal().surfaceSubtle, borderWidth: 1, borderColor: pal().borderHairline, alignItems: "center", justifyContent: "center" }}>
            <Image
              src={previewSrc()}
              placeholder={cur()?.thumbUrl}
              fadeDuration={0}
              style={{ width: box().width, height: box().height, objectFit: "contain" }}
            />
          </View>
          <View style={{ width: "100%", flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
              {cur() ? kindBadge(cur()!.kind, t(), pal(), isPlayingGif()) : null}
              <Text style={{ fontSize: 11.5, fontWeight: "600", color: pal().inkPrimary }}>{cur()?.label ?? ""}</Text>
            </View>
            <Text style={{ fontFamily: FONT_MONO, fontSize: 10.5, color: pal().inkSecondary, fontVariant: ["tabular-nums"] }}>
              {cur() ? `${cur()!.width} × ${cur()!.height}` : ""}
            </Text>
          </View>
        </View>
      </If>
    </View>
  );
}

export function HistoryWindow(props: HistoryWindowProps) {
  const pal = () => props.palette();
  const t = () => (props.strings ? props.strings() : getStrings("zh"));
  keymap.bind("escape", () => props.onClose(), { when: "always" });

  const iconBtn = (testID: string, label: string, icon: IconName, color: string, onPress: () => void) => (
    <View
      role="button"
      testID={testID}
      accessibilityLabel={label}
      onPress={onPress}
      hoverStyle={{ backgroundColor: pal().surfaceHover }}
      activeStyle={{ scale: 0.92 }}
      style={{ width: 28, height: 28, borderRadius: 7, justifyContent: "center", alignItems: "center", cursor: "pointer" }}
    >
      <AppIcon name={icon} size={14.5} color={color} />
    </View>
  );

  return (
    <View onMouseLeave={() => props.onHoverItem?.(null)} style={{ width: HISTORY_WIN_WIDTH, height: HISTORY_WIN_HEIGHT, padding: HISTORY_WIN_PAD, backgroundColor: "transparent" }}>
      <View
        testID="history-window"
        style={{
          width: HISTORY_CARD_WIDTH, height: HISTORY_CARD_HEIGHT, borderRadius: 14, backgroundColor: pal().surfaceWindow,
          borderWidth: 1, borderColor: pal().borderStrong, boxShadow: pal().shadowDock,
          flexDirection: "column", overflow: "hidden",
        }}
      >
        <View
          desktop={{ windowDrag: true }}
          onMouseEnter={() => props.onHoverItem?.(null)}
          style={{
            height: 46, paddingHorizontal: 14, backgroundColor: pal().surfaceTitlebar,
            borderBottomWidth: 1, borderBottomColor: pal().borderHairline,
            flexDirection: "row", alignItems: "center", justifyContent: "space-between",
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <View style={{
              width: 24, height: 24, borderRadius: 7, backgroundColor: pal().accentSoft,
              borderWidth: 1, borderColor: pal().accentBorder, justifyContent: "center", alignItems: "center",
            }}>
              <AppIcon name="history" size={13.5} color={pal().accent} />
            </View>
            <Text style={{ fontSize: 13, fontWeight: "700", color: pal().inkPrimary }}>{t().historyTitle}</Text>
            <View style={{ paddingHorizontal: 6.5, paddingVertical: 1.5, borderRadius: 99, backgroundColor: pal().surfaceSubtle, borderWidth: 1, borderColor: pal().borderHairline }}>
              <Text style={{ fontFamily: FONT_MONO, fontSize: 10, fontWeight: "600", color: pal().inkSecondary, fontVariant: ["tabular-nums"] }}>
                {`${props.items().length} / 20`}
              </Text>
            </View>
          </View>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <If when={props.items().length > 0}>
              <View
                role="button" testID="history-clear-all" accessibilityLabel={t().btnClear} onPress={() => props.onClearAll()}
                hoverStyle={{ backgroundColor: pal().surfaceHover }} activeStyle={{ scale: 0.95 }}
                style={{ height: 26, paddingHorizontal: 8, borderRadius: 6, flexDirection: "row", alignItems: "center", gap: 4, cursor: "pointer" }}
              >
                <AppIcon name="trash" size={13} color={pal().inkSecondary} />
                <Text style={{ fontSize: 11, fontWeight: "500", color: pal().inkSecondary }}>{t().btnClear}</Text>
              </View>
            </If>
            <View
              role="button" testID="history-close-btn" accessibilityLabel={t().aboutClose} onPress={() => props.onClose()}
              hoverStyle={{ backgroundColor: pal().surfaceHover }} activeStyle={{ scale: 0.92 }}
              style={{ width: 26, height: 26, borderRadius: 6, justifyContent: "center", alignItems: "center", cursor: "pointer" }}
            >
              <AppIcon name="close" size={13} color={pal().inkSecondary} />
            </View>
          </View>
        </View>

        <Scroll onMouseLeave={() => props.onHoverItem?.(null)} style={{ flex: 1, padding: 10 }}>
          <If when={props.items().length === 0}>
            <View style={{ height: 400, justifyContent: "center", alignItems: "center", paddingHorizontal: 28, gap: 10 }}>
              <View style={{
                width: 48, height: 48, borderRadius: 14, backgroundColor: pal().surfaceSubtle,
                borderWidth: 1, borderColor: pal().borderHairline, justifyContent: "center", alignItems: "center",
              }}>
                <AppIcon name="history" size={22} color={pal().inkMuted} />
              </View>
              <Text style={{ fontSize: 13.5, fontWeight: "600", color: pal().inkSecondary }}>{t().historyEmpty}</Text>
              <Text style={{ fontSize: 11.5, color: pal().inkMuted, textAlign: "center" }}>{t().historyEmptyHint}</Text>
            </View>
          </If>
          <If when={props.items().length > 0}>
            <View style={{ gap: 7 }}>
              {props.items().map((item) => (
                <View
                  testID={`history-item-${item.id}`}
                  onMouseEnter={(e) => props.onHoverItem?.(item, e.pagePosition.y)}
                  hoverStyle={{ backgroundColor: pal().surfaceHover, borderColor: pal().borderStrong }}
                  style={{
                    flexDirection: "row", alignItems: "center", gap: 10, padding: 8, borderRadius: 10,
                    backgroundColor: pal().surfaceSubtle, borderWidth: 1, borderColor: pal().borderHairline,
                  }}
                >
                  <View testID={`history-preview-trigger-${item.id}`} style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: 10 }}>
                    <View style={{ width: 74, height: 48, borderRadius: 7, overflow: "hidden", backgroundColor: pal().surfaceTitlebar, borderWidth: 1, borderColor: pal().borderHairline, justifyContent: "center", alignItems: "center" }}>
                      <Image src={item.thumbUrl ?? item.fileUrl} fadeDuration={0} style={{ width: 74, height: 48, objectFit: "cover" }} />
                    </View>
                    <View style={{ flex: 1, gap: 3.5 }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                        {kindBadge(item.kind, t(), pal())}
                        <Text style={{ fontSize: 12, fontWeight: "600", color: pal().inkPrimary }}>{item.label}</Text>
                      </View>
                      <Text style={{ fontFamily: FONT_MONO, fontSize: 10.5, color: pal().inkMuted, fontVariant: ["tabular-nums"] }}>
                        {`${item.width} × ${item.height} · ${formatRelativeTime(item.createdAt, t())}`}
                      </Text>
                    </View>
                  </View>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
                    {iconBtn(`history-copy-${item.id}`, t().toolbarTips.copy, "copy", pal().inkPrimary, () => void props.onCopyItem(item))}
                    <If when={item.kind !== "gif"}>
                      {iconBtn(`history-pin-${item.id}`, t().toolbarLabels.pin, "pin", pal().inkPrimary, () => void props.onPinItem(item))}
                    </If>
                    {iconBtn(`history-reveal-${item.id}`, t().btnOpen, "folder", pal().inkSecondary, () => props.onRevealItem(item))}
                    {iconBtn(`history-delete-${item.id}`, "Delete", "trash", pal().inkMuted, () => props.onDeleteItem(item.id))}
                  </View>
                </View>
              ))}
            </View>
          </If>
        </Scroll>
      </View>
    </View>
  );
}
