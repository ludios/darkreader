import {setInlineStyleValue} from '@plus/dynamic/inject';
import type {Theme} from '../../definitions';
import {forEach, push} from '../../utils/array';
import {isShadowDomSupported} from '../../utils/platform';
import {throttle} from '../../utils/throttle';
import {getDuration} from '../../utils/time';
import {getAbsoluteURL} from '../../utils/url';
import {iterateShadowHosts, createOptimizedTreeObserver, addReadyStateCompleteListener, addDOMReadyListener, isDOMReady} from '../utils/dom';
import {logWarn} from '../utils/log';

import {iterateCSSDeclarations} from './css-rules';
import {getImageDetails} from './image';
import {themeCacheKeys} from './modify-colors';
import {getModifiableCSSDeclaration} from './modify-css';
import type {CSSVariableModifier, ModifiedVarDeclaration} from './variables';
import {variablesStore} from './variables';

declare const __PLUS__: boolean;

interface Overrides {
    [cssProp: string]: {
        customProp: string;
        cssProp: string;
        dataAttr: string;
    };
}

const overrides: Overrides = {
    'background-color': {
        customProp: '--darkreader-inline-bgcolor',
        cssProp: 'background-color',
        dataAttr: 'data-darkreader-inline-bgcolor',
    },
    'background-image': {
        customProp: '--darkreader-inline-bgimage',
        cssProp: 'background-image',
        dataAttr: 'data-darkreader-inline-bgimage',
    },
    'border-color': {
        customProp: '--darkreader-inline-border',
        cssProp: 'border-color',
        dataAttr: 'data-darkreader-inline-border',
    },
    'border-bottom-color': {
        customProp: '--darkreader-inline-border-bottom',
        cssProp: 'border-bottom-color',
        dataAttr: 'data-darkreader-inline-border-bottom',
    },
    'border-left-color': {
        customProp: '--darkreader-inline-border-left',
        cssProp: 'border-left-color',
        dataAttr: 'data-darkreader-inline-border-left',
    },
    'border-right-color': {
        customProp: '--darkreader-inline-border-right',
        cssProp: 'border-right-color',
        dataAttr: 'data-darkreader-inline-border-right',
    },
    'border-top-color': {
        customProp: '--darkreader-inline-border-top',
        cssProp: 'border-top-color',
        dataAttr: 'data-darkreader-inline-border-top',
    },
    'box-shadow': {
        customProp: '--darkreader-inline-boxshadow',
        cssProp: 'box-shadow',
        dataAttr: 'data-darkreader-inline-boxshadow',
    },
    'color': {
        customProp: '--darkreader-inline-color',
        cssProp: 'color',
        dataAttr: 'data-darkreader-inline-color',
    },
    'fill': {
        customProp: '--darkreader-inline-fill',
        cssProp: 'fill',
        dataAttr: 'data-darkreader-inline-fill',
    },
    'stroke': {
        customProp: '--darkreader-inline-stroke',
        cssProp: 'stroke',
        dataAttr: 'data-darkreader-inline-stroke',
    },
    'outline-color': {
        customProp: '--darkreader-inline-outline',
        cssProp: 'outline-color',
        dataAttr: 'data-darkreader-inline-outline',
    },
    'stop-color': {
        customProp: '--darkreader-inline-stopcolor',
        cssProp: 'stop-color',
        dataAttr: 'data-darkreader-inline-stopcolor',
    },
};

const shorthandOverrides: Overrides = {
    'background': {
        customProp: '--darkreader-inline-bg',
        cssProp: 'background',
        dataAttr: 'data-darkreader-inline-bg',
    },
    'border': {
        customProp: '--darkreader-inline-border-short',
        cssProp: 'border',
        dataAttr: 'data-darkreader-inline-border-short',
    },
    'border-bottom': {
        customProp: '--darkreader-inline-border-bottom-short',
        cssProp: 'border-bottom',
        dataAttr: 'data-darkreader-inline-border-bottom-short',
    },
    'border-left': {
        customProp: '--darkreader-inline-border-left-short',
        cssProp: 'border-left',
        dataAttr: 'data-darkreader-inline-border-left-short',
    },
    'border-right': {
        customProp: '--darkreader-inline-border-right-short',
        cssProp: 'border-right',
        dataAttr: 'data-darkreader-inline-border-right-short',
    },
    'border-top': {
        customProp: '--darkreader-inline-border-top-short',
        cssProp: 'border-top',
        dataAttr: 'data-darkreader-inline-border-top-short',
    },
};

