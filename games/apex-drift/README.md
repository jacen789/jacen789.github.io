# 极弯漂移（Apex Drift）作品规格说明

适用范围：`games/apex-drift/` 现行实现说明与迭代开发契约。在线入口：[直接打开](https://jacen789.github.io/games/apex-drift/)。

## 产品定位与非目标

- **目标用户与核心价值**：纯粹俯视角霓虹漂移计时赛，将单局爽点浓缩在「压弯漂移蓄氮 → 贴弯心 Apex 触发加速奖励 → 出弯弹射氮气冲刺 → 追逐个人幽灵车与分段差速」的 40 秒紧凑圈速挑战中。
- **首屏 3 秒路径**：开屏覆层 `#lobby-overlay` 直接列出 4 条赛道（3 条手绘 + 1 条每日赛道），默认开启自动油门；点击「发车冲刺」经 `2.4s` 倒计时即冲入 3 圈竞速（支持 `?mode=daily` 直达每日赛道）。
- **明确不做（Non-Goals）**：不做混乱 AI 车流碰撞干扰、不做手动换挡与繁琐油门微操、不做车库改装刷件系统。

## 核心规则与数值设计

- **核心循环与唯一高频动词**：转向入弯（`A/D` 或触控左/右）+ 漂移键（`Space`）拉出侧滑角蓄氮 → 擦过弯心（Apex Clip）赚氮与积分 → 出弯弹射并按下氮气（`Shift`/`N`）压低 S1/S2 分段差 → 跑完 3 圈刷新金/银/铜奖牌与个人幽灵车。
- **赛道与每日同局**：3 条 Catmull-Rom 平滑闭合手绘赛道——`neon-oval`（金 `36s` / 银 `44s`）、`harbor-hairpins`（`44s` / `54s`）、`skyway-chicane`（`48s` / `59s`），以及 12 控制点程序化每日赛道（UTC `apex-drift-daily:YYYY-MM-DD`，金 `42s` / 银 `52s`）。
- **车辆物理与漂移/氮气公式**：
  - 最高常速 `maxSpeed = 435`，氮气加速 `1.38×`，冲出赛道草地阻力 `offTrackDrag = 0.72`；横向抓地力漂移态 `2.4` vs 正常抓地 `7.6`；
  - 开局自带 `45` 氮气，漂移蓄氮 `+24/s`、漂移得分 `+140/s`；蓄力阶段 `T2 ≥ 0.8s`、`T3 ≥ 1.4s`，持续漂移 `≥ 0.45s` 松手触发出弯弹射；
  - 弯心掠角（`curvature >= 0.055`，冷却 `1.4s`）额外奖励 `+25` 氮气与 `+150` 分；
  - 氮气门槛 `≥ 25`、单次消耗 `45`、持续 `0.8–2.2s`；
  - 幽灵车按 `0.08s` 周期采样（上限 `320` 帧），实时计算 S1/S2 分段绿/红差速；完赛奖牌分：金牌 `+3000`、银牌 `+1500`、铜牌 `+500`。

## 交互状态机与多端视口预算

- **状态流转**：外层采用 `createStateMachine`（`lobby | active | finished`）与 `createOverlayController` 互斥管理浮层，局内 `session.phase` 分为 `countdown | racing | paused | finished`；页面切后台由 `onVisibilityPause: openLobby` 自动退回暂停态并释放按键与常亮。
- **操控映射**：`A/D` 或左右方向键转向、`S`/下键刹车、`Space` 漂移、`Shift`/`N` 氮气、`R` 快速重跑、`Enter` 发车/重赛、`Esc` 暂停；移动端底部四角挂载 4 枚 `.drive-pad`（通过 `bindTouchPads` 支持多点按住，桌面端弱化透明度）。
- **多端视口预算**：无 `mobile-pages` 分页；`360×640`、`640×360` 与 `1366×768` 均为全屏 100dvh 赛道画布 + 顶部轻量速度/圈数/分段 HUD + 底部贴边触控垫，保证赛道前瞻视野不被遮挡。
- **横屏与全屏**：开屏 `#lobby-overlay` 右上角配置 `data-screen-slot="overlay-corner"`，局内顶栏 `.ui-hud` 右侧配置 `data-screen-slot`，由 [共享移动控屏模块](../../shared/mobile.js) 单入口托管。

## 美术与音频规范

- **视觉语言与配色**：复用 [公共界面令牌](../../shared/ui.css) 与高饱和霓虹赛道色系（车身亮黄 `#fef08a`、冰蓝氮焰 `#bae6fd`、黄铜金弯心 `#f5b942`、深钛路面 `#151c2c`、告警红 `#fb7185`、分段绿 `#34d399`）；前瞻摄像机随车速前移，氮气开启时 FOV 拉远至 `0.90×`，叠加双道轮胎焦痕、半透明幽灵车与角落小地图。
- **动效反馈**：基于 [JuiceBox](../../shared/juice.js) 维护 110 粒上限的漂移火花/氮焰粒子池，过线与破纪录触发 [庆祝动效](../../shared/celebrate.js)；遵循 `prefers-reduced-motion`。
- **音频规格**：[音频模块](js/audio.js)（`DriftAudio extends Synth`，`gain: 0.36`）合成 6 类倒计时滴声、胎噪、弯心清响、氮气推背与冲线音效，通过 `#btn-mute` 控制静音。

## 程序架构与数据契约

- **模块边界**：[赛道与车辆物理引擎](js/engine.js)（Catmull-Rom 样条、漂移物理、幽灵采样、分段计分，零 DOM 依赖）→ [Canvas 渲染器](js/render.js) → [音频](js/audio.js) → [入口控制器](js/app.js)。
- **共享依赖**：`shared/app-kit.js`、`shared/canvas-path.js`、`shared/celebrate.js`、`shared/fx.css`、`shared/game-shell.js`、`shared/game-storage.js`、`shared/juice.js`、`shared/mobile.css`、`shared/mobile.js`、`shared/rng.js`、`shared/synth.js`、`shared/ui.css`。
- **持久化与离线**：存储键 `apex_drift_v1`（各赛道最佳圈速、最高分、奖牌、幽灵轨迹及每日印章），接入 [作品库战绩备份](../../portal/js/portal-records.js)；通过 `createCanvasGame` 在倒计时与竞速期间申请屏幕常亮；[离线清单](sw.js)（`apex-drift-v10`）预缓存全部资源，`manifest.webmanifest` 为 `fullscreen` + `landscape`。

## 测试矩阵与验收边界

- **自动化单测**：运行 `node --test games/apex-drift/tests/apex-drift.test.js`（4 项测试，覆盖 Catmull-Rom 赛道闭合与曲率、漂移蓄氮与出弯弹射、弯心判定与每日确定性赛道）。
- **浏览器端到端回归**：运行 `CHECK_WORK=apex-drift npm run test:pages`，验证 `#btn-start` 发车、`.drive-pad` 触控垫呈现、单入口控屏及离线重载。
- **需真机复核项**：手机横屏左右拇指同时按住转向与漂移/氮气的多点触控手感、物理旋转屏后画布自适应。
