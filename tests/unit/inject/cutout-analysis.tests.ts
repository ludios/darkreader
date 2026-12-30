import {analyzeCutout, CUTOUT_MARGIN} from '../../../src/inject/dynamic-theme/cutout-analysis';
import {createTestImage} from '../support/test-image';
import type {Color} from '../support/test-image';

const WIDTH = 100;
const HEIGHT = 80;
const BLACK: Color = [0, 0, 0];
const WHITE: Color = [255, 255, 255];
const RED: Color = [220, 0, 0];

function createImage(background: Color | ((x: number, y: number) => Color) = WHITE) {
    const image = createTestImage(analyzeCutout, WIDTH, HEIGHT).fill(0, 0, WIDTH, HEIGHT, background);
    return {
        ...image,
        getOpacity(...points: Array<[x: number, y: number]>) {
            const {opacity, width} = image.analyze()!;
            return points.map(([x, y]) => opacity[(y + CUTOUT_MARGIN) * width + x + CUTOUT_MARGIN]);
        },
        isLabel(x: number, y: number) {
            const {labels, width} = image.analyze()!;
            return Boolean(labels?.[(y + CUTOUT_MARGIN) * width + x + CUTOUT_MARGIN]);
        },
    };
}

test('Finds an object on white', () => {
    const image = createImage();
    image.fill(30, 20, 40, 40, RED);
    expect(image.analyze()?.fill).toEqual({r: 255, g: 255, b: 255, a: 1});
    expect(image.getOpacity([0, 0], [99, 79], [29, 40], [30, 40], [50, 40], [69, 59], [70, 60])).toEqual([0, 0, 0, 255, 255, 255, 0]);
});

test('Finds an object on another color', () => {
    const image = createImage([236, 238, 240]);
    image.fill(30, 0, 40, 60, RED);
    expect(image.analyze()?.fill).toEqual({r: 236, g: 238, b: 240, a: 1});
    expect(image.getOpacity([0, 0], [50, 0], [50, 40], [50, 70])).toEqual([0, 255, 255, 0]);
});

test('Finds an object on a slightly noisy color', () => {
    const image = createImage((x, y) => {
        const shade = 255 - (x * 13 + y * 29) % 3;
        return [shade, shade, shade];
    });
    image.fill(30, 20, 40, 40, RED).fill(10, 10, 1, 2, [240, 240, 240]);
    expect(image.getOpacity([0, 0], [10, 10], [50, 40], [80, 70])).toEqual([0, 0, 255, 0]);
});

test('Ignores specks at the border of the image', () => {
    const speck: Color = [225, 225, 225];
    const image = createImage();
    image.fill(30, 20, 40, 40, RED).fill(0, 0, 2, 2, speck).fill(50, 79, 4, 1, speck).fill(90, 36, 10, 10, speck);
    expect(image.getOpacity([0, 0], [51, 79], [96, 41])).toEqual([0, 0, 255]);
});

test('Ignores specks beside a sharp edge', () => {
    const image = createImage();
    const drawNoise = (x: number): Color => {
        const shade = 255 - [12, 9, 5, 8][x - 70];
        return [shade, shade, shade];
    };
    // Compression leaves noise there, also at the border of the image
    image.fill(30, 20, 40, 60, RED).fill(70, 39, 4, 3, drawNoise).fill(70, 78, 4, 2, drawNoise);
    expect(image.getOpacity([69, 40], [70, 40], [71, 40], [72, 40], [73, 40])).toEqual([255, 0, 0, 0, 0]);
    expect(image.getOpacity([69, 79], [70, 79], [71, 79], [72, 79], [73, 79])).toEqual([255, 0, 0, 0, 0]);
});

test('Ignores a thin line along a side of the image', () => {
    const gray: Color = [200, 200, 200];
    const line: Color = [211, 210, 216];
    // The product reaches the line and has soft edges, like a person in front of a wall
    const horizontal = createImage();
    horizontal.fill(30, 10, 40, 70, gray).fill(0, 79, 100, 1, line);
    expect(horizontal.getOpacity([0, 79], [99, 79], [50, 79], [50, 40], [10, 40])).toEqual([0, 0, 255, 255, 0]);
    const vertical = createImage();
    vertical.fill(0, 20, 60, 40, gray).fill(0, 0, 1, 80, line);
    expect(vertical.getOpacity([0, 0], [0, 79], [0, 40], [30, 40], [90, 40])).toEqual([0, 0, 255, 255, 0]);
});

test('Ignores no other strips along a side of the image', () => {
    const createStrip = (height: number, color: Color) => {
        return createImage().fill(30, 10, 40, 70, [200, 200, 200]).fill(0, 80 - height, 100, height, color);
    };
    expect(createStrip(1, [211, 210, 216]).analyze()).not.toBeNull();
    expect(createStrip(2, [211, 210, 216]).analyze()).toBeNull();
    const transparent = createStrip(1, [211, 210, 216]).fill(50, 79, 1, 1, [211, 210, 216, 128]);
    expect(transparent.analyze()).toBeNull();
});

test('Keeps the parts of an object that take a whole side', () => {
    const lamp = createImage();
    lamp.fill(30, 10, 40, 30, RED).fill(48, 40, 4, 39, RED).fill(0, 79, 100, 1, [40, 40, 40]);
    expect(lamp.getOpacity([10, 60], [0, 79], [50, 79], [99, 79])).toEqual([0, 255, 255, 255]);
});

test('Finds an object between corners with noise', () => {
    const image = createImage((x, y) => {
        const shade = Math.min(x, WIDTH - 1 - x) + Math.min(y, HEIGHT - 1 - y) < 4 ? 249 : 255;
        return [shade, shade, shade];
    });
    image.fill(30, 20, 40, 40, RED);
    expect(image.getOpacity([0, 0], [99, 79], [50, 40])).toEqual([0, 0, 255]);
});

test('Subtracts the share of the fill from mixed colors at the edges', () => {
    const image = createImage();
    image.fill(30, 20, 40, 40, RED).fill(29, 20, 1, 40, [238, 128, 128]);
    const [outside, edge, inside] = image.getOpacity([28, 40], [29, 40], [30, 40]);
    expect(outside).toBe(0);
    expect(Math.abs(edge - 127)).toBeLessThan(10);
    expect(inside).toBe(255);
});

test('Keeps the pale side of an object behind a darker rim', () => {
    const rim: Color = [245, 245, 245];
    const image = createImage();
    image.fill(10, 10, 30, 60, RED).box(50, 10, 40, 60, 2, rim, [249, 249, 249]);
    expect(image.getOpacity([49, 40], [50, 40], [51, 40], [52, 40], [70, 40])).toEqual([0, 255, 255, 255, 255]);
    // A faint line around a dark object isn't a rim
    image.box(50, 10, 40, 60, 1, rim, [251, 251, 251]).fill(52, 12, 36, 56, RED);
    expect(image.getOpacity([50, 40])[0]).toBeLessThan(60);
});

