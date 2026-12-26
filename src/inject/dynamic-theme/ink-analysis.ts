// Ink is what is black or nearly black in an image. The blackness of a color is 1 for black, falls to 0
// at #575757, and is low for saturated colors (0.15 for red, 0.4 for blue), as these can be seen better.
// blackness = 1 - sum(weight * min(1, amplitude * channel ^ 2))
export const INK_CHANNELS = [
    {amplitude: 4, weight: 0.85},
    {amplitude: 4, weight: 0.85},
    {amplitude: 2.8, weight: 0.6},
];

export interface InkDetails {
    // Ink is next to light colors (e.g. text in a box, or a label in a black circle),
    // and the difference would be lost if all ink became light
    hasLightNeighbors: boolean;
    // Relative to the width of the image
    lineThickness: number;
}

const channelLosses = INK_CHANNELS.map(({amplitude, weight}) => {
    return Float32Array.from({length: 256}, (_, value) => weight * Math.min(1, amplitude * (value / 255) ** 2));
});

const VISIBLE_ALPHA = 26;
const OPAQUE_ALPHA = 128;
const INK_BLACKNESS = 56;
const INK_LIGHTENING = 0.9;

const MIN_TRANSPARENT_PART = 0.05;
const MAX_LINE_THICKNESS = 0.05;
const MIN_THIN_LINES_PART = 0.25;
const TRANSPARENT = -1;

const SHADES_COUNT = 64;
const SAME_SHADES_COUNT = 3;

function getMaxLineThickness(imageSize: number) {
    return Math.max(4, Math.floor(MAX_LINE_THICKNESS * imageSize));
}

/**
 * Goes through all rows and columns of pixels, and looks at what is on both sides of each stretch of ink.
 * Returns null if there is no ink that would be lost on a dark background: lines, text and shapes of one
 * color are changed, while photos, shadows and drawings that have black parts between other colors are not.
 */
