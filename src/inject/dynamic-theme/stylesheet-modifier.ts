import type {Theme} from '../../definitions';
import {isChromium} from '../../utils/platform';
import {createAsyncTasksQueue} from '../../utils/throttle';

import {iterateColorRules, iterateColorRuleDeclarations, isMediaRule, isLayerRule, isContainerRule, isStyleRule} from './css-rules';
import {themeCacheKeys} from './modify-colors';
import type {ModifiableCSSDeclaration, ModifiableCSSRule} from './modify-css';
import {cancelAsyncModification, getModifiableCSSDeclaration, getRootBackgroundDeclaration} from './modify-css';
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
    // Returns null when there is no sheet yet
    prepareSheet: () => CSSBuilder | null;
    // Whether the sheet still is the one that prepareSheet() returned,
    // so that only the overrides of the changed rules have to be replaced
    isSheetPrepared?: (sheet: CSSBuilder) => boolean;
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

// The style rules of a top-level rule that have modifications
interface SourceUnit {
    topRule: CSSRule;
    rules: ModifiableCSSRule[];
}

// Their overrides follow each other in the sheet, so they can be replaced without building the rest again
interface ReadyUnit extends SourceUnit {
    group: ReadyGroup;
    styleRules: ReadyStyleRule[];
    cleaners: Array<() => void>;
    // The number of the top-level rules in the sheet
    count: number;
}

function isSameUnit(a: SourceUnit, b: SourceUnit) {
    return (
        a.topRule === b.topRule &&
        a.rules.length === b.rules.length &&
        // The declarations are cached by the texts of the rule and its parents
        a.rules.every((rule, i) => rule.declarations === b.rules[i].declarations && rule.parentRule === b.rules[i].parentRule)
    );
}

