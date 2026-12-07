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
function isDarkBackground(el, style = getComputedStyle(el)) {
  const luminance = luminanceOf(style.backgroundColor);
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

// Pictures set as a CSS background image (hero banners, thumbnails, avatars)
// need inverting back like <img>. dark.css can only match inline styles, so
// elements whose image comes from a stylesheet are marked here.
const BG = "data-darkmoder-bg";

// Whether an element shows a picture as its background: a url(), not just
// gradients (those are colours, and invert with the page). Elements much
// taller than the window are page wrappers with a texture behind all the
// content; inverting those back would undo the dark mode for the whole page.
function hasBackgroundPicture(el, style) {
  if (!style.backgroundImage.includes("url(")) return false;
  return el.getBoundingClientRect().height <= window.innerHeight * 1.5;
}

function markDarkRegions() {
  const keep = new Set();
  const bg = new Set();
  if (root.classList.contains(CLASS) && document.body) {
    const minWidth = Math.min(300, window.innerWidth / 2);
    // A dark page that is inverted anyway (forced) is meant to be flipped whole.
    const findKeep = !pageIsDark;
    let lastKeep = null;
    // Document order: a block's descendants come right after it, so checking
    // the last marked block is enough to mark only the outermost ones.
    for (const el of document.body.querySelectorAll("*")) {
      const style = getComputedStyle(el);
      if (findKeep && !lastKeep?.contains(el) && isDarkBackground(el, style)) {
        const rect = el.getBoundingClientRect();
        if (rect.width >= minWidth && rect.height >= 24) {
          keep.add(el);
          lastKeep = el;
          continue; // inverted back already: its background needs nothing more
        }
      }
      if (hasBackgroundPicture(el, style)) bg.add(el);
    }
  }
  syncMarks(KEEP, keep);
  syncMarks(BG, bg);
}

// Put attr on exactly the elements in marked, touching only those that change.
function syncMarks(attr, marked) {
  for (const el of document.querySelectorAll(`[${attr}]`)) {
    if (!marked.has(el)) el.removeAttribute(attr);
  }
  for (const el of marked) {
    if (!el.hasAttribute(attr)) el.setAttribute(attr, "");
  }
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
