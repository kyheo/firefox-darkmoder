// Tests for the pure helpers in src/settings.js. Run with: node --test
// settings.js is a plain script that defines globals (as the extension loads
// it), so it runs in a vm sandbox here; its storage functions aren't called.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const sandbox = { URL, TextEncoder };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../src/settings.js"), "utf8"), sandbox);
const {
  normalizeRule,
  matchingRule,
  hostnameOf,
  withSite,
  imageBrightnessOf,
  settingsToSync,
  siteCssRulesFor,
  siteCssFor,
  siteCssBytes,
} = sandbox;

test("normalizeRule cleans up what people type or paste", () => {
  assert.equal(normalizeRule("  Example.com "), "example.com");
  assert.equal(normalizeRule("*.example.com"), "example.com");
  assert.equal(normalizeRule("example.com/"), "example.com");
  assert.equal(normalizeRule("https://WWW.Example.com/News/?x=1#top"), "www.example.com/News/");
  assert.equal(normalizeRule("homeassistant.local:8123"), "homeassistant.local:8123");
});

test("normalizeRule rejects what isn't a domain", () => {
  for (const text of ["", "not a domain", "http://", "exa_mple.com", "example..com", "/just/a/path"]) {
    assert.equal(normalizeRule(text), null, text);
  }
});

test("a domain rule covers the site and its subdomains", () => {
  const rules = ["example.com"];
  assert.equal(matchingRule("https://example.com/", rules), "example.com");
  assert.equal(matchingRule("https://www.example.com/x", rules), "example.com");
  assert.equal(matchingRule("https://a.b.example.com/", rules), "example.com");
  assert.equal(matchingRule("https://notexample.com/", rules), null);
  assert.equal(matchingRule("https://example.com.evil.org/", rules), null);
});

test("a subdomain rule doesn't cover the parent domain", () => {
  const rules = ["news.example.com"];
  assert.equal(matchingRule("https://news.example.com/", rules), "news.example.com");
  assert.equal(matchingRule("https://example.com/", rules), null);
  assert.equal(matchingRule("https://www.example.com/", rules), null);
});

test("a path rule covers that path and below, on whole segments", () => {
  const rules = ["news.org/live"];
  assert.equal(matchingRule("https://news.org/live", rules), "news.org/live");
  assert.equal(matchingRule("https://news.org/live/today", rules), "news.org/live");
  assert.equal(matchingRule("https://m.news.org/live/x", rules), "news.org/live");
  assert.equal(matchingRule("https://news.org/live?x=1", rules), "news.org/live");
  assert.equal(matchingRule("https://news.org/lively", rules), null);
  assert.equal(matchingRule("https://news.org/", rules), null);
});

test("a rule with a port covers only that port", () => {
  const rules = ["homeassistant.local:8123"];
  assert.equal(matchingRule("http://homeassistant.local:8123/lovelace", rules), "homeassistant.local:8123");
  assert.equal(matchingRule("http://homeassistant.local/", rules), null);
  assert.equal(matchingRule("http://homeassistant.local:8124/", rules), null);
});

test("matchingRule returns the first matching rule, or null", () => {
  assert.equal(matchingRule("https://www.example.com/", ["other.org", "www.example.com", "example.com"]), "www.example.com");
  assert.equal(matchingRule("https://example.com/", []), null);
  assert.equal(matchingRule("not a url", ["example.com"]), null);
});

test("hostnameOf", () => {
  assert.equal(hostnameOf("https://www.example.com:8080/x"), "www.example.com");
  assert.equal(hostnameOf("about:blank"), "");
  assert.equal(hostnameOf("garbage"), "");
});

test("withSite adds or removes only that hostname", () => {
  // vm objects have another Array prototype: compare through JSON.
  const list = (rules, on) => JSON.parse(JSON.stringify(withSite(rules, "a.com", on)));
  assert.deepEqual(list(["b.com"], false), ["b.com", "a.com"]);
  assert.deepEqual(list(["b.com", "a.com"], false), ["b.com", "a.com"]);
  assert.deepEqual(list(["a.com", "b.com"], true), ["b.com"]);
  assert.deepEqual(list(["b.com"], true), ["b.com"]);
  // Other rules about the same site (a subdomain, a path) are the options page's business.
  assert.deepEqual(list(["x.a.com", "a.com/live"], true), ["x.a.com", "a.com/live"]);
});

