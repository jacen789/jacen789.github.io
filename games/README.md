# 网页游戏目录与接入指南

从[作品库](https://jacen789.github.io/)进入，选一部故事就能开始。每部作品共用一个地址、一套离线包。新玩法与经典模式各自加载，战绩分开记录，可以一起[备份与恢复](../README.md#战绩备份与恢复)。

## 独立游戏

| 主玩法与规格 | 玩家要做的事 | 保留的经典玩法 |
| --- | --- | --- |
| [大禹治水](star-core-arena/README.md) | 让应龙开沟、玄龟筑堤、禹凿石。试水，给洪峰找到一条能保住两座村庄的出海路。 | [昆仑对战](star-core-arena/classic.html) |
| [精卫填海](hexa-isle/README.md) | 衔起木石，松手投下。借海床与落石的支撑筑出一道经得起潮水的堤。 | [群岛拼图](hexa-isle/classic.html) |
| [鹊桥相会](orbit-metro/README.md) | 牛郎、织女借鹊搭桥。渡过的鸟飞向另一人，要在天亮前抵达同一颗星。 | [星河调度](orbit-metro/classic.html) |
| [夸父逐日](apex-drift/README.md) | 定步、追日、饮于河渭。将最后一杖掷向湿土，为赶路人和下一趟逐日留下邓林。 | [环道竞速](apex-drift/classic.html) |

顶栏的全屏切换与手机竖屏提示互斥，开始游戏不会强制旋屏或全屏。对局中按需请求常亮，暂停、结算或切到后台会释放。设备省电策略可能阻止常亮。可以从作品库底部关闭。

## 开发导航

每个目录以 `index.html` 和 `js/app.js` 启动，[共享外壳](../shared/story.js)管理开篇、暂停、继续、结局与保存画卷。旧邀请、每日挑战和幽灵车链接交给同目录的 `classic.html` 与 `js/classic.js`。门户统一登记[战绩键](../shared/story-records.js)。每个作品的说明都索引了自己的经典模式规格。

| 任务 | 代码入口 |
| --- | --- |
| 地形笔触与水量守恒 | [河谷模拟](star-core-arena/js/flood.js) |
| 抛物线、海床与木石碰撞 | [飞行](hexa-isle/js/tide.js)、[海床](hexa-isle/js/reef.js) |
| 搭桥与分配喜鹊 | [鹊桥规则](orbit-metro/js/bridge.js) |
| 步幅、耗水与树荫 | [逐日规则](apex-drift/js/stride.js) |
| 经典模式联机、换乘和竞速 | [昆仑对战](star-core-arena/docs/classic-mode.md#程序架构与数据契约)、[换乘路由](orbit-metro/js/routing.js)、[漂移物理](apex-drift/js/engine.js) |

## 新增游戏

1. 先按[作品规格模板](../docs/work-spec-template.md)起草 `games/<英文短名>/README.md`（复杂作品可附 `docs/` 子规范），写清核心玩法意图、机制关系、交互状态机、多端布局、视听方向与硬不变量（克制具体调参数值）后再动代码。
2. 新建 `games/<英文短名>/`，放入 `index.html`、CSS、JS、封面、图标、Manifest，离线作品另提供独立 `sw.js`。
3. 遵循[仓库约定](../AGENTS.md)，所有资源使用 `./`、`../` 相对路径，顶栏声明 `data-screen-slot`。
4. 在[首页](../index.html)独立游戏区添加对应卡片，同步更新本文件与测试。
5. 将持久战绩登记到[统一备份模块](../portal/js/portal-records.js)，补充导出、恢复及保留已有记录的测试。
6. 运行 `npm test` 和 `npm run test:pages`，按[验收表](../docs/quality-checklist.md)复测。实验留在开发分支，正式版本通过 `main` 分支发布。
