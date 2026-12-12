import {injectProxy} from '../../../src/inject/dynamic-theme/stylesheet-proxy';

describe('STYLE SHEET PROXY', () => {
    let listeners: AbortController;

    beforeEach(() => {
        listeners = new AbortController();
        injectProxy(false, false);
    });

    afterEach(() => {
        listeners.abort();
        document.dispatchEvent(new CustomEvent('__darkreader__cleanUp'));
        document.adoptedStyleSheets = [];
        document.body.innerHTML = '';
    });

    function createHost(sheet: CSSStyleSheet) {
        const host = document.createElement('div');
        host.attachShadow({mode: 'open'}).adoptedStyleSheets = [sheet];
        return host;
    }

    function countEvents(node: Node, type: string) {
        const counter = {count: 0};
        node.addEventListener(type, () => counter.count++, {signal: listeners.signal});
        return counter;
    }

    function countSheetChanges(node: Node) {
        return countEvents(node, '__darkreader__adoptedStyleSheetChange');
    }

    it('should report sheet changes to owners that adopted the sheet before being connected', () => {
        const sheet = new CSSStyleSheet();
        // Enough owners for the proxy to look for garbage collected ones, while all of them are alive
        const hosts = Array.from({length: 600}, () => createHost(sheet));
        const first = countSheetChanges(hosts[0].shadowRoot!);
        const last = countSheetChanges(hosts[599].shadowRoot!);
        document.body.append(hosts[0], hosts[599]);

        sheet.insertRule('p { color: red }');
        expect(first.count).toBe(1);
        expect(last.count).toBe(1);
    });

    it('should report sheet changes to owners that are not connected', () => {
        const sheet = new CSSStyleSheet();
        const host = createHost(sheet);
        const changes = countSheetChanges(host.shadowRoot!);
        sheet.insertRule('p { color: red }');
        expect(changes.count).toBe(1);

        document.body.append(host);
        sheet.insertRule('span { color: red }');
        expect(changes.count).toBe(2);
    });

    it('should report sheets set again without the overrides that were added in another world', () => {
        document.dispatchEvent(new CustomEvent('__darkreader__cleanUp'));
        const setSheetsInAnotherWorld = Object.getOwnPropertyDescriptor(ShadowRoot.prototype, 'adoptedStyleSheets')!.set!;
        injectProxy(false, false);

        const sheet = new CSSStyleSheet();
        const host = createHost(sheet);
        const root = host.shadowRoot!;
        document.body.append(host);
        const changes = countEvents(root, '__darkreader__adoptedStyleSheetsChange');

        const override = new CSSStyleSheet();
        override.insertRule('#__darkreader__adoptedOverride {}');
        setSheetsInAnotherWorld.call(root, [sheet, override]);
        root.dispatchEvent(new CustomEvent('__darkreader__watchAdoptedStyleSheets', {bubbles: true, composed: true}));
        expect(changes.count).toBe(0);

        root.adoptedStyleSheets = [sheet];
        expect(changes.count).toBe(1);

        // The event of a detached node doesn't get to the proxy
        host.remove();
        setSheetsInAnotherWorld.call(root, [sheet, override]);
        root.dispatchEvent(new CustomEvent('__darkreader__watchAdoptedStyleSheets', {bubbles: true, composed: true}));
        root.adoptedStyleSheets = [sheet];
        expect(changes.count).toBe(2);
    });

    it('should not report sheet changes to nodes whose new list of sheets lacks the sheet', () => {
        const sheet = new CSSStyleSheet();
        const host = createHost(sheet);
        const changes = countSheetChanges(host.shadowRoot!);
        document.body.append(host);
        sheet.insertRule('p { color: red }');
        expect(changes.count).toBe(1);

        host.shadowRoot!.adoptedStyleSheets = [];
        sheet.insertRule('span { color: red }');
        expect(changes.count).toBe(1);
    });

    it('should report sheet changes to nodes that adopted the sheet before the proxy was created, when told to watch them', () => {
        document.dispatchEvent(new CustomEvent('__darkreader__cleanUp'));
        const sheet = new CSSStyleSheet();
        const host = createHost(sheet);
        document.adoptedStyleSheets = [sheet];
        document.body.append(host);
        injectProxy(false, false);
        const rootChanges = countSheetChanges(host.shadowRoot!);
        const documentChanges = countSheetChanges(document);

        host.shadowRoot!.dispatchEvent(new CustomEvent('__darkreader__watchAdoptedStyleSheets', {bubbles: true, composed: true}));
        document.dispatchEvent(new CustomEvent('__darkreader__watchAdoptedStyleSheets', {bubbles: true, composed: true}));
        sheet.insertRule('p { color: red }');
        expect(rootChanges.count).toBe(1);
        expect(documentChanges.count).toBe(1);
    });

    it('should report setProperty() and removeProperty() on the rules of adopted sheets', () => {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync('p { color: red }');
        const host = createHost(sheet);
        document.body.append(host);
        const changes = countEvents(host.shadowRoot!, '__darkreader__adoptedStyleDeclarationChange');

        (sheet.cssRules[0] as CSSStyleRule).style.setProperty('color', 'green');
        expect(changes.count).toBe(1);

        sheet.insertRule('@media screen { span { color: red } }', 1);
        const inserted = (sheet.cssRules[1] as CSSMediaRule).cssRules[0] as CSSStyleRule;
        inserted.style.removeProperty('color');
        expect(changes.count).toBe(2);

        document.createElement('div').style.setProperty('color', 'red');
        expect(changes.count).toBe(2);
    });

    it('should report sheet changes only to connected owners when WeakRef is missing', () => {
        const nativeWeakRef = WeakRef;
        (window as any).WeakRef = undefined;
        try {
            const sheet = new CSSStyleSheet();
            const host = createHost(sheet);
            const changes = countSheetChanges(host.shadowRoot!);
            document.body.append(host);
            sheet.insertRule('p { color: red }');
            expect(changes.count).toBe(1);

            // The owners can't be held weakly, so the removed ones are forgotten
            host.remove();
            sheet.insertRule('span { color: red }');
            expect(changes.count).toBe(1);
        } finally {
            (window as any).WeakRef = nativeWeakRef;
        }
    });
});
