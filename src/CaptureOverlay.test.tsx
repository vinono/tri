import { expect, open, test } from "nsh/test";

test("clicking a window shows single-row pure-icon toolbar and reveals text only on hover", async () => {
  const app = await open("./CaptureOverlayFixture.tsx", {
    width: 1200,
    height: 800,
    platform: "macos",
    clock: {},
  });

  // Click inside Safari window (350..870, 220..620)
  await app.press("id:capture-canvas", { position: { x: 500, y: 350 } });

  expect(app.shows("id:capture-toolbar")).toBe(true);
  // Scheme A: secondary property bar stays collapsed until an annotation tool is chosen
  expect(app.shows("id:capture-subtoolbar")).toBe(false);

  // Zero permanent text labels or emojis on the toolbar
  const idleTexts = app.texts();
  expect(idleTexts.some((t) => t.includes("Safari") && t.includes("520 × 400"))).toBe(true);
  expect(idleTexts).not.toContain("✓ 复制");
  expect(idleTexts).not.toContain("复制到剪贴板");
  expect(idleTexts).not.toContain("保存 PNG");
  expect(idleTexts).not.toContain("重选");
  expect(idleTexts).not.toContain("📌 贴图");

  // Hovering over the Copy icon button reveals its tooltip text + shortcut deterministically via manual clock
  await app.hover("id:capture-copy");
  await app.clock!.runFor(700);
  expect(app.texts()).toContain("复制到剪贴板");
  expect(app.texts()).toContain("Enter");

  // Clicking copy triggers onCopy with the selected window rect
  await app.press("id:capture-copy");
  expect(app.texts()).toContain("copied:350,220,520x400:annot=0:");
});

test("dragging freely creates a custom selection, toolbar omits reselect, and single Esc exits", async () => {
  const app = await open("./CaptureOverlayFixture.tsx", {
    width: 1200,
    height: 800,
    platform: "macos",
  });

  // Drag on the canvas (starts at center 600,400 and drags by +220, +140)
  await app.drag("id:capture-canvas", { x: 220, y: 140 });

  expect(app.shows("id:capture-toolbar")).toBe(true);
  expect(app.shows("id:capture-reselect")).toBe(false);
  expect(app.texts().some((t) => t.startsWith("自由选区 · "))).toBe(true);

  // Single Escape exits capture immediately
  await app.keyboard.press("escape");
  expect(app.texts()).toContain("cancelled");
});

test("Scheme A sub-bar expands only when an annotation tool is active and exports rect", async () => {
  const app = await open("./CaptureOverlayFixture.tsx", {
    width: 1200,
    height: 800,
    platform: "macos",
  });

  await app.press("id:capture-canvas", { position: { x: 500, y: 350 } });
  expect(app.shows("id:capture-subtoolbar")).toBe(false);

  // Activating shape expands the sub-bar with triangle/rect/circle toggle, color swatches, and unified slider
  await app.press("id:tool-rect");
  expect(app.shows("id:capture-subtoolbar")).toBe(true);
  expect(app.shows("id:shape-triangle")).toBe(true);
  expect(app.shows("id:shape-rect")).toBe(true);
  expect(app.shows("id:shape-circle")).toBe(true);
  expect(app.shows("id:annot-color-0")).toBe(true);
  expect(app.shows("id:annot-size-slider")).toBe(true);

  // Mosaic hides irrelevant color swatches while keeping the unified size slider
  await app.press("id:tool-mosaic");
  expect(app.shows("id:capture-subtoolbar")).toBe(true);
  expect(app.shows("id:annot-color-0")).toBe(false);
  expect(app.shows("id:annot-size-slider")).toBe(true);

  // Switch back to shape, pick triangle and circle, draw inside the selection
  await app.press("id:tool-rect");
  await app.press("id:shape-triangle");
  await app.drag("id:capture-canvas", { x: 90, y: 70 });
  await app.press("id:shape-circle");
  await app.drag("id:capture-canvas", { x: 120, y: 80 });

  await app.press("id:capture-copy");
  expect(app.texts()).toContain("copied:350,220,520x400:annot=2:triangle,circle");
});

