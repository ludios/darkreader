// Shows an image with a cutout on pages with different content security policies. If a policy blocks the mask,
// there must be no mask, or the image isn't displayed. The tests in Karma can't find such problems: styles of
// content scripts have other rules than those of the page.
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
    // The first image starts the check, and the layout of the next one is read at once
    response.end(`<!doctype html><body>${[1, 2, 3].map((i) => `<img src="/${i}.jpg" height="200">`).join('')}`);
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
for (const [policy, isAllowed] of Object.entries(policies)) {
    const page = await browser.newPage();
    await page.goto(`http://localhost:${server.address().port}/?${new URLSearchParams({policy})}`);
    await new Promise((resolve) => setTimeout(resolve, 2500));
    const count = await page.evaluate(() => document.querySelectorAll('[data-darkreader-cutout]').length);
    console.log(count === (isAllowed ? 3 : 0) ? 'ok   ' : 'WRONG', `${count} masks with ${policy}`);
    await page.close();
}
await browser.close();
process.exit(0);
