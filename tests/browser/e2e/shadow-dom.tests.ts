import {multiline} from '../../support/test-utils';
import type {StyleExpectations} from '../globals';

async function expectStyles(styles: StyleExpectations) {
    await expectPageStyles(expect, styles);
}

describe('Custom HTML elements', () => {
    it('Asynchronous define', async () => {
        // Temporarily disable this test on Firefox
        if (product === 'firefox') {
            expect(true);
            return;
        }

        await loadTestPage({
            '/': multiline(
                '<!DOCTYPE html>',
                '<html>',
                '<head>',
                '</head>',
                '<body></body>',
                '</html>',
            ),
        });

        await pageUtils.evaluateScript(async () => {
            class ElementWitAsync extends HTMLElement {
                constructor() {
                    super();
                    const root = this.attachShadow({mode: 'open'});
                    setTimeout(() => root.innerHTML =
                        '<style>\
                            p { color: red; }\
                        </style>\
                        <p>\
                            Should be red initially and then change to green.\
                        </p>'
                    );
                }
            }

            customElements.define('elem-with-async', ElementWitAsync);
            const elem = document.createElement('elem-with-async');
            document.body.appendChild(elem);
        });

        await expectStyles([
            [['elem-with-async', 'p'], 'color', 'rgb(255, 26, 26)'],
        ]);

        await devtoolsUtils.paste(multiline(
            '*',
            '',
            'CSS',
            'p {',
            '    color: green !important;',
            '}',
        ));

        await expectStyles([
            [['elem-with-async', 'p'], 'color', 'rgb(0, 128, 0)'],
        ]);

        await devtoolsUtils.reset();
    });
});

