# Making black lines in images light

`src/inject/dynamic-theme/image-ink.ts` (page side) and `ink-analysis.ts` (pixels) make black lines, text and shapes light in transparent `<img>`s, as in the plots of https://en.wikipedia.org/wiki/Collatz_conjecture and the flow charts of https://blog.reverberate.org/2021/04/21/musttail-efficient-interpreters.html. Before, only the `INVERT` selectors of site fixes did something for `<img>`s (about 800 of the 1978 blocks with `INVERT` have an `img` selector). Upstream issues that ask for this: darkreader/darkreader#356, #1598, #3753.

## How it works

- `analyzeInk()` goes through all rows and columns of the downscaled image (at most 131072 pixels) and looks at both sides of each stretch of black. Black between transparent pixels gets lost on a dark page; black between other colors (outline of a sign, Tux, a shoe) doesn't. Three results: nothing, all black becomes light, or only the black that is near transparent pixels.
- The filter: `color + textColor * blackness`. Blackness falls to 0 at #575757 and is low for saturated colors: pure red becomes #ff2322, blue #5d5cff, and mid tones stay the same. "Near transparent pixels" is a blur of the opaque and light pixels with a steep threshold; its radius (4 levels) depends on the thickness of the lines as displayed. If it is too small, thick letters get dark cores; if it is too large, the white label of a black circle is lost. The median thickness was right for all images of the corpus but the tall, narrow trees of [Red–black tree](https://en.wikipedia.org/wiki/Red%E2%80%93black_tree), whose circles counted as lines: the limit for a line is 5% of the larger side. So the median is now that of the lines up to 5% of the width, if these are more than a quarter of all lines. Wide, short images can still have the problem. Also tried, and worse for the thick letters of logos (3MF, gRPC, Barum): the most frequent thickness, a smaller quantile, and 5% of the smaller side for all images.
- An image isn't analyzed if it has a filter (so all `INVERT` fixes win), if its background isn't dark, or if it's over a larger image, video or canvas (a black pawn became white on Wikipedia's chess boards), except when an ancestor with an opaque background hides that (jsdelivr.com has a hidden picture behind its panels).
- A site fix keeps the lines black with `filter: none !important`. `IGNORE IMAGE ANALYSIS` is only for background images: it used to count here too, but 28 sites use it with `*` for their backgrounds (Facebook, BBC, iFixit), and Wikimedia for the checkerboards of galleries, so the logos on Commons stayed black.
- The rule for the filter is `:where([data-darkreader-ink=…]) {… !important}`. It has to win over `filter: none` of pages (every image on Wix sites, inline styles), but lose to every `!important` of a site fix.
- The theme options of the popup's "Images" group (new design only): `correctDiagrams` is this, `replaceImageBackgrounds` is for [cutouts](<Hiding the white around products.md>), `refineImageCutouts` for [their edges](<Finding the edges of pale products with a model.md>), and `correctIconsAndBackdrops` is for the older analysis in `image.ts` (CSS backgrounds and inline SVG logos, but not gradients, which `IGNORE IMAGE ANALYSIS` skips too). Images are analyzed for ink even if only cutouts are on, so that diagrams don't become cutouts. After a change of any of them, all images are checked again, but keep their filters until then: the last one decides if a light picture is behind an image.
- Images are analyzed in workers, long before they are scrolled into view, each URL once: see [Analyzing images before they are scrolled into view](<Analyzing images before they are scrolled into view.md>).

## Traps

- Firefox makes an image vanish if its filter doesn't exist or is inside of `display: none`, which includes `<head>`. So the CSS rules and the filters are in the same `<svg>`, with a size of 0, one in `<html>` (not in `<body>`, which editors save and pages replace) and one in each shadow root that needs it (`url(#id)` doesn't reach into shadow roots).
- The colors of translucent pixels are inexact, so smooth edges of a blue shape can contain "black" pixels. Translucent ink only counts if there is nothing on both sides. Raising the limit of blackness instead loses lines in #4d4d4d, which plots often use.
- A filter in a data URL is blocked by a page's `img-src`, in both browsers, also when a content script adds it. In-document filters aren't.
- The filter also gets the background, shadow and border of the element. Background and shadow are removed; a dark border becomes a light one. `INVERT` has the same problem: a white background becomes dark, and then light again together with the image (light gray boxes on Wikipedia, whose fix makes these backgrounds transparent now).
- Chrome doesn't let a canvas be read after an SVG with `<foreignObject>` (diagrams.net, the diagrams of kubernetes.io) was drawn to it, whatever its origin, unless the image comes from a data URL.
- Chrome: with the image in the HTTP cache, `crossOrigin = 'anonymous'` and `fetch()` with `force-cache` make no second request. Firefox: the same `fetch()` in a content script does (another cache partition), but a content script with `<all_urls>` can read every canvas, so images are drawn directly there.
- `drawImage()` of a displayed image decodes it again on the main thread: about 17 ms per megapixel in Chrome, 10-15 in Firefox, and `image.decode()` before it doesn't help. That's why large images are fetched and go through `createImageBitmap()`, and why files without an alpha channel are recognized by their first bytes.
- Loading an SVG again costs Chrome's main thread 2 ms with 200 SVG images on the page and 8-10 ms with 600-1000, as every task gets slower with the number of live SVG documents. It only happens for SVG from another origin without a fix. Loading with `fetch()` isn't faster.