const overridesList = Object.values(overrides);
const allOverrides = overridesList.concat(Object.values(shorthandOverrides));
const normalizedPropList: Record<string, string> = {};
overridesList.forEach(({cssProp, customProp}) => normalizedPropList[customProp] = cssProp);

const INLINE_STYLE_ATTRS = ['style', 'fill', 'stop-color', 'stroke', 'bgcolor', 'color', 'background'];
export const INLINE_STYLE_SELECTOR = INLINE_STYLE_ATTRS.map((attr) => `[${attr}]`).join(', ');

export function getInlineOverrideStyle(): string {
    return allOverrides.map(({dataAttr, customProp, cssProp}) => {
        return [
            `[${dataAttr}] {`,
            `  ${cssProp}: var(${customProp}) !important;`,
            '}',
        ].join('\n');
    }).concat([
        '[data-darkreader-inline-invert] {',
        '    filter: invert(100%) hue-rotate(180deg);',
        '}',
    ]).join('\n');
}

function getInlineStyleElements(root: Node) {
    const results: HTMLElement[] = [];
    if (root instanceof Element && root.matches(INLINE_STYLE_SELECTOR)) {
        results.push(root as HTMLElement);
    }
    if (root instanceof Element || (isShadowDomSupported && root instanceof ShadowRoot) || root instanceof Document) {
        push(results, root.querySelectorAll(INLINE_STYLE_SELECTOR));
    }
    return results;
}

const treeObservers = new Map<Node, {disconnect(): void}>();
const attrObservers = new Map<Node, {flush(): void; disconnect(): void}>();

let asyncCancelled = true;

function isAsyncCancelled() {
    return asyncCancelled;
}

export function watchForInlineStyles(
    elementStyleDidChange: (element: HTMLElement) => void,
    shadowRootDiscovered: (root: ShadowRoot) => void,
): void {
    deepWatchForInlineStyles(document, elementStyleDidChange, shadowRootDiscovered);
    iterateShadowHosts(document.documentElement, (host) => {
        deepWatchForInlineStyles(host.shadowRoot!, elementStyleDidChange, shadowRootDiscovered);
    });
}

function deepWatchForInlineStyles(
    root: Document | ShadowRoot,
    elementStyleDidChange: (element: HTMLElement) => void,
    shadowRootDiscovered: (root: ShadowRoot) => void,
): void {
    if (treeObservers.has(root)) {
        treeObservers.get(root)!.disconnect();
        // The changes that the previous watcher has not handled yet would be lost
        attrObservers.get(root)!.flush();
        attrObservers.get(root)!.disconnect();
    }

    const discoveredNodes = new WeakSet<Node>();

    function discoverNodes(node: Node) {
        getInlineStyleElements(node).forEach((el: HTMLElement) => {
            if (discoveredNodes.has(el)) {
                return;
            }
            discoveredNodes.add(el);
            elementStyleDidChange(el);
        });
        iterateShadowHosts(node, (n) => {
            if (discoveredNodes.has(n) && treeObservers.has(n.shadowRoot!)) {
                return;
            }
            discoveredNodes.add(n);
            shadowRootDiscovered(n.shadowRoot!);
            deepWatchForInlineStyles(n.shadowRoot!, elementStyleDidChange, shadowRootDiscovered);
        });
    }

    const treeObserver = createOptimizedTreeObserver(root, {
        onMinorMutations: (_root, {additions}) => {
            additions.forEach((added) => discoverNodes(added));
            variablesStore.matchVariablesAndDependents();
        },
        onHugeMutations: () => {
            discoverNodes(root);
            variablesStore.matchVariablesAndDependents();
        },
    });
    treeObservers.set(root, treeObserver);

    let attemptCount = 0;
    let start: number | null = null;
    const ATTEMPTS_INTERVAL = getDuration({seconds: 10});
    const RETRY_TIMEOUT = getDuration({seconds: 2});
    const MAX_ATTEMPTS_COUNT = 50;
    // Collected from every mutation batch until handled,
    // as the throttled handler only runs once per frame
    const changedElements = new Set<HTMLElement>();
    let timeoutId: ReturnType<typeof setTimeout> | null = null;

    function handleChangedElementsNow() {
        const elements = Array.from(changedElements);
        changedElements.clear();
        elements.forEach((element) => elementStyleDidChange(element));
        variablesStore.matchVariablesAndDependents();
    }
    const handleChangedElements = throttle(handleChangedElementsNow);
    function collectChangedElements(mutations: MutationRecord[]) {
        mutations.forEach((m) => {
            if (INLINE_STYLE_ATTRS.includes(m.attributeName!)) {
                changedElements.add(m.target as HTMLElement);
            }
        });
    }
    const attrObserver = new MutationObserver((mutations) => {
        collectChangedElements(mutations);
        if (timeoutId) {
            return;
        }
        attemptCount++;
        const now = Date.now();
        if (start == null) {
            start = now;
        } else if (attemptCount >= MAX_ATTEMPTS_COUNT) {
            if (now - start < ATTEMPTS_INTERVAL) {
                timeoutId = setTimeout(() => {
                    start = null;
                    attemptCount = 0;
                    timeoutId = null;
                    handleChangedElements();
                }, RETRY_TIMEOUT);
                return;
            }
            start = now;
            attemptCount = 1;
        }
        handleChangedElements();
    });
    attrObserver.observe(root, {
        attributes: true,
        attributeFilter: INLINE_STYLE_ATTRS,
        subtree: true,
    });
    attrObservers.set(root, {
        flush() {
            collectChangedElements(attrObserver.takeRecords());
            if (changedElements.size > 0) {
                handleChangedElementsNow();
            }
        },
        disconnect() {
            attrObserver.disconnect();
            handleChangedElements.cancel();
            if (timeoutId) {
                clearTimeout(timeoutId);
                timeoutId = null;
            }
            changedElements.clear();
        },
    });
}

