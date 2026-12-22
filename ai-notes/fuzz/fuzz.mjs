// Compares pages after random edits with the same pages where Dark Reader was turned on only
// after the edits. A difference is usually something that Dark Reader failed to update; what it
// gets wrong in both pages isn't found.
//
//   node ai-notes/fuzz/fuzz.mjs DARKREADER.js SEEDS [WORKERS] [OTHER.js]   run the seeds, e.g. 1-60 or 22,59
//   node ai-notes/fuzz/fuzz.mjs DARKREADER.js SEEDS min                    find the edits that make styles stale
//
// DARKREADER.js is made by `node tasks/cli.js build --api`. With OTHER.js (e.g. upstream's), also
// counts its problems with the same properties of the same elements. Every worker (default: 8)
// starts two browsers. Needs CHROME_BIN and node_modules with puppeteer-core.
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';

const [file, seedsArg, mode = '8', other] = process.argv.slice(2);
const pageJS = fs.readFileSync(new URL('./page.js', import.meta.url), 'utf8');
const STEPS = 25;
const seeds = seedsArg.split(',').flatMap((s) => {
    const [from, to = from] = s.split('-').map(Number);
    return Array.from({length: to - from + 1}, (_, i) => from + i);
});
const total = seeds.length;
const workers = mode === 'min' ? 6 : Number(mode);
if (total === 0 || !seeds.every(Number.isInteger) || !(workers > 0)) {
    throw new Error('Expected seeds such as 1-60 or 22,59 and then a number of workers or "min"');
}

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
    try {
        return await page.evaluate((s, o) => window.runFuzz(s, o), seed, {n: STEPS, ...options});
    } finally {
        await page.close();
    }
}

const diff = (a, b) => Object.keys({...a, ...b}).filter((k) => a[k] !== b[k]).map((k) => `${k}: ${a[k]}, late ${b[k]}`);

async function check([a, b], code, seed, options = {}) {
    // Frames are throttled in background tabs, so pages that run at once are in separate browsers
    const [edited, late] = await Promise.all([run(a, code, seed, options), run(b, code, seed, {...options, late: true})]);
    return {
        edited,
        stale: diff(edited.incremental, late.incremental),
        reenabled: options.quick ? [] : diff(edited.fresh, late.incremental),
        off: options.quick ? [] : [...diff(edited.off, late.untouched), ...edited.leftovers],
        errors: [...edited.errors, ...late.errors],
    };
}

async function minimize(browsers, code, seed) {
    // The paths of elements change when edits are left out
    const withoutPath = (l) => l.slice(l.indexOf('|'));
    const first = (await check(browsers, code, seed, {quick: true})).stale[0];
    if (!first) {
        return `== seed ${seed}: nothing is stale (other problems aren't minimized)`;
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
const kinds = {stale: 'stale', reenabled: 'wrong after off and on', off: 'wrong when off', errors: 'errors'};
const count = Object.fromEntries(Object.keys(kinds).map((kind) => [kind, 0]));

async function report(browsers, seed) {
    const hasProblems = (result) => Object.keys(kinds).some((kind) => result[kind].length > 0);
    if (!hasProblems(await check(browsers, code, seed))) {
        return;
    }
    // Not when something was only slow
    const result = await check(browsers, code, seed, {settle: 2500});
    if (!hasProblems(result)) {
        console.log(`seed ${seed}: only slow`);
        return;
    }
    const otherResult = otherCode && await check(browsers, otherCode, seed, {settle: 2500});
    const getKey = (l) => l.replace(/: .*/s, '');
    const texts = Object.keys(kinds).filter((kind) => result[kind].length > 0).map((kind) => {
        count[kind]++;
        const shared = otherResult && result[kind].filter((l) => otherResult[kind].some((o) => getKey(o) === getKey(l))).length;
        return `${kinds[kind]} ${result[kind].length}${otherResult ? ` (${shared} also in the other)` : ''}: ${result[kind][0].slice(0, 160)}`;
    });
    console.log(`seed ${seed}: ${texts.join('; ')}`);
}

await Promise.all(Array.from({length: Math.min(workers, total)}, async () => {
    const browsers = await Promise.all([launch(), launch()]);
    let seed;
    while ((seed = seeds.shift()) != null) {
        try {
            await (mode === 'min' ? minimize(browsers, code, seed).then(console.log) : report(browsers, seed));
        } catch (err) {
            count.errors++;
            console.log(`seed ${seed}: ${err.message}`);
        }
    }
    await Promise.all(browsers.map((b) => b.close()));
}));
if (mode !== 'min') {
    console.log(`${total} seeds; with problems: ${Object.keys(kinds).map((kind) => `${kinds[kind]} ${count[kind]}`).join(', ')}`);
}
