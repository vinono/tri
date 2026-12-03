import { expect, open, test } from "nsh/test";

test("scroll capture HUD shows live stitched height and dispatches copy action", async () => {
  const app = await open("./V04PanelsFixture.tsx", {
    width: 1100,
    height: 920,
    platform: "macos",
  });

  expect(app.shows("id:scroll-capture-hud")).toBe(true);
  expect(app.shows("id:scroll-preview-panel")).toBe(true);
  expect(app.shows("id:scroll-preview-image")).toBe(true);
  expect(app.texts().some((t) => t.includes("640 × 1820"))).toBe(true);
  expect(app.texts().some((t) => t.includes("4 段"))).toBe(true);

  await app.press("id:scroll-finish-copy");
  expect(app.texts()).toContain("scroll:copy");
});

test("minimal GIF capsule shows only red-dot stop button and transitions recording -> encoding", async () => {
  const app = await open("./V04PanelsFixture.tsx", {
    width: 1100,
    height: 920,
    platform: "macos",
  });

  expect(app.shows("id:gif-stop")).toBe(true);
  expect(app.texts()).toContain("00:04");

  await app.press("id:gif-stop");
  expect(app.texts()).toContain("gif:stopped");
  expect(app.texts().some((t) => t.includes("生成中"))).toBe(true);
});

test("OCR result sheet renders recognized lines and History drawer copies/deletes/clears", async () => {
  const app = await open("./V04PanelsFixture.tsx", {
    width: 1100,
    height: 920,
    platform: "macos",
  });

  expect(app.shows("id:ocr-result-window")).toBe(true);
  expect(app.texts().some((t) => t.includes("2 行 · 128ms"))).toBe(true);

  // Clicking copy text in OCR result sheet auto-closes the floating window
  await app.press("id:ocr-copy");
  expect(app.texts()).toContain("ocr:close");

  // History list shows both scroll PNG and GIF items
  expect(app.shows("id:history-item-h-1")).toBe(true);
  expect(app.shows("id:history-item-h-2")).toBe(true);

  // Copy item 1, delete item 1, then clear all
  await app.press("id:history-copy-h-1");
  expect(app.texts()).toContain("history:copy:h-1");

  await app.press("id:history-delete-h-1");
  expect(app.shows("id:history-item-h-1")).toBe(false);
  expect(app.shows("id:history-item-h-2")).toBe(true);

  await app.press("id:history-clear-all");
  expect(app.shows("id:history-item-h-2")).toBe(false);
  expect(app.texts().some((t) => t.includes("暂无本地截图历史"))).toBe(true);
});
