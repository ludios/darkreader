// Measures what builds of darkreader.js (`node tasks/cli.js build --api`) cost while a page keeps changing.
// Every sample is a new renderer process (a new host name), and the variants of a round are interleaved.
//
//   node mutations.mjs NAME=darkreader.js|none... [--only=a,b] [--rounds=N] [--workers=N] [--digest] [--enable]
//
// Prints the median (and the range) of the main thread's task time in ms during the mutations,
// and the same without the first variant's median when that one is `none`.
import fs from 'node:fs';
import http from 'node:http';
import crypto from 'node:crypto';
import puppeteer from 'puppeteer-core';

import {scenarios} from './scenarios.mjs';

const args = process.argv.slice(2);
const options = Object.fromEntries(args.filter((a) => a.startsWith('--')).map((a) => a.slice(2).split('=')));
const variants = args.filter((a) => !a.startsWith('--')).map((a) => {
    const [name, file] = a.split('=');
    return {name, code: file === 'none' ? null : fs.readFileSync(file, 'utf8')};
});
const rounds = Number(options.rounds ?? 5);
const workers = Number(options.workers ?? 4);
const names = options.only ? options.only.split(',') : Object.keys(scenarios);

const server = http.createServer((request, response) => {
    const scenario = scenarios[request.headers.host.split('.')[0]];
    if (scenario && request.url === '/') {
        response.writeHead(200, {'content-type': 'text/html; charset=utf-8'}).end(scenario.page);
    } else {
        response.writeHead(404).end();
    }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));

const METRICS = {task: 'TaskDuration', script: 'ScriptDuration', style: 'RecalcStyleDuration', layout: 'LayoutDuration'};
let hostCounter = 0;

// What Dark Reader made of the page, to compare the variants
const digest = () => {
    const parts = [];
    const visit = (root) => {
        root.querySelectorAll('style.darkreader').forEach((s) => parts.push(s.className, s.sheet ? [...s.sheet.cssRules].map((r) => r.cssText).join('\n') : 'null'));
        (root.adoptedStyleSheets ?? []).forEach((s) => parts.push('adopted', [...s.cssRules].map((r) => r.cssText).join('\n')));
        root.querySelectorAll('*').forEach((el) => {
            const attrs = el.getAttributeNames().filter((a) => a.startsWith('data-darkreader')).map((a) => `${a}=${el.getAttribute(a)}`);
            if (attrs.length > 0) {
                parts.push(`${el.tagName} ${attrs.join(' ')} ${el.getAttribute('style')}`);
            }
            el.shadowRoot && visit(el.shadowRoot);
        });
    };
    visit(document);
    return parts.join('\n');
};

async function sample(browser, name, variant) {
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    try {
        const client = await page.createCDPSession();
        await client.send('Performance.enable');
        const getMetrics = async () => {
            const {metrics} = await client.send('Performance.getMetrics');
            return Object.fromEntries(Object.entries(METRICS).map(([k, metric]) => [k, metrics.find((m) => m.name === metric).value * 1000]));
        };
        const settle = (ms) => page.evaluate((ms) => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(r, ms)))), ms);
        await page.goto(`http://${name}.h${++hostCounter}.test/`, {waitUntil: 'load', timeout: 30000});
        await settle(50);
        if (variant.code) {
            await page.evaluate(`${variant.code}; DarkReader.setFetchMethod(window.fetch); 0`);
        }
        const start = await getMetrics();
        if (variant.code) {
            await page.evaluate('DarkReader.enable(); 0');
        }
        await settle(500);
        const before = await getMetrics();
        const t0 = Date.now();
        await page.evaluate(() => window.__run());
        await settle(100);
        const after = await getMetrics();
        // Turning Dark Reader on is not what this script is for, but shows when a change moves work there
        const result = {wall: Date.now() - t0, enable: before.task - start.task};
        Object.keys(METRICS).forEach((k) => result[k] = after[k] - before[k]);
        if ('digest' in options && variant.code) {
            // The pauses of the watchers end after 2 seconds
            await settle(2500);
            result.digest = crypto.createHash('sha1').update(await page.evaluate(digest)).digest('hex').slice(0, 10);
        }
        return result;
    } finally {
        await context.close();
    }
}

const median = (a) => {
    const s = a.toSorted((x, y) => x - y);
    return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

const results = new Map(names.map((s) => [s, variants.map(() => [])]));
const jobs = [];
for (let round = 0; round < rounds; round++) {
    // Rotates the order, so that no variant always comes first
    names.forEach((name) => jobs.push({name, order: variants.map((_, i) => (i + round) % variants.length)}));
}
await Promise.all(Array.from({length: workers}, async () => {
    const browser = await puppeteer.launch({
        executablePath: process.env.CHROME_BIN,
        headless: true,
        defaultViewport: {width: 1400, height: 1000},
        args: ['--disable-gpu', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', `--host-resolver-rules=MAP * 127.0.0.1:${server.address().port}`],
    });
    let job;
    while ((job = jobs.shift())) {
        for (const i of job.order) {
            try {
                results.get(job.name)[i].push(await sample(browser, job.name, variants[i]));
            } catch (err) {
                console.log(`${job.name} ${variants[i].name}: ${err.message.split('\n')[0]}`);
            }
        }
    }
    await browser.close();
}));
server.close();

const f = (n) => n == null || Number.isNaN(n) ? '-' : n.toFixed(n < 10 ? 1 : 0);
const hasNone = variants[0].code == null;
console.log(`ms of main thread task time during the mutations, median of ${rounds} [min-max]${hasNone ? `; "+" is the median minus the one of ${variants[0].name}` : ''}`);
for (const [name, samples] of results) {
    const base = median(samples[0].map((r) => r.task));
    const cells = samples.map((s, i) => {
        const tasks = s.map((r) => r.task);
        const m = median(tasks);
        const parts = [`${f(m)} [${f(Math.min(...tasks))}-${f(Math.max(...tasks))}]`];
        if (hasNone && i > 0) {
            parts.push(`+${f(m - base)}`);
        }
        parts.push(`js ${f(median(s.map((r) => r.script)))} css ${f(median(s.map((r) => r.style)))} lay ${f(median(s.map((r) => r.layout)))}`);
        if ('enable' in options) {
            parts.push(`enable ${f(median(s.map((r) => r.enable)))}`);
        }
        if ('digest' in options && variants[i].code) {
            parts.push([...new Set(s.map((r) => r.digest))].join('/'));
        }
        return `${variants[i].name}: ${parts.join(' ')}`;
    });
    console.log(`${name.padEnd(21)} ${cells.join(' | ')}  (wall ${f(median(samples[0].map((r) => r.wall)))})`);
}
if (options.json) {
    fs.writeFileSync(options.json, JSON.stringify(Object.fromEntries([...results].map(([s, v]) => [s, Object.fromEntries(v.map((r, i) => [variants[i].name, r]))]))));
}
