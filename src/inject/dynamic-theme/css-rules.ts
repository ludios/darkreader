import {forEach} from '../../utils/array';
import {isContainerRuleSupported, isFirefox, isLayerRuleSupported, isPropertyRuleSupported, isSafari} from '../../utils/platform';
import {escapeRegExpSpecialChars} from '../../utils/text';
import {parseURL, getAbsoluteURL} from '../../utils/url';
import {logInfo, logWarn} from '../utils/log';

export function iterateCSSRules(
    rules: CSSRuleList | CSSRule[] | Set<CSSRule>,
    iterate: (rule: CSSStyleRule | CSSPropertyRule) => void,
    onImportError?: () => void,
    importedSheets = new Set<CSSStyleSheet>()
): void {
    forEach(rules, (rule) => {
        if (isStyleRule(rule)) {
            iterate(rule);
            if (rule.cssRules?.length > 0) {
                iterateCSSRules(rule.cssRules, iterate, onImportError, importedSheets);
            }
        } else if (isImportRule(rule)) {
            try {
                const importedSheet = rule.styleSheet!;
                if (!importedSheets.has(importedSheet)) {
                    importedSheets.add(importedSheet);
                    iterateCSSRules(importedSheet.cssRules, iterate, onImportError, importedSheets);
                }
            } catch (err) {
                logInfo(`Found a non-loaded link.`);
                onImportError?.();
            }
        } else if (isMediaRule(rule)) {
            const media = Array.from(rule.media);
            const isScreenOrAllOrQuery = media.some((m) => m.startsWith('screen') || m.startsWith('all') || m.startsWith('('));
            const isNotScreen = !isScreenOrAllOrQuery && media.some((m) => ignoredMedia.some((i) => m.startsWith(i)));

            if (isScreenOrAllOrQuery || !isNotScreen) {
                iterateCSSRules(rule.cssRules, iterate, onImportError, importedSheets);
            }
        } else if (isSupportsRule(rule)) {
            if (CSS.supports(rule.conditionText)) {
                iterateCSSRules(rule.cssRules, iterate, onImportError, importedSheets);
            }
        } else if (isLayerRule(rule)) {
            iterateCSSRules(rule.cssRules, iterate, onImportError, importedSheets);
        } else if (isContainerRule(rule)) {
            iterateCSSRules(rule.cssRules, iterate, onImportError, importedSheets);
        } else if (isPropertyRule(rule)) {
            iterate(rule);
        } else {
            logWarn(`CSSRule type not supported`, rule);
        }
    });
}

// Most rules have no colors, images or variables, and their text tells that much faster than their
// declarations. The names include the shorthands of such properties, e.g. of `list-style-image`.
const colorRuleRegex = /--|: ;|all:|background|border|caret|color|decoration|emphasis|fill|image|list-style|outline|rule|shadow|stroke/;

interface Declaration {
    property: string;
    value: string;
}

export interface ColorRule {
    rule: CSSStyleRule;
    cssText: string;
    declarationsText: string;
    declarations: Declaration[] | null;
}

interface ColorRules {
    rules: ColorRule[];
    propertyRules: CSSPropertyRule[];
    hasImportErrors: boolean;
}

let colorRulesCache: Map<CSSRuleList | CSSRule[], ColorRules> | null = null;

// Dark Reader doesn't change page style rules, so while processing them synchronously
// they can be read once for both collecting variables and modifying the sheet
export function cacheColorRulesDuring(callback: () => void): void {
    if (colorRulesCache) {
        callback();
        return;
    }
    colorRulesCache = new Map();
    try {
        callback();
    } finally {
        colorRulesCache = null;
    }
}

function collectColorRules(rules: CSSRuleList | CSSRule[]): ColorRules {
    const result: ColorRules = {rules: [], propertyRules: [], hasImportErrors: false};
    iterateCSSRules(rules, (rule) => {
        if (!isStyleRule(rule)) {
            result.propertyRules.push(rule);
            return;
        }
        // The text of a rule includes its nested rules
        const cssText = rule.cssRules?.length > 0 ? `${rule.selectorText} { ${rule.style.cssText} }` : rule.cssText;
        // Selectors often have such names too, e.g. `.button--primary`
        const declarationsText = cssText.slice(cssText.indexOf('{'));
        if (colorRuleRegex.test(declarationsText)) {
            result.rules.push({rule, cssText, declarationsText, declarations: null});
        }
    }, () => {
        result.hasImportErrors = true;
    });
    return result;
}

/**
 * Iterates the style rules that can have colors, images or variables, and then the `@property` rules
 */