function getRulesCount(units: ReadyUnit[]) {
    return units.reduce((sum, {count}) => sum + count, 0);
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
    let readyUnits: ReadyUnit[] = [];
    // Not set after a build that threw
    let readySheet: CSSBuilder | null = null;
    let readySheetOffset = 0;
    let readyTypeChangesCount = 0;

    function cleanUnits(units: ReadyUnit[]) {
        units.forEach(({cleaners, styleRules}) => {
            cleaners.forEach((clear) => clear());
            // An image can still be loading
            styleRules.forEach((rule) => rule.target = undefined);
        });
    }

    let prevFilterKey: string | null = null;
    let prevImageAnalysisKey: string | null = null;
    let hasNonLoadedLink = false;
    let wasRebuilt = false;
    function shouldRebuildStyle() {
        return hasNonLoadedLink && !wasRebuilt;
    }

    function modifySheet(options: ModifySheetOptions) {
        const rules = options.sourceCSSRules;
        const {theme, ignoreImageAnalysis, force, prepareSheet, isSheetPrepared, isAsyncCancelled} = options;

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

        const sourceUnits: SourceUnit[] = [];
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
                            const rootBackground = getRootBackgroundDeclaration(mod, rule.selectorText);
                            if (rootBackground) {
                                modDecs!.push(rootBackground);
                            }
                        }
                    });
                }
                rulesModCache.set(key, modDecs);
            }
            // The parent comes from the current rule, as the rule that the declarations
            // were cached for may be gone or may be another rule of the same text
            if (modDecs.length > 0) {
                let topRule: CSSRule = rule;
                while (topRule.parentRule) {
                    topRule = topRule.parentRule;
                }
                if (sourceUnits.length === 0 || sourceUnits[sourceUnits.length - 1].topRule !== topRule) {
                    sourceUnits.push({topRule, rules: []});
                }
                sourceUnits[sourceUnits.length - 1].rules.push({selector: rule.selectorText, declarations: modDecs, parentRule: parentRule!});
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

        const canUpdate = (
            !force &&
            !themeChanged &&
            // The overrides of other rules can depend on the types of variables
            readyTypeChangesCount === variablesStore.typeChangesCount &&
            readySheet != null &&
            isSheetPrepared?.(readySheet) &&
            // The page may have changed the sheet
            readySheet.cssRules.length === readySheetOffset + getRulesCount(readyUnits)
        );
        if (!canUpdate) {
            renderId++;
        }
        const currentRenderId = renderId;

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

        function createUnit({topRule, rules}: SourceUnit): ReadyUnit {
            const rootReadyGroup: ReadyGroup = {rule: null, rules: [], isGroup: true};
            const groupRefs = new WeakMap<CSSRule, ReadyGroup>();
            const unit: ReadyUnit = {topRule, rules, group: rootReadyGroup, styleRules: [], cleaners: [], count: 0};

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

            rules.forEach(({selector, declarations, parentRule}) => {
                const group = getGroup(parentRule);
                const readyStyleRule: ReadyStyleRule = {selector, declarations: [], isGroup: false};
                const readyDeclarations = readyStyleRule.declarations;
                group.rules.push(readyStyleRule);
                unit.styleRules.push(readyStyleRule);

                function handleAsyncDeclaration(property: string, modified: Promise<string | null>, important: boolean, sourceValue: string) {
                    const asyncDeclaration: ReadyDeclaration = {property, value: null, important, sourceValue};
                    readyDeclarations.push(asyncDeclaration);
                    readyStyleRule.canBeRebuilt = true;
                    unit.cleaners.push(() => cancelAsyncModification(modified));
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
                        unit.cleaners.push(() => cancelAsyncModification(modified));
                        modified.then((asyncValue) => {
                            if (!asyncValue || !isCurrent()) {
                                return;
                            }
                            readyDec.value = asyncValue;
                            queueRuleRebuild(readyStyleRule);
                        });
                    }

                    onTypeChange.addListener((newDecs) => {
                        // Without a type there are no declarations, and the placeholder stays
                        if (isAsyncCancelled() || currentRenderId !== renderId || newDecs.length === 0) {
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
                    unit.cleaners.push(() => onTypeChange.removeListeners());
                }

                declarations.forEach(({property, value, important, sourceValue}) => {
                    if (typeof value === 'function') {
                        const modified = value(theme);
                        if (modified instanceof Promise) {
                            handleAsyncDeclaration(property, modified, important, sourceValue);
                        } else if (property.startsWith('--') && typeof modified !== 'string') {
                            handleVarDeclarations(property, modified as any, important, sourceValue);
                        } else {
                            const readyDec = {property, value: modified as string, important, sourceValue};
                            readyDeclarations.push(readyDec);
                            if (hasInsertedVarValues(sourceValue)) {
                                readyStyleRule.canBeRebuilt = true;
                                unit.cleaners.push(variablesStore.subscribeForInsertedValues(sourceValue, (theme) => {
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

            return unit;
        }

        function createTarget(group: ReadyGroup, parent: CSSBuilder, index: number): CSSBuilder {
            const {rule} = group;
            let ruleText: string;
            if (isStyleRule(rule)) {
                ruleText = `${rule.selectorText} {}`;
            } else if (isMediaRule(rule)) {
                ruleText = `@media ${rule.media.mediaText} {}`;
            } else if (isLayerRule(rule)) {
                ruleText = `@layer ${rule.name} {}`;
            } else if (isContainerRule(rule)) {
                // With a list of conditions, containerName and containerQuery are empty
                ruleText = `@container ${rule.conditionText} {}`;
            } else {
                return parent;
            }
            parent.insertRule(ruleText, index);
            return parent.cssRules[index] as CSSBuilder;
        }

        // Returns the index after the inserted rules
        function insertReadyRules(group: ReadyGroup, target: CSSBuilder, index: number): number {
            group.rules.forEach((r) => {
                if (r.isGroup) {
                    const groupTarget = createTarget(r, target, index);
                    if (groupTarget === target) {
                        index = insertReadyRules(r, target, index);
                    } else {
                        insertReadyRules(r, groupTarget, 0);
                        index++;
                    }
                } else {
                    setRule(target, index, r as ReadyStyleRule);
                    index++;
                }
            });
            return index;
        }

        // The units between the first and the last one that changed are replaced
        let start = 0;
        let prevEnd = readyUnits.length;
        let end = sourceUnits.length;
        if (canUpdate) {
            while (start < prevEnd && start < end && isSameUnit(readyUnits[start], sourceUnits[start])) {
                start++;
            }
            while (prevEnd > start && end > start && isSameUnit(readyUnits[prevEnd - 1], sourceUnits[end - 1])) {
                prevEnd--;
                end--;
            }
        }
        const prevUnits = readyUnits.slice(0, start);
        const removedUnits = readyUnits.slice(start, prevEnd);
        const nextUnits = readyUnits.slice(prevEnd);

        const preparedSheet = canUpdate ? readySheet : null;
        readySheet = null;
        cleanUnits(removedUnits);
        const addedUnits = sourceUnits.slice(start, end).map(createUnit);
        readyUnits = prevUnits.concat(addedUnits, nextUnits);

        const sheet = preparedSheet ?? prepareSheet();
        if (!sheet) {
            return;
        }
        const removedCount = canUpdate ? getRulesCount(removedUnits) : 0;
        if (!canUpdate) {
            readySheetOffset = sheet.cssRules.length;
        }
        let index = readySheetOffset + getRulesCount(prevUnits);
        for (let i = 0; i < removedCount; i++) {
            sheet.deleteRule(index);
        }
        addedUnits.forEach((unit) => {
            const nextIndex = insertReadyRules(unit.group, sheet, index);
            unit.count = nextIndex - index;
            index = nextIndex;
        });
        const shift = getRulesCount(addedUnits) - removedCount;
        if (shift !== 0) {
            nextUnits.forEach(({styleRules}) => styleRules.forEach((rule) => {
                if (rule.target === sheet) {
                    rule.index! += shift;
                }
            }));
        }
        readySheet = sheet;
        readyTypeChangesCount = variablesStore.typeChangesCount;
    }

    function destroy() {
        renderId++;
        cleanUnits(readyUnits);
        readyUnits = [];
        readySheet = null;
    }

    return {modifySheet, shouldRebuildStyle, destroy};
}
