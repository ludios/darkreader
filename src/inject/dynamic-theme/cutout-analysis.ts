import type {RGBA} from '../../utils/color';

export interface CutoutDetails {
    // The color around the object
    fill: RGBA;
    // Size of the arrays, which are larger than the image by CUTOUT_MARGIN on each side
    width: number;
    height: number;
    // Opacity of each pixel: 0 where the fill is, 255 inside of the object
    opacity: Uint8Array;
    // 255 where dark text and lines are, which couldn't be seen on a dark background
    labels: Uint8Array | null;
    // Whether the object, or a shadow around it, is hard to tell apart from the fill
    isLight: boolean;
}

export const CUTOUT_MARGIN = 4;

const MAX_FILL_DIFFERENCE = 6;
const FILL_TOLERANCES = [2, 4, MAX_FILL_DIFFERENCE];
const MIN_TOLERATED_PART = 0.93;
const MIN_FILL_BORDER_PART = 0.5;
const MIN_FLAT_BORDER_PART = 0.5;
const MIN_FILL_PART = 0.04;
const MIN_CORNERS_FILL_PART = 0.004;
const MIN_FILL_CORNERS_COUNT = 3;
const MIN_EXACT_SIDE_PART = 0.3;
const MIN_SHARP_EDGE_PART = 0.75;
const MIN_TIGHT_SHARP_EDGE_PART = 0.45;
const MIN_SHARP_DIFFERENCE = 64;
const MAX_SIDE_LINE_WIDTH = 0.01;
const MAX_SIDE_LINE_DIFFERENCE = 32;

const MAX_SPECK_PART = 0.0005;
const MIN_RECTANGLE_PART = 0.02;
const MIN_RECTANGLE_DENSITY = 0.9;

const MIN_LABEL_DIFFERENCE = 24;
const MAX_LABEL_LIGHTNESS = 110;
const MIN_LABEL_FILL_LIGHTNESS = 200;
const MAX_LABEL_THICKNESS = 0.04;
const MAX_LABELS_COUNT = 8;
const MIN_LABEL_INK_PART = 0.1;
const MAX_LETTER_THICKNESS = 0.12;
const MAX_LETTERS_COUNT = 2;
const MIN_GRAY_LABEL_AREA = 10;
const MIN_GRAY_LETTER_AREA = 3;
const MAX_GRAY_LETTERS_COUNT = 30;

const MIN_HOLE_AREA = 30;
const MIN_HOLE_THICKNESS = 3;
const MAX_NARROW_GAP_THICKNESS = 4;
const MAX_LIGHT_OBJECT_SHARP_EDGE_PART = 0.2;
const MAX_LIGHT_OBJECT_SHARP_EDGE_PART_WITHOUT_SHADOWS = 0.5;
const MAX_WHITE_OBJECT_DIFFERENCE = 80;
const MIN_WHITE_OBJECT_PART = 0.8;
const MAX_RIM_DIFFERENCE = 24;
const MIN_RIM_PART = 0.2;
const MAX_EXACT_DIFFERENCE = 1;
const MIN_EXACT_BORDER_PART = 0.6;
const MIN_FACE_PART = 0.001;
const MIN_LOST_FACE_PART = 0.25;
const MAX_FACE_OPEN_PART = 0.15;
const MIN_STEPPED_FACE_PART = 0.1;
const MIN_FACE_STEP_PART = 0.3;
const MIN_EXACT_HOLE_PART = 0.4;
const MIN_LIGHT_OBJECT_HOLE_THICKNESS = 5;
const MAX_PLUG_PART = 0.015;
const MIN_PLUG_EDGE_DIFFERENCE = 100;
const MIN_PLUG_CORNERS_AREA = 0.8;
const MIN_PLUG_CORNER_AREA = 0.2;

const OUTLINE_RADIUS = 0.014;
const MAX_OUTLINED_DIFFERENCE = 48;
const MIN_OUTLINE_DENSITY = 0.2;
const MAX_OUTLINED_HOLE_PART = 0.005;

const MAX_MASK_SHIFT = 5;
const MAX_MASK_OUTLINE_DISTANCE = 10;
const MIN_MASK_OUTLINE_PART = 0.3;
const MIN_BEND = 8;
const MIN_BENDS_COUNT = 8;
const MIN_BADGE_BENDS_PART = 0.25;
const MIN_BADGE_SATURATION = 24;
const MIN_SURFACE_PART = 0.05;
const MAX_SURFACE_SHADE_RANGE = 8;
const MAX_SMOOTH_RANGE = 4;
const MIN_SMOOTH_CUT_PART = 0.15;
const MIN_CLOSED_AREA_MASK = 64;

const MAX_HOLE_ISLANDS_COUNT = 1;
const MAX_HOLE_OUTLINE_PER_AREA = 74;
const MAX_HOLE_OUTLINE_PER_WIDTH = 3.5;
const MIN_WIDE_HOLE_THICKNESS = 0.05;
const MIN_WIDE_HOLE_FLAT_PART = 0.9;
const MAX_WIDE_HOLE_OUTLINE_PER_AREA = 200;
const MIN_LARGE_HOLES_PART = 0.06;
const MAX_HOLE_SHADE_RATIO = 10;

const MAX_SHADOW_DIFFERENCE = 150;
const MAX_REFLECTION_DIFFERENCE = 230;
const MAX_SHADOW_STEP = 5;
const MAX_SHADOW_SLOPE = 1800;
const MAX_STEEP_SHADOW_STEP = 20;
const MAX_REFLECTION_SLOPE = 0.05;
const MAX_REFLECTION_GRAIN = 2;
const MAX_SHADOW_NOISE = 16;
const MAX_SHADOW_PART = 0.35;
const MAX_EVEN_SHADOW_PART = 0.05;
const MIN_OPEN_SHADOW_PART = 0.4;
const SHARP_SHADE_EDGE_WEIGHT = 0.35;
const MIN_SIDE_SHADOW_DIFFERENCE = 20;
const MIN_SHARP_SHADE_EDGE_PART = 0.8;
const MIN_STEEP_HOLE_SHARP_EDGE_PART = 0.4;
const MAX_OPEN_HOLE_RIM_PART = 0.05;
const MIN_OPEN_HOLE_OPEN_PART = 0.05;
const MIN_OPEN_HOLE_SHARP_EDGE_PART = 0.5;
const MIN_OPEN_HOLE_CLOSED_SHARP_EDGE_PART = 0.85;
const MIN_SHADE_EDGE_STEP = 16;
const MIN_STEEP_SHADOW_OPEN_PART = 0.1;
const MIN_STEEP_SHADOW_DARK_EDGE_PART = 0.6;
const MIN_STEEP_SHADOW_DARKNESS = 24;
const MIN_SURROUNDING_SHADOW_PART = 0.5;
const MAX_STEEP_SHADOW_PART = 0.15;
const MAX_STEEP_SHADOW_WIDTH = 4;

const MAX_BLACK_SHADE = 48;
const MAX_BLACK_PART = 0.8;
const MAX_DARK_LIGHTNESS = 100;
const MIN_INNER_PART = 0.2;
const MIN_DARK_INNER_PART = 0.5;
const MAX_THIN_DARK_PART = 0.2;

// The pixels of an image and of a margin that repeats its border
interface Grid {
    width: number;
    height: number;
    data: Uint8ClampedArray;
    // The same as 32-bit numbers
    colors: Uint32Array;
    // Differences from the color of the fill
    differences: Uint8Array;
    // The pixels that the fill from the border hasn't reached
    unfilled: Int32Array;
    // The visited pixels
    queue: Int32Array;
}

// The first and last column and row
interface Bounds {
    left: number;
    top: number;
    right: number;
    bottom: number;
}

// Repeats the pixels at the bounds
function addMargin<T extends Uint8Array | Uint32Array>(pixels: T, imageWidth: number, imageHeight: number, {left, top, right, bottom}: Bounds): T {
    const width = imageWidth + 2 * CUTOUT_MARGIN;
    const height = imageHeight + 2 * CUTOUT_MARGIN;
    const result = new (pixels.constructor as new (length: number) => T)(width * height);
    for (let y = 0; y < height; y++) {
        const sourceY = Math.min(bottom, Math.max(top, y - CUTOUT_MARGIN));
        const row = pixels.subarray(sourceY * imageWidth, (sourceY + 1) * imageWidth);
        const start = y * width;
        result.set(row, start + CUTOUT_MARGIN);
        result.fill(row[left], start, start + CUTOUT_MARGIN + left);
        result.fill(row[right], start + CUTOUT_MARGIN + right + 1, start + width);
    }
    return result;
}

function createGrid(data: Uint8ClampedArray, imageWidth: number, imageHeight: number, bounds: Bounds): Grid {
    const width = imageWidth + 2 * CUTOUT_MARGIN;
    const height = imageHeight + 2 * CUTOUT_MARGIN;
    const pixels = addMargin(new Uint32Array(data.buffer, data.byteOffset, imageWidth * imageHeight), imageWidth, imageHeight, bounds);
    return {
        width,
        height,
        data: new Uint8ClampedArray(pixels.buffer),
        colors: pixels,
        differences: new Uint8Array(width * height),
        unfilled: new Int32Array(0),
        queue: new Int32Array(width * height),
    };
}

