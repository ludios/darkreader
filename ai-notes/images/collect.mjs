// Saves the images of pages, except JPEG, with their displayed sizes and whether a site fix inverts them.
//
//   node collect.mjs CORPUS_DIR PAGES.txt    (about 5 minutes for 100 pages)
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import {launch} from './common.mjs';

const [corpus, list] = process.argv.slice(2);
fs.mkdirSync(path.join(corpus, 'img'), {recursive: true});

const fixesFile = path.join(import.meta.dirname, '../../src/config/dynamic-theme-fixes.config');
const fixes = fs.readFileSync(fixesFile, 'utf8').split(/^=+$/m).map((block) => {
    const urls = block.trim().split('\n\n')[0].split('\n');
    const invert = /\nINVERT\n([\s\S]*?)(?=\n\n[A-Z]|$)/.exec(block)?.[1].split('\n').filter(Boolean) ?? [];
    return {urls, invert};
});

function matchesURL({hostname, pathname}, pattern) {
    const [host, ...rest] = pattern.split('/');
    const regex = new RegExp(`^(www\\.)?${host.replaceAll('.', '\\.').replaceAll('*', '.*')}$`);
    return regex.test(hostname) && pathname.startsWith(`/${rest.join('/')}`);
}

const browser = await launch(1400, 1000);
const images = new Map();

async function collect(url) {
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    const responses = new Map();
    page.on('response', (response) => {
        if (response.request().resourceType() === 'image' && response.ok()) {
            // The URL of the element is the one before redirects
            const request = response.request().redirectChain()[0] ?? response.request();
            responses.set(request.url(), {headers: response.headers(), body: response.buffer().catch(() => null)});
        }
    });
    await page.goto(url, {waitUntil: 'load', timeout: 45000}).catch((err) => console.log(url, err.message));
    await page.evaluate(async () => {
        document.querySelectorAll('img[loading=lazy]').forEach((image) => image.loading = 'eager');
        for (let y = 0; y < Math.min(document.documentElement.scrollHeight, 30000); y += 900) {
            scrollTo(0, y);
            await new Promise((resolve) => setTimeout(resolve, 120));
        }
        await new Promise((resolve) => setTimeout(resolve, 2000));
    });

    const selectors = fixes.filter(({urls}) => urls[0] === '*' || urls.some((pattern) => matchesURL(new URL(url), pattern))).flatMap(({invert}) => invert);
    const elements = await page.evaluate((selectors) => Array.from(document.images, (image) => ({
        url: image.currentSrc,
        width: image.getBoundingClientRect().width,
        isInverted: selectors.some((selector) => {
            try {
                return image.closest(selector);
            } catch (err) {
                return false;
            }
        }),
    })), selectors);

    for (const {url: imageURL, width, isInverted} of elements) {
        const response = imageURL.startsWith('data:') ?
            await fetch(imageURL).then(async (r) => ({headers: {'content-type': r.headers.get('content-type')}, body: Buffer.from(await r.arrayBuffer())})) :
            responses.get(imageURL.split('#')[0]);
        const body = await response?.body;
        const extension = /image\/(svg|png|webp|gif|avif)/.exec(response?.headers['content-type'])?.[1];
        if (!body?.length || !extension) {
            continue;
        }
        const file = `${crypto.createHash('sha1').update(body).digest('hex').slice(0, 12)}.${extension}`;
        fs.writeFileSync(path.join(corpus, 'img', file), body);
        const known = images.get(file);
        images.set(file, {
            file,
            page: known?.page ?? url,
            width: Math.max(width, known?.width ?? 0),
            isInverted: isInverted || Boolean(known?.isInverted),
            allowsCORS: Boolean(response.headers['access-control-allow-origin']),
        });
    }
    console.log(url, elements.length);
    await context.close();
}

const pages = fs.readFileSync(list, 'utf8').split('\n').filter(Boolean);
await Promise.all(Array.from({length: 6}, async () => {
    while (pages.length > 0) {
        const url = pages.shift();
        await collect(url).catch((err) => console.log(url, err.message));
    }
}));
fs.writeFileSync(path.join(corpus, 'images.json'), JSON.stringify([...images.values()]));
console.log(`${images.size} images`);
process.exit(0);
