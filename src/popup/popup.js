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
  siteBox.checked = status.active;
  const rule = matchingRule(tab.url, s.disabledSites);
  // The checkbox only adds and removes this exact hostname; a broader rule is
  // changed in the options page.
  const broaderRule = rule && rule !== host;
  const forced = s.forcedSites.includes(host);
  siteBox.disabled = !s.enabled || !status.systemDark || broaderRule;
  if (!status.systemDark) {
    note.textContent = "The system is in light mode, so pages are left alone.";
  } else if (broaderRule) {
    note.textContent = `Ignored by the rule "${rule}". Change it under Ignored sites.`;
  } else if (status.pageIsDark && !status.active && !rule) {
    note.textContent = "This site is already dark, so it's left alone. Tick the box to invert it anyway.";
  } else if (status.pageIsDark && status.active && forced) {
    note.textContent = "This site is already dark. It's inverted because you ticked the box: untick it to leave the site alone.";
  } else {
    note.textContent = "";
  }
  siteBox.onchange = async () => {
    await setSite(host, nextSiteMode({ active: status.active, pageIsDark: status.pageIsDark, forced }));
    render();
  };
}

enabledBox.onchange = async () => {
  await browser.storage.local.set({ enabled: enabledBox.checked });
  render();
};

document.getElementById("options").onclick = () => {
  browser.runtime.openOptionsPage();
  window.close();
};

render();