test('Leaves no light pixels at a slanted edge', () => {
    const image = createImage();
    image.fill(0, 0, WIDTH, HEIGHT, (x, y) => {
        // Pixels at the edge are mixed by how much of them the object covers
        const share = Math.min(1, Math.max(0, y - 20 - x / 7)) * Number(x >= 10 && x < 90 && y < 70);
        return [255 - 35 * share, 255 - 255 * share, 255 - 255 * share];
    });
    const {opacity, width} = image.analyze()!;
    for (let x = 12; x < 88; x++) {
        for (let y = 10; y < 60; y++) {
            const difference = 255 * Math.min(1, Math.max(0, y - 20 - x / 7));
            expect(opacity[(y + CUTOUT_MARGIN) * width + x + CUTOUT_MARGIN] - difference).toBeLessThan(30);
        }
    }
});

test('Keeps white parts of an object', () => {
    const image = createImage();
    image.box(20, 10, 60, 60, 8, RED, WHITE);
    expect(image.getOpacity([10, 40], [50, 40])).toEqual([0, 255]);
    // White objects are a bit darker, also behind a small gap in the edge
    const mug = createImage();
    mug.box(30, 20, 40, 40, 8, [220, 120, 0], [250, 250, 250]).fill(30, 40, 8, 2, WHITE);
    expect(mug.getOpacity([10, 40], [50, 40])).toEqual([0, 255]);
});

test('Keeps the light side of a white cable', () => {
    const shading = [8, 6, 5, 5, 6, 6, 7, 10, 14, 20, 27, 34, 40, 45];
    const image = createImage();
    image.fill(10, 30, 80, shading.length, (x, y) => {
        // Scaling leaves gaps in the rim
        const shade = 255 - (y === 30 && x % 10 === 0 ? 5 : shading[y - 30]);
        return [shade, shade, shade];
    });
    expect(image.getOpacity([55, 25], [55, 34], [55, 40])).toEqual([0, 255, 255]);
    // The pale side of a dark cable is a blurry edge
    image.fill(10, 38, 80, 6, BLACK);
    expect(image.getOpacity([55, 25], [55, 33], [55, 40])).toEqual([0, 0, 255]);
});

test('Keeps the shiny side of a plug and the strands of a white cable', () => {
    const side: Color = [225, 225, 225];
    const metal: Color = [90, 90, 90];
    const image = createImage();
    image.fill(10, 20, 60, 40, side).box(70, 33, 16, 14, 2, metal, WHITE).fill(20, 23, 40, 6, WHITE);
    expect(image.getOpacity([5, 40], [78, 40], [40, 26], [40, 50])).toEqual([0, 255, 255, 255]);
    // The plug can be slanted
    image.fill(70, 33, 16, 14, WHITE).fill(66, 26, 34, 28, (x, y) => {
        const distance = Math.max(Math.abs(x - 80 + (y - 40) / 2) - 8, Math.abs(y - 40 - (x - 80) / 4) - 4);
        return x < 70 ? side : distance > 2 ? WHITE : distance > 0 ? metal : WHITE;
    });
    expect(image.getOpacity([80, 40], [95, 40])).toEqual([255, 0]);
    // The hole of a handle has pale edges, is round or has three corners
    image.fill(70, 20, 30, 40, WHITE).box(70, 33, 16, 14, 2, side, WHITE);
    expect(image.getOpacity([78, 40])).toEqual([0]);
    image.fill(70, 20, 30, 40, (x, y) => {
        const distance = Math.hypot(x - 78, y - 40);
        return distance > 8 || distance < 6 ? WHITE : metal;
    });
    expect(image.getOpacity([78, 40])).toEqual([0]);
    image.fill(70, 20, 30, 40, WHITE).fill(64, 30, 26, 26, (x, y) => {
        const distance = Math.max(68 - x, 34 - y, (x + y - 117) / 1.4);
        return distance > 2 ? (x < 70 ? side : WHITE) : distance > 0 ? metal : WHITE;
    });
    expect(image.getOpacity([72, 38], [66, 38])).toEqual([0, 255]);
});

test('Fills narrow gaps in white objects', () => {
    const side: Color = [225, 225, 225];
    const gap: Color = [250, 250, 250];
    // The thin line between the gaps isn't the rim of a cable
    const comb = createImage((x) => x % 2 === 0 ? WHITE : [253, 253, 253]);
    comb.fill(30, 20, 40, 40, side).fill(60, 33, 10, 4, gap).fill(60, 37, 10, 2, [240, 240, 240]).fill(60, 39, 10, 4, gap);
    expect(comb.getOpacity([40, 40], [64, 34], [64, 41])).toEqual([255, 0, 0]);
    // The background is on the other side of the image
    const hook = createImage();
    hook.fill(0, 20, 40, 40, side).fill(4, 20, 36, 28, WHITE).fill(0, 36, 4, 8, gap);
    expect(hook.getOpacity([2, 25], [2, 40], [20, 55])).toEqual([255, 0, 255]);
});

test('Keeps the pale faces of a white object', () => {
    const face: Color = [251, 251, 251];
    const edge: Color = [225, 225, 225];
    // The fill gets through a gap in the edge
    const box = createImage();
    box.box(30, 10, 40, 50, 2, edge, face).fill(58, 10, 12, 50, edge).fill(30, 30, 2, 8, face);
    expect(box.getOpacity([10, 40], [50, 40])).toEqual([0, 255]);
    // The edge has no line
    const adapter = createImage();
    adapter.fill(36, 5, 8, 20, edge).fill(56, 5, 8, 20, edge).fill(30, 25, 40, 40, face);
    expect(adapter.getOpacity([10, 40], [50, 15], [50, 40])).toEqual([0, 0, 255]);
});

test('Keeps the small pale face of a plug', () => {
    const face: Color = [251, 251, 251];
    const edge: Color = [225, 225, 225];
    const image = createImage();
    image.fill(20, 40, 60, 20, edge).box(46, 20, 11, 20, 1, edge, face).fill(52, 20, 5, 20, edge).fill(46, 28, 1, 4, face);
    expect(image.getOpacity([40, 30], [49, 30], [50, 50])).toEqual([0, 255, 255]);
});

test('Fills a background with two shades beside a white object', () => {
    const image = createImage((x) => x < 38 ? [253, 253, 253] : WHITE);
    image.fill(38, 0, 20, HEIGHT, [225, 225, 225]);
    expect(image.getOpacity([10, 40], [48, 40], [80, 40])).toEqual([0, 255, 0]);
});

