# Finding the edges of pale products with a model

White products on white (cables, mugs, chargers) get a rough white outline from [the pixel analysis](<Hiding the white around products.md>), as nothing in the pixels tells where they end. The user found the thick white rim of cables "a bit hideous" and asked for a model that runs on an RTX 4090 with WebGPU. The option "Precise edges of pale products" (`refineImageCutouts`, off by default, in the builds for Chromium MV3 and Firefox) uses one.

## How it works

- `analyzeCutout()` reports `isLight`, which is a third of the cut-out images of shops and a tenth of ordinary products. Only these use the model. The first cutout is shown at once, and the better one replaces it (`refineImage()` in `image-ink.ts`). Both are stored for later visits, each under its own key, so turning the option off brings back the first ones.
- The content script sends the pixels that it has analyzed (at most 512×256) to the background page, which opens the offscreen document (`src/offscreen`) and relays them. Firefox has no offscreen documents, so there the same script runs as a worker of the background page. The mask is as good as from the whole image (0.7% of the pixels differ), so nothing is downloaded again. The document closes itself after a minute, which frees the graphics memory. In Firefox, the background page ends the worker after a minute instead, which takes the extension's process from 1.3 GB back to 160 MB and frees the graphics memory.
- If a larger version of an image replaces a small one, as on eBay, the edges from the model stay until the larger one is refined too. Otherwise the rough outline came back in between.
- The model is BEN3 in ONNX Runtime Web. It's downloaded once (432 MB, checked with SHA-256) from its official repository, or from the user's mirror on ludios.org if that fails, and kept in the Cache API of the extension.
- `applyObjectMask()` combines both: the model decides about edges, holes and shadows. It misses badges ("6 Pack"), discs behind products, text and glowing lights, so what it misses stays if it's colorful or full of edges, a separate object, a large even surface in a frame (a whiteboard), or if the mask cuts through a smooth surface. Where the analysis sees background, the model has to be sure (75% and more), or there is gray haze between thin prongs. Closed areas are an exception:
- The mask is often unsure about the shiny sides of plugs, which got gray and black blotches. So a closed area with the color of the background stays as a whole if its mask is at least 64 on average (`MIN_CLOSED_AREA_MASK`). Below that, only the parts that the model sees stay. Of 662 light images, 54 changed by more than 0.1%, nearly all photos for the better. A slot in a hang tab, a gap below a coil, a line drawing and some charts got worse.

## Traps

- The file of BEN3 declares an input of 1024×1024, but calculates everything from the real size. So `object-model.ts` overwrites the two numbers in the file (`INPUT_SIZE_OFFSETS`, only right for this file). With 512, it's faster and small chairs stay. The masks have 1024×1024 anyway.
- It returns three masks with scores. The one with the best score often leaves out products at the side, so the maximum of all is used.
- `wasmPaths` must be `{wasm: url}`. With a prefix, ONNX Runtime looks for an `.mjs` file that the bundle doesn't need, and fails.
- `ort.jspi.bundle.min.mjs` needs JSPI, i.e. Chrome 137 or Firefox 153. (The Base64 functions for the messages need Chrome 140.) Without it, the popup hides the option, and nothing is downloaded. The runtime adds 4.4 MB to the zip and to the xpi. It ignores `env.webgpu.adapter`, and asks for the fastest graphics card itself. The build fails if `node_modules/onnxruntime-web` is missing. The zip and the xpi don't have the licenses of the runtime and of the libraries in it (MIT, Apache, BSD), which whoever publishes it would have to add.
- Chrome on Linux with NVIDIA has WebGPU by default only since 147, on Wayland with a recent driver. Otherwise, `chrome://flags/#enable-unsafe-webgpu`. Firefox 162 has it by default on Windows and macOS, but on Linux only with `dom.webgpu.enabled` (then the popup says so). Headless Firefox also needed `gfx.webgpu.ignore-blocklist` here. Without WebGPU, or if the download fails, a page keeps the first cutouts until it's reloaded or the option is turned off and on. If only one image or message fails, e.g. as the browser stopped the service worker during a download of more than 5 minutes, the page continues with the others.
- Turning the option off doesn't delete the model.
- The option is only in the new design of the popup, like the other options for images. That design is on by default now, but profiles that have saved any settings before keep the value that they stored, which is mostly the old design.

