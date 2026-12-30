// Counts the elements whose whole `background-image` or `box-shadow` is gone with Dark Reader, e.g. as a variable
// of an override isn't defined. Needs CHROME_BIN.
//
//   node lost.mjs CORPUS_DIR darkreader.js [SITE...]
//   node lost.mjs live darkreader.js URL...
//
// Images that are gone can be intended, and a live page can also change by itself.
import fs from 'node:fs';
import puppeteer from 'puppeteer-core';

import {adoptSheets, readSites, serveSites} from './corpus.mjs';

const [corpus, file, ...names] = process.argv.slice(2);
const code = fs.readFileSync(file, 'utf8');
const isLive = corpus === 'live';
const pages = isLive ? new Map(names.map((url) => [url, null])) : readSites(corpus, names.length ? names : null);
const {launch, close} = isLive ? {
    launch: () => puppeteer.launch({executablePath: process.env.CHROME_BIN, headless: true, defaultViewport: {width: 1400, height: 1000}, args: ['--disable-gpu', '--disable-web-security']}),
    close: () => {},
} : await serveSites(pages);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function dump() {
    const style = document.createElement('style');
    style.className = 'darkreader';
    style.textContent = '*, ::before, ::after { transition: none !important; animation: none !important; }';
    document.head.append(style);
    // The page can add elements in between
    if (!window.benchElements) {
        window.benchElements = [];
        const collect = (root) => root.querySelectorAll('*').forEach((el) => {
            window.benchElements.push(el);
            el.shadowRoot && collect(el.shadowRoot);
        });
        collect(document);
    }
    const result = window.benchElements.flatMap((el) => ['', '::before', '::after'].map((pseudo) => {
        const {content, backgroundImage, boxShadow} = getComputedStyle(el, pseudo || null);
        if (!el.isConnected || (pseudo && content === 'none')) {
            return null;
        }
        const {width, height} = el.getBoundingClientRect();
        const className = el.getAttribute('class') ?? '';
        return {
            name: `<${el.localName} class="${className.slice(0, 200)}">${pseudo}`, className, backgroundImage, boxShadow,
            isVisible: width > 0 && height > 0 && el.checkVisibility({opacityProperty: true, visibilityProperty: true}),
        };
    }));
    style.remove();
    return result;
}

const browser = await launch();
for (const name of pages.keys()) {
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    await page.setBypassCSP(true);
    try {
        await page.goto(isLive ? name : `http://${name}.test/`, {waitUntil: 'load'});
        await (isLive ? wait(3000) : page.evaluate(adoptSheets, pages.get(name).adopted));
        const before = await page.evaluate(dump);
        await page.evaluate(`${code}; DarkReader.setFetchMethod(window.fetch); DarkReader.enable(); 0`);
        await wait(3000);
        if (!await page.evaluate(() => document.querySelector('.darkreader--user-agent'))) {
            throw new Error('not themed');
        }
        const after = await page.evaluate(dump);
        const lost = new Map();
        before.forEach((a, i) => ['backgroundImage', 'boxShadow'].forEach((prop) => {
            // Another class can mean another state
            if (a?.isVisible && a.className === after[i]?.className && a[prop] !== 'none' && after[i][prop] === 'none') {
                const key = `${prop}: ${a[prop].slice(0, 200)}`;
                lost.set(key, {count: (lost.get(key)?.count ?? 0) + 1, name: a.name});
            }
        }));
        console.log(`${name}: ${[...lost.values()].reduce((sum, {count}) => sum + count, 0)} lost`);
        lost.forEach(({count, name}, key) => console.log(`   ${count}x ${key}\n      ${name}`));
    } catch (err) {
        console.log(`${name}: ${err.message}`);
    }
    await context.close();
}
await browser.close();
close();
