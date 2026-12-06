window.RUNA_CONFIG = Object.freeze({
  STATUS_URL: "https://raw.githubusercontent.com/KUB-Corporation/runa/main/status.json",
  STATUS_URLS: [
    "https://raw.githubusercontent.com/KUB-Corporation/runa/main/status.json",
    "https://kub-corporation.github.io/runa/status.json",
    "./status.json"
  ],
  QUEUE_NAMES: Object.freeze(Array.from({ length: 6 }, (_, index) => [
    `${index + 1}.1`,
    `${index + 1}.2`
  ]).flat()),
  APP_VERSION: "1.1.0",
  RELEASES_URL: "https://github.com/KUB-Corporation/runa/releases/latest"
});
