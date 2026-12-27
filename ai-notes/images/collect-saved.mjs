// Adds the product images of Amazon pages that were saved with SingleFile to a corpus, without icons, logos,
// thumbnails of videos, and photos of reviews.
//
//   node collect-saved.mjs CORPUS_DIR PAGE.html [PAGE.html...]
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';

import {launch, readJSON} from './common.mjs';

const [corpus, ...files] = process.argv.slice(2);
fs.mkdirSync(path.join(corpus, 'img'), {recursive: true});
const list = path.join(corpus, 'images.json');
const images = new Map(fs.existsSync(list) ? readJSON(list).map((image) => [image.file, image]) : []);

const otherImages = /vse-video|sheetHeader|_cert_|Avatar|review-image|media-thumbnail|logo|ilm-card/i;

const browser = await launch(1400, 1000);
for (const file of files) {
    const page = await browser.newPage();
    await page.setJavaScriptEnabled(false);
    await page.setOfflineMode(true);
    await page.goto(pathToFileURL(path.resolve(file)).href, {timeout: 120000});
    const {url: pageURL, elements} = await page.evaluate(() => ({
        url: document.documentElement.dataset.sfUrl ?? /url: (\S+)/.exec(document.documentElement.firstChild.data)?.[1],
        elements: Array.from(document.images, (image) => ({
            src: image.currentSrc,
            url: image.dataset.sfOriginalSrc ?? '',
            alt: image.alt,
            width: image.getBoundingClientRect().width,
            naturalWidth: image.naturalWidth,
            naturalHeight: image.naturalHeight,
            classes: [image, image.parentElement, image.parentElement.parentElement].map((element) => element?.className).join(' '),
        })),
    }));
    await page.close();

    const products = elements.filter(({src, url, alt, width, naturalWidth, naturalHeight, classes}) => {
        return /^data:image\/(avif|jpeg|png|webp)/.test(src) && url.includes('/images/I/') && alt !== 'Product Video' && !otherImages.test(classes) &&
            Math.min(width || naturalWidth, naturalWidth, naturalHeight) >= 32;
    });
    for (const {src, url, alt, width, naturalWidth, naturalHeight} of products) {
        const body = Buffer.from(src.split(',')[1], 'base64');
        const name = `${crypto.createHash('sha1').update(body).digest('hex').slice(0, 12)}.${/\/(\w+)/.exec(src)[1]}`;
        fs.writeFileSync(path.join(corpus, 'img', name), body);
        const known = images.get(name);
        images.set(name, {
            file: name,
            page: pageURL,
            url,
            // The same for all sizes of a photo
            id: path.basename(url).split('.')[0],
            alt,
            naturalWidth,
            naturalHeight,
            isInverted: false,
            allowsCORS: true,
            ...known,
            width: Math.max(width, known?.width ?? 0),
        });
    }
    console.log(pageURL, products.length);
}
fs.writeFileSync(list, JSON.stringify([...images.values()]));
console.log(`${images.size} images`);
await browser.close();
