import {parseColorWithCache} from '../../../src/utils/color';

async function loadPalette(fixesCSS?: string) {
    // The state is kept while the page is open
    jest.resetModules();
    const palette = await import('../../../src/inject/dynamic-theme/palette');
    const variables: Record<string, string> = {};
    const setProperty = (name: string, value: string) => variables[name] = value;
    const sheet = {cssRules: [{selectorText: ':root', style: {setProperty}}]};
    palette.registerVariablesSheet(sheet as unknown as CSSStyleSheet, fixesCSS);
    return {...palette, variables};
}

const white = parseColorWithCache('white')!;
const red = parseColorWithCache('red')!;

test('Variables are not defined while all fallbacks have the current colors', async () => {
    const {registerColor, variables} = await loadPalette();
    expect(registerColor('background', white, '#111111')).toBe('var(--darkreader-background-ffffff, #111111)');
    expect(variables).toEqual({});
});

test('Variables are defined after the theme has changed', async () => {
    const {registerColor, clearColorPalette, variables} = await loadPalette();
    registerColor('background', white, '#111111');
    clearColorPalette();
    registerColor('background', white, '#222222');
    registerColor('text', red, '#ff1111');
    expect(variables).toEqual({
        '--darkreader-background-ffffff': '#222222',
        '--darkreader-text-ff0000': '#ff1111',
    });
});

test('Variables are defined when site fixes use them', async () => {
    const {registerColor, variables} = await loadPalette('.a { color: var(--darkreader-text-ff0000); }');
    registerColor('background', white, '#111111');
    registerColor('text', red, '#ff1111');
    expect(variables).toEqual({'--darkreader-text-ff0000': '#ff1111'});
});
