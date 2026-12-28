// Runs at document_start on every page. While the system is in dark mode, turns
// the inversion on straight away (so a light page never flashes white), then
// corrects once settings load and once the page's own colours are known.

const CLASS = "darkmoder-on";
const root = document.documentElement;

// Nothing is inverted while the system is in light mode. Sites that follow the
// system switch theme when it does; so do we.
const systemDark = matchMedia("(prefers-color-scheme: dark)");

if (systemDark.matches) root.classList.add(CLASS);

let settings = null;
let siteCss = {}; // site fixes, { rule: css } (see siteCssFor)
let pageIsDark = false;

// The decisions themselves are in detect.js. Filters don't change computed
// colours, so getComputedStyle sees the page's colours, not ours.

// Whether the page is dark already, so it should be left alone: by <body>
// and <html>, or else by the blocks that cover a light body.
function detectDarkPage() {
  const layers = [document.body, root].filter(Boolean).map((el) => getComputedStyle(el));
  if (pageLooksDark(layers)) return true;
  if (!document.body) return false;
  return blocksLookDark(solidBlocks(document.body), root.scrollWidth * root.scrollHeight);
}

// The outermost elements under el with a solid background, as blocksLookDark
// wants them. Only wide elements are followed (at least a quarter of the
// window: page sections and columns, not buttons), a few levels deep, so this
// stays cheap enough for every pass. Fixed elements (overlays, dialog
// backdrops) cover the window, not the page, and are left out.
function solidBlocks(el, depth = 0, out = []) {
  if (depth > 8) return out;
  for (const child of el.children) {
    const rect = child.getBoundingClientRect();
    if (rect.width < window.innerWidth / 4 || !rect.height) continue;
    const style = getComputedStyle(child);
    if (style.position === "fixed") continue;
    const dark = isDarkBackground(style.backgroundColor, style.backgroundImage);
    if (dark === null) solidBlocks(child, depth + 1, out);
    else out.push({ dark, area: rect.width * rect.height });
  }
  return out;
}

// On a light page, big dark blocks (a black header or footer) would invert to
// white. Mark them so dark.css inverts them back.
const KEEP = "data-darkmoder-keep";

// Pictures set as a CSS background image (hero banners, thumbnails, avatars)
// need inverting back like <img>. dark.css can only match inline styles, so
// elements whose image comes from a stylesheet are marked here.
const BG = "data-darkmoder-bg";

// See-through black layers behind dialogs, which would invert to white ones.
// dark.css gives them a colour that inverts to black. Not kept like a dark
// block: the dialog is often inside, and would be inverted back with it.
const VEIL = "data-darkmoder-veil";

// Once marked, the computed colour is dark.css's, not the page's, so a marked
// veil stays one for as long as it covers the window.
function looksLikeVeil(el, style) {
  if (style.position !== "fixed") return false; // before reading the layout
  const { width, height } = el.getBoundingClientRect();
  const color = el.hasAttribute(VEIL) ? "rgba(0, 0, 0, 0.5)" : style.backgroundColor;
  return isVeil(style.position, color, width, height, window.innerWidth, window.innerHeight);
}

// The computed position of every element inside el, read as canKeepBlock asks
// for them. Only dark blocks big enough to keep get here, so this is rare.
// Hidden menus count too: display: none doesn't change the computed position.
// When something is added inside a kept block later, its ancestors are looked
// at again (see markChanged), the block included, so a menu added on click is
// caught then.
function* positionsInside(el) {
  for (const child of el.querySelectorAll("*")) yield getComputedStyle(child).position;
}

// Works out the marks for els, in document order, into out (element ->
// { keep, bg, veil }). keptAbove is a kept block that contains them all, if any.
// Only the outermost dark blocks are kept: a block's descendants come right
// after it, so checking the last kept block is enough.
function decideMarks(els, keptAbove, out) {
  let lastKeep = keptAbove;
  for (const el of els) {
    const style = getComputedStyle(el);
    const veil = looksLikeVeil(el, style);
    let keep = false;
    if (!veil && !lastKeep?.contains(el) && isDarkBackground(style.backgroundColor, style.backgroundImage)) {
      const rect = el.getBoundingClientRect();
      keep = isBigBlock(rect.width, rect.height, window.innerWidth) && canKeepBlock(positionsInside(el));
      if (keep) lastKeep = el;
    }
    // A kept block is inverted back already: its background needs nothing
    // more. The url() check first spares a layout read for every other element.
    const bg =
      !keep &&
      style.backgroundImage.includes("url(") &&
      isBackgroundPicture(style.backgroundImage, el.getBoundingClientRect().height, window.innerHeight);
    out.set(el, { keep, bg, veil });
  }
}

