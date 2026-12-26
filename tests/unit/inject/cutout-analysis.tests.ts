import {analyzeCutout} from '../../../src/inject/dynamic-theme/cutout-analysis';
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
            const {mask} = image.analyze()!;
            return points.map(([x, y]) => mask[y * WIDTH + x]);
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

test('Makes the edges of an object smooth', () => {
    const image = createImage();
    image.fill(30, 20, 40, 40, RED).fill(29, 20, 1, 40, [238, 128, 128]);
    const [outside, edge, inside] = image.getOpacity([28, 40], [29, 40], [30, 40]);
    expect(outside).toBe(0);
    expect(edge).toBeGreaterThan(20);
    expect(edge).toBeLessThan(200);
    expect(inside).toBe(255);
});

test('Keeps white parts of an object', () => {
    const image = createImage();
    image.box(20, 10, 60, 60, 8, RED, WHITE);
    expect(image.getOpacity([10, 40], [50, 40])).toEqual([0, 255]);
    // A small gap in the edge
    image.fill(20, 40, 8, 2, WHITE);
    expect(image.getOpacity([10, 40], [50, 40])).toEqual([0, 255]);
});

test('Ignores images without a border of one color', () => {
    const gradient = createImage((x, y) => [100 + x, 150 + y, 200]);
    expect(gradient.fill(30, 20, 40, 40, RED).analyze()).toBeNull();
    const photo = createImage((x, y) => {
        const shade = (x * 13 + y * 29) % 80;
        return [shade, 2 * shade, shade];
    });
    expect(photo.analyze()).toBeNull();
    const closeUp = createImage();
    expect(closeUp.fill(3, 0, WIDTH - 3, HEIGHT, RED).analyze()).toBeNull();
});

test('Ignores photos with a white sky', () => {
    expect(createImage().fill(0, 45, WIDTH, HEIGHT - 45, RED).analyze()).toBeNull();
    // An object can hide one corner
    expect(createImage().fill(60, 45, 40, HEIGHT - 45, RED).analyze()).not.toBeNull();
});

test('Ignores transparent images', () => {
    expect(createImage([255, 255, 255, 0]).fill(30, 20, 40, 40, RED).analyze()).toBeNull();
});

test('Ignores images of one color', () => {
    expect(createImage().analyze()).toBeNull();
});

test('Ignores black lines', () => {
    expect(createImage().fill(10, 5, 2, 70, BLACK).fill(5, 70, 90, 2, BLACK).analyze()).toBeNull();
});

test('Ignores black objects', () => {
    expect(createImage().fill(30, 20, 40, 40, BLACK).analyze()).toBeNull();
});

test('Ignores objects with black text around', () => {
    const image = createImage();
    image.fill(30, 10, 40, 40, RED);
    expect(image.analyze()).not.toBeNull();
    for (let i = 0; i < 6; i++) {
        image.fill(20 + 10 * i, 60, 3, 10, BLACK);
    }
    expect(image.analyze()).toBeNull();
});

test('Ignores QR codes', () => {
    const image = createImage();
    image.fill(20, 10, 60, 60, (x, y) => (Math.floor(x / 4) * 7 + Math.floor(y / 4) * 5) % 3 ? WHITE : BLACK);
    expect(image.analyze()).toBeNull();
});
