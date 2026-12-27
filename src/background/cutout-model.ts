import type {Cutout} from '../inject/dynamic-theme/image-analysis';
import type {ImagePixels} from '../inject/dynamic-theme/image-model';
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

/** Returns null if the model can't be used */
export async function refineCutout(pixels: ImagePixels): Promise<Cutout | null> {
    if (!__CHROMIUM_MV3__) {
        return null;
    }
    try {
        await openOffscreenDocument();
        return await chrome.runtime.sendMessage({type: MessageTypeBGtoModel.REFINE_CUTOUT, data: pixels});
    } catch (err) {
        logWarn('Unable to use the model for cutouts', err);
        return null;
    }
}
