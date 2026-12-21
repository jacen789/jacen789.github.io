# 骰刃地牢（DiceForge）作品规格说明

适用范围：`games/dice-forge/` 现行实现说明与迭代开发契约。在线入口：[直接打开](https://jacen789.github.io/games/dice-forge/)。

## 产品定位与非目标

- **目标用户与核心价值**：不限时黄铜骰子构筑肉鸽地牢（灵感源自 Slice & Dice / Dicey Dungeons），把每回合的思考集中在「如何把有限点数的象牙骰塞进 6 种约束插槽（奇/偶/≤3/≥4/倒计数/任意）」与「营火锻造 `+` 强化技能」，辅以零心算 `forecastTurn()` 致死警告与 `H` 推荐落位。
- **首屏 3 秒路径**：开屏覆层 `#df-title-overlay` 默认选中 `铁壁剑士` 与 `经典地牢`（支持 `?mode=daily` 每日同局），点击「铸骰入塔」即进入第 1 层实战，点选或拖曳骰子放入高亮插槽即可结算。
- **明确不做（Non-Goals）**：不做倒计时催促、不做隐藏敌人来伤、不做锁骰死局（锁定骰既可牺牲另一颗骰解封，也可支付 3 HP 强制解封，杜绝软锁）。

## 核心规则与数值设计

- **核心循环与唯一高频动词**：掷骰 → 将象牙骰点选或拖曳进技能槽触发攻/防/控/异常（`1–6` 选骰、`H` 提示、`L` 释放极限爆发）→ 结束回合结算护甲/敌攻/状态 → 战后选技能或遗物 → 营火回血/锻造并永久 `+1` 骰 → 第 9 层击破首领。
- **三英雄与极限爆发**：
  - `ironclad` 铁壁剑士（`48 HP`，初始 3 骰成长至 5 骰）；
  - `starflame` 星焰术士（`40 HP`，4→6 骰）；
  - `shadowstep` 影袭刺客（`42 HP`，4→6 骰）；
  - 英雄独立蓄能条满 `100%` 后可零骰释放专属极限技（`L`）。
- **技能槽、遗物与状态**：
  - 20 个可锻造为 `+` 强化版的技能（场上最多装配 6 个），涵盖 6 类插槽约束：`any`、`even`、`odd`、`max3`、`min4`、`countdown`；
  - 12 件遗物（如 `brass_luck` 将 1 点转为 6 点、`echo_ring` 回合末保留 50% 护甲等）；
  - 异常状态：护甲（Armor）、灼烧（Burn，穿甲且每回合 `-1`）、剧毒（Poison，穿甲不衰减）、霜冻（Frost，敌攻 `-30%` 且每回合 `-1`）、锁骰（Locked Dice）。
- **九层三幕结构**：1/4 层常规遭遇、2/5/7 层精英必掉遗物、3/6/8 层营火（休整 `+35%` 最大生命 或 锻造 `+` 技能，离开 3/6 层永久 `+1` 骰）、第 9 层首领「黑曜熔炉领主」（`96 HP`，`≤50%` 进二阶段）；胜负判定为击破第 9 层首领 vs `hp <= 0`。

## 交互状态机与多端视口预算

- **状态流转**：`phase: 'title' | 'combat' | 'reward' | 'campfire' | 'victory' | 'gameover'`；结束回合前由 `forecastTurn()` 预测敌方致死打击，触发 `#df-end-btn.is-lethal` 红脉动防误点。
- **操控映射**：支持「点骰再点槽」与「指针拖曳（带 `#df-drag-ghost` 浮影）」双路径；键盘 `1–6` 选骰、`H` 战术推荐、`L` 极限爆发、`E`/`Enter` 结束回合、`M` 静音、`?` 规则、`Esc` 取消选择/关弹窗。
- **多端视口预算**：无 `mobile-pages` 分页；`360×640` 竖屏为上祭坛画布 + 中技能槽 + 下骰盘与结束按钮，`640×360` 横屏与 `1366×768` 桌面端采用左右分栏，保证骰盘、敌人意图与技能约束标签同屏可读。
- **横屏与全屏**：开屏 `#df-title-overlay` 配置 `data-screen-slot="overlay-corner"`，局内顶栏配置 `data-screen-slot`，由 [共享移动控屏模块](../../shared/mobile.js) 单入口托管。

## 美术与音频规范

- **视觉语言与配色**：黑曜虚空底（`--bg-void: #090d14`）、黄铜金（`--brass: #e2a84b`）、冰蓝护甲（`--ice: #38bdf8`）、翡翠剧毒（`--teal: #2dd4bf`）、焰橙灼烧（`--ember: #fb923c`）、猩红威胁（`--crimson: #f43f5e`）与象牙骰面（`--ivory: #f7f1e3`）；顶部 [祭坛画布舞台](js/arena-stage.js) 以 Canvas 2D 绘制英雄与敌人剪影粒子，下方采用 3×3 纯 CSS 点阵象牙骰。
- **动效反馈**：掷骰弹跳、插槽磁吸高亮、受击浮字、致死按钮脉冲与通关联动 [庆祝动效](../../shared/celebrate.js)；遵循 `prefers-reduced-motion`。
- **音频规格**：[音频模块](js/audio.js)（`DiceForgeAudio extends Synth`，`gain: 0.55`）合成 17 种木盘掷骰、锁骰碎裂、锻造打铁、极限爆发与胜负音效，`M` 或静音键开关。

## 程序架构与数据契约

- **模块边界**：[静态配置](js/data.js)（3 英雄、20 技能、12 遗物、9 层敌人与首领）→ [纯逻辑引擎](js/engine.js)（掷骰、插槽校验、战斗结算、`forecastTurn`、推荐算法）→ [祭坛画布](js/arena-stage.js) → [音频](js/audio.js) → [入口控制器](js/app.js)。
- **共享依赖**：`shared/app-kit.js`、`shared/celebrate.js`、`shared/fx.css`、`shared/game-storage.js`、`shared/mobile.css`、`shared/mobile.js`、`shared/rng.js`、`shared/synth.js`、`shared/ui.css`。
- **持久化与离线**：存储键 `dice_forge_v1`（最高层、胜场、最高单回合伤害、每日印章），接入 [作品库战绩备份](../../portal/js/portal-records.js)；不限时回合制不申请屏幕常亮；[离线清单](sw.js)（`dice-forge-v23`）预缓存全部资源，`manifest.webmanifest` 为 `fullscreen` + `landscape`。

## 测试矩阵与验收边界

- **自动化单测**：运行 `node --test games/dice-forge/tests/dice-forge.test.js`（10 项测试，覆盖三英雄、20 技能与 `+` 锻造、6 类插槽约束、12 遗物、锁骰防软锁、异常穿甲与致死预报、9 层首领二阶段与每日确定性）。
- **浏览器端到端回归**：运行 `CHECK_WORK=dice-forge npm run test:pages`，验证 `#df-start-btn` 开局、首屏与战局布局、单入口控屏及离线重载。
- **需真机复核项**：小屏触屏拖曳 `#df-drag-ghost` 与滚动手势的防冲突手感、物理横竖屏旋转布局。
