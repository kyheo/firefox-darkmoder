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

// Export and import (see siteCssToText and siteCssImportPlan).
const fixFiles = document.getElementById("fixFiles");
const transferStatus = document.getElementById("fixTransferStatus");

function showTransfer(message, isError = false) {
  transferStatus.textContent = message;
  transferStatus.classList.toggle("error", isError);
}

document.getElementById("fixExport").onclick = async () => {
  const all = await loadSiteCss();
  const count = Object.keys(all).length;
  if (!count) {
    showTransfer("No site fixes to export.", true);
    return;
  }
  const blob = new Blob([siteCssToText(all)], { type: "text/css" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = "darkmoder-site-fixes.css";
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
  showTransfer(`Exported ${count} ${count === 1 ? "fix" : "fixes"}.`);
};

document.getElementById("fixImport").onclick = () => {
  showTransfer("");
  fixFiles.value = ""; // so picking the same files again still counts as a change
  fixFiles.click();
};

const listOf = (rules) => rules.map((rule) => `  ${rule}`).join("\n");
const skippedLines = (skipped) =>
  skipped.map(({ file, rule, reason }) => `  ${rule} (${file}): ${reason}`).join("\n");

fixFiles.onchange = async () => {
  const files = await Promise.all([...fixFiles.files].map(async (f) => ({ name: f.name, text: await f.text() })));
  if (!files.length) return;
  const plan = siteCssImportPlan(await loadSiteCss(), files);
  const add = Object.keys(plan.add);
  const replace = Object.keys(plan.replace);
  const skippedNote = plan.skipped.length ? `\n\nSkipped:\n${skippedLines(plan.skipped)}` : "";
  if (!add.length && !replace.length) {
    const same = plan.unchanged.length ? `${plan.unchanged.length} already the same.` : "No site fixes in the file.";
    showTransfer(`Nothing to import: ${same}${skippedNote}`, plan.skipped.length > 0);
    return;
  }
  const question = [
    add.length && `Add:\n${listOf(add)}`,
    replace.length && `Replace:\n${listOf(replace)}`,
    plan.unchanged.length && `Already the same: ${plan.unchanged.length}`,
  ]
    .filter(Boolean)
    .join("\n\n");
  if (!confirm(`Import site fixes?\n\n${question}${skippedNote}`)) return;
  const { saved, failed } = await saveSiteCssEach({ ...plan.add, ...plan.replace });
  await loadFixes();
  // The fix being edited was replaced: show what it is now.
  if (editing && plan.replace[editing] !== undefined) edit(editing);
  else markCurrent();
  const failedNote = failed.length
    ? `\n\nNot saved (sync storage holds 100 KB in all):\n${failed.map((f) => `  ${f.rule}: ${f.message}`).join("\n")}`
    : "";
  showTransfer(
    `Imported ${saved.length} ${saved.length === 1 ? "fix" : "fixes"}.${failedNote}${skippedNote}`,
    failed.length > 0 || plan.skipped.length > 0,
  );
};
