# Web 应用集合（PWA + 网页小游戏）

一个极简、零构建的 Web 应用项目集合：PWA 应用与网页小游戏均位于同一仓库，通过 GitHub Pages 直接提供访问，每个应用 / 游戏都拥有独立子目录与原生般的体验。

## 📌 仓库定位与收录方向

本仓库定位为**放入源码即可在 GitHub Pages 直接运行**的纯静态前端作品工坊，重点收录以下三类方向：

- **离线隐私工具型 PWA**：图片压缩/裁剪/格式转换、本地二维码生成与识别、JSON/正则/Diff 开发工具、白板/画板、番茄钟、本地相机与录音等（数据在本地完成处理）。
- **浏览器即玩小游戏**：Canvas 2D / WebGL 动作、解谜、棋牌、肉鸽类单机游戏，或基于 WebRTC 的轻量多人联机游戏。
- **交互式演示与创意应用**：算法/物理可视化、数据图表小工具、WebAudio 节拍器/合成器、可交互教学演示页。

## 📐 GitHub Pages 直接运行规范（开发前提）

为确保所有子项目直接托管在 GitHub Pages 上即开即用，开发新项目或维护现有项目均须满足以下前提（供协作者及 AI 编程助手遵循的完整规则详见 [`AGENTS.md`](./AGENTS.md)）：

1. **纯客户端运行，无服务端依赖**：不能依赖 Node.js / Python / Go 等后端进程或服务端数据库；数据持久化优先使用 `localStorage`、`IndexedDB` 或导入导出同步码；联机通信采用 WebRTC（如 PeerJS）或支持 CORS 的公开 API；计算与媒体处理全部在浏览器端完成。
2. **零构建原生直出**：默认使用原生 HTML5 + CSS3 + ES6+ Modules（`<script type="module">`），不依赖打包构建步骤即可直接打开运行；第三方库优先零依赖或使用浏览器可直接加载的本地 `vendor/` 单文件 / 稳定 ESM CDN。
3. **独立子目录 + 严格相对路径**：每个作品独占一个独立子目录，入口固定为 `index.html`；所有静态资源、Manifest 与 Service Worker 均使用 `./` 或 `../` 相对路径，避免写死 `/...` 根路径；文件名严格区分大小写（Linux 托管环境），并保留根目录 `.nojekyll` 关闭 Jekyll 构建。
4. **纯前端路由**：多视图切换或房间分享链接优先使用 Hash 路由（如 `#room=XXXX`）或查询参数（`?mode=...`），避免依赖服务端重写导致刷新 404。
5. **HTTPS 安全上下文与缓存控制**：所有外链资源和请求必须使用 `https://` 或 `wss://`，充分利用 HTTPS 下的摄像头（`getUserMedia`）、PWA 安装、全屏与 Wake Lock 等原生能力；资源迭代时同步更新版本参数（如 `?v=94`）或 Service Worker 缓存名称。
6. **公开安全边界与体量克制**：仓库完全公开，严禁硬编码任何私有 API Key、Token 或敏感凭证；优先采用 SVG、Canvas 绘制、WebAudio 合成等轻量化方案控制文件体积。

## 🎯 应用列表

### 📱 PWA 应用

#### 光影实景相机 · TrueView Optical PWA（camera-pwa）
- **功能**: 调用设备摄像头并输出真实（非镜像）/ 镜像切换视角，内置实时 64 阶 RGB/亮度直方图、Sobel 峰值对焦、斑马纹过曝警示、5 种胶片色彩方案与本地 Canvas EXIF 剥离拍照
- **特性**:
  - 默认非镜像真实视角取景，内置实时光学测试卡演示模式（`?demo=1`，无硬件亦可测试全套计算机视觉辅助）
  - WebAudio 机械叶片快门音、构图辅助网格、多画幅裁切与本地暂存胶卷面板
  - 完整的权限异常引导与页面退出自动释放硬件资源，PWA 离线安装支持
- **访问**: [camera-pwa/](./camera-pwa/)

### 🎮 网页小游戏

#### 星核竞技场 · 5v5 峡谷攻防（star-core-arena）
- **功能**: 10 位五大职业机甲英雄 5v5 对称方阵峡谷对战，支持单人 AI 与 2–10 人实时联机，攻陷敌方基地水晶获胜
- **特性**:
  - 单人 AI 代打 / 2–10 人实时房间联机开黑
  - 2800×2800 对称方阵峡谷、泉水回血净化与阵亡计时复活、中路守护塔护盾与水晶攻防
  - 蓝红双 Buff 与暴君/主宰野区 Boss、墙体阻挡与按英雄区分的穿墙弹道/越墙位移技能
  - 手动按住移动（松开即停）、桌面光标瞄准普攻、指向技能预瞄与双端摇杆/轮盘操控
  - 纯前端 ES Modules 实现，浏览器即开即玩，支持网页端 Service Worker 离线缓存
