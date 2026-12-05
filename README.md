<p align="center">
  <img src="icon/logo.png" alt="Runa" width="88" height="88" />
</p>

<h1 align="center">Runa</h1>

<p align="center">
  Автономний вебсервіс та нативний Android-додаток для відстеження погодинних відключень електроенергії в Хмельницькій області (АТ «Хмельницькобленерго»).
</p>

<p align="center">
  <a href="https://github.com/KUB-Corporation/runa/releases/latest">
    <img src="https://img.shields.io/github/v/release/KUB-Corporation/runa?label=APK%20Release&color=DDA35A&style=for-the-badge" alt="Latest APK Release" />
  </a>
  <a href="https://github.com/KUB-Corporation/runa/actions/workflows/update-schedule.yml">
    <img src="https://img.shields.io/github/actions/workflow/status/KUB-Corporation/runa/update-schedule.yml?label=Schedule%20Sync&style=for-the-badge" alt="Schedule Sync Status" />
  </a>
  <a href="https://kub-corporation.github.io/runa/">
    <img src="https://img.shields.io/website?url=https%3A%2F%2Fkub-corporation.github.io%2Fruna%2F&label=Web%20App&up_message=online&style=for-the-badge" alt="Web App Status" />
  </a>
</p>

---

## Завантажити та відкрити

- **Android APK (телефони й планшети):** [Завантажити Runa-latest.apk](https://github.com/KUB-Corporation/runa/releases/latest/download/Runa-latest.apk)
- **Вебверсія (ПК, планшети, смартфони):** [https://kub-corporation.github.io/runa/](https://kub-corporation.github.io/runa/)

---

## Основні можливості

- **Адаптивний інтерфейс для будь-яких екранів:** одноколонковий темний інтерфейс для смартфонів, просторий макет для планшетів (портретний, альбомний і Split-Screen режими) та двоколонковий дашборд для ПК із закріпленою карткою поточного стану й одночасним переглядом розкладу на сьогодні та завтра.
- **Еластичний 24-годинний таймлайн:** безперервна смуга доби без рамок із гарантованою читабельною шириною коротких 1–2-годинних інтервалів, лінією поточного часу в реальному часі та зеленим виділенням часу повернення світла.
- **Автономне оновлення кожні 5 хвилин:** власний скрапер (`scripts/update-schedule.mjs`) напряму отримує дані з `hoe.com.ua`, розпізнає графіки на сьогодні та завтра для всіх 12 підчерг (`1.1`–`6.2`) та оновлює `status.json` лише за реальних змін.
- **Швидкі оновлення на пристроях:** 2-хвилинне опитування й миттєве оновлення у вкладці при поверненні/онлайні, ручне оновлення в один дотик, pull-to-refresh та синхронізація в Android при розблокуванні екрана (`ACTION_USER_PRESENT`), поверненні в додаток і в пікові години `14:00–23:00` за Києвом.
- **Розумні сповіщення Android:**
  - окреме сповіщення про публікацію графіка на завтра;
  - повідомлення про зміни в розкладі з дедуплікацією за хешем;
  - попередження за 15 хвилин до планового вимкнення;
  - сповіщення в момент вимкнення та ввімкнення світла;
  - живий статус-віджет у шторці сповіщень з індикатором залишку часу та таймлайном.

---

## Структура репозиторію

- `index.html`, `css/`, `js/`, `config.js`, `status.json` — вебклієнт (синхронізований з `app/www/` та `android/app/src/main/assets/www/`).
- `scripts/update-schedule.mjs` — автономний Node.js скрапер `hoe.com.ua`.
- `android/` — нативний Android-проєкт (`com.kubcorporation.runa`) із `WorkManager`, `AlarmManager` і `WebView`.
- `.github/workflows/update-schedule.yml` — оновлення `status.json` кожні 5 хв.
- `.github/workflows/pages.yml` — деплой вебверсії з `app/www/` на GitHub Pages.
- `.github/workflows/android-apk.yml` — автоматична збірка `Runa-latest.apk` і публікація в GitHub Releases (`latest`).
