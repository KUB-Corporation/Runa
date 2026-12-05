(() => {
  const STATUS_URL = window.RUNA_CONFIG?.STATUS_URL;
  const STATUS_URLS = Array.isArray(window.RUNA_CONFIG?.STATUS_URLS) && window.RUNA_CONFIG.STATUS_URLS.length
    ? window.RUNA_CONFIG.STATUS_URLS
    : (STATUS_URL ? [STATUS_URL] : []);
  const STORAGE_KEY = "runa.schedule.v1";
  const HISTORY_KEY = "runa.schedule.days.v1";
  const QUEUE_NAMES = Array.from({ length: 6 }, (_, index) => [
    `${index + 1}.1`,
    `${index + 1}.2`
  ]).flat();
  const KYIV_TIME_ZONE = "Europe/Kyiv";
  const POLL_INTERVAL_MS = 2 * 60 * 1000;
  const RESUME_DEBOUNCE_MS = 5 * 1000;

  const dateFormatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: KYIV_TIME_ZONE,
    calendar: "gregory",
    numberingSystem: "latn",
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  });
  const kyivClockFormatter = new Intl.DateTimeFormat("en-GB", {
    timeZone: KYIV_TIME_ZONE,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23"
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
    timelineWrap: document.getElementById("timelineWrap") || document.querySelector(".timeline-wrap"),
    timelineTopLabels: document.getElementById("timelineTopLabels") || document.querySelector(".timeline-top-labels"),
    timelineTrackArea: document.getElementById("timelineTrackArea"),
    timeline: document.getElementById("timeline"),
    timelineEmpty: document.getElementById("timelineEmpty"),
    hourLabels: document.getElementById("hourLabels") || document.querySelector(".hour-labels"),
    intervalsSection: document.getElementById("intervalsSection"),
    intervalCount: document.getElementById("intervalCount"),
    intervalList: document.getElementById("intervalList"),
    timelineTooltip: document.getElementById("timelineTooltip"),
    syncStatusText: document.getElementById("syncStatusText"),
    syncRefreshButton: document.getElementById("syncRefreshButton"),
    ptrIndicator: document.getElementById("ptrIndicator"),
    ptrText: document.getElementById("ptrText"),
    tomorrowDesktopSection: document.getElementById("tomorrowDesktopSection"),
    tomorrowDesktopDate: document.getElementById("tomorrowDesktopDate"),
    tomorrowDesktopBalance: document.getElementById("tomorrowDesktopBalance"),
    tomorrowDesktopEmpty: document.getElementById("tomorrowDesktopEmpty"),
    tomorrowDesktopContent: document.getElementById("tomorrowDesktopContent"),
    tomorrowTimelineWrap: document.getElementById("tomorrowTimelineWrap"),
    tomorrowTopLabels: document.getElementById("tomorrowTopLabels"),
    tomorrowTrackArea: document.getElementById("tomorrowTrackArea"),
    tomorrowTimeline: document.getElementById("tomorrowTimeline"),
    tomorrowHourLabels: document.getElementById("tomorrowHourLabels"),
    tomorrowIntervalList: document.getElementById("tomorrowIntervalList"),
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
    refreshInProgress: false,
    lastFetchAt: 0,
    lastRenderedKyivDate: null,
    nowMarkerEl: null,
    visualSegments: [],
    boundaryItems: [],
    tomorrowBoundaryItems: []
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

  const statusLabels = {
    on: "Світло є",
    off: "Світла немає",
    possible: "Можливе відключення",
    unknown: "Немає даних"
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

  function currentKyivClock() {
    const now = new Date();
    const parts = Object.fromEntries(
      kyivClockFormatter.formatToParts(now)
        .filter((part) => part.type !== "literal")
        .map((part) => [part.type, part.value])
    );
    const hour = Number(parts.hour);
    const minute = Number(parts.minute);
    const second = Number(parts.second);
    const ms = now.getMilliseconds();
    return {
      nowMs: now.getTime(),
      dateStr: kyivDateString(now),
      minuteExact: hour * 60 + minute + second / 60 + ms / 60000
    };
  }

  function getSelectedQueue() {
    try {
      const nativeQueue = window.RunaNative?.getSelectedQueue?.();
      if (nativeQueue && QUEUE_NAMES.includes(nativeQueue)) return nativeQueue;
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

  function getStoredStatus() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY) || "null");
    } catch {
      return null;
    }
  }

  function payloadUpdatedAtMs(payload) {
    if (!payload || typeof payload !== "object") return 0;
    let best = Date.parse(payload.updatedAt || "");
    if (!Number.isFinite(best)) best = 0;
    for (const key of ["today", "tomorrow", "yesterday"]) {
      const ts = Date.parse(payload[key]?.updatedAt || "");
      if (Number.isFinite(ts) && ts > best) best = ts;
    }
    return best;
  }

  function payloadLatestDate(payload) {
    if (!payload || typeof payload !== "object") return "";
    const candidates = [payload.date, payload.today?.date, payload.tomorrow?.date]
      .filter((d) => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d));
    if (Array.isArray(payload.days)) {
      for (const item of payload.days) {
        if (typeof item?.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(item.date)) {
          candidates.push(item.date);
        }
      }
    }
    return candidates.sort().pop() || "";
  }

  function isPayloadFresher(candidate, current) {
    if (!candidate || typeof candidate !== "object") return false;
    if (!current || typeof current !== "object") return true;
    const candTs = payloadUpdatedAtMs(candidate);
    const currTs = payloadUpdatedAtMs(current);
    if (candTs !== currTs) return candTs > currTs;
    const candDate = payloadLatestDate(candidate);
    const currDate = payloadLatestDate(current);
    return candDate >= currDate;
  }

  function pickFresherPayload(a, b) {
    if (!a) return b || null;
    if (!b) return a;
    return isPayloadFresher(a, b) ? a : b;
  }

  function toMinute(value, isEnd = false) {
    const match = /^(\d{1,2}):(\d{2})$/.exec((value || "").trim());
    if (!match) return NaN;
    const hours = Number(match[1]);
    const minutes = Number(match[2]);
    if (isEnd && hours === 24 && minutes === 0) return 1440;
    return hours <= 23 && minutes < 60 ? hours * 60 + minutes : NaN;
  }

  function mapIntervalStatus(item) {
    const stateName = String(
      item.state || item.status
      || (typeof item.on === "boolean" ? (item.on ? "on" : "off") : "")
    ).trim().toLowerCase();

    if (["on", "light", "true", "yes", "є"].includes(stateName)) return "on";
    if (["off", "dark", "false", "no", "немає"].includes(stateName)) return "off";
    if (["possible", "maybe", "probable", "можливе", "можливе відключення"].includes(stateName)) {
      return "possible";
    }
    return "unknown";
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
        .map((outage) => {
          const start = toMinute(outage.from ?? outage.start);
          let end = toMinute(outage.to ?? outage.end, true);
          if (end === 0 && start > 0) end = 1440;
          return { start, end };
        })
        .filter((item) => Number.isFinite(item.start) && Number.isFinite(item.end) && item.end > item.start)
        .sort((a, b) => a.start - b.start);

      for (const outage of outages) {
        const start = Math.max(outage.start, cursor);
        if (start > cursor) {
          normalized.push({ from: formatTime(cursor), to: formatTime(start), on: true });
        }
        if (outage.end > start) {
          normalized.push({ from: formatTime(start), to: formatTime(outage.end, true), on: false });
          cursor = outage.end;
        }
      }
      if (cursor < 1440) {
        normalized.push({ from: formatTime(cursor), to: "24:00", on: true });
      }
      raw = normalized;
    }
    return raw;
  }

  function normalizeIntervals(rawIntervals, sourceStatus = "") {
    if (!Array.isArray(rawIntervals)) {
      return sourceStatus === "no_outages"
        ? [{ start: 0, end: 1440, status: "on" }]
        : [];
    }

    const sorted = rawIntervals
      .filter((item) => item && typeof item === "object" && !Array.isArray(item))
      .map((item) => {
        const start = toMinute(item.from ?? item.start);
        let end = toMinute(item.to ?? item.end, true);
        if (end === 0 && start > 0) end = 1440;
        return { start, end, status: mapIntervalStatus(item) };
      })
      .filter((item) =>
        Number.isFinite(item.start)
        && Number.isFinite(item.end)
        && item.start >= 0
        && item.end <= 1440
        && item.start < item.end
      )
      .sort((a, b) => a.start - b.start || a.end - b.end);

    if (sorted.length === 0 && sourceStatus === "no_outages") {
      return [{ start: 0, end: 1440, status: "on" }];
    }

    const merged = [];
    for (const item of sorted) {
      const previous = merged[merged.length - 1];
      if (!previous) {
        merged.push({ ...item });
      } else if (item.start <= previous.end && previous.status === item.status) {
        previous.end = Math.max(previous.end, item.end);
      } else {
        const clampedStart = Math.max(item.start, previous.end);
        if (clampedStart < item.end) {
          merged.push({ start: clampedStart, end: item.end, status: item.status });
        }
      }
    }
    return merged;
  }

  function addRecord(records, value, dateKey, payload) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return;
    const date = value.date || dateKey;
    if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return;
    const hasQueues = value.queues && typeof value.queues === "object" && Object.keys(value.queues).length > 0;
    const sourceStatus = value.sourceStatus
      || (value === payload || hasQueues ? payload.sourceStatus : undefined);

    records.set(date, {
      ...value,
      date,
      sourceStatus,
      updatedAt: value.updatedAt || payload.updatedAt
    });
  }

  function collectRecords(payload) {
    const records = new Map();
    addRecord(records, payload, payload.date, payload);
    const baseDate = typeof payload.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(payload.date)
      ? payload.date
      : kyivDateString();
    for (const day of Object.keys(dayOffsets)) {
      addRecord(records, payload[day], shiftDate(baseDate, dayOffsets[day]), payload);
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
    if (state.schedule && !isPayloadFresher(data, state.schedule)) return;

    state.schedule = data;
    const incomingRecords = collectRecords(data);
    if (state.queue) {
      const schedules = {};
      for (const [date, record] of incomingRecords) {
        if (record.sourceStatus !== "live" && record.sourceStatus !== "no_outages") continue;
        const queueData = record.queues?.[state.queue];
        const intervals = normalizeIntervals(rawQueueIntervals(queueData), record.sourceStatus);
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
    const sourceStatus = record?.sourceStatus || (record ? state.schedule?.sourceStatus : undefined);
    const intervals = normalizeIntervals(rawQueueIntervals(queueData, day), sourceStatus);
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

  function intervalPhase(day, interval, nowMinute) {
    if (day === "yesterday") return "past";
    if (day === "tomorrow") return "future";
    if (interval.end <= nowMinute) return "past";
    if (interval.start <= nowMinute && nowMinute < interval.end) return "current";
    return "future";
  }

  function computeVisualSegments(intervals) {
    const slots = [];
    let cursor = 0;
    for (const item of intervals) {
      if (item.start > cursor) {
        slots.push({ start: cursor, end: item.start, status: "unknown", changed: false });
      }
      slots.push({ ...item });
      cursor = item.end;
    }
    if (cursor < 1440) {
      slots.push({ start: cursor, end: 1440, status: "unknown", changed: false });
    }
    if (slots.length === 0) {
      return [{ start: 0, end: 1440, status: "unknown", vStartPct: 0, vEndPct: 100 }];
    }
    if (slots.length === 1) {
      return [{ ...slots[0], vStartPct: 0, vEndPct: 100 }];
    }

    const n = slots.length;
    const minFrac = Math.min(0.135, 0.82 / n);
    const rawFracs = slots.map((s) => (s.end - s.start) / 1440);
    let deficits = 0;
    let excesses = 0;
    for (const r of rawFracs) {
      if (r < minFrac) deficits += minFrac - r;
      else excesses += r - minFrac;
    }

    const visualFracs = rawFracs.map((r) => {
      if (deficits <= 0 || excesses <= 0) return r;
      if (r < minFrac) return minFrac;
      return r - deficits * ((r - minFrac) / excesses);
    });

    let accPct = 0;
    return slots.map((slot, idx) => {
      const vStartPct = accPct;
      const isLast = idx === n - 1;
      accPct = isLast ? 100 : accPct + visualFracs[idx] * 100;
      return {
        ...slot,
        vStartPct,
        vEndPct: accPct
      };
    });
  }

  function interpolateVisualPct(visualSegments, minute) {
    if (!Array.isArray(visualSegments) || visualSegments.length === 0) {
      return Math.max(0, Math.min(100, minute / 14.4));
    }
    if (minute <= 0) return 0;
    if (minute >= 1440) return 100;
    for (const seg of visualSegments) {
      if (minute >= seg.start && minute <= seg.end) {
        const span = Math.max(1, seg.end - seg.start);
        const t = (minute - seg.start) / span;
        return seg.vStartPct + t * (seg.vEndPct - seg.vStartPct);
      }
    }
    return Math.max(0, Math.min(100, minute / 14.4));
  }

  function buildBoundaryItems(visualSegments, published) {
    if (!published || visualSegments.length === 0) {
      return [0, 360, 720, 1080, 1440].map((minute, idx, arr) => ({
        minute,
        pct: minute / 14.4,
        isPowerOn: false,
        priority: idx === 0 || idx === arr.length - 1 ? 1 : 2
      }));
    }

    const items = [];
    items.push({
      minute: 0,
      pct: 0,
      isPowerOn: false,
      priority: 1
    });

    for (let i = 1; i < visualSegments.length; i += 1) {
      const prev = visualSegments[i - 1];
      const curr = visualSegments[i];
      const isPowerOn = (prev.status === "off" || prev.status === "possible") && curr.status === "on";
      items.push({
        minute: curr.start,
        pct: curr.vStartPct,
        isPowerOn,
        priority: 2
      });
    }

    items.push({
      minute: 1440,
      pct: 100,
      isPowerOn: false,
      priority: 1
    });
    return items;
  }

  function layoutLabelsFor(bottomContainer, topContainer, wrapEl, trackEl, items) {
    if (!bottomContainer) return;
    bottomContainer.replaceChildren();
    if (topContainer) topContainer.replaceChildren();

    if (!items || items.length === 0) {
      if (wrapEl) wrapEl.classList.remove("has-top-labels");
      return;
    }

    const width = bottomContainer.clientWidth || trackEl?.clientWidth || 300;
    const gap = 6;
    const measured = items.map((item) => {
      const el = document.createElement("span");
      el.className = `hour-label${item.isPowerOn ? " is-power-on" : ""}`;
      el.textContent = formatTime(item.minute, item.minute === 1440);
      bottomContainer.append(el);
      const textW = el.offsetWidth > 0 ? el.offsetWidth : 31;
      el.remove();
      const exactX = (width * item.pct) / 100;
      return {
        ...item,
        textW,
        exactX
      };
    });

    const clampLeft = (left, textW) => Math.max(0, Math.min(Math.max(0, width - textW), left));
    const overlapsRow = (row, candLeft, textW) => {
      const candRight = candLeft + textW;
      return row.some((placed) => candLeft < placed.right + gap && candRight + gap > placed.left);
    };

    const tryFit = (row, item, allowNudge) => {
      const centered = clampLeft(item.exactX - item.textW / 2, item.textW);
      if (!overlapsRow(row, centered, item.textW)) return centered;
      if (!allowNudge) return null;

      for (const delta of [-8, 8, -14, 14, -20, 20]) {
        const nudged = clampLeft(item.exactX - item.textW / 2 + delta, item.textW);
        if (Math.abs(nudged + item.textW / 2 - item.exactX) <= 22 && !overlapsRow(row, nudged, item.textW)) {
          return nudged;
        }
      }
      return null;
    };

    const bottomRow = [];
    const topRow = [];
    const ordered = [...measured].sort((a, b) =>
      b.priority - a.priority || a.minute - b.minute
    );

    for (const item of ordered) {
      let placedLeft = tryFit(bottomRow, item, false);
      if (placedLeft !== null) {
        bottomRow.push({ ...item, left: placedLeft, right: placedLeft + item.textW });
        continue;
      }
      if (topContainer) {
        placedLeft = tryFit(topRow, item, false);
        if (placedLeft !== null) {
          topRow.push({ ...item, left: placedLeft, right: placedLeft + item.textW });
          continue;
        }
      }
      placedLeft = tryFit(bottomRow, item, true);
      if (placedLeft !== null) {
        bottomRow.push({ ...item, left: placedLeft, right: placedLeft + item.textW });
        continue;
      }
      if (topContainer) {
        placedLeft = tryFit(topRow, item, true);
        if (placedLeft !== null) {
          topRow.push({ ...item, left: placedLeft, right: placedLeft + item.textW });
        }
      }
    }

    const appendPlaced = (container, placedList) => {
      for (const p of placedList.sort((a, b) => a.minute - b.minute)) {
        const tick = document.createElement("span");
        tick.className = `boundary-tick${p.isPowerOn ? " is-power-on" : ""}`;
        tick.style.left = `${p.pct.toFixed(4)}%`;

        const label = document.createElement("span");
        label.className = `hour-label${p.isPowerOn ? " is-power-on" : ""}`;
        label.textContent = formatTime(p.minute, p.minute === 1440);
        label.style.left = `${p.left.toFixed(2)}px`;
        container.append(tick, label);
      }
    };

    appendPlaced(bottomContainer, bottomRow);
    if (topContainer) {
      appendPlaced(topContainer, topRow);
    }
    if (wrapEl) {
      wrapEl.classList.toggle("has-top-labels", topRow.length > 0);
    }
  }

  function layoutHourLabels() {
    layoutLabelsFor(
      elements.hourLabels,
      elements.timelineTopLabels,
      elements.timelineWrap,
      elements.timeline,
      state.boundaryItems
    );
    if (elements.tomorrowHourLabels && state.tomorrowBoundaryItems.length > 0) {
      layoutLabelsFor(
        elements.tomorrowHourLabels,
        elements.tomorrowTopLabels,
        elements.tomorrowTimelineWrap,
        elements.tomorrowTimeline,
        state.tomorrowBoundaryItems
      );
    }
  }

  function updateNowMarker() {
    if (document.hidden || state.day !== "today" || !state.queue || !state.nowMarkerEl) return;
    const clock = currentKyivClock();
    if (state.lastRenderedKyivDate && clock.dateStr !== state.lastRenderedKyivDate) {
      render();
      return;
    }
    const pct = interpolateVisualPct(state.visualSegments, clock.minuteExact);
    state.nowMarkerEl.style.setProperty(
      "--now-marker-pct",
      `${Math.max(0, Math.min(100, pct)).toFixed(4)}%`
    );
  }

  function renderTimeline(schedule, nowMinute) {
    elements.timeline.replaceChildren();
    if (state.nowMarkerEl) {
      state.nowMarkerEl.remove();
      state.nowMarkerEl = null;
    }

    const changedSet = new Map();
    for (const [index, interval] of schedule.intervals.entries()) {
      if (schedule.changedIntervals.has(index)) {
        changedSet.set(`${interval.start}-${interval.end}`, true);
      }
    }

    const visualSegments = schedule.published
      ? computeVisualSegments(schedule.intervals)
      : [{ start: 0, end: 1440, status: "unknown", vStartPct: 0, vEndPct: 100 }];
    state.visualSegments = visualSegments;

    for (const [index, segmentData] of visualSegments.entries()) {
      const segment = document.createElement("span");
      const changed = changedSet.has(`${segmentData.start}-${segmentData.end}`);
      const phase = intervalPhase(schedule.day, segmentData, nowMinute);
      const seamClass = index > 0 ? " has-seam" : "";
      const centerPct = (segmentData.vStartPct + segmentData.vEndPct) / 2;
      const durationStr = formatDuration(segmentData.end - segmentData.start);
      const stateLabel = (statusLabels[segmentData.status] || statusLabels.unknown).toLowerCase();
      const tooltipText = `${formatTime(segmentData.start)} – ${formatTime(segmentData.end, true)} · ${durationStr} ${stateLabel}`;

      segment.className = `timeline-segment ${segmentData.status} is-${phase}${seamClass}${changed ? " changed" : ""}`;
      segment.style.left = `${segmentData.vStartPct.toFixed(4)}%`;
      segment.style.width = `${(segmentData.vEndPct - segmentData.vStartPct).toFixed(4)}%`;
      segment.title = tooltipText;
      segment.addEventListener("mouseenter", () => showSegmentTooltip(tooltipText, centerPct));
      segment.addEventListener("mouseleave", hideSegmentTooltip);
      elements.timeline.append(segment);
    }

    state.boundaryItems = buildBoundaryItems(visualSegments, schedule.published);
    layoutHourLabels();

    if (schedule.day === "today" && schedule.published) {
      const marker = document.createElement("span");
      marker.className = "now-marker";
      marker.setAttribute("aria-hidden", "true");
      const pct = interpolateVisualPct(visualSegments, nowMinute);
      marker.style.setProperty(
        "--now-marker-pct",
        `${Math.max(0, Math.min(100, pct)).toFixed(4)}%`
      );
      (elements.timelineTrackArea || elements.timelineWrap || elements.timeline).append(marker);
      state.nowMarkerEl = marker;
    }
    elements.timelineEmpty.hidden = true;
  }

  function showSegmentTooltip(text, centerPct) {
    if (!elements.timelineTooltip) return;
    elements.timelineTooltip.textContent = text;
    elements.timelineTooltip.style.left = `${Math.max(12, Math.min(88, centerPct)).toFixed(2)}%`;
    elements.timelineTooltip.hidden = false;
  }

  function hideSegmentTooltip() {
    if (!elements.timelineTooltip) return;
    elements.timelineTooltip.hidden = true;
  }

  function buildIntervalRow(interval, changedIntervals, index, day, nowMinute) {
    const row = document.createElement("div");
    const previousInterval = changedIntervals.get(index);
    const changed = changedIntervals.has(index);
    const phase = intervalPhase(day, interval, nowMinute);
    row.className = `interval-row ${interval.status} is-${phase}${changed ? " changed" : ""}`;

    const time = document.createElement("div");
    time.className = "interval-time";

    const rangeRow = document.createElement("div");
    rangeRow.className = "interval-range-row";

    const currentTime = document.createElement("span");
    currentTime.className = "interval-time-current";
    currentTime.textContent = `${formatTime(interval.start)} — ${formatTime(interval.end, true)}`;
    rangeRow.append(currentTime);

    const duration = document.createElement("span");
    duration.className = "interval-duration";
    duration.textContent = formatDuration(interval.end - interval.start);
    rangeRow.append(duration);

    time.append(rangeRow);

    if (previousInterval) {
      const prevTime = document.createElement("span");
      prevTime.className = "interval-time-previous";
      prevTime.textContent = `було ${formatTime(previousInterval.start)} — ${formatTime(previousInterval.end, true)}`;
      time.append(prevTime);
    }

    const meta = document.createElement("div");
    meta.className = "interval-meta";

    if (phase === "current") {
      const nowBadge = document.createElement("span");
      nowBadge.className = "interval-now-badge";
      nowBadge.textContent = "Зараз";
      meta.append(nowBadge);
    }

    if (changed) {
      const badge = document.createElement("span");
      badge.className = "interval-change-badge";
      badge.textContent = "Змінено";
      meta.append(badge);
    }

    const stateLabel = document.createElement("span");
    stateLabel.className = "interval-state";
    const dot = document.createElement("i");
    dot.setAttribute("aria-hidden", "true");
    stateLabel.append(dot, document.createTextNode(statusLabels[interval.status] || statusLabels.unknown));
    meta.append(stateLabel);

    row.append(time, meta);
    return row;
  }

  function renderIntervals(schedule, nowMinute) {
    elements.intervalList.replaceChildren();
    const onMinutes = schedule.intervals
      .filter((item) => item.status === "on")
      .reduce((sum, item) => sum + item.end - item.start, 0);
    const offMinutes = schedule.intervals
      .filter((item) => item.status === "off" || item.status === "possible")
      .reduce((sum, item) => sum + item.end - item.start, 0);

    elements.balance.innerHTML = schedule.published
      ? `Зі світлом: <strong>${formatDuration(onMinutes)}</strong> <span>•</span> Без світла: <strong>${formatDuration(offMinutes)}</strong>`
      : "Зі світлом: — <span>•</span> Без світла: —";
    elements.intervalCount.textContent = formatIntervalCount(schedule.intervals.length);

    for (const [index, interval] of schedule.intervals.entries()) {
      elements.intervalList.append(
        buildIntervalRow(interval, schedule.changedIntervals, index, schedule.day, nowMinute)
      );
    }
  }

  function renderTomorrowDesktop(nowMinute) {
    if (!elements.tomorrowDesktopSection) return;
    if (state.day !== "today" || !state.queue) {
      elements.tomorrowDesktopSection.hidden = true;
      state.tomorrowBoundaryItems = [];
      return;
    }

    elements.tomorrowDesktopSection.hidden = false;
    const tomorrow = readDaySchedule("tomorrow");
    if (elements.tomorrowDesktopDate) elements.tomorrowDesktopDate.textContent = tomorrow.date;

    const hasSchedule = tomorrow.published && tomorrow.intervals.length > 0;
    if (elements.tomorrowDesktopEmpty) elements.tomorrowDesktopEmpty.hidden = hasSchedule;
    if (elements.tomorrowDesktopContent) elements.tomorrowDesktopContent.hidden = !hasSchedule;

    if (!hasSchedule) {
      if (elements.tomorrowDesktopBalance) elements.tomorrowDesktopBalance.textContent = "Очікується";
      state.tomorrowBoundaryItems = [];
      return;
    }

    const onMin = tomorrow.intervals
      .filter((i) => i.status === "on")
      .reduce((sum, i) => sum + i.end - i.start, 0);
    const offMin = tomorrow.intervals
      .filter((i) => i.status === "off" || i.status === "possible")
      .reduce((sum, i) => sum + i.end - i.start, 0);
    if (elements.tomorrowDesktopBalance) {
      elements.tomorrowDesktopBalance.textContent = `+${formatDuration(onMin)} / -${formatDuration(offMin)}`;
    }

    const visualSegments = computeVisualSegments(tomorrow.intervals);
    if (elements.tomorrowTimeline) {
      elements.tomorrowTimeline.replaceChildren();
      for (const [index, seg] of visualSegments.entries()) {
        const el = document.createElement("span");
        const seamClass = index > 0 ? " has-seam" : "";
        el.className = `timeline-segment ${seg.status} is-future${seamClass}`;
        el.style.left = `${seg.vStartPct.toFixed(4)}%`;
        el.style.width = `${(seg.vEndPct - seg.vStartPct).toFixed(4)}%`;
        el.title = `${formatTime(seg.start)} – ${formatTime(seg.end, true)} · ${formatDuration(seg.end - seg.start)}`;
        elements.tomorrowTimeline.append(el);
      }
    }

    state.tomorrowBoundaryItems = buildBoundaryItems(visualSegments, true);
    layoutLabelsFor(
      elements.tomorrowHourLabels,
      elements.tomorrowTopLabels,
      elements.tomorrowTimelineWrap,
      elements.tomorrowTimeline,
      state.tomorrowBoundaryItems
    );

    if (elements.tomorrowIntervalList) {
      elements.tomorrowIntervalList.replaceChildren();
      const emptyChanges = new Map();
      for (const [idx, interval] of tomorrow.intervals.entries()) {
        elements.tomorrowIntervalList.append(
          buildIntervalRow(interval, emptyChanges, idx, "tomorrow", nowMinute)
        );
      }
    }
  }

  function resolveMidnightContinuity(today, currentInterval, tomorrow) {
    if (currentInterval.end < 1440) {
      const nextToday = today.intervals.find((item) => item.start >= currentInterval.end);
      return {
        hasNextChange: true,
        minutesUntilChange: currentInterval.end,
        nextChangeLabel: formatTime(currentInterval.end, false),
        nextStatus: nextToday?.status || (currentInterval.status === "on" ? "off" : "on"),
        nextDurationMinutes: nextToday ? nextToday.end - nextToday.start : null,
        totalEndMinuteFromTodayStart: currentInterval.end,
        totalEndLabel: formatTime(currentInterval.end, false)
      };
    }

    if (tomorrow.published && tomorrow.intervals.length > 0) {
      let cursor = 0;
      let changeMinuteTomorrow = null;
      let nextTomorrow = null;
      for (const item of tomorrow.intervals) {
        if (item.start > cursor) {
          changeMinuteTomorrow = cursor;
          nextTomorrow = { start: cursor, end: item.start, status: "unknown" };
          break;
        }
        if (item.status !== currentInterval.status) {
          changeMinuteTomorrow = item.start;
          nextTomorrow = item;
          break;
        }
        cursor = item.end;
      }

      if (changeMinuteTomorrow !== null) {
        return {
          hasNextChange: true,
          minutesUntilChange: 1440 + changeMinuteTomorrow,
          nextChangeLabel: formatTime(changeMinuteTomorrow, changeMinuteTomorrow === 1440),
          nextStatus: nextTomorrow?.status || "unknown",
          nextDurationMinutes: nextTomorrow ? nextTomorrow.end - nextTomorrow.start : null,
          totalEndMinuteFromTodayStart: 1440 + changeMinuteTomorrow,
          totalEndLabel: formatTime(changeMinuteTomorrow, changeMinuteTomorrow === 1440)
        };
      }
    }

    return {
      hasNextChange: false,
      minutesUntilChange: 1440,
      nextChangeLabel: null,
      nextStatus: null,
      nextDurationMinutes: null,
      totalEndMinuteFromTodayStart: 1440,
      totalEndLabel: "24:00"
    };
  }

  function syncHeroCard() {
    const clock = currentKyivClock();
    if (state.lastRenderedKyivDate && clock.dateStr !== state.lastRenderedKyivDate) {
      render();
      return;
    }

    if (!state.queue) {
      elements.view.hidden = true;
      return;
    }

    const today = readDaySchedule("today");
    if (!today.published) {
      window.updateHeroCard?.(null);
      return;
    }

    const nowMinute = clock.minuteExact;
    const currentInterval = today.intervals.find((interval) =>
      interval.start <= nowMinute && nowMinute < interval.end
    );
    if (!currentInterval || currentInterval.status === "unknown") {
      window.updateHeroCard?.(null);
      return;
    }

    const tomorrow = readDaySchedule("tomorrow");
    const continuity = resolveMidnightContinuity(today, currentInterval, tomorrow);
    const now = clock.nowMs;
    const boundaryAt = now + (currentInterval.end - nowMinute) * 60 * 1000;
    const countdownTo = continuity.hasNextChange
      ? now + (continuity.minutesUntilChange - nowMinute) * 60 * 1000
      : null;
    const periodStartAt = now + (currentInterval.start - nowMinute) * 60 * 1000;
    const periodEndAt = now + (continuity.totalEndMinuteFromTodayStart - nowMinute) * 60 * 1000;

    let caption = "";
    let eventText = "";

    if (currentInterval.status === "off") {
      const elapsed = Math.max(0, nowMinute - currentInterval.start);
      const remaining = Math.max(0, continuity.totalEndMinuteFromTodayStart - nowMinute);
      caption = continuity.hasNextChange
        ? `Без світла вже ${formatDuration(elapsed)} · залишилось ${formatDuration(remaining)}`
        : `Без світла вже ${formatDuration(elapsed)} · до кінця доби`;
      eventText = continuity.hasNextChange
        ? `Увімкнення о ${continuity.nextChangeLabel}`
        : "Дані після 24:00 відсутні";
    } else if (currentInterval.status === "possible") {
      const remaining = Math.max(0, continuity.totalEndMinuteFromTodayStart - nowMinute);
      caption = continuity.hasNextChange
        ? `Імовірна зона відключення · ще ${formatDuration(remaining)}`
        : "Імовірна зона до кінця доби";
      eventText = continuity.hasNextChange
        ? `${continuity.nextStatus === "on" ? "Світло є" : "Зміна"} з ${continuity.nextChangeLabel}`
        : "Дані після 24:00 відсутні";
    } else {
      if (continuity.hasNextChange) {
        const durPart = continuity.nextDurationMinutes
          ? ` · триватиме ${formatDuration(continuity.nextDurationMinutes)}`
          : "";
        caption = continuity.nextStatus === "possible"
          ? `Можливе вимкнення${durPart}`
          : `Наступне вимкнення${durPart}`;
        eventText = continuity.nextStatus === "possible"
          ? `Можливе вимкнення о ${continuity.nextChangeLabel}`
          : `Вимкнення о ${continuity.nextChangeLabel}`;
      } else {
        caption = tomorrow.published
          ? "Відключень на найближчу добу немає"
          : "Поточний графік до кінця доби";
        eventText = tomorrow.published
          ? "Світло без обмежень"
          : "Дані після 24:00 відсутні";
      }
    }

    const updatedAtRaw = today.record?.updatedAt || state.schedule?.updatedAt;
    const updatedText = updatedAtRaw && Number.isFinite(Date.parse(updatedAtRaw))
      ? `Оновлено о ${timeFormatter.format(new Date(updatedAtRaw))}`
      : "Оновлено щойно";

    window.updateHeroCard?.({
      status: currentInterval.status,
      statusText: statusLabels[currentInterval.status],
      updatedText,
      caption,
      eventText,
      countdownTo,
      boundaryAt,
      periodStartAt,
      periodEndAt,
      periodStart: formatTime(currentInterval.start),
      periodEnd: continuity.totalEndLabel
    });
  }

  function setDay(day) {
    if (!Object.prototype.hasOwnProperty.call(dayOffsets, day) || state.day === day) return;
    state.day = day;
    render();
  }

  function render() {
    const clock = currentKyivClock();
    state.lastRenderedKyivDate = clock.dateStr;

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
    renderTimeline(schedule, clock.minuteExact);
    renderIntervals(schedule, clock.minuteExact);
    renderTomorrowDesktop(clock.minuteExact);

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

  function fallbackCopyText(text) {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.append(area);
    area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  }

  function drawRoundedRectPath(ctx, x, y, w, h, r) {
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }

  function drawRunaVectorLogo(ctx, x, y, size) {
    drawRoundedRectPath(ctx, x, y, size, size, size * 0.24);
    ctx.fillStyle = "#0F0F11";
    ctx.fill();
    ctx.strokeStyle = "rgba(221, 163, 90, 0.55)";
    ctx.lineWidth = 1.25;
    ctx.stroke();

    const grad = ctx.createLinearGradient(x, y + size * 0.14, x, y + size * 0.86);
    grad.addColorStop(0, "#F9D185");
    grad.addColorStop(0.5, "#DDA35A");
    grad.addColorStop(1, "#BD6E27");

    ctx.save();
    ctx.translate(x, y);
    const s = size / 24;
    ctx.scale(s, s);
    ctx.strokeStyle = grad;
    ctx.lineWidth = 1.65;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";

    // Central spear + cross rune
    ctx.beginPath();
    ctx.moveTo(12, 3.2);
    ctx.lineTo(12, 20.8);
    ctx.moveTo(9.4, 7.2);
    ctx.lineTo(12, 3.2);
    ctx.lineTo(14.6, 7.2);
    ctx.lineTo(9.4, 7.2);
    ctx.moveTo(9.4, 17.5);
    ctx.lineTo(12, 20.8);
    ctx.lineTo(14.6, 17.5);
    ctx.moveTo(9.5, 9.6);
    ctx.lineTo(14.5, 14.4);
    ctx.moveTo(14.5, 9.6);
    ctx.lineTo(9.5, 14.4);
    // Left & right angular wings
    ctx.moveTo(5.6, 5.4);
    ctx.lineTo(5.6, 18.4);
    ctx.lineTo(8.6, 15.2);
    ctx.lineTo(8.6, 8.6);
    ctx.closePath();
    ctx.moveTo(18.4, 5.4);
    ctx.lineTo(18.4, 18.4);
    ctx.lineTo(15.4, 15.2);
    ctx.lineTo(15.4, 8.6);
    ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }

  async function renderScheduleCardPng(schedule, clock) {
    if (typeof document.createElement !== "function") return null;
    const canvas = document.createElement("canvas");
    if (!canvas || typeof canvas.getContext !== "function") return null;

    const intervals = schedule.published ? schedule.intervals : [];
    const cols = intervals.length >= 2 ? 2 : 1;
    const rowsCount = Math.max(1, Math.ceil(intervals.length / cols));
    const rowH = 44;
    const rowGap = 8;
    const listH = intervals.length > 0 ? rowsCount * rowH + (rowsCount - 1) * rowGap : 48;

    const W = 540;
    const outerPad = 18;
    const innerPad = 24;
    const cardW = W - outerPad * 2;
    const innerW = cardW - innerPad * 2;
    const cardX = outerPad;
    const cardY = outerPad;

    const headerH = 52;
    const statusH = 62;
    const timelineBlockH = 104;
    const listHeaderH = 28;
    const footerH = 38;
    const cardH = innerPad + headerH + 16 + statusH + 18 + timelineBlockH + 14 + listHeaderH + listH + 18 + footerH + innerPad;
    const H = outerPad * 2 + cardH;

    const scale = 2;
    canvas.width = W * scale;
    canvas.height = H * scale;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.scale(scale, scale);

    // Background & main card
    ctx.fillStyle = "#0F0F11";
    ctx.fillRect(0, 0, W, H);

    drawRoundedRectPath(ctx, cardX, cardY, cardW, cardH, 22);
    ctx.fillStyle = "#161619";
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = "rgba(249, 209, 133, 0.16)";
    ctx.stroke();

    const leftX = cardX + innerPad;
    let y = cardY + innerPad;

    // Header: pure-vector Runa logo (taint-safe in file:// WebView) + Queue badge + Date
    drawRunaVectorLogo(ctx, leftX, y, 40);

    ctx.fillStyle = "#EAE6DF";
    ctx.font = "800 21px sans-serif";
    ctx.fillText("Runa", leftX + 52, y + 20);
    ctx.fillStyle = "#7C776E";
    ctx.font = "600 11px sans-serif";
    ctx.fillText("Хмельницька область", leftX + 52, y + 36);

    const queueLabel = `Черга ${state.queue || "—"}`;
    ctx.font = "700 13px sans-serif";
    const qWidth = ctx.measureText(queueLabel).width + 22;
    const qX = leftX + innerW - qWidth;
    drawRoundedRectPath(ctx, qX, y + 1, qWidth, 26, 8);
    ctx.fillStyle = "rgba(221, 163, 90, 0.14)";
    ctx.fill();
    ctx.strokeStyle = "rgba(221, 163, 90, 0.36)";
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.fillStyle = "#DDA35A";
    ctx.textAlign = "center";
    ctx.fillText(queueLabel, qX + qWidth / 2, y + 18);

    ctx.textAlign = "right";
    ctx.fillStyle = "#B4AEA4";
    ctx.font = "600 11px sans-serif";
    ctx.fillText(`${dayLabels[state.day]} · ${schedule.date}`, leftX + innerW, y + 42);
    ctx.textAlign = "left";

    y += headerH + 16;

    // Status + balance strip
    const onMinutes = intervals.filter((i) => i.status === "on").reduce((s, i) => s + i.end - i.start, 0);
    const offMinutes = intervals.filter((i) => i.status === "off" || i.status === "possible").reduce((s, i) => s + i.end - i.start, 0);

    let statusTitle = schedule.published ? "Розклад опубліковано" : "Графік ще не опубліковано";
    let statusColor = "#7C776E";
    let powerOnClock = null;

    if (schedule.published && state.day === "today") {
      const curr = intervals.find((i) => i.start <= clock.minuteExact && clock.minuteExact < i.end);
      if (curr) {
        statusTitle = statusLabels[curr.status] || statusLabels.unknown;
        statusColor = curr.status === "on" ? "#58B478" : curr.status === "off" ? "#D95F52" : "#DDA35A";
        if (curr.status === "off" && curr.end < 1440) {
          powerOnClock = formatTime(curr.end, false);
        }
      }
    }

    drawRoundedRectPath(ctx, leftX, y, innerW, statusH, 14);
    ctx.fillStyle = "#1D1D22";
    ctx.fill();
    ctx.strokeStyle = "rgba(249, 209, 133, 0.11)";
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(leftX + 18, y + 23, 5, 0, Math.PI * 2);
    ctx.fillStyle = statusColor;
    ctx.fill();

    ctx.fillStyle = "#EAE6DF";
    ctx.font = "700 15px sans-serif";
    ctx.fillText(statusTitle, leftX + 32, y + 28);

    if (powerOnClock) {
      const prefix = "Увімкнення о ";
      ctx.font = "600 12px sans-serif";
      const prefW = ctx.measureText(prefix).width;
      ctx.fillStyle = "#B4AEA4";
      ctx.fillText(prefix, leftX + 32, y + 48);
      ctx.fillStyle = "#58B478";
      ctx.font = "700 12px sans-serif";
      ctx.fillText(powerOnClock, leftX + 32 + prefW, y + 48);
    } else if (schedule.published) {
      ctx.fillStyle = "#B4AEA4";
      ctx.font = "600 12px sans-serif";
      ctx.fillText(`Зі світлом: ${formatDuration(onMinutes)}  ·  Без світла: ${formatDuration(offMinutes)}`, leftX + 32, y + 48);
    }

    if (schedule.published && powerOnClock) {
      ctx.textAlign = "right";
      ctx.fillStyle = "#B4AEA4";
      ctx.font = "600 11px sans-serif";
      ctx.fillText(`+${formatDuration(onMinutes)} / -${formatDuration(offMinutes)}`, leftX + innerW - 14, y + 27);
      ctx.textAlign = "left";
    }

    y += statusH + 18;

    // 24h continuous timeline + two-level green-highlighted labels
    ctx.fillStyle = "#7C776E";
    ctx.font = "700 10px sans-serif";
    ctx.fillText("24-ГОДИННА ШКАЛА", leftX, y + 10);
    ctx.textAlign = "right";
    ctx.fillText("00 — 24", leftX + innerW, y + 10);
    ctx.textAlign = "left";

    const visualSegments = schedule.published
      ? computeVisualSegments(intervals)
      : [{ start: 0, end: 1440, status: "unknown", vStartPct: 0, vEndPct: 100 }];

    const barY = y + 42;
    const barH = 26;

    ctx.save();
    drawRoundedRectPath(ctx, leftX, barY, innerW, barH, 13);
    ctx.clip();

    ctx.fillStyle = "#202026";
    ctx.fillRect(leftX, barY, innerW, barH);

    for (const seg of visualSegments) {
      const sx = leftX + (innerW * seg.vStartPct) / 100;
      const sw = (innerW * (seg.vEndPct - seg.vStartPct)) / 100;
      ctx.fillStyle = seg.status === "on"
        ? "#58B478"
        : seg.status === "off"
          ? "#D95F52"
          : seg.status === "possible"
            ? "#DDA35A"
            : "#5E5B55";
      ctx.fillRect(sx, barY, sw + 0.5, barH);
    }

    ctx.fillStyle = "#0F0F11";
    for (let i = 1; i < visualSegments.length; i += 1) {
      const sx = leftX + (innerW * visualSegments[i].vStartPct) / 100;
      ctx.fillRect(sx - 1, barY, 2, barH);
    }
    ctx.restore();

    if (schedule.published && state.day === "today") {
      const pct = interpolateVisualPct(visualSegments, clock.minuteExact);
      const mx = leftX + (innerW * pct) / 100;
      ctx.fillStyle = "#0F0F11";
      ctx.fillRect(mx - 2, barY - 4, 4, barH + 8);
      ctx.fillStyle = "#F9D185";
      ctx.fillRect(mx - 1, barY - 4, 2, barH + 8);
    }

    // Place boundary labels on bottom & top rows cleanly
    const bItems = buildBoundaryItems(visualSegments, schedule.published);
    ctx.font = "700 10px sans-serif";
    const gapPx = 6;
    const bottomPlaced = [];
    const topPlaced = [];
    const overlaps = (row, candL, w) => row.some((p) => candL < p.right + gapPx && candL + w + gapPx > p.left);
    const orderedB = [...bItems].sort((a, b) => b.priority - a.priority || a.minute - b.minute);

    for (const item of orderedB) {
      const txt = formatTime(item.minute, item.minute === 1440);
      const tw = ctx.measureText(txt).width;
      const exactX = (innerW * item.pct) / 100;
      const centered = Math.max(0, Math.min(innerW - tw, exactX - tw / 2));
      if (!overlaps(bottomPlaced, centered, tw)) {
        bottomPlaced.push({ ...item, txt, tw, left: centered, right: centered + tw });
      } else if (!overlaps(topPlaced, centered, tw)) {
        topPlaced.push({ ...item, txt, tw, left: centered, right: centered + tw });
      }
    }

    for (const p of bottomPlaced) {
      const tickX = leftX + (innerW * p.pct) / 100;
      ctx.fillStyle = p.isPowerOn ? "#58B478" : "#7C776E";
      ctx.fillRect(tickX - 0.5, barY + barH + 2, 1, 4);
      ctx.fillStyle = p.isPowerOn ? "#58B478" : "#B4AEA4";
      ctx.fillText(p.txt, leftX + p.left, barY + barH + 17);
    }
    for (const p of topPlaced) {
      const tickX = leftX + (innerW * p.pct) / 100;
      ctx.fillStyle = p.isPowerOn ? "#58B478" : "#7C776E";
      ctx.fillRect(tickX - 0.5, barY - 6, 1, 4);
      ctx.fillStyle = p.isPowerOn ? "#58B478" : "#B4AEA4";
      ctx.fillText(p.txt, leftX + p.left, barY - 10);
    }

    y += timelineBlockH + 14;

    // Intervals grid
    ctx.fillStyle = "#7C776E";
    ctx.font = "700 10px sans-serif";
    ctx.fillText("ІНТЕРВАЛИ ДОБИ", leftX, y + 12);
    ctx.textAlign = "right";
    ctx.fillText(formatIntervalCount(intervals.length), leftX + innerW, y + 12);
    ctx.textAlign = "left";
    y += listHeaderH;

    if (intervals.length === 0) {
      drawRoundedRectPath(ctx, leftX, y, innerW, 46, 12);
      ctx.fillStyle = "#1D1D22";
      ctx.fill();
      ctx.fillStyle = "#7C776E";
      ctx.font = "600 12px sans-serif";
      ctx.fillText("Графік на цей день ще не опубліковано", leftX + 14, y + 27);
      y += 48;
    } else {
      const colGap = 8;
      const cellW = cols === 2 ? (innerW - colGap) / 2 : innerW;
      for (let i = 0; i < intervals.length; i += 1) {
        const item = intervals[i];
        const col = i % cols;
        const row = Math.floor(i / cols);
        const ix = leftX + col * (cellW + colGap);
        const iy = y + row * (rowH + rowGap);

        drawRoundedRectPath(ctx, ix, iy, cellW, rowH, 11);
        ctx.fillStyle = item.status === "off" ? "rgba(217, 95, 82, 0.14)" : "#1D1D22";
        ctx.fill();
        ctx.strokeStyle = item.status === "off"
          ? "rgba(217, 95, 82, 0.34)"
          : "rgba(249, 209, 133, 0.10)";
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(ix + 14, iy + 22, 3.5, 0, Math.PI * 2);
        ctx.fillStyle = item.status === "on" ? "#58B478" : item.status === "off" ? "#D95F52" : "#DDA35A";
        ctx.fill();

        ctx.fillStyle = "#EAE6DF";
        ctx.font = "700 12px sans-serif";
        ctx.fillText(`${formatTime(item.start)} — ${formatTime(item.end, true)}`, ix + 24, iy + 19);

        ctx.fillStyle = "#9E988E";
        ctx.font = "600 10px sans-serif";
        ctx.fillText(
          `${formatDuration(item.end - item.start)} · ${statusLabels[item.status] || statusLabels.unknown}`,
          ix + 24,
          iy + 34
        );
      }
      y += listH;
    }

    y += 18;
    ctx.fillStyle = "rgba(249, 209, 133, 0.10)";
    ctx.fillRect(leftX, y, innerW, 1);

    ctx.fillStyle = "#7C776E";
    ctx.font = "600 10px sans-serif";
    ctx.fillText("Джерело: Хмельницькобленерго", leftX, y + 22);
    ctx.textAlign = "right";
    ctx.fillStyle = "#DDA35A";
    ctx.fillText("kub-corporation.github.io/runa", leftX + innerW, y + 22);
    ctx.textAlign = "left";

    const dataUrl = canvas.toDataURL("image/png");
    const blob = await new Promise((resolve) => {
      if (typeof canvas.toBlob === "function") {
        canvas.toBlob((b) => resolve(b), "image/png");
      } else {
        resolve(null);
      }
    });
    return { dataUrl, blob };
  }

  function downloadBlob(blob, filename) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function shareSchedule() {
    const schedule = readDaySchedule(state.day);
    const clock = currentKyivClock();
    const intervals = schedule.published
      ? schedule.intervals.map((item) =>
        `${formatTime(item.start)}–${formatTime(item.end, true)} ${statusLabels[item.status] || statusLabels.unknown}`
      ).join("\n")
      : "Немає даних";
    const text = [
      `Runa — черга ${state.queue}`,
      `${dayLabels[state.day]}, ${schedule.date}`,
      intervals,
      "Джерело: Хмельницькобленерго"
    ].join("\n");

    try {
      const rendered = await renderScheduleCardPng(schedule, clock);

      if (rendered?.dataUrl && typeof window.RunaNative?.shareImage === "function") {
        window.RunaNative.shareImage(rendered.dataUrl, "Runa — графік", text);
        return;
      }
      if (typeof window.RunaNative?.shareText === "function") {
        window.RunaNative.shareText("Runa — графік", text);
        return;
      }

      if (rendered?.blob && typeof navigator.share === "function" && typeof File === "function") {
        const file = new File([rendered.blob], "runa-schedule.png", { type: "image/png" });
        if (typeof navigator.canShare === "function" && navigator.canShare({ files: [file] })) {
          await navigator.share({ files: [file], title: "Runa — графік", text });
          return;
        }
      }

      if (rendered?.blob) {
        downloadBlob(rendered.blob, "runa-schedule.png");
        if (navigator.clipboard?.writeText) {
          try {
            await navigator.clipboard.writeText(text);
          } catch {
            // Optional clipboard copy alongside download.
          }
        }
        showToast("Картинку графіка збережено");
        return;
      }

      if (typeof navigator.share === "function") {
        await navigator.share({ text });
        return;
      }
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
        showToast("Графік скопійовано");
        return;
      }
      if (fallbackCopyText(text)) {
        showToast("Графік скопійовано");
        return;
      }
      showToast("Не вдалося поділитися");
    } catch (error) {
      if (error?.name === "AbortError") return;
      if (fallbackCopyText(text)) {
        showToast("Графік скопійовано");
      } else {
        showToast("Не вдалося поділитися");
      }
    }
  }

  function setSyncStatus(text, tone = "neutral") {
    if (elements.syncStatusText) {
      elements.syncStatusText.textContent = text;
      elements.syncStatusText.classList.toggle("is-error", tone === "error");
      elements.syncStatusText.classList.toggle("is-fresh", tone === "fresh");
    }
    const nowText = timeFormatter.format(new Date());
    window.dispatchEvent(new CustomEvent("runa:sync-meta", {
      detail: { lastSyncText: `${nowText} (${text})` }
    }));
  }

  function payloadSignature(payload) {
    if (!payload || typeof payload !== "object") return "";
    const copy = { ...payload };
    delete copy.updatedAt;
    delete copy.checkedAt;
    return JSON.stringify(copy);
  }

  async function fetchFirstValidPayload() {
    let lastError = null;
    for (const baseUrl of STATUS_URLS) {
      try {
        const sep = baseUrl.includes("?") ? "&" : "?";
        const response = await fetch(`${baseUrl}${sep}t=${Date.now()}`, { cache: "no-store" });
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const rawText = await response.text();
        const schedule = JSON.parse(rawText);
        if (!schedule || typeof schedule !== "object" || !schedule.queues) {
          throw new Error("Invalid schedule JSON");
        }
        return { rawText, schedule };
      } catch (err) {
        lastError = err;
      }
    }
    throw lastError || new Error("No status source available");
  }

  async function fetchStatus(manual = false) {
    if (state.refreshInProgress || STATUS_URLS.length === 0) return;
    state.refreshInProgress = true;
    if (elements.syncRefreshButton) {
      elements.syncRefreshButton.classList.add("refreshing");
    }
    try {
      const prevSig = payloadSignature(state.schedule);
      const { rawText, schedule } = await fetchFirstValidPayload();
      const nextSig = payloadSignature(schedule);
      const changed = Boolean(prevSig && prevSig !== nextSig);

      state.lastFetchAt = Date.now();
      updateScheduleData(schedule);
      try {
        localStorage.setItem(STORAGE_KEY, rawText);
      } catch {
        // Storage is optional.
      }
      try {
        window.RunaNative?.cacheStatusJson?.(rawText);
      } catch {
        // Native bridge is optional.
      }

      const statusMsg = !prevSig || changed ? "Оновлено щойно" : "Змін немає";
      setSyncStatus(statusMsg, changed ? "fresh" : "neutral");
      if (manual) showToast(changed ? "Графік оновлено" : "Змін у графіку немає");
    } catch {
      setSyncStatus("Помилка мережі", "error");
      if (manual) {
        showToast(state.records.size > 0
          ? "Офлайн · показані збережені дані"
          : "Помилка мережі");
      }
    } finally {
      state.refreshInProgress = false;
      if (elements.syncRefreshButton) {
        elements.syncRefreshButton.classList.remove("refreshing");
      }
    }
  }

  function refreshSchedule(manual = true) {
    if (state.refreshInProgress) return;
    if (manual) showToast("Оновлення графіка...");
    try {
      window.RunaNative?.refreshStatus?.();
    } catch {
      // Native bridge is optional.
    }
    fetchStatus(manual);
  }

  function setupPullToRefresh() {
    let startY = null;
    let pulling = false;
    const threshold = 64;

    document.addEventListener("touchstart", (event) => {
      if (event.touches.length !== 1 || window.scrollY > 0 || state.refreshInProgress) return;
      if (document.querySelector("dialog[open]")) return;
      startY = event.touches[0].clientY;
      pulling = false;
    }, { passive: true });

    document.addEventListener("touchmove", (event) => {
      if (startY === null || event.touches.length !== 1) return;
      if (window.scrollY > 0) {
        startY = null;
        if (elements.ptrIndicator) elements.ptrIndicator.classList.remove("visible", "loading");
        return;
      }
      const delta = event.touches[0].clientY - startY;
      if (delta > 16) {
        pulling = true;
        if (elements.ptrIndicator) elements.ptrIndicator.classList.add("visible");
        if (elements.ptrText) {
          elements.ptrText.textContent = delta >= threshold ? "Відпустіть для оновлення" : "Потягніть для оновлення";
        }
      }
    }, { passive: true });

    document.addEventListener("touchend", (event) => {
      if (startY === null) return;
      const endY = event.changedTouches?.[0]?.clientY ?? startY;
      const delta = endY - startY;
      startY = null;
      if (pulling && delta >= threshold) {
        if (elements.ptrIndicator) elements.ptrIndicator.classList.add("loading");
        if (elements.ptrText) elements.ptrText.textContent = "Оновлення...";
        refreshSchedule(true);
        window.setTimeout(() => {
          if (elements.ptrIndicator) elements.ptrIndicator.classList.remove("visible", "loading");
        }, 900);
      } else if (elements.ptrIndicator) {
        elements.ptrIndicator.classList.remove("visible", "loading");
      }
      pulling = false;
    }, { passive: true });
  }

  state.queue = getSelectedQueue();
  loadRecords();
  const cached = pickFresherPayload(getNativeStatus(), getStoredStatus());
  if (cached) updateScheduleData(cached);
  render();
  setupPullToRefresh();
  if (state.queue) fetchStatus(false);

  elements.yesterdayTab.addEventListener("click", () => setDay("yesterday"));
  elements.todayTab.addEventListener("click", () => setDay("today"));
  elements.tomorrowTab.addEventListener("click", () => setDay("tomorrow"));
  elements.shareButton.addEventListener("click", shareSchedule);
  if (elements.refreshButton) {
    elements.refreshButton.addEventListener("click", () => refreshSchedule(true));
  }
  if (elements.syncRefreshButton) {
    elements.syncRefreshButton.addEventListener("click", () => refreshSchedule(true));
  }
  window.addEventListener("resize", layoutHourLabels);
  if (typeof ResizeObserver === "function") {
    const ro = new ResizeObserver(() => layoutHourLabels());
    if (elements.timelineTrackArea) ro.observe(elements.timelineTrackArea);
    if (elements.tomorrowTrackArea) ro.observe(elements.tomorrowTrackArea);
  }
  window.addEventListener("runa:share", shareSchedule);

  window.addEventListener("runa:queuechange", (event) => {
    const nextQueue = event.detail?.queue;
    if (!nextQueue) return;
    state.queue = nextQueue;
    render();
    if (Date.now() - state.lastFetchAt > RESUME_DEBOUNCE_MS) {
      fetchStatus(false);
    }
  });

  window.addEventListener("runa:refresh", (event) => {
    refreshSchedule(Boolean(event.detail?.manual ?? true));
  });
  window.addEventListener("runa:timeboundary", render);
  window.addEventListener("runa:status-updated", () => {
    const nativeStatus = getNativeStatus();
    if (nativeStatus) updateScheduleData(nativeStatus);
  });

  function triggerInstantFetch() {
    if (document.hidden || !state.queue) return;
    render();
    if (Date.now() - state.lastFetchAt > RESUME_DEBOUNCE_MS) {
      fetchStatus(false);
    }
  }

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) triggerInstantFetch();
  });
  window.addEventListener("focus", triggerInstantFetch);
  window.addEventListener("online", () => {
    if (state.queue) fetchStatus(false);
  });

  window.setInterval(() => {
    if (!document.hidden && state.queue) fetchStatus(false);
  }, POLL_INTERVAL_MS);
  window.setInterval(() => {
    if (!document.hidden) syncHeroCard();
  }, 60 * 1000);
  window.setInterval(updateNowMarker, 1000);
})();
