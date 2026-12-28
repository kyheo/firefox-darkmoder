// The decisions content.js makes about a page, as pure functions of computed
// style values and sizes, so tests/detect.test.js can check them without a
// browser. Loaded before content.js; defines globals like settings.js does.

// Computed colours come back as rgb()/rgba() when the page wrote them in an
// sRGB form (hex, names, hsl), but colours written as lab(), lch(), oklab(),
// oklch() or color() keep that form. Reading those numbers as r, g, b would
// make near-white oklch(0.98 0 0) look black. Everything is turned into
// gamma-encoded sRGB (0-1) first; the conversions are CSS Color 4's.

const toGamma = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const times = (m, v) => m.map((row) => row[0] * v[0] + row[1] * v[1] + row[2] * v[2]);

const D50_TO_D65 = [
  [0.955473421488075, -0.02309845494876471, 0.06325924320057072],
  [-0.0283697093338637, 1.0099953980813041, 0.021041441191917323],
  [0.012314014864481998, -0.020507649298898964, 1.330365926242124],
];
const XYZ_TO_LINEAR_SRGB = [
  [3.2409699419045226, -1.537383177570094, -0.4986107602930034],
  [-0.9692436362808796, 1.8759675015077202, 0.04155505740717559],
  [0.05563007969699366, -0.20397695888897652, 1.0569715142428786],
];
const LINEAR_P3_TO_XYZ = [
  [0.4865709486482162, 0.26566769316909306, 0.1982172852343625],
  [0.2289745640697488, 0.6917385218365064, 0.079286914093745],
  [0, 0.04511338185890264, 1.043944368900976],
];

const xyzToSrgb = (xyz) => times(XYZ_TO_LINEAR_SRGB, xyz).map(toGamma);

function labToSrgb(L, a, b) {
  const e = 216 / 24389;
  const k = 24389 / 27;
  const fy = (L + 16) / 116;
  const fx = fy + a / 500;
  const fz = fy - b / 200;
  const xr = fx ** 3 > e ? fx ** 3 : (116 * fx - 16) / k;
  const yr = L > k * e ? fy ** 3 : L / k;
  const zr = fz ** 3 > e ? fz ** 3 : (116 * fz - 16) / k;
  return xyzToSrgb(times(D50_TO_D65, [xr * 0.96422, yr, zr * 0.82521]));
}

function oklabToSrgb(L, a, b) {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ].map(toGamma);
}

// Polar (lch, oklch) to rectangular (lab, oklab).
const fromPolar = (L, C, H) => [L, C * Math.cos((H * Math.PI) / 180), C * Math.sin((H * Math.PI) / 180)];

// color(<space> ...) with values in 0-1. Spaces used for wide-gamut colours
// (a98-rgb, prophoto-rgb, rec2020) are read as sRGB: close enough to tell
// light from dark.
function colorFunctionToSrgb(space, v) {
  switch (space) {
    case "srgb-linear":
      return v.map(toGamma);
    case "display-p3":
      return xyzToSrgb(times(LINEAR_P3_TO_XYZ, v.map(toLinear)));
    case "xyz":
    case "xyz-d65":
      return xyzToSrgb(v);
    case "xyz-d50":
      return xyzToSrgb(times(D50_TO_D65, v));
    default:
      return v;
  }
}

// A computed colour as { rgb: [r, g, b] in gamma-encoded sRGB 0-1, alpha },
// or null when it can't be read ("transparent" included).
function parseColor(color) {
  const m = color.trim().toLowerCase().match(/^([a-z-]+)\((.*)\)$/);
  if (!m) return null;
  const tokens = m[2].split(/[\s,/]+/).filter(Boolean);
  const space = m[1] === "color" ? tokens.shift() : null;
  // A number, or a percentage of `full`; "none" is 0.
  const value = (t, full) => (t === "none" ? 0 : t.endsWith("%") ? (parseFloat(t) / 100) * full : parseFloat(t));
  if (tokens.length < 3) return null;
  const [c1, c2, c3] = tokens;
  const alpha = tokens[3] === undefined ? 1 : value(tokens[3], 1);
  let rgb;
  switch (m[1]) {
    case "rgb":
    case "rgba":
      rgb = [c1, c2, c3].map((t) => value(t, 255) / 255);
      break;
    case "lab":
      rgb = labToSrgb(value(c1, 100), value(c2, 125), value(c3, 125));
      break;
    case "lch":
      rgb = labToSrgb(...fromPolar(value(c1, 100), value(c2, 150), value(c3, 1)));
      break;
    case "oklab":
      rgb = oklabToSrgb(value(c1, 1), value(c2, 0.4), value(c3, 0.4));
      break;
    case "oklch":
      rgb = oklabToSrgb(...fromPolar(value(c1, 1), value(c2, 0.4), value(c3, 1)));
      break;
    case "color":
      rgb = colorFunctionToSrgb(space, [c1, c2, c3].map((t) => value(t, 1)));
      break;
    default:
      return null;
  }
  if ([...rgb, alpha].some(Number.isNaN)) return null;
  return { rgb: rgb.map((c) => Math.min(1, Math.max(0, c))), alpha };
}