- **移动端安装包**: 支持通过 Capacitor 8 自动打包为 Android APK 与 iOS 安装包，见 [`apps/star-core-arena-mobile/`](./apps/star-core-arena-mobile/) 与 [GitHub Releases](https://github.com/jacen789/jacen789.github.io/releases)
- **访问**: [games/star-core-arena/](./games/star-core-arena/)

### 🌌 交互式演示与创意应用

#### 星轨共鸣 · 引力物理与 WebAudio 声景合成（orbital-synth）
- **功能**: 基于四阶 Yoshida 辛积分器的纯前端 N 体引力沙盘与 WebAudio 天体竖琴合成器
- **特性**:
  - 6 套天体物理预设：拉普拉斯 1:2:4:8 共振、Chenciner–Montgomery 三体八字舞、双星华尔兹、星云坍缩盘、引力弹弓链、拉格朗日特洛伊
  - 拖拽发射行星并实时预测椭圆/逃逸轨迹与星弦交点，支持圆轨切线速度一键辅助
  - 扫掠线段碰撞检测宇宙星弦，按弦长映射五声/利底亚/多利亚/平调子/自然泛音列，4 种零依赖 WebAudio 合成音色 + 卷积混响与乒乓延迟
  - 支持时间反演（-1× 辛积分可逆）、动量守恒吸积合并、Marching Squares 引力等势面等高线、Base64URL `#scene=` 分享与高分 PNG 海报导出
  - PWA 支持，可离线安装运行
- **访问**: [orbital-synth/](./orbital-synth/)

## 🚀 项目结构

```text
├── .nojekyll                   # GitHub Pages 静态资源直出标识
├── .github/workflows/          # GitHub Actions 自动打包 Android / iOS 发布流
├── AGENTS.md                   # AI 编程助手自动加载的仓库前提与规范
├── CLAUDE.md                   # AGENTS.md 引用指针（兼容多模型读取）
├── 404.html                    # Orbital Titanium 深度自适应 404 轨道恢复页
├── index.html                  # 门户首页（Orbital Titanium 实时三联沙盘 + ⌘K 指令面板）
├── manifest.webmanifest        # 根工坊 Web App Manifest
├── package.json                # Node 原生单元测试入口（npm test）
├── README.md
├── apps/
│   └── star-core-arena-mobile/ # 《星核竞技场》Capacitor 8 移动端打包工程（Android & iOS）
├── css/
│   └── portal.css              # 门户首页样式系统
├── icons/
│   └── icon.svg                # 工坊主站 Orbital Titanium 图标
├── js/
│   └── portal.js               # 单一数据源门户脚本（直引三项目引擎、⌘K 与能力自检）
├── tests/
│   └── repo-integrity.test.js  # 全仓宪章守护测试（无构建/相对路径/大小写/零密钥/色系）
├── camera-pwa/                 # 光影实景相机 PWA
│   ├── index.html
│   ├── manifest.webmanifest
│   ├── sw.js
│   ├── css/
│   │   └── camera.css
│   ├── js/                     # camera-app / optics（直方图与视觉辅助）/ shutter-audio
│   ├── tests/                  # Node 原生 ESM 光学视觉单元测试
│   └── icons/
├── orbital-synth/              # 星轨共鸣 · 辛积分物理与 WebAudio 声景工坊
│   ├── index.html
│   ├── manifest.webmanifest
│   ├── sw.js
│   ├── css/
│   │   └── orbital-synth.css
│   ├── js/                     # physics / audio / render / io / ui
│   ├── tests/                  # Node 原生 ESM 物理与序列化单元测试
│   └── icons/
└── games/                      # 网页小游戏集合（每个游戏一个子目录）
    ├── README.md
    └── star-core-arena/        # 星核竞技场（v94 ES Modules）
        ├── index.html
        ├── manifest.webmanifest
        ├── sw.js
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

## 📝 新增应用或小游戏

1. **工具类 PWA / 创意演示**：在仓库根目录新建 `<英文短名>/`；**网页小游戏**：在 `games/` 下新建 `<英文短名>/`，放入 `index.html` 及相关静态资源；
2. 遵循上文「GitHub Pages 直接运行规范」（零构建 ES6+、无后端依赖、全相对路径、`https://` 外链、公开无密钥）；
3. 在根 `index.html` 的作品展示区添加对应展区入口，并同步更新 `README.md`（游戏类同时更新 `games/README.md`）；
4. 运行 `npm test` 验证通过后提交推送到 `main`，GitHub Pages 自动部署。

## 🛠️ 技术栈

- **前端**: HTML5, CSS3, JavaScript (零构建 ES6+ Modules)
- **PWA**: Service Worker, Web App Manifest
- **小游戏与创意应用**: Canvas 2D、WebAudio（合成器 / 卷积混响）、PeerJS（WebRTC 联机）
- **部署**: GitHub Pages（`main` 分支根目录）

## 🌐 浏览器支持

- Chrome 61+ / Edge 79+ / Firefox 60+ / Safari 11+
- 移动端建议使用最新版 Chrome / Safari 以获得最佳触控与全屏体验

## 📄 许可证

MIT License - 可自由使用和修改