test('Keeps a pale face inside of a closed edge', () => {
    const image = createImage();
    image.box(30, 10, 40, 50, 2, [225, 225, 225], [251, 251, 251]).fill(58, 10, 12, 50, [225, 225, 225]);
    // The outer part of a shadow is as light
    image.fill(20, 60, 60, 20, (_, y) => {
        const shade = 240 + Math.floor(0.75 * (y - 60));
        return [shade, shade, shade];
    });
    const [object, shadow] = image.getOpacity([50, 40], [50, 74]);
    expect(object).toBe(255);
    expect(shadow).toBeLessThan(20);
});

test('Draws a clean outline around a white object', () => {
    const pale: Color = [235, 235, 235];
    const image = createImage();
    image.fill(20, 20, 50, 40, pale).fill(70, 20, 6, 40, RED);
    // The fill got into it through a slit
    image.fill(40, 20, 1, 12, WHITE).fill(38, 32, 5, 5, WHITE);
    // A ragged edge
    for (let y = 21; y < 59; y += 2) {
        image.fill(20, y, 1, 1, WHITE);
    }
    expect(image.getOpacity([40, 24], [40, 34], [38, 32], [20, 40], [20, 41])).toEqual([255, 255, 255, 255, 255]);
    // It's sharp, and only around the white parts
    expect(image.getOpacity([17, 40], [17, 41], [75, 40], [77, 40])).toEqual([0, 0, 255, 0]);
    // Larger parts of the background stay
    image.fill(35, 32, 12, 12, WHITE);
    expect(image.getOpacity([41, 38])).toEqual([0]);
});

test('Draws no outline around the dark parts of a light object', () => {
    const size = 400;
    const image = createTestImage(analyzeCutout, size, size).fill(0, 0, size, size, WHITE);
    image.fill(100, 80, 200, 140, [235, 235, 235]).fill(150, 220, 60, 40, RED);
    // Compression leaves pale specks beside its edge
    image.fill(210, 225, 5, 35, (x, y) => (x + y) % 3 === 0 ? WHITE : [240, 240, 240]);
    const {opacity, width} = image.analyze()!;
    const getOpacity = (x: number, y: number) => opacity[(y + CUTOUT_MARGIN) * width + x + CUTOUT_MARGIN];
    expect([getOpacity(303, 150), getOpacity(180, 250), getOpacity(216, 242)]).toEqual([255, 255, 0]);
});

test('Keeps the first result if there is no object without the rules for light ones', () => {
    const image = createTestImage(analyzeCutout, 100, 100).fill(0, 0, 100, 100, WHITE);
    // A pale face with ribs, in a thin frame with a gap
    image.box(6, 6, 88, 88, 3, RED, [248, 248, 248]).fill(6, 50, 3, 9, WHITE);
    image.fill(9, 9, 82, 82, (x, y) => x % 4 > 0 || y > 84 ? [252, 252, 252] : [248, 248, 248]);
    expect(image.analyze()?.isLight).toBe(true);
});

test('Draws no outline around an object whose shadow has long edges', () => {
    const size = 400;
    const image = createTestImage(analyzeCutout, size, size).fill(0, 0, size, size, WHITE);
    image.fill(100, 100, 200, 140, RED).fill(190, 90, 20, 10, [235, 235, 235]);
    image.fill(100, 240, 200, 60, (x) => {
        const shade = 255 - ([6, 14, 20, 14, 6][x % 8] ?? 0);
        return [shade, shade, shade];
    });
    const {opacity, width} = image.analyze()!;
    const getOpacity = (x: number, y: number) => opacity[(y + CUTOUT_MARGIN) * width + x + CUTOUT_MARGIN];
    expect([getOpacity(200, 87), getOpacity(200, 95), getOpacity(200, 200)]).toEqual([0, 255, 255]);
});

test('Draws a sharp outline', () => {
    const size = 400;
    const image = createTestImage(analyzeCutout, size, size).fill(0, 0, size, size, WHITE);
    image.fill(100, 100, 200, 200, (x, y) => (x + y) % 3 === 0 && Math.min(x, y) < 102 ? WHITE : [235, 235, 235]);
    const {opacity, width} = image.analyze()!;
    const row = opacity.subarray((CUTOUT_MARGIN + 200) * width, (CUTOUT_MARGIN + 200) * width + width / 2);
    expect(row.indexOf(255) - row.findIndex((value) => value > 0)).toBeLessThan(2);
    expect(row.subarray(row.indexOf(255)).every((value) => value === 255)).toBe(true);
    expect(row.indexOf(255) - CUTOUT_MARGIN).toBeGreaterThan(90);
});

test('Finds the background inside of a ring', () => {
    const image = createImage((x, y) => {
        const radius = Math.hypot(x - 50, y - 40);
        return radius > 22 && radius < 30 ? RED : WHITE;
    });
    expect(image.getOpacity([5, 5], [50, 14], [50, 40])).toEqual([0, 255, 0]);
    // The shading of a white object
    image.fill(30, 30, 40, 20, (x) => {
        const shade = 255 - Math.floor((x - 30) / 5);
        return [shade, shade, shade];
    });
    expect(image.getOpacity([5, 5], [50, 40])).toEqual([0, 255]);
});

test('Finds the background behind the shadow inside of a ring', () => {
    const createRing = (color: Color, outerRadius = 38) => createImage((x, y) => {
        const radius = Math.hypot(x - 50, y - 40);
        const shade = 255 - 3 * Math.max(0, radius - 12);
        return radius > outerRadius ? WHITE : radius > 24 ? color : [shade, shade, shade];
    });
    const [center, shadow, ring] = createRing(RED).getOpacity([50, 40], [50, 20], [50, 8]);
    expect(center).toBe(0);
    expect(shadow).toBeGreaterThan(0);
    expect(shadow).toBeLessThan(100);
    expect(ring).toBe(255);
    // A thin ring
    expect(createRing(RED, 28).getOpacity([50, 20])[0]).toBeLessThan(100);
    // The shading of a white object
    expect(createRing([205, 205, 205]).getOpacity([5, 5], [50, 40])).toEqual([0, 255]);
    // A white object with a dark edge at the hole
    const handle = createImage((x, y) => {
        const radius = Math.hypot(x - 50, y - 40);
        const shade = radius > 38 ? 255 : radius > 26 ? 225 : radius > 24 ? 60 : 255 - 3 * Math.max(0, radius - 12);
        return [shade, shade, shade];
    });
    expect(handle.getOpacity([50, 40], [50, 8])).toEqual([0, 255]);
    expect(handle.getOpacity([50, 20])[0]).toBeLessThan(100);
    // The highlight on a black object
    const ball = createImage((x, y) => {
        const radius = Math.hypot(x - 50, y - 40);
        const shade = 255 - Math.min(240, 60 * Math.exp(Math.max(0, radius - 5) / 20) - 60);
        return radius > 38 ? WHITE : [shade, shade, shade];
    });
    expect(ball.getOpacity([5, 5], [50, 40])).toEqual([0, 255]);
});

