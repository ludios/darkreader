import type {ImagePixels, Refinement} from '../inject/dynamic-theme/image-model';
import {MessageTypeBGtoModel} from '../utils/message';

import {logWarn} from './utils/log';

declare const __CHROMIUM_MV3__: boolean;

// The model runs in an offscreen document, see src/offscreen. It closes itself when it isn't used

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

export async function refineCutout(pixels: ImagePixels): Promise<Refinement> {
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
