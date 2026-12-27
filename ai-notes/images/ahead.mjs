// Measures how early images are changed, and what it costs: opens a page with 200 images of the corpus
// (see collect.mjs) with each extension, jumps around in it, and scrolls right after loading it.
//
//   node ahead.mjs chrome|firefox CORPUS RUNS EXTENSION_DIR...    (executable: CHROME_BIN or FIREFOX_BIN)
//
// The images come from another origin, whose servers allow reading them. With POLICY="worker-src 'self'",
// the page blocks workers. To see what happens on a busy machine, start it with "taskset -c 2,3".
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

import {launchWithExtension, readJSON, serve} from './common.mjs';

const [browserName, corpus, runs, ...extensions] = process.argv.slice(2);
const isChrome = browserName === 'chrome';
const files = readJSON(corpus, 'images.json').map(({file}) => file).filter((file) => !/\.(svg|gif)$/.test(file)).slice(0, 200);

const imagesURL = await serve(corpus, undefined, {'access-control-allow-origin': '*', 'cache-control': 'max-age=9999'});
const page = http.createServer((request, response) => {
    response.setHeader('content-type', 'text/html');
    if (process.env.POLICY) {
        response.setHeader('content-security-policy', process.env.POLICY);
    }
    const items = files.map((file) => `<div style="display: inline-block; width: 250px; height: 290px"><img src="${imagesURL}${file}" style="width: 240px; height: 240px; object-fit: contain"></div>`);
    response.end(`<!doctype html><body style="background: white; margin: 0">${items.join('')}`);
});
await new Promise((resolve) => page.listen(0, '127.0.0.1', resolve));
const pageURL = `http://localhost:${page.address().port}/`;

async function launch(extension) {
    if (isChrome) {
        return await launchWithExtension(extension);
    }
    const browser = await puppeteer.launch({browser: 'firefox', executablePath: process.env.FIREFOX_BIN, headless: true, defaultViewport: null, args: ['--width=1300', '--height=1000']});
    await browser.installExtension(path.resolve(extension));
    await new Promise((resolve) => setTimeout(resolve, 1500));
    return browser;
}

const helpers = () => {
    window.wait = (time) => new Promise((resolve) => setTimeout(resolve, time));
    window.getChanged = () => [...document.querySelectorAll('[data-darkreader-cutout], [data-darkreader-ink]')];
};

// Milliseconds since the navigation until the last image was changed: those in view, and all without scrolling
async function measureStart() {
    const times = {view: 0, all: 0};
    const counts = {view: 0, all: 0};
    while (performance.now() - times.all < 2000 || performance.now() < 3000) {
        const changed = getChanged();
        const visible = changed.filter((image) => image.getBoundingClientRect().top < innerHeight);
        for (const [key, {length}] of Object.entries({view: visible, all: changed})) {
            if (length !== counts[key]) {
                counts[key] = length;
                times[key] = performance.now();
            }
        }
        await wait(10);
    }
    return {'view ms': times.view, 'all ms': times.all, 'changed ahead': counts.all};
}

// The longest time that an image was visible before it was changed
async function measureJumps() {
    const end = document.documentElement.scrollHeight - innerHeight;
    let longest = 0;
    for (const part of [0.5, 1, 0.75, 0.3]) {
        scrollTo(0, part * end);
        const start = performance.now();
        const visible = [...document.images].filter((image) => {
            const {top, bottom} = image.getBoundingClientRect();
            return bottom > 0 && top < innerHeight;
        });
        let count = -1;
        while (performance.now() - start < 3000) {
            const changed = getChanged();
            const newCount = visible.filter((image) => changed.includes(image)).length;
            if (count >= 0 && newCount > count) {
                longest = Math.max(longest, performance.now() - start);
            }
            count = newCount;
            await new Promise(requestAnimationFrame);
        }
    }
    return {'late ms': longest, 'changed': getChanged().length};
}

async function measureFrames() {
    const times = [performance.now()];
    while (times.at(-1) - times[0] < 3000) {
        await new Promise(requestAnimationFrame);
        times.push(performance.now());
        scrollBy(0, 6);
    }
    const durations = times.slice(1).map((time, i) => time - times[i]);
    return {'frames': durations.length, 'slow frames': durations.filter((duration) => duration > 34).length, 'longest frame': Math.max(...durations)};
}

function readTrace(file) {
    const events = readJSON(file).traceEvents.filter(({tdur, name}) => tdur && name === 'ThreadControllerImpl::RunTask' || name === 'thread_name');
    const names = new Map(events.filter(({name}) => name === 'thread_name').map(({pid, tid, args}) => [`${pid} ${tid}`, args.name]));
    const threads = {};
    events.filter(({tdur}) => tdur).forEach(({pid, tid, tdur}) => {
        ((threads[pid] ??= {})[names.get(`${pid} ${tid}`)] ??= []).push(tdur / 1000);
    });
    const sum = (durations = []) => durations.reduce((total, duration) => total + duration, 0);
    // There are other renderers, e.g. one for a new tab
    const [main, renderer] = Object.values(threads).map((renderer) => [sum(renderer.CrRendererMain), renderer]).sort(([a], [b]) => b - a)[0];
    return {'main thread ms': main, 'longest task': Math.max(...renderer.CrRendererMain), 'workers ms': sum(renderer['DedicatedWorker thread'])};
}

for (const extension of extensions) {
    const results = [];
    for (let i = 0; i < Number(runs); i++) {
        const browser = await launch(extension);
        const open = async () => {
            const tab = await browser.newPage();
            await tab.goto(pageURL, {waitUntil: 'load'});
            await tab.evaluate(helpers);
            return tab;
        };
        const tab = await open();
        const frames = await tab.evaluate(measureFrames);
        await tab.close();

        const trace = path.join(os.tmpdir(), `ahead-${process.pid}.json`);
        const tracedTab = await browser.newPage();
        if (isChrome) {
            await tracedTab.tracing.start({path: trace, categories: ['toplevel', '__metadata']});
        }
        await tracedTab.goto(pageURL, {waitUntil: 'load'});
        await tracedTab.evaluate(helpers);
        const result = {...await tracedTab.evaluate(measureStart), ...await tracedTab.evaluate(measureJumps)};
        if (isChrome) {
            await tracedTab.tracing.stop();
            Object.assign(result, readTrace(trace));
            fs.unlinkSync(trace);
        }
        results.push({...result, ...frames});
        await browser.close();
    }
    const getMedian = (values) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)];
    console.log(extension);
    console.log(Object.keys(results[0]).map((key) => `    ${key}: ${Math.round(getMedian(results.map((result) => result[key])))}`).join('\n'));
}
process.exit();
