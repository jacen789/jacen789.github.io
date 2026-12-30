# 昆仑对战开发入口

[玩法与操作](battle-of-kunlun/README.md) · [设计规格](battle-of-kunlun/docs/design-spec.md) · [架构与联机](battle-of-kunlun/docs/architecture-spec.md)

## 运行路径

[首页](../index.html) 和[游戏入口](battle-of-kunlun/index.html) 共享地图几何与存储键。普通访问进入备战，`?demo=1` 观战剧场，`#room=房间号` 填入邀请。加入好友房仍需手动确认。旧邀请的文件地址只做同款跳转。备战与示范都可直接进入，离线更新规则见[架构与联机](battle-of-kunlun/docs/architecture-spec.md)。

[战场地图](../shared/kunlun-map.js) 是兵道、建筑、林草、兽巢与云门位置的共同来源。[路线计算](battle-of-kunlun/js/core/lanes.js) 负责沿路行进与就近选路。[攻守判定](battle-of-kunlun/js/core/battle-guide.js) 供实战、[试招](battle-of-kunlun/js/engine/practice.js)和画面提示共用。

[坡温与泥沙](battle-of-kunlun/js/core/hillside.js)和[地表水](battle-of-kunlun/js/core/water-surface.js)共同影响[草木生长](battle-of-kunlun/js/engine/vegetation.js)。[兽群觅食](battle-of-kunlun/js/engine/wild-routine.js)会改变林下掩护。用 `?observe=灌灌` 看两趟觅食，用 `?roam=毕方&site=jade&weather=storm` 试崖背点火。

[神兽名单](battle-of-kunlun/js/core/heroes.js)保留存档与联机所用的原始索引。[选将页和好友房](battle-of-kunlun/js/ui/hero-grid.js)按职业分列展示。[招式定义](battle-of-kunlun/js/core/beast-arts.js)与[瞄准计算](battle-of-kunlun/js/core/art-targets.js)负责临时地形、落点和回程路径，[战斗结算](battle-of-kunlun/js/engine/beast-skills.js)和[画面提示](battle-of-kunlun/js/render/art-guides.js)读取相同数据。

## 修改与检查

1. [神兽站位](battle-of-kunlun/js/core/footing.js)、[出招预瞄](battle-of-kunlun/js/core/skill-targeting.js)和[动作高度](battle-of-kunlun/js/core/beast-motion.js)独立计算。[战斗模拟](battle-of-kunlun/js/engine/)与画面共用地形、轨迹和落点。联机需同步双方能观察到的变化。
2. 更新[游戏规格](battle-of-kunlun/README.md)、[安装清单](battle-of-kunlun/manifest.webmanifest) 与应用版本。按[修改游戏](../README.md#修改游戏)构建静态资源，自动生成[离线清单](battle-of-kunlun/sw.js)。地图发生变化时核对首页、战场和小地图。
3. 在根目录运行 `npm test`、`npm run test:pages`。按[质量检查表](../docs/quality-checklist.md) 验证横屏、离线、备份与真实对局，再按[发布规范](../AGENTS.md) 交付。
