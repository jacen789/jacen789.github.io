# 星环幸存者（Orbit Survivor）作品规格说明

适用范围：`games/orbit-survivor/` 现行实现说明与迭代开发契约。在线入口：[直接打开](https://jacen789.github.io/games/orbit-survivor/)。

## 产品定位与非目标

- **目标用户与核心价值**：灵感源自 Vampire Survivors 的单手零瞄准全自动弹幕割草肉鸽——4 架特征鲜明的星舰、6 把可升至 Lv.6 觉醒进化的全自动武器、5 件被动组件、3 阶首领掉落三连进化黄金宝箱，并提供「3 分钟冲刺」（通关可无缝转无尽）与「纯粹无尽」双节奏。
- **首屏 3 秒路径**：开屏覆层 `#sv-title` 内置实时渲染的星舰预览画布，默认选定 `skywalker` 与「3 分钟冲刺」（支持 `?mode=sprint` / `?mode=endless`），轻点「启动出击」单指任意拖拽即可割草升级。
- **明确不做（Non-Goals）**：不做手动瞄准与额外开火按键、不做双摇杆操作门槛、不做拖沓的 30 分钟长局、不设每日模式。

## 核心规则与数值设计

- **核心循环与唯一高频动词**：单指走位风筝（任意处按住拖拽虚拟摇杆）→ 自动武器清怪吸晶升级 → 三选一凑齐「武器 Lv.5 + 对应被动」觉醒 Lv.6 终极形态 → 60s / 120s / 180s 击破三阶首领抢黄金宝箱三连升级 → 撑过 180s 胜利并可选继续无尽。
- **4 架星舰**：
  - `skywalker` 天行者（`115 HP`，初始武器 `blades`）；
  - `thunder` 雷霆号（`100 HP`，射速 `+18%`，初始 `arc`）；
  - `swarm` 蜂群号（`105 HP`，全武器 `+1` 投射物，初始 `missiles`）；
  - `bastion` 堡垒号（`155 HP`，初始 `nova`）。
- **6 把进化武器 + 5 被动 + 3 超载**：
  - 武器 Lv.1–5 → Lv.6 觉醒：`blades → 日冕光轮`、`arc → 雷暴星网`、`missiles → 蜂群齐射`、`nova → 超新星脉动`、`lance → 天穹审判`、`drone → 哨戒舰队`；
  - 5 被动（满级 Lv.5）：`magnet`（磁力）、`armor`（装甲）、`cooldown`（冷却）、`engine`（推进）、`fury`（狂怒）；满配后出现 3 项超载（Overdrive）；每局享 1 次免费重骰且强制保留已出现的 Lv.6 进化选项。
- **升级曲线、首领与性能硬上限**：经验阈值 `floor(16 + (lv-1)×12 + (lv-1)^1.38 × 3.5)`；5 种常规敌舰 + 3 阶首领于 `60s / 120s / 180s` 登场（基础 `920 / 2050 / 3650 HP`，无尽轮次按 `×1.45^loop` 递增），击杀必掉三连黄金宝箱；实体硬上限锁定：同屏敌舰 `≤155`、经验晶 `≤240`、粒子 `≤220`、伤害浮字 `≤75`，保证持久稳帧。

## 交互状态机与多端视口预算

- **状态流转**：`state: 'title' | 'playing' | 'paused' | 'levelup' | 'victory' | 'gameover'`，配套 `#sv-title` 开屏与 3 个原生 `<dialog>`（升级选卡、暂停、结算）；切后台或失焦由 `onInputReset: suspendRun` 立即暂停并释放常亮与摇杆输入。
- **操控映射**：`WASD`/方向键移动、`1/2/3` 快捷选升级、`P`/`Esc` 暂停、`M` 静音；触屏全屏任意位置按住唤出浮动摇杆（最大半径 `maxR = 54`，拖拽超 `1.38×` 半径平滑跟随中心）。
- **多端视口预算**：无 `mobile-pages` 分页；`360×640`、`640×360` 与 `1366×768` 均为全屏 100dvh 宇宙战场 + 顶部纤细经验条/波次倒计时/武器槽，全区无遮挡支持单拇指任意起手。
- **横屏与全屏**：开屏 `.sv-title-top` 挂载 `data-screen-slot="overlay"`，局内 `.sv-hud-right` 挂载 `data-screen-slot`，由 [共享移动控屏模块](../../shared/mobile.js) 单入口托管。

## 美术与音频规范

- **视觉语言与配色**：深空暗黑（`--sv-bg: #070b12`）、黄铜金觉醒与宝箱（`--sv-gold: #e2a84b`）、冰蓝能量与经验晶（`--sv-cyan: #38bdf8`）与首领绯红（`--sv-crimson: #f43f5e`）；背景为 3 层视差星空，摄像机随速度前瞻偏移，首领降临与黄金三连均弹出顶部仪式横幅。
- **动效反馈**：命中闪白、连环电弧、环状超新星冲击波与通关 [庆祝动效](../../shared/celebrate.js)；遵循 `prefers-reduced-motion`。
- **音频规格**：[音频模块](js/audio.js)（`SurvivorAudio extends Synth`，`gain: 0.38`）合成 18 种晶石拾取升调、武器发射、首领警报、黄金宝箱大奖与升级音效，`M` 或顶栏开关静音。

## 程序架构与数据契约

- **模块边界**：[装备与进化表](js/loadout.js) → [纯逻辑割草引擎](js/engine.js)（刷怪、武器冷却、碰撞、进化判定、实体池上限，零 DOM 依赖）→ [Canvas 渲染器](js/render.js)（与引擎解耦）→ [音频](js/audio.js) → [入口控制器](js/app.js)。
- **共享依赖**：`shared/app-kit.js`、`shared/canvas-path.js`、`shared/celebrate.js`、`shared/fx.css`、`shared/game-shell.js`、`shared/game-storage.js`、`shared/mobile.js`、`shared/rng.js`、`shared/synth.js`。
- **持久化与离线**：存储键 `orbit_survivor_v1`（最长存活秒数、最高击杀、冲刺通关次数、最佳等级），接入 [作品库战绩备份](../../portal/js/portal-records.js)；通过 `createCanvasGame` 严格在 `state === 'playing'` 申请屏幕常亮并在暂停/升级/结算时释放；[离线清单](sw.js)（`orbit-survivor-v23`）预缓存全部资源，`manifest.webmanifest` 为 `fullscreen` + `landscape`。

## 测试矩阵与验收边界

- **自动化单测**：运行 `node --test games/orbit-survivor/tests/survivor.test.js`（8 项测试，含完整 180 秒实战仿真浸泡测试，验证 4 星舰、6 武器 Lv.6 觉醒、重骰保护、三阶首领与黄金宝箱、实体数量硬上限与冲刺通关）。
- **浏览器端到端回归**：运行 `CHECK_WORK=orbit-survivor npm run test:pages`，验证开屏启动、屏幕常亮 `wakeLock` 申请/暂停释放/恢复重申、单入口控屏及离线重载。
- **需真机复核项**：单拇指浮动摇杆跟手延迟、满屏 155 敌舰 + 220 粒子下移动端持续散热与帧率、物理横竖屏旋转布局。