const INLINE_OVERRIDE_SELECTOR = allOverrides.map(({dataAttr}) => `[${dataAttr}]`).join(', ');

export function stopWatchingForInlineStylesInShadowRoot(root: ShadowRoot): void {
    treeObservers.get(root)?.disconnect();
    attrObservers.get(root)?.disconnect();
    treeObservers.delete(root);
    attrObservers.delete(root);
    // An inline style that is removed while nobody watches would leave its override
    forEach(root.querySelectorAll(INLINE_OVERRIDE_SELECTOR), (element) => {
        allOverrides.forEach(({dataAttr}) => element.removeAttribute(dataAttr));
        inlineStyleCache.delete(element as HTMLElement);
    });
}

export function stopWatchingForInlineStyles(): void {
    asyncCancelled = true;
    treeObservers.forEach((o) => o.disconnect());
    attrObservers.forEach((o) => o.disconnect());
    treeObservers.clear();
    attrObservers.clear();
    svgFillQueue.clear();
    inlineStringValueCache.clear();
    inlineStyleCache = new WeakMap();
    svgInversionCache = new WeakSet();
    svgAnalysisConditionCache = new WeakMap();
    resetInlineStyleLoopDetection();
}

let inlineStyleCache = new WeakMap<HTMLElement, string>();
let svgInversionCache = new WeakSet<SVGSVGElement>();
let svgAnalysisConditionCache = new WeakMap<SVGSVGElement, boolean>();

function shouldAnalyzeSVGAsImage(svg: SVGSVGElement) {
    if (svgAnalysisConditionCache.has(svg)) {
        return svgAnalysisConditionCache.get(svg);
    }
    const shouldAnalyze = Boolean(
        svg && (
            svg.getAttribute('class')?.includes('logo') ||
            svg.parentElement?.getAttribute('class')?.includes('logo')
        )
    );
    svgAnalysisConditionCache.set(svg, shouldAnalyze);
    return shouldAnalyze;
}

let prevTheme: Theme | null = null;
let themeKey = '';

function getThemeKey(theme: Theme): string {
    if (theme === prevTheme) {
        return themeKey;
    }
    const key = themeCacheKeys.map((prop) => `${prop}="${theme[prop]}"`).join(' ');
    if (key !== themeKey) {
        // The cached values are for the colors of the previous theme
        inlineStringValueCache.clear();
        themeKey = key;
    }
    prevTheme = theme;
    return themeKey;
}

