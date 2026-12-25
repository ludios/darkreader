import type {Theme} from '../../definitions';
import {forEach, find, filter} from '../../utils/array';
import {isFirefox} from '../../utils/platform';

import {isStyleRule} from './css-rules';
import {createStyleSheetModifier} from './stylesheet-modifier';
import type {StyleSheetModifier} from './stylesheet-modifier';

let canUseSheetProxy = false;
document.addEventListener('__darkreader__inlineScriptsAllowed', () => canUseSheetProxy = true, {once: true});

// The same constructed sheet is often adopted by many shadow roots
// (e.g. by every instance of a web component), so its override is shared
// and rendered only once after a change, not once per shadow root.
// It is destroyed when none of the shadow roots use the sheet anymore.
interface SourceOverride {
    override: CSSStyleSheet;
    modifier: StyleSheetModifier;
    owners: Set<Document | ShadowRoot>;
    isDestroyed: boolean;
}

const overrides = new WeakSet<CSSStyleSheet>();
const overridesBySource = new WeakMap<CSSStyleSheet, SourceOverride>();
const drSheetCheckResults = new WeakMap<CSSStyleSheet, boolean>();
let renderedSources = new WeakMap<CSSStyleSheet, Theme>();

function releaseSourceOverride(sheet: CSSStyleSheet, owner: Document | ShadowRoot) {
    const sourceOverride = overridesBySource.get(sheet);
    if (!sourceOverride) {
        return;
    }
    sourceOverride.owners.delete(owner);
    if (sourceOverride.owners.size === 0) {
        sourceOverride.isDestroyed = true;
        sourceOverride.modifier.destroy();
        overridesBySource.delete(sheet);
        renderedSources.delete(sheet);
    }
}

export interface AdoptedStyleSheetManager {
    render(theme: Theme, ignoreImageAnalysis: string[]): void;
    destroy(): void;
    watch(callback: (sheets: CSSStyleSheet[]) => void): void;
}

export function canHaveAdoptedStyleSheets(node: Document | ShadowRoot): boolean {
    return Array.isArray(node.adoptedStyleSheets);
}

const getAdoptedSheets: (node: Document | ShadowRoot) => CSSStyleSheet[] = isFirefox ?
    (node) => (node.adoptedStyleSheets as any).wrappedJSObject ?? node.adoptedStyleSheets :
    (node) => node.adoptedStyleSheets;

const createOverrideSheet: () => CSSStyleSheet = isFirefox ?
    () => {
        const pageWindow: any = (window as any).wrappedJSObject ?? window;
        return new pageWindow.CSSStyleSheet();
    } :
    () => new CSSStyleSheet();

function isDarkReaderSheet(sheet: CSSStyleSheet): boolean {
    let result = drSheetCheckResults.get(sheet);
    if (result != null) {
        return result;
    }
    result = Boolean(
        sheet &&
        sheet.cssRules.length > 0 &&
        (sheet.cssRules[0] as CSSStyleRule).selectorText?.startsWith('#__darkreader'),
    );
    drSheetCheckResults.set(sheet, result);
    return result;
}

function getSourceOverride(sheet: CSSStyleSheet): SourceOverride {
    let sourceOverride = overridesBySource.get(sheet);
    if (!sourceOverride) {
        sourceOverride = {override: createOverrideSheet(), modifier: createStyleSheetModifier(), owners: new Set(), isDestroyed: false};
        overridesBySource.set(sheet, sourceOverride);
        overrides.add(sourceOverride.override);
    }
    return sourceOverride;
}

