// Shows a product on white on pages with different content security policies. If a policy blocks the data of the
// filter, the image must look the same as without Dark Reader (Firefox), or the filter must work anyway (Chrome,
// as the content script sets its URL, even if an image of the page is blocked). The tests in Karma can't find
// such problems.
//
//   node policies.mjs EXTENSION_DIR IMAGE.jpg [chrome|firefox]    (executable: CHROME_BIN or FIREFOX_BIN)
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

import {launchWithExtension} from './common.mjs';

const [extension, image, browserName = 'chrome'] = process.argv.slice(2);
const unsafeInline = "script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'";
const policies = {
    "img-src 'self'": false,
    [`default-src 'self'; ${unsafeInline}`]: false,
    "img-src 'self' data:": true,
    [`default-src 'self' data:; ${unsafeInline}`]: true,
};

const server = http.createServer((request, response) => {
    const {pathname, searchParams} = new URL(request.url, 'http://localhost');
    if (pathname !== '/') {
        response.setHeader('content-type', 'image/jpeg');
        response.end(fs.readFileSync(image));
        return;
    }
    response.setHeader('content-type', 'text/html');
    response.setHeader('content-security-policy', searchParams.get('policy'));
    const script = '<script>setTimeout(() => new Image().src = "data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==", 1500)</script>';
    response.end(`<!doctype html><body>${script}${[1, 2, 3].map((i) => `<img src="/${i}.jpg" height="200">`).join('')}`);
});
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

let browser;
if (browserName === 'firefox') {
    browser = await puppeteer.launch({browser: 'firefox', executablePath: process.env.FIREFOX_BIN, headless: true});
    await browser.installExtension(path.resolve(extension));
    await new Promise((resolve) => setTimeout(resolve, 1500));
} else {
    browser = await launchWithExtension(extension);
}

// Returns the lightness of an image at its corner, and the largest difference from it
async function getColors(screenshot) {
    const page = await browser.newPage();
    const colors = await page.evaluate(async (url) => {
        const image = new Image();
        image.src = url;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const context = canvas.getContext('2d');
        context.drawImage(image, 0, 0);
        const values = context.getImageData(0, 0, image.width, image.height).data.filter((_, i) => i % 4 === 1);
        const corner = values[3 * image.width + 3];
        return {corner, difference: values.reduce((max, value) => Math.max(max, Math.abs(value - corner)), 0)};
    }, `data:image/png;base64,${screenshot}`);
    await page.close();
    return colors;
}

for (const [policy, isAllowed] of Object.entries(policies)) {
    const page = await browser.newPage();
    await page.goto(`http://localhost:${server.address().port}/?${new URLSearchParams({policy})}`);
    await new Promise((resolve) => setTimeout(resolve, 2500));
    const count = await page.evaluate(() => document.querySelectorAll('[data-darkreader-cutout]').length);
    const box = await page.evaluate(() => {
        const {x, y, width, height} = document.images[2].getBoundingClientRect();
        return {x, y, width, height};
    });
    const {corner, difference} = await getColors(await page.screenshot({clip: box, encoding: 'base64'}));
    const isRight = (isAllowed || browserName === 'chrome' ? count === 3 && corner < 60 : count === 0 && corner > 240) && difference > 60;
    process.exitCode ||= Number(!isRight);
    console.log(isRight ? 'ok   ' : 'WRONG', `${count} filters, white became ${corner}, object differs by ${difference}: ${policy}`);
    await page.close();
}
await browser.close();
process.exit();
