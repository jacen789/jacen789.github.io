# 星核竞技场（Star Core Arena）程序架构与联机协议规格书

适用范围：`games/star-core-arena/` 7 层模块边界、渲染管线、AI 寻路、存储契约与 WebRTC `star-core-95` 二进制同步协议。总览见[星核竞技场总览](../README.md)，数值定义见[策划与数值规格书](design-spec.md)。

## 七层模块架构（~75 个 ES 模块）

1. **启动与编排**：[app.js](../js/app.js)（Capacitor/Web 适配与 SW 注册）、[arena-controller.js](../js/arena-controller.js)（`StarCoreArenaApp` 主循环、输入、联机、生涯与屏幕常亮调度）。
2. **核心配置层（`js/core/`）**：`config.js` / `constants.js`、`heroes.js`、`skills-data.js`（30 项技能与 21 项计时器键）、`roster.js`（五职业均衡配队）、`math.js`（胶囊墙射线碰撞与弹道拦截）、`battle-guide.js`、`match-score.js`、`skill-targeting.js`。
3. **纯逻辑模拟层（`js/engine/`）**：`world.js`（`SimulationWorld` 帧推进）、`unit.js`（`TrailRing` 与位移）、`basic-attack.js`、`skills.js` / `skill-executors.js`、`damage.js`、`death-respawn.js`、`progression.js`、`projectiles.js`、`hazards.js`、`minions.js`、`objectives.js`、`arena-events.js`、`solo-assist.js`、`world-camera.js`、`world-scoreboard.js`、`world-spawner.js`、`world-vfx.js`，以及 AI 子系统（`ai.js`、`ai-perception.js`、`ai-steering.js`、`nav-graph.js` 绕胶囊墙寻路）。引擎层严格脱离 DOM，可在 Node 直接运行全部单测。
4. **渲染层（`js/render/`）**：`renderer.js`、`sprites.js`（`SpriteAtlas` 离屏缓存）、`arena.js` / `arena-deck.js` / `arena-structures.js`、`entities.js`、`minions.js`、`effects.js` / `effects-projectiles.js` / `effects-guides.js`（受 `raycastWallHit` 截断的瞄准预览）、`edge-indicators.js`、`minimap.js`、`nameplate.js`、`overlay.js`。支持 `0.65 / 0.8 / 1.0` 三档自适应画质（触屏 DPR 上限 `1.75`、桌面 `2.25`），三镜头模式（`clear` 触屏默认 `0.90× / +66px`、`wide`、`standard`）与防拇指遮挡告警区。
5. **界面与输入层（`js/ui/`）**：`lobby.js`、`hud.js`、`scoreboard-view.js`、`career-modal.js`、`pilot-tips.js`、`input.js` / `input-desktop.js` / `input-touch.js`（闲置零 DOM 查询）。
6. **平台与音频层（`js/platform/`、`js/audio/`）**：`storage.js`、`profile-store.js`、`career.js`（`CareerStore`）、`poster.js`（PNG 战报导出）、`qrcode.js`（本地 SVG 二维码）、`sound-engine.js`（25 套声明式 SFX + 64 步自适应低通滤波 BGM）。
7. **联机同步层（`js/net/`）**：`multiplayer.js`、`transport.js`、`room-session.js`、`room-view.js`、`codec.js` / `codec-input.js` / `codec-snapshot.js`、`snapshot-encode.js`、`guest-sync.js`、`net-input.js`、`messages.js`、`events.js`、`match-summary.js`。

## WebRTC `star-core-95` 联机协议契约

- **信令与传输**：按需懒加载本地 `vendor/peerjs-1.5.5.min.js`，配置 5 组公共 STUN，维护双通道（可靠 JSON 控房通道 + 原始二进制高频同步通道）；支持 2–10 名真人，空位与掉线真人均由权威房主转为 AI 补齐。
- **输入包格式（客端 → 房主，`30 Hz`）**：定长二进制 `17B / 19B / 21B`（含移动方向/油门、技能瞄准与可选 `attackAim`），另配 `9B` Ping/Pong 延迟探测包。
- **快照包格式（房主 → 客端）**：按人数与网络自适应三档频次（`25 / 20 / 15 Hz`），采用增量 `i8` 躯体坐标、32 位计时器位掩码及向前兼容的 `EXT_MAGIC (0xa5)` 追加扩展区（承载星核模组、防御塔灼热层数与中路小兵状态）。
- **客端平滑**：`GuestSyncState` 对移动目标插值、静止目标零外推，超过 `350px` 传送/复活位移直接瞬切镜头避免拉扯。

## 数据契约与全仓约束

- **本地存储键**（定义于 [shared/arena-storage.js](../../../shared/arena-storage.js)）：`star_core_arena_career_v1`（`v: 1`，含场次/胜场/击杀/熟练度/12 成就）、`star_core_arena_best_kills`、`star_core_arena_prefs`、`star_core_arena_profile`。其中生涯与最高击杀纳入 [作品库统一备份](../../../portal/js/portal-records.js)。
- **全屏与常亮约束**：禁止任何私有 `requestFullscreen` / `orientation.lock` 或 `html.auto-landscape` 自动 90° 旋转；全屏由 [shared/mobile.js](../../../shared/mobile.js) 通过双槽位（大厅 `overlay` + 局内 `.top-actions`）统一托管；对局中通过 [shared/screen-awake.js](../../../shared/screen-awake.js) 申请常亮，暂停/结算/后台立即释放。
- **离线缓存**：[sw.js](../sw.js) 预缓存约 95 项静态资源（含 `pilots.webp`、`orbit.webp` 与 `peerjs-1.5.5.min.js`），改动任何文件须递增缓存版本号。