// Luminance (0-1) of a computed colour, or null when it is (mostly) transparent.
// Weighted on gamma-encoded values, not linear light: the thresholds below
// (0.4, 0.6) were tuned on that.
function luminanceOf(color) {
  const parsed = parseColor(color);
  if (!parsed || parsed.alpha < 0.5) return null;
  const [r, g, b] = parsed.rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// Whether a background colour is dark, or null when it is (mostly) transparent.
function isDarkBackgroundColor(color) {
  const luminance = luminanceOf(color);
  return luminance === null ? null : luminance < 0.4;
}

// Whether an element's background is dark, or null when nothing solid is
// painted: its background colour, or else the colours of a background made
// only of gradients (a dark hero block written as linear-gradient(#000, #333)
// on a transparent colour). Every stop must be solid and their average dark;
// a gradient that fades to transparent is an overlay, not a block. Gradients
// with a url() picture are left to isBackgroundPicture.
function isDarkBackground(backgroundColor, backgroundImage) {
  const dark = isDarkBackgroundColor(backgroundColor);
  if (dark !== null || !backgroundImage.includes("gradient(") || backgroundImage.includes("url(")) return dark;
  const stops = backgroundImage.match(/\b(?:rgba?|lab|lch|oklab|oklch|color)\([^()]*\)/g) ?? [];
  const luminances = stops.map(luminanceOf);
  if (!luminances.length || luminances.includes(null)) return null;
  return luminances.reduce((a, b) => a + b) / luminances.length < 0.4;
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

// Whether a page with a light <body> is dark all the same, because dark
// blocks cover it (a header, <main> and a footer, each painted dark, over a
// white body, as GitHub's blog does). blocks are the outermost elements with
// a solid background, { dark, area } each; pageArea is the whole document's.
// More than half of it dark is a dark page. Half, not most of what's painted:
// a light page usually leaves its content on the body's own background, so
// one dark hero block would otherwise outweigh the rest.
function blocksLookDark(blocks, pageArea) {
  if (!(pageArea > 0)) return false;
  const darkArea = blocks.reduce((sum, { dark, area }) => (dark ? sum + area : sum), 0);
  return darkArea > pageArea / 2;
}

// Whether a dark element is big enough to keep as it is (a black header or
// footer). Small dark things (buttons, badges) are left to the inversion.
function isBigBlock(width, height, viewportWidth) {
  return width >= Math.min(300, viewportWidth / 2) && height >= 24;
}

// Whether a block may be kept, given the computed position of each element
// inside it (any iterable; read lazily, stopping at the first fixed one).
// Keeping a block puts a filter on it, and a filter makes an element the
// containing block for fixed descendants: a menu or dialog pinned to the
// window inside a dark header would be pinned to the header instead, moved
// or cut off. Such blocks are left to the inversion. (Sticky ones are fine:
// they stick to their scrolling ancestor either way.)
function canKeepBlock(descendantPositions) {
  for (const position of descendantPositions) {
    if (position === "fixed") return false;
  }
  return true;
}

// Whether an element is a veil: a see-through dark layer pinned over the whole
// window, behind a dialog. Inverted, it would be a white glare over the page.
function isVeil(position, backgroundColor, width, height, viewportWidth, viewportHeight) {
  if (position !== "fixed" || width < viewportWidth * 0.9 || height < viewportHeight * 0.9) return false;
  const parsed = parseColor(backgroundColor);
  if (!parsed || parsed.alpha === 0 || parsed.alpha === 1) return false;
  const [r, g, b] = parsed.rgb;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b < 0.4;
}

// Whether an element shows a picture as its background: a url(), not just
// gradients (those are colours, and invert with the page). Elements much
// taller than the window are page wrappers with a texture behind all the
// content; inverting those back would undo the dark mode for the whole page.
function isBackgroundPicture(backgroundImage, height, viewportHeight) {
  return backgroundImage.includes("url(") && height <= viewportHeight * 1.5;
}

// Whether to invert this page. A site turned off by the user stays off; a page
// that is dark already is left alone.
function shouldInvert({ systemDark, enabled, siteDisabled, pageIsDark }) {
  return systemDark && enabled && !siteDisabled && !pageIsDark;
}
