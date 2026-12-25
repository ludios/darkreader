import type {Theme} from '../../definitions';
import AsyncQueue from '../../utils/async-queue';
import {getSRGBLightness, parseColorWithCache} from '../../utils/color';
import {readResponseAsDataURL} from '../../utils/network';
import {isFirefox} from '../../utils/platform';
import {addReadyStateCompleteListener, createOptimizedTreeObserver, isReadyStateComplete} from '../utils/dom';
import {logInfo, logWarn} from '../utils/log';

import {getDataURL, loadImage, tryConvertDataURLToBlobSync} from './image';
import {analyzeInk, INK_CHANNELS, isOpaqueImage} from './ink-analysis';
import type {InkDetails} from './ink-analysis';
import {modifyForegroundColor} from './modify-colors';

// Black lines and text on a transparent background (diagrams, formulas, logos, icons) can't be seen
// on a dark page. The filters below make them light and hardly change other colors.

const INK_ATTR = 'data-darkreader-ink';
const ALL_INK = 'all';
// Standard deviations of the blur, in pixels
const INK_BLURS = [2.5, 5, 10, 20];
const MAX_THICKNESS_TO_BLUR = 1.25;

const SVG_NS = 'http://www.w3.org/2000/svg';

function createSVGElement(tagName: string, attributes: Record<string, string | number>, children: Element[] = []) {
    const element = document.createElementNS(SVG_NS, tagName);
    Object.entries(attributes).forEach(([name, value]) => element.setAttribute(name, String(value)));
    element.append(...children);
    return element;
}

function createInkFilter(name: string, theme: Theme, blur?: number) {
    const {r, g, b} = parseColorWithCache(modifyForegroundColor({r: 0, g: 0, b: 0}, theme, false))!;
    // Adds the text color, multiplied by blackness, to the original color
    const lighteningMatrix = [r, g, b].map((channel) => {
        const max = channel / 255;
        return [...INK_CHANNELS.map(({weight}) => -weight * max), 0, max].join(' ');
    }).concat('0 0 0 0 1').join(' ');
    const alphaMatrix = (row: string) => `0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 ${row}`;

    const primitives = [
        createSVGElement('feColorMatrix', {in: 'SourceGraphic', values: '1 0 0 0 0 0 1 0 0 0 0 0 1 0 0 0 0 0 0 1', result: 'opaque'}),
        createSVGElement('feComponentTransfer', {}, INK_CHANNELS.map(({amplitude}, i) => {
            return createSVGElement(['feFuncR', 'feFuncG', 'feFuncB'][i], {type: 'gamma', amplitude, exponent: 2});
        })),
        createSVGElement('feColorMatrix', {values: lighteningMatrix}),
        createSVGElement('feComposite', {in2: 'opaque', operator: 'arithmetic', k2: 1, k3: 1, result: 'light'}),
    ];
    if (blur) {
        // Only the ink that has mostly transparent pixels around becomes light. So text in a box stays dark,
        // while a big black shape gets a light edge. Light pixels around count twice, as opaque and as light.
        primitives.push(
            createSVGElement('feColorMatrix', {in: 'opaque', values: alphaMatrix('0.7 0.7 0.7 0 0')}),
            createSVGElement('feComposite', {in2: 'SourceAlpha', operator: 'in'}),
            createSVGElement('feComposite', {in2: 'SourceAlpha', operator: 'arithmetic', k2: 0.5, k3: 0.5}),
            createSVGElement('feGaussianBlur', {stdDeviation: blur}),
            createSVGElement('feColorMatrix', {values: alphaMatrix('0 0 0 -20 9'), result: 'surroundings'}),
            createSVGElement('feComposite', {in: 'light', in2: 'surroundings', operator: 'in'}),
            createSVGElement('feComposite', {in2: 'opaque', operator: 'over'}),
        );
    }
    primitives.push(createSVGElement('feComposite', {in2: 'SourceAlpha', operator: 'in'}));

    return createSVGElement('filter', {
        'id': `darkreader-ink-${name}`,
        'color-interpolation-filters': 'sRGB',
        'x': 0,
        'y': 0,
        'width': 1,
        'height': 1,
    }, primitives);
}

