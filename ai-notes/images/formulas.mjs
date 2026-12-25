// Measures a page with many small formulas (different SVG or PNG images from the same or another origin),
// while Dark Reader is turned on and the page is scrolled to its end.
//
//   node formulas.mjs COUNT BEFORE.js AFTER.js    (outputs of `node tasks/cli.js build --api`)
import http from 'node:http';

import {launch} from './common.mjs';

const [count, before, after] = process.argv.slice(2);
const scripts = {none: null, before, after};

function createFormula(index) {
    let seed = index + 1;
    const random = (max) => (seed = seed * 16807 % 2147483647) % max;
    const createPoint = () => `${random(700)},${random(700)}`;
    const glyphs = Array.from({length: 9}, (_, i) => {
        const curves = Array.from({length: 6}, () => `C${createPoint()} ${createPoint()} ${createPoint()}`).join('');
        return `<path transform="translate(${i * 430} 100)" d="M100,100${curves}" fill="none" stroke="#000" stroke-width="45"/>`;
    });
    return `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="24" viewBox="0 0 4000 960">${glyphs.join('')}</svg>`;
}

const svgImages = Array.from({length: Number(count)}, (_, i) => createFormula(i));
const pngBrowser = await launch();
const pngPage = await pngBrowser.newPage();
const pngImages = await pngPage.evaluate(async (svgImages) => {
    const canvas = document.createElement('canvas');
    canvas.width = 200;
    canvas.height = 48;
    const context = canvas.getContext('2d');
    const results = [];
    for (const svg of svgImages) {
        const image = new Image();
        image.src = `data:image/svg+xml;base64,${btoa(svg)}`;
        await image.decode();
        context.clearRect(0, 0, 200, 48);
        context.drawImage(image, 0, 0, 200, 48);
        results.push(canvas.toDataURL().split(',')[1]);
    }
    return results;
}, svgImages);
pngBrowser.process().kill();

const files = {svg: svgImages, png: pngImages.map((data) => Buffer.from(data, 'base64'))};
const types = {svg: 'image/svg+xml', png: 'image/png'};

const server = http.createServer((request, response) => {
    const {pathname, searchParams} = new URL(request.url, 'http://localhost');
    const [, index, type] = /^\/(\d+)\.(svg|png)$/.exec(pathname) ?? [];
    if (type) {
        response.writeHead(200, {'content-type': types[type], 'access-control-allow-origin': '*', 'cache-control': 'max-age=9999'});
        response.end(files[type][index]);
        return;
    }
    const images = files.svg.map((_, i) => `<img src="${searchParams.get('origin')}/${i}.${searchParams.get('type')}">`);
    response.writeHead(200, {'content-type': 'text/html'});
    response.end(`<!doctype html><style>img { height: 24px; margin: 3px; width: 100px; }</style>${images.join(' ')}`);
});
await new Promise((resolve) => server.listen(0, resolve));
const {port} = server.address();

async function measure(type, origin, name) {
    const browser = await launch(1300);
    const page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${port}/page?type=${type}&origin=${origin}`, {waitUntil: 'load'});
    if (scripts[name]) {
        await page.addScriptTag({path: scripts[name]});
    }
    const start = await page.metrics();
    const {worstFrame, duration, marks} = await page.evaluate(async (isDark, shouldMark) => {
        const waitForFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));
        const getMarks = () => document.querySelectorAll('[data-darkreader-ink]').length;
        const start = performance.now();
        if (isDark) {
            window.DarkReader.enable({mode: 1});
        }
        let worstFrame = 0;
        let last = performance.now();
        while (scrollY < document.documentElement.scrollHeight - innerHeight - 1) {
            scrollBy(0, 100);
            await waitForFrame();
            const now = performance.now();
            worstFrame = Math.max(worstFrame, now - last);
            last = now;
        }
        while (shouldMark && getMarks() < document.images.length && performance.now() - start < 15000) {
            await waitForFrame();
        }
        return {worstFrame, duration: performance.now() - start, marks: getMarks()};
    }, Boolean(scripts[name]), name === 'after');
    const end = await page.metrics();
    browser.process().kill();
    const getTime = (key) => `${Math.round(1000 * (end[key] - start[key]))} ms`;
    return `${type} ${origin ? 'another' : 'same'} origin, ${name}: script ${getTime('ScriptDuration')}, all tasks ${getTime('TaskDuration')}, worst frame ${Math.round(worstFrame)} ms, ${marks} changed after ${Math.round(duration)} ms`;
}

for (const type of ['svg', 'png']) {
    for (const origin of ['', `http://localhost:${port}`]) {
        const results = await Promise.all(Object.keys(scripts).map((name) => measure(type, origin, name)));
        results.forEach((result) => console.log(result));
    }
}
process.exit(0);