export function iterateColorRules(
    rules: CSSRuleList | CSSRule[],
    iterate: (colorRule: ColorRule) => void,
    onImportError?: (() => void) | null,
    iteratePropertyRule?: (rule: CSSPropertyRule) => void,
): void {
    let colorRules = colorRulesCache?.get(rules);
    if (!colorRules) {
        colorRules = collectColorRules(rules);
        colorRulesCache?.set(rules, colorRules);
    }
    colorRules.rules.forEach(iterate);
    if (iteratePropertyRule) {
        colorRules.propertyRules.forEach(iteratePropertyRule);
    }
    if (colorRules.hasImportErrors) {
        onImportError?.();
    }
}

export function iterateColorRuleDeclarations(colorRule: ColorRule, iterate: (property: string, value: string) => void): void {
    if (!colorRule.declarations) {
        const declarations: Declaration[] = [];
        iterateCSSDeclarations(colorRule.rule.style, (property, value) => declarations.push({property, value}), colorRule.declarationsText);
        colorRule.declarations = declarations;
    }
    colorRule.declarations.forEach(({property, value}) => iterate(property, value));
}

export const ignoredMedia = [
    'aural',
    'braille',
    'embossed',
    'handheld',
    'print',
    'projection',
    'speech',
    'tty',
    'tv',
];

// These properties are not iterable
// when they depend on variables
const shorthandVarDependantProperties = [
    'background',
    'border',
    'border-color',
    'border-bottom',
    'border-left',
    'border-right',
    'border-top',
    'outline',
    'outline-color',
];

const shorthandVarDepPropRegexps = isSafari ? shorthandVarDependantProperties.map((prop) => {
    const regexp = new RegExp(`${prop}:\\s*(.*?)\\s*;`);
    return [prop, regexp] as [string, RegExp];
}) : null;

// The properties that Dark Reader modifies
const modifiedPropRegex = /^--|color|shadow|^(fill|stroke|list-style-image|background-(clip|image|position|repeat|size))$/;
// The properties that it can also modify when they depend on variables
const varDependantPropRegex = /^--|background|border|color|fill|image|outline|shadow|stroke/;

/**
 * Iterates the declarations that can have colors, images or variables
 */
export function iterateCSSDeclarations(style: CSSStyleDeclaration, iterate: (property: string, value: string) => void, cssText = style.cssText): void {
    const hasVar = cssText.includes('var(');
    if (hasVar) {
        if (isSafari) {
            // Safari doesn't show shorthand properties' values
            const declarationsText = style.cssText;
            shorthandVarDepPropRegexps!.forEach(([prop, regexp]) => {
                const match = declarationsText.match(regexp);
                if (match && match[1]) {
                    const val = match[1].trim();
                    iterate(prop, val);
                }
            });
        } else {
            shorthandVarDependantProperties.forEach((prop) => {
                // The value of a shorthand only has a variable when the text has the shorthand
                if (!cssText.includes(`${prop}:`)) {
                    return;
                }
                const val = style.getPropertyValue(prop);
                if (val && val.includes('var(')) {
                    iterate(prop, val);
                }
            });
        }
    }

    if (
        (
            cssText.includes('background-color: ;') ||
            cssText.includes('background-image: ;')
        ) && !style.getPropertyValue('background')
    ) {
        handleEmptyShorthand('background', style, iterate);
    }
    if (cssText.includes('border-') && cssText.includes('-color: ;') && !style.getPropertyValue('border')) {
        handleEmptyShorthand('border', style, iterate);
    }

    const propRegex = hasVar ? varDependantPropRegex : modifiedPropRegex;
    forEach(style, (property) => {
        if (!propRegex.test(property)) {
            return;
        }
        const value = style.getPropertyValue(property).trim();
        if (value) {
            iterate(property, value);
        } else if (property.startsWith('--')) {
            // Unlike an undefined variable, an empty one is valid
            iterate(property, ' ');
        }
    });
}

// `rule.cssText` fails when the rule has both
// `background: var()` and `background-*`.
// This fix retrieves the source value from CSS text,
// but will only work for <style> elements and
// there is a chance of multiple matches.
// https://issues.chromium.org/issues/40252592
function handleEmptyShorthand(shorthand: string, style: CSSStyleDeclaration, iterate: (property: string, value: string) => void) {
    const parentRule = style.parentRule;
    if (isStyleRule(parentRule)) {
        const sourceCSSText = parentRule.parentStyleSheet?.ownerNode?.textContent;
        if (sourceCSSText) {
            let escapedSelector = escapeRegExpSpecialChars(parentRule.selectorText);
            escapedSelector = escapedSelector.replaceAll(/\s+/g, '\\s*'); // Space count can differ
            escapedSelector = escapedSelector.replaceAll(/::/g, '::?'); // ::before can be :before
            const regexp = new RegExp(`${escapedSelector}\\s*{[^}]*${shorthand}:\\s*([^;}]+)`);
            const match = sourceCSSText.match(regexp);
            if (match) {
                iterate(shorthand, match[1]);
            }
        } else if (shorthand === 'background') {
            iterate('background-color', '#ffffff');
            iterate('background-image', 'none');
        }
    }
}

