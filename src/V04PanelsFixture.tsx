import { mount, signal, Text, View } from "nsh";
import { type GifRecordState, GifRecordWindow } from "./GifRecordWindow";
import { HistoryWindow } from "./HistoryWindow";
import { OcrResultWindow } from "./OcrResultWindow";
import { PinWindow } from "./PinWindow";
import {
  type ScrollCaptureStats,
  ScrollCaptureWindow,
  ScrollPreviewWindow,
} from "./ScrollCaptureWindow";
import { THEME_PALETTES } from "./theme";
import type { CaptureHistoryItem } from "./types";

const TINY_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==";

function V04PanelsFixture() {
  const log = signal<string>("ready");

  const scrollStats = signal<ScrollCaptureStats>({
    totalWidth: 640,
    totalHeight: 1820,
    frameCount: 4,
    previewUrl: TINY_PNG,
    busy: false,
    statusText: "已无缝拼接新内容",
  });

  const gifState = signal<GifRecordState>({
    phase: "recording",
    elapsedSec: 4,
  });

  const pinClickThrough = signal<boolean>(false);

  const historyItems = signal<CaptureHistoryItem[]>([
    {
      id: "h-1",
      kind: "scroll",
      filePath: "/tmp/scroll.png",
      fileUrl: TINY_PNG,
      width: 640,
      height: 1820,
      createdAt: Date.now() - 30_000,
      label: "滚动长截图",
      ocrText: "Error: ECONNREFUSED 127.0.0.1:5432 Postgres startup failed",
    },
    {
      id: "h-2",
      kind: "gif",
      filePath: "/tmp/demo.gif",
      fileUrl: TINY_PNG,
      width: 480,
      height: 300,
      createdAt: Date.now() - 120_000,
      label: "GIF 录屏",
    },
  ]);

  const pal = () => THEME_PALETTES.dracula;

  return (
    <View
      style={{
        width: 1100,
        height: 980,
        flexDirection: "row",
        flexWrap: "wrap",
        alignContent: "flex-start",
        gap: 12,
        padding: 12,
        backgroundColor: "#181920",
      }}
    >
      <Text testID="v04-log" style={{ fontSize: 10, color: "#ffffff" }}>
        {log()}
      </Text>

      <ScrollCaptureWindow
        stats={scrollStats}
        palette={pal}
        onFinishCopy={() => log.set("scroll:copy")}
        onFinishSave={() => log.set("scroll:save")}
        onFinishPin={() => log.set("scroll:pin")}
        onCancel={() => log.set("scroll:cancel")}
      />

      <ScrollPreviewWindow stats={scrollStats} palette={pal} panelHeight={220} />

      <GifRecordWindow
        state={gifState}
        palette={pal}
        onStop={() => {
          gifState.update((s) => ({ ...s, phase: "encoding" }));
          log.set("gif:stopped");
        }}
        onCancel={() => log.set("gif:cancel")}
      />

      <OcrResultWindow
        initialText={"Vonono 离线识字测试\nhello world"}
        lineCount={2}
        elapsedMs={128}
        palette={pal}
        onClose={() => log.set("ocr:close")}
      />

      <HistoryWindow
        items={historyItems}
        palette={pal}
        onCopyItem={(it) => log.set(`history:copy:${it.id}`)}
        onCopyOcrItem={(it) => log.set(`history:ocr:${it.id}`)}
        onPinItem={(it) => log.set(`history:pin:${it.id}`)}
        onRevealItem={(it) => log.set(`history:reveal:${it.id}`)}
        onDeleteItem={(id) => {
          historyItems.update((list) => list.filter((x) => x.id !== id));
          log.set(`history:delete:${id}`);
        }}
        onClearAll={() => {
          historyItems.set([]);
          log.set("history:clear");
        }}
        onClose={() => log.set("history:close")}
      />

      <PinWindow
        dataUrl={TINY_PNG}
        width={280}
        height={180}
        cornerRadius={12}
        clickThrough={pinClickThrough}
        onToggleClickThrough={() => {
          const next = !pinClickThrough();
          pinClickThrough.set(next);
          log.set(`pin:passthrough:${next ? "on" : "off"}`);
        }}
        onOcrPin={() => log.set("pin:ocr")}
        palette={pal}
        onResize={(w, h) => log.set(`pin:resize:${w}x${h}`)}
        onClose={() => log.set("pin:close")}
      />
    </View>
  );
}

mount(V04PanelsFixture);
