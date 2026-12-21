# 光影工坊（Pixel Lab）作品规格说明

适用范围：`tools/pixel-lab/` 现行实现说明与迭代开发契约。在线入口：[直接打开](https://jacen789.github.io/tools/pixel-lab/)。

## 产品定位与非目标

- **目标用户与核心价值**：100% 离线本地批量图片压缩、100%/200% 像素级对比放大镜、EXIF/GPS 隐私体检与一键无损抹除工具；相比在线压缩站彻底杜绝原图上传泄密，且自带纯 JS ZIP 打包与艺术画廊相框。
- **首屏 3 秒路径**：打开即自动生成一张含完整模拟 EXIF 与 GPS 坐标的 `1600×1067` 高山雪景 JPEG 样片，用户 3 秒内即可拖动滑块做分屏画质对比、查看 GPS 隐私告警并体验一键去元数据压缩。
- **跨作品接力**：通过 `handoffReceive('pixel-lab')` 承接 [星绘工坊](../sketch-pad/README.md) 导出的画作 PNG；支持全屏批量拖放、`Ctrl+V` 剪贴板粘贴与 PWA `launchQueue`。
- **明确不做（Non-Goals）**：绝不上传图片到任何服务器、绝不在 `localStorage` 存储用户图片数据、不引入沉重的服务端压缩依赖。

## 核心任务与算法契约

- **核心流水线与唯一高频动词**：批量载入图片 → 查看体积节省比、64 柱 RGB/亮度直方图与 EXIF/GPS 隐私字段 → 调整格式/质量/尺寸/相框/水印并拖动分屏或并排放大镜核对细节 → 单张下载或一键 PKZIP 批量打包导出。
- **图像处理与封装契约**：
  - 支持输出格式：`webp`、`jpeg`、`png`、`avif`（按浏览器原生编码能力自动检测回退）；
  - 隐私脱敏：通过 [EXIF 封装](js/exif.js) 与 [共享 EXIF 解析器](../../shared/exif.js) 解析二进制 JPEG APP1/GPS 标签供用户审阅，导出时经由干净离屏 Canvas 重绘实现 100% 干净房间（Clean-room）EXIF/GPS 剥离；
  - 检视与装饰：分屏滑帘与并排 100%/200% 放大镜、64 柱 RGB/Luma 直方图、纯白/暗黑画廊相框（`white`/`dark`）与可选自定义水印；
  - 批量打包：[纯 JS ZIP 模块](js/zip.js) 实现标准 PKZIP Store 模式 + IEEE 802.3 CRC-32 校验，零外部库零内存爆炸。

## 交互状态机与多端视口预算

- **状态流转**：管理多图队列、当前选中图、对比视图模式（分屏/并排/原图按住对比）与异步批量压缩任务态，参数变动自动防抖重算预估输出体积。
- **操控映射**：拖拽分屏滑杆、`C` 切换对比模式、按住 `Space` 瞬时看原图、方向键/`Home` 切换队列与复位放大镜、`Ctrl+V` 粘贴图片。
- **多端视口预算**：`360×640` 竖屏通过 [共享移动分页](../../shared/mobile.js) 划分为 3 页（`预览 | 尺寸与格式 | 隐私与导出`），让对比画布与压缩参数各占满屏；`640×360` 横屏与 `1366×768` 桌面端采用左对比预览 + 右参数与 EXIF 体检栏。
- **横屏与全屏**：顶栏挂载单一 `data-screen-slot`，接入 [共享移动控屏模块](../../shared/mobile.js)。

## 美术与音频规范

- **视觉语言与配色**：复用 [公共界面令牌](../../shared/ui.css) 深钛黑中性工作台，压缩减重以翡翠绿徽章凸显，GPS 隐私风险以醒目琥珀/绯红标记提醒；遵循 `prefers-reduced-motion`。
- **动效反馈**：分屏滑帘跟手刷新、批量进度条与导出 Toast 反馈。
- **音频规格**：纯静默工具，无任何音频输出。

## 程序架构与数据契约

- **模块边界**：[图像处理与直方图引擎](js/processor.js) + [EXIF 解析桥接](js/exif.js) + [纯 JS PKZIP 打包器](js/zip.js)（零 DOM 依赖）→ [入口控制器](js/app.js)（队列、分屏/放大镜、接力与批量导出）。
- **共享依赖**：`shared/app-kit.js`、`shared/exif.js`、`shared/fx.css`、`shared/game-storage.js`、`shared/mobile.css`、`shared/mobile.js`、`shared/ui.css`。
- **持久化与离线**：存储键 `pixel_lab_prefs_v1` **仅保存界面参数偏好**（默认格式、质量等），绝不存储任何图片或 EXIF 内容，不接入游戏战绩备份；[离线清单](sw.js)（`pixel-lab-v23`）预缓存全部资源，`manifest.webmanifest` 为 `standalone` + `landscape`。

## 测试矩阵与验收边界

- **自动化单测**：运行 `node --test tools/pixel-lab/tests/pixel-lab.test.js`，覆盖二进制 JPEG EXIF/GPS 字节解析、PKZIP CRC-32 与中央目录头结构校验、尺寸缩放算法与预设边界。
- **浏览器端到端回归**：运行 `CHECK_WORK=pixel-lab npm run test:pages`，验证高山样片与 EXIF 检出、参数重算、单入口控屏、`mobile-pages` 分页及离线重载。
- **需真机复核项**：移动端一次性批量压缩 20+ 张高分辨率原图并下载 ZIP 的内存表现、各浏览器 `avif` 编码器支持度回退。
