# 网页小游戏目录

每个游戏一个独立文件夹，入口固定为 `index.html`，通过 GitHub Pages 直接访问：

- 游戏地址：`https://jacen789.github.io/games/<文件夹名>/`

## 新增游戏

1. 新建 `games/<英文短名>/`，放入 `index.html` 及该游戏的 css / js / 图片 / 音频等资源；
2. 所有资源使用相对路径（`./`、`../`），不要写死根路径 `/...`，保证子目录可直接部署；
3. 在根目录 `index.html` 的「🎮 网页小游戏」分区添加一张卡片（标题、简介、标签、链接）；
4. 提交并推送到 `main` 分支，GitHub Pages 会自动部署。

## 现有游戏

- [star-core-arena](./star-core-arena/) — 星核竞技场：5v5 机甲争霸（单人 AI / 2–10 人联机）
