# Darkmoder

A Firefox extension that puts every website in dark mode while the system is in dark mode.

- It follows the system theme, switching open pages as soon as it changes. In light mode every page is left alone.
- Light pages are inverted (`filter: invert(1) hue-rotate(180deg)`), with images, video, canvases and iframes
  inverted back so they keep their real colours. Images are dimmed so they don't glare (to 65%: a slider in
  the toolbar popup); hovering one shows it at full brightness.
- Big dark blocks on a light page (a black header or footer) are kept as they are instead of turning white.
- Pages that are already dark are detected and left alone, judged by the colours they actually show: their
  background, or their text colour when the background is see-through (wallpaper themes such as Home Assistant's
  frosted glass). Sites with their own dark mode count once they've switched to it, and the check reruns when the
  system theme or the page's theme changes.
- The toolbar popup turns it off everywhere, or for the current site: "Dark on <site>" is ticked on every site
  that isn't ignored, whether Darkmoder inverts it (light) or leaves it alone (dark already). Untick it when a site
  looks wrong or should stay as it is; that adds the site to the ignored sites.
- **Ignored sites** (popup button, or `about:addons` → Darkmoder → Preferences) lists the pages it leaves alone,
  one rule per line: a domain (`example.com`, which includes its subdomains), a domain with a path
  (`example.com/live`), or a host with a port (`homeassistant.local:8123`). Sites switched off from the popup are
  in the same list.
- **Site fixes** (popup "Fix this site…", or the same settings page) hold CSS of your own for a site that inverts
  badly, applied only while Darkmoder inverts it. The site is a rule as for ignored sites; every fix that covers the
  page applies, the broadest first. Use `!important`: the fixes are a user stylesheet, so that beats the page's
  styles and Darkmoder's. About 8 KB per site (Firefox's sync storage limit).
  [docs/site-fixes.md](docs/site-fixes.md) explains how to write them, with examples.
- **Export and import** (same settings page): **Export…** saves all your settings to one file (ignored sites, picture
  brightness, whether Darkmoder is enabled, site fixes) and **Import…** reads such files back (several at once). It
  shows what would change and asks first; ignored sites and fixes that aren't in the files stay. In the file each fix
  starts with a line `/* Site: <rule> */`, as in `site-fixes/`. Keep a copy: Firefox deletes the settings when
  Darkmoder is removed.
- Settings, ignored sites and site fixes are kept in Firefox's sync storage, so with Firefox Sync on (and add-ons ticked in
  what it syncs) they follow you to your other machines.
- `Alt+Shift+D`, and "Dark on <site>" in the page's right-click menu, do the same as that box for the current site.

## Install

From addons.mozilla.org: <https://addons.mozilla.org/firefox/addon/darkmoder/> (Firefox 142 or later, desktop).

## Permissions and privacy

Darkmoder collects nothing and sends nothing anywhere: it has no server and makes no network requests. What it
asks Firefox for, and why:

- **Access your data for all websites** (`<all_urls>`): to read a page's colours and darken it as it loads, on
  any site. It reads the page's address (to match your ignored sites and site fixes) and its colours, never what
  you type or the page's text.
- **Access browser tabs** (`tabs`): to know which site the toolbar popup, the keyboard shortcut and the right-click
  entry refer to, so they can switch it on or off.
- **Menus** (`menus`): the "Dark on <site>" entry in the page's right-click menu.
- **Scripting** (`scripting`): to add your site fixes to the pages they cover.
- **Storage** (`storage`): your settings, ignored sites and site fixes, in Firefox's sync storage. With Firefox
  Sync on they go wherever Firefox Sync sends your add-on data, and nowhere else.

## Support

Report a site that looks wrong, or anything else, on
[GitHub issues](https://github.com/kyheo/firefox-darkmoder/issues). For a site, say its address and whether the
system was in dark mode; a [site fix](docs/site-fixes.md) you wrote for it is welcome too.
Security problems go through private reporting instead: see [SECURITY.md](SECURITY.md).

## Limits

- Darkmoder needs access to every site to darken pages as they load. Firefox lets you switch that off
  (`about:addons` → Darkmoder → Permissions → "Access your data for all websites") and doesn't always grant it when
  a signed version is installed. Without it pages load light and only turn dark after a click on the toolbar
  button. Darkmoder then shows a red `!` on that button and opens its settings page, which has a button to allow
  it.
- Firefox doesn't run extensions on `about:` pages, `addons.mozilla.org` or the PDF viewer.
- The system theme is read through `prefers-color-scheme`, so Firefox's *Settings → Website appearance* (and a dark
  or light Firefox theme) can override it. With `privacy.resistFingerprinting` on, Firefox always reports light and
  Darkmoder stays off.
- Inversion is a blunt tool: a few sites with unusual layering (pictures drawn by `::before`/`::after`, or a
  background picture on an element taller than one and a half windows, which is taken for a page texture) may show
  inverted pictures. Turn the site off from the popup if it looks wrong.
- A filter makes an element the containing block for its positioned children. That's why `<picture>` is never
  filtered (it broke images on La Nación and Infobae). Kept dark blocks are filtered too, so a dark block with
  something `position: fixed` inside (a menu or dialog pinned to the window) isn't kept: it inverts with the page
  instead. An absolutely positioned child placed against something outside a kept block can still move.

