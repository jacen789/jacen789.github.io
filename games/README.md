# 网页小游戏目录

每个游戏一个独立文件夹，入口固定为 `index.html`，通过 GitHub Pages 直接访问：

- 游戏地址：`https://jacen789.github.io/games/<文件夹名>/`

## 新增游戏

1. 新建 `games/<英文短名>/`，放入 `index.html` 及该游戏的 css / js / 图片 / 音频等资源；
2. 完整仓库定位与 GitHub Pages 零构建技术约束详见 [`../AGENTS.md`](../AGENTS.md)（所有资源使用 `./`、`../` 相对路径，避免写死根路径 `/...`，纯客户端零后端直出）；
3. 在根目录 [`../index.html`](../index.html) 的作品展示区添加对应展区与入口，并同步更新本文件；
4. 运行 `npm test` 验证通过后提交推送到 `main` 分支，GitHub Pages 会自动部署。

## 现有游戏

- [issen](./issen/) — 一闪 · ISSEN：子弹时间瞬斩连闪动作肉鸽（首阵试斩引导、键盘锁定、完美居合、每日挑战、墨金与宣纸双画风）
- [star-core-arena](./star-core-arena/) — 星核竞技场 v96：5v5 峡谷攻防（十台机甲、三种战术星核、实时攻防指引、单人 AI 与 2–10 人联机）
