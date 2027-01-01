import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

const root = process.cwd();
const androidAppDir = path.join(root, 'android', 'app');
const resDir = path.join(androidAppDir, 'src', 'main', 'res');
const manifestPath = path.join(androidAppDir, 'src', 'main', 'AndroidManifest.xml');
const stringsPath = path.join(resDir, 'values', 'strings.xml');
const appGradlePath = path.join(androidAppDir, 'build.gradle');
const iconsSrcDir = path.join(root, 'build-icons');

if (!fs.existsSync(androidAppDir)) {
  console.error('Không tìm thấy thư mục android/app. Hãy chạy `npx cap add android` trước.');
  process.exit(1);
}

// 1. Update strings.xml
if (fs.existsSync(stringsPath)) {
  const xml = `<?xml version='1.0' encoding='utf-8'?>
<resources>
    <string name="app_name">MÁY TÍNH MŨI NÉ</string>
    <string name="title_activity_main">MÁY TÍNH MŨI NÉ</string>
    <string name="package_name">com.maytinhmuine.smarthome</string>
    <string name="custom_url_scheme">com.maytinhmuine.smarthome</string>
</resources>
`;
  fs.writeFileSync(stringsPath, xml, 'utf8');
  console.log('Đã cập nhật strings.xml (MÁY TÍNH MŨI NÉ).');
}

// 2. Patch AndroidManifest.xml (INTERNET, ACCESS_NETWORK_STATE, usesCleartextTraffic)
if (fs.existsSync(manifestPath)) {
  let manifest = fs.readFileSync(manifestPath, 'utf8');

  if (!manifest.includes('android:usesCleartextTraffic')) {
    manifest = manifest.replace(
      '<application',
      '<application\n        android:usesCleartextTraffic="true"'
    );
  }

  for (const perm of [
    'android.permission.INTERNET',
    'android.permission.ACCESS_NETWORK_STATE',
  ]) {
    if (!manifest.includes(perm)) {
      manifest = manifest.replace(
        '</manifest>',
        `    <uses-permission android:name="${perm}" />\n</manifest>`
      );
    }
  }

  if (!manifest.includes('android:scheme="com.maytinhmuine.smarthome"')) {
    manifest = manifest.replace(
      '</activity>',
      `            <intent-filter>
                <action android:name="android.intent.action.VIEW" />
                <category android:name="android.intent.category.DEFAULT" />
                <category android:name="android.intent.category.BROWSABLE" />
                <data android:scheme="com.maytinhmuine.smarthome" android:host="auth" />
            </intent-filter>
        </activity>`
    );
  }

  fs.writeFileSync(manifestPath, manifest, 'utf8');
  console.log('Đã cập nhật AndroidManifest.xml.');
}

// 3. Patch app/build.gradle versionCode & versionName + optional release signing
if (fs.existsSync(appGradlePath)) {
  let gradle = fs.readFileSync(appGradlePath, 'utf8');

  const rawCode = Number.parseInt(
    process.env.ANDROID_VERSION_CODE || process.env.GITHUB_RUN_NUMBER || '1',
    10
  );
  const versionCode = Number.isFinite(rawCode) && rawCode > 0 ? rawCode : 1;

  let pkgVersion = '1.0.0';
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
    if (pkg?.version && pkg.version !== '0.0.0') {
      pkgVersion = String(pkg.version);
    }
  } catch {
    // ignore
  }
  const versionName = (process.env.ANDROID_VERSION_NAME || pkgVersion).replace(/"/g, '');

  gradle = gradle.replace(/versionCode\s+\d+/, `versionCode ${versionCode}`);
  gradle = gradle.replace(/versionName\s+"[^"]*"/, `versionName "${versionName}"`);

  const keystorePath = process.env.ANDROID_KEYSTORE_PATH;

  if (keystorePath && !gradle.includes('signingConfigs')) {
    const signingBlock = `    signingConfigs {
        release {
            storeFile file("${keystorePath.replace(/\\/g, '/')}")
            storePassword System.getenv("ANDROID_KEYSTORE_PASSWORD")
            keyAlias System.getenv("ANDROID_KEY_ALIAS")
            keyPassword System.getenv("ANDROID_KEY_PASSWORD")
        }
    }
    buildTypes {`;
    gradle = gradle.replace(/^\s*buildTypes\s*\{/m, signingBlock);
    gradle = gradle.replace(
      /(release\s*\{)/,
      `$1\n            signingConfig signingConfigs.release`
    );
    console.log('Đã thêm cấu hình ký release APK.');
  }

  fs.writeFileSync(appGradlePath, gradle, 'utf8');
  console.log(`Đã cập nhật build.gradle (versionCode=${versionCode}, versionName=${versionName}).`);
}

// 4. Copy generated app icons if present in build-icons/
if (fs.existsSync(iconsSrcDir)) {
  const densities = ['mdpi', 'hdpi', 'xhdpi', 'xxhdpi', 'xxxhdpi'];
  for (const d of densities) {
    const srcIcon = path.join(iconsSrcDir, `ic_launcher_${d}.png`);
    const destDir = path.join(resDir, `mipmap-${d}`);
    if (fs.existsSync(srcIcon) && fs.existsSync(destDir)) {
      fs.copyFileSync(srcIcon, path.join(destDir, 'ic_launcher.png'));
      fs.copyFileSync(srcIcon, path.join(destDir, 'ic_launcher_round.png'));
      fs.copyFileSync(srcIcon, path.join(destDir, 'ic_launcher_foreground.png'));
    }
  }
  const adaptiveDir = path.join(resDir, 'mipmap-anydpi-v26');
  if (fs.existsSync(adaptiveDir)) {
    fs.rmSync(adaptiveDir, { recursive: true, force: true });
  }
  console.log('Đã chép icon ứng dụng vào res/mipmap-*.');
}
