# 昆仑对战 · Jacen

[首页](https://jacen789.github.io/)　[进入备战](https://jacen789.github.io/games/battle-of-kunlun/)　[观战剧场](https://jacen789.github.io/games/battle-of-kunlun/?demo=1)

精卫填海，能挡雷吗？手机横过来，从首页点[试一招](https://jacen789.github.io/games/battle-of-kunlun/?drill=thunder)。夔击中河里的何罗鱼，余雷会沿水路传到精卫脚下。试着在它抬脚时点「衔石」，看看第二次掉了多少血。

在昆仑双阙之间打一场 5v5。从二十只《山海经》神兽中选一只，带兵过河，攻破同一路的外门、内门和高地门，再斩断木禾。旋龟能堵住山口，夔可以从它头顶跳过去。应龙能趁雨分出两道水，夫诸借水顶人。枯水时精卫若在中渡两头都筑成石堤，整条弱水都能走干地。夔踏断一段，水就从那边回来。电脑会看阵容争水。精卫离线筑堤时，你可以去找堤缝，也可以趁她不在带兵压门。

变天时，青色短句提醒你下一步怎么走。金色短句告诉你场上谁借地形打出了什么效果。电脑也能触发播报，个人环境成就只认自己操作的对局。

想先看看，点首页「观战剧场」。导播跟拍一场交锋，遇到别处首次达成的环境成就，会插入特写再接着看。导播沿用实战血条，凭颜色看阵营，也能看清开明门、木禾和野兽的剩余生命。播放条点「选兽」，双方十只神兽任选。跟到哪只，哪一队就在左下。可以看它的视野、出招和冷却，暂停细看或直接接管。按 T 或点「回剧场」交还电脑。点「导播」可以回到本局上次跟看的神兽。看完五秒后自动连播，第二场换上另外十只。点「取消连播」可慢慢看战报。左右两队默认按职业对位，也能改按贡献排序。

游戏在横屏窗口运行。单人对局可离线游玩，好友房需要网络。第一次玩可选夔，点「试招」，先用第一招试试击退。归位后，用第二招跳到对手身后，趁还在空中按第一招，看看这次对手会飞向哪边。切到「练夺牙」，把陪练拖到穷奇脚下。进圈击败穷奇，再把对手震出圈，跟着金色光圈的小兵一起破门。想换岸支援，先看小地图上的出口，在云门内按 G 或点「传送」。路过或被推进门都不会传送。详细规则和操作见[游戏说明](games/battle-of-kunlun/README.md)。

每方每路每波五只行兽。两只白甲蛫在前，两只蠃鱼从两翼拍水，一只举父居后投石。石头落水会再弹一次，看到水花就横着躲。换一边也能借这片水传雷。在「对局规则 → 攻门」里可以[练举父水漂](https://jacen789.github.io/games/battle-of-kunlun/?drill=skip)，看同一投遇水和遇土的差别。

打野时可以把长右引上岸，等它拍出水洼再收尾。水洼会多留 3 秒，正好接上夔的余雷。对方也能引狸力在水里拱出土坡，截断雷路。决胜前，刺客路过兵线会把经验留给正在收兵的本路队友。

想帮队友多守一波兵，可以选鹿蜀。靠近正在回城的电脑队友使用急救，它在泉外回到接近半血就能取消回城，重新响应集合。

想靠进攻续战，可以试试驳、蛊雕和九尾狐。普攻能吸血，分别在猎野、击中水中目标、狐影贴近目标时翻倍。

第一次来可以先读[对局规则](https://jacen789.github.io/games/battle-of-kunlun/?guide=rules)。想知道谁能借水、改山、烧草或吸血，打开[选兽对照](https://jacen789.github.io/games/battle-of-kunlun/?guide=compare)。点「比较」选两只，左右看各自擅长什么、什么时候会失手。点名字查招式和连招，试过再选用。

备战选兽时可看上手难度和熟练度。对局中点齿轮，能分开调节战斗音效和背景声音，也能切换左手布局或开启橙黄双环敌方标记。

## 本地运行

仓库已提交静态产物，可直接从根目录启动。

```sh
python3 -m http.server 8765 --bind 127.0.0.1
```

浏览器打开 `http://127.0.0.1:8765/`。支持离线的浏览器只自动缓存程序和用到的素材。准备断网游玩时，在「演武·游历」手动下载完整单人包。下载可暂停，继续时只补缺项。看到「单人离线包已就绪」后，单人离线入口为 `/games/battle-of-kunlun/`。首页不注册全站 Service Worker。返回首页时可直接进入游戏，已有离线包会在后台检查更新。

### 修改游戏

使用 Node.js 22 LTS 或更新版，首次执行 `npm ci` 安装锁定的开发依赖 esbuild（MIT）。修改游戏、共享模块或媒体后，运行 `npm run build:game`，提交 [dist](games/battle-of-kunlun/dist/) 下的浏览器包、构建记录和[离线清单](games/battle-of-kunlun/sw.js)。`npm run check:build` 在内存重建并核对产物。发布前提高 [APP_VERSION](games/battle-of-kunlun/js/core/config.js) 后重新构建，脚本同步两个入口。静态访问和离线游玩无需 Node.js。

## 战绩备份与恢复

首页右上角的「本机战绩」提供 JSON 导出与恢复，游戏生涯页也能[直接打开备份](index.html#game-backup)。仅保存本机生涯（含最近十场轻量战绩，新增伤害、治疗、灵印和己方总击败数）和单局最高击败数。旧备份仍能恢复。昵称、联机身份和偏好不进入文件。文件保存在设备上，请在清除浏览器数据前自行保管备份。

- [战绩模块](portal/js/portal-records.js) 使用 [存储键清单](shared/battle-of-kunlun-storage.js)。导入前检查格式、版本、键和数值，整份文件通过校验才开始写入。分难度统计允许缺失，若有记录，其胜负场数不能超过生涯对应总数。
- 默认只补缺失的键。遇到差异先看本机和备份的场次、胜场与最高击败。单人强敌记录有出入时另列一行。可保留本机或点「使用备份」，在当前面板再次确认后只覆盖备份内的对应项目。恢复前可先导出一份本机战绩。两份记录可能包含相同对局，不累加场次。比较期间本机战绩有变会要求重新选文件。
- 下架内容的离线包只有在确认缓存来自本站且地址在线返回 404 时才会移除。此过程不清除用户数据。

## 目录与发布

- [首页](index.html) 提供备战、示范、战场地图和本机战绩。备战时按需加载战场引擎。好友房可对抗或同队打电脑。地图可看弱水、云门、兵线、绕行小径、野区与视野。崖道、林径和连片草丛可供侧袭，沿漂叶与碎浪辨认水势。视野图同时标出山墙和草丛。各层都取自对战坐标。[游戏目录](games/README.md) 说明入口、资源与缓存的关系。
- [共享地图](shared/kunlun-map.js) 是地形与建筑的坐标来源。[共享横屏控制](shared/mobile.js) 在视口宽于高度时开放游戏。
- GitHub Pages 从 main 根目录发布，保留 .nojekyll。构建命令同步首页的 data-release、游戏入口的版本参数和离线清单。旧的同款邀请地址保留查询和房间号。

## 验证

开发时用 `node --test games/battle-of-kunlun/tests/difficulty.test.js` 检查单个模块。`npm run test:fast` 自动选择当前 Node 支持的进程隔离参数，在同一进程中检查选定的核心规则、按键、联机、战绩和离线模块。跳过长场景、需要独立画布环境的模块和标有 `[slow]` 的重模拟用例。标签以回归中超过 1.5 秒的实测耗时为依据，新增慢用例时可用同一标记。正式发布仍用完整测试。

页面回归默认三到四个进程。用 `npm run test:pages -- --only cold` 只查冷启动，`--only mobile` 或 `--only desktop` 选择输入方式，`--only quick_orders --device mobile` 可在触屏上查快捷信号。关键字匹配函数名，可重复传入 `--only`。依赖同一场面的步骤会一起执行。`--jobs 1` 可串行排障，`--list` 列出入口。

Node.js 22 LTS 或更新版运行 `npm test`，覆盖战斗、网络协议、存储与静态资源约束。运行 `npm run test:pages` 另需 Python 3、Playwright 和 Chromium。可设置环境变量 `CHROMIUM` 指定浏览器路径。浏览器检查只监听本机，模拟触屏和窄窗口，不要求外部信令服务。

运行 `npm run test:rooms` 检查两人和三人联机、灵印同步与断线接管。另需为 Python Playwright 安装 Firefox（`python3 -m playwright install firefox`）。信令由本机转发，多个独立页面通过 WebRTC 回环连接，不接入公网房间。

实战检查及未测项见[质量检查表](docs/quality-checklist.md)。开发前阅读[仓库约定](AGENTS.md)和[规格模板](docs/work-spec-template.md)。

## 素材与许可

本站代码沿用 MIT License 的原有声明。仓库根目录尚缺完整许可文本和权利人署名，正式再分发前请先核实。该声明不替代素材和第三方组件各自的许可。

联机使用 [PeerJS](games/battle-of-kunlun/vendor/peerjs-LICENSE)，标题使用 [Noto Serif CJK SC Bold](https://github.com/notofonts/noto-cjk/tree/Serif2.003/Serif) 的七字子集，附 [SIL Open Font License 1.1](portal/fonts/ofl.txt)。游戏内「对局规则 → 操作」可离线查看联机包及字体的[完整第三方声明](games/battle-of-kunlun/vendor/third-party-notices.html)。

[山谷与多朝向角色](games/battle-of-kunlun/art/) 由原创 Blender 场景及动画预渲染，首页地图为缩略图。神兽立绘、封面与昆仑山景使用 OpenAI 生成的素材，见[使用条款](https://openai.com/policies/terms-of-use/)。游戏运行时读取本地素材。核对方法和仍待核实的材料见[原创设计与权利核对](games/battle-of-kunlun/docs/originality-plan.md)。
