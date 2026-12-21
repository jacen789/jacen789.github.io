# 星笺文档（Mark Deck）作品规格说明

适用范围：`tools/mark-deck/` 产品意图、交互契约与开发边界。在线入口：[直接打开](https://jacen789.github.io/tools/mark-deck/)。

## 产品定位与非目标

- **目标用户与核心价值**：零上传离线 Markdown 笔记本与 `---` 幻灯片一键放映台，一份纯文本既可双栏写作预览，也可直接按分隔线切片进入全屏路演，并支持导出 `.md`、独立暗色 `.html`、原生打印与压缩 `#share=` 链接分享。
- **首屏即用路径**：首次打开自带多篇实用示范文档，默认进入双栏编辑预览，一键即可切至专注写作或幻灯片路演。
- **跨作品接力**：通过 `handoffReceive('mark-deck')` 承接 [星图工坊](../chart-craft/README.md)、[星钟专注](../focus-pulse/README.md)、[全能文本台](../text-forge/README.md) 与 [全能换算器](../unit-calc/README.md) 推送来的 Markdown 内容；支持通过 `handoffSend('qr-studio')` 将压缩分享链接发往 [星码工坊](../qr-studio/README.md) 生成扫码卡。
- **明确不做（Non-Goals）**：不做云端账号同步、绝不渲染未经净化的危险 HTML/脚本载荷、不在幻灯片区域另起第二个全屏按钮。

## 核心任务与能力边界

- **核心流水线与高频动词**：撰写、导入或接力载入 Markdown → 实时安全渲染预览或按 `---` 切片放映 → 导出 `.md`、独立 `.html`、打印或生成压缩分享链接。
- **解析、XSS 防护与分享不变量**：
  - 借助 `marked` 解析 GFM 与 `---` 幻灯片分页，输出强制经三层安全防线净化：原生 Sanitizer `setHTML()` → `DOMPurify` → 加固多轮正则回退（严格清除 `<script>`、`<iframe>`、`<svg>`、`<object>`、`<embed>`、`<style>`、`on*` 事件、`srcdoc`、`javascript:`/`vbscript:` 与 `data:text/html`）；
  - `#share=` 链接压缩与导入均受大小上限保护，导入后同步去重并清理地址栏 Hash，避免刷新页面重复创建副本；
  - 删除文档采用非阻塞二次确认（超时自动取消），防止单点误删草稿。

## 交互状态机与多端布局原则

- **状态流转与输入回收**：互斥管理双栏（`split`）、专注写作（`write`）与幻灯片放映（`deck`）三视图；切入 `deck` 时自动委托控屏目标，离开时立即还原全页控屏。
- **多模态操控**：幻灯片模式支持方向键（左右与上下）、`PageUp/PageDown`、`Space` 翻页及 `Esc` 退出（严格带输入法与可编辑焦点保护）；三视图标签具完整 `aria-controls` 关联，文件导入按钮键盘可达，编辑器保留清晰 `:focus-visible` 焦点环；支持全局拖放、粘贴与 PWA `launchQueue`。
- **多端视口与屏幕方向**：手机竖屏保留文档标题可编辑，并将工作区垂直堆叠、无横向溢出；横屏与桌面保持文档侧栏加双栏/放映舞台。
- **横屏与全屏（单入口委托）**：顶栏配置唯一 `data-screen-slot`；进入 `deck` 视图时通过 `window.screenMode?.setTarget(...)` 复用同一顶栏入口对幻灯片舞台实施局部全屏，离开时传入 `null` 复位，全界面绝不出现重复全屏键。

## 美术与音频设计方向

- **视觉气质与语义分层**：深钛黑暗色纸面配黄铜金标题引用与冰蓝代码链接，`@media print` 自动切至高对比浅色打印排版并隐藏操作栏；支持共享视图过渡并遵循 `prefers-reduced-motion`。
- **动效反馈与减动效降级**：柔和的幻灯片切换与操作 Toast 提示，无喧宾夺主的冗余装饰。
- **音频语义与静音边界**：纯静默写作与演示工具，无任何音频输出。

## 程序架构与数据契约

- **模块职责边界**：[Markdown 解析与安全净化引擎](js/engine.js)（文档模型、幻灯片切片、三层 XSS 净化回退、独立导出构建与分享上限常量，零 DOM 耦合）→ [入口控制器](js/app.js)（编辑器、三视图切换、控屏委托、二次确认删除、接力与导出）。
- **共享能力与外部依赖**：复用 `shared/app-kit.js`、`shared/fx.css`、`shared/game-storage.js`、`shared/mobile.css`、`shared/mobile.js`、`shared/ui.css`、`shared/view-transition.js` 与 `shared/vendor/` 下的 `marked`（MIT）、`DOMPurify`（Apache-2.0 / MPL-2.0）。
- **持久化、隐私与离线交付**：版本化存储键 `mark_deck_v1` 仅本地保存文档草稿与当前文档索引，绝不上传服务端，不接入游戏战绩备份；[离线清单](sw.js) 预缓存启动依赖，`manifest.webmanifest` 为 `standalone` + `landscape`。

## 验证方法与验收边界

- **自动化单测**：运行 `node --test tools/mark-deck/tests/mark-deck.test.js`，覆盖 Markdown 解析、`---` 分页切片、加固版 XSS 回退清洗（含 `<svg>`/`<object>`/`<embed>`/`<style>`/`srcdoc`/`data:text/html`）、独立导出与 `#share=` 往返。
- **浏览器回归**：运行 `CHECK_WORK=mark-deck npm run test:pages`，验证 XSS 载荷零执行、切 `deck` 后顶栏单入口切换为全屏放映/退出放映、无重复全屏键及离线重载。
- **人工与真机复核项**：手机横屏全屏放映滑动手感与 iOS Safari 原生打印分页预览表现。
