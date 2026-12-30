// Checks that two builds of darkreader.js do the same to the recorded pages: compares the rules
// of all overrides, the attributes and inline styles that they set, and computed colors.
//
// During a load, the result also depends on timing, so each build runs ROUNDS times, and only lines
// that all runs of one build have and no run of the other build has are reported.
//
//   node compare.mjs CORPUS_DIR A.js B.js [late|start|theme] [SITE,...|all] [ROUNDS]
//
// theme: changes only the colors of the theme after the page was rendered. The environment variable
// WORKERS is the number of browsers (default: 8), LINES the number of differences to print per page.
import fs from 'node:fs';

import {adoptSheets, getStartScript, readSites, serveSites} from './corpus.mjs';

const [corpus, fileA, fileB, mode = 'late', list = 'all', roundsArg = '1'] = process.argv.slice(2);
const rounds = Number(roundsArg);
const LINES = Number(process.env.LINES ?? 6);
if (!['late', 'start', 'theme'].includes(mode) || !(rounds > 0)) {
    throw new Error('Expected late, start or theme, then the sites and a number of rounds');
}
const codes = [fileA, fileB].map((f) => fs.readFileSync(f, 'utf8'));
const pages = readSites(corpus, list === 'all' ? null : list.split(','));
const queue = [...pages.keys()];
const {launch, close} = await serveSites(pages);

function dump() {
    const lines = [];
    // Blob URLs are random, and placeholders are numbered in the order of rendering
    const clean = (s) => s.replace(/blob:[^")]+/g, 'blob:').replace(/placeholder-\d+/g, 'placeholder');
    const dumpRules = (name, rules) => [...rules].forEach((r) => lines.push(`${name}\t${clean(r.cssText)}`));
    const props = ['color', 'background-color', 'background-image', 'border-top-color', 'border-left-color', 'outline-color', 'box-shadow', 'fill', 'stroke', 'filter', 'text-decoration-color'];
    const visit = (root, name) => {
        [...root.querySelectorAll('.darkreader--sync')].forEach((s, i) => dumpRules(`${name} sync ${i}`, s.sheet?.cssRules ?? []));
        [...root.adoptedStyleSheets].forEach((s, i) => s.cssRules[0]?.selectorText?.startsWith('#__darkreader') && dumpRules(`${name} adopted ${i}`, s.cssRules));
        ['invert', 'root-vars', 'registered-vars', 'inline', 'override', 'user-agent', 'variables', 'text', 'fallback'].forEach((c) => {
            const s = root.querySelector(`.darkreader--${c}`);
            s && lines.push(`${name} ${c}\t${clean(s.textContent)}`) && dumpRules(`${name} ${c}`, s.sheet?.cssRules ?? []);
        });
        [...root.querySelectorAll('*')].filter((el) => !el.classList.contains('darkreader')).forEach((el, i) => {
            const attrs = [...el.attributes].filter((a) => a.name.startsWith('data-darkreader') || a.name === 'style' && a.value.includes('--darkreader')).map((a) => `${a.name}=${clean(a.value)}`).toSorted();
            const style = getComputedStyle(el);
            lines.push(`${name} ${el.localName} ${i}\t${attrs.join(' ')} ${props.map((p) => clean(style.getPropertyValue(p))).join('|')}`);
            el.shadowRoot && visit(el.shadowRoot, `${name}/${i}`);
        });
    };
    visit(document, '');
    return lines;
}

async function run(browser, code, site) {
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    if (mode === 'start') {
        await page.evaluateOnNewDocument(getStartScript(code));
    }
    await page.goto(`http://${site}.test/`, {waitUntil: 'load'});
    await page.evaluate(adoptSheets, pages.get(site).adopted);
    if (mode === 'late') {
        await page.evaluate(`${code}; DarkReader.setFetchMethod(window.fetch); DarkReader.enable(); 0`);
    } else if (mode === 'theme') {
        // With fixes, only the palette is updated when the colors of the theme change
        await page.evaluate(`${code}; DarkReader.setFetchMethod(window.fetch); DarkReader.enable({}, {css: 'body { outline-color: var(--darkreader-background-ffffff); }'}); 0`);
        await new Promise((r) => setTimeout(r, 1000));
        await page.evaluate(`DarkReader.enable({brightness: 80, sepia: 40, darkSchemeBackgroundColor: '#331122'}, {css: 'body { outline-color: var(--darkreader-background-ffffff); }'}); 0`);
    }
    await new Promise((r) => setTimeout(r, 1500));
    // Transitions and animations would make computed colors depend on the time
    await page.evaluate(() => {
        const style = document.createElement('style');
        // So that Dark Reader ignores it
        style.className = 'darkreader';
        style.textContent = '*, ::before, ::after { transition: none !important; animation: none !important; }';
        document.head.append(style);
    });
    await new Promise((r) => setTimeout(r, 300));
    if (!await page.evaluate(() => document.querySelector('.darkreader--user-agent'))) {
        throw new Error(`${site} is not themed`);
    }
    const lines = await page.evaluate(dump);
    await context.close();
    return lines;
}

let failed = 0;
await Promise.all(Array.from({length: Number(process.env.WORKERS ?? 8)}, async () => {
    const browser = await launch();
    let site;
    while ((site = queue.shift())) {
        const runsA = [];
        const runsB = [];
        for (let i = 0; i < rounds; i++) {
            runsA.push(await run(browser, codes[0], site));
            runsB.push(await run(browser, codes[1], site));
        }
        const [a, b] = [runsA[0], runsB[0]];
        const difference = (from, others) => {
            const sets = from.slice(1).map((r) => new Set(r));
            const other = new Set(others.flat());
            return from[0].filter((l) => !other.has(l) && sets.every((s) => s.has(l)));
        };
        const onlyA = difference(runsA, runsB);
        const onlyB = difference(runsB, runsA);
        const sameOrder = rounds > 1 || onlyA.length || onlyB.length || a.every((l, i) => l === b[i]);
        if (onlyA.length || onlyB.length || !sameOrder || (rounds === 1 && a.length !== b.length)) {
            failed++;
            console.log(`${site}: ${a.length} | ${b.length} lines, ${onlyA.length} only in A, ${onlyB.length} only in B${sameOrder ? '' : ', order differs'}`);
            // Declarations that differ, by the selector
            const declarations = (l) => (l ?? '').split(/; | \{ /);
            for (let i = 0; i < Math.min(LINES, Math.max(onlyA.length, onlyB.length)); i++) {
                const [da, db] = [declarations(onlyA[i]), declarations(onlyB[i])];
                console.log(`   ${(da[0] || db[0]).slice(0, 110)}`);
                da.filter((d) => !db.includes(d)).slice(0, 6).forEach((d) => console.log(`      A ${d.slice(0, 200)}`));
                db.filter((d) => !da.includes(d)).slice(0, 6).forEach((d) => console.log(`      B ${d.slice(0, 200)}`));
            }
        } else {
            console.log(`${site}: same (${a.length} lines)`);
        }
    }
    await browser.close();
}));
close();
console.log(failed ? `${failed} pages differ` : 'all pages are the same');
process.exitCode = failed ? 1 : 0;
