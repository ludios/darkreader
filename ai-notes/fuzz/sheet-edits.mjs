// Checks that the overrides after random edits of a style sheet (insertRule and deleteRule at any index,
// in a <style> and in an adopted sheet) are the text that Dark Reader makes for the edited sheet when
// it is turned on only then.
// Some seeds always differ: another order of the declarations, or a variable that keeps an old type.
// Builds that do the same print the same hash.
//
//   node sheet-edits.mjs darkreader.js [LAST_SEED=40] [FIRST_SEED=1]
import crypto from 'node:crypto';
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';

const [file, seeds = '40', first = '1'] = process.argv.slice(2);
const code = fs.readFileSync(file, 'utf8');
const browser = await puppeteer.launch({executablePath: process.env.CHROME_BIN, headless: true, args: ['--disable-gpu']});

const run = async (seed, late) => {
    const page = await browser.newPage();
    await page.setContent('<!doctype html><html><head></head><body><div id="host"></div><p class="a b">text</p></body></html>');
    await page.addScriptTag({content: code});
    const result = await page.evaluate(async (seed, late) => {
        let state = seed * 7919 + 1;
        const random = () => (state = (Math.imul(state, 1103515245) + 12345) >>> 0) / 2 ** 32;
        const int = (n) => Math.floor(random() * n);
        const pick = (list) => list[int(list.length)];
        const colors = ['red', '#123456', 'rgb(250, 250, 250)', 'white', 'var(--v1)', 'var(--v2, #abc)', '#00000080'];
        const decl = () => pick([
            () => `color: ${pick(colors)}`,
            () => `background-color: ${pick(colors)}`,
            () => `border: 1px solid ${pick(colors)}`,
            () => `margin: ${int(9)}px`,
            () => `--v${int(3)}: ${pick(colors.slice(0, 4))}`,
            () => `background: linear-gradient(${pick(colors.slice(0, 4))}, ${pick(colors.slice(0, 4))})`,
            () => `box-shadow: 0 0 2px ${pick(colors)}`,
        ])();
        const decls = () => Array.from({length: 1 + int(3)}, decl).join('; ');
        const sel = () => pick(['.a', '.b', 'p', 'div', '.c > .d', ':root', '.a.b']);
        const rule = (depth = 0) => {
            const r = random();
            if (depth < 2 && r < 0.1) return `${sel()} { ${decls()}; & ${pick(['.x', 'p'])} { ${decls()} } }`;
            if (depth < 2 && r < 0.2) return `@media ${pick(['screen', '(min-width: 1px)', 'print'])} { ${rule(depth + 1)} ${rule(depth + 1)} }`;
            if (depth < 2 && r < 0.26) return `@supports (color: red) { ${rule(depth + 1)} ${rule(depth + 1)} }`;
            if (depth < 2 && r < 0.32) return `@layer ${pick(['l1', 'l2'])} { ${rule(depth + 1)} }`;
            if (r < 0.4) return `${sel()} { margin: ${int(5)}px }`;
            return `${sel()} { ${decls()} }`;
        };
        const style = document.createElement('style');
        document.head.append(style);
        const adopted = new CSSStyleSheet();
        const root = document.getElementById('host').attachShadow({mode: 'open'});
        root.innerHTML = '<p class="a">shadow</p>';
        root.adoptedStyleSheets = [adopted];
        const sheets = [style.sheet, adopted];
        sheets.forEach((sheet) => {
            for (let i = 0; i < 30; i++) sheet.insertRule(rule(), sheet.cssRules.length);
        });
        const settle = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, 60))));
        const enable = () => {
            DarkReader.setFetchMethod(window.fetch);
            DarkReader.enable();
        };
        if (!late) {
            enable();
            await settle();
        }
        for (let step = 0; step < 40; step++) {
            // Several edits before Dark Reader handles them, or one
            const edits = pick([1, 1, 1, 2, 5]);
            for (let k = 0; k < edits; k++) {
                const sheet = pick(sheets);
                const r = random();
                if (r < 0.5 || sheet.cssRules.length < 5) {
                    sheet.insertRule(rule(), pick([sheet.cssRules.length, int(sheet.cssRules.length + 1)]));
                } else if (r < 0.7) {
                    sheet.deleteRule(int(sheet.cssRules.length));
                } else if (r < 0.85) {
                    // Dark Reader only notices changes inside of a rule along with another number of rules
                    const inner = sheet.cssRules[int(sheet.cssRules.length)];
                    const edit = int(4);
                    if (edit === 0 && inner.selectorText) {
                        inner.selectorText = sel();
                    } else if (edit === 1 && inner.style) {
                        inner.style.cssText = decls();
                    } else if (edit === 2 && inner.cssRules?.length > 0) {
                        inner.deleteRule(int(inner.cssRules.length));
                    } else if (inner.insertRule) {
                        inner.insertRule(`.b { ${decls()} }`, int(inner.cssRules.length + 1));
                    }
                    sheet.insertRule(rule(), int(sheet.cssRules.length + 1));
                } else {
                    const i = int(sheet.cssRules.length);
                    const text = sheet.cssRules[i].cssText;
                    sheet.deleteRule(i);
                    sheet.insertRule(text, int(sheet.cssRules.length + 1));
                }
            }
            // The edits of the page that gets Dark Reader later need no handling
            const wait = random() < 0.5;
            if (!late) {
                await (wait ? settle() : null);
            }
        }
        if (late) {
            enable();
        }
        await settle();
        await settle();
        const text = (sheet) => [...sheet.cssRules].map((r) => r.cssText).join('\n');
        // The placeholders of variables are numbered in the order of their creation
        const normalize = (s) => s.replace(/--darkreader-placeholder-\d+/g, '--darkreader-placeholder');
        return {
            source: sheets.map(text).join('\n====\n'),
            overrides: normalize([text(document.querySelector('.darkreader--sync').sheet), ...root.adoptedStyleSheets.filter((s) => s !== adopted).map(text)].join('\n====\n')),
        };
    }, seed, late);
    await page.close();
    return result;
};

let failures = 0;
// To compare builds: the same hashes mean the same overrides after the edits
const hashes = [];
let nextSeed = Number(first);
await Promise.all(Array.from({length: 6}, async () => {
    while (nextSeed <= Number(seeds)) {
        const seed = nextSeed++;
        const [edited, late] = await Promise.all([run(seed, false), run(seed, true)]);
        if (edited.source !== late.source) {
            throw new Error(`seed ${seed}: the pages differ`);
        }
        hashes[seed] = crypto.createHash('sha1').update(edited.overrides).digest('hex').slice(0, 8);
        if (edited.overrides !== late.overrides) {
            failures++;
            const a = edited.overrides.split('\n');
            const b = late.overrides.split('\n');
            const i = [...a, null].findIndex((line, n) => line !== b[n]);
            console.log(`seed ${seed}: overrides differ at line ${i} of ${a.length}/${b.length}\n  edited: ${a[i]}\n  late:   ${b[i]}`);
        }
    }
}));
console.log(`${seeds} seeds, ${failures} with other overrides than a late render; overrides ${crypto.createHash('sha1').update(hashes.join()).digest('hex').slice(0, 12)}`);
await browser.close();
