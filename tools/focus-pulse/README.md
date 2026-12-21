# 星钟专注（Focus Pulse）作品规格说明

适用范围：`tools/focus-pulse/` 现行实现说明与迭代开发契约。在线入口：[直接打开](https://jacen789.github.io/tools/focus-pulse/)。

## 产品定位与非目标

- **目标用户与核心价值**：零注册离线星环番茄钟 + 轻量任务队列 + Web Audio 零外链环境音发生器，相比手机系统倒计时多出「任务绑定计时、7 日专注统计、3 种实时合成白噪音、Markdown 清单导入与日报一键发往星笺文档」的深度心流闭环。
- **首屏 3 秒路径**：打开即选中默认 `25/5` 专注方案并预置 2 条示范待办任务，按 `Space` 或点中央启动键立刻进入星环计时。
- **跨作品接力**：支持拖放或剪贴板粘贴 `.md`/`.txt` 勾选清单（`parseChecklistMarkdown`）直接导入任务队列；一键通过 `handoffSend('mark-deck')` 将当日专注统计与完成清单推送至 [星笺文档](../mark-deck/README.md) 生成日报。
- **明确不做（Non-Goals）**：不做账号云同步与社交打卡排行榜、不加载 MB 级 MP3 背景音乐文件（全部环境音 Web Audio 实时合成）、不做花哨的积分商城干扰专注。

## 核心任务与算法契约

- **核心流水线与唯一高频动词**：选定专注节律与当前任务 → 启动倒计时与可选环境音（`Space` 启停 / `R` 重置）→ 计时结束响起五声音阶完成提示并自动记入 7 日遥测 → 切入休息阶段或推进下一条任务 → 一键导出 Markdown 日报。
- **节律预设与数据上限**：
  - 4 套专注/休息预设：`25/5`（经典番茄）、`50/10`（深度工作）、`15/3`（短时启动）、`90/15`（超昼夜节律）；
  - 任务队列上限：最多 `30` 条任务，单条文本限 `80` 字；
  - 7 日统计按本地自然日键滚动保留最近 7 天专注分钟数与完成番茄数。
- **环境音合成算法**：基于 `AmbientEngine extends Synth` 提供 4 档开关：`off`、`rain`（粉红噪声 + `1250 Hz` 带通滤波）、`space`（布朗噪声 + `240 Hz` 低通滤波）、`alpha`（`144 / 152 / 216 Hz` 构成 `8 Hz` 双耳/拍频嗡鸣），叠加结束时五声音阶清脆和弦。

## 交互状态机与多端视口预算

- **状态流转**：计时阶段分 `focus | break`，运行态分 `idle | running | paused`；输入框聚焦或处于中文输入法组合态（IME `isComposing`）时严格屏蔽 `Space`/`R` 全局快捷键防误触；严格仅在 `running` 态持有 [屏幕常亮](../../shared/screen-awake.js)，暂停、完成或重置立即释放。
- **操控映射**：`Space` 开始/暂停、`R` 重置当前计时；点击预设胶囊切时长、点击环境音切换声景、支持全局拖放/粘贴 `.md/.txt` 任务清单。
- **多端视口预算**：无 `mobile-pages` 分页；`360×640` 竖屏为星环主表盘置顶、任务列表与 7 日柱状图依次展开；`640×360` 横屏与 `1366×768` 桌面端采用左右分栏，左侧星环计时器、右侧任务与统计，核心启停键始终在首屏。
- **横屏与全屏**：顶栏挂载单一 `data-screen-slot`，接入 [共享移动控屏模块](../../shared/mobile.js)。

## 美术与音频规范

- **视觉语言与配色**：复用 [公共界面令牌](../../shared/ui.css) 深钛黑底，专注态高亮黄铜金星环进度弧，休息态柔和过渡至翡翠绿/冰蓝，等宽大号数字防跳动；完成番茄触发 [庆祝动效](../../shared/celebrate.js) 并遵循 `prefers-reduced-motion`。
- **动效反馈**：SVG 星环平滑插值与极淡呼吸脉动，零高频闪烁干扰余光。
- **音频规格**：内置 `AmbientEngine extends Synth` 实时合成 3 种背景白噪音与结束五声和弦，首次用户点击解锁 `AudioContext`，切回 `off` 或暂停时淡出释放振荡器节点防爆音。

## 程序架构与数据契约

- **模块边界**：[纯逻辑引擎](js/engine.js)（预设参数、7 日统计、任务队列限制、`parseChecklistMarkdown`、日报 Markdown 生成，零 DOM 依赖）→ [入口控制器](js/app.js)（星环渲染、`AmbientEngine`、`ScreenAwake` 与接力交互）。
- **共享依赖**：`shared/app-kit.js`、`shared/celebrate.js`、`shared/fx.css`、`shared/game-storage.js`、`shared/mobile.css`、`shared/mobile.js`、`shared/rng.js`、`shared/screen-awake.js`、`shared/synth.js`、`shared/ui.css`。
- **持久化与离线**：存储键 `focus_pulse_v1`（当前预设、任务列表、7 日专注统计），在门户卡片展示累计专注概况（见 [作品库战绩模块](../../portal/js/portal-records.js)），但严格与 `#game-backup` 游戏战绩导入导出隔离；[离线清单](sw.js)（`focus-pulse-v4`）预缓存全部资源，`manifest.webmanifest` 为 `standalone` + `landscape`。

## 测试矩阵与验收边界

- **自动化单测**：运行 `node --test tools/focus-pulse/tests/focus-pulse.test.js`，覆盖 4 套预设、任务上限截断、Markdown 清单解析、7 日统计滚动与日报导出格式。
- **浏览器端到端回归**：运行 `CHECK_WORK=focus-pulse npm run test:pages`，验证开屏启动、预设切换、常亮生命周期、单入口控屏及离线重载。
- **需真机复核项**：移动端锁屏后台后计时器补偿精度、iOS Safari 后台 Web Audio 环境音续播限制与屏幕常亮表现。
