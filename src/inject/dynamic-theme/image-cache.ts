import type {MessageCStoBG} from '../../definitions';
import {MessageTypeCStoBG} from '../../utils/message';

import type {ImageAnalysis} from './image-analysis';

// The background page remembers the analyses of images for later visits, see src/background/image-cache.ts

const WRITING_DELAY = 1000;

let waitingLookups: Array<{key: string; resolve: (analysis: ImageAnalysis | null) => void}> = [];
let newAnalyses: Record<string, ImageAnalysis> = {};

function canBeStored(key: string) {
    // There is no ID on a page that uses the API, or after the extension was updated
    return key.startsWith('http') && Boolean(chrome.runtime?.id) && !chrome.extension?.inIncognitoContext;
}

// If an image was replaced by another one, reloading the page helps
function isPageReloaded() {
    const [navigation] = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    return navigation?.type === 'reload';
}

function sendLookups() {
    const lookups = waitingLookups;
    waitingLookups = [];
    const onResponse = (analyses?: Array<ImageAnalysis | null>) => {
        lookups.forEach(({resolve}, i) => resolve(analyses?.[i] ?? null));
    };
    try {
        chrome.runtime.sendMessage<MessageCStoBG>({type: MessageTypeCStoBG.READ_IMAGE_CACHE, data: lookups.map(({key}) => key)}, (analyses) => {
            // An error that isn't read is logged to the console
            onResponse(chrome.runtime.lastError ? undefined : analyses);
        });
    } catch (err) {
        onResponse();
    }
}

export async function readImageAnalysis(key: string): Promise<ImageAnalysis | null> {
    if (!canBeStored(key) || isPageReloaded()) {
        return null;
    }
    return new Promise((resolve) => {
        // The images that are checked together are looked up together
        if (waitingLookups.length === 0) {
            queueMicrotask(sendLookups);
        }
        waitingLookups.push({key, resolve});
    });
}

function sendNewAnalyses() {
    const data = newAnalyses;
    newAnalyses = {};
    if (chrome.runtime?.id && Object.keys(data).length > 0) {
        chrome.runtime.sendMessage<MessageCStoBG>({type: MessageTypeCStoBG.WRITE_IMAGE_CACHE, data});
    }
}

export function storeImageAnalysis(key: string, analysis: ImageAnalysis): void {
    if (canBeStored(key)) {
        if (Object.keys(newAnalyses).length === 0) {
            setTimeout(sendNewAnalyses, WRITING_DELAY);
            // The user could leave the page before
            addEventListener('pagehide', sendNewAnalyses, {once: true});
        }
        newAnalyses[key] = analysis;
    }
}
