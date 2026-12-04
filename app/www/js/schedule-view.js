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
    toastTimer: 0,
    refreshInProgress: false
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
      if (window.RunaNative?.getSelectedQueue) {
        const nativeQueue = window.RunaNative.getSelectedQueue();
        if (nativeQueue) return nativeQueue;
      }
      return localStorage.getItem("selectedQueue")
        || localStorage.getItem("runa.queue")
        || "1.1";
    } catch {
      return null;
    }
  }

  function getNativeStatus() {
    try {
      if (!window.RunaNative?.getStatusJson) return null;
      const json = window.RunaNative.getStatusJson();
      return json ? JSON.parse(json) : null;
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

  function parseTimeMinutes(value) {
    if (typeof value !== "string") return null;
    const match = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
    if (!match) return null;
    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    if (hours === 24 && minutes === 0) return 1440;
    if (hours > 23 || minutes > 59) return null;
    return hours * 60 + minutes;
  }

  function getQueueRecord(schedule, day) {
    if (!schedule || typeof schedule !== "object" || !state.queue) return null;

    if (day === "today") {
      const today = schedule.today && typeof schedule.today === "object"
        ? schedule.today
        : null;
      return schedule.queues?.[state.queue]
        || today?.queues?.[state.queue]
        || today?.[state.queue]
        || null;
    }

    const period = schedule[day];
    if (period && typeof period === "object") {
      return period.queues?.[state.queue]
        || period[state.queue]
        || null;
    }

    const dateKey = getDateKeyForDay(day);
    const dated = schedule[dateKey];
    if (dated && typeof dated === "object") {
      return dated.queues?.[state.queue]
        || dated[state.queue]
        || null;
    }

    return null;
  }

  function normalizeQueueIntervals(queueRecord) {
    if (!queueRecord) return null;

    if (!Array.isArray(queueRecord.timeline) && Array.isArray(queueRecord.outages)) {
      const normalized = [];
      let cursor = 0;
      const outages = queueRecord.outages
        .map((outage) => ({
          start: parseTimeMinutes(outage.from),
          end: outage.to === "24:00" ? 1440 : parseTimeMinutes(outage.to)
        }))
        .filter((item) => item.start !== null && item.end !== null && item.end > item.start)
        .sort((a, b) => a.start - b.start);

      outages.forEach((outage) => {
        if (outage.start > cursor) {
          normalized.push({ start: cursor, end: outage.start, status: "on" });
        }
        normalized.push({ start: outage.start, end: outage.end, status: "off" });
        cursor = outage.end;
      });
      if (cursor < 1440) normalized.push({ start: cursor, end: 1440, status: "on" });
      return normalized.length ? normalized : null;
    }

    if (!Array.isArray(queueRecord.timeline)) return null;

    return queueRecord.timeline
      .map((segment) => {
        const start = parseTimeMinutes(segment.from ?? segment.start);
        const end = segment.to === "24:00" || segment.end === "24:00"
          ? 1440
          : parseTimeMinutes(segment.to ?? segment.end);
        if (start === null || end === null || end <= start) return null;

        let status = "unknown";
        if (typeof segment.on === "boolean") {
          status = segment.on ? "on" : "off";
        } else if (typeof segment.status === "string") {
          status = ["on", "off", "unknown"].includes(segment.status)
            ? segment.status
            : "unknown";
        }

        return { start, end, status };
      })
      .filter(Boolean);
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
    const queueRecord = getQueueRecord(schedule, state.day);
    const intervals = normalizeQueueIntervals(queueRecord);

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

  function parseUpdatedAt(value) {
    if (typeof value !== "string") return null;
    const timestamp = Date.parse(value);
    return Number.isFinite(timestamp) ? new Date(timestamp) : null;
  }

  function formatClock(date) {
    return new Intl.DateTimeFormat("uk-UA", {
      timeZone: "Europe/Kyiv",
      hour: "2-digit",
      minute: "2-digit"
    }).format(date);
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
    const nativeStatus = getNativeStatus();
    if (nativeStatus) return nativeStatus;
    try {
      return JSON.parse(localStorage.getItem("runa.schedule.v1") || "null");
    } catch {
      return null;
    }
  }

  function refreshSchedule() {
    if (state.refreshInProgress) return;
    showToast("Оновлення графіка");
    if (window.RunaNative?.refreshStatus) {
      window.RunaNative.refreshStatus();
      return;
    }
    fetchStatus();
  }

  async function fetchStatus() {
    if (state.refreshInProgress) return;
    const url = window.RUNA_CONFIG?.STATUS_URL;
    if (!url) return;
    state.refreshInProgress = true;
    try {
      const response = await fetch(url, { cache: "no-store" });
      if (!response.ok) throw new Error(`Status HTTP ${response.status}`);
      const schedule = await response.json();
      state.schedule = schedule;
      try {
        localStorage.setItem("runa.schedule.v1", JSON.stringify(schedule));
      } catch {
        // Storage is optional.
      }
      dispatchHeroStatus(schedule);
      render();
      showToast("Графік оновлено");
    } catch {
      showToast("Не вдалося оновити");
    } finally {
      state.refreshInProgress = false;
    }
  }

  function dispatchHeroStatus(schedule) {
    if (!state.queue) return;
    const queue = getQueueRecord(schedule, "today");
    if (!queue) return;

    const isOn = queue.isLightOn;
    const status = isOn === true ? "on" : isOn === false ? "off" : "unknown";
    const nextChangeMinutes = parseTimeMinutes(queue.nextChangeAt);
    const countdownTo = nextChangeMinutes === null
      ? null
      : (() => {
        const date = new Date();
        date.setHours(
          nextChangeMinutes === 1440 ? 23 : Math.floor(nextChangeMinutes / 60),
          nextChangeMinutes === 1440 ? 59 : nextChangeMinutes % 60,
          nextChangeMinutes === 1440 ? 59 : 0,
          0
        );
        if (date.getTime() <= Date.now()) date.setDate(date.getDate() + 1);
        return date.getTime();
      })();

    const currentPeriod = queue.currentPeriod
      && typeof queue.currentPeriod === "object"
      ? queue.currentPeriod
      : null;
    const periodStartMinutes = parseTimeMinutes(currentPeriod?.from);
    const periodEndMinutes = parseTimeMinutes(currentPeriod?.to);
    let periodStartAt = null;
    let periodEndAt = null;
    if (periodStartMinutes !== null && periodEndMinutes !== null) {
      const startDate = new Date();
      startDate.setHours(
        periodStartMinutes === 1440 ? 23 : Math.floor(periodStartMinutes / 60),
        periodStartMinutes === 1440 ? 59 : periodStartMinutes % 60,
        0,
        0
      );
      const endDate = new Date();
      endDate.setHours(
        periodEndMinutes === 1440 ? 23 : Math.floor(periodEndMinutes / 60),
        periodEndMinutes === 1440 ? 59 : periodEndMinutes % 60,
        59,
        0
      );
      if (endDate.getTime() < startDate.getTime()) endDate.setDate(endDate.getDate() + 1);
      periodStartAt = startDate.getTime();
      periodEndAt = endDate.getTime();
    }

    let outageDurationText = "";
    if (status === "off") {
      const now = new Date();
      const currentMinute = now.getHours() * 60 + now.getMinutes();
      const outages = normalizeQueueIntervals(queue)?.filter((item) => item.status === "off") || [];
      const activeOutage = outages.find((item) =>
        currentMinute >= item.start && currentMinute < item.end
      );
      if (activeOutage) {
        const elapsed = Math.max(0, currentMinute - activeOutage.start);
        const remaining = Math.max(0, activeOutage.end - currentMinute);
        outageDurationText = `Світла немає · уже ${formatDuration(elapsed)} · залишилось ${formatDuration(remaining)}`;
      } else {
        outageDurationText = "Світла немає";
      }
    } else if (status === "on") {
      outageDurationText = "Світло є";
    } else {
      outageDurationText = "Немає даних";
    }

    const updatedAt = parseUpdatedAt(schedule.updatedAt);
    const updatedText = updatedAt
      ? `Оновлено о ${formatClock(updatedAt)}`
      : "Оновлено щойно";

    window.dispatchEvent(new CustomEvent("runa:hero-update", {
      detail: {
        status,
        statusText: status === "on" ? "Світло є" : status === "off" ? "Світла немає" : "Немає даних",
        updatedText,
        caption: outageDurationText,
        eventText: queue.nextChangeAt
          ? `${status === "off" ? "Увімкнення" : "Вимкнення"} о ${queue.nextChangeAt}`
          : "Немає даних",
        countdownTo,
        periodStartAt,
        periodEndAt,
        periodStart: currentPeriod?.from || "",
        periodEnd: currentPeriod?.to || ""
      }
    }));
  }

  function renderCachedOrRefresh() {
    const saved = loadSavedSchedule();
    if (saved) {
      state.schedule = saved;
      dispatchHeroStatus(saved);
      render();
    } else {
      fetchStatus();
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
    dispatchHeroStatus(state.schedule);
    render();
  });

  window.addEventListener("runa:status-updated", () => {
    state.schedule = loadSavedSchedule();
    dispatchHeroStatus(state.schedule);
    render();
    showToast("Графік оновлено");
  });

  window.addEventListener("runa:refresh", refreshSchedule);

  state.queue = getSelectedQueue();
  state.schedule = getNativeStatus() || loadSavedSchedule();
  dispatchHeroStatus(state.schedule);
  setDay("today");
  if (state.queue && !state.schedule) fetchStatus();
})();