## Models

Tested on the hardest 13 to 322 images, on the CPU:

- [BEN3](https://huggingface.co/PramaLLC/BEN3) (December 2026, MIT, its encoder under the DINOv3 license, which forbids e.g. military uses): the best. The rules restore more than 10% of the image in 19 of 322 images, and in 45 with BiRefNet.
- [BiRefNet lite 512](https://huggingface.co/Lucifer53/birefnet-lite-512-webgpu) (98 MB, MIT): 1.8 times as fast here, but lost whole adapters, AirPods, notebooks, small chairs and the middle of cables. Its repository is small and new.
- [S3OD](https://huggingface.co/okupyn/s3od): like BEN3 with rougher edges. RMBG 2 (not for commercial use), BiRefNet V2, Finegrain, InSPyReNet, Lucida, Lumen, IS-Net: lost adapters or cables.
- SAM and EdgeTAM need a prompt for each object. RMBG 3 is a generative model that takes seconds.
- The best published fp16 files of BEN3 (216 MB) have a fixed size of 1024 or only the mask with the best score. An own file with fp16 weights, the size 512 and the maximum would halve the download, but somebody has to host it. An int8 file was blotchy with WebGPU, though fine on the CPU.

## Measured

- Radeon 610M (integrated, 2 compute units): 4.6 s per image in Chrome 159, 4.9 s in Firefox 162. The 17 test images look the same in both. Nobody has measured it on an RTX 4090.
- The analysis with a mask takes about 30 ms in Node, not more than without.

## Not chosen

Compare all images before you change a rule: each looked good on those that it was made for.

- More rules, made for BiRefNet: keeping gray parts with few edges, holes with texture, and whole objects of which a part was kept. With BEN3, they brought back the shadows on the floor, and filled holes in coils, scissors and circuit boards.
- Trusting the model less where the analysis sees something: jagged edges and gray haze.
- Keeping small even surfaces too: filled holes between the legs of chairs and in handles of mugs.
- Using the model for all products: the others already have precise edges, and it misses more there (labels, text, black parts).
- Soft edges for what the model has missed and the analysis keeps: looks the same.
- For the blotches: a steeper curve for the mask (changed the edges in 640 of 662 images), keeping what is visible where the mask is unsure and flat (shadows on the floor came back as white patches), `keep()` for closed areas (it spreads by 8 pixels, which left white octagons in charts), only treating areas as a whole of which 30% is unsure (left blotches), averaging only the inside of an area (another plug turned black), and hiding all of an area below the limit (cleaner charts, but black slits in chargers and cables).
- Using the model only for images near the view: they are ready before one scrolls to them this way. After a jump, those in view wait for the ones before.
- Running it in the page or in a worker of the page: every site would load it again, and pages can block it.
- A frame in Firefox's background page, with the same messages as in Chrome: after its removal, the graphics memory stayed in use until the device was destroyed, and 1.2 GB of main memory for the 5 minutes that were measured. Loading the model also blocked the background page for 0.3 s.

## Known limits

- White book covers without an edge keep only the parts around text.
- A pale strip that the model misses between a line in the product and the border of the image vanishes, as at the right side of one wall calendar.
- Fur and feathers keep some white between them, and a few shadows with sharp edges stay.
- A shape far around the product that the analysis kept, like a large soft shadow around a shoe, stays, because it could be a disc.
- Videos, CSS backgrounds and SVGs aren't covered, as for all cutouts.

## Repeating the comparison

`~/.cache/dr-images` has the images. Run `analyzeCutout()` in Node (strip the types, remove the imports), once without and once with a mask from `onnxruntime` in Python (RGB / 255, no other normalization, 512×512, maximum of the three masks, scaled to the size of the analysis), and look at all images that change. Puppeteer can't open Firefox's extension pages, so test there with a copy of the built extension in which `refineImageCutouts` is on by default. Tests with a real graphics card need headless Chrome with `--enable-unsafe-webgpu --enable-features=Vulkan --ignore-gpu-blocklist --use-angle=vulkan`.