test('Finds the background behind a steep shadow inside of a ring', () => {
    const size = 400;
    const getOpacities = (points: Array<[x: number, y: number]>, getShade: (radius: number, x: number, y: number) => number) => {
        const image = createTestImage(analyzeCutout, size, size).fill(0, 0, size, size, (x, y) => {
            const radius = Math.hypot(x - 200, y - 200);
            const shade = radius > 170 ? 255 : getShade(radius, x, y);
            return [shade, shade, shade];
        });
        const {opacity, width} = image.analyze()!;
        return points.map(([x, y]) => opacity[(y + CUTOUT_MARGIN) * width + x + CUTOUT_MARGIN]);
    };
    // Steeper in the upper half, but then even
    const getShadow = (radius: number, y: number) => 255 - Math.min(60, (y < 200 ? 10 : 2) * Math.max(0, radius - 100));
    const [center, steepShadow, evenShadow, cable] = getOpacities([[200, 200], [200, 97], [200, 80], [200, 40]], (radius, _, y) => {
        return radius > 130 ? Math.max(60, 170 - 25 * (radius - 130)) : getShadow(radius, y);
    });
    expect([center, cable]).toEqual([0, 255]);
    [steepShadow, evenShadow].forEach((opacity) => {
        expect(opacity).toBeGreaterThan(0);
        expect(opacity).toBeLessThan(100);
    });
    // A pale part of the object in the shadow
    expect(getOpacities([[200, 290]], (radius, x, y) => {
        return radius > 130 ? 60 : Math.abs(x - 200) < 75 && Math.abs(y - 290) < 12 ? 245 : 255 - Math.max(0, radius - 60);
    })).toEqual([255]);
    // A white spot on a pale face
    expect(getOpacities([[200, 200], [200, 90]], (radius) => radius > 130 ? 60 : radius > 60 ? 240 : 255)).toEqual([255, 255]);
    // The highlight on a gray object
    expect(getOpacities([[200, 200]], (radius) => {
        const distance = Math.max(0, radius - 60);
        return Math.max(60, 255 - distance - distance ** 2 / 10);
    })).toEqual([255]);
});

test('Finds the background between two parts behind a shadow that gets lighter again', () => {
    const getOpacities = (size: number, points: Array<[x: number, y: number]>, getShade: (x: number, y: number) => number) => {
        const scale = size / 400;
        const image = createTestImage(analyzeCutout, size, size).fill(0, 0, size, size, (x, y) => {
            const shade = getShade(Math.floor(x / scale), Math.floor(y / scale));
            return [shade, shade, shade];
        });
        const {opacity, width} = image.analyze()!;
        return points.map(([x, y]) => opacity[(Math.floor(y * scale) + CUTOUT_MARGIN) * width + Math.floor(x * scale) + CUTOUT_MARGIN]);
    };
    // Two plugs below a cable
    const isPlug = (x: number, y: number) => x < 340 && y >= 40 && (y < 80 || (x >= 60 && y < 320 && (x < 160 || x >= 240)));
    const getPlugShade = (x: number, y: number) => {
        return isPlug(x, y) ? 60 : x < 160 || x >= 240 ? 255 : 255 - Math.max(0, 25 - Math.floor(Math.abs(y - 225) / 4));
    };
    [400, 200].forEach((size) => {
        const [plug, inside, ...shadow] = getOpacities(size, [[100, 200], [200, 100], [200, 165], [200, 225], [200, 285]], getPlugShade);
        expect([plug, inside]).toEqual([255, 0]);
        shadow.forEach((opacity) => {
            expect(opacity).toBeGreaterThan(0);
            expect(opacity).toBeLessThan(50);
        });
    });
    // Between wide plugs, the white is far from the outside
    expect(getOpacities(400, [[190, 150]], (x, y) => {
        const isBetween = x >= 170 && x < 210 && y >= 130;
        return isBetween ? 255 - Math.max(0, 25 - Math.floor(Math.abs(y - 260) / 2.4)) : (x >= 20 && x < 370 && y >= 20 && y < 330) || (x < 40 && y < 60) ? 60 : 255;
    })).toEqual([0]);
    // A label with letters
    expect(getOpacities(400, [[190, 110]], (x, y) => {
        return y >= 100 && y < 120 && [170, 195, 220].some((left) => x >= left && x < left + 10) ? 60 : getPlugShade(x, y);
    })).toEqual([255]);
    // The white tip of a plug has a thin gray outline
    expect(getOpacities(400, [[200, 140]], (x, y) => {
        return isPlug(x, y) && y < 180 || (y >= 80 && y < 120 && x >= 160 && x < 240) ? 60 : x >= 160 && x < 240 ? [251, 247, 251][y - 177] ?? 255 : 255;
    })).toEqual([255]);
    // A white knob with soft edges on a dark object
    expect(getOpacities(400, [[200, 140]], (x, y) => {
        return y >= 180 && y < 360 && x >= 60 && x < 340 ? 60 : 255 - 10 * Math.exp(-(((Math.hypot(x - 200, y - 140) - 60) / 15) ** 2));
    })).toEqual([255]);
});

test('Finds the background in a wide hole with a long outline', () => {
    const getOpacityOfHole = (left: number) => {
        const image = createImage();
        image.fill(3, 3, 80, 74, RED).fill(83, 57, 14, 20, RED).fill(left, 24, 20, 20, WHITE);
        for (let x = left; x < left + 20; x += 4) {
            image.fill(x, 44, 2, 16, WHITE);
        }
        return image.getOpacity([1, 1], [70, 10], [left + 10, 34]);
    };
    expect(getOpacityOfHole(8)).toEqual([0, 255, 0]);
    // Far from the outside, it could be the white around text
    expect(getOpacityOfHole(40)).toEqual([0, 255, 255]);
});

test('Keeps the white around text inside of a ring', () => {
    const image = createImage((x, y) => {
        const radius = Math.hypot(x - 50, y - 40);
        return radius > 28 && radius < 36 ? RED : WHITE;
    });
    image.fill(38, 30, 5, 20, BLACK).fill(57, 30, 5, 20, BLACK);
    expect(image.getOpacity([5, 5], [50, 8], [50, 40])).toEqual([0, 255, 255]);
});

