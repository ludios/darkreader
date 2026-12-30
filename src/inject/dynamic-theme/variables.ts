import type {Theme} from '../../definitions';
import type {RGBA} from '../../utils/color';
import {getRGBValues, parseColorWithCache, parseToHSLWithCache} from '../../utils/color';
import {isRelativeHSLColorSupported} from '../../utils/platform';
import {getParenthesesRange} from '../../utils/text';

import {iterateColorRules, iterateColorRuleDeclarations, iterateCSSDeclarations} from './css-rules';
import {modifyBorderColor, modifyForegroundColor, modifySolidBackgroundColor} from './modify-colors';
import {getBgImageModifier, getShadowModifier, isFilterCompatibleProp, pushFilterSelector, setAsyncModificationCanceller} from './modify-css';
import type {CSSValueModifier, FilterType} from './modify-css';

export interface ModifiedVarDeclaration {
    property: string;
    value: string | Promise<string | null>;
}

export type CSSVariableModifier = (theme: Theme) => {
    declarations: ModifiedVarDeclaration[];
    onTypeChange: {
        addListener: (callback: (declarations: ModifiedVarDeclaration[]) => void) => void;
        removeListeners: () => void;
    };
};

const VAR_TYPE_BG_COLOR = 1 << 0;
const VAR_TYPE_TEXT_COLOR = 1 << 1;
const VAR_TYPE_BORDER_COLOR = 1 << 2;
const VAR_TYPE_BG_IMG = 1 << 3;

const shouldSetDefaultColor = !location.hostname.startsWith('www.ebay.') && !location.hostname.includes('.ebay.');

const syntaxWithoutColorRegex = /^\s*(<(angle|integer|length|length-percentage|number|percentage)>[\s|]*)+$/;
// An empty value, or a number that can have a unit
const valueWithoutColorRegex = /^\s*([+\-]?[\d.]+(%|[a-z]+)?)?$/i;

export class VariablesStore {
    private varTypes = new Map<string, number>();
    private rulesQueue = new Set<CSSRuleList | CSSRule[]>();
    private inlineStyleQueue: CSSStyleDeclaration[] = [];
    private varDependantQueue: Array<{property: string; value: string}> = [];
    private definedVars = new Set<string>();
    private varRefs = new Map<string, Set<string>>();
    private unknownColorVars = new Set<string>();
    private unknownBgVars = new Set<string>();
    private undefinedVars = new Set<string>();
    private changedTypeVars = new Set<string>();
    private typeChangeSubscriptions = new Map<string, Set<() => void>>();
    private unstableVarValues = new Map<string, string>();
    // Elements often define different values, so inline styles only provide the missing ones for style sheets
    private sheetVarValues = new Map<string, string>();
    private insertedVarValues = new Map<string, string | undefined>();
    private insertedValuesSubscriptions = new Set<() => void>();
    private varFilterTypes = new Map<string, FilterType>();
    private notifyingVarFilterTypes = new Set<string>();
    private filterVarWatchers = new Map<string, () => void>();
    // The variables that `@property` rules define
    private registeredVars = new Map<string, {syntax: string; inherits: boolean; initialValue: string | null}>();
    private registeredVarsChanged = false;
    private varsChanged = false;
    // Tells whether something that depends on the types can be outdated
    typeChangesCount = 0;
    // Such colors aren't in the palette, so they have to be rendered again when the theme changes
    hasUnregisteredColors = false;
    private theme: Theme | null = null;
    private onRootVariableDefined: () => void;
    private onRegisteredVariableChange: (() => void) | null = null;

    clear(): void {
        this.varTypes.clear();
        this.rulesQueue.clear();
        this.inlineStyleQueue.splice(0);
        this.varDependantQueue.splice(0);
        this.definedVars.clear();
        this.varRefs.clear();
        this.unknownColorVars.clear();
        this.unknownBgVars.clear();
        this.undefinedVars.clear();
        this.changedTypeVars.clear();
        this.typeChangeSubscriptions.clear();
        this.unstableVarValues.clear();
        this.sheetVarValues.clear();
        this.insertedVarValues.clear();
        this.insertedValuesSubscriptions.clear();
        this.varFilterTypes.clear();
        this.notifyingVarFilterTypes.clear();
        this.filterVarWatchers.clear();
        this.registeredVars.clear();
        this.registeredVarsChanged = false;
        this.hasUnregisteredColors = false;
        this.theme = null;
    }

    // What was rendered with the previous theme still gets updated when the type of a variable changes
    setTheme(theme: Theme): void {
        this.theme = theme;
    }

    private isVarType(varName: string, typeNum: number) {
        return (
            this.varTypes.has(varName) &&
            (this.varTypes.get(varName)! & typeNum) > 0
        );
    }

    addRulesForMatching(rules: CSSRuleList | CSSRule[]): void {
        this.rulesQueue.add(rules);
    }

    addInlineStyleForMatching(style: CSSStyleDeclaration): void {
        this.inlineStyleQueue.push(style);
    }

    addVarDependantForMatching(property: string, value: string): void {
        this.varDependantQueue.push({property, value});
    }