describe('Adopted style sheets', () => {
    const page = multiline(
        '<!DOCTYPE html>',
        '<html>',
        '<head>',
        '</head>',
        '<body></body>',
        '</html>',
    );

    it('Sheet changed after its shadow roots were created detached', async () => {
        await loadTestPage({'/': page});

        await pageUtils.evaluateScript(async () => {
            const sheet = new CSSStyleSheet();
            sheet.replaceSync('p { color: red; }');
            // Enough owners for the proxy to look for garbage collected ones, while all of them are alive
            const hosts = Array.from({length: 600}, () => {
                const host = document.createElement('div');
                const root = host.attachShadow({mode: 'open'});
                root.adoptedStyleSheets = [sheet];
                root.innerHTML = '<p>Text</p><span>Text</span>';
                return host;
            });
            hosts[0].className = 'host';
            document.body.append(hosts[0]);
            (window as any).sheet = sheet;
        });

        await expectStyles([
            [['.host', 'p'], 'color', 'rgb(255, 26, 26)'],
        ]);

        await pageUtils.evaluateScript(async () => (window as any).sheet.insertRule('span { color: red; }', 1));

        await expectStyles([
            [['.host', 'span'], 'color', 'rgb(255, 26, 26)'],
        ]);
    });

    it('Sheet changed before and after its shadow root is attached', async () => {
        await loadTestPage({'/': page});

        await pageUtils.evaluateScript(async () => {
            const sheet = new CSSStyleSheet();
            sheet.replaceSync('p { color: red; }');
            const host = document.createElement('div');
            host.className = 'host';
            const root = host.attachShadow({mode: 'open'});
            root.adoptedStyleSheets = [sheet];
            root.innerHTML = '<p>Text</p><span>Text</span><b>Text</b>';
            sheet.insertRule('b { color: red; }', 1);
            document.body.append(host);
            (window as any).sheet = sheet;
        });

        await expectStyles([
            [['.host', 'p'], 'color', 'rgb(255, 26, 26)'],
            [['.host', 'b'], 'color', 'rgb(255, 26, 26)'],
        ]);

        await pageUtils.evaluateScript(async () => (window as any).sheet.insertRule('span { color: red; }', 2));

        await expectStyles([
            [['.host', 'span'], 'color', 'rgb(255, 26, 26)'],
        ]);
    });

    it('Sheet changed after Dark Reader is turned off and on', async () => {
        await loadTestPage({'/': page});

        await pageUtils.evaluateScript(async () => {
            const sheet = new CSSStyleSheet();
            sheet.replaceSync('p { color: red; }');
            document.adoptedStyleSheets = [sheet];
            document.body.innerHTML = '<p>Text</p><span>Text</span>';
            (window as any).sheet = sheet;
        });

        await expectStyles([
            ['p', 'color', 'rgb(255, 26, 26)'],
        ]);

        await backgroundUtils.changeSettings({enabled: false});

        await expectStyles([
            ['p', 'color', 'rgb(255, 0, 0)'],
        ]);

        await backgroundUtils.changeSettings({enabled: true});

        await expectStyles([
            ['p', 'color', 'rgb(255, 26, 26)'],
        ]);

        await pageUtils.evaluateScript(async () => (window as any).sheet.insertRule('span { color: red; }', 1));

        await expectStyles([
            ['span', 'color', 'rgb(255, 26, 26)'],
        ]);
    });

    it('Sheet with @property', async () => {
        await loadTestPage({'/': page});

        await pageUtils.evaluateScript(async () => {
            const sheet = new CSSStyleSheet();
            sheet.replaceSync('@property --bg { syntax: "<color>"; inherits: false; initial-value: white; } p { background: var(--bg); }');
            document.adoptedStyleSheets = [sheet];
            document.body.innerHTML = '<p>Text</p>';
        });

        await expectStyles([
            ['p', 'background-color', 'rgb(24, 26, 27)'],
        ]);
    });

    it('Same sheets adopted again', async () => {
        await loadTestPage({'/': page});

        await pageUtils.evaluateScript(async () => {
            const sheet = new CSSStyleSheet();
            sheet.replaceSync('p { color: red; }');
            const host = document.createElement('div');
            host.className = 'host';
            const root = host.attachShadow({mode: 'open'});
            root.adoptedStyleSheets = [sheet];
            root.innerHTML = '<p>Text</p>';
            document.body.append(host);
            (window as any).sheet = sheet;
            (window as any).root = root;
        });

        await expectStyles([
            [['.host', 'p'], 'color', 'rgb(255, 26, 26)'],
        ]);

        await pageUtils.evaluateScript(async () => {
            (window as any).root.adoptedStyleSheets = [(window as any).sheet];
        });

        await expectStyles([
            [['.host', 'p'], 'color', 'rgb(255, 26, 26)'],
        ]);
    });

    it('Same sheets adopted again by a detached shadow root and after it is attached', async () => {
        await loadTestPage({'/': page});

        await pageUtils.evaluateScript(async () => {
            const sheet = new CSSStyleSheet();
            sheet.replaceSync('p { color: red; }');
            const host = document.createElement('div');
            host.className = 'host';
            const root = host.attachShadow({mode: 'open'});
            root.adoptedStyleSheets = [sheet];
            root.innerHTML = '<p>Text</p>';
            document.body.append(host);
            (window as any).sheet = sheet;
            (window as any).root = root;
        });

        await expectStyles([
            [['.host', 'p'], 'color', 'rgb(255, 26, 26)'],
        ]);

        const sheetsCountWhileDetached = await pageUtils.evaluateScript(async () => {
            const {root, sheet} = window as any;
            const {host} = root;
            host.remove();
            root.adoptedStyleSheets = [sheet];
            for (let i = 0; i < 50 && root.adoptedStyleSheets.length < 2; i++) {
                await new Promise((resolve) => setTimeout(resolve, 10));
            }
            const count = root.adoptedStyleSheets.length;
            document.body.append(host);
            root.adoptedStyleSheets = [sheet];
            return count;
        });

        // Dark Reader put its override back while the host was detached
        expect(sheetsCountWhileDetached).toBe(2);
        await expectStyles([
            [['.host', 'p'], 'color', 'rgb(255, 26, 26)'],
        ]);
    });

    it('Rules in the groups of an adopted sheet', async () => {
        await loadTestPage({'/': page});

        await pageUtils.evaluateScript(async () => {
            const sheet = new CSSStyleSheet();
            sheet.replaceSync([
                '@media screen { .media { color: red; } }',
                '@supports (display: grid) { .supports { color: red; } }',
                '@layer a { .layer { color: red; } }',
                '.box { container-type: inline-size; }',
                '@container (min-width: 1px) { .container { color: red; } }',
            ].join('\n'));
            const host = document.createElement('div');
            host.className = 'host';
            const root = host.attachShadow({mode: 'open'});
            root.adoptedStyleSheets = [sheet];
            root.innerHTML = [
                '<p class="media">Text</p>',
                '<p class="supports">Text</p>',
                '<p class="layer">Text</p>',
                '<div class="box"><p class="container">Text</p></div>',
            ].join('');
            document.body.append(host);
        });

        await expectStyles([
            [['.host', '.media'], 'color', 'rgb(255, 26, 26)'],
            [['.host', '.supports'], 'color', 'rgb(255, 26, 26)'],
            [['.host', '.layer'], 'color', 'rgb(255, 26, 26)'],
            [['.host', '.container'], 'color', 'rgb(255, 26, 26)'],
        ]);
    });
});
