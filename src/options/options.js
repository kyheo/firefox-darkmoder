const rulesBox = document.getElementById("rules");
const saveButton = document.getElementById("save");
const status = document.getElementById("status");

function show(message, isError = false) {
  status.textContent = message;
  status.classList.toggle("error", isError);
}

async function load() {
  rulesBox.value = (await loadSettings()).disabledSites.join("\n");
}

saveButton.onclick = async () => {
  const lines = rulesBox.value.split("\n").filter((line) => line.trim());
  const bad = lines.filter((line) => !normalizeRule(line));
  if (bad.length) {
    show(`Not a domain or domain/path: ${bad.join(", ")}`, true);
    return;
  }
  const disabledSites = [...new Set(lines.map(normalizeRule))];
  try {
    await saveSettings({ disabledSites });
  } catch (e) {
    // Sync storage holds about 8 KB per setting.
    show(`Couldn't save: ${e.message}`, true);
    return;
  }
  rulesBox.value = disabledSites.join("\n");
  show("Saved.");
};

rulesBox.oninput = () => show("");

// Site access (see hasSiteAccess): asked for here, where a click can ask.
const access = document.getElementById("access");
async function showAccess() {
  access.hidden = await hasSiteAccess();
}
document.getElementById("grant").onclick = () => requestSiteAccess().then(showAccess);
browser.permissions.onAdded.addListener(showAccess);
browser.permissions.onRemoved.addListener(showAccess);

load();
showAccess();

// Site fixes (see siteCssFor). editing is the rule of the fix shown, or null
// for a new one; saving it under another rule moves it there.
const fixList = document.getElementById("fixList");
const fixRule = document.getElementById("fixRule");
const fixCss = document.getElementById("fixCss");
const fixSize = document.getElementById("fixSize");
const fixStatus = document.getElementById("fixStatus");
const fixDelete = document.getElementById("fixDelete");
let fixes = {};
let editing = null;

function showFix(message, isError = false) {
  fixStatus.textContent = message;
  fixStatus.classList.toggle("error", isError);
}

function showSize() {
  const bytes = siteCssBytes(normalizeRule(fixRule.value) ?? fixRule.value.trim(), fixCss.value);
  fixSize.textContent = `${(bytes / 1024).toFixed(1)} of ${SITE_CSS_MAX_BYTES / 1024} KB`;
  fixSize.classList.toggle("error", bytes > SITE_CSS_MAX_BYTES);
}

function edit(rule, prefill = "") {
  editing = rule;
  fixRule.value = rule ?? prefill;
  fixCss.value = rule ? fixes[rule] : "";
  fixDelete.disabled = !rule;
  showSize();
  markCurrent();
}

function markCurrent() {
  for (const button of fixList.querySelectorAll("button")) {
    button.setAttribute("aria-current", String(button.dataset.rule === editing));
  }
}

async function loadFixes() {
  fixes = await loadSiteCss();
  fixList.replaceChildren(
    ...Object.keys(fixes)
      .sort(compareRules)
      .map((rule) => {
        const li = document.createElement("li");
        const button = document.createElement("button");
        button.textContent = rule;
        button.dataset.rule = rule;
        button.onclick = () => {
          edit(rule);
          showFix("");
        };
        li.append(button);
        return li;
      }),
  );
}

document.getElementById("fixSave").onclick = async () => {
  const rule = normalizeRule(fixRule.value);
  if (!rule) {
    showFix("The site isn't a domain or domain/path.", true);
    return;
  }
  if (!fixCss.value.trim()) {
    showFix("Nothing to save. Delete removes a fix.", true);
    return;
  }
  if (siteCssBytes(rule, fixCss.value) > SITE_CSS_MAX_BYTES) {
    showFix(`Too long: Firefox's sync storage holds ${SITE_CSS_MAX_BYTES / 1024} KB per site.`, true);
    return;
  }
  if (rule !== editing && fixes[rule] !== undefined && !confirm(`Replace the fix for ${rule}?`)) return;
  try {
    await saveSiteCss(rule, fixCss.value);
    if (editing && editing !== rule) await saveSiteCss(editing, "");
  } catch (e) {
    // Past the per-site limit, or sync storage's 100 KB in all.
    showFix(`Couldn't save: ${e.message}`, true);
    return;
  }
  await loadFixes();
  edit(rule);
  showFix("Saved.");
};

document.getElementById("fixNew").onclick = () => {
  edit(null);
  showFix("");
  fixRule.focus();
};

fixDelete.onclick = async () => {
  if (!editing || !confirm(`Delete the fix for ${editing}?`)) return;
  await saveSiteCss(editing, "");
  await loadFixes();
  edit(null);
  showFix("Deleted.");
};

fixRule.oninput = fixCss.oninput = () => {
  showSize();
  showFix("");
};

// The popup opens this page with #fix=<page URL>: show the most specific fix
// that covers that page, or start a new one for its site.
async function startFixes() {
  await loadFixes();
  const url = new URLSearchParams(location.hash.slice(1)).get("fix");
  if (!url) {
    edit(null);
    return;
  }
  const rules = siteCssRulesFor(url, fixes);
  if (rules.length) edit(rules.at(-1));
  else edit(null, hostnameOf(url));
  document.getElementById("fixes").scrollIntoView();
  fixCss.focus();
}

startFixes();

