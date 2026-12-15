# FixNow — Android APK & Firebase Integration Guide

## 1. Environment Limitations
Google AI Studio runs a web/Node container and does **not** directly compile Android Gradle projects or output a finished `.apk` file. All C++17 DSA sources (`cpp_dsa/`), JNI native bridges (`android_bridge/jni/`), Capacitor Kotlin plugin (`android_bridge/android/FixNowDsaPlugin.kt`), and `capacitor.config.ts` are prepared in this workspace so you can build the APK locally in Android Studio.

---

## 2. Building the Android APK with Capacitor & Android NDK

### Prerequisites
- Node.js 20+
- Android Studio (with Android SDK + NDK + CMake installed via SDK Manager)

### Step-by-step Setup
1. **Install Capacitor & generate the Android project:**
   ```bash
   npm install @capacitor/core @capacitor/cli @capacitor/android
   npm run build
   npx cap add android
   ```
2. **Copy the Capacitor Kotlin plugin into the generated Android module:**
   - Copy `android_bridge/android/FixNowDsaPlugin.kt` into `android/app/src/main/java/pk/fixnow/app/FixNowDsaPlugin.kt`.
   - Register `FixNowDsaPlugin::class.java` in `MainActivity.kt` (`registerPlugin(FixNowDsaPlugin::class.java)`).
3. **Link the C++ DSA NDK build in `android/app/build.gradle`:**
   ```groovy
   android {
       defaultConfig {
           externalNativeBuild {
               cmake {
                   cppFlags "-std=c++17"
               }
           }
       }
       externalNativeBuild {
           cmake {
               path file("../../android_bridge/jni/CMakeLists.txt")
           }
       }
   }
   ```
4. **Sync and Build APK:**
   ```bash
   npm run build
   npx cap sync android
   npx cap open android
   ```
   Inside Android Studio, choose **Build → Build Bundle(s) / APK(s) → Build APK(s)** (or run `cd android && ./gradlew assembleDebug`).

---

## 3. Future Firebase Migration Path
The persistence layer (`src/services/storageRepository.ts`) stores structured collections (`users`, `requests`, `assignments`, `history`, `notifications`, `adminActions`) ready to swap with Cloud Firestore collections + Firebase Authentication without altering the UI screens or the C++ DSA engine.
