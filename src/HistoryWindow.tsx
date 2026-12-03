import { Image, keymap, Scroll, Text, View } from "nsh";
import { AppIcon, renderHintTooltip } from "./icons";
import type { ThemePalette } from "./theme";
import type { CaptureHistoryItem } from "./types";

export interface HistoryWindowProps {
  items: () => CaptureHistoryItem[];
  palette: () => ThemePalette;
  onCopyItem: (item: CaptureHistoryItem) => void | Promise<void>;
  onPinItem: (item: CaptureHistoryItem) => void | Promise<void>;
  onRevealItem: (item: CaptureHistoryItem) => void;
  onDeleteItem: (id: string) => void;
  onClearAll: () => void;
  onClose: () => void;
}

export const HISTORY_WIN_WIDTH = 460;
export const HISTORY_WIN_HEIGHT = 540;

function formatRelativeTime(createdAt: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - createdAt) / 1000));
  if (diffSec < 60) return "刚刚";
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins} 分钟前`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} 小时前`;
  const days = Math.floor(hrs / 24);
  return `${days} 天前`;
}

function kindBadgeLabel(kind: CaptureHistoryItem["kind"]): string {
  if (kind === "scroll") return "长图";
  if (kind === "gif") return "GIF";
  return "PNG";
}

/**
 * Pure-local lightweight capture history drawer (up to 20 recent screenshots,
 * long-captures, and GIF recordings) for instant re-copy, re-pin, or reveal.
 */
export function HistoryWindow(props: HistoryWindowProps) {
  const pal = () => props.palette();

  keymap.bind("escape", () => props.onClose(), { when: "always" });

  return (
    <View
      testID="history-window"
      style={{
        width: HISTORY_WIN_WIDTH,
        height: HISTORY_WIN_HEIGHT,
        backgroundColor: pal().surfaceWindow,
        flexDirection: "column",
        overflow: "hidden",
      }}
    >
      {/* Top header */}
      <View
        style={{
          height: 46,
          paddingHorizontal: 16,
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
          <Text style={{ fontSize: 13.5, fontWeight: "700", color: pal().inkPrimary }}>
            本地最近截图
          </Text>
          <Text
            style={{
              fontSize: 11,
              color: pal().inkMuted,
              fontVariant: ["tabular-nums"],
            }}
          >
            {`${props.items().length} / 20`}
          </Text>
        </View>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <If when={props.items().length > 0}>
            <View
              role="button"
              testID="history-clear-all"
              accessibilityLabel="清空全部历史"
              onPress={() => props.onClearAll()}
              hoverStyle={{ backgroundColor: pal().surfaceHover }}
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
                清空
              </Text>
            </View>
          </If>
        </View>
      </View>

      {/* Body list */}
      <Scroll style={{ flex: 1, padding: 12 }}>
        <If when={props.items().length === 0}>
          <View
            style={{
              height: 420,
              justifyContent: "center",
              alignItems: "center",
              gap: 8,
            }}
          >
            <AppIcon name="history" size={28} color={pal().inkMuted} />
            <Text style={{ fontSize: 13.5, fontWeight: "600", color: pal().inkSecondary }}>
              暂无本地截图历史
            </Text>
            <Text style={{ fontSize: 11.5, color: pal().inkMuted }}>
              复制、保存、贴图、长截图或录 GIF 后会自动暂存最近 20 条（纯本地）
            </Text>
          </View>
        </If>

        <If when={props.items().length > 0}>
          <View style={{ gap: 8 }}>
            {props.items().map((item) => (
              <View
                testID={`history-item-${item.id}`}
                style={{
                  flexDirection: "row",
                  alignItems: "center",
                  gap: 12,
                  padding: 9,
                  borderRadius: 10,
                  backgroundColor: pal().surfaceSubtle,
                  borderWidth: 1,
                  borderColor: pal().borderHairline,
                }}
              >
                {/* Thumbnail */}
                <View
                  style={{
                    width: 82,
                    height: 54,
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
                      width: 82,
                      height: 54,
                      objectFit: "cover",
                    }}
                  />
                </View>

                {/* Metadata */}
                <View style={{ flex: 1, gap: 4 }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <View
                      style={{
                        paddingHorizontal: 5,
                        paddingVertical: 1.5,
                        borderRadius: 4,
                        backgroundColor: pal().accentSoft,
                        borderWidth: 1,
                        borderColor: pal().accentBorder,
                      }}
                    >
                      <Text style={{ fontSize: 9.5, fontWeight: "700", color: pal().accent }}>
                        {kindBadgeLabel(item.kind)}
                      </Text>
                    </View>
                    <Text
                      style={{
                        fontSize: 12.5,
                        fontWeight: "600",
                        color: pal().inkPrimary,
                      }}
                    >
                      {item.label}
                    </Text>
                  </View>

                  <Text
                    style={{
                      fontSize: 11,
                      color: pal().inkMuted,
                      fontVariant: ["tabular-nums"],
                    }}
                  >
                    {`${item.width} × ${item.height} · ${formatRelativeTime(item.createdAt)}`}
                  </Text>
                </View>

                {/* Quick actions */}
                <View style={{ flexDirection: "row", alignItems: "center", gap: 3 }}>
                  <View
                    role="button"
                    testID={`history-copy-${item.id}`}
                    accessibilityLabel="重新复制"
                    tooltip={renderHintTooltip({ label: "重新复制", palette: pal })}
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
                    <AppIcon name="copy" size={14} color={pal().inkPrimary} />
                  </View>

                  <If when={item.kind !== "gif"}>
                    <View
                      role="button"
                      testID={`history-pin-${item.id}`}
                      accessibilityLabel="重新贴图"
                      tooltip={renderHintTooltip({ label: "重新贴图", palette: pal })}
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
                      <AppIcon name="pin" size={14} color={pal().inkPrimary} />
                    </View>
                  </If>

                  <View
                    role="button"
                    testID={`history-reveal-${item.id}`}
                    accessibilityLabel="在访达中显示"
                    tooltip={renderHintTooltip({ label: "在访达中显示", palette: pal })}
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
                    <AppIcon name="folder" size={14} color={pal().inkSecondary} />
                  </View>

                  <View
                    role="button"
                    testID={`history-delete-${item.id}`}
                    accessibilityLabel="删除此条记录"
                    tooltip={renderHintTooltip({ label: "删除", palette: pal })}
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
                    <AppIcon name="trash" size={14} color={pal().inkMuted} />
                  </View>
                </View>
              </View>
            ))}
          </View>
        </If>
      </Scroll>
    </View>
  );
}
