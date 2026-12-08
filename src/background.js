// Toolbar icon: yellow moon where dark mode is applied, gray elsewhere (the
// manifest default, which also covers pages Firefox keeps extensions off).
// The content script reports each change; Firefox resets per-tab icons when
// the tab navigates.

browser.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.type !== "darkmoder-active" || sender.tab?.id == null || sender.frameId !== 0) return;
  const path = msg.active ? "icons/icon.svg" : "icons/icon-off.svg";
  browser.action.setIcon({ tabId: sender.tab.id, path });
});

// Keyboard shortcut: flip dark mode for the current tab's site.

browser.commands.onCommand.addListener(async (command) => {
  if (command !== "toggle-site") return;
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  const host = hostnameOf(tab?.url ?? "");
  if (!host) return;

  let status;
  try {
    status = await browser.tabs.sendMessage(tab.id, { type: "darkmoder-status" });
  } catch {
    return; // no content script here (about: pages, addons.mozilla.org, ...)
  }
  const { active, pageIsDark, systemDark } = status;
  if (!systemDark) return; // nothing to toggle in light mode
  const s = await loadSettings();
  // A broader ignore rule (a parent domain, a path) can only be changed in the
  // options page; the shortcut would just add a forced site that never applies.
  const rule = matchingRule(tab.url, s.disabledSites);
  if (!active && rule && rule !== host) return;
  await setSite(host, nextSiteMode({ active, pageIsDark, forced: s.forcedSites.includes(host) }));
});