// Export and import of every setting (see settingsToText, settingsImportPlan
// and siteCssImportPlan).
const importFiles = document.getElementById("importFiles");
const transferStatus = document.getElementById("transferStatus");

function showTransfer(message, isError = false) {
  transferStatus.textContent = message;
  transferStatus.classList.toggle("error", isError);
}

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const countFixes = (n) => count(n, "fix", "fixes");
const countIgnored = (n) => count(n, "ignored site", "ignored sites");

document.getElementById("export").onclick = async () => {
  const [settings, siteCss] = await Promise.all([loadSettings(), loadSiteCss()]);
  const blob = new Blob([settingsToText(settings, siteCss)], { type: "text/css" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "darkmoder-settings.css";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  const ignored = countIgnored(settings.disabledSites.length);
  showTransfer(`Exported all settings, with ${ignored} and ${countFixes(Object.keys(siteCss).length)}.`);
};

document.getElementById("import").onclick = () => {
  showTransfer("");
  importFiles.value = ""; // so picking the same files again still counts as a change
  importFiles.click();
};

const listOf = (lines) => lines.map((line) => `  ${line}`).join("\n");
const skippedLines = (skipped) => listOf(skipped.map(({ file, rule, reason }) => `${rule} (${file}): ${reason}`));

// The changed values of settingsImportPlan, as lines to show.
function changeLines(change, current) {
  const percent = (value) => `${Math.round(value * 100)}%`;
  const onOff = (value) => (value ? "on" : "off");
  const lines = [];
  if ("imageBrightness" in change) {
    lines.push(`Picture brightness: ${percent(current.imageBrightness)} to ${percent(change.imageBrightness)}`);
  }
  if ("enabled" in change) lines.push(`Enabled everywhere: ${onOff(current.enabled)} to ${onOff(change.enabled)}`);
  return lines;
}

// Saves what settingsImportPlan found. { saved: [text], failed: [{ rule, message }] }
async function saveImportedSettings({ ignore, change }) {
  const saved = [];
  const failed = [];
  const attempt = async (what, values) => {
    try {
      await saveSettings(values);
      saved.push(what);
      return true;
    } catch (e) {
      failed.push({ rule: what, message: e.message });
      return false;
    }
  };
  if (ignore.length) {
    const { disabledSites } = await loadSettings();
    const merged = [...new Set([...disabledSites, ...ignore])];
    // Added to the box above as it is, so edits not saved yet aren't lost.
    if (await attempt(countIgnored(ignore.length), { disabledSites: merged })) {
      rulesBox.value = [rulesBox.value.trimEnd(), ...ignore].filter(Boolean).join("\n");
    }
  }
  if ("imageBrightness" in change) await attempt("picture brightness", { imageBrightness: change.imageBrightness });
  if ("enabled" in change) await attempt("enabled everywhere", { enabled: change.enabled });
  return { saved, failed };
}

importFiles.onchange = async () => {
  const files = await Promise.all([...importFiles.files].map(async (f) => ({ name: f.name, text: await f.text() })));
  if (!files.length) return;
  const current = await loadSettings();
  const settingsPlan = settingsImportPlan(current, files);
  const plan = siteCssImportPlan(await loadSiteCss(), files);
  const add = Object.keys(plan.add);
  const replace = Object.keys(plan.replace);
  const changes = changeLines(settingsPlan.change, current);
  const unchanged = settingsPlan.unchanged + plan.unchanged.length;
  const skipped = [...settingsPlan.skipped, ...plan.skipped];
  const skippedNote = skipped.length ? `\n\nSkipped:\n${skippedLines(skipped)}` : "";
  if (![settingsPlan.ignore, changes, add, replace].some((list) => list.length)) {
    const same = unchanged ? `${unchanged} already the same.` : "No settings in the file.";
    showTransfer(`Nothing to import: ${same}${skippedNote}`, skipped.length > 0);
    return;
  }
  const question = [
    settingsPlan.ignore.length && `Ignore sites:\n${listOf(settingsPlan.ignore)}`,
    changes.length && `Change:\n${listOf(changes)}`,
    add.length && `Add fixes:\n${listOf(add)}`,
    replace.length && `Replace fixes:\n${listOf(replace)}`,
    unchanged && `Already the same: ${unchanged}`,
  ]
    .filter(Boolean)
    .join("\n\n");
  if (!confirm(`Import settings?\n\n${question}${skippedNote}`)) return;
  const settingsResult = await saveImportedSettings(settingsPlan);
  const fixesResult = await saveSiteCssEach({ ...plan.add, ...plan.replace });
  await loadFixes();
  // The fix being edited was replaced: show what it is now.
  if (editing && plan.replace[editing] !== undefined) edit(editing);
  else markCurrent();
  const saved = [...settingsResult.saved];
  if (fixesResult.saved.length) saved.push(countFixes(fixesResult.saved.length));
  const failed = [...settingsResult.failed, ...fixesResult.failed];
  const failedNote = failed.length
    ? `\n\nNot saved (sync storage holds 8 KB per item and 100 KB in all):\n${listOf(failed.map((f) => `${f.rule}: ${f.message}`))}`
    : "";
  showTransfer(
    `Imported ${saved.join(", ") || "nothing"}.${failedNote}${skippedNote}`,
    failed.length > 0 || skipped.length > 0,
  );
};
