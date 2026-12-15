---
description: "jacen789.github.io 仓库定位、GitHub Pages 零构建直出约束与开发提交流程"
---

# AGENTS.md · 仓库开发前提与 AI 协作规范

## 1. 仓库定位与收录方向

本仓库直接通过 GitHub Pages（`main` 分支根目录）发布，是一个**纯静态、零构建（Zero-Build）的 Web 应用与网页小游戏集合**，每个独立项目放在单独子目录中，打开浏览器即可使用。

后续新增或演进项目应聚焦以下三类纯前端方向：
- **离线隐私工具型 PWA**：本地音视频/图片处理、二维码生成与识别、开发格式转换工具、本地相机/录音、番茄钟或白板工具等（数据本地处理、不上传服务器）。
- **浏览器即玩小游戏**：Canvas 2D / WebGL 动作、解谜、棋牌、肉鸽类单机游戏，或基于 WebRTC 的轻量多人联机游戏。
- **交互式演示与创意应用**：算法/物理可视化、数据图表小工具、WebAudio 节拍器/合成器、可交互教学演示页。

## 2. GitHub Pages 直接运行的强制前提

开发新项目或改动现有项目时，**必须同时满足以下 6 项硬性条件**：

1. **纯客户端运行，无服务端依赖**
   - 禁止依赖 Node.js、Python、Go 等后端常驻服务或服务端数据库。
   - 持久化使用 `localStorage` / `IndexedDB` 或导入导出同步码；联机使用 WebRTC（如 PeerJS）或支持 CORS 的公开 API；计算与媒体处理在浏览器端完成（Canvas / WebGL / WebAudio / Web Workers / WASM）。
2. **零构建直接可运行**
   - 默认使用原生 **HTML5 + CSS3 + ES6+ Modules**（`<script type="module">`），文件放入仓库即可被浏览器直接执行。
   - 除非用户明确要求，不要引入需要 Vite / Webpack / TypeScript 编译构建的工程；第三方库优先零依赖，或使用可直接加载的本地 `vendor/` 单文件 / 稳定 ESM CDN。
3. **独立子目录 + 严格相对路径 + 大小写敏感**
   - 每个作品独占一个子目录（工具类放根目录 `<app-name>/`，游戏类放 `games/<game-name>/`），入口固定为 `index.html`。
   - 所有 CSS、JS、图标、Manifest 与 Service Worker 必须使用 `./` 或 `../` 相对路径，**严禁写死 `/xxx` 根绝对路径**。
   - GitHub Pages 运行在区分大小写的 Linux 环境，引用路径与文件名必须大小写完全一致。
   - **严禁删除根目录 `.nojekyll`**（确保纯静态直出、避免 Jekyll 忽略资源）。
4. **纯前端路由**
   - 多视图或房间邀请链接必须使用 Hash（`#room=...`）或查询参数（`?mode=...`），禁止依赖服务端 URL 重写的 History 路径路由。
5. **HTTPS 安全上下文与缓存控制**
   - 所有外链与连接必须为 `https://` 或 `wss://`，避免混合内容被拦截；可充分利用 HTTPS 下的 PWA 安装、`getUserMedia`、全屏、Wake Lock 等原生能力。
   - 修改静态资源或 Service Worker 时同步更新版本参数（如 `?v=...`）或缓存键名，防止客户端命中旧缓存。
6. **公开仓库安全红线与轻量化**
   - 仓库内容对所有访客公开，**严禁在代码或配置中写入任何私有 API Key、Token 或敏感凭证**。
   - 保持体量克制，优先使用 SVG、Canvas 绘制、WebAudio 合成或压缩后的轻量资源，避免大体积媒体文件。

## 3. 门户接入、测试与发布流程

- **门户与文档同步**：新增或重构独立应用/小游戏后，同步更新首页 [`index.html`](index.html)（延续深钛黑 + 黄铜金 + 冰蓝的 Orbital Titanium 视觉风格，避免紫色系）以及 [`README.md`](README.md)（游戏类同步更新 [`games/README.md`](games/README.md)）。
- **原生打包解耦**：若需为子项目生成 Android / iOS 等原生安装包，打包外壳与构建脚本必须放在独立的 `apps/<app-name>-mobile/` 目录及 `.github/workflows/` 中，保持游戏/应用源码目录纯静态零构建直出不变，且不把生成的 `android/`、`ios/`、`www/`、`node_modules/` 等构建产物提交入库。
- **测试要求**：涉及 `index.html`、`README.md` 或 `games/star-core-arena/` 的改动，提交前必须执行 `npm test` 并确保全部通过（`games/star-core-arena/tests/redesign.test.js` 会校验页面与文档的规范用词和禁止色值，包括避免出现 `数字+节` 格式）。
- **自动发布**：验证通过后，按仓库约定提交有意义的 commit 并推送到 `origin main`（除非用户明确要求暂不推送）。
