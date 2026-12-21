# 千番金筹（Goldhand）作品规格说明

适用范围：`games/goldhand/` 现行实现说明与迭代开发契约。在线入口：[直接打开](https://jacen789.github.io/games/goldhand/)。

## 产品定位与非目标

- **目标用户与核心价值**：灵感源自 Balatro 的不限时翡翠黑曜石扑克构筑肉鸽——3 套卡组、9 种牌型、24 张可拖拽重排顺序的小丑牌、4 种增强/红印与 10 种商店符印，并内置实时 `Chips × Mult ≈ 预计 +X 分`、`可一击破关！` 提示与穷举 `H` 最佳出牌助手，让玩家把脑力全花在「筹码 × 倍率 × 顺序联动」的指数滚雪球快感上。
- **首屏 3 秒路径**：开屏覆层 `#gh-title` 悬浮在真实翠绿牌桌之上，默认选中标准卡组（支持 `?mode=daily` 每日同局与 `?play=1` 跳过开屏），点「发牌开局」立刻抽取 8 张起手牌。
- **明确不做（Non-Goals）**：不做倒计时与瞄准压力、不做隐藏倍率计算过程（所有触发按从左到右逐拍跳字播报）。

## 核心规则与数值设计

- **核心循环与唯一高频动词**：从 8 张手牌中选 1–5 张出牌或弃牌（`Enter`/`Space` 出牌、`D` 弃牌、`H` 穷举提示）→ 触发小丑牌链式乘算冲击盲注分数线 → 过关结算赏金与利息 → 进入商店购买/排序小丑牌、强化卡牌与升级牌型 → 攻克 Ante 8 首领盲注，可选继续无尽模式。
- **卡组与牌型**：标准 52 张牌库、8 张手牌；3 套初始卡组：`imperial` 帝国组（4 出/3 弃/`$6`）、`tactician` 谋士组（5 出/2 弃/`$4`）、`gambler` 豪赌组（4 出/4 弃/`$4` + 1 初始小丑）；9 种牌型复用 [共享牌型识别](../../shared/hand-types.js)（`high_card` 5×1 至 `straight_flush` 110×9，支持 A-2-3-4-5 轮子顺）。
- **小丑牌与卡牌强化**：24 张小丑牌（5 个可调整顺序的槽位，含 `mirror_seal` 复制右侧小丑、`furnace_core`、`sky_limit`、`echo_seal`、`last_stand` 等乘法引擎）；4 种卡牌强化（`gold`、`mult`、`glass` `×2` 且 25% 碎裂、`steel` 留手 `×1.5`）+ `red_seal` 再次触发 + 10 种商店符印。
- **盲注曲线与经济**：Ante 1–8 目标基线 `[300 .. 55000]`（无尽阶段按 `×1.75^(ante-8)` 指数递增），每 Ante 分小盲（`1×`）、大盲（`1.5×`）与 7 种带规则约束的首领盲注（`2× × bossMult`）；每 Ante 享 1 次免费商店刷新，随后 `$4` 起每次 `+$1`；过关赏金 `$4 / $5 / $6` + 剩余出牌 `$1`/次 + 利息 `min(5, floor(gold/5))` + 黄金卡 `$2` + 一击破关 `$2`。

## 交互状态机与多端视口预算

- **状态流转**：`state: 'title' | 'playing' | 'victory_blind' | 'victory_run' | 'shop' | 'gameover'`，附规则弹窗 `<dialog id="gh-guide-dialog">`；结算与切商店互斥切换，出牌连击动画期间锁住重复提交。
- **操控映射**：点选/拖曳调整手牌与小丑牌顺序；键盘 `Enter`/`Space` 出牌、`D` 弃牌、`H` 穷举推荐、`S` 切换花色/点数排序、`M` 静音。
- **多端视口预算**：无 `mobile-pages` 分页；竖屏 `360×640` 采用 4×2 紧凑双行手牌网格保证 8 张牌全免滚动点选；横屏 `640×360` 与 `1366×768` 桌面端采用 8 列单行扇形排布，顶栏实时显示小丑槽、目标分与当前选中牌型预估分。
- **横屏与全屏**：开屏 `#gh-title` 配置 `data-screen-slot="overlay-corner"`，局内顶栏配置 `data-screen-slot`，由 [共享移动控屏模块](../../shared/mobile.js) 单入口托管。

## 美术与音频规范

- **视觉语言与配色**：黑曜石深底（`--bg: #071110`）、翡翠绒面桌（`--felt-a: #0f2622`）、黄铜金筹码（`--brass: #e2a84b`）、冰蓝筹码分（`--cyan: #38bdf8`）与翠绿达标（`--jade: #22c55e`）；背景叠加 `#gh-fx-canvas` 粒子层与逐拍弹出的 `+Chips` / `×Mult` 标签。
- **动效反馈**：通过 [JuiceBox](../../shared/juice.js)（180 粒子上限）演绎发牌飞入、玻璃卡碎裂、高倍连击爆发与通关 [庆祝动效](../../shared/celebrate.js)；遵循 `prefers-reduced-motion`。
- **音频规格**：[音频模块](js/audio.js)（`GoldhandAudio extends Synth`，`gain: 0.48`）提供五声音阶逐拍递增连击音效共 7 类，`M` 或顶栏开关静音并将偏好持久化至 `goldhand_muted`。

## 程序架构与数据契约

- **模块边界**：[牌型计分封装](js/hands.js)（桥接 `shared/hand-types.js`）+ [24 张小丑牌定义](js/jokers.js) → [纯逻辑引擎](js/engine.js)（发牌、穷举提示、商店、盲注与连击计算）→ [音频](js/audio.js) → [入口控制器](js/app.js)。
- **共享依赖**：`shared/app-kit.js`、`shared/celebrate.js`、`shared/fx.css`、`shared/game-storage.js`、`shared/hand-types.js`、`shared/juice.js`、`shared/mobile.js`、`shared/rng.js`、`shared/synth.js`、`shared/ui.css`。
- **持久化与离线**：战绩存储键 `goldhand_records_v1`（最高单手分、最高 Ante、通关次数、每日印章）接入 [作品库战绩备份](../../portal/js/portal-records.js)，另有静音键 `goldhand_muted`；不限时回合制不申请常亮；[离线清单](sw.js)（`goldhand-v23`）预缓存全部资源，`manifest.webmanifest` 为 `fullscreen` + `landscape`。

## 测试矩阵与验收边界

- **自动化单测**：运行 `node --test games/goldhand/tests/goldhand.test.js`（12 项测试，覆盖 9 种牌型与轮子顺、24 张小丑与 `mirror_seal` 顺序联动、玻璃/钢铁/红印结算、盲注与利息经济、穷举提示与每日确定性），另有仓库级 `tests/play-session.test.js` 与 `tests/portal-records.test.js` 校验战绩往返备份。
- **浏览器端到端回归**：运行 `CHECK_WORK=goldhand npm run test:pages`，验证 `#gh-start-btn` 开局、`#gh-hint-btn` 推荐选中、`#gh-play-btn` 出牌计分、单入口控屏及离线重载。
- **需真机复核项**：小屏触控多选卡牌及拖曳调序小丑牌的灵敏度、高连击粒子叠加时的中低端机流畅度与物理横竖屏旋转布局。
