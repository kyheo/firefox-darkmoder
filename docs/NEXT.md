# Next session

Updated: 2026-10-22
Active branch: main (no work branch yet; nothing in progress)

## Where we left off

- Reviewed the repo; no code changes were made. Gaps found:
  - `src/content.js` (dark-page detection, luminance, kept dark blocks) has no tests; only `settings.js` does.
  - No git tags: `fc9b11d Release 0.2.0` is untagged.
  - web-ext is pinned by hand in `scripts/check` and `.github/workflows/tests.yml`; Dependabot can't see it.
  - Releases (version bump, `web-ext sign`, tag) are manual steps in the README.
- Looked at what going public would take:
  - Public GitHub repo (`kyheo/firefox-darkmoder`, private now): add a LICENSE (MIT or MPL-2.0), a repo
    description, reword "personal / owner only" in `README.md` and `CLAUDE.md`. Commits carry
    `marrese@gmail.com`. gitleaks history scan is already clean.
  - Public AMO listing, on top: decide the add-on ID (`darkmoder@marrese.local`; changing it means a new AMO
    add-on), PNG icons (128px), a privacy note justifying `<all_urls>` + `tabs` (settings stay in
    `storage.local`), listing text, screenshots, support link.
- Open question for Martín: public repo only, or an AMO listing too? And which licence?
- Uncommitted: nothing (apart from this file).

## Next prompt

Read `README.md`, `CLAUDE.md`, `src/manifest.json` and `docs/NEXT.md`. On a new branch `make-public`, prepare the
repo to go public: add a LICENSE (ask me MIT or MPL-2.0 first), reword the "personal" wording in `README.md` and
`CLAUDE.md`, and add a short privacy section to the README (no data collected, settings in
`browser.storage.local`). If I say an AMO listing is wanted too, also add PNG icons to `src/icons/` and the
manifest, and draft the listing text in `docs/amo-listing.md`; ask me before changing the add-on ID. Run
`scripts/check`, then ask before committing.