function createInkFilters(theme: Theme) {
    const names = [ALL_INK, ...INK_BLURS.map(String)];
    const style = createSVGElement('style', {class: 'darkreader', media: 'screen'});
    style.textContent = [
        // The filter would take a shadow for ink. A background is often a light checkerboard
        `[${INK_ATTR}] {`,
        '    background: none !important;',
        '    box-shadow: none !important;',
        '}',
        // Overrides "filter: none" of the page, but no "filter: none !important" of a site fix
        ...names.map((name) => `:where([${INK_ATTR}="${name}"]) { filter: url("#darkreader-ink-${name}") !important; }`),
    ].join('\n');
    return [
        style,
        createInkFilter(ALL_INK, theme),
        ...INK_BLURS.map((blur) => createInkFilter(String(blur), theme, blur)),
    ];
}

// Firefox doesn't display an image if its filter doesn't exist or isn't rendered. So the rules are together
// with the filters in one element, which is never hidden, and can't be in the head. It isn't in the body
// either, as a page can replace that, or save its content (e.g. a text editor).
function createInkFiltersContainer(theme: Theme) {
    const svg = createSVGElement('svg', {'class': 'darkreader darkreader--ink', 'aria-hidden': 'true'}) as SVGSVGElement;
    const styles = {display: 'block', position: 'absolute', width: '0', height: '0', visibility: 'visible'};
    Object.entries(styles).forEach(([property, value]) => svg.style.setProperty(property, value, 'important'));
    svg.append(...createInkFilters(theme));
    return svg;
}

let currentTheme: Theme | null = null;

interface WatchedRoot {
    filters: SVGSVGElement | null;
    observer: {disconnect(): void};
}

const watchedRoots = new Map<Document | ShadowRoot, WatchedRoot>();

function insertInkFilters(image: HTMLImageElement) {
    const root = image.getRootNode() as Document | ShadowRoot;
    const watched = watchedRoots.get(root);
    if (!watched) {
        return;
    }
    if (!watched.filters) {
        watched.filters = createInkFiltersContainer(currentTheme!);
    }
    if (!root.contains(watched.filters)) {
        (root instanceof Document ? root.documentElement : root).append(watched.filters);
    }
}

let canvas: HTMLCanvasElement | null = null;

// Throws an error if the image is from another origin
function readInk(image: HTMLImageElement | ImageBitmap, width: number, height: number): InkDetails | null {
    canvas = canvas ?? document.createElement('canvas');
    // This also clears the canvas
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', {willReadFrequently: true})!;
    context.imageSmoothingQuality = 'medium';
    try {
        context.drawImage(image, 0, 0, width, height);
        return analyzeInk(context.getImageData(0, 0, width, height).data, width, height);
    } catch (err) {
        canvas = null;
        throw err;
    }
}

const analysisQueue = new AsyncQueue();
const inkCache = new Map<string, Promise<InkDetails | null>>();
const originsAllowingCORS = new Map<string, Promise<boolean>>();

function readInkWhenIdle(image: HTMLImageElement | ImageBitmap, width: number, height: number) {
    return new Promise<InkDetails | null>((resolve, reject) => {
        analysisQueue.addTask(() => {
            try {
                resolve(readInk(image, width, height));
            } catch (err) {
                reject(err);
            } finally {
                if (!(image instanceof HTMLImageElement)) {
                    image.close();
                }
            }
        });
    });
}

// The browser takes the image from its cache, if the server allows other origins to read it. Otherwise
// an error is logged to the page's console, so an origin that doesn't allow it isn't asked again.
async function loadWithCORS<T>(origin: string, load: () => Promise<T>): Promise<T | null> {
    const isAllowed = originsAllowingCORS.get(origin);
    if (isAllowed && !await isAllowed) {
        return null;
    }
    const loading = load();
    if (!isAllowed) {
        originsAllowingCORS.set(origin, loading.then(() => true, () => false));
    }
    return await loading.catch(() => null);
}

