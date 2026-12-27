import type {ImagePixels, Refinement} from '../inject/dynamic-theme/image-model';
import {MessageTypeBGtoModel} from '../utils/message';
import {getDuration} from '../utils/time';

import {logWarn} from './utils/log';

declare const __CHROMIUM_MV3__: boolean;
declare const __FIREFOX_MV2__: boolean;

// The model runs in src/offscreen: in an offscreen document, which closes itself when it isn't used, or in a worker

let creation: Promise<void> | null = null;

async function openOffscreenDocument() {
    if (creation) {
        return await creation;
    }
    const contexts = await chrome.runtime.getContexts({contextTypes: ['OFFSCREEN_DOCUMENT' as chrome.runtime.ContextType]});
    if (contexts.length === 0) {
        creation = creation ?? chrome.offscreen.createDocument({
            url: 'offscreen/index.html',
            reasons: ['WORKERS' as chrome.offscreen.Reason],
            justification: 'Finds the edges of products in images, on the graphics card',
        }).finally(() => creation = null);
        await creation;
    }
}

const MAX_WORKER_IDLE_TIME = getDuration({minutes: 1});

let worker: Worker | null = null;
let workerTimeoutId: ReturnType<typeof setTimeout> | undefined;
// The worker answers in the order of the requests
let resolvers: Array<(refinement: Refinement) => void> = [];

function stopWorker() {
    worker?.terminate();
    worker = null;
    resolvers.forEach((resolve) => resolve({cutout: null, isModelMissing: true}));
    resolvers = [];
}

// Firefox has no offscreen documents. A frame in the background page would keep more than 1 GB after its removal
function startWorker() {
    const newWorker = new Worker(chrome.runtime.getURL('offscreen/index.js'));
    newWorker.onmessage = ({data}: MessageEvent<Refinement>) => {
        resolvers.shift()!(data);
        if (resolvers.length === 0) {
            workerTimeoutId = setTimeout(stopWorker, MAX_WORKER_IDLE_TIME);
        }
    };
    newWorker.onerror = ({message}) => {
        logWarn('The worker for cutouts failed', message);
        stopWorker();
    };
    return newWorker;
}

function askWorker(pixels: ImagePixels) {
    clearTimeout(workerTimeoutId);
    worker = worker ?? startWorker();
    worker.postMessage(pixels);
    return new Promise<Refinement>((resolve) => resolvers.push(resolve));
}

export async function refineCutout(pixels: ImagePixels): Promise<Refinement> {
    if (__FIREFOX_MV2__) {
        return await askWorker(pixels);
    }
    if (!__CHROMIUM_MV3__) {
        return {cutout: null, isModelMissing: true};
    }
    try {
        await openOffscreenDocument();
        return await chrome.runtime.sendMessage({type: MessageTypeBGtoModel.REFINE_CUTOUT, data: pixels});
    } catch (err) {
        // The document could have closed itself just now
        logWarn('Unable to use the model for a cutout', err);
        return {cutout: null, isModelMissing: false};
    }
}
