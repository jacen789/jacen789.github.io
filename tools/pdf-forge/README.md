# 快印 PDF（PDF Forge）作品规格说明

适用范围：`tools/pdf-forge/` 产品意图、交互契约与开发边界。在线入口：[直接打开](https://jacen789.github.io/tools/pdf-forge/)。

## 产品定位与非目标

- **目标用户与核心价值**：完全离线本地多图拼版、身份证正反面 CR80 物理比例防盗水印与纯 JS ISO PDF 1.4 封装工具，彻底解决证件与合同上传在线 PDF 转换站带来的隐私风险，且防盗水印直接像素级烘焙入图像层，无法被 PDF 编辑器轻易选中剔除。
- **首屏即用路径**：打开即提供程序化示范样张一键载入，立即预览单页、证件二合一、四宫格与满出血版式及斜向防盗水印，并直接导出或分享标准 PDF。
- **跨作品接力**：通过 `handoffReceive('pdf-forge')` 无缝接收 [星绘工坊](../sketch-pad/README.md)、[光影工坊](../pixel-lab/README.md) 与 [实景相机](../camera-pwa/README.md) 传来的图像；支持单通道全屏拖放、剪贴板粘贴与 PWA `launchQueue`。
- **明确不做（Non-Goals）**：绝不上传原始照片、绝不在本地存储中持久化用户图片或敏感水印文案、不做可被文本层轻松剥离的假矢量文字水印、不使用阻塞式 `window.confirm` 弹窗。

## 核心任务与能力边界

- **核心流水线与高频动词**：批量导入并调整图片顺序 → 选定拼版版式与纸张规格 → 按需开启黑白文档扫描滤镜与像素烘焙防盗水印 → 逐页预览核对 → 封装下载或调用系统分享标准 `%PDF-1.4` 文件。
- **排版、封装与内存不变量**：
  - 支持单页、证件正反面 CR80 物理比例拼版、四宫格与满出血四种版式，多种常用纸张尺寸，原色/灰度/自适应黑白扫描滤镜，以及可调文案/色彩/倾角/密度的像素级烘焙水印；
  - [纯 JS PDF 写入器](js/pdf-writer.js) 零外部依赖输出规范 `%PDF-1.4` 流，解析 JPEG SOF 头直通嵌入 `/DCTDecode` 图像流、UTF-16BE 元数据与严格对齐的 `xref` 交叉引用表；
  - 所有临时渲染/缩略图/导出画布用毕必须立即置零宽高释放显存，离开页面于 `pagehide` 回收对象 URL；单通道 `bindGlobalDropAndPaste` 杜绝拖放/粘贴重复入队。

## 交互状态机与多端布局原则

- **状态流转与输入回收**：围绕本地内存队列与当前成页索引驱动按需重绘；删除单图与清空队列均提供非阻塞二次确认与一键撤销恢复，导出期间防重复提交；禁用或隐藏的纸张/水印配置组通过原生 `inert` 阻断误聚焦。
- **多模态操控**：支持按钮/拖拽排序、`[` / `]` 翻页预览（含输入法与输入框聚焦保护），页签集成 `bindTablist` 与 `aria-controls` 无障碍关联，指南弹窗使用原生 `<dialog closedby="any">` 并保证全页单一 `<h1>`。
- **多端视口与屏幕方向**：手机竖屏借 [共享移动分页](../../shared/mobile.js) 切分为预览、队列、版式、水印与导出页签；横屏与桌面保持左侧纸张实时预览 + 右侧控制面板。
- **横屏与全屏单入口**：顶栏挂载单一 `data-screen-slot`，接入 [共享移动控屏模块](../../shared/mobile.js)。

## 美术与音频设计方向

- **视觉气质与语义分层**：深钛黑工作台衬托纯白纸张实时预览，清晰呈现页边距、CR80 证件框线与斜向防盗水印；遵循 `prefers-reduced-motion`。
- **动效反馈与减动效降级**：切页即时离屏重绘、导出进度条与非阻塞撤销/导出 Toast 反馈。
- **音频语义与静音边界**：纯静默文档封装工具，无任何音频输出。

## 程序架构与数据契约

- **模块职责边界**：[纯 JS PDF 封装器](js/pdf-writer.js)（`%PDF-1.4` 构建与 JPEG SOF 解析，零 DOM 耦合）+ [拼版与水印渲染器](js/render.js) → [入口控制器](js/app.js)（队列、非阻塞撤销、单通道导入、分享与接力）。
- **共享能力**：复用 `shared/app-kit.js`（含统一 `formatBytes`、`shareContent`、`bindGlobalDropAndPaste`、`bindTablist`）、`shared/canvas-path.js`、`shared/fx.css`、`shared/game-storage.js`、`shared/mobile.css`、`shared/mobile.js`、`shared/ui.css`。
- **持久化、隐私与离线交付**：版本化存储键 `pdf_forge_v1` **仅记录累计生成统计与上次版式偏好**，绝不留存任何用户照片或水印文本，且与游戏战绩备份隔离；[离线清单](sw.js) 预缓存启动依赖，`manifest.webmanifest` 为 `standalone` + `landscape`。

## 验证方法与验收边界

- **自动化单测**：运行 `node --test tools/pdf-forge/tests/pdf-forge.test.js`，验证 `%PDF-1.4` 头尾、`xref` 偏移精确性、JPEG SOF 解析、UTF-16BE 元数据、版式与密度钳制、单 `<h1>`、无 `window.confirm`、`.inert` 与分享链路。
- **浏览器回归**：运行 `CHECK_WORK=pdf-forge npm run test:pages`，验证示范样张载入、版式/水印预览、单入口控屏、`mobile-pages` 切页及离线重载。
- **人工与真机复核项**：移动端批量封装数十张高像素原图时的内存峰值，以及导出 PDF 在系统打印/文件应用中的物理比例校准。
