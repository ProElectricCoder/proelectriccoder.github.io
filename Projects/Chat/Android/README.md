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

## Google sign-in (one-time Firebase setup)
The app signs in with Google natively (Google blocks it inside WebViews) and hands the token to Firebase, so Firebase must know the app and its signing key.
1. Create the signing key above first. Debug builds get a new key every run, so Google sign-in only works with a release-signed build.
2. Get its SHA-1: `keytool -list -v -keystore chatrooms-release.keystore -alias chatrooms` (the `SHA1:` line).
3. Firebase console, project `proelectriccoder`, Project settings, Add app, Android. Package name `io.github.proelectriccoder.chatrooms`, paste the SHA-1.
4. Download `google-services.json`. Either save it as `Projects/Chat/Android/android/app/google-services.json` and commit it (it holds only public client IDs), or paste its contents into a repository secret named `GOOGLE_SERVICES_JSON`.
5. Authentication, Sign-in method: Google must be enabled (it already is for the website).
6. Run the workflow again.

GitHub sign-in is not native yet: it still uses the web popup and may not work inside the app.

## Local build
```
cd Projects/Chat/Android
npm ci && npx cap sync android
cd android && ./gradlew assembleDebug     # needs JDK 21 and the Android SDK
```

## Known limits of this first version
- **Google sign-in:** native, but needs the Firebase setup above. Until then the button says it is not set up; use email sign-in.
- **GitHub sign-in:** still the web popup, which may not work inside the app.
- **Notifications:** background alerts and the incoming-call alert use Firebase Cloud Messaging. They need the Google sign-in Firebase setup above plus the `FCM_SERVICE_ACCOUNT` secret described in `../PUSH.md` ("Android app"). Until then the Settings switch says it could not turn notifications on.
- **Calls:** microphone and camera permissions are declared. Android asks the first time a call starts.
