// Compares INVERT with the analysis of images, for the images that invert-visit.mjs saved. Prints each rule
// with the classes of its images, and writes a sheet (original, INVERT, analysis) for each class.
//
//   node invert-compare.mjs OUT_DIR darkreader.js    (about 20 seconds for 1000 images)
//
// darkreader.js is made by "node tasks/cli.js build --api".
import fs from 'node:fs';
import path from 'node:path';

import {launch, readJSON, serve} from './common.mjs';

const [out, api] = process.argv.slice(2);
const images = [...new Map(readJSON(out, 'images.json').map((image) => [image.site + image.file, image])).values()];
const url = await serve(out);
const [CELL_WIDTH, ROW_HEIGHT, COLUMNS] = [240, 144, 2];
const VERSIONS = ['original', 'invert', 'analysis'];

// A light page that Dark Reader makes dark. Images with a filter aren't analyzed
function addRows(images, CELL_WIDTH, ROW_HEIGHT, COLUMNS) {
    const filters = ['opacity(1)', 'invert(1) hue-rotate(180deg) contrast(0.9)', ''];
    document.body.style.cssText = 'font: 12px/16px sans-serif; margin: 0;';
    images.forEach(({file, width, height, site, rules}, index) => {
        const scale = Math.min(1, (CELL_WIDTH - 10) / width, (ROW_HEIGHT - 24) / height);
        const x = (index % COLUMNS) * filters.length * CELL_WIDTH;
        const y = Math.floor(index / COLUMNS) * ROW_HEIGHT;
        const label = document.createElement('div');
        label.textContent = `${site} ${rules[0]}`;
        label.style.cssText = `position: absolute; left: ${x}px; top: ${y}px; width: ${filters.length * CELL_WIDTH}px; height: 16px; overflow: hidden; white-space: nowrap;`;
        document.body.append(label, ...filters.map((filter, column) => {
            const image = new Image();
            image.src = `/${file}`;
            image.style.cssText = `position: absolute; left: ${x + column * CELL_WIDTH}px; top: ${y + 20}px; width: ${Math.ceil(width * scale)}px; height: ${Math.ceil(height * scale)}px; ${filter && `filter: ${filter};`}`;
            return image;
        }));
    });
}

// Which part of the solid pixels has a contrast below 1.8, and how far are the colors from the original ones?
async function measure(screenshot, versions) {
    const bitmap = await createImageBitmap(await (await fetch(`data:image/png;base64,${screenshot}`)).blob());
    const read = (source, x, y, width, height) => {
        const context = new OffscreenCanvas(width, height).getContext('2d');
        context.drawImage(source, x, y, width, height, 0, 0, width, height);
        return context.getImageData(0, 0, width, height).data;
    };
    const toLinear = (value) => value <= 10 ? value / 3295 : ((value / 255 + 0.055) / 1.055) ** 2.4;
    const getLuminance = (data, i) => 0.2126 * toLinear(data[i]) + 0.7152 * toLinear(data[i + 1]) + 0.0722 * toLinear(data[i + 2]);
    const background = getLuminance(read(bitmap, bitmap.width - 1, bitmap.height - 1, 1, 1), 0);
    const elements = [...document.images];
    return elements.filter((_, index) => index % versions.length === 0).map((_, row) => {
        const cells = elements.slice(row * versions.length, (row + 1) * versions.length);
        const {x: left, y: top, width, height} = cells[0].getBoundingClientRect();
        const context = new OffscreenCanvas(width, height).getContext('2d');
        context.drawImage(cells[0], 0, 0, width, height);
        const source = context.getImageData(0, 0, width, height).data;
        const result = {hasInk: cells.at(-1).hasAttribute('data-darkreader-ink'), solid: 0, colored: 0};
        versions.forEach((version, column) => {
            const data = read(bitmap, cells[column].getBoundingClientRect().x, top, width, height);
            const sums = {lost: 0, colorError: 0};
            for (let i = 0; i < source.length; i += 4) {
                if (source[i + 3] < 153) {
                    continue;
                }
                const [r, g, b] = source.subarray(i, i + 3);
                const isColored = Math.max(r, g, b) - Math.min(r, g, b) > 70;
                const luminance = getLuminance(data, i);
                sums.lost += (Math.max(luminance, background) + 0.05) / (Math.min(luminance, background) + 0.05) < 1.8 ? 1 : 0;
                sums.colorError += isColored ? Math.abs(data[i] - data[i + 1] - r + g) + Math.abs(data[i + 1] - data[i + 2] - g + b) : 0;
                result.solid += column === 0 ? 1 : 0;
                result.colored += column === 0 && isColored ? 1 : 0;
            }
            result[version] = {lost: sums.lost / result.solid, colorError: result.colored > result.solid * 0.04 ? sums.colorError / result.colored : 0};
        });
        result.coverage = result.solid / (source.length / 4);
        return result;
    });
}

async function render(page, batch) {
    await page.setViewport({width: CELL_WIDTH * VERSIONS.length * COLUMNS, height: Math.ceil(batch.length / COLUMNS) * ROW_HEIGHT + 8});
    await page.goto(url);
    await page.evaluate(addRows, batch, CELL_WIDTH, ROW_HEIGHT, COLUMNS);
    await page.addScriptTag({path: api});
    await page.evaluate(() => {
        window.DarkReader.setFetchMethod(window.fetch);
        window.DarkReader.enable();
    });
    await new Promise((resolve) => setTimeout(resolve, 2500));
    return await page.screenshot({encoding: 'base64'});
}

function classify({hasInk, coverage, original, invert, analysis}) {
    if (hasInk) {
        return invert.lost < analysis.lost - 0.05 ? 'INVERT is more readable' : invert.colorError - analysis.colorError > 40 ? 'analysis keeps the colors' : 'same';
    }
    if (coverage > 0.97) {
        return 'opaque';
    }
    return original.lost < 0.1 ? (invert.lost > 0.3 ? 'INVERT hides it' : 'readable without INVERT') : 'other';
}

const queue = [];
for (let i = 0; i < images.length; i += 40) {
    queue.push(images.slice(i, i + 40));
}
await Promise.all(Array.from({length: 8}, async () => {
    const browser = await launch();
    const page = await browser.newPage();
    while (queue.length) {
        const batch = queue.shift();
        const results = await page.evaluate(measure, await render(page, batch), VERSIONS);
        results.forEach((result, index) => Object.assign(batch[index], result, {class: result.solid ? classify(result) : 'empty'}));
    }
    await browser.close();
}));

const browser = await launch();
const page = await browser.newPage();
for (const [name, group] of Object.entries(Object.groupBy(images, (image) => image.class))) {
    console.log(`${name}: ${group.length} images of ${new Set(group.map(({site}) => site)).size} sites`);
    fs.writeFileSync(path.join(out, `${name}.png`), Buffer.from(await render(page, group.slice(0, 100)), 'base64'));
}
const rules = Object.groupBy(images.flatMap((image) => image.rules.map((rule) => ({rule: `${image.site} | ${rule}`, class: image.class}))), ({rule}) => rule);
console.log(Object.entries(rules).map(([rule, group]) => `${Object.entries(Object.groupBy(group, (image) => image.class)).map(([name, {length}]) => `${name}: ${length}`).sort().join(', ')} | ${rule}`).sort().join('\n'));
process.exit(0);
