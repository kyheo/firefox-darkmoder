// Export and import of the settings on the options page.
const { test, beforeEach } = require("node:test");
const assert = require("node:assert/strict");

// In the options page (extension pages allow no eval, so helpers the tests
// call later are set up here too): confirm() answers from window.confirmAnswers (true when
// empty) and records its questions; a link's click() (the export download) is
// recorded instead of saving a file; the file input doesn't open the picker.
function stubPage() {
  window.confirms = [];
  window.confirmAnswers = [];
  window.confirm = (message) => {
    confirms.push(message);
    return confirmAnswers.length ? confirmAnswers.shift() : true;
  };
  window.downloads = [];
  HTMLAnchorElement.prototype.click = function () {
    downloads.push({ name: this.download, href: this.href });
  };
  document.getElementById("importFiles").click = () => {};
  // What the page shows and has stored.
  window.pageState = async () => {
    const status = document.getElementById("transferStatus");
    return {
      status: status.textContent,
      error: status.classList.contains("error"),
      confirms: [...confirms],
      list: [...document.querySelectorAll("#fixList button")].map((b) => b.dataset.rule),
      editor: { rule: document.getElementById("fixRule").value, css: document.getElementById("fixCss").value },
      stored: await loadSiteCss(),
      settings: await loadSettings(),
      ignoredBox: document.getElementById("rules").value,
    };
  };
}

// Opens the options page with these fixes stored, stubbed.
async function openOptions(ff, siteCss = {}, settings = {}) {
  await ff.resetStorage({ siteCss, settings });
  await ff.open(ff.optionsUrl);
  await ff.run(stubPage);
}

// Clicks Export; returns the page state and the files it would have saved.
async function exportFixes(ff) {
  return ff.run(async () => {
    downloads.length = 0;
    // Export writes its result here: empty it first to see when it's done.
    const status = document.getElementById("transferStatus");
    status.textContent = "";
    document.getElementById("export").click();
    for (let i = 0; i < 50 && !status.textContent; i++) await new Promise((r) => setTimeout(r, 100));
    const files = [];
    for (const { name, href } of downloads) files.push({ name, text: await (await fetch(href)).text() });
    return { ...(await pageState()), files };
  });
}

// Clicks Import and picks these files ([{ name, text }]), answering the
// confirm question with answer. Returns the page state after the import.
async function importFixes(ff, files, answer = true) {
  return ff.run(
    async (files, answer) => {
      confirms.length = 0;
      confirmAnswers.splice(0, Infinity, answer);
      document.getElementById("import").click();
      const input = document.getElementById("importFiles");
      const picked = new DataTransfer();
      for (const { name, text } of files) picked.items.add(new File([text], name, { type: "text/css" }));
      input.files = picked.files;
      // The page's change handler, awaited, so the import is done after this.
      await input.onchange(new Event("change"));
      return pageState();
    },
    files,
    answer,
  );
}