test('Keeps the white around a barcode', () => {
    const image = createImage();
    image.fill(80, 10, 15, 60, RED).box(20, 20, 60, 36, 6, [150, 150, 150], WHITE);
    for (let x = 42; x < 74; x += 4) {
        image.fill(x, 26, 2, 20, BLACK);
    }
    expect(image.getOpacity([10, 40], [32, 38], [60, 48])).toEqual([0, 255, 255]);
});

test('Makes shadows transparent', () => {
    const image = createImage();
    image.fill(20, 60, 60, 20, (_, y) => {
        const shade = Math.min(255, 215 + 5 * (y - 60));
        return [shade, shade, shade];
    }).fill(20, 20, 60, 40, RED);
    const [object, dark, light, outside] = image.getOpacity([50, 40], [50, 61], [50, 66], [50, 79]);
    expect(object).toBe(255);
    expect(dark).toBeLessThan(50);
    expect(light).toBeLessThan(dark);
    expect(outside).toBe(0);
});

test('Makes a shadow between parts of an object transparent', () => {
    const image = createImage();
    image.fill(5, 5, 30, 70, RED).fill(65, 5, 30, 70, RED).fill(35, 55, 30, 10, RED).fill(35, 25, 30, 30, (_, y) => {
        const shade = 253 - 3 * (y - 25);
        return [shade, shade, shade];
    });
    expect(image.getOpacity([50, 10], [20, 40], [50, 60])).toEqual([0, 255, 255]);
    expect(image.getOpacity([50, 50])[0]).toBeLessThan(100);
});

test('Makes steep shadows in small images transparent', () => {
    const image = createImage();
    image.fill(20, 10, 60, 45, RED).fill(20, 55, 60, 14, (_, y) => {
        const shade = 255 - 7 * (69 - y);
        return [shade, shade, shade];
    });
    expect(image.getOpacity([50, 30])).toEqual([255]);
    expect(image.getOpacity([50, 58])[0]).toBeLessThan(100);
});

test('Keeps the shaded parts of objects in tiny images', () => {
    const image = createTestImage(analyzeCutout, 48, 48).fill(0, 0, 48, 48, WHITE);
    image.fill(10, 8, 10, 20, RED).fill(31, 8, 11, 20, RED).fill(20, 8, 11, 20, (_, y) => {
        const shade = 255 - ([8, 14, 42, 75][y - 8] ?? 103);
        return [shade, shade, shade];
    });
    const {opacity, width} = image.analyze()!;
    expect(opacity[(20 + CUTOUT_MARGIN) * width + 25 + CUTOUT_MARGIN]).toBe(255);
});

test('Makes narrow steep shadows transparent', () => {
    const size = 400;
    const image = createTestImage(analyzeCutout, size, size).fill(0, 0, size, size, WHITE);
    const getShadowColor = (y: number): Color => {
        const shade = 255 - [36, 50, 54, 44, 31, 18, 9, 4][y];
        return [shade, shade, shade];
    };
    image.fill(100, 100, 200, 150, RED).fill(110, 250, 180, 8, (_, y) => getShadowColor(y - 250));
    // Without anything darker beside it, it's an object
    image.fill(110, 300, 180, 8, (_, y) => getShadowColor(y - 300));
    const {opacity, width} = image.analyze()!;
    const getOpacity = (x: number, y: number) => opacity[(y + CUTOUT_MARGIN) * width + x + CUTOUT_MARGIN];
    expect([getOpacity(200, 200), getOpacity(200, 302)]).toEqual([255, 255]);
    expect(getOpacity(200, 252)).toBeLessThan(60);
});

test('Makes a steep line in the middle of a shadow transparent, but not a string that only touches it', () => {
    const size = 400;
    const image = createTestImage(analyzeCutout, size, size).fill(0, 0, size, size, WHITE);
    image.fill(100, 100, 200, 150, RED).fill(100, 250, 200, 40, (x, y) => {
        const line = Math.abs(x - 200) < 50 ? Math.max(0, 36 - 9 * Math.abs(y - 269)) : 0;
        const shade = 175 + 2 * (y - 250) - line;
        return [shade, shade, shade];
    });
    image.fill(280, 256, 1, 120, [165, 165, 165]);
    const {opacity, width} = image.analyze()!;
    const getOpacity = (x: number, y: number) => opacity[(y + CUTOUT_MARGIN) * width + x + CUTOUT_MARGIN];
    const [object, shadow, line] = [200, 260, 271].map((y) => getOpacity(200, y));
    expect([object, getOpacity(280, 330)]).toEqual([255, 255]);
    [shadow, line].forEach((value) => {
        expect(value).toBeGreaterThan(0);
        expect(value).toBeLessThan(100);
    });
});

test('Keeps the white frame of a dark card', () => {
    const size = 400;
    const image = createTestImage(analyzeCutout, size, size).fill(0, 0, size, size, WHITE);
    image.box(100, 100, 200, 200, 4, [243, 243, 243], RED);
    const {opacity, width} = image.analyze()!;
    const getOpacity = (x: number, y: number) => opacity[(y + CUTOUT_MARGIN) * width + x + CUTOUT_MARGIN];
    expect([getOpacity(50, 50), getOpacity(102, 200), getOpacity(200, 102), getOpacity(200, 200)]).toEqual([0, 255, 255, 255]);
});

test('Makes the shadow of a thin cable transparent', () => {
    const image = createImage();
    image.fill(5, 5, 35, 70, RED).fill(40, 40, 50, 3, RED).fill(40, 43, 50, 12, (_, y) => {
        const shade = 205 + 4 * (y - 43);
        return [shade, shade, shade];
    });
    expect(image.getOpacity([60, 38], [60, 41])).toEqual([0, 255]);
    expect(image.getOpacity([60, 45])[0]).toBeLessThan(100);
});

test('Keeps the shading of a white object', () => {
    const image = createImage();
    image.fill(20, 60, 60, 20, (_, y) => {
        const shade = Math.min(255, 215 + 5 * (y - 60));
        return [shade, shade, shade];
    }).fill(20, 20, 60, 40, [230, 230, 230]);
    expect(image.getOpacity([10, 40], [50, 40], [50, 61], [50, 63])).toEqual([0, 255, 255, 255]);
});

