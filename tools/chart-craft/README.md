# 星图工坊（Chart Craft）作品规格说明

适用范围：`tools/chart-craft/` 现行实现说明与迭代开发契约。在线入口：[直接打开](https://jacen789.github.io/tools/chart-craft/)。

## 产品定位与非目标

- **目标用户与核心价值**：零上传离线 CSV / TSV / JSON 数据体检与暗色矢量制图工作台，省去电子表格繁琐配色、乱码分列与截图糊图，粘贴数据即可产出可出版级 `760×420` 矢量 SVG、2× 高清 PNG 与清洗后 JSON。
- **首屏 3 秒路径**：打开即自动载入默认 `revenue` 营收样例（内置 3 套 `SAMPLE_DATASETS`），右侧立刻渲染暗色图表与列级数据体检摘要，单点即可切换 5 种图型与 3 套主题配色。
- **跨作品接力**：通过 `handoffReceive('chart-craft')` 承接 [全能文本台](../text-forge/README.md) 表格文本与 [全能换算器](../unit-calc/README.md) 房贷按年明细 CSV；一键通过 `handoffSend('mark-deck')` 把 Markdown 数据报告与图表发往 [星笺文档](../mark-deck/README.md)；支持 URL `#share=` 零后端压缩分享及文件拖放/粘贴/`launchQueue`。
- **明确不做（Non-Goals）**：不上传用户业务数据、不做 `localStorage` 数据留存（完全无状态）、不做臃肿 BI 仪表盘拖拽编排。

## 核心任务与算法契约

- **核心流水线与唯一高频动词**：粘贴/拖入/接力载入数据 → 自动嗅探格式、字段类型、空值与极值体检 → 切换图型与维度/指标列 → 导出 SVG / 2× PNG / 清洗 JSON / `#share=` 压缩链接或接力发往文档。
- **数据解析与图型契约**：
  - 使用开源标准库 `PapaParse`（MIT，位于 `shared/vendor/`）处理 RFC 4180 CSV/TSV（含引号换行、字段对齐），兼容 JSON 对象数组自动展平；
  - 5 种暗色矢量图型：`bar`（柱状）、`line`（折线）、`area`（面积）、`donut`（环形占比）、`scatter`（散点）；
  - 3 套精心调校色板：`titanium`（钛金蓝）、`aurora`（极光青）、`ember`（熔岩琥珀）；
  - 输出契约：SVG 固定逻辑坐标系 `760×420`、PNG 以 `2×` 清晰度（`1520×840`）离屏光栅化；URL 分享采用 [共享运行时原语](../../shared/app-kit.js) 的 `compressToUrlToken` / `decompressFromUrlToken`。

## 交互状态机与多端视口预算

- **状态流转**：无复杂多页模态，围绕「当前原始文本 → 解析后数据集与列映射 → 图型/色板配置」单向响应式重绘；解析失败或空表时在图表区呈现可读错误原因与一键载入样片恢复按钮。
- **操控映射**：全屏拖放 `.csv/.tsv/.json`、剪贴板粘贴自动解析、列选择器下拉切换、一键复制/下载/接力。
- **多端视口预算**：无 `mobile-pages` 分页；`360×640` 竖屏为可滚动单列（图表视窗置顶，数据输入与配置随后）；`640×360` 横屏与 `1366×768` 桌面端采用左右分栏，左侧编辑与字段配置、右侧固定预览与导出。
- **横屏与全屏**：顶栏挂载单一 `data-screen-slot`，接入 [共享移动控屏模块](../../shared/mobile.js)。

## 美术与音频规范

- **视觉语言与配色**：复用 [公共界面令牌](../../shared/ui.css) 深钛黑底与 `titanium` / `aurora` / `ember` 3 套图表色系，网格线低噪退隐、坐标轴数值等宽对齐、图例高对比抗混叠；支持 `shared/view-transition.js` 图型切换过渡并遵循 `prefers-reduced-motion`。
- **动效反馈**：克制的图表切换视图过渡与导出成功轻提示 Toast。
- **音频规格**：纯静默工具，无任何音频输出或音频上下文申请。

## 程序架构与数据契约

- **模块边界**：[数据解析与体检引擎](js/engine.js)（CSV/TSV/JSON 解析、列统计与清洗，零 DOM 依赖）→ [SVG/PNG 矢量渲染器](js/render.js) → [入口控制器](js/app.js)（事件、接力管道、URL 分享与导出）。
- **共享依赖**：`shared/app-kit.js`、`shared/fx.css`、`shared/mobile.css`、`shared/mobile.js`、`shared/ui.css`、`shared/view-transition.js` 与 `shared/vendor/`（`PapaParse`，MIT）。
- **持久化与离线**：零 `localStorage` 持久化（刷新即回到干净样例或 `#share=` 链接内容），绝不上传原始文件，不接入游戏战绩备份；[离线清单](sw.js)（`chart-craft-v9`）预缓存全部资源，`manifest.webmanifest` 为 `standalone` + `landscape`。

## 测试矩阵与验收边界

- **自动化单测**：运行 `node --test tools/chart-craft/tests/chart-craft.test.js`，验证 CSV/TSV/JSON 解析、异常空值体检、5 种图型 SVG 几何输出与压缩链接往返。
- **浏览器端到端回归**：运行 `CHECK_WORK=chart-craft npm run test:pages`，验证默认样例渲染、图型切换、单入口控屏及离线重载。
- **需真机复核项**：移动端导出 PNG 触发系统分享/保存相册兼容性、超长数据粘贴后的键盘收起体验。
