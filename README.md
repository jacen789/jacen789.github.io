# jacen789.github.io 作品库与开发指南

[打开作品库](https://jacen789.github.io/)即可一键直达 **独立网页游戏** 与 **纯本地离线实用工具**。每款作品均独占目录与入口页，当前作品使用原生 Web 技术直接运行，GitHub Pages 从 `main` 分支直接发布，无需下载安装客户端。

开发时可自由选择框架、引擎和作品配色，按需加载大型资源。可选后端必须保证零费用，具体要求见 [开发规范](AGENTS.md)。

所有游戏和工具均不劫持开始点击或静默切屏；仅在手机竖屏进入横屏向作品时显示可收起的提示条（按会话记忆），手机横屏与桌面端仅在顶栏保留唯一全屏/退出全屏按键，杜绝界面多处重复入口。部分浏览器受限时可手动旋转或直接游玩。游戏尽量同屏操作，工具允许滚动查看复杂内容。

## 使用个人主页

[Jacen 的作品集](https://jacen789.github.io/)提供[游戏](https://jacen789.github.io/#games)、[工具](https://jacen789.github.io/#tools)和[收藏](https://jacen789.github.io/#saved)三个视图。点作品封面或标题可直接进入，点信息图标可先看操作说明。「随机玩一局」仅从游戏中抽取。

- **找作品**　按 `/`、`Ctrl+K` 或 `⌘K` 打开搜索。可用空格组合名称和功能，例如「工具 压缩」。上下键选择，回车打开，`Esc` 关闭。选中有每日挑战的游戏时，可按 `Shift+Enter` 直接开局。
- **管理收藏**　点击爱心添加或取消收藏。收藏和网格／列表偏好沿用当前浏览器的 `jacen789.library`，同源标签页会同步。浏览器禁止写入时，更改只在当前页面生效。首页底部可关闭对局常亮。
- **玩每日挑战**　打开「每日挑战」查看各游戏进度、选择下一局或分享成绩。星屿拓境和星轨地铁按本地日期更新，极弯漂移按 UTC 日期更新。浏览器不支持系统分享时会尝试复制进度与链接。
- **打开文件**　点「打开文件」，也可拖入或粘贴单个文件。图片（≤ 2.5 MiB）交给光影工坊，TXT、Markdown、CSV、TSV、JSON（≤ 5 MiB）交给全能文本台。文件通过同一标签页的 `sessionStorage` 临时传递，目标工具读取时即删除临时副本，不上传文件。浏览器配额可能更低，超限或批量处理时请直接进入工具。恢复战绩请使用下方专用入口。

首页是静态导航页。单个作品首次联网并缓存成功后，才可从其独立地址离线重开。使用联机功能仍需网络。

## 战绩备份与恢复

所有游戏共用首页底部的「备份与恢复战绩」。导出会将当前浏览器在本站保存的游戏记录写入一个 JSON 文件，包括星核竞技场的生涯、英雄熟练度、成就和最高击杀数。文件不包含进行中的对局、密码或工具数据，请自行妥善保存。

恢复前建议关闭其他游戏标签页。选择备份文件后，只补齐本机缺失的记录，即使备份分数更高也不会覆盖已有记录。开发阶段只支持当前格式的 JSON 备份，格式变更后历史数据可能无法恢复。

## 独立游戏

| 作品 | 类型 | 核心亮点 | 入口 |
| --- | --- | --- | --- |
| **星核竞技场 · STAR CORE ARENA** | 5v5 联机 | 十台机甲实时峡谷攻防，单人辅助、AI 代打与 2–10 人 PeerJS 开黑 | [./games/star-core-arena/](./games/star-core-arena/) |
| **星屿拓境 · HEXA ISLE** | 六边筑城 | 六边形群岛拼放、智能吸附最优朝向、完美六契、浮标任务与 3 次撤回 | [./games/hexa-isle/](./games/hexa-isle/) |
| **星轨地铁 · ORBIT METRO** | 轨道调度 | 3 张城市图、跨河隧道、多线换乘、周度三选一升级、智能线路建议与每日同局、三站自动通车开局 | [./games/orbit-metro/](./games/orbit-metro/) |
| **极弯漂移 · APEX DRIFT** | 漂移竞速 | 2.5D 追尾霓虹大环道道具竞速，两圈 5 车同场竞逐、加速带与 5 种随机道具、反打侧滑漂移、胎痕海报与零后端幽灵车挑战 | [./games/apex-drift/](./games/apex-drift/) |

## 实用工具

| 工具 | 定位 | 核心亮点 | 入口 |
| --- | --- | --- | --- |
| **实景相机 · TrueView** | 胶片暗房 | 旁轴取景、9 款胶片、分离色调与胶片红晕、色卡相纸框、一键导出标准 `.cube` 3D LUT | [./tools/camera-pwa/](./tools/camera-pwa/) |
| **快印 PDF · PDF FORGE** | 证件 PDF | 多图/证件本地合成 ISO PDF 1.4、证件双面合一、全屏斜铺防盗水印与黑白扫描增强 | [./tools/pdf-forge/](./tools/pdf-forge/) |
| **光影工坊 · PIXEL LAB** | 压图打包 | 批量 WebP/JPEG 压缩并零依赖一键打包 ZIP、分屏对比、EXIF/GPS 隐私剥离与水印 | [./tools/pixel-lab/](./tools/pixel-lab/) |
| **全能文本台 · TEXT FORGE** | 文本效率 | Myers 文本对比 Diff、字数与盘古之白清洗、RFC 4180 JSON↔CSV 表格、Base64/SHA-256 | [./tools/text-forge/](./tools/text-forge/) |

## 开发导航

先阅读[开发规范](AGENTS.md)，再按任务进入[游戏指南](games/README.md)、[工具指南](tools/README.md)、[门户脚本](portal/js/)或[共享模块](shared/)。项目根目录是静态站点根目录。

工具地址统一为 `/tools/<name>/`。使用旧书签或已安装快捷方式时，请从首页重新打开工具，必要时重新安装。移动目录不会主动清理本地数据。

## 本地运行

在仓库根目录执行以下命令，然后访问 [本机首页](http://localhost:8765/)：

```sh
python3 -m http.server 8765 --bind 127.0.0.1
```

摄像头与 Service Worker 需要 HTTPS 或 localhost。全部作品纯网页运行、无需下载安装客户端；每个作品维护各自独立的 `sw.js`，并保留根目录 `.nojekyll`。

## 验证

使用 Node.js 24 运行 `npm test` 检查核心逻辑、存储、路径、启动依赖和模块边界。浏览器测试另需 Python 3、Playwright 和 Chromium。安装 Python 的 playwright 包后，可使用系统 Chromium、设置环境变量 `CHROMIUM` 指向可执行文件，或运行 `python3 -m playwright install chromium`。

运行 `npm run test:pages` 启动仅监听本机的临时静态服务器。门户回归覆盖键盘搜索、分享内容、跨日进度、跨标签页收藏和 CSV 文件传递，详见[个人主页改版验收](docs/quality-checklist.md#个人主页改版验收)。脚本遍历门户作品，在手机模拟和桌面 Chromium 下检查启动、全屏行为与离线重载，并抽测战绩备份、常亮生命周期和各工具的典型操作。测试使用独立的临时浏览器环境。常亮接口使用模拟对象，真机和完整玩法验收参见 [验收与评分表](docs/quality-checklist.md)。

## 许可

[首页图像](portal/images/)随站点一起发布。海港和星环插画使用 OpenAI 图像生成工具为本站创作，使用依据为 [OpenAI 使用条款](https://openai.com/policies/terms-of-use/)中有关输出的约定。作品缩略图由仓库已有的游戏和工具封面转码生成，沿用原图权利归属。星核竞技场与实景相机分别使用 `orbit.webp` 和 `studio.webp`，其他作品使用各自的 `cover.webp`。页面无需调用在线图像服务。

代码沿用 MIT License。仓库随附的第三方库和许可如下。

- PeerJS（MIT）：[games/star-core-arena/vendor/peerjs-LICENSE](games/star-core-arena/vendor/peerjs-LICENSE)
- canvas-confetti v1.9.4（ISC）：[shared/vendor/confetti-LICENSE](shared/vendor/confetti-LICENSE)
- jsdiff v9.0.0（BSD-3-Clause）：[shared/vendor/diff-LICENSE](shared/vendor/diff-LICENSE)
- PapaParse v5.7.2（MIT）：[shared/vendor/papaparse-LICENSE](shared/vendor/papaparse-LICENSE)
