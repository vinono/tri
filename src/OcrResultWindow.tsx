import { Clipboard, keymap, Scroll, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import { AppIcon } from "./icons";
import type { ThemePalette } from "./theme";

export interface OcrResultWindowProps {
  initialText: string;
  lineCount: number;
  elapsedMs: number;
  palette: () => ThemePalette;
  onClose: () => void;
}

export const OCR_WIN_WIDTH = 440;
export const OCR_WIN_HEIGHT = 320;

/**
 * Floating offline macOS Vision OCR result sheet: recognized text is auto-copied
 * immediately and remains editable/copyable here for quick inspection or trimming.
 */
export function OcrResultWindow(props: OcrResultWindowProps) {
  const pal = () => props.palette();
  const content = signal<string>(props.initialText);
  const copiedFlash = signal<boolean>(true);

  const copyText = async () => {
    const val = content().trim();
    if (!val) return;
    try {
      await Clipboard.writeText(val);
      copiedFlash.set(true);
    } catch {
      // Ignore in headless tests
    }
    props.onClose();
  };

  keymap.bind(
    {
      escape: () => props.onClose(),
    },
    { when: "always" },
  );

  return (
    <View
      testID="ocr-result-window"
      style={{
        width: OCR_WIN_WIDTH,
        height: OCR_WIN_HEIGHT,
        backgroundColor: pal().surfaceWindow,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: pal().borderStrong,
        flexDirection: "column",
        overflow: "hidden",
      }}
    >
      {/* Header bar */}
      <View
        style={{
          height: 42,
          paddingHorizontal: 14,
          backgroundColor: pal().surfaceTitlebar,
          borderBottomWidth: 1,
          borderBottomColor: pal().borderHairline,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
          <AppIcon name="ocr" size={16} color={pal().accent} />
          <Text style={{ fontSize: 13, fontWeight: "700", color: pal().inkPrimary }}>
            离线 OCR 识字结果
          </Text>
          <Text
            style={{
              fontSize: 11,
              color: pal().inkMuted,
              fontVariant: ["tabular-nums"],
            }}
          >
            {`${props.lineCount} 行 · ${props.elapsedMs}ms`}
          </Text>
        </View>

        <View
          role="button"
          testID="ocr-close"
          accessibilityLabel="关闭 OCR 窗口 (Esc)"
          onPress={() => props.onClose()}
          hoverStyle={{ backgroundColor: pal().surfaceHover }}
          style={{
            width: 26,
            height: 26,
            borderRadius: 6,
            justifyContent: "center",
            alignItems: "center",
            cursor: "pointer",
          }}
        >
          <AppIcon name="close" size={14} color={pal().inkSecondary} />
        </View>
      </View>

      {/* Editable text area */}
      <Scroll
        style={{
          flex: 1,
          padding: 12,
        }}
      >
        <If when={content().length > 0}>
          <Input
            testID="ocr-text-editor"
            multiline={true}
            value={content()}
            onChange={(e) => {
              content.set(e.value);
              copiedFlash.set(false);
            }}
            style={{
              width: OCR_WIN_WIDTH - 26,
              minHeight: 196,
              fontSize: 13,
              lineHeight: 20,
              padding: 10,
              borderRadius: 8,
              backgroundColor: pal().surfaceSubtle,
              borderWidth: 1,
              borderColor: pal().borderHairline,
              color: pal().inkPrimary,
            }}
          />
        </If>
        <If when={content().length === 0}>
          <View
            style={{
              height: 180,
              justifyContent: "center",
              alignItems: "center",
              gap: 6,
            }}
          >
            <Text style={{ fontSize: 13, fontWeight: "600", color: pal().inkSecondary }}>
              选区内未识别到可读文字
            </Text>
            <Text style={{ fontSize: 11.5, color: pal().inkMuted }}>
              请框选清晰的中英文或代码文本区域后重试
            </Text>
          </View>
        </If>
      </Scroll>

      {/* Footer actions */}
      <View
        style={{
          height: 48,
          paddingHorizontal: 14,
          backgroundColor: pal().surfaceTitlebar,
          borderTopWidth: 1,
          borderTopColor: pal().borderHairline,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <Text style={{ fontSize: 11.5, color: copiedFlash() ? pal().success : pal().inkMuted }}>
          {content().length === 0
            ? "macOS Vision 本地离线引擎"
            : copiedFlash()
              ? `✓ 已自动复制到剪贴板（${content().length} 字）`
              : `已编辑（${content().length} 字）`}
        </Text>

        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <View
            role="button"
            testID="ocr-copy"
            accessibilityLabel="复制全部文本"
            onPress={() => void copyText()}
            hoverStyle={{ backgroundColor: pal().ctaBgHover }}
            activeStyle={{ scale: 0.95 }}
            style={{
              height: 30,
              paddingHorizontal: 12,
              borderRadius: 7,
              backgroundColor: pal().ctaBg,
              flexDirection: "row",
              alignItems: "center",
              gap: 5,
              cursor: "pointer",
              opacity: content().trim().length > 0 ? 1 : 0.45,
            }}
          >
            <AppIcon name="copy" size={14} color={pal().ctaInk} />
            <Text style={{ fontSize: 12, fontWeight: "600", color: pal().ctaInk }}>复制文本</Text>
          </View>
        </View>
      </View>
    </View>
  );
}
