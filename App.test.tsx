import { expect, open, test } from "nsh/test";

test("renders TRI tabbed preferences, switches zh/en language, themes (untranslated Dracula), and customizes 5 annotation colors", async () => {
  const app = await open("./App.tsx");
  expect(app.texts()).toContain("TRI");

  // Switch explicitly to Chinese and verify labels
  await app.press("id:lang-opt-zh");
  expect(app.texts()).toContain("通用");
  expect(app.texts()).toContain("外观");
  expect(app.texts()).toContain("工具栏");
  expect(app.texts()).toContain("历史");

  // Open Appearance tab -> developer themes MUST stay in English (never "吸血鬼")
  await app.press("id:prefs-tab-appearance");
  expect(app.texts()).toContain("Dracula");
  expect(app.texts().some((t) => t.includes("吸血鬼"))).toBe(false);

  await app.press("id:appearance-dracula");
  expect(app.texts()).toContain("当前外观: Dracula");

  await app.press("id:appearance-tokyo-night");
  expect(app.texts()).toContain("当前外观: Tokyo Night");

  await app.press("id:appearance-catppuccin");
  expect(app.texts()).toContain("当前外观: Catppuccin Mocha");

  await app.press("id:appearance-nord");
  expect(app.texts()).toContain("当前外观: Nord");

  await app.press("id:appearance-one-dark");
  expect(app.texts()).toContain("当前外观: One Dark");

  await app.press("id:appearance-light");
  expect(app.texts()).toContain("当前外观: 浅色（系统）");

  await app.press("id:appearance-dark");
  expect(app.texts()).toContain("当前外观: 深色（系统）");

  await app.press("id:appearance-system");
  expect(app.texts().some((t) => t.startsWith("跟随系统:"))).toBe(true);

  // Customize 1st annotation color slot from curated preset swatches and reset
  await app.press("id:custom-color-slot-0");
  await app.press("id:preset-swatch-10"); // #0a84ff
  expect(app.texts()).toContain("#0A84FF");
  await app.press("id:custom-colors-reset");
  expect(app.texts()).toContain("#FF5555");

  // Switch to English -> UI labels localize while Dracula stays Dracula
  await app.press("id:prefs-tab-general");
  await app.press("id:lang-opt-en");
  expect(app.texts()).toContain("General");
  expect(app.texts()).toContain("Appearance");
  expect(app.texts()).toContain("Toolbar");
  expect(app.texts()).toContain("History");
});

test("records custom capture and quick-record hotkeys on click with platform-aware labels and cancels with Escape", async () => {
  // nsh-testing delivers raw KeyDown events in headless mode on platform: "linux"
  // On Linux, mod+shift+a formats cleanly as Ctrl+Shift+A (only macOS uses ⌘)
  const app = await open("./App.tsx", { platform: "linux" });
  await app.press("id:lang-opt-zh");
  expect(app.shows("id:quick-record-btn")).toBe(true);
  expect(app.texts()).toContain("Ctrl+Shift+A");

  // Click capture hotkey -> enters live key-recording mode, then records Ctrl+Shift+K
  await app.press("id:hotkey-cycle-btn");
  expect(app.texts()).toContain("请按下快捷键…");
  await app.keyboard.press("cmd+shift+k");
  expect(app.texts()).toContain("Ctrl+Shift+K");

  // Click quick-record hotkey -> press Escape cancels without altering Ctrl+Shift+R
  expect(app.texts()).toContain("Ctrl+Shift+R");
  await app.press("id:record-hotkey-cycle-btn");
  expect(app.texts()).toContain("请按下快捷键…");
  await app.keyboard.press("escape");
  expect(app.texts()).toContain("Ctrl+Shift+R");

  // Record a new quick-record hotkey Alt+Shift+G
  await app.press("id:record-hotkey-cycle-btn");
  await app.keyboard.press("alt+shift+g");
  expect(app.texts()).toContain("Alt+Shift+G");
});

test("customizes capture toolbar buttons with live preview and switches to history tab", async () => {
  const app = await open("./App.tsx");

  await app.press("id:prefs-tab-toolbar");
  expect(app.shows("id:toolbar-live-preview")).toBe(true);
  expect(app.shows("id:preview-btn-shape")).toBe(true);
  expect(app.shows("id:preview-btn-arrow")).toBe(true);

  // Uncheck arrow -> disappears from live preview immediately while shape & mandatory copy remain
  await app.press("id:toolbar-toggle-arrow");
  expect(app.shows("id:preview-btn-arrow")).toBe(false);
  expect(app.shows("id:preview-btn-shape")).toBe(true);
  expect(app.shows("id:preview-btn-copy")).toBe(true);

  // Restore all restores arrow in live preview
  await app.press("id:toolbar-select-all");
  expect(app.shows("id:preview-btn-arrow")).toBe(true);

  // History tab renders embedded history section cleanly
  await app.press("id:prefs-tab-history");
  expect(app.shows("id:embedded-history-section")).toBe(true);
});
