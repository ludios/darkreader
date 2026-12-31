import '../support/polyfills';
import {DEFAULT_THEME} from '../../../src/defaults';
import type {DynamicThemeFix} from '../../../src/definitions';
import {createOrUpdateDynamicTheme, removeDynamicTheme} from '../../../src/inject/dynamic-theme';
import {iterateColorRules, iterateCSSDeclarations} from '../../../src/inject/dynamic-theme/css-rules';
import {createStyleSheetModifier} from '../../../src/inject/dynamic-theme/stylesheet-modifier';
import {multiline, timeout} from '../support/test-utils';

declare const __PLUS__: boolean;

const theme = {
    ...DEFAULT_THEME,
    darkSchemeBackgroundColor: 'black',
    darkSchemeTextColor: 'white',
};
const fixesWithoutCSS: DynamicThemeFix[] = [{
    url: ['*'],
    invert: [],
    css: '',
    ignoreInlineStyle: [],
    ignoreImageAnalysis: [],
    ignoreCSSUrl: [],
    disableStyleSheetsProxy: false,
    disableCustomElementRegistryProxy: false,
}];
let container: HTMLElement;

beforeEach(() => {
    container = document.body;
    container.innerHTML = '';
});

afterEach(() => {
    removeDynamicTheme();
    container.innerHTML = '';
});

