# Web 应用集合（PWA + 网页小游戏）

一个极简、零构建的 Web 应用项目集合：PWA 应用与网页小游戏均位于同一仓库，通过 GitHub Pages 直接提供访问，每个应用 / 游戏都拥有独立子目录与原生般的体验。

## 🎯 应用列表

### 📱 PWA 应用

#### 摄像头 PWA 应用
- **功能**: 调用设备摄像头并显示真实（非镜像）/ 镜像切换视角，支持一键拍照保存
- **特性**:
  - 非镜像视角显示（真实视角）
  - 响应式设计，支持移动设备与页面退出自动释放摄像头
  - 完整的权限管理和错误处理
  - PWA 支持，可安装到主屏幕与离线缓存
- **访问**: [camera-pwa/](./camera-pwa/)

### 🎮 网页小游戏

#### 星核竞技场 · 5v5 峡谷攻防（star-core-arena）
- **功能**: 10 位五大职业机甲英雄 5v5 对称方阵峡谷对战，支持单人 AI 与 2–10 人实时联机，攻陷敌方基地水晶获胜
- **特性**:
  - 单人 AI 代打 / 2–10 人实时房间联机开黑
  - 2800×2800 对称方阵峡谷、泉水回血净化与阵亡计时复活、中路守护塔护盾与水晶攻防
  - 蓝红双 Buff 与暴君/主宰野区 Boss、墙体阻挡与按英雄区分的穿墙弹道/越墙位移技能
  - 手动按住移动（松开即停）、桌面光标瞄准普攻、指向技能预瞄与双端摇杆/轮盘操控
  - 纯前端 ES Modules 实现，浏览器即开即玩
- **访问**: [games/star-core-arena/](./games/star-core-arena/)

## 🚀 项目结构

```text
├── .nojekyll                   # GitHub Pages 静态资源直出标识
├── index.html                  # 门户首页（PWA + 小游戏卡片导航）
├── package.json                # Node 原生单元测试入口（npm test）
├── README.md
├── camera-pwa/                 # 摄像头 PWA 应用
│   ├── index.html
│   ├── manifest.webmanifest
│   ├── sw.js
│   ├── css/
│   │   └── camera.css
│   ├── js/
│   │   └── camera-app.js
│   └── icons/
└── games/                      # 网页小游戏集合（每个游戏一个子目录）
    ├── README.md
    └── star-core-arena/        # 星核竞技场（v85 ES Modules）
        ├── index.html
        ├── manifest.webmanifest
        ├── README.md
        ├── css/                # tokens / layout / hud / lobby / multiplayer
        ├── js/                 # main / app / core / engine / render / net / ui / audio / platform
        ├── tests/              # Node 原生 ESM 单元测试
        └── vendor/             # PeerJS 1.5.5 (MIT)
```

## 🛠️ 本地运行与验证

无需构建打包，仓库根目录启动静态服务即可直接运行：

```bash
python3 -m http.server 8765
```

运行 Node 原生单元测试（Node 22+）：

```bash
npm test
```

## 📝 新增小游戏

1. 在 `games/` 下新建 `<英文短名>/` 目录，放入 `index.html` 及相关资源；
2. 资源全部使用相对路径（`./`、`../`），避免写死根路径；
3. 在根 `index.html` 的「🎮 网页小游戏」分区添加卡片；
4. 提交推送到 `main`，GitHub Pages 自动部署。

## 🛠️ 技术栈

- **前端**: HTML5, CSS3, JavaScript (零构建 ES6+ Modules)
- **PWA**: Service Worker, Web App Manifest
- **小游戏**: Canvas 2D、WebAudio、PeerJS（WebRTC 联机）
- **部署**: GitHub Pages（`main` 分支根目录）

## 🌐 浏览器支持

- Chrome 61+ / Edge 79+ / Firefox 60+ / Safari 11+
- 移动端建议使用最新版 Chrome / Safari 以获得最佳触控与全屏体验

## 📄 许可证

MIT License - 可自由使用和修改
