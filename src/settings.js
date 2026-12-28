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

// Site fixes: the user's own CSS for sites that invert badly, applied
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

// Export and import of every setting, as one plain text file. First the
// settings that aren't CSS, one per line (see SETTING_LINE). Then the site
// fixes, in sections: a line "/* Site: <rule> */", then that fix's CSS up to
// the next such line. Other text before the first section is ignored. The files in the repository's site-fixes/
// folder are in this form too. A rule with "*/" in its path stays as it is:
// the header is read up to the last "*/" on its line.
const SITE_CSS_HEADER = /^\s*\/\*\s*site:\s*(.*?)\s*\*\/\s*$/i;

// "/* Ignored site: <rule> */", "/* Picture brightness: 0.65 */" and
// "/* Enabled: on */" (or off).
const SETTING_LINE = /^\s*\/\*\s*(ignored site|picture brightness|enabled):\s*(.*?)\s*\*\/\s*$/i;

function settingsToText({ enabled, disabledSites, imageBrightness }, siteCss) {
  const lines = [
    `/* Enabled: ${enabled ? "on" : "off"} */`,
    `/* Picture brightness: ${imageBrightness} */`,
    ...disabledSites.map((rule) => `/* Ignored site: ${rule} */`),
  ];
  const sections = Object.keys(siteCss)
    .sort(compareRules)
    .map((rule) => `/* Site: ${rule} */\n${siteCss[rule].trim()}\n`);
  const intro = "/* Darkmoder settings: import them in Darkmoder's settings, Export and import, Import. */\n";
  return [intro, `${lines.join("\n")}\n`, ...sections].join("\n");
}

// The settings in a file other than the site fixes: { settings, skipped:
// [{ rule, reason }] }. settings has only what the file has. Only lines before
// the first fix count, so a comment in a fix's CSS is never taken for one.
function settingsFromText(text) {
  const settings = {};
  const skipped = [];
  for (const line of text.split(/\r?\n/)) {
    if (SITE_CSS_HEADER.test(line)) break;
    const found = SETTING_LINE.exec(line);
    if (!found) continue;
    const [, name, value] = found;
    switch (name.toLowerCase()) {
      case "ignored site": {
        const rule = normalizeRule(value);
        if (rule) settings.disabledSites = [...new Set([...(settings.disabledSites ?? []), rule])];
        else skipped.push({ rule: value, reason: "not a domain or domain/path" });
        break;
      }
      case "picture brightness": {
        const { min, max } = IMAGE_BRIGHTNESS;
        const number = value ? Number(value) : NaN;
        if (number >= min && number <= max) settings.imageBrightness = number;
        else skipped.push({ rule: `Picture brightness ${value}`, reason: `not a number from ${min} to ${max}` });
        break;
      }
      case "enabled":
        if (/^(on|off)$/i.test(value)) settings.enabled = value.toLowerCase() === "on";
        else skipped.push({ rule: `Enabled ${value}`, reason: "not on or off" });
        break;
    }
  }
  return { settings, skipped };
}

// What importing these files would do to the current settings, the site fixes
// aside: ignore (rules to add to the ignored sites; none are removed), change
// ({ imageBrightness, enabled }, those that differ), unchanged (how many are
// already the same) and skipped ([{ file, rule, reason }]). The last file wins.
function settingsImportPlan(current, files) {
  const rules = new Set();
  const values = {};
  const skipped = [];
  for (const { name, text } of files) {
    const { settings, skipped: bad } = settingsFromText(text);
    for (const s of bad) skipped.push({ file: name, ...s });
    const { disabledSites = [], ...others } = settings;
    for (const rule of disabledSites) rules.add(rule);
    Object.assign(values, others);
  }
  const ignore = [...rules].filter((rule) => !current.disabledSites.includes(rule));
  const change = Object.fromEntries(Object.entries(values).filter(([key, value]) => current[key] !== value));
  const unchanged = rules.size - ignore.length + Object.keys(values).length - Object.keys(change).length;
  return { ignore, change, unchanged, skipped };
}

// { fixes: { rule: css }, skipped: [{ rule, reason }] }. Rules come back in
// their stored form; a rule that appears twice keeps its last CSS.
function siteCssFromText(text) {
  const sections = [];
  for (const line of text.split(/\r?\n/)) {
    const header = SITE_CSS_HEADER.exec(line);
    if (header) sections.push({ rule: header[1], lines: [] });
    else sections.at(-1)?.lines.push(line);
  }
  const fixes = {};
  const skipped = [];
  for (const { rule: text, lines } of sections) {
    const rule = normalizeRule(text);
    const css = lines.join("\n").trim();
    if (!rule) skipped.push({ rule: text, reason: "not a domain or domain/path" });
    else if (!css) skipped.push({ rule, reason: "no CSS" });
    else if (siteCssBytes(rule, css) > SITE_CSS_MAX_BYTES) {
      skipped.push({ rule, reason: `over ${SITE_CSS_MAX_BYTES / 1024} KB` });
    } else {
      if (rule in fixes) skipped.push({ rule, reason: "appears again later, which is used" });
      fixes[rule] = css;
    }
  }
  return { fixes, skipped };
}

// What importing these files would do to the fixes there are now: { add,
// replace } ({ rule: css }, to be saved), unchanged (rules already the same),
// skipped ([{ file, rule, reason }]). files: [{ name, text }]; a rule in more
// than one file keeps the last file's CSS. Fixes not in the files stay.
function siteCssImportPlan(current, files) {
  const incoming = {};
  const skipped = [];
  for (const { name, text } of files) {
    const parsed = siteCssFromText(text);
    for (const s of parsed.skipped) skipped.push({ file: name, ...s });
    for (const [rule, css] of Object.entries(parsed.fixes)) {
      if (rule in incoming) skipped.push({ file: incoming[rule].file, rule, reason: `also in ${name}, which is used` });
      incoming[rule] = { file: name, css };
    }
  }
  const plan = { add: {}, replace: {}, unchanged: [], skipped };
  for (const [rule, { css }] of Object.entries(incoming)) {
    if (current[rule] === undefined) plan.add[rule] = css;
    else if (current[rule].trim() === css) plan.unchanged.push(rule);
    else plan.replace[rule] = css;
  }
  return plan;
}

// Saves each fix on its own, so that when sync storage fills up (100 KB in
// all) the ones before still count. { saved: [rule], failed: [{ rule, message }] }
async function saveSiteCssEach(siteCss) {
  const saved = [];
  const failed = [];
  for (const [rule, css] of Object.entries(siteCss)) {
    try {
      await saveSiteCss(rule, css);
      saved.push(rule);
    } catch (e) {
      failed.push({ rule, message: e.message });
    }
  }
  return { saved, failed };
}
