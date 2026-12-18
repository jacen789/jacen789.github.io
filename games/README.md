# 网页小游戏目录（共 8 款独立作品）

每款游戏均独占子目录与独立 `index.html` 入口，互不融合嵌套，可从[作品库首页](https://jacen789.github.io/)一眼直达。首次联网缓存完成后，单人模式均可离线运行，进度保存在当前浏览器。

## 全部独立游戏

| 游戏 | 类型与特色 | 独立入口 |
| --- | --- | --- |
| **千番金筹 · GOLDHAND** | 零瞄准扑克凑番肉鸽，3 牌盒、18 奇印、铭刻构筑与每日同局 | [./goldhand/](./goldhand/) |
| **星环幸存者 · ORBIT SURVIVOR** | 零瞄准单手走位弹幕割草，4 战舰、6 武器进化与精英宝箱三连抽 | [./orbit-survivor/](./orbit-survivor/) |
| **星铸方块 · CORE STACK** | 不限时 8×8 拖放消行，落点预览、十字爆破与旋转炉/熔毁锤道具 | [./core-stack/](./core-stack/) |
| **合星物语 · PLANET MERGE** | 真实 2D 物理重力舱，11 阶星球连锁合成、暂存切换与震舱道具 | [./planet-merge/](./planet-merge/) |
| **机甲防线 · AEGIS DEFENSE** | 3 张峡谷地图、5 种三阶双分支进化炮塔、轨道空袭与 20 波首领战 | [./aegis-defense/](./aegis-defense/) |
| **星核弹射 · STAR CORE BREAKER** | 不限时折线瞄准物理弹射肉鸽，星核洪流、激光新星连锁与超频三选一 | [./star-core-breaker/](./star-core-breaker/) |
| **星核指挥 · STAR COMMAND** | 不限时回合制单人 5v5 策略指挥，推进 / 星爆 / 护盾三键下令，支持撤回 | [./star-command/](./star-command/) |
| **星核竞技场 · STAR CORE ARENA** | 十台机甲实时 5v5 峡谷攻防，支持单人辅助、AI 代打与 2–10 人 WebRTC 联机 | [./star-core-arena/](./star-core-arena/) |

详见[作品库总览](../README.md)与[星核竞技场技术说明](./star-core-arena/README.md)。

## 新增游戏

1. 新建 `games/<英文短名>/`，放入 `index.html`、CSS、JS、封面、图标、Manifest 与独立 `sw.js`。
2. 遵循[仓库约定](../AGENTS.md)，所有资源使用 `./`、`../` 相对路径。
3. 在[首页](../index.html)独立游戏区添加对应卡片，同步更新本文件与测试。
4. 运行 `npm test` 验证通过后提交推送到 `main` 分支，GitHub Pages 会自动部署。
