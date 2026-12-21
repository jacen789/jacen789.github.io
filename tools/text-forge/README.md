# 全能文本台（Text Forge）作品规格说明

适用范围：`tools/text-forge/` 现行实现说明与迭代开发契约。在线入口：[直接打开](https://jacen789.github.io/tools/text-forge/)。

## 产品定位与非目标

- **目标用户与核心价值**：100% 离线 4 合 1 文本工程瑞士军刀（行/词级文本对比 Diff + 中英排版清洗与实体提取 + JSON/CSV 双向转换校验 + 编解码/时间戳/SHA-256 哈希），彻底替代把合同、密钥、日志或配置文件粘贴到陌生在线格式化站的泄密风险。
- **首屏 3 秒路径**：打开即载入直观示例对比/文本，支持 `Alt+1..4` 或 `#tab=` 直达任一子台；右上角提供纸面阅读模式（护眼浅色）与深色工程模式一键切换。
- **跨作品接力**：作为内容上游枢纽，通过 `handoffSend` 支持把 CSV/JSON 发往 [星图工坊](../chart-craft/README.md) 绘图、把清洗后文档发往 [星笺文档](../mark-deck/README.md) 排版演示、把提取出的链接或编码文本发往 [星码工坊](../qr-studio/README.md) 生码；支持全局文件拖放、剪贴板粘贴与 PWA `launchQueue`。
- **明确不做（Non-Goals）**：绝不上传任何用户输入文本、绝不在 `localStorage` 中持久化用户粘贴的原文或敏感内容（仅存界面偏好）、不引入服务端解析。

## 核心任务与算法契约

- **核心流水线与唯一高频动词**：按 `Alt+1..4` 选定子台并粘贴/拖入文本 → 一键执行对比/清洗/格式化/编解码 → 即时预览结果并复制、下载或接力推送下游工具。
- **4 大子台算法与标准契约**：
  1. **文本对比（Diff）**：基于 `jsdiff`（BSD-3，位于 `shared/vendor/`）提供 Myers 行级与词级比对，支持分栏（Split）与统一（Unified）视图、差异块（Hunk）逐个跳转与标准 GNU Unified Diff 导出；
  2. **文本清洗与提取（Clean）**：实时中英文字符/词数/行数统计、11 项一键清洗（含盘古中英混排空格、去重行、全角转半角、排序等）、3 类实体提取（URL、邮箱、中国大陆手机号）、正则查找替换与 **30 步** 撤回栈；
  3. **JSON & CSV 转换**：JSON 格式化/压缩、递归键名排序 `sortJsonKeys`、精确行列号报错定位；RFC 4180 CSV 解析基于 `PapaParse`（MIT，位于 `shared/vendor/`），支持表头重名自动去重、超 `Number.MAX_SAFE_INTEGER` 长整型原样保留防丢精度、可选导出 UTF-8 BOM（兼容 Excel）以及最多 500 行安全预览表格；
  4. **编解码 / 时间戳 / 哈希**：UTF-8 安全 Base64、URL、HTML 实体编解码；实时双向 Unix 时间戳转换（`s / ms / μs / ns / ISO 8601`）；优先调用原生 Web Crypto `crypto.subtle.digest`，在非安全上下文或离线无 `subtle` 时无缝回退纯 JS FIPS 180-4 SHA-256 实现。

## 交互状态机与多端视口预算

- **状态流转**：4 个子台面板采用现代原生 `hidden="until-found"` 并监听 `beforematch` 事件，实现浏览器 `Ctrl+F` 页内查找自动展开命中标签；通过 `#tab=` URL Hash 双向同步当前子台。
- **操控映射**：`Alt+1..4` 切换 4 个子台、全局文件拖放/粘贴载入对应文本框、点击一键清洗/复制/下载/接力。
- **多端视口预算**：`360×640` 竖屏在 4 个子台全面接入 [共享移动分页](../../shared/mobile.js) 将左右双框拆分为上下可切子页，避免输入与结果框在窄屏挤成细条；`640×360` 横屏与 `1366×768` 桌面端保持经典左右双窗实时对照。
- **横屏与全屏**：顶栏挂载单一 `data-screen-slot`，接入 [共享移动控屏模块](../../shared/mobile.js)。

## 美术与音频规范

- **视觉语言与配色**：复用 [公共界面令牌](../../shared/ui.css) 深钛黑工程主题，并内置纸面高可读浅色切换；Diff 新增绿/删除红与 JSON 语法错误红均保持清晰对比度；支持 `shared/view-transition.js` 切台过渡并遵循 `prefers-reduced-motion`。
- **动效反馈**：克制的子台过渡、错误行高亮定位与复制/接力 Toast 反馈。
- **音频规格**：纯静默工具，无任何音频输出。

## 程序架构与数据契约

- **模块边界**：[纯逻辑文本算法引擎](js/engine.js)（Myers Diff 封装、11 项清洗、实体提取、递归 `sortJsonKeys`、CSV 表头去重/大整数保护/BOM、UTF-8 编解码、时间戳解析与纯 JS FIPS 180-4 SHA-256，零 DOM 依赖）→ [入口控制器](js/app.js)（4 子台状态、`until-found`/`beforematch`、30 步撤回、接力与导出）。
- **共享依赖**：`shared/app-kit.js`、`shared/fx.css`、`shared/game-storage.js`、`shared/mobile.css`、`shared/mobile.js`、`shared/ui.css`、`shared/view-transition.js` 与 `shared/vendor/`（`jsdiff` BSD-3、`PapaParse` MIT）。
- **持久化与离线**：存储键 `text_forge_v1` **仅保存界面偏好**（当前主题纸面/暗色、缩进等），严禁持久化用户原文或敏感粘贴数据，不接入游戏战绩备份；[离线清单](sw.js)（`text-forge-v23`）预缓存全部资源，`manifest.webmanifest` 为 `standalone` + `landscape`。

## 测试矩阵与验收边界

- **自动化单测**：运行 `node --test tools/text-forge/tests/text-forge.test.js`，覆盖 Myers 行/词 Diff、11 项清洗与盘古空格、URL/邮箱/手机号提取、递归 JSON 排序、CSV 长整数保真与 BOM、UTF-8 Base64、时间戳精度及纯 JS SHA-256 标准向量。
- **浏览器端到端回归**：运行 `CHECK_WORK=text-forge npm run test:pages`，验证 4 子台切换、Diff/JSON 实操、单入口控屏、`mobile-pages` 切页及离线重载。
- **需真机复核项**：手机端粘贴数万字日志时的滚动与软键盘遮挡表现、`Ctrl+F` / 浏览器查找触发 `beforematch` 自动切台的兼容性。
