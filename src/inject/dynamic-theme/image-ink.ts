import type {Theme} from '../../definitions';
import AsyncQueue from '../../utils/async-queue';
import {getSRGBLightness, parseColorWithCache} from '../../utils/color';
import type {RGBA} from '../../utils/color';
import {debounce} from '../../utils/debounce';
import {readResponseAsDataURL} from '../../utils/network';
import {isFirefox} from '../../utils/platform';
import {addReadyStateCompleteListener, createOptimizedTreeObserver, createSVGElement, isReadyStateComplete} from '../utils/dom';
import {logInfo, logWarn} from '../utils/log';

import {getDataURL, loadImage, tryConvertDataURLToBlobSync} from './image';
import {readBitmap} from './image-analysis';
import type {ImageAnalysis, ImageAnalysisRequest} from './image-analysis';
import {readImageAnalysis, storeImageAnalysis} from './image-cache';
import {areCutoutsAllowed, canHideFill, cleanCutouts, createCutoutElements, CUTOUT_ATTR, getCutoutFit, getCutoutId, hasFinalCutout, hasFrame, hasPadding, isSameFit, isWhite, waitForCutoutImages, watchForBlockedCutouts} from './image-cutout';
import type {CutoutFit} from './image-cutout';
import {canRefineCutouts, refineCutout, stopRefiningCutouts} from './image-model';
import {analyzeInWorker, getMaxTasksCount, stopImageWorkers} from './image-worker-pool';
import {INK_CHANNELS, isOpaqueImage, isStillImage} from './ink-analysis';
import type {InkDetails} from './ink-analysis';
import {modifyForegroundColor} from './modify-colors';

// Black lines and text on a transparent background (diagrams, formulas, logos, icons) can't be seen
// on a dark page. The filters below make them light and hardly change other colors.

const INK_ATTR = 'data-darkreader-ink';
const ALL_INK = 'all';
// Standard deviations of the blur, in pixels
const INK_BLURS = [2.5, 5, 10, 20];
const MAX_THICKNESS_TO_BLUR = 1.25;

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

function canChangeImages(theme: Theme) {
    return theme.mode === 1 && (theme.correctDiagrams || theme.replaceImageBackgrounds);
}

interface WatchedRoot {
    filters: SVGSVGElement | null;
    // Resolved when the filter can be used
    cutouts: Map<string, Promise<void>>;
    observer: {disconnect(): void};
}

const watchedRoots = new Map<Document | ShadowRoot, WatchedRoot>();

function insertInkFilters(image: HTMLImageElement): WatchedRoot | null {
    const root = image.getRootNode() as Document | ShadowRoot;
    const watched = watchedRoots.get(root);
    if (!watched) {
        return null;
    }
    if (!watched.filters) {
        // Those of a previous version of the extension have the same IDs
        root.querySelectorAll('.darkreader--ink').forEach((filters) => filters.remove());
        watched.filters = createInkFiltersContainer(currentTheme!);
    }
    if (!root.contains(watched.filters)) {
        (root instanceof Document ? root.documentElement : root).append(watched.filters);
    }
    return watched;
}

async function insertCutoutFilter(image: HTMLImageElement, id: string) {
    const watched = insertInkFilters(image);
    if (watched && !watched.cutouts.has(id)) {
        const elements = createCutoutElements(id, currentTheme!);
        watched.cutouts.set(id, waitForCutoutImages(elements));
        watched.filters!.append(...elements);
    }
    await watched?.cutouts.get(id);
}

function removeCutouts() {
    watchedRoots.forEach(({cutouts}, root) => {
        cutouts.clear();
        root.querySelectorAll(`[${CUTOUT_ATTR}]`).forEach((image) => image.removeAttribute(CUTOUT_ATTR));
    });
}

let canvas: HTMLCanvasElement | null = null;

// Throws an error if the canvas can't be read, as the image is from another origin
function readPixels(image: HTMLImageElement, width: number, height: number) {
    canvas = canvas ?? document.createElement('canvas');
    // This also clears the canvas
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', {willReadFrequently: true})!;
    context.imageSmoothingQuality = 'medium';
    try {
        context.drawImage(image, 0, 0, width, height);
        return context.getImageData(0, 0, width, height);
    } catch (err) {
        canvas = null;
        throw err;
    }
}