exports.tests = (ff) => {
  beforeEach(() => openOptions(ff));

  test("export saves every fix to one file that reads back", async () => {
    const fixes = { "example.com": "a { color: red !important; }", "example.com/live": "b { color: blue; }" };
    await openOptions(ff, fixes);
    const state = await exportFixes(ff);
    assert.equal(state.status, "Exported all settings, with 0 ignored sites and 2 fixes.");
    assert.equal(state.files.length, 1);
    assert.equal(state.files[0].name, "darkmoder-settings.css");
    assert.deepEqual(ff.plain(ff.settingsJs.siteCssFromText(state.files[0].text)), { fixes, skipped: [] });
  });

  test("import of the repository's site-fixes files adds them all", async () => {
    const state = await importFixes(ff, ff.siteFixFiles);
    const expected = ff.repoFixes();
    const rules = Object.keys(expected);
    assert.equal(state.confirms.length, 1);
    assert.match(state.confirms[0], /^Import settings\?\n\nAdd fixes:\n/);
    const asked = state.confirms[0].split("\n");
    for (const rule of rules) assert.ok(asked.includes(`  ${rule}`), rule);
    assert.equal(state.status, `Imported ${rules.length} fixes.`);
    assert.equal(state.error, false);
    assert.deepEqual(state.stored, expected);
    assert.deepEqual([...state.list].sort(), [...rules].sort());
  });

  test("importing the same files again changes nothing and asks nothing", async () => {
    await importFixes(ff, ff.siteFixFiles);
    const state = await importFixes(ff, ff.siteFixFiles);
    assert.deepEqual(state.confirms, []);
    assert.equal(state.status, `Nothing to import: ${ff.siteFixFiles.length} already the same.`);
    assert.deepEqual(state.stored, ff.repoFixes());
  });

  test("import asks before replacing, and updates the fix open in the editor", async () => {
    await openOptions(ff, { "politico.eu": "old { color: red; }", "example.com": "kept { color: red; }" });
    await ff.run(() => document.querySelector('#fixList button[data-rule="politico.eu"]').click());
    const state = await importFixes(ff, ff.siteFixFiles);
    assert.match(state.confirms[0], /Replace fixes:\n {2}politico\.eu/);
    assert.match(state.confirms[0], /Add fixes:\n {2}google\.com\/maps/);
    const politico = ff.repoFixes()["politico.eu"];
    assert.equal(state.stored["politico.eu"], politico);
    assert.equal(state.stored["example.com"], "kept { color: red; }");
    assert.deepEqual(state.editor, { rule: "politico.eu", css: politico });
  });

  test("cancelling an import saves nothing, and the same file can be imported after", async () => {
    const cancelled = await importFixes(ff, ff.siteFixFiles, false);
    assert.equal(cancelled.confirms.length, 1);
    assert.deepEqual(cancelled.stored, {});
    assert.deepEqual(cancelled.list, []);
    assert.equal(cancelled.status, "");
    const state = await importFixes(ff, ff.siteFixFiles);
    assert.deepEqual(state.stored, ff.repoFixes());
  });

  test("a file with no site header imports nothing", async () => {
    const state = await importFixes(ff, [{ name: "plain.css", text: "a { color: red; }\n" }]);
    assert.deepEqual(state.confirms, []);
    assert.equal(state.status, "Nothing to import: No settings in the file.");
    assert.deepEqual(state.stored, {});
  });

  test("skipped sections and a rule in two files are reported", async () => {
    const a = [
      "/* Site: not a domain! */",
      "a { color: red; }",
      "/* Site: empty.example */",
      "/* Site: example.com */",
      "a { color: red; }",
    ].join("\n");
    const b = "/* Site: example.com */\nb { color: blue; }\n";
    const state = await importFixes(ff, [
      { name: "a.css", text: a },
      { name: "b.css", text: b },
    ]);
    assert.equal(state.confirms.length, 1);
    const skipped = [
      "Skipped:",
      "  not a domain! (a.css): not a domain or domain/path",
      "  empty.example (a.css): no CSS",
      "  example.com (a.css): also in b.css, which is used",
    ].join("\n");
    assert.ok(state.confirms[0].endsWith(skipped), state.confirms[0]);
    assert.ok(state.status.startsWith("Imported 1 fix."), state.status);
    assert.ok(state.status.endsWith(skipped), state.status);
    assert.equal(state.error, true);
    assert.deepEqual(state.stored, { "example.com": "b { color: blue; }" });
  });

  test("export, then import into an empty profile, gives the same fixes", async () => {
    await importFixes(ff, ff.siteFixFiles);
    const { files } = await exportFixes(ff);
    await openOptions(ff);
    const state = await importFixes(ff, files);
    assert.deepEqual(state.stored, ff.repoFixes());
  });

  const SETTINGS = { enabled: false, disabledSites: ["example.net", "example.com/live"], imageBrightness: 0.8 };
  const DEFAULTS = { enabled: true, disabledSites: [], imageBrightness: 0.65 };

  test("export, then import into an empty profile, gives the same settings", async () => {
    const fixes = { "example.com": "a { color: red; }" };
    await openOptions(ff, fixes, SETTINGS);
    const { files, status } = await exportFixes(ff);
    assert.equal(status, "Exported all settings, with 2 ignored sites and 1 fix.");
    await openOptions(ff);
    const state = await importFixes(ff, files);
    assert.equal(
      state.confirms[0],
      [
        "Import settings?",
        "Ignore sites:\n  example.net\n  example.com/live",
        "Change:\n  Picture brightness: 65% to 80%\n  Enabled everywhere: on to off",
        "Add fixes:\n  example.com",
      ].join("\n\n"),
    );
    assert.equal(state.status, "Imported 2 ignored sites, picture brightness, enabled everywhere, 1 fix.");
    assert.equal(state.error, false);
    assert.deepEqual(state.settings, SETTINGS);
    assert.deepEqual(state.stored, fixes);
    assert.equal(state.ignoredBox, "example.net\nexample.com/live");
    const again = await importFixes(ff, files);
    assert.deepEqual(again.confirms, []);
    assert.equal(again.status, "Nothing to import: 5 already the same.");
  });

  test("import keeps the ignored sites there are, unsaved ones in the box too", async () => {
    await openOptions(ff, {}, { disabledSites: ["kept.example", "example.net"] });
    await ff.run(() => (document.getElementById("rules").value += "\nunsaved.example\n"));
    const text = "/* Ignored site: example.net */\n/* Ignored site: new.example */\n";
    const state = await importFixes(ff, [{ name: "a.css", text }]);
    assert.deepEqual(state.settings, { ...DEFAULTS, disabledSites: ["kept.example", "example.net", "new.example"] });
    assert.equal(state.ignoredBox, "kept.example\nexample.net\nunsaved.example\nnew.example");
  });

  test("cancelling an import leaves the settings alone", async () => {
    const text = "/* Picture brightness: 1 */\n/* Ignored site: example.net */\n";
    const state = await importFixes(ff, [{ name: "a.css", text }], false);
    assert.equal(state.confirms.length, 1);
    assert.deepEqual(state.settings, DEFAULTS);
    assert.equal(state.ignoredBox, "");
  });
};
