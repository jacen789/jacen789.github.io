# jacen789.github.io 作品库与开发指南

[打开作品库](https://jacen789.github.io/)即可一键直达 **独立网页游戏** 与 **纯本地离线实用工具**。每款作品均独占目录与入口页，当前作品使用原生 Web 技术直接运行，GitHub Pages 从 `main` 分支直接发布，无需下载安装客户端。

开发时可自由选择框架、引擎和作品配色，按需加载大型资源。可选后端必须保证零费用，具体要求见 [开发规范](AGENTS.md)。

所有游戏和工具均不劫持开始点击或静默切屏；仅在手机竖屏进入横屏向作品时显示可收起的提示条（按会话记忆），手机横屏与桌面端仅在顶栏保留唯一全屏/退出全屏按键，杜绝界面多处重复入口。部分浏览器受限时可手动旋转或直接游玩。游戏尽量同屏操作，工具允许滚动查看复杂内容。

## 使用个人主页

[Jacen 的作品集](https://jacen789.github.io/)提供[游戏](https://jacen789.github.io/#games)、[工具](https://jacen789.github.io/#tools)和[收藏](https://jacen789.github.io/#saved)三个视图。点作品封面或标题可直接进入，点信息图标可先看操作说明。「随机玩一局」仅从游戏中抽取。

- **找作品**　按 `/`、`Ctrl+K` 或 `⌘K` 打开搜索。可用空格组合名称和功能，例如「工具 压缩」。上下键选择，回车打开，`Esc` 关闭。搜旧名也能直达原来的经典玩法。选中有每日挑战的经典玩法时，可按 `Shift+Enter` 直接开局。
- **管理收藏**　点击爱心添加或取消收藏。收藏和网格／列表偏好沿用当前浏览器的 `jacen789.library`，同源标签页会同步。浏览器禁止写入时，更改只在当前页面生效。首页底部可关闭对局常亮。
- **玩每日挑战**　打开「每日挑战」查看各游戏进度、选择下一局或分享成绩。群岛拼图和星河调度按本地日期更新，环道竞速按 UTC 日期更新。浏览器不支持系统分享时会尝试复制进度与链接。
- **打开文件**　点「打开文件」，也可拖入或粘贴单个文件。图片（≤ 2.5 MiB）交给光影工坊，TXT、Markdown、CSV、TSV、JSON（≤ 5 MiB）交给全能文本台。文件通过同一标签页的 `sessionStorage` 临时传递，目标工具读取时即删除临时副本，不上传文件。浏览器配额可能更低，超限或批量处理时请直接进入工具。恢复战绩请使用下方专用入口。

首页是静态导航页。单个作品首次联网并缓存成功后，才可从其独立地址离线重开。使用联机功能仍需网络。

遇到失效的书签时，[找不到页面](404.html)会优先给出原作品入口。无法确定作品时，首选返回首页。页面只显示缩短后的路径，不回显参数或邀请信息，不自动跳转。

## 战绩备份与恢复

所有游戏共用首页底部的「备份与恢复战绩」。导出会将当前浏览器在本站保存的游戏记录写入一个 JSON 文件，包括四个故事的成绩、夸父上一趟留下的邓林、经典模式的战绩，以及昆仑对战的生涯、神兽熟练度、成就和最高击杀数。文件不包含进行中的对局、密码或工具数据，请自行妥善保存。

恢复前建议关闭其他游戏标签页。选择备份文件后，只补齐本机缺失的记录，即使备份分数更高也不会覆盖已有记录。开发阶段只支持当前格式的 JSON 备份，格式变更后历史数据可能无法恢复。

## 独立游戏

点封面进入可玩的故事。经典模式在开篇和首页「玩法速览」的折叠区都能打开。原有的每日、地图、房间和幽灵车链接仍指向相应玩法。两种模式共用离线包，战绩分开保存。

| 故事 | 核心操作 | 再来一局时可以试什么 | 经典模式 |
| --- | --- | --- | --- |
| [大禹治水](./games/star-core-arena/) | 应龙开沟、玄龟筑堤、大禹破石 | 看试水时哪里漫堤，退水后换条路，或在洪峰抵达前补救 | [昆仑对战](./games/star-core-arena/classic.html) · 5v5 |
| [精卫填海](./games/hexa-isle/) | 按住衔起，松手投下木石 | 换个投点，让石子在海床上相互支撑，用更少往返护住渔舟 | [群岛拼图](./games/hexa-isle/classic.html) · 六角拼岛 |
| [鹊桥相会](./games/orbit-metro/) | 一只鹊托一步，过桥的鹊飞到另一岸 | 交换先手，在天亮前找到更短的路。一个人或两人同屏都能玩 | [星河调度](./games/orbit-metro/classic.html) · 运营线路 |
| [夸父逐日](./games/apex-drift/) | 定落脚点、俯饮河渭、掷杖成林 | 借上一趟留下的树荫省水，走得更远或为更多行人遮荫 | [环道竞速](./games/apex-drift/classic.html) · 漂移竞速 |

原典出处、玩法改编和测试方法见[游戏目录及规格](games/README.md)。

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

### 离线包与入口更新

首页卡片的 `data-release` 对应各作品 `sw.js` 的缓存版本。发布改动时一起更新主页版本、启动脚本和作品目录下的样式地址，包括 `classic.html`。`npm test` 会核对这些入口与缓存版本。首页只在已有离线安装需要升级时请求更新。旧版或断网时仍能选择本机保存的入口。文件传递在确认目标工具可用之后进行。

普通 HTTP 缓存也可能留有上一版的模块。若改动已发布模块的导出或行为，同步修改引用它的入口 `importmap`，给原路径加新的查询版本。浏览器解析相对路径后就能在整个依赖树里使用同一份模块。独立 Worker 需要直接更新自己的导入地址。离线清单保留去掉查询参数的文件名，和 [Service Worker 的查找方式](shared/sw-shell.js) 保持一致。验证时分别覆盖已安装、禁用 Service Worker 但有 HTTP 缓存、全新访问三种情况。

## 本地运行

在仓库根目录执行以下命令，然后访问 [本机首页](http://localhost:8765/)：

```sh
python3 -m http.server 8765 --bind 127.0.0.1
```

摄像头与 Service Worker 需要 HTTPS 或 localhost。全部作品纯网页运行、无需下载安装客户端；每个作品维护各自独立的 `sw.js`，并保留根目录 `.nojekyll`。

## 验证

使用 Node.js 24 运行 `npm test` 检查核心逻辑、存储、路径、启动依赖和模块边界。浏览器测试另需 Python 3、Playwright 和 Chromium。安装 Python 的 playwright 包后，可使用系统 Chromium、设置环境变量 `CHROMIUM` 指向可执行文件，或运行 `python3 -m playwright install chromium`。

运行 `npm run test:pages` 启动仅监听本机的临时静态服务器。门户回归覆盖键盘搜索、分享内容、跨日进度、跨标签页收藏和 CSV 文件传递，详见[个人主页改版验收](docs/quality-checklist.md#个人主页改版验收)。脚本遍历门户作品，在手机模拟和桌面 Chromium 下检查四个故事、四个经典入口与四款工具的启动、全屏行为与离线重载，并抽测战绩备份、常亮生命周期和各工具的典型操作。测试使用独立的临时浏览器环境。常亮接口使用模拟对象，真机和完整玩法验收参见 [验收与评分表](docs/quality-checklist.md)。

## 许可

[首页](portal/images/)的四张游戏缩略图直接取自主玩法的 Canvas 开篇画面。四个故事的场景、人物与动态效果由本仓库的绘制代码生成，音效在浏览器内合成。海港星环插画、经典模式的神兽立绘、昆仑山景和衔石海鸟使用 OpenAI 图像生成工具创作，依据 [OpenAI 使用条款](https://openai.com/policies/terms-of-use/)中有关输出的约定。工具与其余经典模式沿用仓库中的封面和背景素材。页面无需调用在线图像服务。

故事标题使用 [Ma Shan Zheng](https://github.com/googlefonts/mashanzheng) 的本地字形子集 [brush.woff2](shared/fonts/brush.woff2)，由 FontTools 的 pyftsubset 从原字体生成，按 [SIL Open Font License 1.1](shared/fonts/ofl.txt) 随站点分发。未覆盖的字形使用系统字体。

代码沿用 MIT License。仓库随附的第三方库和许可如下。

- PeerJS（MIT）：[games/star-core-arena/vendor/peerjs-LICENSE](games/star-core-arena/vendor/peerjs-LICENSE)
- canvas-confetti v1.9.4（ISC）：[shared/vendor/confetti-LICENSE](shared/vendor/confetti-LICENSE)
- jsdiff v9.0.0（BSD-3-Clause）：[shared/vendor/diff-LICENSE](shared/vendor/diff-LICENSE)
- PapaParse v5.7.2（MIT）：[shared/vendor/papaparse-LICENSE](shared/vendor/papaparse-LICENSE)
