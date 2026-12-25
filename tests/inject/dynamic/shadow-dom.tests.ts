import '../support/polyfills';
import {DEFAULT_THEME} from '../../../src/defaults';
import type {DynamicThemeFix} from '../../../src/definitions';
import {createOrUpdateDynamicTheme, removeDynamicTheme} from '../../../src/inject/dynamic-theme';
import {isFirefox, isSafari} from '../../../src/utils/platform';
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

describe('SHADOW DOM', () => {
    it('should add static overrides', async () => {
        container.innerHTML = multiline(
            '<div class="shadow-dom-wrapper"></div>',
        );
        document.querySelector('.shadow-dom-wrapper')!.attachShadow({mode: 'open'});
        createOrUpdateDynamicTheme(theme, null, false);
        const shadowRoot = document.querySelector('.shadow-dom-wrapper')!.shadowRoot!;
        if (__PLUS__) {
            expect(shadowRoot.adoptedStyleSheets.length).toBeGreaterThan(0);
            return;
        }
        expect(shadowRoot.firstElementChild!.classList.contains('darkreader--inline')).toBe(true);
        expect(shadowRoot.firstElementChild!.nextElementSibling!.classList.contains('darkreader--override')).toBe(true);
        expect(shadowRoot.firstElementChild!.nextElementSibling!.nextElementSibling!.classList.contains('darkreader--invert')).toBe(true);
    });

    it('should override styles', async () => {
        container.innerHTML = multiline(
            '<div class="shadow-dom-wrapper"></div>',
        );
        const shadow = document.querySelector('.shadow-dom-wrapper')!.attachShadow({mode: 'open'});
        const style = document.createElement('style');
        style.classList.add('test-case-style');
        shadow.appendChild(style);
        style.sheet!.insertRule('h1 { color: gray }');
        style.sheet!.insertRule('strong { color: red }');
        const h1 = document.createElement('h1');
        h1.appendChild(document.createElement('strong'));
        shadow.appendChild(h1);
        createOrUpdateDynamicTheme(theme, null, false);

        const shadowRoot = document.querySelector('.shadow-dom-wrapper')!.shadowRoot!;
        expect(getComputedStyle(shadowRoot.querySelector('h1')!).color).toBe('rgb(141, 141, 141)');
        expect(getComputedStyle(shadowRoot.querySelector('strong')!).color).toBe('rgb(255, 26, 26)');
        if (!__PLUS__) {
            const testCase = shadowRoot.querySelector('.test-case-style')!;
            expect(testCase.nextElementSibling!.classList.contains('darkreader--sync')).toBe(true);
            expect((testCase.nextElementSibling as HTMLStyleElement).sheet!.cssRules.length).toBe(2);
        }
    });

    it('should react to DOM changes', async () => {
        container.innerHTML = multiline(
            '<div class="shadow-dom-wrapper"></div>',
        );
        const shadow = document.querySelector('.shadow-dom-wrapper')!.attachShadow({mode: 'open'});

        createOrUpdateDynamicTheme(theme, null, false);
        const style = document.createElement('style');
        style.classList.add('test-case-style');
        shadow.appendChild(style);
        style.sheet!.insertRule('h1 { color: gray }');
        style.sheet!.insertRule('strong { color: red }');
        const h1 = document.createElement('h1');
        h1.appendChild(document.createElement('strong'));
        shadow.appendChild(h1);

        await timeout(0);
        const shadowRoot = document.querySelector('.shadow-dom-wrapper')!.shadowRoot!;
        expect(getComputedStyle(shadowRoot.querySelector('h1')!).color).toBe('rgb(141, 141, 141)');
        expect(getComputedStyle(shadowRoot.querySelector('strong')!).color).toBe('rgb(255, 26, 26)');
        if (!__PLUS__) {
            const testCase = shadowRoot.querySelector('.test-case-style')!;
            expect(shadowRoot.firstElementChild!.classList.contains('darkreader--inline')).toBe(true);
            expect(shadowRoot.firstElementChild!.nextElementSibling!.classList.contains('darkreader--override')).toBe(true);
            expect(testCase.nextElementSibling!.classList.contains('darkreader--sync')).toBe(true);
            expect((testCase.nextElementSibling as HTMLStyleElement).sheet!.cssRules.length).toBe(2);
        }
    });

    it('should override inline styles', async () => {
        container.innerHTML = multiline(
            '<div class="shadow-dom-wrapper"></div>',
        );
        const shadow = document.querySelector('.shadow-dom-wrapper')!.attachShadow({mode: 'open'});

        createOrUpdateDynamicTheme(theme, null, false);
        const standardElement = document.createElement('p');
        standardElement.style.color = 'red';
        shadow.appendChild(standardElement);

        await timeout(0);
        const shadowRoot = document.querySelector('.shadow-dom-wrapper')!.shadowRoot!;
        expect(getComputedStyle(shadowRoot.querySelector('p')!).color).toBe('rgb(255, 26, 26)');
    });

    it('should handle defined custom elements', async () => {
        container.innerHTML = multiline(
            '<custom-element>',
            '</custom-element>',
        );
        class CustomElement extends HTMLElement {
            constructor() {
                super();
                const shadowRoot = this.attachShadow({mode: 'open'});
                const style = document.createElement('style');
                style.textContent = 'p { color: pink }';
                const paragraph = document.createElement('p');
                paragraph.textContent = 'Some text content that should be pink.';

                shadowRoot.append(style);
                shadowRoot.append(paragraph);
            }
        }
        customElements.define('custom-element', CustomElement);

        createOrUpdateDynamicTheme(theme, null, false);
        const shadowRoot = document.querySelector('custom-element')!.shadowRoot!;
        expect(getComputedStyle(shadowRoot.querySelector('p')!).color).toBe('rgb(255, 198, 208)');
    });

    it('should react to defined custom elements', async () => {
        container.innerHTML = multiline(
            '<delayed-custom-element>',
            '</delayed-custom-element>',
        );
        class DelayedCustomElement extends HTMLElement {
            constructor() {
                super();
                const shadowRoot = this.attachShadow({mode: 'open'});
                const style = document.createElement('style');
                style.textContent = 'p { color: pink }';
                const paragraph = document.createElement('p');
                paragraph.textContent = 'Some text content that should be pink.';

                shadowRoot.append(style);
                shadowRoot.append(paragraph);
            }
        }

        createOrUpdateDynamicTheme(theme, null, false);
        customElements.define('delayed-custom-element', DelayedCustomElement);
        await timeout(0);
        const shadowRoot = document.querySelector('delayed-custom-element')!.shadowRoot!;
        expect(getComputedStyle(shadowRoot.querySelector('p')!).color).toBe('rgb(255, 198, 208)');
    });

    it('should override styles', async () => {
        // Firefox by default doesn't enable the CSSStyleSheet constructor.
        if (isFirefox || isSafari) {
            return;
        }

        container.innerHTML = multiline(
            '<div class="shadow-dom-wrapper"></div>',
        );

        const newRule = new CSSStyleSheet();
        newRule.insertRule(':host { --red: red }');

        const shadow = document.querySelector('.shadow-dom-wrapper')!.attachShadow({mode: 'open'});
        shadow.adoptedStyleSheets = [newRule];

        const style = document.createElement('style');
        style.classList.add('test-case-style');
        shadow.appendChild(style);
        style.sheet!.insertRule('h1 { color: var(--red) }');

        const h1 = document.createElement('h1');
        shadow.appendChild(h1);

        createOrUpdateDynamicTheme(theme, null, false);

        const shadowRoot = document.querySelector('.shadow-dom-wrapper')!.shadowRoot!;
        const darkendH1 = shadowRoot.querySelector('h1')!;
        if (!__PLUS__) {
            const testCase = shadowRoot.querySelector('.test-case-style')!;
            expect(testCase.nextElementSibling!.classList.contains('darkreader--sync')).toBe(true);
            expect((testCase.nextElementSibling as HTMLStyleElement).sheet!.cssRules.length).toBe(1);
            expect(shadowRoot.adoptedStyleSheets.length).toBe(2);
        }
        expect(getComputedStyle(darkendH1).color).toBe('rgb(255, 26, 26)');
    });

    function createHostsWithAdoptedSheet(sheet: CSSStyleSheet, count: number) {
        const wrapper = document.createElement('div');
        for (let i = 0; i < count; i++) {
            const host = document.createElement('div');
            const root = host.attachShadow({mode: 'open'});
            root.adoptedStyleSheets = [sheet];
            root.innerHTML = '<p>Text</p><span>Text</span>';
            wrapper.append(host);
        }
        return wrapper;
    }

    it('should update adopted sheet shared by multiple shadow roots', async () => {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync('p { color: pink }');
        container.append(createHostsWithAdoptedSheet(sheet, 3));
        const roots = Array.from(container.firstElementChild!.children).map((host) => host.shadowRoot!);

        createOrUpdateDynamicTheme(theme, null, false);
        await timeout(0);
        roots.forEach((root) => {
            expect(root.adoptedStyleSheets.length).toBe(2);
            expect(getComputedStyle(root.querySelector('p')!).color).toBe('rgb(255, 198, 208)');
        });

        sheet.insertRule('span { color: pink }', 1);
        await timeout(0);
        roots.forEach((root) => {
            expect(root.adoptedStyleSheets.length).toBe(2);
            expect(getComputedStyle(root.querySelector('span')!).color).toBe('rgb(255, 198, 208)');
        });
    });

    it('should update adopted sheet of shadow roots created before being attached', async () => {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync('p { color: pink }');
        createOrUpdateDynamicTheme(theme, null, false);
        // Enough owners for the proxy to look for garbage collected ones, while all of them are alive
        const host = createHostsWithAdoptedSheet(sheet, 257).firstElementChild!;
        container.append(host);
        await timeout(0);
        const root = host.shadowRoot!;
        expect(getComputedStyle(root.querySelector('p')!).color).toBe('rgb(255, 198, 208)');

        sheet.insertRule('span { color: pink }', 1);
        await timeout(0);
        expect(getComputedStyle(root.querySelector('span')!).color).toBe('rgb(255, 198, 208)');
    });

    it('should update adopted sheet changed while its shadow root is detached for a moment', async () => {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync('p { color: pink }');
        container.append(createHostsWithAdoptedSheet(sheet, 1));
        const host = container.firstElementChild!.firstElementChild!;
        const root = host.shadowRoot!;

        createOrUpdateDynamicTheme(theme, null, false);
        await timeout(0);
        expect(getComputedStyle(root.querySelector('p')!).color).toBe('rgb(255, 198, 208)');

        const parent = host.parentElement!;
        host.remove();
        sheet.insertRule('span { color: pink }', 1);
        parent.append(host);
        await timeout(0);
        expect(getComputedStyle(root.querySelector('span')!).color).toBe('rgb(255, 198, 208)');
    });

    it('should restore the overrides when the page sets the same adopted sheets again', async () => {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync('p { color: pink }');
        container.append(createHostsWithAdoptedSheet(sheet, 1));
        const root = container.firstElementChild!.firstElementChild!.shadowRoot!;

        createOrUpdateDynamicTheme(theme, null, false);
        await timeout(0);
        expect(getComputedStyle(root.querySelector('p')!).color).toBe('rgb(255, 198, 208)');

        root.adoptedStyleSheets = [sheet];
        await timeout(0);
        expect(root.adoptedStyleSheets.length).toBe(2);
        expect(getComputedStyle(root.querySelector('p')!).color).toBe('rgb(255, 198, 208)');
    });

    it('should react to reordered rules of adopted sheet', async () => {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync('p { color: pink } p { color: red }');
        container.append(createHostsWithAdoptedSheet(sheet, 2));
        const root = container.firstElementChild!.firstElementChild!.shadowRoot!;

        createOrUpdateDynamicTheme(theme, null, false);
        await timeout(0);
        expect(getComputedStyle(root.querySelector('p')!).color).toBe('rgb(255, 26, 26)');

        sheet.replaceSync('p { color: red } p { color: pink }');
        await timeout(0);
        expect(getComputedStyle(root.querySelector('p')!).color).toBe('rgb(255, 198, 208)');
    });

    it('should react to changed parents of rules of adopted sheet', async () => {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync('.one { & p { color: pink } } @media (min-width: 99999px) { @layer a { span { color: pink } } }');
        container.append(createHostsWithAdoptedSheet(sheet, 2));
        const host = container.firstElementChild!.firstElementChild!;
        const root = host.shadowRoot!;
        root.innerHTML = '<div class="one"><p>One</p></div><div class="two"><p>Two</p></div><span>Text</span>';

        createOrUpdateDynamicTheme(theme, null, false);
        await timeout(0);
        expect(getComputedStyle(root.querySelector('.one p')!).color).toBe('rgb(255, 198, 208)');
        expect(getComputedStyle(root.querySelector('.two p')!).color).toBe('rgb(255, 255, 255)');
        expect(getComputedStyle(root.querySelector('span')!).color).toBe('rgb(255, 255, 255)');

        sheet.replaceSync('.two { & p { color: pink } } @media (min-width: 1px) { @layer a { span { color: pink } } }');
        await timeout(0);
        expect(getComputedStyle(root.querySelector('.one p')!).color).toBe('rgb(255, 255, 255)');
        expect(getComputedStyle(root.querySelector('.two p')!).color).toBe('rgb(255, 198, 208)');
        expect(getComputedStyle(root.querySelector('span')!).color).toBe('rgb(255, 198, 208)');
    });

    it('should update adopted sheet overrides on theme change', async () => {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync('p { color: pink }');
        container.append(createHostsWithAdoptedSheet(sheet, 1));
        const root = container.firstElementChild!.firstElementChild!.shadowRoot!;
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
        await timeout(0);
        expect(getComputedStyle(root.querySelector('p')!).color).toBe('rgb(255, 198, 208)');

        createOrUpdateDynamicTheme({...theme, mode: 0}, fixes, false);
        await timeout(0);
        expect(root.adoptedStyleSheets.length).toBe(2);
        expect(getComputedStyle(root.querySelector('p')!).color).not.toBe('rgb(255, 198, 208)');

        createOrUpdateDynamicTheme(theme, fixes, false);
        await timeout(0);
        expect(root.adoptedStyleSheets.length).toBe(2);
        expect(getComputedStyle(root.querySelector('p')!).color).toBe('rgb(255, 198, 208)');
    });

    it('should handle an adopted sheet once on theme change, however many shadow roots share it', async () => {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync('p { color: pink } span { color: pink }');
        const hostsCount = 12;
        container.append(createHostsWithAdoptedSheet(sheet, hostsCount));
        const roots = Array.from(container.firstElementChild!.children).map((host) => host.shadowRoot!);
        createOrUpdateDynamicTheme(theme, null, false);
        await timeout(0);

        const descriptor = Object.getOwnPropertyDescriptor(CSSRule.prototype, 'cssText')!;
        let readsCount = 0;
        Object.defineProperty(CSSRule.prototype, 'cssText', {
            ...descriptor,
            get() {
                if (this.parentStyleSheet === sheet) {
                    readsCount++;
                }
                return descriptor.get!.call(this);
            },
        });
        try {
            createOrUpdateDynamicTheme({...theme, mode: 0}, null, false);
            await timeout(0);
        } finally {
            Object.defineProperty(CSSRule.prototype, 'cssText', descriptor);
        }

        // The 2 rules are read a few times, which is less than once for every shadow root
        expect(readsCount).toBeGreaterThan(0);
        expect(readsCount).toBeLessThan(hostsCount);
        roots.forEach((root) => {
            expect(root.adoptedStyleSheets.length).toBe(2);
            expect(getComputedStyle(root.querySelector('p')!).color).not.toBe('rgb(255, 198, 208)');
        });
    });

    async function waitFor(condition: () => boolean) {
        for (let i = 0; i < 80 && !condition(); i++) {
            await timeout(50);
        }
        expect(condition()).toBeTrue();
    }

    it('should forget removed shadow roots and handle their reattachment', async () => {
        // The Plus build doesn't put style elements into shadow roots
        if (__PLUS__) {
            return;
        }

        const sheet = new CSSStyleSheet();
        sheet.replaceSync('p { color: pink }');
        const removed = createHostsWithAdoptedSheet(sheet, 3);
        const kept = createHostsWithAdoptedSheet(sheet, 3);
        container.append(removed, kept);
        const removedRoot = removed.firstElementChild!.shadowRoot!;
        const keptRoot = kept.firstElementChild!.shadowRoot!;

        createOrUpdateDynamicTheme(theme, null, false);
        await timeout(0);
        expect(removedRoot.adoptedStyleSheets.length).toBe(2);
        expect(removedRoot.querySelector('.darkreader--inline')).not.toBeNull();

        removed.remove();
        await waitFor(() => removedRoot.adoptedStyleSheets.length === 1);
        expect(removedRoot.querySelector('.darkreader--inline')).toBeNull();

        sheet.insertRule('span { color: pink }', 1);
        await timeout(0);
        expect(getComputedStyle(keptRoot.querySelector('span')!).color).toBe('rgb(255, 198, 208)');

        container.append(removed);
        await timeout(0);
        expect(removedRoot.adoptedStyleSheets.length).toBe(2);
        expect(removedRoot.querySelector('.darkreader--inline')).not.toBeNull();
        expect(getComputedStyle(removedRoot.querySelector('span')!).color).toBe('rgb(255, 198, 208)');

        const style = document.createElement('style');
        style.textContent = 'b { color: pink }';
        const bold = document.createElement('b');
        const inline = document.createElement('i');
        inline.style.color = 'pink';
        removedRoot.append(style, bold, inline);
        await timeout(0);
        expect(getComputedStyle(bold).color).toBe('rgb(255, 198, 208)');
        expect(inline.hasAttribute('data-darkreader-inline-color')).toBe(true);
    });

    it('should not keep overrides of inline styles removed in forgotten shadow roots', async () => {
        // The Plus build doesn't put style elements into shadow roots
        if (__PLUS__) {
            return;
        }

        const host = document.createElement('div');
        const root = host.attachShadow({mode: 'open'});
        root.innerHTML = '<style>p { color: pink }</style><p style="color: red">Text</p>';
        const paragraph = root.querySelector('p')!;
        container.append(host);

        createOrUpdateDynamicTheme(theme, null, false);
        await timeout(0);
        expect(getComputedStyle(paragraph).color).toBe('rgb(255, 26, 26)');

        host.remove();
        await waitFor(() => root.querySelector('.darkreader--inline') == null);
        paragraph.removeAttribute('style');
        container.append(host);
        await timeout(0);
        expect(root.querySelector('.darkreader--inline')).not.toBeNull();
        expect(getComputedStyle(paragraph).color).toBe('rgb(255, 198, 208)');
    });

    it('should forget links that stopped being style sheets in removed shadow roots', async () => {
        // The Plus build doesn't put style elements into shadow roots
        if (__PLUS__) {
            return;
        }

        const host = document.createElement('div');
        const root = host.attachShadow({mode: 'open'});
        const link = document.createElement('link');
        link.rel = 'stylesheet';
        link.href = `data:text/css;utf8,${encodeURIComponent('p { color: pink }')}`;
        const paragraph = document.createElement('p');
        root.append(link, paragraph);
        container.append(host);

        createOrUpdateDynamicTheme(theme, null, false);
        await waitFor(() => getComputedStyle(paragraph).color === 'rgb(255, 198, 208)');

        link.rel = 'preload';
        host.remove();
        await waitFor(() => root.querySelector('.darkreader--inline') == null);
        expect(root.querySelector('.darkreader')).toBeNull();
    });

    it('should not leave styles in forgotten shadow roots after disabling', async () => {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync('p { color: pink }');
        const removed = createHostsWithAdoptedSheet(sheet, 1);
        container.append(removed);
        const root = removed.firstElementChild!.shadowRoot!;
        const inline = document.createElement('i');
        inline.style.color = 'pink';
        root.append(inline);

        createOrUpdateDynamicTheme(theme, null, false);
        await timeout(0);
        expect(getComputedStyle(inline).color).toBe('rgb(255, 198, 208)');
        expect(root.adoptedStyleSheets.length).toBe(2);

        removed.remove();
        await waitFor(() => root.adoptedStyleSheets.length === 1);
        removeDynamicTheme();
        container.append(removed);
        await timeout(0);
        expect(root.querySelector('.darkreader')).toBeNull();
        expect(getComputedStyle(inline).color).toBe('rgb(255, 192, 203)');
        expect(getComputedStyle(root.querySelector('p')!).color).toBe('rgb(255, 192, 203)');
    });

    it('should update all rules of an adopted sheet along with a new one after a variable got another type', async () => {
        container.innerHTML = '<style>:root { --mixed: linear-gradient(white, red); }</style><div></div>';
        const root = container.querySelector('div')!.attachShadow({mode: 'open'});
        root.innerHTML = '<p>Adopted</p>';
        const sheet = new CSSStyleSheet();
        sheet.replaceSync('p { box-shadow: 0 0 1px var(--mixed); }');
        root.adoptedStyleSheets = [sheet];
        createOrUpdateDynamicTheme(theme, null, false);
        await timeout(50);

        sheet.insertRule('p { color: red; }', 1);
        await timeout(50);
        const override = root.adoptedStyleSheets[1];
        expect(override.cssRules.length).toBe(3);
        expect((override.cssRules[1] as CSSStyleRule).style.boxShadow).toBe('0 0 1px var(--darkreader-bg--mixed)');
        expect(getComputedStyle(root.querySelector('p')!).color).toBe('rgb(255, 26, 26)');
    });
});