## Layout

```
src/
  manifest.json      Manifest V3, Firefox 142+
  dark.css           the inversion rules, gated on <html class="darkmoder-on">
  content.js         decides per page whether to add that class
  detect.js          the pure checks content.js uses (dark page? dark block? background picture?)
  settings.js        storage helpers shared by every script
  background.js      toolbar icon colour, keyboard shortcut, right-click menu, injects site fixes
  popup/             toolbar popup
  options/           settings page: ignored sites, site fixes
  icons/             icon.svg (on), icon-off.svg (off: toolbar default)
site-fixes/          backup of the site fixes in use, one file per site
docs/                how it works, and how to write site fixes
tests/               unit tests for settings.js and detect.js (node --test)
  firefox/           checks in a real Firefox (node tests/firefox/run.js)
scripts/check        all checks; .githooks/pre-push runs it
scripts/publish      release on AMO (see Releasing)
amo/                 the AMO listing: details, icon, screenshots (see amo/README.md)
```

How it works inside (the inversion, page detection, site fix injection, messages and storage) is in
[docs/how-it-works.md](docs/how-it-works.md).

## Run it from source

1. Open `about:debugging#/runtime/this-firefox`.
2. **Load Temporary Add-on…** and pick `src/manifest.json`.
3. After editing files, press **Reload** on that page.

A temporary add-on disappears when Firefox restarts.

> **Warning: a temporary add-on can cost you your settings.** It has the same ID as the installed Darkmoder, so they
> share settings, and Firefox deletes an extension's settings when it is removed, temporary ones included. Before
> loading it in the Firefox you use every day, save your settings with **Export…** in Darkmoder's settings (**Import…**
> brings them back). Better, test in a separate profile (`about:profiles`), or set
> `extensions.webextensions.keepStorageOnUninstall` to `true` in `about:config`, which makes Firefox keep the data
> of every extension you remove.

## Checks

`scripts/check` runs everything and stops at the first failure:

- tests: `node --test` (the rule matching and site fixes in `settings.js`, the page checks in `detect.js`)
- in Firefox: `node tests/firefox/run.js` starts Firefox headless with a throwaway profile, installs `src/` as a
  temporary add-on and checks the options page (export and import of the settings) and what Darkmoder does to test
  pages served locally under real host names (inverting, dark pages, ignored sites, light system mode, the fixes
  in `site-fixes/`). It takes a few seconds. Firefox is `FIREFOX` if set, else `/Applications/Firefox.app`, else
  `firefox` on the `PATH`; without one it's skipped with a note. It can't use the native file picker, click the
  page's dialog buttons (it answers `confirm()` itself) or reach the live sites.
- `web-ext lint --source-dir=src`: manifest, permissions and risky code (`innerHTML`, `eval`, remote scripts)
- gitleaks: secrets in files and git history

Node is only a dev tool (the extension has no dependencies); without it, or without gitleaks, those steps are skipped
with a note. GitHub Actions (`.github/workflows/tests.yml`) runs all of them on every push and pull request (the
Firefox checks failing there if Firefox is missing rather than skipping), and Dependabot keeps the actions up to
date once a month. web-ext's version is in `package.json`, which those scripts and the workflow read (through
`npx`, without installing it) and Dependabot keeps up to date too.

Run the checks before every push with `git config core.hooksPath .githooks` (once per clone);
`git push --no-verify` skips them once.

## Releasing

Versions go out through AMO, which signs them (release Firefox only installs signed extensions). Create API keys
at <https://addons.mozilla.org/developers/addon/api/key/> and export them as `WEB_EXT_API_KEY` and
`WEB_EXT_API_SECRET` in your shell profile. Then, on `main`, run `scripts/publish <version>` (e.g.
`scripts/publish 0.9.0`). It sets that version in `manifest.json`, runs `scripts/check`, commits the change
("Bump version to …"), submits it with `web-ext sign`, tags the commit `v<version>` and pushes `main` and the tag
to GitHub.

- **Listed** (the default): a new version of the public listing. AMO reviews it before offering it to every
  install, so the script doesn't wait and gets no `.xpi` back; follow the review in the Developer Hub. The
  listing's details (summary, description, category, licence) are in `amo/metadata.json`, sent with every
  version.
- **`--unlisted`**: signed but not published anywhere, to try a build on your own Firefox before listing it. The
  signed `.xpi` lands in `web-ext-artifacts/`; open it in Firefox to install it. Listed and unlisted versions
  share one series of version numbers.

It refuses to start with uncommitted changes, missing keys, a version that isn't higher than the current one or
is already signed, another branch, or a `main` that is behind GitHub. If submitting or the push fails, run it
again with the same version: the manifest has it already, so it skips the bump.

Without AMO, on Firefox Developer Edition or Nightly: set `xpinstall.signatures.required` to `false` in
`about:config`, zip the contents of `src/` and install the zip from `about:addons` → gear → *Install Add-on From
File*.

## Licence

[Mozilla Public License 2.0](LICENSE). This Source Code Form is subject to the terms of the Mozilla Public License,
v. 2.0. If a copy of the MPL was not distributed with this file, You can obtain one at
<https://mozilla.org/MPL/2.0/>.
