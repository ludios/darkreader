import {analyzeInk, isOpaqueImage, isStillImage} from '../../../src/inject/dynamic-theme/ink-analysis';
import {createTestImage} from '../support/test-image';
import type {Color} from '../support/test-image';

const WIDTH = 100;
const HEIGHT = 80;
const BLACK: Color = [0, 0, 0];
const WHITE: Color = [255, 255, 255];
const RED: Color = [220, 0, 0];
const YELLOW: Color = [255, 220, 0];

function createImage(width = WIDTH, height = HEIGHT) {
    return createTestImage(analyzeInk, width, height);
}

function createAxes(color: Color) {
    return createImage()
        .fill(10, 5, 2, 70, color)
        .fill(5, 70, 90, 2, color);
}

test('Finds black lines', () => {
    expect(createAxes(BLACK).analyze()).toEqual({hasLightNeighbors: false, lineThickness: 2 / WIDTH});
    expect(createAxes([40, 40, 60]).analyze()).toEqual({hasLightNeighbors: false, lineThickness: 2 / WIDTH});
    expect(createAxes([77, 77, 77]).analyze()).toEqual({hasLightNeighbors: false, lineThickness: 2 / WIDTH});
    // A downscaled line
    expect(createAxes([0, 0, 0, 100]).analyze()).toEqual({hasLightNeighbors: false, lineThickness: 2 / WIDTH});
});

test('Finds black lines between other colors', () => {
    const image = createAxes(BLACK);
    for (let i = 0; i < 10; i++) {
        image.fill(15 + 8 * i, 60 - 5 * i, 6, 6, RED);
    }
    expect(image.analyze()).toEqual({hasLightNeighbors: false, lineThickness: 2 / WIDTH});
});

test('Finds black shapes', () => {
    expect(createImage().fill(30, 20, 40, 40, BLACK).analyze()).toEqual({hasLightNeighbors: false, lineThickness: 5 / WIDTH});
});

test('Finds text in boxes', () => {
    const image = createAxes(BLACK).fill(30, 20, 50, 30, YELLOW);
    for (let i = 0; i < 6; i++) {
        image.fill(35 + 7 * i, 30, 2, 10, BLACK);
    }
    expect(image.analyze()?.hasLightNeighbors).toBe(true);
});

test('Finds light labels in black shapes', () => {
    const image = createAxes(BLACK).fill(30, 20, 40, 40, BLACK).fill(45, 30, 3, 2, WHITE);
    expect(image.analyze()?.hasLightNeighbors).toBe(true);
});

test('Measures lines between small shapes in a narrow image', () => {
    const image = createImage(40, 400);
    for (let y = 0; y < 400; y += 80) {
        image
            .fill(10, y, 18, 18, (x, i) => Math.hypot(x - 18.5, i - y - 8.5) < 9 ? BLACK : [0, 0, 0, 0])
            .fill(17, y + 7, 4, 4, WHITE)
            .fill(18, y + 18, 2, 15, BLACK);
    }
    expect(image.analyze()).toEqual({hasLightNeighbors: true, lineThickness: 2 / 40});
});

test('Measures thick lines in a narrow image', () => {
    const image = createImage(40, 400)
        .fill(16, 10, 8, 380, BLACK)
        .fill(16, 200, 8, 20, WHITE)
        .fill(2, 2, 2, 3, BLACK);
    expect(image.analyze()).toEqual({hasLightNeighbors: true, lineThickness: 8 / 40});
});

test('Ignores images without black colors', () => {
    expect(createAxes(WHITE).analyze()).toBeNull();
    expect(createAxes(RED).analyze()).toBeNull();
    expect(createAxes([110, 110, 110]).analyze()).toBeNull();
    expect(createImage().analyze()).toBeNull();
});

test('Ignores images without transparent parts', () => {
    expect(createImage().fill(0, 0, WIDTH, HEIGHT, WHITE).fill(10, 5, 2, 70, BLACK).analyze()).toBeNull();
    expect(createImage().fill(0, 0, WIDTH, HEIGHT, BLACK).analyze()).toBeNull();
});

test('Ignores signs that have a black outline', () => {
    const image = createImage().box(10, 10, 80, 60, 6, BLACK, YELLOW).fill(45, 20, 8, 40, BLACK);
    expect(image.analyze()).toBeNull();
});

