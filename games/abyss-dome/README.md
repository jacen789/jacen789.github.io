# 穹渊矿卫（Abyss Dome）作品规格说明

适用范围：`games/abyss-dome/` 现行实现说明与迭代开发契约。在线入口：[直接打开](https://jacen789.github.io/games/abyss-dome/)。

## 产品定位与非目标

- **目标用户与核心价值**：60 FPS 地下采矿与地表穹顶防卫双循环 2D 肉鸽（灵感源自 Dome Keeper），围绕「贪挖深层高价矿 vs 掐表回防」的张力设计，并用 4 层磁浮快井、3 铁解锁自动搬运无人机、声呐探测与一键回城消除同类作品的搬运与迷路疲惫。
- **首屏 3 秒路径**：无开屏墙，直接进入第 1 波采矿阶段；穹顶正下方已预掘 4 格高磁浮井道（`SHAFT_COL±2, rows 3..6` 保底分布铁矿与能量晶），开局按下方向键即可开钻（支持 `?mode=daily` 每日同局与 `?dome=laser|flak|arc` 直选穹顶）。
- **明确不做（Non-Goals）**：不做低效手工重复背矿折磨、不做盲挖无反馈的随机死局、不做商店升级时继续倒计时的焦灼陷阱（工坊打开即暂停计时），也不做强制切屏横屏劫持。

## 核心规则与数值设计

- **核心循环与唯一高频动词**：掘进采矿与回运（`WASD`/摇杆 + `E` 声呐 / `F` 抛矿 / `Q` 跃迁）→ 暂停倒计时打开 `U` 工坊升级 → 穹顶迎战异星来袭（炮火 + `Shift`/`K` 过载爆发）→ 挖掘 3 枚星核遗物或击破第 10 波首领，胜后可无缝进入无尽模式。
- **地层与资源**：`25×34` 网格（单格 `36px`），4 层岩层（玄武岩 2.2 / 琥珀层 4.6 / 冰晶层 8.2 / 熔核层 13.0）；采矿窗口 `46–64s`；3 种矿物：铁矿（`iron` 25 分，初始 2）、钴晶（`cobalt` 65 分，初始 0）、能量晶（`energy` 45 分，初始 1）；3 处遗物密室产出 4 种核心组件（`chain_drill`、`thorns_grid`、`double_refine`、`orbital_shield`）。
- **三穹顶武器与 9 项升级**：
  - `laser` 冰穹激光塔：`130 HP`，45/66 DPS，热量 `≥55%` 激活 3 穿透，过载 75° 棱镜扫射（`78×mult`）；
  - `flak` 星轨榴弹：`145 HP`，`0.42s` 射速、`38×mult` 伤害（`78px` 溅射 + 145 击退），过载 5 联集束炮；
  - `arc` 脉冲剑：`140 HP`，68 DPS 自动格挡酸液弹 + `0.28s` 连锁 24 伤，过载 360° 电磁环。
  - 3 条升级树共 9 项：掘进系（钻头 1–4、喷射背包 1–4 载量 4/6/8/11、声呐 1–3）、后勤系（搬运无人机 0–3、磁浮井 1–3 提供 `2.2×–3.6×` 上浮速度、跃迁 1–3）、防卫系（武器 1–4、护盾 1–4、副炮 0–3）；另有 2 铁纳米修复（`+35%` 最大生命）。
- **敌群与胜负条件**：6 种敌人（`swarmer`、`mini_swarmer`、`charger`、`mortar`、`splitter`，第 10 波首领 `leviathan` 960 HP）；胜利条件为集齐 3 枚星核遗物或击破第 10 波首领；失败条件为 `domeHp <= 0`；每日同局按 UTC 日期 `daily-YYYY-MM-DD` 锁定确定性地层。

## 交互状态机与多端视口预算

- **状态流转**：`status: 'playing' | 'victory' | 'defeat'` 嵌套 `phase: 'MINING' | 'DEFENSE'`，配套 4 个原生 `<dialog closedby="any">`（工坊、切换穹顶、规则、结算）；打开任意弹窗或切后台自动暂停模拟、清空方向/开火输入并释放屏幕常亮。
- **操控映射**：`WASD`/方向键移动或瞄准、`E` 声呐扫描、`Q` 跃迁回城、`F` 向上抛矿、`U` 工坊、`Space` 提前迎战/开火、`J` 开火、`Shift`/`K` 过载技、`T` 自动开火开关、`R` 重开、`M` 静音、`?` 规则；触屏提供虚拟摇杆 `#ad-joystick` 与 4 枚战术按键。
- **多端视口预算**：`360×640` 竖屏通过 [共享移动分页](../../shared/mobile.js) 划分为 `掘进 | 控制台` 两页，确保主掘进画布与虚拟摇杆完整留在安全区上方不被底栏遮挡；`640×360` 横屏与 `1366×768` 桌面端主画布与侧边资源/返程 ETA 遥测同屏呈现。
- **横屏与全屏**：顶栏挂载单一 `data-screen-slot` 控屏槽位，由 [共享移动控屏模块](../../shared/mobile.js) 托管。

## 美术与音频规范

- **视觉语言与配色**：钛黑矿井底（`--ad-bg: #0b0f17`、`--ad-surface: #121a28`）、黄铜金矿脉与工坊强调（`--ad-brass: #e2a84b`）、冰蓝护盾与声呐（`--ad-cyan: #38bdf8`）、翡翠绿能量晶（`--ad-teal: #2dd4bf`）与危机告警红（`#f43f5e`）；地表绘制 110 颗动态星空、4 层岩层纹理、声呐扩散波纹与返程 ETA 实时倒计提示。
- **动效反馈**：采矿碎石粒子、激光过热辉光、跃迁空间折光与受击震屏；遵循 `prefers-reduced-motion` 降低屏震与粒子密度，胜利触发 [庆祝动效](../../shared/celebrate.js)。
- **音频规格**：[音频模块](js/audio.js)（`AbyssDomeAudio extends Synth`，`gain: 0.55`）提供 20 种掘进、矿脉清脆回响、声呐脉冲、跃迁、炮火过载与首领音效，首次手势自动解锁，`M` 或顶栏按钮静音。

## 程序架构与数据契约

- **模块边界**：[静态数据](js/data.js)（穹顶/地层/升级/组件/敌人）→ [每日种子](js/daily-seed.js) → [纯逻辑引擎](js/engine.js)（挖矿网格、无人机 AI、波次防卫、零 DOM 依赖）→ [Canvas 渲染器](js/render.js) → [音频](js/audio.js) → [入口控制器](js/app.js)。
- **共享依赖**：`shared/app-kit.js`、`shared/canvas-path.js`、`shared/celebrate.js`、`shared/dialog.js`、`shared/fx.css`、`shared/game-shell.js`、`shared/game-storage.js`、`shared/mobile.css`、`shared/mobile.js`、`shared/rng.js`、`shared/synth.js`、`shared/ui.css`。
- **持久化与离线**：存储键 `abyss_dome_v1`（最高分、最高波次、胜场、每日印章），接入 [作品库战绩备份](../../portal/js/portal-records.js)；通过 `createCanvasGame` 在游玩且未暂停时按需申请屏幕常亮；[离线清单](sw.js)（`abyss-dome-v23`）预缓存全部资源，`manifest.webmanifest` 为 `fullscreen` + `landscape`。

## 测试矩阵与验收边界

- **自动化单测**：运行 `node --test games/abyss-dome/tests/abyss-dome.test.js`（9 项测试，覆盖预掘井道保底矿脉、三穹顶武器与过载、9 项升级与无人机搬运、声呐/跃迁、首领与遗物胜利、每日确定性种子）。
- **浏览器端到端回归**：运行 `CHECK_WORK=abyss-dome npm run test:pages`，验证摇杆多指触控、摇杆始终位于 `mobile-pages` 底栏之上、单入口控屏及离线重载。
- **需真机复核项**：小屏触屏双指同时操控摇杆与声呐/过载按钮的手感、物理横竖屏旋转后画布 DPR 重排。