function getInlineCSSText(el: HTMLElement): string {
    return el.style ? el.style.cssText : el.getAttribute('style') ?? '';
}

// The style is in the key as the text of its declarations, which the caller needs too,
// as getting the attribute of a style that has changed takes longer
function getInlineStyleCacheKey(el: HTMLElement, theme: Theme, cssText = getInlineCSSText(el)): string {
    let attrKey = cssText ? `style="${cssText}"` : '';
    for (let i = 0; i < INLINE_STYLE_ATTRS.length; i++) {
        const attr = INLINE_STYLE_ATTRS[i];
        const value = attr === 'style' ? null : el.getAttribute(attr);
        if (value != null) {
            attrKey += `${attrKey ? ',' : ''}${attr}="${value}"`;
        }
    }
    return `${attrKey} ${getThemeKey(theme)}`;
}

// What the text of a style has when it declares a property that gets an override, a variable or a value with
// a variable: the names of these properties or of their shorthands (`all` sets every property)
const inlineStyleColorRegexp = /color|background|border|outline|shadow|fill|stroke|--|var\(|all:/;

function shouldIgnoreInlineStyle(element: HTMLElement, selectors: string[]): boolean {
    for (let i = 0, len = selectors.length; i < len; i++) {
        const ingnoredSelector = selectors[i];
        if (element.matches(ingnoredSelector)) {
            return true;
        }
    }
    return false;
}

const SMALL_SVG_THRESHOLD = 32;
const svgNodesRoots = new WeakMap<Node, SVGSVGElement | null>();
const svgRootSizeTestResults = new WeakMap<SVGSVGElement, boolean>();

function getSVGElementRoot(svgElement: SVGElement): SVGSVGElement | null {
    if (!svgElement) {
        return null;
    }

    if (svgNodesRoots.has(svgElement)) {
        return svgNodesRoots.get(svgElement)!;
    }

    if (svgElement instanceof SVGSVGElement) {
        return svgElement;
    }

    const parent = svgElement.parentNode as SVGElement;
    const root = getSVGElementRoot(parent!);
    svgNodesRoots.set(svgElement, root);
    return root;
}

function isSVGRootSmall(root: SVGSVGElement): boolean {
    let isSmall = svgRootSizeTestResults.get(root);
    if (isSmall == null) {
        const {width, height} = root.getBoundingClientRect();
        isSmall = width * height <= SMALL_SVG_THRESHOLD ** 2;
        svgRootSizeTestResults.set(root, isSmall);
    }
    return isSmall;
}

type SVGFillProp = 'background-color' | 'color';

const svgFillQueue = new Map<SVGElement, (fillProp: SVGFillProp) => void>();

// The first measurement after a change calculates the styles and the layout of the page again,
// so all the elements are measured before any of them is changed
function handleSVGFillQueue() {
    const queue = Array.from(svgFillQueue);
    svgFillQueue.clear();
    const measured = queue.map(([element, override]) => {
        const root = getSVGElementRoot(element);
        if (!root) {
            return null;
        }
        let fillProp: SVGFillProp = 'color';
        if (!isSVGRootSmall(root)) {
            const {width, height} = element.getBoundingClientRect();
            if (width > SMALL_SVG_THRESHOLD || height > SMALL_SVG_THRESHOLD) {
                fillProp = 'background-color';
            }
        }
        return () => override(fillProp);
    });
    measured.forEach((override) => override?.());
    variablesStore.matchVariablesAndDependents();
}

function queueSVGFillOverride(element: SVGElement, override: (fillProp: SVGFillProp) => void) {
    if (svgFillQueue.size === 0) {
        // getBoundingClientRect forces a layout change. And when it happens and
        // the DOM is not in the `complete` readystate, it will cause the layout to be drawn
        // and it will cause a layout of unstyled content which results in white flashes.
        // Therefore, wait until the DOM is at the `complete` readystate.
        addReadyStateCompleteListener(() => queueMicrotask(handleSVGFillQueue));
    }
    svgFillQueue.set(element, override);
}

const inlineStringValueCache = new Map<string, Map<string, string>>();

const MAX_LOOP_TEARDOWNS = 10;
const inlineStyleParents = new Map<HTMLElement, Node>();
let parentTeardownCounts = new WeakMap<Node, number>();

function trackInlineStyleTeardown(element: HTMLElement): void {
    const parent = element.parentNode;
    if (!parent) {
        return;
    }
    if (inlineStyleParents.size === 0) {
        queueMicrotask(checkForTeardown);
    }
    inlineStyleParents.set(element, parent);
}

function checkForTeardown() {
    inlineStyleParents.forEach((parent, element) => {
        if (element.isConnected || !parent.isConnected) {
            return;
        }
        const count = (parentTeardownCounts.get(parent) ?? 0) + 1;
        parentTeardownCounts.set(parent, count);
        if (count === MAX_LOOP_TEARDOWNS) {
            logWarn('Inline style change causes DOM teardown. Suspending changes for the container', parent);
        }
    });
    inlineStyleParents.clear();
}

function parentHadTeardown(element: HTMLElement): boolean {
    const parent = element.parentNode;
    if (!parent) {
        return true;
    }
    return (parentTeardownCounts.get(parent) ?? 0) >= MAX_LOOP_TEARDOWNS;
}

function resetInlineStyleLoopDetection() {
    inlineStyleParents.clear();
    parentTeardownCounts = new WeakMap();
}

export function overrideInlineStyle(element: HTMLElement, theme: Theme, ignoreInlineSelectors: string[], ignoreImageSelectors: string[], svgFillProp?: SVGFillProp): void {
    if (parentHadTeardown(element)) {
        return;
    }

    // ProseMirror editor rebuilds entire HTML after style changes
    if (element.parentElement?.getAttribute('data-node-view-content')) {
        return;
    }

    let cssText = getInlineCSSText(element);
    const cacheKey = getInlineStyleCacheKey(element, theme, cssText);
    if (!svgFillProp && cacheKey === inlineStyleCache.get(element)) {
        return;
    }
    svgFillQueue.delete(element as Element as SVGElement);

    const unsetProps = new Set(Object.keys(overrides));
    let isStyleChanged = false;
    let hasVariables = false;

    function overrideValue(sourceAttr: string, sourceCSSProp: string, targetCSSProp: string, modifierCSSProp: string, srcVal: string, cssVal: string) {
        if (sourceAttr !== 'style' && cssVal.includes('var(')) {
            variablesStore.addVarDependantForMatching(modifierCSSProp, cssVal);
        }

        const cachedStringValue = inlineStringValueCache.get(modifierCSSProp)?.get(cssVal);
        if (cachedStringValue) {
            setStaticValue(cachedStringValue);
            return;
        }

        asyncCancelled = false;
        const mod = getModifiableCSSDeclaration(
            modifierCSSProp,
            cssVal,
            {style: element.style} as CSSStyleRule,
            variablesStore,
            ignoreImageSelectors,
            isAsyncCancelled,
        );
        if (!mod) {
            return;
        }

        function setStaticValue(value: string) {
            isStyleChanged = true;
            if (__PLUS__) {
                setInlineStyleValue(element, sourceAttr, sourceCSSProp, targetCSSProp, srcVal, value);
                return;
            }

            const {customProp, dataAttr} = overrides[targetCSSProp] ?? shorthandOverrides[targetCSSProp];
            element.style.setProperty(customProp, value);
            if (!element.hasAttribute(dataAttr)) {
                element.setAttribute(dataAttr, '');
            }
            trackInlineStyleTeardown(element);
            unsetProps.delete(targetCSSProp);
        }

        function setVarDeclaration(mod: ReturnType<CSSVariableModifier>) {
            let prevDeclarations: ModifiedVarDeclaration[] = [];

            function setProps(declarations: ModifiedVarDeclaration[]) {
                isStyleChanged = true;
                prevDeclarations.forEach(({property}) => {
                    element.style.removeProperty(property);
                });
                declarations.forEach(({property, value}) => {
                    if (!(value instanceof Promise)) {
                        if (__PLUS__) {
                            setInlineStyleValue(element, sourceAttr, sourceCSSProp, property, srcVal, value);
                            return;
                        }
                        element.style.setProperty(property, value);
                    } else {
                        // With another theme, the value could be known at once
                        element.style.removeProperty(property);
                    }
                });
                prevDeclarations = declarations;
            }

            setProps(mod.declarations);
            mod.onTypeChange.addListener(setProps);
        }

        function setAsyncValue(promise: Promise<string | null>, sourceValue: string) {
            promise.then((value) => {
                if (value && targetCSSProp === 'background' && value.startsWith('var(--darkreader-bg--')) {
                    setStaticValue(value);
                }
                if (value && targetCSSProp === 'box-shadow' && element.style.getPropertyValue(targetCSSProp) === sourceValue) {
                    setStaticValue(value);
                }
                if (value && targetCSSProp === 'background-image') {
                    if ((element === document.documentElement || element === document.body) && value === sourceValue) {
                        // Remove big bright backgrounds from root or body
                        value = 'none';
                    }
                    setStaticValue(value);
                }
                inlineStyleCache.set(element, getInlineStyleCacheKey(element, theme));
            });
        }

        const value = typeof mod.value === 'function' ? mod.value(theme) : mod.value;
        if (typeof value === 'string') {
            setStaticValue(value);
            if (!inlineStringValueCache.has(modifierCSSProp)) {
                inlineStringValueCache.set(modifierCSSProp, new Map());
            }
            inlineStringValueCache.get(modifierCSSProp)!.set(cssVal, value);
        } else if (value instanceof Promise) {
            setAsyncValue(value, cssVal);
        } else if (typeof value === 'object') {
            setVarDeclaration(value);
        }
    }

    if (ignoreInlineSelectors.length > 0) {
        if (shouldIgnoreInlineStyle(element, ignoreInlineSelectors)) {
            unsetProps.forEach((cssProp) => {
                element.removeAttribute(overrides[cssProp].dataAttr);
            });
            return;
        }
    }

    const isSVGElement = element instanceof SVGElement;
    const svg = isSVGElement ? element.ownerSVGElement ?? (element instanceof SVGSVGElement ? element : null) : null;
    const canInvertSVG = theme.mode === 1 && theme.correctIconsAndBackdrops;
    if (svg && !canInvertSVG) {
        svgInversionCache.delete(svg);
        svg.removeAttribute('data-darkreader-inline-invert');
    }
    if (isSVGElement && canInvertSVG && svg) {
        if (svgInversionCache.has(svg) || shouldAnalyzeSVGAsImage(svg)) {
            // The colors that were set with another theme, as the whole logo is inverted instead
            unsetProps.forEach((cssProp) => element.removeAttribute(overrides[cssProp].dataAttr));
            inlineStyleCache.delete(element);
        }
        if (svgInversionCache.has(svg)) {
            return;
        }
        if (shouldAnalyzeSVGAsImage(svg)) {
            svgInversionCache.add(svg);
            const analyzeSVGAsImage = () => {
                let svgString = svg.outerHTML;
                svgString = svgString.replaceAll('<style class="darkreader darkreader--sync" media="screen"></style>', '');
                // The image is read as UTF-8, while btoa() takes every character for a byte
                let svgBytes = '';
                new TextEncoder().encode(svgString).forEach((byte) => svgBytes += String.fromCharCode(byte));
                const dataURL = `data:image/svg+xml;base64,${btoa(svgBytes)}`;
                getImageDetails(dataURL).then((details) => {
                    if (!svgInversionCache.has(svg)) {
                        return;
                    }
                    if (
                        (details.isDark && details.isTransparent) ||
                        (details.isLarge && details.isLight && !details.isTransparent)
                    ) {
                        svg.setAttribute('data-darkreader-inline-invert', '');
                    } else {
                        svg.removeAttribute('data-darkreader-inline-invert');
                    }
                });
            };
            analyzeSVGAsImage();
            if (!isDOMReady()) {
                addDOMReadyListener(analyzeSVGAsImage);
            }
            return;
        }
    }

    if (element.hasAttribute('bgcolor')) {
        const attrValue = element.getAttribute('bgcolor')!;
        let value = attrValue;
        if (value.match(/^[0-9a-f]{3}$/i) || value.match(/^[0-9a-f]{6}$/i)) {
            value = `#${value}`;
        }
        overrideValue('bgcolor', '', 'background-color', 'background-color', attrValue, value);
    }

    if (
        (element === document.documentElement || element === document.body) &&
        element.hasAttribute('background') &&
        element.getAttribute('background') !== ''
    ) {
        const url = getAbsoluteURL(location.href, element.getAttribute('background') ?? '');
        const value = `url("${url.replace(/["\\]/g, '\\$&')}")`;
        overrideValue('background', '', 'background-image', 'background-image', url, value);
    }

    // We can catch some link elements here, that are from `<link rel="mask-icon" color="#000000">`.
    // It's valid HTML code according to the specs, https://html.spec.whatwg.org/#attr-link-color
    // We don't want to touch such links, as it cause weird browser behavior (silent DOMException).
    if (element.hasAttribute('color') && (element as HTMLLinkElement).rel !== 'mask-icon') {
        const attrValue = element.getAttribute('color')!;
        let value = attrValue;
        if (value.match(/^[0-9a-f]{3}$/i) || value.match(/^[0-9a-f]{6}$/i)) {
            value = `#${value}`;
        } else if (value.match(/^#?[0-9a-f]{4}$/i)) {
            const hex = value.startsWith('#') ? value.substring(1) : value;
            value = `#${hex}00`;
        }
        overrideValue('color', '', 'color', 'color', attrValue, value);
    }

    if (isSVGElement) {
        if (element.hasAttribute('fill')) {
            const value = element.getAttribute('fill')!;
            if (value !== 'none' && value !== 'currentColor') {
                const fillProp = element instanceof SVGTextElement ? 'color' : svgFillProp;
                if (fillProp) {
                    overrideValue('fill', '', 'fill', fillProp, value, value);
                } else {
                    // The whole element is handled again, as its inline style has priority over the attribute
                    unsetProps.delete('fill');
                    queueSVGFillOverride(element, (fillProp) => {
                        overrideInlineStyle(element, theme, ignoreInlineSelectors, ignoreImageSelectors, fillProp);
                    });
                }
            }
        }
        if (element.hasAttribute('stop-color')) {
            const value = element.getAttribute('stop-color')!;
            overrideValue('stop-color', '', 'stop-color', 'background-color', value, value);
        }
    }

    if (element.hasAttribute('stroke')) {
        const value = element.getAttribute('stroke')!;
        const cssProp = element instanceof SVGLineElement || element instanceof SVGTextElement ? 'border-color' : 'color';
        overrideValue('stroke', '', 'stroke', cssProp, value, value);
    }

    // Most changes of inline styles are not about colors (e.g. an animated position),
    // so the declarations are only gone through when one of them may need an override
    if (isStyleChanged) {
        cssText = getInlineCSSText(element);
    }
    element.style && inlineStyleColorRegexp.test(cssText) && iterateCSSDeclarations(element.style, (property, value) => {
        // The custom properties of overrides are not the page's variables
        const isPageVariable = property.startsWith('--') && !property.startsWith('--darkreader-');
        if (isPageVariable || (!property.startsWith('--') && value.includes('var('))) {
            hasVariables = true;
        }
        // Temporarily ignore background images due to the possible performance
        // issues and complexity of handling async requests.
        if (property === 'background-image' && value.includes('url')) {
            if (element === document.documentElement || element === document.body) {
                overrideValue('style', property, property, property, value, value);
            }
            return;
        }
        if (overrides.hasOwnProperty(property) || isPageVariable) {
            overrideValue('style', property, property, property, value, value);
        } else if (shorthandOverrides[property] && value.includes('var(')) {
            overrideValue('style', property, property, property, value, value);
        } else {
            const overriddenProp = normalizedPropList[property];
            if (overriddenProp &&
                (!element.style.getPropertyValue(overriddenProp) && !element.hasAttribute(overriddenProp))) {
                if (overriddenProp === 'background-color' && element.hasAttribute('bgcolor')) {
                    return;
                }
                element.style.setProperty(property, '');
                isStyleChanged = true;
            }
        }
    }, cssText);

    if (element.style && element instanceof SVGTextElement && element.style.fill) {
        const value = element.style.getPropertyValue('fill');
        overrideValue('style', 'fill', 'fill', 'color', value, value);
    }

    if (hasVariables) {
        variablesStore.addInlineStyleForMatching(element.style);
    }

    forEach(unsetProps, (cssProp) => {
        element.removeAttribute(overrides[cssProp].dataAttr);
    });
    inlineStyleCache.set(element, isStyleChanged ? getInlineStyleCacheKey(element, theme) : cacheKey);
}
