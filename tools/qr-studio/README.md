# 星码工坊（QR Studio）作品规格说明

适用范围：`tools/qr-studio/` 现行实现说明与迭代开发契约。在线入口：[直接打开](https://jacen789.github.io/tools/qr-studio/)。

## 产品定位与非目标

- **目标用户与核心价值**：100% 离线纯 JS ISO/IEC 18004 二维码生成、视觉美化、WCAG 2.1 可扫性体检与本地镜头/图片扫码工作台，解决在线生码站暗中加短链追踪、带期限失效以及 Wi-Fi 密码上传服务器的隐私风险。
- **首屏 3 秒路径**：打开即默认预填示范链接并在右侧实时渲染高对比精美星码及可扫性评分，修改文本或切换 5 类模板（网址/Wi-Fi/名片/文本/邮件）即毫秒级更新。
- **跨作品接力**：支持 `?text=` / `?url=` 查询参数与 `handoffReceive('qr-studio')` 无缝承接 [星笺文档](../mark-deck/README.md) 压缩分享链接或 [全能文本台](../text-forge/README.md) 提取结果；扫码识出安全链接（经 `isSafeWebUrl` 校验仅放行 `http:` / `https:`）可直接打开或复制。
- **明确不做（Non-Goals）**：绝不生成重定向追踪短链、**绝不在本地草稿/历史记录/标签/签名中持久化或泄露 Wi-Fi 密码（`wifiPass`）**、绝不将扫码摄像头画面或图片上传云端。

## 核心任务与算法契约

- **核心流水线与唯一高频动词**：选择 5 种结构化模板并填内容 → 定制 4 种码点 × 3 种码眼 × 5 套配色/渐变与中心徽章 → 实时校验 WCAG 2.1 对比度与纠错率 → 导出高清 PNG / 矢量 SVG / 复制分享，或切到解码面板识别图片/镜头二维码。
- **纯 JS ISO/IEC 18004 编码器**：[编码模块](js/qr-encode.js) 零外部依赖完整实现 Version 1–10 字节模式编码、`GF(256)`（生成多项式 `0x11d`）Reed-Solomon 纠错码、BCH 格式与版本信息，并遍历全部 8 种 ISO 掩码按惩罚分择优输出。
- **光学渲染与安全契约**：
  - [渲染模块](js/render.js) 支持 4 种码点、3 种码眼、5 套主题配色与可选渐变，中心徽章采用平台原生 `Intl.Segmenter` 正确切分复杂 Emoji/字素簇；
  - 实时计算前背景 WCAG 2.1 对比度并随中心徽章占比提示可扫性风险；
  - 扫码功能基于浏览器原生 `BarcodeDetector` 支持本地图片导入与实时镜头识别，退出扫码或切页立刻停止相机流；解码链接必须通过 `isSafeWebUrl` 过滤 `javascript:` / `data:` 协议。

## 交互状态机与多端视口预算

- **状态流转**：顶层切换「生成 `#panel-generate`」与「扫码解码 `#panel-decode`」双工作区；离开解码面板或页面隐藏时强制释放摄像头轨道。
- **操控映射**：模板胶囊切换、样式滑块实时重绘、一键复制/下载 SVG & PNG、拖放/选图解码或开启镜头扫码。
- **多端视口预算**：`360×640` 竖屏在 `#panel-generate` 启用 [共享移动分页](../../shared/mobile.js) 拆分为 5 页（`内容 | 样式 | 配色 | 历史 | 导出`），上方常驻二维码预览；`640×360` 横屏与 `1366×768` 桌面端采用左右分栏，参数配置与高清预览同屏呈现。
- **横屏与全屏**：顶栏挂载单一 `data-screen-slot`，接入 [共享移动控屏模块](../../shared/mobile.js)。

## 美术与音频规范

- **视觉语言与配色**：复用 [公共界面令牌](../../shared/ui.css) 深钛黑工作台与 5 套高反差成品码色板，可扫性健康度按对比度以翡翠绿/琥珀/绯红明示；支持 `shared/view-transition.js` 面板切换过渡并遵循 `prefers-reduced-motion`。
- **动效反馈**：克制的视图切换与导出成功 Toast 提示。
- **音频规格**：纯静默工具，无任何音频输出。

## 程序架构与数据契约

- **模块边界**：[ISO 二维码编码引擎](js/qr-encode.js)（GF(256) RS、8 掩码择优，零 DOM 依赖）→ [光学 SVG/Canvas 渲染器](js/render.js) → [入口控制器](js/app.js)（模板表单、Wi-Fi 密码脱敏边界、`BarcodeDetector` 解码、接力与历史）。
- **共享依赖**：`shared/app-kit.js`、`shared/fx.css`、`shared/game-storage.js`、`shared/mobile.css`、`shared/mobile.js`、`shared/ui.css`、`shared/view-transition.js`。
- **持久化与离线（隐私硬不变量）**：存储键 `qr_studio_v1`（供门户展示累计生码数与脱敏历史），**写入前强制剥离 `wifiPass` 字段**，预览摘要对密码掩码显示，历史标签、去重签名与负载均不含明文密码；不纳入 `#game-backup` 游戏战绩导入导出；[离线清单](sw.js)（`qr-studio-v22`）预缓存全部资源，`manifest.webmanifest` 为 `standalone` + `landscape`。

## 测试矩阵与验收边界

- **自动化单测**：运行 `node --test tools/qr-studio/tests/qr-studio.test.js`，验证 V1–V10 矩阵结构与掩码评分、5 类模板编码、WCAG 对比度计算、`isSafeWebUrl` 安全协议拦截以及 `wifiPass` 零持久化隐私不变量。
- **浏览器端到端回归**：运行 `CHECK_WORK=qr-studio npm run test:pages`，验证默认生码、Wi-Fi 脱敏、单入口控屏、`mobile-pages` 切页及离线重载。
- **需真机复核项**：手机原生微信/相机扫描各样式配色（含渐变与中心徽章）的识别速度、不支持 `BarcodeDetector` 的浏览器（如部分桌面端/Firefox）下的降级提示体验。
