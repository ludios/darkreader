import '../support/polyfills';
import {DEFAULT_THEME} from '../../../src/defaults';
import {createOrUpdateDynamicTheme, removeDynamicTheme} from '../../../src/inject/dynamic-theme';
import {removeNode} from '../../../src/inject/utils/dom';
import {timeout} from '../support/test-utils';

const originalContentAttr = 'data-darkreader-original-content';

describe('META THEME COLOR', () => {
    let meta: HTMLMetaElement;

    beforeEach(() => {
        meta = document.createElement('meta');
        meta.name = 'theme-color';
        meta.content = '#ffffff';
        document.head.appendChild(meta);
    });

    afterEach(() => {
        removeDynamicTheme();
        removeNode(meta);
    });

    it('should keep the original color on the element while the theme changes it', () => {
        createOrUpdateDynamicTheme(DEFAULT_THEME, null, false);
        expect(meta.content).not.toBe('#ffffff');
        expect(meta.getAttribute(originalContentAttr)).toBe('#ffffff');

        removeDynamicTheme();
        expect(meta.content).toBe('#ffffff');
        expect(meta.hasAttribute(originalContentAttr)).toBe(false);
    });

    it('should take the color the page set while the theme was off', () => {
        createOrUpdateDynamicTheme(DEFAULT_THEME, null, false);
        removeDynamicTheme();
        meta.content = '#000000';
        createOrUpdateDynamicTheme(DEFAULT_THEME, null, false);
        expect(meta.getAttribute(originalContentAttr)).toBe('#000000');

        removeDynamicTheme();
        expect(meta.content).toBe('#000000');
    });

    it('should trust the original an earlier instance left on the element', () => {
        meta.content = '#181a1b';
        meta.setAttribute(originalContentAttr, '#ffffff');
        createOrUpdateDynamicTheme(DEFAULT_THEME, null, false);
        expect(meta.getAttribute(originalContentAttr)).toBe('#ffffff');

        removeDynamicTheme();
        expect(meta.content).toBe('#ffffff');
    });

    it('should change a meta element added later', async () => {
        removeNode(meta);
        createOrUpdateDynamicTheme(DEFAULT_THEME, null, false);
        document.head.appendChild(meta);
        await timeout(0);
        expect(meta.content).not.toBe('#ffffff');
        expect(meta.getAttribute(originalContentAttr)).toBe('#ffffff');
    });

    it('should keep a color that the page sets while the theme is on', () => {
        createOrUpdateDynamicTheme(DEFAULT_THEME, null, false);
        meta.content = '#cc0000';
        createOrUpdateDynamicTheme({...DEFAULT_THEME, brightness: 90}, null, false);
        expect(meta.getAttribute(originalContentAttr)).toBe('#cc0000');
        expect(meta.content).not.toBe('#cc0000');

        meta.content = '#00cc00';
        removeDynamicTheme();
        expect(meta.content).toBe('#00cc00');
        expect(meta.hasAttribute(originalContentAttr)).toBe(false);
    });

    it('should change the elements for each color scheme', () => {
        meta.media = '(prefers-color-scheme: light)';
        const other = document.createElement('meta');
        other.name = 'theme-color';
        other.media = '(prefers-color-scheme: dark)';
        other.content = '#eeeeee';
        document.head.appendChild(other);

        createOrUpdateDynamicTheme(DEFAULT_THEME, null, false);
        expect(meta.content).not.toBe('#ffffff');
        expect(other.content).not.toBe('#eeeeee');

        removeDynamicTheme();
        expect(meta.content).toBe('#ffffff');
        expect(other.content).toBe('#eeeeee');
        removeNode(other);
    });

    it('should change the elements for each color scheme when they are added later', async () => {
        removeNode(meta);
        createOrUpdateDynamicTheme(DEFAULT_THEME, null, false);
        const other = document.createElement('meta');
        other.name = 'theme-color';
        other.media = '(prefers-color-scheme: dark)';
        other.content = '#eeeeee';
        document.head.append(meta, other);
        await timeout(0);
        expect(meta.content).not.toBe('#ffffff');
        expect(other.content).not.toBe('#eeeeee');
        removeNode(other);
    });

    it('should not bring back the previous theme when an element was just added', async () => {
        createOrUpdateDynamicTheme({...DEFAULT_THEME, brightness: 50}, null, false);
        const expected = meta.content;
        removeDynamicTheme();
        removeNode(meta);

        createOrUpdateDynamicTheme(DEFAULT_THEME, null, false);
        document.head.appendChild(meta);
        createOrUpdateDynamicTheme({...DEFAULT_THEME, brightness: 50}, null, false);
        await timeout(0);
        expect(meta.content).toBe(expected);
    });
});
