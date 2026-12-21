# 光影工坊（Pixel Lab）作品规格说明

适用范围：`tools/pixel-lab/` 产品意图、交互契约与开发边界。在线入口：[直接打开](https://jacen789.github.io/tools/pixel-lab/)。

## 产品定位与非目标

- **目标用户与核心价值**：完全离线本地批量图片压缩、像素级对比放大镜、EXIF/GPS 隐私体检与干净房间抹除工具；无需上传原图即可实时看体积节省与直方图，并内置纯 JS PKZIP 批量打包、画廊相框与系统分享。
- **首屏即用路径**：打开即自动生成一张含模拟 EXIF 与 GPS 坐标的高清风景样片，3 秒内即可拖动分屏滑帘对比画质、审阅 GPS 隐私告警并体验去元数据压缩。
- **跨作品接力**：通过 `handoffReceive('pixel-lab')` 承接 [星绘工坊](../sketch-pad/README.md) 与 [实景相机](../camera-pwa/README.md) 传入的图片，并可通过 `handoffSend('pdf-forge')` 将处理结果一键送往 [快印 PDF](../pdf-forge/README.md) 拼版封装；支持单通道拖放、粘贴与 PWA `launchQueue`。
- **明确不做（Non-Goals）**：绝不上传图片到任何服务器、绝不在本地存储留存用户原图或 EXIF 信息、不引入重型服务端压缩依赖。

## 核心任务与能力边界

- **核心流水线与高频动词**：批量导入图片 → 检视压缩减重比、RGB/亮度直方图与 EXIF/GPS 隐私字段 → 调整格式、质量、尺寸、画廊相框或水印并拖动分屏/放大镜核对细节 → 单张下载、系统分享、接力发往 PDF 或一键 PKZIP 批量打包。
- **图像处理与资源回收不变量**：
  - 支持 WebP、JPEG、PNG 与 AVIF（按浏览器编码能力自动回退），通过 [共享 EXIF 解析器](../../shared/exif.js) 展示元数据，并在导出阶段经干净离屏画布重绘实现 100% Clean-room 隐私剥离；
  - [纯 JS PKZIP 模块](js/zip.js) 实现标准 Store 打包与 IEEE 802.3 CRC-32 校验，零外部库；
  - 单通道 `bindGlobalDropAndPaste` 杜绝拖放/粘贴双次入队；解码失败、清空队列或 `pagehide` 必须及时 `URL.revokeObjectURL` 并置零临时画布与失效重绘代次，防止显存泄漏与异步竞态。

## 交互状态机与多端布局原则

- **状态流转与输入回收**：管理多图队列、选中态、对比模式（分屏/并排/按住看原图）与异步防抖重算任务；清空队列采用二次确认加顶栏非阻塞撤销恢复，且即时清画布与定时器防脏渲染。
- **多模态操控**：支持拖拽分屏滑杆、`C` 切对比模式、`Space` 或在对比键上按 `Space/Enter` 瞬时看原图（失焦自动还原）、方向键/`Home` 切图与复位（全面防输入法误触）；队列卡片采用无嵌套交互结构（同级选择键 + 删除键），符合无障碍键盘规范。
- **多端视口与屏幕方向**：手机竖屏借 [共享移动分页](../../shared/mobile.js) 划分为预览、尺寸与格式、隐私与导出三页；横屏与桌面端左右分栏同屏对比。
- **横屏与全屏单入口**：顶栏挂载单一 `data-screen-slot`，接入 [共享移动控屏模块](../../shared/mobile.js)。

## 美术与音频设计方向

- **视觉气质与语义分层**：深钛黑中性暗房工作台避免偏色干扰，压缩减重以翡翠绿呈现，GPS 隐私风险以醒目琥珀/绯红标记；遵循 `prefers-reduced-motion`。
- **动效反馈与减动效降级**：分屏滑帘跟手刷新、实时直方图、批量进度条与导出/撤销 Toast 反馈。
- **音频语义与静音边界**：纯静默图像工作台，无任何音频输出。

## 程序架构与数据契约

- **模块职责边界**：[图像处理与直方图引擎](js/processor.js) + [EXIF 桥接](js/exif.js) + [纯 JS PKZIP 打包器](js/zip.js)（零 DOM 耦合）→ [入口控制器](js/app.js)（队列管理、分屏/放大镜、非阻塞撤销、分享与接力）。
- **共享能力**：复用 `shared/app-kit.js`（含 `shareContent`、`handoffSend`、`bindGlobalDropAndPaste`）、`shared/exif.js`、`shared/fx.css`、`shared/game-storage.js`、`shared/mobile.css`、`shared/mobile.js`、`shared/ui.css`。
- **持久化、隐私与离线交付**：存储键 `pixel_lab_prefs_v1` **仅保存界面参数偏好**（格式、质量等，异常自动钳制回退），绝不存储用户图片或 EXIF 数据，不接入游戏战绩备份；[离线清单](sw.js) 预缓存启动依赖，`manifest.webmanifest` 为 `standalone` + `landscape`。

## 验证方法与验收边界

- **自动化单测**：运行 `node --test tools/pixel-lab/tests/pixel-lab.test.js`，覆盖 JPEG EXIF/GPS 解析、PKZIP CRC-32 与中央目录头结构、尺寸缩放边界、空图/透明图直方图、偏好钳制及无嵌套交互静态卫生检查。
- **浏览器回归**：运行 `CHECK_WORK=pixel-lab npm run test:pages`，验证样片与 EXIF 检出、参数重算、单入口控屏、`mobile-pages` 切页及离线重载。
- **人工与真机复核项**：移动端一次性批量压缩多张高像素原图并打包 ZIP 的内存表现、各浏览器 `avif` 编码器回退与系统分享面板表现。
