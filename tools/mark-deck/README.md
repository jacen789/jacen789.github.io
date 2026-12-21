# 星笺文档（Mark Deck）作品规格说明

适用范围：`tools/mark-deck/` 现行实现说明与迭代开发契约。在线入口：[直接打开](https://jacen789.github.io/tools/mark-deck/)。

## 产品定位与非目标

- **目标用户与核心价值**：零上传离线 Markdown 笔记本与 `---` 幻灯片一键放映台，一份纯文本既可双栏写作预览，也可直接按 `---` 分页进入全屏路演，兼顾导出 `.md`、独立暗色 `.html`、原生打印 PDF 与压缩 `#share=` 链接分享。
- **首屏 3 秒路径**：首次进入自带 3 篇精心编排的示范文档（`产品方案与演示`、`高效会议纪要`、`技术设计 RFC`），默认打开 `split` 双栏编辑预览，点击「幻灯片」即可体验分页路演。
- **跨作品接力**：通过 `handoffReceive('mark-deck')` 承接 [星图工坊](../chart-craft/README.md)、[星钟专注](../focus-pulse/README.md)、[全能文本台](../text-forge/README.md) 与 [全能换算器](../unit-calc/README.md) 推送来的 Markdown 报告；一键通过 `handoffSend('qr-studio')` 将压缩后的 `#share=` 分享链接发往 [星码工坊](../qr-studio/README.md) 生成扫码卡片。
- **明确不做（Non-Goals）**：不做云端账号同步、不做执行任意未经净化 HTML/JS 的危险预览（强制严格 XSS 净化）、不在幻灯片区域另起第二个独立全屏按钮。

## 核心任务与算法契约

- **核心流水线与唯一高频动词**：撰写/导入/接力载入 Markdown → 实时安全渲染预览或按 `---` 切片进入幻灯片 → 翻页演示 / 导出 `.md` / 单文件 `.html` / `@media print` / `#share=` 链接。
- **解析与 XSS 安全净化契约**：
  - 使用 `marked`（MIT，位于 `shared/vendor/`）解析 GFM 语法与 `---` 幻灯片分页；
  - 渲染结果强制经三层安全防线净化：浏览器优先原生 Sanitizer `setHTML()` → 次选 `DOMPurify`（Apache-2.0 / MPL-2.0，位于 `shared/vendor/`）→ Node 无头环境内置正则回退，彻底阻断 `<script>`、`onerror`、`javascript:` 等 XSS 注入载荷；
  - 分享链接经 `compressToUrlToken` / `decompressFromUrlToken` 压缩写入 URL Hash，零服务端存储。

## 交互状态机与多端视口预算

- **状态流转**：3 个互斥工作视图标签：`split`（双栏编辑+预览）| `write`（专注写作）| `deck`（幻灯片放映）；切入 `deck` 时自动委托控屏目标，切回 `split`/`write` 时立刻还原。
- **操控映射**：`deck` 模式下支持 `ArrowLeft/Right/Up/Down`、`PageUp/PageDown`、`Space` 翻页及 `Esc` 退出全屏；支持全局文件拖放（`.md/.txt`）、剪贴板粘贴与 PWA `launchQueue`。
- **多端视口预算**：无 `mobile-pages` 分页；`360×640` 竖屏下 `split` 自动堆叠为上下编辑与预览，推荐切 `write` 或 `deck` 单栏；`640×360` 横屏与 `1366×768` 桌面端为左文档侧栏 + 主双栏/幻灯片区。
- **横屏与全屏（特化单入口委托）**：顶栏配置唯一 `data-screen-slot`；切入 `deck` 模式时，[入口控制器](js/app.js) 调用 `window.screenMode?.setTarget({ element: deckPane, enterLabel: '全屏放映', exitLabel: '退出放映' })` 复用同一顶栏按键对幻灯片舞台做局部全屏，离开 `deck` 传 `null` 恢复全页模式，全界面绝不出现重复全屏按钮（无独立 `#btn-fullscreen`）。

## 美术与音频规范

- **视觉语言与配色**：复用 [公共界面令牌](../../shared/ui.css) 深钛黑暗色阅读纸面、黄铜金标题与引用强调、冰蓝链接与代码高亮；`@media print` 专门切换为高对比浅色打印样式并隐藏工具栏；支持 `shared/view-transition.js` 视图过渡并遵循 `prefers-reduced-motion`。
- **动效反馈**：克制的幻灯片切换过渡与导出 Toast 提示。
- **音频规格**：纯静默工具，无任何音频输出。

## 程序架构与数据契约

- **模块边界**：[Markdown 解析与安全净化引擎](js/engine.js)（文档模型、幻灯片切片、HTML 净化与独立导出构建，零 DOM 依赖）→ [入口控制器](js/app.js)（编辑器、三视图切换、控屏目标委托、接力管道与导出）。
- **共享依赖**：`shared/app-kit.js`、`shared/fx.css`、`shared/game-storage.js`、`shared/mobile.css`、`shared/mobile.js`、`shared/ui.css`、`shared/view-transition.js` 与 `shared/vendor/`（`marked` MIT、`DOMPurify` Apache-2.0/MPL-2.0）。
- **持久化与离线**：存储键 `mark_deck_v1`（本地文档草稿与当前文档 ID），不上传服务器、不接入游戏战绩备份；[离线清单](sw.js)（`mark-deck-v10`）预缓存全部资源，`manifest.webmanifest` 为 `standalone` + `landscape`。

## 测试矩阵与验收边界

- **自动化单测**：运行 `node --test tools/mark-deck/tests/mark-deck.test.js`，覆盖 Markdown 解析、`---` 分页切片、XSS 攻击向量清洗、独立 HTML 导出与 `#share=` 往返还原。
- **浏览器端到端回归**：运行 `CHECK_WORK=mark-deck npm run test:pages`，验证 XSS 注入零执行、切 `deck` 后顶栏单入口自动变为「全屏放映 / 退出放映」、无重复全屏按钮及离线重载。
- **需真机复核项**：手机横屏全屏放映时滑动翻页手感、iOS Safari 原生打印预览分页效果。
