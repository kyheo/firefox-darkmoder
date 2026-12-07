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
const { luminanceOf, isDarkBackgroundColor, pageLooksDark, isBigBlock, isBackgroundPicture, shouldInvert } = sandbox;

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

test("isDarkBackgroundColor splits at 0.4", () => {
  assert.equal(isDarkBackgroundColor(BLACK), true);
  assert.equal(isDarkBackgroundColor("rgb(33, 33, 33)"), true); // typical dark theme
  assert.equal(isDarkBackgroundColor("rgb(101, 101, 101)"), true); // 0.396
  assert.equal(isDarkBackgroundColor("rgb(103, 103, 103)"), false); // 0.404
  assert.equal(isDarkBackgroundColor(WHITE), false);
  assert.equal(isDarkBackgroundColor(CLEAR), null);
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

test("isBigBlock wants 300px of width (half a narrow window) and 24px of height", () => {
  assert.equal(isBigBlock(300, 24, 1200), true);
  assert.equal(isBigBlock(299, 24, 1200), false);
  assert.equal(isBigBlock(300, 23, 1200), false);
  // On a 400px-wide window, 200px is enough.
  assert.equal(isBigBlock(200, 50, 400), true);
  assert.equal(isBigBlock(199, 50, 400), false);
});

test("isBackgroundPicture takes url() images, not gradients", () => {
  assert.equal(isBackgroundPicture('url("https://example.com/a.jpg")', 200, 800), true);
  assert.equal(isBackgroundPicture('linear-gradient(rgb(0, 0, 0), rgba(0, 0, 0, 0)), url("a.jpg")', 200, 800), true);
  assert.equal(isBackgroundPicture("linear-gradient(rgb(255, 0, 0), rgb(0, 0, 255))", 200, 800), false);
  assert.equal(isBackgroundPicture("none", 200, 800), false);
});

test("isBackgroundPicture skips page-sized textures", () => {
  assert.equal(isBackgroundPicture('url("a.jpg")', 800, 800), true); // a full-window hero
  assert.equal(isBackgroundPicture('url("a.jpg")', 1200, 800), true);
  assert.equal(isBackgroundPicture('url("tile.png")', 1201, 800), false);
});

test("shouldInvert", () => {
  const base = { systemDark: true, enabled: true, siteDisabled: false, pageIsDark: false, forced: false };
  assert.equal(shouldInvert(base), true);
  assert.equal(shouldInvert({ ...base, systemDark: false }), false);
  assert.equal(shouldInvert({ ...base, enabled: false }), false);
  assert.equal(shouldInvert({ ...base, siteDisabled: true }), false);
  // Dark pages are left alone unless forced; forcing doesn't beat the rest.
  assert.equal(shouldInvert({ ...base, pageIsDark: true }), false);
  assert.equal(shouldInvert({ ...base, pageIsDark: true, forced: true }), true);
  assert.equal(shouldInvert({ ...base, pageIsDark: true, forced: true, siteDisabled: true }), false);
  assert.equal(shouldInvert({ ...base, pageIsDark: true, forced: true, systemDark: false }), false);
});
