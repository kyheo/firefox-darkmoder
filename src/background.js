// Toolbar icon: yellow moon where dark mode is applied, gray elsewhere (the
// manifest default, which also covers pages Firefox keeps extensions off).
// The content script reports each change; Firefox resets per-tab icons when
// the tab navigates.

browser.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.type !== "darkmoder-active" || sender.tab?.id == null || sender.frameId !== 0) return;
  const path = msg.active ? "icons/icon.svg" : "icons/icon-off.svg";
  browser.action.setIcon({ tabId: sender.tab.id, path });
});

// Site fixes (see siteCssFor) and the CSS for shadow roots (SHADOW_CSS in
// content.js): the content script sends the CSS its page
// should have now and the CSS it had, and keeps track of which is which, since
// this script can be unloaded between messages. Injected as a user stylesheet:
// a page's Content-Security-Policy can't block it, and its !important wins
// over the page's and dark.css's.
async function swapSiteCss(target, { add, remove }) {
  if (remove) await browser.scripting.removeCSS({ target, css: remove, origin: "USER" });
  if (add) await browser.scripting.insertCSS({ target, css: add, origin: "USER" });
}
browser.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.type !== "darkmoder-css" || sender.tab?.id == null) return;
  return swapSiteCss({ tabId: sender.tab.id, frameIds: [sender.frameId] }, msg);
});

// "Dark on <site>" for a tab, as the popup shows it: { host, on }, or null
// when it can't be switched from here (pages Firefox keeps extensions off,
// light mode, Darkmoder off everywhere, or a broader ignore rule such as a
// parent domain or a path, which only the options page changes).
async function siteSwitch(tab) {
  const host = hostnameOf(tab?.url ?? "");
  if (!host) return null;
  let status;
  try {
    status = await browser.tabs.sendMessage(tab.id, { type: "darkmoder-status" });
  } catch {
    return null; // no content script here (about: pages, addons.mozilla.org, ...)
  }
  const settings = await loadSettings();
  if (!status.systemDark || !settings.enabled) return null;
  const rule = matchingRule(tab.url, settings.disabledSites);
  if (rule && rule !== host) return null;
  return { host, on: !rule };
}

async function flipSite(tab) {
  const site = await siteSwitch(tab);
  if (site) await setSite(site.host, !site.on);
}

// Keyboard shortcut.
browser.commands.onCommand.addListener(async (command) => {
  if (command !== "toggle-site") return;
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  await flipSite(tab);
});

// Right-click menu: the same switch as a checkbox, set to the tab's state
// each time the menu opens. Created afresh whenever this script starts.
const MENU = "toggle-site";
browser.menus.removeAll().then(() =>
  browser.menus.create({
    id: MENU,
    type: "checkbox",
    title: "Dark on this site",
    contexts: ["page", "frame", "link", "image", "video", "audio", "selection", "editable"],
  }),
);
browser.menus.onShown.addListener(async (_info, tab) => {
  const site = await siteSwitch(tab);
  await browser.menus.update(MENU, {
    enabled: Boolean(site),
    checked: site?.on ?? false,
    title: site ? `Dark on ${site.host}` : "Dark on this site",
  });
  browser.menus.refresh();
});
browser.menus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === MENU) await flipSite(tab);
});

// Without access to every site, pages load light until the toolbar button is
// clicked (see hasSiteAccess). Flag it on the toolbar button, and on install or
// update open the settings page, which asks for it.
async function checkSiteAccess({ ask = false } = {}) {
  const ok = await hasSiteAccess();
  await browser.action.setBadgeText({ text: ok ? "" : "!" });
  if (!ok) await browser.action.setBadgeBackgroundColor({ color: "#d70022" });
  if (!ok && ask) await browser.runtime.openOptionsPage();
}
checkSiteAccess();
browser.runtime.onInstalled.addListener(() => checkSiteAccess({ ask: true }));
browser.permissions.onAdded.addListener(() => checkSiteAccess());
browser.permissions.onRemoved.addListener(() => checkSiteAccess());

// Sites could be forced on (inverted though dark already) up to 0.4.0; that
// list is no longer used.
browser.storage.local.remove("forcedSites");

// Settings were in storage.local up to 0.5.0.
moveSettingsToSync();
