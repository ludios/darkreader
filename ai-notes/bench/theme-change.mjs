// Measures a change of the brightness, from the call of enable() until the styles are calculated.
//
//   node theme-change.mjs CORPUS_DIR darkreader.js...
//
// Prints the medians of 7 changes: ms of the call / ms with the calculation of styles and layout.
import fs from 'node:fs';

import {adoptSheets, readSites, serveSites} from './corpus.mjs';

const [corpus, ...files] = process.argv.slice(2);
const pages = readSites(corpus, null);
const {launch, close} = await serveSites(pages);
const browser = await launch();
const sums = files.map(() => [0, 0]);
const format = (results) => results.map((r) => r.map((ms) => ms.toFixed(0).padStart(5)).join(' /')).join('  | ');

for (const site of pages.keys()) {
    const results = [];
    for (const file of files) {
        const page = await browser.newPage();
        await page.goto(`http://${site}.test/`, {waitUntil: 'load'});
        await page.evaluate(adoptSheets, pages.get(site).adopted);
        await page.evaluate(`${fs.readFileSync(file, 'utf8')}; DarkReader.setFetchMethod(window.fetch); 0`);
        results.push(await page.evaluate(async () => {
            // Without fixes, everything is always rendered again
            const fixes = {css: ''};
            DarkReader.enable({brightness: 100}, fixes);
            await new Promise((r) => setTimeout(r, 800));
            const times = [];
            for (let i = 0; i < 7; i++) {
                document.body.offsetHeight;
                const start = performance.now();
                DarkReader.enable({brightness: 99 - i}, fixes);
                const end = performance.now();
                await null;
                document.body.offsetHeight;
                times.push([end - start, performance.now() - start]);
                await new Promise((r) => setTimeout(r, 120));
            }
            return [0, 1].map((k) => times.map((t) => t[k]).sort((a, b) => a - b)[3]);
        }));
        await page.close();
    }
    results.forEach((r, i) => r.forEach((ms, k) => sums[i][k] += ms));
    console.log(site.padEnd(14), format(results));
}
console.log('TOTAL'.padEnd(14), format(sums));
await browser.close();
close();
