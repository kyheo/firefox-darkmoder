# Next session

Updated: 2026-12-07
Active branch: main (no work branch open)

## Where we left off

- Done this session, all merged into `main` (manifest still says 0.4.0, so none of it is released):
  - `d22bb31` Background pictures set from stylesheets are inverted back: `content.js` marks elements whose
    computed `background-image` has a `url()` with `data-darkmoder-bg`; `dark.css` treats them like `<img>`.
    Gradients and elements taller than 1.5 windows (page textures) are skipped.
  - `20cd8f9` The page decisions moved into `src/detect.js` (pure functions, loaded before `content.js`) with
    `tests/detect.test.js`.
  - `53239b9` `luminanceOf` reads `lab`, `lch`, `oklab`, `oklch` and `color()` (these stay in their own form in
    computed styles; near-white `oklch(0.98 0 0)` used to read as black).
  - `670feb1` Busy pages rescan only what changed (added elements, changed parents and their ancestors), when
    idle; full passes at most once a second on state/stylesheet/`<html>` changes and every 10 s while the page
    keeps changing. On a 20,000-element test page: ~160,000 → ~20,600 style reads per 10 s, no long tasks.
- Unpushed: `670feb1` (main is 1 ahead of `origin/main`). Martín said "not now" to pushing.
- Uncommitted: `docs/NEXT.md` moved to `.handoff/next.md` (staged rename, `docs/` removed) and this file
  rewritten. Committing it is optional.
- Not checked in Firefox yet: everything above was tested in Node and in the Claude browser pane (Chromium) with
  stand-ins for the extension APIs. The changed-only rescan has no unit tests (it needs a real page).
- Known trade-off of the rescan: an element restyled only by a class change on itself (nothing added or removed)
  is corrected within 10 s instead of about 1 s.
- Still open from the list of ideas:
  - The `position: fixed` problem inside kept dark blocks (skip keeping blocks with fixed/sticky descendants;
    testable in `detect.js` now).
  - Image dimming setting (0.65 is hardcoded in `dark.css`), per-site CSS overrides, `storage.sync`, a
    right-click menu entry.
  - Git tags for releases and letting `scripts/publish` bump and tag; moving web-ext into a `package.json`
    devDependency so Dependabot sees it (it's pinned by hand in `scripts/check`, `scripts/publish` and
    `.github/workflows/tests.yml`).
- Docs: Martín wants to write docs at some point (2026-12-08). Not scoped yet: what kind, for whom, and where
  they would live.
- Going public (open question for Martín: public repo only, or an AMO listing too? MIT or MPL-2.0?):
  - Public GitHub repo (`kyheo/firefox-darkmoder`, private now): add a LICENSE, a repo description, reword
    "personal / owner only" in `README.md` and `CLAUDE.md`. Commits carry `marrese@gmail.com`. gitleaks history
    scan is already clean.
  - Public AMO listing, on top: decide the add-on ID (`darkmoder@marrese.local`; changing it means a new AMO
    add-on), PNG icons (128px), a privacy note justifying `<all_urls>` + `tabs` (settings stay in
    `storage.local`), listing text, screenshots, support link.

## Next prompt

Read `.handoff/next.md`, `README.md` (Try it, Install it permanently), `CLAUDE.md`, `src/manifest.json`,
`src/content.js` and `src/detect.js`. First ask me whether to push `main` (it has an unpushed commit). Then help me
check this round in Firefox before releasing: give me a short checklist for `about:debugging` (load
`src/manifest.json`) covering a site with CSS background pictures, a light site with a dark header, a site styled
with `oklch()` colours, a busy feed or chat page, and a site with its own dark mode, and wait for my results. If
anything is wrong, fix it on a branch with tests in `tests/detect.test.js` where the logic is in `detect.js`. Once
I say it's fine, on a branch `release-0.5.0` bump `version` in `src/manifest.json` to 0.5.0, run `node --test`,
commit "Release 0.5.0", and ask before merging; I run `scripts/publish` myself (it needs my AMO keys).
