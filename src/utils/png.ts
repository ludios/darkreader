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

/**
 * Creates the data URL of an image that has one color, and an opacity (0-255) for each pixel.
 * With a canvas it would take longer, and Firefox can add noise to what is read from it.
 */
export async function createMaskURL({r, g, b}: RGBA, opacity: Uint8Array, width: number, height: number): Promise<string> {
    const header = new Uint8Array(13);
    const view = new DataView(header.buffer);
    view.setUint32(0, width);
    view.setUint32(4, height);
    // 8 bits per pixel, which are an index of the palette
    header.set([8, 3], 8);
    const palette = Uint8Array.from({length: 3 * 256}, (_, i) => [r, g, b][i % 3]);
    const transparency = Uint8Array.from({length: 256}, (_, i) => i);
    // There is a zero before each row
    const rows = new Uint8Array((width + 1) * height);
    for (let y = 0; y < height; y++) {
        rows.set(opacity.subarray(y * width, (y + 1) * width), y * (width + 1) + 1);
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
