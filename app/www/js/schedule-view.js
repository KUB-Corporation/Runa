(() => {
  const STATUS_URL = window.RUNA_CONFIG?.STATUS_URL;
  const STORAGE_KEY = "runa.schedule.v1";
  const HISTORY_KEY = "runa.schedule.days.v1";
  const QUEUE_NAMES = Array.from({ length: 6 }, (_, index) => [
    `${index + 1}.1`,
    `${index + 1}.2`
  ]).flat();
  const KYIV_TIME_ZONE = "Europe/Kyiv";
  const dateFormatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: KYIV_TIME_ZONE,
    calendar: "gregory",
    numberingSystem: "latn",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  });
  const timeFormatter = new Intl.DateTimeFormat("uk-UA", {
    timeZone: KYIV_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  });

  const elements = {
    view: document.getElementById("scheduleView"),
    daySwitch: document.querySelector(".day-switch"),
    yesterdayTab: document.getElementById("yesterdayTab"),
    todayTab: document.getElementById("todayTab"),
    tomorrowTab: document.getElementById("tomorrowTab"),
    yesterdayDot: document.getElementById("yesterdayDot"),
    todayDot: document.getElementById("todayDot"),
    tomorrowDot: document.getElementById("tomorrowDot"),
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
    hourLabels: document.querySelector(".hour-labels"),
    intervalsSection: document.getElementById("intervalsSection"),
    intervalCount: document.getElementById("intervalCount"),
    intervalList: document.getElementById("intervalList"),
    sourceNote: document.getElementById("sourceNote"),
    toast: document.getElementById("toast")
  };

  if (!elements.view) return;

  const state = {
    day: "today",
    queue: null,
    schedule: null,
    records: new Map(),
    toastTimer: 0,
    refreshInProgress: false
  };

  const dayOffsets = {
    yesterday: -1,
    today: 0,
    tomorrow: 1
  };

  const dayLabels = {
    yesterday: "Вчора",
    today: "Сьогодні",
    tomorrow: "Завтра"
  };

  function kyivDateString(date = new Date()) {
    const parts = Object.fromEntries(
      dateFormatter.formatToParts(date)
        .filter((part) => part.type !== "literal")
        .map((part) => [part.type, part.value])
    );
    return `${parts.year}-${parts.month}-${parts.day}`;
  }

  function shiftDate(dateString, days) {
    const [year, month, day] = dateString.split("-").map(Number);
    return new Date(Date.UTC(year, month - 1, day + days, 12)).toISOString().slice(0, 10);
  }

  function targetDate(day) {
    return shiftDate(kyivDateString(), dayOffsets[day]);
  }

  function currentKyivMinute() {
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat("en-GB", {
        timeZone: KYIV_TIME_ZONE,
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hourCycle: "h23"
      }).formatToParts(new Date())
        .filter((part) => part.type !== "literal")
        .map((part) => [part.type, part.value])
    );
    return Number(parts.hour) * 60 + Number(parts.minute) + Number(parts.second) / 60;
  }

  function getSelectedQueue() {
    try {
      if (window.RunaNative?.getSelectedQueue) {
        const nativeQueue = window.RunaNative.getSelectedQueue();
        if (nativeQueue && QUEUE_NAMES.includes(nativeQueue)) return nativeQueue;
      }
      const saved = localStorage.getItem("selectedQueue")
        || localStorage.getItem("runa.queue");
      return saved && QUEUE_NAMES.includes(saved) ? saved : "1.1";
    } catch {
      return "1.1";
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

  function toMinute(value, isEnd = false) {
    const match = /^(\d{1,2}):(\d{2})$/.exec((value || "").trim());
    if (!match) return NaN;
    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    if (isEnd && hours === 24 && minutes === 0) return 1440;
    return hours <= 23 && minutes < 60 ? hours * 60 + minutes : NaN;
  }

  function rawQueueIntervals(queueData, day) {
    let raw = Array.isArray(queueData) ? queueData : queueData?.timeline;
    if (!Array.isArray(raw) || raw.length === 0) {
      const legacy = day ? queueData?.[day] : null;
      raw = Array.isArray(legacy) ? legacy : legacy?.intervals || queueData?.intervals;
    }
    if ((!Array.isArray(raw) || raw.length === 0) && Array.isArray(queueData?.outages)) {
      const normalized = [];
      let cursor = 0;
      const outages = queueData.outages
        .map((outage) => ({
          start: toMinute(outage.from),
          end: toMinute(outage.to, true)
        }))
        .filter((item) => Number.isFinite(item.start) && Number.isFinite(item.end) && item.end > item.start)
        .sort((a, b) => a.start - b.start);
      outages.forEach((outage) => {
        if (outage.start > cursor) {
          normalized.push({ from: formatTime(cursor), to: formatTime(outage.start), on: true });
        }
        normalized.push({ from: formatTime(outage.start), to: formatTime(outage.end, true), on: false });
        cursor = outage.end;
      });
      if (cursor < 1440) {
        normalized.push({ from: formatTime(cursor), to: "24:00", on: true });
      }
      raw = normalized;
    }
    return raw;
  }

  function normalizeIntervals(rawIntervals) {
    if (!Array.isArray(rawIntervals)) return [];
    return rawIntervals
      .filter((item) => item && typeof item === "object" && !Array.isArray(item))
      .map((item) => {
        const start = toMinute(item.from ?? item.start);
        const end = toMinute(item.to ?? item.end, true);
        const stateName = String(
          item.state || item.status
          || (typeof item.on === "boolean" ? (item.on ? "on" : "off") : "")
        ).toLowerCase();
        const status = ["on", "light", "true", "є"].includes(stateName)
          ? "on"
          : ["off", "dark", "false", "немає"].includes(stateName)
            ? "off"
            : "unknown";
        return { start, end, status };
      })
      .filter((item) =>
        Number.isFinite(item.start)
        && Number.isFinite(item.end)
        && item.start >= 0
        && item.end <= 1440
        && item.start < item.end
      )
      .sort((a, b) => a.start - b.start)
      .reduce((merged, item) => {
        const previous = merged[merged.length - 1];
        if (previous && previous.end === item.start && previous.status === item.status) {
          previous.end = item.end;
        } else {
          merged.push({ ...item });
        }
        return merged;
      }, []);
  }

  function addRecord(records, value, dateKey, payload) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return;
    const date = value.date || dateKey;
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    records.set(date, {
      ...value,
      date,
      sourceStatus: value.sourceStatus || payload.sourceStatus,
      updatedAt: value.updatedAt || payload.updatedAt
    });
  }

  function collectRecords(payload) {
    const records = new Map();
    addRecord(records, payload, payload.date, payload);
    for (const day of Object.keys(dayOffsets)) {
      addRecord(records, payload[day], targetDate(day), payload);
    }
    if (Array.isArray(payload.days)) {
      payload.days.forEach((record) => addRecord(records, record, null, payload));
    } else if (payload.days && typeof payload.days === "object") {
      for (const [date, record] of Object.entries(payload.days)) {
        addRecord(records, record, date, payload);
      }
    }
    for (const [date, record] of Object.entries(payload)) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        addRecord(records, record, date, payload);
      }
    }
    return records;
  }

  function pruneRecords(records) {
    const earliest = targetDate("yesterday");
    const latest = targetDate("tomorrow");
    for (const date of records.keys()) {
      if (date < earliest || date > latest) records.delete(date);
    }
  }

  function saveRecords() {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify([...state.records.values()]));
    } catch {
      // Storage is optional.
    }
  }

  function loadRecords() {
    try {
      const saved = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
      if (!Array.isArray(saved)) return;
      for (const record of saved) addRecord(state.records, record, record.date, record);
      pruneRecords(state.records);
    } catch {
      state.records.clear();
    }
  }

  function updateScheduleChanges(queue, schedules) {
    if (!queue || !schedules || !Object.keys(schedules).length) return;
    const prevKey = `runa_prev_schedule_${queue}`;
    const diffKey = `runa_schedule_diff_${queue}`;
    try {
      const previous = JSON.parse(localStorage.getItem(prevKey) || "null");
      if (!previous || previous.version !== 1 || !previous.schedules) {
        localStorage.setItem(prevKey, JSON.stringify({ version: 1, schedules }));
        return;
      }
      const changed = Object.keys(schedules).some((date) =>
        Object.prototype.hasOwnProperty.call(previous.schedules, date)
        && JSON.stringify(schedules[date]) !== JSON.stringify(previous.schedules[date])
      );
      if (changed) {
        localStorage.setItem(diffKey, JSON.stringify({
          changedAt: new Date().toISOString(),
          previousSchedules: previous.schedules,
          currentSchedules: schedules
        }));
      }
      if (JSON.stringify(schedules) !== JSON.stringify(previous.schedules)) {
        localStorage.setItem(prevKey, JSON.stringify({ version: 1, schedules }));
      }
    } catch {
      // Storage is optional.
    }
  }

  function getScheduleDiff(queue) {
    if (!queue) return null;
    try {
      return JSON.parse(localStorage.getItem(`runa_schedule_diff_${queue}`) || "null");
    } catch {
      return null;
    }
  }

  function findChangedIntervals(currentIntervals, previousIntervals) {
    const changes = new Map();
    if (!Array.isArray(previousIntervals)) return changes;
    const usedPrevious = new Set();
    const unmatched = [];
    for (const [index, current] of currentIntervals.entries()) {
      const exact = previousIntervals.findIndex((prev, prevIdx) =>
        !usedPrevious.has(prevIdx)
        && current.start === prev.start
        && current.end === prev.end
        && current.status === prev.status
      );
      if (exact >= 0) usedPrevious.add(exact);
      else unmatched.push({ index, current });
    }
    for (const { index, current } of unmatched) {
      let bestIndex = -1;
      let bestOverlap = -1;
      for (const [prevIdx, prev] of previousIntervals.entries()) {
        if (usedPrevious.has(prevIdx)) continue;
        const overlap = Math.max(0, Math.min(current.end, prev.end) - Math.max(current.start, prev.start));
        if (overlap > bestOverlap) {
          bestIndex = prevIdx;
          bestOverlap = overlap;
        }
      }
      if (bestIndex >= 0) {
        usedPrevious.add(bestIndex);
        changes.set(index, previousIntervals[bestIndex]);
      } else {
        changes.set(index, null);
      }
    }
    return changes;
  }

  function updateScheduleData(data) {
    if (!data || typeof data !== "object" || Array.isArray(data)) return;
    state.schedule = data;
    const incomingRecords = collectRecords(data);
    if (state.queue) {
      const schedules = {};
      for (const [date, record] of incomingRecords) {
        if (record.sourceStatus !== "live" && record.sourceStatus !== "no_outages") continue;
        const queueData = record.queues?.[state.queue];
        const intervals = normalizeIntervals(rawQueueIntervals(queueData));
        if (intervals.length) schedules[date] = intervals;
      }
      updateScheduleChanges(state.queue, schedules);
    }
    for (const [date, record] of incomingRecords) {
      state.records.set(date, record);
    }
    const tomorrowDate = targetDate("tomorrow");
    if (!incomingRecords.has(tomorrowDate)) state.records.delete(tomorrowDate);
    pruneRecords(state.records);
    saveRecords();
    render();
  }

  function readDaySchedule(day) {
    const date = targetDate(day);
    const record = state.records.get(date);
    const queueData = state.queue ? record?.queues?.[state.queue] : null;
    const intervals = normalizeIntervals(rawQueueIntervals(queueData, day));
    const sourceStatus = record?.sourceStatus || state.schedule?.sourceStatus;
    return {
      date,
      record,
      intervals,
      published: Boolean(record && (sourceStatus === "live" || sourceStatus === "no_outages") && intervals.length)
    };
  }

  function formatTime(minute, isEnd = false) {
    if (isEnd && minute === 1440) return "24:00";
    const normalized = ((minute % 1440) + 1440) % 1440;
    return `${String(Math.floor(normalized / 60)).padStart(2, "0")}:${String(normalized % 60).padStart(2, "0")}`;
  }

  function formatDuration(minutes) {
    const safe = Math.max(0, Math.round(minutes));
    const hours = Math.floor(safe / 60);
    const mins = safe % 60;
    if (hours === 0) return `${mins} хв`;
    if (mins === 0) return `${hours} год`;
    return `${hours} год ${mins} хв`;
  }

  function formatIntervalCount(count) {
    const lastTwo = count % 100;
    const last = count % 10;
    const suffix = lastTwo >= 11 && lastTwo <= 14
      ? "інтервалів"
      : last === 1
        ? "інтервал"
        : last >= 2 && last <= 4
          ? "інтервали"
          : "інтервалів";
    return `${count} ${suffix}`;
  }

  function appendHourLabel(minute, status) {
    if (!elements.hourLabels) return;
    const label = document.createElement("span");
    label.className = `hour-label ${status}`;
    label.textContent = formatTime(minute, minute === 1440);
    label.dataset.minute = String(minute);
    label.dataset.anchor = String(minute % 360 === 0);
    const align = minute === 0 ? "start" : minute === 1440 ? "end" : "center";
    label.dataset.align = align;
    label.style.left = `${minute / 14.4}%`;
    label.style.transform = align === "start"
      ? "none"
      : align === "end"
        ? "translateX(-100%)"
        : "translateX(-50%)";
    elements.hourLabels.append(label);
  }

  function layoutHourLabels() {
    if (!elements.hourLabels) return;
    const labels = [...elements.hourLabels.querySelectorAll(".hour-label")];
    const width = elements.hourLabels.clientWidth;
    if (width <= 0 || labels.length < 2) return;

    const bounds = (label) => {
      const textWidth = label.offsetWidth;
      const x = (width * Number(label.dataset.minute)) / 1440;
      const left = label.dataset.align === "start"
        ? x
        : label.dataset.align === "end"
          ? x - textWidth
          : x - textWidth / 2;
      return { left, right: left + textWidth };
    };
    const overlaps = (candidate, existing) => {
      const next = bounds(candidate);
      return existing.some((label) => {
        const placed = bounds(label);
        return next.left < placed.right + 4 && next.right + 4 > placed.left;
      });
    };

    labels.forEach((label) => { label.hidden = false; });
    const anchors = labels
      .filter((label) => label.dataset.anchor === "true")
      .sort((a, b) => Number(a.dataset.minute) - Number(b.dataset.minute));
    const accepted = [...anchors];
    for (const label of labels
      .filter((candidate) => candidate.dataset.anchor !== "true")
      .sort((a, b) => Number(a.dataset.minute) - Number(b.dataset.minute))) {
      if (overlaps(label, accepted)) label.hidden = true;
      else accepted.push(label);
    }
  }

  function updateNowMarker() {
    if (state.day !== "today" || !state.queue) return;
    const marker = elements.timeline.querySelector(".now-marker");
    if (marker) {
      marker.style.setProperty(
        "--now-marker-offset",
        `${(elements.timeline.clientWidth * currentKyivMinute()) / 1440}px`
      );
    }
  }

  function renderTimeline(schedule) {
    elements.timeline.replaceChildren();
    if (elements.hourLabels) elements.hourLabels.replaceChildren();

    for (const [index, interval] of schedule.intervals.entries()) {
      const segment = document.createElement("span");
      const changed = schedule.changedIntervals.has(index);
      segment.className = `timeline-segment ${interval.status}${changed ? " changed" : ""}`;
      segment.style.left = `${interval.start / 14.4}%`;
      segment.style.width = `${(interval.end - interval.start) / 14.4}%`;
      segment.title = `${formatTime(interval.start)} — ${formatTime(interval.end, true)}`;
      elements.timeline.append(segment);
    }

    if (!schedule.published) {
      for (const minute of [0, 360, 720, 1080, 1440]) {
        appendHourLabel(minute, "unknown");
      }
    } else {
      const boundaries = new Map([[0, schedule.intervals[0]?.status || "unknown"]]);
      for (const interval of schedule.intervals) {
        boundaries.set(interval.start, interval.status);
        boundaries.set(interval.end, interval.status);
      }
      boundaries.set(1440, schedule.intervals[schedule.intervals.length - 1]?.status || "unknown");
      for (const [minute, status] of [...boundaries.entries()].sort((a, b) => a[0] - b[0])) {
        appendHourLabel(minute, status);
      }
    }
    layoutHourLabels();

    if (schedule.day === "today" && schedule.published) {
      const marker = document.createElement("span");
      marker.className = "now-marker";
      marker.style.setProperty(
        "--now-marker-offset",
        `${(elements.timeline.clientWidth * currentKyivMinute()) / 1440}px`
      );
      elements.timeline.append(marker);
    }
    elements.timelineEmpty.hidden = true;
  }

  function renderIntervals(schedule) {
    elements.intervalList.replaceChildren();
    const onMinutes = schedule.intervals
      .filter((item) => item.status === "on")
      .reduce((sum, item) => sum + item.end - item.start, 0);
    const offMinutes = schedule.intervals
      .filter((item) => item.status === "off")
      .reduce((sum, item) => sum + item.end - item.start, 0);
    elements.balance.innerHTML = schedule.published
      ? `Зі світлом: ${formatDuration(onMinutes)} <span>•</span> Без світла: ${formatDuration(offMinutes)}`
      : "Зі світлом: — <span>•</span> Без світла: —";
    elements.intervalCount.textContent = formatIntervalCount(schedule.intervals.length);

    for (const [index, interval] of schedule.intervals.entries()) {
      const row = document.createElement("div");
      const previousInterval = schedule.changedIntervals.get(index);
      const changed = schedule.changedIntervals.has(index);
      row.className = `interval-row ${interval.status}${changed ? " changed" : ""}`;
      row.style.setProperty("--stagger-delay", `${Math.min(index * 25, 240)}ms`);

      const time = document.createElement("span");
      time.className = "interval-time";
      const currentTime = document.createElement("span");
      currentTime.className = "interval-time-current";
      currentTime.textContent = `${formatTime(interval.start)} — ${formatTime(interval.end, true)}`;
      time.append(currentTime);

      if (previousInterval) {
        const prevTime = document.createElement("span");
        prevTime.className = "interval-time-previous";
        prevTime.textContent = `${formatTime(previousInterval.start)} — ${formatTime(previousInterval.end, true)}`;
        time.append(prevTime);
      }
      if (changed) {
        const badge = document.createElement("span");
        badge.className = "interval-change-badge";
        badge.textContent = "Змінено";
        time.append(badge);
      }

      const stateLabel = document.createElement("span");
      stateLabel.className = "interval-state";
      stateLabel.innerHTML = "<i aria-hidden=\"true\"></i>";
      stateLabel.append(
        document.createTextNode(
          interval.status === "on" ? "Світло є" : interval.status === "off" ? "Світла немає" : "Немає даних"
        )
      );

      row.append(time, stateLabel);
      elements.intervalList.append(row);
    }
  }

  function syncHeroCard() {
    const today = readDaySchedule("today");
    if (!state.queue) {
      elements.view.hidden = true;
      return;
    }
    if (!today.published) {
      window.updateHeroCard?.(null);
      return;
    }

    const nowMinute = currentKyivMinute();
    const currentInterval = today.intervals.find((interval) =>
      interval.start <= nowMinute && nowMinute < interval.end
    );
    if (!currentInterval || currentInterval.status === "unknown") {
      window.updateHeroCard?.(null);
      return;
    }

    const isLightOn = currentInterval.status === "on";
    const hasNextChange = currentInterval.end < 1440;
    const nextChangeMinute = currentInterval.end;
    const now = Date.now();
    const minutesToChange = nextChangeMinute - nowMinute;
    const countdownTo = hasNextChange ? now + minutesToChange * 60 * 1000 : null;
    const periodStartAt = now + (currentInterval.start - nowMinute) * 60 * 1000;
    const periodEndAt = now + minutesToChange * 60 * 1000;
    const nextChangeAt = formatTime(nextChangeMinute, nextChangeMinute === 1440);

    let caption = "";
    if (!isLightOn) {
      const elapsed = Math.max(0, nowMinute - currentInterval.start);
      const remaining = Math.max(0, currentInterval.end - nowMinute);
      caption = `Без світла вже ${formatDuration(elapsed)} · залишилось ${formatDuration(remaining)}`;
    } else if (hasNextChange) {
      const nextOutage = today.intervals.find((item) => item.status === "off" && item.start >= nowMinute);
      caption = nextOutage
        ? `Наступне вимкнення · триватиме ${formatDuration(nextOutage.end - nextOutage.start)}`
        : "Наступне вимкнення";
    } else {
      caption = "Поточний графік до кінця доби";
    }

    const updatedAtRaw = today.record?.updatedAt || state.schedule?.updatedAt;
    const updatedText = updatedAtRaw && Number.isFinite(Date.parse(updatedAtRaw))
      ? `Оновлено о ${timeFormatter.format(new Date(updatedAtRaw))}`
      : "Оновлено щойно";

    window.updateHeroCard?.({
      status: isLightOn ? "on" : "off",
      statusText: isLightOn ? "Світло є" : "Світла немає",
      updatedText,
      caption,
      eventText: hasNextChange
        ? `${isLightOn ? "Вимкнення" : "Увімкнення"} о ${nextChangeAt}`
        : "Дані після 24:00 відсутні",
      countdownTo,
      periodStartAt,
      periodEndAt,
      periodStart: formatTime(currentInterval.start),
      periodEnd: formatTime(currentInterval.end, currentInterval.end === 1440)
    });
  }

  function setDay(day) {
    if (!Object.prototype.hasOwnProperty.call(dayOffsets, day) || state.day === day) return;
    state.day = day;
    render();
  }

  function render() {
    syncHeroCard();
    if (!state.queue) {
      elements.view.hidden = true;
      return;
    }
    elements.view.hidden = false;
    const schedule = readDaySchedule(state.day);
    schedule.day = state.day;
    const scheduleDiff = getScheduleDiff(state.queue);
    schedule.previousIntervals = scheduleDiff?.currentSchedules?.[schedule.date]
      ? scheduleDiff.previousSchedules?.[schedule.date] || []
      : null;
    schedule.changedIntervals = findChangedIntervals(schedule.intervals, schedule.previousIntervals);

    elements.daySwitch.dataset.activeDay = state.day;
    for (const name of Object.keys(dayOffsets)) {
      const tab = elements[`${name}Tab`];
      const active = name === state.day;
      tab.classList.toggle("active", active);
      tab.setAttribute("aria-selected", String(active));
      const dot = elements[`${name}Dot`];
      if (dot) dot.hidden = !readDaySchedule(name).published;
    }

    const hasSchedule = schedule.published && schedule.intervals.length > 0;
    elements.empty.hidden = hasSchedule;
    elements.timelineCard.hidden = !hasSchedule;
    elements.intervalsSection.hidden = !hasSchedule;

    if (!hasSchedule) {
      elements.scheduleDate.textContent = dayLabels[state.day].toLowerCase();
      elements.balance.innerHTML = "Зі світлом: — <span>•</span> Без світла: —";
      elements.emptyTitle.textContent = state.day === "tomorrow"
        ? "Графік на завтра ще не опубліковано"
        : state.day === "yesterday"
          ? "Графік за вчора відсутній"
          : "Графік на сьогодні ще не опубліковано";
      elements.emptySubtitle.textContent = state.day === "tomorrow"
        ? "Обленерго зазвичай оновлює дані ввечері. Перевірте трохи пізніше."
        : "Дані з’являться після наступного оновлення.";
      return;
    }

    elements.scheduleDate.textContent = schedule.date;
    renderTimeline(schedule);
    renderIntervals(schedule);

    const updatedAt = schedule.record?.updatedAt || state.schedule?.updatedAt;
    if (elements.sourceNote) {
      elements.sourceNote.textContent = updatedAt && Number.isFinite(Date.parse(updatedAt))
        ? `Дані графіка: Хмельницькобленерго · оновлено ${timeFormatter.format(new Date(updatedAt))}`
        : "Дані графіка: Хмельницькобленерго";
    }
  }

  function showToast(message) {
    if (!elements.toast) return;
    elements.toast.textContent = message;
    elements.toast.classList.add("show");
    window.clearTimeout(state.toastTimer);
    state.toastTimer = window.setTimeout(() => elements.toast.classList.remove("show"), 2300);
  }

  async function shareSchedule() {
    const schedule = readDaySchedule(state.day);
    const intervals = schedule.published
      ? schedule.intervals.map((item) =>
        `${formatTime(item.start)}–${formatTime(item.end, true)} ${
          item.status === "on" ? "світло є" : item.status === "off" ? "світла немає" : "немає даних"
        }`
      ).join("\n")
      : "Немає даних";
    const text = [
      `Runa — черга ${state.queue}`,
      `${dayLabels[state.day]}, ${schedule.date}`,
      intervals,
      "Джерело: Хмельницькобленерго"
    ].join("\n");
    try {
      if (navigator.share) {
        await navigator.share({ title: "Runa — графік", text });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(text);
        showToast("Графік скопійовано");
      }
    } catch {
      showToast("Не вдалося поділитися");
    }
  }

  async function fetchStatus() {
    if (state.refreshInProgress || !STATUS_URL) return;
    state.refreshInProgress = true;
    try {
      const response = await fetch(`${STATUS_URL}?t=${Date.now()}`, { cache: "no-store" });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const schedule = await response.json();
      updateScheduleData(schedule);
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(schedule));
      } catch {
        // Storage is optional.
      }
      showToast("Графік оновлено");
    } catch {
      showToast("Не вдалося оновити");
    } finally {
      state.refreshInProgress = false;
    }
  }

  function refreshSchedule() {
    if (state.refreshInProgress) return;
    showToast("Оновлення графіка");
    if (window.RunaNative?.refreshStatus) {
      window.RunaNative.refreshStatus();
    }
    fetchStatus();
  }

  state.queue = getSelectedQueue();
  loadRecords();
  const cached = getNativeStatus() || (() => {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    } catch {
      return null;
    }
  })();
  if (cached) updateScheduleData(cached);
  render();
  if (state.queue) fetchStatus();

  elements.yesterdayTab.addEventListener("click", () => setDay("yesterday"));
  elements.todayTab.addEventListener("click", () => setDay("today"));
  elements.tomorrowTab.addEventListener("click", () => setDay("tomorrow"));
  elements.shareButton.addEventListener("click", shareSchedule);
  elements.refreshButton.addEventListener("click", refreshSchedule);
  window.addEventListener("resize", layoutHourLabels);

  window.addEventListener("runa:queuechange", (event) => {
    const nextQueue = event.detail?.queue;
    if (!nextQueue) return;
    state.queue = nextQueue;
    render();
    fetchStatus();
  });

  window.addEventListener("runa:refresh", refreshSchedule);
  window.addEventListener("runa:timeboundary", syncHeroCard);
  window.addEventListener("runa:status-updated", () => {
    const nativeStatus = getNativeStatus();
    if (nativeStatus) updateScheduleData(nativeStatus);
  });

  window.setInterval(fetchStatus, 15 * 60 * 1000);
  window.setInterval(syncHeroCard, 60 * 1000);
  window.setInterval(updateNowMarker, 1000);
})();
