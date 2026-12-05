(() => {
  const queueNames = Array.from({ length: 6 }, (_, index) => [
    `${index + 1}.1`,
    `${index + 1}.2`
  ]).flat();

  const queueButton = document.getElementById("queueButton");
  const queueValue = document.getElementById("queueValue");
  const queueDialog = document.getElementById("queueDialog");
  const queueGrid = document.getElementById("queueGrid");
  const refreshButton = document.getElementById("refreshButton");
  const sheetHandle = queueDialog?.querySelector(".sheet-handle");

  function safeGetStorage(key) {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  function safeSetStorage(key, value) {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Storage is optional in restricted browsing modes.
    }
  }

  function resolveInitialQueue() {
    let nativeQueue = null;
    try {
      nativeQueue = window.RunaNative?.getSelectedQueue?.() || null;
    } catch {
      nativeQueue = null;
    }
    const localQueue = safeGetStorage("selectedQueue") || safeGetStorage("runa.queue");
    const candidate = nativeQueue && queueNames.includes(nativeQueue)
      ? nativeQueue
      : localQueue && queueNames.includes(localQueue)
        ? localQueue
        : queueNames[0];

    if (localQueue !== candidate) {
      safeSetStorage("runa.queue", candidate);
      safeSetStorage("selectedQueue", candidate);
    }
    if (nativeQueue !== candidate && window.RunaNative?.setSelectedQueue) {
      try {
        window.RunaNative.setSelectedQueue(candidate);
      } catch {
        // Ignore bridge errors.
      }
    }
    return candidate;
  }

  try {
    localStorage.removeItem("runa.theme");
  } catch {
    // Ignore storage cleanup errors.
  }

  let selectedQueue = resolveInitialQueue();
  let dragStartY = null;
  let dragOffset = 0;

  function openQueueDialog() {
    if (!queueDialog || queueDialog.open) return;
    queueDialog.classList.remove("is-closing");
    queueDialog.style.removeProperty("transform");
    queueDialog.style.removeProperty("--sheet-offset");
    queueDialog.showModal();
  }

  function closeQueueDialog(offset = 0) {
    if (!queueDialog || !queueDialog.open || queueDialog.classList.contains("is-closing")) return;
    queueDialog.style.setProperty("--sheet-offset", `${Math.max(0, offset)}px`);
    queueDialog.classList.add("is-closing");
  }

  function renderQueueOptions() {
    if (!queueGrid) return;
    queueGrid.replaceChildren();

    for (const queue of queueNames) {
      const option = document.createElement("button");
      option.className = `queue-option${queue === selectedQueue ? " selected" : ""}`;
      option.type = "button";
      option.textContent = queue;
      option.setAttribute("aria-pressed", String(queue === selectedQueue));
      option.addEventListener("click", () => {
        selectedQueue = queue;
        if (queueValue) queueValue.textContent = queue;
        safeSetStorage("runa.queue", queue);
        safeSetStorage("selectedQueue", queue);
        try {
          window.RunaNative?.setSelectedQueue?.(queue);
        } catch {
          // Ignore bridge errors.
        }
        renderQueueOptions();
        closeQueueDialog();
        window.dispatchEvent(new CustomEvent("runa:queuechange", {
          detail: { queue }
        }));
      });
      queueGrid.append(option);
    }
  }

  if (queueValue) queueValue.textContent = selectedQueue || "—";
  renderQueueOptions();

  if (queueButton && queueDialog) {
    queueButton.addEventListener("click", openQueueDialog);
    queueDialog.addEventListener("click", (event) => {
      if (event.target === queueDialog) closeQueueDialog();
    });
    queueDialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      closeQueueDialog();
    });
    queueDialog.addEventListener("animationend", (event) => {
      if (event.target !== queueDialog || !queueDialog.classList.contains("is-closing")) return;
      queueDialog.close();
      queueDialog.classList.remove("is-closing");
      queueDialog.style.removeProperty("transform");
      queueDialog.style.removeProperty("--sheet-offset");
    });
  }

  if (sheetHandle && queueDialog) {
    sheetHandle.addEventListener("pointerdown", (event) => {
      if (!queueDialog.open || queueDialog.classList.contains("is-closing")) return;
      dragStartY = event.clientY;
      dragOffset = 0;
      queueDialog.classList.add("dragging");
      sheetHandle.setPointerCapture(event.pointerId);
    });

    sheetHandle.addEventListener("pointermove", (event) => {
      if (dragStartY === null) return;
      dragOffset = Math.max(0, event.clientY - dragStartY);
      queueDialog.style.transform = `translateY(${dragOffset}px)`;
    });

    const finishSheetDrag = (event, cancelled = false) => {
      if (dragStartY === null) return;
      dragStartY = null;
      queueDialog.classList.remove("dragging");
      if (sheetHandle.hasPointerCapture(event.pointerId)) {
        sheetHandle.releasePointerCapture(event.pointerId);
      }
      if (!cancelled && dragOffset >= 90) {
        closeQueueDialog(dragOffset);
      } else {
        queueDialog.style.removeProperty("transform");
      }
      dragOffset = 0;
    };

    sheetHandle.addEventListener("pointerup", (event) => finishSheetDrag(event));
    sheetHandle.addEventListener("pointercancel", (event) => finishSheetDrag(event, true));
  }

  if (refreshButton) {
    refreshButton.addEventListener("click", () => {
      refreshButton.classList.remove("refreshing");
      window.requestAnimationFrame(() => refreshButton.classList.add("refreshing"));
      window.dispatchEvent(new CustomEvent("runa:refresh", { detail: { manual: true } }));
    });
    refreshButton.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        refreshButton.click();
      }
    });
    refreshButton.addEventListener("animationend", () => {
      refreshButton.classList.remove("refreshing");
    });
  }
})();