test('Makes reflections transparent', () => {
    const image = createImage();
    image.fill(10, 5, 80, 40, RED).fill(20, 45, 60, 25, (_, y) => {
        const share = (70 - y) ** 2 / 1200;
        return [255 - 35 * share, 255 - 255 * share, 255 - 255 * share];
    });
    const [object, dark, middle, light] = image.getOpacity([50, 40], [50, 46], [50, 55], [50, 65]);
    expect(object).toBe(255);
    expect(dark).toBeLessThan(255);
    expect(middle).toBeLessThan(dark);
    expect(light).toBeLessThan(20);
    // A grainy part of the object has the same color
    const grainyImage = createImage();
    grainyImage.fill(10, 5, 80, 40, RED).fill(30, 38, 40, 23, (x, y) => {
        const side = Math.min(1, (x - 29) / 6, (70 - x) / 6);
        const share = (y < 46 ? 60 + (x * 7 + y * 11) % 17 : 4 * (61 - y) * side) / 255;
        return [255 - 35 * share, 255 - 255 * share, 255 - 255 * share];
    });
    const [grainy, smooth] = grainyImage.getOpacity([50, 42], [50, 50]);
    expect(grainy).toBe(255);
    expect(smooth).toBeLessThan(100);
});

test('Makes reflections on a dark color more transparent towards the outside', () => {
    const image = createImage([50, 50, 50]);
    image.fill(10, 5, 80, 40, [255, 0, 0]).fill(30, 45, 40, 20, (_, y) => {
        const share = (65 - y) / 20;
        return [50 + 80 * share, 50 - 50 * share, 50 - 50 * share];
    });
    const opacities = image.getOpacity([50, 46], [50, 50], [50, 54], [50, 58], [50, 62]);
    expect(opacities).toEqual([...opacities].sort((a, b) => b - a));
});

test('Leaves no light pixels between an object and its shadow', () => {
    const image = createImage();
    image.fill(10, 5, 80, 40, RED).fill(20, 45, 60, 23, (_, y) => {
        const shade = 255 - (y < 48 ? 65 + 5 * (y - 45) : 4 * (68 - y));
        return [shade, shade, shade];
    });
    const [object, light, dark] = image.getOpacity([50, 40], [50, 46], [50, 48]);
    expect(object).toBe(255);
    expect(light).toBeLessThan(100);
    expect(dark).toBeLessThan(100);
    // A thin cable
    image.fill(20, 36, 70, 6, WHITE);
    expect(image.getOpacity([50, 46])[0]).toBeLessThan(100);
});

test('Keeps the gray shading of a package', () => {
    const image = createImage();
    image.fill(25, 10, 50, 60, RED).fill(25, 20, 20, 36, (x) => {
        const shade = 250 - 3 * (x - 25);
        return [shade, shade, shade];
    });
    expect(image.getOpacity([10, 40], [30, 40], [40, 40], [60, 40])).toEqual([0, 255, 255, 255]);
});

test('Keeps the pale side of a package with a dark spot', () => {
    const image = createImage();
    image.fill(25, 10, 50, 60, RED).fill(25, 20, 20, 36, (x) => {
        const shade = 246 - Math.floor((x - 25) / 2);
        return [shade, shade, shade];
    }).fill(29, 32, 12, 12, (x, y) => {
        const shade = 238 - 12 * Math.min(x - 29, 40 - x, y - 32, 43 - y);
        return [shade, shade, shade];
    });
    expect(image.getOpacity([10, 40], [30, 25], [40, 50], [60, 40])).toEqual([0, 255, 255, 255]);
});

test('Keeps the shaded side of a white object', () => {
    const image = createImage();
    // It has a bright spot at the edge, where the shading begins like a shadow
    image.fill(5, 10, 45, 60, RED).fill(60, 20, 30, 30, (x, y) => {
        const depth = Math.min(x - 60, 89 - x, y - 20, 49 - y);
        const shade = 255 - Math.min(4 * Math.floor(Math.hypot(x - 75, y - 20)), 20 + 3 * depth);
        return [shade, shade, shade];
    });
    expect(image.getOpacity([55, 40], [65, 35], [75, 40], [85, 35])).toEqual([0, 255, 255, 255]);
});

test('Finds dark text and lines beside an object', () => {
    const image = createImage();
    image.fill(30, 10, 40, 40, RED).fill(20, 60, 3, 10, BLACK).fill(30, 60, 3, 10, [0, 0, 80]).fill(80, 10, 2, 40, BLACK);
    expect(image.isLabel(21, 65)).toBe(true);
    expect(image.isLabel(31, 65)).toBe(true);
    expect(image.isLabel(80, 30)).toBe(true);
    expect(image.isLabel(50, 30)).toBe(false);
    expect(image.isLabel(5, 5)).toBe(false);
    expect(image.getOpacity([5, 5], [50, 30])).toEqual([0, 255]);
});

test('Keeps a white cable with a dark plug', () => {
    const image = createImage();
    const cable: Color = [235, 235, 235];
    image.fill(30, 10, 40, 40, RED).fill(10, 20, 4, 50, cable).fill(10, 66, 60, 4, cable).fill(70, 66, 4, 4, [40, 40, 40]);
    expect(image.isLabel(40, 68)).toBe(false);
    expect(image.getOpacity([40, 60], [72, 68])).toEqual([0, 255]);
    expect(image.getOpacity([40, 68])[0]).toBeGreaterThan(100);
});

test('Ignores images without a border of one color', () => {
    const gradient = createImage((x, y) => [100 + x, 150 + y, 200]);
    expect(gradient.fill(30, 20, 40, 40, RED).analyze()).toBeNull();
    const getPhotoColor = (x: number, y: number): Color => {
        const shade = (x * 13 + y * 29) % 80;
        return [shade, 2 * shade, shade];
    };
    expect(createImage(getPhotoColor).analyze()).toBeNull();
    expect(createImage().fill(3, 0, WIDTH - 3, HEIGHT, getPhotoColor).analyze()).toBeNull();
});

test('Ignores photos with a white sky', () => {
    const createLandscape = (softness: number) => createImage().fill(0, 30, WIDTH, HEIGHT - 30, (_, y) => {
        const share = Math.min(1, (y - 29) / softness);
        return [255 - 155 * share, 255 - 105 * share, 255 - 55 * share];
    });
    expect(createLandscape(20).analyze()).toBeNull();
    // An object can hide the corners
    expect(createLandscape(1).analyze()).not.toBeNull();
});

test('Finds an object with soft edges in two corners', () => {
    const image = createImage((x, y) => {
        const share = Math.min(1, Math.max(0, 24 - Math.abs(y - 0.8 * x)) / 20);
        return [255 - 35 * share, 255 - 255 * share, 255 - 255 * share];
    });
    expect(image.getOpacity([90, 10], [50, 40], [10, 70])).toEqual([0, 255, 0]);
});

