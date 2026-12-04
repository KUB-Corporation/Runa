(() => {
  const toggle = document.getElementById("warn15MinToggle");
  const toast = document.getElementById("toast");

  if (!toggle || !toast) return;

  let toastTimer = 0;

  try {
    toggle.checked = localStorage.getItem("runa.warn15MinEnabled") !== "false";
  } catch {
    toggle.checked = true;
  }

  function showToast(message) {
    toast.textContent = message;
    toast.classList.add("show");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toast.classList.remove("show");
    }, 2300);
  }

  toggle.addEventListener("change", (event) => {
    const enabled = event.currentTarget.checked;
    try {
      localStorage.setItem("runa.warn15MinEnabled", String(enabled));
    } catch {
      // Local storage is optional in restricted WebViews.
    }
    showToast(enabled ? "Сповіщення увімкнено" : "Сповіщення вимкнено");
  });
})();
