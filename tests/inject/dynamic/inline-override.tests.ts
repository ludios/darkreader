import '../support/polyfills';
import {DEFAULT_THEME} from '../../../src/defaults';
import {createOrUpdateDynamicTheme, removeDynamicTheme} from '../../../src/inject/dynamic-theme';
import {variablesStore} from '../../../src/inject/dynamic-theme/variables';
import {multiline, timeout} from '../support/test-utils';

declare const __PLUS__: boolean;

const theme = {
    ...DEFAULT_THEME,
    darkSchemeBackgroundColor: 'black',
    darkSchemeTextColor: 'white',
};
let container: HTMLElement;

beforeEach(() => {
    container = document.body;
    container.innerHTML = '';
});

afterEach(() => {
    removeDynamicTheme();
    container.innerHTML = '';
});

describe('INLINE STYLES', () => {
    it('should override inline style', () => {
        container.innerHTML = '<span style="color: red;">Inline style override</span>';
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(document.querySelector('span')!).color).toBe('rgb(255, 26, 26)');
    });

    it('should handle a background attribute with quotes and brackets', async () => {
        const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect transform="scale(2)" width="4" height="4" fill="white"/></svg>';
        container.setAttribute('background', `data:image/svg+xml;utf8,${svg}`);
        createOrUpdateDynamicTheme(theme, null, false);
        await timeout(100);
        const {backgroundImage} = getComputedStyle(container);
        container.removeAttribute('background');
        expect(backgroundImage).toMatch(/^url\("(blob|data):.*"\)$/);
        expect(backgroundImage).not.toContain('fill');
    });

    it('should watch for inline style change', async () => {
        container.innerHTML = '<span style="color: red;">Watch inline style</span>';
        createOrUpdateDynamicTheme(theme, null, false);
        const span = document.querySelector('span')!;
        expect(getComputedStyle(span).color).toBe('rgb(255, 26, 26)');

        span.style.color = 'green';
        await timeout(0);
        expect(getComputedStyle(span).color).toBe('rgb(140, 255, 140)');
    });

    it('should override only a single inline style property', async () => {
        container.innerHTML = multiline(
            '<style>.bg-gray { background: gray; }</style>',
            '<span class="bg-gray" style="color: red;">Inline style override</span>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        const span = container.querySelector('span')!;
        expect(getComputedStyle(span).backgroundColor).toBe('rgb(102, 102, 102)');
        expect(getComputedStyle(span).color).toBe('rgb(255, 26, 26)');

        span.style.color = 'green';
        await timeout(0);
        expect(getComputedStyle(span).color).toBe('rgb(140, 255, 140)');
        expect(getComputedStyle(span).backgroundColor).toBe('rgb(102, 102, 102)');
    });

    it('should override the bgcolor attribute', () => {
        container.innerHTML = '<table><tr><td bgcolor="red">Cell with bgcolor</td></tr></table>';
        createOrUpdateDynamicTheme(theme, null, false);
        const td = container.querySelector('td')!;
        expect(getComputedStyle(td).backgroundColor).not.toBe('rgb(255, 0, 0)');
        if (!__PLUS__) {
            expect(td.hasAttribute('data-darkreader-inline-bgcolor')).toBe(true);
            expect(td.style.getPropertyValue('--darkreader-inline-bgcolor')).not.toBe('');
        }
    });

    it('should override inline style with unformatted values', () => {
        container.innerHTML = '<span style="color:rgb(255,0,0,.87)">Unformatted inline style</span>';
        createOrUpdateDynamicTheme(theme, null, false);
        const span = container.querySelector('span')!;
        expect(getComputedStyle(span).color).toBe('rgba(255, 26, 26, 0.87)');
    });

    it('should override inline value regardless of its position', () => {
        container.innerHTML = [
            '<span id="mid" style="font-size:10px;color:rgb(255,0,0,.87)">mid</span>',
            '<span id="start" style="color:rgb(255,0,0,.87)">start</span>',
        ].join('\n');
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(container.querySelector('#mid')!).color).toBe('rgba(255, 26, 26, 0.87)');
        expect(getComputedStyle(container.querySelector('#start')!).color).toBe('rgba(255, 26, 26, 0.87)');
    });

    it('should override inline shorthand properties', () => {
        container.innerHTML = '<span style="border-color: red; border-style: solid; border-width: 1px">inline border shorthand</span>';
        createOrUpdateDynamicTheme(theme, null, false);
        const span = container.querySelector('span')!;
        expect(getComputedStyle(span).borderTopColor).toBe('rgb(179, 0, 0)');
        expect(getComputedStyle(span).borderBottomColor).toBe('rgb(179, 0, 0)');
        expect(getComputedStyle(span).borderLeftColor).toBe('rgb(179, 0, 0)');
        expect(getComputedStyle(span).borderRightColor).toBe('rgb(179, 0, 0)');
    });

    it('should override inline styles after disabling and enabling', () => {
        container.innerHTML = '<span style="color: red;">Toggle inline style</span>';
        createOrUpdateDynamicTheme(theme, null, false);
        const span = container.querySelector('span')!;
        expect(getComputedStyle(span).color).toBe('rgb(255, 26, 26)');

        removeDynamicTheme();
        createOrUpdateDynamicTheme(theme, null, false);
        expect(getComputedStyle(span).color).toBe('rgb(255, 26, 26)');
    });

    it('should clean up the customProp after originial is gone', async () => {
        container.innerHTML = '<span style="color: red;">Watch inline style</span>';
        createOrUpdateDynamicTheme(theme, null, false);
        const span = document.querySelector('span')!;
        expect(getComputedStyle(span).color).toBe('rgb(255, 26, 26)');
        if (!__PLUS__) {
            expect(span.getAttribute('style')!.startsWith('color: red; --darkreader-inline-color:')).toBeTrue();
            expect(span.getAttribute('style')!.includes('--darkreader-inline-color: var(--darkreader-text-ff0000, #ff1a1a);')).toBe(true);
        }

        span.style.color = '';
        await timeout(0);
        expect(getComputedStyle(span).color).toBe('rgb(255, 255, 255)');
        if (!__PLUS__) {
            expect(span.getAttribute('style')).toBe('');
        }
    });

    it(`shouldn't touch rel="mask-icon"`, async () => {
        container.innerHTML = '<link rel="mask-icon" color="red">';
        createOrUpdateDynamicTheme(theme, null, false);

        const maskIcon = document.querySelector('link[rel="mask-icon"]')!;
        expect(maskIcon.getAttribute('style')).toBe(null);
    });

    it(`shouldn't touch a "none" value for fill`, async () => {
        container.innerHTML = `<svg> <rect width="100" height="100" fill="none" /></svg>`;
        container.innerHTML += `<style> rect[width][height] { fill: red }</style>`;
        createOrUpdateDynamicTheme(theme, null, false);

        const rect = container.querySelector('rect')!;
        expect(getComputedStyle(rect).fill).toBe('rgb(255, 26, 26)');
    });

    it('should override fill attribute', () => {
        container.innerHTML = `<svg><text fill="black">SVG text fill</text></svg>`;
        createOrUpdateDynamicTheme(theme, null, false);
        const text = container.querySelector('text')!;
        expect(getComputedStyle(text).fill).toBe('rgb(255, 255, 255)');
    });

    it('should override stroke attribute', () => {
        container.innerHTML = `<svg><line x1="0" y1="0" x2="10" y2="10" stroke="black" /></svg>`;
        createOrUpdateDynamicTheme(theme, null, false);
        const line = container.querySelector('line')!;
        expect(getComputedStyle(line).stroke).toBe('rgb(128, 128, 128)');
    });

    it('should override stop-color attribute', () => {
        container.innerHTML = `<svg><defs><linearGradient><stop offset="0%" stop-color="white" /></linearGradient></defs></svg>`;
        createOrUpdateDynamicTheme(theme, null, false);
        const stop = container.querySelector('stop')!;
        expect(getComputedStyle(stop).stopColor).toBe('rgb(0, 0, 0)');
    });

    it('should resolve variable type in SVG stroke attribute', async () => {
        container.innerHTML = multiline(
            '<style>:root { --accent: red; }</style>',
            '<svg><path d="M0,0 L10,10" stroke="var(--accent)" fill="none" /></svg>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        const path = container.querySelector('path')!;
        await timeout(0);
        expect(getComputedStyle(path).stroke).toBe('rgb(255, 26, 26)');
    });

    it('should invert dark SVG logos that have text outside of ASCII', async () => {
        for (const title of ['Logo', 'Lögo', 'Логотип', '😀']) {
            container.innerHTML = multiline(
                '<svg class="logo" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" width="8" height="8">',
                `    <title>${title}</title>`,
                '    <circle fill="black" cx="4" cy="4" r="3" data-größe="3" />',
                '</svg>',
                '<span style="color: red;">Text</span>',
            );
            createOrUpdateDynamicTheme(theme, null, false);
            const svg = container.querySelector('svg')!;
            for (let i = 0; i < 40 && !svg.hasAttribute('data-darkreader-inline-invert'); i++) {
                await timeout(50);
            }
            expect(svg.hasAttribute('data-darkreader-inline-invert')).withContext(title).toBeTrue();
            expect(getComputedStyle(container.querySelector('span')!).color).withContext(title).toBe('rgb(255, 26, 26)');
            removeDynamicTheme();
        }
    });

    it('should handle inline style changes from several mutation batches in one frame', async () => {
        container.innerHTML = multiline(
            '<span style="color: red;">1</span>',
            '<span style="color: red;">2</span>',
            '<span style="color: red;">3</span>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        const spans = Array.from(container.querySelectorAll('span'));

        // Each microtask gets its own mutation batch
        for (const span of spans) {
            span.style.color = 'green';
            await Promise.resolve();
        }
        await timeout(100);
        spans.forEach((span) => expect(getComputedStyle(span).color).toBe('rgb(140, 255, 140)'));
    });

    it('should not override inline styles after the theme is removed during a pause in handling changes', async () => {
        container.innerHTML = multiline(
            '<span class="busy" style="color: red;">Busy</span>',
            '<span class="late">Late</span>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        const busy = container.querySelector<HTMLElement>('.busy')!;
        const late = container.querySelector<HTMLElement>('.late')!;

        // Many mutation batches in a short time pause the handling of changes for 2 seconds
        for (let i = 0; i < 60; i++) {
            busy.style.color = i % 2 ? 'red' : 'blue';
            await Promise.resolve();
        }
        late.style.color = 'green';
        await Promise.resolve();
        removeDynamicTheme();

        await timeout(2500);
        expect(late.getAttribute('style')).toBe('color: green;');
    });

    it('should handle pending inline style changes when the theme is updated', async () => {
        container.innerHTML = multiline(
            '<span class="first" style="color: red;">First</span>',
            '<span class="second" style="color: red;">Second</span>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        const first = container.querySelector<HTMLElement>('.first')!;
        const second = container.querySelector<HTMLElement>('.second')!;
        expect(second.hasAttribute('data-darkreader-inline-color')).toBeTrue();

        // The first change is handled right away, the next one waits for the next frame
        first.style.color = 'green';
        await Promise.resolve();
        second.removeAttribute('style');
        await Promise.resolve();
        createOrUpdateDynamicTheme({...theme, sepia: 50}, null, false);

        await timeout(100);
        expect(second.hasAttribute('data-darkreader-inline-color')).toBeFalse();
    });

    it('should handle inline style changes not delivered yet when the theme is updated', async () => {
        container.innerHTML = '<span style="color: red;">Text</span>';
        createOrUpdateDynamicTheme(theme, null, false);
        const span = container.querySelector('span')!;
        expect(span.hasAttribute('data-darkreader-inline-color')).toBeTrue();

        // The mutation observer gets the change only after this task
        span.removeAttribute('style');
        createOrUpdateDynamicTheme({...theme, sepia: 50}, null, false);

        await timeout(100);
        expect(span.hasAttribute('data-darkreader-inline-color')).toBeFalse();
    });

    it('should update inline colors when the theme changes', () => {
        container.innerHTML = '<span style="color: #333333; background-color: #fafafa;">Text</span>';
        const span = container.querySelector('span')!;
        const themes = [
            {...theme, darkSchemeBackgroundColor: '#331122', darkSchemeTextColor: '#ddeeff'},
            {...theme, sepia: 50},
            {...theme, mode: 0 as const},
        ];
        const expected = themes.map((t) => {
            createOrUpdateDynamicTheme(t, null, false);
            const {color, backgroundColor} = getComputedStyle(span);
            removeDynamicTheme();
            return {color, backgroundColor};
        });

        createOrUpdateDynamicTheme(theme, null, false);
        themes.forEach((t, i) => {
            createOrUpdateDynamicTheme(t, null, false);
            const {color, backgroundColor} = getComputedStyle(span);
            expect({color, backgroundColor}).toEqual(expected[i]);
        });
    });

    it('should update SVG logos when the mode or the correction of icons changes', async () => {
        container.innerHTML = multiline(
            '<svg class="logo" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" width="8" height="8">',
            '    <path fill="#111111" d="M0 0h4v4z"></path>',
            '</svg>',
        );
        const svg = container.querySelector('svg')!;
        const path = container.querySelector('path')!;
        const waitForInversion = async () => {
            for (let i = 0; i < 40 && !svg.hasAttribute('data-darkreader-inline-invert'); i++) {
                await timeout(50);
            }
            expect(svg.hasAttribute('data-darkreader-inline-invert')).toBeTrue();
        };

        createOrUpdateDynamicTheme(theme, null, false);
        await waitForInversion();

        const withoutInversion = [{mode: 0 as const}, {correctIconsAndBackdrops: false}];
        for (const options of [...withoutInversion, ...withoutInversion]) {
            createOrUpdateDynamicTheme({...theme, ...options}, null, false);
            await timeout(0);
            expect(svg.hasAttribute('data-darkreader-inline-invert')).toBeFalse();
            expect(path.hasAttribute('data-darkreader-inline-fill')).toBeTrue();

            createOrUpdateDynamicTheme(theme, null, false);
            await waitForInversion();
            expect(path.hasAttribute('data-darkreader-inline-fill')).toBeFalse();
        }

        removeDynamicTheme();
        createOrUpdateDynamicTheme({...theme, correctIconsAndBackdrops: false}, null, false);
        expect(svg.hasAttribute('data-darkreader-inline-invert')).toBeFalse();
    });

    it('should restore the palette when the page removes the variables style', async () => {
        const fixes = [{url: ['*'], invert: [], css: '', ignoreInlineStyle: [], ignoreImageAnalysis: [], ignoreCSSUrl: [], disableStyleSheetsProxy: false, disableCustomElementRegistryProxy: false}];
        container.innerHTML = '<span style="color: #123456;">Text</span>';
        const span = container.querySelector('span')!;
        createOrUpdateDynamicTheme(theme, fixes, false);
        createOrUpdateDynamicTheme({...theme, darkSchemeTextColor: 'red'}, fixes, false);
        const {color} = getComputedStyle(span);

        document.querySelector('.darkreader--variables')!.remove();
        await timeout(100);
        expect(document.querySelector('.darkreader--variables')).not.toBeNull();
        expect(getComputedStyle(span).color).toBe(color);
    });

    it('should measure all SVG elements before overriding them', async () => {
        container.innerHTML = Array.from({length: 5}, () => '<svg width="100" height="100"><rect width="100" height="100" fill="white" /></svg>').join('');
        const getBoundingClientRect = Element.prototype.getBoundingClientRect;
        const overriddenCounts: number[] = [];
        Element.prototype.getBoundingClientRect = function () {
            overriddenCounts.push(container.querySelectorAll('rect[data-darkreader-inline-fill]').length);
            return getBoundingClientRect.call(this);
        };
        try {
            createOrUpdateDynamicTheme(theme, null, false);
            await timeout(0);
        } finally {
            Element.prototype.getBoundingClientRect = getBoundingClientRect;
        }

        expect(overriddenCounts).toEqual(Array.from({length: 10}, () => 0));
        container.querySelectorAll('rect').forEach((rect) => {
            expect(getComputedStyle(rect).fill).toBe('rgb(0, 0, 0)');
        });
    });

    it('should prefer the fill of an inline style over the attribute', async () => {
        container.innerHTML = [
            '<svg width="100" height="100"><rect width="100" height="100" fill="white" style="fill: red" /></svg>',
            '<svg width="100" height="100"><rect width="100" height="100" fill="white" /></svg>',
        ].join('');
        createOrUpdateDynamicTheme(theme, null, false);
        await timeout(50);
        const [withStyle, withoutStyle] = Array.from(container.querySelectorAll('rect'));
        const {fill} = getComputedStyle(withStyle);
        expect(fill).not.toBe('rgb(0, 0, 0)');
        expect(getComputedStyle(withoutStyle).fill).toBe('rgb(0, 0, 0)');

        withStyle.setAttribute('fill', 'yellow');
        withoutStyle.style.fill = 'red';
        await timeout(50);
        expect(getComputedStyle(withStyle).fill).toBe(fill);
        expect(getComputedStyle(withoutStyle).fill).toBe(fill);
    });

    it('should override each property that has a color', () => {
        const styles = [
            'background: red', 'background-color: red',
            'border: 1px solid red', 'border-color: red', 'border-top: 1px solid red', 'border-left-color: red',
            'box-shadow: 0 0 1px red', 'color: red', 'fill: red', 'outline: 1px solid red', 'outline-color: red',
            'stop-color: red', 'stroke: red', 'width: 1px; COLOR: red',
        ];
        container.innerHTML = styles.map((style) => `<span style="${style}">Text</span>`).join('');
        createOrUpdateDynamicTheme(theme, null, false);
        container.querySelectorAll('span').forEach((span, i) => {
            expect(span.getAttributeNames().some((name) => name.startsWith('data-darkreader-inline-'))).withContext(styles[i]).toBeTrue();
        });
    });

    it('should look for variables only in the inline styles that have them', async () => {
        const addInlineStyle = spyOn(variablesStore, 'addInlineStyleForMatching').and.callThrough();
        container.innerHTML = '<span style="color: red;">Color</span><b style="--text: red;">Variable</b><i style="color: var(--text);">Dependent</i>';
        createOrUpdateDynamicTheme(theme, null, false);
        const getElements = () => addInlineStyle.calls.allArgs().map(([style]) => Array.from(container.children).findIndex((el) => (el as HTMLElement).style === style));
        expect(new Set(getElements())).toEqual(new Set([1, 2]));

        addInlineStyle.calls.reset();
        container.querySelector('span')!.style.transform = 'none';
        await timeout(50);
        expect(getElements()).toEqual([]);
    });
});
