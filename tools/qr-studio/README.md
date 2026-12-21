# 星码工坊（QR Studio）作品规格说明

适用范围：`tools/qr-studio/` 产品意图、交互契约与开发边界。在线入口：[直接打开](https://jacen789.github.io/tools/qr-studio/)。

## 产品定位与非目标

- **目标用户与核心价值**：完全离线纯 JS ISO/IEC 18004 二维码生成、视觉美化、WCAG 2.1 可扫性体检与本地镜头/图片扫码工作台，杜绝在线生码站暗加追踪短链、过期失效及上传 Wi-Fi 密码的隐私风险。
- **首屏即用路径**：打开即预填示范链接并在预览区实时生成高对比度星码与可扫性评估，编辑内容或切换网址、Wi-Fi、名片、文本、邮件模板即时更新。
- **跨作品接力**：支持 `?text=` / `?url=` 参数与 `handoffReceive('qr-studio')` 承接 [星笺文档](../mark-deck/README.md) 与 [全能文本台](../text-forge/README.md) 传入内容；解码所得链接经 `isSafeWebUrl` 校验（仅放行 `http:`/`https:`）方可打开。
- **明确不做（Non-Goals）**：绝不生成追踪重定向短链、**绝不在本地存储、历史记录、去重签名或系统分享摘要中持久化或泄露明文 Wi-Fi 密码（`wifiPass`）**、绝不上传扫码图片或摄像头画面。

## 核心任务与能力边界

- **核心流水线与高频动词**：选择结构化模板并填内容 → 定制码点/码眼/配色与中心徽章 → 核对 WCAG 2.1 对比度与可扫性提示 → 导出高清 PNG / 矢量 SVG、全屏展示或分享摘要，或切往扫码面板识别图片/镜头二维码。
- **编码、解码与隐私不变量**：
  - [纯 JS 编码引擎](js/qr-encode.js) 零外部依赖实现 ISO/IEC 18004 字节模式编码、`GF(256)` Reed-Solomon 纠错、BCH 格式/版本信息与全 8 掩码最优择一；
  - [光学渲染器](js/render.js) 支持多风格码点/码眼/主题渐变，中心徽章通过 `Intl.Segmenter` 正确切分复杂 Emoji 字素簇，并实时给出对比度与可扫性评级；
  - 导出文件名保持模板语义与正确扩展名；系统分享调用脱敏摘要函数 `buildShareSummary`，绝不把含明文密码的 Wi-Fi 负载外发给第三方分享目标；
  - 本地图片解码完毕后在 `finally` 中立即释放对象 URL；扫码镜头基于原生 `BarcodeDetector`，退出扫码、切后台或 `pagehide` 强制停止相机流；清空历史采用非阻塞二次确认防误删。

## 交互状态机与多端布局原则

- **状态流转与输入回收**：顶层互斥切换「生成」与「解码」双工作区，大屏亮码展示使用原生 `<dialog closedby="any">` 搭配共享回退；全局文件拖放与粘贴由 `bindGlobalDropAndPaste` 单一通道处理，避免重复解码。
- **多模态操控**：支持模板切换、样式滑块实时预览（附 `aria-valuetext`）、标签 `aria-controls` 无障碍关联、状态与解码结果通过 `aria-live="polite"` 播报。
- **多端视口与屏幕方向**：手机竖屏在生成区启用 [共享移动分页](../../shared/mobile.js) 切分参数页签并常驻顶部星码预览；横屏与桌面左右分栏同屏调节。
- **横屏与全屏单入口**：顶栏挂载单一 `data-screen-slot`，接入 [共享移动控屏模块](../../shared/mobile.js)。

## 美术与音频设计方向

- **视觉气质与语义分层**：深钛黑工作台衬托高反差成品星码与明确的可扫性健康徽章（绿安全 / 琥珀留意 / 红警示）；支持共享视图过渡并遵循 `prefers-reduced-motion`。
- **动效反馈与减动效降级**：克制的面板切页过渡与导出/复制 Toast 提示。
- **音频语义与静音边界**：纯静默二维码工具，无任何音频输出。

## 程序架构与数据契约

- **模块职责边界**：[ISO 二维码编码引擎](js/qr-encode.js)（零 DOM 耦合）→ [SVG/Canvas 光学渲染器](js/render.js) → [入口控制器](js/app.js)（模板表单、Wi-Fi 脱敏摘要与存储净化、`BarcodeDetector` 解码、单通道拖放粘贴与历史管理）。
- **共享能力**：复用 `shared/app-kit.js`、`shared/fx.css`、`shared/game-storage.js`、`shared/mobile.css`、`shared/mobile.js`、`shared/ui.css`、`shared/view-transition.js`。
- **持久化、隐私与离线交付**：版本化存储键 `qr_studio_v1` 仅保存脱敏后的生码历史与累计计数（**写入前强制剥离 `wifiPass`**，分享与展示同样脱敏），不纳入游戏战绩备份；[离线清单](sw.js) 预缓存启动依赖，`manifest.webmanifest` 为 `standalone` + `landscape`。

## 验证方法与验收边界

- **自动化单测**：运行 `node --test tools/qr-studio/tests/qr-studio.test.js`，校验矩阵与掩码评分、多模板编码、WCAG 对比度、`isSafeWebUrl` 安全拦截、Wi-Fi 密码零持久化与分享脱敏、导出文件名及无障碍结构。
- **浏览器回归**：运行 `CHECK_WORK=qr-studio npm run test:pages`，验证默认生码、Wi-Fi 脱敏、单入口控屏、`mobile-pages` 切页及离线重载。
- **人工与真机复核项**：微信与手机原生相机扫描渐变/徽章星码的实测识别速度、无 `BarcodeDetector` 浏览器上的降级提示体验。
