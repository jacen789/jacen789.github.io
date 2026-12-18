# 网页小游戏目录（共 16 款独立作品）

每款游戏均独占子目录与独立 `index.html` 入口，互不融合嵌套，可从[作品库首页](https://jacen789.github.io/)一眼直达。全部纯网页打开即玩、无需下载安装客户端，进度保存在当前浏览器。

## 全部独立游戏

| 游戏 | 类型与特色 | 独立入口 |
| --- | --- | --- |
| **千番金筹 · GOLDHAND** | 零瞄准扑克凑番肉鸽，3 牌盒、24 奇印、实时预估破关分、首刷免费与每日同局 | [./goldhand/](./goldhand/) |
| **骰刃地牢 · DICEFORGE** | 零瞄准策略骰子构筑地牢，3 英雄、20 张可锻造技能、12 遗物与 9 层首领战 | [./dice-forge/](./dice-forge/) |
| **金库轮盘 · LUCKY VAULT** | 5×4 机械金库符文邻格联动肉鸽，24 符文、10 遗物、免费移除券与无尽模式 | [./lucky-vault/](./lucky-vault/) |
| **星轨地铁 · ORBIT METRO** | 极简轨道调度策略，3 张城市图、跨河隧道、多线换乘、周度升级与智能建议 | [./orbit-metro/](./orbit-metro/) |
| **断轨战棋 · TACTICAL BREACH** | 8×8 零随机透明意图机甲战棋，推撞、熔岩秒杀、友军误伤、时光回溯与战术建议 | [./tactical-breach/](./tactical-breach/) |
| **星屿拓境 · HEXA ISLE** | 六边形浮空群岛拼图筑城，智能吸附朝向、完美六契、浮标任务与 3 次撤回 | [./hexa-isle/](./hexa-isle/) |
| **星牌连消 · TILE ZEN** | 逆向剥离 100% 可解多层雕纹三连消，零广告复活、自带撤回/移出暂存/洗牌与提示 | [./tile-zen/](./tile-zen/) |
| **晶穹三消 · STAR MATCH** | 四消激光、L/T 炸弹、五消虹晶与双特效互换合体，闯关三选一祝福与 60s 极速双模式 | [./star-match/](./star-match/) |
| **星能合阵 · FUSION 2048** | 4×4 / 5×5 双棋盘、丝滑合并动画、3 步撤回、碎片清理、星格互换与 AI 方向提示 | [./fusion-2048/](./fusion-2048/) |
| **深空扫雷 · SWEEP ZERO** | 首击 3×3 必安全、一键连锁展开、子集差逻辑推导讲解、容错护盾与 3 档难度 | [./sweep-zero/](./sweep-zero/) |
| **星铸方块 · CORE STACK** | 不限时 8×8 拖放消行，一步撤回、最佳落点提示、狂热 ×2 与防死局保底 | [./core-stack/](./core-stack/) |
| **合星物语 · PLANET MERGE** | 真实 2D 物理重力舱，精确落点虚影、同阶共振高亮、暂存震舱与微尘净化 | [./planet-merge/](./planet-merge/) |
| **星环幸存者 · ORBIT SURVIVOR** | 零瞄准单手走位弹幕割草，4 战舰、6 武器六阶进化与精英宝箱三连抽 | [./orbit-survivor/](./orbit-survivor/) |
| **星脉巨蛇 · NEON SLITHER** | 60fps 零卡顿 360° 竞技场，3 机体、14 智能 AI 对手、冲刺截杀与王冠排行榜 | [./neon-slither/](./neon-slither/) |
| **机甲防线 · AEGIS DEFENSE** | 3 张峡谷地图、5 种三阶双分支进化炮塔、轨道空袭与 20 波首领战 | [./aegis-defense/](./aegis-defense/) |
| **星核竞技场 · STAR CORE ARENA** | 十台机甲实时 5v5 峡谷攻防，支持单人辅助、AI 代打与 2–10 人 WebRTC 联机 | [./star-core-arena/](./star-core-arena/) |

详见[作品库总览](../README.md)与[星核竞技场技术说明](./star-core-arena/README.md)。

## 新增游戏

1. 新建 `games/<英文短名>/`，放入 `index.html`、CSS、JS、封面、图标、Manifest 与独立 `sw.js`。
2. 遵循[仓库约定](../AGENTS.md)，所有资源使用 `./`、`../` 相对路径。
3. 在[首页](../index.html)独立游戏区添加对应卡片，同步更新本文件与测试。
4. 运行 `npm test` 验证通过后提交推送到 `main` 分支，GitHub Pages 会自动部署。
