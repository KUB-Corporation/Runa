# Runa Android app

Runa is a native Android WebView app with local schedule synchronization.

## Preview

Push changes to `main` to update GitHub Pages:

- https://kub-corporation.github.io/Runa/

GitHub Actions also builds a debug APK that opens the published GitHub Pages URL:

- Open the repository Actions tab.
- Run or wait for **Build Runa preview APK**.
- Download `Runa-preview.apk` from GitHub Releases or `Runa-preview-apk/app-debug.apk` from the workflow artifact.

## Structure

- `index.html` - static entry point.
- `css/` - reset, variables and UI modules.
- `js/` - header and card interactions.
- `icon/` - shared logo assets.
- `app/www/` - bundled frontend source mirrored into the Android assets.
- `android/` - native Android WebView, WorkManager synchronization and notification resources.
- `status.json` is loaded from `https://kub-corporation.github.io/svitlo/status.json`.
- `.github/workflows/pages.yml` - GitHub Pages deployment.
- `.github/workflows/android-apk.yml` - debug APK build.

## Native behavior

- The app loads bundled frontend files from `android/app/src/main/assets/www`.
- Schedule JSON is loaded from the configured public status endpoint and cached locally.
- Manual refresh updates only the current device and does not send notifications.
- WorkManager checks for schedule changes once per hour and shows a local "графік змінено" notification only when the saved status hash changes.
