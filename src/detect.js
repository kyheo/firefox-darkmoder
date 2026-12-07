// The decisions content.js makes about a page, as pure functions of computed
// style values and sizes, so tests/detect.test.js can check them without a
// browser. Loaded before content.js; defines globals like settings.js does.

// Luminance (0-1) of a computed colour, or null when it is (mostly) transparent.
function luminanceOf(color) {
  const m = color.match(/[\d.]+/g);
  if (!m) return null;
  const [r, g, b, a = 1] = m.map(Number);
  if (a < 0.5) return null;
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

// Whether a background colour is dark, or null when it is (mostly) transparent.
function isDarkBackgroundColor(color) {
  const luminance = luminanceOf(color);
  return luminance === null ? null : luminance < 0.4;
}

// Whether the page is dark already, given the computed backgroundColor and
// color of <body> and <html>, innermost first ({ backgroundColor, color }
// each; a missing <body> is left out).
// Colours, not declarations: a site with a dark mode of its own (one that
// follows the system, say) shows up here once it has switched. Declarations
// aren't enough: Home Assistant has a prefers-color-scheme: dark rule but
// stays light when its own theme setting says so.
function pageLooksDark(layers) {
  // First the page's own background.
  for (const { backgroundColor } of layers) {
    const dark = isDarkBackgroundColor(backgroundColor);
    if (dark !== null) return dark; // transparent: look at the next element up
  }
  // No solid background (a wallpaper behind see-through panels, as in frosted
  // glass themes): light text means a dark design.
  for (const { color } of layers) {
    const luminance = luminanceOf(color);
    if (luminance !== null) return luminance > 0.6;
  }
  return false; // nothing painted: the browser default is white
}

// Whether a dark element is big enough to keep as it is (a black header or
// footer). Small dark things (buttons, badges) are left to the inversion.
function isBigBlock(width, height, viewportWidth) {
  return width >= Math.min(300, viewportWidth / 2) && height >= 24;
}

// Whether an element shows a picture as its background: a url(), not just
// gradients (those are colours, and invert with the page). Elements much
// taller than the window are page wrappers with a texture behind all the
// content; inverting those back would undo the dark mode for the whole page.
function isBackgroundPicture(backgroundImage, height, viewportHeight) {
  return backgroundImage.includes("url(") && height <= viewportHeight * 1.5;
}

// Whether to invert this page. A site turned off by the user stays off; a page
// that is dark already is left alone unless the user forced it on.
function shouldInvert({ systemDark, enabled, siteDisabled, pageIsDark, forced }) {
  return systemDark && enabled && !siteDisabled && (!pageIsDark || forced);
}
