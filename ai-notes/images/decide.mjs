// Runs analyzeInk() and analyzeCutout() of the working tree on the corpus. Prints how many images would be
// changed, how many of them are inverted by a site fix, what differs from the previous run, and which ones aren't
// as `expected` in images.json, or hide less than `minHiddenPart`; writes CORPUS_DIR/decisions.json.
//
//   node decide.mjs CORPUS_DIR    (about 20 seconds for 3000 images)
import fs from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import path from 'node:path';

import {launch, readJSON, serve} from './common.mjs';

const [corpus] = process.argv.slice(2);
const images = readJSON(corpus, 'images.json');
const decisionsFile = path.join(corpus, 'decisions.json');
// The thickness of the lines decides how much is blurred, which only matters near transparency
const describe = ({decision, lineThickness, width, naturalWidth, fill, hiddenPart, mask}) => {
    return decision === 'near transparency' ? `${decision}, lines of ${Math.round(lineThickness * (width || naturalWidth))} px` :
        decision === 'cutout' ? `${decision} ${mask}, ${Math.round(100 * hiddenPart)}% of rgb(${fill})` : decision;
};
const previous = new Map(fs.existsSync(decisionsFile) ? readJSON(decisionsFile).map((image) => [image.file, describe(image)]) : []);

const readFunction = (file, name) => {
    const source = fs.readFileSync(path.join(import.meta.dirname, '../../src/inject/dynamic-theme', file), 'utf8');
    return `const ${name} = (() => { ${stripTypeScriptTypes(source).replace(/^import .*$/gm, '').replaceAll('export ', '')}; return ${name}; })();`;
};
const script = `${readFunction('ink-analysis.ts', 'analyzeInk')}
${readFunction('cutout-analysis.ts', 'analyzeCutout')}
// Differs if any pixel of the masks does
const getHash = (...arrays) => {
    let hash = 0;
    arrays.forEach((array) => array?.forEach((value) => hash = Math.imul(hash ^ value, 0x01000193) + 1 | 0));
    return (hash >>> 0).toString(16).padStart(8, '0');
};
window.analyze = async (url) => {
    const image = new Image();
    image.src = url;
    await new Promise((resolve) => image.onload = image.onerror = resolve);
    const {naturalWidth, naturalHeight} = image;
    if (!naturalWidth || !naturalHeight) {
        return null;
    }
    // As loadReadableImage() does in Chrome with large images, and most of those from other servers. Drawing gives other
    // pixels, but small images of the page's own server are drawn
    const scale = Math.min(1, Math.sqrt(512 * 256 / (naturalWidth * naturalHeight)));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(naturalHeight * scale));
    const context = canvas.getContext('2d', {willReadFrequently: true});
    const source = url.endsWith('.svg') ? image : await createImageBitmap(await (await fetch(url)).blob(), {
        resizeWidth: canvas.width,
        resizeHeight: canvas.height,
        resizeQuality: 'medium',
    });
    context.imageSmoothingQuality = 'medium';
    context.drawImage(source, 0, 0, canvas.width, canvas.height);
    const {data} = context.getImageData(0, 0, canvas.width, canvas.height);
    const start = performance.now();
    const ink = analyzeInk(data, canvas.width, canvas.height);
    const cutout = ink ? null : analyzeCutout(data, canvas.width, canvas.height);
    const duration = performance.now() - start;
    const fill = cutout && [cutout.fill.r, cutout.fill.g, cutout.fill.b];
    // Including the margin around the image. Labels are visible, but in another layer
    const hiddenPart = cutout && cutout.opacity.filter((opacity, i) => opacity < 128 && !cutout.labels?.[i]).length / cutout.opacity.length;
    const mask = cutout && getHash(cutout.opacity, cutout.labels);
    return {ink, fill, hiddenPart, mask, naturalWidth, naturalHeight, duration};
};`;

const base = await serve(corpus);
const results = [];
const PARTS = 6;
await Promise.all(Array.from({length: PARTS}, async (_, part) => {
    const browser = await launch();
    const page = await browser.newPage();
    await page.goto(base);
    await page.addScriptTag({content: script});
    for (let i = part; i < images.length; i += PARTS) {
        const result = await Promise.race([
            page.evaluate((url) => window.analyze(url), base + images[i].file).catch((err) => console.log(images[i].file, err.message)),
            new Promise((resolve) => setTimeout(resolve, 5000)),
        ]);
        const {ink, ...rest} = result ?? {};
        const decision = !result ? 'failed' : rest.fill ? 'cutout' : !ink ? 'none' : ink.hasLightNeighbors ? 'near transparency' : 'all';
        results.push({...images[i], ...rest, lineThickness: ink?.lineThickness ?? null, decision});
    }
    browser.process().kill();
}));
results.sort((a, b) => a.file.localeCompare(b.file));
fs.writeFileSync(decisionsFile, JSON.stringify(results));

for (const decision of ['none', 'all', 'near transparency', 'cutout', 'failed']) {
    const found = results.filter((result) => result.decision === decision);
    console.log(`${decision}: ${found.length}, inverted by a site fix: ${found.filter(({isInverted}) => isInverted).length}`);
}
const durations = results.map(({duration}) => duration ?? 0).sort((a, b) => a - b);
console.log(`analysis: median ${durations[durations.length >> 1].toFixed(2)} ms, 95% ${durations[Math.floor(durations.length * 0.95)].toFixed(2)} ms`);
if (previous.size > 0) {
    const changed = results.filter((image) => previous.get(image.file) !== describe(image));
    console.log(`changed since the previous run: ${changed.length}`);
    changed.forEach((image) => console.log(`    ${image.file}: ${previous.get(image.file)} -> ${describe(image)}`));
}
const wrong = results.filter(({expected, decision, minHiddenPart, hiddenPart}) => {
    // Without a result, there is no hiddenPart
    return (expected && expected !== decision) || (minHiddenPart && !(hiddenPart >= minHiddenPart));
});
wrong.forEach(({file, expected = 'cutout', decision, minHiddenPart, hiddenPart}) => {
    console.log(`WRONG: ${file} should be "${expected}", but is "${decision}"${minHiddenPart ? ` and hides ${hiddenPart?.toFixed(3)} of at least ${minHiddenPart}` : ''}`);
});
process.exit(Number(wrong.length > 0));
