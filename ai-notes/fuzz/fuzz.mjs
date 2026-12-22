// Compares pages after random edits with the same pages where Dark Reader was turned on only
// after the edits; any difference is something that Dark Reader failed to update.
//
//   node ai-notes/fuzz/fuzz.mjs DARKREADER.js SEEDS [WORKERS] [OTHER.js]   run the seeds, e.g. 1-60 or 22,59
//   node ai-notes/fuzz/fuzz.mjs DARKREADER.js SEEDS min                    find the edits that matter
//
// DARKREADER.js is made by `node tasks/cli.js build --api`. With OTHER.js (e.g. upstream's), also
// tells whether that has the problem too. Needs CHROME_BIN and node_modules with puppeteer-core.
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';

const [file, seedsArg, mode = '8', other] = process.argv.slice(2);
const pageJS = fs.readFileSync(new URL('./page.js', import.meta.url), 'utf8');
const STEPS = 25;
const seeds = seedsArg.split(',').flatMap((s) => {
    const [from, to = from] = s.split('-').map(Number);
    return Array.from({length: to - from + 1}, (_, i) => from + i);
});

const launch = () => puppeteer.launch({executablePath: process.env.CHROME_BIN, headless: true, args: ['--no-sandbox', '--disable-gpu']});

async function run(browser, code, seed, options) {
    const page = await browser.newPage();
    await page.setRequestInterception(true);
    page.on('request', (r) => {
        if (r.url() === 'http://fuzz.test/') {
            r.respond({contentType: 'text/html', body: '<!DOCTYPE html><html><head><meta charset="utf-8"></head><body></body></html>'});
        } else if (/^(data|blob):/.test(r.url())) {
            r.continue();
        } else {
            r.abort();
        }
    });
    await page.goto('http://fuzz.test/');
    await page.addScriptTag({content: code});
    await page.addScriptTag({content: pageJS});
    const result = await page.evaluate((s, o) => window.runFuzz(s, o), seed, {n: STEPS, dr: true, ...options});
    await page.close();
    return result;
}

const diff = (a, b) => Object.keys({...a, ...b}).filter((k) => a[k] !== b[k]).map((k) => `${k}: ${a[k]}, should be ${b[k]}`);

async function check([a, b], code, seed, options = {}) {
    // Frames are throttled in background tabs, so pages that run at once are in separate browsers
    const [edited, late] = await Promise.all([run(a, code, seed, options), run(b, code, seed, {...options, late: true})]);
    return {
        edited,
        stale: diff(edited.incremental, late.incremental),
        reenabled: diff(edited.fresh, late.incremental),
        leftovers: edited.leftovers,
    };
}

async function minimize(browsers, code, seed) {
    // The paths of elements change when edits are left out
    const withoutPath = (l) => l.slice(l.indexOf('|'));
    const first = (await check(browsers, code, seed, {quick: true})).stale[0];
    if (!first) {
        return `== seed ${seed}: not stale`;
    }
    const isSame = (stale) => stale.some((l) => withoutPath(l) === withoutPath(first));
    let skip = [];
    for (let size = 8; size >= 1; size /= 2) {
        for (let i = 0; i < STEPS; i += size) {
            const trial = [...new Set([...skip, ...Array.from({length: size}, (_, j) => i + j)])];
            if (trial.length > skip.length && isSame((await check(browsers, code, seed, {skip: trial, quick: true})).stale)) {
                skip = trial;
            }
        }
    }
    const {edited, stale} = await check(browsers, code, seed, {skip, quick: true, dump: true});
    return [`== seed ${seed}: ${edited.log.join(' ')}`, ...stale, ...edited.dump].map((l) => l.replace(/data:[^"]{40,}/g, 'data:…')).join('\n');
}

const code = fs.readFileSync(file, 'utf8');
const otherCode = other && fs.readFileSync(other, 'utf8');
let failed = 0;
await Promise.all(Array.from({length: mode === 'min' ? Math.min(seeds.length, 6) : Number(mode)}, async () => {
    const browsers = await Promise.all([launch(), launch()]);
    let seed;
    while ((seed = seeds.shift()) != null) {
        if (mode === 'min') {
            console.log(await minimize(browsers, code, seed));
            continue;
        }
        const {stale, reenabled, leftovers} = await check(browsers, code, seed);
        if (stale.length + reenabled.length + leftovers.length > 0) {
            failed++;
            const inOther = otherCode && (await check(browsers, otherCode, seed)).stale.length > 0;
            console.log(`seed ${seed}: stale ${stale.length}, wrong after off and on ${reenabled.length}, left when off ${leftovers.length}${otherCode ? `, stale in the other: ${inOther ? 'yes' : 'NO'}` : ''}; ${(stale[0] ?? reenabled[0] ?? '').slice(0, 160)}`);
        }
    }
    await Promise.all(browsers.map((b) => b.close()));
}));
if (mode !== 'min') {
    console.log(`${failed} seeds with problems`);
}
