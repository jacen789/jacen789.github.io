# 星核竞技场 · 移动端打包工程（Android APK & iOS）

本目录通过 **Capacitor 8** 将仓库根目录下的纯静态游戏 [`games/star-core-arena/`](../../games/star-core-arena/) 打包为原生 **Android APK** 与 **iOS** 移动客户端（保持游戏源码目录零构建、GitHub Pages 直出不变）。

## 特性

- **原生全屏横屏**：锁定横向对战视角（`sensorLandscape` / `UIInterfaceOrientationLandscape`），隐藏状态栏与系统导航栏，支持刘海屏安全区与屏幕常亮。
- **离线单人玩法**包括一指指挥和实时 5v5。指挥时每步只需选一条指令，支持撤回和续玩。实时单人局默认开启辅助，点「跟队」就能开始。两种玩法都随安装包提供，无需联网下载资源。
- **跨端扫码联机**：在原生 App 内创建房间时，自动生成线上公开邀请链接（`https://jacen789.github.io/games/star-core-arena/?v=...#room=...`），支持与网页端、Android 与 iOS 好友跨端开黑。

## 云端自动打包（GitHub Actions）

工作流位于 [`.github/workflows/build-star-core-arena-apps.yml`](../../.github/workflows/build-star-core-arena-apps.yml)，每次推送到 `main`（改动游戏或移动打包配置）或手动触发时自动构建并发布到 **GitHub Releases**：

- **Android**：
  - `StarCoreArena-v<版本>-android-debug.apk`（未配置签名 Secret 时的默认可安装 APK）
  - `StarCoreArena-v<版本>-android-release.apk`（配置签名 Secrets 后自动产出正式签名包）
- **iOS**：
  - `StarCoreArena-v<版本>-ios-unsigned.ipa`（Release 真机未签名安装包，可通过 AltStore / Sideloadly / TrollStore 或企业/个人签名工具安装）
  - `StarCoreArena-v<版本>-ios-xcode-project.zip`（完整可编译的 iOS Xcode 工程包，macOS 打开后勾选自己的 Apple ID 签名即可直装真机）

### 可选：配置 Android 正式签名 Secrets

如需输出正式签名 Release APK，可在 GitHub 仓库 `Settings -> Secrets and variables -> Actions` 添加以下 4 个 Secrets：

| Secret 名称 | 说明 |
| :--- | :--- |
| `ANDROID_KEYSTORE_BASE64` | `.jks` / `.keystore` 签名文件经 `base64` 编码后的内容 |
| `ANDROID_KEYSTORE_PASSWORD` | Keystore 密码 |
| `ANDROID_KEY_ALIAS` | 密钥别名（Alias） |
| `ANDROID_KEY_PASSWORD` | 密钥密码 |

## 本地构建

```bash
cd apps/star-core-arena-mobile
npm install

# 准备并构建 Android 调试 APK（需已配置 JDK 21 与 Android SDK 36）
npm run prepare:android
cd android && ./gradlew assembleDebug

# 准备并打开 iOS Xcode 工程（需 macOS + Xcode）
npm run prepare:ios
npx cap open ios
```
