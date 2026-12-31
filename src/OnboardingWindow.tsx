import { Canvas, effect, keymap, linkedSignal, signal, Text, View, type KeyEvent } from "nsh";
import { getStrings, type Strings } from "./i18n";
import { AppIcon, type IconName } from "./icons";
import { FONT_MONO, formatHotkeyLabel, resolveOsFamily, type NativeOsFamily, type ThemePalette } from "./theme";
import type { AppSettings, ResolvedLanguage } from "./types";

export const ONBOARDING_WIN_WIDTH = 540;
export const ONBOARDING_WIN_HEIGHT = 460;

type HotkeyTarget = "capture" | "record" | "history";

const MOD_ONLY = new Set(["meta", "shift", "control", "alt", "super", "command", "option"]);
const KEY_MAP: Record<string, string> = { " ": "space", "+": "plus", "-": "minus", ",": ",", ".": ".", "/": "/" };

function normKey(raw: string): string | null {
  if (!raw) return null;
  if (KEY_MAP[raw]) return KEY_MAP[raw];
  const l = raw.toLowerCase();
  if (l === "printscreen" || l === "prtsc" || l === "snapshot") return "printscreen";
  if (/^[a-z0-9]$/.test(l) || /^f([1-9]|1[0-2])$/.test(l)) return l;
  return l === "space" || l === "tab" || l === "enter" ? l : null;
}

