# 星轨地铁（Orbit Metro）作品规格说明

适用范围：`games/orbit-metro/` 现行实现说明与迭代开发契约。在线入口：[直接打开](https://jacen789.github.io/games/orbit-metro/)。

## 产品定位与非目标

- **目标用户与核心价值**：灵感源自 Mini Metro 的极简八向轨网交通调度策略游戏——3 张流域城市地图、多线换乘最短路自动寻路、每周三选一基建升级、开局一键「三站起步」与高峰期 0 成本随时改线救火，带来高度心流的系统优化乐趣。
- **首屏 3 秒路径**：开屏覆层 `#om-menu-overlay` 呈现 3 张城市河网 SVG 地图并悬浮在真实城市画布上（支持 `?mode=daily` 本地日期每日同局 `orbit-metro-daily-YYYY-MM-DD`）；点击开局后，标准模式可用「三站起步」一键铺好首条三站线路（每日模式禁用该辅助以保公平）。
- **明确不做（Non-Goals）**：不做资金账本与票价微操、不做不可撤回的拆线惩罚（全部线路支持 100% 瞬时返还重组，且暂停时仍可自由编辑线路与拖拽列车）。

## 核心规则与数值设计

- **核心循环与唯一高频动词**：按住站点拖拽连线或点选延展线路（支持暂停下从容改线）→ 观察 6 种几何图形客流沿换乘网络自动乘车 → 应对过载站 18 秒倒计时调车救险 → 每周（7 天）三选一补给新线/快车/车厢/枢纽/隧道 → 坚持更高周数与运客总量。
- **世界与站点成长**：逻辑世界 `1200×750`，3 张地图（`orbital` 环湾、`rivers` 双河、`archipelago` 群岛）；上限 6 条地铁线、38 座车站；6 种乘客图形按天数解锁：`circle / triangle / square`（第 1 天）、`diamond`（第 5 天）、`star`（第 10 天）、`cross`（第 16 天）。
- **时间、容量与寻路**：`1×` 速度下 `4s/天`、`7 天/周`（`28s/周`），支持 `1× / 2×` 调速；普通车站候车上限 `6` 人（升级枢纽 `interchange` 后提至 `12` 人且上下客 `2×` 加速）；超容连续达 `OVERCROWD_LIMIT = 18s` 判负；普通列车速度 `118`（快车 `express_train` 为 `1.65×`），载量 `6 + 6 × carriages`（最多挂 3 节车厢 = `24` 人）。
- **每周升级与路由算法**：5 类升级项（`new_line`、`express_train`、`carriage`、`interchange`、`tunnels`）；[寻路模块](js/routing.js) 使用反向多源 Dijkstra/BFS 为每位乘客动态计算最少换乘与最短到达路径。

## 交互状态机与多端视口预算

- **状态流转**：`phase: 'menu' | 'playing' | 'draft' | 'gameover'`，附 `paused` 与 `speed: 1 | 2` 标志，互斥覆层 `#om-menu-overlay` / `#om-draft-overlay` 与 2 个原生 `<dialog>`（规则、结算）；暂停期间仍允许编辑线路、改隧道和加挂列车。
- **操控映射**：拖拽站→站连线、点击接续延伸、右键或拖回缩线；键盘 `Space` 暂停/继续、`1–6` 切换线路（选卡时 `1–3` 选每周升级）、`H`/`Shift+H` 提示过载站、`R` 重开、`M` 静音、`?` 规则、`Esc` 退出选择/关窗。
- **多端视口预算**：无 `mobile-pages` 分页；全端 100dvh 地图画布配合顶栏时钟/运量/倍速键与底部线路与机车坞，确保横屏画布高度 `≥240px` 且全部 6 条线路胶囊单排可点。
- **横屏与全屏**：开屏 `#om-menu-overlay` 配置 `data-screen-slot="overlay-corner"`，局内 `.om-top-right` 配置 `data-screen-slot`，由 [共享移动控屏模块](../../shared/mobile.js) 单入口托管。

## 美术与音频规范

- **视觉语言与配色**：星夜钛黑底（`--bg-canvas: #0b0f17`）、深蓝水系（`#1d4ed8` / `#132a46`）与 6 条高对比伦敦地铁风格色带（`#e2a84b`、`#38bdf8`、`#2dd4bf`、`#f43f5e`、`#f59e0b`、`#cbd5e1`）；平行轨自动偏移防重叠、转折采用八向斜切（Octilinear Miter）、过载站绘制醒目顺时针环形警报圈。
- **动效反馈**：列车平滑插值、乘客飞入车厢微弹、新站诞生波纹与里程碑 [庆祝动效](../../shared/celebrate.js)；遵循 `prefers-reduced-motion`。
- **音频规格**：[音频模块](js/audio.js)（`OrbitMetroAudio extends Synth`，`gain: 0.65`）以 D 大调五声音阶合成到站下客清音、连线/拆线、跨河隧道、过载心跳警报共 11 类音效，`M` 或静音键控制。

## 程序架构与数据契约

- **模块边界**：[城市水系地图](js/maps.js) + [多线换乘寻路](js/routing.js) → [纯逻辑调度引擎](js/engine.js)（站点生成、列车运行、过载计时、每周选卡，零 DOM 依赖）→ [Canvas 渲染器](js/render.js)（与引擎解耦）→ [音频](js/audio.js) → [入口控制器](js/app.js)。
- **共享依赖**：`shared/app-kit.js`、`shared/canvas-path.js`、`shared/celebrate.js`、`shared/fx.css`、`shared/game-shell.js`、`shared/game-storage.js`、`shared/mobile.js`、`shared/rng.js`、`shared/synth.js`、`shared/ui.css`。
- **持久化与离线**：存储键 `orbit_metro_v1`（各图最高运客、最长周数、每日印章），接入 [作品库战绩备份](../../portal/js/portal-records.js)；通过 `createCanvasGame` 在游玩且未暂停时申请屏幕常亮；[离线清单](sw.js)（`orbit-metro-v23`）预缓存全部资源，`manifest.webmanifest` 为 `fullscreen` + `landscape`。

## 测试矩阵与验收边界

- **自动化单测**：运行 `node --test games/orbit-metro/tests/orbit-metro.test.js`（10 项测试，覆盖三图跨河隧道检测、反向多源换乘寻路、三站起步、枢纽扩容、快车/车厢容量、18 秒过载判负、每周选卡与每日确定性）。
- **浏览器端到端回归**：运行 `CHECK_WORK=orbit-metro npm run test:pages`，验证 `#om-starter-btn` 生成 `3站·1车`、横屏画布高度 `≥240px`、单入口控屏及离线重载。
- **需真机复核项**：小屏触屏拖拽跨站连线与向回退缩线路的精准度、密集晚高峰（30+ 站）下的帧率及物理横竖屏旋转布局。
