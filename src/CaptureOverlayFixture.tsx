import { mount, signal, Text, View } from "nsh";
import { formatSequenceLabel } from "./annotate";
import { CaptureOverlay } from "./CaptureOverlay";
import { THEME_PALETTES } from "./theme";
import {
  ALL_TOOLBAR_KEYS,
  type Annotation,
  type CaptureSession,
  type ExportStyle,
  type QrScanPayload,
  type Rect,
  type ToolbarToggleKey,
} from "./types";

const MOCK_SESSION: CaptureSession = {
  imagePath: "/tmp/mock.png",
  imageUrl:
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==",
  screenWidth: 1200,
  screenHeight: 800,
  scaleFactor: 2,
  windows: [
    {
      id: 101,
      owner: "Safari",
      title: "Safari Window",
      x: 350,
      y: 220,
      width: 520,
      height: 400,
    },
  ],
};

function formatStyleSuffix(style: ExportStyle): string {
  if (style.cornerRadius <= 0) return "";
  return `:r=${style.cornerRadius}`;
}

function CaptureOverlayFixture() {
  const result = signal<string>("idle");
  const toolbarKeys = signal<ToolbarToggleKey[]>([...ALL_TOOLBAR_KEYS]);

  const handleCopy = (rect: Rect, annotations: Annotation[], exportStyle: ExportStyle) => {
    const summary = annotations
      .map((a) => {
        if (a.tool === "number") {
          return `number#${formatSequenceLabel(a.n ?? 1, a.numberStyle ?? "numeric")}`;
        }
        if (a.tool === "text") return `text(${a.text ?? ""})`;
        if (a.tool === "emoji") return `emoji(${a.emoji ?? ""})@${Math.round(a.x1)},${Math.round(a.y1)}`;
        if (a.tool === "mosaic") return `mosaic(${a.tiles?.cols ?? 0}x${a.tiles?.rows ?? 0})`;
        return a.tool;
      })
      .join(",");
    result.set(
      `copied:${rect.x},${rect.y},${rect.width}x${rect.height}:annot=${annotations.length}:${summary}${formatStyleSuffix(exportStyle)}`,
    );
  };

  const handleSave = (rect: Rect, annotations: Annotation[], exportStyle: ExportStyle) => {
    result.set(
      `saved:${rect.x},${rect.y},${rect.width}x${rect.height}:annot=${annotations.length}${formatStyleSuffix(exportStyle)}`,
    );
  };

  const handlePin = (rect: Rect, annotations: Annotation[], exportStyle: ExportStyle) => {
    result.set(
      `pinned:${rect.x},${rect.y},${rect.width}x${rect.height}:annot=${annotations.length}:${annotations.map((a) => a.tool).join(",")}${formatStyleSuffix(exportStyle)}`,
    );
  };

  const handleScanQr = (): QrScanPayload => ({
    ok: true,
    elapsedMs: 18,
    codes: [
      { index: 1, payload: "https://example.com/first", x: 60, y: 60, width: 90, height: 90 },
      { index: 2, payload: "https://example.com/second", x: 260, y: 120, width: 90, height: 90 },
    ],
  });

  return (
    <View style={{ width: 1200, height: 800, position: "relative" }}>
      <CaptureOverlay
        session={() => MOCK_SESSION}
        palette={() => THEME_PALETTES.dracula}
        doubleClickCopy={() => true}
        enabledToolbarItems={toolbarKeys}
        onCopy={handleCopy}
        onSave={handleSave}
        onPin={handlePin}
        onScrollCapture={(r) => result.set(`scroll:${r.x},${r.y},${r.width}x${r.height}`)}
        onGifRecord={(r) => result.set(`gif:${r.x},${r.y},${r.width}x${r.height}`)}
        onOcr={(r) => result.set(`ocr:${r.x},${r.y},${r.width}x${r.height}`)}
        onScanQr={handleScanQr}
        onQrCopy={(payload) => result.set(`qr:${payload}`)}
        onPickColor={(c) => result.set(`color:${c}`)}
        onCancel={() => result.set("cancelled")}
      />
      <View
        role="button"
        testID="fixture-minimal-toolbar"
        onPress={() => toolbarKeys.set(["shape", "arrow"])}
        style={{ position: "absolute", top: 0, right: 0, width: 12, height: 12, zIndex: 99 }}
      />
      <Text testID="fixture-result" style={{ position: "absolute", top: 0, left: 0, fontSize: 1 }}>
        {result()}
      </Text>
    </View>
  );
}

mount(CaptureOverlayFixture);
