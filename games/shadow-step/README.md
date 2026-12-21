# 暗影潜行（Shadow Step）作品规格说明

适用范围：`games/shadow-step/` 现行实现说明与迭代开发契约。在线入口：[直接打开](https://jacen789.github.io/games/shadow-step/)。

## 产品定位与非目标

- **目标用户与核心价值**：回合制 2D 射线遮挡光学潜行解谜，将实时体积光视锥、悬停安全预判与内置 BFS 战术提示融于 11×7 紧凑棋盘，每步都零随机、可推理。
- **首屏 3 秒路径**：无封面弹窗，打开即直接进入第 1 关金库「初入暗廊」（`?mode=daily` 直达每日金库），轻点相邻格或按方向键即可潜行。
- **明确不做（Non-Goals）**：不做实时追逐动作、不做暴力击杀系统、不做付费提示与次数限制的悔棋。

## 核心规则与数值设计

- **核心循环与唯一高频动词**：观察守卫巡逻轨迹与下回合朝向 → 走一格 / 原地等待 / 暗影跃迁 / 投掷诱饵币 → 收集全部星核（`C`）并抵达撤离点（`E`）。
- **地形与能力契约**：棋盘 `11×7`，包含墙体 `#`（阻挡移动与射线视线）、地板 `.`、暗影凹室 `~`（距离 `>1.05` 时隐身）、终端 `T`（永久关闭全图激光 `L`）、激光 `L`（阻挡步行，**可用暗影跃迁直接跨越**）。
  - **暗影跃迁（`Shift`）**：每关 2–3 次，沿正交方向跃过 2 格（遇墙受阻，可越激光）；
  - **诱饵币（`Q`）**：每关 1–3 次，投掷半径 `4.3`、持续 2 回合，吸引 `4.3` 格内守卫转头朝向诱饵 2 回合（摄像头免疫）。
- **敌方视锥与计分**：守卫视距 `3.85`、半角 `0.56 rad`；摄像头视距 `4.35`、半角 `0.44 rad`；10 步/格射线检测 `hasLineOfSight`。星级 `1 + (无警报 ? 1 : 0) + (回合 ≤ par ? 1 : 0)`；得分 `max(400, 1000 + max(0, par - turns) × 75 + (ghost ? 350 : 0) + (dashLeft + decoyLeft) × 60)`。
- **关卡与智能辅助**：12 个手工金库（`VAULTS[0..11]`，全数经 `solveVault` BFS 验证必可解）+ 每日金库（UTC 种子 `shadow-step-${dateKey}`，最多重试 24 次并通过 BFS 验解）；提供无副作用悬停预警 `forecastTileSafety()` 与有界 BFS 提示 `computeTacticalHint()`（节点上限 4500、深度 26）。

## 交互状态机与多端视口预算

- **状态流转**：`phase: 'playing' | 'won' | 'caught'`，输入子模式 `move | dash | decoy`，配 `createOverlayController({ vaults, result })`；被发现结算页支持「回退一步」直接悔棋免重来。
- **操控映射**：点按相邻格移动、点自身原地等待、点两格外直格自动跃迁、诱饵模式点目标格投掷；键盘 `WASD`/方向键（加 `Shift` 跃迁）、`Space` 等待、`Q` 诱饵、`H` 提示、`Z` 撤销、`R` 重置。
- **多端视口预算**：顶栏显示关卡/回合/星核/选关/静音/全屏，底部悬浮 6 键战术坞 `.ss-dock`；`<=440px` 横屏矮视口自动压缩底部战术坞高度至 `34px`，保证 11×7 棋盘居中完整可见。
- **横屏与全屏**：顶栏 `.ui-hud` 右侧动作组声明 `data-screen-slot`，接入 [共享移动控屏模块](../../shared/mobile.js) 严格单入口。

## 美术与音频规范

- **视觉语言与配色**：复用 [公共界面样式](../../shared/ui.css)，深蓝径向地牢背景（`#121b2d` → `#05070c`），32 射线实时体积光视锥（常规金、受扰青、警戒红），搭配阻尼平滑移动、悬停危险感叹号标记与青色 BFS 推荐格标注。
- **动效反馈**：由 [动效盒](../../shared/juice.js) 渲染跃迁残影环、星核收集粒子与警戒红闪，通关调用 [庆祝动效](../../shared/celebrate.js)。
- **音频规格**：复用 [共享合成器](../../shared/synth.js)（`gain: 0.36`），静音持久化在 `shadow_step_v1.muted`；为脚步、等待、跃迁、诱饵、星核、终端、提示、通关与被捕分别提供合成反馈。

## 程序架构与数据契约

- **模块边界**：[引擎](js/engine.js)（12 关数据、每日生成、射线视线、回合推演、悬停预测与 BFS 求解器）→ [渲染](js/render.js)（32 射线体积光 Canvas 渲染与 `JuiceBox`）→ [入口](js/app.js)（交互控制、存档与分享）。
- **共享依赖**：`shared/game-shell.js`、`shared/game-storage.js`、`shared/rng.js`、`shared/juice.js`、`shared/synth.js`、`shared/celebrate.js`、`shared/app-kit.js`、`shared/mobile.js`、`shared/ui.css`。
- **持久化与离线**：存储键 `shadow_step_v1`（`bestScore`、`clearedVaults`、`ghostVaults`、`vaultStars`、`dailyDates`、`muted`），接入 [作品库战绩备份](../../portal/js/portal-records.js) 与每日印章；纯回合解谜不申请屏幕常亮，[离线清单](sw.js) 预缓存全部资源，`manifest.webmanifest` 为 `fullscreen` + `landscape`。

## 测试矩阵与验收边界

- **自动化单测**：运行 `node --test games/shadow-step/tests/shadow-step.test.js`（4 项测试，校验全部 12 关 BFS 必可解、墙体遮挡与暗影隐身、无副作用悬停预测与 BFS 提示、每日金库确定性及记录更新）。
- **浏览器端到端回归**：运行 `CHECK_WORK=shadow-step npm run test:pages`，验证画布加载、选关弹窗、提示/等待/撤销回合数变化、单入口全屏及离线重载。
- **需真机复核项**：小屏触控点按相邻格与两格跃迁的精准度及物理旋转布局。
