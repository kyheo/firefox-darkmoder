// Settings shared by the content script, background script and popup.
// Stored in browser.storage.local:
//   enabled: boolean          - master switch
//   disabledSites: string[]   - rules for pages where dark mode is off (see matchingRule)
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

// A rule is a domain ("example.com": that site and its subdomains) or a domain
// with a path ("example.com/live": that section of the site). A port limits it
// to that port ("homeassistant.local:8123"). No scheme, no wildcards.
// Returns the rule in its stored form, or null if the text isn't one.
function normalizeRule(text) {
  // Accept a pasted URL: drop the scheme, a leading "*.", the query and hash.
  const rule = text
    .trim()
    .replace(/^[a-z][a-z0-9+.-]*:\/\//i, "")
    .replace(/^\*\./, "")
    .replace(/[?#].*$/, "");
  const slash = rule.indexOf("/");
  const host = (slash < 0 ? rule : rule.slice(0, slash)).toLowerCase();
  const path = slash < 0 ? "" : rule.slice(slash).replace(/^\/+$/, "");
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*(:\d+)?$/.test(host)) return null;
  return host + path;
}

// The first rule that covers this URL, or null.
function matchingRule(url, rules) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return null;
  }
  for (const rule of rules) {
    const slash = rule.indexOf("/");
    const ruleHost = slash < 0 ? rule : rule.slice(0, slash);
    const rulePath = slash < 0 ? "" : rule.slice(slash);
    const host = ruleHost.includes(":") ? u.host : u.hostname;
    if (host !== ruleHost && !host.endsWith(`.${ruleHost}`)) continue;
    // "/live" covers /live and /live/..., not /lively.
    const dir = rulePath.endsWith("/") ? rulePath : `${rulePath}/`;
    if (rulePath && u.pathname !== rulePath && !u.pathname.startsWith(dir)) continue;
    return rule;
  }
  return null;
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