describe('STYLE ELEMENTS', () => {
    it('should fill CSSStyleSheet with overridden rules', () => {
        const style = document.createElement('style');
        style.textContent = 'body { background-color: white; } h1 { color: black; }';
        container.append(style);

        const modifier = createStyleSheetModifier();
        const overrideStyle = document.createElement('style');
        container.append(overrideStyle);
        const override = overrideStyle.sheet!;
        modifier.modifySheet({
            theme,
            sourceCSSRules: style.sheet!.cssRules,
            ignoreImageAnalysis: [],
            force: false,
            prepareSheet: () => override,
            isAsyncCancelled: () => false,
        });

        expect(override.cssRules.length).toBe(2);
        expect((override.cssRules[0] as CSSStyleRule).selectorText).toBe('body');
        expect((override.cssRules[0] as CSSStyleRule).style.getPropertyValue('background-color')).toBe('var(--darkreader-background-ffffff, #000000)');
        expect((override.cssRules[1] as CSSStyleRule).selectorText).toBe('h1');
        expect((override.cssRules[1] as CSSStyleRule).style.getPropertyValue('color')).toBe('var(--darkreader-text-000000, #ffffff)');
    });

    describe('root background', () => {
        const defaultBackground = 'rgb(24, 26, 27)';
        const getBackgrounds = () => [document.documentElement, document.body].map((el) => getComputedStyle(el).backgroundColor);

        afterEach(() => {
            document.documentElement.removeAttribute('data-theme');
        });

        it('should match the body when the page sets the same color for both', () => {
            container.innerHTML = '<style>:root[data-theme="dark"] { background-color: black; } body { background-color: black; height: 100%; }</style>';
            document.documentElement.setAttribute('data-theme', 'dark');
            createOrUpdateDynamicTheme(DEFAULT_THEME, null, false);
            expect(getBackgrounds()).toEqual(['rgb(0, 0, 0)', 'rgb(0, 0, 0)']);
        });

        it('should follow the theme of the page', () => {
            container.innerHTML = multiline(
                '<style>',
                '    :root { --bg: transparent; }',
                '    html, .page { background-color: white; }',
                '    html[data-theme="dark"] { background: black; }',
                '    html[data-theme="none"] { background-color: transparent; }',
                '    html[data-theme="variable"] { background: var(--bg); }',
                '</style>',
            );
            createOrUpdateDynamicTheme(DEFAULT_THEME, null, false);
            expect(getBackgrounds()).toEqual([defaultBackground, defaultBackground]);
            document.documentElement.setAttribute('data-theme', 'dark');
            expect(getBackgrounds()).toEqual(['rgb(0, 0, 0)', 'rgb(0, 0, 0)']);
            for (const themeWithoutColor of ['none', 'variable']) {
                document.documentElement.setAttribute('data-theme', themeWithoutColor);
                expect(getBackgrounds()).withContext(themeWithoutColor).toEqual([defaultBackground, defaultBackground]);
            }
        });

        it('should not be used for the body in light mode', () => {
            container.innerHTML = '<style>html { background-color: black; color: white; }</style>';
            createOrUpdateDynamicTheme({...DEFAULT_THEME, mode: 0}, null, false);
            expect(getBackgrounds()).toEqual(['rgb(24, 26, 27)', 'rgb(220, 218, 215)']);
            expect(getComputedStyle(document.body).color).toBe('rgb(24, 26, 27)');
        });

        it('should be the default one when the page has no solid color for it', () => {
            for (const css of [
                'body { color: black; }',
                'html { background: none; }',
                'html { --bg: transparent; background-color: var(--bg); }',
                'html { background-color: rgba(0, 0, 0, 0.5); }',
                'html { background-color: currentcolor; }',
                'html .page, html > main { background-color: black; }',
            ]) {
                container.innerHTML = `<style>${css}</style>`;
                createOrUpdateDynamicTheme(DEFAULT_THEME, null, false);
                expect(getBackgrounds()).withContext(css).toEqual([defaultBackground, defaultBackground]);
                removeDynamicTheme();
            }
        });
    });

    it('should override User Agent style', async () => {
        container.innerHTML = multiline(
            '<span>Text</span>',
            '<a href="#">Link</a>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container).backgroundColor).toBe('rgb(0, 0, 0)');
        expect(getComputedStyle(container).color).toBe('rgb(255, 255, 255)');
        expect(getComputedStyle(container.querySelector('span')!).color).toBe('rgb(255, 255, 255)');
        expect(getComputedStyle(container.querySelector('a')!).color).toBe('rgb(51, 145, 255)');
    });

    it('should override static style', async () => {
        container.innerHTML = multiline(
            '<style>',
            '    h1 { background: gray; }',
            '    h1 strong { color: red; }',
            '</style>',
            '<h1>Style <strong>override</strong>!</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container).backgroundColor).toBe('rgb(0, 0, 0)');
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgb(102, 102, 102)');
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(255, 255, 255)');
        expect(getComputedStyle(container.querySelector('h1 strong')!).color).toBe('rgb(255, 26, 26)');
    });

    it('should keep semi-transparent light borders visible', () => {
        for (const [color, expected] of [
            ['rgba(255, 255, 255, 0.15)', 'rgba(255, 255, 255, 0.15)'],
            ['rgba(102, 179, 255, 0.2)', 'rgba(102, 179, 255, 0.2)'],
            ['rgba(255, 255, 255, 0.5)', 'rgba(102, 102, 102, 0.5)'],
            ['rgb(255, 255, 255)', 'rgb(51, 51, 51)'],
            ['rgb(255 255 255 / 150%)', 'rgb(51, 51, 51)'],
            ['rgba(0, 0, 0, 0.15)', 'rgba(128, 128, 128, 0.15)'],
            ['rgb(0, 0, 0)', 'rgb(128, 128, 128)'],
        ]) {
            container.innerHTML = multiline(
                '<style>',
                `    :root { --border: ${color}; }`,
                `    h1 { border: 1px solid ${color}; }`,
                '    h2 { border: 1px solid var(--border); }',
                '</style>',
                '<h1>Color</h1>',
                '<h2>Variable</h2>',
            );
            createOrUpdateDynamicTheme(theme, null, false);
            expect(getComputedStyle(container.querySelector('h1')!).borderTopColor).withContext(color).toBe(expected);
            expect(getComputedStyle(container.querySelector('h2')!).borderTopColor).withContext(color).toBe(expected);
            removeDynamicTheme();
        }
    });

    it('should keep light backgrounds of a low opacity visible', () => {
        const setBackground = (css: string, background: string) => {
            container.innerHTML = `<style>${css} h1 { background: ${background}; }</style><h1>Background</h1>`;
        };
        const getStyle = () => getComputedStyle(container.querySelector('h1')!);
        for (const [color, expected] of [
            ['rgba(255, 255, 255, 0.08)', 'rgba(255, 255, 255, 0.08)'],
            ['rgba(255, 255, 255, 0.4)', 'rgba(60, 65, 68, 0.4)'],
            ['rgba(255, 255, 255, 0.5)', 'rgba(24, 26, 27, 0.5)'],
            ['rgb(255, 255, 255)', 'rgb(24, 26, 27)'],
        ]) {
            for (const [css, value] of [['', color], [`:root { --bg: ${color}; }`, 'var(--bg)']]) {
                setBackground(css, value);
                createOrUpdateDynamicTheme(DEFAULT_THEME, null, false);
                expect(getStyle().backgroundColor).withContext(value).toBe(expected);
                removeDynamicTheme();
            }
        }

        // Only the palette is updated when the colors of the theme change
        setBackground('', 'rgba(255, 255, 255, 0.4)');
        createOrUpdateDynamicTheme(DEFAULT_THEME, null, false);
        createOrUpdateDynamicTheme({...DEFAULT_THEME, darkSchemeBackgroundColor: '#000000'}, null, false);
        expect(getStyle().backgroundColor).toBe('rgba(0, 0, 0, 0.4)');
        removeDynamicTheme();

        // Gradients would get light bands
        setBackground('', 'linear-gradient(rgba(255, 255, 255, 0), rgba(255, 255, 255, 0.4), white)');
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getStyle().backgroundImage).toBe('linear-gradient(rgba(0, 0, 0, 0), rgba(0, 0, 0, 0.4), rgb(0, 0, 0))');
    });

    it('should override style with @import', async () => {
        container.innerHTML = multiline(
            '<style>',
            `    @import "data:text/css;utf8,${encodeURIComponent('h1 { background: gray; }')}";`,
            '    h1 strong { color: red; }',
            '</style>',
            '<h1>Style <strong>with @import</strong>!</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);

        await timeout(50);
        expect(getComputedStyle(container).backgroundColor).toBe('rgb(0, 0, 0)');
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgb(102, 102, 102)');
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(255, 255, 255)');
        expect(getComputedStyle(container.querySelector('h1 strong')!).color).toBe('rgb(255, 26, 26)');
    });

    it('should override style with @import"..."', async () => {
        container.innerHTML = multiline(
            '<style>',
            `    @import"data:text/css;utf8,${encodeURIComponent('h1 { background: gray; }')}";`,
            '    h1 strong { color: red; }',
            '</style>',
            '<h1>Style <strong>with @import"..."</strong>!</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);

        await timeout(50);
        expect(getComputedStyle(container).backgroundColor).toBe('rgb(0, 0, 0)');
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgb(102, 102, 102)');
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(255, 255, 255)');
        expect(getComputedStyle(container.querySelector('h1 strong')!).color).toBe('rgb(255, 26, 26)');
    });

    it('should override style with conditional @import', async () => {
        const getURL = (css: string) => `url("data:text/css;utf8,${encodeURIComponent(css)}")`;
        container.innerHTML = multiline(
            '<style>',
            `    @import ${getURL('h1 { background: gray; color: green; }')} layer(imported);`,
            `    @import ${getURL('h1 em { color: blue; }')} layer supports(display: block) screen and (min-width: 1px);`,
            `    @import ${getURL('h1 em { color: green !important; }')} supports(display: unknown);`,
            `    @import ${getURL('h1 em { color: green !important; }')} print;`,
            '    @layer imported { h1 strong { color: gray; } }',
            '    h1 { color: red; }',
            '</style>',
            '<h1>Style <strong>with</strong> <em>@import</em>!</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);

        await timeout(50);
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgb(102, 102, 102)');
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(255, 26, 26)');
        expect(getComputedStyle(container.querySelector('h1 strong')!).color).toBe('rgb(141, 141, 141)');
        expect(getComputedStyle(container.querySelector('h1 em')!).color).toBe('rgb(51, 125, 255)');
    });

    it('should override style with the same @import in several layers', async () => {
        const getURL = (css: string) => `url("data:text/css;utf8,${encodeURIComponent(css)}")`;
        const nestedURL = getURL(`@import ${getURL('h1 { color: red; }')}; a{color:red}b{color:red}a{color:red}b{color:red}`);
        container.innerHTML = multiline(
            '<style>',
            `    @import ${nestedURL} layer(first) print;`,
            '    @layer first, second;',
            `    @import ${nestedURL} layer(second);`,
            '</style>',
            '<h1>Style with @import!</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);

        await timeout(50);
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(255, 26, 26)');
    });

    it('should override style with empty @import', async () => {
        const fetchSpy = spyOn(window, 'fetch').and.callThrough();
        container.innerHTML = multiline(
            '<style>',
            '    @import ""; h1 { background: gray; } h1::after { content: "!"; }',
            '</style>',
            '<style>',
            '    @import url(); h1 strong { color: red; }',
            '</style>',
            '<style>',
            '    @import url(#id);',
            '    @import "https://";',
            `    @import "data:text/css;utf8,${encodeURIComponent('h1 { color: red; }')}";`,
            '    h1 em { color: red; }',
            '</style>',
            '<h1>Style <strong>with</strong> <em>empty @import</em></h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);

        await timeout(50);
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgb(102, 102, 102)');
        expect(getComputedStyle(container.querySelector('h1 strong')!).color).toBe('rgb(255, 26, 26)');
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(255, 26, 26)');
        expect(getComputedStyle(container.querySelector('h1 em')!).color).toBe('rgb(255, 26, 26)');
        expect(fetchSpy.calls.allArgs().every(([url]) => String(url).startsWith('data:'))).toBe(true);

        // The browser's own rules are used when there is nothing to import
        container.querySelector('style')!.sheet!.insertRule('h1::after { color: red; }', 1);
        await timeout(50);
        expect(getComputedStyle(container.querySelector('h1')!, '::after').color).toBe('rgb(255, 26, 26)');
    });

    it('should not override style with @import that is handled after the theme is removed', async () => {
        container.innerHTML = multiline(
            '<style>',
            `    @import "data:text/css;utf8,${encodeURIComponent('h1 { background: gray; }')}";`,
            '    h1 strong { color: red; }',
            '</style>',
            '<h1>Style <strong>with @import</strong>!</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        removeDynamicTheme();

        await timeout(50);
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgb(128, 128, 128)');
        expect(getComputedStyle(container.querySelector('h1 strong')!).color).toBe('rgb(255, 0, 0)');
    });

    it('should override rules of the same text that have different parents', () => {
        container.innerHTML = multiline(
            '<style>',
            '    .one { & .child { color: red; } }',
            '    .two { & .child { color: red; } }',
            '    @media (min-width: 99999px) { @layer a { .third { color: red; } } }',
            '    @media (min-width: 1px) { @layer a { .third { color: red; } } }',
            '</style>',
            '<div class="one"><span class="child">One</span></div>',
            '<div class="two"><span class="child">Two</span></div>',
            '<div class="third">Three</div>',
        );
        createOrUpdateDynamicTheme(theme, null, false);

        expect(getComputedStyle(container.querySelector('.one .child')!).color).toBe('rgb(255, 26, 26)');
        expect(getComputedStyle(container.querySelector('.two .child')!).color).toBe('rgb(255, 26, 26)');
        expect(getComputedStyle(container.querySelector('.third')!).color).toBe('rgb(255, 26, 26)');
    });

    it('should move the override of a rule when only its parent changes', async () => {
        container.innerHTML = multiline(
            '<style class="testcase-style">',
            '    .one { & .child { color: red; } }',
            '</style>',
            '<div class="one"><span class="child">One</span></div>',
            '<div class="two"><span class="child">Two</span></div>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('.one .child')!).color).toBe('rgb(255, 26, 26)');
        expect(getComputedStyle(container.querySelector('.two .child')!).color).toBe('rgb(255, 255, 255)');

        container.querySelector('.testcase-style')!.textContent = '.two { & .child { color: red; } }';
        await timeout(0);
        expect(getComputedStyle(container.querySelector('.one .child')!).color).toBe('rgb(255, 255, 255)');
        expect(getComputedStyle(container.querySelector('.two .child')!).color).toBe('rgb(255, 26, 26)');
    });

    it('should override the rules of a container rule with several conditions', () => {
        container.innerHTML = multiline(
            '<style>',
            '    .box { container-type: inline-size; }',
            '    @container (min-width: 99999px), (min-width: 1px) { .inside { color: red; } }',
            '    .after { color: red; }',
            '</style>',
            '<div class="box"><span class="inside">Inside</span></div>',
            '<span class="after">After</span>',
        );
        const hasConditionsList = getComputedStyle(container.querySelector('.inside')!).color === 'rgb(255, 0, 0)';
        createOrUpdateDynamicTheme(theme, null, false);

        if (hasConditionsList) {
            expect(getComputedStyle(container.querySelector('.inside')!).color).toBe('rgb(255, 26, 26)');
        }
        expect(getComputedStyle(container.querySelector('.after')!).color).toBe('rgb(255, 26, 26)');
    });

    it('should restore override', async () => {
        container.innerHTML = multiline(
            '<style class="testcase-style">',
            '    h1 { color: gray; }',
            '    h1 strong { color: red; }',
            '</style>',
            '<h1>Style <strong>override</strong>!</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(141, 141, 141)');
        expect(getComputedStyle(container.querySelector('h1 strong')!).color).toBe('rgb(255, 26, 26)');

        if (!__PLUS__) {
            const style = document.querySelector('.testcase-style')!;
            style.nextSibling!.remove();
            await timeout(0);
            expect((style.nextSibling as HTMLStyleElement).classList.contains('darkreader--sync')).toBe(true);
        }
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(141, 141, 141)');
        expect(getComputedStyle(container.querySelector('h1 strong')!).color).toBe('rgb(255, 26, 26)');
    });

    it('should move override', async () => {
        container.innerHTML = multiline(
            '<style class="testcase-style">',
            '    h1 { background: gray; }',
            '    h1 strong { color: red; }',
            '</style>',
            '<h1>Some test foor...... <strong>Moving styles</strong>!</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgb(102, 102, 102)');
        expect(getComputedStyle(container.querySelector('h1 strong')!).color).toBe('rgb(255, 26, 26)');

        const style = document.querySelector('.testcase-style')!;
        container.append(style);
        await timeout(0);
        if (!__PLUS__) {
            expect((style.nextSibling as HTMLStyleElement).classList.contains('darkreader--sync')).toBe(true);
        }
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgb(102, 102, 102)');
        expect(getComputedStyle(container.querySelector('h1 strong')!).color).toBe('rgb(255, 26, 26)');
    });

    it('should remove override', async () => {
        container.innerHTML = multiline(
            '<style class="testcase-style">',
            '    h1 { background: gray; }',
            '    h1 strong { color: red; }',
            '</style>',
            '<h1>Some test foor...... <strong>Oh uhm removing styles :(</strong>!</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        const style = document.querySelector('.testcase-style')!;
        const sibling = __PLUS__ ? null : style.nextSibling!;
        style.remove();
        await timeout(0);
        if (!__PLUS__) {
            expect(sibling!.isConnected).toBe(false);
            expect(document.querySelector('.darkreader--sync')).toBe(null);
        }
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(255, 255, 255)');
        expect(getComputedStyle(container.querySelector('h1 strong')!).color).toBe('rgb(255, 255, 255)');
    });

    it('should react to updated style', async () => {
        container.innerHTML = multiline(
            '<style class="testcase-style"></style>',
            '<h1>Some test foor...... <strong>Oh uhm a pink background</strong></h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);

        const style: HTMLStyleElement = document.querySelector('.testcase-style')!;
        style.sheet!.insertRule('h1 { color: gray }');
        style.sheet!.insertRule('strong { color: red }');
        style.sheet!.insertRule('body { background-color: pink }');
        await timeout(0);
        if (!__PLUS__) {
            expect((style.nextSibling as HTMLStyleElement).sheet!.cssRules[0].cssText).toBe('body { background-color: var(--darkreader-background-ffc0cb, #320009); }');
        }
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(141, 141, 141)');
        expect(getComputedStyle(container.querySelector('h1 strong')!).color).toBe('rgb(255, 26, 26)');
        expect(getComputedStyle(document.body).backgroundColor).toBe('rgb(50, 0, 9)');
    });

    it('should react on style text change', async () => {
        container.innerHTML = multiline(
            '<style class="testcase-style">',
            '    h1 strong { color: red; }',
            '</style>',
            '<h1>Style <strong>text change</strong></h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(document.querySelector('h1 strong')!).color).toBe('rgb(255, 26, 26)');

        document.querySelector('.testcase-style')!.textContent = 'h1 strong { color: green; }';
        await timeout(0);
        expect(getComputedStyle(document.querySelector('h1 strong')!).color).toBe('rgb(140, 255, 140)');
    });

    it('should react to a new style', async () => {
        container.innerHTML = multiline(
            '<h1>Some test foor...... <strong>Oh uhm what?</strong>!</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);

        const style: HTMLStyleElement = document.createElement('style');
        style.classList.add('testcase-style');
        container.append(style);
        style.sheet!.insertRule('h1 { color: pink }');
        style.sheet!.insertRule('strong { color: orange }');

        await timeout(0);
        if (!__PLUS__) {
            const newStyle: HTMLStyleElement = document.querySelector('.testcase-style')!;
            const nextSibling = newStyle.nextSibling as HTMLStyleElement;
            expect(nextSibling.sheet!.cssRules.length).toBe(2);
            expect(nextSibling.classList.contains('darkreader--sync')).toBe(true);
        }
        expect(getComputedStyle(document.querySelector('h1')!).color).toBe('rgb(255, 198, 208)');
        expect(getComputedStyle(document.querySelector('h1 strong')!).color).toBe('rgb(255, 174, 26)');
    });

    it('should react to a deleted rule', async () => {
        container.innerHTML = multiline(
            '<style class="testcase-style">',
            '    h1 { color: pink; }',
            '    h1 strong { color: red; }',
            '</style>',
            '<h1>Deleted <strong>rule</strong></h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        const style = document.querySelector<HTMLStyleElement>('.testcase-style')!;
        const syncStyle = style.nextSibling as HTMLStyleElement;
        expect(syncStyle.sheet!.cssRules.length).toBe(2);
        expect(getComputedStyle(document.querySelector('h1 strong')!).color).toBe('rgb(255, 26, 26)');

        style.sheet!.deleteRule(1);
        await timeout(0);
        expect(syncStyle.sheet!.cssRules.length).toBe(1);
        expect(getComputedStyle(document.querySelector('h1 strong')!).color).toBe('rgb(255, 198, 208)');
    });

    it('should react to reordered rules', async () => {
        container.innerHTML = multiline(
            '<style class="testcase-style">',
            '    h1 { color: pink; }',
            '    h1 { color: red; }',
            '</style>',
            '<h1>Reordered rules</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(document.querySelector('h1')!).color).toBe('rgb(255, 26, 26)');

        document.querySelector('.testcase-style')!.textContent = 'h1 { color: red; } h1 { color: pink; }';
        await timeout(0);
        expect(getComputedStyle(document.querySelector('h1')!).color).toBe('rgb(255, 198, 208)');
    });

    it('should replace only the overrides of the rules that changed', async () => {
        container.innerHTML = multiline(
            '<style class="testcase-style">',
            '    h1 { color: pink; }',
            '    @media screen { h2 { color: pink; } }',
            '    @supports (color: red) { h3 { color: pink; } h4 { color: pink; } }',
            '    h5 { --h5-bg: white; }',
            '</style>',
            '<h1>H1</h1><h2>H2</h2><h3>H3</h3><h4>H4</h4><h5>H5</h5>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        const {sheet} = container.querySelector<HTMLStyleElement>('.testcase-style')!;
        const override = (container.querySelector('.testcase-style')!.nextSibling as HTMLStyleElement).sheet!;
        const getColor = (selector: string) => getComputedStyle(container.querySelector(selector)!).color;
        const [h1, h2, h3, h4, h5] = Array.from(override.cssRules);
        expect(h5).toBeDefined();

        sheet!.insertRule('@supports (color: red) { h1 { color: red; } h5 { color: red; } }', 1);
        await timeout(0);
        expect(Array.from(override.cssRules).filter((_, i) => i < 1 || i > 2)).toEqual([h1, h2, h3, h4, h5]);
        expect(getColor('h1')).toBe('rgb(255, 26, 26)');
        expect(getColor('h5')).toBe('rgb(255, 26, 26)');

        (sheet!.cssRules[2] as CSSMediaRule).deleteRule(0);
        (sheet!.cssRules[2] as CSSMediaRule).insertRule('h2 { color: red; }');
        sheet!.deleteRule(1);
        await timeout(0);
        expect(override.cssRules.length).toBe(5);
        expect(override.cssRules[0]).toBe(h1);
        expect(Array.from(override.cssRules).slice(2)).toEqual([h3, h4, h5]);
        expect(getColor('h1')).toBe('rgb(255, 198, 208)');
        expect(getColor('h2')).toBe('rgb(255, 26, 26)');

        // The variable gets a type, which changes the last rule
        container.append(Object.assign(document.createElement('style'), {textContent: 'h5 { background: var(--h5-bg); }'}));
        await timeout(50);
        expect(override.cssRules.length).toBe(5);
        expect(getComputedStyle(container.querySelector('h5')!).backgroundColor).toBe('rgb(0, 0, 0)');
    });

    it('should update colors on theme change without fixes', async () => {
        container.innerHTML = multiline(
            '<style>',
            '    h1 { color: pink; }',
            '</style>',
            '<h1>Theme change</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(document.querySelector('h1')!).color).toBe('rgb(255, 198, 208)');

        createOrUpdateDynamicTheme({...theme, mode: 0}, null, false);
        await timeout(0);
        expect(getComputedStyle(document.querySelector('h1')!).color).not.toBe('rgb(255, 198, 208)');

        createOrUpdateDynamicTheme(theme, null, false);
        await timeout(0);
        expect(getComputedStyle(document.querySelector('h1')!).color).toBe('rgb(255, 198, 208)');
    });

    it('should update colors after a theme change that does not affect them', async () => {
        container.innerHTML = multiline(
            '<style>',
            '    h1 { color: pink; }',
            '</style>',
            '<h1>Palette</h1>',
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
        createOrUpdateDynamicTheme(theme, fixes, false);
        expect(getComputedStyle(document.querySelector('h1')!).color).toBe('rgb(255, 198, 208)');

        createOrUpdateDynamicTheme({...theme, useFont: true}, fixes, false);
        await timeout(0);
        expect(getComputedStyle(document.querySelector('h1')!).color).toBe('rgb(255, 198, 208)');

        createOrUpdateDynamicTheme({...theme, useFont: true, brightness: 50}, fixes, false);
        await timeout(0);
        expect(getComputedStyle(document.querySelector('h1')!).color).not.toBe('rgb(255, 198, 208)');
    });

    it('should restore override after container move', async () => {
        container.innerHTML = multiline(
            '<div class="style-container">',
            '    <style class="testcase-style">',
            '        h1 { background: gray; }',
            '        h1 { color: green; }',
            '    </style>',
            '</div>',
            '<h1>Moving container</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgb(102, 102, 102)');
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(140, 255, 140)');

        const styleContainer = document.querySelector('.style-container')!;
        const style = styleContainer.querySelector('.testcase-style')!;
        const override = __PLUS__ ? null : style.nextElementSibling as HTMLStyleElement;
        container.append(styleContainer);
        await timeout(0);
        if (!__PLUS__) {
            expect(style.nextElementSibling).toBe(override);
            expect(override!.sheet!.cssRules.length).toBe(2);
        }
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgb(102, 102, 102)');
        expect(getComputedStyle(container.querySelector('h1')!).color).toBe('rgb(140, 255, 140)');
    });

    it('should modify each property that has colors or images', () => {
        const style = document.createElement('style');
        document.head.append(style);
        const sheet = style.sheet!;
        const properties = new Set<string>();
        for (const name in document.documentElement.style) {
            properties.add(name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`).replace(/^(moz|webkit)-/, '-$1-'));
        }
        const iterated: string[] = [];
        const skipped: string[] = [];
        properties.forEach((property) => {
            sheet.insertRule(`a { ${property}: inherit; }`);
            let hasDeclarations = false;
            iterateCSSDeclarations((sheet.cssRules[0] as CSSStyleRule).style, () => hasDeclarations = true);
            let isColorRule = false;
            iterateColorRules([sheet.cssRules[0]], () => isColorRule = true);
            if (hasDeclarations) {
                iterated.push(property);
                if (!isColorRule) {
                    skipped.push(property);
                }
            }
            sheet.deleteRule(0);
        });
        style.remove();

        expect(iterated).toContain('background');
        expect(iterated).toContain('list-style');
        expect(iterated).toContain('text-decoration');
        expect(skipped).toEqual([]);
    });

    it('should render a style again after a big change only when the style was moved', async () => {
        container.innerHTML = multiline(
            '<style>',
            '    h1 { background: gray; }',
            '</style>',
            '<h1>Style with new siblings</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        const style = container.querySelector('style')!;
        const {sheet} = style.nextElementSibling as HTMLStyleElement;
        const rule = sheet!.cssRules[0];

        const elements = Array.from({length: 1200}, () => document.createElement('div'));
        container.prepend(...elements);
        await timeout(50);
        const override = style.nextElementSibling as HTMLStyleElement;
        expect(override.sheet).toBe(sheet);
        expect(override.sheet!.cssRules[0]).toBe(rule);

        container.prepend(style, ...elements);
        await timeout(50);
        expect((style.nextElementSibling as HTMLStyleElement).sheet!.cssRules.length).toBe(1);
        expect(getComputedStyle(container.querySelector('h1')!).backgroundColor).toBe('rgb(102, 102, 102)');
    });

    it('should render the last rules of a style again when its override was moved', async () => {
        container.innerHTML = '<style>h1 { color: red; }</style><h1>Moved override</h1>';
        createOrUpdateDynamicTheme(theme, null, false);
        const h1 = container.querySelector('h1')!;
        const style = container.querySelector('style')!;
        style.textContent = 'h1 { color: green; }';
        await timeout(50);
        const {color} = getComputedStyle(h1);
        expect(color).toBe('rgb(140, 255, 140)');

        if (!__PLUS__) {
            style.nextElementSibling!.remove();
        }
        await timeout(50);
        expect(getComputedStyle(h1).color).toBe(color);
    });

    it('should define the palette variables that are used in fixes', () => {
        container.innerHTML = '<style>h1 { background: #ffeedd; }</style><h1>Palette</h1><h2>Fix</h2>';
        const css = 'h2 { background: var(--darkreader-background-ffeedd); }';
        createOrUpdateDynamicTheme(theme, [{...fixesWithoutCSS[0], css}], false);
        const {backgroundColor} = getComputedStyle(container.querySelector('h1')!);
        expect(backgroundColor).not.toBe('rgb(255, 238, 221)');
        expect(getComputedStyle(container.querySelector('h2')!).backgroundColor).toBe(backgroundColor);
    });

    it('should update the palette only when the colors of the theme change', () => {
        container.innerHTML = '<style>h1 { background: #ffeedd; }</style><h1>Palette</h1>';
        createOrUpdateDynamicTheme(theme, fixesWithoutCSS, false);
        const setProperty = spyOn(CSSStyleDeclaration.prototype, 'setProperty').and.callThrough();
        createOrUpdateDynamicTheme({...theme}, fixesWithoutCSS, false);
        expect(setProperty).not.toHaveBeenCalled();
        createOrUpdateDynamicTheme({...theme, brightness: 60}, fixesWithoutCSS, false);
        expect(setProperty).toHaveBeenCalled();
    });

    it('should update colors made of channels when only the colors of the theme change', () => {
        container.innerHTML = multiline(
            '<style>',
            '    :root { --channels: 255, 238, 221; }',
            '    h1 { background: rgba(var(--channels), 0.8); color: rgb(var(--channels)); border: 1px solid rgba(var(--channels), 0.8); }',
            '</style>',
            '<h1>Channels</h1>',
        );
        const getColors = () => {
            const {backgroundColor, color, borderTopColor} = getComputedStyle(container.querySelector('h1')!);
            return [backgroundColor, color, borderTopColor];
        };
        const changedTheme = {...theme, brightness: 60, darkSchemeBackgroundColor: '#220044'};
        createOrUpdateDynamicTheme(changedTheme, fixesWithoutCSS, false);
        const expected = getColors();
        removeDynamicTheme();
        createOrUpdateDynamicTheme(theme, fixesWithoutCSS, false);
        createOrUpdateDynamicTheme(changedTheme, fixesWithoutCSS, false);
        expect(getColors()).toEqual(expected);
    });

    it('should update all colors when only the colors of the theme change', async () => {
        container.innerHTML = '<style>h1 { background: #ffeedd; color: #112233; }</style><h1 style="border: 1px solid #445566">Palette</h1>';
        const h1 = container.querySelector('h1')!;
        const getColors = () => {
            const {backgroundColor, color, borderTopColor} = getComputedStyle(h1);
            return [backgroundColor, color, borderTopColor];
        };
        const themes = [
            {...theme, darkSchemeBackgroundColor: '#220044'},
            {...theme, brightness: 60, sepia: 50},
        ];
        const expected = themes.map((t) => {
            createOrUpdateDynamicTheme(t, fixesWithoutCSS, false);
            const colors = getColors();
            removeDynamicTheme();
            return colors;
        });
        createOrUpdateDynamicTheme(theme, fixesWithoutCSS, false);
        const override = (container.querySelector('style')!.nextElementSibling as HTMLStyleElement).sheet!.cssRules[0];
        const original = getColors();
        themes.forEach((t, i) => {
            createOrUpdateDynamicTheme(t, fixesWithoutCSS, false);
            expect(getColors()).toEqual(expected[i]);
            expect(getColors()).not.toEqual(original);
        });
        expect((container.querySelector('style')!.nextElementSibling as HTMLStyleElement).sheet!.cssRules[0]).toBe(override);

        // Not only the colors change, so everything is rendered again
        createOrUpdateDynamicTheme({...theme, textStroke: 0.5}, fixesWithoutCSS, false);
        expect(getColors()).toEqual(original);
    });
});