    matchVariablesAndDependents(): void {
        if (
            this.rulesQueue.size === 0 &&
            this.inlineStyleQueue.length === 0 &&
            this.varDependantQueue.length === 0
        ) {
            return;
        }
        this.changedTypeVars.clear();
        this.varsChanged = false;
        this.collectRootVariables();
        this.collectVariablesAndVarDep();
        this.collectRootVarDependents();
        if (!this.varsChanged) {
            this.notifyAboutInsertedValues();
            return;
        }

        // The types that are found last can be the types of other variables too
        while (this.varsChanged) {
            this.varsChanged = false;
            this.passTypesToRefs();

            this.unknownColorVars.forEach((v) => {
                if (this.unknownBgVars.has(v)) {
                    this.unknownColorVars.delete(v);
                    this.unknownBgVars.delete(v);
                    this.resolveVariableType(v, VAR_TYPE_BG_COLOR);
                } else if (this.isVarType(v, VAR_TYPE_BG_COLOR | VAR_TYPE_TEXT_COLOR | VAR_TYPE_BORDER_COLOR)) {
                    this.unknownColorVars.delete(v);
                } else {
                    this.undefinedVars.add(v);
                }
            });

            this.unknownBgVars.forEach((v) => {
                const hasColor = this.findVarRef(v, (ref) => {
                    return (
                        this.unknownColorVars.has(ref) ||
                        this.isVarType(ref, VAR_TYPE_BG_COLOR | VAR_TYPE_TEXT_COLOR | VAR_TYPE_BORDER_COLOR)
                    );
                }) != null;
                if (hasColor) {
                    this.iterateVarRefs(v, (ref) => {
                        this.resolveVariableType(ref, VAR_TYPE_BG_COLOR);
                    });
                } else if (this.isVarType(v, VAR_TYPE_BG_COLOR | VAR_TYPE_BG_IMG)) {
                    this.unknownBgVars.delete(v);
                } else {
                    this.undefinedVars.add(v);
                }
            });
        }

        this.changedTypeVars.forEach((varName) => {
            if (this.typeChangeSubscriptions.has(varName)) {
                this.typeChangeSubscriptions
                    .get(varName)!
                    .forEach((callback) => {
                        callback();
                    });
            }
        });
        this.changedTypeVars.clear();
        if (this.registeredVarsChanged) {
            this.registeredVarsChanged = false;
            this.onRegisteredVariableChange?.();
        }
        this.notifyAboutInsertedValues();
    }

    getModifierForVariable(options: {
        varName: string;
        sourceValue: string;
        rule: CSSStyleRule;
        ignoredImgSelectors: string[];
        isCancelled: () => boolean;
    }): CSSVariableModifier {
        return (theme) => {
            const {varName, sourceValue, rule, ignoredImgSelectors, isCancelled} = options;

            const getDeclarations = () => {
                const declarations: ModifiedVarDeclaration[] = [];

                const addModifiedValue = (
                    typeNum: number,
                    varNameWrapper: (name: string) => string,
                    colorModifier: (c: string, t: Theme) => string,
                ) => {
                    if (!this.isVarType(varName, typeNum)) {
                        return;
                    }
                    const property = varNameWrapper(varName);
                    const isConstructed = isVarDependant(sourceValue) && isConstructedColorValue(sourceValue);
                    let color: string | null = sourceValue;
                    if (isConstructed || rawColorWithVarsRegex.test(sourceValue)) {
                        color = insertVarValues(sourceValue, rule.selectorText ? this.sheetVarValues : this.unstableVarValues);
                    }
                    if (isConstructed && !color) {
                        color = typeNum === VAR_TYPE_BG_COLOR ? '#ffffff' : '#000000';
                    }
                    const modifyPart = (part: string) => {
                        if (!isVarDependant(part)) {
                            return parseColorWithCache(part) ? colorModifier(part, theme) : part;
                        }
                        return replaceCSSVariablesNames(
                            part,
                            (v) => varNameWrapper(v),
                            (fallback) => colorModifier(fallback, theme),
                        );
                    };
                    const modifiedValue = color && (isConstructed || getRGBValues(color)) ?
                        colorModifier(color, theme) :
                        replaceValueParts(sourceValue, modifyPart);
                    declarations.push({
                        property,
                        value: modifiedValue,
                    });
                };

                addModifiedValue(VAR_TYPE_BG_COLOR, wrapBgColorVariableName, tryModifyBgColor);
                addModifiedValue(VAR_TYPE_TEXT_COLOR, wrapTextColorVariableName, tryModifyTextColor);
                addModifiedValue(VAR_TYPE_BORDER_COLOR, wrapBorderColorVariableName, tryModifyBorderColor);
                if (this.isVarType(varName, VAR_TYPE_BG_IMG)) {
                    const property = wrapBgImgVariableName(varName);
                    let modifiedValue: string | Promise<string | null> = sourceValue;
                    if (isVarDependant(sourceValue)) {
                        modifiedValue = replaceCSSVariablesNames(
                            sourceValue,
                            (v) => this.isVarType(v, VAR_TYPE_BG_IMG) ? wrapBgImgVariableName(v) : wrapBgColorVariableName(v),
                            (fallback) => tryModifyBgColor(fallback, theme),
                        );
                    }
                    const pushFilter = rule.selectorText ?
                        (type: FilterType) => this.setVarFilterType(varName, type) :
                        null;
                    const bgModifier = getBgImageModifier(
                        modifiedValue,
                        rule,
                        ignoredImgSelectors,
                        isCancelled,
                        pushFilter,
                    );
                    modifiedValue = typeof bgModifier === 'function' ? bgModifier(theme) : bgModifier!;
                    declarations.push({
                        property,
                        value: modifiedValue,
                    });
                }

                return declarations;
            };

            const callbacks = new Set<() => void>();
            let unsubscribeFromInsertedValues: (() => void) | null = null;

            const addListener = (onTypeChange: (decs: ModifiedVarDeclaration[]) => void) => {
                if (!rule.selectorText) {
                    return;
                }
                const callback = () => {
                    theme = this.theme ?? theme;
                    const decs = getDeclarations();
                    onTypeChange(decs);
                };

                callbacks.add(callback);
                this.subscribeForVarTypeChange(varName, callback);
                if (isVarDependant(sourceValue) && isConstructedColorVar(sourceValue)) {
                    unsubscribeFromInsertedValues = this.subscribeForInsertedValues(sourceValue, callback);
                }
            };

            const removeListeners = () => {
                callbacks.forEach((callback) => {
                    this.unsubscribeFromVariableTypeChanges(varName, callback);
                });
                unsubscribeFromInsertedValues?.();
            };

            return {
                declarations: getDeclarations(),
                onTypeChange: {addListener, removeListeners},
            };
        };
    }

