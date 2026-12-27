import type {MessageCStoBG, Theme} from '../../definitions';
import {MessageTypeCStoBG} from '../../utils/message';

import type {Cutout} from './image-analysis';

// A model finds the edges of light objects better than the analysis, but it needs a graphics card. It runs in a
// document of the extension, see src/offscreen, and all pages share it.

export interface ImagePixels {
    // As Base64
    data: string;
    width: number;
    height: number;
}

// One is processed while the next one is on its way
const MAX_REQUESTS_COUNT = 2;

let isModelMissing = false;
let requestsCount = 0;
let waitingRequests: Array<() => void> = [];

export function canRefineCutouts(theme: Theme): boolean {
    return theme.refineImageCutouts && !isModelMissing && Boolean(chrome.runtime?.id) && typeof Uint8Array.prototype.toBase64 === 'function';
}

function sendPixels({data, width, height}: ImageData) {
    const pixels: ImagePixels = {data: new Uint8Array(data.buffer).toBase64(), width, height};
    return new Promise<Cutout | null>((resolve) => {
        chrome.runtime.sendMessage<MessageCStoBG>({type: MessageTypeCStoBG.REFINE_CUTOUT, data: pixels}, (cutout) => {
            // An error that isn't read is logged to the console
            resolve(chrome.runtime.lastError ? null : cutout ?? null);
        });
    });
}

/** Returns null if the model can't be used, or if the page doesn't need it anymore */
export async function refineCutout(loadPixels: () => Promise<ImageData | null>): Promise<Cutout | null> {
    if (requestsCount >= MAX_REQUESTS_COUNT) {
        await new Promise<void>((resolve) => waitingRequests.push(resolve));
    }
    requestsCount++;
    try {
        const pixels = isModelMissing ? null : await loadPixels();
        if (!pixels) {
            return null;
        }
        const cutout = await sendPixels(pixels);
        isModelMissing = !cutout;
        return cutout;
    } finally {
        requestsCount--;
        waitingRequests.shift()?.();
    }
}

export function stopRefiningCutouts(): void {
    waitingRequests = [];
    isModelMissing = false;
}
