# AMO listing

What the listing on addons.mozilla.org is made from.

- `metadata.json`: slug, category, summary, description, homepage and licence. `scripts/publish` sends it with
  every listed version (`web-ext sign --amo-metadata`).
- `icon-128.png` and `screenshots/`: uploaded by hand in the Developer Hub (Edit Product Page → Media), since
  `web-ext` doesn't send them. Remake them with `node amo/make-assets.js`, which draws them in a headless Firefox
  with Darkmoder installed, as `tests/firefox/run.js` does. The screenshots use `pages/news.html`, a made-up news
  page, so no real site's content or branding is shown.

Screenshot captions:

1. `1-light-system.png`: A light page while the system is light: Darkmoder leaves it alone.
2. `2-dark-system.png`: The same page once the system turns dark: darkened, its photo in real colour and its dark
   header kept.
3. `3-site-fix.png`: A site fix: your own CSS for a site that inverts badly.

Notes for the reviewer (Developer Hub → the version's "Notes to Reviewer"): no build step, `src/` is the source
as submitted; `<all_urls>` is needed to darken pages as they load; nothing is sent anywhere.
