# 网页小游戏目录（共 16 款独立作品）

每款游戏均独占子目录与独立 `index.html` 入口，互不融合嵌套，可从[作品库首页](https://jacen789.github.io/)一眼直达。全部纯网页打开即玩、无需下载安装客户端，进度保存在当前浏览器。

手机端打开星核竞技场、星殿斩魂或星环幸存者时，点击开始后会尝试全屏横向游玩。浏览器不支持方向锁定时可手动旋转手机。部分游戏可通过底部按钮切换战场、装备或情报。

## 全部独立游戏

| 游戏 | 类型与特色 | 独立入口 |
| --- | --- | --- |
| **穹塔尖兵 · SPIRE CORE** | 紧凑 12 层三幕爬塔卡牌肉鸽，3 职业 52 锻造卡牌、18 遗物、营火免费熔解删牌、免费调牌与来伤阴影预览 | [./spire-core/](./spire-core/) |
| **星舱乱斗 · PACK FORGE** | 8×6 空间背包构筑自走棋，3 舰长、12 合成蓝图光束直显、耐力供需预警、首刷免费许愿与 4× 变速 DPS 统计 | [./pack-forge/](./pack-forge/) |
| **星殿斩魂 · ASTRA BLADE** | 60fps 动作肉鸽地牢，3 兵器、4 圣主 6 重双重共振直显、清晰红圈前摇、极限闪避慢放、命运重骰与 9 室星殿 | [./astra-blade/](./astra-blade/) |
| **穹渊矿卫 · ABYSS DOME** | 60fps 深渊掘矿与穹顶防卫双循环肉鸽，3 穹顶、磁轨竖井与运矿无人机、地质声呐、返航 ETA 与紧急折跃 | [./abyss-dome/](./abyss-dome/) |
| **星核竞技场 · STAR CORE ARENA** | 十台机甲实时 5v5 峡谷攻防，支持单人辅助、AI 代打与 2–10 人 WebRTC 联机 | [./star-core-arena/](./star-core-arena/) |
| **断轨战棋 · TACTICAL BREACH** | 8×8 零随机透明意图机甲战棋，推撞、熔岩秒杀、友军误伤、时光回溯与战术建议 | [./tactical-breach/](./tactical-breach/) |
| **星轨地铁 · ORBIT METRO** | 极简轨道调度策略，3 张城市图、跨河隧道、多线换乘、周度升级与智能建议 | [./orbit-metro/](./orbit-metro/) |
| **千番金筹 · GOLDHAND** | 零瞄准扑克凑番肉鸽，3 牌盒、24 奇印、实时预估破关分、首刷免费与每日同局 | [./goldhand/](./goldhand/) |
| **骰刃地牢 · DICEFORGE** | 零瞄准策略骰子构筑地牢，3 英雄、20 张可锻造技能、12 遗物与 9 层首领战 | [./dice-forge/](./dice-forge/) |
| **星屿拓境 · HEXA ISLE** | 六边形浮空群岛拼图筑城，智能吸附朝向、完美六契、浮标任务与 3 次撤回 | [./hexa-isle/](./hexa-isle/) |
| **机甲防线 · AEGIS DEFENSE** | 3 张峡谷地图、5 种三阶双分支进化炮塔、轨道空袭与 20 波首领战 | [./aegis-defense/](./aegis-defense/) |
| **星环幸存者 · ORBIT SURVIVOR** | 零瞄准单手走位弹幕割草，4 战舰、6 武器六阶进化与精英宝箱三连抽 | [./orbit-survivor/](./orbit-survivor/) |
| **金库轮盘 · LUCKY VAULT** | 5×4 机械金库符文邻格联动肉鸽，24 符文、10 遗物、免费移除券与无尽模式 | [./lucky-vault/](./lucky-vault/) |
| **合星物语 · PLANET MERGE** | 真实 2D 物理重力舱，精确落点虚影、同阶共振高亮、暂存震舱与微尘净化 | [./planet-merge/](./planet-merge/) |
| **晶穹三消 · STAR MATCH** | 四消激光、L/T 炸弹、五消虹晶与双特效互换合体，闯关三选一祝福与 60s 极速双模式 | [./star-match/](./star-match/) |
| **星牌连消 · TILE ZEN** | 逆向剥离 100% 可解多层雕纹三连消，零广告复活、自带撤回/移出暂存/洗牌与提示 | [./tile-zen/](./tile-zen/) |

详见[作品库总览](../README.md)与[星核竞技场技术说明](./star-core-arena/README.md)。

## 新增游戏

1. 新建 `games/<英文短名>/`，放入 `index.html`、CSS、JS、封面、图标、Manifest 与独立 `sw.js`。
2. 遵循[仓库约定](../AGENTS.md)，所有资源使用 `./`、`../` 相对路径。
3. 在[首页](../index.html)独立游戏区添加对应卡片，同步更新本文件与测试。
4. 运行 `npm test` 验证通过后提交推送到 `main` 分支，GitHub Pages 会自动部署。