test("number tool stamps sequential 1, 2, 3 badges and undo removes the last one", async () => {
  const app = await open("./CaptureOverlayFixture.tsx", {
    width: 1200,
    height: 800,
    platform: "macos",
  });

  await app.press("id:capture-canvas", { position: { x: 500, y: 350 } });
  await app.press("id:tool-number");

  // Three clicks inside the selection stamp 1, 2, 3 (never 2, 4, 6)
  await app.press("id:capture-canvas", { position: { x: 450, y: 300 } });
  await app.press("id:capture-canvas", { position: { x: 550, y: 380 } });
  await app.press("id:capture-canvas", { position: { x: 650, y: 450 } });

  // Undo removes badge 3; copy proves 1 and 2 remain in exact sequence
  await app.press("id:annot-undo");
  await app.press("id:capture-copy");
  expect(app.texts()).toContain("copied:350,220,520x400:annot=2:number#1,number#2");
});

test("text tool shows no placeholder hint and auto-commits on copy, and mosaic creates opaque tiles", async () => {
  const app = await open("./CaptureOverlayFixture.tsx", {
    width: 1200,
    height: 800,
    platform: "macos",
  });

  await app.press("id:capture-canvas", { position: { x: 500, y: 350 } });

  // Draw a mosaic across the center (600,400 -> 780,454 = 180x54, at 18pt block -> 10x3 opaque tiles)
  await app.press("id:tool-mosaic");
  await app.drag("id:capture-canvas", { x: 180, y: 54 });

  // Switch to text tool and click inside selection
  await app.press("id:tool-text");
  await app.press("id:capture-canvas", { position: { x: 420, y: 280 } });

  // Must NOT render redundant placeholder text
  expect(app.texts()).not.toContain("输入文字，回车确认");

  await app.type("id:annotation-text-input", "重点标记");
  // Clicking Copy directly auto-commits the open text draft without needing Enter first
  await app.press("id:capture-copy");
  expect(app.texts()).toContain("copied:350,220,520x400:annot=2:mosaic(10x3),text(重点标记)");
});

test("pin icon button triggers onPin with selection and annotations", async () => {
  const app = await open("./CaptureOverlayFixture.tsx", {
    width: 1200,
    height: 800,
    platform: "macos",
  });

  await app.press("id:capture-canvas", { position: { x: 500, y: 350 } });
  await app.press("id:tool-number");
  await app.press("id:capture-canvas", { position: { x: 450, y: 300 } });

  await app.press("id:capture-pin");
  expect(app.texts()).toContain("pinned:350,220,520x400:annot=1:number");
});

test("dragging a resize handle adjusts the selection bounds", async () => {
  const app = await open("./CaptureOverlayFixture.tsx", {
    width: 1200,
    height: 800,
    platform: "macos",
  });

  // Select Safari window: (350, 220, 520x400) -> bottom-right is (870, 620)
  await app.press("id:capture-canvas", { position: { x: 500, y: 350 } });

  // Drag bottom-right handle by (+50, -40)
  await app.drag("id:handle-br", { x: 50, y: -40 });

  await app.press("id:capture-copy");
  expect(app.texts()).toContain("copied:350,220,570x360:annot=0:");
});

test("dragging inside a selected region moves it without changing size", async () => {
  const app = await open("./CaptureOverlayFixture.tsx", {
    width: 1200,
    height: 800,
    platform: "macos",
  });

  // Select Safari window: (350, 220, 520x400)
  await app.press("id:capture-canvas", { position: { x: 500, y: 350 } });

  // Drag from center of canvas (600, 400 — inside the selection) by (+40, -30)
  await app.drag("id:capture-canvas", { x: 40, y: -30 });

  await app.press("id:capture-copy");
  expect(app.texts()).toContain("copied:390,190,520x400:annot=0:");
});

test("hovering shows live pixel magnifier, Tab toggles HEX/RGB, and C picks color", async () => {
  const app = await open("./CaptureOverlayFixture.tsx", {
    width: 1200,
    height: 800,
    platform: "macos",
  });

  // Move pointer over canvas in hover mode to activate pixel magnifier
  await app.hover("id:capture-canvas");
  expect(app.shows("id:pixel-magnifier")).toBe(true);
  expect(app.texts()).toContain("#BD93F9");

  // Tab toggles HEX -> RGB display inside magnifier
  await app.keyboard.press("tab");
  expect(app.texts()).toContain("rgb(189, 147, 249)");

  // Pressing C copies the active formatted pixel color
  await app.keyboard.press("c");
  expect(app.texts()).toContain("color:rgb(189, 147, 249)");
});

