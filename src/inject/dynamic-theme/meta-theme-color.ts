import type {Theme} from '../../definitions';
import {parseColorWithCache} from '../../utils/color';
import {logWarn} from '../utils/log';

import {modifyBackgroundColor} from './modify-colors';

const metaThemeColorName = 'theme-color';
const metaThemeColorSelector = `meta[name="${metaThemeColorName}"]`;
// The content a meta element had before it was changed stays on the element, where a later
// instance finds it and anything that saves the page can put it back
const originalContentAttr = 'data-darkreader-original-content';
// The page can set another color after that, e.g. on navigation
const modifiedContents = new WeakMap<HTMLMetaElement, string>();
let observer: MutationObserver | null = null;

function didPageChangeContent(meta: HTMLMetaElement) {
    return modifiedContents.has(meta) && modifiedContents.get(meta) !== meta.content;
}

function changeMetaThemeColor(meta: HTMLMetaElement, theme: Theme) {
    const srcContent = (didPageChangeContent(meta) ? null : meta.getAttribute(originalContentAttr)) ?? meta.content;
    const color = parseColorWithCache(srcContent);
    if (!color) {
        logWarn('Invalid meta color', srcContent);
        return;
    }
    meta.setAttribute(originalContentAttr, srcContent);
    meta.content = modifyBackgroundColor(color, theme, false);
    modifiedContents.set(meta, meta.content);
}

export function changeMetaThemeColorWhenAvailable(theme: Theme): void {
    // It could still handle an element that was just added, with the previous theme
    observer?.disconnect();
    observer = null;
    // There can be one for each color scheme
    const metas = document.querySelectorAll<HTMLMetaElement>(metaThemeColorSelector);
    if (metas.length > 0) {
        metas.forEach((meta) => changeMetaThemeColor(meta, theme));
    } else {
        observer = new MutationObserver((mutations) => {
            loop: for (let i = 0; i < mutations.length; i++) {
                const {addedNodes} = mutations[i];
                for (let j = 0; j < addedNodes.length; j++) {
                    const node = addedNodes[j];
                    if (node instanceof HTMLMetaElement && node.name === metaThemeColorName) {
                        observer!.disconnect();
                        observer = null;
                        changeMetaThemeColor(node, theme);
                        break loop;
                    }
                }
            }
        });
        observer.observe(document.head, {childList: true});
    }
}

export function restoreMetaThemeColor(): void {
    if (observer) {
        observer.disconnect();
        observer = null;
    }
    document.querySelectorAll<HTMLMetaElement>(`${metaThemeColorSelector}[${originalContentAttr}]`).forEach((meta) => {
        if (!didPageChangeContent(meta)) {
            meta.content = meta.getAttribute(originalContentAttr)!;
        }
        meta.removeAttribute(originalContentAttr);
        modifiedContents.delete(meta);
    });
}
