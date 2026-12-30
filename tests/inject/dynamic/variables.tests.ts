import '../support/polyfills';
import {DEFAULT_THEME} from '../../../src/defaults';
import type {DynamicThemeFix} from '../../../src/definitions';
import {createOrUpdateDynamicTheme, removeDynamicTheme} from '../../../src/inject/dynamic-theme';
import {injectProxy} from '../../../src/inject/dynamic-theme/stylesheet-proxy';
import {parse, rgbToHSL} from '../../../src/utils/color';
import {isFirefox} from '../../../src/utils/platform';
import {stubChromeRuntimeGetURL} from '../support/background-stub';
import {getJSEchoURL} from '../support/echo-client';
import {multiline, timeout, waitForEvent} from '../support/test-utils';

const theme = {
    ...DEFAULT_THEME,
    darkSchemeBackgroundColor: 'black',
    darkSchemeTextColor: 'white',
};
let container: HTMLElement;

beforeAll(() => {
    const loader = multiline(
        '(function loader() {',
        '    document && document.currentScript && document.currentScript.remove();',
        '    const argString = document && document.currentScript && document.currentScript.dataset.arg;',
        '    if (argString !== undefined) {',
        '        const arg = JSON.parse(argString);',
        `        (${injectProxy.toString()})(arg);`,
        '    }',
        '})()',
    );
    const url = getJSEchoURL(loader);
    stubChromeRuntimeGetURL('inject/proxy.js', url);
});

beforeEach(() => {
    container = document.body;
    container.innerHTML = '';
});

afterEach(() => {
    removeDynamicTheme();
    container.innerHTML = '';
    document.documentElement.removeAttribute('style');
});

