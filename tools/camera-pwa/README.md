# 实景相机（TrueView）作品规格说明

适用范围：`tools/camera-pwa/` 现行实现说明、开发指南与迭代契约。在线入口：[直接打开](https://jacen789.github.io/tools/camera-pwa/)。本地运行方式见 [本地运行说明](../../README.md#本地运行)。

## 产品定位与非目标

- **目标用户与核心价值**：零上传离线 35mm 胶片暗房与无镜像前后置实景取景器，解决系统前置自拍默认镜像失真、手机修图 App 强登录与云上传问题；兼顾实时 WebGL 取景预览与全分辨率 CPU 精准导出。
- **首屏 3 秒路径**：无相机权限或桌面无摄像头环境下，直接提供京都实景样片（`sample.webp`）一键进入暗房调色、查看 64 柱 RGB 直方图、套用 9 款胶片预设并导出成品或 `.cube` 3D LUT。
- **跨作品接力**：支持全屏文件拖放、剪贴板粘贴与 PWA `launchQueue` 打开本地照片。
- **明确不做（Non-Goals）**：不上传用户原始照片、不在本地持久化用户拍摄的照片原图（胶卷最多内存保留 12 张）、不强迫授予相机权限才能体验暗房调色。

## 核心任务与算法契约

- **核心流水线与唯一高频动词**：实景取景/导入照片 → 调节 9 款胶片预设、分离色调、双半径光晕与 5 点曲线 → 实时预览与局部放大对比 → 导出带/不带艺术相框照片或 `.cube` 3D LUT。
- **GPU / CPU 像素一致性契约**：修改调色参数或默认值时，必须保持 [实时 WebGL 预览](js/gl-preview.js) 与 [CPU 照片处理导出](js/photo.js) 的数学模型与默认值严格一致：
  - **9 款胶片**：`natural`、`mono`、`brass`、`classic`、`chrome`、`portra`、`cine`、`acros`、`velvia`；
  - **高级光学算法**：分离色调（Split-toning）、高光阈值 `0.72` 双半径光晕（Halation）、5 点 Fritsch-Carlson 单调三次 Hermite 曲线、64 柱 RGB 直方图、一键自动调色（Auto-grade）与 `17×17×17` 标准 `.cube` 3D LUT 生成；
  - **取景辅助与画幅相框**：斑马纹（Zebra）、Sobel 峰值对焦（Focus Peaking）、电子水平仪；7 种画幅比例（含宽银幕 `XPAN 65:24`）、7 种构图网格、6 种输出画框（含 k-means++ 提取 5 色卡的 `palette` 相框）；EXIF 读写委托 [EXIF 解析封装](js/exif.js) 与 [共享 EXIF 模块](../../shared/exif.js)。

## 交互状态机与多端视口预算

- **状态流转**：`idle | live | file | review` 四个主状态；暗房包含 5 个参数标签页与 20 步撤回栈；切换状态或离开页面时安全关闭媒体流轨道（`MediaStreamTrack.stop()`）避免占用摄像头。
- **操控映射**：双指捏合缩放与拖拽平移检视细节；键盘 `Space` 快门、`Esc` 退出/收起、`G` 网格、`L` 水平仪、`M` 镜像切换、`F` 前后镜头、`R` 复位、`H` 直方图、`Z` 斑马纹、`P` 峰值对焦、`C` 原图对比。
- **多端视口预算**：无 `mobile-pages` 分页；`360×640` 竖屏为上取景/预览画布 + 下紧凑 5 标签暗房抽屉；`640×360` 横屏与 `1366×768` 桌面端采用左预览右暗房参数栏，保证滑块触控区与直方图完整可见。
- **横屏与全屏**：顶栏挂载单一 `data-screen-slot`，接入 [共享移动控屏模块](../../shared/mobile.js)。

## 美术与音频规范

- **视觉语言与配色**：暗房中性黑底（`--bg: #090b0f`）、黄铜金刻度（`--gold: #f0c070`）与冰蓝对焦/选态（`--ice: #78c8f5`），避免界面色彩干扰照片色彩判断；遵循 `prefers-reduced-motion`。
- **动效反馈**：快门瞬闪、对焦框轻缩与 45ms 阻尼刻度微震提示。
- **音频规格**：[快门音频模块](js/shutter-audio.js)（`ShutterAudio extends Synth`，`gain: 0.85`）实时合成机械快门声、`45ms` 节流拨盘棘轮声与倒计时滴声，由 `#btn-mute` 控制静音并记住偏好。

## 程序架构与数据契约

- **模块边界**：[应用入口](js/app.js)（权限、状态、胶卷与交互）+ [WebGL 实时预览](js/gl-preview.js) + [CPU 全分辨率处理与 LUT](js/photo.js) + [EXIF 封装](js/exif.js) + [配方存储](js/recipes.js) + [快门音频](js/shutter-audio.js)。
- **共享依赖**：`shared/app-kit.js`、`shared/canvas-path.js`、`shared/exif.js`、`shared/fx.css`、`shared/game-storage.js`、`shared/mobile.js`、`shared/synth.js`。
- **持久化与离线**：本地仅存 `trueview_muted`（静音偏好）与 `trueview_recipes_v1`（最多 8 套自定义调色配方，见 [配方存储](js/recipes.js)），绝不持久化照片原图；不接入游戏战绩备份；[离线清单](sw.js)（`camera-pwa-v29`）预缓存全部资源，新增模块须同步更新，清单方向为 `standalone` + `landscape`。

## 测试矩阵与验收边界

- **自动化单测**：运行 `node --test tools/camera-pwa/tests/*.test.js`（含 `camera.test.js`、`capture-lifecycle.test.js`、`photo.test.js`，验证拍摄生命周期、曲线/光晕/LUT 数学处理与配方上限）。
- **浏览器端到端回归**：运行 `CHECK_WORK=camera-pwa npm run test:pages`，验证京都样片加载、捏合缩放与拖拽、胶片切换、单入口控屏及离线重载。
- **需真机复核项**：安全上下文（HTTPS）下真机前后摄像头授权、切换镜头、硬件方向传感器电子水平仪及 iOS Safari 权限恢复。