    getModifierForVarDependant(property: string, sourceValue: string, rule?: CSSStyleRule): CSSValueModifier | null {
        if (rule && rule.selectorText && isFilterCompatibleProp(property)) {
            this.watchFilterVars(sourceValue, rule.selectorText);
        }
        const isConstructedColor = constructedColorRegex.test(sourceValue);
        const isSimpleConstructedColor = simpleConstructedColorRegex.test(sourceValue);
        if (hasInsertedVarValues(sourceValue)) {
            const isBg = property.startsWith('background');
            const isText = isTextColorProperty(property);
            return (theme) => {
                let value = insertVarValues(sourceValue, rule?.selectorText ? this.sheetVarValues : this.unstableVarValues);
                if (!value) {
                    value = isBg ? '#ffffff' : '#000000';
                }
                const modifier = isBg ? tryModifyBgColor : isText ? tryModifyTextColor : tryModifyBorderColor;
                return modifier(value, theme);
            };
        }
        if (property === 'background-color' || (isSimpleConstructedColor && property === 'background')) {
            return (theme) => {
                const defaultFallback = shouldSetDefaultColor ?
                    tryModifyBgColor(isConstructedColor ? '255, 255, 255' : '#ffffff', theme) :
                    'transparent';
                return replaceCSSVariablesNames(
                    sourceValue,
                    (v) => wrapBgColorVariableName(v),
                    (fallback) => tryModifyBgColor(fallback, theme),
                    defaultFallback,
                );
            };
        }
        if (isTextColorProperty(property)) {
            return (theme) => {
                const defaultFallback = tryModifyTextColor(isConstructedColor ? '0, 0, 0' : '#000000', theme);
                return replaceCSSVariablesNames(
                    sourceValue,
                    (v) => wrapTextColorVariableName(v),
                    (fallback) => tryModifyTextColor(fallback, theme),
                    defaultFallback,
                );
            };
        }
        if (property === 'background' || property === 'background-image' || property === 'box-shadow') {
            return (theme) => {
                const unknownVars = new Set<string>();
                const modify = (wrapUnknownVars = false) => {
                    const variableReplaced = replaceCSSVariablesNames(
                        sourceValue,
                        (v) => {
                            if (this.isVarType(v, VAR_TYPE_BG_COLOR)) {
                                return wrapBgColorVariableName(v);
                            }
                            if (this.isVarType(v, VAR_TYPE_BG_IMG)) {
                                return wrapBgImgVariableName(v);
                            }
                            if (valueWithoutColorRegex.test(this.unstableVarValues.get(v) ?? '-')) {
                                return v;
                            }
                            unknownVars.add(v);
                            return wrapUnknownVars ? wrapBgColorVariableName(v) : v;
                        },
                        (fallback) => tryModifyBgColor(fallback, theme),
                    );
                    // Check if the property is box-shadow and if so, do a pass-through to modify the shadow.
                    if (property === 'box-shadow') {
                        return getShadowModifier(variableReplaced)(theme);
                    }
                    return variableReplaced;
                };

                const modified = modify();
                if (unknownVars.size > 0) {
                    // web.dev and voice.google.com issue where the variable is never defined, but the fallback is.
                    if (isFallbackResolved(modified)) {
                        return modify(true);
                    }
                    const subscriptions: Array<[string, () => void]> = [];
                    const unsubscribe = () => {
                        subscriptions.forEach(([v, callback]) => this.unsubscribeFromVariableTypeChanges(v, callback));
                    };
                    const promise = new Promise<string>((resolve) => {
                        for (const unknownVar of unknownVars.values()) {
                            const callback = () => {
                                unsubscribe();
                                theme = this.theme ?? theme;
                                const newValue = modify();
                                resolve(newValue);
                            };
                            subscriptions.push([unknownVar, callback]);
                            this.subscribeForVarTypeChange(unknownVar, callback);
                        }
                    });
                    setAsyncModificationCanceller(promise, unsubscribe);
                    return promise;
                }

                return modified;
            };
        }
        if (isBorderColorProperty(property)) {
            return (theme) => {
                return replaceCSSVariablesNames(
                    sourceValue,
                    (v) => wrapBorderColorVariableName(v),
                    (fallback) => tryModifyBorderColor(fallback, theme),
                );
            };
        }
        if (/^(border|outline).*-(style|width)$/.test(property)) {
            // Overrides of `border` and `outline` would win over the original declaration
            return () => sourceValue;
        }
        return null;
    }

    private subscribeForVarTypeChange(varName: string, callback: () => void) {
        if (!this.typeChangeSubscriptions.has(varName)) {
            this.typeChangeSubscriptions.set(varName, new Set());
        }
        const rootStore = this.typeChangeSubscriptions.get(varName)!;
        if (!rootStore.has(callback)) {
            rootStore.add(callback);
        }
    }

    private unsubscribeFromVariableTypeChanges(varName: string, callback: () => void) {
        if (this.typeChangeSubscriptions.has(varName)) {
            this.typeChangeSubscriptions.get(varName)!.delete(callback);
        }
    }

    // The variables of a color like rgb(var(--r), var(--g), var(--b)) can be defined
    // or get other values after the color was modified, e.g. when another style loads
    subscribeForInsertedValues(sourceValue: string, callback: (theme: Theme) => void): () => void {
        const varValues = {
            get: (name: string) => {
                const value = this.sheetVarValues.get(name);
                this.insertedVarValues.set(name, value);
                return value;
            },
        };
        let prevValue = insertVarValues(sourceValue, varValues);
        const listener = () => {
            const value = insertVarValues(sourceValue, varValues);
            if (value !== prevValue) {
                prevValue = value;
                callback(this.theme!);
            }
        };
        this.insertedValuesSubscriptions.add(listener);
        return () => this.insertedValuesSubscriptions.delete(listener);
    }

    private notifyAboutInsertedValues() {
        const changed = Array.from(this.insertedVarValues).some(([name, value]) => this.sheetVarValues.get(name) !== value);
        if (changed) {
            this.insertedVarValues.clear();
            this.insertedValuesSubscriptions.forEach((listener) => listener());
        }
    }

