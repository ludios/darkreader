import type {RGBA} from '../../utils/color';

export interface CutoutDetails {
    // The color around the object
    fill: RGBA;
    // Opacity of each pixel: 0 where the fill is, 255 inside of the object
    mask: Uint8Array;
}

const MAX_FILL_DIFFERENCE = 6;
const MAX_FLAT_FILL_DIFFERENCE = 2;
const MIN_FILL_BORDER_PART = 0.5;
const MIN_FLAT_BORDER_PART = 0.5;
const MIN_FILL_CORNERS_COUNT = 3;
const MIN_FILL_PART = 0.04;

const MAX_SPECK_PART = 0.0005;

const MAX_BLACK_LIGHTNESS = 48;
const MAX_BLACK_PART = 0.8;
const MAX_DARK_LIGHTNESS = 100;
const MAX_LETTER_LIGHTNESS = 150;
const MIN_LETTER_DIFFERENCE = 64;
const MAX_LETTER_PART = 0.012;
const LETTER_MARGIN = 3;
const MIN_FILLED_ROW_PART = 0.7;
const MIN_LETTERS_COUNT = 3;
const MIN_INNER_PART = 0.2;
const MIN_DARK_INNER_PART = 0.5;
const MAX_THIN_DARK_PART = 0.2;

const EDGE_SIZE = 3;
const MIN_SHARP_DIFFERENCE = 48;

function getBorder(width: number, height: number) {
    const border: number[] = [];
    for (let x = 0; x < width; x++) {
        border.push(x, (height - 1) * width + x);
    }
    for (let y = 1; y < height - 1; y++) {
        border.push(y * width, (y + 1) * width - 1);
    }
    return border;
}

// Returns null if the border isn't opaque
function getMostCommonColor(data: Uint8ClampedArray, pixels: number[]): RGBA | null {
    const counts = new Map<number, number>();
    let color = 0;
    let maxCount = 0;
    for (const i of pixels) {
        const d = 4 * i;
        if (data[d + 3] < 255) {
            return null;
        }
        const value = data[d] << 16 | data[d + 1] << 8 | data[d + 2];
        const count = (counts.get(value) ?? 0) + 1;
        counts.set(value, count);
        if (count > maxCount) {
            maxCount = count;
            color = value;
        }
    }
    return {r: color >> 16, g: (color >> 8) & 255, b: color & 255, a: 1};
}

/**
 * Finds the object in an image that has a border of one color, e.g. a product on white, by filling the image
 * from its border. Returns null if there is no such border, or if the object would be hard to see on a dark
 * background, e.g. black text.
 */
