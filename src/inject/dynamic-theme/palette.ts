import {parseColorWithCache, rgbToHexString, type RGBA} from '../../utils/color';

interface RegisteredColor {
    parsed: RGBA;
    background?: {
        value: string;
        variable: string;
    };
    overlay?: {
        value: string;
        variable: string;
    };
    text?: {
        value: string;
        variable: string;
    };
    border?: {
        value: string;
        variable: string;
    };
}

type ColorType = 'background' | 'overlay' | 'border' | 'text';

interface ColorPalette {
    background: RGBA[];
    overlay: RGBA[];
    border: RGBA[];
    text: RGBA[];
}

let variablesSheet: CSSStyleSheet | null;

const registeredColors = new Map<string, RegisteredColor>();

// Defining a variable makes the browser calculate the styles of all elements again.
// The values are present in fallbacks, so it's necessary only when the theme has changed,
// as some fallbacks can be outdated, or for site fixes, that use variables without fallbacks.
let areFallbacksOutdated = false;
let variablesInFixes = new Set<string>();

function getVariablesRule() {
    if (!variablesSheet) {
        return null;
    }
    const rules = variablesSheet.cssRules;
    for (let i = 0; i < rules.length; i++) {
        const rule = rules[i] as CSSStyleRule;
        if (rule.selectorText === ':root' && rule.style) {
            return rule;
        }
    }
    return null;
}

function shouldDefineVariable(variable: string) {
    return areFallbacksOutdated || variablesInFixes.has(variable);
}

export function registerVariablesSheet(sheet: CSSStyleSheet, fixesCSS?: string): void {
    variablesSheet = sheet;
    variablesInFixes = new Set(fixesCSS?.match(/--darkreader-(background|overlay|text|border)-[\da-f]+/g));
    const rule = getVariablesRule();
    if (!rule) {
        return;
    }
    const types: ColorType[] = ['background', 'overlay', 'text', 'border'];
    registeredColors.forEach((registered) => {
        types.forEach((type) => {
            if (registered[type] && shouldDefineVariable(registered[type].variable)) {
                const {variable, value} = registered[type];
                rule.style.setProperty(variable, value);
            }
        });
    });
}

export function releaseVariablesSheet(): void {
    variablesSheet = null;
    // The custom properties that stay in inline styles can have outdated fallbacks later
    clearColorPalette();
}

function getRegisteredVariableValue(type: ColorType, registered: RegisteredColor) {
    return `var(${registered[type]!.variable}, ${registered[type]!.value})`;
}

export function getRegisteredColor(type: ColorType, parsed: RGBA): string | null {
    const hex = rgbToHexString(parsed);
    const registered = registeredColors.get(hex);
    if (registered?.[type]) {
        return getRegisteredVariableValue(type, registered);
    }
    return null;
}

export function registerColor(type: ColorType, parsed: RGBA, value: string): string {
    const hex = rgbToHexString(parsed);

    let registered: RegisteredColor;
    if (registeredColors.has(hex)) {
        registered = registeredColors.get(hex)!;
    } else {
        const parsed = parseColorWithCache(hex)!;
        registered = {parsed};
        registeredColors.set(hex, registered);
    }

    const variable = `--darkreader-${type}-${hex.replace('#', '')}`;
    registered[type] = {variable, value};
    if (shouldDefineVariable(variable)) {
        getVariablesRule()?.style.setProperty(variable, value);
    }

    return getRegisteredVariableValue(type, registered);
}

export function getColorPalette(): ColorPalette {
    const background: RGBA[] = [];
    const overlay: RGBA[] = [];
    const border: RGBA[] = [];
    const text: RGBA[] = [];

    registeredColors.forEach((registered) => {
        if (registered.background) {
            background.push(registered.parsed);
        }
        if (registered.overlay) {
            overlay.push(registered.parsed);
        }
        if (registered.border) {
            border.push(registered.parsed);
        }
        if (registered.text) {
            text.push(registered.parsed);
        }
    });

    return {background, overlay, border, text};
}

export function clearColorPalette(): void {
    registeredColors.clear();
    areFallbacksOutdated = true;
}
