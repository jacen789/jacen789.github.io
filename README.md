# Web 应用集合（PWA + 网页小游戏）

一个极简的 Web 应用项目集合：PWA 应用与网页小游戏都放在同一个仓库，通过 GitHub Pages 直接访问，每个应用 / 游戏都提供独立子目录与原生般的体验。

## 🎯 应用列表

### 📱 PWA 应用

#### 摄像头 PWA 应用
- **功能**: 调用设备摄像头并显示非镜像视角
- **特性**:
  - 非镜像视角显示（真实视角）
  - 响应式设计，支持移动设备
  - 完整的权限管理和错误处理
  - PWA 支持，可安装到主屏幕
- **访问**: [camera-pwa/](./camera-pwa/)

### 🎮 网页小游戏

#### 星核竞技场 · 5v5 机甲争霸（star-core-arena）
- **功能**: 10 位五大职业机甲英雄 5v5 对战，支持单人 AI 与 2–10 人实时联机，先达 20 杀获胜
- **特性**:
  - 单人 AI 代打 / 多人房间联机开黑
  - 五职业差异化技能、装备与成长系统
  - 移动端虚拟摇杆与技能按键，支持全屏
  - 纯前端实现，浏览器即开即玩
- **访问**: [games/star-core-arena/](./games/star-core-arena/)

## 🚀 项目结构

```
├── index.html              # 门户首页（PWA + 小游戏卡片导航）
├── README.md
├── camera-pwa/             # 摄像头 PWA 应用
│   ├── index.html
│   ├── styles.css
│   ├── app.js
│   ├── manifest.json
│   ├── sw.js
│   └── icons/
└── games/                  # 网页小游戏集合（每个游戏一个子目录）
    ├── README.md
    └── star-core-arena/        # 星核竞技场
        ├── index.html
        ├── css/
        ├── js/
        ├── vendor/
        └── manifest.webmanifest
```

## 📝 新增小游戏

1. 在 `games/` 下新建 `<英文短名>/` 目录，放入 `index.html` 及相关资源；
2. 资源全部使用相对路径（`./`、`../`），避免写死根路径；
3. 在根 `index.html` 的「🎮 网页小游戏」分区添加卡片；
4. 提交推送到 `main`，GitHub Pages 自动部署。

## 🛠️ 技术栈

- **前端**: HTML5, CSS3, JavaScript (ES6+ Modules)
- **PWA**: Service Worker, Web App Manifest
- **小游戏**: Canvas、原生 JS、PeerJS（联机）
- **部署**: GitHub Pages（main 分支根目录）

## 🌐 浏览器支持

- Chrome 60+ / Edge 79+ / Firefox 55+ / Safari 11+
- 移动端建议使用最新版 Chrome / Safari 以获得最佳触控与全屏体验

## 📄 许可证

MIT License - 可自由使用和修改
