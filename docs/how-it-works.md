# How Darkmoder works

What happens on a page, and why the code is shaped the way it is. For what it does and how to use it, see the
[README](../README.md); for writing site fixes, see [site-fixes.md](site-fixes.md).

## The pieces

| File | Runs in | Does |
| --- | --- | --- |
| `settings.js` | every script (loaded first) | storage, site access, rule matching, site fix helpers |
| `detect.js` | content script (before `content.js`) | page decisions as pure functions of computed style values |
| `content.js` | every page, top frame only, at `document_start` | decides whether to invert, marks elements, asks for site fixes |
| `dark.css` | every page, with the content script | the inversion itself, gated on `html.darkmoder-on` |
| `background.js` | background (can be unloaded) | toolbar icon, shortcut, right-click menu, injects site fixes, site access badge |
| `popup/` | toolbar popup | master switch, "Dark on <site>", picture brightness, links to the settings page |
| `options/` | settings page | site access, ignored sites, site fixes, export and import |

No bundler and no modules: each script defines globals, so `settings.js` and `detect.js` are listed before the
scripts that use them (manifest, `<script>` tags). The tests load them in Node the same way.

## Inverting a page

Light pages are turned dark with one filter on `<html>`: `invert(1) hue-rotate(180deg)`. The hue rotation puts
hues back after the inversion flips them, so a red link stays reddish. Everything on the page is inverted with it,
so whatever should keep its real colours is inverted a second time, which undoes the first:

