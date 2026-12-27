import type {MessageCStoBG, Theme} from '../../definitions';
import {MessageTypeCStoBG} from '../../utils/message';

import type {Cutout} from './image-analysis';

// A model finds the edges of light objects better than the analysis, but it needs a graphics card. It runs in
// the extension, see src/background/cutout-model.ts, and all pages share it.

export interface ImagePixels {
    // As Base64
    data: string;
    width: number;
    height: number;
}

export interface Refinement {
    // It's null if nothing was found, or after an error
    cutout: Cutout | null;
    // Whether other images can't be refined either
    isModelMissing: boolean;
}

// One is processed while the next one is on its way
const MAX_REQUESTS_COUNT = 2;

// Nothing waits for the requests of an earlier session, and some of them never end
const createSession = () => ({isModelMissing: false, requestsCount: 0, waitingRequests: [] as Array<() => void>});
let session = createSession();

export function canRefineCutouts(theme: Theme): boolean {
    return theme.replaceImageBackgrounds && theme.refineImageCutouts && !session.isModelMissing &&
        Boolean(chrome.runtime?.id) && typeof Uint8Array.prototype.toBase64 === 'function';
}

function sendPixels({data, width, height}: ImageData) {
    const pixels: ImagePixels = {data: new Uint8Array(data.buffer).toBase64(), width, height};
    return new Promise<Refinement>((resolve) => {
        chrome.runtime.sendMessage<MessageCStoBG>({type: MessageTypeCStoBG.REFINE_CUTOUT, data: pixels}, (refinement) => {
            // An error that isn't read is logged to the console
            resolve(chrome.runtime.lastError ? {cutout: null, isModelMissing: false} : refinement);
        });
    });
}

/** Returns null if the model can't be used or finds nothing, or if the page doesn't need it anymore */
export async function refineCutout(loadPixels: () => Promise<ImageData | null>): Promise<Cutout | null> {
    const current = session;
    if (current.requestsCount >= MAX_REQUESTS_COUNT) {
        await new Promise<void>((resolve) => current.waitingRequests.push(resolve));
    }
    current.requestsCount++;
    try {
        const pixels = current.isModelMissing ? null : await loadPixels();
        if (!pixels) {
            return null;
        }
        const {cutout, isModelMissing} = await sendPixels(pixels);
        current.isModelMissing = isModelMissing;
        return cutout;
    } finally {
        current.requestsCount--;
        current.waitingRequests.shift()?.();
    }
}

export function stopRefiningCutouts(): void {
    session = createSession();
}
