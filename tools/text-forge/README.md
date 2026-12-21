# 全能文本台（Text Forge）作品规格说明

适用范围：`tools/text-forge/` 产品意图、交互契约与开发边界。在线入口：[直接打开](https://jacen789.github.io/tools/text-forge/)。

## 产品定位与非目标

- **目标用户与核心价值**：完全离线的四合一文本工程台（行/词级文本对比 Diff + 中英排版清洗与实体提取 + JSON/CSV 双向转换校验 + 编解码/时间戳/SHA-256 哈希），彻底替代将合同、日志、密钥或配置粘贴到陌生在线网站带来的泄密风险。
- **首屏即用路径**：打开即载入直观示例，支持 `Alt+1..4` 或 `#tab=` 双向定位任一子台；支持护眼纸面浅色与工程深色主题一键切换并持久化偏好。
- **跨作品接力**：作为内容上游枢纽，通过 `handoffSend` 可把 CSV/JSON 发往 [星图工坊](../chart-craft/README.md) 绘图、把文档发往 [星笺文档](../mark-deck/README.md) 排版演示、把按 UTF-8 字节安全截断后的文本/链接发往 [星码工坊](../qr-studio/README.md) 生码；支持全局文件拖放、剪贴板粘贴与 PWA `launchQueue`。
- **明确不做（Non-Goals）**：绝不上传任何用户输入文本、绝不在本地存储中持久化用户粘贴的原文或敏感内容（仅存界面偏好）、不引入服务端解析。

## 核心任务与能力边界

- **核心流水线与高频动词**：切换目标子台并粘贴/拖入文本 → 一键执行对比、清洗、格式化、转换或编解码 → 即时预览结果并复制、下载或接力推送下游工具。
- **四大子台契约与容错边界**：
  1. **文本对比（Diff）**：基于 `jsdiff` 提供 Myers 行级与词级比对、分栏/统一双视图、差异块跳转与 GNU Unified Diff 导出；
  2. **文本清洗与提取（Clean）**：提供实时字词行统计、常用中英排版清洗（含中英混排空格、去重、全半角、排序等）、常见实体提取（URL、邮箱、手机号）、正则查找替换与多步撤回栈；
  3. **JSON & CSV 转换**：JSON 格式化/压缩/递归键名排序与精确行列号报错定位（保留前导空行偏移）；基于 `PapaParse`（RFC 4180）的 CSV 转换支持表头去重、大整数防丢精度、可选 Excel UTF-8 BOM 与限量安全预览；
  4. **编解码 / 时间戳 / 哈希**：UTF-8 安全 Base64（拒绝非法中间填充符）、URL 与 HTML 实体编解码；多精度时间戳解析（严格校验非法时分秒与日期溢出，使用 `BigInt` 保持 19 位纳秒精度无损）；优先 Web Crypto `crypto.subtle` 并在非安全上下文回退纯 JS FIPS 180-4 SHA-256；发送至二维码时严格按 UTF-8 字节上限截断防止中文超容。

## 交互状态机与多端布局原则

- **状态流转与输入回收**：四子台采用原生 `hidden="until-found"` 与 `beforematch`，支持浏览器页内查找自动展开命中面板，并与 `#tab=` URL Hash 双向同步；实时时钟在页面隐藏或离开子台时自动暂停，并于 `pagehide` 清理定时器。
- **多模态操控**：`Alt+1..4` 快捷切台（含输入法组合态保护）、全局文件拖放与粘贴导入；标签页配齐 `aria-controls` 无障碍关联，哈希比对状态通过 `aria-live="polite"` 播报。
- **多端视口与屏幕方向**：手机竖屏借 [共享移动分页](../../shared/mobile.js) 将左右双窗拆分为可切换子页，避免输入与结果区挤成细条；横屏与桌面保持左右双栏实时对照。
- **横屏与全屏单入口**：顶栏挂载单一 `data-screen-slot`，接入 [共享移动控屏模块](../../shared/mobile.js)。

## 美术与音频设计方向

- **视觉气质与语义分层**：深钛黑工程界面配可切换的护眼纸面主题，Diff 新增/删除语义色与语法错误警示保持清晰对比度；支持共享视图过渡并在 `prefers-reduced-motion` 下平滑降级。
- **动效反馈与减动效降级**：克制的切台过渡、错误位置高亮与操作 Toast 反馈，避免多余装饰打断信息阅读。
- **音频语义与静音边界**：纯静默文本工程工具，无任何音频输出。

## 程序架构与数据契约

- **模块职责边界**：[纯逻辑文本引擎](js/engine.js)（Diff 封装、文本清洗与提取、JSON 排序与精确报错定位、CSV 转换、严格 Base64、无损时间戳解析、UTF-8 字节截断与纯 JS SHA-256，零 DOM 耦合）→ [入口控制器](js/app.js)（四子台视图、`until-found`/`beforematch`、撤回栈、接力与导出）。
- **共享能力与外部依赖**：复用 `shared/app-kit.js`、`shared/fx.css`、`shared/game-storage.js`、`shared/mobile.css`、`shared/mobile.js`、`shared/ui.css`、`shared/view-transition.js` 与 `shared/vendor/` 下的 `jsdiff`（BSD-3）、`PapaParse`（MIT）。
- **持久化、隐私与离线交付**：存储键 `text_forge_v1` **仅保存界面偏好**（含纸面模式等），绝不留存用户文本或密钥，不接入游戏战绩备份；[离线清单](sw.js) 预缓存启动依赖与开源库，`manifest.webmanifest` 为 `standalone` + `landscape`。

## 验证方法与验收边界

- **自动化单测**：运行 `node --test tools/text-forge/tests/text-forge.test.js`，覆盖 Diff、清洗与实体提取、JSON 前导空行报错与递归排序、CSV 大整数保真与 BOM、严格 Base64 填充校验、时间戳防溢出与 19 位纳秒精度、UTF-8 字节截断及纯 JS SHA-256 标准向量。
- **浏览器回归**：运行 `CHECK_WORK=text-forge npm run test:pages`，验证四子台切换、Diff/JSON 实操、单入口控屏、`mobile-pages` 切页及离线重载。
- **人工与真机复核项**：手机端粘贴超长日志时的滚动与软键盘遮挡表现、页内查找触发 `beforematch` 自动展开的真机兼容性。
