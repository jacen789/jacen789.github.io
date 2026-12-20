# 实用工具开发指南

功能说明见[作品目录](../README.md#实用工具)。每个工具由自身的 `index.html` 加载 `js/app.js`，界面事件从这里追踪。处理算法和文件格式可从下表直接进入。

| 任务 | 模块 |
| --- | --- |
| 相机取景、调色和导出 | [相机开发指南](camera-pwa/README.md) |
| 色彩计算、生成 LUT | [色彩空间](chroma-lab/js/color-science.js)、[LUT](chroma-lab/js/lut.js) |
| 密码与本地加密 | [加密模块](pass-vault/js/crypto.js) |
| 按份分摊和结算 | [同行分账](split-bill/js/engine.js) |
| 计时与周统计 | [森林专注](focus-clock/js/engine.js) |
| PDF 排版与写入 | [预览](pdf-forge/js/render.js)、[写入](pdf-forge/js/pdf-writer.js) |
| 图片处理与批量打包 | [处理器](pixel-lab/js/processor.js)、[压缩包](pixel-lab/js/zip.js) |
| 二维码生成 | [编码](qr-studio/js/qr-encode.js)、[绘制](qr-studio/js/render.js) |
| 文本转换和比较 | [文本引擎](text-forge/js/engine.js) |
| 计算和换算 | [计算引擎](unit-calc/js/engine.js) |

触屏打开时优先请求横屏，普通网页保留浏览器控件。若系统拒绝方向锁定，可手动旋转。安装清单的 `orientation` 应与共享入口的方向一致，默认使用 `landscape`。

## 新增工具

1. 按[仓库规范](../AGENTS.md)创建工具目录，在[门户](../index.html)登记卡片和入口。需要在错误页提供快捷入口时同步[错误页](../404.html)。
2. 核对返回首页的相对路径、安装清单的启动地址和作用域。支持离线时更新本工具的缓存版本及启动依赖，包括使用的共享文件。
3. 在工具的 tests 目录验证核心逻辑，在[浏览器脚本](../scripts/check-pages.py)中覆盖典型任务。按[验证说明](../README.md#验证)确认手机与桌面均可打开并完成任务。