const jpegRegex = /\.jpe?g$/i;
// Also "/svg/ID", as in the formulas of Wikipedia
const svgRegex = /[./]svg(\/[^.]*)?$/i;

function matchesPath(url: string, regex: RegExp) {
    return regex.test(url.split(/[?#]/, 1)[0]);
}

const MAX_LOADING_IMAGES_COUNT = 16;
let loadingImagesCount = 0;
const waitingImages: Array<() => void> = [];

// Loading hundreds of images at once would block the page
async function waitForOtherImages<T>(load: () => Promise<T>) {
    if (loadingImagesCount >= MAX_LOADING_IMAGES_COUNT) {
        await new Promise<void>((resolve) => waitingImages.push(resolve));
    }
    loadingImagesCount++;
    try {
        return await load();
    } finally {
        loadingImagesCount--;
        waitingImages.shift()?.();
    }
}

const HEADER_SIZE = 4096;

// Returns null if the image is opaque
async function loadReadableImage(url: string, width: number, height: number) {
    const {origin} = new URL(url);
    const response = await loadWithCORS(origin, () => fetch(url, {cache: 'force-cache'}));
    const blob = response?.ok ? await response.blob() : tryConvertDataURLToBlobSync(await getDataURL(url))!;
    if (isOpaqueImage(new Uint8Array(await blob.slice(0, HEADER_SIZE).arrayBuffer()))) {
        return null;
    }
    if (blob.type.startsWith('image/svg')) {
        return await loadImage(await readResponseAsDataURL(new Response(blob)));
    }
    // This decodes the image without blocking the page
    return await createImageBitmap(blob, {resizeWidth: width, resizeHeight: height, resizeQuality: 'medium'});
}

const MAX_ANALYSIS_PIXELS_COUNT = 512 * 256;
const MAX_SYNC_DECODING_PIXELS_COUNT = 512 * 512;

async function loadInk(image: HTMLImageElement, url: string) {
    const pixelsCount = image.naturalWidth * image.naturalHeight;
    const scale = Math.min(1, Math.sqrt(MAX_ANALYSIS_PIXELS_COUNT / pixelsCount));
    const width = Math.max(1, Math.round(image.naturalWidth * scale));
    const height = Math.max(1, Math.round(image.naturalHeight * scale));

    const {origin, protocol} = new URL(url);
    const isLocal = protocol === 'data:' || protocol === 'blob:';
    const isReadable = origin === location.origin || image.crossOrigin != null;
    const isVector = matchesPath(url, svgRegex);
    // Drawing the displayed image decodes it again, which would block the page if the image is large
    const isFast = pixelsCount <= MAX_SYNC_DECODING_PIXELS_COUNT || isVector;
    try {
        // In Firefox, extensions can read all displayed images, while fetching an image downloads it again
        if (isLocal || isFirefox || (isReadable && isFast)) {
            const ink = await readInkWhenIdle(image, width, height);
            // Otherwise another image could be loaded while waiting
            if (image.currentSrc === url) {
                return ink;
            }
        } else if (isVector) {
            const copy = await waitForOtherImages(() => loadWithCORS(origin, () => loadImage(url, 'anonymous')));
            if (copy) {
                return await readInkWhenIdle(copy, width, height);
            }
        }
    } catch (err) {
        // If an SVG image contains HTML, Chrome can only read it from a data URL
        logInfo(`Unable to read the image ${url}`, err);
    }

    const readableImage = await waitForOtherImages(() => loadReadableImage(url, width, height));
    return readableImage && await readInkWhenIdle(readableImage, width, height);
}

function getInk(image: HTMLImageElement, url: string) {
    let ink = inkCache.get(url);
    if (!ink) {
        ink = loadInk(image, url).catch((err) => {
            logWarn(`Unable to analyze the image ${url}`, err);
            return null;
        });
        if (!url.startsWith('data:')) {
            inkCache.set(url, ink);
        }
    }
    return ink;
}

interface Surroundings {
    // Whether black can't be seen
    isDark: boolean;
    isInverted: boolean;
    // The nearest element that has a background, and hides what is behind it
    surface: Element | null;
}

const MAX_DARK_LIGHTNESS = 0.3;

function getSurroundings(element: Element | null, cache: Map<Element, Surroundings>): Surroundings {
    if (!element) {
        return {isDark: true, isInverted: false, surface: null};
    }
    let surroundings = cache.get(element);
    if (!surroundings) {
        const {backgroundColor, backgroundImage, backgroundSize, filter} = getComputedStyle(element);
        const parent = element.assignedSlot ?? element.parentElement ?? (element.getRootNode() as ShadowRoot).host;
        let {isDark, isInverted, surface} = getSurroundings(parent, cache);
        if (parent !== element.parentElement) {
            surface = null;
        }
        const color = parseColorWithCache(backgroundColor);
        if (color && (color.a ?? 1) > 0.5) {
            // The background of an image is removed together with its black
            surface = element.localName === 'img' ? surface : element;
            isDark = getSRGBLightness(color.r, color.g, color.b) < MAX_DARK_LIGHTNESS;
        }
        if (backgroundSize === 'cover' && backgroundImage.includes('url(')) {
            isDark = false;
        }
        isInverted = isInverted || filter.includes('invert(');
        surroundings = {isDark, isInverted, surface};
        cache.set(element, surroundings);
    }
    return surroundings;
}

const MIN_BACKDROP_SIZE = 64;

interface Backdrop {
    element: Element;
    rect: DOMRect;
}

function getBackdrops(root: ParentNode): Backdrop[] {
    return Array.from(root.querySelectorAll('img, video, canvas'))
        .map((element) => ({element, rect: element.getBoundingClientRect()}))
        .filter(({rect}) => rect.width >= MIN_BACKDROP_SIZE && rect.height >= MIN_BACKDROP_SIZE);
}

// Black has a meaning on top of another image, e.g. for a chess piece on a board or a mark on a map
function isInsideBackdrop({left, top, width, height}: DOMRect, surface: Element | null, backdrops: Backdrop[]) {
    const x = left + width / 2;
    const y = top + height / 2;
    return backdrops.some(({element, rect}) => {
        return rect.width * rect.height > 2 * width * height &&
            x > rect.left && x < rect.right && y > rect.top && y < rect.bottom &&
            (!surface || surface.contains(element));
    });
}

function shouldIgnoreImage(image: HTMLImageElement) {
    // An image that has a filter is changed by the page or by a site fix
    return !image.currentSrc || matchesPath(image.currentSrc, jpegRegex) || getComputedStyle(image).filter !== 'none';
}

function getInkFilterName({hasLightNeighbors, lineThickness}: InkDetails, imageWidth: number) {
    if (!hasLightNeighbors) {
        return ALL_INK;
    }
    const thickness = lineThickness * imageWidth;
    return String(INK_BLURS.find((blur) => thickness <= blur * MAX_THICKNESS_TO_BLUR) ?? INK_BLURS.at(-1));
}

function onImagesVisible(entries: IntersectionObserverEntry[], observer: IntersectionObserver) {
    const surroundingsCache = new Map<Element, Surroundings>();
    const backdropsCache = new Map<Node, Backdrop[]>();
    entries.filter(({isIntersecting}) => isIntersecting).forEach(({target}) => {
        observer.unobserve(target);
        const image = target as HTMLImageElement;
        const url = image.currentSrc;
        if (shouldIgnoreImage(image)) {
            return;
        }

        const {isDark, isInverted, surface} = getSurroundings(image, surroundingsCache);
        if (!isDark && !isReadyStateComplete()) {
            // The style that makes the background dark can still be loading
            addReadyStateCompleteListener(() => visibilityObserver?.observe(image));
        }
        if (!isDark || isInverted) {
            return;
        }

        const root = image.getRootNode() as Document | ShadowRoot;
        if (!backdropsCache.has(root)) {
            backdropsCache.set(root, getBackdrops(root));
        }
        const rect = image.getBoundingClientRect();
        if (isInsideBackdrop(rect, surface, backdropsCache.get(root)!)) {
            return;
        }

        getInk(image, url).then((ink) => {
            // The theme could be removed while waiting
            if (ink && image.currentSrc === url && observer === visibilityObserver) {
                // The element can be wider than the image ("object-fit: contain")
                const imageWidth = Math.min(rect.width, rect.height * image.naturalWidth / image.naturalHeight);
                image.setAttribute(INK_ATTR, getInkFilterName(ink, imageWidth));
                insertInkFilters(image);
            }
        });
    });
}

let visibilityObserver: IntersectionObserver | null = null;
let watchedURLs = new WeakMap<HTMLImageElement, string>();

function watchImage(image: HTMLImageElement) {
    const isLoaded = image.complete && image.naturalWidth > 2 && image.naturalHeight > 2;
    if (!visibilityObserver || !isLoaded) {
        return;
    }
    if (watchedURLs.get(image) !== image.currentSrc) {
        watchedURLs.set(image, image.currentSrc);
        image.removeAttribute(INK_ATTR);
        // An observer only reports the elements that it doesn't know
        visibilityObserver.unobserve(image);
        visibilityObserver.observe(image);
    } else if (image.hasAttribute(INK_ATTR)) {
        // The image could be moved from another root, or inserted again by a page that removed everything
        insertInkFilters(image);
    }
}

function onLoad({target}: Event) {
    if (target instanceof HTMLImageElement) {
        watchImage(target);
    }
}

function watchImagesInside(node: Element | Document | ShadowRoot) {
    if (node instanceof HTMLImageElement) {
        watchImage(node);
    } else {
        node.querySelectorAll('img').forEach((image) => watchImage(image));
    }
}

export function watchForImages(root: Document | ShadowRoot): void {
    if (currentTheme?.mode !== 1) {
        return;
    }
    if (!visibilityObserver) {
        visibilityObserver = new IntersectionObserver(onImagesVisible, {rootMargin: '100%'});
    }
    if (!watchedRoots.has(root)) {
        root.addEventListener('load', onLoad, true);
        // There is no event for an image that was loaded before it was inserted
        const observer = createOptimizedTreeObserver(root, {
            onMinorMutations: (_root, {additions}) => additions.forEach((node) => watchImagesInside(node)),
            onHugeMutations: () => watchImagesInside(root),
        });
        watchedRoots.set(root, {filters: null, observer});
    }
    watchImagesInside(root);
}

export function updateImageInkTheme(theme: Theme): void {
    currentTheme = theme;
    if (theme.mode !== 1) {
        removeImageInk();
    }
    watchedRoots.forEach(({filters}) => filters?.replaceChildren(...createInkFilters(theme)));
}

function stopWatchingRoot(root: Document | ShadowRoot) {
    watchedRoots.get(root)!.observer.disconnect();
    root.removeEventListener('load', onLoad, true);
}

export function removeImageInkInRoot(root: Document | ShadowRoot): void {
    if (watchedRoots.has(root)) {
        stopWatchingRoot(root);
        watchedRoots.get(root)!.filters?.remove();
        watchedRoots.delete(root);
        root.querySelectorAll(`[${INK_ATTR}]`).forEach((image) => {
            image.removeAttribute(INK_ATTR);
            watchedURLs.delete(image as HTMLImageElement);
        });
    }
}

export function stopWatchingForImages(): void {
    watchedRoots.forEach((_, root) => stopWatchingRoot(root));
    watchedRoots.clear();
    visibilityObserver?.disconnect();
    visibilityObserver = null;
    watchedURLs = new WeakMap();
    analysisQueue.stop();
    waitingImages.splice(0);
    inkCache.clear();
    originsAllowingCORS.clear();
    canvas = null;
}

export function removeImageInk(): void {
    watchedRoots.forEach((_, root) => removeImageInkInRoot(root));
    stopWatchingForImages();
}
