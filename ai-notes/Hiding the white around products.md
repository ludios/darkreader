# Hiding the white around products

Product photos on white are glaring boxes on a dark page (https://www.walmart.com/search?q=tracfone). `cutout-analysis.ts` finds the object in the pixels, `image-cutout.ts` makes a CSS mask from it, and `image-ink.ts` decides when: it loads, reads and watches the `<img>`s for this and for [black lines](<Making black lines in images light.md>), and each image gets at most one of the two.

## How it works

- `analyzeCutout()` takes the most common color of the image's border. At least half of the border and 3 of the 4 corners must have it (±6), mostly without a gradient. (With 2 corners, a white sky or the background of a portrait would do, and portraits got ragged edges.) From there it fills the image, but doesn't get through gaps of 1-2 pixels, so a white product with a thin gray outline stays whole. The mask is 0 where the fill is, with smooth edges.
- Nothing is cut out if it would be hard to see on a dark page: line art, black objects, and images with 3 or more dark letter-like pieces that have the fill above and below. Images of one color are swatches or placeholders, and stay.
- White (all channels >= 250) is hidden on every dark surface. Requiring the page's color, as in the original idea, missed the cards of IKEA, Newegg and Thomann, which are light gray behind white images. Another color has to be the one that the page had behind the image: only the modified colors are known, so `modifyBackgroundColor(fill)` is compared with the computed color.
- Images with a border, shadow, own mask or `object-position` stay, as the box would be visible or the mask wouldn't fit. The same goes for images smaller than 32 px, those that aren't recognized as a raster image with one frame by their first bytes (a mask fits one frame), and those over another visible image (shops show a second picture by hiding the first) or a CSS background image.
- The rule is `:where([data-darkreader-cutout="ID"]) { mask: … !important }`, so `mask: none !important` in a site fix wins.

## Traps

- If the page's `img-src` blocks `data:`, a masked image vanishes completely, in Chrome and Firefox. So `areMasksAllowed()` first tries a mask on another element and waits for a `securitypolicyviolation` event. If one comes later, all masks are removed.
- That check was wrong twice, and the tests in Karma can't notice, as they aren't content scripts. Chrome uses the extension's policy instead of the page's if a content script causes the style update, e.g. with `getBoundingClientRect()` after adding the element. Firefox allows everything in inline styles that a content script sets. `ai-notes/images/policies.mjs` tests this with the built extension: run it after changes, in both browsers.
- Each mask has its own `<style>` in the SVG of the ink filters. Inline styles would wake up Dark Reader's own watcher of inline styles.
- Chrome's background page has to download images again from servers without CORS headers. JPEGs were exempt before, as they have no transparent black lines. They are 7% of the images of 149 pages, but 51 with 8.5 MB on discourse.org. So only 8 JPEGs of such a server are downloaded, and the others only if one of these had white around an object. Only 4 servers per page are tried, because style sheets share the limit of 16 (`MAX_CORS_HOSTS`).

## Not chosen

- `clip-path`: changes what can be clicked. `mix-blend-mode`: makes the product dark too. Rewriting the pixels: breaks `srcset` and zoom.
- Filling through smooth gradients to remove shadows: erased white products.
- Smoothing only the pixels that touch the fill, so that a light part next to a dark detail can't become translucent: left white fringes around most products.
- Leaving out gaps of up to 5 pixels: left white pockets, e.g. between cables.
- Finding text with `analyzeInk()`: counted the cables of lamps, and missed the titles of books.

## Known limits

- Enclosed white areas (handles of mugs, inside of headbands) stay white, as they could be a part of the product.
- White products without an outline lose parts, mostly in thumbnails (SIM cards at 112 px on Walmart, white pens and shirts). Edges with little contrast are ragged.
- Diagrams, text and logos in black on white stay as they are. They could be inverted instead: this would be the next step.
- Not covered: CSS backgrounds, and shops that hide the white with `mix-blend-mode: multiply`, which makes products dark on a dark page.
- SVG images stay, as they can be animated and have their own rules for the aspect ratio. They were 10 of 1333 cutouts.
- A mask makes the image a stacking context, like a filter. A badge that comes before the image, without a `z-index`, would get behind the product. This happened for none of 314 images in 9 shops.
- Each image is checked once, as for black lines.

## Measured (2026-12-26, 32 cores)

- 1464 images of 35 pages, mostly of shops: 644 have a cutout (white, or a color that the page may not have). On the search page of Walmart, 16 of the first 24 images are cut out.
- Chrome, page with 80 product photos, scrolled through once, 67 cut out, load 10: main thread 450 ms instead of 110 ms, so 5 ms per image with a mask. It's split over frames, the longest task took 23 ms. With load 50 all of this takes twice as long. Other threads take 1 ms more per image to draw it.
- The same with photos: 0.5 ms more per image. Most are rejected after a look at their border.
- About half of the time is the analysis, a quarter the encoding of the mask as PNG. Loops with closures over typed arrays are fast enough, but `Uint8Array.from(array, fn)` and `forEach()` over all pixels took 4 times as long.

## Changing the rules

`collect.mjs`, `decide.mjs` and `sheet.mjs` in `ai-notes/images` cover cutouts too (`decision === "cutout"`). `shops.txt` has the pages of the numbers above; 15 of the 50 refused headless Chrome or had no images.
