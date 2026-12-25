// Visits the sites whose fixes have INVERT selectors for images, and saves the images that are inverted there.
//
//   node invert-visit.mjs OUT_DIR EXTENSION_DIR [FILTER]    (about 15 minutes for 1500 sites; 1 minute for 80)
//
// FILTER is a part of the site's URL pattern. Continue with invert-compare.mjs.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import {launchWithExtension} from './common.mjs';

const [out, extension, filter = ''] = process.argv.slice(2);
fs.mkdirSync(path.join(out, 'img'), {recursive: true});

const config = fs.readFileSync(path.join(import.meta.dirname, '../../src/config/dynamic-theme-fixes.config'), 'utf8');
const toURL = (pattern) => `https://${pattern.replace(/^\^|\$$/g, '').replace(/^\*\./, '').replace(/\.\*(?=\/|$)/, '.com').replace(/\*/g, '')}`;
const sites = config.split(/^=+$/m).map((block) => {
    const patterns = block.trim().split('\n\n')[0].split('\n');
    const invert = /\n\nINVERT\n([\s\S]*?)(?=\n\n[A-Z]|$)/.exec(block)?.[1].split('\n').filter(Boolean) ?? [];
    return {site: patterns[0], url: toURL(patterns.find((pattern) => !pattern.includes('*')) ?? patterns[0]), invert};
}).filter(({site, invert}) => site !== '*' && site.includes(filter) && invert.some((selector) => /(^|[\s>+~,(])img|logo|image|icon|thumb|svg|pic/i.test(selector)));

const images = [];
const failed = [];
const withTimeout = (promise, time) => Promise.race([promise, new Promise((_, reject) => setTimeout(reject, time, new Error('timeout')))]);

function findInvertedImages(invert) {
    return [...document.images].filter((image) => image.currentSrc && image.checkVisibility({opacityProperty: true, visibilityProperty: true})).map((image) => {
        const {width, height} = image.getBoundingClientRect();
        const {filter, backgroundColor} = getComputedStyle(image);
        return {url: image.currentSrc, width, height, filter, backgroundColor, rules: invert.filter((selector) => {
            try {
                return image.matches(selector);
            } catch {
                return false;
            }
        })};
    }).filter(({width, height, filter, rules}) => width > 3 && height > 3 && filter.startsWith('invert(1) hue-rotate(180deg)') && rules.length);
}

async function visit(browser, {site, url, invert}) {
    const page = await browser.newPage();
    const responses = new Map();
    page.on('dialog', (dialog) => dialog.dismiss().catch(() => {}));
    page.on('response', (response) => {
        const request = response.request();
        if (request.resourceType() === 'image' && response.ok()) {
            responses.set((request.redirectChain()[0] ?? request).url(), {type: response.headers()['content-type'], body: response.buffer().catch(() => null)});
        }
    });
    try {
        await page.goto(url, {waitUntil: 'load', timeout: 14000}).catch((err) => {
            if (!err.message.includes('timeout')) {
                throw err;
            }
        });
        await page.evaluate(async () => {
            for (let y = 0; y < Math.min(document.documentElement.scrollHeight, 6000); y += 900) {
                scrollTo(0, y);
                await new Promise((resolve) => setTimeout(resolve, 120));
            }
            scrollTo(0, 0);
            await new Promise((resolve) => setTimeout(resolve, 1200));
        });
        for (const image of await page.evaluate(findInvertedImages, invert)) {
            const response = image.url.startsWith('data:') ? await fetch(image.url).then(async (r) => ({type: r.headers.get('content-type'), body: Buffer.from(await r.arrayBuffer())})) : responses.get(image.url.split('#')[0]);
            const body = await response?.body;
            const type = /image\/(svg|png|webp|gif|avif|jpe?g)/.exec(response?.type)?.[1];
            if (body?.length && type) {
                const file = `${crypto.createHash('sha1').update(body).digest('hex').slice(0, 12)}.${type}`;
                fs.writeFileSync(path.join(out, 'img', file), body);
                images.push({site, file, ...image, url: image.url.slice(0, 200)});
            }
        }
    } catch (err) {
        failed.push(`${site}: ${err.message.slice(0, 80)}`);
    }
    withTimeout(page.close(), 3000).catch(() => {});
}

await Promise.all(Array.from({length: 16}, async () => {
    let browser = await launchWithExtension(extension);
    for (let count = 1; sites.length; count++) {
        const site = sites.shift();
        const isDone = await withTimeout(visit(browser, site), 40000).then(() => true, () => failed.push(`${site.site}: hangs`) && false);
        if (!isDone || count % 25 === 0) {
            browser.process().kill();
            browser = await launchWithExtension(extension);
        }
    }
    browser.process().kill();
}));
fs.writeFileSync(path.join(out, 'images.json'), JSON.stringify(images));
console.log(`${images.length} inverted images of ${new Set(images.map(({site}) => site)).size} sites`);
images.filter(({backgroundColor}) => !backgroundColor.endsWith(', 0)')).forEach(({site, url}) => console.log(`inverted together with a background: ${site} ${url}`));
console.log(`\nfailed:\n${failed.sort().join('\n')}`);
process.exit(0);
