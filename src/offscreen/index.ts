import {createCutout} from '../inject/dynamic-theme/image-analysis';
import type {ImagePixels} from '../inject/dynamic-theme/image-model';
import {MessageTypeBGtoModel} from '../utils/message';
import {getDuration} from '../utils/time';

import {findObject} from './object-model';

const MAX_IDLE_TIME = getDuration({minutes: 1});

let closeTimeoutId: ReturnType<typeof setTimeout> | undefined;
let queue: Promise<unknown> = Promise.resolve();

async function refineCutout({data, width, height}: ImagePixels) {
    const pixels = new ImageData(new Uint8ClampedArray(Uint8Array.fromBase64(data).buffer), width, height);
    return await createCutout(pixels, await findObject(pixels));
}

chrome.runtime.onMessage.addListener(({type, data}, _, sendResponse) => {
    if (type !== MessageTypeBGtoModel.REFINE_CUTOUT) {
        return false;
    }
    clearTimeout(closeTimeoutId);
    const task = queue.then(() => refineCutout(data)).catch((err) => {
        console.warn('Unable to use the model', err);
        return null;
    });
    queue = task;
    task.then((cutout) => {
        sendResponse(cutout);
        if (queue === task) {
            // The model takes a lot of graphics memory
            closeTimeoutId = setTimeout(() => window.close(), MAX_IDLE_TIME);
        }
    });
    return true;
});
