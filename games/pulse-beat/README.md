# 星脉节拍（Pulse Beat）作品规格说明

适用范围：`games/pulse-beat/` 现行实现说明与迭代开发契约。在线入口：[直接打开](https://jacen789.github.io/games/pulse-beat/)。

## 产品定位与非目标

- **目标用户与核心价值**：4 轨霓虹电音节奏挑战，曲目与打击音效 100% 由 Web Audio 实时合成，零音频素材包即可秒开离线演奏，内置 15 连击 Fever ×2、模组加成与延迟一键校准。
- **首屏 3 秒路径**：打开 `#lobby-overlay` 直接选中默认曲目，点「开始演奏」进入 1.6s 预备拍（`?mode=daily` 预选每日混音），低频的倍速/延迟/镜像/隐匿配置收进 `<details>` 折叠区。
- **明确不做（Non-Goals）**：不内嵌体积庞大的 MP3/OGG 音轨、不做长按滑条、不做中途血条强制判负（每首均可完整演奏并拿延迟校准统计）。

## 核心规则与数值设计

- **核心循环与唯一高频动词**：观察透视音轨下落音符 → 按节拍敲击 4 条轨道 → 累积 15 连击进入 Fever ×2 → 结算评级并根据平均偏移毫秒一键校准延迟。
- **判定窗口与得分公式**：预备拍 `1.6s`、尾拍 `1.6s`、可视前瞻 `1.45s`；判定阈值 `PERFECT ≤ 48ms`（300分 / 准度 1.0）、`GREAT ≤ 92ms`（200分 / 0.75）、`GOOD ≤ 138ms`（100分 / 0.45）、`MISS > 138ms`（断连并退出 Fever）。
- **加成与评级**：连击加分 `min(120, floor(combo / 5) × 15)`；Fever（`combo ≥ 15`）倍率 `2×`；镜像模组（`lane = 3 - lane`，`+10%`）与隐匿模组（过半渐隐，`+20%`）构成 `modMult`；单音符得分 `round((base + comboBonus) × feverMult × modMult)`。评级线：`S+`（准度 ≥97% 且 0 Miss）、`S`（≥94%）、`A`（≥85%）、`B`（≥72%）、`C`（<72%）。
- **曲库与校准**：3 首内置合成曲（`星港漫游` 108 BPM / 20 小节、`霓虹疾驰` 124 BPM / 24 小节、`超新星爆发` 138 BPM / 28 小节）+ `每日混音`（UTC 种子 `pulse-beat-daily:${dateKey}`，114–138 BPM / 24 小节）；支持 `1.0× / 1.15× / 1.25×` 倍速与 `-100..+100ms`（步进 5ms）偏移，局末有效样本 ≥5 且 `|meanDeltaMs| ≥ 8ms` 时提示一键应用校准值。

## 交互状态机与多端视口预算

- **状态流转**：使用 `createStateMachine` 显式管理 `lobby | playing | paused | finished`，配合 `createOverlayController({ lobby, result })`；切后台自动暂停音频与计时并释放常亮。
- **操控映射**：键盘 `D/F/J/K`、`1/2/3/4` 或 `←/↓/↑/→` 对应 0–3 轨，`P/Esc` 暂停/继续；触屏底部 4 枚 `.lane-pad` 或直点画布对应轨道列。
- **多端视口预算**：桌面细指针下底部触控垫自动降透明至 `0.24`（悬停 `0.85`）；`<=430px` 横屏矮视口隐藏次要曲名与键帽提示、曲目卡片改 4 列横排、触控垫压缩至 `50px` 高。
- **横屏与全屏**：顶栏 `.ui-hud` 右侧动作组声明 `data-screen-slot`，大厅 `#lobby-overlay` 声明 `data-screen-slot="overlay-corner"`，统一接入 [共享移动控屏模块](../../shared/mobile.js)。

## 美术与音频规范

- **视觉语言与配色**：复用 [公共界面样式](../../shared/ui.css) 深钛黑底，Canvas 透视公路（`z = p^1.85`）配 4 轨冷暖色编码（`#38bdf8`、`#5cc8ff`、`#f5b942`、`#d9a74a`）、节拍同步 10×2 频谱柱、双押连接线与 `FAST/SLOW` 毫秒指示器。
- **动效反馈**：由 [动效盒](../../shared/juice.js) 渲染打击光环、粒子爆裂与微震，全连/高评级触发 [庆祝动效](../../shared/celebrate.js)。
- **音频规格**：[合成音序器](js/audio.js)（`PulseAudio extends Synth`，`gain: 0.42`）在 `stepSession` 中提前 `15ms` 调度底鼓、军鼓、踩镲、锯齿贝斯与三角波五声主旋律，外加独立打击/失误/结算音效；静音键 `#btn-mute` 作用于当前会话。

## 程序架构与数据契约

- **模块边界**：[引擎](js/engine.js)（谱面生成、时间判定、Fever、评级与记录，纯逻辑）→ [音序器](js/audio.js)（实时 Web Audio 演奏）→ [渲染](js/render.js)（透视音轨绘制）→ [入口](js/app.js)（状态机、输入、校准与分享）。
- **共享依赖**：`shared/game-shell.js`、`shared/game-storage.js`、`shared/rng.js`、`shared/juice.js`、`shared/synth.js`、`shared/celebrate.js`、`shared/app-kit.js`、`shared/mobile.js`、`shared/ui.css`。
- **持久化与离线**：存储键 `pulse_beat_v1`（`bestScore`、`bestCombo`、`bestAccuracy`、`fullCombos`、`plays`、`offsetMs`、`clearedTracks`、`trackBests`、`dailyBest`、`dailyDate`），接入 [作品库战绩备份](../../portal/js/portal-records.js) 与每日印章；[离线清单](sw.js) 预缓存全部资源，`manifest.webmanifest` 为 `fullscreen` + `landscape`，演奏中自动常亮。

## 测试矩阵与验收边界

- **自动化单测**：运行 `node --test games/pulse-beat/tests/pulse-beat.test.js`（4 项测试，验证谱面确定性、各窗口判定与 15 连击 Fever、S+ 结算记录持久化、镜像/隐匿模组与延迟均值校准）。
- **浏览器端到端回归**：运行 `CHECK_WORK=pulse-beat npm run test:pages`，验证开局、轨道点击、单入口全屏及离线重载。
- **需真机复核项**：蓝牙耳机与手机扬声器下的真实音频硬件延迟、四指多点同时双押触控响应。