describe('CSS VARIABLES OVERRIDE', () => {
    it('should override style with variables', () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root {',
            '        --bg: gray;',
            '        --text: red;',
            '    }',
            '    h1 { background: var(--bg); }',
            '    h1 strong { color: var(--text); }',
            '</style>',
            '<h1>CSS <strong>variables</strong>!</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container).backgroundColor).toBe('rgb(0, 0, 0)');
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgb(102, 102, 102)');
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(255, 255, 255)');
        expect(getComputedStyle(container.querySelector('h1 strong')!).color).toBe('rgb(255, 26, 26)');
    });

    it('should override style with variables(that contain spaces)', () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root {',
            '        --bg: gray;',
            '        --text: red;',
            '    }',
            '    h1 { background: var( --bg ); }',
            '    h1 strong { color: var( --text ); }',
            '</style>',
            '<h1>CSS <strong>variables</strong>!</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container).backgroundColor).toBe('rgb(0, 0, 0)');
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgb(102, 102, 102)');
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(255, 255, 255)');
        expect(getComputedStyle(container.querySelector('h1 strong')!).color).toBe('rgb(255, 26, 26)');
    });

    it('should override style with variables (reverse order)', () => {
        container.innerHTML = multiline(
            '<style>',
            '    h1 { background: var(--bg); }',
            '    h1 strong { color: var(--text); }',
            '</style>',
            '<style>',
            '    :root {',
            '        --bg: gray;',
            '        --text: green;',
            '    }',
            '</style>',
            '<h1>CSS <strong>variables</strong>!</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container).backgroundColor).toBe('rgb(0, 0, 0)');
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgb(102, 102, 102)');
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(255, 255, 255)');
        expect(getComputedStyle(container.querySelector('h1 strong')!).color).toBe('rgb(140, 255, 140)');
    });

    it('should skip undefined variables', () => {
        container.innerHTML = multiline(
            '<style>',
            '    h1 { background: var(--bg); }',
            '    h1 strong { color: var(--text); }',
            '</style>',
            '<h1>CSS <strong>variables</strong>!</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container).backgroundColor).toBe('rgb(0, 0, 0)');
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgba(0, 0, 0, 0)');
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(255, 255, 255)');
        expect(getComputedStyle(container.querySelector('h1 strong')!).color).toBe('rgb(255, 255, 255)');
    });

    it('should use fallback variable value', () => {
        container.innerHTML = multiline(
            '<style>',
            '    h1 { color: var(--text, red); }',
            '</style>',
            '<h1>CSS <strong>variables</strong>!</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(255, 26, 26)');
    });

    it('should not use fallback variable value', () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root {',
            '        --text: green;',
            '    }',
            '    h1 { color: var(--text, red); }',
            '</style>',
            '<h1>CSS <strong>variables</strong>!</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(140, 255, 140)');
    });

    it('should handle variables referencing other variables', () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root {',
            '        --alert: red;',
            '        --text: var(--alert);',
            '    }',
            '    h1 { color: var(--text); }',
            '</style>',
            '<h1>CSS <strong>variables</strong>!</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(255, 26, 26)');
    });

    it('should handle variables referencing other variables (reverse order)', () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root {',
            '        --text: var(--alert);',
            '        --alert: red;',
            '    }',
            '    h1 { color: var(--text); }',
            '</style>',
            '<h1>CSS <strong>variables</strong>!</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(255, 26, 26)');
    });

    it('should handle shorthand background with deep color refs', () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root {',
            '        --red: red;',
            '        --bg: var(--red);',
            '    }',
            '    h1 {',
            '        background: var(--bg);',
            '    }',
            '</style>',
            '<h1>CSS <strong>variables</strong></h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgb(204, 0, 0)');
    });

    it('should handle background with deep color refs (backwards)', () => {
        container.innerHTML = multiline(
            '<style>',
            '    h1 {',
            '        background: var(--bg);',
            '    }',
            '    :root {',
            '        --red: red;',
            '        --bg: var(--red);',
            '    }',
            '</style>',
            '<h1>CSS <strong>variables</strong></h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgb(204, 0, 0)');
    });

    it('should update background variable when it resolves later', async () => {
        container.innerHTML = multiline(
            '<style>',
            '    h1 {',
            '        background: var(--bg, white);',
            '    }',
            '</style>',
            '<h1>Background with lately defined variable</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        const style = document.createElement('style');
        style.textContent = ':root { --bg: red; }';
        container.append(style);
        await timeout(0);
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgb(204, 0, 0)');
    });

    it('should handle multi-type vars with deep color refs', () => {
        container.innerHTML = multiline(
            '<style>',
            '    h1 {',
            '        background: var(--bg);',
            '        color: var(--red);',
            '    }',
            '    :root {',
            '        --red: red;',
            '        --bg: var(--red);',
            '    }',
            '</style>',
            '<h1>CSS <strong>variables</strong></h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgb(204, 0, 0)');
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(255, 26, 26)');
    });

    it('should not hang on exponentially expanding variable references', () => {
        const depth = 30;
        const varLines: string[] = [];
        for (let i = 1; i < depth; i++) {
            varLines.push(`        --x${i}: var(--x${i + 1}) var(--x${i + 1});`);
        }
        varLines.push(`        --x${depth}: #770000;`);
        container.innerHTML = multiline(
            '<style>',
            '    :root {',
            ...varLines,
            '    }',
            '    h1 {',
            '        color: rgb(var(--x1), 0, 0);',
            '    }',
            '</style>',
            '<h1>CSS <strong>variables</strong></h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(255, 255, 255)');
    });

    it('should handle variables having multiple types', () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root {',
            '        --dark: red;',
            '        --light: green;',
            '    }',
            '    .dark {',
            '        background-color: var(--dark);',
            '        color: var(--light);',
            '    }',
            '    .light {',
            '        background: var(--light);',
            '        color: var(--dark);',
            '    }',
            '</style>',
            '<h1 class="dark">Dark background light text</h1>',
            '<h1 class="light">Light background dark text</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('.dark')!).backgroundColor).toBe('rgb(204, 0, 0)');
        expect(getComputedStyle(container.querySelector('.dark')!).color).toBe('rgb(140, 255, 140)');
        expect(getComputedStyle(container.querySelector('.light')!).backgroundColor).toBe('rgb(0, 102, 0)');
        expect(getComputedStyle(container.querySelector('.light')!).color).toBe('rgb(255, 26, 26)');
    });

    /*
    it('should handle variables having multiple types in shorthand properties', () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root {',
            '        --color: green;',
            '    }',
            '    h1 {',
            '        border: 1px solid var(--color);',
            '    }',
            '    h1 {',
            '        background: linear-gradient(var(--color), white);',
            '    }',
            '</style>',
            '<h1>Variables</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).backgroundImage).toBe('linear-gradient(rgb(0, 102, 0), rgb(0, 0, 0))');
        expect(getComputedStyle(container.querySelector('h1')!).borderColor).toBe('rgb(0, 217, 0)');
    });
    */

    it('should use fallback when nested variables are missing', () => {
        container.innerHTML = multiline(
            '<style>',
            '    h1 { color: var(--text, var(--alert, green)); }',
            '</style>',
            '<h1>CSS <strong>variables</strong>!</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(140, 255, 140)');
    });

    it('should not freeze on cyclic references', () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root {',
            '        --text: var(--text);',
            '    }',
            '    h1 { color: var(--text); }',
            '</style>',
            '<h1>CSS <strong>variables</strong>!</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(255, 255, 255)');
    });

    it('should not freeze on nested cyclic references', () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root {',
            '        --alert: var(--text);',
            '        --text: var(--alert);',
            '    }',
            '    h1 { color: var(--text); }',
            '</style>',
            '<h1>CSS <strong>variables</strong>!</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(255, 255, 255)');
    });

    it('should react on variable change', async () => {
        container.innerHTML = multiline(
            '<style id="variables">',
            '    :root {',
            '        --text: red;',
            '    }',
            '</style>',
            '<style>',
            '    h1 { color: var(--text); }',
            '</style>',
            '<h1>CSS <strong>variables</strong>!</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(255, 26, 26)');

        const styleElement = document.getElementById('variables') as HTMLStyleElement;
        styleElement.textContent = ':root { --text: green; }';
        await timeout(0);
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(140, 255, 140)');
    });

    it('should use <html> element variables', async () => {
        document.documentElement.setAttribute('style', '--text: red;');
        container.innerHTML = multiline(
            '<style>',
            '    h1 { color: var(--text); }',
            '</style>',
            '<h1>CSS <strong>variables</strong>!</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(255, 26, 26)');

        document.documentElement.setAttribute('style', '--text: green;');
        await timeout(0);
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(140, 255, 140)');
    });

    it('should consider variable selector', () => {
        container.innerHTML = multiline(
            '<style>',
            '    .red {',
            '        --text: red;',
            '    }',
            '    .green {',
            '        --text: green;',
            '    }',
            '    h1 { color: var(--text); }',
            '</style>',
            '<h1 class="red">Red CSS variable</h1>',
            '<h1 class="green">Green CSS variable</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('.red')!).color).toBe('rgb(255, 26, 26)');
        expect(getComputedStyle(container.querySelector('.green')!).color).toBe('rgb(140, 255, 140)');
    });

    it('should handle internal conversion of hex to RGB', async () => {
        container.innerHTML = multiline(
            '<style>',
            '   :root {',
            '       --bg: #fff;',
            '       --text: #000;',
            '   }',
            '</style>',
            '<style>',
            '   h1 {',
            '       background: var(--bg);',
            '       color: var(--text);',
            '   }',
            '</style>',
            '<h1>Dark <strong>Theme</strong>!</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(255, 255, 255)');
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgb(0, 0, 0)');
    });

    it('should handle variables inside color values (constructed colors)', async () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root {',
            '        --bg: 255, 255, 255;',
            '        --text: 0, 0, 0;',
            '    }',
            '</style>',
            '<style>',
            '    h1 {',
            '        background: rgb(var(--bg));',
            '        color: rgb(var(--text));',
            '    }',
            '</style>',
            '<h1>Colors with variables inside</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(255, 255, 255)');
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgb(0, 0, 0)');
    });

    it('should use fallback when variable inside a color not found', async () => {
        container.innerHTML = multiline(
            '<style>',
            '    h1 {',
            '        background: rgb(var(--bg, 255, 0, 0));',
            '    }',
            '</style>',
            '<h1>Colors with variables inside</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgb(204, 0, 0)');
    });

    it('should use a light fallback of a low opacity when variables are undefined', () => {
        container.innerHTML = multiline(
            '<style>',
            '    h1 { background: var(--none, rgba(255, 255, 255, 0.4)); }',
            '    h2 { background: var(--none, var(--none, rgba(255, 255, 255, 0.4))); }',
            '    h3 { background: rgba(255, 255, 255, 0.4); }',
            '</style>',
            '<h1>Fallback</h1><h2>Nested fallback</h2><h3>Color</h3>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        const [h1, h2, h3] = ['h1', 'h2', 'h3'].map((tag) => getComputedStyle(container.querySelector(tag)!).backgroundColor);
        expect(h3).not.toBe('rgba(255, 255, 255, 0.4)');
        expect(h1).toBe(h3);
        expect(h2).toBe(h3);
    });

    it('should inspect fallback when variable is undefined', () => {
        container.innerHTML = multiline(
            '<style>',
            '    h1 {',
            '        --bg: var(--undefined-var, red);',
            '        background: var(--bg);',
            '    }',
            '</style>',
            '<h1>Colors with variables inside</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgb(204, 0, 0)');
    });

    it('should handle variables in constructed colors that refer to other vars', async () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root {',
            '        --v255: 255;',
            '        --red: var(--v255), 0, 0;',
            '        --bg: var(--unknown, var(--red));',
            '        --text: var(--red);',
            '    }',
            '</style>',
            '<style>',
            '    h1 {',
            '        background: rgb(var(--bg));',
            '        color: rgb(var(--text));',
            '    }',
            '</style>',
            '<h1>Colors with variables inside</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(255, 26, 26)');
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgb(204, 0, 0)');
    });

    it('should handle variables that refer to constructed colors', async () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root {',
            '        --red: 255, 0, 0;',
            '        --blue: 0, 0, 255;',
            '        --rgb-blue: rgb(var(--blue));',
            '        --bg: rgb(var(--red));',
            '        --text: var(--rgb-blue);',
            '    }',
            '</style>',
            '<style>',
            '    h1 {',
            '        background: var(--bg);',
            '        color: var(--text);',
            '    }',
            '</style>',
            '<h1>Colors with variables inside</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgb(204, 0, 0)');
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(51, 125, 255)');
    });

    it('should handle variables that refer to constructed colors asynchronously', async () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root {',
            '        --red: 255, 0, 0;',
            '        --bg: rgb(var(--red));',
            '    }',
            '    h1 {',
            '        color: var(--text);',
            '    }',
            '</style>',
            '<h1>Colors with variables inside</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        const anotherStyle = document.createElement('style');
        anotherStyle.textContent = multiline(
            ':root {',
            '    --blue: 0, 0, 255;',
            '    --rgb-blue: rgb(var(--blue));',
            '    --text: var(--rgb-blue);',
            '}',
            'h1 {',
            '    background: var(--bg);',
            '}',
        );
        container.append(anotherStyle);
        await timeout(0);
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgb(204, 0, 0)');
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(51, 125, 255)');
    });

    it('should modify colors of other color spaces that contain variables', () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root {',
            '        --main: oklch(0.6 0.2 30);',
            '        --lightness: 0.1;',
            '        --dark: oklch(from var(--main) calc(abs(0 - var(--lightness))) c h);',
            '    }',
            '    h1 {',
            '        background: oklch(from var(--main) 0.9 0.08 h);',
            '        border: 1px solid var(--dark);',
            '        color: var(--dark);',
            '    }',
            '    h1 strong {',
            '        color: lch(var(--lightness) 0 0);',
            '    }',
            '    .green {',
            '        --main: oklch(0.6 0.2 145);',
            '    }',
            '</style>',
            '<h1>Colors with <strong>variables</strong> inside</h1>',
            '<h1 class="green">Colors with variables inside</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        const getHSL = (selector: string, property: 'backgroundColor' | 'borderTopColor' | 'color') => {
            return rgbToHSL(parse(getComputedStyle(container.querySelector(selector)!)[property])!);
        };
        const redBg = getHSL('h1', 'backgroundColor');
        expect(redBg.l).toBeLessThan(0.2);
        expect(redBg.h).toBeLessThan(30);
        const greenBg = getHSL('.green', 'backgroundColor');
        expect(greenBg.l).toBeLessThan(0.2);
        expect(greenBg.h).toBeGreaterThan(90);
        expect(greenBg.h).toBeLessThan(150);
        expect(getHSL('h1', 'color').l).toBeGreaterThan(0.9);
        expect(getHSL('h1 strong', 'color').l).toBeGreaterThan(0.95);
        expect(getHSL('h1', 'borderTopColor').l).toBeCloseTo(0.5, 1);
    });

    it('should update colors that the browser computes when only the colors of the theme change', () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root { --text: oklch(0.6 0.2 30); }',
            '    h1 { color: oklch(from var(--text) 0 0 h); }',
            '</style>',
            '<h1>Colors with variables inside</h1>',
        );
        const fixes: DynamicThemeFix[] = [{
            url: ['*'],
            invert: [],
            css: '',
            ignoreInlineStyle: [],
            ignoreImageAnalysis: [],
            ignoreCSSUrl: [],
            disableStyleSheetsProxy: false,
            disableCustomElementRegistryProxy: false,
        }];
        const getLightness = () => rgbToHSL(parse(getComputedStyle(container.querySelector('h1')!).color)!).l;
        createOrUpdateDynamicTheme(theme, fixes, false);
        expect(getLightness()).toBeCloseTo(1, 1);
        createOrUpdateDynamicTheme({...theme, brightness: 50}, fixes, false);
        expect(getLightness()).toBeCloseTo(0.5, 1);
    });

    it('should modify adjacent colors that contain variables', () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root { --bg: white; --lightness: 1; }',
            '    h1 { background: linear-gradient(var(--bg),OKLCH(var(--lightness) 0 0),oklch(var(--lightness) 0 0)); }',
            '</style>',
            '<h1>Colors with variables inside</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        const {backgroundImage} = getComputedStyle(container.querySelector('h1')!);
        expect(backgroundImage).toContain('gradient');
        expect(backgroundImage).not.toContain('oklch');
    });

    it('should keep positions right after colors in minified gradients', () => {
        container.innerHTML = multiline(
            '<style>',
            '    @property --position { syntax: "<length-percentage>"; inherits: false; initial-value: 10%; }',
            '    h1 { --from: white; --stops: var(--from)var(--position),var(--from)90%; background-image: linear-gradient(var(--stops)); }',
            '</style>',
            '<h1>Minified gradient</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        const {backgroundImage} = getComputedStyle(container.querySelector('h1')!);
        expect(backgroundImage).toBe('linear-gradient(rgb(0, 0, 0) 10%, rgb(0, 0, 0) 90%)');
    });

    it('should keep gradients and shadows that use initial values of @property', () => {
        container.innerHTML = multiline(
            '<style>',
            '    @property --position { syntax: "<length-percentage>"; inherits: false; initial-value: 10%; }',
            '    @property --offset { syntax: "<length>"; inherits: false; initial-value: 0; }',
            '    @property --shadow { syntax: "*"; inherits: false; initial-value: 0 0 transparent; }',
            '    h1 { --from: white; --stops: var(--from) var(--position), var(--from) 90%; background-image: linear-gradient(var(--stops)); }',
            '    h2 { --ring: 0 0 0 calc(1px + var(--offset)) white; box-shadow: var(--shadow), var(--ring); }',
            '</style>',
            '<h1>Gradient</h1>',
            '<h2>Shadow</h2>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).backgroundImage).toBe('linear-gradient(rgb(0, 0, 0) 10%, rgb(0, 0, 0) 90%)');
        expect(getComputedStyle(container.querySelector('h2')!).boxShadow).toContain('0px 0px 0px 1px');
    });

    it('should modify initial colors of @property', () => {
        container.innerHTML = multiline(
            '<style>',
            '    @property --bg { syntax: "<color>"; inherits: false; initial-value: white; }',
            '    @property --text { syntax: "*"; inherits: true; initial-value: black; }',
            '    @property --line { syntax: "<color>"; inherits: false; initial-value: red; }',
            '    h1 { background: var(--bg); border: 1px solid var(--line); color: var(--text); }',
            '</style>',
            '<h1>Initial colors</h1>',
        );
        const fixes = [{url: ['*'], css: ''}] as DynamicThemeFix[];
        createOrUpdateDynamicTheme(theme, fixes, false);
        const h1Style = getComputedStyle(container.querySelector('h1')!);
        expect(h1Style.backgroundColor).toBe('rgb(0, 0, 0)');
        expect(h1Style.color).toBe('rgb(255, 255, 255)');
        expect(h1Style.borderTopColor).toBe('rgb(179, 0, 0)');

        // Only updates the colors
        createOrUpdateDynamicTheme({...theme, darkSchemeBackgroundColor: 'rgb(0, 0, 50)'}, fixes, false);
        expect(h1Style.backgroundColor).toBe('rgb(0, 0, 50)');
        removeDynamicTheme();
        expect(h1Style.backgroundColor).toBe('rgb(255, 255, 255)');
    });

    it('should not inherit modified variables when @property forbids it', () => {
        container.innerHTML = multiline(
            '<style>',
            '    @property --own { syntax: "*"; inherits: false; }',
            '    @property --shared { syntax: "*"; inherits: true; }',
            '    div { --own: 0 0 0 1px red; --shared: 0 0 0 2px red; }',
            '    h1 { box-shadow: var(--own); }',
            '    h2 { box-shadow: var(--shared); }',
            '</style>',
            '<div><h1>Own</h1><h2>Shared</h2></div>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).boxShadow).toBe('none');
        expect(getComputedStyle(container.querySelector('h2')!).boxShadow).toContain('0px 0px 0px 2px');
    });

    it('should handle @property that is added later', async () => {
        container.innerHTML = multiline(
            '<style>',
            '    h1 { --stops: var(--from) var(--position), white 90%; background-image: linear-gradient(var(--stops)); }',
            '    h2 { --to: white; background-image: linear-gradient(var(--to) var(--position), var(--to)); }',
            '</style>',
            '<h1>Gradient</h1>',
            '<h2>Position</h2>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        const h1Style = getComputedStyle(container.querySelector('h1')!);
        expect(h1Style.backgroundImage).toBe('none');
        const style = document.createElement('style');
        style.textContent = multiline(
            '@property --from { syntax: "<color>"; inherits: false; initial-value: white; }',
            '@property --position { syntax: "<length-percentage>"; inherits: false; initial-value: 10%; }',
        );
        container.append(style);
        await timeout(50);
        expect(h1Style.backgroundImage).toContain('linear-gradient(rgb(0, 0, 0) 10%, ');
        expect(getComputedStyle(container.querySelector('h2')!).backgroundImage).toBe('linear-gradient(rgb(0, 0, 0) 10%, rgb(0, 0, 0))');
    });

    it('should not wait for the types of angles and lengths in gradients', () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root { --angle: 45deg; --position: 10%; --empty: ; --color: white; }',
            '    h1 { background-image: linear-gradient(var(--angle), var(--color)var(--position), var(--color) var(--empty)); }',
            '</style>',
            '<h1>Gradient</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).backgroundImage).toBe('linear-gradient(45deg, rgb(0, 0, 0) 10%, rgb(0, 0, 0))');
    });

    it('should keep empty fallbacks of variables', () => {
        container.innerHTML = multiline(
            '<style>',
            '    h1 { --ring: var(--inset,) 0 0 0 1px white; box-shadow: var(--ring); }',
            '</style>',
            '<h1>Shadow</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).boxShadow).toContain('0px 0px 0px 1px');
    });

    it('should keep animating gradients with @property', () => {
        container.innerHTML = multiline(
            '<style>',
            '    @property --angle { syntax: "<angle> | <number>"; inherits: false; initial-value: 0deg; }',
            '    @keyframes rotate { to { --angle: 90deg; } }',
            '    :root { --from: white; }',
            '    h1, h2 { animation: rotate 1s linear -0.5s paused; }',
            '    h1 { background-image: conic-gradient(from var(--angle), var(--from), var(--from)); }',
            '    h2 { --gradient: conic-gradient(from var(--angle), var(--from), var(--from)); background-image: var(--gradient); }',
            '</style>',
            '<h1>Gradient</h1>',
            '<h2>Gradient in a variable</h2>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        const expected = 'conic-gradient(from 45deg, rgb(0, 0, 0), rgb(0, 0, 0))';
        expect(getComputedStyle(container.querySelector('h1')!).backgroundImage).toBe(expected);
        expect(getComputedStyle(container.querySelector('h2')!).backgroundImage).toBe(expected);
    });

    it('should modify variables right after other ones', () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root { --lengths: 0 0 3px; --shadow-color: white; }',
            '    h1 { box-shadow: var(--lengths)var(--shadow-color); }',
            '</style>',
            '<h1>Minified shadow</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).boxShadow).toBe('rgb(0, 0, 0) 0px 0px 3px 0px');
    });

    it('should keep the separators of raw colors', () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root { --spaces: 255 255 255; --commas: 255, 255, 255; }',
            '    h1 { background-color: rgb(var(--spaces) / 0.5); }',
            '    h2 { background-color: rgba(var(--commas), 0.5); }',
            '</style>',
            '<h1>Spaces</h1>',
            '<h2>Commas</h2>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgba(0, 0, 0, 0.5)');
        expect(getComputedStyle(container.querySelector('h2')!).backgroundColor).toBe('rgba(0, 0, 0, 0.5)');
    });

    it('should handle gradients in variables that depend on other variables', () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root { --from: white; --gradient: linear-gradient(var(--from), var(--from)); }',
            '    h1 { background-image: var(--gradient); }',
            '    h2 { --gradients: var(--gradient), linear-gradient(white, white); background-image: var(--gradients); }',
            '    h3 { --gradients: var(--unknown, linear-gradient(white, white)), linear-gradient(white, white); background-image: var(--gradients); }',
            '</style>',
            '<h1>Color</h1>',
            '<h2>Image</h2>',
            '<h3>Image in a fallback</h3>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        const gradient = 'linear-gradient(rgb(0, 0, 0), rgb(0, 0, 0))';
        expect(getComputedStyle(container.querySelector('h1')!).backgroundImage).toBe(gradient);
        expect(getComputedStyle(container.querySelector('h2')!).backgroundImage).toBe(`${gradient}, ${gradient}`);
        expect(getComputedStyle(container.querySelector('h3')!).backgroundImage).toBe(`${gradient}, ${gradient}`);
    });

    it('should modify variables that have images and colors as values', () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root { --gradient: conic-gradient(white, white); --alias: var(--gradient); --alias-of-alias: var(--alias); --color: white; }',
            '    h1 { --gradients: var(--alias), var(--gradient); background-image: var(--gradients); }',
            '    h2 { background-image: var(--alias-of-alias); }',
            '    h3 { box-shadow: 0 0 1px var(--color); }',
            '    h4 { --color: linear-gradient(white, white), white; background: var(--color); }',
            '</style>',
            '<h1>Aliases</h1>',
            '<h2>Alias of an alias</h2>',
            '<h4>Images and colors</h4>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        const gradient = 'conic-gradient(rgb(0, 0, 0), rgb(0, 0, 0))';
        expect(getComputedStyle(container.querySelector('h1')!).backgroundImage).toBe(`${gradient}, ${gradient}`);
        expect(getComputedStyle(container.querySelector('h2')!).backgroundImage).toBe(gradient);
        const h4Style = getComputedStyle(container.querySelector('h4')!);
        expect(h4Style.backgroundImage).toContain('linear-gradient(rgb(0, 0, 0), rgb(0, 0, 0))');
        expect(h4Style.backgroundColor).toBe('rgb(0, 0, 0)');
    });

    it('should modify each color in the value of a variable', () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root { --white: 255 255 255; --start: 10%; --end: 90%; }',
            '    h1 { --from: white var(--start); --to: rgb(var(--white)) var(--end); --stops: var(--from), rgb(255 255 255) 50%, var(--to); }',
            '    h1 { background-image: linear-gradient(var(--stops)); }',
            '    h2 { --a: white; --b: white; --c: white; --stops: var(--a), var(--b), var(--c); }',
            '    h2 { background-image: linear-gradient(var(--stops)); }',
            '    h3 { --line: 1px solid white; --shadow: 0 0 1px white, 0 0 2px white; border: var(--line); box-shadow: var(--shadow); }',
            '</style>',
            '<h1>Colors and positions</h1>',
            '<h2>Three colors</h2>',
            '<h3>Border and shadow</h3>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).backgroundImage).toBe('linear-gradient(rgb(0, 0, 0) 10%, rgb(0, 0, 0) 50%, rgb(0, 0, 0) 90%)');
        expect(getComputedStyle(container.querySelector('h2')!).backgroundImage).toBe('linear-gradient(rgb(0, 0, 0), rgb(0, 0, 0), rgb(0, 0, 0))');
        const h3Style = getComputedStyle(container.querySelector('h3')!);
        expect(h3Style.borderTopColor).not.toBe('rgb(255, 255, 255)');
        expect(h3Style.boxShadow).toBe('rgb(0, 0, 0) 0px 0px 1px 0px, rgb(0, 0, 0) 0px 0px 2px 0px');
    });

    it('should modify colors with variables in longer values', () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root { --white: 0 0% 100%; }',
            '    h1 { border: 1px solid hsl(var(--white)); background-image: linear-gradient(hsl(var(--white)), hsl(var(--white))); }',
            '    h2 { --shadow: 0 0 1px rgb(255 255 255 / var(--alpha)); box-shadow: var(--shadow); --alpha: 0.5; }',
            '    h3 { box-shadow: rgb(255 255 255) 0 0 var(--blur); --blur: 1px; --alpha: 1; }',
            '</style>',
            '<h1>Border and gradient</h1>',
            '<h2>Shadow in a variable</h2>',
            '<h3>Shadow that starts with a color</h3>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        const h1Style = getComputedStyle(container.querySelector('h1')!);
        expect(h1Style.borderTopStyle).toBe('solid');
        expect(rgbToHSL(parse(h1Style.borderTopColor)!).l).toBeCloseTo(0.2, 1);
        const stop = h1Style.backgroundImage.match(/^linear-gradient\((.*), \1\)$/)![1];
        expect(rgbToHSL(parse(stop)!).l).toBe(0);
        const shadowColor = parse(getComputedStyle(container.querySelector('h2')!).boxShadow.replace(' 0px 0px 1px 0px', ''))!;
        expect(shadowColor.a).toBeCloseTo(0.5, 1);
        expect(rgbToHSL(shadowColor).l).toBeLessThan(0.1);
        expect(getComputedStyle(container.querySelector('h3')!).boxShadow).toBe('rgb(0, 0, 0) 0px 0px 1px 0px');
    });

    it('should handle empty variables', () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root { --inset: ; --position: ; --if-light: initial; --if-dark: ; }',
            '    h1 { --ring: var(--inset) 0 0 0 1px white; box-shadow: var(--ring); }',
            '    h2 { --from: white var(--position); background-image: linear-gradient(var(--from), var(--from)); }',
            '    h3 { --bg: var(--if-light, white) var(--if-dark, red); background-color: var(--bg); }',
            '</style>',
            '<h1>Shadow</h1>',
            '<h2>Gradient</h2>',
            '<h3>Light or dark</h3>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).boxShadow).toBe('rgb(0, 0, 0) 0px 0px 0px 1px');
        expect(getComputedStyle(container.querySelector('h2')!).backgroundImage).toBe('linear-gradient(rgb(0, 0, 0), rgb(0, 0, 0))');
        expect(getComputedStyle(container.querySelector('h3')!).backgroundColor).toBe('rgb(0, 0, 0)');
    });

    it('should find colors and images after other values of the same variable', () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root { --bg: ; --image: none; --channels: 0 0% 100%; }',
            '    h1 { --bg: white; background: var(--bg); }',
            '    h2 { --image: linear-gradient(white, white); background: var(--image); }',
            '    h3 { background: hsl(var(--channels)); }',
            '    h4 { --channels: ; }',
            '</style>',
            '<h1>Color</h1>',
            '<h2>Image</h2>',
            '<h3>Channels</h3>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgb(0, 0, 0)');
        expect(getComputedStyle(container.querySelector('h2')!).backgroundImage).toBe('linear-gradient(rgb(0, 0, 0), rgb(0, 0, 0))');
        expect(getComputedStyle(container.querySelector('h3')!).backgroundColor).toBe('rgb(0, 0, 0)');
    });

    it('should modify colors that contain variables in fallbacks', () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root { --lightness: 1; --surface: var(--unknown, oklch(var(--lightness) 0 0)); }',
            '    h1 { background: var(--surface); }',
            '    h1 strong { background: var(--unknown, oklch(var(--lightness) 0 0)); }',
            '</style>',
            '<h1>Colors with <strong>variables</strong> inside</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(rgbToHSL(parse(getComputedStyle(container.querySelector('h1')!).backgroundColor)!).l).toBeLessThan(0.1);
        expect(rgbToHSL(parse(getComputedStyle(container.querySelector('h1 strong')!).backgroundColor)!).l).toBeLessThan(0.1);
    });

    it('should give white the tint of the theme and keep light overlays visible when the color contains a variable', () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root { --white: 1 0 0; --bg: white; --opacity: 0.1; }',
            '    h1 { background: oklch(var(--white)); }',
            '    h1 strong { background: oklch(var(--white) / var(--opacity)); border: 1px solid oklch(from var(--bg) l c h / 0.1); }',
            '</style>',
            '<h1>Colors with <strong>variables</strong> inside</h1>',
        );
        createOrUpdateDynamicTheme({...theme, darkSchemeBackgroundColor: '#1b1a2f'}, null, false);
        const h1 = parse(getComputedStyle(container.querySelector('h1')!).backgroundColor)!;
        expect(Math.abs(h1.r - 0x1b)).toBeLessThan(2);
        expect(Math.abs(h1.g - 0x1a)).toBeLessThan(2);
        expect(Math.abs(h1.b - 0x2f)).toBeLessThan(2);
        const strongStyle = getComputedStyle(container.querySelector('h1 strong')!);
        const overlay = parse(strongStyle.backgroundColor)!;
        expect(overlay.a).toBeCloseTo(0.1, 1);
        expect(rgbToHSL(overlay).l).toBeGreaterThan(0.9);
        expect(rgbToHSL(parse(strongStyle.borderTopColor)!).l).toBeGreaterThan(0.9);
    });

    it('should handle variables that are both contructed and usual colors', async () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root {',
            '        --red: 255, 0, 0;',
            '        --bg: green;',
            '    }',
            '    h1 {',
            '        --bg: rgb(var(--red));',
            '        background: var(--bg)',
            '    }',
            '</style>',
            '<h1>Colors with variables inside</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgb(204, 0, 0)');
    });

    it('should handle cyclic references in constructed colors', async () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root {',
            '        --bg: var(--text);',
            '        --text: var(--bg);',
            '    }',
            '</style>',
            '<style>',
            '    h1 {',
            '        background: rgb(var(--bg));',
            '        color: rgb(var(--text));',
            '    }',
            '</style>',
            '<h1>Colors with variables inside</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(255, 255, 255)');
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgb(0, 0, 0)');
    });

    it('should handle variables inside border color values', async () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root {',
            '        --red: 255, 0, 0;',
            '    }',
            '</style>',
            '<style>',
            '    h1 {',
            '        border: 1px solid rgb(var(--red));',
            '    }',
            '</style>',
            '<h1>Colors with variables inside</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        const elementStyle = getComputedStyle(container.querySelector('h1')!);
        if (isFirefox) {
            expect(elementStyle.borderTopColor).toBe('rgb(179, 0, 0)');
            expect(elementStyle.borderRightColor).toBe('rgb(179, 0, 0)');
            expect(elementStyle.borderBottomColor).toBe('rgb(179, 0, 0)');
            expect(elementStyle.borderLeftColor).toBe('rgb(179, 0, 0)');
        } else {
            expect(elementStyle.borderColor).toBe('rgb(179, 0, 0)');
        }
    });

    it('should handle media variables', () => {
        container.innerHTML = multiline(
            '<style>',
            '    @media screen and (min-width: 2px) {',
            '        .red {',
            '            --text: red;',
            '        }',
            '        .orange {',
            '            --text: orange',
            '        }',
            '    }',
            '    @media screen and (min-width: 2000000px) {',
            '        .green {',
            '            --text: green;',
            '        }',
            '    }',
            '    h1 { color: var(--text); }',
            '</style>',
            '<h1 class="red">Red CSS variable</h1>',
            '<h1 class="green">Green CSS variable</h1>',
            '<h1 class="orange">Orange CSS variable</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container).backgroundColor).toBe('rgb(0, 0, 0)');
        expect(getComputedStyle(container.querySelector('.red')!).color).toBe('rgb(255, 26, 26)');
        expect(getComputedStyle(container.querySelector('.green')!).color).toBe('rgb(255, 255, 255)');
        expect(getComputedStyle(container.querySelector('.orange')!).color).toBe('rgb(255, 174, 26)');
    });

    it('should handle nested variables', () => {
        container.innerHTML = multiline(
            '<style>',
            '    @media screen and (min-width: 2px) {',
            '        @media screen and (min-width: 3px) {',
            '            .red {',
            '                --text: red;',
            '            }',
            '        }',
            '    }',
            '    @media screen and (min-width: 2px) {',
            '        @media screen and (min-width: 2000000px) {',
            '            .green {',
            '                --text: green;',
            '            }',
            '        }',
            '    }',
            '    @media screen and (min-width: 2000000px) {',
            '        @media screen and (min-width: 2px) {',
            '            .orange {',
            '                --text: orange;',
            '            }',
            '        }',
            '    }',
            '    h1 {',
            '        color: var(--text);',
            '    }',
            '</style>',
            '<h1 class="red">Red CSS variable</h1>',
            '<h1 class="green">Green CSS variable</h1>',
            '<h1 class="orange">Orange CSS variable</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container).backgroundColor).toBe('rgb(0, 0, 0)');
        expect(getComputedStyle(container.querySelector('.red')!).color).toBe('rgb(255, 26, 26)');
        expect(getComputedStyle(container.querySelector('.green')!).color).toBe('rgb(255, 255, 255)');
        expect(getComputedStyle(container.querySelector('.orange')!).color).toBe('rgb(255, 255, 255)');
    });

    it('should handle media with the same selectors', () => {
        container.innerHTML = multiline(
            '<style>',
            '    @media screen and (min-width: 2px) {',
            '        h1 {',
            '            --text: green;',
            '        }',
            '    }',
            '    @media screen and (max-width: 2px) {',
            '        h1 {',
            '            --text: red;',
            '        }',
            '    }',
            '    h1 { color: var(--text); }',
            '</style>',
            '<h1>Media with same selectors</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(140, 255, 140)');
    });

    it('should preserve media after change', () => {
        container.innerHTML = multiline(
            '<style>',
            '    @media screen and (min-width: 2px) {',
            '        /* This media should be used */',
            '        h1 {',
            '            --text: green;',
            '        }',
            '    }',
            '    @media screen and (max-width: 2px) {',
            '        /* This media should not be used */',
            '        h1 {',
            '            --text: red;',
            '        }',
            '    }',
            '    h1 { color: var(--text); }',
            '</style>',
            '<h1>Media after change</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(140, 255, 140)');

        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(140, 255, 140)');
    });

    it('should handle same selector with different variables', () => {
        container.innerHTML = multiline(
            '<style>',
            '    @media screen and (min-width: 2px) {',
            '        h1 {',
            '            --text: green;',
            '        }',
            '        h1 {',
            '            --bg: red;',
            '        }',
            '    }',
            '    h1 { color: var(--text); background-color: var(--bg); }',
            '</style>',
            '<h1>Media with same selectors</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(140, 255, 140)');
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgb(204, 0, 0)');
    });

    it('should properly modify variables in light mode', () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root {',
            '        --bg: white;',
            '        --text: black;',
            '    }',
            '    h1 {',
            '        background: var(--bg);',
            '        color: var(--text);',
            '    }',
            '</style>',
            '<h1>Light scheme</h1>',
        );
        const lightTheme = {...theme, mode: 0, lightSchemeBackgroundColor: '#dddddd', lightSchemeTextColor: '#222222'};
        createOrUpdateDynamicTheme(lightTheme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgb(221, 221, 221)');
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(34, 34, 34)');
    });

    it('should handle variables inside values', () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root {',
            '        --border-color: #ff0000;',
            '        --text: green;',
            '    }',
            '    h1 {',
            '        border-bottom: 2px solid var(--border-color);',
            '        color: var(--text);',
            '    }',
            '</style>',
            '<h1>Border with variable</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).borderBottomColor).toBe('rgb(179, 0, 0)');
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(140, 255, 140)');
    });

    it('should keep variables that are not colors in border styles and sizes', () => {
        container.innerHTML = multiline(
            '<style>',
            '    @property --border-style {',
            '        syntax: "*";',
            '        inherits: false;',
            '        initial-value: solid;',
            '    }',
            '    :root {',
            '        --border-color: #ff0000;',
            '        --width: 3px;',
            '    }',
            '    h1 {',
            '        border-bottom-style: var(--border-style);',
            '        border-bottom-width: 1px;',
            '    }',
            '    h2 {',
            '        border: 1px solid var(--border-color);',
            '    }',
            '    h2 {',
            '        border-bottom-width: var(--width);',
            '    }',
            '    h2 {',
            '        border-top-left-radius: var(--width);',
            '    }',
            '    h2 {',
            '        border-radius: 0;',
            '    }',
            '</style>',
            '<h1>Style with variable</h1>',
            '<h2>Width with variable</h2>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        const h1Style = getComputedStyle(container.querySelector('h1')!);
        expect(h1Style.borderBottomStyle).toBe('solid');
        expect(h1Style.borderBottomWidth).toBe('1px');
        const h2Style = getComputedStyle(container.querySelector('h2')!);
        expect(h2Style.borderBottomColor).toBe('rgb(179, 0, 0)');
        expect(h2Style.borderTopWidth).toBe('1px');
        expect(h2Style.borderBottomWidth).toBe('3px');
        expect(h2Style.borderTopLeftRadius).toBe('0px');
    });

    it('should handle variables that have variables inside', () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root {',
            '        --dark-red: #ff0000;',
            '        --border: 2px solid var(--dark-red);',
            '        --text: green;',
            '    }',
            '    h1 {',
            '        border: var(--border);',
            '        color: var(--text);',
            '    }',
            '</style>',
            '<h1>Border with variable</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).borderTopColor).toBe('rgb(179, 0, 0)');
        expect(getComputedStyle(container.querySelector('h1')!).borderBottomColor).toBe('rgb(179, 0, 0)');
        expect(getComputedStyle(container.querySelector('h1')!).borderLeftColor).toBe('rgb(179, 0, 0)');
        expect(getComputedStyle(container.querySelector('h1')!).borderRightColor).toBe('rgb(179, 0, 0)');
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(140, 255, 140)');
    });

    it('should handle border color variables', () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root {',
            '        --border-color: green;',
            '    }',
            '    h1 {',
            '        border: 1px solid;',
            '        border-color: var(--border-color);',
            '    }',
            '</style>',
            '<h1>Border color with variable</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        const elementStyle = getComputedStyle(container.querySelector('h1')!);
        if (isFirefox) {
            expect(elementStyle.borderTopColor).toBe('rgb(0, 217, 0)');
            expect(elementStyle.borderRightColor).toBe('rgb(0, 217, 0)');
            expect(elementStyle.borderBottomColor).toBe('rgb(0, 217, 0)');
            expect(elementStyle.borderLeftColor).toBe('rgb(0, 217, 0)');
        } else {
            expect(elementStyle.borderColor).toBe('rgb(0, 217, 0)');
        }
    });

    it('should handle variables with gradients', () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root {',
            '        --text: red;',
            '        --gradient: linear-gradient(red, white);',
            '        --bg: green;',
            '    }',
            '    h1 {',
            '        color: var(--text);',
            '        background-color: var(--bg);',
            '        background-image: var(--gradient);',
            '    }',
            '    h2 {',
            '        background: var(--gradient);',
            '    }',
            '</style>',
            '<h1>Weow Gradients</h1>',
            '<h2>Gradient 2</h2>'
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(255, 26, 26)');
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgb(0, 102, 0)');
        expect(getComputedStyle(container.querySelector('h1')!).backgroundImage).toBe('linear-gradient(rgb(204, 0, 0), rgb(0, 0, 0))');
        expect(getComputedStyle(container.querySelector('h2')!).backgroundImage).toBe('linear-gradient(rgb(204, 0, 0), rgb(0, 0, 0))');
    });

    it('should rebuild a rule once when several of its async values arrive together', async () => {
        container.innerHTML = multiline(
            '<style class="test-style">',
            '    .box {',
            '        background: var(--bg);',
            '        background-image: var(--image);',
            '    }',
            '</style>',
            '<div class="box">Box</div>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        await timeout(50);
        const syncStyle = container.querySelector('.test-style')!.nextElementSibling as HTMLStyleElement;
        expect(syncStyle.classList.contains('darkreader--sync')).toBeTrue();
        const sheet = syncStyle.sheet!;
        let insertCount = 0;
        const insertRule = sheet.insertRule;
        sheet.insertRule = function (...args: [string, number?]) {
            insertCount++;
            return insertRule.apply(this, args);
        };

        const varsStyle = document.createElement('style');
        varsStyle.textContent = ':root { --bg: green; --image: linear-gradient(white, white); }';
        container.append(varsStyle);
        await waitForEvent('__darkreader__test__asyncQueueComplete');
        await timeout(50);
        expect(insertCount).toBe(1);
        const box = container.querySelector('.box')!;
        expect(getComputedStyle(box).backgroundColor).toBe('rgb(0, 102, 0)');
        expect(getComputedStyle(box).backgroundImage).toBe('linear-gradient(rgb(0, 0, 0), rgb(0, 0, 0))');
    });

    it('should rebuild the other rules when rebuilding a rule fails', async () => {
        container.innerHTML = multiline(
            '<style class="test-style">',
            '    .first { background: var(--bg); }',
            '    .second { background: var(--bg); }',
            '</style>',
            '<div class="first">First</div>',
            '<div class="second">Second</div>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        await timeout(50);
        const syncStyle = container.querySelector('.test-style')!.nextElementSibling as HTMLStyleElement;
        expect(syncStyle.classList.contains('darkreader--sync')).toBeTrue();
        const sheet = syncStyle.sheet!;
        const error = new Error('Failed to delete the rule');
        const deleteRule = sheet.deleteRule;
        sheet.deleteRule = () => {
            sheet.deleteRule = deleteRule;
            throw error;
        };

        await jasmine.spyOnGlobalErrorsAsync(async (globalErrorSpy) => {
            const varsStyle = document.createElement('style');
            varsStyle.textContent = ':root { --bg: green; }';
            container.append(varsStyle);
            await waitForEvent('__darkreader__test__asyncQueueComplete');
            await timeout(50);
            expect(globalErrorSpy).toHaveBeenCalledOnceWith(error);
        });
        expect(getComputedStyle(container.querySelector('.second')!).backgroundColor).toBe('rgb(0, 102, 0)');
    });

    it('should rebuild the right rules after the page deletes an override rule', async () => {
        container.innerHTML = multiline(
            '<style class="test-style">',
            '    .first { background: var(--bg); }',
            '    .second { background: var(--bg); }',
            '    .third { color: pink; }',
            '</style>',
            '<div class="first">First</div>',
            '<div class="second">Second</div>',
            '<div class="third">Third</div>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        await timeout(50);
        const syncStyle = container.querySelector('.test-style')!.nextElementSibling as HTMLStyleElement;
        expect(syncStyle.classList.contains('darkreader--sync')).toBeTrue();
        syncStyle.sheet!.deleteRule(0);

        const varsStyle = document.createElement('style');
        varsStyle.textContent = ':root { --bg: green; }';
        container.append(varsStyle);
        await waitForEvent('__darkreader__test__asyncQueueComplete');
        await timeout(50);
        expect(getComputedStyle(container.querySelector('.second')!).backgroundColor).toBe('rgb(0, 102, 0)');
        expect(getComputedStyle(container.querySelector('.third')!).color).toBe('rgb(255, 198, 208)');
    });

    it('should handle variables with gradients that have colors with variables', () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root {',
            '        --lightness: 1;',
            '        --gradient: linear-gradient(white 10% 20%, oklch(var(--lightness) 0 0) 50%, red);',
            '    }',
            '    h1 { background-image: var(--gradient); }',
            '</style>',
            '<h1>Gradient</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        const {backgroundImage} = getComputedStyle(container.querySelector('h1')!);
        expect(backgroundImage).toMatch(/^linear-gradient\(rgb\(0, 0, 0\)( 10%, rgb\(0, 0, 0\))? 20%, .* 50%, rgb\(204, 0, 0\)\)$/);
        expect(backgroundImage).not.toContain('oklch');
    });

    it('should handle variables with background images', async () => {
        const darkIcon = multiline(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" width="8" height="8">',
            '    <circle fill="black" cx="4" cy="4" r="3" />',
            '</svg>',
        );
        const redCross = multiline(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" width="8" height="8">',
            '    <path fill="red" d="M3,1 h2 v2 h2 v2 h-2 v2 h-2 v-2 h-2 v-2 h2 z" />',
            '</svg>',
        );
        container.innerHTML = multiline(
            '<style>',
            '    :root {',
            `        --icon: url("data:image/svg+xml;base64,${btoa(darkIcon)}");`,
            `        --red-cross: url("data:image/svg+xml;base64,${btoa(redCross)}");`,
            '        --bg: green;',
            '    }',
            '    .icon1 {',
            '        background-color: var(--bg);',
            '        background-image: var(--icon);',
            '        background-repeat: no-repeat;',
            '        background-size: 100%;',
            '        display: inline-block;',
            '        height: 1rem;',
            '        width: 1rem;',
            '    }',
            '    .icon2 {',
            '        background: no-repeat center/100% var(--icon);',
            '        display: inline-block;',
            '        height: 1rem;',
            '        width: 1rem;',
            '    }',
            '    .icon3 {',
            '        background: no-repeat center/100% var(--red-cross), no-repeat center/100% var(--icon);',
            '        display: inline-block;',
            '        height: 1rem;',
            '        width: 1rem;',
            '    }',
            '</style>',
            '<h1>',
            '    <i class="icon1"></i>',
            '    <i class="icon2"></i>',
            '    <i class="icon3"></i>',
            '    Icons',
            '</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        // The images can be ready in different frames
        while (getComputedStyle(container.querySelector('.icon3')!).backgroundImage === 'none') {
            await waitForEvent('__darkreader__test__asyncQueueComplete');
        }
        expect(getComputedStyle(container.querySelector('.icon1')!).backgroundImage).toMatch(/^url\("blob:.*"\)$/);
        expect(getComputedStyle(container.querySelector('.icon2')!).backgroundImage).toMatch(/^url\("blob:.*"\)$/);
        expect(getComputedStyle(container.querySelector('.icon3')!).backgroundImage).toMatch(/^url\("blob:.*"\), url\("blob:.*"\)$/);
    });

    it('should keep background image variables when their type changes', async () => {
        const darkIcon = multiline(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" width="8" height="8">',
            '    <circle fill="black" cx="4" cy="4" r="3" />',
            '</svg>',
        );
        container.innerHTML = multiline(
            '<style>',
            '    .icon {',
            `        --icon: url("data:image/svg+xml;base64,${btoa(darkIcon)}");`,
            '        background-image: var(--icon);',
            '        display: inline-block;',
            '        height: 1rem;',
            '        width: 1rem;',
            '    }',
            '</style>',
            '<h1><i class="icon"></i>Icon</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        await waitForEvent('__darkreader__test__asyncQueueComplete');
        expect(getComputedStyle(container.querySelector('.icon')!).backgroundImage).toMatch(/^url\("blob:.*"\)$/);

        const style = document.createElement('style');
        style.textContent = '.other { background-color: var(--icon); }';
        container.append(style);
        await timeout(500);
        expect(getComputedStyle(container.querySelector('.icon')!).backgroundImage).toMatch(/^url\("blob:.*"\)$/);
    });

    it('should handle variables with gradients and images', async () => {
        const darkIcon = multiline(
            '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" width="8" height="8">',
            '    <circle fill="black" cx="4" cy="4" r="3" />',
            '</svg>',
        );
        container.innerHTML = multiline(
            '<style>',
            '    :root {',
            `        --icon: url("data:image/svg+xml;base64,${btoa(darkIcon)}");`,
            '        --gradient: linear-gradient(red, white);',
            '    }',
            '    .icon {',
            '        background: no-repeat center/100% var(--icon), var(--gradient);',
            '        display: inline-block;',
            '        height: 1rem;',
            '        width: 1rem;',
            '    }',
            '</style>',
            '<h1><i class="icon"></i>Mixed background</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        await waitForEvent('__darkreader__test__asyncQueueComplete');
        expect(getComputedStyle(container.querySelector('.icon')!).backgroundImage).toMatch(/^url\("blob:.*"\), linear-gradient\(rgb\(204, 0, 0\), rgb\(0, 0, 0\)\)$/);
    });

    it('should handle asynchronous variable type resolution', async () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root {',
            '        --color1: red;',
            '        --color2: green;',
            '    }',
            '</style>',
            '<h1>Asynchronous variables</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgba(0, 0, 0, 0)');
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(255, 255, 255)');

        const anotherStyle = document.createElement('style');
        anotherStyle.textContent = multiline(
            'h1 {',
            '    background: var(--color2);',
            '    color: var(--color1);',
            '}',
        );
        container.append(anotherStyle);
        await timeout(0);
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgb(0, 102, 0)');
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(255, 26, 26)');
    });

    it('should handle async resolution of multiple variable types', async () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root {',
            '        --color: green;',
            '    }',
            '</style>',
            '<h1>Asynchronous variables with multiple types</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgba(0, 0, 0, 0)');
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(255, 255, 255)');

        const anotherStyle = document.createElement('style');
        anotherStyle.textContent = multiline(
            'h1 {',
            '    background: var(--color);',
            '    border: 1px solid var(--color);',
            '    color: var(--color);',
            '}',
        );
        container.append(anotherStyle);
        await timeout(0);
        const updatedStyle = getComputedStyle(container.querySelector('h1')!);
        expect(updatedStyle.backgroundColor).toBe('rgb(0, 102, 0)');
        expect(updatedStyle.color).toBe('rgb(140, 255, 140)');
        if (isFirefox) {
            expect(updatedStyle.borderTopColor).toBe('rgb(0, 217, 0)');
            expect(updatedStyle.borderRightColor).toBe('rgb(0, 217, 0)');
            expect(updatedStyle.borderBottomColor).toBe('rgb(0, 217, 0)');
            expect(updatedStyle.borderLeftColor).toBe('rgb(0, 217, 0)');
        } else {
            expect(updatedStyle.borderColor).toBe('rgb(0, 217, 0)');
        }
    });

    it('should handle variable type resolution when style changed', async () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root {',
            '        --color1: yellow;',
            '        --color2: blue;',
            '    }',
            '</style>',
            '<h1>Asynchronous variables</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgba(0, 0, 0, 0)');
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(255, 255, 255)');

        const styleEl = container.querySelector('style')!;
        styleEl.textContent = multiline(
            ':root {',
            '    --color1: red;',
            '    --color2: green;',
            '    --color3: blue;',
            '}',
        );
        await timeout(0);

        const anotherStyle = document.createElement('style');
        anotherStyle.textContent = multiline(
            'h1 {',
            '    background: var(--color2);',
            '    color: var(--color1);',
            '}',
        );
        container.append(anotherStyle);
        await timeout(0);
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgb(0, 102, 0)');
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(255, 26, 26)');
    });

    it('should handle variable type change', async () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root {',
            '        --color: green;',
            '    }',
            '    h1 {',
            '        background: var(--color);',
            '    }',
            '</style>',
            '<h1>Asynchronous variables</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgb(0, 102, 0)');
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(255, 255, 255)');

        const anotherStyle = document.createElement('style');
        anotherStyle.textContent = multiline(
            'h1 {',
            '    color: var(--color);',
            '}',
        );
        container.append(anotherStyle);
        await timeout(0);
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgb(0, 102, 0)');
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(140, 255, 140)');
    });

    it('should rebuild dependant variable rule when type becomes known', async () => {
        container.innerHTML = multiline(
            '<style>',
            '    h1 {',
            '        background: var(--color);',
            '    }',
            '</style>',
            '<h1>Asynchronous variables</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgba(0, 0, 0, 0)');

        const anotherStyle = document.createElement('style');
        anotherStyle.textContent = multiline(
            ':root {',
            '    --color: green;',
            '}',
        );
        container.append(anotherStyle);
        await timeout(50);
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgb(0, 102, 0)');
    });

    it('should not affect other declarations when variable type resolved', async () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root {',
            '        --color1: red;',
            '        --color2: green;',
            '    }',
            '</style>',
            '<h1 class="color1">Variables with color 1</h1>',
            '<h1 class="color2">Variables with color 2</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('.color1')!).backgroundColor).toBe('rgba(0, 0, 0, 0)');
        expect(getComputedStyle(container.querySelector('.color1')!).color).toBe('rgb(255, 255, 255)');
        expect(getComputedStyle(container.querySelector('.color2')!).backgroundColor).toBe('rgba(0, 0, 0, 0)');
        expect(getComputedStyle(container.querySelector('.color2')!).color).toBe('rgb(255, 255, 255)');

        const anotherStyle = document.createElement('style');
        anotherStyle.textContent = multiline(
            '.color1 {',
            '    background: var(--color1);',
            '    color: var(--color1);',
            '}',
            '.color2 {',
            '    background: var(--color2);',
            '    color: var(--color2);',
            '}',
        );
        container.append(anotherStyle);
        await timeout(0);
        expect(getComputedStyle(container.querySelector('.color1')!).backgroundColor).toBe('rgb(204, 0, 0)');
        expect(getComputedStyle(container.querySelector('.color1')!).color).toBe('rgb(255, 26, 26)');
        expect(getComputedStyle(container.querySelector('.color2')!).backgroundColor).toBe('rgb(0, 102, 0)');
        expect(getComputedStyle(container.querySelector('.color2')!).color).toBe('rgb(140, 255, 140)');
    });

    it('should not affect other declarations when variable type resolved', async () => {
        container.innerHTML = multiline(
            '<style>',
            '    h1 {',
            '        --color-bg: red;',
            '        border: green;',
            '    }',
            '    h1 {',
            '        --color-text: green;',
            '    }',
            '</style>',
            '<h1>Variables along with other declarations</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        const elementStyle = getComputedStyle(container.querySelector('h1')!);
        expect(elementStyle.backgroundColor).toBe('rgba(0, 0, 0, 0)');
        expect(elementStyle.color).toBe('rgb(255, 255, 255)');
        if (isFirefox) {
            expect(elementStyle.borderTopColor).toBe('rgb(0, 217, 0)');
            expect(elementStyle.borderRightColor).toBe('rgb(0, 217, 0)');
            expect(elementStyle.borderBottomColor).toBe('rgb(0, 217, 0)');
            expect(elementStyle.borderLeftColor).toBe('rgb(0, 217, 0)');
        } else {
            expect(elementStyle.borderColor).toBe('rgb(0, 217, 0)');
        }

        const anotherStyle = document.createElement('style');
        anotherStyle.textContent = multiline(
            'h1 {',
            '    background-color: var(--color-bg);',
            '    color: var(--color-text);',
            '}',
        );
        container.append(anotherStyle);
        await timeout(0);
        const updatedStyle = getComputedStyle(container.querySelector('h1')!);
        expect(updatedStyle.backgroundColor).toBe('rgb(204, 0, 0)');
        expect(updatedStyle.color).toBe('rgb(140, 255, 140)');
        if (isFirefox) {
            expect(updatedStyle.borderTopColor).toBe('rgb(0, 217, 0)');
            expect(updatedStyle.borderRightColor).toBe('rgb(0, 217, 0)');
            expect(updatedStyle.borderBottomColor).toBe('rgb(0, 217, 0)');
            expect(updatedStyle.borderLeftColor).toBe('rgb(0, 217, 0)');
        } else {
            expect(updatedStyle.borderColor).toBe('rgb(0, 217, 0)');
        }
    });

    it('should not affect other declarations when dependency variable type resolved', async () => {
        container.innerHTML = multiline(
            '<style>',
            '    h1 {',
            '        background: var(--color);',
            '        border: green;',
            '    }',
            '    h1 {',
            '        color: red;',
            '    }',
            '</style>',
            '<h1>Dependency variable</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        const elementStyle = getComputedStyle(container.querySelector('h1')!);
        expect(elementStyle.backgroundColor).toBe('rgba(0, 0, 0, 0)');
        expect(elementStyle.color).toBe('rgb(255, 26, 26)');
        if (isFirefox) {
            expect(elementStyle.borderTopColor).toBe('rgb(0, 217, 0)');
            expect(elementStyle.borderRightColor).toBe('rgb(0, 217, 0)');
            expect(elementStyle.borderBottomColor).toBe('rgb(0, 217, 0)');
            expect(elementStyle.borderLeftColor).toBe('rgb(0, 217, 0)');
        } else {
            expect(elementStyle.borderColor).toBe('rgb(0, 217, 0)');
        }

        const anotherStyle = document.createElement('style');
        anotherStyle.textContent = multiline(
            ':root {',
            '    --color: green;',
            '}',
        );
        container.append(anotherStyle);
        await timeout(50);
        const updatedStyle = getComputedStyle(container.querySelector('h1')!);
        expect(updatedStyle.backgroundColor).toBe('rgb(0, 102, 0)');
        expect(updatedStyle.color).toBe('rgb(255, 26, 26)');
        if (isFirefox) {
            expect(updatedStyle.borderTopColor).toBe('rgb(0, 217, 0)');
            expect(updatedStyle.borderRightColor).toBe('rgb(0, 217, 0)');
            expect(updatedStyle.borderBottomColor).toBe('rgb(0, 217, 0)');
            expect(updatedStyle.borderLeftColor).toBe('rgb(0, 217, 0)');
        } else {
            expect(updatedStyle.borderColor).toBe('rgb(0, 217, 0)');
        }
    });

    it('should add variables to root after the variable type is discovered', async () => {
        document.documentElement.setAttribute('style', '--text: red;');
        container.innerHTML = multiline(
            '<style class="testcase-sheet">',
            '</style>',
            '<h1>Dependency variable</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        const sheet = (document.querySelector('.testcase-sheet') as HTMLStyleElement).sheet!;
        sheet.insertRule('h1 { color: var(--text);');

        await timeout(0);
        expect(getComputedStyle(document.querySelector('h1')!).color).toBe('rgb(255, 26, 26)');
    });

    it('should modify the caret-color property', async () => {
        container.innerHTML = multiline(
            '<style>',
            '    * {',
            '        --caret-color: green;',
            '    }',
            '    h1 {',
            '        caret-color: var(--caret-color);',
            '    }',
            '</style>',
            '<h1>Caret Color</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);

        await timeout(0);
        const elementStyle = getComputedStyle(container.querySelector('h1')!);

        expect(elementStyle.caretColor).toBe('rgb(140, 255, 140)');
    });

    it('should modify the box-shadow actual color values in a variable', async () => {
        container.innerHTML = multiline(
            '<style>',
            '    h1 {',
            '        --offset: 8px;',
            '    }',
            '    h1 {',
            '        box-shadow: calc(var(--offset)*-1 - 1px) 0 0 0 #fff',
            '    }',
            '</style>',
            '<h1>COmplicated shit :(</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);

        await timeout(0);
        const elementStyle = getComputedStyle(container.querySelector('h1')!);

        expect(elementStyle.boxShadow).toBe('rgb(0, 0, 0) -9px 0px 0px 0px');
    });

    it(`shouldn't modify the raw value of box-shadow when their is no color`, async () => {
        container.innerHTML = multiline(
            '<style>',
            '    h1 {',
            '        --color-border-muted: green;',
            '    }',
            '    h1 {',
            '        box-shadow: inset 0 -1px 0 var(--color-border-muted)',
            '    }',
            '</style>',
            '<h1>COmplicated shit :(</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);

        await timeout(0);
        const elementStyle = getComputedStyle(container.querySelector('h1')!);

        expect(elementStyle.boxShadow).toBe('rgb(0, 102, 0) 0px -1px 0px 0px inset');
    });

    it('should modify colors that contain calc(...) in a box-shadow with variables', () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root {',
            '        --blur: 4px;',
            '    }',
            '    h1 {',
            '        box-shadow: 0 0 2px oklch(calc(0.2 + 0.2) 0 0), oklch(0.4 0 0 / calc((0.5 + 0.5) * 0.5)) 0 0 var(--blur)',
            '    }',
            '</style>',
            '<h1>Shadows with calc()</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).boxShadow).toBe('rgb(58, 58, 58) 0px 0px 2px 0px, rgba(58, 58, 58, 0.5) 0px 0px 4px 0px');
    });

    it('should find the colors of a box-shadow with variables', () => {
        const shadows = {
            '0 0 var(--blur) white': 'rgb(0, 0, 0) 0px 0px 4px 0px',
            '0 0 max(calc(var(--blur) * 0.5), 2px) white': 'rgb(0, 0, 0) 0px 0px 2px 0px',
            'inset white 0 0 var(--blur)': 'rgb(0, 0, 0) 0px 0px 4px 0px inset',
            'white 0 0 var(--blur),white 0 0 2px': 'rgb(0, 0, 0) 0px 0px 4px 0px, rgb(0, 0, 0) 0px 0px 2px 0px',
            'oklch(calc(2 - max(1, min(1, 2))) 0 0) 0 0 var(--blur)': 'rgb(0, 0, 0) 0px 0px 4px 0px',
            'color-mix(in srgb, white, #ffffff) 0 0 var(--blur)': 'color(srgb 0 0 0) 0px 0px 4px 0px',
            '0 0 1px darkred, red 0 0 var(--blur)': 'rgb(111, 0, 0) 0px 0px 1px 0px, rgb(204, 0, 0) 0px 0px 4px 0px',
            'var(--none, 0 0 2px white, 0 0 4px rgb(255, 255, 255))': 'rgb(0, 0, 0) 0px 0px 2px 0px, rgb(0, 0, 0) 0px 0px 4px 0px',
            'var(--none, var(--none, 0 0 2px white))': 'rgb(0, 0, 0) 0px 0px 2px 0px',
            '0 0 4px var(--none, red)': 'rgb(204, 0, 0) 0px 0px 4px 0px',
            '0 0 4px var(--none, var(--none, red))': 'rgb(204, 0, 0) 0px 0px 4px 0px',
            '0 0 var(--blur)var(--none, red)': 'rgb(204, 0, 0) 0px 0px 4px 0px',
            '0 0 4px color-mix(in srgb, white, var(--red))': 'color(srgb 0.4 0 0) 0px 0px 4px 0px',
            '0 0 4px color-mix(in srgb, currentcolor, white)': 'color(srgb 0.0509804 0.5 0.0509804) 0px 0px 4px 0px',
            '0 0 4px rgb(from currentcolor r g b)': 'color(srgb 0.101961 1 0.101961) 0px 0px 4px 0px',
        };
        container.innerHTML = multiline(
            '<style>',
            '    :root { --blur: 4px; --red: red; }',
            '    i { color: lime; }',
            ...Object.keys(shadows).map((shadow, i) => `    .shadow-${i} { box-shadow: ${shadow} }`),
            '</style>',
            ...Object.keys(shadows).map((_, i) => `<i class="shadow-${i}"></i>`),
        );
        createOrUpdateDynamicTheme(theme, null, false);
        Object.entries(shadows).forEach(([shadow, expected], i) => {
            const {boxShadow} = getComputedStyle(container.querySelector(`.shadow-${i}`)!);
            expect(boxShadow).withContext(shadow).toBe(expected);
        });
    });

    it('should modify an inline box-shadow with variables', async () => {
        container.innerHTML = multiline(
            '<style>:root { --shadow: 0 0 4px var(--red); --blur: 4px; --red: red; }</style>',
            '<i style="box-shadow: var(--shadow, 0 0 4px red)"></i>',
            '<i style="box-shadow: var(--none, 0 0 4px red)"></i>',
            '<i style="box-shadow: 0 0 var(--blur) red"></i>',
            '<i style="box-shadow: 0 0 4px var(--red)"></i>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        await timeout(0);
        container.querySelectorAll('i').forEach((el) => {
            expect(getComputedStyle(el).boxShadow).withContext(el.style.boxShadow).toBe('rgb(204, 0, 0) 0px 0px 4px 0px');
        });
    });

    it('should keep a box-shadow without a color', () => {
        container.innerHTML = multiline(
            '<style>',
            '    h1 { box-shadow: 0 0 2px white }',
            '    h1 { box-shadow: 0 0 7px }',
            '</style>',
            '<h1>Shadow without a color</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).boxShadow).toContain(' 0px 0px 7px 0px');
    });

    it('should keep the end of a box-shadow when its last color contains a variable', () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root {',
            '        --blue: 0, 0, 255;',
            '    }',
            '    h1 {',
            '        box-shadow: 0 0 2px red, 0 0 4px rgba(var(--blue), 0.5)',
            '    }',
            '</style>',
            '<h1>Several shadows</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).boxShadow).toBe('rgb(204, 0, 0) 0px 0px 2px 0px, rgba(0, 0, 204, 0.5) 0px 0px 4px 0px');
    });

    it('should handle raw values within variable declarations and use proper replacement', async () => {
        container.innerHTML = multiline(
            '<style>',
            '    h1 {',
            '        border: 1px solid rgba(var(--color,240,240,240),1);',
            '    }',
            '    :root {',
            '        --color: 123,123,123 !important;',
            '    }',
            '    div {',
            '        --color: 0,0,0 !important;',
            '    }',
            '</style>',
            '<h1>Raw values are spooky</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);

        await timeout(0);
        const elementStyle = getComputedStyle(container.querySelector('h1')!);

        if (isFirefox) {
            expect(elementStyle.borderTopColor).toBe('rgb(91, 91, 91)');
            expect(elementStyle.borderRightColor).toBe('rgb(91, 91, 91)');
            expect(elementStyle.borderBottomColor).toBe('rgb(91, 91, 91)');
            expect(elementStyle.borderLeftColor).toBe('rgb(91, 91, 91)');
        } else {
            expect(elementStyle.borderColor).toBe('rgb(91, 91, 91)');
        }
    });

    it('should modify inline variable', () => {
        container.innerHTML = multiline(
            '<style>',
            '    h1 {',
            '        background-color: var(--inline-var);',
            '    }',
            '</style>',
            '<h1 style="--inline-var: red">Raw values are spooky</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);

        const elementStyle = getComputedStyle(container.querySelector('h1')!);
        expect(elementStyle.backgroundColor).toBe('rgb(204, 0, 0)');
    });

    it('should preserve empty custom property that overrides non-empty', () => {
        container.innerHTML = multiline(
            '<style>',
            '    .non-empty { --grow: 1; }',
            '    .empty { --grow: ; }',
            '</style>',
            '<div class="non-empty empty">Custom property with empty values</div>',
        );
        const el = container.querySelector('.empty') as HTMLElement;
        expect(getComputedStyle(el).getPropertyValue('--grow')).toBe('');

        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(el).getPropertyValue('--grow')).toBe('');
    });

    it('should not override variable inside nested @media', () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root { --size: 16px; }',
            '    .nested-media {',
            '        --margin: 8px;',
            '        @media (min-width: 1px) {',
            '            --margin: calc(2 * var(--size));',
            '        }',
            '    }',
            '    span { display: block; margin-left: var(--margin); }',
            '</style>',
            '<div class="nested-media"><span>Nested media node with variables</span></div>',
        );
        const el = container.querySelector('span') as HTMLElement;
        expect(getComputedStyle(el).marginLeft).toBe('32px');

        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(el).marginLeft).toBe('32px');
    });

    it('should use the current theme for a variable whose type becomes known after a theme change', async () => {
        const fixes = [{
            url: ['*'],
            invert: [],
            css: '',
            ignoreInlineStyle: [],
            ignoreImageAnalysis: [],
            ignoreCSSUrl: [],
            disableStyleSheetsProxy: false,
            disableCustomElementRegistryProxy: false,
        }];
        const newTheme = {...theme, sepia: 100};
        container.innerHTML = multiline(
            '<style>:root { --late-color: #1a2b3c; --late-raw-color: 200, 220, 240; }</style>',
            '<h1>Variables used later</h1>',
        );
        const h1 = container.querySelector('h1')!;
        const getColors = () => {
            const {color, backgroundColor} = getComputedStyle(h1);
            return {color, backgroundColor};
        };
        createOrUpdateDynamicTheme(theme, fixes, false);
        createOrUpdateDynamicTheme(newTheme, fixes, false);

        const usage = document.createElement('style');
        usage.textContent = 'h1 { color: var(--late-color); background-color: rgb(var(--late-raw-color)); }';
        container.append(usage);
        await timeout(100);
        const colors = getColors();

        removeDynamicTheme();
        createOrUpdateDynamicTheme(newTheme, fixes, false);
        expect(colors).toEqual(getColors());
    });

    it('should use the current theme for a variable whose type becomes known during a full update', () => {
        const newTheme = {...theme, sepia: 100};
        container.innerHTML = multiline(
            '<style>:root { --late-color: #1a2b3c; }</style>',
            '<h1>Variable used later</h1>',
        );
        const h1 = container.querySelector('h1')!;
        createOrUpdateDynamicTheme(theme, null, false);

        const usage = document.createElement('style');
        usage.textContent = 'h1 { color: var(--late-color); }';
        container.append(usage);
        createOrUpdateDynamicTheme(newTheme, null, false);
        const {color} = getComputedStyle(h1);

        removeDynamicTheme();
        createOrUpdateDynamicTheme(newTheme, null, false);
        expect(color).toBe(getComputedStyle(h1).color);
    });

    it('should find that a variable is a background color before it is used as a text color', () => {
        container.innerHTML = multiline(
            '<style>',
            '    h1 { background: linear-gradient(var(--accent), var(--accent)); color: var(--accent); }',
            '</style>',
            '<style>',
            '    :root { --accent: white; }',
            '</style>',
            '<h1>Variable of two types</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).backgroundImage).toBe('linear-gradient(rgb(0, 0, 0), rgb(0, 0, 0))');
    });

    it('should find the types of variables that refer to each other in any order', () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root { --a: red; }',
            '    :root { --b: var(--a); }',
            '    :root { --c: var(--b); }',
            '    :root { --d: var(--c); }',
            '    h1 { background-color: var(--d); }',
            '</style>',
            '<h1>Chain of variables</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgb(204, 0, 0)');
    });

    it('should rebuild a rule once when the types of many variables change', async () => {
        const names = Array.from({length: 20}, (_, i) => `--color-${i}`);
        container.innerHTML = `<style>:root { ${names.map((name) => `${name}: white;`).join(' ')} }</style><h1>Many variables</h1>`;
        createOrUpdateDynamicTheme(theme, null, false);
        const override = (container.querySelector('style')!.nextElementSibling as HTMLStyleElement).sheet!;
        const insertRule = spyOn(override, 'insertRule').and.callThrough();

        const style = document.createElement('style');
        style.textContent = names.map((name, i) => `h1:nth-child(${i + 1}n) { background-color: var(${name}); }`).join(' ');
        document.head.append(style);
        await timeout(50);
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgb(0, 0, 0)');
        expect(insertRule).toHaveBeenCalledTimes(1);
        style.remove();
    });

    it('should keep other declarations when a constructed color without a type changes', async () => {
        container.innerHTML = multiline(
            '<style>',
            '    h1 { --unused: rgb(var(--r), 0, 0); --late: white; color: red; }',
            '</style>',
            '<h1>Unused variable</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        const h1 = container.querySelector('h1')!;
        const {color} = getComputedStyle(h1);
        expect(color).not.toBe('rgb(255, 0, 0)');
        for (const css of [':root { --r: 200; }', 'h1 { background-color: var(--late); }']) {
            const style = document.createElement('style');
            style.textContent = css;
            container.append(style);
            await timeout(50);
        }
        expect(getComputedStyle(h1).color).toBe(color);
        expect(getComputedStyle(h1).backgroundColor).toBe('rgb(0, 0, 0)');
    });

    it('should update constructed colors when their variables become known', async () => {
        const wrapper = document.createElement('div');
        wrapper.innerHTML = multiline(
            '<style>',
            '    :root { --bg: rgb(var(--r), var(--g), var(--b)); }',
            '    h1 { background: rgb(var(--r), var(--g), var(--b)); }',
            '    h2 { background-color: var(--bg); }',
            '</style>',
            '<h1>Constructed color</h1>',
            '<h2>Constructed color in a variable</h2>',
        );
        container.append(wrapper);
        createOrUpdateDynamicTheme(theme, null, false);
        const getColors = () => ['h1', 'h2'].map((selector) => getComputedStyle(wrapper.querySelector(selector)!).backgroundColor);
        expect(getColors()).toEqual(['rgb(0, 0, 0)', 'rgb(0, 0, 0)']);

        const styleRed = document.createElement('style');
        styleRed.textContent = ':root { --r: 200; --g: 0; --b: 0; }';
        container.append(styleRed);
        await timeout(50);
        expect(getColors()).toEqual(['rgb(160, 0, 0)', 'rgb(160, 0, 0)']);

        const styleGreen = document.createElement('style');
        styleGreen.textContent = ':root { --r: 0; --g: 200; --b: 0; }';
        container.append(styleGreen);
        await timeout(50);
        expect(getColors()).toEqual(['rgb(0, 160, 0)', 'rgb(0, 160, 0)']);
    });

    it('should keep constructed colors when elements define other values of their variables', async () => {
        container.innerHTML = multiline(
            '<style>',
            '    span { background: rgb(var(--r), var(--g), var(--b)); }',
            '</style>',
            '<span style="--r: 200; --g: 0; --b: 0">Red</span>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        const span = container.querySelector('span')!;
        await timeout(0);
        expect(getComputedStyle(span).backgroundColor).toBe('rgb(160, 0, 0)');

        const other = document.createElement('span');
        other.setAttribute('style', '--r: 0; --g: 200; --b: 0');
        container.append(other);
        await timeout(50);
        expect(getComputedStyle(span).backgroundColor).toBe('rgb(160, 0, 0)');

        const style = document.createElement('style');
        style.textContent = 'h1 { --unrelated: 1; }';
        container.append(style);
        await timeout(50);
        expect(getComputedStyle(span).backgroundColor).toBe('rgb(160, 0, 0)');
    });

    it('should update constructed colors when the inline style of the root changes', async () => {
        const root = document.documentElement;
        root.style.setProperty('--r', '200');
        container.innerHTML = '<style>h1 { background: rgb(var(--r), 0, 0); }</style><h1>Constructed color</h1>';
        const h1 = container.querySelector('h1')!;
        try {
            createOrUpdateDynamicTheme(theme, null, false);
            expect(getComputedStyle(h1).backgroundColor).toBe('rgb(160, 0, 0)');
            root.style.setProperty('--r', '100');
            await timeout(50);
            expect(getComputedStyle(h1).backgroundColor).toBe('rgb(80, 0, 0)');
        } finally {
            root.removeAttribute('style');
        }
    });
});