test("imageBrightnessOf keeps the setting usable", () => {
  assert.equal(imageBrightnessOf(0.8), 0.8);
  assert.equal(imageBrightnessOf(1), 1);
  assert.equal(imageBrightnessOf(1.5), 1);
  assert.equal(imageBrightnessOf(0.1), 0.3);
  // Nothing stored, or something odd: the default.
  for (const value of [undefined, null, "0.5", NaN, Infinity]) assert.equal(imageBrightnessOf(value), 0.65, String(value));
});

test("settingsToSync merges ignored sites and lets synced values win", () => {
  const json = (v) => JSON.parse(JSON.stringify(v));
  const local = { enabled: false, disabledSites: ["a.com", "b.com"], imageBrightness: 0.5 };
  // Nothing synced yet: everything moves as it is.
  assert.deepEqual(json(settingsToSync(local, {})), local);
  // Another machine got there first.
  const synced = { disabledSites: ["b.com", "c.com"], imageBrightness: 0.8 };
  assert.deepEqual(json(settingsToSync(local, synced)), { enabled: false, disabledSites: ["b.com", "c.com", "a.com"] });
});

test("site access is checked and asked for on every site", async () => {
  const calls = [];
  const permissions = {
    contains: async (p) => (calls.push(["contains", p]), false),
    request: async (p) => (calls.push(["request", p]), true),
  };
  const box = { URL, browser: { permissions } };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../src/settings.js"), "utf8"), box);
  assert.equal(await box.hasSiteAccess(), false);
  assert.equal(await box.requestSiteAccess(), true);
  assert.deepEqual(JSON.parse(JSON.stringify(calls)), [
    ["contains", { origins: ["<all_urls>"] }],
    ["request", { origins: ["<all_urls>"] }],
  ]);
});

test("site fixes: every matching rule applies, broadest first", () => {
  const siteCss = {
    "example.com/live": "a",
    "news.example.com": "b",
    "example.com": "c",
    "other.org": "d",
    "example.com:8080": "e",
  };
  // Arrays from the vm sandbox have another Array prototype: compare copies.
  const rules = (url) => [...siteCssRulesFor(url, siteCss)];
  assert.deepEqual(rules("https://example.com/live/now"), ["example.com", "example.com/live"]);
  assert.deepEqual(rules("https://news.example.com/live"), ["example.com", "example.com/live", "news.example.com"]);
  assert.deepEqual(rules("https://example.com:8080/"), ["example.com", "example.com:8080"]);
  assert.deepEqual(rules("https://example.com/lively"), ["example.com"]);
  assert.deepEqual(rules("https://unrelated.net/"), []);
  assert.deepEqual(rules("not a url"), []);
});

test("site fixes are nested in html.darkmoder-on", () => {
  const css = siteCssFor("https://www.example.com/", { "example.com": ".logo { filter: none !important; }" });
  assert.equal(css, "/* example.com */\nhtml.darkmoder-on {\n.logo { filter: none !important; }\n}\n");
  assert.equal(siteCssFor("https://other.org/", { "example.com": "x {}" }), "");
});

test("a rule can't end the comment it's named in", () => {
  const css = siteCssFor("https://example.com/a*/b", { "example.com/a*/b": "x {}" });
  assert.ok(css.startsWith("/* example.com/a* /b */\n"), css);
});

test("siteCssBytes counts the key and the value as JSON, in UTF-8", () => {
  assert.equal(siteCssBytes("a.com", "x"), "css:a.com".length + '"x"'.length);
  assert.equal(siteCssBytes("a.com", "é"), "css:a.com".length + 4); // "é" is 2 bytes, plus quotes
  assert.equal(siteCssBytes("a.com", 'a"b'), "css:a.com".length + '"a\\"b"'.length);
});
