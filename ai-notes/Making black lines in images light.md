# Making black lines in images light

`src/inject/dynamic-theme/image-ink.ts` (page side) and `ink-analysis.ts` (pixels) make black lines, text and shapes light in transparent `<img>`s, as in the plots of https://en.wikipedia.org/wiki/Collatz_conjecture and the flow charts of https://blog.reverberate.org/2021/04/21/musttail-efficient-interpreters.html. Before, only the `INVERT` selectors of site fixes did something for `<img>`s (about 800 of the 1978 blocks with `INVERT` have an `img` selector). Upstream issues that ask for this: darkreader/darkreader#356, #1598, #3753.

## How it works

- `analyzeInk()` goes through all rows and columns of the downscaled image (at most 131072 pixels) and looks at both sides of each stretch of black. Black between transparent pixels gets lost on a dark page; black between other colors (outline of a sign, Tux, a shoe) doesn't. Three results: nothing, all black becomes light, or only the black that is near transparent pixels.
- The filter: `color + textColor * blackness`. Blackness falls to 0 at #575757 and is low for saturated colors: pure red becomes #ff2322, blue #5d5cff, and mid tones stay the same. "Near transparent pixels" is a blur of the opaque and light pixels with a steep threshold; its radius (4 levels) depends on the thickness of the lines as displayed. If it is too small, thick letters get dark cores; if it is too large, the white label of a black circle is lost.
- An image isn't analyzed if it has a filter (so all `INVERT` fixes win), if its background isn't dark, if it's inside a larger image, video or canvas (a black pawn became white on Wikipedia's chess boards), or if it matches `IGNORE IMAGE ANALYSIS`.
- Images are read when they get within one viewport of the visible part, each URL once.

## Traps

- Firefox makes an image vanish if its filter doesn't exist or is inside of `display: none`, which includes `<head>`. So the CSS rules and the filters are in the same `<svg>`, with a size of 0, one in `<html>` (not in `<body>`, which editors save and pages replace) and one in each shadow root that needs it (`url(#id)` doesn't reach into shadow roots).
- The colors of translucent pixels are inexact, so smooth edges of a blue shape can contain "black" pixels. Translucent ink only counts if there is nothing on both sides. Raising the limit of blackness instead loses lines in #4d4d4d, which plots often use.
- A filter in a data URL is blocked by a page's `img-src`, in both browsers, also when a content script adds it. In-document filters aren't.
- The filter also gets the background, shadow and border of the element. Background and shadow are removed; a dark border becomes a light one.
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
- Each image is checked once: moving it to a light panel, a background that gets dark after the page was loaded, or a much larger size (thicker lines need a wider blur) change nothing until its URL changes.
- An invisible or transparent image or canvas over the page also counts as "a larger image", so the images inside of its area stay as they are.
- Chrome downloads images from servers without CORS headers a second time, through the background page, also if they turn out to be opaque. JPEGs are recognized by name.
- Exported CSS doesn't include the filters.
- Letters thicker than 5% of the image can get patchy if there are light colors next to other black parts (Strimzi's logo on landscape.cncf.io).

## Changing the rules

Tools in `ai-notes/images`, with `CHROME_BIN` set: `collect.mjs` saves the images of `pages.txt`, `decide.mjs` runs the analysis of the working tree on them and lists what changed since the last run, `sheet.mjs` takes a before/after screenshot of the images that match an expression, and `formulas.mjs` measures pages with many small images. Look at the sheets of all changed images: the thresholds were tuned on this corpus only.
