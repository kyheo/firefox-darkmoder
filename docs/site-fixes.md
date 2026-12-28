# Writing site fixes

A site fix is CSS of your own for one site, for the odd page that inverts badly: a logo that disappears, a
picture inverted the wrong way, a banner in the way. Add one from the popup (**Fix this site…**) or the settings
page (**Site fixes**). How they are stored and injected is in [how-it-works.md](how-it-works.md#site-fixes).

## What happens to your CSS

For a page at `https://www.example.com/news/today`, with fixes for `example.com` and `example.com/news`,
Darkmoder injects:

```css
/* example.com */
html.darkmoder-on {
<your CSS for example.com>
}
/* example.com/news */
html.darkmoder-on {
<your CSS for example.com/news>
}
```

What follows from that:

- **It only applies while Darkmoder inverts the page.** Not in light mode, not on a page that is dark already, not
  on an ignored site. Taking `darkmoder-on` off `<html>` switches your fix off with it.
- **Your selectors are inside `<html>`.** `.logo { ... }` means `html.darkmoder-on .logo`. For `<html>` itself
  write `&`: `&.some-class body { ... }` matches `<html class="darkmoder-on some-class">`'s `<body>`.
- **Every fix that covers the page applies, broadest first.** Where two set the same thing with the same
  importance, the narrower one (`example.com/news`) wins.
- **Use `!important` on everything.** The fix is a user stylesheet: its `!important` beats the page's and
  Darkmoder's, even theirs with `!important`. Without it, almost anything on the page wins.
- **Rules that can't be nested don't work**: `@import`, `@font-face`, `@keyframes`. `@media` and `@supports` do.
- **Not inside shadow roots** (custom elements that show `#shadow-root` in the Inspector): the selectors start at
  `<html>`, outside the root. Darkmoder inverts pictures in there back by itself.
- **Only the page itself, not its iframes.** Darkmoder runs in the top frame only, so a cookie banner in an iframe
  is hidden by hiding the iframe's container on the page (see the politico.eu fix below).
- It arrives a moment after the page starts loading, so you may see the page without it for an instant.

## Thinking in inverted colours

Darkmoder's filter on `<html>` inverts everything you add too. So:

- **A colour you set comes out inverted.** To make a background black on screen, set it to white:
  `background: #fff !important`. To get dark grey (#222), write #ddd.
- **To show an element with its real colours, invert it back**: `filter: invert(1) hue-rotate(180deg) !important`.
  That is what Darkmoder does to pictures and video.
- **`filter: none` on a picture inverts it with the page.** Good for a black logo or icon on a transparent
  background, which otherwise stays black on the now dark page.
- A `filter` you set replaces Darkmoder's on that element; it doesn't add to it. Copy what you want to keep (the
  inversion, the dimming) into yours.

## Recipes

Show a dark logo (or icon) that vanished on the dark page, inverted with the page:

```css
.site-logo img { filter: none !important; }
```

Show a block with its real colours (a chart, a map that isn't a canvas, a coloured box that looks wrong):

```css
.chart { filter: invert(1) hue-rotate(180deg) !important; }
/* pictures inside would be inverted three times, so negative: let them follow the block */
.chart img { filter: none !important; }
```

Dim something like pictures, following the popup's **Pictures** slider (`--darkmoder-image-brightness`, which
Darkmoder sets on `<html>`). From `google.com-maps.css`:

```css
canvas { filter: brightness(var(--darkmoder-image-brightness, 0.65)) invert(1) hue-rotate(180deg) !important; }
```

Hide something, and undo the scroll lock it put on the page. From `politico.eu.css`:

```css
[id^="sp_message_container"] { display: none !important; }
&.sp-message-open body { overflow: auto !important; position: static !important; }
```

Fix one area's background (remember: written inverted, shows as near-black):

```css
.sidebar { background: #eee !important; }
```

## Finding what to change

- Check the popup first: if it says the site is already dark, or the system is in light mode, fixes don't apply.
- Open the Inspector on the broken element. Darkmoder's marks show up as attributes: `data-darkmoder-keep` (a dark
  block kept as it is), `data-darkmoder-bg` (a background picture inverted back) and `data-darkmoder-veil` (the dark
  layer behind a dialog). Elements inverted back, or
  not, explain most wrong colours.
- Try the CSS in the Inspector's rules panel on the element first, then copy it into the fix.
- When the site rule is a path (`example.com/live`), check the page URL is under it: whole path segments only, so
  `/live` covers `/live/today` but not `/lively`.

## Limits and backups

- About 8 KB per site and 100 KB for all fixes together (Firefox's sync storage). The settings page shows the
  size as you type.
- Fixes sync with the rest of the settings. As a backup outside Firefox, **Export…** saves them all to one file with
  the other settings, and `site-fixes/` in this repository keeps one file per fix in the same form. **Import…** reads
  either back.
