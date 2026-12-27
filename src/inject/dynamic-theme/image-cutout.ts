import type {Theme} from '../../definitions';
import {getSRGBLightness, parseColorWithCache} from '../../utils/color';
import type {RGBA} from '../../utils/color';
import {createSVGElement} from '../utils/dom';

import {analyzeCutout, CUTOUT_MARGIN} from './cutout-analysis';
import {modifyBackgroundColor, modifyForegroundColor} from './modify-colors';

// Product photos on white are light boxes on a dark page. If the color around the object is white, or the color
// that the page had behind the image, a filter subtracts it, also from the mixed colors at the edges of the object.

export const CUTOUT_ATTR = 'data-darkreader-cutout';

export interface Cutout {
    fill: RGBA;
    // What has to be subtracted from the image
    backgroundURL: string;
    // Where dark text has to become light
    labelsURL: string | null;
    // Position of these two relative to the image
    position: Record<'x' | 'y' | 'width' | 'height', number>;
}

function createMaskURL(context: CanvasRenderingContext2D, {r, g, b}: RGBA, opacity: Uint8Array) {
    const {canvas} = context;
    const image = context.createImageData(canvas.width, canvas.height);
    for (let i = 0; i < opacity.length; i++) {
        image.data[4 * i] = r;
        image.data[4 * i + 1] = g;
        image.data[4 * i + 2] = b;
        image.data[4 * i + 3] = opacity[i];
    }
    context.putImageData(image, 0, 0);
    return canvas.toDataURL();
}

export function createCutout(context: CanvasRenderingContext2D, image: ImageData): Cutout | null {
    const cutout = analyzeCutout(image.data, image.width, image.height);
    if (!cutout) {
        return null;
    }
    const {fill, width, height, opacity, labels} = cutout;
    context.canvas.width = width;
    context.canvas.height = height;
    return {
        fill,
        backgroundURL: createMaskURL(context, fill, opacity.map((value) => 255 - value)),
        labelsURL: labels ? createMaskURL(context, {r: 0, g: 0, b: 0}, labels) : null,
        position: {
            x: -CUTOUT_MARGIN / image.width,
            y: -CUTOUT_MARGIN / image.height,
            width: width / image.width,
            height: height / image.height,
        },
    };
}

const MIN_SIZE = 32;
const aspectRatios: Record<string, string> = {
    fill: 'none',
    contain: 'xMidYMid meet',
    cover: 'xMidYMid slice',
};

// Returns null if the filter couldn't have the position of the image, or if the page draws a box around it
export function getCutoutAspectRatio(image: HTMLImageElement, {width, height}: DOMRect): string | null {
    const {borderWidth, boxShadow, maskImage, objectFit, objectPosition, padding} = getComputedStyle(image);
    const isPlain = borderWidth === '0px' && padding === '0px' && boxShadow === 'none' && maskImage === 'none' && objectPosition === '50% 50%';
    return isPlain && width >= MIN_SIZE && height >= MIN_SIZE ? aspectRatios[objectFit] ?? null : null;
}

const MIN_WHITE = 250;
const MAX_COLOR_DIFFERENCE = 4;

export function isWhite({r, g, b}: RGBA): boolean {
    return Math.min(r, g, b) >= MIN_WHITE;
}

// White is glaring on every dark surface. Another color has to be what the page had behind the image. There are
// only the modified colors of the page, so this compares what the fill would become.
export function canHideFill(fill: RGBA, surfaceColor: RGBA | null, theme: Theme): boolean {
    if (isWhite(fill)) {
        return true;
    }
    if (!surfaceColor) {
        return false;
    }
    const {r, g, b} = parseColorWithCache(modifyBackgroundColor(fill, theme, false))!;
    return Math.max(Math.abs(r - surfaceColor.r), Math.abs(g - surfaceColor.g), Math.abs(b - surfaceColor.b)) <= MAX_COLOR_DIFFERENCE;
}

let areFiltersBlocked = false;

export function areCutoutsAllowed(): boolean {
    return !areFiltersBlocked;
}

