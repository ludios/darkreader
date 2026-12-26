import type {Theme} from '../../definitions';
import {parseColorWithCache} from '../../utils/color';
import type {RGBA} from '../../utils/color';
import {getDuration} from '../../utils/time';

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

// White is glaring on every dark surface. Another color has to be what the page had behind the image. There are
// only the modified colors of the page, so this compares what the fill would become.
export function canHideFill(fill: RGBA, surfaceColor: RGBA | null, theme: Theme): boolean {
    if (Math.min(fill.r, fill.g, fill.b) >= MIN_WHITE) {
        return true;
    }
    if (!surfaceColor) {
        return false;
    }
    const {r, g, b} = parseColorWithCache(modifyBackgroundColor(fill, theme, false))!;
    return Math.max(Math.abs(r - surfaceColor.r), Math.abs(g - surfaceColor.g), Math.abs(b - surfaceColor.b)) <= MAX_COLOR_DIFFERENCE;
}

const PROBE_SIZE = 16;
const PROBE_TIMEOUT = getDuration({seconds: 5});
let masksCheck: Promise<boolean> | null = null;

// An image isn't displayed at all if the content security policy of the page blocks its mask,
// so this looks first if the marker of a list item gets the size of an image from a data URL
export function areMasksAllowed(): Promise<boolean> {
    masksCheck = masksCheck ?? new Promise((resolve) => {
        if (!CSS.supports('mask-size', 'contain')) {
            resolve(false);
            return;
        }
        const probe = document.createElement('span');
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${PROBE_SIZE}" height="${PROBE_SIZE}"/>`;
        probe.className = 'darkreader';
        probe.style.cssText = [
            'all: initial',
            'display: list-item',
            'font-size: 0',
            'left: 0',
            `list-style: inside url("data:image/svg+xml;base64,${btoa(svg)}")`,
            'position: absolute',
            'top: 0',
            'visibility: hidden',
            'width: max-content',
        ].map((declaration) => `${declaration} !important;`).join(' ');

        const finish = (areAllowed: boolean) => {
            clearTimeout(timeoutId);
            observer.disconnect();
            document.removeEventListener('securitypolicyviolation', onViolation);
            probe.remove();
            resolve(areAllowed);
        };
        const onViolation = ({blockedURI}: SecurityPolicyViolationEvent) => {
            if (blockedURI.startsWith('data')) {
                finish(false);
            }
        };
        const observer = new ResizeObserver(() => {
            if (probe.offsetWidth >= PROBE_SIZE) {
                finish(true);
            }
        });
        const timeoutId = setTimeout(() => finish(false), PROBE_TIMEOUT);
        document.addEventListener('securitypolicyviolation', onViolation);
        document.documentElement.append(probe);
        observer.observe(probe);
    });
    return masksCheck;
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
