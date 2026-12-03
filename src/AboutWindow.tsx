import { Image, keymap, Text, View } from "nsh";
import appIcon from "../assets/app-icon.svg";
import { getStrings, type Strings } from "./i18n";
import { FONT_MONO, type ThemePalette } from "./theme";

export interface AboutWindowProps {
  version: string;
  palette: () => ThemePalette;
  strings?: () => Strings;
  onClose: () => void;
}

export const ABOUT_WIN_WIDTH = 300;
export const ABOUT_WIN_HEIGHT = 276;

/**
 * Clean native-style About dialog for TRI (logo, version, concise tagline, MIT notice).
 */
export function AboutWindow(props: AboutWindowProps) {
  const pal = () => props.palette();
  const t = () => (props.strings ? props.strings() : getStrings("zh"));

  keymap.bind("escape", () => props.onClose(), { when: "always" });

  return (
    <View
      testID="about-window"
      desktop={{ windowDrag: true }}
      style={{
        width: ABOUT_WIN_WIDTH,
        height: ABOUT_WIN_HEIGHT,
        padding: 22,
        backgroundColor: pal().surfaceWindow,
        alignItems: "center",
        justifyContent: "space-between",
        flexDirection: "column",
      }}
    >
      <View style={{ alignItems: "center", gap: 10, paddingTop: 6 }}>
        <Image src={appIcon} fadeDuration={0} style={{ width: 68, height: 68, borderRadius: 16 }} />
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
      </View>

      <View style={{ width: "100%", alignItems: "center", gap: 10 }}>
        <Text style={{ fontFamily: FONT_MONO, fontSize: 10.5, color: pal().inkMuted }}>
          © 2026 vinono · MIT License
        </Text>
        <View
          role="button"
          testID="about-close-btn"
          onPress={() => props.onClose()}
          hoverStyle={{ backgroundColor: pal().surfaceHover }}
          activeStyle={{ scale: 0.96 }}
          style={{
            paddingHorizontal: 20,
            height: 28,
            borderRadius: 7,
            backgroundColor: pal().surfaceSubtle,
            borderWidth: 1,
            borderColor: pal().borderHairline,
            justifyContent: "center",
            alignItems: "center",
            cursor: "pointer",
          }}
        >
          <Text style={{ fontSize: 12, fontWeight: "600", color: pal().inkPrimary }}>
            {t().aboutClose}
          </Text>
        </View>
      </View>
    </View>
  );
}
