import {declaresOnlyColorScheme} from '../../../src/utils/media-query';

describe('META COLOR SCHEME', () => {
    let metas: Element[] = [];

    function declare(...contents: Array<string | null>) {
        metas.forEach((meta) => meta.remove());
        metas = contents.map((content) => {
            const meta = document.createElement('meta');
            meta.setAttribute('name', 'color-scheme');
            if (content !== null) {
                meta.setAttribute('content', content);
            }
            document.head.append(meta);
            return meta;
        });
    }

    afterEach(() => declare());

    function expectOnlyColorScheme(scheme: 'light' | 'dark' | null, context = '') {
        expect(declaresOnlyColorScheme(false)).withContext(context).toBe(scheme === 'light');
        expect(declaresOnlyColorScheme(true)).withContext(context).toBe(scheme === 'dark');
    }

    it('should find no declared color scheme without a meta', () => {
        expectOnlyColorScheme(null);
    });

    it('should find the only color scheme when the meta declares light or dark but not both', () => {
        for (const content of ['light', 'only light', 'foo light', 'light/* comment */', 'l\\69 ght', 'foo\\(bar light']) {
            declare(content);
            expectOnlyColorScheme('light', content);
        }
        for (const content of ['dark', 'dark only', 'DARK', 'd\\61 rk']) {
            declare(content);
            expectOnlyColorScheme('dark', content);
        }
    });

    it('should find no single color scheme when the meta declares both or neither', () => {
        for (const content of ['light dark', 'dark light', 'only light dark', 'normal', 'foo']) {
            declare(content);
            expectOnlyColorScheme(null, content);
        }
    });

    it('should use the first valid meta', () => {
        declare(null, '', ' ', 'light, dark', 'normal light', 'only', 'light', 'light dark');
        expectOnlyColorScheme('light');

        declare('light dark', 'light');
        expectOnlyColorScheme(null);
    });

    it('should skip the values that are valid only in style declarations', () => {
        for (const content of ['initial', 'INHERIT', 'unset', 'revert', 'revert-layer', 'var(--scheme)']) {
            declare(content, 'light');
            expectOnlyColorScheme('light', content);

            declare(content, 'light dark', 'light');
            expectOnlyColorScheme(null, content);
        }
    });

    it('should match the meta name in any case', () => {
        declare('light');
        metas[0].setAttribute('name', 'Color-Scheme');
        expectOnlyColorScheme('light');
    });

    it('should ignore meta elements that are not HTML', () => {
        const meta = document.createElementNS('urn:example', 'meta');
        meta.setAttribute('name', 'color-scheme');
        meta.setAttribute('content', 'light');
        document.head.append(meta);
        metas = [meta];
        expectOnlyColorScheme(null);
    });
});
