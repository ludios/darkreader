import type {Theme} from '../../definitions';
import {isChromium} from '../../utils/platform';
import {createAsyncTasksQueue} from '../../utils/throttle';

import {iterateColorRules, iterateColorRuleDeclarations, isMediaRule, isLayerRule, isContainerRule, isStyleRule} from './css-rules';
import {themeCacheKeys} from './modify-colors';
import type {ModifiableCSSDeclaration, ModifiableCSSRule} from './modify-css';
import {cancelAsyncModification, getModifiableCSSDeclaration} from './modify-css';
import {hasInsertedVarValues, variablesStore} from './variables';
import type {CSSVariableModifier} from './variables';

function getThemeKey(theme: Theme) {
    let resultKey = '';
    themeCacheKeys.forEach((key) => {
        resultKey += `${key}:${theme[key]};`;
    });
    return resultKey;
}

const asyncQueue = createAsyncTasksQueue();

function areArraysEqual(a: string[], b: string[]) {
    return a.length === b.length && a.every((x, i) => x === b[i]);
}

interface ModifySheetOptions {
    sourceCSSRules: CSSRuleList | CSSRule[];
    theme: Theme;
    ignoreImageAnalysis: string[];
    force: boolean;
    prepareSheet: () => CSSBuilder;
    isAsyncCancelled: () => boolean;
}

export interface StyleSheetModifier {
    modifySheet: (options: ModifySheetOptions) => void;
    shouldRebuildStyle: () => boolean;
    destroy: () => void;
}

export interface CSSBuilder {
    deleteRule(index: number): void;
    insertRule(rule: string, index?: number): number;
    cssRules: {
        readonly length: number;
        [index: number]: CSSBuilder | object;
    };
}