    private setVarFilterType(varName: string, type: FilterType) {
        if (this.varFilterTypes.get(varName) === type) {
            return;
        }
        this.varFilterTypes.set(varName, type);
        if (this.notifyingVarFilterTypes.has(varName)) {
            return;
        }
        const subs = this.typeChangeSubscriptions.get(varName);
        if (subs && subs.size > 0) {
            this.notifyingVarFilterTypes.add(varName);
            subs.forEach((callback) => callback());
            this.notifyingVarFilterTypes.delete(varName);
        }
    }

    private pushFilterSelectorsForValue(sourceValue: string, selector: string) {
        const directRefs = new Set<string>();
        iterateVarDependencies(sourceValue, (v) => directRefs.add(v));
        const allRefs = new Set<string>();
        directRefs.forEach((v) => {
            allRefs.add(v);
            this.iterateVarRefs(v, (ref) => allRefs.add(ref));
        });
        allRefs.forEach((v) => {
            const type = this.varFilterTypes.get(v);
            if (type) {
                pushFilterSelector(selector, type);
            }
        });
    }

    private watchFilterVars(sourceValue: string, selector: string) {
        const directRefs = new Set<string>();
        iterateVarDependencies(sourceValue, (v) => directRefs.add(v));
        const allRefs = new Set<string>();
        directRefs.forEach((v) => {
            allRefs.add(v);
            this.iterateVarRefs(v, (ref) => allRefs.add(ref));
        });
        this.pushFilterSelectorsForValue(sourceValue, selector);
        // Rules are parsed again on every cache miss, so reuse the callback
        // instead of piling up identical subscriptions
        const key = `${selector}\n${sourceValue}`;
        const callback = this.filterVarWatchers.get(key) ?? (() => this.pushFilterSelectorsForValue(sourceValue, selector));
        this.filterVarWatchers.set(key, callback);
        allRefs.forEach((v) => this.subscribeForVarTypeChange(v, callback));
    }

    private collectVariablesAndVarDep() {
        let isInline = false;
        const inspectDeclaration = (property: string, value: string) => {
            if (isVariable(property)) {
                this.inspectVariable(property, value, isInline);
            }
            if (isVarDependant(value)) {
                this.inspectVarDependant(property, value);
            }
        };
        this.rulesQueue.forEach((rules) => {
            iterateColorRules(rules, (colorRule) => {
                if (mayHaveVariables(colorRule.declarationsText)) {
                    iterateColorRuleDeclarations(colorRule, inspectDeclaration);
                }
            }, null, (rule) => this.inspectPropertyRule(rule));
        });
        this.inlineStyleQueue.forEach((style) => {
            const cssText = style.cssText;
            if (mayHaveVariables(cssText)) {
                isInline = style !== document.documentElement.style;
                iterateCSSDeclarations(style, inspectDeclaration, cssText);
            }
        });
        this.varDependantQueue.forEach(({property, value}) => {
            this.inspectVarDependant(property, value);
        });
        this.rulesQueue.clear();
        this.inlineStyleQueue.splice(0);
        this.varDependantQueue.splice(0);
    }

    private shouldProcessRootVariables() {
        return (
            this.rulesQueue.size > 0 &&
            document.documentElement.getAttribute('style')?.includes('--')
        );
    }

    private collectRootVariables() {
        if (!this.shouldProcessRootVariables()) {
            return;
        }
        iterateCSSDeclarations(document.documentElement.style, (property, value) => {
            if (isVariable(property)) {
                this.inspectVariable(property, value);
            }
        });
    }

    private inspectVariable(varName: string, value: string, isInline = false) {
        // An empty value mostly turns something off, so other ones are better for inserting
        const isEmpty = value === ' ';
        if (!isEmpty || !this.unstableVarValues.has(varName)) {
            this.unstableVarValues.set(varName, value);
        }
        if (!(isInline || isEmpty) || !this.sheetVarValues.has(varName)) {
            this.sheetVarValues.set(varName, value);
        }

        const hasVar = isVarDependant(value);
        if (hasVar && isConstructedColorVar(value)) {
            if (!this.unknownColorVars.has(varName)) {
                this.unknownColorVars.add(varName);
                this.varsChanged = true;
            }
            this.definedVars.add(varName);
        }
        if (this.definedVars.has(varName)) {
            return;
        }

        const valueOrFallback = hasVar ? getVarFallback(value) : value;

        // Check if the value is either a raw value or a value that can be parsed
        // e.g. rgb, hsl.
        const isColor = Boolean(
            getRGBValues(valueOrFallback) ||
            parseColorWithCache(valueOrFallback) ||
            (hasVar && colorFunctionRegex.test(valueOrFallback))
        );
        if (isColor) {
            this.definedVars.add(varName);
            this.unknownColorVars.add(varName);
            this.varsChanged = true;
        } else if (
            valueOrFallback.includes('url(') ||
            valueOrFallback.includes('linear-gradient(') ||
            valueOrFallback.includes('radial-gradient(')
        ) {
            this.definedVars.add(varName);
            this.resolveVariableType(varName, VAR_TYPE_BG_IMG);
        }
    }

    isRegisteredWithoutColor(varName: string): boolean {
        const registered = this.registeredVars.get(varName);
        return registered != null && syntaxWithoutColorRegex.test(registered.syntax);
    }

    private inspectPropertyRule({name, syntax, inherits, initialValue}: CSSPropertyRule) {
        const registered = this.registeredVars.get(name);
        if (registered?.syntax === syntax && registered.inherits === inherits && registered.initialValue === initialValue) {
            return;
        }
        this.registeredVars.set(name, {syntax, inherits, initialValue});
        this.registeredVarsChanged = true;
        this.varsChanged = true;
        if (this.isRegisteredWithoutColor(name)) {
            // Gradients don't have to wait for its type anymore
            this.changedTypeVars.add(name);
        } else if (initialValue && (getRGBValues(initialValue) || parseColorWithCache(initialValue))) {
            this.unknownColorVars.add(name);
        }
    }

