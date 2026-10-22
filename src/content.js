// Runs at document_start on every page. Turns the inversion on straight away
// (so a light page never flashes white), then corrects once settings load and
// once the page's own colours are known.

const CLASS = "darkmoder-on";
const root = document.documentElement;
const host = location.hostname;

root.classList.add(CLASS);

let settings = null;
let pageIsDark = false;

// The page's own background, ignoring our filter (filters don't change computed colours).
function detectDarkPage() {
  for (const el of [document.body, root]) {
    if (!el) continue;
    const m = getComputedStyle(el).backgroundColor.match(/[\d.]+/g);
    if (!m) continue;
    const [r, g, b, a = 1] = m.map(Number);
    if (a < 0.5) continue; // transparent: look at the next element up
    const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    return luminance < 0.4;
  }
  return false; // nothing painted: the browser default is white
}

function apply() {
  if (!settings) return;
  const on =
    settings.enabled &&
    !settings.disabledSites.includes(host) &&
    (!pageIsDark || settings.forcedSites.includes(host));
  root.classList.toggle(CLASS, on);
}

loadSettings().then((s) => {
  settings = s;
  apply();
});

function checkPage() {
  pageIsDark = detectDarkPage();
  apply();
}
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", checkPage, { once: true });
} else {
  checkPage();
}
// Some sites switch theme from script after load.
window.addEventListener("load", checkPage, { once: true });

browser.storage.onChanged.addListener(async (_changes, area) => {
  if (area !== "local") return;
  settings = await loadSettings();
  apply();
});

// The popup asks each tab what it decided, to show "already dark" etc.
browser.runtime.onMessage.addListener((msg) => {
  if (msg?.type === "darkmoder-status") {
    return Promise.resolve({ active: root.classList.contains(CLASS), pageIsDark });
  }
});