- **Media**: `video`, `canvas`, `iframe`, `embed`, `object`.
- **Pictures**: `img`, SVG `image`, elements with an inline `background-image`, and elements `content.js` marks
  with `data-darkmoder-bg` (a picture from a stylesheet, which CSS can't select). Pictures are also dimmed with
  `brightness(var(--darkmoder-image-brightness))`, placed before the inversion so it acts on the real colours, and
  get full brightness back on hover.
- **Kept blocks**: big dark parts of a light page (a black header), marked `data-darkmoder-keep`, so they stay
  dark instead of turning white. Media and pictures inside them aren't inverted again.

- **Shadow roots**: pictures and media inside custom elements (the photos in the Arena live blogs Reuters uses).
  `dark.css` doesn't reach into them; a user stylesheet does, closed roots included, so `content.js` has
  `SHADOW_CSS` injected the way site fixes are, only while the page is inverted. It takes its filters from
  variables `dark.css` sets, which are inherited into the roots. Nothing inside a root is marked, so dark blocks,
  stylesheet background pictures and veils in there are still inverted with the page.

**Veils**, the see-through black layers behind dialogs, would invert to a white glare. `content.js` marks them
`data-darkmoder-veil` and `dark.css` gives them a white that inverts to black. They aren't inverted back like kept
blocks, since the dialog is often inside.

Inside a kept block or a background picture, the rules that would invert a descendant a third time switch it off
(`filter: none`). The order of the rules in `dark.css` matters: the background picture rule is last so it wins.

Things that bit before and shape the rules:

- **`<picture>` is never filtered.** A filter makes an element the containing block for its positioned children.
  Sites put an absolutely positioned, 100%-sized `<img>` inside an inline `<picture>`, which then collapsed to 0x0
  (La Nación, Infobae). The `<img>` gets the filter instead.
- **The same containing block problem rules out some kept blocks.** A dark block with a `position: fixed`
  descendant (a menu pinned to the window) would pin it to the block instead, so it isn't kept (`canKeepBlock`).
- **`<html>` gets a white background *image*, not a colour.** A transparent root would invert to nothing, and
  `content.js` reads `<html>`'s computed `background-color` to judge the page, so it must still see the page's own.
- **The hover transition is only on `:hover`.** On the base rule it would also animate the class being toggled,
  flashing every picture through a grey negative.

## A page's life

1. **`document_start`**: if the system is dark (`prefers-color-scheme: dark`), `content.js` adds `darkmoder-on`
   to `<html>` straight away. Nothing is known about the page or the settings yet, but a light page never flashes
   white. If it turns out the page should stay as it is, the class comes off again.
2. **Settings load** (`loadSettings`, `loadSiteCss`): first `apply()`. It decides with `shouldInvert`: system
   dark, Darkmoder enabled, site not ignored (`matchingRule`), page not dark already.
3. **`DOMContentLoaded` and `load`**: `checkPage()` reads the colours of `<body>` and `<html>`
   (`pageLooksDark`) and, if those look light, of the blocks covering the body (`blocksLookDark`), then `apply()`
   again.
4. **Every `apply()`**: sets the class, the brightness variable on `<html>`, the marks, tells the background
   script whether the tab is inverted (toolbar icon colour) and asks for the site fixes this URL needs.

### Is the page dark already?

Judged by the colours the page shows, not by what its CSS declares: a site with its own dark mode counts once it
has switched to it, and Home Assistant has a dark `prefers-color-scheme` rule but stays light when its own theme
says so. `pageLooksDark` looks at `<body>`, then `<html>`:

- The first background that isn't (mostly) transparent decides: luminance below 0.4 is dark.
- With no solid background at all (wallpaper behind see-through panels, frosted glass themes), light text
  (luminance above 0.6) means a dark design.
- Nothing painted: the browser default is white, so light.

When that says light, the blocks covering the body get a say (`blocksLookDark`): some sites leave `<body>` white and
paint their dark theme on its sections instead (GitHub's blog: a dark header, `<main>` and footer). `solidBlocks`
collects the outermost elements with a solid background (colour, or only gradients), following wide elements only (a
quarter of the window or more) a few levels down and skipping fixed ones (overlays). If the dark ones cover more
than half of the document, the page is dark. Half of the document, not of what is painted: a light page usually
leaves its content on the body's background, and one dark hero block shouldn't outweigh it.

Computed colours can come back as `lab()`, `oklch()`, `color(display-p3 ...)` and so on, not only `rgb()`.
`parseColor` turns them all into sRGB first, so near-white `oklch(0.98 0 0)` isn't read as black. Filters don't
change computed colours, so this works with the inversion already on.

### Marks

`decideMarks` walks elements in document order and works out, for each, whether it is a kept block (dark background,
its colour or else one made only of solid gradients (`isDarkBackground`), at least `min(300px, half the window)`
wide and 24px tall, no fixed descendants, not inside another kept block) and whether it shows a background picture
(`url()` in its `background-image`, and not taller than one and a half windows: taller ones are page textures, and
inverting those back would undo the dark mode). An element that is `position: fixed` over the whole window with a
see-through dark background is a veil (`isVeil`) instead.

All reading happens first, all writing after (`writeMarks`): changing an attribute invalidates styles, and
writing as it reads would make every following `getComputedStyle` recompute them.

## Keeping up with the page

Pages keep changing after load, so `content.js` watches them, doing the work when the browser is idle (at most a
second later):

- **Changed-only pass**, after DOM changes: added elements and everything in them, plus the ancestors of elements
  that gained or lost children (they may have grown or shrunk). On a busy page (a feed, a chat) a full pass every
  time would add up.
- **Full pass**, at most once a second: when a stylesheet comes or goes, when something is added outside `<body>`,
  when `<html>`'s `style` or `class` changes (Home Assistant switches theme that way), and every 10 seconds while
  the page keeps changing, for what changed-only passes miss (an element restyled by a class change). Also when
  the system theme changes.
- **Settings or site fixes change** (`storage.onChanged`): reload them and apply, so every open tab follows the
  popup at once.

If the on/off decision or the dark-page judgement changes, every mark is worked out again.

## Site fixes

Per-site CSS for pages that invert badly (see [site-fixes.md](site-fixes.md) for writing them).

- **Matching**: `siteCssRulesFor` picks every fix whose rule covers the URL, broadest first, and `siteCssFor`
  wraps each in `html.darkmoder-on { ... }` (CSS nesting) and joins them. So a fix only applies while the page is
  inverted, and a narrower fix comes later and wins at equal importance.
- **Injection**: the content script can't add a stylesheet a page's Content-Security-Policy can't block, so it
  asks the background script, which calls `scripting.insertCSS` with `origin: "USER"`. A user stylesheet's
  `!important` beats the page's and `dark.css`'s.
- **Tracking**: the background script can be unloaded between messages, so it keeps no state. The content script
  sends what to add and what to remove (`darkmoder-css`, with `SHADOW_CSS` in the same text), and remembers what is injected. Messages go one at a time
  through a queue, each removing what the previous one added. If one fails, the next pass tries again.
- **Paths**: rechecked on every pass, so a site that changes page without reloading gets the fixes for its new
  path once the DOM changes.

## Messages

| Type | From → to | Carries | Answer |
| --- | --- | --- | --- |
| `darkmoder-active` | content → background | `active`: whether the tab is inverted | none (sets the icon) |
| `darkmoder-css` | content → background | `add`, `remove`: CSS text | when injected |
| `darkmoder-status` | popup or background → content | nothing | `{ active, pageIsDark, systemDark }` |

`darkmoder-status` failing means no content script in the tab: a page Firefox keeps extensions off, or a tab open
since before Darkmoder was installed or reloaded.

## Storage

Everything is in `storage.sync`, so it follows the Firefox account (sync storage allows about 8 KB per item and
100 KB in all).

| Key | Holds |
| --- | --- |
| `enabled` | master switch (default `true`) |
| `disabledSites` | ignored site rules |
| `imageBrightness` | picture brightness, 0.3 to 1 (default 0.65) |
| `cssSites` | the rules that have a site fix |
| `css:<rule>` | one site fix's CSS, one item per site so each gets its own 8 KB |

Old layouts, cleaned up by `background.js` at start: settings were in `storage.local` up to 0.5.0
(`moveSettingsToSync`, merging ignored sites with any synced ones), and `forcedSites` (sites inverted though dark)
existed up to 0.4.0.

Firefox deletes all of it when the extension is removed, a temporary add-on included. **Export…** on the settings page
is the backup: one text file (`settingsToText`) with a comment line for each setting that isn't CSS
(`/* Ignored site: … */`, `/* Picture brightness: … */`, `/* Enabled: … */`), then the site fixes, each under its
`/* Site: … */` line. Settings come before the first fix, where versions that only knew fixes ignore them, and are only
read there, so a comment in a fix's CSS isn't taken for one. **Import…** adds ignored sites and never removes any.

A rule is a domain (`example.com`, subdomains included), a domain with a path (`example.com/live`, that path and
below, not `/lively`), or a host with a port. `normalizeRule` accepts a pasted URL and returns the stored form.

## Site access

In Manifest V3 the user can take away access to all sites, and Firefox doesn't always grant it when a signed
version is installed. Without it the content script only runs after a click on the toolbar button. The background
script shows a red `!` on the button and, on install or update, opens the settings page, whose button asks for it
(a permission prompt needs a click, and from the popup it would close the popup).

## Tests and checks

`tests/` runs in Node (`node --test`): `settings.test.js` covers rules, matching, site fix ordering, wrapping,
export and import (including that the files in `site-fixes/` import), and `detect.test.js` covers the page
decisions and colour parsing. Everything touching the DOM or `browser.*` is kept out of those two files so they
stay testable in Node.

`tests/firefox/` checks the rest in a real Firefox (`node tests/firefox/run.js`), driven over WebDriver BiDi with
no dependencies:

- `firefox.js` finds Firefox, starts it headless (`--remote-debugging-port=0`, the port read from its output) with
  a throwaway profile, and talks BiDi over Node's own `WebSocket`. Prefs in the profile's `user.js` pin the
  add-on's UUID (`extensions.webextensions.uuids`, so the options page has a known URL), turn on dark mode
  (`ui.systemUsesDarkTheme`) and point the test host names at this machine (`network.dns.localDomains`).
  `MOZ_REMOTE_ALLOW_SYSTEM_ACCESS=1` lets BiDi reach extension pages and Firefox's own window, where
  `Services.prefs` switches the system theme while a page is open.
- `server.js` serves `pages/` on a free port; `run.js` installs `src/` with `webExtension.install` and runs
  `options.js` (export and import) and `pages.js` (what happens to pages, and the fixes in `site-fixes/`).
- Tests run code in the page with `script.evaluate` and read what Darkmoder did: the class on `<html>`, the marks,
  computed styles (a user stylesheet's effect shows there).
- BiDi refuses file inputs, dialogs and element lookups in extension pages, so the options tests put `File`s on
  the input from the page and call its change handler, replace `confirm()` with one that gives the test's answer,
  and record the export link's click instead of saving a file.

It's not a `*.test.js` file, so `node --test` leaves it out; CI runs it as a step of its own, on every push and pull
request. Still worth a look by hand after a change to the inversion, on the live sites: a light news site with photos and
a dark header, a site with its own dark mode, Home Assistant, and a site with a strict CSP (gov.uk) for site fixes.

`scripts/check` runs the tests, the Firefox checks, `web-ext lint` and gitleaks; see the README.