const readingQueue = new AsyncQueue();
const analysisCache = new Map<string, Promise<ImageAnalysis | null>>();
// Data URLs would take too much memory as keys
let dataURLAnalyses = new WeakMap<HTMLImageElement, {url: string; analysis: Promise<ImageAnalysis | null>}>();
const originsAllowingCORS = new Map<string, Promise<boolean>>();

async function readElement(image: HTMLImageElement, width: number, height: number) {
    const url = image.currentSrc;
    return await new Promise<ImageData>((resolve, reject) => {
        readingQueue.addTask(() => {
            try {
                if (image.currentSrc !== url) {
                    throw new Error('Another image was loaded');
                }
                resolve(readPixels(image, width, height));
            } catch (err) {
                reject(err);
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

async function readHeader(response: Response) {
    const reader = response.body!.getReader();
    const header: number[] = [];
    while (header.length < HEADER_SIZE) {
        const {done, value} = await reader.read();
        if (done) {
            break;
        }
        header.push(...value.subarray(0, HEADER_SIZE));
    }
    // Firefox could be downloading the image again
    reader.cancel();
    return new Uint8Array(header);
}

// A cutout would fit only one of the frames, and an SVG could be animated too
async function isStill(url: string) {
    if (matchesPath(url, jpegRegex)) {
        return true;
    }
    const response = url.startsWith('data:') ? new Response(tryConvertDataURLToBlobSync(url)) : await fetch(url, {cache: 'force-cache'});
    if (!response.ok) {
        throw new Error(`Unable to load ${url}: ${response.status}`);
    }
    return isStillImage(await readHeader(response));
}

const MAX_CUTOUT_PIXELS_COUNT = isFirefox ? 1024 ** 2 : 2048 ** 2;

// There is no ink in an opaque image, but an object could be cut out
function canUseOpaqueImage(pixelsCount: number) {
    return pixelsCount <= MAX_CUTOUT_PIXELS_COUNT && areCutoutsAllowed(currentTheme!);
}

const MAX_SAMPLES_COUNT = 8;
const MAX_SAMPLED_ORIGINS_COUNT = 4;
const downloadedSamples = new Map<string, Array<Promise<ImageAnalysis | null>>>();

function hasWhiteAround(analysis: ImageAnalysis | null) {
    return Boolean(analysis?.cutout && isWhite(analysis.cutout.fill));
}

function addDownloadedSample(origin: string, analysis: Promise<ImageAnalysis | null>) {
    downloadedSamples.set(origin, [...downloadedSamples.get(origin) ?? [], analysis]);
}

// The background page downloads the image again, which isn't worth it for a site that only has photos
async function shouldDownloadJPEG(url: string, origin: string) {
    const samples = downloadedSamples.get(origin) ?? [];
    // This is the analysis that waits for the download. It's gone if the theme was removed
    const analysis = analysisCache.get(url);
    if (!analysis || (samples.length === 0 && downloadedSamples.size >= MAX_SAMPLED_ORIGINS_COUNT)) {
        return false;
    }
    if (samples.length < MAX_SAMPLES_COUNT || samples.includes(analysis)) {
        addDownloadedSample(origin, analysis);
        return true;
    }
    return (await Promise.all(samples)).some(hasWhiteAround);
}

// Returns null if the image is opaque and nothing can be cut out
async function loadReadableImage(url: string, pixelsCount: number, width: number, height: number) {
    const {origin} = new URL(url);
    const response = await loadWithCORS(origin, () => fetch(url, {cache: 'force-cache'}));
    if (!response?.ok && matchesPath(url, jpegRegex) && !await shouldDownloadJPEG(url, origin)) {
        return null;
    }
    const blob = response?.ok ? await response.blob() : tryConvertDataURLToBlobSync(await getDataURL(url))!;
    const header = await readHeader(new Response(blob));
    if (isOpaqueImage(header) && !canUseOpaqueImage(pixelsCount)) {
        return null;
    }
    const image = blob.type.startsWith('image/svg') ?
        await loadImage(await readResponseAsDataURL(new Response(blob))) :
        // This decodes the image without blocking the page
        await createImageBitmap(blob, {resizeWidth: width, resizeHeight: height, resizeQuality: 'medium'});
    return {image, canHaveCutout: isStillImage(header) && areCutoutsAllowed(currentTheme!)};
}

const MAX_ANALYSIS_PIXELS_COUNT = 512 * 256;
const MAX_SYNC_DECODING_PIXELS_COUNT = 512 * 512;

interface LoadedImage extends ImageAnalysisRequest {
    // Nobody has looked at the file yet
    isUnchecked: boolean;
}

// Returns null if there is nothing to find in the image. The element could have another image by now, so it isn't
// asked for the size
async function loadPixels(image: HTMLImageElement, url: string, naturalWidth: number, naturalHeight: number): Promise<LoadedImage | null> {
    const pixelsCount = naturalWidth * naturalHeight;
    if (matchesPath(url, jpegRegex) && !canUseOpaqueImage(pixelsCount)) {
        return null;
    }
    const scale = Math.min(1, Math.sqrt(MAX_ANALYSIS_PIXELS_COUNT / pixelsCount));
    const width = Math.max(1, Math.round(naturalWidth * scale));
    const height = Math.max(1, Math.round(naturalHeight * scale));

    const {origin, protocol} = new URL(url);
    const isLocal = protocol === 'data:' || protocol === 'blob:';
    const isReadable = origin === location.origin || image.crossOrigin != null;
    const isVector = matchesPath(url, svgRegex);
    // Drawing the displayed image decodes it again, which would block the page if the image is large
    const isFast = pixelsCount <= MAX_SYNC_DECODING_PIXELS_COUNT || isVector;
    try {
        // In Firefox, extensions can read all displayed images, while fetching an image downloads it again
        if (image.currentSrc === url && (isLocal || isFirefox || (isReadable && isFast))) {
            const canHaveCutout = areCutoutsAllowed(currentTheme!);
            return {image: await readElement(image, width, height), canHaveCutout, isUnchecked: true};
        } else if (isVector) {
            const copy = await waitForOtherImages(() => loadWithCORS(origin, () => loadImage(url, 'anonymous')));
            if (copy) {
                return {image: await readElement(copy, width, height), canHaveCutout: false, isUnchecked: true};
            }
        }
    } catch (err) {
        // If an SVG image contains HTML, Chrome can only read it from a data URL
        logInfo(`Unable to read the image ${url}`, err);
    }

    const readable = await waitForOtherImages(() => loadReadableImage(url, pixelsCount, width, height));
    if (!readable) {
        return null;
    }
    const {image: copy, canHaveCutout} = readable;
    return {image: copy instanceof HTMLImageElement ? await readElement(copy, width, height) : copy, canHaveCutout, isUnchecked: false};
}

async function loadAnalysis(image: HTMLImageElement, url: string, naturalWidth: number, naturalHeight: number): Promise<ImageAnalysis | null> {
    const loaded = await loadPixels(image, url, naturalWidth, naturalHeight);
    if (!loaded) {
        return null;
    }
    const {isUnchecked, ...request} = loaded;
    const analysis = await analyzeInWorker(request);
    return analysis.cutout && isUnchecked && !await isStill(url) ? {...analysis, cutout: null} : analysis;
}

async function readOrLoadAnalysis(image: HTMLImageElement, url: string) {
    const {naturalWidth, naturalHeight} = image;
    const key = `${url} ${naturalWidth}x${naturalHeight}`;
    const storedAnalysis = await readImageAnalysis(key);
    if (storedAnalysis) {
        if (hasWhiteAround(storedAnalysis)) {
            addDownloadedSample(new URL(url).origin, Promise.resolve(storedAnalysis));
        }
        return storedAnalysis;
    }
    if (watchedRoots.size === 0) {
        // The theme was removed during the lookup
        return null;
    }
    const canHaveCutout = areCutoutsAllowed(currentTheme!);
    const analysis = await loadAnalysis(image, url, naturalWidth, naturalHeight);
    // The theme can change while waiting. If cutouts aren't allowed, nobody has looked for one
    if (analysis && (analysis.ink || (canHaveCutout && areCutoutsAllowed(currentTheme!)))) {
        storeImageAnalysis(key, analysis);
    }
    return analysis;
}

function getAnalysis(image: HTMLImageElement, url: string) {
    const isDataURL = url.startsWith('data:');
    const previous = dataURLAnalyses.get(image);
    let analysis = isDataURL && previous?.url === url ? previous.analysis : analysisCache.get(url);
    if (!analysis) {
        analysis = readOrLoadAnalysis(image, url).catch((err) => {
            logWarn(`Unable to analyze the image ${url}`, err);
            return null;
        });
        if (isDataURL) {
            dataURLAnalyses.set(image, {url, analysis});
        } else {
            analysisCache.set(url, analysis);
        }
    }
    return analysis;
}

let refinedAnalyses = new WeakMap<ImageAnalysis, Promise<ImageAnalysis | null>>();

async function refineAnalysis(image: HTMLImageElement, url: string, analysis: ImageAnalysis) {
    const {naturalWidth, naturalHeight} = image;
    // The first analysis is still needed when the option is turned off
    const key = `${url} ${naturalWidth}x${naturalHeight} refined`;
    const storedAnalysis = await readImageAnalysis(key);
    if (storedAnalysis) {
        return storedAnalysis;
    }
    const cutout = await refineCutout(async () => {
        const isNeeded = watchedRoots.size > 0 && canRefineCutouts(currentTheme!);
        const loaded = isNeeded ? await loadPixels(image, url, naturalWidth, naturalHeight) : null;
        return loaded && ('data' in loaded.image ? loaded.image : readBitmap(loaded.image));
    });
    if (!cutout) {
        return null;
    }
    const refined = {...analysis, cutout};
    storeImageAnalysis(key, refined);
    return refined;
}

function getRefinedAnalysis(image: HTMLImageElement, url: string, analysis: ImageAnalysis) {
    let refined = refinedAnalyses.get(analysis);
    if (!refined) {
        refined = refineAnalysis(image, url, analysis).catch((err) => {
            logWarn(`Unable to refine the cutout of ${url}`, err);
            return null;
        });
        refinedAnalyses.set(analysis, refined);
    }
    return refined;
}

interface Surroundings {
    // Whether black can't be seen
    isDark: boolean;
    isInverted: boolean;
    // The nearest element that has a background, and hides what is behind it
    surface: Element | null;
    surfaceColor: RGBA | null;
    hasPicture: boolean;
}

const MAX_DARK_LIGHTNESS = 0.3;

function getSurroundings(element: Element | null, cache: Map<Element, Surroundings>): Surroundings {
    if (!element) {
        return {isDark: true, isInverted: false, surface: null, surfaceColor: null, hasPicture: false};
    }
    let surroundings = cache.get(element);
    if (!surroundings) {
        const {backgroundColor, backgroundImage, backgroundSize, filter} = getComputedStyle(element);
        const parent = element.assignedSlot ?? element.parentElement ?? (element.getRootNode() as ShadowRoot).host;
        let {isDark, isInverted, surface, surfaceColor, hasPicture} = getSurroundings(parent, cache);
        if (parent !== element.parentElement) {
            surface = null;
        }
        const color = parseColorWithCache(backgroundColor);
        // The background of an image is removed together with its black
        const isImage = element.localName === 'img';
        if (color && (color.a ?? 1) > 0.5) {
            isDark = getSRGBLightness(color.r, color.g, color.b) < MAX_DARK_LIGHTNESS;
            if (!isImage) {
                surface = element;
                surfaceColor = color;
                hasPicture = false;
            }
        }
        hasPicture = hasPicture || (!isImage && backgroundImage !== 'none');
        if (backgroundSize === 'cover' && backgroundImage.includes('url(')) {
            isDark = false;
        }
        isInverted = isInverted || filter.includes('invert(');
        surroundings = {isDark, isInverted, surface, surfaceColor, hasPicture};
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

function getBackdropsAt({left, top, width, height}: DOMRect, surface: Element | null, backdrops: Backdrop[]) {
    const x = left + width / 2;
    const y = top + height / 2;
    return backdrops.filter(({element, rect}) => {
        return x > rect.left && x < rect.right && y > rect.top && y < rect.bottom && (!surface || surface.contains(element));
    });
}

// Black has a meaning on top of another image, e.g. for a chess piece on a board or a mark on a map
function isInsideBackdrop({width, height}: DOMRect, backdrops: Backdrop[]) {
    return backdrops.some(({rect}) => rect.width * rect.height > 2 * width * height);
}

// Pages often show another picture of a product by hiding the image on top
function isOverVisibleImage(image: HTMLImageElement, backdrops: Backdrop[]) {
    return backdrops.some(({element}) => element !== image && (element.checkVisibility?.({checkOpacity: true, checkVisibilityCSS: true}) ?? true));
}

function restoreImage(image: Element) {
    image.removeAttribute(INK_ATTR);
    image.removeAttribute(CUTOUT_ATTR);
}

function shouldIgnoreImage(image: HTMLImageElement) {
    // An image that has a filter is changed by the page or by a site fix
    return !image.currentSrc || getComputedStyle(image).filter !== 'none';
}

function getInkFilterName({hasLightNeighbors, lineThickness}: InkDetails, imageWidth: number) {
    if (!hasLightNeighbors) {
        return ALL_INK;
    }
    const thickness = lineThickness * imageWidth;
    return String(INK_BLURS.find((blur) => thickness <= blur * MAX_THICKNESS_TO_BLUR) ?? INK_BLURS.at(-1));
}

interface Placement {
    rect: DOMRect;
    // It's null if nothing can be cut out
    fit: CutoutFit | null;
    surfaceColor: RGBA | null;
}

// Results of the latest checks
let placements = new WeakMap<HTMLImageElement, Placement | null>();

function getAllowedChange({fit, surfaceColor}: Placement, analysis: ImageAnalysis | null) {
    const {ink = null, cutout = null} = analysis ?? {};
    if (ink && currentTheme!.correctDiagrams) {
        return {ink, cutout: null};
    }
    const canHaveCutout = cutout && fit && canHideFill(cutout.fill, surfaceColor, currentTheme!) && areCutoutsAllowed(currentTheme!);
    return {ink: null, cutout: canHaveCutout ? cutout : null};
}

async function changeImage(image: HTMLImageElement, url: string, placement: Placement, analysis: ImageAnalysis | null, isOutdated: () => boolean) {
    const {rect, fit} = placement;
    const {ink, cutout} = getAllowedChange(placement, analysis);
    const cutoutId = cutout && getCutoutId(url, cutout, fit!);
    if (cutoutId) {
        const root = image.getRootNode();
        await insertCutoutFilter(image, cutoutId);
        // The page can also have blocked the filter
        if (isOutdated() || !areCutoutsAllowed(currentTheme!)) {
            return;
        }
        if (image.getRootNode() !== root) {
            // Another root has no such filter, and can have other styles
            queueImage(image);
            return;
        }
    }
    restoreImage(image);
    if (ink) {
        // The element can be wider than the image ("object-fit: contain")
        const imageWidth = Math.min(rect.width, rect.height * image.naturalWidth / image.naturalHeight);
        image.setAttribute(INK_ATTR, getInkFilterName(ink, imageWidth));
        insertInkFilters(image);
    } else if (cutoutId) {
        image.setAttribute(CUTOUT_ATTR, cutoutId);
    }
}

async function refineImage(image: HTMLImageElement, url: string, placement: Placement, analysis: ImageAnalysis, isOutdated: () => boolean) {
    if (!isOutdated() && image.hasAttribute(CUTOUT_ATTR)) {
        const refined = await getRefinedAnalysis(image, url, analysis);
        if (!isOutdated()) {
            changeImage(image, url, placement, refined ?? analysis, isOutdated);
        }
    }
}

// The styles and positions that it reads are cached, so all images have to be checked at once
function createImageChecker() {
    const surroundingsCache = new Map<Element, Surroundings>();
    const backdropsCache = new Map<Node, Backdrop[]>();

    // Returns null if the image has to stay as it is
    const getPlacement = (image: HTMLImageElement): Placement | null => {
        if (shouldIgnoreImage(image)) {
            return null;
        }

        const {isDark, isInverted, surface, surfaceColor, hasPicture} = getSurroundings(image, surroundingsCache);
        if (!isDark && !isReadyStateComplete()) {
            // The style that makes the background dark can still be loading
            addReadyStateCompleteListener(() => distanceObserver?.observe(image));
        }
        if (!isDark || isInverted) {
            return null;
        }

        const root = image.getRootNode() as Document | ShadowRoot;
        if (!backdropsCache.has(root)) {
            backdropsCache.set(root, getBackdrops(root));
        }
        const rect = image.getBoundingClientRect();
        const backdrops = getBackdropsAt(rect, surface, backdropsCache.get(root)!);
        if (isInsideBackdrop(rect, backdrops)) {
            return null;
        }
        const canHaveCutout = areCutoutsAllowed(currentTheme!) && !hasPicture && !isOverVisibleImage(image, backdrops);
        const possibleFit = canHaveCutout ? getCutoutFit(image) : null;
        const fit = possibleFit && !hasFrame(image, possibleFit, surfaceColor) ? possibleFit : null;
        const canHaveInk = currentTheme!.correctDiagrams && !matchesPath(image.currentSrc, jpegRegex);
        return fit || canHaveInk ? {rect, fit, surfaceColor} : null;
    };

    // Returns null if the image has to stay as it is, or a function that analyzes and changes it
    return (image: HTMLImageElement): (() => Promise<void>) | null => {
        const url = image.currentSrc;
        // The rules for changed images hide the filter and the background that they have on the page
        const change = image.getAttributeNode(INK_ATTR) ?? image.getAttributeNode(CUTOUT_ATTR);
        restoreImage(image);
        // An image that replaces another one is checked again after it's loaded
        const placement = image.complete ? getPlacement(image) : null;
        placements.set(image, placement);
        if (placement?.fit && hasPadding(placement.fit)) {
            resizeObserver?.observe(image);
        }
        if (change && (placement || !image.complete)) {
            // The white would flash up until the analysis is done, or the other image is loaded
            image.setAttributeNode(change);
        }
        // There can be a later check, or the theme can be removed
        const isOutdated = () => image.currentSrc !== url || placements.get(image) !== placement;
        return placement && (async () => {
            const analysis = isOutdated() ? null : await getAnalysis(image, url);
            if (isOutdated()) {
                return;
            }
            const canBeRefined = getAllowedChange(placement, analysis).cutout?.canBeRefined && canRefineCutouts(currentTheme!);
            // The model could have found the edges in another size of the image already
            if (!canBeRefined || !hasFinalCutout(image, placement.fit!)) {
                await changeImage(image, url, placement, analysis, isOutdated);
            }
            if (analysis && canBeRefined) {
                // This isn't awaited, as the model can take longer than the other analyses
                refineImage(image, url, placement, analysis, isOutdated);
            }
        });
    };
}

let distanceObserver: IntersectionObserver | null = null;
let visibilityObserver: IntersectionObserver | null = null;
// For images with padding, as the part of the element that it takes changes with the size
let resizeObserver: ResizeObserver | null = null;
// Images that the user could scroll to. They are checked when the page has nothing else to do, and again when
// they get near, as the page could have changed by then
const distantImages = new Set<HTMLImageElement>();
// Checking a single image takes nearly as long as many, as the positions of all images are needed
const MAX_PREPARED_ANALYSES_COUNT = 50;
let preparedAnalyses: Array<() => Promise<void>> = [];
const runningAnalyses = new Set<() => Promise<void>>();
let isWaitingForIdle = false;

function takeIntersectingImages(entries: IntersectionObserverEntry[], observer: IntersectionObserver) {
    const images = entries.filter(({isIntersecting}) => isIntersecting).map(({target}) => target as HTMLImageElement);
    images.forEach((image) => observer.unobserve(image));
    return images;
}

function onImagesDistant(entries: IntersectionObserverEntry[], observer: IntersectionObserver) {
    takeIntersectingImages(entries, observer).forEach((image) => {
        distantImages.add(image);
        visibilityObserver!.observe(image);
    });
    checkDistantImages();
}

function onImagesNear(entries: IntersectionObserverEntry[], observer: IntersectionObserver) {
    const checkImage = createImageChecker();
    takeIntersectingImages(entries, observer).forEach((image) => {
        distantImages.delete(image);
        checkImage(image)?.();
    });
}

function onIdle(callback: (hasTime: () => boolean) => void) {
    if (typeof requestIdleCallback === 'function') {
        requestIdleCallback((deadline) => callback(() => deadline.timeRemaining() > 0));
    } else {
        setTimeout(() => {
            const end = performance.now() + 5;
            callback(() => performance.now() < end);
        }, 100);
    }
}

function checkDistantImages() {
    const hasImages = distantImages.size > 0 || preparedAnalyses.length > 0;
    if (isWaitingForIdle || !hasImages || runningAnalyses.size >= getMaxTasksCount()) {
        return;
    }
    isWaitingForIdle = true;
    onIdle((hasTime) => {
        isWaitingForIdle = false;
        if (preparedAnalyses.length === 0) {
            const checkImage = createImageChecker();
            for (const image of distantImages) {
                if (!hasTime() || preparedAnalyses.length >= MAX_PREPARED_ANALYSES_COUNT) {
                    break;
                }
                distantImages.delete(image);
                const analyze = checkImage(image);
                analyze && preparedAnalyses.push(analyze);
            }
        }
        preparedAnalyses.splice(0, Math.max(0, getMaxTasksCount() - runningAnalyses.size)).forEach((analyze) => {
            runningAnalyses.add(analyze);
            analyze().finally(() => {
                runningAnalyses.delete(analyze);
                checkDistantImages();
            });
        });
        checkDistantImages();
    });
}

// An observer only reports the elements that it doesn't know
function queueImage(image: HTMLImageElement) {
    visibilityObserver!.unobserve(image);
    distanceObserver!.unobserve(image);
    distanceObserver!.observe(image);
}

const resizedImages = new Set<HTMLImageElement>();

// Each size needs another filter
const checkResizedImages = debounce(100, () => {
    resizedImages.forEach((image) => {
        if (!isSameFit(placements.get(image)?.fit ?? null, getCutoutFit(image))) {
            queueImage(image);
        }
    });
    resizedImages.clear();
});

function onImagesResized(entries: ResizeObserverEntry[]) {
    entries.forEach(({target}) => resizedImages.add(target as HTMLImageElement));
    checkResizedImages();
}

let stopWatchingForBlockedCutouts: (() => void) | null = null;

interface WatchedImage {
    url: string;
    width: number;
    height: number;
}

let watchedImages = new WeakMap<HTMLImageElement, WatchedImage>();

// Shops often show a small image until a larger one is loaded. Only the numbers for the size differ in their URLs,
// and at least one of the images has exactly that width or height
function isOtherSize({url, width, height}: WatchedImage, {currentSrc, naturalWidth, naturalHeight}: HTMLImageElement) {
    const hasSameProportions = Math.abs((naturalWidth * height) / (naturalHeight * width) - 1) < 0.02;
    if (!hasSameProportions || !url.startsWith('http') || !currentSrc.startsWith('http')) {
        return false;
    }
    const [parts, newParts] = [url, currentSrc].map((url) => url.split(/(\d+)/));
    return parts.length === newParts.length && parts.every((part, i) => {
        return part === newParts[i] || [width, height].includes(Number(part)) || [naturalWidth, naturalHeight].includes(Number(newParts[i]));
    });
}

function watchImage(image: HTMLImageElement) {
    const isLoaded = image.complete && image.naturalWidth > 2 && image.naturalHeight > 2;
    if (!visibilityObserver || !isLoaded) {
        return;
    }
    const watched = watchedImages.get(image);
    if (watched?.url !== image.currentSrc) {
        watchedImages.set(image, {url: image.currentSrc, width: image.naturalWidth, height: image.naturalHeight});
        // The change of the same picture in another size still fits until the new one is analyzed
        if (!watched || !isOtherSize(watched, image)) {
            restoreImage(image);
        }
        queueImage(image);
    }
    // The image could be moved from another root, or inserted again by a page that removed everything
    if (image.hasAttribute(INK_ATTR)) {
        insertInkFilters(image);
    } else if (image.hasAttribute(CUTOUT_ATTR)) {
        insertCutoutFilter(image, image.getAttribute(CUTOUT_ATTR)!);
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
    if (!currentTheme || !canChangeImages(currentTheme)) {
        return;
    }
    if (!visibilityObserver) {
        // The page counts as a scrollable element too, so both margins would add up
        const margin = 'scrollMargin' in IntersectionObserver.prototype ? 'scrollMargin' : 'rootMargin';
        distanceObserver = new IntersectionObserver(onImagesDistant, {[margin]: '1000%'});
        visibilityObserver = new IntersectionObserver(onImagesNear, {rootMargin: '100%'});
        resizeObserver = new ResizeObserver(onImagesResized);
        // In Chrome, the policy of the page isn't for the URLs that an extension sets
        stopWatchingForBlockedCutouts = isFirefox ? watchForBlockedCutouts(removeCutouts) : null;
    }
    if (!watchedRoots.has(root)) {
        root.addEventListener('load', onLoad, true);
        // There is no event for an image that was loaded before it was inserted
        const observer = createOptimizedTreeObserver(root, {
            onMinorMutations: (_root, {additions}) => additions.forEach((node) => watchImagesInside(node)),
            onHugeMutations: () => watchImagesInside(root),
        });
        watchedRoots.set(root, {filters: null, cutouts: new Map(), observer});
    }
    watchImagesInside(root);
}

// The last one decides if there are light pictures behind the images
const imageOptions: Array<keyof Theme> = ['correctDiagrams', 'replaceImageBackgrounds', 'refineImageCutouts', 'correctIconsAndBackdrops'];

export function updateImageInkTheme(theme: Theme): void {
    const prevTheme = currentTheme;
    currentTheme = theme;
    if (!canChangeImages(theme)) {
        removeImageInk();
    } else if (prevTheme && imageOptions.some((option) => theme[option] !== prevTheme[option])) {
        if (!prevTheme.replaceImageBackgrounds) {
            // Nobody looked for objects
            analysisCache.clear();
            dataURLAnalyses = new WeakMap();
            downloadedSamples.clear();
        }
        if (!canRefineCutouts(theme)) {
            // Turning the option on again also tries again what has failed
            stopRefiningCutouts();
            refinedAnalyses = new WeakMap();
        }
        // The images keep their filters until they are checked
        watchedRoots.forEach((_, root) => {
            root.querySelectorAll('img').forEach((image) => watchedImages.has(image) && queueImage(image));
        });
    }
    watchedRoots.forEach(({filters, cutouts}) => {
        filters?.replaceChildren(...createInkFilters(theme), ...Array.from(cutouts.keys()).flatMap((id) => createCutoutElements(id, theme)));
    });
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
        root.querySelectorAll(`[${INK_ATTR}], [${CUTOUT_ATTR}]`).forEach((image) => {
            restoreImage(image);
            watchedImages.delete(image as HTMLImageElement);
        });
    }
}

export function stopWatchingForImages(): void {
    watchedRoots.forEach((_, root) => stopWatchingRoot(root));
    watchedRoots.clear();
    distanceObserver?.disconnect();
    distanceObserver = null;
    visibilityObserver?.disconnect();
    visibilityObserver = null;
    resizeObserver?.disconnect();
    resizeObserver = null;
    resizedImages.clear();
    distantImages.clear();
    preparedAnalyses = [];
    runningAnalyses.clear();
    stopWatchingForBlockedCutouts?.();
    watchedImages = new WeakMap();
    placements = new WeakMap();
    readingQueue.stop();
    stopImageWorkers();
    stopRefiningCutouts();
    waitingImages.splice(0);
    analysisCache.clear();
    dataURLAnalyses = new WeakMap();
    cleanCutouts();
    originsAllowingCORS.clear();
    downloadedSamples.clear();
    canvas = null;
}

export function removeImageInk(): void {
    watchedRoots.forEach((_, root) => removeImageInkInRoot(root));
    stopWatchingForImages();
}
