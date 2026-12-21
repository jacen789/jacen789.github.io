# 棱镜疾行（Prism Runner）作品规格说明

适用范围：`games/prism-runner/` 现行实现说明与迭代开发契约。在线入口：[直接打开](https://jacen789.github.io/games/prism-runner/)。

## 产品定位与非目标

- **目标用户与核心价值**：60 FPS 极简双键重力翻转跑酷，用「相移冲刺空中悬停 + 碎晶即时返冷却 + 三连碎裂棱镜超频」构建高风险高回报的节奏爽感。
- **首屏 3 秒路径**：打开即见 `#pr-title-overlay` 4 组赛道卡片与「每日同轨」「启动疾行」按键（`?mode=daily` 预选每日同轨），点一次立即起跑。
- **明确不做（Non-Goals）**：不做多段跳跃弧线平台、不做局外数值养成商城、不引入外部音频文件。

## 核心规则与数值设计

- **核心循环与唯一高频动词**：单键重力翻转贴顶/贴底躲避尖刺与巡航机 + 单键相移冲刺（空中悬停并击碎晶障）→ 连续碎晶免冷却并激活棱镜超频 → 冲刺终点或刷新无尽距离。
- **核心物理与判定**：通道高 `corridorH = 240`，玩家 X 固定 `180`，碰撞半径 `16 × 0.78`，像素米比 `14 px/m`；重力 `2150`，翻转初速 `gravDir × 140`，含 `0.07s` 土狼时间与 `0.12s` 预输入缓冲；相移冲刺持续 `0.24s`、冷却 `1.55s`、速度 `1.48×` 且冻结 `vy = 0` 实现空中悬停，可穿刺擦弹并击碎半高（`112px`）或全高（`240px`）晶障。
- **实体与计分公式**：
  - 晶障碎裂：`combo = min(8, combo + 1)`（4.2s 计时）、**立即归零 `dashCd = 0`**、计 `+250 × combo × scoreMult`；累计 3 次碎晶触发 **棱镜超频（`5.0s`、`scoreMult = 2`、175px 磁吸晶球）**；
  - 晶球拾取：缩减 `dashCd - 0.35s`、`+60 × combo × scoreMult`；擦弹躲避：`combo + 1`（3.8s）、`+120 × combo × scoreMult`；距离分 `activeSpeed × dt × 0.06 × combo × scoreMult`；
  - 赛道模式：3 条有限赛道（`01 钛穹轨道` 900m / `02 棱镜矩阵` 1300m / `03 超频裂隙` 1700m，通关奖 `+1000 + maxCombo × 150`）、`∞ 无尽超频` 与 `✦ 每日同轨`（1400m，UTC 日期种子 `prism-daily-${dateKey}`）。

## 交互状态机与多端视口预算

- **状态流转**：`phase: 'running' | 'paused' | 'won' | 'crashed'`，配合 `createOverlayController({ title, over })` 保证任意时刻仅 1 个浮层；切后台自动暂停并释放常亮。
- **操控映射**：键盘 `Space/W/S/↑/↓` 重力翻转，`Shift/D/K/→` 相移冲刺，`P/Esc` 暂停，结算页 `Space/Enter/R` 秒重开；触屏左 65% 点按翻转、右 35% 或右滑 `>48px` 冲刺，并配底部专用触控键 `#pr-flip-btn` / `#pr-dash-btn`。
- **多端视口预算**：`360×640` 顶栏两行紧凑折行不遮画布；`<=460px` 横屏矮视口压缩开屏面板间距与触控按钮高度至 `38px`，确保开屏「启动疾行」按钮免滚动可见。
- **横屏与全屏**：顶栏 `.ui-hud` 右侧动作组声明 `data-screen-slot`，开屏 `#pr-title-overlay` 声明 `data-screen-slot="overlay-corner"`，统一接入 [共享移动控屏模块](../../shared/mobile.js)。

## 美术与音频规范

- **视觉语言与配色**：复用 [公共界面样式](../../shared/ui.css) 令牌，黑曜廊道背景（`#070a12` / `#0d1526`），上轨冰蓝 `#5cc8ff`、下轨黄铜金 `#e2a84b`（超频态切青金 `#5eead4` / `#fde68a`），内置历史最佳距离幽灵线（`PB`）、26 点拖尾光带与 3 格超频指示点。
- **动效反馈**：借助 [动效盒](../../shared/juice.js) 实现 `36ms` 碎晶顿帧、微震屏、粒子飞溅与浮字，通关触发 [庆祝动效](../../shared/celebrate.js)。
- **音频规格**：直接复用 [共享合成器](../../shared/synth.js)（`gain: 0.36`），静音状态持久化于 `prism_runner_v1.muted`；翻转、冲刺、拾球、碎晶、超频、擦弹、撞毁与通关均采用五声音阶实时合成。

## 程序架构与数据契约

- **模块边界**：[引擎](js/engine.js)（纯逻辑物理、赛道/每日生成器、碰撞与超频规则）→ [渲染](js/render.js)（解耦 Canvas 渲染与 `JuiceBox`）→ [入口](js/app.js)（状态流、输入、存档与战绩分享）。
- **共享依赖**：`shared/game-shell.js`、`shared/game-storage.js`、`shared/rng.js`、`shared/juice.js`、`shared/synth.js`、`shared/celebrate.js`、`shared/app-kit.js`、`shared/mobile.js`、`shared/ui.css`。
- **持久化与离线**：存储键 `prism_runner_v1`（`bestScore`、`bestDistance`、`bestCombo`、`shatteredTotal`、`clearedSectors`、`muted`），接入 [作品库战绩备份](../../portal/js/portal-records.js) 与每日印章；[离线清单](sw.js) 预缓存全部资源，`manifest.webmanifest` 声明 `fullscreen` + `landscape`，运行中自动申请常亮。

## 测试矩阵与验收边界

- **自动化单测**：运行 `node --test games/prism-runner/tests/prism-runner.test.js`（3 项测试，验证每日同轨确定性、翻转贴顶、相移碎晶返零冷却、空中悬停与三连超频磁吸）。
- **浏览器端到端回归**：运行 `CHECK_WORK=prism-runner npm run test:pages`，验证开屏按钮在 844×390/640×360 可点、翻转/冲刺/暂停操作、单入口全屏与离线重载。
- **需真机复核项**：60 FPS 连续帧率稳定性、高速触屏滑动与双指交替点按手感及真机横屏切换。
