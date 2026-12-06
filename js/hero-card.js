(() => {
  const elements = {
    card: document.getElementById("heroCard"),
    status: document.getElementById("statusText"),
    updated: document.getElementById("updatedLabel"),
    caption: document.getElementById("heroCaption"),
    event: document.getElementById("nextEvent"),
    countdown: document.getElementById("countdown"),
    progressTrack: document.getElementById("progressTrack"),
    progress: document.getElementById("progressFill"),
    progressLegend: document.getElementById("progressLegend"),
    periodStart: document.getElementById("periodStart"),
    periodEnd: document.getElementById("periodEnd")
  };
  if (!elements.card) return;

  const statuses = new Set(["on", "off", "possible", "unknown"]);
  let activeData = null;
  let clockTimer = 0;
  let boundaryNotified = false;

  function setHeroState(status) {
    document.body.classList.remove("state-on", "state-off", "state-possible", "state-unknown");
    document.body.classList.add(`state-${status}`);
  }

  function hideAllDetails() {
    elements.countdown.hidden = true;
    elements.progressTrack.hidden = true;
    elements.progressLegend.hidden = true;
  }

  function showNoQueue() {
    window.clearInterval(clockTimer);
    clockTimer = 0;
    activeData = null;
    elements.card.hidden = true;
    document.body.classList.remove("state-on", "state-off", "state-possible", "state-unknown");
  }

  function showNoData() {
    window.clearInterval(clockTimer);
    clockTimer = 0;
    activeData = null;
    elements.card.hidden = false;
    elements.card.className = "hero-card state-unknown";
    setHeroState("unknown");
    elements.status.textContent = "Немає даних";
    elements.updated.textContent = "";
    elements.caption.textContent = "Очікування оновлення графіка";
    elements.event.textContent = "Графік ще не завантажено";
    hideAllDetails();
  }

  function readTimestamp(value, fieldName) {
    if (value === undefined || value === null) return null;
    const timestamp = typeof value === "number" ? value : Date.parse(value);
    if (!Number.isFinite(timestamp)) {
      throw new TypeError(`${fieldName} має бути коректною датою або числом мілісекунд.`);
    }
    return timestamp;
  }

  function requireText(data, fieldName) {
    if (typeof data[fieldName] !== "string") {
      throw new TypeError(`${fieldName} має бути рядком.`);
    }
    return data[fieldName];
  }

  function formatCountdown(totalSeconds) {
    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    return [hours, minutes, seconds]
      .map((value) => String(value).padStart(2, "0"))
      .join(":");
  }

  function renderLiveValues() {
    if (!activeData) return;
    const now = Date.now();

    if (activeData.countdownTo !== null) {
      const msRemaining = Math.max(0, activeData.countdownTo - now);
      const secondsRemaining = Math.ceil(msRemaining / 1000);
      elements.countdown.textContent = formatCountdown(secondsRemaining);
    }

    if (activeData.boundaryAt !== null && now >= activeData.boundaryAt && !boundaryNotified) {
      boundaryNotified = true;
      window.dispatchEvent(new CustomEvent("runa:timeboundary"));
    }

    if (activeData.periodStartAt !== null && activeData.periodEndAt !== null) {
      const duration = activeData.periodEndAt - activeData.periodStartAt;
      const progress = Math.max(
        0,
        Math.min(100, ((now - activeData.periodStartAt) / duration) * 100)
      );
      elements.progress.style.transform = `scaleX(${progress / 100})`;
      elements.progressTrack.setAttribute("aria-valuenow", String(Math.round(progress)));
    }
  }

  function updateHeroCard(data) {
    if (!data) {
      showNoData();
      return;
    }
    if (typeof data !== "object" || Array.isArray(data)) {
      throw new TypeError("Картці потрібно передати об’єкт з даними.");
    }
    if (!statuses.has(data.status)) {
      throw new TypeError('status має бути "on", "off", "possible" або "unknown".');
    }

    const countdownTo = readTimestamp(data.countdownTo, "countdownTo");
    const periodStartAt = readTimestamp(data.periodStartAt, "periodStartAt");
    const periodEndAt = readTimestamp(data.periodEndAt, "periodEndAt");
    const explicitBoundaryAt = readTimestamp(data.boundaryAt, "boundaryAt");

    if ((periodStartAt === null) !== (periodEndAt === null)) {
      throw new TypeError("periodStartAt і periodEndAt потрібно передавати разом.");
    }
    if (periodStartAt !== null && periodEndAt <= periodStartAt) {
      throw new RangeError("periodEndAt має бути пізніше за periodStartAt.");
    }
    if (
      periodStartAt !== null
      && (typeof data.periodStart !== "string" || typeof data.periodEnd !== "string")
    ) {
      throw new TypeError("Для періоду потрібні текстові periodStart і periodEnd.");
    }

    activeData = {
      countdownTo,
      periodStartAt,
      periodEndAt,
      boundaryAt: explicitBoundaryAt ?? countdownTo ?? periodEndAt
    };
    boundaryNotified = false;

    elements.card.hidden = false;
    elements.card.className = `hero-card state-${data.status}`;
    setHeroState(data.status);
    elements.status.textContent = requireText(data, "statusText");
    elements.updated.textContent = requireText(data, "updatedText");
    elements.caption.textContent = requireText(data, "caption");
    const eventText = requireText(data, "eventText");
    if (data.status === "off") {
      const timeMatch = /(\b\d{1,2}:\d{2}\b)/.exec(eventText);
      if (timeMatch) {
        const index = timeMatch.index;
        const timeStr = timeMatch[1];
        const timeSpan = document.createElement("span");
        timeSpan.className = "power-on-time";
        timeSpan.textContent = timeStr;
        elements.event.replaceChildren(
          document.createTextNode(eventText.slice(0, index)),
          timeSpan,
          document.createTextNode(eventText.slice(index + timeStr.length))
        );
      } else {
        elements.event.textContent = eventText;
      }
    } else {
      elements.event.textContent = eventText;
    }
    elements.countdown.hidden = countdownTo === null;
    elements.progressTrack.hidden = periodStartAt === null;
    elements.progressLegend.hidden = periodStartAt === null;
    elements.periodStart.textContent = periodStartAt === null ? "—" : data.periodStart;
    elements.periodEnd.textContent = periodEndAt === null ? "—" : data.periodEnd;

    if (periodStartAt === null) {
      elements.progress.style.transform = "scaleX(0)";
      elements.progressTrack.setAttribute("aria-valuenow", "0");
    }

    renderLiveValues();
    window.clearInterval(clockTimer);
    clockTimer = 0;
    if (activeData.boundaryAt !== null || periodStartAt !== null) {
      clockTimer = window.setInterval(() => {
        if (!document.hidden) renderLiveValues();
      }, 1000);
    }
  }

  window.updateHeroCard = updateHeroCard;
  window.addEventListener("runa:hero-update", (event) => {
    updateHeroCard(event.detail);
  });
  window.addEventListener("runa:queuechange", (event) => {
    if (!event.detail?.queue) {
      showNoQueue();
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && activeData) {
      renderLiveValues();
    }
  });

  let selectedQueue = null;
  try {
    selectedQueue = window.RunaNative?.getSelectedQueue?.()
      || localStorage.getItem("selectedQueue")
      || localStorage.getItem("runa.queue");
  } catch {
    selectedQueue = null;
  }
  if (selectedQueue) {
    showNoData();
  } else {
    showNoQueue();
  }
})();
