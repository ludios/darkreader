// Profiles DarkReader.enable() in a recorded page: the functions that take the most time,
// and the calls that force the browser to calculate styles or layout.
//
//   node profile.mjs CORPUS_DIR darkreader.js SITE[,SITE...]|all [TOP] [start]     (start: profiles the page load)
import fs from 'node:fs';

import {adoptSheets, getStartScript, readSites, serveSites} from './corpus.mjs';

const [corpus, file, siteList, top = '14', mode] = process.argv.slice(2);
const code = fs.readFileSync(file, 'utf8');
const pages = readSites(corpus, siteList === 'all' ? null : siteList.split(','));
const {launch, close} = await serveSites(pages);

const allSelf = new Map();
const allTotal = new Map();

async function profile(site) {
    const browser = await launch();
    const page = await browser.newPage();
    const client = await page.createCDPSession();
    if (mode === 'start') {
        await page.goto(`http://${site}.test/none`);
        await page.evaluateOnNewDocument(getStartScript(code));
    } else {
        await page.goto(`http://${site}.test/`, {waitUntil: 'load'});
        await page.evaluate(adoptSheets, pages.get(site).adopted);
        await client.send('Runtime.enable');
        const {scriptId} = await client.send('Runtime.compileScript', {expression: `${code}; DarkReader.setFetchMethod(window.fetch); 0`, sourceURL: 'dr.js', persistScript: true});
        await client.send('Runtime.runScript', {scriptId});
        await page.evaluate(() => document.body.offsetHeight);
    }
    await client.send('Profiler.enable');
    await client.send('Profiler.setSamplingInterval', {interval: 100});
    const events = [];
    const done = new Promise((r) => client.once('Tracing.tracingComplete', r));
    client.on('Tracing.dataCollected', ({value}) => events.push(...value));
    await client.send('Tracing.start', {transferMode: 'ReportEvents', categories: 'devtools.timeline,disabled-by-default-devtools.timeline.stack,disabled-by-default-devtools.timeline'});
    await client.send('Profiler.start');
    const enable = mode === 'start' ? await page.goto(`http://${site}.test/`, {waitUntil: 'load'}).then(() => NaN) : await page.evaluate(() => {
        const t0 = performance.now();
        DarkReader.enable();
        return performance.now() - t0;
    });
    if (mode === 'start') {
        await page.evaluate(adoptSheets, pages.get(site).adopted);
    }
    await page.evaluate(() => new Promise((r) => setTimeout(r, 500)));
    const {profile} = await client.send('Profiler.stop');
    await client.send('Tracing.end');
    await done;
    await browser.close();

    const nodes = new Map(profile.nodes.map((n) => [n.id, {...n, self: 0}]));
    profile.nodes.forEach((n) => n.children?.forEach((c) => nodes.get(c).parent = n.id));
    profile.samples.forEach((id, i) => nodes.get(id).self += (profile.timeDeltas[i + 1] ?? 0) / 1000);
    const self = new Map();
    const total = new Map();
    const add = (map, key, ms) => map.set(key, (map.get(key) ?? 0) + ms);
    const nameOf = (n) => `${n.callFrame.functionName || '(anonymous)'}${n.callFrame.url ? `:${n.callFrame.lineNumber + 1}` : ' [native]'}`;
    for (const n of nodes.values()) {
        if (n.self === 0) {
            continue;
        }
        add(self, nameOf(n), n.self);
        const seen = new Set();
        for (let m = n; m; m = nodes.get(m.parent)) {
            seen.add(nameOf(m));
        }
        seen.forEach((name) => add(total, name, n.self));
    }
    self.forEach((ms, name) => add(allSelf, name, ms));
    total.forEach((ms, name) => add(allTotal, name, ms));
    if (siteList === 'all') {
        return;
    }
    const list = (map) => [...map].filter(([k]) => !/^\((idle|program|root)\)/.test(k)).toSorted((a, b) => b[1] - a[1]).slice(0, Number(top)).map(([k, v]) => `    ${v.toFixed(1).padStart(8)} ${k}`).join('\n');
    const forced = new Map();
    events.filter((e) => ['UpdateLayoutTree', 'Layout'].includes(e.name) && e.dur).forEach((e) => {
        const stack = (e.args.beginData?.stackTrace ?? []).slice(0, 3).map((s) => `${s.functionName || '(anonymous)'}:${s.lineNumber}`).join(' < ') || '(not forced)';
        const key = `${e.name} ${stack}`;
        const entry = forced.get(key) ?? {count: 0, ms: 0, elements: 0};
        entry.count++;
        entry.ms += e.dur / 1000;
        entry.elements += e.args.elementCount ?? 0;
        forced.set(key, entry);
    });
    console.log([
        `== ${site}: enable ${enable.toFixed(0)} ms`,
        '  self:', list(self), '  total:', list(total), '  style and layout:',
        ...[...forced].toSorted((a, b) => b[1].ms - a[1].ms).slice(0, 8).map(([k, {count, ms, elements}]) => `    ${ms.toFixed(1).padStart(8)} ms in ${count} (${elements} elements) ${k}`),
    ].join('\n'));
}

const queue = [...pages.keys()];
await Promise.all(Array.from({length: 4}, async () => {
    let site;
    while ((site = queue.shift())) {
        await profile(site);
    }
}));
close();
const print = (title, map) => console.log(`${title}\n${[...map].filter(([k]) => !/^\((idle|program|root)\)/.test(k)).toSorted((a, b) => b[1] - a[1]).slice(0, Number(top)).map(([k, v]) => `    ${v.toFixed(1).padStart(8)} ${k}`).join('\n')}`);
print('== all sites, self:', allSelf);
print('== all sites, total:', allTotal);
