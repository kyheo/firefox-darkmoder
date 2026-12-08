// Settings shared by the content script, background script and popup.
// Stored in browser.storage.sync, so they follow the Firefox account to other
// machines (with Firefox Sync on and add-ons ticked; without it, sync storage
// just stays on this machine). Up to 0.5.0 they were in storage.local; see
// moveSettingsToSync.
//   enabled: boolean          - master switch
//   disabledSites: string[]   - rules for pages where dark mode is off (see matchingRule)
//   imageBrightness: number   - how bright pictures are on inverted pages (see imageBrightnessOf)

const DEFAULTS = { enabled: true, disabledSites: [], imageBrightness: 0.65 };

const KEYS = Object.keys(DEFAULTS);

async function loadSettings() {
  // Local values still count until the background script has moved them.
  const [local, synced] = await Promise.all([browser.storage.local.get(KEYS), browser.storage.sync.get(KEYS)]);
  const s = { ...DEFAULTS, ...local, ...synced };
  return { ...s, imageBrightness: imageBrightnessOf(s.imageBrightness) };
}

async function saveSettings(values) {
  await browser.storage.sync.set(values);
}

// What to write to sync storage when moving this machine's local settings
// there. Ignored sites are merged with any synced from another machine; for
// the rest, a synced value wins.
function settingsToSync(local, synced) {
  const out = {};
  for (const [key, value] of Object.entries(local)) {
    if (key === "disabledSites") out[key] = [...new Set([...(synced[key] ?? []), ...value])];
    else if (!(key in synced)) out[key] = value;
  }
  return out;
}

async function moveSettingsToSync() {
  const local = await browser.storage.local.get(KEYS);
  if (!Object.keys(local).length) return;
  const synced = await browser.storage.sync.get(KEYS);
  await saveSettings(settingsToSync(local, synced));
  await browser.storage.local.remove(Object.keys(local));
}

// Pictures are dimmed so they don't glare on a dark page: 1 leaves them as
// they are, below 0.3 they get too dark to make out. Anything else stored
// falls back to the default.
const IMAGE_BRIGHTNESS = { min: 0.3, max: 1 };
function imageBrightnessOf(value) {
  if (typeof value !== "number" || !Number.isFinite(value)) return DEFAULTS.imageBrightness;
  return Math.min(IMAGE_BRIGHTNESS.max, Math.max(IMAGE_BRIGHTNESS.min, value));
}

// Access to every site, which the content script needs to run on page load.
// In Manifest V3 the user can switch it off in about:addons (Permissions), and
// Firefox doesn't always grant it on install or update. Without it the content
// script only runs once the toolbar button is clicked: pages load light first.
const ALL_SITES = { origins: ["<all_urls>"] };

function hasSiteAccess() {
  return browser.permissions.contains(ALL_SITES);
}

// Must be called straight from a click: Firefox asks the user.
function requestSiteAccess() {
  return browser.permissions.request(ALL_SITES);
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

// Whether a rule covers a parsed URL.
function ruleCovers(u, rule) {
  const slash = rule.indexOf("/");
  const ruleHost = slash < 0 ? rule : rule.slice(0, slash);
  const rulePath = slash < 0 ? "" : rule.slice(slash);
  const host = ruleHost.includes(":") ? u.host : u.hostname;
  if (host !== ruleHost && !host.endsWith(`.${ruleHost}`)) return false;
  // "/live" covers /live and /live/..., not /lively.
  const dir = rulePath.endsWith("/") ? rulePath : `${rulePath}/`;
  return !rulePath || u.pathname === rulePath || u.pathname.startsWith(dir);
}

function parseUrl(url) {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

// The first rule that covers this URL, or null.
function matchingRule(url, rules) {
  const u = parseUrl(url);
  return (u && rules.find((rule) => ruleCovers(u, rule))) ?? null;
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
  await saveSettings({ disabledSites: withSite(disabledSites, hostname, on) });
}

// Site fixes: CSS of the owner's own for sites that invert badly, applied
// only while Darkmoder inverts the page. Each site's CSS is its own sync item
// ("css:" + rule, a rule as for ignored sites), because sync storage allows
// about 8 KB per item and 100 KB in all; "cssSites" lists the rules, so they
// can be read without reading everything.
const SITE_CSS_INDEX = "cssSites";
const SITE_CSS_PREFIX = "css:";
const SITE_CSS_MAX_BYTES = 8192; // storage.sync's limit per item

// { rule: css }
async function loadSiteCss() {
  const { [SITE_CSS_INDEX]: rules = [] } = await browser.storage.sync.get(SITE_CSS_INDEX);
  const items = await browser.storage.sync.get(rules.map((rule) => SITE_CSS_PREFIX + rule));
  const out = {};
  for (const rule of rules) {
    const css = items[SITE_CSS_PREFIX + rule];
    if (typeof css === "string") out[rule] = css;
  }
  return out;
}

// Saves a site's CSS, or deletes it when css is blank.
async function saveSiteCss(rule, css) {
  const { [SITE_CSS_INDEX]: rules = [] } = await browser.storage.sync.get(SITE_CSS_INDEX);
  const others = rules.filter((r) => r !== rule);
  if (!css.trim()) {
    await browser.storage.sync.remove(SITE_CSS_PREFIX + rule);
    await browser.storage.sync.set({ [SITE_CSS_INDEX]: others });
    return;
  }
  await browser.storage.sync.set({ [SITE_CSS_PREFIX + rule]: css, [SITE_CSS_INDEX]: [...others, rule] });
}

// What a site's CSS takes against the per-item limit: the key and the value
// as JSON, in UTF-8 bytes, as Firefox counts it.
function siteCssBytes(rule, css) {
  return new TextEncoder().encode(SITE_CSS_PREFIX + rule + JSON.stringify(css)).length;
}

// How broad a rule is, for ordering: fewer domain labels is broader, then no
// port, then a shorter path.
function ruleSpecificity(rule) {
  const slash = rule.indexOf("/");
  const host = slash < 0 ? rule : rule.slice(0, slash);
  const path = slash < 0 ? "" : rule.slice(slash);
  return [host.split(":")[0].split(".").length, host.includes(":") ? 1 : 0, path.length];
}

function compareRules(a, b) {
  const [x, y] = [ruleSpecificity(a), ruleSpecificity(b)];
  for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i];
  return a < b ? -1 : a > b ? 1 : 0;
}

// The rules among siteCss that cover this URL, broadest first, so that a
// narrower fix (example.com/live) comes later and wins over a broader one
// (example.com) at equal importance.
function siteCssRulesFor(url, siteCss) {
  const u = parseUrl(url);
  if (!u) return [];
  return Object.keys(siteCss)
    .filter((rule) => ruleCovers(u, rule))
    .sort(compareRules);
}

// The stylesheet to inject for this URL: each matching fix nested in
// html.darkmoder-on, so it only applies while the page is inverted ("&" is
// <html> itself). "" when nothing matches.
function siteCssFor(url, siteCss) {
  return siteCssRulesFor(url, siteCss)
    .map((rule) => `/* ${rule.replace(/\*\//g, "* /")} */\nhtml.darkmoder-on {\n${siteCss[rule]}\n}\n`)
    .join("");
}
