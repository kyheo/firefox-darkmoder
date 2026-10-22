// Runs at document_start on every page. Turns the inversion on straight away
// (so a light page never flashes white), then corrects once settings load and
// once the page's own colours are known.

const CLASS = "darkmoder-on";
const root = document.documentElement;
const host = location.hostname;

root.classList.add(CLASS);

let settings = null;
let pageIsDark = false;

// Whether an element paints its own dark background. Filters don't change
// computed colours, so this sees the page's colours, not ours.
// Returns null when the background is (mostly) transparent.
function isDarkBackground(el) {
  const m = getComputedStyle(el).backgroundColor.match(/[\d.]+/g);
  if (!m) return null;
  const [r, g, b, a = 1] = m.map(Number);
  if (a < 0.5) return null;
  const luminance = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
  return luminance < 0.4;
}

// The page's own background.
function detectDarkPage() {
  for (const el of [document.body, root]) {
    if (!el) continue;
    const dark = isDarkBackground(el);
    if (dark !== null) return dark; // transparent: look at the next element up
  }
  return false; // nothing painted: the browser default is white
}

// On a light page, big dark blocks (a black header or footer) would invert to
// white. Mark them so dark.css inverts them back. Small dark things (buttons,
// badges) are left to the inversion.
const KEEP = "data-darkmoder-keep";

function markDarkRegions() {
  const marked = new Set();
  // A dark page that is inverted anyway (forced) is meant to be flipped whole.
  if (root.classList.contains(CLASS) && !pageIsDark && document.body) {
    const minWidth = Math.min(300, window.innerWidth / 2);
    let last = null;
    // Document order: a block's descendants come right after it, so checking
    // the last marked block is enough to mark only the outermost ones.
    for (const el of document.body.querySelectorAll("*")) {
      if (last?.contains(el)) continue;
      if (!isDarkBackground(el)) continue;
      const rect = el.getBoundingClientRect();
      if (rect.width < minWidth || rect.height < 24) continue;
      marked.add(el);
      last = el;
    }
  }
  for (const el of document.querySelectorAll(`[${KEEP}]`)) {
    if (!marked.has(el)) el.removeAttribute(KEEP);
  }
  for (const el of marked) el.setAttribute(KEEP, "");
}

function apply() {
  if (!settings) return;
  const on =
    settings.enabled &&
    !settings.disabledSites.includes(host) &&
    (!pageIsDark || settings.forcedSites.includes(host));
  root.classList.toggle(CLASS, on);
  markDarkRegions();
}

// Headers, footers and cards often render after load; look again at most once
// a second while the page keeps changing. Only childList, so our own
// attribute changes don't retrigger it.
let rescan = null;
new MutationObserver(() => {
  rescan ??= setTimeout(() => {
    rescan = null;
    markDarkRegions();
  }, 1000);
}).observe(root, { childList: true, subtree: true });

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
