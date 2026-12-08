// Tests for the pure helpers in src/settings.js. Run with: node --test
// settings.js is a plain script that defines globals (as the extension loads
// it), so it runs in a vm sandbox here; its storage functions aren't called.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const sandbox = { URL };
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../src/settings.js"), "utf8"), sandbox);
const { normalizeRule, matchingRule, hostnameOf, nextSiteMode, siteLists } = sandbox;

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

test("flipping a site on forces it only when the page is dark already", () => {
  assert.equal(nextSiteMode({ active: false, pageIsDark: false, forced: false }), "auto");
  assert.equal(nextSiteMode({ active: false, pageIsDark: true, forced: false }), "forced");
});

test("flipping off a forced dark site stops forcing it instead of ignoring it", () => {
  assert.equal(nextSiteMode({ active: true, pageIsDark: true, forced: true }), "auto");
  // Forced while dark, light now (its own theme changed): forcing does nothing, so ignore it.
  assert.equal(nextSiteMode({ active: true, pageIsDark: false, forced: true }), "off");
  assert.equal(nextSiteMode({ active: true, pageIsDark: false, forced: false }), "off");
});

test("siteLists keeps a site in at most one list", () => {
  // vm objects have another Array prototype: compare through JSON.
  const lists = (s, mode) => JSON.parse(JSON.stringify(siteLists(s, "a.com", mode)));
  const s = { disabledSites: ["b.com", "a.com"], forcedSites: ["c.com"] };
  assert.deepEqual(lists(s, "off"), { disabledSites: ["b.com", "a.com"], forcedSites: ["c.com"] });
  assert.deepEqual(lists(s, "forced"), { disabledSites: ["b.com"], forcedSites: ["c.com", "a.com"] });
  assert.deepEqual(lists(s, "auto"), { disabledSites: ["b.com"], forcedSites: ["c.com"] });
  const forced = { disabledSites: [], forcedSites: ["a.com"] };
  assert.deepEqual(lists(forced, "auto"), { disabledSites: [], forcedSites: [] });
  assert.deepEqual(lists(forced, "off"), { disabledSites: ["a.com"], forcedSites: [] });
});
