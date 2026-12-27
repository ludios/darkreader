import type {RGBA} from './color';

function getCRC32(bytes: Uint8Array) {
    let crc = -1;
    bytes.forEach((byte) => {
        crc ^= byte;
        for (let i = 0; i < 8; i++) {
            crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
        }
    });
    return ~crc;
}

function createChunk(type: string, data: Uint8Array) {
    const chunk = new Uint8Array(data.length + 12);
    const view = new DataView(chunk.buffer);
    view.setUint32(0, data.length);
    chunk.set(Array.from(type, (char) => char.charCodeAt(0)), 4);
    chunk.set(data, 8);
    view.setInt32(data.length + 8, getCRC32(chunk.subarray(4, -4)));
    return chunk;
}

async function compress(data: Uint8Array<ArrayBuffer>) {
    const stream = new Blob([data]).stream().pipeThrough(new CompressionStream('deflate'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
}

// Rounding makes the file less than half as large. An opacity can only get higher, as the masks
// hide something light: too much can't be seen on a dark page, but too little can
const OPACITY_STEP = 17;

/**
 * Creates the data URL of an image that has one color, and an opacity (0-255) for each pixel.
 * With a canvas it would take longer, and Firefox can add noise to what is read from it.
 */
export async function createMaskURL({r, g, b}: RGBA, opacity: Uint8Array, width: number, height: number): Promise<string> {
    const header = new Uint8Array(13);
    const view = new DataView(header.buffer);
    view.setUint32(0, width);
    view.setUint32(4, height);
    // 4 bits per pixel, which are an index of the palette
    header.set([4, 3], 8);
    const palette = Uint8Array.from({length: 3 * 16}, (_, i) => [r, g, b][i % 3]);
    const transparency = Uint8Array.from({length: 16}, (_, i) => OPACITY_STEP * i);
    // There is a zero before each row
    const rowSize = 1 + Math.ceil(width / 2);
    const rows = new Uint8Array(rowSize * height);
    for (let i = 0; i < opacity.length; i++) {
        const x = i % width;
        const row = (i - x) / width;
        rows[row * rowSize + 1 + (x >> 1)] |= Math.ceil(opacity[i] / OPACITY_STEP) << (x % 2 === 0 ? 4 : 0);
    }

    const chunks = [
        createChunk('IHDR', header),
        createChunk('PLTE', palette),
        createChunk('tRNS', transparency),
        createChunk('IDAT', await compress(rows)),
        createChunk('IEND', new Uint8Array(0)),
    ];
    let binary = '\x89PNG\r\n\x1a\n';
    chunks.forEach((chunk) => chunk.forEach((byte) => binary += String.fromCharCode(byte)));
    return `data:image/png;base64,${btoa(binary)}`;
}
