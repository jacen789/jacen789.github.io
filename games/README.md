# 网页游戏目录与接入指南

每款游戏均独占子目录与独立 `index.html` 入口，可按需复用公共模块，可从[作品库首页](https://jacen789.github.io/)一眼直达。全部纯网页打开即玩、无需下载安装客户端，战绩保存在当前浏览器，可在首页统一[备份与恢复](../README.md#战绩备份与恢复)。

进入任一游戏时均不会在点击游玩时静默切屏或强制旋转；手机竖屏进入时弹出可按会话收起的横屏全屏提示，手机横屏与桌面端仅在顶栏提供唯一全屏/退出全屏按键（提示条与顶栏按键互斥，界面不会出现双入口）。浏览器不支持方向锁定时可手动旋转手机。部分游戏可通过底部按钮切换战场、装备或情报。

星核竞技场、星环幸存者、星脉节拍与极弯漂移等实时游戏在对局活动期间按需请求常亮。暂停、结算或切到后台会释放。可在作品库首页底部关闭。设备省电策略可能阻止此功能。

## 独立游戏

| 游戏 | 类型与特色 | 独立入口 | 规格文档 |
| --- | --- | --- | --- |
| **机甲防线 · AEGIS DEFENSE** | 3 张峡谷地图、5 种三阶双分支进化炮塔、轨道空袭与 20 波首领战、机炮与减速塔推荐布防 | [./aegis-defense/](./aegis-defense/) | [规格](./aegis-defense/README.md) |
| **星核竞技场 · STAR CORE ARENA** | 十台机甲实时 5v5 峡谷攻防，支持单人辅助、AI 代打与 2–10 人 WebRTC 联机 | [./star-core-arena/](./star-core-arena/) | [总览与分册](./star-core-arena/README.md) |
| **星屿拓境 · HEXA ISLE** | 六边形浮空群岛拼图筑城，智能吸附朝向、完美六契、浮标任务与 3 次撤回 | [./hexa-isle/](./hexa-isle/) | [规格](./hexa-isle/README.md) |
| **星轨地铁 · ORBIT METRO** | 极简轨道调度策略，3 张城市图、跨河隧道、多线换乘、周度升级与智能建议、三站自动通车开局 | [./orbit-metro/](./orbit-metro/) | [规格](./orbit-metro/README.md) |
| **星环幸存者 · ORBIT SURVIVOR** | 零瞄准单手走位弹幕割草，4 战舰、6 武器六阶进化与精英宝箱三连抽 | [./orbit-survivor/](./orbit-survivor/) | [规格](./orbit-survivor/README.md) |
| **合星物语 · PLANET MERGE** | 真实 2D 物理重力舱，精确落点虚影、同阶共振高亮、暂存震舱与微尘净化 | [./planet-merge/](./planet-merge/) | [规格](./planet-merge/README.md) |
| **星脉节拍 · PULSE BEAT** | 4 轨霓虹电音节奏挑战，纯 Web Audio 合成曲目、15 连击 Fever ×2、镜像/隐匿模组、快慢毫秒指示与一键校准 | [./pulse-beat/](./pulse-beat/) | [规格](./pulse-beat/README.md) |
| **极弯漂移 · APEX DRIFT** | 俯视角霓虹极弯计时赛，真实侧滑角蓄能氮气弹射、贴弯回氮加成、幽灵车分段差与每日赛道 | [./apex-drift/](./apex-drift/) | [规格](./apex-drift/README.md) |

详见[作品库总览](../README.md)、[单作品规格模板](../docs/work-spec-template.md)与[星核竞技场技术说明](./star-core-arena/README.md)。

## 开发导航

各作品从 `js/app.js` 启动。玩法修改先查看对应目录下的引擎与测试。下表列出分离出的专项模块，避免在入口文件中重复实现。

| 任务 | 代码入口 |
| --- | --- |
| 机甲对战与联机 | [星核竞技场开发指南](star-core-arena/README.md#程序架构与数据契约) |
| 列车换乘与路径成本 | [星轨地铁路由](orbit-metro/js/routing.js) |
| 战舰、武器与首领配置 | [星环幸存者配置](orbit-survivor/js/loadout.js) |
| 谱面合成与节拍判定 | [星脉节拍引擎](pulse-beat/js/engine.js) |
| 漂移物理与赛道幽灵车 | [极弯漂移引擎](apex-drift/js/engine.js) |

## 新增游戏

1. 先按[作品规格模板](../docs/work-spec-template.md)起草 `games/<英文短名>/README.md`（复杂作品可附 `docs/` 子规范），写清核心玩法意图、机制关系、交互状态机、多端布局、视听方向与硬不变量（克制具体调参数值）后再动代码。
2. 新建 `games/<英文短名>/`，放入 `index.html`、CSS、JS、封面、图标、Manifest，离线作品另提供独立 `sw.js`。
3. 遵循[仓库约定](../AGENTS.md)，所有资源使用 `./`、`../` 相对路径，顶栏声明 `data-screen-slot`。
4. 在[首页](../index.html)独立游戏区添加对应卡片，同步更新本文件与测试。
5. 将持久战绩登记到[统一备份模块](../portal/js/portal-records.js)，补充导出、恢复及保留已有记录的测试。
6. 运行 `npm test` 和 `npm run test:pages`，按[验收表](../docs/quality-checklist.md)复测。实验留在开发分支，正式版本通过 `main` 分支发布。