test('Finds an object that leaves only the corners of the image', () => {
    const getObjectColor = (x: number, y: number): Color => [220, x, y];
    const image = createImage();
    image.fill(0, 5, WIDTH, HEIGHT - 10, getObjectColor).fill(8, 0, WIDTH - 16, HEIGHT, getObjectColor);
    expect(image.getOpacity([0, 0], [99, 79], [50, 0], [0, 40], [50, 40])).toEqual([0, 0, 255, 255, 255]);
    // It covers one of them
    image.fill(0, 0, 8, 5, getObjectColor);
    expect(image.analyze()).toBeNull();
    // The corners of a photo are white, but its edges are soft
    const photo = createImage((x, y) => {
        const distance = Math.min(x, WIDTH - 1 - x) + Math.min(y, HEIGHT - 1 - y);
        const share = Math.min(1, Math.max(0, distance - 4) / 30);
        return [255 - 155 * share, 255 - 105 * share, 255 - 55 * share];
    });
    expect(photo.analyze()).toBeNull();
});

test('Ignores transparent images', () => {
    expect(createImage([255, 255, 255, 0]).fill(30, 20, 40, 40, RED).analyze()).toBeNull();
});

test('Ignores images of one color', () => {
    expect(createImage().analyze()).toBeNull();
});

test('Ignores black objects', () => {
    expect(createImage().fill(30, 20, 40, 40, BLACK).analyze()).toBeNull();
});

test('Ignores diagrams', () => {
    const image = createImage();
    image.fill(30, 10, 40, 40, RED);
    for (let i = 0; i < 9; i++) {
        image.fill(10 + 9 * i, 60, 3, 10, BLACK);
    }
    expect(image.analyze()).toBeNull();
});

test('Ignores black logos', () => {
    const image = createImage();
    image.fill(20, 30, 4, 20, BLACK).fill(20, 46, 14, 4, BLACK).fill(44, 30, 4, 20, BLACK).fill(56, 30, 14, 4, BLACK);
    expect(image.analyze()).toBeNull();
});

test('Ignores tables and charts with gray text', () => {
    const analyzeTable = (lettersCount: number, letterWidth: number, distance: number, between: Color) => {
        const image = createImage();
        image.box(5, 5, 90, 50, 1, [225, 230, 228], WHITE).fill(6, 6, 88, 10, [246, 250, 248]);
        for (let i = 0; i < lettersCount; i++) {
            image.fill(3 + distance * i, 66, distance, 1, between).fill(3 + distance * i, 65, letterWidth, 3, [130, 135, 133]);
        }
        return image.analyze();
    };
    expect(analyzeTable(8, 4, 7, WHITE)).not.toBeNull();
    expect(analyzeTable(9, 4, 7, WHITE)).toBeNull();
    // Parts of a drawn line
    expect(analyzeTable(9, 1, 7, WHITE)).not.toBeNull();
    // Small letters that touch each other
    expect(analyzeTable(30, 2, 3, [215, 216, 216])).not.toBeNull();
    expect(analyzeTable(31, 2, 3, [215, 216, 216])).toBeNull();
});

test('Ignores titles in black letters beside an object', () => {
    const createCover = (lettersCount: number) => {
        const image = createImage().fill(30, 5, 40, 30, RED);
        for (let i = 0; i < lettersCount; i++) {
            image.fill(10 + 22 * i, 45, 18, 8, BLACK).fill(15 + 22 * i, 45, 8, 24, BLACK);
        }
        return image;
    };
    // Two could be black objects
    expect(createCover(2).analyze()).not.toBeNull();
    expect(createCover(3).analyze()).toBeNull();
});

test('Ignores QR codes', () => {
    const code = [
        '####### #   # #######',
        '#     # ## #  #     #',
        '# ### # ##### # ### #',
        '# ### # # # # # ### #',
        '# ### #  #### # ### #',
        '#     # # # # #     #',
        '####### # # # #######',
        '                     ',
        '##  ###     #  # ####',
        '   ##  # #  #   #    ',
        '      ### # #   #    ',
        '##  ##  #####    ### ',
        '##  ### # ## ###    #',
        '        #  ##  # ### ',
        '#######   ##  # # # #',
        '#     # #    ### ### ',
        '# ### # ##  ###  ## #',
        '# ### #   # ###    ##',
        '# ### #     ## ## #  ',
        '#     # #  ##  ## # #',
        '####### ## #  ## ####',
    ];
    // The edges are gray after scaling
    const isBlack = (x: number, y: number) => Number(code[Math.floor(y / 4.5) - 4]?.[Math.floor(x / 4.5) - 4] === '#');
    const image = createTestImage(analyzeCutout, 130, 130).fill(0, 0, 130, 130, (x, y) => {
        const shade = 255 - 255 * (isBlack(x, y) + isBlack(x + 0.5, y) + isBlack(x, y + 0.5) + isBlack(x + 0.5, y + 0.5)) / 4;
        return [shade, shade, shade];
    });
    expect(image.analyze()).toBeNull();
});

