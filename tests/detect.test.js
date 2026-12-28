// Tests for the page decisions in src/detect.js. Run with: node --test
// detect.js is a plain script that defines globals (as the extension loads it),
// so it runs in a vm sandbox here. Colours are written the way getComputedStyle
// returns them.
const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const sandbox = {};
vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../src/detect.js"), "utf8"), sandbox);
const { luminanceOf, isDarkBackgroundColor, isDarkBackground, pageLooksDark, blocksLookDark, isBigBlock, canKeepBlock, isVeil, isBackgroundPicture, shouldInvert } = sandbox;

const WHITE = "rgb(255, 255, 255)";
const BLACK = "rgb(0, 0, 0)";
const CLEAR = "rgba(0, 0, 0, 0)";

// Floating point: 0.2126 + 0.7152 + 0.0722 isn't exactly 1.
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} ≉ ${expected}`);

test("luminanceOf weighs the channels the way eyes do", () => {
  near(luminanceOf(WHITE), 1);
  assert.equal(luminanceOf(BLACK), 0);
  near(luminanceOf("rgb(0, 255, 0)"), 0.7152);
  near(luminanceOf("rgb(0, 0, 255)"), 0.0722);
});

test("luminanceOf treats mostly transparent colours as no colour", () => {
  assert.equal(luminanceOf(CLEAR), null);
  assert.equal(luminanceOf("rgba(255, 255, 255, 0.49)"), null);
  near(luminanceOf("rgba(255, 255, 255, 0.5)"), 1);
  assert.equal(luminanceOf("transparent"), null);
});

test("luminanceOf reads every form getComputedStyle can return", () => {
  // rgb() in both the legacy and the modern syntax, with alpha.
  near(luminanceOf("rgba(255, 255, 255, 0.8)"), 1);
  near(luminanceOf("rgb(255 255 255 / 0.8)"), 1);
  near(luminanceOf("rgb(255 255 255 / 80%)"), 1);
  // CSS Color 4 colours keep their own form. Each is checked against the
  // sRGB colour it stands for: white, black, mid grey and pure red.
  const red = 0.2126;
  const grey = 119 / 255; // lab(50 0 0) is rgb(119, 119, 119)
  const cases = [
    ["color(srgb 1 1 1)", 1],
    ["color(srgb 0 0 0)", 0],
    ["color(srgb 1 0 0)", red],
    ["color(srgb-linear 1 0 0)", red],
    ["color(display-p3 1 1 1)", 1],
    ["color(display-p3 0.9176 0.2003 0.1386)", red],
    ["color(xyz-d65 0.95046 1 1.08906)", 1],
    ["color(xyz-d50 0.96422 1 0.82521)", 1],
    ["lab(100 0 0)", 1],
    ["lab(0 0 0)", 0],
    ["lab(50 0 0)", grey],
    ["lab(54.2905 80.8049 69.891)", red],
    ["lch(100 0 none)", 1],
    ["lch(54.2905 106.837 40.8526)", red],
    ["oklab(1 0 0)", 1],
    ["oklab(0.627955 0.224863 0.125846)", red],
    ["oklch(1 0 0)", 1],
    ["oklch(0 0 0)", 0],
    ["oklch(0.627955 0.257683 29.2339)", red],
  ];
  for (const [color, expected] of cases) {
    const actual = luminanceOf(color);
    assert.ok(Math.abs(actual - expected) < 0.005, `${color}: ${actual}, expected ${expected}`);
  }
});

test("near-white CSS Color 4 colours are light, not dark", () => {
  // These were read as r, g, b numbers once, which made them black.
  for (const color of ["oklch(0.98 0 0)", "color(srgb 0.98 0.98 0.98)", "lab(98 0 0)", "lch(98 2 90)"]) {
    assert.equal(isDarkBackgroundColor(color), false, color);
  }
  for (const color of ["oklch(0.2 0.02 260)", "color(srgb 0.1 0.1 0.12)", "lab(15 0 -5)"]) {
    assert.equal(isDarkBackgroundColor(color), true, color);
  }
});

test("luminanceOf sees transparency in every form", () => {
  for (const color of ["oklch(1 0 0 / 0.3)", "color(srgb 1 1 1 / 0)", "lab(100 0 0 / 20%)", "rgb(255 255 255 / 0)"]) {
    assert.equal(luminanceOf(color), null, color);
  }
});

test("luminanceOf gives null for what it can't read", () => {
  for (const color of ["", "currentcolor", "rgb(1 2)", "rgb(a b c)", "mystery(1 2 3)"]) {
    assert.equal(luminanceOf(color), null, color);
  }
});

test("isDarkBackgroundColor splits at 0.4", () => {
  assert.equal(isDarkBackgroundColor(BLACK), true);
  assert.equal(isDarkBackgroundColor("rgb(33, 33, 33)"), true); // typical dark theme
  assert.equal(isDarkBackgroundColor("rgb(101, 101, 101)"), true); // 0.396
  assert.equal(isDarkBackgroundColor("rgb(103, 103, 103)"), false); // 0.404
  assert.equal(isDarkBackgroundColor(WHITE), false);
  assert.equal(isDarkBackgroundColor(CLEAR), null);
});

test("isDarkBackground goes by the colour, else by a background of solid gradients", () => {
  const none = "none";
  assert.equal(isDarkBackground(BLACK, none), true);
  assert.equal(isDarkBackground(WHITE, "linear-gradient(rgb(0, 0, 0), rgb(0, 0, 0))"), false); // the colour wins
  assert.equal(isDarkBackground(CLEAR, none), null);
  // AP News's story lead: black fading to dark grey, on a transparent colour.
  assert.equal(isDarkBackground(CLEAR, "linear-gradient(rgb(0, 0, 0), rgb(0, 0, 0), rgb(49, 49, 50))"), true);
  assert.equal(isDarkBackground(CLEAR, "linear-gradient(rgb(255, 255, 255), rgb(240, 240, 240))"), false);
  assert.equal(isDarkBackground(CLEAR, "radial-gradient(oklch(0.2 0 0), lab(10 0 0))"), true);
  // Stops average out: mostly white with a black edge is light.
  assert.equal(isDarkBackground(CLEAR, "linear-gradient(rgb(255, 255, 255), rgb(255, 255, 255), rgb(0, 0, 0))"), false);
  // A fade to transparent is an overlay, not a block.
  assert.equal(isDarkBackground(CLEAR, "linear-gradient(rgba(0, 0, 0, 0), rgb(0, 0, 0))"), null);
  // A picture with a gradient over it is a background picture, not a block.
  assert.equal(isDarkBackground(CLEAR, 'linear-gradient(rgb(0, 0, 0), rgb(0, 0, 0)), url("a.jpg")'), null);
});

test("pageLooksDark goes by the innermost solid background", () => {
  assert.equal(pageLooksDark([{ backgroundColor: BLACK, color: BLACK }, { backgroundColor: WHITE, color: BLACK }]), true);
  assert.equal(pageLooksDark([{ backgroundColor: WHITE, color: WHITE }, { backgroundColor: BLACK, color: WHITE }]), false);
  // A transparent <body> shows <html>'s background.
  assert.equal(pageLooksDark([{ backgroundColor: CLEAR, color: BLACK }, { backgroundColor: BLACK, color: BLACK }]), true);
  // No <body> yet.
  assert.equal(pageLooksDark([{ backgroundColor: BLACK, color: WHITE }]), true);
});

test("pageLooksDark falls back to the text colour when nothing has a background", () => {
  // Frosted glass over a wallpaper: light text, see-through panels.
  assert.equal(pageLooksDark([{ backgroundColor: CLEAR, color: "rgb(225, 225, 225)" }, { backgroundColor: CLEAR, color: BLACK }]), true);
  assert.equal(pageLooksDark([{ backgroundColor: CLEAR, color: "rgb(33, 33, 33)" }, { backgroundColor: CLEAR, color: WHITE }]), false);
  // Mid-grey text isn't light enough to call the page dark.
  assert.equal(pageLooksDark([{ backgroundColor: CLEAR, color: "rgb(128, 128, 128)" }]), false);
});

test("pageLooksDark calls an unpainted page light, as the browser shows it", () => {
  assert.equal(pageLooksDark([{ backgroundColor: CLEAR, color: CLEAR }, { backgroundColor: CLEAR, color: CLEAR }]), false);
  assert.equal(pageLooksDark([]), false);
});

test("blocksLookDark wants dark blocks over more than half of the page", () => {
  const block = (dark, area) => ({ dark, area });
  // GitHub's blog: dark header, main, section and footer cover a white body.
  assert.equal(blocksLookDark([block(true, 81), block(true, 5277), block(true, 397), block(true, 426)], 6182), true);
  // A light page with a dark hero and header: content on the body's own white.
  assert.equal(blocksLookDark([block(true, 270), block(true, 76), block(true, 400)], 4412), false);
  // Light blocks don't make dark ones count for more.
  assert.equal(blocksLookDark([block(true, 400), block(false, 600)], 1000), false);
  assert.equal(blocksLookDark([block(true, 500)], 1000), false); // exactly half isn't more
  assert.equal(blocksLookDark([], 1000), false);
  assert.equal(blocksLookDark([block(true, 10)], 0), false); // nothing laid out yet
});

test("isBigBlock wants 300px of width (half a narrow window) and 24px of height", () => {
  assert.equal(isBigBlock(300, 24, 1200), true);
  assert.equal(isBigBlock(299, 24, 1200), false);
  assert.equal(isBigBlock(300, 23, 1200), false);
  // On a 400px-wide window, 200px is enough.
  assert.equal(isBigBlock(200, 50, 400), true);
  assert.equal(isBigBlock(199, 50, 400), false);
});

test("canKeepBlock refuses blocks with something fixed inside", () => {
  assert.equal(canKeepBlock([]), true);
  assert.equal(canKeepBlock(["static", "relative", "absolute", "sticky"]), true);
  assert.equal(canKeepBlock(["static", "fixed", "static"]), false);
});

test("canKeepBlock stops reading at the first fixed element", () => {
  const read = [];
  function* positions() {
    for (const p of ["static", "fixed", "static", "static"]) {
      read.push(p);
      yield p;
    }
  }
  assert.equal(canKeepBlock(positions()), false);
  assert.equal(read.length, 2);
});

test("isBackgroundPicture takes url() images, not gradients", () => {
  assert.equal(isBackgroundPicture('url("https://example.com/a.jpg")', 200, 800), true);
  assert.equal(isBackgroundPicture('linear-gradient(rgb(0, 0, 0), rgba(0, 0, 0, 0)), url("a.jpg")', 200, 800), true);
  assert.equal(isBackgroundPicture("linear-gradient(rgb(255, 0, 0), rgb(0, 0, 255))", 200, 800), false);
  assert.equal(isBackgroundPicture("none", 200, 800), false);
});

test("isVeil: a see-through dark layer over the whole window", () => {
  const veil = (position, color, width = 1000, height = 800) => isVeil(position, color, width, height, 1000, 800);
  assert.equal(veil("fixed", "rgba(0, 0, 0, 0.8)"), true);
  assert.equal(veil("fixed", "rgba(0, 0, 0, 0.3)"), true);
  assert.equal(veil("fixed", "rgba(0, 0, 0, 0.8)", 985), true); // beside a scrollbar
  assert.equal(veil("absolute", "rgba(0, 0, 0, 0.8)"), false);
  assert.equal(veil("fixed", "rgba(0, 0, 0, 0.8)", 1000, 80), false); // a bar
  assert.equal(veil("fixed", "rgba(255, 255, 255, 0.8)"), false);
  assert.equal(veil("fixed", BLACK), false); // solid: a dark block
  assert.equal(veil("fixed", CLEAR), false);
});

test("isBackgroundPicture skips page-sized textures", () => {
  assert.equal(isBackgroundPicture('url("a.jpg")', 800, 800), true); // a full-window hero
  assert.equal(isBackgroundPicture('url("a.jpg")', 1200, 800), true);
  assert.equal(isBackgroundPicture('url("tile.png")', 1201, 800), false);
});

test("shouldInvert", () => {
  const base = { systemDark: true, enabled: true, siteDisabled: false, pageIsDark: false };
  assert.equal(shouldInvert(base), true);
  assert.equal(shouldInvert({ ...base, systemDark: false }), false);
  assert.equal(shouldInvert({ ...base, enabled: false }), false);
  assert.equal(shouldInvert({ ...base, siteDisabled: true }), false);
  // Dark pages are left alone.
  assert.equal(shouldInvert({ ...base, pageIsDark: true }), false);
});
