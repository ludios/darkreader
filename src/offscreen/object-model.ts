// BEN3 (MIT license; its encoder is a DINOv3 by Meta). It returns three masks, as it can be unclear what the object
// is. The best one often leaves out products at the side, so all of them are used
const MODEL_URL = 'https://huggingface.co/PramaLLC/BEN3/resolve/65375e59851e9ce58ca5033bfa44f4ff75aa00d5/ben3.onnx';
const FALLBACK_URL = 'https://ludios.org/mirror/huggingface/BEN3/ben3.onnx';
const MODEL_HASH = 'a8aee342cb7742e95cf1a3251201608e0978701c6ddc39598ca1b6fce7ccd4f3';
// Where the file contains the width and height of the input, 1024 as 80 08. It takes any multiple of 16. With 512,
// it's 4 times as fast and misses fewer small products
const INPUT_SIZE_OFFSETS = [431727263, 431727268];
const INPUT_SIZE = 512;
const CACHE_NAME = 'models';

// The parts of ONNX Runtime that are used here
interface Tensor {
    dims: number[];
    getData(): Promise<Float32Array>;
}

interface InferenceSession {
    run(inputs: {images: Tensor}): Promise<{masks: Tensor}>;
}

interface Runtime {
    env: {wasm: {wasmPaths: {wasm: string}; numThreads: number}};
    InferenceSession: {create(model: Uint8Array, options: {executionProviders: string[]; freeDimensionOverrides: Record<string, number>}): Promise<InferenceSession>};
    Tensor: new (type: 'float32', data: Float32Array, dimensions: number[]) => Tensor;
}

async function downloadModel(url: string) {
    const response = await fetch(url);
    if (!response.ok) {
        throw new Error(`Unable to load the model from ${url}: ${response.status}`);
    }
    const model = new Uint8Array(await response.arrayBuffer());
    if (new Uint8Array(await crypto.subtle.digest('SHA-256', model)).toHex() !== MODEL_HASH) {
        throw new Error(`${url} has another model`);
    }
    return model;
}

async function loadModel() {
    const cache = await caches.open(CACHE_NAME);
    const cached = await cache.match(MODEL_URL);
    if (cached) {
        return new Uint8Array(await cached.arrayBuffer());
    }
    const model = await downloadModel(MODEL_URL).catch((err) => {
        console.warn(err);
        return downloadModel(FALLBACK_URL);
    });
    try {
        for (const {url} of await cache.keys()) {
            await cache.delete(url);
        }
        await cache.put(MODEL_URL, new Response(model));
    } catch (err) {
        console.warn('Unable to store the model', err);
    }
    return model;
}

// A worker can't use chrome.runtime
const getURL = (file: string) => new URL(`../${file}`, location.href).href;

async function startModel() {
    const adapter = await navigator.gpu?.requestAdapter({powerPreference: 'high-performance'});
    if (!adapter || adapter.info.isFallbackAdapter) {
        throw new Error('There is no graphics card, or the browser can\'t use it');
    }
    if (!('Suspending' in WebAssembly)) {
        throw new Error('The browser is too old for the model');
    }
    const runtime: Runtime = await import(getURL('ort.jspi.bundle.min.mjs'));
    runtime.env.wasm.wasmPaths = {wasm: getURL('ort-wasm-simd-threaded.jspi.wasm')};
    runtime.env.wasm.numThreads = 1;
    const model = await loadModel();
    INPUT_SIZE_OFFSETS.forEach((offset) => model.set([0x80 | INPUT_SIZE % 128, INPUT_SIZE / 128], offset));
    const session = await runtime.InferenceSession.create(model, {executionProviders: ['webgpu'], freeDimensionOverrides: {batch: 1}});
    return {runtime, session};
}

let starting: ReturnType<typeof startModel> | null = null;

function resize(image: ImageData, width: number, height: number) {
    const source = new OffscreenCanvas(image.width, image.height);
    source.getContext('2d')!.putImageData(image, 0, 0);
    const context = new OffscreenCanvas(width, height).getContext('2d', {willReadFrequently: true})!;
    context.fillStyle = 'white';
    context.fillRect(0, 0, width, height);
    context.drawImage(source, 0, 0, width, height);
    return context.getImageData(0, 0, width, height);
}

async function runModel(image: ImageData) {
    starting = starting ?? startModel();
    const {runtime, session} = await starting;
    const {data} = resize(image, INPUT_SIZE, INPUT_SIZE);
    const pixelsCount = INPUT_SIZE ** 2;
    const input = new Float32Array(3 * pixelsCount);
    for (let i = 0; i < pixelsCount; i++) {
        for (let channel = 0; channel < 3; channel++) {
            input[channel * pixelsCount + i] = data[4 * i + channel] / 255;
        }
    }
    const {masks} = await session.run({images: new runtime.Tensor('float32', input, [1, 3, INPUT_SIZE, INPUT_SIZE])});
    const [, masksCount, height, width] = masks.dims;
    const values = await masks.getData();
    const mask = new ImageData(width, height);
    for (let i = 0; i < width * height; i++) {
        let max = 0;
        for (let n = 0; n < masksCount; n++) {
            max = Math.max(max, values[n * width * height + i]);
        }
        mask.data.fill(255 * max, 4 * i, 4 * i + 3);
        mask.data[4 * i + 3] = 255;
    }
    return resize(mask, image.width, image.height).data.filter((_, i) => i % 4 === 0) as unknown as Uint8Array;
}

/** Returns a mask of the object: 0-255 for each pixel */
export async function findObject(image: ImageData): Promise<Uint8Array> {
    try {
        return await runModel(image);
    } catch (err) {
        // The next time, the download could work, or the graphics card could be back
        starting = null;
        throw err;
    }
}
