import { expect, open, test } from "nsh/test";
import { getStrings, resolveLanguage } from "./i18n";
import { computeRegionFrameBounds } from "./RegionFrameWindow";
import { formatHotkeyLabel, resolveThemePalette, THEME_STYLE_OPTIONS } from "./theme";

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

test("Classic follows macOS/Windows/Linux native palettes and extra themes ship paired light & dark modes", () => {
  const macDark = resolveThemePalette("dark", "classic", "dark", null, "macos");
  const winDark = resolveThemePalette("dark", "classic", "dark", null, "windows");
  const linDark = resolveThemePalette("dark", "classic", "dark", null, "linux");
  expect(macDark.surfaceSidebar).toBe("#252527");
  expect(winDark.surfaceSidebar).toBe("#1c1c1c");
  expect(linDark.surfaceSidebar).toBe("#303030");
  expect(winDark.accent).toBe("#60cdff");
  expect(linDark.accent).toBe("#78aeed");

  const macLight = resolveThemePalette("light", "classic", "light", null, "macos");
  const winLight = resolveThemePalette("light", "classic", "light", null, "windows");
  const linLight = resolveThemePalette("light", "classic", "light", null, "linux");
  expect(macLight.accent).toBe("#007aff");
  expect(winLight.accent).toBe("#0067c0");
  expect(linLight.accent).toBe("#3584e4");

  const extra = THEME_STYLE_OPTIONS.filter((o) => o.value !== "classic");
  expect(extra.length).toBe(5);
  expect(extra.some((o) => o.label === "Atom One")).toBe(true);
  for (const opt of extra) {
    const light = resolveThemePalette("light", opt.value, "dark");
    const dark = resolveThemePalette("dark", opt.value, "light");
    expect(Boolean(light.isLight)).toBe(true);
    expect(Boolean(dark.isLight)).toBe(false);
    expect(light.surfaceSidebar).not.toBe(dark.surfaceSidebar);
    expect(light.surfaceWindow).not.toBe(dark.surfaceWindow);
    expect(light.segTrack.length).toBeGreaterThan(0);
    expect(dark.segActive.length).toBeGreaterThan(0);
  }
});

test("computeRegionFrameBounds pads inner regions outside and clamps fullscreen/edge GIF frames inside screen", () => {
  const inner = computeRegionFrameBounds(100, 120, 400, 300, 0, 0, 1512, 982);
  expect(inner).toEqual({ x: 97, y: 117, width: 406, height: 306, touchesMenuBar: false, isFullscreen: false });

  const full = computeRegionFrameBounds(0, 0, 1512, 982, 0, 0, 1512, 982);
  expect(full).toEqual({ x: 0, y: 0, width: 1512, height: 982, touchesMenuBar: true, isFullscreen: true });

  const secondary = computeRegionFrameBounds(1512, 0, 1920, 1080, 1512, 0, 1920, 1080);
  expect(secondary).toEqual({ x: 1512, y: 0, width: 1920, height: 1080, touchesMenuBar: true, isFullscreen: true });
});

test("resolveLanguage handles system/en/zh and EN dictionary has no untranslated Chinese copy", () => {
  expect(resolveLanguage("system", "zh-CN")).toBe("zh");
  expect(resolveLanguage("system", "zh-Hans-CN")).toBe("zh");
  expect(resolveLanguage("system", "en-US")).toBe("en");
  expect(resolveLanguage("system", "ja-JP")).toBe("en");
  expect(resolveLanguage("en", "zh-CN")).toBe("en");
  expect(resolveLanguage("zh", "en-US")).toBe("zh");

  const en = getStrings("en");
  const zh = getStrings("zh");
  expect(en.obStep2TitleNoPerm).toBe("Global Shortcuts");
  expect(en.obStep3SubTray).toContain("system tray");
  expect(zh.obStep3SubTray).toContain("系统托盘");
  // Every EN string value except the native language selector label ("简体中文") should contain no CJK chars
  for (const [k, v] of Object.entries(en)) {
    if (k === "langZh") continue;
    if (typeof v === "string") {
      expect(/[\u4e00-\u9fff]/.test(v)).toBe(false);
    }
  }
});

test("PinWindow zooms via mouse wheel and updates scale badge", async () => {
  const app = await open("./V04PanelsFixture.tsx", {
    width: 1100,
    height: 920,
    platform: "macos",
  });

  expect(app.shows("id:pin-root")).toBe(true);
  await app.wheel("id:pin-root", { y: -30 });
  const scaleText = app.texts().find((t) => t.endsWith("%"));
  expect(scaleText).toBeDefined();
  const pct = Number.parseInt(scaleText!.replace("%", ""), 10);
  expect(pct).toBeGreaterThan(100);
  expect(app.texts().some((t) => t.startsWith("pin:resize:"))).toBe(true);
});

test("formatHotkeyLabel formats PrintScreen and platform modifiers consistently", () => {
  expect(formatHotkeyLabel("printscreen", "windows")).toBe("PrtSc");
  expect(formatHotkeyLabel("printscreen", "linux")).toBe("PrtSc");
  expect(formatHotkeyLabel("mod+shift+a", "windows")).toBe("Ctrl+Shift+A");
  expect(formatHotkeyLabel("mod+shift+a", "macos")).toBe("⌘ ⇧ A");
});

test("HistoryWindow filters items live by offline OCR text, copies OCR text, and PinWindow toggles click-through", async () => {
  const app = await open("./V04PanelsFixture.tsx", {
    width: 1100,
    height: 980,
    platform: "macos",
  });

  // Search by OCR text inside h-1 ("econnrefused") -> h-1 stays visible, h-2 filtered out
  expect(app.shows("id:history-search-input")).toBe(true);
  expect(app.shows("id:history-ocr-snippet-h-1")).toBe(true);
  await app.type("id:history-search-input", "econnrefused");
  expect(app.shows("id:history-item-h-1")).toBe(true);
  expect(app.shows("id:history-item-h-2")).toBe(false);
  expect(app.texts()).toContain("1 / 2");

  // Copy OCR text directly from matched item
  await app.press("id:history-copy-ocr-h-1");
  expect(app.texts()).toContain("history:ocr:h-1");

  // Clear search restores both items
  await app.press("id:history-search-clear");
  expect(app.shows("id:history-item-h-2")).toBe(true);

  // PinWindow hover HUD triggers offline OCR, toggles click-through, and middle-click closes
  await app.hover("id:pin-root");
  await app.press("id:pin-ocr");
  expect(app.texts()).toContain("pin:ocr");

  await app.press("id:pin-image-area", { button: "middle" });
  expect(app.texts()).toContain("pin:close");

  await app.press("id:pin-clickthrough");
  expect(app.texts()).toContain("pin:passthrough:on");
  expect(app.shows("id:pin-passthrough-badge")).toBe(true);
});
