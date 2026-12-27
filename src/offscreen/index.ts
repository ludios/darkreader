import {createCutout} from '../inject/dynamic-theme/image-analysis';
import type {ImagePixels, Refinement} from '../inject/dynamic-theme/image-model';
import {MessageTypeBGtoModel} from '../utils/message';
import {getDuration} from '../utils/time';

import {findObject} from './object-model';

declare const __FIREFOX_MV2__: boolean;

const MAX_IDLE_TIME = getDuration({minutes: 1});

let closeTimeoutId: ReturnType<typeof setTimeout> | undefined;
let queue: Promise<unknown> = Promise.resolve();

async function refineCutout({data, width, height}: ImagePixels): Promise<Refinement> {
    const pixels = new ImageData(new Uint8ClampedArray(Uint8Array.fromBase64(data).buffer), width, height);
    return {cutout: await createCutout(pixels, await findObject(pixels)), isModelMissing: false};
}

function addTask(pixels: ImagePixels) {
    const task = queue.then(() => refineCutout(pixels)).catch((err): Refinement => {
        console.warn('Unable to use the model', err);
        return {cutout: null, isModelMissing: true};
    });
    queue = task;
    return task;
}

if (__FIREFOX_MV2__) {
    // This is a worker, see src/background/cutout-model.ts
    self.addEventListener('message', async ({data, ports}) => ports[0].postMessage(await addTask(data)));
} else {
    chrome.runtime.onMessage.addListener(({type, data}, _, sendResponse) => {
        if (type !== MessageTypeBGtoModel.REFINE_CUTOUT) {
            return false;
        }
        clearTimeout(closeTimeoutId);
        const task = addTask(data);
        task.then((refinement) => {
            sendResponse(refinement);
            if (queue === task) {
                // The model takes a lot of graphics memory
                closeTimeoutId = setTimeout(() => window.close(), MAX_IDLE_TIME);
            }
        });
        return true;
    });
}