    private passTypesToRefs() {
        const queue = Array.from(this.varRefs.keys()).filter((v) => this.varTypes.has(v));
        while (queue.length > 0) {
            const v = queue.pop()!;
            const type = this.varTypes.get(v)!;
            this.varRefs.get(v)?.forEach((ref) => {
                const prevType = this.varTypes.get(ref);
                const isPartOfImage = (type & VAR_TYPE_BG_IMG) > 0 && !this.isVarType(ref, VAR_TYPE_BG_IMG);
                this.resolveVariableType(ref, isPartOfImage ? (type & ~VAR_TYPE_BG_IMG) | VAR_TYPE_BG_COLOR : type);
                if (this.varTypes.get(ref) !== prevType) {
                    queue.push(ref);
                }
            });
        }
    }

    private resolveVariableType(varName: string, typeNum: number) {
        const isColor = (typeNum & (VAR_TYPE_BG_COLOR | VAR_TYPE_TEXT_COLOR | VAR_TYPE_BORDER_COLOR)) > 0;
        if (isColor && this.unknownBgVars.has(varName)) {
            // It's used by a background as well
            typeNum |= VAR_TYPE_BG_COLOR;
        }
        const currentType = this.varTypes.get(varName) || 0;
        const newType = currentType | typeNum;
        this.varTypes.set(varName, newType);
        // Types only grow, so a variable whose type changed during matching is in the set since that change
        if (newType !== currentType || this.undefinedVars.has(varName)) {
            this.changedTypeVars.add(varName);
            this.undefinedVars.delete(varName);
            this.typeChangesCount++;
            if (this.registeredVars.has(varName)) {
                this.registeredVarsChanged = true;
            }
        }
        if (
            newType !== currentType ||
            this.unknownColorVars.has(varName) ||
            this.unknownBgVars.has(varName)
        ) {
            this.varsChanged = true;
        }
        this.unknownColorVars.delete(varName);
        this.unknownBgVars.delete(varName);
    }

    private collectRootVarDependents() {
        if (!this.shouldProcessRootVariables()) {
            return;
        }
        iterateCSSDeclarations(document.documentElement.style, (property, value) => {
            if (isVarDependant(value)) {
                this.inspectVarDependant(property, value);
            }
        });
    }

    private inspectVarDependant(property: string, value: string) {
        if (isVariable(property)) {
            this.iterateVarDeps(value, (ref) => {
                if (!this.varRefs.has(property)) {
                    this.varRefs.set(property, new Set());
                }
                const refs = this.varRefs.get(property)!;
                if (!refs.has(ref)) {
                    refs.add(ref);
                    this.varsChanged = true;
                }
            });
        } else if (property === 'background-color' || property === 'box-shadow') {
            this.iterateVarDeps(value, (v) => this.resolveVariableType(v, VAR_TYPE_BG_COLOR));
        } else if (isTextColorProperty(property)) {
            this.iterateVarDeps(value, (v) => this.resolveVariableType(v, VAR_TYPE_TEXT_COLOR));
        } else if (isBorderColorProperty(property)) {
            this.iterateVarDeps(value, (v) => this.resolveVariableType(v, VAR_TYPE_BORDER_COLOR));
        } else if (property === 'background' || property === 'background-image') {
            this.iterateVarDeps(value, (v) => {
                if (this.isVarType(v, VAR_TYPE_BG_COLOR | VAR_TYPE_BG_IMG)) {
                    return;
                }
                const isBgColor = this.findVarRef(v, (ref) => {
                    return (
                        this.unknownColorVars.has(ref) ||
                        this.isVarType(ref, VAR_TYPE_BG_COLOR | VAR_TYPE_TEXT_COLOR | VAR_TYPE_BORDER_COLOR)
                    );
                }) != null;
                this.iterateVarRefs(v, (ref) => {
                    if (isBgColor) {
                        this.resolveVariableType(ref, VAR_TYPE_BG_COLOR);
                    } else if (!this.unknownBgVars.has(ref)) {
                        this.unknownBgVars.add(ref);
                        this.varsChanged = true;
                    }
                });
            });
        }
    }

    private iterateVarDeps(
        value: string,
        iterator: (varDep: string) => void,
    ) {
        const varDeps = new Set<string>();
        iterateVarDependencies(value, (v) => varDeps.add(v));
        varDeps.forEach((v) => iterator(v));
    }

    private findVarRef(varName: string, iterator: (v: string) => boolean, visited = new Set<string>()): string | null {
        const queue = [varName];
        while (queue.length > 0) {
            const v = queue.pop()!;
            if (visited.has(v)) {
                continue;
            }
            visited.add(v);
            if (iterator(v)) {
                return v;
            }
            const refs = this.varRefs.get(v);
            if (refs) {
                refs.forEach((ref) => queue.push(ref));
            }
        }
        return null;
    }

    private iterateVarRefs(varName: string, iterator: (v: string) => void) {
        this.findVarRef(varName, (ref) => {
            iterator(ref);
            return false;
        });
    }

    setOnRootVariableChange(callback: () => void): void {
        this.onRootVariableDefined = callback;
    }

    getRootVarsText(theme: Theme): string {
        const declarations = new Map<string, string>();
        iterateCSSDeclarations(document.documentElement.style, (property, value) => {
            if (isVariable(property)) {
                if (this.isVarType(property, VAR_TYPE_BG_COLOR)) {
                    declarations.set(wrapBgColorVariableName(property), tryModifyBgColor(value, theme));
                }
                if (this.isVarType(property, VAR_TYPE_TEXT_COLOR)) {
                    declarations.set(wrapTextColorVariableName(property), tryModifyTextColor(value, theme));
                }
                if (this.isVarType(property, VAR_TYPE_BORDER_COLOR)) {
                    declarations.set(wrapBorderColorVariableName(property), tryModifyBorderColor(value, theme));
                }
                this.subscribeForVarTypeChange(property, this.onRootVariableDefined);
            }
        });
        const cssLines: string[] = [];
        cssLines.push(':root {');
        for (const [property, value] of declarations) {
            cssLines.push(`    ${property}: ${value};`);
        }
        cssLines.push('}');
        return cssLines.join('\n');
    }