// Line breaks end a string, unless they are escaped. Repeating `(?:\\[\s\S]|[^"\\])` instead
// would exceed the stack size on long data URLs.
const cssStringPattern = String.raw`(?:'[^'\\\r\n]*(?:\\\r?[\s\S][^'\\\r\n]*)*'|"[^"\\\r\n]*(?:\\\r?[\s\S][^"\\\r\n]*)*")`;
const cssURLPattern = String.raw`url\(\s*${cssStringPattern}\s*\)|url\([^)\\]*(?:\\[\s\S][^)\\]*)*\)`;
export const cssURLRegex = new RegExp(cssURLPattern, 'gi');
export const cssImportRegex = new RegExp(String.raw`@import\s*(${cssURLPattern}|${cssStringPattern})([^;{}]*);?`, 'gi');

// First try to extract the CSS URL value. Then do some post fixes, like unescaping
// backslashes in the URL. (Chromium don't handle this natively). Remove all newlines
// beforehand, otherwise `.` will fail matching the content within the url, as it
// doesn't match any linebreaks.
export function getCSSURLValue(cssURL: string): string {
    return cssURL.trim().replace(/[\n\r\\]+/g, '').replace(/^url\((.*)\)$/i, '$1').trim().replace(/^"(.*)"$/, '$1').replace(/^'(.*)'$/, '$1').replace(/(?:\\(.))/g, '$1');
}

export function getCSSBaseBath(url: string): string {
    const cssURL = parseURL(url);
    return `${cssURL.origin}${cssURL.pathname.replace(/\?.*$/, '').replace(/(\/)([^\/]+)$/i, '$1')}`;
}

export function replaceCSSRelativeURLsWithAbsolute($css: string, cssBasePath: string): string {
    return $css.replace(cssURLRegex, (match) => {
        try {
            const url = getCSSURLValue(match);
            // An empty URL isn't the URL of the base path, and `#id` is an element of the document
            if (!url || url.startsWith('#')) {
                return match;
            }
            const absoluteURL = getAbsoluteURL(cssBasePath, url);
            const escapedURL = absoluteURL.replaceAll('\'', '\\\'');
            return `url('${escapedURL}')`;
        } catch (err) {
            logWarn('Not able to replace relative URL with Absolute URL, skipping');
            return match;
        }
    });
}

const fontFaceRegex = /@font-face\s*{[^}]*}/g;

export function replaceCSSFontFace($css: string): string {
    return $css.replace(fontFaceRegex, '');
}

// Unlike other properties, the type is cheap to read, and unlike `instanceof`,
// it also works on Firefox for rules from the page's world. Newer rules don't have one.
export function isStyleRule(rule: CSSRule | null): rule is CSSStyleRule {
    return rule?.type === 1;
}

export function isImportRule(rule: CSSRule | null): rule is CSSImportRule {
    return rule?.type === 3;
}

export function isMediaRule(rule: CSSRule | null): rule is CSSMediaRule {
    return rule?.type === 4;
}

export function isSupportsRule(rule: CSSRule | null): rule is CSSSupportsRule {
    return rule?.type === 12;
}

const layerRules = new WeakSet<CSSRule>();
const containerRules = new WeakSet<CSSRule>();

// On Firefox, the rules of adopted style sheets come from the page's world,
// so they are not instances of the classes of the content script's world
const isPageWorldRule: (rule: CSSRule, className: string) => boolean = isFirefox ?
    (rule, className) => !(rule instanceof CSSRule) && Object.prototype.toString.call(rule) === `[object ${className}]` :
    () => false;

export function isLayerRule(rule: CSSRule | null): rule is CSSLayerBlockRule {
    if (!rule || rule.type !== 0) {
        return false;
    }
    if (layerRules.has(rule)) {
        return true;
    }
    if (isLayerRuleSupported && (rule instanceof CSSLayerBlockRule || isPageWorldRule(rule, 'CSSLayerBlockRule'))) {
        layerRules.add(rule);
        return true;
    }
    return false;
}

export function isContainerRule(rule: CSSRule | null): rule is CSSContainerRule {
    if (!rule || rule.type !== 0) {
        return false;
    }
    if (containerRules.has(rule)) {
        return true;
    }
    if (isContainerRuleSupported && (rule instanceof CSSContainerRule || isPageWorldRule(rule, 'CSSContainerRule'))) {
        containerRules.add(rule);
        return true;
    }
    return false;
}

function isPropertyRule(rule: CSSRule): rule is CSSPropertyRule {
    return isPropertyRuleSupported && rule.type === 0 && (rule instanceof CSSPropertyRule || isPageWorldRule(rule, 'CSSPropertyRule'));
}

export function getRuleMediaText(rule: CSSRule): string {
    const media: string[] = [];
    let parent = rule.parentRule;
    while (parent) {
        if (isMediaRule(parent)) {
            media.unshift(parent.media.mediaText);
        }
        parent = parent.parentRule;
    }
    return media.join(' and ');
}