## Measured (2026-12-25, 32 cores, load 20)

- 2757 images of 100 pages: 2235 stay, 378 get all black light, 144 only near transparency. 120 of the 137 images that a site fix inverts are among the changed ones. The analysis takes 0.4 ms (median).
- Pages with 200-300 formulas, all work of the main thread: 0.6 ms per image from the same origin, 1 ms per PNG and 3 ms per SVG from another origin.
- Drawing 2000 small images and scrolling through them once, without a GPU: 0.2 ms per image for the filter, 0.4 ms with the blur, 0.03 ms for a plain `invert()`. With a GPU: 0.1, 0.2 and 0.01 ms. Using `invert()` for images that are only black would be a second way to change images, for little gain.

## Not chosen

- A light background behind the image, or inverting the whole image: looks bad or changes the other colors.
- Rewriting the pixels (`content: url(blob:)`): cheapest to draw, but blurry when zoomed, breaks `srcset` and animations, is subject to the page's CSP, and has ragged edges where connected shapes are only partly lightened.
- `mix-blend-mode`, `drop-shadow` halos, patching the palette of a PNG, or adding an ICC profile that does the change while decoding (works in both browsers, but needs the bytes of the file).

## Known limits

- CSS background images still use the older analysis in `image.ts`, which inverts the whole image or nothing.
- Black pieces that aren't on top of an image (a list of chess pieces) become light too.
- Dark images on a photo that is a CSS background are only recognized with `background-size: cover`.
- After an image got within one screen of the visible part, it isn't checked again: moving it to a light panel, a background that gets dark after the page was loaded, or a much larger size (thicker lines need a wider blur) change nothing until its URL changes. Images with padding are checked again when they are resized, because of their cutouts.
- An invisible or transparent image or canvas over the page also counts as "a larger image", so the images inside of its area stay as they are, unless they are on an opaque panel.
- A filter that the page sets later (hover, disabled) has no effect on a changed image, and an image that had a filter when it got near isn't checked again. The same goes for `INVERT` rules that are removed in the developer tools: reload the page.
- A light picture that is a CSS background without `cover` isn't noticed.
- Chrome downloads images from servers without CORS headers a second time, through the background page, also if they turn out to be opaque. For JPEGs, see [Hiding the white around products](<Hiding the white around products.md>).
- Exported CSS doesn't include the filters.
- Letters thicker than 5% of the image can get patchy if there are light colors next to other black parts (Strimzi's logo on landscape.cncf.io).

## Changing the rules

Increase the version afterwards, see [Remembering the analysis of images](<Remembering the analysis of images.md>).

Tools in `ai-notes/images`, with `CHROME_BIN` set: `missed.mjs` opens `pages.txt` with the built extension and lists the images that should have been changed (the other tools only cover the analysis, and didn't notice the problems with Commons, Wix and Kubernetes); `collect.mjs` saves the images of `pages.txt`, `decide.mjs` runs the analysis of the working tree on them and lists what changed since the last run, `sheet.mjs` takes a before/after screenshot of the images that match an expression, and `formulas.mjs` measures pages with many small images. Look at the sheets of all changed images: the thresholds were tuned on this corpus only.

## Site fixes that aren't needed anymore

On 2026-12-25 all 1532 sites with `INVERT` rules that could match images were visited (169 failed), with 1047 inverted images on 287 sites. `invert-visit.mjs` and `invert-compare.mjs` do this again, e.g. for new rules from upstream.

- 60% of the images look the same or better without `INVERT`: for 541 there is no visible difference, and 89 keep their colors. In 35 cases `INVERT` hid a light image, e.g. a white logo.
- 23% are opaque (maps, formulas and scans on white), so they need `INVERT`. The analysis doesn't touch them.
- 22 images are more readable with `INVERT`: very thick letters, or dark parts next to light colors.
- Removed: rules that hide or spoil images (20), and rules that change colors where the analysis is as readable for all images seen (55, and 8 of Wikimedia). Kept: about 200 rules for black logos that make no difference, because they work at once, without an analysis, and because removing them would only cause merge conflicts with upstream.
- The light boxes that fixes put behind images stop the analysis, too. They were removed for Wikimedia (file pages, media viewer, previews of links) and cplusplus.com. About 60 others are for product photos, QR codes, or images that are opaque anyway.
- The option "Synchronize sites fixes" replaces the config of this fork with the one of upstream, so these changes have no effect with it.