test("highlighter supports horizontal strokes and spotlight hides colors while exporting both", async () => {
  const app = await open("./CaptureOverlayFixture.tsx", {
    width: 1200,
    height: 800,
    platform: "macos",
  });

  await app.press("id:capture-canvas", { position: { x: 500, y: 350 } });

  // Draw a pure horizontal highlighter stroke (dy = 0 must still commit)
  await app.press("id:tool-highlighter");
  expect(app.shows("id:annot-color-0")).toBe(true);
  await app.drag("id:capture-canvas", { x: 140, y: 0 });

  // Switch to spotlight: hides irrelevant color swatches, shows △/□/○ shape selector + dim strength slider
  await app.press("id:tool-spotlight");
  expect(app.shows("id:annot-color-0")).toBe(false);
  expect(app.shows("id:annot-size-slider")).toBe(true);
  expect(app.shows("id:spotlight-shape-triangle")).toBe(true);
  expect(app.shows("id:spotlight-shape-rect")).toBe(true);
  expect(app.shows("id:spotlight-shape-circle")).toBe(true);
  await app.press("id:spotlight-shape-circle");
  await app.drag("id:capture-canvas", { x: 120, y: 90 });
  await app.press("id:spotlight-shape-triangle");
  await app.drag("id:capture-canvas", { x: 90, y: 80 });

  await app.press("id:capture-copy");
  expect(app.texts()).toContain("copied:350,220,520x400:annot=3:highlighter,spotlight,spotlight");
});

test("corner radius handles appear near selection corners and drag to round directly without backdrop", async () => {
  const app = await open("./CaptureOverlayFixture.tsx", {
    width: 1200,
    height: 800,
    platform: "macos",
  });

  // Select Safari window: (350, 220, 520x400)
  await app.press("id:capture-canvas", { position: { x: 500, y: 350 } });
  expect(app.shows("id:tool-backdrop")).toBe(false);

  // Cursor at center (500, 350) is far from corners -> corner radius handles stay hidden
  expect(app.shows("id:corner-radius-tl")).toBe(false);

  // Moving cursor near top-left corner (350, 220) reveals the Figma-style corner radius handles
  await app.hover("id:handle-tl");
  expect(app.shows("id:corner-radius-tl")).toBe(true);

  // Drag top-left corner radius handle inward by (+20, +20) -> 20px pure rounded corners + rounded dim mask
  await app.drag("id:corner-radius-tl", { x: 20, y: 20 });
  expect(app.shows("id:capture-subtoolbar")).toBe(false);
  expect(app.shows("id:rounded-corner-mask")).toBe(true);
  expect(app.texts().some((t) => t.includes("圆角 20"))).toBe(true);

  await app.press("id:capture-copy");
  expect(app.texts()).toContain("copied:350,220,520x400:annot=0::r=20");
});

test("toolbar triggers scrolling capture, GIF recording, OCR, and multi-QR numbered badge selection", async () => {
  const app = await open("./CaptureOverlayFixture.tsx", {
    width: 1200,
    height: 800,
    platform: "macos",
  });

  await app.press("id:capture-canvas", { position: { x: 500, y: 350 } });
  expect(app.shows("id:tool-scroll")).toBe(true);
  expect(app.shows("id:tool-gif")).toBe(true);
  expect(app.shows("id:tool-ocr")).toBe(true);
  expect(app.shows("id:tool-qr")).toBe(true);

  await app.press("id:tool-scroll");
  expect(app.texts()).toContain("scroll:350,220,520x400");

  await app.press("id:tool-gif");
  expect(app.texts()).toContain("gif:350,220,520x400");

  await app.keyboard.press("o");
  expect(app.texts()).toContain("ocr:350,220,520x400");

  // Scan QR finds 2 codes -> renders numbered 1 / 2 badges; clicking badge 2 copies link #2
  await app.press("id:tool-qr");
  expect(app.shows("id:qr-badge-1")).toBe(true);
  expect(app.shows("id:qr-badge-2")).toBe(true);
  await app.press("id:qr-badge-2");
  expect(app.texts()).toContain("qr:https://example.com/second");
});

