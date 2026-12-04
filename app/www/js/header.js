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
  const sheetHandle = queueDialog.querySelector(".sheet-handle");

  function readSavedQueue() {
    try {
      const stored = localStorage.getItem("selectedQueue")
        || localStorage.getItem("runa.queue")
        || localStorage.getItem("svitlo.queue");
      return stored && queueNames.includes(stored) ? stored : null;
    } catch {
      return null;
    }
  }

  function persistQueue(queue) {
    try {
      localStorage.setItem("selectedQueue", queue);
      localStorage.setItem("runa.queue", queue);
      localStorage.setItem("svitlo.queue", queue);
    } catch {
      // localStorage is optional in restricted browsing modes.
    }
  }

  function notifyNativeQueue(queue) {
    if (!window.Capacitor?.isNativePlatform?.()) return;
    const plugin = window.Capacitor.Plugins?.SvitloNativePlugin;
    if (typeof plugin?.setSelectedQueue === "function") {
      plugin.setSelectedQueue({ queue }).catch((error) => {
        console.error("SvitloNativePlugin.setSelectedQueue failed", error);
      });
    }
  }

  const savedQueue = readSavedQueue();
  let selectedQueue = savedQueue || queueNames[0];
  if (!savedQueue) {
    persistQueue(selectedQueue);
  }

  let dragStartY = null;
  let dragOffset = 0;

  function openQueueDialog() {
    if (queueDialog.open) return;
    queueDialog.classList.remove("is-closing");
    queueDialog.style.removeProperty("transform");
    queueDialog.style.removeProperty("--sheet-offset");
    queueDialog.showModal();
  }

  function closeQueueDialog(offset = 0) {
    if (!queueDialog.open || queueDialog.classList.contains("is-closing")) return;
    queueDialog.style.setProperty("--sheet-offset", `${Math.max(0, offset)}px`);
    queueDialog.classList.add("is-closing");
  }

  function renderQueueOptions() {
    queueGrid.replaceChildren();

    for (const queue of queueNames) {
      const option = document.createElement("button");
      option.className = `queue-option${queue === selectedQueue ? " selected" : ""}`;
      option.type = "button";
      option.textContent = queue;
      option.setAttribute("aria-pressed", String(queue === selectedQueue));
      option.addEventListener("click", () => {
        selectedQueue = queue;
        queueValue.textContent = queue;
        persistQueue(queue);
        notifyNativeQueue(queue);
        renderQueueOptions();
        closeQueueDialog();
        window.dispatchEvent(new CustomEvent("runa:queuechange", {
          detail: { queue }
        }));
      });
      queueGrid.append(option);
    }
  }

  queueValue.textContent = selectedQueue || "—";
  renderQueueOptions();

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

  function finishSheetDrag(event, cancelled = false) {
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
  }

  sheetHandle.addEventListener("pointerup", (event) => {
    finishSheetDrag(event);
  });
  sheetHandle.addEventListener("pointercancel", (event) => {
    finishSheetDrag(event, true);
  });

  refreshButton.addEventListener("click", () => {
    refreshButton.classList.remove("refreshing");
    window.requestAnimationFrame(() => refreshButton.classList.add("refreshing"));
    window.dispatchEvent(new CustomEvent("runa:refresh"));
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
})();
