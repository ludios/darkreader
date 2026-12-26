import type {Theme} from '../../definitions';
import {parseColorWithCache} from '../../utils/color';
import type {RGBA} from '../../utils/color';

import {analyzeCutout} from './cutout-analysis';
import {modifyBackgroundColor} from './modify-colors';

// Product photos on white are light boxes on a dark page. If the color around the object is white, or the color
// that the page had behind the image, a mask hides it.

export const CUTOUT_ATTR = 'data-darkreader-cutout';

export interface Cutout {
    fill: RGBA;
    maskURL: string;
}

export function createCutout(context: CanvasRenderingContext2D, {data, width, height}: ImageData): Cutout | null {
    const cutout = analyzeCutout(data, width, height);
    if (!cutout) {
        return null;
    }
    const maskImage = context.createImageData(width, height);
    const maskData = maskImage.data;
    for (let i = 0; i < cutout.mask.length; i++) {
        maskData[4 * i + 3] = cutout.mask[i];
    }
    context.putImageData(maskImage, 0, 0);
    return {fill: cutout.fill, maskURL: context.canvas.toDataURL()};
}

const MIN_SIZE = 32;
const maskSizes: Record<string, string> = {
    fill: '100% 100%',
    contain: 'contain',
    cover: 'cover',
};

// Returns null if the mask couldn't have the position of the image, or if the page draws a box around it
export function getMaskSize(image: HTMLImageElement, {width, height}: DOMRect): string | null {
    const {borderTopWidth, boxShadow, maskImage, objectFit, objectPosition} = getComputedStyle(image);
    const isPlain = borderTopWidth === '0px' && boxShadow === 'none' && maskImage === 'none' && objectPosition === '50% 50%';
    return isPlain && width >= MIN_SIZE && height >= MIN_SIZE ? maskSizes[objectFit] ?? null : null;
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

const CHECK_DURATION = 100;
let areMasksBlocked = false;
let masksCheck: Promise<void> | null = null;

// An image isn't displayed at all if the content security policy of the page blocks its mask,
// so this first tries one on another element
export async function areMasksAllowed(onBlocked: () => void): Promise<boolean> {
    masksCheck = masksCheck ?? new Promise((resolve) => {
        document.addEventListener('securitypolicyviolation', ({blockedURI, disposition, effectiveDirective}) => {
            if (blockedURI.startsWith('data') && disposition === 'enforce' && effectiveDirective === 'img-src') {
                areMasksBlocked = true;
                onBlocked();
            }
        });
        // This style element has a mask itself. An inline style from a content script would be allowed in Firefox
        const probe = document.createElement('style');
        probe.className = 'darkreader darkreader--mask-probe';
        const maskURL = `data:image/svg+xml;base64,${btoa('<svg xmlns="http://www.w3.org/2000/svg"/>')}`;
        probe.textContent = `.darkreader--mask-probe { display: block !important; mask: url("${maskURL}") !important; position: absolute !important; visibility: hidden !important; }`;
        // Chrome allows it if a content script causes the style update
        requestAnimationFrame(() => {
            document.documentElement.append(probe);
            setTimeout(() => {
                probe.remove();
                resolve();
            }, CHECK_DURATION);
        });
    });
    await masksCheck;
    return !areMasksBlocked && CSS.supports('mask-size', 'contain');
}

const cutoutIds = new Map<string, string>();
const cutoutRules = new Map<string, string>();

export function getCutoutId(url: string, {maskURL}: Cutout, maskSize: string): string {
    const key = `${maskSize} ${url}`;
    let id = cutoutIds.get(key);
    if (!id) {
        id = String(cutoutIds.size + 1);
        cutoutIds.set(key, id);
        // The specificity is 0, so that a site fix can use "mask: none !important"
        cutoutRules.set(id, `:where([${CUTOUT_ATTR}="${id}"]) { mask: url("${maskURL}") center / ${maskSize} no-repeat content-box !important; }`);
    }
    return id;
}

export function getCutoutRule(id: string): string {
    return cutoutRules.get(id)!;
}

export function cleanCutouts(): void {
    cutoutIds.clear();
    cutoutRules.clear();
}
