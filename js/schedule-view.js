(() => {
  const elements = {
    view: document.getElementById("scheduleView"),
    daySwitch: document.querySelector(".day-switch"),
    yesterdayTab: document.getElementById("yesterdayTab"),
    todayTab: document.getElementById("todayTab"),
    tomorrowTab: document.getElementById("tomorrowTab"),
    shareButton: document.getElementById("shareButton"),
    balance: document.getElementById("balance"),
    empty: document.getElementById("scheduleEmpty"),
    emptyTitle: document.getElementById("scheduleEmptyTitle"),
    emptySubtitle: document.getElementById("scheduleEmptySubtitle"),
    refreshButton: document.getElementById("scheduleRefreshButton"),
    scheduleDate: document.getElementById("scheduleDate"),
    timelineCard: document.getElementById("timelineCard"),
    timeline: document.getElementById("timeline"),
    timelineEmpty: document.getElementById("timelineEmpty"),
    intervalsSection: document.getElementById("intervalsSection"),
    intervalCount: document.getElementById("intervalCount"),
    intervalList: document.getElementById("intervalList"),
    toast: document.getElementById("toast")
  };

  if (!elements.view) return;

  const state = {
    day: "today",
    queue: null,
    schedule: null,
    toastTimer: 0
  };

  const dayOffsets = {
    yesterday: -1,
    today: 0,
    tomorrow: 1
  };

  const dayLabels = {
    yesterday: "вчора",
    today: "сьогодні",
    tomorrow: "завтра"
  };

  function getSelectedQueue() {
    try {
      return localStorage.getItem("selectedQueue")
        || localStorage.getItem("runa.queue");
    } catch {
      return null;
    }
  }

  function getDateForDay(day) {
    const date = new Date();
    date.setHours(12, 0, 0, 0);
    date.setDate(date.getDate() + dayOffsets[day]);
    return new Intl.DateTimeFormat("uk-UA", {
      day: "numeric",
      month: "long"
    }).format(date);
  }

  function getDateKeyForDay(day) {
    const date = new Date();
    date.setHours(12, 0, 0, 0);
    date.setDate(date.getDate() + dayOffsets[day]);
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const dayOfMonth = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${dayOfMonth}`;
  }

  function setDay(day) {
    if (!dayOffsets.hasOwnProperty(day)) return;
    state.day = day;
    elements.daySwitch.dataset.activeDay = day;

    [
      [elements.yesterdayTab, "yesterday"],
      [elements.todayTab, "today"],
      [elements.tomorrowTab, "tomorrow"]
    ].forEach(([tab, tabDay]) => {
      const active = tabDay === day;
      tab.classList.toggle("active", active);
      tab.setAttribute("aria-selected", String(active));
    });

    render();
  }

  function showToast(message) {
    if (!elements.toast) return;
    elements.toast.textContent = message;
    elements.toast.classList.add("show");
    window.clearTimeout(state.toastTimer);
    state.toastTimer = window.setTimeout(() => {
      elements.toast.classList.remove("show");
    }, 2300);
  }

  function renderEmpty() {
    elements.empty.hidden = false;
    elements.timelineCard.hidden = true;
    elements.intervalsSection.hidden = true;
    elements.scheduleDate.textContent = dayLabels[state.day];
    elements.balance.textContent = "Зі світлом: — • Без світла: —";
  }

  function renderData(schedule) {
    const intervals = Array.isArray(schedule?.[state.day])
      ? schedule[state.day]
      : Array.isArray(schedule?.[getDateKeyForDay(state.day)])
        ? schedule[getDateKeyForDay(state.day)]
        : null;

    if (!intervals || intervals.length === 0) {
      renderEmpty();
      return;
    }

    elements.empty.hidden = true;
    elements.timelineCard.hidden = false;
    elements.intervalsSection.hidden = false;
    elements.scheduleDate.textContent = getDateForDay(state.day);

    elements.timeline.replaceChildren();
    elements.intervalList.replaceChildren();

    let onMinutes = 0;
    let offMinutes = 0;

    intervals.forEach((interval, index) => {
      const start = Math.max(0, Number(interval.start) || 0);
      const end = Math.min(1440, Number(interval.end) || 1440);
      const duration = Math.max(0, end - start);
      const status = ["on", "off", "unknown"].includes(interval.status)
        ? interval.status
        : "unknown";

      if (status === "on") onMinutes += duration;
      if (status === "off") offMinutes += duration;

      const segment = document.createElement("span");
      segment.className = `timeline-segment ${status}`;
      segment.style.width = `${(duration / 1440) * 100}%`;
      segment.title = `${formatTime(start)} — ${formatTime(end)}`;
      elements.timeline.append(segment);

      const row = document.createElement("div");
      row.className = `interval-row ${status}`;
      row.style.setProperty("--stagger-delay", `${index * 25}ms`);

      const time = document.createElement("span");
      time.className = "interval-time";
      time.textContent = `${formatTime(start)} — ${formatTime(end)}`;

      const stateLabel = document.createElement("span");
      stateLabel.className = "interval-state";
      stateLabel.innerHTML = "<i aria-hidden=\"true\"></i>";
      stateLabel.append(
        document.createTextNode(
          status === "on" ? "Світло є" : status === "off" ? "Світла немає" : "Немає даних"
        )
      );

      row.append(time, stateLabel);
      elements.intervalList.append(row);
    });

    elements.intervalCount.textContent = `${intervals.length} ${
      intervals.length === 1 ? "інтервал" : "інтервалів"
    }`;
    elements.balance.innerHTML =
      `Зі світлом: ${formatDuration(onMinutes)} <span>•</span> Без світла: ${formatDuration(offMinutes)}`;
  }

  function formatTime(minutes) {
    const safe = Math.max(0, Math.min(1440, minutes));
    const hours = Math.floor(safe / 60);
    const mins = safe % 60;
    return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
  }

  function formatDuration(minutes) {
    const hours = Math.floor(minutes / 60);
    const mins = minutes % 60;
    return `${hours} год ${String(mins).padStart(2, "0")} хв`;
  }

  function render() {
    if (!state.queue) {
      elements.view.hidden = true;
      return;
    }

    elements.view.hidden = false;
    renderData(state.schedule);
  }

  async function shareSchedule() {
    const text = `Runa · Графік на ${dayLabels[state.day]}: ${elements.balance.textContent}`;
    try {
      if (navigator.share) {
        await navigator.share({ title: "Runa", text });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(text);
        showToast("Графік скопійовано");
      }
    } catch {
      showToast("Не вдалося поділитися");
    }
  }

  function loadSavedSchedule() {
    try {
      return JSON.parse(localStorage.getItem("runa.schedule.v1") || "null");
    } catch {
      return null;
    }
  }

  function refreshSchedule() {
    showToast("Оновлення графіка");
    const saved = loadSavedSchedule();
    if (saved) {
      state.schedule = saved;
      render();
    }
  }

  window.updateScheduleView = (schedule) => {
    if (!schedule || typeof schedule !== "object" || Array.isArray(schedule)) {
      state.schedule = null;
    } else {
      state.schedule = schedule;
      try {
        localStorage.setItem("runa.schedule.v1", JSON.stringify(schedule));
      } catch {
        // Storage is optional.
      }
    }
    render();
  };

  elements.yesterdayTab.addEventListener("click", () => setDay("yesterday"));
  elements.todayTab.addEventListener("click", () => setDay("today"));
  elements.tomorrowTab.addEventListener("click", () => setDay("tomorrow"));
  elements.shareButton.addEventListener("click", shareSchedule);
  elements.refreshButton.addEventListener("click", refreshSchedule);

  window.addEventListener("runa:queuechange", (event) => {
    state.queue = event.detail?.queue || null;
    state.schedule = loadSavedSchedule();
    render();
  });

  window.addEventListener("runa:refresh", refreshSchedule);

  state.queue = getSelectedQueue();
  state.schedule = loadSavedSchedule();
  setDay("today");
})();
