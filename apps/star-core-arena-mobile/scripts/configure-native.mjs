import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readGameVersion } from './sync-web.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const MOBILE_ROOT = path.resolve(__dirname, '..');

function replaceOrThrow(content, pattern, replacement, label) {
  const hasMatch = typeof pattern === 'string'
    ? content.includes(pattern)
    : new RegExp(pattern.source, pattern.flags.replace('g', '')).test(content);
  if (!hasMatch) {
    throw new Error(`[configure-native] Failed to match expected pattern for ${label}`);
  }
  return content.replace(pattern, replacement);
}

function configureAndroid(appVersion) {
  const androidDir = path.join(MOBILE_ROOT, 'android');
  if (!fs.existsSync(androidDir)) {
    throw new Error(`Android platform directory not found at ${androidDir}`);
  }

  const versionCode = Number.parseInt(appVersion, 10);
  if (!Number.isFinite(versionCode) || versionCode <= 0) {
    throw new Error(`Invalid numeric APP_VERSION for Android versionCode: "${appVersion}"`);
  }
  const versionName = `1.0.${versionCode}`;

  // 1. AndroidManifest.xml: enforce landscape orientation, hardware acceleration, INTERNET permission
  const manifestPath = path.join(androidDir, 'app', 'src', 'main', 'AndroidManifest.xml');
  let manifest = fs.readFileSync(manifestPath, 'utf8');

  if (!manifest.includes('android.permission.INTERNET')) {
    manifest = replaceOrThrow(
      manifest,
      /<\/manifest>/,
      '    <uses-permission android:name="android.permission.INTERNET" />\n</manifest>',
      'AndroidManifest INTERNET permission anchor'
    );
  }

  if (!manifest.includes('android:hardwareAccelerated=')) {
    manifest = replaceOrThrow(
      manifest,
      /<application\b/,
      '<application\n        android:hardwareAccelerated="true"',
      'AndroidManifest <application> hardwareAccelerated'
    );
  }

  if (manifest.includes('android:screenOrientation=')) {
    manifest = replaceOrThrow(
      manifest,
      /android:screenOrientation="[^"]*"/,
      'android:screenOrientation="sensorLandscape"',
      'AndroidManifest screenOrientation update'
    );
  } else {
    manifest = replaceOrThrow(
      manifest,
      /<activity\b/,
      '<activity\n            android:screenOrientation="sensorLandscape"',
      'AndroidManifest <activity> screenOrientation'
    );
  }

  fs.writeFileSync(manifestPath, manifest, 'utf8');

  // 2. MainActivity.java: immersive fullscreen, edge-to-edge cutout support, keep screen on, dark window backdrop
  const javaDir = path.join(androidDir, 'app', 'src', 'main', 'java', 'io', 'github', 'jacen789', 'starcorearena');
  const mainActivityJava = path.join(javaDir, 'MainActivity.java');
  const mainActivityContent = `package io.github.jacen789.starcorearena;

import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.Window;
import android.view.WindowManager;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        applyImmersiveArenaWindow();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            applyImmersiveArenaWindow();
        }
    }

    private void applyImmersiveArenaWindow() {
        Window window = getWindow();
        if (window == null) return;

        window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        window.getDecorView().setBackgroundColor(Color.parseColor("#070c14"));

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = window.getAttributes();
            lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            window.setAttributes(lp);
        }

        WindowCompat.setDecorFitsSystemWindows(window, false);
        WindowInsetsControllerCompat controller =
            WindowCompat.getInsetsController(window, window.getDecorView());
        if (controller != null) {
            controller.setSystemBarsBehavior(
                WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
            );
            controller.hide(WindowInsetsCompat.Type.systemBars());
        }
    }
}
`;
  fs.mkdirSync(javaDir, { recursive: true });
  fs.writeFileSync(mainActivityJava, mainActivityContent, 'utf8');

  // 3. app/build.gradle: versionCode, versionName, and optional release keystore signing from env
  const buildGradlePath = path.join(androidDir, 'app', 'build.gradle');
  let buildGradle = fs.readFileSync(buildGradlePath, 'utf8');
  buildGradle = replaceOrThrow(buildGradle, /versionCode\s+\d+/, `versionCode ${versionCode}`, 'build.gradle versionCode');
  buildGradle = replaceOrThrow(buildGradle, /versionName\s+"[^"]*"/, `versionName "${versionName}"`, 'build.gradle versionName');

  if (!buildGradle.includes('ANDROID_KEYSTORE_PATH')) {
    const signingBlock = `    signingConfigs {
        release {
            def ksPath = System.getenv("ANDROID_KEYSTORE_PATH")
            if (ksPath != null && !ksPath.trim().isEmpty()) {
                storeFile file(ksPath)
                storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
                keyAlias System.getenv("ANDROID_KEY_ALIAS")
                keyPassword System.getenv("ANDROID_KEY_PASSWORD")
            }
        }
    }
    buildTypes {`;
    buildGradle = replaceOrThrow(buildGradle, /\s*buildTypes\s*\{/, `\n${signingBlock}`, 'build.gradle buildTypes');
    buildGradle = replaceOrThrow(
      buildGradle,
      /(release\s*\{[\s\S]*?minifyEnabled\s+\w+)/,
      `$1\n            if (System.getenv("ANDROID_KEYSTORE_PATH")) {\n                signingConfig signingConfigs.release\n            }`,
      'build.gradle release signingConfig'
    );
  }
  fs.writeFileSync(buildGradlePath, buildGradle, 'utf8');

  // 4. styles.xml / colors.xml: ensure dark #070c14 window background & fullscreen theme
  const stylesPath = path.join(androidDir, 'app', 'src', 'main', 'res', 'values', 'styles.xml');
  if (fs.existsSync(stylesPath)) {
    let styles = fs.readFileSync(stylesPath, 'utf8');
    if (!styles.includes('android:windowBackground')) {
      styles = styles.replace(
        /(<style\s+name="AppTheme\.NoActionBarLaunch"[^>]*>)/,
        '$1\n        <item name="android:windowBackground">#070c14</item>\n        <item name="android:windowFullscreen">true</item>'
      );
      styles = styles.replace(
        /(<style\s+name="AppTheme\.NoActionBar"[^>]*>)/,
        '$1\n        <item name="android:windowBackground">#070c14</item>\n        <item name="android:windowFullscreen">true</item>'
      );
      fs.writeFileSync(stylesPath, styles, 'utf8');
    }
  }

  console.log(`[configure-native] Configured Android (versionCode=${versionCode}, versionName=${versionName})`);
}

function setPlistKey(plist, key, valueXml) {
  const escapedKey = key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(
    `(<key>${escapedKey}<\\/key>\\s*)(?:<true\\s*\\/>|<false\\s*\\/>|<([A-Za-z0-9_-]+)>([\\s\\S]*?)<\\/\\2>)`
  );
  if (re.test(plist)) {
    return plist.replace(re, `$1${valueXml}`);
  }
  return replaceOrThrow(
    plist,
    /<\/dict>\s*<\/plist>/,
    `\t<key>${key}</key>\n\t${valueXml}\n</dict>\n</plist>`,
    `Info.plist insert key ${key}`
  );
}

function configureIos(appVersion) {
  const iosDir = path.join(MOBILE_ROOT, 'ios');
  if (!fs.existsSync(iosDir)) {
    throw new Error(`iOS platform directory not found at ${iosDir}`);
  }

  const versionBuild = Number.parseInt(appVersion, 10);
  if (!Number.isFinite(versionBuild) || versionBuild <= 0) {
    throw new Error(`Invalid numeric APP_VERSION for iOS CFBundleVersion: "${appVersion}"`);
  }
  const versionShort = `1.0.${versionBuild}`;

  // 1. Info.plist: display name, version, landscape-only orientations, hidden status bar, full screen
  const infoPlistPath = path.join(iosDir, 'App', 'App', 'Info.plist');
  let plist = fs.readFileSync(infoPlistPath, 'utf8');

  const landscapeArray = `<array>
\t\t<string>UIInterfaceOrientationLandscapeLeft</string>
\t\t<string>UIInterfaceOrientationLandscapeRight</string>
\t</array>`;

  plist = setPlistKey(plist, 'CFBundleDisplayName', '<string>星核竞技场</string>');
  plist = setPlistKey(plist, 'CFBundleShortVersionString', `<string>${versionShort}</string>`);
  plist = setPlistKey(plist, 'CFBundleVersion', `<string>${versionBuild}</string>`);
  plist = setPlistKey(plist, 'UISupportedInterfaceOrientations', landscapeArray);
  plist = setPlistKey(plist, 'UISupportedInterfaceOrientations~ipad', landscapeArray);
  plist = setPlistKey(plist, 'UIStatusBarHidden', '<true/>');
  plist = setPlistKey(plist, 'UIViewControllerBasedStatusBarAppearance', '<false/>');
  plist = setPlistKey(plist, 'UIRequiresFullScreen', '<true/>');

  fs.writeFileSync(infoPlistPath, plist, 'utf8');

  // 2. AppDelegate.swift & SceneDelegate.swift: keep screen awake + dark window background
  const appDelegatePath = path.join(iosDir, 'App', 'App', 'AppDelegate.swift');
  if (fs.existsSync(appDelegatePath)) {
    let swift = fs.readFileSync(appDelegatePath, 'utf8');
    if (!swift.includes('isIdleTimerDisabled')) {
      swift = swift.replace(
        /func\s+application\([^)]*didFinishLaunchingWithOptions[\s\S]*?\)\s*->\s*Bool\s*\{/,
        (match) =>
          `${match}\n        UIApplication.shared.isIdleTimerDisabled = true\n        window?.backgroundColor = UIColor(red: 7.0/255.0, green: 12.0/255.0, blue: 20.0/255.0, alpha: 1.0)`
      );
      fs.writeFileSync(appDelegatePath, swift, 'utf8');
    }
  }

  const sceneDelegatePath = path.join(iosDir, 'App', 'App', 'SceneDelegate.swift');
  if (fs.existsSync(sceneDelegatePath)) {
    let sceneSwift = fs.readFileSync(sceneDelegatePath, 'utf8');
    if (!sceneSwift.includes('Orbital Titanium')) {
      sceneSwift = sceneSwift.replace(
        /window\?\.makeKeyAndVisible\(\)/,
        'window?.backgroundColor = UIColor(red: 7.0/255.0, green: 12.0/255.0, blue: 20.0/255.0, alpha: 1.0) // Orbital Titanium\n        window?.makeKeyAndVisible()'
      );
      fs.writeFileSync(sceneDelegatePath, sceneSwift, 'utf8');
    }
  }

  // 3. LaunchScreen.storyboard: dark Orbital Titanium background instead of white
  const launchStoryboardPath = path.join(iosDir, 'App', 'App', 'Base.lproj', 'LaunchScreen.storyboard');
  if (fs.existsSync(launchStoryboardPath)) {
    let sb = fs.readFileSync(launchStoryboardPath, 'utf8');
    sb = sb.replace(
      /<color key="backgroundColor" systemColor="systemBackgroundColor"\/>/,
      '<color key="backgroundColor" red="0.02745" green="0.04706" blue="0.07843" alpha="1" colorSpace="custom" customColorSpace="sRGB"/>'
    );
    fs.writeFileSync(launchStoryboardPath, sb, 'utf8');
  }

  console.log(`[configure-native] Configured iOS (CFBundleShortVersionString=${versionShort}, CFBundleVersion=${versionBuild})`);
}

const platform = process.argv[2];
const version = readGameVersion();

if (platform === 'android') {
  configureAndroid(version);
} else if (platform === 'ios') {
  configureIos(version);
} else {
  console.error('Usage: node scripts/configure-native.mjs <android|ios>');
  process.exit(1);
}