export function analyzeInk(data: Uint8ClampedArray, width: number, height: number): InkDetails | null {
    const pixelsCount = width * height;
    const lightness = new Uint8Array(pixelsCount);
    const blackness = new Uint8Array(pixelsCount);
    const [redLosses, greenLosses, blueLosses] = channelLosses;
    let transparentPixelsCount = 0;
    let inkPixelsCount = 0;
    for (let i = 0, d = 0; i < pixelsCount; i++, d += 4) {
        if (data[d + 3] < VISIBLE_ALPHA) {
            transparentPixelsCount++;
            continue;
        }
        const r = data[d];
        const g = data[d + 1];
        const b = data[d + 2];
        lightness[i] = 0.3 * r + 0.59 * g + 0.11 * b;
        blackness[i] = 255 * Math.max(0, 1 - redLosses[r] - greenLosses[g] - blueLosses[b]);
        if (blackness[i] >= INK_BLACKNESS) {
            inkPixelsCount++;
        }
    }
    if (inkPixelsCount === 0 || transparentPixelsCount < MIN_TRANSPARENT_PART * pixelsCount) {
        return null;
    }

    const maxLineThickness = getMaxLineThickness(Math.max(width, height));
    const lineThicknesses = new Uint32Array(maxLineThickness + 1);
    const shades = new Uint32Array(SHADES_COUNT);
    let stretchesCount = 0;
    let isolatedCount = 0;
    let linesCount = 0;
    let transparentSidesCount = 0;
    let lightSidesCount = 0;

    const scanLine = (offset: number, step: number, length: number) => {
        const isInk = (n: number) => blackness[offset + n * step] >= INK_BLACKNESS;
        const getAlpha = (n: number) => data[4 * (offset + n * step) + 3];

        // The nearest pixel can be a mix of both colors, so the next one is better
        const getSide = (nearest: number, next: number, inkAlpha: number) => {
            if (nearest < 0 || nearest >= length) {
                return TRANSPARENT;
            }
            const n = next < 0 || next >= length || isInk(next) ? nearest : next;
            return getAlpha(n) < inkAlpha / 2 ? TRANSPARENT : lightness[offset + n * step];
        };

        let start = 0;
        while (start < length) {
            if (!isInk(start)) {
                start++;
                continue;
            }
            let end = start;
            let core = start;
            for (; end < length && isInk(end); end++) {
                if (getAlpha(end) > getAlpha(core)) {
                    core = end;
                }
            }
            const thickness = end - start;
            const maxAlpha = getAlpha(core);
            const left = getSide(start - 1, start - 2, maxAlpha);
            const right = getSide(end, end + 1, maxAlpha);
            start = end;

            // Thin lines are translucent in a downscaled image, but so are wide shadows and smooth edges
            const isIsolated = left === TRANSPARENT && right === TRANSPARENT;
            if (maxAlpha < OPAQUE_ALPHA && (!isIsolated || thickness > 3 || maxAlpha < 1.5 * VISIBLE_ALPHA)) {
                continue;
            }

            stretchesCount++;
            const coreLightness = lightness[offset + core * step];
            const changedLightness = Math.min(255, coreLightness + INK_LIGHTENING * blackness[offset + core * step]);
            [left, right].forEach((side) => {
                if (side === TRANSPARENT) {
                    transparentSidesCount++;
                } else if (Math.abs(changedLightness - side) < (side - coreLightness) / 2) {
                    lightSidesCount++;
                }
            });
            if (isIsolated) {
                isolatedCount++;
                shades[Math.floor(coreLightness * SHADES_COUNT / 256)]++;
                if (thickness <= maxLineThickness) {
                    linesCount++;
                    lineThicknesses[thickness]++;
                }
            }
        }
    };

    for (let y = 0; y < height; y++) {
        scanLine(y * width, 1, width);
    }
    for (let x = 0; x < width; x++) {
        scanLine(x, width, height);
    }

    if (stretchesCount < Math.max(8, 0.06 * (width + height))) {
        return null;
    }

    let sameShadeCount = 0;
    for (let i = 0; i <= SHADES_COUNT - SAME_SHADES_COUNT; i++) {
        sameShadeCount = Math.max(sameShadeCount, shades[i] + shades[i + 1] + shades[i + 2]);
    }
    const linesPart = linesCount / stretchesCount;
    const isolatedPart = isolatedCount / stretchesCount;
    const isOneShade = sameShadeCount > 0.9 * isolatedCount;
    const isShaded = sameShadeCount < 0.5 * isolatedCount;
    const hasLines = linesPart >= (isShaded ? 0.5 : 0.15) || (isOneShade && linesCount > 0.25 * (width + height));
    const hasShapes = isOneShade && isolatedPart >= 0.35;
    if (!hasLines && !hasShapes) {
        return null;
    }

    // The height of a tall image makes the limit so large that small shapes (e.g. the nodes of a tree) count as lines
    const thinLinesCount = lineThicknesses.subarray(0, getMaxLineThickness(width) + 1).reduce((sum, count) => sum + count, 0);
    const measuredCount = thinLinesCount > MIN_THIN_LINES_PART * linesCount ? thinLinesCount : linesCount;
    // Shapes are thicker than all lines
    let medianThickness = linesCount === 0 ? maxLineThickness : 0;
    for (let count = 0; medianThickness < maxLineThickness && count < measuredCount / 2;) {
        count += lineThicknesses[++medianThickness];
    }

    return {
        hasLightNeighbors: lightSidesCount > 0.02 * transparentSidesCount,
        lineThickness: medianThickness / width,
    };
}

/**
 * Recognizes images without transparency by the first bytes of a file, so that they don't have to be decoded.
 */
export function isOpaqueImage(header: Uint8Array): boolean {
    const text = String.fromCharCode(...header);
    if (text.startsWith('\x89PNG')) {
        const colorType = header[25];
        // One color is transparent if there is a "tRNS" chunk before the pixels
        return (colorType === 0 || colorType === 2) && /tRNS|IDAT/.exec(text)?.[0] === 'IDAT';
    }
    if (text.startsWith('RIFF') && text.startsWith('WEBPVP8', 8)) {
        const hasAlphaFlag = Boolean(header[20] & 0x10);
        return text[15] === ' ' || (text[15] === 'X' && !hasAlphaFlag);
    }
    return text.startsWith('\xFF\xD8\xFF');
}

/**
 * Recognizes raster images that have only one frame by the first bytes of a file.
 */
export function isStillImage(header: Uint8Array): boolean {
    const text = String.fromCharCode(...header);
    if (text.startsWith('GIF')) {
        // Animations have a delay between the frames, or are repeated
        const delay = text.split('!\xF9\x04')[1]?.slice(1, 3) ?? '\0\0';
        return delay === '\0\0' && !text.includes('NETSCAPE');
    }
    if (text.startsWith('RIFF') && text.startsWith('WEBP', 8)) {
        return !text.startsWith('VP8X', 12) || !(header[20] & 0x02);
    }
    return text.startsWith('\xFF\xD8\xFF') || text.startsWith('ftypavif', 4) ||
        (text.startsWith('\x89PNG') && /acTL|IDAT/.exec(text)?.[0] !== 'acTL');
}
