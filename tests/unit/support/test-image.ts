export type Color = [r: number, g: number, b: number, a?: number];

type Analyze<T> = (data: Uint8ClampedArray, width: number, height: number) => T;

export function createTestImage<T>(analyze: Analyze<T>, imageWidth: number, imageHeight: number) {
    const data = new Uint8ClampedArray(4 * imageWidth * imageHeight);
    const image = {
        fill(x: number, y: number, width: number, height: number, color: Color | ((x: number, y: number) => Color)) {
            for (let i = y; i < y + height; i++) {
                for (let j = x; j < x + width; j++) {
                    const [r, g, b, a = 255] = typeof color === 'function' ? color(j, i) : color;
                    data.set([r, g, b, a], 4 * (i * imageWidth + j));
                }
            }
            return image;
        },
        // The outline is inside the box
        box(x: number, y: number, width: number, height: number, thickness: number, outline: Color, fill: Color) {
            image.fill(x, y, width, height, outline);
            return image.fill(x + thickness, y + thickness, width - 2 * thickness, height - 2 * thickness, fill);
        },
        analyze: () => analyze(data, imageWidth, imageHeight),
    };
    return image;
}
