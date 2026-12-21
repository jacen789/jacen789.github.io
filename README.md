# jacen789.github.io 作品库与开发指南

[打开作品库](https://jacen789.github.io/)即可一键直达 **独立网页游戏** 与 **纯本地离线实用工具**。每款作品均独占目录与入口页，当前作品使用原生 Web 技术直接运行，GitHub Pages 从 `main` 分支直接发布，无需下载安装客户端。

开发时可自由选择框架、引擎和作品配色，按需加载大型资源。可选后端必须保证零费用，具体要求见 [开发规范](AGENTS.md)。

游戏默认请求全屏，浏览器可能要求先点按一次。工具在浏览器内保留地址栏等系统控件，安装后以独立窗口打开。当前所有游戏和工具在触屏设备上打开时都会尝试使用横屏。部分浏览器要求全屏或安装后才允许锁定方向，受限时可以手动旋转。游戏尽量同屏操作，工具允许滚动查看复杂内容。

首页底部可关闭实时对局常亮。

## 分类与预留位

游戏按玩法分类，工具按用途分类。点击分类栏或卡片标签可以筛选，同一作品可以出现在多个分类中。复制筛选后的网址即可分享，例如[自走棋](./index.html#games/autobattler)和[摄影图像](./index.html#tools/image)。所有作品都在首页展示，分类数字统计带有该标签的作品数。

首页各分区的「待开发」列出整个仓库尚未覆盖的类型和选题示例。选题时优先考虑这些空缺。预留位不计入作品数量，也无需创建空目录。

在[分类表](portal/js/portal-categories.js)中维护标签。新增作品时，用目录名作为卡片的 `id` 和 `works` 的键，至少关联一个符合实际功能的分类，最有代表性的标签放在首位。若需要扩展类型，在对应的 `categories` 中添加稳定的英文标识、中文名称和示例。首个作品关联后，预留位会自动转为筛选项。运行 `npm test` 核对目录、卡片和标签，再用 `npm run test:pages` 验证交互。

## 战绩备份与恢复

所有游戏共用首页底部的「备份与恢复战绩」。导出会将当前浏览器在本站保存的游戏记录写入一个 JSON 文件，包括星核竞技场的生涯、英雄熟练度、成就和最高击杀数。文件不包含进行中的对局、密码或工具数据，请自行妥善保存。

恢复前建议关闭其他游戏标签页。选择备份文件后，只补齐本机缺失的记录，即使备份分数更高也不会覆盖已有记录。开发阶段只支持当前格式的 JSON 备份，格式变更后历史数据可能无法恢复。

## 独立游戏

| 作品 | 类型 | 核心亮点 | 入口 |
| --- | --- | --- | --- |
| **穹塔尖兵 · SPIRE CORE** | 爬塔构筑 | 3 职业 52 张可锻造卡牌 + 18 遗物 + 营火免费熔解删牌 + 每回合免费调牌 + 来伤阴影预览 | [./games/spire-core/](./games/spire-core/) |
| **星舱乱斗 · PACK FORGE** | 背包自走棋 | 8×6 星舱拼放 + 12 合成蓝图光束预览 + 耐力供需预警 + 首刷免费许愿 + 4× 变速与 DPS 统计 | [./games/pack-forge/](./games/pack-forge/) |
| **星殿斩魂 · ASTRA BLADE** | 动作肉鸽 | 3 兵器 4 圣主 6 重双重共振直显 + 清晰红圈前摇 + 极限闪避慢放 + 命运重骰 + 紧凑 9 室星殿 | [./games/astra-blade/](./games/astra-blade/) |
| **穹渊矿卫 · ABYSS DOME** | 掘矿守卫 | 3 穹顶深潜挖矿与波次防卫双循环，磁轨竖井 + 运矿无人机 + 地质声呐 + 返航 ETA 与紧急折跃 | [./games/abyss-dome/](./games/abyss-dome/) |
| **机甲防线 · AEGIS DEFENSE** | 策略塔防 | 3 张战术峡谷图、5 种三阶双分支炮塔、轨道空袭大招与 20 波首领战、机炮与减速塔推荐布防 | [./games/aegis-defense/](./games/aegis-defense/) |
| **星核竞技场 · STAR CORE ARENA** | 5v5 联机 | 十台机甲实时峡谷攻防，单人辅助、AI 代打与 2–10 人 PeerJS 开黑 | [./games/star-core-arena/](./games/star-core-arena/) |
| **断轨战棋 · TACTICAL BREACH** | 机甲战棋 | 8×8 零随机透明意图战棋，推撞、熔岩秒杀、友军误伤、时光回溯与战术建议、分步移动与开火确认 | [./games/tactical-breach/](./games/tactical-breach/) |
| **千番金筹 · GOLDHAND** | 纸牌肉鸽 | 零瞄准不限时，3 牌盒 + 24 奇印 + 实时预估破关分 + 首刷免费 + 每日同局 | [./games/goldhand/](./games/goldhand/) |
| **骰刃地牢 · DICEFORGE** | 骰子地牢 | 零瞄准回合骰子构筑，3 英雄 + 20 张锻造技能 + 12 遗物 + 9 层首领战 | [./games/dice-forge/](./games/dice-forge/) |
| **星屿拓境 · HEXA ISLE** | 六边筑城 | 六边形群岛拼放、智能吸附最优朝向、完美六契、浮标任务与 3 次撤回 | [./games/hexa-isle/](./games/hexa-isle/) |
| **星轨地铁 · ORBIT METRO** | 轨道调度 | 3 张城市图、跨河隧道、多线换乘、周度三选一升级、智能线路建议与每日同局、三站自动通车开局 | [./games/orbit-metro/](./games/orbit-metro/) |
| **星环幸存者 · ORBIT SURVIVOR** | 弹幕割草 | 单手走位、全自动齐射，4 战舰 + 6 武器六阶进化 + 精英宝箱 | [./games/orbit-survivor/](./games/orbit-survivor/) |
| **合星物语 · PLANET MERGE** | 物理合星 | 2D 重力舱、精确落点虚影、同阶共振高亮、暂存震舱与一键微尘净化翻盘 | [./games/planet-merge/](./games/planet-merge/) |
| **晶穹三消 · STAR MATCH** | 特效三消 | 四消激光、L/T 炸弹、五消虹晶与双特效互换合体，闯关祝福/60s 极速双模式 | [./games/star-match/](./games/star-match/) |
| **星脉节拍 · PULSE BEAT** | 音乐节奏 | 4 轨霓虹电音节奏挑战，纯 Web Audio 实时合成曲目、15 连击 Fever ×2、镜像/隐匿模组、毫秒快慢指示与一键校准 | [./games/pulse-beat/](./games/pulse-beat/) |
| **极弯漂移 · APEX DRIFT** | 漂移竞速 | 俯视角霓虹极弯计时赛，真实侧滑角蓄能氮气弹射、贴弯回氮加成、幽灵车实时分段差与每日赛道 | [./games/apex-drift/](./games/apex-drift/) |
| **引力弦 · ZEN ORBIT** | 物理模拟 | 极简牛顿引力弹弓解谜，单指拉弦实时预览星轨与上杆轨迹残影，15 关含虫洞折跃星图与每日星轨 | [./games/zen-orbit/](./games/zen-orbit/) |
| **暗影潜行 · SHADOW STEP** | 潜行解谜 | 12 座递进金库与每日金库、真实 2D 射线视锥、守卫下步意图与悬停风险预警、BFS 战术推演与暗影跃迁 | [./games/shadow-step/](./games/shadow-step/) |
| **棱镜疾行 · PRISM RUNNER** | 重力跑酷 | 60 FPS 双轨重力翻转、空中冲刺悬停碎晶瞬返冷却、三连碎裂棱镜超频（×2 磁吸）、擦弹连击与每日同轨 | [./games/prism-runner/](./games/prism-runner/) |

## 实用工具

| 工具 | 定位 | 核心亮点 | 入口 |
| --- | --- | --- | --- |
| **实景相机 · TrueView** | 胶片暗房 | 旁轴取景、9 款胶片、分离色调与胶片红晕、色卡相纸框、一键导出标准 `.cube` 3D LUT | [./tools/camera-pwa/](./tools/camera-pwa/) |
| **快印 PDF · PDF FORGE** | 证件 PDF | 多图/证件本地合成 ISO PDF 1.4、证件双面合一、全屏斜铺防盗水印与黑白扫描增强 | [./tools/pdf-forge/](./tools/pdf-forge/) |
| **光影工坊 · PIXEL LAB** | 压图打包 | 批量 WebP/JPEG 压缩并零依赖一键打包 ZIP、分屏对比、EXIF/GPS 隐私剥离与水印 | [./tools/pixel-lab/](./tools/pixel-lab/) |
| **星码工坊 · QR STUDIO** | 二维码工坊 | 纯前端 ISO-18004 里德-所罗门编码、Wi-Fi/名片模板、艺术点阵、SVG/PNG 导出与扫码 | [./tools/qr-studio/](./tools/qr-studio/) |
| **全能文本台 · TEXT FORGE** | 文本效率 | Myers 文本对比 Diff、字数与盘古之白清洗、RFC 4180 JSON↔CSV 表格、Base64/SHA-256 | [./tools/text-forge/](./tools/text-forge/) |
| **全能换算器 · UNIT CALC** | 计算换算 | 安全表达式计算器与历史纸带、10 类单位同步换算、等额本息/本金房贷与跨工具一键接力 | [./tools/unit-calc/](./tools/unit-calc/) |
| **星笺文档 · MARK DECK** | 笔记演示 | 离线 Markdown 多文档工作台，XSS 安全渲染、实时大纲、`---` 一键切幻灯片演示、扫码分享与独立 HTML/PDF 导出 | [./tools/mark-deck/](./tools/mark-deck/) |
| **星图工坊 · CHART CRAFT** | 数据图表 | 本地 CSV/TSV/JSON 数据透视与统计摘要，柱状/折线/面积/环形/散点 5 图切换与 2× PNG/矢量 SVG 导出 | [./tools/chart-craft/](./tools/chart-craft/) |
| **星音台 · SOUND CRAFT** | 声学工具 | 纯 Web Audio 实时示波器、节拍器、5×8 五声步进编曲与离线 16-bit WAV 导出、17 键合成琴与半音阶调音器 | [./tools/sound-craft/](./tools/sound-craft/) |
| **星钟专注 · FOCUS PULSE** | 专注番茄 | 轨道环计时、零 MP3 体积 Web Audio 合成细雨/深空/心流白噪音、Markdown 清单拖放导入与日报一键接力星笺 | [./tools/focus-pulse/](./tools/focus-pulse/) |
| **星绘工坊 · SKETCH PAD** | 对称绘画 | 默认 8× 万花筒径向对称矢量画板、一键示范作品、像素油漆桶画板、PNG 剪贴板复制与接力压图/PDF | [./tools/sketch-pad/](./tools/sketch-pad/) |

## 开发导航

先阅读[开发规范](AGENTS.md)，再按任务进入[游戏指南](games/README.md)、[工具指南](tools/README.md)、[门户脚本](portal/js/)或[共享模块](shared/)。项目根目录是静态站点根目录。

工具地址统一为 `/tools/<name>/`。使用旧书签或已安装快捷方式时，请从首页重新打开工具，必要时重新安装。移动目录不会主动清理本地数据。

## 本地运行

在仓库根目录执行以下命令，然后访问 [本机首页](http://localhost:8765/)：

```sh
python3 -m http.server 8765 --bind 127.0.0.1
```

摄像头与 Service Worker 需要 HTTPS 或 localhost。全部作品纯网页运行、无需下载安装客户端；每个作品维护各自独立的 `sw.js`，并保留根目录 `.nojekyll`。

## 验证

使用 Node.js 24 运行 `npm test` 检查核心逻辑、存储、路径、启动依赖和模块边界。浏览器测试另需 Python 3、Playwright 和 Chromium。安装 Python 的 playwright 包后，可使用系统 Chromium、设置环境变量 `CHROMIUM` 指向可执行文件，或运行 `python3 -m playwright install chromium`。

运行 `npm run test:pages` 启动仅监听本机的临时静态服务器。脚本遍历门户作品，在手机模拟和桌面 Chromium 下检查启动、全屏行为与离线重载，并抽测战绩备份、常亮生命周期和各工具的典型操作。测试使用独立的临时浏览器环境。常亮接口使用模拟对象，真机和完整玩法验收参见 [验收与评分表](docs/quality-checklist.md)。

## 许可

代码沿用 MIT License。第三方离线库及其许可均随库附带：

- PeerJS（MIT）：[games/star-core-arena/vendor/peerjs-LICENSE](games/star-core-arena/vendor/peerjs-LICENSE)
- canvas-confetti v1.9.4（ISC）：[shared/vendor/confetti-LICENSE](shared/vendor/confetti-LICENSE)
- jsdiff v9.0.0（BSD-3-Clause）：[shared/vendor/diff-LICENSE](shared/vendor/diff-LICENSE)
- PapaParse v5.7.2（MIT）：[shared/vendor/papaparse-LICENSE](shared/vendor/papaparse-LICENSE)
- marked v14.1.4（MIT）：[shared/vendor/marked-LICENSE](shared/vendor/marked-LICENSE)
- DOMPurify v3.5.2（Apache-2.0 / MPL-2.0）：[shared/vendor/dompurify-LICENSE](shared/vendor/dompurify-LICENSE)
