# ChatRooms for Android

A Capacitor app that opens the live ChatRooms web app (`https://proelectriccoder.pages.dev/Projects/Chat/App/`) in a native shell. Deploying the website updates the app, so the APK only needs rebuilding for native changes.

## Get the APK
1. GitHub, **Actions**, **ChatRooms Android APK**, **Run workflow**.
2. When it finishes, the build appears under **Releases** as `ChatRooms.apk` (also `ChatRooms-<version>.apk`).
3. Open the file on the phone and allow installs from that source when asked.

## Signed releases (do this once)
Without secrets the workflow builds a debug-signed APK. It installs, but a build signed with a different key cannot update it. To sign every build with the same key:

```
keytool -genkeypair -v -keystore chatrooms-release.keystore -alias chatrooms -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 chatrooms-release.keystore
```

Add repository secrets: `ANDROID_KEYSTORE_BASE64` (the base64 output), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` (`chatrooms`), `ANDROID_KEY_PASSWORD`. Keep the keystore file somewhere safe and never commit it: losing it means users must uninstall to update.

## Local build
```
cd Projects/Chat/Android
npm ci && npx cap sync android
cd android && ./gradlew assembleDebug     # needs JDK 21 and the Android SDK
```

## Known limits of this first version
- **Google and GitHub sign-in:** ProAccount uses `signInWithPopup`. Google blocks OAuth inside embedded WebViews, so use email sign-in until a native Google sign-in plugin is added.
- **Notifications:** the web app uses browser Web Push, which Android WebView does not support. Messages arrive while the app is open; background alerts need FCM (a native follow-up).
- **Calls:** microphone and camera permissions are declared. Android asks the first time a call starts.
