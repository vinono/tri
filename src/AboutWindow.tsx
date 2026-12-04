import { Image, keymap, Text, View } from "nsh";
import appIcon from "../assets/app-icon.svg";
import { getStrings, type Strings } from "./i18n";
import { FONT_MONO, type ThemePalette } from "./theme";

export interface AboutWindowProps {
  version: string;
  palette: () => ThemePalette;
  strings?: () => Strings;
  checkingUpdate?: () => boolean;
  updateMessage?: () => string | null;
  onCheckUpdates?: () => void;
  onClose: () => void;
}

export const ABOUT_WIN_WIDTH = 316;
export const ABOUT_WIN_HEIGHT = 272;

/**
 * Clean native-style About dialog for TRI:
 * uses standard system window controls (no redundant close button) and an inline
 * native Check for Updates trigger.
 */
export function AboutWindow(props: AboutWindowProps) {
  const pal = () => props.palette();
  const t = () => (props.strings ? props.strings() : getStrings("zh"));
  const checking = () => (props.checkingUpdate ? props.checkingUpdate() : false);
  const statusMsg = () => (props.updateMessage ? props.updateMessage() : null);

  keymap.bind("escape", () => props.onClose(), { when: "always" });

  return (
    <View
      testID="about-window"
      desktop={{ windowDrag: true }}
      style={{
        width: ABOUT_WIN_WIDTH,
        height: ABOUT_WIN_HEIGHT,
        paddingHorizontal: 22,
        paddingVertical: 18,
        backgroundColor: pal().surfaceWindow,
        alignItems: "center",
        justifyContent: "space-between",
        flexDirection: "column",
      }}
    >
      <View style={{ alignItems: "center", gap: 9, paddingTop: 2 }}>
        <Image src={appIcon} fadeDuration={0} style={{ width: 66, height: 66, borderRadius: 16 }} />
        <View style={{ alignItems: "center", gap: 3 }}>
          <Text style={{ fontSize: 18, fontWeight: "700", color: pal().inkPrimary }}>
            {t().appName}
          </Text>
          <Text
            style={{
              fontFamily: FONT_MONO,
              fontSize: 11.5,
              fontWeight: "600",
              color: pal().inkSecondary,
            }}
          >
            {`v${props.version} · Rust Native`}
          </Text>
        </View>
        <Text
          style={{
            fontSize: 12,
            color: pal().inkSecondary,
            textAlign: "center",
            paddingHorizontal: 8,
          }}
        >
          {t().aboutTagline}
        </Text>

        {/* Native In-App Update trigger */}
        <If when={props.onCheckUpdates !== undefined}>
          <View style={{ alignItems: "center", gap: 6, marginTop: 4 }}>
            <View
              role="button"
              testID="about-check-updates"
              accessibilityLabel={t().aboutCheckUpdates}
              onPress={() => {
                if (!checking()) props.onCheckUpdates?.();
              }}
              hoverStyle={{ backgroundColor: pal().surfaceHover }}
              activeStyle={{ scale: 0.96 }}
              style={{
                height: 28,
                paddingHorizontal: 14,
                borderRadius: 7,
                backgroundColor: pal().surfaceSubtle,
                borderWidth: 1,
                borderColor: pal().borderStrong,
                justifyContent: "center",
                alignItems: "center",
                cursor: checking() ? "default" : "pointer",
                opacity: checking() ? 0.65 : 1,
              }}
            >
              <Text
                style={{
                  fontSize: 12,
                  fontWeight: "600",
                  color: pal().inkPrimary,
                }}
              >
                {checking() ? t().aboutCheckingUpdates : t().aboutCheckUpdates}
              </Text>
            </View>

            <If when={statusMsg() !== null}>
              <Text
                testID="about-update-status"
                style={{
                  fontSize: 10.5,
                  color: pal().inkMuted,
                  textAlign: "center",
                  paddingHorizontal: 6,
                }}
              >
                {statusMsg() ?? ""}
              </Text>
            </If>
          </View>
        </If>
      </View>

      <Text style={{ fontFamily: FONT_MONO, fontSize: 10.5, color: pal().inkMuted }}>
        © 2026 vinono · MIT License
      </Text>
    </View>
  );
}
