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

// The decisions themselves are in detect.js. Filters don't change computed
// colours, so getComputedStyle sees the page's colours, not ours.

// Whether the page is dark already, so it should be left alone.
function detectDarkPage() {
  const layers = [document.body, root].filter(Boolean).map((el) => getComputedStyle(el));
  return pageLooksDark(layers);
}

// On a light page, big dark blocks (a black header or footer) would invert to
// white. Mark them so dark.css inverts them back.
const KEEP = "data-darkmoder-keep";

// Pictures set as a CSS background image (hero banners, thumbnails, avatars)
// need inverting back like <img>. dark.css can only match inline styles, so
// elements whose image comes from a stylesheet are marked here.
const BG = "data-darkmoder-bg";

function markDarkRegions() {
  const keep = new Set();
  const bg = new Set();
  if (root.classList.contains(CLASS) && document.body) {
    // A dark page that is inverted anyway (forced) is meant to be flipped whole.
    const findKeep = !pageIsDark;
    let lastKeep = null;
    // Document order: a block's descendants come right after it, so checking
    // the last marked block is enough to mark only the outermost ones.
    for (const el of document.body.querySelectorAll("*")) {
      const style = getComputedStyle(el);
      if (findKeep && !lastKeep?.contains(el) && isDarkBackgroundColor(style.backgroundColor)) {
        const rect = el.getBoundingClientRect();
        if (isBigBlock(rect.width, rect.height, window.innerWidth)) {
          keep.add(el);
          lastKeep = el;
          continue; // inverted back already: its background needs nothing more
        }
      }
      // The url() check first spares a layout read for every other element.
      if (
        style.backgroundImage.includes("url(") &&
        isBackgroundPicture(style.backgroundImage, el.getBoundingClientRect().height, window.innerHeight)
      ) {
        bg.add(el);
      }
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
  const on = shouldInvert({
    systemDark: systemDark.matches,
    enabled: settings.enabled,
    siteDisabled: Boolean(matchingRule(location.href, settings.disabledSites)),
    pageIsDark,
    forced: settings.forcedSites.includes(host),
  });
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
