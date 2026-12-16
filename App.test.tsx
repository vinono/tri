import { expect, open, test } from "nsh/test";

test("renders TRI tabbed preferences, switches zh/en language, orthogonal colorMode x themeStyle (Classic + Dracula), and customizes 5 annotation colors", async () => {
  const app = await open("./App.tsx");
  expect(app.shows("id:prefs-tab-general")).toBe(true);
  expect(app.shows("id:prefs-tab-appearance")).toBe(true);
  expect(app.shows("id:prefs-tab-toolbar")).toBe(true);
  expect(app.shows("id:prefs-perm-warning")).toBe(false);

  // Switch explicitly to Chinese and verify 3 clean tabs (History moved out to ⌘⇧H floating drawer)
  await app.press("id:lang-opt-zh");
  expect(app.texts()).toContain("通用");
  expect(app.texts()).toContain("外观");
  expect(app.texts()).toContain("工具栏");
  expect(app.shows("id:prefs-tab-history")).toBe(false);

  // Open Appearance tab -> orthogonal ColorMode (system/light/dark) × ThemeStyle (Classic default + 5 themes)
  await app.press("id:prefs-tab-appearance");
  expect(app.texts()).toContain("Classic");
  expect(app.texts()).toContain("Dracula");
  expect(app.texts().some((t) => t.includes("吸血鬼"))).toBe(false);

  // Switch ThemeStyle to Dracula + ColorMode to Light -> both remain orthogonal!
  await app.press("id:themestyle-dracula");
  await app.press("id:colormode-light");
  expect(app.texts()).toContain("Dracula · 浅色");

  // Switch ColorMode to Dark while keeping Dracula
  await app.press("id:colormode-dark");
  expect(app.texts()).toContain("Dracula · 深色");

  // Switch ThemeStyle across Tokyo Night / Catppuccin / Nord / One Dark / Classic
  await app.press("id:themestyle-tokyo-night");
  expect(app.texts()).toContain("Tokyo Night · 深色");

  await app.press("id:themestyle-catppuccin");
  expect(app.texts()).toContain("Catppuccin · 深色");

  await app.press("id:themestyle-nord");
  expect(app.texts()).toContain("Nord · 深色");

  await app.press("id:themestyle-one-dark");
  expect(app.texts()).toContain("Atom One · 深色");

  await app.press("id:themestyle-classic");
  await app.press("id:colormode-system");
  expect(app.texts().some((t) => t.startsWith("Classic · 跟随系统"))).toBe(true);

  // Customize 1st annotation color slot from curated preset swatches and reset
  await app.press("id:custom-color-slot-0");
  await app.press("id:preset-swatch-10"); // #0a84ff
  expect(app.texts()).toContain("#0A84FF");
  await app.press("id:custom-colors-reset");
  expect(app.texts()).toContain("#FF5555");

  // Switch to English -> UI labels localize while theme names stay English
  await app.press("id:prefs-tab-general");
  await app.press("id:lang-opt-en");
  expect(app.texts()).toContain("General");
  expect(app.texts()).toContain("Appearance");
  expect(app.texts()).toContain("Toolbar");
});

test("records custom capture and quick-record hotkeys on click with platform-aware labels and cancels with Escape", async () => {
  // nsh-testing delivers raw KeyDown events in headless mode on platform: "linux"
  // On Linux, mod+shift+a formats cleanly as Ctrl+Shift+A (only macOS uses ⌘)
  const app = await open("./App.tsx", { platform: "linux" });
  await app.press("id:lang-opt-zh");
  expect(app.shows("id:quick-record-btn")).toBe(false);
  expect(app.shows("id:start-capture-btn")).toBe(false);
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

  // Default history drawer hotkey Ctrl+Shift+H -> record Alt+Shift+H
  expect(app.texts()).toContain("Ctrl+Shift+H");
  await app.press("id:history-hotkey-cycle-btn");
  await app.keyboard.press("alt+shift+h");
  expect(app.texts()).toContain("Alt+Shift+H");

  // Standalone function key (no modifiers required) works across platforms
  await app.press("id:hotkey-cycle-btn");
  await app.keyboard.press("f1");
  expect(app.texts()).toContain("F1");
});

test("customizes capture toolbar buttons with live preview", async () => {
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
});
