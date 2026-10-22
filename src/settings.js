// Settings shared by the content script, background script and popup.
// Stored in browser.storage.local:
//   enabled: boolean          - master switch
//   disabledSites: string[]   - hostnames where dark mode is off
//   forcedSites: string[]     - hostnames inverted even though they look dark already

const DEFAULTS = { enabled: true, disabledSites: [], forcedSites: [] };

async function loadSettings() {
  return { ...DEFAULTS, ...(await browser.storage.local.get(DEFAULTS)) };
}

function hostnameOf(url) {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

// Turn dark mode on or off for one site, keeping the two lists consistent.
// "On" on a site that is already dark means "force it".
async function setSite(hostname, on, { force = false } = {}) {
  const s = await loadSettings();
  const without = (list) => list.filter((h) => h !== hostname);
  const disabledSites = on ? without(s.disabledSites) : [...without(s.disabledSites), hostname];
  const forcedSites = on && force ? [...without(s.forcedSites), hostname] : without(s.forcedSites);
  await browser.storage.local.set({ disabledSites, forcedSites });
}
