import {isMatchMediaChangeEventListenerSupported} from './platform';

declare const __TEST__: boolean;
let override: boolean | null = null;

let query: MediaQueryList | null = null;
const onChange: ({matches}: {matches: boolean}) => void = ({matches}) => listeners.forEach((listener) => listener(matches));
const listeners = new Set<(isDark: boolean) => void>();

export function runColorSchemeChangeDetector(callback: (isDark: boolean) => void): void {
    listeners.add(callback);
    if (query) {
        return;
    }
    query = matchMedia('(prefers-color-scheme: dark)');
    if (isMatchMediaChangeEventListenerSupported) {
        // MediaQueryList change event is not cancellable and does not bubble
        query.addEventListener('change', onChange);
    } else {
        query.addListener(onChange);
    }
}

export function stopColorSchemeChangeDetector(): void {
    if (!query || !onChange) {
        return;
    }
    if (isMatchMediaChangeEventListenerSupported) {
        query.removeEventListener('change', onChange);
    } else {
        query.removeListener(onChange);
    }
    listeners.clear();
    query = null;
}

export function emulateColorScheme(colorScheme: 'light' | 'dark'): void {
    if (__TEST__) {
        const isDark = colorScheme === 'dark';
        override = isDark;
        listeners.forEach((l) => l(isDark));
    }
}

export const isSystemDarkModeEnabled = (): boolean => (__TEST__ && typeof override === 'boolean') ? override : (query || matchMedia('(prefers-color-scheme: dark)')).matches;

// In Firefox 161+ with layout.css.prefers-color-scheme.meta-tag.enabled (the default in Nightly
// and Developer Edition), a document on screen matches prefers-color-scheme of the only color scheme
// that its first valid <meta name="color-scheme"> declares, whatever the user's color scheme.
// So when a document matches the only color scheme that it declares, that may not be the user's one.
export function declaresOnlyColorScheme(isDark: boolean): boolean {
    const style = document.createElementNS('http://www.w3.org/1999/xhtml', 'div').style;
    for (const meta of document.querySelectorAll('meta[name="color-scheme" i]')) {
        // CSS-wide keywords and var() are valid in the declarations of any property, but not in the meta
        if (meta instanceof HTMLMetaElement && !CSS.supports('all', meta.content)) {
            style.setProperty('color-scheme', meta.content);
            const value = style.getPropertyValue('color-scheme');
            if (value) {
                const schemes = value.toLowerCase().split(' ');
                return schemes.includes(isDark ? 'dark' : 'light') && !schemes.includes(isDark ? 'light' : 'dark');
            }
        }
    }
    return false;
}
