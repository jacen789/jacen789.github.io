# 星屿拓境（Hexa Isle）作品规格说明

适用范围：`games/hexa-isle/` 现行实现说明与迭代开发契约。在线入口：[直接打开](https://jacen789.github.io/games/hexa-isle/)。

## 产品定位与非目标

- **目标用户与核心价值**：灵感源自 Dorfromantik 的星际浮空六边形拼图策略游戏——5 种地貌拼边、默认开启的智能最优旋转吸附、完美六边合围奖励与浮标任务链，并配备 3 次无损撤回，提供既治愈又具规划深度的“再来一局”体验。
- **首屏 3 秒路径**：开屏覆层 `#hi-menu-overlay` 透明悬浮在已就位的原点核心地块 `(0,0)` 之上（支持 `?mode=daily` 本地日期每日同局 `hexa-isle-daily-YYYY-MM-DD`），点「开始拓境」立刻落子；第 2 块拼图保底刷新新手任务浮标建立正向闭环。
- **明确不做（Non-Goals）**：不做倒计时或战斗压迫、不做每块都要手动拧 6 次试错的繁琐操作（默认开启智能最优对齐）、不做触屏误点一子毁全盘（触屏启用两步落子确认 + 3 次无损撤回）。

## 核心规则与数值设计

- **核心循环与唯一高频动词**：观察待放六边形地块与 2 格预览队列 → 选择高亮空位并自动/手动旋转拼齐边缘（`R` 旋转、`H` 最佳落点提示）→ 拿边缘匹配分、完成 6/6 完美合围（`+2` 地块）或 BFS 连通任务浮标（`+4/+5` 地块）→ 耗尽 `tilesRemaining` 结算后可关弹窗自由缩放巡游成品岛屿。
- **几何与地貌**：尖顶轴坐标 `(q, r)`，`HEX_RADIUS = 56`、`ISO_Y_SCALE = 0.88`、`SLAB_DEPTH = 13`；5 种地貌及任务奖励：森林 `forest`（`+200` 分/`+4` 块）、麦田 `wheat`（`+180`/`+4`）、水域 `water`（`+200`/`+4`）、星镇 `town`（`+220`/`+5`）、轨铁 `rail`（`+240`/`+5`）。
- **资源与计分公式**：初始 `STARTING_TILES = 36`、最多 `MAX_UNDO = 3` 次撤回、场上同时存在最多 `MAX_ACTIVE_QUESTS = 4` 个浮标任务、`PREVIEW_QUEUE = 2`；落子匹配每条同地貌边 `+15` 分，4 边额外 `+60`、5 边额外 `+120`、6/6 完美六边额外 `+250` 分并奖励 `+2` 块新地块。
- **终局与游览**：当 `tilesRemaining === 0` 进入结算；关闭总结弹窗后允许玩家在完整星屿上自由拖拽、缩放观光。

## 交互状态机与多端视口预算

- **状态流转**：`phase: 'playing' | 'gameover'`，辅以开屏 `#hi-menu-overlay` 及 2 个原生 `<dialog>`（规则、总结）；触屏引入 `pendingSlot` 预选槽状态实现「首点预览旋转 → 二点确认落子」。
- **操控映射**：鼠标悬停预览、滚轮旋转/缩放、左键落子、右键或拖拽平移；键盘 `R`/`Shift+R` 顺逆旋转、`H`/`Shift+H` 提示、`Z` 撤回、`A` 智能对齐开关、`C` 居中适配、`+/-` 缩放、`M` 静音、`?` 规则、`N` 新局；触屏支持双指捏合缩放（`0.42–1.75×`）、单指拖曳平移与两步确认落子。
- **多端视口预算**：无 `mobile-pages` 分页；全端 100dvh 浮空岛画布配合顶部紧凑分数/余块栏与底部地块预览条；`<=420px` 窄竖屏顶栏按钮间距收紧为 `3px`，确保 4 枚功能键总宽 `≤358px` 零溢出。
- **横屏与全屏**：开屏 `#hi-menu-overlay` 配置 `data-screen-slot="overlay-corner"`，局内 `.hi-top-right` 配置 `data-screen-slot`，由 [共享移动控屏模块](../../shared/mobile.js) 单入口托管。

## 美术与音频规范

- **视觉语言与配色**：星夜钛黑底（`--bg-canvas: #0b0f17`）、黄铜金（`--accent-gold: #e2a84b`）、冰蓝（`--accent-ice: #38bdf8`）、青碧（`--accent-teal: #2dd4bf`）叠加 5 套高辨识度地貌色板；采用等距浮空厚岩块（2.5D Slab）与柔和高亮描边表达 6 边契合度。
- **动效反馈**：借用 [JuiceBox](../../shared/juice.js) 触发完美六边星芒绽放、任务浮标飞字与结算 [庆祝动效](../../shared/celebrate.js)；遵循 `prefers-reduced-motion`。
- **音频规格**：[音频模块](js/audio.js)（`HexaIsleAudio extends Synth`，`gain: 0.65`）按拼边数量沿五声音阶上行奏响清澈和弦，共 8 类音效，`M` 或静音键切换。

## 程序架构与数据契约

- **模块边界**：[纯逻辑引擎](js/engine.js)（六角网格、自动对齐评分、BFS 连通任务、撤回栈、每日种子，零 DOM 依赖）→ [Canvas 渲染器](js/render.js)（与引擎严格解耦）→ [音频](js/audio.js) → [入口控制器](js/app.js)。
- **共享依赖**：`shared/app-kit.js`、`shared/canvas-path.js`、`shared/celebrate.js`、`shared/dialog.js`、`shared/fx.css`、`shared/game-shell.js`、`shared/game-storage.js`、`shared/juice.js`、`shared/mobile.js`、`shared/rng.js`、`shared/synth.js`、`shared/ui.css`。
- **持久化与离线**：存储键 `hexa_isle_v1`（最高分、最多地块、完美六边数、每日印章），接入 [作品库战绩备份](../../portal/js/portal-records.js)；休闲不限时玩法通过 `createCanvasGame` 不申请屏幕常亮；[离线清单](sw.js)（`hexa-isle-v23`）预缓存全部资源，`manifest.webmanifest` 为 `fullscreen` + `landscape`。

## 测试矩阵与验收边界

- **自动化单测**：运行 `node --test games/hexa-isle/tests/hexa-isle.test.js`（8 项测试，覆盖轴坐标邻接、自动最优旋转对齐、完美六边奖块、BFS 浮标任务达标、3 次无损撤回、每日同局确定性与终局结算）。
- **浏览器端到端回归**：运行 `CHECK_WORK=hexa-isle npm run test:pages`，验证 `#hi-start-classic-btn` 开局、触屏两步落子（`pendingSlot` → 旋转 → 落子）、横屏画布高度 `≥250px`、单入口控屏及离线重载。
- **需真机复核项**：双指捏合缩放与单指平移切换的丝滑度、超大星屿（100+ 块）时的中低端机帧率与物理横竖屏旋转布局。
