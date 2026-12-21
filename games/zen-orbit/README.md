# 引力弦（Zen Orbit）作品规格说明

适用范围：`games/zen-orbit/` 现行实现说明与迭代开发契约。在线入口：[直接打开](https://jacen789.github.io/games/zen-orbit/)。

## 产品定位与非目标

- **目标用户与核心价值**：极简牛顿引力弹弓解谜，单指拉弦即可实时预览弯曲轨道与上一杆轨迹虚影，用 1 条万有引力法则衍生出斥力星、双星弹弓与量子虫洞折跃。
- **首屏 3 秒路径**：无封面弹窗，打开直入第 1 关「初弦」（`?mode=daily` 直达每日星轨），按住画面任意位置向后拉弦松手即发射。
- **明确不做（Non-Goals）**：不做燃料条、不做试错次数惩罚或卡关付费提示（撞毁/出界 `480ms` 后自动复位，且完整保留上一杆轨迹虚影便于微调）。

## 核心规则与数值设计

- **核心循环与唯一高频动词**：任意处按住反向拉弦预览星轨 → 松手发射探测器 → 借引力/斥力/虫洞集齐全部星辰 → 命中目标星港通关。
- **物理与预测契约**：归一化世界 `1000×560`，探测器半径 `7`，星港半径 `26`（命中阈 `33`），星辰拾取半径 `22`；引力常数 `GRAV_K = 460000`，每帧 `4` 次子步（`dt ≤ 0.05`）；正质量吸引（青色）、负质量排斥（玫红），加速度 `GRAV_K × m / max(r + 6, dist)³`；反向拉弦初速 `(start - cur) × 2.1`，限幅 `[25, 460]`；虚线轨道预测 `predictTrajectory` 前推 `96` 步（`dt = 0.025`）并完整预览虫洞折跃。
- **虫洞与关卡**：15 个手工关卡（`STAGES[0..14]`，第 13–15 关引入成对虫洞，触发半径 `22`、冷却 `0.25s`、保持矢量速度）+ `每日星轨`（UTC 日期种子 `zen-orbit-daily:${dateKey}`，生成 2 星体 + 2 星辰）。
- **计分公式**：撞星、出界（外扩 120）或飞行超 `12s` 判定 `crashed` 并 `480ms` 自动重置；通关得分 `max(200, round(1500 - (shots - 1) × 260 + stars.length × 300))`，首杆入港记入 `oneShotClears`。

## 交互状态机与多端视口预算

- **状态流转**：`phase: 'aim' | 'flying' | 'won' | 'crashed'`，配合 `createOverlayController({ stages, win })`；飞行或坠毁中轻点画面可立即打断重置回瞄准态；失焦自动清理拖拽态。
- **操控映射**：单手全屏任意点拖拽拉弦释放；HUD 实时显示发射角度与力度百分比 `#hud-aim`；键盘 `R` 重置、`Esc` 关闭选关、通关后 `Enter/Space` 下一关。
- **多端视口预算**：顶栏 `.ui-hud` 在 `360×640` 自动整齐折为两行（信息胶囊与操作键分离），画面中央留出 80% 以上纯净拉弦区；`<=430px` 横屏矮视口将选关网格切为 5 列紧凑展示。
- **横屏与全屏**：顶栏 `.ui-hud` 右侧动作组声明 `data-screen-slot`，接入 [共享移动控屏模块](../../shared/mobile.js) 单一入口。

## 美术与音频规范

- **视觉语言与配色**：复用 [公共界面样式](../../shared/ui.css)，深空径向背景（`#0e1628` → `#06080f`）配 48 颗背景星、脉动引力环（青 `#38bdf8` 内吸 / 玫红 `#fb7185` 外斥）、青金虫洞（`#2dd4bf` / `#fbbf24`）、八芒金星（`#fef08a`）、上一杆虚线残影与 220 点加法混合金色星轨。
- **动效反馈**：由 [动效盒](../../shared/juice.js) 渲染折跃波纹、摘星爆裂与坠毁微震，通关触发 [庆祝动效](../../shared/celebrate.js)。
- **音频规格**：直接复用 [共享合成器](../../shared/synth.js)（`gain: 0.34`），静音按钮 `#btn-mute` 控制当前会话；发射、虫洞折跃、五声音阶连续摘星、坠毁与通关和弦均实时合成。

## 程序架构与数据契约

- **模块边界**：[引擎](js/engine.js)（牛顿物理、15 关与每日生成、轨道预测与存档结构）→ [渲染](js/render.js)（Canvas 星图与轨道绘制）→ [入口](js/app.js)（拖拽控制、HUD 遥测与分享）。
- **共享依赖**：`shared/game-shell.js`、`shared/game-storage.js`、`shared/rng.js`、`shared/juice.js`、`shared/synth.js`、`shared/celebrate.js`、`shared/app-kit.js`、`shared/mobile.js`、`shared/ui.css`。
- **持久化与离线**：存储键 `zen_orbit_v1`（`bestScore`、`clearedStages`、`oneShotClears`、`totalClears`、`dailyDate`、`dailyBest`），接入 [作品库战绩备份](../../portal/js/portal-records.js) 与每日印章；飞行期（`phase === 'flying'`）自动常亮，[离线清单](sw.js) 预缓存全部资源，`manifest.webmanifest` 为 `fullscreen` + `landscape`。

## 测试矩阵与验收边界

- **自动化单测**：运行 `node --test games/zen-orbit/tests/zen-orbit.test.js`（2 项测试，验证 15 关含虫洞结构、每日确定性、引力偏折、第 13 关虫洞折跃、`lastTrail` 残影保留及通关记录写入）。
- **浏览器端到端回归**：运行 `CHECK_WORK=zen-orbit npm run test:pages`，验证画布可见、选关弹窗开关、单入口全屏及离线重载。
- **需真机复核项**：小屏边缘反向拉弦的防系统返回手势误触体验及真机横竖屏切换。
