const enabledBox = document.getElementById("enabled");
const siteBox = document.getElementById("site");
const hostLabel = document.getElementById("host");
const note = document.getElementById("note");

async function render() {
  const s = await loadSettings();
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  const host = hostnameOf(tab?.url ?? "");

  enabledBox.checked = s.enabled;

  let status = null;
  try {
    status = await browser.tabs.sendMessage(tab.id, { type: "darkmoder-status" });
  } catch {
    // Firefox doesn't run extensions on about: pages or addons.mozilla.org.
  }

  if (!host || !status) {
    hostLabel.textContent = "this page";
    siteBox.disabled = true;
    siteBox.checked = false;
    note.textContent = "Firefox doesn't allow extensions on this page.";
    return;
  }

  hostLabel.textContent = host;
  siteBox.disabled = !s.enabled;
  siteBox.checked = status.active;
  note.textContent =
    status.pageIsDark && !status.active && !s.disabledSites.includes(host)
      ? "This site is already dark, so it's left alone. Tick the box to invert it anyway."
      : "";
  siteBox.onchange = async () => {
    await setSite(host, siteBox.checked, { force: siteBox.checked && status.pageIsDark });
    render();
  };
}

enabledBox.onchange = async () => {
  await browser.storage.local.set({ enabled: enabledBox.checked });
  render();
};

render();
