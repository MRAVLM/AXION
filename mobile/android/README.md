# AXION mobile (Android)

Android shell for AXION Remote. The app packages the zero-build PWA in `../../remote/` into
a WebView (`file:///android_asset/www/index.html`) and displays it full screen. The PWA's
own connect screen asks for the desktop address and remote token, so the app has no server
URL baked in.

The Gradle build copies `remote/` into `app/src/main/assets/www/` before every build
(`syncWebAssets` task); that folder is generated and not committed.

## Build the APK

Requirements: JDK 17, Android SDK (platform 35, build-tools 35.0.0), Gradle 8.9+.

```bash
cd mobile/android
gradle assembleRelease
# APK: app/build/outputs/apk/release/app-release.apk
```

CI runs the same command in the `android` job of `.github/workflows/ci.yml` and uploads the
APK as `AXION-1.0.0-android.apk` to the GitHub Release.

The release build is signed with the standard local Android debug key in 1.0.0, so it
installs directly on Android 7.0+ devices.
