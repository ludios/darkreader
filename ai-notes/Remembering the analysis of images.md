# Remembering the analysis of images

The results for `<img>`s ([black lines](<Making black lines in images light.md>), [white around products](<Hiding the white around products.md>), or nothing) are kept for later visits, also after a restart. `src/background/image-cache.ts` stores them in the IndexedDB of the extension, `src/inject/dynamic-theme/image-cache.ts` asks for them, and `readOrLoadAnalysis()` in `image-ink.ts` decides what is worth storing. `refineAnalysis()` stores the cutouts [of the model](<Finding the edges of pale products with a model.md>) in addition, with " refined" at the end of the key.

**After a change of the analysis, increase `IMAGE_ANALYSIS_VERSION`** in `image-analysis.ts`, also if the change is in how `image-ink.ts` reads the pixels, or how `src/background/image-cache.ts` stores the results. `tests/unit/inject/image-analysis.tests.ts` fails after every change of `image-analysis.ts`, `cutout-analysis.ts`, `ink-analysis.ts`, `object-model.ts` and `png.ts`, as a reminder, but not for `image-ink.ts`; if the results stay the same (comments, speed), only update its hash.

## How it works

- A hash table on disk: each record is a bucket of up to 8 images, a `Map` from the hash of an image to its result. A new image pushes out the oldest one of its bucket, so nothing has to be counted, indexed or cleaned up. 62500 buckets hold 500000 images.
- The key is the URL with the size of the image, as 53 bits of its SHA-256. So the database doesn't contain URLs, but whoever has it can check if it contains a certain one.
- Private windows neither read nor write. Not stored: images without an `http(s)` URL, failures (also if only the header couldn't be read), JPEGs that weren't downloaded, and "nothing found" while the theme or the page doesn't allow cutouts.
- If a site puts another image with the same size at the same URL, the old result is used until it is pushed out. With a cutout, that looks broken: the new image can only be seen inside of the outline of the old object. (Two drawn graphs, as on a monitoring page, didn't get cutouts.) Reloading the page analyzes its images again and replaces the results, except inside of an `<iframe>`, which reports `navigate` (reload the frame itself), and if there is no new result to store. Tabs that the browser had unloaded are `back_forward` navigations, not reloads.
- Each version has its own database.

## Measured (2026-12-27)

- Masks of 550 cutouts from the pages of `pages.txt`, mean size: 6.2 KB as PNG of a canvas, 3.2 KB with a palette of 256 opacities, 1.3 KB with 16. Rounding the opacity up leaves no light rest (at most 2 of 255 levels), and even the worst cases look the same enlarged.
- That's 220 bytes per image for `pages.txt` and 490 for `shops.txt`, so 110-250 MB for 500000 images, plus about 10-20 MB. Filled with such data, the database had 120 MB in Chrome and 200 MB in Firefox. Right after many writes it can be larger, until the browser compacts it.
- When it's full, 99% of the latest 250000 images are still there, and 85% of the latest 500000.
- Reading 60 images takes 3 ms in Chrome, with the messages. If the service worker was asleep, 50 ms more for opening the database, so that starts together with the service worker. Writing 50 images takes 40-60 ms, not in the page.
- A page with 150 product photos, 14 changed ones in view: the last of them changed 30-45 ms after it was loaded instead of 240 ms in Chrome, and after 70-105 instead of 300-370 ms in Firefox. With a sleeping service worker, 70-80 ms. Main thread in Chrome: 90-125 instead of 300-335 ms. Distant images still wait for their turn, so the last of all 101 changed after 280-470 instead of 570 ms.

## Not chosen

- The site of the page in the key, as browsers do in their HTTP cache. Without it, a site could show an image of another site and measure how soon it changes, to know if it was seen before. With it, images that several sites show would be analyzed for each.
- A time limit for the lookup, in case that the database never answers: it always did, also in Firefox with IndexedDB or all cookies blocked, or with permanent private browsing, and in Chrome with all cookies blocked.
- One record per image with an index for the hash, which would forget exactly the oldest: 50% larger, as most images only need a few bytes, and the index and the record need 190.
- One database that is emptied for a new version: took 9 s for 500000 images in Chrome, and nothing can be read meanwhile. Deleting another database takes 7 ms.
- WebP for the masks: a canvas encodes them in 5 ms and about as small, but Firefox can add noise to it (`privacy.resistFingerprinting`).
- `chrome.storage.local`: works without the service worker, but only stores JSON, is limited to 10 MB without another permission, and has the settings. The IndexedDB of a content script belongs to the page.
- CSS backgrounds: their analysis in `image.ts` is quick, and most results need the data of the image anyway. `src/inject/cache.ts` keeps them in the `sessionStorage`.
