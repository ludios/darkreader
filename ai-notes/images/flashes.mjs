// Finds images that flash white after they were changed, also for a single frame: replaces small images with larger
// ones, as eBay does, in a browser on Xvfb, while flashes.py (needs numpy) compares the screen with what it was before.
//
//   node flashes.mjs chrome|firefox EXTENSION_DIR PAIRS_DIR [BUSY_MS]    (executable: CHROME_BIN or FIREFOX_BIN)
//
// PAIRS_DIR has the files ID-s-l140.webp and ID-s-l500.webp (~/.cache/dr-images/ebay-pairs on xclank). With BUSY_MS,
// e.g. 5, scripts of that length keep the page busy, which makes the flashes longer.
import {spawn} from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const [browserName, extension, directory, busy = '0'] = process.argv.slice(2);
const [width, height] = [1300, 1000];
const wait = (time) => new Promise((resolve) => setTimeout(resolve, time));

const files = fs.readdirSync(directory).filter((file) => file.endsWith('-s-l140.webp'));
const html = `<!doctype html><style>body { background: white; margin: 0; } img { height: 240px; margin: 4px; object-fit: contain; width: 240px; }</style>
    ${files.map((file) => `<img src="/${file}">`).join('')}`;
const server = http.createServer((request, response) => {
    const file = path.join(directory, path.basename(request.url));
    const isPage = request.url === '/';
    if (!isPage && !fs.existsSync(file)) {
        response.writeHead(404).end();
        return;
    }
    response.setHeader('content-type', isPage ? 'text/html' : 'image/webp');
    response.end(isPage ? html : fs.readFileSync(file));
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

// Xvfb writes the screen to a file
const screen = fs.mkdtempSync(path.join(os.tmpdir(), 'flashes-'));
const display = `:${100 + process.pid % 60000}`;
const xvfb = spawn('Xvfb', [display, '-screen', '0', `${width}x${height}x24`, '-nolisten', 'tcp', '-fbdir', screen], {stdio: 'ignore'});
process.on('exit', () => {
    xvfb.kill();
    fs.rmSync(screen, {recursive: true, force: true});
});
await wait(1000);

const env = {...process.env, DISPLAY: display, WAYLAND_DISPLAY: '', MOZ_ENABLE_WAYLAND: '0'};
const browser = await puppeteer.launch({headless: false, defaultViewport: null, env, ...(browserName === 'firefox' ? {
    browser: 'firefox', executablePath: process.env.FIREFOX_BIN, args: [`--width=${width}`, `--height=${height}`],
} : {
    executablePath: process.env.CHROME_BIN, enableExtensions: true, pipe: true,
    args: ['--ozone-platform=x11', '--disable-gpu', `--window-size=${width},${height}`, '--window-position=0,0'],
})});
await browser.installExtension(path.resolve(extension));
await wait(2500);
const page = await browser.newPage();
await page.goto(`http://127.0.0.1:${server.address().port}/`);
await page.waitForSelector('[data-darkreader-cutout]');
await wait(2000);
const rects = await page.evaluate(() => {
    const [left, top] = [window.mozInnerScreenX ?? 0, window.mozInnerScreenY ?? outerHeight - innerHeight];
    return [...document.querySelectorAll('[data-darkreader-cutout]')].map((image) => image.getBoundingClientRect())
        .filter((rect) => rect.bottom < innerHeight)
        .map((rect) => [left + rect.left, top + rect.top, rect.width, rect.height].map((value) => value * devicePixelRatio));
});
const python = spawn('python3', [path.join(import.meta.dirname, 'flashes.py'), path.join(screen, 'Xvfb_screen0'), width, height, JSON.stringify(rects)], {stdio: ['pipe', 'inherit', 'inherit']});
const exit = new Promise((resolve) => python.on('exit', resolve));
await wait(1000);
await page.evaluate((busy) => {
    const {port1, port2} = new MessageChannel();
    const end = performance.now() + 3000;
    port1.onmessage = () => {
        const start = performance.now();
        while (performance.now() - start < busy) {
            // Keeps the page busy
        }
        start < end && port2.postMessage(0);
    };
    busy && [1, 2, 3, 4].forEach(() => port2.postMessage(0));
    document.querySelectorAll('img').forEach((image) => image.src = image.src.replace('s-l140', 's-l500'));
}, Number(busy));
await wait(4000);
python.stdin.end();
const code = await exit;
await browser.close();
process.exit(code ?? 1);
