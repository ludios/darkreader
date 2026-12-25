// Compares builds of darkreader.js (`node tasks/cli.js build --api`) on recorded pages.
// Every sample is a new renderer process, as the code of a page that loads is always cold.
//
//   node bench.mjs CORPUS_DIR NAME=darkreader.js... [--rounds=N] [--workers=N] [--only=a,b] [--mode=late|start]
//
// late: Dark Reader is turned on in a loaded page. start: it is turned on before the page is parsed.
// NAME=none is the page without Dark Reader. Every worker (default: 8) is a browser that keeps a core
// or more busy, so take fewer or another machine when this one is in use.
import fs from 'node:fs';

import {adoptSheets, getStartScript, readSites, serveSites} from './corpus.mjs';

const args = process.argv.slice(2);
const options = Object.fromEntries(args.filter((a) => a.startsWith('--')).map((a) => a.slice(2).split('=')));
const [corpus, ...variantArgs] = args.filter((a) => !a.startsWith('--'));
const rounds = Number(options.rounds ?? 5);
const workers = Number(options.workers ?? 8);
const mode = options.mode ?? 'late';
const variants = variantArgs.map((a) => {
    const [name, file] = a.split('=');
    return {name, code: file === 'none' ? null : fs.readFileSync(file, 'utf8')};
});
const pages = readSites(corpus, options.only?.split(','));
const sites = [...pages.keys()];
const {launch, close} = await serveSites(pages);

const METRICS = {script: 'ScriptDuration', style: 'RecalcStyleDuration', layout: 'LayoutDuration', task: 'TaskDuration'};
let hostCounter = 0;

async function sample(browser, site, variant) {
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    try {
        const client = await page.createCDPSession();
        // The CPU time of the main thread depends less on what else is running
        await client.send('Performance.enable', {timeDomain: 'threadTicks'});
        const getMetrics = async () => {
            const {metrics} = await client.send('Performance.getMetrics');
            return Object.fromEntries(Object.entries(METRICS).map(([k, name]) => [k, metrics.find((m) => m.name === name).value * 1000]));
        };
        if (mode === 'start' && variant.code) {
            await page.evaluateOnNewDocument(getStartScript(variant.code));
        }
        await page.goto(`http://${site}.h${++hostCounter}.test/`, {waitUntil: 'load', timeout: 30000});
        await page.evaluate(adoptSheets, pages.get(site).adopted);
        await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 50))));
        let before = Object.fromEntries(Object.keys(METRICS).map((k) => [k, 0]));
        const result = {};
        if (mode === 'late') {
            if (variant.code) {
                await page.evaluate(`${variant.code}; DarkReader.setFetchMethod(window.fetch); 0`);
            }
            before = await getMetrics();
            if (variant.code) {
                Object.assign(result, await page.evaluate(() => {
                    document.body.offsetHeight;
                    const t0 = performance.now();
                    DarkReader.enable();
                    const t1 = performance.now();
                    document.body.offsetHeight;
                    return {enable: t1 - t0, forced: performance.now() - t1};
                }));
            }
        }
        await page.evaluate(() => new Promise((r) => setTimeout(() => requestAnimationFrame(() => requestAnimationFrame(r)), 400)));
        const after = await getMetrics();
        if (variant.code && !await page.evaluate(() => document.querySelector('.darkreader--user-agent') && document.documentElement.dataset.darkreaderMode === 'dynamic')) {
            throw new Error('the page is not themed');
        }
        Object.keys(METRICS).forEach((k) => result[k] = after[k] - before[k]);
        return result;
    } finally {
        await context.close();
    }
}

// Whatever disturbs a sample makes it slower, so the lower quartile is steadier than the median
const quartile = (a) => a.toSorted((x, y) => x - y)[Math.floor((a.length - 1) / 4)];

const results = new Map(sites.map((s) => [s, variants.map(() => [])]));
const jobs = [];
for (let round = 0; round < rounds; round++) {
    // Rotates the order, so that no variant always comes first
    sites.forEach((site) => jobs.push({site, order: variants.map((_, i) => (i + round) % variants.length)}));
}
await Promise.all(Array.from({length: workers}, async () => {
    const browser = await launch();
    let job;
    while ((job = jobs.shift())) {
        for (const i of job.order) {
            try {
                results.get(job.site)[i].push(await sample(browser, job.site, variants[i]));
            } catch (err) {
                console.log(`${job.site} ${variants[i].name}: ${err.message.split('\n')[0]}`);
            }
        }
    }
    await browser.close();
}));
close();

for (const [site, samples] of results) {
    if (samples.some((s) => s.length === 0)) {
        console.log(`${site}: left out, as a variant has no samples`);
        results.delete(site);
    }
}
const keys = [...(mode === 'late' ? ['enable'] : []), ...Object.keys(METRICS)];
const getTotals = (pick) => keys.map((key) => variants.map((_, i) => [...results.values()].reduce((sum, samples) => sum + quartile(pick(samples[i]).map((r) => r[key] ?? 0)), 0)));
const f = (n) => n.toFixed(n < 100 ? 1 : 0).padStart(6);
console.log(`${mode}, lower quartile of ${rounds}, ms: ${variants.map((v) => v.name).join(' | ')}`);
if (options.sites !== 'no') {
    for (const [site, samples] of results) {
        console.log(`${site.padEnd(14)} ${keys.map((key) => `${key} ${samples.map((s) => f(quartile(s.map((r) => r[key] ?? 0)))).join(' |')}`).join('   ')}`);
    }
}
// The spread of the totals when the samples are drawn again (bootstrap), relative to the first variant
const resampled = Array.from({length: 200}, () => getTotals((s) => s.map(() => s[Math.floor(Math.random() * s.length)])));
getTotals((s) => s).forEach((row, k) => {
    console.log(`TOTAL ${keys[k].padEnd(7)} ${row.map((total, i) => {
        if (i === 0) {
            return f(total);
        }
        const ratios = resampled.map((t) => t[k][i] / t[k][0] * 100 - 100).toSorted((x, y) => x - y);
        return `${f(total)} (${(total / row[0] * 100 - 100).toFixed(1)}%, ${ratios[5].toFixed(1)}..${ratios[194].toFixed(1)})`;
    }).join(' | ')}`);
});
if (options.json) {
    fs.writeFileSync(options.json, JSON.stringify(Object.fromEntries([...results].map(([s, v]) => [s, Object.fromEntries(v.map((r, i) => [variants[i].name, r]))]))));
}
