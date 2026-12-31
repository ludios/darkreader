import '../support/polyfills';
import {cssImportRegex, replaceCSSRelativeURLsWithAbsolute} from '../../../src/inject/dynamic-theme/css-rules';

describe('CSS RULES', () => {
    const replaceURLs = (css: string) => replaceCSSRelativeURLsWithAbsolute(css, 'https://example.com/css/');

    it('should make relative URLs absolute', () => {
        expect(replaceURLs('url(a.png) url("../b.png"), url( \'/c.png\' )')).toBe(
            'url(\'https://example.com/css/a.png\') url(\'https://example.com/b.png\'), url(\'https://example.com/c.png\')');
        expect(replaceURLs('URL(a.png)')).toBe('url(\'https://example.com/css/a.png\')');
        expect(replaceURLs('url("data:image/png;base64,AAAA")')).toBe('url(\'data:image/png;base64,AAAA\')');
    });

    it('should keep empty URLs and references to elements', () => {
        expect(replaceURLs('url() url("")')).toBe('url() url("")');
        expect(replaceURLs('url(#a) url("#b")')).toBe('url(#a) url("#b")');
    });

    it('should find the end of URLs with special characters', () => {
        expect(replaceURLs(String.raw`url("a\").png") 0`)).toBe('url(\'https://example.com/css/a%22).png\') 0');
        expect(replaceURLs(String.raw`url('a\').png') 0`)).toBe(String.raw`url('https://example.com/css/a\').png') 0`);
        expect(replaceURLs(String.raw`url(a\).png) 0`)).toBe('url(\'https://example.com/css/a).png\') 0');
        expect(replaceURLs('url( "a(1).png" ) 0')).toBe('url(\'https://example.com/css/a(1).png\') 0');
        expect(replaceURLs('url("data:image/svg+xml,<g transform=\'scale(2)\'>\\\n<g transform=\'scale(3)\'>") 0')).toBe(
            String.raw`url('data:image/svg+xml,<g transform=\'scale(2)\'><g transform=\'scale(3)\'>') 0`);
    });

    it('should end strings at line breaks', () => {
        expect(replaceURLs('url("data:image/svg+xml,<g transform=\'scale(2)\'>\\\r\n</g>") 0')).toBe(
            String.raw`url('data:image/svg+xml,<g transform=\'scale(2)\'></g>') 0`);
        const cssText = '@import "a.css\nh1 { content: "a"; }\n@import "b.css";';
        expect(cssText.match(cssImportRegex)).toEqual(['@import "b.css";']);
    });

    it('should handle very long URLs', () => {
        const dataURL = `data:image/png;base64,${'A'.repeat(20_000_000)}`;
        // The matcher would print the URLs
        expect(replaceURLs(`url("${dataURL}")`) === `url('${dataURL}')`).toBe(true);
    });
});
