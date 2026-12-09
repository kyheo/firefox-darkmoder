# Darkmoder

Personal Firefox extension (Manifest V3, Firefox 142+) that darkens websites. Only for the owner: no store
listing, no build step, no dependencies. See `README.md` for layout and how to load it.

- Plain JavaScript, no bundler: the extension is the `src/` folder as-is.
- `settings.js` is loaded before the other scripts (manifest `js`/`scripts` lists, `<script>` in the popup) and
  provides `loadSettings`, `saveSettings`, `setSite`, `hostnameOf`, `hasSiteAccess`, `requestSiteAccess`,
  `loadSiteCss`, `saveSiteCss`, `siteCssFor` as globals. Keep storage and permission access in there.
- Site fixes (per-site CSS) are injected by `background.js` with `scripting.insertCSS` (`origin: "USER"`), on the
  content script's request; the content script tracks what is injected, since the background can be unloaded.
- `detect.js` (loaded before `content.js`) holds the page decisions as pure functions of computed style values,
  so `tests/detect.test.js` can check them in Node. Keep DOM access in `content.js`.
- Only active while the system is in dark mode (`prefers-color-scheme: dark`, checked in `content.js`).
- `content.js` adds `darkmoder-on` to `<html>` at `document_start` (system dark only) and removes it once it knows
  the page should stay as is; this avoids a white flash. Keep that order.
- All styling lives in `dark.css`, gated on `html.darkmoder-on`, with `!important`.
- `docs/how-it-works.md` describes the design and `docs/site-fixes.md` how to write fixes: update them when a
  change makes them wrong.
- Test by loading `src/manifest.json` as a temporary add-on in `about:debugging`. If `web-ext` is installed,
  `web-ext lint --source-dir=src` checks the manifest.