function getBorder({width, height}: Grid): number[] {
    const border: number[] = [];
    const end = height - 1 - CUTOUT_MARGIN;
    for (let x = CUTOUT_MARGIN; x < width - CUTOUT_MARGIN; x++) {
        border.push(CUTOUT_MARGIN * width + x, end * width + x);
    }
    for (let y = CUTOUT_MARGIN + 1; y < end; y++) {
        border.push(y * width + CUTOUT_MARGIN, (y + 1) * width - 1 - CUTOUT_MARGIN);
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

function getColorDifference(data: Uint8ClampedArray, i: number, {r, g, b}: RGBA) {
    return Math.max(Math.abs(data[4 * i] - r), Math.abs(data[4 * i + 1] - g), Math.abs(data[4 * i + 2] - b));
}

function getLightness(data: Uint8ClampedArray, i: number) {
    return 0.3 * data[4 * i] + 0.59 * data[4 * i + 1] + 0.11 * data[4 * i + 2];
}

// Returns how many rows or columns to leave out for a thin, even line that is darker than what is behind it
function getSideLineWidth(data: Uint8ClampedArray, size: number, length: number, getIndex: (distance: number, position: number) => number) {
    const maxWidth = Math.ceil(MAX_SIDE_LINE_WIDTH * size);
    if (size <= 2 * (maxWidth + 1)) {
        return 0;
    }
    const [start, end] = [0, length - 1].map((position) => getIndex(maxWidth + 1, position));
    const fill = getMostCommonColor(data, [start, end]);
    if (!fill || getColorDifference(data, end, fill) > MAX_FILL_DIFFERENCE) {
        return 0;
    }
    const maxLightness = getLightness(data, start) - MAX_FILL_DIFFERENCE;
    const isLine = (distance: number) => {
        const color = getMostCommonColor(data, [getIndex(distance, 0)]);
        for (let position = 0; color && position < length; position++) {
            const i = getIndex(distance, position);
            if (data[4 * i + 3] < 255 || getLightness(data, i) >= maxLightness || getColorDifference(data, i, color) > MAX_SIDE_LINE_DIFFERENCE) {
                return false;
            }
        }
        return color !== null;
    };
    let width = 0;
    while (width <= maxWidth && isLine(width)) {
        width++;
    }
    // Scaling mixes the pixels next to the line with it
    return width > 0 && width <= maxWidth ? width + 1 : 0;
}

function getBoundsWithoutLines(data: Uint8ClampedArray, width: number, height: number): Bounds {
    return {
        left: getSideLineWidth(data, width, height, (x, y) => y * width + x),
        top: getSideLineWidth(data, height, width, (y, x) => y * width + x),
        right: width - 1 - getSideLineWidth(data, width, height, (x, y) => (y + 1) * width - 1 - x),
        bottom: height - 1 - getSideLineWidth(data, height, width, (y, x) => (height - 1 - y) * width + x),
    };
}

// Changes the value of the pixels that are connected to those at the start of the queue. Returns their count
function spread({width, queue}: Grid, values: Uint8Array, count: number, from: number, to: number, maxSteps = Infinity) {
    const offsets = [-1, 1, -width, width];
    let start = 0;
    for (let step = 0; step < maxSteps && start < count; step++) {
        for (const end = count; start < end; start++) {
            const i = queue[start];
            for (let k = 0; k < 4; k++) {
                const j = i + offsets[k];
                if (values[j] === from) {
                    values[j] = to;
                    queue[count++] = j;
                }
            }
        }
    }
    return count;
}

// Calls back with each separate piece of the pixels that are inside. They are only valid during the call
function forEachPiece(grid: Grid, pixels: Int32Array | number[], isInside: (i: number) => boolean, callback: (piece: Int32Array) => void) {
    const {queue} = grid;
    const values = new Uint8Array(queue.length);
    for (const i of pixels) {
        values[i] = Number(isInside(i));
    }
    for (const i of pixels) {
        if (values[i] === 1) {
            values[i] = 2;
            queue[0] = i;
            callback(queue.subarray(0, spread(grid, values, 1, 1, 2)));
        }
    }
}

const OBJECT = 0;
const NARROW = 1;
const WIDE = 2;
const FILLED = 3;
// The outermost pixels are never visited, so the neighbors of a visited pixel always exist
const OUTSIDE = 4;

// Filling only where all pixels around have the color too doesn't get through small gaps in the edge of a white object
function fillFromBorder(grid: Grid, border: number[], tolerance: number) {
    const {width, height, differences, queue} = grid;
    const states = new Uint8Array(width * height);
    // How many pixels up to this one have the color
    const rows = new Uint8Array(width * height);
    for (let i = 0, count = 0; i < rows.length; i++) {
        count = differences[i] <= tolerance ? Math.min(3, count + 1) : 0;
        rows[i] = count;
    }
    for (let y = 1; y < height - 1; y++) {
        for (let i = y * width + 1; i < (y + 1) * width - 1; i++) {
            if (rows[i] > 0) {
                states[i] = rows[i - width + 1] === 3 && rows[i + 1] === 3 && rows[i + width + 1] === 3 ? WIDE : NARROW;
            }
        }
    }
    let count = 0;
    for (const i of border) {
        if (states[i] !== OBJECT) {
            states[i] = FILLED;
            queue[count++] = i;
        }
    }
    count = spread(grid, states, count, WIDE, FILLED);
    spread(grid, states, count, NARROW, FILLED, 3);

    for (let x = 0; x < width; x++) {
        states[x] = states[states.length - 1 - x] = OUTSIDE;
    }
    for (let y = 0; y < height; y++) {
        states[y * width] = states[(y + 1) * width - 1] = OUTSIDE;
    }
    count = 0;
    for (let y = 1; y < height - 1; y++) {
        for (let i = y * width + 1; i < (y + 1) * width - 1; i++) {
            if (states[i] !== FILLED) {
                queue[count++] = i;
            }
        }
    }
    grid.unfilled = queue.slice(0, count);
    return states;
}

interface Gap {
    pixels: Int32Array;
    // Half of the width at the widest place, in pixels
    thickness: number;
    // Which part of its outline is next to the fill
    openPart: number;
    // The part of the edges that only a thin light line separates from the fill
    rimPart: number;
    // Which part has the exact color of the fill, except at its edges
    exactPart: number;
    hasSharpEdges: boolean;
    hasDarkEdges: boolean;
    isFlat: boolean;
    islandsCount: number;
    // Its outline is long, both for its area and for its thickness
    isWinding: boolean;
    // Too wide and too even for the white around text
    isWide: boolean;
    // The shadow of the object in the hole
    shade?: number[];
}

// Peels the piece like an onion. Its pixels must have the value 1, and get the value 2
function getThickness({width}: Grid, values: Uint8Array, pixels: Int32Array, onInnerPixel?: (i: number, depth: number) => void) {
    const offsets = [-1, 1, -width, width];
    let layer: number[] = [];
    for (const i of pixels) {
        if (!values[i - 1] || !values[i + 1] || !values[i - width] || !values[i + width]) {
            layer.push(i);
        }
    }
    layer.forEach((i) => values[i] = 2);
    let thickness = 0;
    while (layer.length > 0) {
        thickness++;
        const next: number[] = [];
        for (const i of layer) {
            for (const offset of offsets) {
                if (values[i + offset] === 1) {
                    values[i + offset] = 2;
                    next.push(i + offset);
                    onInnerPixel?.(i + offset, thickness);
                }
            }
        }
        layer = next;
    }
    return thickness;
}

// Describes an area that has about the color of the fill, but that the fill didn't reach
function measureGap(grid: Grid, states: Uint8Array, values: Uint8Array, pixels: Int32Array, tolerance: number): Gap {
    const {width, height, differences} = grid;
    const offsets = [-1, 1, -width, width];
    pixels.forEach((i) => values[i] = 1);

    let openCount = 0;
    let rimCount = 0;
    const edgeDifferences: number[] = [];
    for (const i of pixels) {
        for (const offset of offsets) {
            if (values[i + offset]) {
                continue;
            }
            const isOpen = states[i + offset] === FILLED;
            let isRim = false;
            let maxDifference = 0;
            // Beyond the outside is the other side of the image
            for (let step = 1; step <= 4 && states[i + step * offset] !== OUTSIDE; step++) {
                maxDifference = Math.max(maxDifference, differences[i + step * offset]);
                isRim ||= !isOpen && maxDifference < MAX_RIM_DIFFERENCE && states[i + step * offset] === FILLED;
            }
            openCount += Number(isOpen);
            rimCount += Number(isRim);
            edgeDifferences.push(maxDifference);
        }
    }
    edgeDifferences.sort((a, b) => a - b);
    const edgesCount = edgeDifferences.length;
    const getQuantile = (part: number) => edgeDifferences[Math.floor(part * edgesCount)];

    // The shading of a white object isn't flat
    const counts = new Array<number>(MAX_FILL_DIFFERENCE + 3).fill(0);
    let exactCount = 0;
    let notEdgeCount = 0;
    let innerCount = 0;
    const thickness = getThickness(grid, values, pixels, (i, depth) => {
        exactCount += Number(differences[i] <= tolerance);
        notEdgeCount++;
        if (depth > 1) {
            counts[differences[i] + 1]++;
            innerCount++;
        }
    });
    const maxCount = Math.max(...counts.slice(1, -1).map((count, i) => counts[i] + count + counts[i + 2]));

    // Every island inside changes the balance of pixels and edges. Compression leaves specks, which don't count
    const all = Array.from(pixels);
    for (let step = 0, start = 0; step < 2; step++) {
        for (const end = all.length; start < end; start++) {
            for (const offset of offsets) {
                const j = all[start] + offset;
                if (!values[j] && differences[j] < MIN_SHARP_DIFFERENCE) {
                    values[j] = 2;
                    all.push(j);
                }
            }
        }
    }
    let balance = 0;
    for (const i of all) {
        const right = Number(values[i + 1] > 0);
        const bottom = Number(values[i + width] > 0);
        balance += 1 - right - bottom + (right & bottom & Number(values[i + width + 1] > 0));
    }
    all.forEach((i) => values[i] = 0);

    return {
        pixels,
        thickness,
        openPart: openCount / edgesCount,
        rimPart: rimCount / edgesCount,
        exactPart: exactCount / Math.max(1, notEdgeCount),
        hasSharpEdges: getQuantile(0.1) >= 8 && getQuantile(0.25) >= 12 && getQuantile(0.5) >= 18,
        hasDarkEdges: getQuantile(0.9) >= MIN_PLUG_EDGE_DIFFERENCE,
        isFlat: innerCount < 9 || maxCount >= 0.8 * innerCount,
        islandsCount: 1 - balance,
        isWinding: edgesCount ** 2 > MAX_HOLE_OUTLINE_PER_AREA * pixels.length && edgesCount * thickness > MAX_HOLE_OUTLINE_PER_WIDTH * pixels.length,
        isWide: thickness >= MIN_WIDE_HOLE_THICKNESS * Math.sqrt(width * height) && maxCount >= MIN_WIDE_HOLE_FLAT_PART * innerCount &&
            edgesCount ** 2 <= MAX_WIDE_HOLE_OUTLINE_PER_AREA * pixels.length,
    };
}

// The shiny side of a plug can be as white as the background. It's small, has dark edges, and nearly fills the area
// between its four corners. The inside of a handle or a loop of cable is round
function isPlug({width, height}: Grid, {pixels, hasDarkEdges}: Gap) {
    if (!hasDarkEdges || pixels.length > MAX_PLUG_PART * width * height) {
        return false;
    }
    const findFarthest = (getDistance: (x: number, y: number) => number) => {
        let farthest = [0, 0, -Infinity];
        for (const i of pixels) {
            const x = i % width;
            const y = Math.floor(i / width);
            const distance = getDistance(x, y);
            if (distance > farthest[2]) {
                farthest = [x, y, distance];
            }
        }
        return farthest;
    };
    // Finds a diagonal, and the corners on both sides of it. The first steps can find a side instead
    let [x1, y1] = [0, 0];
    let [x2, y2] = [pixels[0] % width, Math.floor(pixels[0] / width)];
    for (let step = 0; step < 4; step++) {
        [x1, y1] = [x2, y2];
        [x2, y2] = findFarthest((x, y) => (x - x1) ** 2 + (y - y1) ** 2);
    }
    const getArea = (x: number, y: number) => ((x2 - x1) * (y - y1) - (y2 - y1) * (x - x1)) / 2;
    const areas = [findFarthest(getArea)[2], findFarthest((x, y) => -getArea(x, y))[2]];
    const cornersArea = areas[0] + areas[1];
    // The gap between two parts that cross is a triangle
    return Math.min(...areas) >= MIN_PLUG_CORNER_AREA * pixels.length &&
        cornersArea >= MIN_PLUG_CORNERS_AREA * pixels.length && cornersArea <= pixels.length;
}

// Compression leaves specks around the object. The margin repeats those at the border
function isSpeck({width, height}: Grid, pixels: Int32Array) {
    const isInImage = (i: number) => {
        const x = i % width;
        const y = Math.floor(i / width);
        return Math.min(x, width - 1 - x, y, height - 1 - y) >= CUTOUT_MARGIN;
    };
    let count = 0;
    return !pixels.some((i) => isInImage(i) && ++count >= MAX_SPECK_PART * width * height);
}

const PLAIN = 0;
const RECTANGLE = 1;
const LABEL = 2;

// Finds text and lines, which have one dark color, and rectangles, which can contain anything.
// Returns null if there is too much text
function classifyObjects(grid: Grid, states: Uint8Array, fill: RGBA) {
    const {width, height, data, differences} = grid;
    const pixelsCount = width * height;
    const kinds = new Uint8Array(pixelsCount);
    const values = new Uint8Array(pixelsCount);
    const fillColor = [fill.r, fill.g, fill.b];
    const canHaveLabels = 0.3 * fill.r + 0.59 * fill.g + 0.11 * fill.b >= MIN_LABEL_FILL_LIGHTNESS;
    const isLabelPixel = (i: number) => differences[i] > MIN_LABEL_DIFFERENCE;
    let labelsCount = 0;
    let lettersCount = 0;
    const grayText: number[] = [];

    forEachPiece(grid, grid.unfilled, (i) => states[i] !== FILLED, (pixels) => {
        let maxDifference = 0;
        let first = pixelsCount;
        let last = 0;
        let left = width;
        let right = 0;
        for (const i of pixels) {
            const x = i % width;
            left = Math.min(left, x);
            right = Math.max(right, x);
            first = Math.min(first, i);
            last = Math.max(last, i);
            maxDifference = Math.max(maxDifference, differences[i]);
        }
        if (maxDifference < MIN_SHARP_DIFFERENCE) {
            if (isSpeck(grid, pixels)) {
                pixels.forEach((i) => states[i] = FILLED);
            }
            return;
        }
        const rowsCount = Math.floor(last / width) - Math.floor(first / width) + 1;
        const density = pixels.length / ((right - left + 1) * rowsCount);
        if (density > MIN_RECTANGLE_DENSITY && pixels.length > MIN_RECTANGLE_PART * pixelsCount) {
            pixels.forEach((i) => kinds[i] = RECTANGLE);
            return;
        }
        if (!canHaveLabels) {
            return;
        }

        const color = [0, 0, 0];
        let count = 0;
        for (const i of pixels) {
            if (differences[i] >= 0.9 * maxDifference) {
                count++;
                color.forEach((_, channel) => color[channel] += data[4 * i + channel]);
            }
        }
        const [r, g, b] = color.map((sum) => sum / count);
        const isDark = 0.3 * r + 0.59 * g + 0.11 * b <= MAX_LABEL_LIGHTNESS;
        // All pixels must be a mix of this color and the fill, and only those at the edges
        const slopes = [r - fillColor[0], g - fillColor[1], b - fillColor[2]].map((difference) => difference / maxDifference);
        let labelCount = 0;
        let inkCount = 0;
        let otherCount = 0;
        let innerCount = 0;
        let mixedCount = 0;
        for (const i of pixels) {
            if (otherCount > 0.1 * pixels.length) {
                return;
            }
            if (!isLabelPixel(i)) {
                continue;
            }
            labelCount++;
            const difference = differences[i];
            inkCount += Number(difference >= 0.5 * maxDifference);
            const isOther = [0, 1, 2].some((channel) => Math.abs(data[4 * i + channel] - fillColor[channel] - difference * slopes[channel]) > 40);
            otherCount += Number(isOther);
            if (
                isLabelPixel(i - 1) && isLabelPixel(i + 1) && isLabelPixel(i - width) && isLabelPixel(i + width) &&
                isLabelPixel(i - 2) && isLabelPixel(i + 2) && isLabelPixel(i - 2 * width) && isLabelPixel(i + 2 * width)
            ) {
                innerCount++;
                mixedCount += Number(difference < 0.8 * maxDifference);
            }
        }
        if (otherCount <= 0.1 * labelCount && (mixedCount <= 0.2 * innerCount || innerCount < 0.2 * labelCount)) {
            // Without the inside of an "O"
            const ink = pixels.filter((i) => differences[i] > MAX_FILL_DIFFERENCE);
            // A white object can have a few dark parts
            if (inkCount < MIN_LABEL_INK_PART * ink.length) {
                return;
            }
            ink.forEach((i) => values[i] = 1);
            const thickness = getThickness(grid, values, ink) / Math.min(width, height);
            if (thickness > MAX_LABEL_THICKNESS) {
                // One could also be a black object
                lettersCount += Number(isDark && thickness <= MAX_LETTER_THICKNESS);
            } else if (isDark) {
                labelsCount++;
                pixels.forEach((i) => kinds[i] = LABEL);
            } else {
                // Gray text can be read on a dark page too, so it's only counted. A drawn line falls into tiny pieces
                labelsCount += Number(pixels.length >= MIN_GRAY_LABEL_AREA);
                // Small letters touch each other, but only at their light edges
                ink.filter((i) => differences[i] >= 0.5 * maxDifference).forEach((i) => grayText.push(i));
            }
        }
    });

    let grayLettersCount = 0;
    forEachPiece(grid, grayText, () => true, (pixels) => grayLettersCount += Number(pixels.length >= MIN_GRAY_LETTER_AREA));
    const hasMuchText = labelsCount > MAX_LABELS_COUNT || lettersCount > MAX_LETTERS_COUNT || grayLettersCount > MAX_GRAY_LETTERS_COUNT;
    return hasMuchText ? null : kinds;
}

const SHADOW = 0;
// Can have any color, and gets steeper towards the object
const REFLECTION = 1;
// In a hole, a shadow can have steep parts, but still only gets darker
const HOLE_SHADOW = 2;
// Between a shadow and the object, or between a hole and the outside, it can be lighter again
const REMAINDER = 3;
// A narrow strip beside something much darker, e.g. below a cable, or in the middle of another shade. It can begin and
// end sharply
const STEEP_SHADOW = 4;
type ShadeKind = typeof SHADOW | typeof REFLECTION | typeof HOLE_SHADOW | typeof REMAINDER | typeof STEEP_SHADOW;

// A shade is a gradient that begins at the fill and gets darker towards the object
function createShadeFinder({width, height, data, differences}: Grid, states: Uint8Array, kinds: Uint8Array, fill: RGBA) {
    const offsets = [-1, 1, -width, width];
    const isGray = (i: number) => {
        const r = fill.r - data[4 * i];
        const g = fill.g - data[4 * i + 1];
        const b = fill.b - data[4 * i + 2];
        return Math.max(r, g, b) - Math.min(r, g, b) <= 6 + 0.1 * differences[i];
    };
    const isDarker = (i: number) => data[4 * i] + data[4 * i + 1] + data[4 * i + 2] < fill.r + fill.g + fill.b;

    // Compression makes the gradient uneven, so averages each pixel with the similar ones around
    const averages = new Uint8Array(width * height);
    const getAverage = (i: number) => {
        if (averages[i] === 0) {
            let sum = 0;
            let count = 0;
            for (let row = i - width; row <= i + width; row += width) {
                for (let j = row - 1; j <= row + 1; j++) {
                    if (Math.abs(differences[j] - differences[i]) <= MAX_SHADOW_NOISE) {
                        sum += differences[j];
                        count++;
                    }
                }
            }
            averages[i] = sum / count;
        }
        return averages[i];
    };

    // Sharp edges aren't grain
    const isGrainy = (i: number) => {
        let grain = 0;
        for (let row = i - 2 * width; row <= i + 2 * width; row += width) {
            for (let j = row - 2; j <= row + 2; j++) {
                if (states[j] >= FILLED || Math.abs(differences[j] - differences[i]) > 2 * MAX_SHADOW_NOISE) {
                    return false;
                }
                grain += Math.abs(differences[j] - getAverage(j));
            }
        }
        return grain > MAX_REFLECTION_GRAIN * 25;
    };

    const darkness = new Uint8Array(width * height);
    // The smaller the image is, the steeper are its gradients, but also the edges of the object
    const maxShadowStep = Math.min(MAX_STEEP_SHADOW_STEP, Math.max(MAX_SHADOW_STEP, MAX_SHADOW_SLOPE / Math.sqrt(width * height)));
    const queues = Array.from({length: 256}, () => [] as number[]);
    // Changes the values of the shade around the pixels from 0 to 1, and returns its pixels
    const findShade = (around: ArrayLike<number>, values: Uint8Array, kind: ShadeKind, canContain?: (i: number) => boolean) => {
        const maxDifference = kind === REFLECTION ? MAX_REFLECTION_DIFFERENCE : MAX_SHADOW_DIFFERENCE;
        const slope = kind === REFLECTION ? MAX_REFLECTION_SLOPE : 0;
        const maxStep = kind === HOLE_SHADOW || kind === STEEP_SHADOW ? MAX_STEEP_SHADOW_STEP : maxShadowStep;
        const pixels: number[] = [];
        // Visits light pixels first, so that a shade only gets darker on the way from the fill
        const visitAround = (i: number, average: number) => {
            for (let k = 0; k < 4; k++) {
                const j = i + offsets[k];
                if (
                    states[j] < FILLED && !values[j] && kinds[j] !== LABEL && differences[j] <= maxDifference + MAX_SHADOW_NOISE &&
                    isDarker(j) && (kind === REFLECTION || isGray(j)) &&
                    Math.abs(getAverage(j) - average) <= maxStep + slope * average &&
                    averages[j] <= maxDifference && (kind >= REMAINDER || averages[j] >= darkness[i] - 2) &&
                    (!canContain || canContain(j))
                ) {
                    values[j] = 1;
                    darkness[j] = Math.max(darkness[i], averages[j]);
                    queues[darkness[j]].push(j);
                    pixels.push(j);
                }
            }
        };
        for (let k = 0; k < around.length; k++) {
            const i = around[k];
            darkness[i] = differences[i];
            visitAround(i, differences[i]);
        }
        for (const queue of queues) {
            for (let k = 0; k < queue.length; k++) {
                visitAround(queue[k], averages[queue[k]]);
            }
            queue.length = 0;
        }
        for (let k = 0; k < around.length; k++) {
            darkness[around[k]] = 0;
        }
        pixels.forEach((i) => darkness[i] = 0);
        return pixels;
    };
    return {averages, isGrainy, findShade};
}

type ShadeFinder = ReturnType<typeof createShadeFinder>;

// A shade can be darker than the difference that makes an edge sharp, so there has to be a step too
function hasSharpEdge({differences}: Grid, i: number, offset: number, minStep = MIN_SHADE_EDGE_STEP) {
    const minDifference = Math.max(MIN_SHARP_DIFFERENCE, differences[i] + minStep);
    return [1, 2, 3, 4].some((step) => differences[i + step * offset] >= minDifference);
}

// Doesn't mistake a colored object with a large shadow for a white one
function isWhiteObject({differences, unfilled}: Grid) {
    const whiteCount = unfilled.reduce((count, i) => count + Number(differences[i] <= MAX_WHITE_OBJECT_DIFFERENCE), 0);
    return whiteCount >= MIN_WHITE_OBJECT_PART * unfilled.length;
}

// White objects on white are easily mistaken for the fill. Few of their edges are sharp
function isLightObject(grid: Grid, states: Uint8Array) {
    const offsets = [-1, 1, -grid.width, grid.width];
    let edgesCount = 0;
    let sharpCount = 0;
    for (const i of grid.unfilled) {
        for (const offset of offsets) {
            if (states[i - offset] === FILLED) {
                edgesCount++;
                sharpCount += Number(hasSharpEdge(grid, i - offset, offset));
            }
        }
    }
    return sharpCount < MAX_LIGHT_OBJECT_SHARP_EDGE_PART * edgesCount;
}

// The faces of a white object can be so light that the fill got into them. The exact color of the fill only reaches
// them through gaps in their edges, or their edge is a step to an even shade. Shadows are open and get darker slowly
function findFaces(grid: Grid, border: number[], states: Uint8Array) {
    const {width, height, differences} = grid;
    const offsets = [-1, 1, -width, width];
    const faces: number[] = [];
    const exactStates = fillFromBorder(grid, border, MAX_EXACT_DIFFERENCE);
    const isInside = (i: number) => differences[i] <= MAX_FILL_DIFFERENCE && exactStates[i] !== FILLED;
    forEachPiece(grid, grid.unfilled, isInside, (pixels) => {
        const part = pixels.length / (width * height);
        const lostCount = pixels.reduce((count, i) => count + Number(states[i] === FILLED && differences[i] > MAX_EXACT_DIFFERENCE), 0);
        if (part < MIN_FACE_PART || lostCount < MIN_LOST_FACE_PART * pixels.length) {
            return;
        }
        let edgesCount = 0;
        let openCount = 0;
        let stepsCount = 0;
        for (const i of pixels) {
            for (const offset of offsets) {
                if (isInside(i + offset)) {
                    continue;
                }
                edgesCount++;
                if (exactStates[i + offset] === FILLED) {
                    openCount++;
                    const shade = differences[i - 2 * offset];
                    const isEven = Math.abs(shade - differences[i - 6 * offset]) <= 1;
                    stepsCount += Number(shade > 2 && isEven && differences[i + 3 * offset] === 0);
                }
            }
        }
        const hasSteps = part >= MIN_STEPPED_FACE_PART && stepsCount >= MIN_FACE_STEP_PART * openCount;
        if (hasSteps || openCount <= MAX_FACE_OPEN_PART * edgesCount) {
            pixels.forEach((i) => faces.push(i));
        }
    });
    return faces;
}

// If the object casts a shadow into the hole, looks at the edges behind the shadow. Returns null if they aren't sharp.
// With the kind REMAINDER, the hole is the background between two parts of the object, and only a shadow separates it
// from the outside
function measureShadedHole(grid: Grid, states: Uint8Array, shadeFinder: ShadeFinder, values: Uint8Array, hole: Gap, kind: ShadeKind = REFLECTION): Gap | null {
    const {width, differences} = grid;
    const offsets = [-1, 1, -width, width];
    hole.pixels.forEach((i) => values[i] = 1);
    // The bright spot on a white object is small next to its shading
    const maxCount = MAX_HOLE_SHADE_RATIO * hole.pixels.length;
    let count = 0;
    const shade = shadeFinder.findShade(hole.pixels, values, kind, () => ++count <= maxCount);
    const pixels = Int32Array.from([...hole.pixels, ...shade]);
    let edgesCount = 0;
    let sharpCount = 0;
    let openCount = 0;
    for (const i of pixels) {
        for (const offset of offsets) {
            if (values[i + offset]) {
                continue;
            }
            edgesCount++;
            if (hasSharpEdge(grid, i, offset)) {
                sharpCount++;
            } else if (states[i + offset] === FILLED && differences[i] - differences[i + offset] < MIN_SHADE_EDGE_STEP) {
                openCount++;
            }
        }
    }
    const sharpPart = count > 0 && count <= maxCount ? sharpCount / edgesCount : 0;
    const openPart = openCount / edgesCount;
    const isShadow = kind === REMAINDER ?
        openPart >= MIN_OPEN_HOLE_OPEN_PART && sharpPart >= Math.max(MIN_OPEN_HOLE_SHARP_EDGE_PART, MIN_OPEN_HOLE_CLOSED_SHARP_EDGE_PART * (1 - openPart)) :
        sharpPart >= MIN_SHARP_SHADE_EDGE_PART;
    const thickness = isShadow ? getThickness(grid, values, pixels) : 0;
    pixels.forEach((i) => values[i] = 0);
    if (isShadow) {
        return {...hole, shade, thickness, openPart};
    }
    // The search can go around a steep part of a shadow, or into the shading of a dark object, but still finds many
    // sharp edges. The highlight on an object has none
    return kind === REFLECTION && sharpPart >= MIN_STEEP_HOLE_SHARP_EDGE_PART ? measureShadedHole(grid, states, shadeFinder, values, hole, HOLE_SHADOW) : null;
}

// Between the legs of a chair or inside of a handle, the background looks the same as around the object.
// White parts of the object itself aren't as flat, have soft edges, are far from the background, or wind around text.
// Only a hole that is open to the outside, behind a shadow, can be uneven
// Returns the pixels of the shadows in the holes
function fillHoles(grid: Grid, states: Uint8Array, kinds: Uint8Array, gaps: Gap[], shadeFinder: ShadeFinder) {
    const {width, height, unfilled, queue} = grid;
    const offsets = [-1, 1, -width, width];
    const shades: number[] = [];
    const values = new Uint8Array(width * height);
    const measureHole = (gap: Gap) => {
        // A label has letters inside, and the white tip of a plug has a thin gray outline
        const canBeOpen = gap.islandsCount === 0 && gap.rimPart <= MAX_OPEN_HOLE_RIM_PART;
        const openHole = canBeOpen ? measureShadedHole(grid, states, shadeFinder, values, gap, REMAINDER) : null;
        const canBeClosed = gap.isFlat && gap.islandsCount <= MAX_HOLE_ISLANDS_COUNT && (!gap.isWinding || gap.isWide);
        return openHole ?? (!canBeClosed ? null : gap.hasSharpEdges ? gap : measureShadedHole(grid, states, shadeFinder, values, gap));
    };
    let holes = gaps.filter(({pixels, thickness, exactPart}) => {
        return states[pixels[0]] !== FILLED && kinds[pixels[0]] === PLAIN && thickness >= MIN_HOLE_THICKNESS && exactPart >= MIN_EXACT_HOLE_PART;
    }).map(measureHole).filter((gap) => gap != null);

    // A hole can be behind another one
    let filledCount = 0;
    let isChanged = holes.length > 0;
    while (isChanged) {
        // Objects with large holes are likelier to have small ones
        const minThickness = filledCount > MIN_LARGE_HOLES_PART * width * height ? 1 : 2;
        const getMaxDistance = ({thickness, isWinding}: Gap) => Math.min(254, isWinding ? 1.5 * thickness : 4 * (thickness - minThickness));
        const maxDistance = Math.max(...holes.map(getMaxDistance));
        const distances = new Uint8Array(width * height);
        let count = 0;
        for (const i of unfilled) {
            if (states[i] === FILLED) {
                continue;
            }
            if (states[i - 1] === FILLED || states[i + 1] === FILLED || states[i - width] === FILLED || states[i + width] === FILLED) {
                distances[i] = 1;
                queue[count++] = i;
            } else {
                distances[i] = 255;
            }
        }
        for (let start = 0; start < count; start++) {
            const i = queue[start];
            const distance = distances[i] + 1;
            if (distance > maxDistance) {
                break;
            }
            for (let k = 0; k < 4; k++) {
                if (distances[i + offsets[k]] === 255) {
                    distances[i + offsets[k]] = distance;
                    queue[count++] = i + offsets[k];
                }
            }
        }
        const remaining = holes.filter((hole) => {
            const {pixels, shade, openPart} = hole;
            const maxHoleDistance = getMaxDistance(hole);
            if (openPart === 0 && !pixels.some((i) => distances[i] <= maxHoleDistance)) {
                return true;
            }
            pixels.forEach((i) => states[i] = FILLED);
            shade?.forEach((i) => shades.push(i));
            filledCount += pixels.length;
            return false;
        });
        isChanged = remaining.length < holes.length && remaining.length > 0;
        holes = remaining;
    }
    return shades;
}

// Much of the outline of a shadow is next to the fill.
// Sets the shadows to 3, which those in holes already are, and to 1 and 2 where one could be
function findShadows(grid: Grid, states: Uint8Array, kinds: Uint8Array, {averages, isGrainy, findShade}: ShadeFinder, holeShades: number[], shadows: Uint8Array) {
    const {width, height, differences, unfilled, queue} = grid;
    const offsets = [-1, 1, -width, width];
    const isBackground = (i: number) => states[i] === FILLED || shadows[i] === 3;
    const objectArea = unfilled.reduce((count, i) => count + Number(states[i] !== FILLED), 0);

    const getMean = (pixels: Int32Array) => pixels.reduce((sum, i) => sum + averages[i], 0) / pixels.length;
    const checkShade = (pixels: Int32Array, kind: ShadeKind) => {
        const outerPixels: number[] = [];
        let edgesCount = 0;
        let backgroundCount = 0;
        let shadowCount = 0;
        let openCount = 0;
        // The edge of a light object is a thin pale line between the object and the fill
        let blockedCount = 0;
        let sharpCount = 0;
        let darkCount = 0;
        let maxDifference = 0;
        for (const i of pixels) {
            maxDifference = Math.max(maxDifference, differences[i]);
            for (let k = 0; k < 4; k++) {
                const offset = offsets[k];
                if (isBackground(i + offset)) {
                    edgesCount++;
                    backgroundCount++;
                    shadowCount += Number(shadows[i + offset] === 3);
                    // The edge of an object is a step, but a shadow begins softly
                    if (differences[i - offset] - differences[i + offset] < MIN_SHADE_EDGE_STEP) {
                        openCount++;
                        outerPixels.push(i);
                    }
                    continue;
                }
                if (shadows[i + offset] || states[i + offset] === OUTSIDE) {
                    continue;
                }
                edgesCount++;
                sharpCount += Number(hasSharpEdge(grid, i, offset));
                darkCount += Number(hasSharpEdge(grid, i, offset, MIN_SHARP_DIFFERENCE));
                if (kind < REMAINDER) {
                    let step = 1;
                    while (step < 5 && states[i + step * offset] !== FILLED && differences[i + step * offset] < MIN_SHARP_DIFFERENCE) {
                        step++;
                    }
                    blockedCount += Number(states[i + step * offset] === FILLED);
                }
            }
        }
        if (kind === STEEP_SHADOW) {
            const innerCount = edgesCount - backgroundCount;
            // A string can begin in a shadow and continue on the fill
            const canBeShadow = innerCount > 0 || shadowCount >= MIN_SURROUNDING_SHADOW_PART * edgesCount;
            // The white frame of a dark card is a narrow strip too
            return maxDifference >= MIN_STEEP_SHADOW_DARKNESS && canBeShadow && backgroundCount >= MIN_OPEN_SHADOW_PART * edgesCount && openCount >= MIN_STEEP_SHADOW_OPEN_PART * edgesCount &&
                sharpCount >= MIN_SHARP_SHADE_EDGE_PART * innerCount && darkCount >= MIN_STEEP_SHADOW_DARK_EDGE_PART * innerCount &&
                pixels.length < MAX_STEEP_SHADOW_PART * objectArea && pixels.length <= MAX_STEEP_SHADOW_WIDTH * edgesCount;
        }
        // A sharp edge of the object behind it suggests a shadow too, but a pale side of a package can also have one
        const isPale = maxDifference < MIN_SHARP_DIFFERENCE || getMean(pixels) < MIN_SIDE_SHADOW_DIFFERENCE;
        const canBeSide = kinds[pixels[0]] === RECTANGLE && isPale;
        if (openCount + (canBeSide ? 0 : SHARP_SHADE_EDGE_WEIGHT * sharpCount) < MIN_OPEN_SHADOW_PART * edgesCount) {
            return false;
        }
        if (kind === REMAINDER) {
            return pixels.length < MAX_EVEN_SHADOW_PART * objectArea && sharpCount >= MIN_SHARP_SHADE_EDGE_PART * (edgesCount - openCount);
        }

        // Puts the pixels in the order of their distance from the fill
        let count = 0;
        for (const i of outerPixels) {
            if (shadows[i] === 1) {
                shadows[i] = 2;
                queue[count++] = i;
            }
        }
        count = spread(grid, shadows, count, 1, 2);
        const third = Math.ceil(count / 3);
        const isDarkerInside = getMean(queue.subarray(count - third, count)) >= 1.2 * getMean(queue.subarray(0, third));
        return maxDifference > 12 && blockedCount <= 0.15 * (openCount + blockedCount) &&
            pixels.length < (isDarkerInside ? MAX_SHADOW_PART : MAX_EVEN_SHADOW_PART) * objectArea;
    };

    const outerPixels: number[] = [];
    for (const i of unfilled) {
        for (let k = 0; k < 4; k++) {
            if (states[i] !== FILLED && states[i + offsets[k]] === FILLED) {
                outerPixels.push(i + offsets[k]);
            }
        }
    }
    const findShades = (around: number[], kind: ShadeKind, isSmooth?: (i: number) => boolean) => {
        const found: number[] = [];
        forEachPiece(grid, findShade(around, shadows, kind, isSmooth), () => true, (piece) => {
            const pixels = piece.slice();
            // A reflection that gets dark is more than the pale side of an object, also if grain made its outline longer
            const isShade = checkShade(pixels, kind) || Boolean(isSmooth && pixels.some((i) => averages[i] > MAX_SHADOW_DIFFERENCE));
            for (const i of pixels) {
                shadows[i] = isShade ? 3 : 0;
                if (isShade) {
                    found.push(i);
                }
            }
        });
        return found;
    };

    // A reflection can continue a shadow, but can also reach into the object, so looks for shadows first
    const shadowPixels = holeShades.concat(findShades(outerPixels.concat(holeShades), SHADOW));
    const around = outerPixels.concat(shadowPixels);
    const reflectionPixels = findShades(around, REFLECTION);
    // The side of an object can look like a reflection, but is often grainy, so looks again for the part without grain
    const isReflection = new Uint8Array(width * height);
    for (const i of reflectionPixels) {
        isReflection[i] = 1;
        shadows[i] = 0;
    }
    const smoothPixels = findShades(around, REFLECTION, (i) => isReflection[i] === 1 && !isGrainy(i));
    const remainder = findShades(shadowPixels.concat(smoothPixels), REMAINDER);
    findShades(outerPixels.concat(shadowPixels, smoothPixels, remainder), STEEP_SHADOW);
}

// The pixels at the edge of the object are mixed with the fill. Compares them with those behind to find out how much
function getOpacities(grid: Grid, isBackground: (i: number) => boolean, kinds: Uint8Array) {
    const {width, height, differences, unfilled, queue} = grid;
    const around = [-width - 1, -width, -width + 1, -1, 1, width - 1, width, width + 1];
    // Distances from the background, up to 4
    const layers = new Uint8Array(width * height);
    const opacity = new Uint8Array(width * height);
    let count = 0;
    for (const i of unfilled) {
        if (isBackground(i)) {
            continue;
        }
        opacity[i] = 255;
        layers[i] = 255;
        if (isBackground(i - 1) || isBackground(i + 1) || isBackground(i - width) || isBackground(i + width)) {
            layers[i] = 1;
            queue[count++] = i;
        }
    }
    const ends = [0, count];
    for (let layer = 2; layer <= 4; layer++) {
        count = spread(grid, layers, count, 255, layer, 1);
        ends.push(count);
    }

    let sharpCount = 0;
    const solidDifferences = differences.slice();
    const minDifferences = [0, 48, 32, 16];
    for (let layer = 3; layer > 0; layer--) {
        for (const i of queue.subarray(ends[layer - 1], ends[layer])) {
            const difference = differences[i];
            let inner = 0;
            let innerSolid = 0;
            // On the opposite side of the inner one
            let outer = 0;
            for (let k = 0; k < 8; k++) {
                const j = i + around[k];
                if (kinds[j] === LABEL) {
                    continue;
                }
                if (layers[j] === layer + 1) {
                    innerSolid = Math.max(innerSolid, solidDifferences[j]);
                    if (differences[j] > inner) {
                        inner = differences[j];
                        outer = differences[i + around[7 - k]];
                    }
                }
            }
            // Nothing is behind the tip of a corner
            if (inner === 0) {
                for (let k = 0; k < 8; k++) {
                    const j = i + 2 * around[k];
                    if (kinds[j] !== LABEL) {
                        innerSolid = Math.max(innerSolid, differences[i + around[k]], differences[j] ?? 0);
                    }
                }
            }
            // Only the outermost pixels of an edge are mixed
            const isSolid = layer > 1 && outer > 16 && outer >= 0.55 * difference;
            const isLightEdge = inner >= 8 && difference >= 0.6 * inner;
            // The rim of a pale object can be darker than what is behind it
            const isRim = inner > 0 && Math.max(difference, outer) >= 8 && difference >= 0.6 * innerSolid;
            const solid = isSolid ? 0 : inner > 0 && difference >= 0.75 * inner ? inner : innerSolid;
            solidDifferences[i] = Math.max(difference, solid, isLightEdge || isRim ? 0 : minDifferences[layer]);
            opacity[i] = 255 * Math.min(1, Math.max(0, 1.1 * difference / solidDifferences[i] - 0.05));
            if (layer === 1) {
                sharpCount += Number(kinds[i] === LABEL || solidDifferences[i] >= MIN_SHARP_DIFFERENCE);
            }
        }
    }
    return {opacity, sharpEdgePart: sharpCount / Math.max(1, ends[1])};
}

// Replaces each value with the sum of those in the square around it
function sumAround(values: Int32Array, width: number, height: number, radius: number) {
    const sumLines = (linesCount: number, lineStep: number, length: number, step: number) => {
        const sums = new Int32Array(length + 1);
        for (let line = 0; line < linesCount; line++) {
            const start = line * lineStep;
            for (let k = 0; k < length; k++) {
                sums[k + 1] = sums[k] + values[start + k * step];
            }
            for (let k = 0; k < length; k++) {
                values[start + k * step] = sums[Math.min(length, k + radius + 1)] - sums[Math.max(0, k - radius)];
            }
        }
    };
    sumLines(height, width, width, 1);
    sumLines(width, 1, height, width);
}

// The edge of a white object is ragged where it hardly differs from the fill, and the fill can get into it.
// A smooth outline around its white parts hides both. Dark parts don't need one
function addOutline(grid: Grid, border: number[], opacity: Uint8Array, isObject: (i: number) => boolean, canCover: (i: number) => boolean) {
    const {width, height, differences, unfilled, queue} = grid;
    const pixelsCount = width * height;
    const radius = Math.max(1, Math.round(OUTLINE_RADIUS * Math.sqrt(pixelsCount)));
    const density = new Int32Array(pixelsCount);
    for (const i of unfilled) {
        if (isObject(i)) {
            // Pale specks at the edge of a dark part don't need an outline
            density[i] = Number(differences[i] <= MAX_OUTLINED_DIFFERENCE) - Number(differences[i] >= MIN_SHARP_DIFFERENCE);
        }
    }
    // Twice, for round corners
    sumAround(density, width, height, radius);
    sumAround(density, width, height, radius);
    const maxDensity = (2 * radius + 1) ** 4;
    // 1 where the background is still visible, 2 where it's connected with the border
    const background = new Uint8Array(pixelsCount);
    for (let i = 0; i < pixelsCount; i++) {
        if (canCover(i)) {
            const coverage = 20 * (density[i] / maxDensity - MIN_OUTLINE_DENSITY) + 0.5;
            opacity[i] = Math.max(opacity[i], 255 * Math.min(1, coverage));
            background[i] = Number(opacity[i] < 128);
        }
    }

    let count = 0;
    for (const i of border) {
        if (background[i] === 1) {
            background[i] = 2;
            queue[count++] = i;
        }
    }
    spread(grid, background, count, 1, 2);
    const enclosed: number[] = [];
    for (let i = 0; i < pixelsCount; i++) {
        if (background[i] === 1) {
            enclosed.push(i);
        }
    }
    forEachPiece(grid, enclosed, () => true, (pixels) => {
        if (pixels.length <= MAX_OUTLINED_HOLE_PART * pixelsCount) {
            pixels.forEach((i) => [i, i - 1, i + 1, i - width, i + width].filter(canCover).forEach((j) => opacity[j] = 255));
        }
    });
}

/**
 * A model finds smooth edges, and leaves out shadows and the white between cables, but can also miss whole
 * objects or parts of them. So where it leaves out something that has visible edges, the result stays as it is.
 */
function applyObjectMask(grid: Grid, opacity: Uint8Array, mask: Uint8Array, kinds: Uint8Array) {
    const {width, height, data, differences, queue} = grid;
    const pixelsCount = width * height;
    const neighbors = [-1, 1, -width, width];
    const isInside = (i: number) => {
        const x = i % width;
        const y = (i - x) / width;
        return x > CUTOUT_MARGIN && y > CUTOUT_MARGIN && x < width - 1 - CUTOUT_MARGIN && y < height - 1 - CUTOUT_MARGIN;
    };
    const isObject = (i: number) => mask[i] >= 128;
    const isLabel = (i: number) => kinds[i] === LABEL;
    const isVisible = (i: number) => opacity[i] >= 128 && !isLabel(i);
    // Thin objects look like text, e.g. screws
    const labels = Array.from(grid.unfilled).filter(isLabel);
    forEachPiece(grid, labels, isObject, (pixels) => {
        if (pixels.filter((i) => getLightness(data, i) <= MAX_LABEL_LIGHTNESS).length < pixels.length / 2) {
            pixels.forEach((i) => {
                kinds[i] = 0;
                opacity[i] = 255;
            });
        }
    });
    const visible: number[] = [];
    const missed: number[] = [];
    for (let i = 0; i < pixelsCount; i++) {
        if (isVisible(i)) {
            visible.push(i);
            if (!isObject(i)) {
                missed.push(i);
            }
        }
    }
    const growObject = (distance: number) => {
        const values = new Uint8Array(pixelsCount);
        // Without a gap between the rows, it would continue at the opposite side
        for (let i = width - 1; i < pixelsCount; i += width) {
            values[i] = 2;
        }
        let count = 0;
        for (let i = 0; i < pixelsCount; i++) {
            if (values[i] === 0 && isObject(i)) {
                values[i] = 1;
                queue[count++] = i;
            }
        }
        spread(grid, values, count, 0, 1, distance);
        return (i: number) => values[i] > 0;
    };
    // A shadow is a ramp, which hardly bends
    const hasBend = (i: number) => isInside(i) && [1, width].some((step) => {
        return Math.abs(differences[i - step] + differences[i + step] - 2 * differences[i]) > MIN_BEND;
    });
    const isSmooth = (i: number) => {
        let min = 255;
        let max = 0;
        for (let y = -2; y <= 2; y++) {
            for (let j = i + y * width - 2; j <= i + y * width + 2; j++) {
                min = Math.min(min, differences[j]);
                max = Math.max(max, differences[j]);
            }
        }
        return max - min <= MAX_SMOOTH_RANGE;
    };

    const kept = new Uint8Array(pixelsCount);
    const keep = (pixels: Int32Array) => pixels.forEach((i) => kept[i] = 1);
    // Badges, and other things that aren't gray shadows
    const isNearObject = growObject(MAX_MASK_SHIFT);
    const getSaturation = (i: number) => {
        const color = data.subarray(4 * i, 4 * i + 3);
        return Math.max(...color) - Math.min(...color);
    };
    forEachPiece(grid, missed, (i) => !isNearObject(i), (pixels) => {
        const saturation = pixels.reduce((sum, i) => sum + getSaturation(i), 0);
        const bendsCount = pixels.filter(hasBend).length;
        if (bendsCount >= MIN_BENDS_COUNT && (saturation > MIN_BADGE_SATURATION * pixels.length || bendsCount > MIN_BADGE_BENDS_PART * pixels.length)) {
            keep(pixels);
        }
    });
    // An even surface in a frame. A hole shows the background or a shadow
    forEachPiece(grid, missed, () => true, (pixels) => {
        if (pixels.length < MIN_SURFACE_PART * pixelsCount) {
            return;
        }
        const shades = pixels.map((i) => differences[i]).sort();
        const [min, max] = [0.1, 0.9].map((part) => shades[Math.floor(part * shades.length)]);
        const isEven = min > MAX_EXACT_DIFFERENCE && max - min <= MAX_SURFACE_SHADE_RANGE;
        if (isEven && pixels.every((i) => neighbors.every((offset) => opacity[i + offset] >= 128))) {
            keep(pixels);
        }
    });
    // Parts of a smooth face, where the edge of the mask doesn't follow anything
    forEachPiece(grid, missed, (i) => differences[i] > MAX_EXACT_DIFFERENCE, (pixels) => {
        if (pixels.length < MIN_FACE_PART * pixelsCount) {
            return;
        }
        let edgeLength = 0;
        let smoothLength = 0;
        pixels.filter(isInside).forEach((i) => {
            const length = neighbors.filter((offset) => isObject(i + offset)).length;
            edgeLength += length;
            smoothLength += length > 0 && isSmooth(i) ? length : 0;
        });
        if (smoothLength >= Math.max(MIN_BENDS_COUNT, MIN_SMOOTH_CUT_PART * edgeLength)) {
            keep(pixels);
        }
    });
    // Objects that are mostly missed, or only something in the middle of them was found, e.g. a logo on a disc
    const isAroundObject = growObject(MAX_MASK_OUTLINE_DISTANCE);
    forEachPiece(grid, visible, () => true, (pixels) => {
        const outline = pixels.filter((i) => isInside(i) && neighbors.some((offset) => opacity[i + offset] < 128));
        if (outline.filter(isAroundObject).length < MIN_MASK_OUTLINE_PART * outline.length && pixels.filter(hasBend).length >= MIN_BENDS_COUNT) {
            keep(pixels);
        }
    });

    // The mask is soft around what it has missed
    const states = new Uint8Array(pixelsCount);
    let count = 0;
    for (const i of visible) {
        if (kept[i]) {
            queue[count++] = i;
        }
        states[i] = kept[i] ? 2 : Number(mask[i] < 250);
    }
    spread(grid, states, count, 1, 2, MAX_MASK_SHIFT + 3);
    for (let i = 0; i < pixelsCount; i++) {
        if (states[i] !== 2 && !isLabel(i)) {
            // The mask is also soft where the model isn't sure
            opacity[i] = Math.min(255, Math.max(0, opacity[i] < 128 ? 4 * mask[i] - 765 : 2 * mask[i] - 128));
        }
    }

    // A closed area with the color of the fill is either a hole or a shiny part of the object, but the model is often
    // only sure about some of it. In holes, it rarely sees anything
    const isUnfilled = new Uint8Array(pixelsCount);
    grid.unfilled.forEach((i) => isUnfilled[i] = 1);
    forEachPiece(grid, grid.unfilled, (i) => differences[i] <= MAX_FILL_DIFFERENCE && !isLabel(i), (pixels) => {
        const sum = pixels.reduce((total, i) => total + mask[i], 0);
        const isClosed = pixels.every((i) => neighbors.every((offset) => isUnfilled[i + offset]));
        if (pixels.length >= MIN_HOLE_AREA && isClosed && sum >= MIN_CLOSED_AREA_MASK * pixels.length) {
            pixels.forEach((i) => [i, ...neighbors.map((offset) => i + offset)].filter((j) => !isLabel(j)).forEach((j) => opacity[j] = 255));
        }
    });
}

function findObject(
    imageData: Uint8ClampedArray, imageWidth: number, imageHeight: number, bounds: Bounds, objectMask?: Uint8Array, canBeLight = true,
): CutoutDetails | null {
    const grid = createGrid(imageData, imageWidth, imageHeight, bounds);
    const {width, height, data, differences} = grid;
    const pixelsCount = width * height;
    const border = getBorder(grid);
    const borderColor = getMostCommonColor(data, border);
    if (!borderColor) {
        return null;
    }

    const corners = [border[0], border[1], border[2 * imageWidth - 2], border[2 * imageWidth - 1]];
    const getBorderPart = (color: RGBA) => border.filter((i) => getColorDifference(data, i, color) <= MAX_FILL_DIFFERENCE);
    // An object can cover most of the border, but then has to leave all corners
    const isTight = getBorderPart(borderColor).length < MIN_FILL_BORDER_PART * border.length;
    const fill = isTight ? getMostCommonColor(data, corners)! : borderColor;
    const getDifference = (i: number) => getColorDifference(data, i, fill);
    const fillBorder = getBorderPart(fill);
    const isFlat = fillBorder.filter((i) => getDifference(i) <= FILL_TOLERANCES[0]).length >= MIN_FLAT_BORDER_PART * fillBorder.length;
    const fillCornersCount = corners.filter((i) => getDifference(i) <= MAX_FILL_DIFFERENCE).length;
    if ((isTight || !isFlat) && fillCornersCount < 4) {
        return null;
    }

    const counts = new Array<number>(256).fill(0);
    const fillColor = grid.colors[fillBorder.find((i) => getDifference(i) === 0)!];
    for (let i = 0; i < pixelsCount; i++) {
        differences[i] = grid.colors[i] === fillColor ? 0 : getDifference(i);
        counts[differences[i]]++;
    }
    const countUpTo = (difference: number) => counts.slice(0, difference + 1).reduce((sum, count) => sum + count, 0);
    // The more even the fill is, the more of a white object can be told apart from it
    const tolerance = FILL_TOLERANCES.find((value) => countUpTo(value) >= MIN_TOLERATED_PART * countUpTo(MAX_FILL_DIFFERENCE))!;

    const states = fillFromBorder(grid, border, tolerance);
    let filledCount = 0;
    for (let y = CUTOUT_MARGIN; y < height - CUTOUT_MARGIN; y++) {
        for (let i = y * width + CUTOUT_MARGIN; i < (y + 1) * width - CUTOUT_MARGIN; i++) {
            filledCount += Number(states[i] === FILLED);
        }
    }
    const filledPart = filledCount / (imageWidth * imageHeight);
    const isDoubtful = isTight || !isFlat || filledPart < MIN_FILL_PART;
    if (filledPart < MIN_CORNERS_FILL_PART || (isDoubtful && fillCornersCount < 4)) {
        return null;
    }
    const isWhite = isWhiteObject(grid);
    const isLight = isWhite || (canBeLight && isLightObject(grid, states));
    // A pale part of a white object looks like a hole, but its color isn't exact. The light side of a cable can be
    // exact, but is narrow
    const canHaveHole = (gap: Gap) => {
        const exactCount = gap.pixels.reduce((count, i) => count + Number(differences[i] <= MAX_EXACT_DIFFERENCE), 0);
        return gap.thickness >= MIN_LIGHT_OBJECT_HOLE_THICKNESS && exactCount >= MIN_EXACT_HOLE_PART * gap.pixels.length && !isPlug(grid, gap);
    };
    const gaps: Gap[] = [];
    const openPixels: number[] = [];
    const values = new Uint8Array(pixelsCount);
    forEachPiece(grid, grid.unfilled, (i) => differences[i] <= MAX_FILL_DIFFERENCE && states[i] !== FILLED, (pixels) => {
        const gap = measureGap(grid, states, values, pixels, tolerance);
        const {thickness, openPart, rimPart, exactPart} = gap;
        // The light side of a white cable is narrow too, but has a slightly darker rim
        const isNarrow = thickness <= MAX_NARROW_GAP_THICKNESS && !(isLight && rimPart >= MIN_RIM_PART);
        if (openPart > 0 && (isNarrow || exactPart >= 0.6 || openPart >= 0.3)) {
            pixels.forEach((i) => openPixels.push(i));
        } else if (pixels.length >= MIN_HOLE_AREA && (!isLight || canHaveHole(gap))) {
            gaps.push({...gap, pixels: pixels.slice()});
        }
    });
    // Filling a gap earlier would add rims to those next to it
    openPixels.forEach((i) => states[i] = FILLED);
    // If the fill isn't exact, parts of it look like faces
    const exactBorderCount = fillBorder.filter((i) => differences[i] <= MAX_EXACT_DIFFERENCE).length;
    const canHaveFaces = isLight && exactBorderCount >= MIN_EXACT_BORDER_PART * fillBorder.length;
    const faces = canHaveFaces ? findFaces(grid, border, states) : [];
    faces.forEach((i) => states[i] = OBJECT);

    const kinds = classifyObjects(grid, states, fill);
    if (!kinds) {
        return null;
    }
    const shadeFinder = createShadeFinder(grid, states, kinds, fill);
    const holeShades = fillHoles(grid, states, kinds, gaps, shadeFinder);
    const shadows = new Uint8Array(pixelsCount);
    holeShades.forEach((i) => shadows[i] = 3);
    // The shading of white objects and faces looks like a shadow, and losing a part of it is worse than keeping a shadow
    if (!isWhite && faces.length === 0) {
        findShadows(grid, states, kinds, shadeFinder, holeShades, shadows);
    }
    const isBackground = (i: number) => states[i] === FILLED || shadows[i] > 0;

    let objectCount = 0;
    let innerCount = 0;
    let darkCount = 0;
    let visibleCount = 0;
    let blackCount = 0;
    const isVisible = (i: number) => differences[i] > MAX_FILL_DIFFERENCE;
    for (const i of grid.unfilled) {
        if (isBackground(i) || (!isVisible(i) && kinds[i] !== RECTANGLE)) {
            continue;
        }
        const lightness = getLightness(data, i);
        objectCount++;
        darkCount += Number(lightness < MAX_DARK_LIGHTNESS);
        // The colors at the edges are mixed with the fill
        if (kinds[i] === RECTANGLE || (isVisible(i - 2) && isVisible(i + 2) && isVisible(i - 2 * width) && isVisible(i + 2 * width))) {
            innerCount++;
            // A QR code has as much white as black
            visibleCount += Number(isVisible(i));
            blackCount += Number(Math.max(data[4 * i], data[4 * i + 1], data[4 * i + 2]) < MAX_BLACK_SHADE);
        }
    }
    const isLineArt = innerCount < MIN_INNER_PART * objectCount ||
        (innerCount < MIN_DARK_INNER_PART * objectCount && darkCount > MAX_THIN_DARK_PART * objectCount);
    if (objectCount === 0 || isLineArt || blackCount > MAX_BLACK_PART * visibleCount) {
        return null;
    }

    const {opacity, sharpEdgePart} = getOpacities(grid, isBackground, kinds);
    // Specks beside a dark edge look like the rim of a pale object
    forEachPiece(grid, grid.unfilled, (i) => opacity[i] >= 128, (pixels) => {
        if (pixels.every((i) => differences[i] < MIN_LABEL_DIFFERENCE) && isSpeck(grid, pixels)) {
            pixels.forEach((i) => opacity[i] = 0);
        }
    });
    // A photo with white corners
    if (isDoubtful && sharpEdgePart < (isFlat ? MIN_TIGHT_SHARP_EDGE_PART : MIN_SHARP_EDGE_PART)) {
        return null;
    }
    // A portrait on a light wall, or a photo with a white sky
    // Cables can cover the corners, but leave some of the fill at each side
    const exactCounts = [0, 0, 0, 0];
    border.forEach((i, n) => exactCounts[n % 2 + (n < 2 * imageWidth ? 0 : 2)] += Number(differences[i] <= MAX_EXACT_DIFFERENCE));
    const isSurrounded = exactCounts.every((count, side) => count >= MIN_EXACT_SIDE_PART * (side < 2 ? imageWidth : imageHeight));
    if (fillCornersCount < MIN_FILL_CORNERS_COUNT && !isSurrounded && sharpEdgePart < MIN_SHARP_EDGE_PART) {
        return null;
    }

    const mask = objectMask ? addMargin(objectMask, imageWidth, imageHeight, bounds) : null;
    const hasMask = mask !== null && grid.unfilled.some((i) => mask[i] >= 128);
    // The faint edges were those of a shadow. A mask is better than both ways
    if (isLight && !isWhite && !hasMask && sharpEdgePart >= MAX_LIGHT_OBJECT_SHARP_EDGE_PART_WITHOUT_SHADOWS) {
        const details = findObject(imageData, imageWidth, imageHeight, bounds, undefined, false);
        if (details) {
            return {...details, isLight};
        }
    }
    if (isLight) {
        addOutline(grid, border, opacity, (i) => !isBackground(i) && kinds[i] !== LABEL, (i) => states[i] !== OUTSIDE && shadows[i] === 0 && kinds[i] !== LABEL);
        if (hasMask) {
            applyObjectMask(grid, opacity, mask, kinds);
        }
    }

    const maxShade = Math.max(fill.r, fill.g, fill.b, 1);
    const labels = grid.unfilled.some((i) => kinds[i] === LABEL) ? new Uint8Array(pixelsCount) : null;
    for (const i of grid.unfilled) {
        if (kinds[i] === LABEL) {
            opacity[i] = 0;
            labels![i] = 255;
        } else if (shadows[i]) {
            // On a dark fill, a colored reflection can differ more than a black shadow
            opacity[i] = Math.max(opacity[i], Math.min(255, 255 * differences[i] / maxShade));
        }
    }
    return {fill, width, height, opacity, labels, isLight};
}

/**
 * Finds the object in an image that has a border or corners of one color, e.g. a product on white, by filling the
 * image from there. Returns null if there is no such color, or if the object would be hard to see on a dark
 * background, e.g. a black shape. An object that is as light as the background gets a rough outline, which the mask
 * (0-255 for each pixel) from a model can replace.
 */
export function analyzeCutout(imageData: Uint8ClampedArray, imageWidth: number, imageHeight: number, objectMask?: Uint8Array): CutoutDetails | null {
    const imageBounds = {left: 0, top: 0, right: imageWidth - 1, bottom: imageHeight - 1};
    const cutout = findObject(imageData, imageWidth, imageHeight, imageBounds, objectMask);
    if (cutout) {
        return cutout;
    }
    // Some photos have a thin gray line along a whole side, which hides the white in the corners
    const bounds = getBoundsWithoutLines(imageData, imageWidth, imageHeight);
    const hasLine = bounds.left > 0 || bounds.top > 0 || bounds.right < imageBounds.right || bounds.bottom < imageBounds.bottom;
    return hasLine ? findObject(imageData, imageWidth, imageHeight, bounds, objectMask) : null;
}