export function createAdoptedStyleSheetOverride(node: Document | ShadowRoot): AdoptedStyleSheetManager {
    let ownedSources = new Set<CSSStyleSheet>();
    let isDestroyed = false;

    function iterateSourceSheets(iterator: (sheet: CSSStyleSheet) => void) {
        forEach(getAdoptedSheets(node), (sheet) => {
            if (!overrides.has(sheet) && !isDarkReaderSheet(sheet)) {
                iterator(sheet);
            }
        });
    }

    function injectSheet(sheet: CSSStyleSheet, override: CSSStyleSheet) {
        const newSheets = isFirefox ? getAdoptedSheets(node) : [...node.adoptedStyleSheets];
        const sheetIndex = newSheets.indexOf(sheet);
        const overrideIndex = newSheets.indexOf(override);
        if (overrideIndex >= 0) {
            newSheets.splice(overrideIndex, 1);
        }
        newSheets.splice(sheetIndex + 1, 0, override);
        if (!isFirefox) {
            node.adoptedStyleSheets = newSheets;
        }
    }

    function clear() {
        const newSheets = isFirefox ? getAdoptedSheets(node) : [...node.adoptedStyleSheets];
        for (let i = newSheets.length - 1; i >= 0; i--) {
            const sheet = newSheets[i];
            if (overrides.has(sheet)) {
                newSheets.splice(i, 1);
            }
        }
        if (!isFirefox && node.adoptedStyleSheets.length !== newSheets.length) {
            node.adoptedStyleSheets = newSheets;
        }
    }

    const cleaners: Array<() => void> = [];

    function destroy() {
        isDestroyed = true;
        cleaners.forEach((c) => c());
        cleaners.splice(0);
        clear();
        ownedSources.forEach((sheet) => releaseSourceOverride(sheet, node));
        ownedSources.clear();
        if (frameId) {
            cancelAnimationFrame(frameId);
            frameId = null;
        }
    }

    let rulesChangeKey = 0;

    function getRulesChangeKey() {
        let count = 0;
        iterateSourceSheets((sheet) => {
            count += sheet.cssRules.length;
        });
        if (count === 1) {
            // MS Copilot issue, where there is an empty `:root {}` style at the beginning.
            // Counting all the rules for all the shadow DOM elements can be expensive.
            const sourceSheet = find(getAdoptedSheets(node), (s) => !overrides.has(s) && !isDarkReaderSheet(s));
            const rule = sourceSheet?.cssRules[0];
            return rule && isStyleRule(rule) ? rule.style.length : count;
        }
        return count;
    }

    let isRendering = false;

    function render(theme: Theme, ignoreImageAnalysis: string[]) {
        isRendering = true;
        try {
            renderSheets(theme, ignoreImageAnalysis);
        } finally {
            isRendering = false;
        }
    }

    function renderSheets(theme: Theme, ignoreImageAnalysis: string[]) {
        clear();

        const sheets = getAdoptedSheets(node);
        const prevOwnedSources = ownedSources;
        ownedSources = new Set(filter(sheets, (sheet) => !overrides.has(sheet) && !isDarkReaderSheet(sheet)));
        ownedSources.forEach((sheet) => getSourceOverride(sheet).owners.add(node));
        prevOwnedSources.forEach((sheet) => !ownedSources.has(sheet) && releaseSourceOverride(sheet, node));

        for (let i = sheets.length - 1; i >= 0; i--) {
            const sheet = sheets[i];
            if (!ownedSources.has(sheet)) {
                continue;
            }

            const sourceOverride = getSourceOverride(sheet);
            const {override, modifier} = sourceOverride;
            if (renderedSources.get(sheet) !== theme) {
                const prepareSheet = () => {
                    for (let i = override.cssRules.length - 1; i >= 0; i--) {
                        override.deleteRule(i);
                    }
                    override.insertRule('#__darkreader__adoptedOverride {}');
                    return override;
                };

                // The modifier only rebuilds the override when rules, theme or ignored images have changed
                modifier.modifySheet({
                    prepareSheet,
                    isSheetPrepared: (sheet) => sheet === override,
                    sourceCSSRules: sheet.cssRules,
                    theme,
                    ignoreImageAnalysis,
                    force: false,
                    isAsyncCancelled: () => sourceOverride.isDestroyed,
                });
                renderedSources.set(sheet, theme);
            }
            injectSheet(sheet, override);
        }

        rulesChangeKey = getRulesChangeKey();
        if (ownedSources.size > 0) {
            // In another world than the proxy's, setting the sheets doesn't tell the proxy about the node
            node.dispatchEvent(new CustomEvent('__darkreader__watchAdoptedStyleSheets', {bubbles: true, composed: true}));
        }
    }

    let callbackRequested = false;
    let isArrayChangeRequested = false;

    function handleArrayChange(callback: (sheets: CSSStyleSheet[]) => void, isArrayChange: boolean) {
        // Any sheet could have been changed
        renderedSources = new WeakMap();
        if (isArrayChange) {
            isArrayChangeRequested = true;
        }
        if (callbackRequested) {
            return;
        }
        callbackRequested = true;
        queueMicrotask(() => {
            const isArrayChanged = isArrayChangeRequested;
            callbackRequested = false;
            isArrayChangeRequested = false;
            if (isDestroyed) {
                return;
            }
            // Skip sheets that were already re-rendered for another shadow root.
            // Their overrides are updated in place, so if the array of sheets is the same,
            // there is nothing left to do.
            const sheets = filter(getAdoptedSheets(node), (s) => !overrides.has(s) && !isDarkReaderSheet(s) && !renderedSources.has(s));
            if (sheets.length === 0 && !isArrayChanged) {
                return;
            }
            callback(sheets);
        });
    }

    function checkForUpdates() {
        return getRulesChangeKey() !== rulesChangeKey;
    }

    let frameId: number | null = null;

    function watchUsingRAF(callback: (sheets: CSSStyleSheet[]) => void) {
        frameId = requestAnimationFrame(() => {
            if (canUseSheetProxy) {
                return;
            }
            if (checkForUpdates()) {
                handleArrayChange(callback, true);
            }
            watchUsingRAF(callback);
        });
    }

    function addSheetChangeEventListener(type: string, listener: (e: CustomEvent) => void) {
        node.addEventListener(type, listener as EventListener);
        cleaners.push(() => node.removeEventListener(type, listener as EventListener));
    }

    function watch(callback: (sheets: CSSStyleSheet[]) => void) {
        const onAdoptedSheetsChange = () => {
            canUseSheetProxy = true;
            // A proxy in the same world reports Dark Reader removing the overrides
            // from the node's sheets and putting them back
            if (!isRendering) {
                handleArrayChange(callback, true);
            }
        };
        const onAdoptedSheetChange = () => {
            canUseSheetProxy = true;
            handleArrayChange(callback, false);
        };
        addSheetChangeEventListener('__darkreader__adoptedStyleSheetsChange', onAdoptedSheetsChange);
        addSheetChangeEventListener('__darkreader__adoptedStyleSheetChange', onAdoptedSheetChange);
        addSheetChangeEventListener('__darkreader__adoptedStyleDeclarationChange', onAdoptedSheetChange);

        if (canUseSheetProxy) {
            return;
        }
        watchUsingRAF(callback);
    }

    return {
        render,
        destroy,
        watch,
    };
}