export function createStyleSheetModifier(): StyleSheetModifier {
    let renderId = 0;

    let cssTextCounter = 0;
    let cssTextIds = new Map<string, string>();
    // Texts of removed or changed rules are dropped by moving the texts
    // that are still in use to a new map during the next sheet iteration
    let prevCSSTextIds: Map<string, string> | null = null;
    let cssTextLookupsCount = 0;

    function getCSSTextKey(cssText: string) {
        cssTextLookupsCount++;
        const existing = cssTextIds.get(cssText);
        if (existing !== undefined) {
            return existing;
        }
        const prev = prevCSSTextIds?.get(cssText);
        if (prev !== undefined) {
            cssTextIds.set(cssText, prev);
            return prev;
        }
        let n = ++cssTextCounter;
        let key = '';
        do {
            key = String.fromCharCode(n & 0xFFFF) + key;
            n >>>= 16;
        } while (n > 0);
        cssTextIds.set(cssText, key);
        return key;
    }

    const parentRuleKeys = new Map<CSSRule, string>();

    // Rules of the same text can have different ancestors (e.g. nested rules),
    // so the key of a rule is the key of its text along with the key of its parent.
    // The parent's key comes first, after its length (one digit, as a key has 1 or 2 characters),
    // which the text of a rule without a parent can't start with.
    function getRuleKey(text: string, parentRule: CSSRule | null): string {
        if (!parentRule) {
            return getCSSTextKey(text);
        }
        const parentKey = getParentRuleKey(parentRule);
        return getCSSTextKey(`${parentKey.length}${parentKey}${text}`);
    }

    function getParentRuleKey(rule: CSSRule): string {
        let key = parentRuleKeys.get(rule);
        if (key == null) {
            // Other groups, such as @supports, are not repeated in the override
            let text = '';
            if (isStyleRule(rule)) {
                text = rule.selectorText;
            } else if (isMediaRule(rule)) {
                text = `@media ${rule.media.mediaText}`;
            } else if (isLayerRule(rule)) {
                text = `@layer ${rule.name}`;
            } else if (isContainerRule(rule)) {
                text = `@container ${rule.conditionText}`;
            }
            key = getRuleKey(text, rule.parentRule);
            parentRuleKeys.set(rule, key);
        }
        return key;
    }

    // Rules without modifications are cached too
    const rulesModCache = new Map<string, ModifiableCSSDeclaration[]>();
    let prevRuleKeys: string[] = [];
    const renderCleaners = new Set<() => void>();
    let prevFilterKey: string | null = null;
    let prevImageAnalysisKey: string | null = null;
    let hasNonLoadedLink = false;
    let wasRebuilt = false;
    function shouldRebuildStyle() {
        return hasNonLoadedLink && !wasRebuilt;
    }

    function modifySheet(options: ModifySheetOptions) {
        const rules = options.sourceCSSRules;
        const {theme, ignoreImageAnalysis, force, prepareSheet, isAsyncCancelled} = options;

        // The modifications of images depend on the selectors to ignore
        const imageAnalysisKey = JSON.stringify(ignoreImageAnalysis);
        if (imageAnalysisKey !== prevImageAnalysisKey) {
            rulesModCache.clear();
            prevImageAnalysisKey = imageAnalysisKey;
        }

        let rulesChanged = false;
        const notFoundCacheKeys = new Set(rulesModCache.keys());
        const themeKey = getThemeKey(theme);
        const themeChanged = (themeKey !== prevFilterKey);

        if (hasNonLoadedLink) {
            wasRebuilt = true;
        }

        const modRules: ModifiableCSSRule[] = [];
        const ruleKeys: string[] = [];
        cssTextLookupsCount = 0;
        // A pass that threw has left its keys
        parentRuleKeys.clear();
        iterateColorRules(rules, (colorRule) => {
            const {rule, cssText} = colorRule;
            const parentRule = rule.parentRule;
            const key = getRuleKey(cssText, parentRule);
            ruleKeys.push(key);
            notFoundCacheKeys.delete(key);

            let modDecs = rulesModCache.get(key);
            if (!modDecs) {
                rulesChanged = true;
                modDecs = [];
                // A very specific case to skip. This causes a lot of calls to `getModifiableCSSDeclaration`
                // and currently contributes nothing in real-world case.
                // TODO: Allow `setRule` to throw a exception when we're modifying SVGs namespace styles.
                if (!cssText.includes('all:') || rule.style.all !== 'revert') {
                    const hasImportant = cssText.includes('!important');
                    iterateColorRuleDeclarations(colorRule, (property, value) => {
                        const mod = getModifiableCSSDeclaration(property, value, rule, variablesStore, ignoreImageAnalysis, isAsyncCancelled, hasImportant);
                        if (mod) {
                            modDecs!.push(mod);
                        }
                    });
                }
                rulesModCache.set(key, modDecs);
            }
            // The parent comes from the current rule, as the rule that the declarations
            // were cached for may be gone or may be another rule of the same text
            if (modDecs.length > 0) {
                modRules.push({selector: rule.selectorText, declarations: modDecs, parentRule: parentRule!});
            }
        }, () => {
            hasNonLoadedLink = true;
        });

        parentRuleKeys.clear();
        notFoundCacheKeys.forEach((key) => rulesModCache.delete(key));
        // Deleted, moved or repeated rules change the cascade too
        if (!areArraysEqual(ruleKeys, prevRuleKeys)) {
            rulesChanged = true;
        }
        prevRuleKeys = ruleKeys;
        prevCSSTextIds = null;
        if (cssTextIds.size > 2 * cssTextLookupsCount + 64) {
            prevCSSTextIds = cssTextIds;
            cssTextIds = new Map();
        }
        prevFilterKey = themeKey;

        if (!force && !rulesChanged && !themeChanged) {
            return;
        }

        renderId++;
        const currentRenderId = renderId;

        interface ReadyGroup {
            isGroup: true;
            rule: CSSRule | null;
            rules: Array<ReadyGroup | ReadyStyleRule>;
        }

        interface ReadyStyleRule {
            isGroup: false;
            selector: string;
            declarations: ReadyDeclaration[];
            // Reading the inserted rule is slow, so only the rules that can change later keep it
            canBeRebuilt?: boolean;
            target?: CSSBuilder;
            index?: number;
            cssRule?: CSSBuilder | object;
        }

        interface ReadyDeclaration {
            property: string;
            value: string | Array<{property: string; value: string}> | null;
            important: boolean;
            sourceValue: string;
        }

        function setRule(target: CSSBuilder, index: number, rule: ReadyStyleRule) {
            const {selector, declarations} = rule;

            let selectorText = selector;
            // Empty :is() and :where() selectors or
            // selectors like :is(:where(:-unknown))
            // break Chrome 119 when calling deleteRule()
            const emptyIsWhereSelector = isChromium && selector.startsWith(':is(') && (
                selector.includes(':is()') ||
                selector.includes(':where()') ||
                (selector.includes(':where(') && selector.includes(':-moz'))
            );
            const viewTransitionSelector = selector.includes('::view-transition-');
            if (emptyIsWhereSelector || viewTransitionSelector) {
                selectorText = '.darkreader-unsupported-selector';
            }
            // ::picker(select) becomes ::picker,
            // but cannot be parsed later (Chrome bug)
            if (isChromium && selectorText.endsWith('::picker')) {
                selectorText = selectorText.replaceAll('::picker', '::picker(select)');
            }

            let ruleText = `${selectorText} {`;
            for (const dec of declarations) {
                const {property, value, important} = dec;
                if (value) {
                    ruleText += ` ${property}: ${value}${important ? ' !important' : ''};`;
                }
            }
            ruleText += ' }';

            target.insertRule(ruleText, index);
            if (rule.canBeRebuilt) {
                rule.target = target;
                rule.index = index;
                rule.cssRule = target.cssRules[index];
            }
        }

        function rebuildRule(rule: ReadyStyleRule) {
            const {target, cssRule} = rule;
            if (!target) {
                return;
            }
            // The page may have changed the sheet
            const index = target.cssRules[rule.index!] === cssRule ? rule.index! : Array.prototype.indexOf.call(target.cssRules, cssRule);
            if (index < 0) {
                return;
            }
            target.deleteRule(index);
            setRule(target, index, rule);
        }

        // Async values that arrive together rebuild each of their rules once
        const rulesToRebuild = new Set<ReadyStyleRule>();
        let varDeclarationCounter = 0;

        function queueRuleRebuild(rule: ReadyStyleRule) {
            if (rulesToRebuild.has(rule)) {
                return;
            }
            rulesToRebuild.add(rule);
            asyncQueue.add(() => {
                rulesToRebuild.delete(rule);
                if (!isAsyncCancelled() && currentRenderId === renderId) {
                    rebuildRule(rule);
                }
            });
        }

        // One rule can define many variables whose types change together
        const rulesWithChangedTypes = new Set<ReadyStyleRule>();

        function queueTypeChangeRebuild(rule: ReadyStyleRule) {
            if (rulesWithChangedTypes.size === 0) {
                queueMicrotask(() => {
                    const rules = Array.from(rulesWithChangedTypes);
                    rulesWithChangedTypes.clear();
                    if (!isAsyncCancelled() && currentRenderId === renderId) {
                        rules.forEach(rebuildRule);
                    }
                });
            }
            rulesWithChangedTypes.add(rule);
        }

        const rootReadyGroup: ReadyGroup = {rule: null, rules: [], isGroup: true};
        const groupRefs = new WeakMap<CSSRule, ReadyGroup>();

        function getGroup(rule: CSSRule): ReadyGroup {
            if (rule == null) {
                return rootReadyGroup;
            }

            if (groupRefs.has(rule)) {
                return groupRefs.get(rule)!;
            }

            const group: ReadyGroup = {rule, rules: [], isGroup: true};
            groupRefs.set(rule, group);

            const parentGroup = getGroup(rule.parentRule!);
            parentGroup.rules.push(group);

            return group;
        }

        renderCleaners.forEach((clear) => clear());
        renderCleaners.clear();

        modRules.forEach(({selector, declarations, parentRule}) => {
            const group = getGroup(parentRule);
            const readyStyleRule: ReadyStyleRule = {selector, declarations: [], isGroup: false};
            const readyDeclarations = readyStyleRule.declarations;
            group.rules.push(readyStyleRule);

            function handleAsyncDeclaration(property: string, modified: Promise<string | null>, important: boolean, sourceValue: string) {
                const asyncDeclaration: ReadyDeclaration = {property, value: null, important, sourceValue};
                readyDeclarations.push(asyncDeclaration);
                readyStyleRule.canBeRebuilt = true;
                renderCleaners.add(() => cancelAsyncModification(modified));
                modified.then((asyncValue) => {
                    if (!asyncValue || isAsyncCancelled() || currentRenderId !== renderId) {
                        return;
                    }
                    asyncDeclaration.value = asyncValue;
                    queueRuleRebuild(readyStyleRule);
                });
            }

            function handleVarDeclarations(property: string, modified: ReturnType<CSSVariableModifier>, important: boolean, sourceValue: string) {
                const {declarations: varDecs, onTypeChange} = modified;
                readyStyleRule.canBeRebuilt = true;
                const varKey = ++varDeclarationCounter;
                const initialIndex = readyDeclarations.length;
                let oldDecs: ReadyDeclaration[] = [];
                if (varDecs.length === 0) {
                    const tempDec = {property: `--darkreader-placeholder-${varKey}`, value: 'none', important: false, sourceValue};
                    readyDeclarations.push(tempDec);
                    oldDecs = [tempDec];
                }
                varDecs.forEach((mod) => {
                    if (mod.value instanceof Promise) {
                        handleAsyncDeclaration(mod.property, mod.value, important, sourceValue);
                    } else {
                        const readyDec = {property: mod.property, value: mod.value, important, sourceValue};
                        readyDeclarations.push(readyDec);
                        oldDecs.push(readyDec);
                    }
                });
                if (oldDecs.length === 0) {
                    // Only async values: keep the position for the declarations of a later type change
                    const placeholderDec = {property, value: null, important, sourceValue};
                    readyDeclarations.push(placeholderDec);
                    oldDecs = [placeholderDec];
                }
                // E.g. a background image, when the variable also gets another type later
                function handleTypeChangeAsyncValue(readyDec: ReadyDeclaration, modified: Promise<string | null>) {
                    const isCurrent = () => !isAsyncCancelled() && currentRenderId === renderId && oldDecs.includes(readyDec);
                    renderCleaners.add(() => cancelAsyncModification(modified));
                    modified.then((asyncValue) => {
                        if (!asyncValue || !isCurrent()) {
                            return;
                        }
                        readyDec.value = asyncValue;
                        queueRuleRebuild(readyStyleRule);
                    });
                }

                onTypeChange.addListener((newDecs) => {
                    if (isAsyncCancelled() || currentRenderId !== renderId) {
                        return;
                    }
                    const readyVarDecs = newDecs.map((mod) => {
                        const readyDec: ReadyDeclaration = {property: mod.property, value: null, important, sourceValue};
                        if (mod.value instanceof Promise) {
                            handleTypeChangeAsyncValue(readyDec, mod.value);
                        } else {
                            readyDec.value = mod.value;
                        }
                        return readyDec;
                    });
                    // TODO: Don't search for index, store some way or use Linked List.
                    const index = readyDeclarations.indexOf(oldDecs[0], initialIndex);
                    readyDeclarations.splice(index, oldDecs.length, ...readyVarDecs);
                    oldDecs = readyVarDecs;
                    queueTypeChangeRebuild(readyStyleRule);
                });
                renderCleaners.add(() => onTypeChange.removeListeners());
            }

            declarations.forEach(({property, value, important, sourceValue}) => {
                if (typeof value === 'function') {
                    const modified = value(theme);
                    if (modified instanceof Promise) {
                        handleAsyncDeclaration(property, modified, important, sourceValue);
                    } else if (property.startsWith('--')) {
                        handleVarDeclarations(property, modified as any, important, sourceValue);
                    } else {
                        const readyDec = {property, value: modified as string, important, sourceValue};
                        readyDeclarations.push(readyDec);
                        if (hasInsertedVarValues(sourceValue)) {
                            readyStyleRule.canBeRebuilt = true;
                            renderCleaners.add(variablesStore.subscribeForInsertedValues(sourceValue, (theme) => {
                                readyDec.value = value(theme) as string;
                                queueTypeChangeRebuild(readyStyleRule);
                            }));
                        }
                    }
                } else {
                    readyDeclarations.push({property, value, important, sourceValue});
                }
            });
        });

        const sheet = prepareSheet();

        function buildStyleSheet() {
            function createTarget(group: ReadyGroup, parent: CSSBuilder): CSSBuilder {
                const {rule} = group;
                if (isStyleRule(rule)) {
                    const {selectorText} = rule;
                    const index = parent.cssRules.length;
                    parent.insertRule(`${selectorText} {}`, index);
                    return parent.cssRules[index] as CSSBuilder;
                }
                if (isMediaRule(rule)) {
                    const {media} = rule;
                    const index = parent.cssRules.length;
                    parent.insertRule(`@media ${media.mediaText} {}`, index);
                    return parent.cssRules[index] as CSSBuilder;
                }
                if (isLayerRule(rule)) {
                    const {name} = rule;
                    const index = parent.cssRules.length;
                    parent.insertRule(`@layer ${name} {}`, index);
                    return parent.cssRules[index] as CSSBuilder;
                }
                if (isContainerRule(rule)) {
                    // With a list of conditions, containerName and containerQuery are empty
                    const {conditionText} = rule;
                    const index = parent.cssRules.length;
                    parent.insertRule(`@container ${conditionText} {}`, index);
                    return parent.cssRules[index] as CSSBuilder;
                }
                return parent;
            }

            function iterateReadyRules(
                group: ReadyGroup,
                target: CSSBuilder,
                styleIterator: (s: ReadyStyleRule, t: CSSBuilder) => void,
            ) {
                group.rules.forEach((r) => {
                    if (r.isGroup) {
                        const t = createTarget(r, target);
                        iterateReadyRules(r, t, styleIterator);
                    } else {
                        styleIterator(r as ReadyStyleRule, target);
                    }
                });
            }

            iterateReadyRules(rootReadyGroup, sheet, (rule, target) => {
                setRule(target, target.cssRules.length, rule);
            });
        }

        buildStyleSheet();
    }

    function destroy() {
        renderId++;
        renderCleaners.forEach((clear) => clear());
        renderCleaners.clear();
    }

    return {modifySheet, shouldRebuildStyle, destroy};
}
