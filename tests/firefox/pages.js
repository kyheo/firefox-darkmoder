// What Darkmoder does to pages: inverting light ones, leaving dark ones (by
// their body or by the blocks covering it), ignored sites and light system
// mode alone, keeping dark blocks, inverting pictures back, and applying site
// fixes.
const { test, beforeEach } = require("node:test");
const assert = require("node:assert/strict");

const inverted = () => document.documentElement.classList.contains("darkmoder-on");
const notInverted = () => !document.documentElement.classList.contains("darkmoder-on");

exports.tests = (ff) => {
  // A page that ends up not inverted may still have the class from
  // document_start for a moment: wait for the content script's decision.
  const settled = () => ff.waitFor(() => document.readyState === "complete", [], { what: "page load" });
  const assertStaysLight = async (what) => {
    await settled();
    await ff.waitFor(notInverted, [], { what: `${what} not inverted` });
    // And it stays so after the content script's later passes.
    await new Promise((r) => setTimeout(r, 500));
    assert.equal(await ff.run(inverted), false, what);
  };

  beforeEach(() => ff.resetStorage());

  test("a light page is inverted, its dark header and gradient lead kept and its picture inverted back", async () => {
    await ff.open(ff.url("example.com", "light.html"));
    await ff.waitFor(inverted, [], { what: "inverted" });
    const marks = await ff.waitFor(
      () => {
        const header = document.getElementById("header").hasAttribute("data-darkmoder-keep");
        const lead = document.getElementById("lead").hasAttribute("data-darkmoder-keep");
        const banner = document.getElementById("banner").hasAttribute("data-darkmoder-bg");
        return header && lead && banner && { header, lead, banner };
      },
      [],
      { what: "marks on #header, #lead and #banner" },
    );
    assert.deepEqual(marks, { header: true, lead: true, banner: true });
    const look = await ff.run(() => ({
      root: getComputedStyle(document.documentElement).filter,
      brightness: document.documentElement.style.getPropertyValue("--darkmoder-image-brightness"),
      text: document.getElementById("text").hasAttribute("data-darkmoder-keep"),
    }));
    assert.match(look.root, /invert\(1\)/);
    assert.equal(look.brightness, "0.65");
    assert.equal(look.text, false);
  });

  test("pictures in shadow roots are inverted back, and only while the page is inverted", async () => {
    const filters = () => Object.fromEntries(Object.entries(photos).map(([id, img]) => [id, getComputedStyle(img).filter]));
    const back = "brightness(0.65) invert(1) hue-rotate(180deg)";
    await ff.open(ff.url("example.com", "live-blog.html"));
    await ff.waitFor(() => getComputedStyle(photos.open).filter !== "none", [], { what: "shadow picture inverted back" });
    await ff.waitFor(() => document.getElementById("header").hasAttribute("data-darkmoder-keep"), [], { what: "kept header" });
    assert.deepEqual(await ff.run(filters), {
      kept: "brightness(0.65)",
      open: back,
      closed: back,
      "in-dialog": back,
    });
    try {
      await ff.setSystemDark(false);
      await ff.waitFor(() => getComputedStyle(photos.open).filter === "none", [], { what: "shadow picture left alone" });
    } finally {
      await ff.setSystemDark(true);
    }
  });

  test("a see-through black veil behind a dialog stays dark", async () => {
    await ff.open(ff.url("example.com", "live-blog.html"));
    const veil = () => {
      const el = document.getElementById("veil");
      return el.hasAttribute("data-darkmoder-veil") && getComputedStyle(el).backgroundColor;
    };
    const white = "rgba(255, 255, 255, 0.6)"; // shows as black
    assert.equal(await ff.waitFor(veil, [], { what: "veil marked" }), white);
    // Still so after another full pass, which reads our colour, not the page's.
    await ff.run(() => document.head.append(document.createElement("style")));
    await new Promise((r) => setTimeout(r, 2500));
    assert.equal(await ff.run(veil), white);
    assert.equal(await ff.run(() => document.getElementById("veil").hasAttribute("data-darkmoder-keep")), false);
  });

  test("a dark page is left alone", async () => {
    await ff.open(ff.url("example.com", "dark.html"));
    await assertStaysLight("dark page");
  });

  test("a page dark by the blocks over its white body is left alone", async () => {
    await ff.open(ff.url("example.com", "dark-blocks.html"));
    await assertStaysLight("dark blocks page");
  });

  test("an ignored site is left alone, other sites aren't", async () => {
    await ff.resetStorage({ settings: { disabledSites: ["example.net"] } });
    await ff.open(ff.url("example.net", "light.html"));
    await assertStaysLight("example.net");
    await ff.open(ff.url("example.com", "light.html"));
    await ff.waitFor(inverted, [], { what: "example.com inverted" });
  });

  test("turned off everywhere, nothing is inverted", async () => {
    await ff.resetStorage({ settings: { enabled: false } });
    await ff.open(ff.url("example.com", "light.html"));
    await assertStaysLight("light page");
  });

  test("in light system mode nothing is inverted, and an open page follows the switch", async () => {
    try {
      await ff.setSystemDark(false);
      await ff.open(ff.url("example.com", "light.html"));
      await assertStaysLight("light page");
      await ff.setSystemDark(true);
      await ff.waitFor(inverted, [], { what: "inverted after switching to dark" });
      await ff.setSystemDark(false);
      await ff.waitFor(notInverted, [], { what: "back after switching to light" });
    } finally {
      await ff.setSystemDark(true);
    }
  });

  test("the politico.eu fix hides the cookie banner and lets the page scroll", async () => {
    await ff.resetStorage({ siteCss: ff.repoFixes() });
    await ff.open(ff.url("www.politico.eu", "politico.html"));
    await ff.waitFor(inverted, [], { what: "inverted" });
    const look = await ff.waitFor(
      () => {
        const banner = getComputedStyle(document.getElementById("sp_message_container_1234")).display;
        const body = getComputedStyle(document.body);
        return banner === "none" && { banner, overflow: body.overflow, position: body.position };
      },
      [],
      { what: "banner hidden" },
    );
    assert.deepEqual(look, { banner: "none", overflow: "auto", position: "static" });
  });

  test("the google.com/maps fix dims the map, and doesn't apply on google.com/search", async () => {
    await ff.resetStorage({ siteCss: ff.repoFixes() });
    const canvasFilter = () => getComputedStyle(document.getElementById("map")).filter;

    await ff.open(ff.url("www.google.com", "maps"));
    await ff.waitFor(inverted, [], { what: "maps inverted" });
    const maps = await ff.waitFor(
      () => {
        const filter = getComputedStyle(document.getElementById("map")).filter;
        return filter.includes("brightness") && filter;
      },
      [],
      { what: "map dimmed" },
    );
    assert.match(maps, /brightness\(0\.65\) invert\(1\)/);

    await ff.open(ff.url("www.google.com", "search"));
    await ff.waitFor(inverted, [], { what: "search inverted" });
    await new Promise((r) => setTimeout(r, 500));
    const search = await ff.run(canvasFilter);
    assert.match(search, /invert\(1\)/);
    assert.doesNotMatch(search, /brightness/);
  });
};
