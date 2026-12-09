// Makes the pictures for the AMO listing, in a real Firefox with Darkmoder
// installed (the same headless setup as tests/firefox/run.js):
//   amo/icon-128.png            the listing icon, src/icons/icon.svg at 128 px
//   amo/screenshots/*.png       1280x800 listing screenshots
// Run with: node amo/make-assets.js
//
// The screenshots show amo/pages/news.html, a made-up light news page with a
// dark header and a photo, with the system light and then dark, and the
// settings page with a site fix open.
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { findFirefox, launch, evaluate, waitFor } = require("../tests/firefox/firefox");

const ROOT = path.join(__dirname, "..");
const PAGES = path.join(__dirname, "pages");
const OUT = path.join(__dirname, "screenshots");
const ADDON_ID = "darkmoder@marrese.local";
const UUID = "6d61726b-6d6f-4465-b200-000000000001";
const SIZE = { width: 1280, height: 800 };
const FIX = `/* Show the logo and the weather map as the site draws them. */
.site-logo,
.weather-map {
  filter: none !important;
}

/* A softer background for the comments. */
.comments {
  background: #f4f4f4 !important;
}
`;

// Serves amo/pages/ on a free local port.
function serve() {
  const types = { ".html": "text/html; charset=utf-8", ".svg": "image/svg+xml" };
  const server = http.createServer((req, res) => {
    const name = path.basename(new URL(req.url, "http://localhost").pathname);
    const file = path.join(PAGES, name);
    if (!types[path.extname(name)] || !fs.existsSync(file)) {
      res.writeHead(404).end();
      return;
    }
    res.writeHead(200, { "content-type": types[path.extname(name)] }).end(fs.readFileSync(file));
  });
  return new Promise((resolve) => server.listen(0, "127.0.0.1", () => resolve(server)));
}

async function main() {
  const binary = findFirefox();
  if (!binary) throw new Error("Firefox not found (set FIREFOX to its path)");
  const server = await serve();
  const news = `http://127.0.0.1:${server.address().port}/news.html`;
  const firefox = await launch(binary, {
    prefs: {
      "ui.systemUsesDarkTheme": 0,
      "extensions.webextensions.uuids": JSON.stringify({ [ADDON_ID]: UUID }),
    },
  });
  const { bidi, tab, chrome } = firefox;
  const run = (fn, ...args) => evaluate(bidi, tab, fn, ...args);
  const open = (url) => bidi.send("browsingContext.navigate", { context: tab, url, wait: "complete" });
  const setSystemDark = (dark) =>
    evaluate(bidi, chrome, (v) => Services.prefs.setIntPref("ui.systemUsesDarkTheme", v), dark ? 1 : 0);
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const capture = async (name) => {
    const { data } = await bidi.send("browsingContext.captureScreenshot", { context: tab });
    fs.writeFileSync(path.join(OUT, name), Buffer.from(data, "base64"));
    console.log(`amo/screenshots/${name}`);
  };

  try {
    await bidi.send("webExtension.install", { extensionData: { type: "path", path: path.join(ROOT, "src") } });
    fs.mkdirSync(OUT, { recursive: true });
    // On a web page: Firefox refuses it on the first tab's privileged blank page. It stays for later pages.
    await open(news);
    await bidi.send("browsingContext.setViewport", { context: tab, viewport: SIZE });

    // The icon: the SVG drawn on a 128 px canvas, so the PNG keeps its transparency.
    // With a size of its own: Firefox draws an SVG without one at 300x150.
    const svg = fs
      .readFileSync(path.join(ROOT, "src/icons/icon.svg"), "utf8")
      .replace("<svg ", '<svg width="128" height="128" ');
    const png = await run(async (svg) => {
      const img = new Image();
      img.src = `data:image/svg+xml;base64,${btoa(svg)}`;
      await img.decode();
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 128;
      canvas.getContext("2d").drawImage(img, 0, 0, 128, 128);
      return canvas.toDataURL("image/png");
    }, svg);
    fs.writeFileSync(path.join(__dirname, "icon-128.png"), Buffer.from(png.split(",")[1], "base64"));
    console.log("amo/icon-128.png");

    // The page as the site draws it (system light), then darkened (system dark).
    await open(news);
    await pause(500);
    await capture("1-light-system.png");
    await setSystemDark(true);
    await waitFor(bidi, tab, () => document.documentElement.classList.contains("darkmoder-on") &&
      document.querySelector("header").hasAttribute("data-darkmoder-keep"), [], { what: "news page darkened" });
    await pause(500);
    await capture("2-dark-system.png");

    // A site fix in the settings page, opened as the popup's "Fix this site…" opens it.
    const options = `moz-extension://${UUID}/options/options.html`;
    await open(options);
    await run(async (css) => {
      await browser.storage.sync.clear();
      await saveSiteCss("news.example.com", css);
    }, FIX);
    await open(news); // so the next one loads the page again rather than only changing its #
    await open(`${options}#fix=${encodeURIComponent("https://news.example.com/2026/ridge-trail")}`);
    await pause(500);
    await capture("3-site-fix.png");
  } finally {
    await firefox.close();
    server.close();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
