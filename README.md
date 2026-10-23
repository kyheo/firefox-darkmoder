# Darkmoder

A personal Firefox extension that puts every website in dark mode.

- Light pages are inverted (`filter: invert(1) hue-rotate(180deg)`), with images, video, canvases and iframes
  inverted back so they keep their real colours. Images are dimmed to 65% so they don't glare; hovering one shows
  it at full brightness.
- Big dark blocks on a light page (a black header or footer) are kept as they are instead of turning white.
- Pages that are already dark are detected and left alone, judged by the colours they actually show: their
  background, or their text colour when the background is see-through (wallpaper themes such as Home Assistant's
  frosted glass). Sites with their own dark mode count once they've switched to it, and the check reruns when the
  system theme or the page's theme changes.
- The toolbar popup turns it off everywhere, or on/off for the current site (including forcing it on a site that
  looks dark already). Per-site choices are remembered.
- **Ignored sites** (popup button, or `about:addons` → Darkmoder → Preferences) lists the pages it leaves alone,
  one rule per line: a domain (`example.com`, which includes its subdomains), a domain with a path
  (`example.com/live`), or a host with a port (`homeassistant.local:8123`). Sites switched off from the popup are
  in the same list.
- `Alt+Shift+D` toggles the current site.

## Layout

```
src/
  manifest.json      Manifest V3, Firefox 142+
  dark.css           the inversion rules, gated on <html class="darkmoder-on">
  content.js         decides per page whether to add that class
  settings.js        storage helpers shared by every script
  background.js      toolbar icon colour, keyboard shortcut
  popup/             toolbar popup
  options/           ignored-sites list
  icons/             icon.svg (on), icon-off.svg (off: toolbar default)
tests/               unit tests for settings.js (node --test)
scripts/check        all checks; .githooks/pre-push runs it
```

## Try it

1. Open `about:debugging#/runtime/this-firefox`.
2. **Load Temporary Add-on…** and pick `src/manifest.json`.
3. After editing files, press **Reload** on that page.

A temporary add-on disappears when Firefox restarts.

## Checks

`scripts/check` runs everything and stops at the first failure:

- tests: `node --test` (the ignore-rule matching in `settings.js`)
- `web-ext lint --source-dir=src`: manifest, permissions and risky code (`innerHTML`, `eval`, remote scripts)
- gitleaks: secrets in files and git history

Node is only a dev tool (the extension has no dependencies); without it, or without gitleaks, those steps are
skipped with a note. GitHub Actions (`.github/workflows/tests.yml`) runs all of them on every push and pull
request, and Dependabot keeps the actions up to date once a month. web-ext is pinned in both `scripts/check` and
the workflow; bump the two together.

Run the checks before every push with `git config core.hooksPath .githooks` (once per clone);
`git push --no-verify` skips them once.

## Install it permanently

Release Firefox only installs signed extensions. Two options for a personal one:

- **Sign it unlisted on AMO** (keeps your normal Firefox): create API keys at
  <https://addons.mozilla.org/developers/addon/api/key/>, then with Mozilla's `web-ext` tool:
  `web-ext sign --channel=unlisted --source-dir=src --api-key=... --api-secret=...`.
  It returns a signed `.xpi`; open it in Firefox to install. Unlisted means it isn't published anywhere.
  Bump `version` in `manifest.json` before each new signing.
- **Firefox Developer Edition or Nightly**: set `xpinstall.signatures.required` to `false` in `about:config`, zip
  the contents of `src/` and install the zip from `about:addons` → gear → *Install Add-on From File*.

## Limits

- Firefox doesn't run extensions on `about:` pages, `addons.mozilla.org` or the PDF viewer.
- Inversion is a blunt tool: a few sites with unusual layering (CSS background images set from stylesheets, not
  inline styles) may show inverted pictures. Turn the site off from the popup if it looks wrong.
- A filter makes an element the containing block for its positioned children. That's why `<picture>` is never
  filtered (it broke images on La Nación and Infobae), but kept dark blocks are, so a `position: fixed` menu
  inside a dark header could end up misplaced.