// Written after all the reading: a change of attribute invalidates styles, so
// writing as we go would make every following read recompute them.
function writeMarks(out) {
  for (const [el, { keep, bg, veil }] of out) {
    el.toggleAttribute(KEEP, keep);
    el.toggleAttribute(BG, bg);
    el.toggleAttribute(VEIL, veil);
  }
}

// Every element on the page, from scratch.
function markAll(on) {
  const out = new Map();
  if (on && document.body) decideMarks(document.body.querySelectorAll("*"), null, out);
  for (const el of document.querySelectorAll(`[${KEEP}], [${BG}], [${VEIL}]`)) {
    if (!out.has(el)) out.set(el, { keep: false, bg: false, veil: false });
  }
  writeMarks(out);
}

// What changed since the last pass, gathered by the MutationObserver below.
// Added elements are new: they and everything inside them are looked at.
// Elements that gained or lost children may have grown or shrunk, and so may
// their ancestors, so those are looked at too, but not their other children.
const changedParents = new Set();
const addedElements = new Set();

function markChanged() {
  const { body } = document;
  if (!body) return;
  const out = new Map();
  // Ancestors up to <body>, which is never marked. All of them, so that
  // whether one is inside a kept block is decided here too.
  const chain = new Set();
  for (const parent of changedParents) {
    if (!body.contains(parent)) continue;
    for (let el = parent; el !== body; el = el.parentElement) chain.add(el);
  }
  const documentOrder = (a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
  decideMarks([...chain].sort(documentOrder), null, out);
  for (const added of addedElements) {
    if (!body.contains(added)) continue;
    // Inside another added element: done with that one.
    let keptAbove = null;
    let nested = false;
    for (let el = added.parentElement; el && el !== body; el = el.parentElement) {
      if (addedElements.has(el)) nested = true;
      // Every ancestor is in the chain (its parent gained a child), so out knows.
      if (!keptAbove && out.get(el)?.keep) keptAbove = el;
    }
    if (!nested) decideMarks([added, ...added.querySelectorAll("*")], keptAbove, out);
  }
  writeMarks(out);
}

// The on/off decision and pageIsDark that the marks were worked out for. When
// either changes, every mark has to be worked out again.
let markedFor = null;

function apply({ onlyChanged = false } = {}) {
  if (!settings) return;
  const on = shouldInvert({
    systemDark: systemDark.matches,
    enabled: settings.enabled,
    siteDisabled: Boolean(matchingRule(location.href, settings.disabledSites)),
    pageIsDark,
  });
  root.classList.toggle(CLASS, on);
  setImageBrightness(on);
  const state = `${on}/${pageIsDark}`;
  if (!onlyChanged || state !== markedFor) markAll(on);
  else if (on) markChanged();
  markedFor = state;
  changedParents.clear();
  addedElements.clear();
  reportState(on);
  applyUserCss(on);
}

// Pictures and media inside shadow roots (custom elements, such as the photos
// in Arena's live blogs on Reuters). A page's stylesheets, dark.css included,
// don't reach in there, but a user stylesheet does, in closed roots too. Its
// selectors can't see out of the root, though: ":not(:root *)" is what limits
// it to shadow roots, and it can't tell whether the page is inverted, so it's
// only injected while it is. The filters come from dark.css as variables,
// which are inherited into the roots.
const SHADOW_CSS = `
:is(video, canvas, iframe, embed, object):not(:root *) { filter: var(--darkmoder-media-filter) !important; }
:is(img, image, [style*="background-image"]):not(:root *) { filter: var(--darkmoder-picture-filter) !important; }
:is(img, image, [style*="background-image"]):not(:root *):hover { filter: var(--darkmoder-picture-hover-filter) !important; }
[style*="background-image"]:not(:root *) :is(img, image, video, canvas, iframe, embed, object, [style*="background-image"]) { filter: none !important; }
`;

// SHADOW_CSS and the site fixes for this URL, injected by the background
// script (see there).
// Rechecked on every pass, so a site that changes page without reloading gets
// the fixes for its new path. Messages go one at a time, so each removes what
// the one before it added.
let wantedCss = "";
let injectedCss = "";
let cssQueue = Promise.resolve();
function applyUserCss(on) {
  const css = (on ? SHADOW_CSS : "") + siteCssFor(location.href, siteCss);
  if (css === wantedCss) return;
  wantedCss = css;
  cssQueue = cssQueue.then(async () => {
    if (wantedCss === injectedCss) return;
    const add = wantedCss;
    try {
      await browser.runtime.sendMessage({ type: "darkmoder-css", add, remove: injectedCss });
      injectedCss = add;
    } catch {
      // Not injected: the next pass tries again.
      if (wantedCss === add) wantedCss = injectedCss;
    }
  });
}

// How bright pictures are, for dark.css. Written only when it differs: it's
// in <html>'s style, which the page may also rewrite (then it's put back on
// the next pass) and which the observer below watches.
const BRIGHTNESS = "--darkmoder-image-brightness";
function setImageBrightness(on) {
  const value = on ? String(settings.imageBrightness) : "";
  if (root.style.getPropertyValue(BRIGHTNESS) === value) return;
  if (value) root.style.setProperty(BRIGHTNESS, value);
  else root.style.removeProperty(BRIGHTNESS);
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

Promise.all([loadSettings(), loadSiteCss()]).then(([s, css]) => {
  settings = s;
  siteCss = css;
  apply();
});

let lastFullCheck = 0;
function checkPage() {
  lastFullCheck = performance.now();
  pageIsDark = detectDarkPage();
  apply();
}
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", checkPage, { once: true });
} else {
  checkPage();
}
window.addEventListener("load", checkPage, { once: true });

// Look again while the page keeps changing: headers, footers and cards often
// render after load, and sites that change page without reloading change the
// DOM (so rules with a path are rechecked too). The work waits for the browser
// to be idle (at most a second), so it doesn't hold up the page's own.
const whenIdle = (fn) => requestIdleCallback(fn, { timeout: 1000 });

// Usually only what changed is looked at again: on a busy page (a feed, a
// chat) a full pass over every element each time would add up.
let changedCheckQueued = false;
function queueChangedCheck() {
  if (changedCheckQueued) return;
  changedCheckQueued = true;
  whenIdle(() => {
    changedCheckQueued = false;
    pageIsDark = detectDarkPage(); // cheap: <body>, <html> and a few wide blocks
    apply({ onlyChanged: true });
  });
}

// A full pass, at most once a second: when stylesheets come or go (they can
// change any element), when <html>'s style or class changes (apps like Home
// Assistant switch theme that way), and every 10 seconds while the page keeps
// changing, for what the changed-only passes can't see (an element restyled
// by a class change, a block that stopped being kept).
let fullCheckQueued = false;
function queueFullCheck() {
  if (fullCheckQueued) return;
  fullCheckQueued = true;
  const wait = Math.max(0, lastFullCheck + 1000 - performance.now());
  setTimeout(() => {
    whenIdle(() => {
      fullCheckQueued = false;
      checkPage();
    });
  }, wait);
}
let safetyNet = null;

const isStyleNode = (n) => n.nodeName === "STYLE" || n.nodeName === "LINK";

new MutationObserver((records) => {
  let full = false;
  for (const r of records) {
    if (isStyleNode(r.target) || [...r.removedNodes].some(isStyleNode)) full = true;
    for (const n of r.addedNodes) {
      if (n.nodeType !== Node.ELEMENT_NODE) continue;
      // Outside <body> (or a new <body>): nothing to mark, but it may restyle the page.
      if (isStyleNode(n) || !document.body?.contains(n) || n === document.body) full = true;
      addedElements.add(n);
    }
    changedParents.add(r.target);
  }
  if (full) {
    queueFullCheck();
    return;
  }
  queueChangedCheck();
  safetyNet ??= setTimeout(() => {
    safetyNet = null;
    queueFullCheck();
  }, 10000);
}).observe(root, { childList: true, subtree: true });
// Not watching other attributes, so our own marks don't retrigger it.
new MutationObserver(queueFullCheck).observe(root, { attributes: true, attributeFilter: ["style", "class"] });
systemDark.addEventListener("change", checkPage);

browser.storage.onChanged.addListener(async (_changes, area) => {
  if (area !== "sync" && area !== "local") return; // local: settings from before 0.6
  [settings, siteCss] = await Promise.all([loadSettings(), loadSiteCss()]);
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
