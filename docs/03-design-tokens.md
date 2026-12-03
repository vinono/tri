# 第 4 步：NSH 截图工具终稿设计规范与 Token（v1.0）

> 布局骨架：**草稿 1 · 选区下挂双层条（Bottom Dock）**｜外观系统：**4 模式可配置（系统 / 浅色 / 深色 / 吸血鬼 Dracula）**

## 1. 视觉方向与外观策略

- **Visual thesis**：以原生桌面效率工具的克制精度为核心，一套统一的下挂双层条几何骨架承载「浅色极简」「深色玻璃」「吸血鬼 Dracula」三套实色/轻磨砂皮肤，并通过「系统」模式自动跟随 OS 深浅色。
- **单 CSS 策略**：CSS Custom Properties（语义化 Design Tokens）驱动主题切换，根节点通过 `data-theme="light" | "dark" | "dracula"` 控制，用户配置项保存 `appearance: "system" | "light" | "dark" | "dracula"`。
- **交互原则**：
  - 高频快捷键切换工具（`R/A/N/M/T`）与选区重绘零动画延迟，避免视觉拖沓。
  - 所有可点击控件提供统一按压缩放反馈（`transform: scale(0.95)`，70ms ease-out）。
  - 选区贴近屏幕底部时工具条自动上翻，贴近左侧时自动左对齐防溢出。

## 2. 四种外观模式解析逻辑

| 配置值 (`appearance`) | 实际渲染主题 (`data-theme`) | 说明 |
|---|---|---|
| `system`（默认） | 自动映射 `light` 或 `dark` | 监听系统 `prefers-color-scheme`（以及 NSH 原生窗口外观变更事件），随 OS 实时切换 |
| `light` | `light`（浅色极简） | 高亮日间文档场景，96% 纯白浮卡 + 1px 细腻描边 + 墨黑主复制按钮 |
| `dark` | `dark`（深色玻璃） | 通用暗色原生质感，深灰半透明表面 + 1px 顶部内高光 + 冰蓝激活与实心蓝主按钮 |
| `dracula` | `dracula`（吸血鬼） | 经典 Dracula 暗紫极客配色：`#282a36` 基底、`#44475a` 浮层、`#bd93f9` 紫罗兰主强调、`#8be9fd` 冰青吸附点 |

## 3. 语义化 Color Tokens

| Token | 浅色 (`light`) | 深色 (`dark`) | 吸血鬼 (`dracula`) | 用途 |
|---|---|---|---|---|
| `--surface-dock` | `rgba(255, 255, 255, 0.96)` | `rgba(20, 21, 27, 0.92)` | `rgba(40, 42, 54, 0.95)` | 悬浮工具条、属性二级栏、尺寸胶囊底色 |
| `--surface-window` | `#ffffff` | `#1c1e26` | `#282a36` | 设置窗主背景 |
| `--surface-subtle` | `#f4f5f7` | `#252834` | `#343746` | 设置项分组底面、快捷键录入槽 |
| `--surface-hover` | `#f1f3f5` | `rgba(255, 255, 255, 0.09)` | `#44475a` | 按钮悬停底色 |
| `--border-hairline` | `rgba(15, 23, 42, 0.11)` | `rgba(255, 255, 255, 0.13)` | `rgba(98, 114, 164, 0.42)` | 容器描边与工具栏内分隔线 |
| `--ink-primary` | `#111827` | `#f4f4f6` | `#f8f8f2` | 主文字、图标默认色 |
| `--ink-secondary` | `#52525b` | `#a1a1aa` | `#b4bedf` | 次级标签、说明文字（对比度 >= 4.5:1） |
| `--accent` | `#2563eb` | `#38bdf8` | `#bd93f9` | 选区描边、激活态图标、单选按钮选中态 |
| `--accent-soft` | `#eff6ff` | `rgba(56, 189, 248, 0.18)` | `rgba(189, 147, 249, 0.20)` | 激活工具背景填充 |
| `--accent-border` | `#bfdbfe` | `rgba(56, 189, 248, 0.36)` | `rgba(189, 147, 249, 0.48)` | 激活工具描边 |
| `--snap-dot` | `#2563eb` | `#38bdf8` | `#8be9fd` | 窗口自动吸附状态指示点 |
| `--cta-bg` | `#111827` | `#2563eb` | `#bd93f9` | 主动作「复制」按钮底色 |
| `--cta-bg-hover` | `#27272a` | `#3b82f6` | `#caa6ff` | 主动作「复制」悬停色 |
| `--cta-ink` | `#ffffff` | `#ffffff` | `#1e1f29` | 主动作「复制」文字与对勾图标色 |
| `--pin-ring` | `rgba(37, 99, 235, 0.72)` | `rgba(56, 189, 248, 0.78)` | `rgba(189, 147, 249, 0.85)` | Pin 置顶贴图窗外圈高亮描边 |
| `--success` | `#16a34a` | `#34d399` | `#50fa7b` | 复制成功 / 权限已就绪状态点 |

