# 全能换算器（Unit Calc）作品规格说明

适用范围：`tools/unit-calc/` 现行实现说明与迭代开发契约。在线入口：[直接打开](https://jacen789.github.io/tools/unit-calc/)。

## 产品定位与非目标

- **目标用户与核心价值**：100% 离线 4 合 1 高精度日常计算台——无 `eval` 科学计算器与可点纸带 + 10 大类全单位同屏联动换算（含中国市制/东亚传统单位）+ 房贷/复利/满减 AA 理财测算 + 纯 UTC 日期推算与 6 城世界时钟，比手机原生计算器更透明、可追溯且能直接出图出报告。
- **首屏 3 秒路径**：打开即进入科学计算器面板，直接敲键盘或点按键即实时预览结果（同时支持 `?expr=&angle=` URL 直达还原表达式与角度制）；点击 `#send-to-units` 可把当前算得数值一键送进换算台。
- **跨作品接力**：点击「发往文档」通过 `handoffSend('mark-deck')` 将计算纸带推送给 [星笺文档](../mark-deck/README.md) 整理算草；房贷按年还款明细一键以 CSV 通过 `handoffSend('chart-craft')` 送往 [星图工坊](../chart-craft/README.md) 绘制本息曲线。
- **明确不做（Non-Goals）**：绝不使用 `eval` / `new Function` 执行任意代码、不联网抓取易失效的实时外汇汇率造成离线报错、绝不把工具存储键混入 `#game-backup` 游戏战绩备份。

## 核心任务与算法契约

- **核心流水线与唯一高频动词**：按 `Alt+1..4` 进入对应计算模块 → 实时输入表达式/数值/利率/日期 → 同屏零点击延迟看到全部换算与对比结果 → 复用纸带、复制或接力发往图表/文档。
- **4 大子台算法与精度契约**：
  1. **安全科学计算器**：手写递归下降语法解析器（最大长度 `512` 字符、最大递归深度 `64` 防恶意栈溢出），支持双语义 `%`（独立百分号与加减百分比）、隐式乘法、15 个数学函数（受 `DEG / RAD` 角度制控制）、`ANS` 延续、实时预览与最多 `50` 条可点击复用历史纸带；支持 `?expr=&angle=` 分享与还原；
  2. **10 类全单位同步换算**：涵盖 `length`、`weight`、`area`、`volume`、`temperature`、`speed`、`data`（支持二进制 `1024` 与十进制 `1000` 切换）、`time`、`pressure`、`power`，内建中文实用单位 `市尺`、`市斤`、`市亩`、`坪`；输入经 NFKC 规范化兼容全角数字/符号，并启用严格千分位逗号格式校验防误读；
  3. **实用理财计算**：房贷「等额本息 vs 等额本金」完整分期明细对比（严格处理 `0%` 零利率边界防除零 NaN）、月度定投复利增长、折扣 + 满减 + AA 均摊；
  4. **纯 UTC 日期与世界时钟**：严格采用纯 UTC 午夜毫秒计算两日间隔（彻底避开夏令时偏移 1 小时陷阱），支持月末周年日期钳位（如闰年 2/29 推算）、周一至周五工作日统计及基于原生 `Intl.DateTimeFormat` IANA 时区的 6 城实时时钟。

## 交互状态机与多端视口预算

- **状态流转**：4 个功能页使用原生 `hidden="until-found"` 与 `beforematch` 切换；在 `calc` 子台且焦点未落在其他文本框时支持全局直接键入数字、运算符、`Enter` 求值、`Backspace` 退格；空输入或语法错返回明确错误提示而不破坏上一条 `ANS`。
- **操控映射**：`Alt+1..4` 切模块、`calc` 页直接键盘输入、点击 50 条纸带回填历史表达式、`#send-to-units` 跨页送数。
- **多端视口预算**：`360×640` 竖屏在 `calc`、`units`、`date` 子台接入 [共享移动分页](../../shared/mobile.js) 分离输入键盘与历史/结果列表，保证数字键大触控区不挤压显示区；`640×360` 横屏与 `1366×768` 桌面端保持同屏双栏展示。
- **横屏与全屏**：顶栏挂载单一 `data-screen-slot`，接入 [共享移动控屏模块](../../shared/mobile.js)。

## 美术与音频规范

- **视觉语言与配色**：复用 [公共界面令牌](../../shared/ui.css) 深钛黑高精度仪表风格，全部数字强制等宽（`tabular-nums`）对齐小数点，主结果以黄铜金高亮、对比差值以冰蓝/翡翠绿区分；支持 `shared/view-transition.js` 切页过渡并遵循 `prefers-reduced-motion`。
- **动效反馈**：按键按压瞬态反馈、纸带滑入与复制/接力 Toast 提示。
- **音频规格**：纯静默工具，无任何音频输出。

## 程序架构与数据契约

- **模块边界**：[零 eval 解析与换算/理财/日期引擎](js/engine.js)（递归下降求值器、10 类单位换算表、房贷/复利公式、纯 UTC 日期算法、CSV/Markdown 报告生成，零 DOM 依赖）→ [入口控制器](js/app.js)（4 模块 UI、纸带、`?expr=` 链接分享、接力管道）。
- **共享依赖**：`shared/app-kit.js`、`shared/fx.css`、`shared/game-storage.js`、`shared/mobile.css`、`shared/mobile.js`、`shared/ui.css`、`shared/view-transition.js`。
- **持久化与离线**：存储键 `unit_calc_v1`（角度制、纸带历史、换算类别偏好），**严格与 `#game-backup` 游戏战绩备份隔离**（见仓库测试 `tests/play-session.test.js`）；[离线清单](sw.js)（`unit-calc-v23`）预缓存全部资源，`manifest.webmanifest` 为 `standalone` + `landscape`。

## 测试矩阵与验收边界

- **自动化单测**：运行 `node --test tools/unit-calc/tests/unit-calc.test.js`，覆盖递归下降解析器（512 字/64 深度上限、双 `%`、隐式乘法、DEG/RAD）、10 类单位含市制与 NFKC 全角输入、0% 利率房贷与复利、纯 UTC 闰年/工作日日期算法，另在 `tests/play-session.test.js` 验证 `unit_calc_v1` 与游戏备份严格隔离。
- **浏览器端到端回归**：运行 `CHECK_WORK=unit-calc npm run test:pages`，验证表达式求值、换算联动、单入口控屏、`mobile-pages` 切页及离线重载。
- **需真机复核项**：移动端连续快速点按科学键盘的触控防连点延迟、小屏下房贷按年明细表横向阅读体验。
