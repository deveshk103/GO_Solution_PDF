const buttons = [...document.querySelectorAll("button[data-mode]")];
const autoPrintEl = document.getElementById("autoPrint");
const msgEl = document.getElementById("msg");

// Restore auto-print preference
chrome.storage.local.get({ autoPrintPref: false }, ({ autoPrintPref }) => {
  autoPrintEl.checked = Boolean(autoPrintPref);
});

autoPrintEl.addEventListener("change", () => {
  chrome.storage.local.set({ autoPrintPref: autoPrintEl.checked });
});

buttons.forEach((btn) => {
  btn.addEventListener("click", async () => {
    const mode = btn.dataset.mode;
    const autoPrint = autoPrintEl.checked;

    buttons.forEach((b) => (b.disabled = true));
    msgEl.className = "";
    msgEl.textContent = "Scanning questions & images...";

    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (!tab?.id) throw new Error("No active tab found.");

      const res = await chrome.runtime.sendMessage({
        action: "startExport",
        tabId: tab.id,
        mode,
        autoPrint,
      });

      if (!res?.ok) throw new Error(res?.error || "Export failed.");
      window.close();
    } catch (err) {
      msgEl.className = "err";
      msgEl.textContent = err.message;
      buttons.forEach((b) => (b.disabled = false));
    }
  });
});