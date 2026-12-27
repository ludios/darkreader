import {readImageCache, writeImageCache} from '../../../src/background/image-cache';
import type {ImageAnalysis} from '../../../src/inject/dynamic-theme/image-analysis';

describe('IMAGE CACHE', () => {
    const nothing: ImageAnalysis = {ink: null, cutout: null};
    const createInk = (lineThickness: number): ImageAnalysis => ({ink: {hasLightNeighbors: true, lineThickness}, cutout: null});
    let a: string;
    let b: string;
    let c: string;

    beforeEach(() => {
        [a, b, c] = Array.from({length: 3}, () => `https://example.com/${Math.random()}.png`);
    });

    it('should remember analyses', async () => {
        const cutout = {
            fill: {r: 255, g: 254, b: 253, a: 1},
            backgroundURL: `data:image/png;base64,${btoa('\x00background\xff')}`,
            labelsURL: null,
            position: {x: -0.1, y: -0.2, width: 1.2, height: 1.4},
            canBeRefined: true,
        };
        const cutoutWithLabels = {...cutout, labelsURL: `data:image/png;base64,${btoa('labels')}`};
        expect(await readImageCache([a, b])).toEqual([null, null]);
        await writeImageCache({[a]: nothing, [b]: {ink: null, cutout}, [c]: {ink: null, cutout: cutoutWithLabels}});
        const analyses = await readImageCache([c, `${a}?`, b, a]);
        expect(analyses).toEqual([{ink: null, cutout: cutoutWithLabels}, null, {ink: null, cutout}, nothing]);
    });

    it('should replace the analysis of an image', async () => {
        await writeImageCache({[a]: createInk(1), [b]: createInk(2)});
        await writeImageCache({[a]: createInk(3)});
        expect(await readImageCache([a, b])).toEqual([createInk(3), createInk(2)]);
    });

    it('should forget the oldest images', async () => {
        // All images get into the same bucket
        spyOn(crypto.subtle, 'digest').and.callFake((_algorithm, data) => {
            const hash = new DataView(new ArrayBuffer(8));
            hash.setUint32(0, Number(new TextDecoder().decode(data as Uint8Array)) * 62500);
            return Promise.resolve(hash.buffer);
        });
        const write = (...ids: number[]) => writeImageCache(Object.fromEntries(ids.map((id) => [id, createInk(id)])));
        await write(0, 1, 2, 3);
        await write(0);
        await write(4, 5, 6, 7, 8, 9);
        const analyses = await readImageCache(Array.from({length: 10}, (_, id) => String(id)));
        expect(analyses.map((analysis) => analysis?.ink?.lineThickness)).toEqual([0, undefined, undefined, 3, 4, 5, 6, 7, 8, 9]);
    });
});