describe('With the mask of a model', () => {
    const SIZE = 200;
    const PALE: Color = [236, 236, 236];

    type Rect = [x: number, y: number, width: number, height: number];
    type Drawing = Array<[...Rect, color: Color | ((x: number, y: number) => Color)]>;

    // The mask contains the found rectangles
    function analyze(drawing: Drawing, found?: Rect[], certainty = 255) {
        const isFound = (x: number, y: number) => found!.some(([left, top, width, height]) => {
            return x >= left && x < left + width && y >= top && y < top + height;
        });
        const mask = found && Uint8Array.from({length: SIZE ** 2}, (_, i) => isFound(i % SIZE, Math.floor(i / SIZE)) ? certainty : 0);
        const image = createTestImage((data, width, height) => analyzeCutout(data, width, height, mask), SIZE, SIZE);
        image.fill(0, 0, SIZE, SIZE, WHITE);
        drawing.forEach((shape) => image.fill(...shape));
        const {opacity, labels, width, isLight} = image.analyze()!;
        const getValues = (values: Uint8Array | null, points: Array<[x: number, y: number]>) => {
            return points.map(([x, y]) => values?.[(y + CUTOUT_MARGIN) * width + x + CUTOUT_MARGIN]);
        };
        return {
            isLight,
            getOpacity: (...points: Array<[x: number, y: number]>) => getValues(opacity, points),
            getLabels: (...points: Array<[x: number, y: number]>) => getValues(labels, points),
        };
    }

    const drawShadow = (x: number, y: number): Color => {
        const shade = Math.min(255, 215 + Math.abs(x - 100) + 2 * (y - 120));
        return [shade, shade, shade];
    };

    test('Follows the edge of the mask and removes shadows', () => {
        const drawing: Drawing = [[50, 120, 100, 20, drawShadow], [60, 40, 80, 80, PALE]];
        const points: Array<[number, number]> = [[58, 80], [60, 80], [100, 80], [139, 80], [141, 80], [100, 126]];
        expect(analyze(drawing, [[60, 40, 80, 80]]).getOpacity(...points)).toEqual([0, 255, 255, 255, 0, 0]);
        const {isLight, getOpacity} = analyze(drawing);
        expect(isLight).toBe(true);
        expect(getOpacity([100, 126])).toEqual([255]);
    });

    test('Keeps what looks like a shadow if it was found', () => {
        const drawSoftObject = (x: number, y: number): Color => {
            const shade = Math.max(0, 228 - 12 * Math.min(x - 60, 139 - x, y - 40, 119 - y));
            return [240, shade, shade];
        };
        const drawing: Drawing = [[50, 120, 100, 20, drawShadow], [60, 40, 80, 80, drawSoftObject]];
        const object: Rect = [60, 40, 80, 80];
        const [opacity] = analyze(drawing, [object]).getOpacity([100, 126]);
        expect(opacity).toBeGreaterThan(0);
        expect(opacity).toBeLessThan(60);
        expect(analyze(drawing, [object, [60, 120, 80, 15]]).getOpacity([100, 126])).toEqual([255]);
    });

    test('Ignores the mask for dark objects', () => {
        const {isLight, getOpacity} = analyze([[60, 40, 80, 80, RED]], [[60, 40, 40, 80]]);
        expect(isLight).toBe(false);
        expect(getOpacity([70, 80], [130, 80])).toEqual([255, 255]);
    });

    test('Keeps missed objects', () => {
        const {getOpacity} = analyze([[20, 40, 80, 80, PALE], [140, 50, 30, 30, PALE]], [[20, 40, 80, 80]]);
        expect(getOpacity([18, 80], [60, 80], [130, 65], [141, 51], [155, 65], [168, 78])).toEqual([0, 255, 0, 255, 255, 255]);
        const atBorders = analyze([[0, 40, 80, 80, PALE], [183, 40, 12, 80, PALE]], [[0, 40, 80, 80]]);
        expect(atBorders.getOpacity([40, 80], [120, 80], [189, 80])).toEqual([255, 0, 255]);
    });

    test('Keeps missed badges at an object', () => {
        const drawText = (x: number): Color => x % 4 < 2 ? [215, 215, 215] : PALE;
        const drawing: Drawing = [[20, 40, 100, 100, PALE], [120, 40, 40, 20, [200, 240, 200]], [120, 80, 40, 20, drawText]];
        expect(analyze(drawing, [[20, 40, 100, 100]]).getOpacity([140, 50], [140, 90], [140, 70])).toEqual([255, 255, 0]);
    });

    test('Keeps a pale disc around the found object', () => {
        const drawDisc = (x: number, y: number): Color => (x - 100) ** 2 + (y - 100) ** 2 < 70 ** 2 ? [248, 248, 248] : WHITE;
        const {getOpacity} = analyze([[0, 0, SIZE, SIZE, drawDisc], [90, 90, 20, 20, RED]], [[90, 90, 20, 20]]);
        expect(getOpacity([100, 100], [100, 80], [100, 40], [100, 10])).toEqual([255, 255, 255, 0]);
    });

    test('Keeps even surfaces and smooth faces in a hole of the mask', () => {
        const getHoleOpacity = (size: number, color: Color, face = PALE) => {
            const end = 80 + size;
            const frame: Rect[] = [[20, 20, 160, 60], [20, end, 160, 180 - end], [20, 80, 60, size], [end, 80, 180 - end, size]];
            return analyze([[20, 20, 160, 160, face], [80, 80, size, size, color]], frame).getOpacity([80 + size / 2, 80 + size / 2])[0];
        };
        expect(getHoleOpacity(60, [254, 254, 254])).toBe(0);
        expect(getHoleOpacity(60, [250, 250, 250])).toBe(255);
        expect(getHoleOpacity(20, [250, 250, 250])).toBe(0);
        expect(getHoleOpacity(20, [244, 244, 244], [244, 244, 244])).toBe(255);
    });

    test('Keeps closed areas as a whole', () => {
        const drawing: Drawing = [[20, 20, 160, 160, PALE], [80, 80, 40, 40, WHITE]];
        const getOpacity = (foundHeight: number) => {
            const found: Rect[] = [[20, 20, 160, 60 + foundHeight], [20, 80, 60, 40], [120, 80, 60, 40], [20, 120, 160, 60]];
            return analyze(drawing, found).getOpacity([50, 100], [100, 85], [100, 115]);
        };
        expect(getOpacity(0)).toEqual([255, 0, 0]);
        expect(getOpacity(15)).toEqual([255, 255, 255]);
    });

    test('Finds thin objects that look like text', () => {
        const drawScrew = (_: number, y: number): Color => y % 4 === 0 ? [90, 90, 90] : [200, 200, 200];
        const drawing: Drawing = [[20, 20, 120, 160, PALE], [160, 80, 4, 40, drawScrew]];
        const screw: [number, number] = [161, 101];
        const missed = analyze(drawing, [[20, 20, 120, 160]]);
        expect([missed.getLabels(screw), missed.getOpacity(screw)]).toEqual([[255], [0]]);
        const found = analyze(drawing, [[20, 20, 120, 160], [160, 80, 4, 40]]);
        expect([found.getLabels(screw), found.getOpacity(screw)]).toEqual([[undefined], [255]]);
        const uncertain = analyze(drawing, [[20, 20, 120, 160], [160, 80, 4, 40]], 180);
        expect([uncertain.getLabels(screw), uncertain.getOpacity(screw)]).toEqual([[undefined], [232]]);
        expect(uncertain.getOpacity([161, 100], [162, 100])).toEqual([232, 232]);
    });

    test('Ignores an empty mask', () => {
        const drawing: Drawing = [[60, 60, 80, 80, [248, 248, 248]]];
        const points: Array<[number, number]> = [[40, 100], [61, 100], [100, 100]];
        expect(analyze(drawing, []).getOpacity(...points)).toEqual([0, 255, 255]);

        // The shadow has more faint edges than the object, which then gets no outline
        const drawStripes = (x: number): Color => {
            const shade = 255 - ([6, 14, 20, 14, 6][x % 8] ?? 0);
            return [shade, shade, shade];
        };
        const drawingWithShadow: Drawing = [[50, 50, 100, 70, RED], [95, 42, 10, 8, PALE], [50, 120, 100, 40, drawStripes]];
        expect(analyze(drawingWithShadow, []).getOpacity([100, 40], [100, 46], [100, 100])).toEqual([0, 255, 255]);
    });

    test('Ignores an uncertain mask in the background', () => {
        const drawing: Drawing = [[60, 40, 80, 80, PALE]];
        expect(analyze(drawing, [[60, 40, 120, 80]], 180).getOpacity([100, 80], [170, 80])).toEqual([232, 0]);
        expect(analyze(drawing, [[60, 40, 120, 80]]).getOpacity([100, 80], [170, 80])).toEqual([255, 255]);
    });
});
