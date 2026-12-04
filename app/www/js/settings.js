(() => {
  const statusToggle = document.getElementById("statusNotificationToggle");
  const reminderGroup = document.getElementById("reminderLeadGroup");
  const quietNightToggle = document.getElementById("quietNightToggle");
  const toast = document.getElementById("toast");

  if (!statusToggle || !reminderGroup || !quietNightToggle) return;

  const STATUS_KEY = "runa.statusNotificationEnabled";
  const REMINDER_KEY = "runa.reminderMinutes";
  const QUIET_NIGHT_KEY = "runa.quietNightEnabled";
  const VALID_MINUTES = new Set([0, 15, 30, 60]);
  const reminderButtons = [...reminderGroup.querySelectorAll(".reminder-option")];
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
  window.runaShowToast = showToast;

  function readSettings() {
    let statusNotificationEnabled = true;
    let reminderMinutes = 15;
    let quietNightEnabled = false;

    try {
      const savedStatus = localStorage.getItem(STATUS_KEY);
      if (savedStatus !== null) {
        statusNotificationEnabled = savedStatus !== "false";
      }

      const savedMinutes = localStorage.getItem(REMINDER_KEY);
      if (savedMinutes !== null && VALID_MINUTES.has(Number(savedMinutes))) {
        reminderMinutes = Number(savedMinutes);
      } else {
        const legacyWarn = localStorage.getItem("runa.warn15MinEnabled")
          ?? localStorage.getItem("svitlo.warn15MinEnabled");
        if (legacyWarn === "false") {
          reminderMinutes = 0;
        }
      }

      quietNightEnabled = localStorage.getItem(QUIET_NIGHT_KEY) === "true";
    } catch {
      // Storage may be restricted in sandboxed WebViews.
    }

    return {
      statusNotificationEnabled,
      reminderMinutes,
      quietNightEnabled
    };
  }

  function saveSettings(settings) {
    try {
      localStorage.setItem(STATUS_KEY, String(settings.statusNotificationEnabled));
      localStorage.setItem(REMINDER_KEY, String(settings.reminderMinutes));
      localStorage.setItem(QUIET_NIGHT_KEY, String(settings.quietNightEnabled));
    } catch {
      // Storage may be restricted in sandboxed WebViews.
    }
  }

  function applySettingsToUi(settings) {
    statusToggle.checked = settings.statusNotificationEnabled;
    quietNightToggle.checked = settings.quietNightEnabled;
    for (const button of reminderButtons) {
      const minutes = Number(button.dataset.minutes);
      const selected = minutes === settings.reminderMinutes;
      button.classList.toggle("is-selected", selected);
      button.setAttribute("aria-checked", String(selected));
    }
  }

  async function syncSettingsToNative(settings, previousSettings = null) {
    if (!window.Capacitor?.isNativePlatform?.()) return true;
    const plugin = window.Capacitor.Plugins?.SvitloNativePlugin;
    if (typeof plugin?.setNotificationSettings !== "function") return true;

    try {
      const result = await plugin.setNotificationSettings(settings);
      if (result && typeof result === "object") {
        const synced = {
          statusNotificationEnabled: Boolean(result.statusNotificationEnabled),
          reminderMinutes: VALID_MINUTES.has(Number(result.reminderMinutes))
            ? Number(result.reminderMinutes)
            : settings.reminderMinutes,
          quietNightEnabled: Boolean(result.quietNightEnabled)
        };
        saveSettings(synced);
        applySettingsToUi(synced);
      }
      return true;
    } catch (error) {
      console.warn("SvitloNativePlugin.setNotificationSettings rejected", error);
      if (previousSettings) {
        saveSettings(previousSettings);
        applySettingsToUi(previousSettings);
        showToast("Дозвіл на сповіщення не надано");
      }
      return false;
    }
  }

  let currentSettings = readSettings();
  applySettingsToUi(currentSettings);
  syncSettingsToNative(currentSettings);

  statusToggle.addEventListener("change", async (event) => {
    const previous = { ...currentSettings };
    const next = {
      ...currentSettings,
      statusNotificationEnabled: event.currentTarget.checked
    };
    currentSettings = next;
    saveSettings(next);
    const ok = await syncSettingsToNative(next, previous);
    if (ok) {
      showToast(
        next.statusNotificationEnabled
          ? "Таймлайн у шторці увімкнено"
          : "Таймлайн у шторці вимкнено"
      );
    } else {
      currentSettings = readSettings();
    }
  });

  for (const button of reminderButtons) {
    button.addEventListener("click", async () => {
      const minutes = Number(button.dataset.minutes);
      if (!VALID_MINUTES.has(minutes) || minutes === currentSettings.reminderMinutes) return;
      const previous = { ...currentSettings };
      const next = {
        ...currentSettings,
        reminderMinutes: minutes
      };
      currentSettings = next;
      saveSettings(next);
      applySettingsToUi(next);
      const ok = await syncSettingsToNative(next, previous);
      if (ok) {
        showToast(
          minutes === 0
            ? "Попереднє нагадування вимкнено"
            : `Нагадування за ${minutes} хв до відключення`
        );
      } else {
        currentSettings = readSettings();
      }
    });
  }

  quietNightToggle.addEventListener("change", async (event) => {
    const previous = { ...currentSettings };
    const next = {
      ...currentSettings,
      quietNightEnabled: event.currentTarget.checked
    };
    currentSettings = next;
    saveSettings(next);
    const ok = await syncSettingsToNative(next, previous);
    if (ok) {
      showToast(
        next.quietNightEnabled
          ? "Нічний режим (23:00–07:00) увімкнено"
          : "Нічний режим вимкнено"
      );
    } else {
      currentSettings = readSettings();
    }
  });
})();
