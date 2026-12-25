// Opens pages with the built extension, and lists the images that analyzeInk() would change but that stay as
// they are, with the likely reason. Also lists images that are inverted together with their own background.
//
//   node missed.mjs EXTENSION_DIR [PAGES_FILE]    (about a minute for the 100 pages of pages.txt)
import fs from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import path from 'node:path';

import {launch, launchWithExtension} from './common.mjs';

const [extension, pagesFile = path.join(import.meta.dirname, 'pages.txt')] = process.argv.slice(2);
const pages = fs.readFileSync(pagesFile, 'utf8').split('\n').filter((line) => line.startsWith('http'));
const source = fs.readFileSync(path.join(import.meta.dirname, '../../src/inject/dynamic-theme/ink-analysis.ts'), 'utf8');
const script = `${stripTypeScriptTypes(source).replaceAll('export ', '')}
window.hasInk = async (url) => {
    const image = new Image();
    // decode() doesn't end in a hidden tab
    const loading = new Promise((resolve) => image.onload = resolve);
    image.src = url;
    await loading;
    const scale = Math.min(1, Math.sqrt(512 * 256 / (image.naturalWidth * image.naturalHeight)));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d', {willReadFrequently: true});
    context.imageSmoothingQuality = 'medium';
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return Boolean(analyzeInk(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height));
};`;

const counts = {};
const lines = [];
const withTimeout = (promise, time) => Promise.race([promise, new Promise((resolve) => setTimeout(resolve, time, null))]).catch(() => null);

async function describeImages() {
    const wait = (time) => new Promise((resolve) => setTimeout(resolve, time));
    for (let y = 0; y < Math.min(document.documentElement.scrollHeight, 12000); y += 900) {
        scrollTo(0, y);
        await wait(150);
    }
    await wait(2500);
    const getLightness = (element) => {
        const [r, g, b, a = 1] = getComputedStyle(element).backgroundColor.match(/[\d.]+/g).map(Number);
        return a > 0.5 ? (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255 : null;
    };
    const isVisible = (image) => image.complete && image.naturalWidth > 2 && image.getBoundingClientRect().width && image.checkVisibility({opacityProperty: true, visibilityProperty: true});
    const images = [...document.images].filter(isVisible).map((image) => {
        const {left, top, width, height} = image.getBoundingClientRect();
        const ancestors = [];
        for (let element = image.parentElement; element; element = element.parentElement) {
            ancestors.push(element);
        }
        const larger = [...document.querySelectorAll('img, video, canvas')].find((element) => {
            const rect = element.getBoundingClientRect();
            return rect.width * rect.height > 2 * width * height && left + width / 2 > rect.left && left + width / 2 < rect.right && top + height / 2 > rect.top && top + height / 2 < rect.bottom;
        });
        const {filter} = getComputedStyle(image);
        const lightness = [image, ...ancestors].map(getLightness).find((value) => value !== null) ?? 0;
        const reason = image.dataset.darkreaderInk ? 'changed' :
            filter !== 'none' ? 'has a filter' :
                ancestors.some((element) => getComputedStyle(element).filter.includes('invert')) ? 'inside of an inverted element' :
                    lightness >= 0.3 ? 'on a light background' :
                        larger ? `inside of a larger ${larger.localName}` :
                            top + scrollY > 13000 ? 'too far down' : 'UNEXPLAINED (or loaded slowly)';
        return {url: image.currentSrc, reason, isBackgroundInverted: filter.startsWith('invert(1)') && getLightness(image) !== null};
    });
    return {isDark: Boolean(document.documentElement.dataset.darkreaderMode), images: [...new Map(images.map((image) => [image.url, image])).values()]};
}

async function visit(browser, labPage, url) {
    const page = await browser.newPage();
    const bodies = new Map();
    page.on('response', (response) => {
        const request = response.request();
        const type = response.headers()['content-type']?.split(';')[0];
        if (request.resourceType() === 'image' && response.ok() && !type?.includes('jp')) {
            bodies.set((request.redirectChain()[0] ?? request).url(), response.buffer().then((body) => `data:${type};base64,${body.toString('base64')}`, () => null));
        }
    });
    await page.goto(url, {waitUntil: 'load', timeout: 25000}).catch(() => {});
    const found = await withTimeout(page.evaluate(describeImages), 14000);
    if (!found?.isDark) {
        lines.push(`${found ? 'no theme' : 'no answer'}: ${url}`);
    }
    for (const {url: imageURL, reason, isBackgroundInverted} of found?.images ?? []) {
        if (isBackgroundInverted) {
            lines.push(`inverted together with a background: ${url} ${imageURL.slice(0, 120)}`);
        }
        const dataURL = imageURL.startsWith('data:') ? imageURL : await withTimeout(bodies.get(imageURL.split('#')[0]), 1000);
        if (dataURL && await withTimeout(labPage.evaluate((url) => window.hasInk(url), dataURL), 4000)) {
            counts[reason] = (counts[reason] ?? 0) + 1;
            if (!['changed', 'has a filter', 'too far down'].includes(reason)) {
                lines.push(`${reason}: ${url} ${imageURL.slice(0, 120)}`);
            }
        }
    }
    await withTimeout(page.close(), 3000);
}

const lab = await launch();
await Promise.all(Array.from({length: 12}, async () => {
    let browser = await launchWithExtension(extension);
    const labPage = await lab.newPage();
    await labPage.addScriptTag({content: script});
    while (pages.length) {
        const url = pages.shift();
        if (!await withTimeout(visit(browser, labPage, url).then(() => true), 50000)) {
            lines.push(`failed: ${url}`);
            browser.process().kill();
            browser = await launchWithExtension(extension);
        }
    }
    browser.process().kill();
}));
console.log(counts);
console.log(lines.sort().join('\n'));
process.exit(0);
