# Runa design preview

Runa is currently a lightweight static design stand for testing the mobile interface.

## Preview

Push changes to `main` to update GitHub Pages:

- https://kub-corporation.github.io/Runa/

GitHub Actions also builds a debug APK that opens the published GitHub Pages URL:

- Open the repository Actions tab.
- Run or wait for **Build Runa preview APK**.
- Download `Runa-preview-apk/app-debug.apk` from the workflow artifact.

## Structure

- `index.html` - static entry point.
- `css/` - reset, variables and UI modules.
- `js/` - header and card interactions.
- `icon/` - shared logo assets.
- `android/` - minimal WebView wrapper for design preview APK builds.
- `.github/workflows/pages.yml` - GitHub Pages deployment.
- `.github/workflows/android-apk.yml` - debug APK build.

## Next stage

Before converting Runa into the full app format used by `KUB-Corporation/svitlo`:

1. Move static frontend files to `app/www/`.
2. Introduce a reproducible JavaScript build only if needed.
3. Replace the temporary URL-only WebView with local bundled assets.
4. Add Capacitor configuration and Android project generation.
5. Add app icons, splash screen, native settings and required Android permissions.
6. Add data loading and business logic only after the design and interaction contracts are stable.
