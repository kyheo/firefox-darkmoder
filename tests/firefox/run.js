// Checks Darkmoder in a real Firefox: the options page (export and import of
// site fixes) and what it does to pages (inverting, kept blocks, ignored
// sites, the system theme, site fixes). Run with: node tests/firefox/run.js
//
// Starts Firefox headless with a throwaway profile, installs src/ as a
// temporary add-on and serves the pages in pages/ locally under real host
// names. Nothing is installed and your own profile isn't touched. Firefox is
// FIREFOX if set, else /Applications/Firefox.app on a Mac, else `firefox` on
// the PATH; without one, this says so and exits without failing.
//
// What it can't do: pick files in the native file picker (the files are put on
// the page's file input), click the buttons of the page's dialogs (confirm()
// is replaced with one that gives the test's answer), or reach the live sites.
// Not named *.test.js, so `node --test` (and CI) leaves it out.
const { describe, before, after } = require("node:test");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { findFirefox, launch, evaluate, waitFor } = require("./firefox");
const server = require("./server");

const ROOT = path.join(__dirname, "../..");
const ADDON_ID = "darkmoder@marrese.local";
const UUID = "6d61726b-6d6f-4465-b200-000000000001"; // fixed, so the options page has a known URL
const HOSTS = ["example.com", "example.net", "www.politico.eu", "www.google.com"];

const binary = findFirefox();
if (!binary) {
  console.log("Firefox not found (set FIREFOX to its path): skipped");
  process.exit(0);
}

// settings.js's pure helpers, for reading files as the extension does.
const settingsJs = { URL, TextEncoder };
vm.runInNewContext(fs.readFileSync(path.join(ROOT, "src/settings.js"), "utf8"), settingsJs);

// The site fixes kept in the repository, as [{ name, text }].
const siteFixFiles = fs
  .readdirSync(path.join(ROOT, "site-fixes"))
  .filter((name) => name.endsWith(".css"))
  .sort()
  .map((name) => ({ name, text: fs.readFileSync(path.join(ROOT, "site-fixes", name), "utf8") }));

// Objects from settings.js's vm sandbox have other prototypes: compare plain copies.
const plain = (x) => JSON.parse(JSON.stringify(x));

// What the tests use. Firefox and the server are set up in before(), so
// what needs them works only in tests.
const ff = {
  settingsJs,
  siteFixFiles,
  plain,
  // The fixes in siteFixFiles, { rule: css }.
  repoFixes: () => Object.assign({}, ...siteFixFiles.map(({ text }) => plain(settingsJs.siteCssFromText(text).fixes))),
  optionsUrl: `moz-extension://${UUID}/options/options.html`,
  url: (host, page) => `http://${host}:${ff.port}/${page}`,
  // fn(...args) in the tab.
  run: (fn, ...args) => evaluate(ff.firefox.bidi, ff.firefox.tab, fn, ...args),
  waitFor: (fn, args, opts) => waitFor(ff.firefox.bidi, ff.firefox.tab, fn, args, opts),
  open: (url) => ff.firefox.bidi.send("browsingContext.navigate", { context: ff.firefox.tab, url, wait: "complete" }),
  // ui.systemUsesDarkTheme: 1 dark, 0 light. Open pages follow at once.
  setSystemDark: (dark) =>
    evaluate(ff.firefox.bidi, ff.firefox.chrome, (v) => Services.prefs.setIntPref("ui.systemUsesDarkTheme", v), dark ? 1 : 0),
  // Clears Darkmoder's storage, then stores the given values in sync storage
  // (settings, and site fixes as { rule: css }). Leaves the tab on the options page.
  async resetStorage({ settings = {}, siteCss = {} } = {}) {
    await ff.open(ff.optionsUrl);
    await ff.run(
      async (settings, siteCss) => {
        await browser.storage.sync.clear();
        await browser.storage.local.clear();
        await saveSettings(settings);
        for (const [rule, css] of Object.entries(siteCss)) await saveSiteCss(rule, css);
      },
      settings,
      siteCss,
    );
  },
};

before(async () => {
  const s = await server.start();
  ff.port = s.port;
  ff.closeServer = s.close;
  ff.firefox = await launch(binary, {
    prefs: {
      "ui.systemUsesDarkTheme": 1,
      "extensions.webextensions.uuids": JSON.stringify({ [ADDON_ID]: UUID }),
      // The test hosts are this machine, over plain http.
      "network.dns.localDomains": HOSTS.join(","),
      "network.stricttransportsecurity.preloadlist": false,
      "dom.security.https_first": false,
      "dom.security.https_first_schemeless": false,
    },
  });
  await ff.firefox.bidi.send("webExtension.install", { extensionData: { type: "path", path: path.join(ROOT, "src") } });
});

after(async () => {
  await ff.firefox?.close();
  await ff.closeServer?.();
});

describe("options page", () => require("./options").tests(ff));
describe("pages", () => require("./pages").tests(ff));
