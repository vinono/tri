import { Image, keymap, Scroll, Text, View } from "nsh";
import { getStrings, type Strings } from "./i18n";
import { AppIcon } from "./icons";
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
  onHoverItem?: (item: CaptureHistoryItem | null) => void;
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

function previewBoxFor(w: number, h: number, maxW = 280, maxH = 212): { width: number; height: number } {
  const sw = Math.max(1, w);
  const sh = Math.max(1, h);
  const scale = Math.min(maxW / sw, maxH / sh, 1);
  return {
    width: Math.max(84, Math.round(sw * scale)),
    height: Math.max(54, Math.round(sh * scale)),
  };
}

function formatRelativeTime(createdAt: number, t: Strings): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - createdAt) / 1000));
  if (diffSec < 60) return t.justNow;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return t.minutesAgo(mins);
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return t.hoursAgo(hrs);
  return t.daysAgo(Math.floor(hrs / 24));
}

function kindBadgeLabel(kind: CaptureHistoryItem["kind"], t: Strings): string {
  if (kind === "scroll") return t.kindScroll;
  if (kind === "gif") return t.kindGif;
  return t.kindPng;
}

/**
 * Click-through left-side floating preview card for hovered history entries.
 * Rendered in a companion overlay window to the left of HistoryWindow so it never
 * obstructs scrolling down through the history list.
 */
