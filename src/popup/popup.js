const enabledBox = document.getElementById("enabled");
const siteBox = document.getElementById("site");
const hostLabel = document.getElementById("host");
const note = document.getElementById("note");
const brightness = document.getElementById("brightness");
const brightnessValue = document.getElementById("brightnessValue");
const accessButton = document.getElementById("access");
const fixButton = document.getElementById("fix");
brightness.min = IMAGE_BRIGHTNESS.min;
brightness.max = IMAGE_BRIGHTNESS.max;

async function render() {
  const s = await loadSettings();
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  const host = hostnameOf(tab?.url ?? "");

  enabledBox.checked = s.enabled;
  brightness.value = s.imageBrightness;
  showBrightness();

  let status = null;
  try {
    status = await browser.tabs.sendMessage(tab.id, { type: "darkmoder-status" });
  } catch {
    // No content script in this tab: see below.
  }

  // Without site access (see hasSiteAccess) the content script only runs
  // after this click, and may not have answered yet: say that first.
  const access = await hasSiteAccess();
  accessButton.hidden = access;
  if (!access) {
    note.textContent = "Darkmoder isn't allowed on websites, so pages load light first.";
  }

  if (!host || !status) {
    hostLabel.textContent = "this page";
    siteBox.disabled = true;
    siteBox.checked = false;
    if (!access) return;
    // Firefox keeps extensions off about: pages, its own sites and the PDF
    // viewer. On an ordinary web page the tab was most likely open before
    // Darkmoder was installed or reloaded: Firefox only adds it to pages loaded
    // after that.
    const webPage = /^https?:$/.test(new URL(tab?.url ?? "about:blank").protocol);
    const blocked = !webPage || host === "addons.mozilla.org" || tab.url.endsWith(".pdf");
    note.textContent = blocked
      ? "Firefox doesn't allow extensions on this page."
      : "Darkmoder isn't running in this tab yet. Reload the page.";
    return;
  }

  hostLabel.textContent = host;
  // Site fixes for this page, in the settings page (see siteCssFor).
  fixButton.hidden = false;
  fixButton.title = `CSS of your own for ${host}, applied while Darkmoder inverts it`;
  fixButton.onclick = () => {
    browser.tabs.create({ url: `${browser.runtime.getURL("options/options.html")}#fix=${encodeURIComponent(tab.url)}` });
    window.close();
  };
  // Ticked unless the site is ignored: Darkmoder looks after it, inverting it
  // if it's light and leaving it alone if it's dark already.
  const rule = matchingRule(tab.url, s.disabledSites);
  siteBox.checked = !rule;
  // The checkbox only adds and removes this exact hostname; a broader rule is
  // changed in the options page.
  const broaderRule = Boolean(rule) && rule !== host;
  siteBox.disabled = !s.enabled || !status.systemDark || broaderRule;
  if (!access) {
    // Said above.
  } else if (!status.systemDark) {
    note.textContent = "The system is in light mode, so pages are left alone.";
  } else if (broaderRule) {
    note.textContent = `Ignored by the rule "${rule}". Change it under Ignored sites.`;
  } else if (status.pageIsDark && !rule) {
    note.textContent = "This site is already dark, so it's left as it is.";
  } else {
    note.textContent = "";
  }
  siteBox.onchange = async () => {
    await setSite(host, siteBox.checked);
    render();
  };
}

// Pictures on inverted pages, from 30% to 100% (as they are).
function showBrightness() {
  brightnessValue.textContent = `${Math.round(brightness.value * 100)}%`;
}
brightness.oninput = showBrightness;
// Saved when let go, not on every step: each save makes every open tab look
// at its page again.
brightness.onchange = () => saveSettings({ imageBrightness: imageBrightnessOf(Number(brightness.value)) });

enabledBox.onchange = async () => {
  await saveSettings({ enabled: enabledBox.checked });
  render();
};

document.getElementById("options").onclick = () => {
  browser.runtime.openOptionsPage();
  window.close();
};
// The settings page asks: Firefox's permission prompt would close this popup.
accessButton.onclick = () => {
  browser.runtime.openOptionsPage();
  window.close();
};

render();
