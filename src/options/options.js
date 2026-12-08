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
