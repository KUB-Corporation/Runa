(() => {
  const toast = document.getElementById("toast");
  const forceSyncBtn = document.getElementById("forceSyncBtn");
  const testNotifyBtn = document.getElementById("testNotifyBtn");
  const diagLastSync = document.getElementById("diagLastSync");
  const diagVersion = document.getElementById("diagVersion");
  let toastTimer = 0;

  function showToast(message) {
    if (!toast) return;
    toast.textContent = message;
    toast.classList.add("show");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toast.classList.remove("show");
    }, 2300);
  }

  if (diagVersion) {
    diagVersion.textContent = window.RUNA_CONFIG?.APP_VERSION || "1.1.0";
  }

  const settingsConfig = [
    {
      id: "notifyScheduleToggle",
      storageKey: "runa.notifyScheduleEnabled",
      nativeGet: "isScheduleNotifyEnabled",
      nativeSet: "setScheduleNotifyEnabled",
      onMessage: "Сповіщення про зміни графіка увімкнено",
      offMessage: "Сповіщення про зміни графіка вимкнено"
    },
    {
      id: "notifyPowerEventsToggle",
      storageKey: "runa.notifyPowerEventsEnabled",
      nativeGet: "isPowerEventNotifyEnabled",
      nativeSet: "setPowerEventNotifyEnabled",
      onMessage: "Сповіщення про світло увімкнено",
      offMessage: "Сповіщення про світло вимкнено"
    },
    {
      id: "warn15MinToggle",
      storageKey: "runa.warn15MinEnabled",
      nativeGet: "isWarn15MinEnabled",
      nativeSet: "setWarn15MinEnabled",
      onMessage: "Попередження за 15 хв увімкнено",
      offMessage: "Попередження за 15 хв вимкнено"
    }
  ];

  for (const cfg of settingsConfig) {
    const toggle = document.getElementById(cfg.id);
    if (!toggle) continue;

    let initialEnabled = true;
    try {
      const nativeGetter = window.RunaNative?.[cfg.nativeGet];
      if (typeof nativeGetter === "function") {
        initialEnabled = Boolean(nativeGetter.call(window.RunaNative));
        localStorage.setItem(cfg.storageKey, String(initialEnabled));
      } else {
        initialEnabled = localStorage.getItem(cfg.storageKey) !== "false";
      }
    } catch {
      initialEnabled = true;
    }
    toggle.checked = initialEnabled;

    toggle.addEventListener("change", (event) => {
      const enabled = event.currentTarget.checked;
      try {
        localStorage.setItem(cfg.storageKey, String(enabled));
      } catch {
        // Local storage is optional in restricted WebViews.
      }
      try {
        const nativeSetter = window.RunaNative?.[cfg.nativeSet];
        if (typeof nativeSetter === "function") {
          nativeSetter.call(window.RunaNative, enabled);
        }
        if (enabled && typeof window.RunaNative?.requestNotificationPermission === "function") {
          window.RunaNative.requestNotificationPermission();
        }
      } catch {
        // Ignore native bridge errors.
      }
      showToast(enabled ? cfg.onMessage : cfg.offMessage);
    });
  }

  if (forceSyncBtn) {
    forceSyncBtn.addEventListener("click", () => {
      try {
        if (typeof window.RunaNative?.forceSyncNow === "function") {
          window.RunaNative.forceSyncNow();
        } else {
          window.RunaNative?.refreshStatus?.();
        }
      } catch {
        // Ignore bridge errors.
      }
      window.dispatchEvent(new CustomEvent("runa:refresh", { detail: { manual: true } }));
    });
  }

  if (testNotifyBtn) {
    testNotifyBtn.addEventListener("click", async () => {
      try {
        if (typeof window.RunaNative?.sendTestNotification === "function") {
          window.RunaNative.sendTestNotification();
          showToast("Тестове сповіщення надіслано");
          return;
        }
        if (typeof window.Notification === "function") {
          let permission = window.Notification.permission;
          if (permission === "default") {
            permission = await window.Notification.requestPermission();
          }
          if (permission === "granted") {
            new window.Notification("Runa · Тестове сповіщення", {
              body: "Система сповіщень працює коректно.",
              icon: "icon/logo.png"
            });
            showToast("Тестове сповіщення надіслано");
            return;
          }
        }
      } catch {
        // Fall back to toast below.
      }
      showToast("Тестове сповіщення: система готова");
    });
  }

  window.addEventListener("runa:sync-meta", (event) => {
    if (!diagLastSync) return;
    const text = event.detail?.lastSyncText;
    if (text) diagLastSync.textContent = text;
  });
})();