    putRootVars(styleElement: HTMLStyleElement, theme: Theme): void {
        const cssText = this.getRootVarsText(theme);
        const sheet = styleElement.sheet;
        if (sheet) {
            if (sheet.cssRules.length > 0) {
                sheet.deleteRule(0);
            }
            sheet.insertRule(cssText);
        } else {
            styleElement.textContent = cssText;
        }
    }

    setOnRegisteredVariableChange(callback: () => void): void {
        this.onRegisteredVariableChange = callback;
    }

    // Without a declaration, a modified variable has to get the initial value or the parent's value
    // in the same cases as the original one. An initial value can't use the variables of the palette.
    getRegisteredVarsText(theme: Theme): string {
        const lines: string[] = [];
        this.registeredVars.forEach(({syntax, inherits, initialValue}, name) => {
            const addRule = (typeNum: number, property: string, modifyFunction: ColorModifyFunction) => {
                if (!this.isVarType(name, typeNum)) {
                    return;
                }
                lines.push(`@property ${property} {`);
                lines.push(`    syntax: "${syntax}";`);
                lines.push(`    inherits: ${inherits};`);
                if (initialValue != null) {
                    lines.push(`    initial-value: ${handleRawColorValue(initialValue, theme, modifyFunction, false)};`);
                }
                lines.push('}');
            };
            addRule(VAR_TYPE_BG_COLOR, wrapBgColorVariableName(name), modifySolidBackgroundColor);
            addRule(VAR_TYPE_TEXT_COLOR, wrapTextColorVariableName(name), modifyForegroundColor);
            addRule(VAR_TYPE_BORDER_COLOR, wrapBorderColorVariableName(name), modifyBorderColor);
        });
        return lines.join('\n');
    }
}

export const variablesStore = new VariablesStore();

interface Range {
    start: number;
    end: number;
}

interface VariableMatch extends Range {
    value: string;
}

function getVariableRange(input: string, searchStart = 0): Range | null {
    const start = input.indexOf('var(', searchStart);
    if (start >= 0) {
        const range = getParenthesesRange(input, start + 3);
        if (range) {
            return {start, end: range.end};
        }
    }
    return null;
}

