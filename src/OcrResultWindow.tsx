import { Clipboard, effect, keymap, Scroll, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import { getStrings, type Strings } from "./i18n";
import { AppIcon } from "./icons";
import { FONT_MONO, type ThemePalette } from "./theme";

export interface OcrSheetState {
  loading: boolean;
  elapsedSec: number;
  text: string;
  lineCount: number;
  elapsedMs: number;
  error: string | null;
}

export interface OcrResultWindowProps {
  initialText?: string;
  lineCount?: number;
  elapsedMs?: number;
  state?: () => OcrSheetState;
  palette: () => ThemePalette;
  strings?: () => Strings;
  onClose: () => void;
}

export const OCR_WIN_WIDTH = 444;
export const OCR_WIN_HEIGHT = 324;

export function OcrResultWindow(props: OcrResultWindowProps) {
  const pal = () => props.palette();
  const t = () => (props.strings ? props.strings() : getStrings("zh"));
  const st = () =>
    props.state
      ? props.state()
      : {
          loading: false,
          elapsedSec: 0,
          text: props.initialText ?? "",
          lineCount: props.lineCount ?? 0,
          elapsedMs: props.elapsedMs ?? 0,
          error: null,
        };
  const content = signal(st().text);
  const copiedFlash = signal(true);

  effect(() => {
    const s = st();
    if (!s.loading) {
      content.set(s.text);
      copiedFlash.set(s.text.length > 0 && !s.error);
    }
  });

  const copyText = async () => {
    const val = content().trim();
    if (!val) return;
    try { await Clipboard.writeText(val); copiedFlash.set(true); } catch { /* headless */ }
    props.onClose();
  };

  keymap.bind({ escape: () => props.onClose() }, { when: "always" });

  const statusColor = () => {
    const s = st();
    if (s.loading) return pal().accent;
    if (s.error) return "#ff453a";
    return content().length > 0 ? pal().success : pal().inkMuted;
  };

  return (
    <View
      testID="ocr-result-window"
      style={{
        width: OCR_WIN_WIDTH, height: OCR_WIN_HEIGHT, backgroundColor: pal().surfaceWindow,
        borderRadius: 13, borderWidth: 1, borderColor: pal().borderStrong,
        boxShadow: pal().shadowDock, flexDirection: "column", overflow: "hidden",
      }}
    >
      <View
        desktop={{ windowDrag: true }}
        style={{
          height: 44, paddingHorizontal: 14, backgroundColor: pal().surfaceTitlebar,
          borderBottomWidth: 1, borderBottomColor: pal().borderHairline,
          flexDirection: "row", alignItems: "center", justifyContent: "space-between",
        }}
      >
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
          <View style={{
            width: 24, height: 24, borderRadius: 7, backgroundColor: pal().accentSoft,
            borderWidth: 1, borderColor: pal().accentBorder, justifyContent: "center", alignItems: "center",
          }}>
            <AppIcon name="ocr" size={13.5} color={pal().accent} />
          </View>
          <Text style={{ fontSize: 13, fontWeight: "700", color: pal().inkPrimary }}>{t().ocrTitle}</Text>
          <View style={{
            flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 7, paddingVertical: 2,
            borderRadius: 99, backgroundColor: pal().surfaceSubtle, borderWidth: 1, borderColor: pal().borderHairline,
          }}>
            <View style={{ width: 5.5, height: 5.5, borderRadius: 99, backgroundColor: statusColor() }} />
            <Text style={{ fontFamily: FONT_MONO, fontSize: 10, fontWeight: "600", color: pal().inkSecondary, fontVariant: ["tabular-nums"] }}>
              {st().loading ? t().ocrLoadingStatus(st().elapsedSec) : t().ocrLinesStat(st().lineCount, st().elapsedMs)}
            </Text>
          </View>
        </View>
        <View
          role="button" testID="ocr-close" accessibilityLabel={`${t().aboutClose} (Esc)`} onPress={() => props.onClose()}
          hoverStyle={{ backgroundColor: pal().surfaceHover }} activeStyle={{ scale: 0.92 }}
          style={{ width: 26, height: 26, borderRadius: 7, justifyContent: "center", alignItems: "center", cursor: "pointer" }}
        >
          <AppIcon name="close" size={13.5} color={pal().inkSecondary} />
        </View>
      </View>

      <Scroll style={{ flex: 1, padding: 12 }}>
        <If when={st().loading}>
          <View style={{ height: 192, justifyContent: "center", alignItems: "center", gap: 10, paddingHorizontal: 22 }}>
            <View style={{
              width: 42, height: 42, borderRadius: 12, backgroundColor: pal().accentSoft,
              borderWidth: 1, borderColor: pal().accentBorder, justifyContent: "center", alignItems: "center",
            }}>
              <AppIcon name="ocr" size={20} color={pal().accent} />
            </View>
            <Text style={{ fontSize: 13, fontWeight: "600", color: pal().inkPrimary, fontVariant: ["tabular-nums"] }}>
              {t().ocrLoadingTitle(st().elapsedSec)}
            </Text>
            <Text style={{ fontSize: 11.5, color: pal().inkMuted, textAlign: "center" }}>
              {st().elapsedSec >= 3 ? t().ocrWarmupHint : t().ocrSubprocessHint}
            </Text>
          </View>
        </If>
        <If when={!st().loading && st().error !== null}>
          <View style={{ height: 192, justifyContent: "center", alignItems: "center", gap: 8, paddingHorizontal: 22 }}>
            <View style={{
              width: 40, height: 40, borderRadius: 12, backgroundColor: "rgba(255, 69, 58, 0.14)",
              borderWidth: 1, borderColor: "rgba(255, 69, 58, 0.34)", justifyContent: "center", alignItems: "center",
            }}>
              <AppIcon name="close" size={18} color="#ff453a" />
            </View>
            <Text style={{ fontSize: 13, fontWeight: "600", color: "#ff453a" }}>{t().ocrFailedTitle}</Text>
            <Text style={{ fontSize: 11.5, color: pal().inkMuted, textAlign: "center" }}>{st().error ?? ""}</Text>
          </View>
        </If>
        <If when={!st().loading && st().error === null && content().length > 0}>
          <Input
            testID="ocr-text-editor" multiline={true} value={content()}
            onChange={(e) => { content.set(e.value); copiedFlash.set(false); }}
            style={{
              width: OCR_WIN_WIDTH - 26, minHeight: 196, fontSize: 13, lineHeight: 20, padding: 11, borderRadius: 9,
              backgroundColor: pal().surfaceSubtle, borderWidth: 1, borderColor: pal().borderHairline, color: pal().inkPrimary,
            }}
          />
        </If>
        <If when={!st().loading && st().error === null && content().length === 0}>
          <View style={{ height: 192, justifyContent: "center", alignItems: "center", gap: 8, paddingHorizontal: 22 }}>
            <View style={{
              width: 40, height: 40, borderRadius: 12, backgroundColor: pal().surfaceSubtle,
              borderWidth: 1, borderColor: pal().borderHairline, justifyContent: "center", alignItems: "center",
            }}>
              <AppIcon name="ocr" size={18} color={pal().inkMuted} />
            </View>
            <Text style={{ fontSize: 13, fontWeight: "600", color: pal().inkSecondary }}>{t().ocrEmptyTitle}</Text>
            <Text style={{ fontSize: 11.5, color: pal().inkMuted, textAlign: "center" }}>{t().ocrEmptyHint}</Text>
          </View>
        </If>
      </Scroll>

      <View style={{
        height: 50, paddingHorizontal: 14, backgroundColor: pal().surfaceTitlebar,
        borderTopWidth: 1, borderTopColor: pal().borderHairline,
        flexDirection: "row", alignItems: "center", justifyContent: "space-between",
      }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <If when={!st().loading && !st().error && content().length > 0 && copiedFlash()}>
            <AppIcon name="check" size={12.5} color={pal().success} strokeWidth={2.4} />
          </If>
          <Text style={{ fontSize: 11.5, fontWeight: "500", color: !st().loading && !st().error && content().length > 0 && copiedFlash() ? pal().success : pal().inkMuted }}>
            {st().loading
              ? t().ocrEngineLabel
              : st().error
                ? t().ocrFailedFooter
                : content().length === 0
                  ? t().ocrEngineLabel
                  : copiedFlash()
                    ? t().ocrAutoCopied(content().length)
                    : t().ocrEdited(content().length)}
          </Text>
        </View>
        <View
          role="button" testID="ocr-copy" accessibilityLabel={t().ocrCopyBtn} onPress={() => void copyText()}
          hoverStyle={{ backgroundColor: pal().ctaBgHover }} activeStyle={{ scale: 0.95 }}
          style={{
            height: 30, paddingHorizontal: 13, borderRadius: 8, backgroundColor: pal().ctaBg,
            boxShadow: pal().shadowCard,
            flexDirection: "row", alignItems: "center", gap: 6, cursor: "pointer",
            opacity: !st().loading && content().trim().length > 0 ? 1 : 0.45,
          }}
        >
          <AppIcon name="copy" size={13.5} color={pal().ctaInk} />
          <Text style={{ fontSize: 12, fontWeight: "600", color: pal().ctaInk }}>{t().ocrCopyBtn}</Text>
        </View>
      </View>
    </View>
  );
}
