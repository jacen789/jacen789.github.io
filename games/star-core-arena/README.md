# 星核竞技场：5v5 峡谷攻防（Star Core Arena）

[打开网页，立即游玩](https://jacen789.github.io/games/star-core-arena/)

零构建原生 **ES Module (v96)** Canvas MOBA 机甲竞技游戏，手机可竖屏备战，开局后适配横屏。**2800×2800 对称方阵峡谷 · 防遮挡偏置视野与小地图拉拽侦察 · 墙体截断预瞄线 · 泉水重构与守护塔护盾 · 职业分化咒刃 · 攻陷敌方基地获胜**。

## v96 备战与战场指引

按职业选择机甲。方向键可在两行头像间移动，技能标签显示普攻和 Q、E、F 的范围与冷却时间。点击「查看大招成长」阅读升阶说明，点击战术星核查看实际加成。小屏上可上下滑动浏览配置，底部开局按钮始终可用。

实战中，机甲旁的金色箭头指向敌方守护塔，塔被摧毁后改指水晶。己方基地遭到攻击时，红色箭头引导回防。单人对局暂停后可以直接返回备战。v96 继续使用 v95 房间协议，存档键保持不变。

## 核心玩法

- **单人与联机同一套 5v5 推塔推晶规则**：无论单人 AI 战（1 真人 + 9 AI）还是多人联机（2–10 真人 + AI 补满 10 机甲），核心规则完全一致——在 `2800×2800` 180° 中心对称峡谷中 **5 蓝队 vs 5 红队** 展开对抗；阵亡后进入随时间递增的**泉水重构倒计时（`4.5s` 起最高 `12s`）**并从己方泉水复活，**摧毁敌方基地水晶（`2400 HP`）是唯一胜利条件**！
- **泉水、守护塔与基地护盾体系**：双方角落泉水为己方提供 `95 HP/s` 极速回血与净化解控，并对闯入敌方造成 `65 DPS` 高能激光打击；中路各设 1 座守护塔（`950 HP`），塔在时己方基地水晶获护盾减伤（普通 `0.60×`，主宰强化 `0.80×` 穿透一半护盾），破塔后护盾解除并奖励全队星能。
- **14 座对称墙体与英雄穿墙分化**：14 座胶囊型厚墙可阻挡机甲通行，按英雄定位精细区分穿障能力——`星轨锐狙 / 炽核炎机 / 赤潮狂战 / 苍影幻刃 / 曜金圣枢` 普攻或核心弹道可**穿墙打击**；`翠影夜刃 / 苍影幻刃 / 赤潮狂战 / 青岚游侠` 拥有**越墙位移技能**；`极霜星灵 / 绯红疾风 / 炽金重铠` 弹道受墙体阻挡，走位与卡视野拉扯极具策略感。
- **野区双 Buff 与双 Boss 机制**：地图对称刷新 **蔚蓝雕像（蓝 Buff）**（+35% 冷却恢复速度，最高 `2.4×`，+4 HP/s）、**绯红雕像（红 Buff）**（+20% 伤害，普攻附带减速与重伤），河道两侧刷新 **暴君**（全队 +22% 伤害、+12% 移速、+5 星能）与 **主宰**（全队 1.55× 拆塔破晶伤害、+8 HP/s、+6 星能，击破敌方护盾）。
- **高节奏耐打团战 & 防瞬秒平衡**：按职业强化基础血量（战士 `205` · 辅助/刺客 `162` · 法师 `158` · 射手 `145` HP，每升 1 级 `+6` HP），内置 **0.35s 连击递减**与**单次至多 42% 最大生命上限**，配备通用 **💚 恢复**与机甲战地补给模块（**纳米维修箱 / 武器超载 / 偏导护盾 / 散热超频 / 残骸星核**）。
- **K/D/A 完整结算与英雄专精识别**：十位英雄拥有独立机体造型与专属徽记，实时统计击杀/阵亡/助攻/输出与局终 **MVP / SVP**，支持 `localStorage` 离线生涯与一键导出 PNG 战报海报。

## 操作与 AI 托管

| 操作 | 电脑 | 手机 |
| --- | --- | --- |
| 移动（按住移动，松开即停） | `WASD` / 方向键（支持 8 向全向直走与贴墙滑行） | 左下角 360° 浮动摇杆（模拟推杆控速）/ 画面滑动 |
| 普攻（支持长按连发，第 3 击强化） | `J` / 画布鼠标左键（光标实时追踪瞄准，不干扰走位） | 右下角焦点位 **⚔️ 普攻** 按钮（带 3 格强化槽） |
| 1 / 2 / 终极技能 | `Q` / `E` / `F`（按住显地面瞄准投影，松开施放；`Esc` / 右键取消） | 右下角扇形三技能轮盘（带准星推杆，拖入取消区取消） |
| 通用恢复（回血+解减速） | `H` / `4` | 技能轮盘左侧 **💚 恢复** 按钮 |
| 暂停 / 继续 | `P` / `Esc` | 顶部右上角暂停键 |
| 重开 / AI 托管 / AI 策略 | `R` / `T` / `Y` | 顶部右上角 `🤖 AI` / `⚙` 设置菜单 & 状态胶囊 |
| 视野切换 / 小地图侦察 | `C` 键切换（防遮挡 / 超广角 / 标准） | 顶部 `⚙` 内切换视野（触控默认**防遮挡**上移视角）/ **按住小地图拖拽**全图侦察 |
| 速度 / 音乐 / 音效 / 全屏 | `V` / `B` / `M` / 点击 `⛶ 全屏` | 顶部右上角 `⚙` 设置菜单（备战时也可手动切换全屏） |
| 5v5 战绩面板 | `Tab`（`Esc` 关闭） | 点击顶部居中比分与水晶血条 / `⚙` 内 `📊` 按钮 |

- **MOBA 战术 AI 决策引擎**：AI 遵循 **护家第一、残血回泉水、破塔推晶第二、争夺暴君/主宰/双 Buff 第三** 的优先级，支持墙体绕行寻路、隐蔽草丛潜伏，以及翠影/苍影/赤潮/青岚等英雄的战术越墙追击与撤退。

## 2–10 人多人联机

首页点击 **好友联机**，输入房间号或扫描内置离线生成的房间二维码（`js/platform/qrcode.js`）即可自动配对：

- **星型主机 + Raw 二进制协议**：支持 **2–10 人**同房联机；房主运行权威无头物理引擎（`SimulationWorld`）并通过 `prepareBroadcastContext` 共享单帧快照上下文，经 WebRTC 二进制通道（`js/net/codec.js`，输入包保持 **17/19/21 字节**并支持 `attackAim` 与 `EXT_MAGIC 0xA5` 扩展字段）实时同步星核模组、超载状态、防御塔锁敌热力、基地/塔血量、野区 Boss 计时、阵亡复活倒计时与战报流。
- **快捷表情与性能主机提示**：房主可在大厅开启或关闭 AI 托管，支持联机大厅快捷表情互动与设备分差提示；内置 PeerJS 1.5.5（`vendor/peerjs-1.5.5.min.js`，MIT 协议），全程无服务器存档。

## v95 全仓工程化架构与质量升级亮点

- **零循环单向分层与职责拆解**：`core/`、`engine/`、`render/`、`net/`、`ui/`、`platform/` 全链路保持严格无环 DAG；`render/` 彻底消除对 `engine/` 的反向依赖（瞄准规格收敛至 `core/skill-targeting.js`），大模块拆分为职责单一的小文件并保留向后兼容门面。
- **v95 二进制协议与客机一致性补全**：`codec-snapshot.js` 升级双段计时编码（支持长达 `75s` 增益计时）与 `EXT_MAGIC (0xA5)` 尾部扩展，完整同步星核模组 `coreMod`、180s 超载阶段、防御塔锁敌热力与最多 `64` 枚弹道；`input` 扩展 `21B` 以精准传递鼠标普攻朝向，`guest-sync.js` 基于 `dt` 平滑衰减受击闪烁并在预测步纳入墙体与建筑碰撞。
- **60fps 渲染与低 GC 优化**：14 座静态胶囊墙体预烘焙至 `1400×1400` 离屏战场地台贴图、`vignetteCanvas` 降至 `256×144`、`nameplate.js` 采用 `WeakMap` 拖尾状态、`InputController` 懒缓存引导 DOM（零热路径 `querySelectorAll`）与 `SoundEngine` 后台挂起/非手势静音保护。
- **Modern Web Standards 与无障碍增强**：全样式迁入 CSS `@layer tokens, reset, layout, components, overlays, responsive` 级联层，支持 `@view-transition` 与 `:focus-visible` 焦点环；移除缩放锁定 `user-scalable=no`，补全 `role="dialog"` / `role="tab"` / `role="radio"` 及方向键导航，全面使用 `replaceChildren()` + `.toSorted()` 消除高风险 DOM 拼接与空清扫。

### v94 触控防遮挡视野与战术交互亮点

- **触控防遮挡视野模式（Clear / Wide / Standard）**：触控设备默认启用 `Clear` 清屏视角，主动将己方机甲上移避开下缘拇指握持区并扩大可视纵深；拖拽瞄准时自动虚化非操作控件并附加前瞻镜头补偿。
- **小地图直拖侦察、方向环与盲区贴边预警**：按住小地图拖动可跨屏侦察远方战局；进入屏幕下缘双拇指盲区的敌方单位会在安全线上方显示贴边预警。
- **墙体截断精准预瞄与职业分化咒刃**：技能地面预瞄线按穿墙特性精确截断或穿透标注；`Spellblade` 施法后强化普攻按五大职业触发差异化效果，阵亡面板展示三段受击来源占比。

### v93 方形对称 MOBA 与深层机制亮点

- **战术导航与走砍预测**：静态可见性导航图（`nav-graph.js`）、二元弹道截击预判与按职业分路走砍拉扯 AI。
- **深层对局博弈**：防御塔 3 层激光过热（`TURRET_HEAT_CONFIG`）、180s 超载阶段与轨道流星投放、连胜终结赏金、咒刃连携与草丛伏击。

## 项目架构（v96 ES Module）

```text
index.html                  # 单入口 <script type="module" src="js/main.js?v=96">
manifest.webmanifest        # PWA 全屏清单
sw.js                       # 作用域缓存预加载（100% 静态资源覆盖）
css/
  tokens.css                # @layer 层声明、色彩 Token、焦点环与基础按钮排版
  layout.css                # 全屏画布容器与竖屏自动 90° 横屏适配
  hud.css                   # 顶部比分/基地血条、AI 胶囊、血条、技能轮盘与战绩面板
  lobby.css                 # 10 英雄选角大厅、4 页签技能预览、星核模组与生涯弹窗
  multiplayer.css           # 联机大厅、队伍榜、表情栏、SVG 二维码与结算界面
js/
  main.js / app.js          # 应用引导、生命周期管理与主循环调度 (StarCoreArenaApp)
  core/
    config.js               # 2800×2800 地图尺寸、结构/野怪/墙体/Buff 与调优常量
    skills-data.js          # 10 大终极技能与 Q/E/F 英雄技能表
    heroes.js               # 5 职业基础属性、普攻配置与 10 位机甲英雄清单
    constants.js            # 统一常量门面转发
    math.js                 # 几何计算、胶囊墙体 LOS 射线判定与触控映射
    match-score.js          # 全端统一的 MVP / 战绩评分模型
    roster.js               # 5v5 平衡配队与同队英雄分配
    skill-targeting.js      # 纯几何瞄准规格、自动索敌与隐身状态判定（无引擎依赖）
  engine/
    ai.js / ai-perception.js / ai-steering.js    # MOBA 战术 AI 决策、感知与走砍转向
    arena-events.js         # 推进垫、传送门、战地补给模块与空投反应堆步进
    basic-attack.js         # 5 职业差异化普攻与三环强化
    combat.js / damage.js / death-respawn.js     # 伤害结算、受击统计、连杀终结与泉水复活
    hazards.js / projectiles.js                  # 幻影分身、火雷、飞矢与狙光弹道
    nav-graph.js            # 静态可见性导航图（Floyd-Warshall 与绕障寻路）
    objectives.js           # 泉水、守护塔热力、基地护盾与双 Buff / 首领调度
    progression.js          # 星能成长、阶位跃迁与被动回复
    skills.js / skill-executors.js               # 技能冷却调度、越墙位移与技能执行器
    spatial-grid.js / unit.js                    # 空间网格索引、单位创建与胶囊墙体滑行
    world.js / world-camera.js / world-scoreboard.js / world-spawner.js / world-vfx.js
  render/
    arena.js / arena-deck.js / arena-structures.js        # 预烘焙壁垒地台、基地塔野与河道绘制
    effects.js / effects-guides.js / effects-projectiles.js # 火雷、刀光、狙光与墙体截断预瞄线
    entities.js / nameplate.js                            # 机甲单位、残影、光环与独立血条铭牌
    overlay.js / minimap.js / edge-indicators.js          # 小地图、边缘告警与复活/结算蒙层
    renderer.js / sprites.js                              # 离屏精灵/暗角缓存与 Canvas 2D 总渲染器
  net/
    codec.js / codec-input.js / codec-snapshot.js         # 17B/19B/21B 输入编解码与 EXT_MAGIC 快照协议
    sync.js / snapshot-encode.js / guest-sync.js          # 单帧快照编码与客机插值预测
    events.js / match-summary.js / messages.js            # 事件流、战绩结算与消息路由
    multiplayer.js / net-input.js / room-session.js / room-view.js / transport.js
  ui/
    input.js / input-desktop.js / input-touch.js          # 键鼠/虚拟摇杆/多指轮盘输入（懒缓存零轮询）
    hud.js / scoreboard-view.js                           # HUD、双水晶血条、技能冷却与 DOM 战绩表
    lobby.js / career-modal.js                            # 选角大厅（方向键无障碍导航）与生涯弹窗
  audio/sound-engine.js     # WebAudio 合成音效、动态 BGM 与前后台挂起管理
  platform/
    career.js / fullscreen.js / poster.js / profile-store.js / qrcode.js / screen-awake.js / storage.js
tests/
  *.test.js                 # Node 原生 ESM 单元测试（引擎 / 移动 / 重设计 / 联机 / v93-v95 / UI与平台）
```

## 本地运行与验证

无需构建打包，仓库根目录启动静态服务即可直接运行：

```bash
python3 -m http.server 8765
```

在仓库根目录运行 Node 原生单元测试（Node 22+）：

```bash
npm test
```

## 移动端安装包（Android APK & iOS）

本项目可通过仓库内的 Capacitor 8 打包工程 [`apps/star-core-arena-mobile/`](../../apps/star-core-arena-mobile/) 与 GitHub Actions 自动生成原生移动端安装包（不影响网页版零构建直接运行）：

- **直接下载安装包**：前往 [GitHub Releases](https://github.com/jacen789/jacen789.github.io/releases) 下载对应版本的 Android `.apk`、iOS 未签名 `.ipa` 或 Xcode 工程压缩包。
- **原生特性**：强制横屏全屏沉浸体验、屏幕常亮、内置完整静态资源实现断网单人 AI 游玩，联机时自动生成公开 HTTPS 邀请链接与二维码，支持 App 与网页跨端开黑。

## 发布

GitHub Pages 从 `main` 分支根目录自动发布。前端静态资源使用 `?v=96` 版本参数。