test('Ignores dark photos', () => {
    const image = createImage().fill(20, 10, 60, 60, (x, y) => {
        const shade = (x * 13 + y * 29) % 80;
        return [shade, shade, shade];
    });
    expect(image.analyze()).toBeNull();
});

test('Ignores shadows', () => {
    const image = createImage()
        .fill(10, 10, 80, 60, (x, y) => [0, 0, 0, 5 * Math.min(x - 10, 89 - x, y - 10, 69 - y, 12)])
        .fill(25, 25, 50, 30, WHITE);
    expect(image.analyze()).toBeNull();
});

test('Ignores smooth edges', () => {
    const image = createImage().fill(0, 0, WIDTH, HEIGHT, (x, y) => {
        const alpha = Math.round(255 * Math.min(1, Math.max(0, (29.5 - Math.hypot(x - 50, y - 40)) / 2)));
        // Colors of translucent pixels are inexact, here they are too dark
        const [r, g, b] = [0, 83, 135].map((channel) => alpha && Math.floor(Math.floor(channel * alpha / 255) * 255 / alpha));
        return [r, g, b, alpha];
    });
    expect(image.analyze()).toBeNull();
});

function createPNG(colorType: number, ...chunks: string[]) {
    const header = `\x89PNG\r\n\x1A\n\0\0\0\rIHDR\0\0\0\x01\0\0\0\x01\x08${String.fromCharCode(colorType)}\0\0\0`;
    return Buffer.from([header, ...chunks].join('\0\0\0\0'), 'latin1');
}

function createWebP(format: string, flags: number) {
    return Buffer.concat([Buffer.from(`RIFF\0\0\0\0WEBP${format}\0\0\0\0`, 'latin1'), Buffer.from([flags, 0, 0, 0])]);
}

test('Recognizes opaque images by their headers', () => {
    expect(isOpaqueImage(createPNG(0, 'IDAT'))).toBe(true);
    expect(isOpaqueImage(createPNG(2, 'gAMA', 'IDAT'))).toBe(true);
    expect(isOpaqueImage(createPNG(2, 'tRNS', 'IDAT'))).toBe(false);
    expect(isOpaqueImage(createPNG(2, 'iCCP'))).toBe(false);
    expect(isOpaqueImage(createPNG(3, 'IDAT'))).toBe(false);
    expect(isOpaqueImage(createPNG(6, 'IDAT'))).toBe(false);
    expect(isOpaqueImage(createWebP('VP8 ', 0))).toBe(true);
    expect(isOpaqueImage(createWebP('VP8L', 0))).toBe(false);
    expect(isOpaqueImage(createWebP('VP8X', 0x20))).toBe(true);
    expect(isOpaqueImage(createWebP('VP8X', 0x30))).toBe(false);
    expect(isOpaqueImage(Buffer.from('\xFF\xD8\xFF\xE0', 'latin1'))).toBe(true);
    expect(isOpaqueImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBe(false);
    expect(isOpaqueImage(Buffer.from([]))).toBe(false);
});

test('Recognizes images with one frame by their headers', () => {
    const gif = (...blocks: string[]) => Buffer.from(`GIF89a\0\0\0\0\0\0\0${blocks.join('')}`, 'latin1');
    expect(isStillImage(gif(','))).toBe(true);
    expect(isStillImage(gif('!\xF9\x04\x01\0\0\0\0', ','))).toBe(true);
    expect(isStillImage(gif('!\xF9\x04\x01\x0A\0\0\0', ','))).toBe(false);
    expect(isStillImage(gif('!\xFF\x0BNETSCAPE2.0', ','))).toBe(false);
    expect(isStillImage(createPNG(6, 'IDAT', 'acTL'))).toBe(true);
    expect(isStillImage(createPNG(6, 'acTL', 'IDAT'))).toBe(false);
    expect(isStillImage(createWebP('VP8 ', 0x02))).toBe(true);
    expect(isStillImage(createWebP('VP8X', 0x10))).toBe(true);
    expect(isStillImage(createWebP('VP8X', 0x02))).toBe(false);
    expect(isStillImage(Buffer.from('\0\0\0\x1Cftypavif'))).toBe(true);
    expect(isStillImage(Buffer.from('\0\0\0\x1Cftypavis'))).toBe(false);
    expect(isStillImage(Buffer.from('\xFF\xD8\xFF\xE0', 'latin1'))).toBe(true);
    expect(isStillImage(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBe(false);
    expect(isStillImage(Buffer.from([]))).toBe(false);
});
