// Keyboard shortcut: flip dark mode for the current tab's site.

browser.commands.onCommand.addListener(async (command) => {
  if (command !== "toggle-site") return;
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  const host = hostnameOf(tab?.url ?? "");
  if (!host) return;

  let active = false;
  try {
    ({ active } = await browser.tabs.sendMessage(tab.id, { type: "darkmoder-status" }));
  } catch {
    return; // no content script here (about: pages, addons.mozilla.org, ...)
  }
  await setSite(host, !active, { force: !active });
});
