# Hiding the white around products

Product photos on white are glaring boxes on a dark page (https://www.walmart.com/search?q=tracfone). `cutout-analysis.ts` finds the object in the pixels, `image-cutout.ts` makes an SVG filter from it, and `image-ink.ts` decides when: it loads, reads and watches the `<img>`s for this and for [black lines](<Making black lines in images light.md>), and each image gets at most one of the two. For pale products, [a model](<Finding the edges of pale products with a model.md>) can then find precise edges, if the user allows it.

## How it works

- `analyzeCutout()` takes the most common color of the image's border. At least half of the border must have it (±6), mostly without a gradient. From there it fills the image, but doesn't get through gaps of 1-2 pixels, so a white product with a thin gray outline mostly stays whole. The area behind such a gap is only filled if it's narrow, wide open, or mostly has the exact color. The light side of a white cable is narrow too (4-6 levels darker than the fill, with a rim of 7-10). So if less than 20% of the edges are sharp, i.e. the object is light, narrow areas behind a thin light line stay. 3 of the 4 corners must have the color too, or 30% of each side must have it exactly (cables through two corners, gray marks in all corners), or 75% of the edges must be sharp: portraits and photos with a white sky have soft edges and a side without white, while cables that end at the border have sharp ones (10 of 107 images of the Amazon page need this).
- White products differ from the white around them by only 0-9 levels, so the fill gets into them. The user's preference decides here: too much white around a product is better than black eating into it, and the edge can have a new shape, but must not be soft. So light objects (less than 20% of the edges are sharp) and white ones (80% within 80 levels of the fill) have more rules:
    - The image is filled again, only through the exact color. Closed areas (at least 0.1% of the image) that only the first fill reached are faces of the object, if at least 25% of their pixels don't have the exact color. At most 15% of their edge can be open, or 10% must have a step. This needs an exact background, i.e. 60% of the border.
    - A hole needs 40% with the exact color.
    - White objects, and those with such faces, keep everything that looks like a shadow: their shading looks the same. Only the shade in a hole still becomes transparent.
    - `addOutline()` closes ragged edges and narrow bites with a smooth, sharp outline, about 1% of the image wide. It follows only pale pixels (within 48 levels), but can cover a thin dark edge and a bit of the white behind it. From both sides, it closes gaps of up to 3%. Then it fills enclosed spots of up to 0.5% of the image, also real holes.
- The filter subtracts the fill from the image (`feComposite` with `k2=1 k3=-1`), as much of it as the pixel contains. So a pixel at the edge that is half red and half white becomes half red and half transparent, and there are no light fringes on any background. A mask can only make it a transparent pink. How much of the fill a pixel contains comes from comparing it with the pixel behind it.
- Holes, e.g. between the legs of a chair, are filled if at least 40% has the color of the fill (within the tolerance, 2-6), and if they have sharp edges, at most 1 island inside (2 are usually letters or digits in a ring), and the fill (or another hole) nearby. The allowed distance grows with the hole, and is larger if the object has large holes already. If there is a shadow between the hole and the object, the edges behind the shadow count (80% of them sharp, with a step of 16 levels), the thickness is measured with the shadow, and both become transparent. The shadow may have 10 times as many pixels as the hole: a bright spot on an object is small next to its shading. White labels look like holes too, but wind around their text: their outline is long both for their area and for their thickness. Only one of the two is also true for the gaps in a coil or between the legs of a chair.
- A shadow is a gray gradient that starts at the fill, gets darker towards the object and has much of its outline next to the fill: 28%, or 40% in a rectangle, where it could be the shading of a package. It becomes translucent black. It has to begin softly at the fill, with steps of less than 16 levels: the shaded side of an object has a sharp edge there. The rest of the shades is found in two more passes:
    - A reflection can have any color, and gets steeper as it gets darker. The light side of an object can look the same, e.g. the metal of a connector, but is often grainy. So the reflection has to pass the checks for shadows, then is searched again without entering grainy parts, and has to pass once more. If it gets darker than a shadow can, the first check is enough.
    - Between a shadow and a sharp dark edge, a thin strip can get lighter again. It would stay as a white line. Only its area is limited (5% of the object), not its thickness: a limit of 5 or 8 pixels brought back the white ground between the legs of 9 chairs, and so did leaving out its grainy parts.
- An object that fills its box (90%) is a rectangle, e.g. a card or a package, and keeps all white inside.
- Dark text and lines beside the object, like measurements, become light with the same hue (`labels`, a second `feImage`). At least 10% of a label has to be dark, or a white cable with a dark plug would be one. With more than 8 of them, or more than 2 thick black letters, it's a diagram or a title and stays.
- Nothing is cut out if it would be hard to see on a dark page: line art and black objects. So black logos, QR codes and barcodes on white stay too. For black, only the pixels that differ from the fill count, as the corner marks of a QR code are rectangles with white inside. Images of one color are swatches or placeholders, and stay.
- White (all channels >= 250) is hidden on every dark surface. Requiring the page's color, as in the original idea, missed the cards of IKEA, Newegg and Thomann, which are light gray behind white images. Another color has to be the one that the page had behind the image: only the modified colors are known, so `modifyBackgroundColor(fill)` is compared with the computed color.
- Images with a border, padding, shadow, own mask or `object-position` stay, as the box would be visible or the filter wouldn't fit. The same goes for images smaller than 32 px, those that aren't recognized as a raster image with one frame by their first bytes (a filter fits one frame), and those over another visible image (shops show a second picture by hiding the first) or a CSS background image.
- The rule is `:where([data-darkreader-cutout="ID"]) { filter: … !important }`, so `filter: none !important` in a site fix wins. It also sets `mix-blend-mode: normal`: shops like IKEA hide the white with `multiply`, which makes the product dark on a dark page.

## Traps

- If the page's `img-src` blocks `data:`, Firefox shows the original image, and Chrome shows the filtered one anyway, as the content script sets the URL. (A blocked mask made the image vanish, which needed a check before the first one.) After the first violation, also by an image of the page, Firefox stops trying. Chrome doesn't listen for violations. `ai-notes/images/policies.mjs` tests this with the built extension, in both browsers.
- A `feImage` with the size of the image leaves a light line at the border if the image starts in the middle of a device pixel. So the arrays have a margin of 4 pixels that repeats the border, and the filter region is 5% larger on each side.
- Firefox doesn't limit the color of a pixel to its opacity in a filter. A pixel with opacity 0 and a color is then drawn as light. So the matrices for the text have to give exactly 0 for the fill.
- The tests can read the filtered pixels: `context.filter = getComputedStyle(image).filter` works with `feImage` in both browsers, once its images are loaded.
- Each filter has its own `<style>` in the SVG of the ink filters. Inline styles would wake up Dark Reader's own watcher of inline styles.
- Chrome's background page has to download images again from servers without CORS headers. JPEGs were exempt before, as they have no transparent black lines. They are 7% of the images of 149 pages, but 51 with 8.5 MB on discourse.org. So only 8 JPEGs of such a server are downloaded, and the others only if one of these had white around an object. Only 4 servers per page are tried, because style sheets share the limit of 16 (`MAX_CORS_HOSTS`).

## Not chosen

- A CSS mask: light fringes, no light text, and see above. It costs about as much as the filter.
- `clip-path`: changes what can be clicked. Rewriting the pixels: breaks `srcset` and zoom.
- Filling through smooth gradients, or shadows with less of their outline next to the fill: erased white products (mugs, AirPods, milk bottles).
- One pass for shadows and reflections: some shadows then reached into the object, failed the checks and stayed white, and others took a paw or metal parts with them.
- Not entering grainy pixels at all, or removing them afterwards: left white blocks in reflections, or took thin bars of white chairs. A limit for each single pixel instead of the average of 5×5 left white fringes.
- Finding labels with only one of the two ratios: lost the handles of scissors and gaps in cables, or triangles between the legs of chairs. Lower limits would save 4 more labels, and lose about 15 holes.
- A stricter fill (5×5 pixels, or only through gaps with sharp edges): saved a mug or two, and left white between the cables and tools of more than 20 images. Not filling narrow areas without the exact color, for the light side of white cables: changed 62 images by more than 0.2%, mostly by leaving white. Only behind a rim: 13. Only in images with few sharp edges: 18. With both conditions: 2, by less than 0.5%.
- Requiring a step of 32 levels at the edges behind a shadow, or a limit for how dark the shadow in a hole can be: the glow inside of a coil of aqua fiber stayed white. The step of 16 was right for at least 82% of the edges of all real holes.
- Requiring sharp edges behind reflections: left more white fringes.
- Analyzing more pixels than 512×256: takes 2-3 times as long, and the edges don't get better.
- Making black logos light if there is nothing else in the image: black pens and cables, small QR codes and barcodes look the same, and got the wrong color or were unreadable.
- Deciding by luminance or the brightest channel what dark text is: 8 of 4700 images changed, none clearly for the better.
- Making dark lines light that touch other shapes: they became dashed, and diagrams unreadable.
- Accepting a darker white than 250: 4 of 1464 images, and 3 of them became ragged.
- A soft white glow around faint edges: hid the bites too, but the user found it worse than a new shape.
- For white products, only filling through the exact color: left ragged white around the shadows in 110 of 1464 images. Looking for faces in all objects: white patches between dark cables and in dark products. Accepting less than 25% of other colors in a face: white strips between cables.
- Light objects with more sharp edges than 20% (30-55%): white patches in dark products.
- Still removing shadows of white objects if they don't touch a face or if they begin softly: took parts of the objects, e.g. the bottoms of milk bottles.
- A narrower outline left bites in plugs, and one with softer edges left gray smudges. Filling enclosed spots of 0.75% closed the handles of mugs. An outline only for white objects, not for all light ones: left the bites in a coiled cable and a PC case.
- Leaving out confirmed holes when filling enclosed spots: the handles in stacks of mugs were better, but plugs and bundles of white cables got black holes again. An outline that doesn't cross dark edges: no visible difference in 58 changed images.
- Counting only the visible pixels for white objects (thin colored rings with white inside count as white now, and keep their shadow): the side of a white charger vanished.
- Only the rule for the sides instead of the one for the corners: lost 80 of 1902 images, mostly products that fill a side.
- Finding text with `analyzeInk()`: counted the cables of lamps, and missed the titles of books.

## Known limits

- 9 of 96 generated black QR codes still lose their quiet zone, mostly those of 100 px with few modules and edges that are gray from scaling. Of dark gray ones (#3c3c3c), it's 39 of 96.
- If the displayed size isn't a whole number of pixels, or the image is tiny (100 px), a very sharp edge can get a faint light line of 1 px, mostly in Firefox: browsers round the positions of the image and of the filter differently.
- The shadow on the floor under a white product stays as a pale patch with a clean edge, on purpose (see the preference above). The model removes it.
- White products that hardly differ from the background anywhere can still lose parts, mostly those with little white around them, or if noise raises the tolerance to 6. In small images, thin parts like the legs of white chairs become thicker. Small loops can close, like the handles in stacks of mugs.
- An object that is half white and half dark, like a white microscope with a black tube, gets the rules for light objects only at some sizes. Kits with many thin wires keep white between them.
- One pale face or enough white in an image keeps the shadows of all objects in it.
- Found by reviewers with generated images, but not seen in real ones: a cable with a dark plug of more than 10% is taken for text, and gray lines with black arrowheads aren't. A pale product that is cut off by the border of the image looks the same as a background with two shades, and loses its face. Shadows with hard sides stay. A landscape with white at all four sides is cut out.
- Gray marks in the corners of an image stay visible as dots.
- Found by reviewers with generated images, but not seen in real ones: soft white highlights on glossy objects can become holes, pale parts with soft edges can become see-through like a reflection, and an even gray part that touches the shadow can vanish. Holes that continue as a long narrow slot stay white.
- Shadows between the legs of a chair, or with noise in small JPEGs, can stay white.
- White circles or labels printed on a product look the same as holes. Those far from the background stay white, and so do some holes. Labels with little text can still become dark, and loops of thin wire with a ragged outline stay white.
- Steep gray shadows, like the ones right under a connector, stay as light patches.
- If a parent element has `mix-blend-mode: multiply`, the image is dark. A site fix can set it to `normal`: about 70 rules in `dynamic-theme-fixes.config` do little else, so this could become a general rule. But a texture that is multiplied over a photo would hide it.
- Not covered: CSS backgrounds. SVG images stay, as they can be animated and have their own rules for the aspect ratio. They were 10 of 1333 cutouts.
- A filter makes the image a stacking context. A badge that comes before the image, without a `z-index`, would get behind the product. This happened for none of 314 images in 9 shops.
- An image isn't checked again after it got near the visible part, as for black lines.
- Firefox before version 113 has no `CompressionStream`, which the masks need, so nothing is cut out there.

## Measured (2026-12-27, 32 cores)

- 1464 images of 35 pages, mostly of shops: 692 have a cutout (white, or a color that the page may not have). On a search page of Amazon, 81 of 107 images, with all products of the first screens. On one for white cables, 80 of 105 (72 without the rule for the sides). On a search page of Walmart for folding chairs, 48 of 58.
- Chrome, page with 80 product photos, scrolled through once, 71 cut out: main thread 740 ms instead of 21 ms without Dark Reader, so 10 ms per cutout, once per image (5 ms with the masks and simpler rules before). Two thirds of it are the analysis. (Reflections, holes with shadows and white cables later made the analysis a quarter slower: 7.3 instead of 5.8 ms per image in Node.) The longest task took 40 ms. (Since then, the analysis runs in [workers](<Analyzing images before they are scrolled into view.md>), which leaves about 3 ms per cutout for the main thread.) Other threads take 2 ms more per image to draw it. The same with photos: 3 ms more per image, as most are rejected after a look at their border.
- Most time went into passes over all pixels. `grid.unfilled` has only those that the fill hasn't reached, which made the analysis a quarter faster. To check such a change, compare the arrays of the old and new version for all images: that found a wrong rule at the border.
- Scrolling 80 images with filters takes about as much CPU time as with masks: in Chrome 250 instead of 220-250 ms (170-200 ms without both), in Firefox 630-680 instead of 520-750 ms (290 ms). The frame rate stayed the same.
- Loops with closures over typed arrays are fast enough, but `Uint8Array.from(array, fn)` and `forEach()` over all pixels took 4 times as long.

## Changing the rules

Increase `IMAGE_ANALYSIS_VERSION`, as the results are stored: see [Remembering the analysis of images](<Remembering the analysis of images.md>).

`collect.mjs`, `decide.mjs` and `sheet.mjs` in `ai-notes/images` cover cutouts too (`decision === "cutout"`). `shops.txt` has the pages of the numbers above, and at its end four with many white products; 15 of the first 50 refused headless Chrome or had no images. Every looser rule looked good on the images that it was made for: compare all changed images with the previous version before keeping one (`decide.mjs` lists those with any changed pixel).

Use the pixels that the extension gets, as each way to scale an image gives others. In Chrome, images from other servers and those with more than 512×512 pixels go through `createImageBitmap()`, and the rest through `drawImage()`, also small ones with a `crossorigin` attribute, and SVGs. Firefox, and `data:` and `blob:` URLs in both, always use `drawImage()`. A limit that was right in Chrome left the reflection of a cable white in Firefox.

Hard cases, from Amazon: a black cable in a loop with a gray shadow (`QSFP DAC`), a coil of aqua fiber that glows onto the white inside (`AOC`), connectors with white labels and QR codes (`10Gtek`), [a white charger with white cables](https://www.amazon.com/dp/B0H2C5YVG5), [a white microscope with a black tube](https://www.amazon.com/dp/B0F92KT71B), and [Apple's white cable](https://m.media-amazon.com/images/I/41xNtWtAFyL._AC_SL1024_.jpg), which the rules for shadows and gaps erased almost completely. Amazon serves many of these as AVIF, which has other noise than JPEG. Search pages of Amazon sometimes give headless Chrome only a button to continue; then save them with SingleFile, and add their products to a corpus with `collect-saved.mjs`.

More ordinary products, e.g. cans, clothes, drives, books and Lego, are in the corpus `~/.cache/dr-images/amazon-saved` on xclank: 1075 files from 26 such pages. With the rules of 18bf1cdbcab2, `decide.mjs` finds a cutout for 891 of the files. They show 1010 photos (`id` in `images.json`), 56 of them in several sizes or formats. For 8 of these 56, only some of the files have a cutout.
