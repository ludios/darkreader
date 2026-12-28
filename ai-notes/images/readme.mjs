// Takes the screenshots of product photos for the README, with two builds of the extension (Chrome, MV3).
//
//   node readme.mjs BEFORE_EXTENSION_DIR AFTER_EXTENSION_DIR OUT_DIR
//
// Then, for each PNG: gm convert NAME.png -filter Lanczos -resize 1100x -quality 88 docs/NAME.webp
import path from 'node:path';

import {launchWithExtension} from './common.mjs';

const [before, after, out] = process.argv.slice(2);

// The photos are in the public domain, except the motherboard. Check the license of others: some of Evan-Amos' are CC BY-SA
const crops = [{
    name: 'computer-parts',
    page: 'Everyday',
    width: 860, // The gallery has 4 columns
    margins: [12, 12, -14, 12],
    find: () => {
        const boxes = Array.from(document.querySelectorAll('li.gallerybox'));
        const first = boxes.findIndex((box) => box.textContent.includes('DVI to VGA adapter'));
        return boxes.slice(first, first + 12);
    },
}, {
    name: 'gamecube',
    page: 'VOGM/GameCube',
    width: 1300,
    margins: [14, 15, 83, 15], // With the frame and the title
    find: () => [document.querySelector('img[src*="GameCube-Set"]')],
}, {
    name: 'super-nintendo',
    page: 'VOGM/SNES101',
    width: 1300,
    margins: [12, 12, 12, 12],
    find: () => Array.from(document.querySelectorAll('li.gallerybox .thumb')).slice(3, 6),
}];

async function shoot(extension, suffix) {
    const browser = await launchWithExtension(extension);
    for (const {name, page: title, width, margins, find} of crops) {
        const page = await browser.newPage();
        await page.setViewport({width, height: 1200, deviceScaleFactor: 2});
        await page.goto(`https://commons.wikimedia.org/wiki/User:Evan-Amos/${title}`, {waitUntil: 'load', timeout: 60000});
        await page.evaluate(`(${find})()[0].scrollIntoView()`);
        await new Promise((resolve) => setTimeout(resolve, 8000));
        // Again, as a banner at the top of the page is loaded late
        const box = await page.evaluate(`(() => {
            const elements = (${find})();
            scrollBy(0, elements[0].getBoundingClientRect().top - 100);
            const rects = elements.map((element) => element.getBoundingClientRect());
            return {
                top: Math.min(...rects.map((rect) => rect.top)) + scrollY,
                right: Math.max(...rects.map((rect) => rect.right)),
                bottom: Math.max(...rects.map((rect) => rect.bottom)) + scrollY,
                left: Math.min(...rects.map((rect) => rect.left)),
            };
        })()`);
        const x = Math.round(box.left - margins[3]);
        const y = Math.round(box.top - margins[0]);
        const clip = {x, y, width: Math.round(box.right + margins[1]) - x, height: Math.round(box.bottom + margins[2]) - y};
        await new Promise((resolve) => setTimeout(resolve, 500));
        await page.screenshot({path: path.join(out, `${name}-${suffix}.png`), clip, captureBeyondViewport: false});
        console.log(name, suffix, clip);
        await page.close();
    }
    browser.process().kill();
}

await Promise.all([shoot(before, 'before'), shoot(after, 'after')]);
process.exit(0);
