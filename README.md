# Web 游戏与应用工坊

零构建（Zero-Build）、纯客户端原生 ES6+ Modules 的个人 Web 作品集，通过 GitHub Pages 直接静态发布。

## 🎯 线上作品

### ⚔️ 网页小游戏

#### 一闪 · ISSEN（games/issen）
- **核心玩法**: 子弹时间瞬斩动作肉鸽 — 按住进入凝滞时间瞄准，松手全屏瞬斩破阵，击杀或劈开弹幕即刻刷新冲刺。
- **特色机制**:
  - 浮世绘 / 水墨月夜禅庭动态场景：八段物理飘带、风行落叶尾流、真实 `ctx.clip()` 断面裁切与黑泽明逆光斩杀定格
  - **完美居合**时机判定（`0.26s–0.62s` 增宽剑路并加成得分）、5 类特色敌人（浪人 / 火铳 / 铁甲正盾 / 双生共鸣 / 分裂火丸）与每五阵镇岳鬼面 Boss 战
  - 12 道改写手感与构建路线的「剑意」构筑（幻影残心、流金雷链、明镜居合、御弹风暴等）
  - **墨金 / 宣纸**双主题切换、零依赖 WebAudio 夜风低通滤波与拍子木 / 居合连斩音效与确定性「每日一闪」挑战
- **访问**: [games/issen/](./games/issen/)

#### 星核竞技场 · 5v5 峡谷攻防（games/star-core-arena）
- **核心玩法**: 10 位五大职业机甲英雄在 2800×2800 对称方阵峡谷展开 5v5 对战，护塔破晶、争夺双 Buff 与暴君主宰，支持单人 AI 与 2–10 人 WebRTC 联机。
- **架构标准**: 单向分层 ES6+ 模块、CSS Cascade Layers (`@layer`) 样式体系、`EXT_MAGIC` 二进制状态同步与 100% 作用域 PWA 离线预缓存。
- **移动端构建**: 支持 Capacitor 8 自动打包为 Android APK 与 iOS 安装包，见 [`apps/star-core-arena-mobile/`](./apps/star-core-arena-mobile/) 与 [GitHub Releases](https://github.com/jacen789/jacen789.github.io/releases)。
- **访问**: [games/star-core-arena/](./games/star-core-arena/)

### 📱 PWA 工具

#### 实景相机 · TrueView（camera-pwa）
- **功能**: 纯净极简的本地隐私相机 PWA，默认输出他人眼中真实的非镜像视角，支持前后镜头切换、构图辅助线与三档胶片色调，所有拍照在本地完成不经服务器，配备作用域 Service Worker 离线支持与无障碍焦点导航。
- **访问**: [camera-pwa/](./camera-pwa/)

## 🚀 项目结构

```text
├── .nojekyll                   # GitHub Pages 静态资源直出标识
├── .github/workflows/          # Android / iOS 自动打包发布流
├── AGENTS.md                   # AI 编程助手开发与规范指南
├── CLAUDE.md                   # AGENTS.md 引用指针
├── 404.html                    # 深度自适应 404 恢复页
├── index.html                  # 主站门户（内置《一闪》实时交互试斩试玩）
├── manifest.webmanifest        # 根工坊 Manifest
├── package.json                # Node 原生单元测试入口（npm test）
├── README.md
├── apps/star-core-arena-mobile # Capacitor 8 移动端打包工程
├── css/portal.css              # 主站样式
├── icons/icon.svg              # 主站图标
├── js/portal.js                # 门户交互脚本
├── tests/repo-integrity.test.js # 全仓规范、DAG 依赖、SW 覆盖与零构建自检测试
├── camera-pwa/                 # 实景相机 PWA（含单元测试）
└── games/
    ├── issen/                  # 一闪 · ISSEN（模块化子弹时间瞬斩肉鸽，含单元测试）
    └── star-core-arena/        # 星核竞技场 v95（5v5 MOBA，含引擎/联机/UI/重设计单元测试）
```

## 🛠️ 本地运行与测试

```bash
python3 -m http.server 8765
npm test
```

## 📄 许可证

MIT License
