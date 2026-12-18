# jacen789 · Web 作品库（8 游戏 + 4 工具）

[打开作品库](https://jacen789.github.io/)即可一键直达 **8 款独立零构建网页游戏** 与 **4 款纯本地隐私离线工具**。每款作品均独占目录与入口页，采用原生 HTML5 / CSS3 / ES6 模块零构建直出，GitHub Pages 从 `main` 分支直接发布，首次加载缓存后即可离线使用。

## 8 款独立游戏

| 作品 | 类型 | 核心亮点 | 入口 |
| --- | --- | --- | --- |
| **千番金筹 · GOLDHAND** | 纸牌肉鸽 | 零瞄准不限时，3 牌盒 + 24 奇印 + 实时预估破关分 + 首刷免费 + 每日同局 | [./games/goldhand/](./games/goldhand/) |
| **骰刃地牢 · DICEFORGE** | 骰子地牢 | 零瞄准回合骰子构筑，3 英雄 + 20 张锻造技能 + 12 遗物 + 9 层首领战 | [./games/dice-forge/](./games/dice-forge/) |
| **星轨地铁 · ORBIT METRO** | 轨道调度 | 3 张城市图、跨河隧道、多线换乘、周度三选一升级、智能线路建议与每日同局 | [./games/orbit-metro/](./games/orbit-metro/) |
| **星环幸存者 · ORBIT SURVIVOR** | 弹幕割草 | 单手走位、全自动齐射，4 战舰 + 6 武器六阶进化 + 精英宝箱 | [./games/orbit-survivor/](./games/orbit-survivor/) |
| **星铸方块 · CORE STACK** | 方块连消 | 8×8 拖放与点放、一步撤回、最佳落点提示、狂热 ×2 倍率、防死局保底与旋转熔毁 | [./games/core-stack/](./games/core-stack/) |
| **合星物语 · PLANET MERGE** | 物理合星 | 2D 重力舱、精确落点虚影、同阶共振高亮、暂存震舱与一键微尘净化翻盘 | [./games/planet-merge/](./games/planet-merge/) |
| **机甲防线 · AEGIS DEFENSE** | 策略塔防 | 3 张战术峡谷图、5 种三阶双分支炮塔、轨道空袭大招与 20 波首领战 | [./games/aegis-defense/](./games/aegis-defense/) |
| **星核竞技场 · STAR CORE ARENA** | 5v5 联机 | 十台机甲实时峡谷攻防，单人辅助、AI 代打与 2–10 人 PeerJS 开黑 | [./games/star-core-arena/](./games/star-core-arena/) |

## 4 款纯本地离线工具

| 工具 | 定位 | 核心亮点 | 入口 |
| --- | --- | --- | --- |
| **实景相机 · TrueView** | 胶片暗房 | 旁轴取景、9 款胶片、分离色调与胶片红晕、色卡相纸框、一键导出标准 `.cube` 3D LUT | [./camera-pwa/](./camera-pwa/) |
| **光影工坊 · PIXEL LAB** | 压图打包 | 批量 WebP/JPEG 压缩并零依赖一键打包 ZIP、分屏对比、EXIF/GPS 隐私剥离与水印 | [./pixel-lab/](./pixel-lab/) |
| **色域工坊 · CHROMA LAB** | 色彩 LUT | OKLab 六色提取、导入/导出 33³ `.cube` 3D LUT、4 款电影色卡 PNG、WCAG 矩阵与色觉模拟 | [./chroma-lab/](./chroma-lab/) |
| **星码工坊 · QR STUDIO** | 二维码工坊 | 纯前端 ISO-18004 里德-所罗门编码、Wi-Fi/名片模板、艺术点阵、SVG/PNG 导出与扫码识别 | [./qr-studio/](./qr-studio/) |

## 本地运行

在仓库根目录执行以下命令，然后访问 [本机首页](http://localhost:8765/)：

```sh
python3 -m http.server 8765 --bind 127.0.0.1
```

摄像头与 Service Worker 需要 HTTPS 或 localhost。每个作品维护各自独立的 `sw.js`，保留根目录 `.nojekyll`。移动端原生打包与静态站点分离（详见 [apps/star-core-arena-mobile/](./apps/star-core-arena-mobile/) 与[发布版本](https://github.com/jacen789/jacen789.github.io/releases)）。

## 验证

运行 `npm test` 执行 Node 原生全量测试，覆盖 8 款游戏逻辑、4 款离线工具算法、12 个 Service Worker 100% 预缓存、相对路径大小写校验与模块无环检查。

## 许可

代码沿用 MIT License。星核联机使用本地 PeerJS，许可随库附带。