test("emoji sticker stamps, annotations can be selected, moved, and deleted with Backspace, and custom toolbar hides unchecked tools", async () => {
  const app = await open("./CaptureOverlayFixture.tsx", {
    width: 1200,
    height: 800,
    platform: "macos",
  });

  await app.press("id:capture-canvas", { position: { x: 500, y: 350 } });

  // Stamp 🔥 emoji at canvas center (600, 400 -> selection-relative 250, 180)
  await app.press("id:tool-emoji");
  await app.press("id:emoji-pick-3");
  await app.press("id:capture-canvas", { position: { x: 600, y: 400 } });

  // Exit emoji tool to pointer mode, drag the emoji at (600, 400) by (+40, +30)
  await app.press("id:tool-emoji");
  await app.drag("id:capture-canvas", { x: 40, y: 30 });

  await app.press("id:capture-copy");
  expect(app.texts()).toContain("copied:350,220,520x400:annot=1:emoji(🔥)@290,210");

  // Select the moved emoji at (640, 430) and press Backspace to delete it
  await app.press("id:capture-canvas", { position: { x: 640, y: 430 } });
  await app.keyboard.press("backspace");
  await app.press("id:capture-copy");
  expect(app.texts()).toContain("copied:350,220,520x400:annot=0:");

  // Restrict toolbar to only shape + arrow -> other optional icons hide while Undo & Copy remain
  await app.press("id:fixture-minimal-toolbar");
  expect(app.shows("id:tool-rect")).toBe(true);
  expect(app.shows("id:tool-arrow")).toBe(true);
  expect(app.shows("id:tool-mosaic")).toBe(false);
  expect(app.shows("id:tool-qr")).toBe(false);
  expect(app.shows("id:annot-undo")).toBe(true);
  expect(app.shows("id:capture-copy")).toBe(true);
});

test("selection handles and corner radius remain editable while an annotation tool is active", async () => {
  const app = await open("./CaptureOverlayFixture.tsx", {
    width: 1200,
    height: 800,
    platform: "macos",
  });

  // Select Safari window: (350, 220, 520x400) and activate triangle annotation tool
  await app.press("id:capture-canvas", { position: { x: 500, y: 350 } });
  await app.press("id:tool-rect");
  await app.press("id:shape-triangle");
  expect(app.shows("id:handle-br")).toBe(true);

  // Resize selection while triangle tool stays active (+40, -20 -> 560x380)
  await app.drag("id:handle-br", { x: 40, y: -20 });

  // Hover top-left handle to reveal inner corner radius dot while tool stays active, then round to 18px
  await app.hover("id:handle-tl");
  expect(app.shows("id:corner-radius-tl")).toBe(true);
  await app.drag("id:corner-radius-tl", { x: 18, y: 18 });

  await app.press("id:capture-copy");
  expect(app.texts()).toContain("copied:350,220,560x380:annot=0::r=18");
});