// The names of functions whose colors with variables have to be computed by the browser
const computedColorRegex = /(^|[\s,(])((rgb|hsl)a?|(ok)?(lab|lch)|hwb|(contrast-)?color)\(/gi;
// The copy of a variable with raw channels has modified channels
const rawColorFunctionRegex = /^rgba?\(var\([^()]+\)(\s*[,/]\s*([\d.]+%?|var\([^()]+\)))?\)$/i;

function getComputedColorRange(input: string, searchStart: number, variableStart: number): Range | null {
    if (!isRelativeHSLColorSupported) {
        return null;
    }
    for (const match of input.substring(searchStart, variableStart).matchAll(computedColorRegex)) {
        const start = searchStart + match.index + match[1].length;
        const range = getParenthesesRange(input, start);
        if (range && range.end > variableStart && !rawColorFunctionRegex.test(input.substring(start, range.end))) {
            return {start, end: range.end};
        }
    }
    return null;
}

function getVariablesMatches(input: string, includeComputedColors = false): VariableMatch[] {
    const ranges: VariableMatch[] = [];
    let i = 0;
    let range: Range | null;
    while ((range = getVariableRange(input, i))) {
        if (includeComputedColors) {
            range = getComputedColorRange(input, i, range.start) ?? range;
        }
        const {start, end} = range;
        ranges.push({start, end, value: input.substring(start, end)});
        i = range.end;
    }
    return ranges;
}

function replaceVariablesMatches(input: string, replacer: (match: string, count: number) => string | null, includeComputedColors = false) {
    const matches = getVariablesMatches(input, includeComputedColors);
    const matchesCount = matches.length;
    if (matchesCount === 0) {
        return input;
    }

    const inputLength = input.length;
    const replacements = matches.map((m) => replacer(m.value, matches.length));
    const parts: Array<string | null> = [];
    parts.push(input.substring(0, matches[0].start));
    for (let i = 0; i < matchesCount; i++) {
        parts.push(replacements[i]);
        const start = matches[i].end;
        const end = i < matchesCount - 1 ? matches[i + 1].start : inputLength;
        parts.push(input.substring(start, end));
    }
    return parts.join('');
}

// Replaces the colors, variables etc. of a value like `white var(--position), rgb(var(--red) 0 0) 50%`
function replaceValueParts(value: string, replacer: (part: string) => string): string {
    const nameRegex = /[^\s,(]+/g;
    let result = '';
    let prevEnd = 0;
    let match: RegExpExecArray | null;
    while ((match = nameRegex.exec(value))) {
        const nameEnd = nameRegex.lastIndex;
        const end = (value[nameEnd] === '(' && getParenthesesRange(value, nameEnd)?.end) || nameEnd;
        result += value.substring(prevEnd, match.index) + replacer(value.substring(match.index, end));
        prevEnd = nameRegex.lastIndex = end;
    }
    return result + value.substring(prevEnd);
}

function getVariableNameAndFallback(match: string) {
    const commaIndex = match.indexOf(',');
    let name: string;
    let fallback: string;
    if (commaIndex >= 0) {
        name = match.substring(4, commaIndex).trim();
        fallback = match.substring(commaIndex + 1, match.length - 1).trim();
    } else {
        name = match.substring(4, match.length - 1).trim();
        fallback = '';
    }
    return {name, fallback};
}

export function replaceCSSVariablesNames(
    value: string,
    nameReplacer: (varName: string) => string,
    fallbackReplacer?: (fallbackValue: string) => string,
    finalFallback?: string,
): string {
    const matchReplacer = (match: string) => {
        if (!match.startsWith('var(')) {
            return fallbackReplacer!(match);
        }
        const {name, fallback} = getVariableNameAndFallback(match);
        // The browser can animate the original variable, e.g. the angle of a gradient
        if (variablesStore.isRegisteredWithoutColor(name)) {
            return match;
        }
        const newName = nameReplacer(name);
        if (!fallback) {
            if (finalFallback) {
                return `var(${newName}, ${finalFallback})`;
            }
            // With an empty fallback, an undefined variable is valid
            return match.includes(',') ? `var(${newName},)` : `var(${newName})`;
        }

        let newFallback: string;
        if (isVarDependant(fallback)) {
            newFallback = replaceCSSVariablesNames(fallback, nameReplacer, fallbackReplacer);
        } else if (fallbackReplacer) {
            newFallback = fallbackReplacer(fallback);
        } else {
            newFallback = fallback;
        }
        return `var(${newName}, ${newFallback})`;
    };

    return replaceVariablesMatches(value, matchReplacer, Boolean(fallbackReplacer));
}

function getVarFallback(value: string): string {
    return replaceVariablesMatches(value, (match) => {
        const {fallback} = getVariableNameAndFallback(match);
        if (!fallback) {
            return '';
        }
        return isVarDependant(fallback) ? getVarFallback(fallback) : fallback;
    });
}

function iterateVarDependencies(value: string, iterator: (varName: string) => void) {
    replaceCSSVariablesNames(value, (varName) => {
        iterator(varName);
        return varName;
    });
}

function wrapBgColorVariableName(name: string) {
    return `--darkreader-bg${name}`;
}

function wrapTextColorVariableName(name: string) {
    return `--darkreader-text${name}`;
}

function wrapBorderColorVariableName(name: string) {
    return `--darkreader-border${name}`;
}

function wrapBgImgVariableName(name: string) {
    return `--darkreader-bgimg${name}`;
}

// Most rules neither define nor use variables (both need `--` names), so their declarations are not iterated.
// Empty values (": ;") are produced when a shorthand with var() cannot be serialized.
function mayHaveVariables(cssText: string) {
    return cssText.includes('--') || cssText.includes(': ;');
}

function isVariable(property: string) {
    return property.startsWith('--');
}

function isVarDependant(value: string) {
    return value.includes('var(');
}

const constructedColorRegex = /^\s*(rgb|hsl)a?\(/;
const simpleConstructedColorRegex = /^rgba?\(var\(--[\-_A-Za-z0-9]+\)(\s*,?\/?\s*0?\.\d+)?\)$/;

// Unlike a shadow that starts with a color
function isConstructedColorValue(value: string) {
    return constructedColorRegex.test(value) && getParenthesesRange(value, value.indexOf('('))?.end === value.trimEnd().length;
}

export function hasInsertedVarValues(value: string): boolean {
    return isVarDependant(value) && isConstructedColorValue(value) && !simpleConstructedColorRegex.test(value);
}

// E.g. `255, var(--green), var(--blue)`, but also a list of three colors
const rawColorWithVarsRegex = /^(((\d{1,3})|(var\([\-_A-Za-z0-9]+\))),?\s*?){3}$/;

function isConstructedColorVar(value: string) {
    return isConstructedColorValue(value) || rawColorWithVarsRegex.test(value);
}

const colorFunctionRegex = /^\s*((rgb|hsl)a?|(ok)?(lab|lch)|hwb|(contrast-)?color|color-mix|light-dark)\(/i;

function isFallbackResolved(modified: string) {
    // The result of modifyComputedColor()
    if (/^(var\([^\(\),]+, )+hsl\(from /.test(modified)) {
        return true;
    }
    if (modified.startsWith('var(') && modified.endsWith(')')) {
        const hasNestedBrackets = modified.endsWith('))');
        const hasDoubleNestedBrackets = modified.endsWith(')))');
        const lastOpenBracketIndex = hasNestedBrackets ? modified.lastIndexOf('(') : -1;
        const firstOpenBracketIndex = hasDoubleNestedBrackets ? modified.lastIndexOf('(', lastOpenBracketIndex - 1) : lastOpenBracketIndex;

        const commaIndex = modified.lastIndexOf(',', hasNestedBrackets ? firstOpenBracketIndex : modified.length);
        if (commaIndex < 0 || modified[commaIndex + 1] !== ' ') {
            return false;
        }

        const fallback = modified.slice(commaIndex + 2, modified.length - 1);
        if (hasNestedBrackets) {
            return (
                fallback.startsWith('rgb(') ||
                fallback.startsWith('rgba(') ||
                fallback.startsWith('hsl(') ||
                fallback.startsWith('hsla(') ||
                fallback.startsWith('var(--darkreader-bg--') ||
                /^var\(--darkreader-(background|overlay)-/.test(fallback) ||
                (hasDoubleNestedBrackets && /var\(--darkreader-(background|overlay)-/.test(fallback))
            );
        }
        return fallback.match(/^(#[0-9a-f]+)|([a-z]+)$/i);
    }

    return false;
}

const textColorProps = [
    'color',
    'caret-color',
    '-webkit-text-fill-color',
    'fill',
    'stroke',
];

function isTextColorProperty(property: string) {
    return textColorProps.includes(property);
}

const nonColorBorderPropRegex = /-(collapse|offset|outset|radius|repeat|slice|spacing|style|width)$/;

function isBorderColorProperty(property: string) {
    return (property.startsWith('border') || property.startsWith('outline')) && !nonColorBorderPropRegex.test(property);
}

function parseRawColorValue(input: string) {
    const v = getRGBValues(input);
    if (v) {
        const color = v[3] < 1 ?
            `rgb(${v[0]} ${v[1]} ${v[2]} / ${v[3]})` :
            `rgb(${v[0]} ${v[1]} ${v[2]})`;
        return {isRaw: true, color};
    }
    return {isRaw: false, color: input};
}

// `rgb(var(--color) / 0.5)` is only valid without commas, and `rgba(var(--color), 0.5)` only with commas
function formatRawColorValue({r, g, b, a}: RGBA, hasCommas: boolean) {
    const hasAlpha = a != null && !Number.isNaN(a) && a !== 1;
    if (hasCommas) {
        return hasAlpha ? `${r}, ${g}, ${b}, ${a}` : `${r}, ${g}, ${b}`;
    }
    return hasAlpha ? `${r} ${g} ${b} / ${a}` : `${r} ${g} ${b}`;
}

type ColorModifyFunction = (rgb: RGBA, theme: Theme, useRegisteredVarColor?: boolean) => string;

// The variables of a color like oklch(from var(--color) 0.2 c h) can differ between elements,
// so the browser has to modify it. Between black and gray, and between gray and white,
// the lightness changes evenly.
function modifyComputedColor(color: string, theme: Theme, modifyFunction: ColorModifyFunction) {
    variablesStore.hasUnregisteredColors = true;
    const modify = (r: number, g: number, b: number) => parseToHSLWithCache(modifyFunction({r, g, b, a: 1}, theme, false))!;
    const round = (value: number) => Number(value.toFixed(3));
    const [black, gray, white] = [0, 127.5, 255].map((v) => round(modify(v, v, v).l * 100));
    const [darkSlope, lightSlope] = [round((gray - black) / 50), round((white - gray) / 50)];
    const l = `${darkSlope > lightSlope ? 'min' : 'max'}(${black} + ${darkSlope} * l, ${round(2 * gray - white)} + ${lightSlope} * l)`;

    // Neutral colors get the tint of the theme, which can be another one for dark colors. It's not exact,
    // as the modified colors are rounded. White can have any saturation for the same reason.
    const neutrality = 'clamp(0, max(13 - s, l - 99, 7 - l), 1)';
    const [darkTint, lightTint] = [64, 192].map((v) => modify(v, v, v));
    const getTint = (dark: number, light: number) => Math.abs(dark - light) < 5 ? light : `(${light} + ${dark - light} * clamp(0, (50 - l) * 9, 1))`;
    const tintHue = getTint(Math.round(darkTint.h), Math.round(lightTint.h));
    const tintSaturation = getTint(Math.round(darkTint.s * 100), Math.round(lightTint.s * 100));
    // Colors close to black look neutral
    const saturation = `min(s, l * l / 4, 100) * ${round(modify(255, 0, 0).s)}`;
    const h = `calc(h + (${tintHue} - h) * ${neutrality})`;
    const s = `calc(${saturation} + (${tintSaturation} - ${saturation}) * ${neutrality})`;
    // Light colors of a low opacity are mostly used on dark backgrounds and have to stay visible
    return `hsl(from ${color} ${h} ${s} max(${l}, min(l, ${white} / alpha)))`;
}

function handleRawColorValue(input: string, theme: Theme, modifyFunction: ColorModifyFunction, useRegisteredVarColor = true) {
    const computedColorRange = getComputedColorRange(input, 0, input.indexOf('var('));
    if (computedColorRange?.start === 0 && computedColorRange.end === input.length) {
        return modifyComputedColor(input, theme, modifyFunction);
    }

    const {isRaw, color} = parseRawColorValue(input);

    const rgb = parseColorWithCache(color);
    if (rgb) {
        const outputColor = modifyFunction(rgb, theme, useRegisteredVarColor && !isRaw);

        // If it's raw, we need to convert it back to the "raw" format.
        if (isRaw) {
            variablesStore.hasUnregisteredColors = true;
            // This should technically never fail(returning an empty string),
            // but just to be safe, we will return outputColor.
            const outputInRGB = parseColorWithCache(outputColor);
            return (
                outputInRGB ? formatRawColorValue(outputInRGB, input.includes(',')) : outputColor
            );
        }
        return outputColor;
    }
    return color;
}

function tryModifyBgColor(color: string, theme: Theme) {
    return handleRawColorValue(color, theme, modifySolidBackgroundColor);
}

function tryModifyTextColor(color: string, theme: Theme) {
    return handleRawColorValue(color, theme, modifyForegroundColor);
}

function tryModifyBorderColor(color: string, theme: Theme) {
    return handleRawColorValue(color, theme, modifyBorderColor);
}

const MAX_VARIABLE_SUBSTITUTIONS = 100000;
const MAX_VARIABLE_DEPTH = 1000;

function insertVarValues(source: string, varValues: {get(name: string): string | undefined}, stack = new Set<string>(), cache = new Map<string, string | null>(), depth = 0) {
    if (depth > MAX_VARIABLE_DEPTH) {
        return null;
    }
    let containsUnresolvedVar = false;
    const matchReplacer = (match: string) => {
        const {name, fallback} = getVariableNameAndFallback(match);
        const varValue = varValues.get(name);
        let inserted: string | null = null;
        if (varValue) {
            if (cache.has(name)) {
                inserted = cache.get(name)!;
            } else if (!stack.has(name)) {
                stack.add(name);
                if (isVarDependant(varValue)) {
                    inserted = insertVarValues(varValue, varValues, stack, cache, depth + 1);
                } else {
                    inserted = varValue;
                }
                stack.delete(name);
                cache.set(name, inserted);
            }
        } else if (fallback) {
            if (isVarDependant(fallback)) {
                inserted = insertVarValues(fallback, varValues, stack, cache, depth + 1);
            } else {
                inserted = fallback;
            }
        }
        if (!inserted) {
            containsUnresolvedVar = true;
            return null;
        }
        return inserted;
    };

    const replaced = replaceVariablesMatches(source, matchReplacer);
    if (containsUnresolvedVar || replaced.length > MAX_VARIABLE_SUBSTITUTIONS) {
        return null;
    }
    return replaced;
}
