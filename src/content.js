// Runs at document_start on every page. While the system is in dark mode, turns
// the inversion on straight away (so a light page never flashes white), then
// corrects once settings load and once the page's own colours are known.

const CLASS = "darkmoder-on";
const root = document.documentElement;
const host = location.hostname;

// Nothing is inverted while the system is in light mode. Sites that follow the
// system switch theme when it does; so do we.
const systemDark = matchMedia("(prefers-color-scheme: dark)");

if (systemDark.matches) root.classList.add(CLASS);

let settings = null;
let pageIsDark = false;

// Luminance (0-1) of a computed colour, or null when it is (mostly) transparent.
function luminanceOf(color) {
  const m = color.match(/[\d.]+/g);
  if (!m) return null;
  const [r, g, b, a = 1] = m.map(Number);
  if (a < 0.5) return null;
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

// Whether an element paints its own dark background. Filters don't change
// computed colours, so this sees the page's colours, not ours.
// Returns null when the background is (mostly) transparent.
function isDarkBackground(el) {
  const luminance = luminanceOf(getComputedStyle(el).backgroundColor);
  return luminance === null ? null : luminance < 0.4;
}

// Whether the page is dark already, so it should be left alone.
function detectDarkPage() {
  // Colours, not declarations: a site with a dark mode of its own (one that
  // follows the system, say) shows up here once it has switched. Declarations
  // aren't enough: Home Assistant has a prefers-color-scheme: dark rule but
  // stays light when its own theme setting says so.
  // First the page's own background.
  for (const el of [document.body, root]) {
    if (!el) continue;
    const dark = isDarkBackground(el);
    if (dark !== null) return dark; // transparent: look at the next element up
  }
  // No solid background (a wallpaper behind see-through panels, as in frosted
  // glass themes): light text means a dark design.
  for (const el of [document.body, root]) {
    if (!el) continue;
    const luminance = luminanceOf(getComputedStyle(el).color);
    if (luminance !== null) return luminance > 0.6;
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
    systemDark.matches &&
    settings.enabled &&
    !matchingRule(location.href, settings.disabledSites) &&
    (!pageIsDark || settings.forcedSites.includes(host));
  root.classList.toggle(CLASS, on);
  markDarkRegions();
  reportState(on);
}

// Tell the background script, which colours this tab's toolbar icon.
let reported = null;
function reportState(on) {
  if (on === reported) return;
  reported = on;
  browser.runtime.sendMessage({ type: "darkmoder-active", active: on }).catch(() => {});
}
// A page restored from the back/forward cache keeps its state but the tab's
// icon was reset by the navigation away from it.
window.addEventListener("pageshow", (e) => {
  if (!e.persisted || reported === null) return;
  const on = reported;
  reported = null;
  reportState(on);
});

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
window.addEventListener("load", checkPage, { once: true });

// Look again, at most once a second while the page keeps changing: headers,
// footers and cards often render after load, and apps like Home Assistant
// switch theme from script by changing <html>'s style or class. Sites that
// change page without reloading also change the DOM, so rules with a path
// are rechecked too. Not watching other attributes, so our own
// data-darkmoder-keep changes don't retrigger it.
let rescan = null;
const scheduleCheck = () => {
  rescan ??= setTimeout(() => {
    rescan = null;
    checkPage();
  }, 1000);
};
new MutationObserver(scheduleCheck).observe(root, { childList: true, subtree: true });
new MutationObserver(scheduleCheck).observe(root, { attributes: true, attributeFilter: ["style", "class"] });
systemDark.addEventListener("change", checkPage);

browser.storage.onChanged.addListener(async (_changes, area) => {
  if (area !== "local") return;
  settings = await loadSettings();
  apply();
});

// The popup asks each tab what it decided, to show "already dark" etc.
browser.runtime.onMessage.addListener((msg) => {
  if (msg?.type === "darkmoder-status") {
    return Promise.resolve({
      active: root.classList.contains(CLASS),
      pageIsDark,
      systemDark: systemDark.matches,
    });
  }
});
