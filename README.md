# Runa Hybrid

Runa is a hybrid web and Android application. The web app is served from
`app/www`, while the Capacitor Android project is maintained in `app/android`.

GitHub Pages publishes `app/www`. The Android workflow installs the app
dependencies, synchronizes the web assets and Capacitor plugins, then builds
and publishes a release APK.

## Android build

From the `app` directory:

```sh
npm ci
npx cap copy android
npx cap update android
```

Then build the release APK from `app/android` with `./gradlew assembleRelease`.
