# 实用工具开发指南

功能说明见[作品目录](../README.md#实用工具)。每个工具由自身的 `index.html` 加载 `js/app.js`，界面事件从这里追踪。处理算法和文件格式可从下表直接进入。

| 任务 | 规格文档 | 核心模块 |
| --- | --- | --- |
| 相机取景、调色和导出 | [实景相机规格](camera-pwa/README.md) | [实时预览](camera-pwa/js/gl-preview.js)、[照片处理](camera-pwa/js/photo.js) |
| PDF 排版与写入 | [快印 PDF 规格](pdf-forge/README.md) | [预览](pdf-forge/js/render.js)、[写入](pdf-forge/js/pdf-writer.js) |
| 图片处理与批量打包 | [光影工坊规格](pixel-lab/README.md) | [处理器](pixel-lab/js/processor.js)、[压缩包](pixel-lab/js/zip.js) |
| 二维码生成与解码 | [星码工坊规格](qr-studio/README.md) | [编码](qr-studio/js/qr-encode.js)、[绘制](qr-studio/js/render.js) |
| 文本转换和比较 | [全能文本台规格](text-forge/README.md) | [文本引擎](text-forge/js/engine.js) |
| 计算和换算 | [全能换算器规格](unit-calc/README.md) | [计算引擎](unit-calc/js/engine.js) |
| Markdown 笔记与幻灯片 | [星笺文档规格](mark-deck/README.md) | [文档引擎](mark-deck/js/engine.js) |
| 数据透视与矢量图表 | [星图工坊规格](chart-craft/README.md) | [统计引擎](chart-craft/js/engine.js)、[SVG 绘制](chart-craft/js/render.js) |
| 声波示波器与调音节拍 | [星音台规格](sound-craft/README.md) | [声学引擎](sound-craft/js/engine.js) |
| 轨道番茄钟与任务队列 | [星钟专注规格](focus-pulse/README.md) | [专注引擎](focus-pulse/js/engine.js) |
| 对称矢量画板与像素工坊 | [星绘工坊规格](sketch-pad/README.md) | [绘图引擎](sketch-pad/js/engine.js) |

工具默认保留浏览器控件，绝不在点击操作时静默切换方向或全屏；桌面端与手机横屏静默保留顶栏唯一全屏/退出键，手机竖屏提供可按会话收起的横屏提示（与顶栏按键互斥）。像幻灯片放映等局部全屏场景通过 `window.screenMode.setTarget()` 复用同一顶栏入口，不另建第二个全屏按钮。安装清单的 `orientation` 应与共享入口的方向一致，默认使用 `landscape`。

## 新增工具

1. 先按[作品规格模板](../docs/work-spec-template.md)起草 `tools/<英文短名>/README.md`（复杂工具可附 `docs/` 子规范），写清任务价值、能力与容错边界、状态流转、隐私不变量与验证方法（克制具体调参数值）后再编码。
2. 按[仓库规范](../AGENTS.md)创建工具目录，顶栏声明 `data-screen-slot`，并在[门户](../index.html)登记卡片和入口。需要在错误页提供快捷入口时同步[错误页](../404.html)。
3. 核对返回首页的相对路径、安装清单的启动地址和作用域。支持离线时更新本工具的缓存版本及启动依赖，包括使用的共享文件。
4. 在工具的 tests 目录验证核心逻辑，在[浏览器脚本](../scripts/check-pages.py)中覆盖典型任务。按[验证说明](../README.md#验证)确认手机与桌面均可打开并完成任务。