export function analyzeCutout(data: Uint8ClampedArray, width: number, height: number): CutoutDetails | null {
    const pixelsCount = width * height;
    const border = getBorder(width, height);
    const fill = getMostCommonColor(data, border);
    if (!fill) {
        return null;
    }

    const {r, g, b} = fill;
    const getDifference = (i: number) => {
        return Math.max(Math.abs(data[4 * i] - r), Math.abs(data[4 * i + 1] - g), Math.abs(data[4 * i + 2] - b));
    };
    let fillBorderCount = 0;
    let flatBorderCount = 0;
    for (const i of border) {
        const difference = getDifference(i);
        fillBorderCount += Number(difference <= MAX_FILL_DIFFERENCE);
        flatBorderCount += Number(difference <= MAX_FLAT_FILL_DIFFERENCE);
    }
    // White at the top of a photo is the sky
    const corners = [0, width - 1, pixelsCount - width, pixelsCount - 1];
    const fillCornersCount = corners.filter((i) => getDifference(i) <= MAX_FILL_DIFFERENCE).length;
    if (fillCornersCount < MIN_FILL_CORNERS_COUNT || fillBorderCount < MIN_FILL_BORDER_PART * border.length || flatBorderCount < MIN_FLAT_BORDER_PART * fillBorderCount) {
        return null;
    }

    const differences = new Uint8Array(pixelsCount);
    for (let i = 0; i < pixelsCount; i++) {
        differences[i] = getDifference(i);
    }

    const queue = new Int32Array(pixelsCount);
    let queueStart = 0;
    let queueEnd = 0;
    // Adds the pixels next to the first one of the queue, if they have this value, and gives them another
    const spread = (values: Uint8Array, from: number, to: number) => {
        const i = queue[queueStart++];
        const x = i % width;
        if (x > 0 && values[i - 1] === from) {
            values[i - 1] = to;
            queue[queueEnd++] = i - 1;
        }
        if (x < width - 1 && values[i + 1] === from) {
            values[i + 1] = to;
            queue[queueEnd++] = i + 1;
        }
        if (i >= width && values[i - width] === from) {
            values[i - width] = to;
            queue[queueEnd++] = i - width;
        }
        if (i < pixelsCount - width && values[i + width] === from) {
            values[i + width] = to;
            queue[queueEnd++] = i + width;
        }
    };

    // Filling only where all pixels around have the color too doesn't get through small gaps in the edge of a white object
    const OBJECT = 0;
    const NARROW = 1;
    const WIDE = 2;
    const FILLED = 3;
    const states = new Uint8Array(pixelsCount);
    const isFillColor = (i: number) => differences[i] <= MAX_FILL_DIFFERENCE;
    for (let y = 0, i = 0; y < height; y++) {
        for (let x = 0; x < width; x++, i++) {
            if (!isFillColor(i)) {
                continue;
            }
            states[i] = WIDE;
            const left = x > 0 ? -1 : 0;
            const right = x < width - 1 ? 1 : 0;
            const top = y > 0 ? -width : 0;
            const bottom = y < height - 1 ? width : 0;
            if (!(
                isFillColor(i + left) && isFillColor(i + right) && isFillColor(i + top) && isFillColor(i + bottom) &&
                isFillColor(i + top + left) && isFillColor(i + top + right) && isFillColor(i + bottom + left) && isFillColor(i + bottom + right)
            )) {
                states[i] = NARROW;
            }
        }
    }
    for (const i of border) {
        if (states[i] !== OBJECT) {
            states[i] = FILLED;
            queue[queueEnd++] = i;
        }
    }
    while (queueStart < queueEnd) {
        spread(states, WIDE, FILLED);
    }
    queueStart = 0;
    for (let step = 0; step < 3; step++) {
        for (const end = queueEnd; queueStart < end;) {
            spread(states, NARROW, FILLED);
        }
    }
    if (queueEnd < MIN_FILL_PART * pixelsCount) {
        return null;
    }

    // Calls back with the sizes of the separate pieces that have this value. Their pixels are in the queue
    const forEachPiece = (values: Uint8Array, value: number, callback: (area: number) => void) => {
        for (let i = 0; i < pixelsCount; i++) {
            if (values[i] !== value) {
                continue;
            }
            values[i] = value + 1;
            queue[0] = i;
            queueStart = 0;
            queueEnd = 1;
            while (queueStart < queueEnd) {
                spread(values, value, value + 1);
            }
            callback(queueEnd);
        }
    };

    // Compression leaves specks around the object
    const pieces = new Uint8Array(pixelsCount);
    for (let i = 0; i < pixelsCount; i++) {
        pieces[i] = Number(states[i] !== FILLED);
    }
    forEachPiece(pieces, 1, (area) => {
        if (area < MAX_SPECK_PART * pixelsCount && queue.subarray(0, area).every((i) => differences[i] < MIN_LETTER_DIFFERENCE)) {
            queue.subarray(0, area).forEach((i) => states[i] = FILLED);
        }
    });

    const getLightness = (i: number) => 0.3 * data[4 * i] + 0.59 * data[4 * i + 1] + 0.11 * data[4 * i + 2];
    let objectCount = 0;
    let innerCount = 0;
    let darkCount = 0;
    let blackCount = 0;
    for (let i = 0; i < pixelsCount; i++) {
        if (states[i] !== OBJECT) {
            continue;
        }
        const lightness = getLightness(i);
        objectCount++;
        darkCount += Number(lightness < MAX_DARK_LIGHTNESS);
        // The colors at the edges are mixed with the fill
        if (states[i - 2] === OBJECT && states[i + 2] === OBJECT && states[i - 2 * width] === OBJECT && states[i + 2 * width] === OBJECT) {
            innerCount++;
            blackCount += Number(lightness < MAX_BLACK_LIGHTNESS);
        }
    }
    if (objectCount === 0) {
        return null;
    }
    const innerPart = innerCount / objectCount;
    const isLineArt = innerPart < MIN_INNER_PART || (innerPart < MIN_DARK_INNER_PART && darkCount > MAX_THIN_DARK_PART * objectCount);
    if (isLineArt || blackCount > MAX_BLACK_PART * innerCount) {
        return null;
    }

    // A letter has the fill above and below, unlike a dark line at the edge of a light object
    const isRowFilled = (left: number, right: number, y: number) => {
        if (y < 0 || y >= height) {
            return true;
        }
        const row = states.subarray(y * width + left, y * width + right + 1);
        return row.filter((state) => state === FILLED).length >= MIN_FILLED_ROW_PART * row.length;
    };
    let lettersCount = 0;
    for (let i = 0; i < pixelsCount; i++) {
        pieces[i] = Number(differences[i] >= MIN_LETTER_DIFFERENCE);
    }
    forEachPiece(pieces, 1, (area) => {
        if (area > MAX_LETTER_PART * pixelsCount) {
            return;
        }
        let left = width;
        let right = 0;
        let top = height;
        let bottom = 0;
        let minLightness = 255;
        for (let q = 0; q < area; q++) {
            const x = queue[q] % width;
            const y = Math.floor(queue[q] / width);
            left = Math.min(left, x);
            right = Math.max(right, x);
            top = Math.min(top, y);
            bottom = Math.max(bottom, y);
            minLightness = Math.min(minLightness, getLightness(queue[q]));
        }
        if (minLightness < MAX_LETTER_LIGHTNESS && isRowFilled(left, right, top - LETTER_MARGIN) && isRowFilled(left, right, bottom + LETTER_MARGIN)) {
            lettersCount++;
        }
    });
    if (lettersCount >= MIN_LETTERS_COUNT) {
        return null;
    }

    // The fill is never narrower than the distance between these pixels, except for specks
    const isNearFill = (x: number, y: number) => {
        const left = Math.max(0, x - EDGE_SIZE);
        const right = Math.min(width - 1, x + EDGE_SIZE);
        const top = Math.max(0, y - EDGE_SIZE) * width;
        const bottom = Math.min(height - 1, y + EDGE_SIZE) * width;
        const middle = y * width;
        return states[middle + left] === FILLED || states[middle + right] === FILLED ||
            states[top + x] === FILLED || states[bottom + x] === FILLED ||
            states[top + left] === FILLED || states[top + right] === FILLED ||
            states[bottom + left] === FILLED || states[bottom + right] === FILLED;
    };

    // Makes the edges smooth
    const mask = new Uint8Array(pixelsCount);
    for (let y = 0, i = 0; y < height; y++) {
        for (let x = 0; x < width; x++, i++) {
            if (states[i] === FILLED) {
                continue;
            }
            mask[i] = 255;
            if (!isNearFill(x, y)) {
                continue;
            }
            let count = 0;
            let filledAroundCount = 0;
            let maxDifference = 0;
            for (let y1 = Math.max(0, y - EDGE_SIZE); y1 <= Math.min(height - 1, y + EDGE_SIZE); y1++) {
                for (let x1 = Math.max(0, x - EDGE_SIZE); x1 <= Math.min(width - 1, x + EDGE_SIZE); x1++) {
                    const j = y1 * width + x1;
                    count++;
                    filledAroundCount += Number(states[j] === FILLED);
                    maxDifference = Math.max(maxDifference, differences[j]);
                }
            }
            // A pixel at a sharp edge is a mix of both colors
            const opacity = maxDifference >= MIN_SHARP_DIFFERENCE ?
                (1.1 * differences[i] / maxDifference) ** 2 :
                1.6 * (1 - filledAroundCount / count);
            mask[i] = 255 * Math.min(1, opacity);
        }
    }
    return {fill, mask};
}
