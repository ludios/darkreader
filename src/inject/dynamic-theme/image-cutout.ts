import type {Theme} from '../../definitions';
import {getSRGBLightness, parseColorWithCache} from '../../utils/color';
import type {RGBA} from '../../utils/color';
import {isFirefox} from '../../utils/platform';
import {createSVGElement} from '../utils/dom';

import type {Cutout} from './image-analysis';
import {modifyBackgroundColor, modifyForegroundColor} from './modify-colors';

// Product photos on white are light boxes on a dark page. If the color around the object is white, or the color
// that the page had behind the image, a filter subtracts it, also from the mixed colors at the edges of the object.

export const CUTOUT_ATTR = 'data-darkreader-cutout';

const MIN_SIZE = 32;
const aspectRatios: Record<string, string> = {
    fill: 'none',
    contain: 'xMidYMid meet',
    cover: 'xMidYMid slice',
};

// How the image fills its element
export interface CutoutFit {
    aspectRatio: string;
    // What is inside of the padding, relative to the size of the element
    contentBox: Record<'x' | 'y' | 'width' | 'height', number>;
}

// Returns null if the filter couldn't have the position of the image, or if the page draws a box around it
export function getCutoutFit(image: HTMLImageElement): CutoutFit | null {
    const {borderWidth, boxShadow, maskImage, objectFit, objectPosition, paddingTop, paddingRight, paddingBottom, paddingLeft} = getComputedStyle(image);
    const isPlain = borderWidth === '0px' && boxShadow === 'none' && maskImage === 'none' && objectPosition === '50% 50%';
    const [top, right, bottom, left] = [paddingTop, paddingRight, paddingBottom, paddingLeft].map(parseFloat);
    // Unlike the bounding rectangle, these have the same scale as the padding
    const {offsetWidth, offsetHeight} = image;
    const contentBox = {
        x: left / offsetWidth,
        y: top / offsetHeight,
        width: 1 - (left + right) / offsetWidth,
        height: 1 - (top + bottom) / offsetHeight,
    };
    const rect = image.getBoundingClientRect();
    const isLarge = rect.width * contentBox.width >= MIN_SIZE && rect.height * contentBox.height >= MIN_SIZE;
    const aspectRatio = aspectRatios[objectFit];
    return isPlain && isLarge && aspectRatio ? {aspectRatio, contentBox} : null;
}

export function isSameFit(a: CutoutFit | null, b: CutoutFit | null): boolean {
    return JSON.stringify(a) === JSON.stringify(b);
}

export function hasPadding({contentBox: {width, height}}: CutoutFit): boolean {
    return width < 1 || height < 1;
}

const MIN_WHITE = 250;
const MAX_COLOR_DIFFERENCE = 4;

export function isWhite({r, g, b}: RGBA): boolean {
    return Math.min(r, g, b) >= MIN_WHITE;
}

function isSimilarColor(a: RGBA, b: RGBA) {
    return Math.max(Math.abs(a.r - b.r), Math.abs(a.g - b.g), Math.abs(a.b - b.b)) <= MAX_COLOR_DIFFERENCE;
}

// A background in the padding can mark the selected picture, and would be removed together with the white
export function hasFrame(image: HTMLImageElement, fit: CutoutFit, surfaceColor: RGBA | null): boolean {
    if (!hasPadding(fit)) {
        return false;
    }
    const {backgroundColor, backgroundImage} = getComputedStyle(image);
    const color = parseColorWithCache(backgroundColor);
    const isVisible = color != null && color.a !== 0 && !(surfaceColor && isSimilarColor(color, surfaceColor));
    return isVisible || backgroundImage !== 'none';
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
    return isSimilarColor(parseColorWithCache(modifyBackgroundColor(fill, theme, false))!, surfaceColor);
}

let areFiltersBlocked = false;

export function areCutoutsAllowed(theme: Theme): boolean {
    // Firefox before 113 can't compress the masks
    return theme.replaceImageBackgrounds && !areFiltersBlocked && typeof CompressionStream === 'function';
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
const cutouts = new Map<string, {cutout: Cutout; fit: CutoutFit}>();

export function getCutoutId(url: string, cutout: Cutout, fit: CutoutFit): string {
    const key = `${JSON.stringify(fit)} ${cutout.canBeRefined} ${url}`;
    let id = cutoutIds.get(key);
    if (!id) {
        id = String(cutoutIds.size + 1);
        cutoutIds.set(key, id);
        cutouts.set(id, {cutout, fit});
    }
    return id;
}

/** Whether the image has a cutout that still fits, and that the model can't improve or has already improved */
export function hasFinalCutout(image: Element, fit: CutoutFit): boolean {
    const current = cutouts.get(image.getAttribute(CUTOUT_ATTR) ?? '');
    return current != null && !current.cutout.canBeRefined && isSameFit(current.fit, fit);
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
    const {cutout: {fill, backgroundURL, labelsURL, position}, fit: {aspectRatio, contentBox}} = cutouts.get(id)!;
    const createImage = (href: string, result: string) => createSVGElement('feImage', {
        href,
        result,
        preserveAspectRatio: aspectRatio,
        x: contentBox.x + contentBox.width * position.x,
        y: contentBox.y + contentBox.height * position.y,
        width: contentBox.width * position.width,
        height: contentBox.height * position.height,
    });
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

const MAX_LOADING_TIME = 500;

// Until the images of a filter are loaded, Firefox shows the element without the filter. Chrome has no events for them
export async function waitForCutoutImages(elements: Element[]): Promise<void> {
    if (isFirefox) {
        const images = elements.flatMap((element) => Array.from(element.querySelectorAll('feImage')));
        const loading = images.map((image) => new Promise((resolve) => {
            image.addEventListener('load', resolve);
            image.addEventListener('error', resolve);
        }));
        // The page can stop all events
        await Promise.race([Promise.all(loading), new Promise((resolve) => setTimeout(resolve, MAX_LOADING_TIME))]);
    }
}

export function cleanCutouts(): void {
    cutoutIds.clear();
    cutouts.clear();
}