export function HistoryPreviewWindow(props: {
  item: () => CaptureHistoryItem | null;
  palette: () => ThemePalette;
  strings?: () => Strings;
}) {
  const pal = () => props.palette();
  const t = () => (props.strings ? props.strings() : getStrings("zh"));

  return (
    <View
      style={{
        width: HISTORY_PREVIEW_WIN_WIDTH,
        height: HISTORY_PREVIEW_WIN_HEIGHT,
        padding: HISTORY_PREVIEW_PAD,
        justifyContent: "center",
        alignItems: "center",
        backgroundColor: "transparent",
        pointerEvents: "none",
      }}
    >
      <If when={props.item() !== null}>
        {() => {
          const it = props.item()!;
          const box = previewBoxFor(it.width, it.height);
          return (
            <View
              testID={`history-preview-${it.id}`}
              style={{
                width: HISTORY_PREVIEW_CARD_W,
                padding: 10,
                borderRadius: 12,
                backgroundColor: pal().surfaceDock,
                borderWidth: 1,
                borderColor: pal().borderStrong,
                boxShadow: "0 12px 30px rgba(0, 0, 0, 0.36)",
                gap: 8,
                alignItems: "center",
              }}
            >
              <View
                style={{
                  width: box.width,
                  height: box.height,
                  borderRadius: 7,
                  overflow: "hidden",
                  backgroundColor: pal().surfaceSubtle,
                  borderWidth: 1,
                  borderColor: pal().borderHairline,
                  alignItems: "center",
                  justifyContent: "center",
                }}
              >
                <Image
                  src={it.fileUrl}
                  fadeDuration={0}
                  style={{
                    width: box.width,
                    height: box.height,
                    objectFit: "contain",
                  }}
                />
              </View>
              <View
                style={{
                  width: "100%",
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 8,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <View
                    style={{
                      paddingHorizontal: 5,
                      paddingVertical: 1,
                      borderRadius: 4,
                      backgroundColor: pal().accentSoft,
                      borderWidth: 1,
                      borderColor: pal().accentBorder,
                    }}
                  >
                    <Text style={{ fontSize: 9.5, fontWeight: "700", color: pal().accent }}>
                      {kindBadgeLabel(it.kind, t())}
                    </Text>
                  </View>
                  <Text style={{ fontSize: 11.5, fontWeight: "600", color: pal().inkPrimary }}>
                    {it.label}
                  </Text>
                </View>
                <Text
                  style={{
                    fontFamily: FONT_MONO,
                    fontSize: 10.5,
                    color: pal().inkSecondary,
                    fontVariant: ["tabular-nums"],
                  }}
                >
                  {`${it.width} × ${it.height}`}
                </Text>
              </View>
            </View>
          );
        }}
      </If>
    </View>
  );
}

/**
 * Pure-local floating capture history drawer (⌘⇧H / tray single item).
 * Hover previews float to the LEFT of the drawer so downward scrolling is never obstructed.
 */
export function HistoryWindow(props: HistoryWindowProps) {
  const pal = () => props.palette();
  const t = () => (props.strings ? props.strings() : getStrings("zh"));

  keymap.bind("escape", () => props.onClose(), { when: "always" });

  return (
    <View
      onMouseLeave={() => props.onHoverItem?.(null)}
      style={{
        width: HISTORY_WIN_WIDTH,
        height: HISTORY_WIN_HEIGHT,
        padding: HISTORY_WIN_PAD,
        backgroundColor: "transparent",
      }}
    >
      <View
        testID="history-window"
        style={{
          width: HISTORY_CARD_WIDTH,
          height: HISTORY_CARD_HEIGHT,
          borderRadius: 14,
          backgroundColor: pal().surfaceWindow,
          borderWidth: 1,
          borderColor: pal().borderStrong,
          boxShadow: "0 12px 32px rgba(0, 0, 0, 0.34)",
          flexDirection: "column",
          overflow: "hidden",
        }}
      >
        {/* Top draggable header */}
        <View
          desktop={{ windowDrag: true }}
          onMouseEnter={() => props.onHoverItem?.(null)}
          style={{
            height: 44,
            paddingHorizontal: 14,
            backgroundColor: pal().surfaceTitlebar,
            borderBottomWidth: 1,
            borderBottomColor: pal().borderHairline,
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <AppIcon name="history" size={16} color={pal().accent} />
            <Text style={{ fontSize: 13, fontWeight: "700", color: pal().inkPrimary }}>
              {t().historyTitle}
            </Text>
            <Text
              style={{
                fontFamily: FONT_MONO,
                fontSize: 10.5,
                color: pal().inkMuted,
                fontVariant: ["tabular-nums"],
              }}
            >
              {`${props.items().length} / 20`}
            </Text>
          </View>

          <View style={{ flexDirection: "row", alignItems: "center", gap: 4 }}>
            <If when={props.items().length > 0}>
              <View
                role="button"
                testID="history-clear-all"
                accessibilityLabel={t().btnClear}
                onPress={() => props.onClearAll()}
                hoverStyle={{ backgroundColor: pal().surfaceHover }}
                activeStyle={{ scale: 0.95 }}
                style={{
                  height: 26,
                  paddingHorizontal: 8,
                  borderRadius: 6,
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 4,
                  cursor: "pointer",
                }}
              >
                <AppIcon name="trash" size={13} color={pal().inkSecondary} />
                <Text style={{ fontSize: 11, fontWeight: "500", color: pal().inkSecondary }}>
                  {t().btnClear}
                </Text>
              </View>
            </If>

            <View
              role="button"
              testID="history-close-btn"
              accessibilityLabel={t().aboutClose}
              onPress={() => props.onClose()}
              hoverStyle={{ backgroundColor: pal().surfaceHover }}
              activeStyle={{ scale: 0.92 }}
              style={{
                width: 26,
                height: 26,
                borderRadius: 6,
                justifyContent: "center",
                alignItems: "center",
                cursor: "pointer",
              }}
            >
              <AppIcon name="close" size={13} color={pal().inkSecondary} />
            </View>
          </View>
        </View>

        {/* Scrollable history list */}
        <Scroll
          onMouseLeave={() => props.onHoverItem?.(null)}
          style={{ flex: 1, padding: 10 }}
        >
          <If when={props.items().length === 0}>
            <View
              style={{
                height: 400,
                justifyContent: "center",
                alignItems: "center",
                paddingHorizontal: 24,
                gap: 8,
              }}
            >
              <AppIcon name="history" size={26} color={pal().inkMuted} />
              <Text style={{ fontSize: 13, fontWeight: "600", color: pal().inkSecondary }}>
                {t().historyEmpty}
              </Text>
              <Text
                style={{
                  fontSize: 11.5,
                  color: pal().inkMuted,
                  textAlign: "center",
                }}
              >
                {t().historyEmptyHint}
              </Text>
            </View>
          </If>

          <If when={props.items().length > 0}>
            <View style={{ gap: 7 }}>
              {props.items().map((item) => (
                <View
                  testID={`history-item-${item.id}`}
                  onMouseEnter={() => props.onHoverItem?.(item)}
                  hoverStyle={{
                    backgroundColor: pal().surfaceHover,
                    borderColor: pal().borderStrong,
                  }}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    gap: 10,
                    padding: 8,
                    borderRadius: 10,
                    backgroundColor: pal().surfaceSubtle,
                    borderWidth: 1,
                    borderColor: pal().borderHairline,
                  }}
                >
                  {/* Thumbnail + Metadata */}
                  <View
                    testID={`history-preview-trigger-${item.id}`}
                    style={{
                      flex: 1,
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 10,
                    }}
                  >
                    <View
                      style={{
                        width: 74,
                        height: 48,
                        borderRadius: 6,
                        overflow: "hidden",
                        backgroundColor: pal().surfaceTitlebar,
                        borderWidth: 1,
                        borderColor: pal().borderHairline,
                        justifyContent: "center",
                        alignItems: "center",
                      }}
                    >
                      <Image
                        src={item.fileUrl}
                        fadeDuration={0}
                        style={{
                          width: 74,
                          height: 48,
                          objectFit: "cover",
                        }}
                      />
                    </View>

                    <View style={{ flex: 1, gap: 3 }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                        <View
                          style={{
                            paddingHorizontal: 5,
                            paddingVertical: 1,
                            borderRadius: 4,
                            backgroundColor: pal().accentSoft,
                            borderWidth: 1,
                            borderColor: pal().accentBorder,
                          }}
                        >
                          <Text style={{ fontSize: 9.5, fontWeight: "700", color: pal().accent }}>
                            {kindBadgeLabel(item.kind, t())}
                          </Text>
                        </View>
                        <Text
                          style={{
                            fontSize: 12,
                            fontWeight: "600",
                            color: pal().inkPrimary,
                          }}
                        >
                          {item.label}
                        </Text>
                      </View>

                      <Text
                        style={{
                          fontFamily: FONT_MONO,
                          fontSize: 10.5,
                          color: pal().inkMuted,
                          fontVariant: ["tabular-nums"],
                        }}
                      >
                        {`${item.width} × ${item.height} · ${formatRelativeTime(item.createdAt, t())}`}
                      </Text>
                    </View>
                  </View>

                  {/* Quick actions */}
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 2 }}>
                    <View
                      role="button"
                      testID={`history-copy-${item.id}`}
                      accessibilityLabel={t().toolbarTips.copy}
                      onPress={() => void props.onCopyItem(item)}
                      hoverStyle={{ backgroundColor: pal().surfaceHover }}
                      activeStyle={{ scale: 0.92 }}
                      style={{
                        width: 28,
                        height: 28,
                        borderRadius: 7,
                        justifyContent: "center",
                        alignItems: "center",
                        cursor: "pointer",
                      }}
                    >
                      <AppIcon name="copy" size={14.5} color={pal().inkPrimary} />
                    </View>

                    <If when={item.kind !== "gif"}>
                      <View
                        role="button"
                        testID={`history-pin-${item.id}`}
                        accessibilityLabel={t().toolbarLabels.pin}
                        onPress={() => void props.onPinItem(item)}
                        hoverStyle={{ backgroundColor: pal().surfaceHover }}
                        activeStyle={{ scale: 0.92 }}
                        style={{
                          width: 28,
                          height: 28,
                          borderRadius: 7,
                          justifyContent: "center",
                          alignItems: "center",
                          cursor: "pointer",
                        }}
                      >
                        <AppIcon name="pin" size={14.5} color={pal().inkPrimary} />
                      </View>
                    </If>

                    <View
                      role="button"
                      testID={`history-reveal-${item.id}`}
                      accessibilityLabel={t().btnOpen}
                      onPress={() => props.onRevealItem(item)}
                      hoverStyle={{ backgroundColor: pal().surfaceHover }}
                      activeStyle={{ scale: 0.92 }}
                      style={{
                        width: 28,
                        height: 28,
                        borderRadius: 7,
                        justifyContent: "center",
                        alignItems: "center",
                        cursor: "pointer",
                      }}
                    >
                      <AppIcon name="folder" size={14.5} color={pal().inkSecondary} />
                    </View>

                    <View
                      role="button"
                      testID={`history-delete-${item.id}`}
                      accessibilityLabel="Delete"
                      onPress={() => props.onDeleteItem(item.id)}
                      hoverStyle={{ backgroundColor: pal().surfaceHover }}
                      activeStyle={{ scale: 0.92 }}
                      style={{
                        width: 28,
                        height: 28,
                        borderRadius: 7,
                        justifyContent: "center",
                        alignItems: "center",
                        cursor: "pointer",
                      }}
                    >
                      <AppIcon name="trash" size={14.5} color={pal().inkMuted} />
                    </View>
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