## 4. 圆角与排版标尺

- **圆角体系（4 档固定）**：
  - `radius-xs: 4px`（快捷键胶囊、选区控制点）
  - `radius-sm: 7px`（工具栏按钮、尺寸胶囊、单选触发区）
  - `radius-md: 10px`（属性子栏、Pin 贴图窗、设置分组卡片）
  - `radius-lg: 12px`（主工具条、设置主窗口）
- **字体栈**：
  - UI 正文：`-apple-system, "SF Pro Text", "PingFang SC", "Noto Sans SC", sans-serif`
  - 尺寸 / 快捷键 / 路径：`ui-monospace, "SF Mono", Menlo, Monaco, Consolas, monospace`（配合 `font-variant-numeric: tabular-nums`）

## 5. 三大核心界面规范

1. **截图选区主态（Capture HUD）**：
   - 左上角外侧尺寸胶囊：`[吸附点] 窗口名 · 840 × 520`。
   - 右下角外侧下挂双层条：上排 5 标注工具 + 分隔线 + 撤销 / Pin / 保存 / 复制（主动作）；激活标注工具时下方贴合展开 5 色 + 3 档线宽子栏。
2. **Pin 置顶贴图窗（Pin Window）**：
   - 默认无标题栏极简贴图，保留主题色外环与柔和投影区分底层窗口。
   - 鼠标悬停时浮现半透明顶部轻操作条：缩放比例胶囊（如 `100%`）、透明度滑块（`40% ~ 100%`）、复制按钮、关闭按钮。
   - 交互：左键拖拽移动、滚轮缩放（`50% ~ 200%`）、双击或 `Esc` 关闭。
3. **偏好设置页（Preferences）**：
   - 顶部紧凑单栏窗口（宽度 560px），首项即为「外观」横向单选行：`外观   ○ 系统   ○ 浅色   ○ 深色   ○ 吸血鬼`，紧邻一行实时微缩预览条，点击选项即时切换全应用主题。
   - 下方按分组排列：快捷键录制（支持单击录入新组合键）、默认保存目录、输出行为（复制后关闭选区 / 显示轻提示）、系统集成（开机自动启动 / macOS 屏幕录制权限状态）。

## 6. NSH 落地对接要点

- **配置持久化**：在 Rust 侧 `nshm` 读写 `~/.config/nsh-shot/config.json`，字段包含 `appearance: "system" | "light" | "dark" | "dracula"`、`hotkey`、`save_dir`、`launch_at_login`。
- **系统外观监听**：前端通过 `window.matchMedia('(prefers-color-scheme: dark)')` 监听系统切换，当 `appearance === 'system'` 时自动同步 `document.documentElement.dataset.theme` 并通知所有已打开的 Pin 窗与设置窗一致刷新。