test("sub-bar omits Chinese width label and px unit, and inline number dropdown selects sequence style cleanly", async () => {
  const app = await open("./CaptureOverlayFixture.tsx", {
    width: 1200,
    height: 800,
    platform: "macos",
  });

  // Select Safari window and activate highlighter -> slider shows pure "18" (no "荧光笔宽" or "18px")
  await app.press("id:capture-canvas", { position: { x: 500, y: 350 } });
  await app.press("id:tool-highlighter");
  expect(app.shows("id:capture-subtoolbar")).toBe(true);
  expect(app.texts()).toContain("18");
  expect(app.texts().some((t) => t.includes("荧光笔宽") || t.includes("18px"))).toBe(false);

  // Switch to number tool -> open inline dropdown, select "a b c" (3 items), verify dropdown closes and updates trigger
  await app.press("id:tool-number");
  expect(app.shows("id:number-style-trigger")).toBe(true);
  expect(app.shows("id:number-style-menu")).toBe(false);

  await app.press("id:number-style-trigger");
  expect(app.shows("id:number-style-menu")).toBe(true);
  expect(app.shows("id:number-style-opt-lower")).toBe(true);
  expect(app.shows("id:number-style-opt-roman")).toBe(true);

  await app.press("id:number-style-opt-lower");
  expect(app.shows("id:number-style-menu")).toBe(false);
  expect(app.texts()).toContain("a b c");

  // Re-open menu and click canvas -> closes menu cleanly without stamping an accidental number
  await app.press("id:number-style-trigger");
  expect(app.shows("id:number-style-menu")).toBe(true);
  await app.press("id:capture-canvas", { position: { x: 500, y: 350 } });
  expect(app.shows("id:number-style-menu")).toBe(false);

  // Stamp one number at (460, 320), then click it again in number mode -> selects it instead of stamping a 2nd one!
  await app.press("id:capture-canvas", { position: { x: 460, y: 320 } });
  await app.press("id:capture-canvas", { position: { x: 460, y: 320 } });
  await app.keyboard.press("backspace");
  // Switch to mosaic -> dual-mode Mosaic / Blur toggle + corner radius slider are visible
  await app.press("id:tool-mosaic");
  expect(app.shows("id:mosaic-mode-mosaic")).toBe(true);
  expect(app.shows("id:mosaic-mode-blur")).toBe(true);
  expect(app.shows("id:mosaic-radius-slider")).toBe(true);
  await app.press("id:mosaic-mode-blur");

  // Switch to emoji -> "+" opens full categorized macOS Emoji Picker panel
  await app.press("id:tool-emoji");
  expect(app.shows("id:emoji-picker-open")).toBe(true);
  await app.press("id:emoji-picker-open");
  expect(app.shows("id:emoji-picker-panel")).toBe(true);
  expect(app.shows("id:emoji-cat-smileys")).toBe(true);
  expect(app.shows("id:emoji-cat-objects")).toBe(true);
  await app.press("id:emoji-cat-objects");
  await app.press("id:emoji-grid-item-0");
  expect(app.shows("id:emoji-picker-panel")).toBe(false);
});

test("fullscreen capture snaps on empty desktop click and F / Cmd+A shortcuts", async () => {
  const app = await open("./CaptureOverlayFixture.tsx", {
    width: 1200,
    height: 800,
    platform: "macos",
  });

  // Clicking empty desktop outside all windows snaps directly to Full Screen (0,0 1200x800)
  await app.press("id:capture-canvas", { position: { x: 20, y: 20 } });
  expect(app.shows("id:capture-toolbar")).toBe(true);
  await app.press("id:capture-copy");
  expect(app.texts()).toContain("copied:0,0,1200x800:annot=0:");

  // Pressing F also snaps immediately to Full Screen even after selecting a window
  const app2 = await open("./CaptureOverlayFixture.tsx", {
    width: 1200,
    height: 800,
    platform: "macos",
  });
  await app2.press("id:capture-canvas", { position: { x: 500, y: 350 } });
  await app2.keyboard.press("f");
  await app2.press("id:capture-copy");
  expect(app2.texts()).toContain("copied:0,0,1200x800:annot=0:");
});

test("layout invariants: floating toolbar and sub-bar remain unclipped inside viewport on window and fullscreen selections", async () => {
  const app = await open("./CaptureOverlayFixture.tsx", {
    width: 1200,
    height: 800,
    platform: "macos",
  });

  // 1. Window selection + active annotation sub-bar
  await app.press("id:capture-canvas", { position: { x: 500, y: 350 } });
  await app.press("id:tool-rect");

  const assertInsideViewport = (selector: string) => {
    const box = app.layout(selector);
    expect(box).not.toBeNull();
    expect(box!.hidden).toBe(false);
    expect(box!.clipped).toBe(false);
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.y).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(1200);
    expect(box!.y + box!.height).toBeLessThanOrEqual(800);
    expect(box!.width).toBeGreaterThan(20);
    expect(box!.height).toBeGreaterThan(20);
  };

  assertInsideViewport("id:capture-toolbar");
  assertInsideViewport("id:capture-subtoolbar");
  assertInsideViewport("id:capture-copy");

  const dockStyle = app.viewStyle("id:capture-toolbar");
  expect(dockStyle).not.toBeNull();
  expect(dockStyle!.opacity).toBeGreaterThan(0.5);

  const tree = app.layoutTree();
  expect(tree.length).toBeGreaterThan(0);

  // 2. Fullscreen selection: toolbar & re-opened sub-bar must clamp cleanly inside screen edges
  await app.keyboard.press("f");
  assertInsideViewport("id:capture-toolbar");
  await app.press("id:tool-rect");
  assertInsideViewport("id:capture-subtoolbar");
});