export interface OnboardingWindowProps {
  settings: () => AppSettings;
  palette: () => ThemePalette;
  lang: () => ResolvedLanguage;
  strings: () => Strings;
  osFamily?: NativeOsFamily;
  hasScreenPermission: () => boolean;
  onRefreshPermission: () => boolean;
  onOpenPermissionSettings: () => void;
  onChangeHotkey: (hk: string) => void;
  onChangeRecordHotkey: (hk: string) => void;
  onChangeHistoryHotkey: (hk: string) => void;
  onRecordingHotkeyChange: (rec: boolean) => void;
  onTryCapture: () => void;
  onFinish: () => void;
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const easeOutCubic = (t: number) => 1 - Math.pow(1 - clamp(t, 0, 1), 3);
const easeInOutCubic = (t: number) => {
  const x = clamp(t, 0, 1);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};
const easeOutBack = (t: number, s = 1.55) => {
  const x = clamp(t, 0, 1) - 1;
  return 1 + (s + 1) * x * x * x + s * x * x;
};

function bounceDrop(elapsed: number, yStart: number, yFloor: number, g: number, e: number) {
  if (elapsed <= 0) return { y: yStart, squash: 1, impact: 0 };
  const h0 = Math.max(1, yFloor - yStart);
  const t1 = Math.sqrt((2 * h0) / g);
  if (elapsed < t1) return { y: yStart + 0.5 * g * elapsed * elapsed, squash: 1, impact: 0 };
  let v = Math.sqrt(2 * g * h0) * e;
  let rem = elapsed - t1;
  let impact = Math.max(0, 1 - rem / 0.14);
  for (let b = 0; b < 4; b++) {
    const tb = (2 * v) / g;
    if (tb < 0.04) break;
    if (rem < tb) {
      const y = yFloor - (v * rem - 0.5 * g * rem * rem);
      const squash = b === 0 && rem < 0.09 ? 1 - 0.14 * Math.sin((rem / 0.09) * Math.PI) : 1;
      return { y: Math.min(yFloor, y), squash, impact };
    }
    rem -= tb;
    v *= e;
    impact = Math.max(impact, Math.max(0, 1 - rem / 0.11) * 0.55);
  }
  return { y: yFloor, squash: 1, impact: 0 };
}

export function OnboardingWindow(props: OnboardingWindowProps) {
  const step = signal<1 | 2 | 3>(1);
  const animT = linkedSignal<number>(() => (step() === 1 ? 0 : 3.6));
  const recordingTarget = signal<HotkeyTarget | null>(null);
  const recordHint = signal<string | null>(null);

  const pal = () => props.palette();
  const t = () => props.strings();
  const cfg = () => props.settings();
  const osFamily: NativeOsFamily = props.osFamily ?? resolveOsFamily();
  const isMacOs = osFamily === "macos";

  // Live 60fps opening animation — 1:1 port of docs/landing/index.html (△ □ ○ Drop -> Roll & Gather -> Snap!)
  let rafId: number | null = null;
  let animFallbackTimer: ReturnType<typeof setTimeout> | null = null;
  let animStart = 0;

  const stopAnim = () => {
    if (rafId !== null) {
      try { cancelAnimationFrame(rafId); } catch { /* ignore */ }
      rafId = null;
    }
    if (animFallbackTimer !== null) {
      clearTimeout(animFallbackTimer);
      animFallbackTimer = null;
    }
  };

  const playAnim = () => {
    stopAnim();
    animStart = 0;
    const tick = (now: number) => {
      if (!animStart) animStart = now;
      const elapsed = (now - animStart) / 1000;
      animT.set(Math.min(3.6, elapsed));
      if (elapsed < 3.6 && step() === 1) {
        rafId = requestAnimationFrame(tick);
      } else {
        rafId = null;
      }
    };
    try {
      rafId = requestAnimationFrame(tick);
    } catch {
      animFallbackTimer = setTimeout(() => {
        animFallbackTimer = null;
        animT.set(3.6);
      }, 0);
    }
  };

  effect(() => {
    if (step() === 1) playAnim();
    else stopAnim();
    return () => stopAnim();
  });

  // Poll screen recording permission every 1.2s while on Step 2 (macOS only)
  effect(() => {
    if (!isMacOs || step() !== 2) return;
    const initial = setTimeout(() => {
      props.onRefreshPermission();
    }, 0);
    const timer = setInterval(() => {
      props.onRefreshPermission();
    }, 1200);
    return () => {
      clearTimeout(initial);
      clearInterval(timer);
    };
  });

  const setRec = (target: HotkeyTarget | null) => {
    recordingTarget.set(target);
    recordHint.set(null);
    props.onRecordingHotkeyChange(target !== null);
  };

  const handleRecordKeyDown = (e: KeyEvent) => {
    const target = recordingTarget();
    if (!target) return;
    if (e.key.toLowerCase() === "escape") { setRec(null); return; }
    const hasMod = e.modifiers.platform || e.modifiers.control || e.modifiers.alt || e.modifiers.shift;
    const key = normKey(e.key);
    if (!key || MOD_ONLY.has(key)) return;
    if (!hasMod && key !== "printscreen" && !/^f([1-9]|1[0-2])$/.test(key)) { recordHint.set(t().recordNeedModifier); return; }
    const parts: string[] = [];
    if (e.modifiers.platform) parts.push("mod");
    if (e.modifiers.control) parts.push("ctrl");
    if (e.modifiers.alt) parts.push("alt");
    if (e.modifiers.shift) parts.push("shift");
    parts.push(key);
    const combo = parts.join("+");
    const cur = { capture: cfg().hotkey, record: cfg().recordHotkey, history: cfg().historyHotkey };
    if (Object.entries(cur).some(([k, v]) => k !== target && v === combo)) {
      recordHint.set(t().recordConflict);
      return;
    }
    if (target === "capture") props.onChangeHotkey(combo);
    else if (target === "record") props.onChangeRecordHotkey(combo);
    else props.onChangeHistoryHotkey(combo);
    setRec(null);
  };

  keymap.bind("escape", () => {
    if (recordingTarget() !== null) setRec(null);
  }, { when: "always" });

  const renderHotkeyItem = (target: HotkeyTarget, icon: IconName, label: string, shortcut: string) => {
    const isRec = () => recordingTarget() === target;
    return (
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingVertical: 8, paddingHorizontal: 12 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 9 }}>
          <View style={{
            width: 24, height: 24, borderRadius: 6.5, backgroundColor: pal().accentSoft,
            borderWidth: 1, borderColor: pal().accentBorder, justifyContent: "center", alignItems: "center",
          }}>
            <AppIcon name={icon} size={13} color={pal().accent} />
          </View>
          <Text style={{ fontSize: 12.5, fontWeight: "500", color: pal().inkPrimary }}>{label}</Text>
        </View>
        <View
          role="button"
          testID={`ob-hotkey-${target}`}
          onPress={() => setRec(isRec() ? null : target)}
          hoverStyle={{ borderColor: pal().accent }}
          activeStyle={{ scale: 0.96 }}
          style={{
            minWidth: 100, paddingHorizontal: 10, paddingVertical: 4.5, borderRadius: 7, alignItems: "center",
            backgroundColor: isRec() ? pal().accentSoft : pal().kbdBg,
            borderWidth: 1, borderBottomWidth: 2,
            borderColor: isRec() ? pal().accent : pal().kbdBorder, cursor: "pointer",
          }}
        >
          <Text style={{ fontFamily: FONT_MONO, fontSize: 11.5, fontWeight: "600", color: isRec() ? pal().accent : pal().kbdInk, fontVariant: ["tabular-nums"] }}>
            {isRec() ? t().recordingPrompt : formatHotkeyLabel(shortcut)}
          </Text>
        </View>
      </View>
    );
  };

  const CW = 492, CH = 200;

  return (
    <View
      testID="onboarding-window"
      captureKeys={recordingTarget() !== null ? "all" : "none"}
      onKeyDown={handleRecordKeyDown}
      style={{
        width: ONBOARDING_WIN_WIDTH, height: ONBOARDING_WIN_HEIGHT,
        backgroundColor: pal().surfaceWindow, flexDirection: "column", justifyContent: "space-between",
      }}
    >
      {/* Top Draggable Progress Header (clears macOS traffic lights on left or Win/Linux window buttons on right) */}
      <View
        desktop={{ windowDrag: true }}
        style={{
          height: 46,
          paddingLeft: isMacOs ? 80 : 20,
          paddingRight: isMacOs ? 20 : 80,
          flexDirection: "row", alignItems: "center", justifyContent: "space-between",
          borderBottomWidth: 1, borderBottomColor: pal().borderHairline, backgroundColor: pal().surfaceTitlebar,
        }}
      >
        <If when={isMacOs}>
          <View style={{ width: 32 }} />
        </If>
        <If when={!isMacOs}>
          <View style={{ width: 92, alignItems: "flex-start" }}>
            <Text style={{ fontFamily: FONT_MONO, fontSize: 10.5, fontWeight: "600", color: pal().inkMuted, fontVariant: ["tabular-nums"] }}>
              {`${step()} / 3`}
            </Text>
          </View>
        </If>
        <View testID="ob-step-dots" style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          {([1, 2, 3] as const).map((idx) => (
            <View style={{
              width: step() === idx ? 20 : 7, height: 7, borderRadius: 99,
              backgroundColor: step() === idx ? pal().accent : step() > idx ? pal().success : pal().toggleOff,
            }} />
          ))}
        </View>
        <If when={isMacOs}>
          <View style={{ width: 92, alignItems: "flex-end" }}>
            <Text style={{ fontFamily: FONT_MONO, fontSize: 10.5, fontWeight: "600", color: pal().inkMuted, fontVariant: ["tabular-nums"] }}>
              {`${step()} / 3`}
            </Text>
          </View>
        </If>
        <If when={!isMacOs}>
          <View style={{ width: 32 }} />
        </If>
      </View>

      {/* Main Step Body */}
      <View style={{ flex: 1, paddingHorizontal: 24, paddingVertical: 16, justifyContent: "center" }}>
        {/* STEP 1: 1:1 Landing Page △ □ ○ Drop -> Roll & Gather -> Snap! TRI Logo */}
        <If when={step() === 1}>
          <View style={{ alignItems: "center", gap: 14 }}>
            <View
              testID="ob-logo-stage"
              style={{
                position: "relative", width: CW, height: CH, borderRadius: 16, overflow: "hidden",
                backgroundColor: "#0d0f15", borderWidth: 1, borderColor: pal().borderStrong,
                boxShadow: "0 16px 40px rgba(0, 0, 0, 0.42)",
              }}
            >
              <Canvas
                style={{ width: CW, height: CH, pointerEvents: "none" }}
                draw={(c) => {
                  const elapsed = animT();
                  const LW = 720, LH = 224;
                  const S = 1.2;
                  const LOGO_W = 120 * S;
                  const CX = 360, CY = 114;
                  const LOGO_X = CX - LOGO_W / 2;
                  const LOGO_Y = CY - LOGO_W / 2;
                  const TR_TX = LOGO_X + 60 * S, TR_TY = LOGO_Y + 40.5 * S;
                  const SQ_TX = LOGO_X + 39.5 * S, SQ_TY = LOGO_Y + 77.5 * S;
                  const CI_TX = LOGO_X + 80.5 * S, CI_TY = LOGO_Y + 77.5 * S;
                  const SQ_SIDE = 18.4 * S, SQ_RX = 4 * S, CI_R = 9.6 * S, STROKE_W = 4.8 * S;
                  const HALF_H = SQ_SIDE / 2 + STROKE_W / 2;
                  const FLOOR = SQ_TY + HALF_H;

                  const rrect = (x: number, y: number, w: number, h: number, r: number) => {
                    const rr = Math.min(r, w / 2, h / 2);
                    c.beginPath();
                    c.moveTo(x + rr, y);
                    c.lineTo(x + w - rr, y);
                    c.quadraticCurveTo(x + w, y, x + w, y + rr);
                    c.lineTo(x + w, y + h - rr);
                    c.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
                    c.lineTo(x + rr, y + h);
                    c.quadraticCurveTo(x, y + h, x, y + h - rr);
                    c.lineTo(x, y + rr);
                    c.quadraticCurveTo(x, y, x + rr, y);
                    c.closePath();
                  };

                  // Stage background gradient + subtle purple/cyan radial glow (matches .snap-hero-stage)
                  const stageBg = c.createLinearGradient(0, 0, 0, CH);
                  stageBg.addColorStop(0, "#11131a");
                  stageBg.addColorStop(1, "#0d0f15");
                  c.fillStyle = stageBg;
                  c.fillRect(0, 0, CW, CH);
                  const stageGlow = c.createRadialGradient(CW * 0.5, CH * 0.56, 8, CW * 0.5, CH * 0.56, CW * 0.44);
                  stageGlow.addColorStop(0, "rgba(189, 147, 249, 0.12)");
                  stageGlow.addColorStop(0.55, "rgba(139, 233, 253, 0.04)");
                  stageGlow.addColorStop(1, "rgba(13, 15, 21, 0)");
                  c.fillStyle = stageGlow;
                  c.fillRect(0, 0, CW, CH);

                  // Uniform scale centered on CX=360 so circles & proportions are 1:1 with landing page
                  const uScale = CH / LH;
                  const offsetX = (CW - LW * uScale) / 2;
                  c.save();
                  c.translate(offsetX, 0);
                  c.scale(uScale, uScale);

                  // 1. Subtle studio drafting dot-grid & fading floor gradient line
                  c.fillStyle = "rgba(255, 255, 255, 0.055)";
                  for (let gx = 24; gx < LW; gx += 28) {
                    for (let gy = 20; gy < LH - 14; gy += 28) c.fillRect(gx, gy, 1.2, 1.2);
                  }
                  const floorFade = 1 - easeOutCubic((elapsed - 2.35) / 0.35);
                  if (floorFade > 0.01) {
                    const fGrad = c.createLinearGradient(90, FLOOR, LW - 90, FLOOR);
                    fGrad.addColorStop(0, "rgba(255,255,255,0)");
                    fGrad.addColorStop(0.5, `rgba(255,255,255,${0.14 * floorFade})`);
                    fGrad.addColorStop(1, "rgba(255,255,255,0)");
                    c.strokeStyle = fGrad;
                    c.lineWidth = 1;
                    c.beginPath(); c.moveTo(90, FLOOR); c.lineTo(LW - 90, FLOOR); c.stroke();
                  }

                  // 2. Drop -> Roll & Gather physics directly into exact logo coordinates
                  const sqDrop = bounceDrop(elapsed - 0.04, -30, SQ_TY, 1760, 0.46);
                  const ciDrop = bounceDrop(elapsed - 0.19, -30, CI_TY, 1740, 0.54);
                  const trDrop = bounceDrop(elapsed - 0.35, -36, SQ_TY + 1, 1720, 0.46);

                  const gatherP = easeInOutCubic((elapsed - 1.08) / 0.78);
                  const hopP = clamp((elapsed - 1.24) / 0.62, 0, 1);
                  const hopEase = easeInOutCubic(hopP);
                  const bumpElapsed = elapsed - 1.86;
                  const bumpWave = bumpElapsed > 0 && bumpElapsed < 0.34
                    ? Math.sin((bumpElapsed / 0.34) * Math.PI) * Math.exp(-bumpElapsed * 5.6)
                    : 0;

                  const sqX = lerp(200, SQ_TX, gatherP) - bumpWave * 4.5;
                  const sqY = sqDrop.y - Math.abs(Math.sin(gatherP * Math.PI * 2)) * 4.5 * (1 - gatherP * 0.65);
                  const sqRot = lerp(-0.36, 0, easeOutCubic(elapsed / 0.85)) + gatherP * Math.PI - bumpWave * 0.06;

                  const ciX = lerp(520, CI_TX, gatherP) + bumpWave * 4.5;
                  const ciY = ciDrop.y;
                  const ciRot = (ciX - 520) / CI_R;
                  const ciRollHint = clamp((elapsed - 1.05) / 0.15, 0, 1) * (1 - clamp((elapsed - 1.78) / 0.18, 0, 1));

                  const trX = TR_TX + Math.sin(hopP * Math.PI) * -5;
                  const trY = hopP <= 0
                    ? trDrop.y
                    : lerp(SQ_TY + 1, TR_TY, hopEase) - Math.sin(hopP * Math.PI) * 28 + bumpWave * 3;
                  const trRot = hopP <= 0
                    ? lerp(0.28, 0, easeOutCubic((elapsed - 0.35) / 0.70))
                    : Math.sin(hopP * Math.PI) * 0.14;
                  const trSquash = hopP > 0.85 ? 1 - bumpWave * 0.12 : trDrop.squash;

                  // Landing impact ripples
                  const drawFloorRipple = (x: number, impact: number, color: string) => {
                    if (impact <= 0.02) return;
                    c.save();
                    c.strokeStyle = color;
                    c.globalAlpha = impact * 0.5;
                    c.lineWidth = 1.5;
                    c.beginPath();
                    c.ellipse(x, FLOOR, 11 + (1 - impact) * 24, 2.8 + (1 - impact) * 2.5, 0, 0, Math.PI * 2);
                    c.stroke();
                    c.restore();
                  };
                  drawFloorRipple(200, sqDrop.impact, "#ff79c6");
                  drawFloorRipple(520, ciDrop.impact, "#8be9fd");
                  drawFloorRipple(360, trDrop.impact, "#50fa7b");

                  // 3. Viewfinder Lock-On -> Shutter Snap ("Snap!") -> Exact TRI Squircle App Icon
                  const lockP = easeOutBack((elapsed - 1.98) / 0.46, 1.3);
                  const snapElapsed = elapsed - 2.48;
                  const isSnapped = snapElapsed >= 0;
                  const snapEase = isSnapped ? easeOutCubic(clamp(snapElapsed / 0.34, 0, 1)) : 0;
                  const cardScale = isSnapped ? 1 + 0.055 * Math.sin(clamp(snapElapsed / 0.34, 0, 1) * Math.PI) : 1;

                  const vfSize = lerp(268, LOGO_W, clamp(lockP, 0, 1.04));
                  const vfX = CX - vfSize / 2;
                  const vfY = CY - vfSize / 2;
                  const sqInset = 2 * (vfSize / 120);
                  const sqRx = 28 * (vfSize / 120);

                  // Dim outside viewfinder during lock-on, soften cleanly after snap
                  if (elapsed >= 1.98) {
                    const dimIn = easeOutCubic((elapsed - 1.98) / 0.32);
                    const dimOut = isSnapped ? easeOutCubic(snapElapsed / 0.5) * 0.36 : 0;
                    const dimAlpha = Math.max(0, 0.56 * dimIn - dimOut);
                    c.save();
                    c.fillStyle = `rgba(6, 7, 11, ${dimAlpha})`;
                    c.beginPath();
                    c.rect(-120, 0, LW + 240, LH);
                    const rx = vfX + sqInset, ry = vfY + sqInset, rw = vfSize - sqInset * 2, rr = Math.min(sqRx, rw / 2);
                    c.moveTo(rx + rr, ry);
                    c.lineTo(rx + rw - rr, ry);
                    c.quadraticCurveTo(rx + rw, ry, rx + rw, ry + rr);
                    c.lineTo(rx + rw, ry + rw - rr);
                    c.quadraticCurveTo(rx + rw, ry + rw, rx + rw - rr, ry + rw);
                    c.lineTo(rx + rr, ry + rw);
                    c.quadraticCurveTo(rx, ry + rw, rx, ry + rw - rr);
                    c.lineTo(rx, ry + rr);
                    c.quadraticCurveTo(rx, ry, rx + rr, ry);
                    c.closePath();
                    c.fill("evenodd");
                    c.restore();
                  }

                  // Everything inside the TRI App Icon squircle
                  c.save();
                  if (isSnapped) {
                    c.translate(CX, CY);
                    c.scale(cardScale, cardScale);
                    c.translate(-CX, -CY);

                    const bx = LOGO_X + 2 * S, by = LOGO_Y + 2 * S, bw = 116 * S, br = 28 * S;
                    c.save();
                    c.globalAlpha = snapEase;
                    c.shadowColor = "rgba(0, 0, 0, 0.62)";
                    c.shadowBlur = 32;
                    c.shadowOffsetY = 12;
                    const bgGrad = c.createLinearGradient(bx, by, bx + bw, by + bw);
                    bgGrad.addColorStop(0, "#30344a");
                    bgGrad.addColorStop(0.55, "#1e2030");
                    bgGrad.addColorStop(1, "#131520");
                    rrect(bx, by, bw, bw, br);
                    c.fillStyle = bgGrad;
                    c.fill();
                    c.restore();

                    // Top-left radial optical sheen
                    c.save();
                    c.globalAlpha = snapEase;
                    rrect(bx, by, bw, bw, br);
                    c.clip();
                    const sheen = c.createRadialGradient(bx + bw * 0.30, by + bw * 0.18, 2, bx + bw * 0.30, by + bw * 0.18, bw * 0.72);
                    sheen.addColorStop(0, "rgba(189, 147, 249, 0.22)");
                    sheen.addColorStop(1, "rgba(189, 147, 249, 0)");
                    c.fillStyle = sheen;
                    c.fillRect(bx, by, bw, bw);
                    c.restore();

                    // Squircle border
                    c.save();
                    c.globalAlpha = snapEase;
                    rrect(bx, by, bw, bw, br);
                    c.lineWidth = 1.8 * S;
                    c.strokeStyle = "rgba(189, 147, 249, 0.46)";
                    c.stroke();
                    c.restore();

                    // 3 circular keycap wells from assets/app-icon.svg
                    const wellP = easeOutBack(clamp((snapElapsed - 0.04) / 0.36, 0, 1), 1.3);
                    const wells: [number, number, string][] = [
                      [TR_TX, TR_TY, "rgba(80, 250, 123, 0.14)"],
                      [SQ_TX, SQ_TY, "rgba(255, 121, 198, 0.14)"],
                      [CI_TX, CI_TY, "rgba(139, 233, 253, 0.14)"],
                    ];
                    c.save();
                    c.globalAlpha = clamp(wellP, 0, 1);
                    for (const [wx, wy, wf] of wells) {
                      c.beginPath();
                      c.arc(wx, wy, 18.5 * S * clamp(wellP, 0.6, 1.04), 0, Math.PI * 2);
                      c.fillStyle = wf;
                      c.fill();
                      c.lineWidth = 1.2 * S;
                      c.strokeStyle = "rgba(255, 255, 255, 0.10)";
                      c.stroke();
                    }
                    c.restore();
                  }

                  // Contact floor shadows while rolling
                  if (!isSnapped) {
                    const shadowOf = (x: number, y: number, maxR: number) => {
                      const h = Math.max(0, FLOOR - y - HALF_H);
                      const a = clamp(0.32 * (1 - h / 160), 0, 0.32);
                      if (a <= 0.01) return;
                      c.fillStyle = `rgba(0,0,0,${a})`;
                      c.beginPath();
                      c.ellipse(x, FLOOR + 1, maxR * (1 - h / 240), 2.8, 0, 0, Math.PI * 2);
                      c.fill();
                    };
                    shadowOf(sqX, sqY, 14);
                    shadowOf(ciX, ciY, 14);
                    shadowOf(trX, trY, 14);
                  }

                  // 3 exact TRI logo shapes with squash & glow
                  const glowAmt = isSnapped ? 0.55 : 1.0;

                  // Square
                  c.save();
                  c.translate(sqX, sqY); c.rotate(sqRot); c.scale(2 - sqDrop.squash, sqDrop.squash);
                  c.shadowColor = `rgba(255, 121, 198, ${0.55 * glowAmt})`; c.shadowBlur = 12 * glowAmt;
                  rrect(-SQ_SIDE / 2, -SQ_SIDE / 2, SQ_SIDE, SQ_SIDE, SQ_RX);
                  c.fillStyle = "rgba(255, 121, 198, 0.24)"; c.fill();
                  c.lineWidth = STROKE_W; c.strokeStyle = "#ff79c6"; c.stroke();
                  c.restore();

                  // Circle + rolling highlight arc
                  c.save();
                  c.translate(ciX, ciY); c.rotate(ciRot); c.scale(2 - ciDrop.squash, ciDrop.squash);
                  c.shadowColor = `rgba(139, 233, 253, ${0.55 * glowAmt})`; c.shadowBlur = 12 * glowAmt;
                  c.beginPath(); c.arc(0, 0, CI_R, 0, Math.PI * 2);
                  c.fillStyle = "rgba(139, 233, 253, 0.24)"; c.fill();
                  c.lineWidth = STROKE_W; c.strokeStyle = "#8be9fd"; c.stroke();
                  if (ciRollHint > 0.02) {
                    c.shadowBlur = 0;
                    c.strokeStyle = `rgba(255, 255, 255, ${0.55 * ciRollHint})`;
                    c.lineWidth = 1.6; c.lineCap = "round";
                    c.beginPath(); c.arc(0, 0, CI_R - 4.2, -0.5, 0.65); c.stroke();
                  }
                  c.restore();

                  // Triangle
                  c.save();
                  c.translate(trX, trY); c.rotate(trRot); c.scale(2 - trSquash, trSquash);
                  c.shadowColor = `rgba(80, 250, 123, ${0.55 * glowAmt})`; c.shadowBlur = 12 * glowAmt;
                  c.beginPath();
                  c.moveTo(0, (29.8 - 40.5) * S);
                  c.lineTo((71.4 - 60) * S, (49.4 - 40.5) * S);
                  c.lineTo((48.6 - 60) * S, (49.4 - 40.5) * S);
                  c.closePath();
                  c.fillStyle = "rgba(80, 250, 123, 0.24)"; c.fill();
                  c.lineWidth = STROKE_W; c.lineJoin = "round"; c.strokeStyle = "#50fa7b"; c.stroke();
                  c.restore();

                  // 4-corner purple viewfinder brackets + live size pill
                  if (elapsed >= 1.98) {
                    const vfAlpha = easeOutCubic((elapsed - 1.98) / 0.24);
                    const sc = vfSize / 120;
                    const p = (v: number) => v * sc;
                    c.save();
                    c.globalAlpha = vfAlpha;
                    c.shadowColor = `rgba(189, 147, 249, ${isSnapped ? 0.35 : 0.65})`;
                    c.shadowBlur = isSnapped ? 8 : 14;
                    c.translate(vfX, vfY);
                    c.strokeStyle = "#bd93f9";
                    c.lineWidth = 5.2 * sc;
                    c.lineCap = "round";
                    c.lineJoin = "round";
                    c.beginPath();
                    c.moveTo(p(14), p(35)); c.lineTo(p(14), p(23)); c.quadraticCurveTo(p(14), p(14), p(23), p(14)); c.lineTo(p(35), p(14));
                    c.moveTo(p(85), p(14)); c.lineTo(p(97), p(14)); c.quadraticCurveTo(p(106), p(14), p(106), p(23)); c.lineTo(p(106), p(35));
                    c.moveTo(p(106), p(85)); c.lineTo(p(106), p(97)); c.quadraticCurveTo(p(106), p(106), p(97), p(106)); c.lineTo(p(85), p(106));
                    c.moveTo(p(35), p(106)); c.lineTo(p(23), p(106)); c.quadraticCurveTo(p(14), p(106), p(14), p(97)); c.lineTo(p(14), p(85));
                    c.stroke();
                    c.restore();

                    const pillW = 148, pillH = 21;
                    const pillX = vfX + 4, pillY = Math.max(10, vfY - 26);
                    c.save();
                    c.globalAlpha = vfAlpha;
                    rrect(pillX, pillY, pillW, pillH, 7);
                    c.fillStyle = "rgba(24, 26, 36, 0.94)"; c.fill();
                    c.lineWidth = 1; c.strokeStyle = "rgba(255, 255, 255, 0.16)"; c.stroke();
                    c.fillStyle = isSnapped ? "#bd93f9" : "#50fa7b";
                    c.beginPath(); c.arc(pillX + 11, pillY + pillH / 2, 3, 0, Math.PI * 2); c.fill();
                    c.fillStyle = "#f1f3f8";
                    c.font = '600 10px ui-monospace, "SF Mono", Menlo, monospace';
                    c.textAlign = "left";
                    c.textBaseline = "middle";
                    c.fillText("TRI · 120 × 120 · R28", pillX + 20, pillY + pillH / 2 + 0.5);
                    c.restore();
                  }

                  // Optical shutter flash inside squircle
                  if (isSnapped && snapElapsed < 0.36) {
                    const flashA = Math.pow(1 - snapElapsed / 0.36, 2.2) * 0.92;
                    const bx = LOGO_X + 2 * S, by = LOGO_Y + 2 * S, bw = 116 * S, br = 28 * S;
                    c.save();
                    rrect(bx, by, bw, bw, br);
                    c.fillStyle = `rgba(248, 244, 255, ${flashA})`; c.fill();
                    c.restore();
                  }

                  // Tiny TRI floating micro-dock pill below snapped logo
                  if (isSnapped) {
                    const dockP = easeOutBack(clamp((snapElapsed - 0.10) / 0.35, 0, 1), 1.4);
                    const dockW = 104, dockH = 22;
                    const dockX = CX - dockW / 2;
                    const dockY = LOGO_Y + LOGO_W + 8 + (1 - dockP) * 6;
                    c.save();
                    c.globalAlpha = clamp(dockP, 0, 1);
                    c.shadowColor = "rgba(0,0,0,0.45)"; c.shadowBlur = 12;
                    rrect(dockX, dockY, dockW, dockH, 99);
                    c.fillStyle = "rgba(24, 26, 36, 0.94)"; c.fill();
                    c.shadowBlur = 0;
                    c.lineWidth = 1; c.strokeStyle = "rgba(255,255,255,0.16)"; c.stroke();
                    const dotCols = ["#50fa7b", "#ff79c6", "#8be9fd"];
                    for (let i = 0; i < dotCols.length; i++) {
                      c.fillStyle = dotCols[i];
                      c.beginPath(); c.arc(dockX + 16 + i * 14, dockY + dockH / 2, 3, 0, Math.PI * 2); c.fill();
                    }
                    c.fillStyle = "rgba(255,255,255,0.14)";
                    c.fillRect(dockX + 54, dockY + 5, 1, 12);
                    rrect(dockX + 61, dockY + 4, 36, 14, 99);
                    c.fillStyle = "#f1f3f8"; c.fill();
                    c.fillStyle = "#101218";
                    c.font = '700 8.5px ui-monospace, "SF Mono", Menlo, monospace';
                    c.textAlign = "center"; c.textBaseline = "middle";
                    c.fillText("PIN ✓", dockX + 79, dockY + 11.5);
                    c.restore();
                  }
                  c.restore(); // end snapped logo transform

                  // Expanding purple shockwave ring + tilted "Snap!" callout
                  if (isSnapped) {
                    if (snapElapsed < 0.50) {
                      const rw = easeOutCubic(snapElapsed / 0.50);
                      const bx = LOGO_X + 2 * S, by = LOGO_Y + 2 * S, bw = 116 * S, br = 28 * S;
                      c.save();
                      c.globalAlpha = (1 - rw) * 0.55;
                      rrect(bx - rw * 24, by - rw * 24, bw + rw * 48, bw + rw * 48, br + rw * 8);
                      c.lineWidth = 1.6; c.strokeStyle = "#bd93f9"; c.stroke();
                      c.restore();
                    }
                    const popP = easeOutBack(clamp(snapElapsed / 0.28, 0, 1), 1.8);
                    const tagX = LOGO_X + LOGO_W + 34;
                    const tagY = 66 - easeOutCubic(clamp(snapElapsed / 0.48, 0, 1)) * 8;
                    c.save();
                    c.translate(tagX, tagY);
                    c.rotate(0.08);
                    c.scale(popP, popP);
                    rrect(-30, -13, 60, 26, 99);
                    c.fillStyle = "rgba(189, 147, 249, 0.22)"; c.fill();
                    c.lineWidth = 1.25; c.strokeStyle = "rgba(189, 147, 249, 0.72)"; c.stroke();
                    c.fillStyle = "#f4ecff";
                    c.font = '700 11.5px -apple-system, BlinkMacSystemFont, ui-monospace, monospace';
                    c.textAlign = "center"; c.textBaseline = "middle";
                    c.fillText("Snap!", 0, 0.5);
                    c.restore();
                  }

                  c.restore();
                }}
              />
            </View>

            <View style={{ alignItems: "center", gap: 6, paddingHorizontal: 16 }}>
              <Text style={{ fontSize: 19, fontWeight: "700", color: pal().inkPrimary, textAlign: "center" }}>
                {t().obWelcomeTitle}
              </Text>
              <Text style={{ fontSize: 12.5, color: pal().inkSecondary, textAlign: "center" }}>
                {t().obWelcomeSub}
              </Text>
            </View>
          </View>
        </If>

        {/* STEP 2: Unified Screen Recording Permission (macOS) + 3 Global Hotkeys */}
        <If when={step() === 2}>
          <View style={{ gap: 13 }}>
            <View style={{ gap: 3 }}>
              <Text style={{ fontSize: 17, fontWeight: "700", color: pal().inkPrimary }}>
                {isMacOs ? t().obStep2Title : t().obStep2TitleNoPerm}
              </Text>
              <Text style={{ fontSize: 12, color: pal().inkSecondary }}>
                {isMacOs ? t().obStep2Sub : t().obStep2SubNoPerm}
              </Text>
            </View>

            {/* Visual Permission Card (macOS only; Windows & Linux do not have macOS Screen Recording toggle) */}
            <If when={isMacOs}>
              <View testID="ob-perm-card" style={{
                padding: 13, borderRadius: 12, backgroundColor: pal().surfaceSubtle,
                borderWidth: 1, borderColor: props.hasScreenPermission() ? "rgba(52, 199, 89, 0.42)" : pal().borderStrong,
                gap: 10,
              }}>
                <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <View style={{
                      width: 24, height: 24, borderRadius: 7, justifyContent: "center", alignItems: "center",
                      backgroundColor: props.hasScreenPermission() ? "rgba(52, 199, 89, 0.16)" : "rgba(245, 158, 11, 0.16)",
                    }}>
                      <AppIcon name={props.hasScreenPermission() ? "check" : "spotlight"} size={13} color={props.hasScreenPermission() ? pal().success : "#f59e0b"} />
                    </View>
                    <Text style={{ fontSize: 13, fontWeight: "600", color: pal().inkPrimary }}>{t().obPermTitle}</Text>
                  </View>
                  <View style={{
                    paddingHorizontal: 8, paddingVertical: 2.5, borderRadius: 99,
                    backgroundColor: props.hasScreenPermission() ? "rgba(52, 199, 89, 0.15)" : "rgba(245, 158, 11, 0.15)",
                  }}>
                    <Text style={{ fontSize: 10.5, fontWeight: "600", color: props.hasScreenPermission() ? pal().success : "#f59e0b" }}>
                      {props.hasScreenPermission() ? `✓ ${t().obPermGranted}` : t().obPermPending}
                    </Text>
                  </View>
                </View>

                <If when={!props.hasScreenPermission()}>
                  <View style={{ gap: 9 }}>
                    {/* Non-programmer visual mini macOS switch illustration */}
                    <View style={{
                      flexDirection: "row", alignItems: "center", justifyContent: "space-between",
                      paddingHorizontal: 11, paddingVertical: 7, borderRadius: 8,
                      backgroundColor: pal().surfaceWindow, borderWidth: 1, borderColor: pal().borderHairline,
                    }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 7 }}>
                        <View style={{ width: 16, height: 16, borderRadius: 4, backgroundColor: "#1e2030", borderWidth: 1, borderColor: "#bd93f9" }} />
                        <Text style={{ fontSize: 12, fontWeight: "600", color: pal().inkPrimary }}>TRI</Text>
                      </View>
                      <View style={{ width: 32, height: 18, borderRadius: 99, backgroundColor: pal().accent, padding: 2, alignItems: "flex-end", justifyContent: "center" }}>
                        <View style={{ width: 14, height: 14, borderRadius: 99, backgroundColor: "#ffffff" }} />
                      </View>
                    </View>
                    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
                      <Text style={{ flex: 1, fontSize: 11, color: pal().inkMuted }}>{t().obPermGuide}</Text>
                      <View
                        role="button"
                        testID="ob-open-perm"
                        onPress={() => props.onOpenPermissionSettings()}
                        hoverStyle={{ backgroundColor: pal().ctaBgHover }}
                        activeStyle={{ scale: 0.96 }}
                        style={{
                          height: 29, paddingHorizontal: 12, borderRadius: 7, backgroundColor: pal().ctaBg,
                          justifyContent: "center", alignItems: "center", cursor: "pointer",
                        }}
                      >
                        <Text style={{ fontSize: 11.5, fontWeight: "600", color: pal().ctaInk }}>{t().obOpenPermBtn}</Text>
                      </View>
                    </View>
                  </View>
                </If>
              </View>
            </If>

            {/* Unified Hotkeys Card */}
            <View style={{ gap: 6 }}>
              <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 2 }}>
                <Text style={{ fontSize: 11, fontWeight: "600", color: pal().inkMuted }}>{t().obHotkeysTitle}</Text>
                <If when={recordHint() !== null}>
                  <Text style={{ fontSize: 10.5, color: "#ff453a" }}>{recordHint() ?? ""}</Text>
                </If>
              </View>
              <View style={{ borderRadius: 12, backgroundColor: pal().surfaceSubtle, borderWidth: 1, borderColor: pal().borderHairline }}>
                {renderHotkeyItem("capture", "rect", t().labelCaptureHotkey, cfg().hotkey)}
                <View style={{ height: 1, backgroundColor: pal().borderHairline, marginLeft: 44 }} />
                {renderHotkeyItem("record", "gif", t().labelRecordHotkey, cfg().recordHotkey)}
                <View style={{ height: 1, backgroundColor: pal().borderHairline, marginLeft: 44 }} />
                {renderHotkeyItem("history", "history", t().labelHistoryHotkey, cfg().historyHotkey)}
              </View>
            </View>
          </View>
        </If>

        {/* STEP 3: Ready & Try First Screenshot */}
        <If when={step() === 3}>
          <View style={{ alignItems: "center", gap: 18 }}>
            <View style={{
              width: 54, height: 54, borderRadius: 16, backgroundColor: "rgba(52, 199, 89, 0.14)",
              borderWidth: 1, borderColor: "rgba(52, 199, 89, 0.36)", justifyContent: "center", alignItems: "center",
            }}>
              <AppIcon name="check" size={26} color={pal().success} strokeWidth={2.5} />
            </View>

            <View style={{ alignItems: "center", gap: 6, paddingHorizontal: 18 }}>
              <Text style={{ fontSize: 19, fontWeight: "700", color: pal().inkPrimary }}>{t().obStep3Title}</Text>
              <Text style={{ fontSize: 12.5, color: pal().inkSecondary, textAlign: "center" }}>
                {isMacOs ? t().obStep3Sub : t().obStep3SubTray}
              </Text>
            </View>

            <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
              {([
                ["spotlight", t().obTip1],
                ["rounded", t().obTip2],
                ["copy", t().obTip3],
              ] as [IconName, string][]).map(([icon, label]) => (
                <View style={{
                  paddingHorizontal: 12, paddingVertical: 9, borderRadius: 10,
                  backgroundColor: pal().surfaceSubtle, borderWidth: 1, borderColor: pal().borderHairline,
                  flexDirection: "row", alignItems: "center", gap: 7,
                }}>
                  <AppIcon name={icon} size={14} color={pal().accent} />
                  <Text style={{ fontSize: 12, fontWeight: "500", color: pal().inkPrimary }}>{label}</Text>
                </View>
              ))}
            </View>

            <View
              role="button"
              testID="ob-try-capture"
              onPress={() => props.onTryCapture()}
              hoverStyle={{ backgroundColor: pal().ctaBgHover }}
              activeStyle={{ scale: 0.96 }}
              style={{
                height: 38, paddingHorizontal: 20, borderRadius: 9, backgroundColor: pal().ctaBg,
                flexDirection: "row", alignItems: "center", gap: 8, cursor: "pointer",
              }}
            >
              <AppIcon name="rect" size={15} color={pal().ctaInk} />
              <Text style={{ fontSize: 13, fontWeight: "600", color: pal().ctaInk }}>
                {`${t().obTryCaptureBtn} (${formatHotkeyLabel(cfg().hotkey)})`}
              </Text>
            </View>
          </View>
        </If>
      </View>

      {/* Bottom Footer Actions */}
      <View style={{
        height: 54, paddingHorizontal: 22, borderTopWidth: 1, borderTopColor: pal().borderHairline,
        backgroundColor: pal().surfaceTitlebar, flexDirection: "row", alignItems: "center", justifyContent: "space-between",
      }}>
        <View
          role="button"
          testID="ob-left-btn"
          onPress={() => {
            setRec(null);
            if (step() === 1) props.onFinish();
            else step.set((step() - 1) as 1 | 2);
          }}
          hoverStyle={{ backgroundColor: pal().surfaceHover }}
          style={{ height: 30, paddingHorizontal: 12, borderRadius: 7, justifyContent: "center", alignItems: "center", cursor: "pointer" }}
        >
          <Text style={{ fontSize: 12, fontWeight: "500", color: pal().inkSecondary }}>
            {step() === 1 ? t().obSkipBtn : t().obPrevBtn}
          </Text>
        </View>

        <View
          role="button"
          testID="ob-next-btn"
          onPress={() => {
            setRec(null);
            if (step() < 3) step.set((step() + 1) as 2 | 3);
            else props.onFinish();
          }}
          hoverStyle={{ backgroundColor: pal().ctaBgHover }}
          activeStyle={{ scale: 0.96 }}
          style={{
            height: 32, paddingHorizontal: 16, borderRadius: 8, backgroundColor: pal().ctaBg,
            justifyContent: "center", alignItems: "center", cursor: "pointer",
          }}
        >
          <Text style={{ fontSize: 12.5, fontWeight: "600", color: pal().ctaInk }}>
            {step() === 1 ? `${t().obStartBtn} →` : step() === 2 ? `${t().obNextBtn} →` : t().obFinishBtn}
          </Text>
        </View>
      </View>
    </View>
  );
}
