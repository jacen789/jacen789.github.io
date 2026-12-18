# 网页小游戏目录

每款游戏都有**完全独立的子目录与入口页**，互不融合嵌套，可从[作品库首页](https://jacen789.github.io/)一键直达。第一次联网加载完成后，单人模式均可离线使用，进度保存在当前浏览器。

## 全部独立游戏

| 游戏 | 类型与特色 | 独立入口 |
| --- | --- | --- |
| **千番金筹 · GOLDHAND** | 零瞄准扑克凑番肉鸽，3 种牌盒、18 枚奇印、铭刻构筑与每日同局 | [./goldhand/](./goldhand/) |
| **星核弹射 · STAR CORE BREAKER** | 不限时折线瞄准物理弹射肉鸽，星核洪流、激光新星连锁与超频三选一 | [./star-core-breaker/](./star-core-breaker/) |
| **星核指挥 · STAR COMMAND** | 不限时回合制单人 5v5 策略指挥，推进 / 星爆 / 护盾三键下令，支持撤回 | [./star-command/](./star-command/) |
| **星核竞技场 · STAR CORE ARENA** | 十台机甲实时 5v5 峡谷攻防，支持单人辅助、AI 代打与 2–10 人 WebRTC 联机 | [./star-core-arena/](./star-core-arena/) |

详见[作品库总览](../README.md)与[星核竞技场技术说明](./star-core-arena/README.md)。

## 新增游戏

1. 新建 `games/<英文短名>/`，放入 `index.html`、CSS、JS、封面与离线缓存资源。
2. 遵循[仓库约定](../AGENTS.md)，所有资源使用 `./`、`../` 相对路径。
3. 在[首页](../index.html)独立游戏区添加对应卡片，同步更新本文件。
4. 运行 `npm test` 验证通过后提交推送到 `main` 分支，GitHub Pages 会自动部署。