// If the content security policy of the page blocks the data of a filter, the image stays as it is
export function watchForBlockedCutouts(onBlocked: () => void): () => void {
    const onViolation = ({blockedURI, disposition, effectiveDirective}: SecurityPolicyViolationEvent) => {
        if (blockedURI.startsWith('data') && disposition === 'enforce' && effectiveDirective === 'img-src') {
            areFiltersBlocked = true;
            onBlocked();
        }
    };
    document.addEventListener('securitypolicyviolation', onViolation);
    return () => document.removeEventListener('securitypolicyviolation', onViolation);
}

const cutoutIds = new Map<string, string>();
const cutouts = new Map<string, {cutout: Cutout; aspectRatio: string}>();

export function getCutoutId(url: string, cutout: Cutout, aspectRatio: string): string {
    const key = `${aspectRatio} ${url}`;
    let id = cutoutIds.get(key);
    if (!id) {
        id = String(cutoutIds.size + 1);
        cutoutIds.set(key, id);
        cutouts.set(id, {cutout, aspectRatio});
    }
    return id;
}

const LUMINANCE = [0.2126, 0.7152, 0.0722];

// Keeps the hue of dark text and makes it light. Its color is multiplied by its opacity,
// which is why both are calculated separately
function createLabelPrimitives(labels: Element, fill: RGBA, theme: Theme) {
    const {r, g, b} = parseColorWithCache(modifyForegroundColor({r: 0, g: 0, b: 0}, theme, false))!;
    // As if the fill was white
    const scale = 1 / getSRGBLightness(fill.r, fill.g, fill.b);
    const lighteningMatrix = [r, g, b].map((channel, row) => {
        const max = channel / 255;
        return [...LUMINANCE.map((weight, column) => max * scale * (Number(row === column) - 2 * weight)), 0, max].join(' ');
    }).concat('0 0 0 0 1').join(' ');
    const transparencyRow = LUMINANCE.map((weight) => scale * weight).join(' ');
    return [
        createSVGElement('feColorMatrix', {in: 'SourceGraphic', values: lighteningMatrix, result: 'light'}),
        createSVGElement('feColorMatrix', {in: 'SourceGraphic', values: `0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 ${transparencyRow} 0 0`, result: 'transparency'}),
        createSVGElement('feComposite', {in: 'light', in2: 'transparency', operator: 'arithmetic', k2: 1, k3: -1, result: 'text'}),
        labels,
        createSVGElement('feComposite', {in: 'text', operator: 'in', in2: 'labels'}),
        // Transparent pixels are black for the matrices
        createSVGElement('feComposite', {operator: 'in', in2: 'SourceAlpha'}),
        createSVGElement('feComposite', {in2: 'object', operator: 'over'}),
    ];
}

export function createCutoutElements(id: string, theme: Theme): Element[] {
    const {cutout: {fill, backgroundURL, labelsURL, position}, aspectRatio} = cutouts.get(id)!;
    const createImage = (href: string, result: string) => createSVGElement('feImage', {href, result, preserveAspectRatio: aspectRatio, ...position});
    const style = createSVGElement('style', {class: 'darkreader', media: 'screen'});
    // The specificity is 0, so that a site fix can use "filter: none !important".
    // Some pages hide the white with "mix-blend-mode: multiply", which would make the object dark too
    style.textContent = `:where([${CUTOUT_ATTR}="${id}"]) { background: none !important; filter: url("#darkreader-cutout-${id}") !important; mix-blend-mode: normal !important; }`;
    const filter = createSVGElement('filter', {
        'id': `darkreader-cutout-${id}`,
        'color-interpolation-filters': 'sRGB',
        'primitiveUnits': 'objectBoundingBox',
        // The border of the image can be in the middle of a pixel
        'x': -0.05,
        'y': -0.05,
        'width': 1.1,
        'height': 1.1,
    }, [
        createImage(backgroundURL, 'background'),
        createSVGElement('feComposite', {in: 'SourceGraphic', in2: 'background', operator: 'arithmetic', k2: 1, k3: -1, result: 'object'}),
        ...(labelsURL ? createLabelPrimitives(createImage(labelsURL, 'labels'), fill, theme) : []),
    ]);
    return [style, filter];
}

export function cleanCutouts(): void {
    cutoutIds.clear();
    cutouts.clear();
}
