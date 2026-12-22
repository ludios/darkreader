// Runs in the page: random edits from a seed, then the computed styles. See fuzz.mjs.
window.runFuzz = async function (seed, opts) {
    // mulberry32
    let s = seed >>> 0;
    const rnd = () => {
        s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const int = (n) => Math.floor(rnd() * n);
    const pick = (a) => a[int(a.length)];
    const chance = (p) => rnd() < p;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const raf = () => new Promise((r) => requestAnimationFrame(() => r()));
    const skip = new Set(opts.skip || []);
    const log = [];
    const errors = [];
    addEventListener('error', (e) => errors.push(String(e.message)));
    addEventListener('unhandledrejection', (e) => errors.push(`UR ${ String(e.reason)}`));

    const colors = ['red', 'white', 'black', '#1a2b3c', 'rgb(200, 220, 240)', 'hsl(120 50% 80%)', 'rgba(0, 0, 0, 0.5)', '#ffeecc'];
    const svg = (c) => `url("data:image/svg+xml;base64,${btoa(`<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="${c}"/></svg>`)}")`;
    const images = [svg('white'), svg('black'), 'linear-gradient(white, red)', 'linear-gradient(rgb(10, 20, 30), white)'];
    const vars = ['--a', '--b', '--c'];
    const color = () => chance(0.3) ? `var(${pick(vars)}${chance(0.3) ? `, ${pick(colors)}` : ''})` : pick(colors);
    const decl = () => pick([
        () => `color: ${color()}`,
        () => `background-color: ${color()}`,
        () => `background: ${color()}`,
        () => `background-image: ${chance(0.2) ? `var(${pick(vars)})` : pick(images)}`,
        () => `border: 1px solid ${color()}`,
        () => `border-color: ${color()}`,
        () => `box-shadow: 0 0 1px ${color()}`,
        () => `${pick(vars)}: ${chance(0.85) ? pick(colors) : pick(images)}`,
        () => `${pick(vars)}: ${color()}`,
        () => `margin: ${int(3)}px`,
    ])() + (chance(0.1) ? ' !important' : '');
    const decls = () => Array.from({length: 1 + int(3)}, decl).join('; ');
    const sel = () => pick(['.x', '.y', '.z', 'div', 'p', '.x .y', '.x > p', ':host', ':root', 'p:nth-child(2)', '.x:has(.z)']);
    const rule = (depth = 0) => {
        const r = rnd();
        if (depth < 2 && r < 0.08) {
            return `${sel()} { ${decls()}; & ${pick(['.x', '.y', '.z', 'p'])} { ${decls()} } }`;
        }
        if (depth < 2 && r < 0.14) {
            return `@media ${pick(['screen', '(min-width: 1px)', '(min-width: 99999px)', 'print'])} { ${rule(depth + 1)} ${rule(depth + 1)} }`;
        }
        if (depth < 2 && r < 0.18) {
            return `@supports (color: red) { ${rule(depth + 1)} }`;
        }
        if (depth < 2 && r < 0.22) {
            return `@layer ${pick(['l1', 'l2'])} { ${rule(depth + 1)} }`;
        }
        return `${sel()} { ${decls()} }`;
    };
    const css = () => Array.from({length: 1 + int(5)}, () => rule()).join('\n');

    const el = () => {
        const e = document.createElement(pick(['div', 'p'])); e.className = `t ${pick(['x', 'y', 'z'])}`; e.textContent = 't'; return e;
    };
    const styles = [];
    const hosts = [];
    const els = [];
    const sheets = Array.from({length: 3}, () => {
        const c = new CSSStyleSheet(); c.replaceSync(css()); return c;
    });
    for (let i = 0; i < 5; i++) {
        const e = el(); (chance(0.5) && els.length ? pick(els) : document.body).append(e); els.push(e);
    }
    const newStyle = (parent) => {
        const st = document.createElement('style'); st.textContent = css(); parent.append(st); styles.push(st); return st;
    };
    newStyle(document.head); newStyle(document.head);
    const newHost = () => {
        const h = document.createElement('div'); h.className = 't host';
        const root = h.attachShadow({mode: 'open'});
        if (chance(0.7)) {
            newStyle(root);
        }
        for (let i = 0; i < 2; i++) {
            const e = el(); root.append(e); els.push(e);
        }
        root.adoptedStyleSheets = sheets.filter(() => chance(0.5));
        document.body.append(h); hosts.push(h);
        return h;
    };
    newHost(); newHost();
    const themes = [{}, {sepia: 50}, {brightness: 80, contrast: 90}, {mode: 0, sepia: 30}, {darkSchemeBackgroundColor: '#331122'}];
    const fixesList = [null, {invert: ['.z'], css: '', ignoreInlineStyle: [], ignoreImageAnalysis: []}, {invert: [], css: '.y { outline-color: ${white} }', ignoreInlineStyle: [], ignoreImageAnalysis: ['.x']}];
    let theme = pick(themes);
    let fixes = opts.allowFixes === false ? null : pick(fixesList);
    const enable = () => opts.late || DarkReader.enable(theme, fixes);
    enable();
    const roots = () => [document, ...hosts.map((h) => h.shadowRoot)];
    const setProp = ({style}, prop, value) => style.setProperty(prop, value.replace(' !important', ''), value.endsWith(' !important') ? 'important' : '');
    const ops = {
        styleText() {
            const st = pick(styles); st.textContent = css();
        },
        styleInsert() {
            const st = pick(styles); if (st.sheet) {
                st.sheet.insertRule(rule(), int(st.sheet.cssRules.length + 1));
            }
        },
        styleDelete() {
            const st = pick(styles); if (st.sheet && st.sheet.cssRules.length) {
                st.sheet.deleteRule(int(st.sheet.cssRules.length));
            }
        },
        styleMove() {
            const st = pick(styles); const r = st.getRootNode(); if (r === document) {
                document.head.append(st);
            } else if (r.host) {
                r.append(st);
            }
        },
        styleRemove() {
            if (styles.length > 1) {
                const st = styles.splice(int(styles.length), 1)[0]; st.remove();
            }
        },
        styleAdd() {
            newStyle(chance(0.5) ? document.head : pick(hosts).shadowRoot);
        },
        styleMedia() {
            const st = pick(styles); st.media = pick(['screen', 'print', '', 'all']);
        },
        sheetReplace() {
            pick(sheets).replaceSync(css());
        },
        sheetInsert() {
            const c = pick(sheets); c.insertRule(rule(), int(c.cssRules.length + 1));
        },
        sheetDelete() {
            const c = pick(sheets); if (c.cssRules.length) {
                c.deleteRule(int(c.cssRules.length));
            }
        },
        sheetSetProp() {
            const c = pick(sheets); const r = c.cssRules[int(c.cssRules.length)]; if (r && r.style) {
                const [p, v] = decl().split(/: (.*)/s); setProp(r, p, v);
            }
        },
        adopt() {
            pick(roots()).adoptedStyleSheets = sheets.filter(() => chance(0.5));
        },
        adoptPush() {
            const r = pick(roots()); const c = pick(sheets); if (!r.adoptedStyleSheets.includes(c)) {
                r.adoptedStyleSheets.push(c);
            }
        },
        adoptOrder() {
            pick(roots()).adoptedStyleSheets = chance(0.5) ? [...sheets] : [...sheets].reverse();
        },
        hostNew() {
            if (hosts.length < 5) {
                newHost();
            }
        },
        hostDetach() {
            const h = pick(hosts); if (h.isConnected) {
                h.remove();
            } else {
                document.body.append(h);
            }
        },
        hostMove() {
            const h = pick(hosts); if (h.isConnected) {
                document.body.prepend(h);
            }
        },
        inlineSet() {
            const e = pick(els); e.setAttribute('style', decls());
        },
        inlineProp() {
            const e = pick(els); const [p, v] = decl().split(/: (.*)/s); setProp(e, p, v);
        },
        inlineRemove() {
            pick(els).removeAttribute('style');
        },
        rootVar() {
            document.documentElement.style.setProperty(pick(vars), pick(colors));
        },
        cls() {
            const e = pick(els); e.className = `t ${pick(['x', 'y', 'z'])}`;
        },
        elAdd() {
            const e = el(); if (chance(0.4)) {
                e.setAttribute('style', decls());
            } pick([document.body, ...hosts.map((h) => h.shadowRoot)]).append(e); els.push(e);
        },
        elRemove() {
            if (els.length > 4) {
                els.splice(int(els.length), 1)[0].remove();
            }
        },
        theme() {
            theme = pick(themes); if (opts.allowFixes !== false && chance(0.4)) {
                fixes = pick(fixesList);
            } enable();
        },
    };
    const names = (opts.ops || Object.keys(ops));
    const n = opts.n || 25;
    for (let i = 0; i < n; i++) {
        // Every step has its own random numbers, so leaving a step out keeps the names and the waits
        // of the others; what they change can still differ, as they pick from the current elements
        s = (Math.imul(seed + 1, 0x9E3779B1) ^ Math.imul(i + 1, 0x85EBCA6B)) >>> 0;
        const name = pick(names);
        if (!skip.has(i)) {
            log.push(`${i}:${name}`);
            try {
                ops[name]();
            } catch (e) {
                errors.push(`op ${name}: ${e.message}`);
            }
        }
        s = (Math.imul(seed + 7, 0xC2B2AE35) ^ Math.imul(i + 1, 0x27D4EB2F)) >>> 0;
        const r = rnd();
        if (r >= 0.35 && r < 0.55) {
            log.push('-micro'); await null;
        } else if (r >= 0.55 && r < 0.75) {
            log.push('-raf'); await raf();
        } else if (r >= 0.75 && r < 0.96) {
            log.push('-40'); await wait(40);
        } else if (r >= 0.96) {
            log.push('-2300'); await wait(2300);
        }
    }
    const props = ['color', 'background-color', 'background-image', 'border-top-color', 'box-shadow', 'filter', 'outline-color'];
    // The same image can have a data URL in one page and a blob URL in the other
    const contents = new Map();
    const getContent = async (url) => {
        const text = await fetch(url).then((r) => r.text(), () => null);
        return text == null ? 'missing' : [...text].reduce((h, c) => Math.imul(h, 31) + c.codePointAt(0) >>> 0, 0).toString(16);
    };
    const snap = async () => {
        const out = {};
        const visit = (root, path) => {
            let i = 0;
            root.querySelectorAll('.t').forEach((e) => {
                const cs = getComputedStyle(e);
                const id = `${path}${i++}.${e.className.replace('t ', '')}`;
                props.forEach((p) => (out[`${id}|${p}`] = cs.getPropertyValue(p)));
                if (e.shadowRoot) {
                    visit(e.shadowRoot, `${id}/`);
                }
            });
        };
        visit(document, '');
        out['root|bg'] = getComputedStyle(document.documentElement).backgroundColor;
        out['body|bg'] = getComputedStyle(document.body).backgroundColor;
        const urls = /url\("((?:blob|data):[^"]*)"\)/g;
        for (const key in out) {
            for (const [, url] of out[key].matchAll(urls)) {
                contents.has(url) || contents.set(url, await getContent(url));
            }
            out[key] = out[key].replace(urls, (_, url) => `url(#${contents.get(url)})`);
        }
        return out;
    };
    const settle = async () => {
        await wait(opts.settle || 350);
        let last = '';
        for (let i = 0; i < 20; i++) {
            await raf();
            await raf();
            const styles = await snap();
            if (JSON.stringify(styles) === last) {
                return styles;
            }
            last = JSON.stringify(styles);
            await wait(100);
        }
        errors.push('the styles keep changing');
        return JSON.parse(last);
    };
    const leftovers = [];
    let untouched, off, fresh;
    if (opts.late) {
        untouched = await settle();
        DarkReader.enable(theme, fixes);
    }
    const incremental = await settle();
    if (!opts.late && !opts.quick) {
        DarkReader.disable();
        off = await settle();
        // Also in hosts that are detached
        const allRoots = new Set([...roots(), ...els.map((e) => e.getRootNode())].filter((r) => r.adoptedStyleSheets));
        allRoots.forEach((root) => {
            leftovers.push(...[...root.querySelectorAll('.darkreader')].map((e) => e.className));
            if ([...root.adoptedStyleSheets].some((c) => c.cssRules[0]?.selectorText?.startsWith('#__darkreader'))) {
                leftovers.push('adopted');
            }
        });
        DarkReader.enable(theme, fixes);
        fresh = await settle();
    }
    const dump = [];
    const walk = (root, path) => {
        root.querySelectorAll('style:not(.darkreader)').forEach((x) => dump.push(`${path}<style media="${x.media}"> ${[...(x.sheet?.cssRules ?? [])].map((r) => r.cssText).join(' ')}`)); [...root.adoptedStyleSheets].forEach((c) => c.cssRules[0]?.selectorText?.startsWith('#__darkreader') || dump.push(`${path}adopted#${sheets.indexOf(c)} ${[...c.cssRules].map((r) => r.cssText).join(' ')}`)); let i = 0; root.querySelectorAll('.t').forEach((e) => {
            const id = `${path}${i++}`; if (e.getAttribute('style')) {
                dump.push(`${id}.${e.className} style="${e.getAttribute('style')}"`);
            } if (e.shadowRoot) {
                walk(e.shadowRoot, `${id}/`);
            }
        });
    };
    if (opts.dump) {
        { dump.push(`DR: ${ [...document.querySelectorAll('.darkreader--sync')].map((x) => [...x.sheet.cssRules].map((r) => r.cssText).join(' ')).join(' || ')}`); document.querySelectorAll('.host').forEach((h, i) => {
            dump.push(`DR host${i}: ${ [...h.shadowRoot.querySelectorAll('.darkreader--sync')].map((x) => [...x.sheet.cssRules].map((r) => r.cssText).join(' ')).join(' || ') } ADOPTED ${ [...h.shadowRoot.adoptedStyleSheets].map((c) => (c.cssRules[0]?.selectorText?.startsWith('#__darkreader') ? 'O: ' : `S${sheets.indexOf(c)}: `) + [...c.cssRules].map((r) => r.cssText).join(' ')).join(' || ')}`);
        }); } walk(document, ''); dump.push(`html style=${ document.documentElement.getAttribute('style')}`); dump.push(`theme ${ JSON.stringify(theme) } fixes ${ JSON.stringify(fixes)}`);
    }
    return {incremental, untouched, off, fresh, leftovers, log, errors, dump};
};
