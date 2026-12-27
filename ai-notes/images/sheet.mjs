// Takes a screenshot of images from the corpus, on the left without and on the right with Dark Reader.
//
//   node sheet.mjs CORPUS_DIR DARKREADER.js OUT.png EXPRESSION [COLUMNS] [SIZE] [FROM] [COUNT]
//
// EXPRESSION selects images from decisions.json, e.g. 'decision === "all" && !isInverted' or 'file.startsWith("1a2b")'.
// DARKREADER.js is the output of `node tasks/cli.js build --api`.
import path from 'node:path';

import {launch, readJSON, serve} from './common.mjs';

const [corpus, darkreader, out, expression, columns = 6, size = 160, from = 0, count = 60] = process.argv.slice(2);
const select = new Function('image', `with (image) return ${expression};`);
const found = readJSON(corpus, 'decisions.json').filter(select);
const shown = found.slice(Number(from), Number(from) + Number(count));
const html = `<!doctype html>
<style>
    body { align-items: start; display: grid; font: 9px sans-serif; gap: 2px; grid-template-columns: repeat(${columns}, ${size}px); margin: 2px; }
    div { overflow: hidden; }
</style>
${shown.map(({file, width, naturalWidth, naturalHeight}) => {
        const shownWidth = Math.min(width || naturalWidth, naturalWidth, size, size * naturalWidth / naturalHeight);
        return `<div>${file.slice(0, 8)}<br><img src="/${file}" width="${shownWidth}"></div>`;
    }).join('')}`;

const base = await serve(corpus, html);
const width = columns * (Number(size) + 2) + 4;
const browser = await launch(width);

async function shoot(isDark) {
    const page = await browser.newPage();
    await page.goto(base);
    const height = await page.evaluate(() => document.body.scrollHeight);
    // Only images within ten screens of the visible part are analyzed
    await page.setViewport({width, height});
    if (isDark) {
        await page.addScriptTag({path: path.resolve(darkreader)});
        await page.evaluate(() => window.DarkReader.enable({mode: 1}));
        // Only white, or the color that the page has behind the image, is cut out
        const changedCount = shown.filter(({decision, fill}) => /all|near/.test(decision) || (decision === 'cutout' && Math.min(...fill) >= 250)).length;
        await page.waitForFunction((n) => document.querySelectorAll('[data-darkreader-ink], [data-darkreader-cutout]').length >= n, {timeout: 15000}, changedCount)
            .catch(() => console.log(`Less than ${changedCount} images were changed`));
        await new Promise((resolve) => setTimeout(resolve, 500));
    }
    return await page.screenshot({encoding: 'base64'});
}

const screenshots = [await shoot(false), await shoot(true)];
const page = await browser.newPage();
await page.setContent(`<body style="margin: 0; white-space: nowrap">${screenshots.map((data) => `<img src="data:image/png;base64,${data}" style="vertical-align: top">`).join('')}`);
await page.setViewport({width: 2 * width, height: 100});
await page.screenshot({path: out, fullPage: true});
console.log(`${found.length} images match`);
browser.process().kill();
process.exit(0);
