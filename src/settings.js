// Settings shared by the content script, background script and popup.
// Stored in browser.storage.local:
//   enabled: boolean          - master switch
//   disabledSites: string[]   - rules for pages where dark mode is off (see matchingRule)
//   imageBrightness: number   - how bright pictures are on inverted pages (see imageBrightnessOf)

const DEFAULTS = { enabled: true, disabledSites: [], imageBrightness: 0.65 };

async function loadSettings() {
  const s = { ...DEFAULTS, ...(await browser.storage.local.get(DEFAULTS)) };
  return { ...s, imageBrightness: imageBrightnessOf(s.imageBrightness) };
}

// Pictures are dimmed so they don't glare on a dark page: 1 leaves them as
// they are, below 0.3 they get too dark to make out. Anything else stored
// falls back to the default.
const IMAGE_BRIGHTNESS = { min: 0.3, max: 1 };
function imageBrightnessOf(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULTS.imageBrightness;
  return Math.min(IMAGE_BRIGHTNESS.max, Math.max(IMAGE_BRIGHTNESS.min, value));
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

// The ignore list with dark mode turned on or off for one hostname. On just
// removes its own rule: Darkmoder then inverts the site if it's light and
// leaves it alone if it's dark already.
function withSite(disabledSites, hostname, on) {
  const others = disabledSites.filter((h) => h !== hostname);
  return on ? others : [...others, hostname];
}

async function setSite(hostname, on) {
  const { disabledSites } = await loadSettings();
  await browser.storage.local.set({ disabledSites: withSite(disabledSites, hostname, on) });
}
