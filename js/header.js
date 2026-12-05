(() => {
  const queueNames = Array.from({ length: 6 }, (_, index) => [
    `${index + 1}.1`,
    `${index + 1}.2`
  ]).flat();

  const queueButton = document.getElementById("queueButton");
  const queueValue = document.getElementById("queueValue");
  const queueDialog = document.getElementById("queueDialog");
  const queueDialogClose = document.getElementById("queueDialogClose");
  const queueGrid = document.getElementById("queueGrid");

  const settingsButton = document.getElementById("settingsButton");
  const settingsDialog = document.getElementById("settingsDialog");
  const settingsDialogClose = document.getElementById("settingsDialogClose");

  const refreshButton = document.getElementById("refreshButton");
  const sidebarQueueTag = document.getElementById("sidebarQueueTag");
  const sidebarQueueButton = document.getElementById("sidebarQueueButton");
  const sidebarRefreshButton = document.getElementById("sidebarRefreshButton");
  const sidebarShareButton = document.getElementById("sidebarShareButton");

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

  function setupSheetDialog(dialog, triggerBtn, closeBtn) {
    if (!dialog) return { open: () => {}, close: () => {} };

    const handle = dialog.querySelector(".sheet-handle");
    let dragStartY = null;
    let dragOffset = 0;

    function open() {
      if (dialog.open) return;
      dialog.classList.remove("is-closing");
      dialog.style.removeProperty("transform");
      dialog.style.removeProperty("--sheet-offset");
      dialog.showModal();
    }

    function close(offset = 0) {
      if (!dialog.open || dialog.classList.contains("is-closing")) return;
      dialog.style.setProperty("--sheet-offset", `${Math.max(0, offset)}px`);
      dialog.classList.add("is-closing");
    }

    if (triggerBtn) triggerBtn.addEventListener("click", open);
    if (closeBtn) closeBtn.addEventListener("click", () => close());

    dialog.addEventListener("click", (event) => {
      if (event.target === dialog) close();
    });
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      close();
    });
    dialog.addEventListener("animationend", (event) => {
      if (event.target !== dialog || !dialog.classList.contains("is-closing")) return;
      dialog.close();
      dialog.classList.remove("is-closing");
      dialog.style.removeProperty("transform");
      dialog.style.removeProperty("--sheet-offset");
    });

    if (handle) {
      handle.addEventListener("pointerdown", (event) => {
        if (!dialog.open || dialog.classList.contains("is-closing")) return;
        dragStartY = event.clientY;
        dragOffset = 0;
        dialog.classList.add("dragging");
        handle.setPointerCapture(event.pointerId);
      });

      handle.addEventListener("pointermove", (event) => {
        if (dragStartY === null) return;
        dragOffset = Math.max(0, event.clientY - dragStartY);
        dialog.style.transform = `translateY(${dragOffset}px)`;
      });

      const finishDrag = (event, cancelled = false) => {
        if (dragStartY === null) return;
        dragStartY = null;
        dialog.classList.remove("dragging");
        if (handle.hasPointerCapture(event.pointerId)) {
          handle.releasePointerCapture(event.pointerId);
        }
        if (!cancelled && dragOffset >= 90) {
          close(dragOffset);
        } else {
          dialog.style.removeProperty("transform");
        }
        dragOffset = 0;
      };

      handle.addEventListener("pointerup", (event) => finishDrag(event));
      handle.addEventListener("pointercancel", (event) => finishDrag(event, true));
    }

    return { open, close };
  }

  try {
    localStorage.removeItem("runa.theme");
  } catch {
    // Ignore storage cleanup errors.
  }

  let selectedQueue = resolveInitialQueue();
  const queueModal = setupSheetDialog(queueDialog, queueButton, queueDialogClose);
  setupSheetDialog(settingsDialog, settingsButton, settingsDialogClose);

  if (sidebarQueueButton) {
    sidebarQueueButton.addEventListener("click", () => queueModal.open());
  }

  function syncQueueLabels(queue) {
    if (queueValue) queueValue.textContent = queue || "—";
    if (sidebarQueueTag) sidebarQueueTag.textContent = queue ? `Черга ${queue}` : "Черга —";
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
        syncQueueLabels(queue);
        safeSetStorage("runa.queue", queue);
        safeSetStorage("selectedQueue", queue);
        try {
          window.RunaNative?.setSelectedQueue?.(queue);
        } catch {
          // Ignore bridge errors.
        }
        renderQueueOptions();
        queueModal.close();
        window.dispatchEvent(new CustomEvent("runa:queuechange", {
          detail: { queue }
        }));
      });
      queueGrid.append(option);
    }
  }

  syncQueueLabels(selectedQueue);
  renderQueueOptions();

  function triggerManualRefresh(btn) {
    if (btn) {
      btn.classList.remove("refreshing");
      window.requestAnimationFrame(() => btn.classList.add("refreshing"));
    }
    window.dispatchEvent(new CustomEvent("runa:refresh", { detail: { manual: true } }));
  }

  if (refreshButton) {
    refreshButton.addEventListener("click", () => triggerManualRefresh(refreshButton));
    refreshButton.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        triggerManualRefresh(refreshButton);
      }
    });
    refreshButton.addEventListener("animationend", () => {
      refreshButton.classList.remove("refreshing");
    });
  }

  if (sidebarRefreshButton) {
    sidebarRefreshButton.addEventListener("click", () => triggerManualRefresh(refreshButton));
  }

  if (sidebarShareButton) {
    sidebarShareButton.addEventListener("click", () => {
      window.dispatchEvent(new CustomEvent("runa:share"));
    });
  }
})();
