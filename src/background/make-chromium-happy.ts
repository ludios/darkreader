import type {MessageCStoBG, MessageUItoBG} from '../definitions';
import {MessageTypeCStoBG, MessageTypeUItoBG} from '../utils/message';

import {isPanel} from './utils/tab';

declare const __CHROMIUM_MV2__: boolean;

// This function exists to prevent Chrome from logging an error about
// closed conduit. It just sends a dummy message in response to incomming message
// to utilise open conduit. This response message is not even used on the other side.
export function makeChromiumHappy(): void {
    if (!__CHROMIUM_MV2__) {
        return;
    }
    chrome.runtime.onMessage.addListener((message: MessageUItoBG | MessageCStoBG, sender, sendResponse) => {
        if (![
            // Messenger
            MessageTypeUItoBG.GET_DATA,
            MessageTypeUItoBG.GET_DEVTOOLS_DATA,
            MessageTypeUItoBG.APPLY_DEV_FIXES,
            // Tab Manager
            MessageTypeCStoBG.READ_IMAGE_CACHE,
            MessageTypeCStoBG.REFINE_CUTOUT,
        ].includes(message.type) &&
            (message.type !== MessageTypeCStoBG.DOCUMENT_CONNECT || !isPanel(sender))) {
            sendResponse({type: '¯\\_(ツ)_/¯'});
        }
    });
}
