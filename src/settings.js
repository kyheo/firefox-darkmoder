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

// What a site can be set to: "off" (on the ignore list), "auto" (no rule of
// its own: inverted unless it looks dark already) or "forced" (inverted even
// though it looks dark already).

// What flipping the switch for the current site means, given what the page
// decided: turning it on forces it if the page is dark already; turning off a
// forced dark page just stops forcing it, as it's left alone without a rule.
function nextSiteMode({ active, pageIsDark, forced }) {
  if (!active) return pageIsDark ? "forced" : "auto";
  return forced && pageIsDark ? "auto" : "off";
}

// The two lists with hostname set to mode, keeping them consistent.
function siteLists({ disabledSites, forcedSites }, hostname, mode) {
  const without = (list) => list.filter((h) => h !== hostname);
  return {
    disabledSites: mode === "off" ? [...without(disabledSites), hostname] : without(disabledSites),
    forcedSites: mode === "forced" ? [...without(forcedSites), hostname] : without(forcedSites),
  };
}

async function setSite(hostname, mode) {
  await browser.storage.local.set(siteLists(await loadSettings(), hostname, mode));
}
