import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const androidAppDir = path.join(root, 'android', 'app');
const javaPkgDir = path.join(androidAppDir, 'src', 'main', 'java', 'pk', 'fixnow', 'app');
const manifestPath = path.join(androidAppDir, 'src', 'main', 'AndroidManifest.xml');
const buildGradlePath = path.join(androidAppDir, 'build.gradle');
const mainActivityPath = path.join(javaPkgDir, 'MainActivity.kt');
const googleServicesPath = path.join(androidAppDir, 'google-services.json');

if (!fs.existsSync(androidAppDir)) {
  console.error('[FixNow] android/app directory not found. Run "npx cap add android" first.');
  process.exit(1);
}

fs.mkdirSync(javaPkgDir, { recursive: true });

// 1. Copy Capacitor C++17 DSA Plugin
const dsaSrc = path.join(root, 'android_bridge', 'android', 'FixNowDsaPlugin.kt');
const dsaDest = path.join(javaPkgDir, 'FixNowDsaPlugin.kt');
if (fs.existsSync(dsaSrc)) {
  fs.copyFileSync(dsaSrc, dsaDest);
  console.log('[FixNow] Copied FixNowDsaPlugin.kt');
}

// 2. Copy Capacitor FCM Push Plugin only when google-services.json is provided
const hasGoogleServices = fs.existsSync(googleServicesPath);
const pushSrc = path.join(root, 'android_bridge', 'android', 'FixNowPushPlugin.kt');
const pushDest = path.join(javaPkgDir, 'FixNowPushPlugin.kt');
if (hasGoogleServices && fs.existsSync(pushSrc)) {
  fs.copyFileSync(pushSrc, pushDest);
  console.log('[FixNow] Copied FixNowPushPlugin.kt (google-services.json detected)');
}

// 3. Patch MainActivity.kt to register native plugins
if (fs.existsSync(mainActivityPath)) {
  let mainActivity = fs.readFileSync(mainActivityPath, 'utf8');
  if (!mainActivity.includes('import android.os.Bundle')) {
    mainActivity = mainActivity.replace(
      'import com.getcapacitor.BridgeActivity',
      'import android.os.Bundle\nimport com.getcapacitor.BridgeActivity'
    );
  }
  const registerLines = ['registerPlugin(FixNowDsaPlugin::class.java)'];
  if (hasGoogleServices) {
    registerLines.push('registerPlugin(FixNowPushPlugin::class.java)');
  }

  if (!mainActivity.includes('FixNowDsaPlugin')) {
    if (mainActivity.includes('override fun onCreate(')) {
      mainActivity = mainActivity.replace(
        'super.onCreate(savedInstanceState)',
        `${registerLines.join('\n        ')}\n        super.onCreate(savedInstanceState)`
      );
    } else {
      mainActivity = mainActivity.replace(
        /class MainActivity\s*:\s*BridgeActivity\(\)\s*\{?\s*\}?/,
        `class MainActivity : BridgeActivity() {\n    override fun onCreate(savedInstanceState: Bundle?) {\n        ${registerLines.join('\n        ')}\n        super.onCreate(savedInstanceState)\n    }\n}`
      );
    }
    fs.writeFileSync(mainActivityPath, mainActivity, 'utf8');
    console.log('[FixNow] Registered FixNow plugins in MainActivity.kt');
  }
}

// 4. Patch AndroidManifest.xml with Geolocation & Internet permissions
if (fs.existsSync(manifestPath)) {
  let manifest = fs.readFileSync(manifestPath, 'utf8');
  const requiredPermissions = [
    '<uses-permission android:name="android.permission.INTERNET" />',
    '<uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />',
    '<uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />',
    '<uses-permission android:name="android.permission.POST_NOTIFICATIONS" />',
  ];

  for (const perm of requiredPermissions) {
    const permName = perm.match(/android:name="([^"]+)"/)?.[1];
    if (permName && !manifest.includes(permName)) {
      manifest = manifest.replace('<application', `${perm}\n    <application`);
    }
  }
  fs.writeFileSync(manifestPath, manifest, 'utf8');
  console.log('[FixNow] Verified AndroidManifest.xml permissions');
}

// 5. Patch android/app/build.gradle for C++17 NDK JNI CMakeLists.txt
if (fs.existsSync(buildGradlePath)) {
  let gradle = fs.readFileSync(buildGradlePath, 'utf8');
  if (!gradle.includes('android_bridge/jni/CMakeLists.txt')) {
    const cmakeBlock = `
    externalNativeBuild {
        cmake {
            path file("../../android_bridge/jni/CMakeLists.txt")
        }
    }
`;
    gradle = gradle.replace(
      /(android\s*\{)/,
      `$1${cmakeBlock}`
    );
    gradle = gradle.replace(
      /(defaultConfig\s*\{)/,
      `$1\n        externalNativeBuild {\n            cmake {\n                cppFlags "-std=c++17"\n            }\n        }`
    );
    fs.writeFileSync(buildGradlePath, gradle, 'utf8');
    console.log('[FixNow] Linked android_bridge/jni/CMakeLists.txt in app/build.gradle');
  }
}
