# Analyzing images before they are scrolled into view

`<img>`s are analyzed for [black lines](<Making black lines in images light.md>) and for [the white around products](<Hiding the white around products.md>) within ten screens of the visible part, so they are already changed when the user gets there. The analysis runs in workers: `image-worker-pool.ts` starts them and decides how many, `image-worker.ts` is the worker, and `image-analysis.ts` is the work itself, which can also run in the page.

## How it works

- Two `IntersectionObserver`s in `image-ink.ts`. Within ten screens, an image is checked (is the page dark there, what is it on top of) and analyzed when the page has nothing else to do. Within one screen it's checked again, at once, as the page could have changed: on Reddit, a picture behind the image loaded later. The second check restores the image first, to see its own filter and background, and uses the first analysis, so nothing is drawn in between.
- Checks need the positions of all images, videos and canvases. So up to 50 distant images are checked at once, and then analyzed, up to one per worker at a time.
- At most 8 workers, or a quarter of `hardwareConcurrency`, which is half of the cores with two threads each. They end after 10 s without work, as each takes about 20 MB.
- If an analysis takes more than 100 ms (usually it's less than 40), other programs need the processor. Then the number of images at once is halved. Each faster one raises it again, by 1 per round. It starts at half of the maximum.
- The page still reads the pixels (`drawImage()`, `getImageData()`), or downloads the image and passes on an `ImageBitmap`. The worker returns plain data, with the masks of cutouts as data URLs.

## Traps

- A content script can't start a worker from a URL of the extension, only from `blob:` or `data:`. So `tasks/rollup-plugin-source.js` bundles the worker into a string. Upstream's `CONTRIBUTING.md` doesn't want changes of the build process.
- Pages can block such workers with `worker-src` or `script-src`. 7 of 100 popular pages do (Hacker News, GitHub, mozilla.org), but none of the shops. Both browsers report it with an `error` event of the worker, and Firefox throws an error if the page requires trusted types. So a worker gets its first image after it has sent a message. Without workers, the page analyzes one image at a time.
- In Firefox, a blocked worker also causes a `securitypolicyviolation` event with `blockedURI` `blob`, like a blocked image: look at `effectiveDirective`.
- With `privacy.resistFingerprinting`, Firefox returns noise from a canvas in a worker, for reading and for encoding, but not from one of the content script. So `src/utils/png.ts` writes the masks without a canvas. They are half as large as those of `toDataURL()`.
- `rootMargin` doesn't reach into scrollable elements and frames, but `scrollMargin` does, and counts for the document too. Both together add up: 1000% became 100 screens in Chrome, and 21 in Firefox.
- Chrome doesn't call observers in the order of their creation. So the near one only gets an image after the distant one has reported it.
- A tab in the background isn't drawn, so the observers report nothing and no image is analyzed there.

## Not chosen

- Slowing down when `requestIdleCallback()` is called late: it wasn't late on a machine with 2 busy cores, as the page itself had little to do.
- Workers in the background page, shared by all tabs (not tried): each image would be copied between processes, and Chrome stops the service worker when it's idle.
- More workers: 16 took as long as 8, with 1.5 times the CPU time. 4 need 0.83 s instead of 0.70 s for the page below, with a third less CPU time.
- Preferring near images in the queue of the workers: at most 8 short analyses are ahead of them.

## Known limits

- Images with `loading="lazy"` can only be analyzed once the browser has loaded them, in Chrome 1250 pixels ahead with a fast connection.
- Images from servers without CORS headers are downloaded a second time (Chrome), now also if the user never scrolls to them. The limits for JPEGs still count.
- CSS backgrounds are analyzed in the page, all at once, as before.
- Each frame has its own workers.

## Measured (2026-12-27, 32 threads, load 5-10)

`ai-notes/images/ahead.mjs` opens a page with 200 product photos of shops (131 are changed). "Before" is c6b91d58b138, with slightly simpler rules for cutouts. "Blocked" means that the page blocks workers. Median of 5 runs in Chrome 159, and of 3 for "blocked" and in Firefox 162:

| | Chrome before | after | 1 worker | blocked | Firefox before | after |
|---|---|---|---|---|---|---|
| Visible images changed after | 643 ms | 291 ms | 420 ms | 517 ms | 1926 ms | 373 ms |
| Changed without scrolling | 31 | 129 | 129 | 129 | 31 | 121 |
| ... the last one after | 907 ms | 896 ms | 2929 ms | 6008 ms | 2985 ms | 1222 ms |
| White after a jump for up to | 512 ms | 0 | 0 | 0 | 2873 ms | 0 |
| Main thread | 2449 ms | 374 ms | 380 ms | 2251 ms | | |
| Longest task | 54 ms | 10 ms | 10 ms | 50 ms | | |
| Workers | | 3319 ms | 1924 ms | | | |
| Frames in 3 s of scrolling, right after loading | 169 | 181 | 181 | 167 | 39 | 181 |

- Workers take more CPU time the more of them run: 1.25 s with 1, 1.4 with 2, 1.8 with 4, 2.7 with 8 (with simpler rules for cutouts).
- With 2 CPUs and 8 workers, 38-81 frames in 3 s without the rule for slow analyses, and 114-157 with it. The limit for such a machine is 1 worker, with 179-181 frames.
- A page with 2000 images that isn't scrolled: the main thread needs 1.4 s, or 2.0 s without the batches.
- 42 pages of shops with 3103 images, and 93 other pages with 3044: all images that had been changed before still are, and 195 more, mostly in carousels and in pages that scroll an element (Instacart, Newegg, Walmart, McMaster). After the later fixes, the shops were compared again (46 pages, 3364 images), also without a loss.
