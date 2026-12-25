// Saves a page for benchmarks: a static snapshot (DOM and the texts of all style sheets,
// without scripts) and all responses, for replaying the page along with its scripts.
//
//   node record.mjs CORPUS_DIR SITES.txt    (a line for each site: NAME=URL; recorded sites are skipped)
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const [corpus, list] = process.argv.slice(2);
const sites = fs.readFileSync(list, 'utf8').split('\n').filter(Boolean);

const version = /[\d]+/.exec((await import('node:child_process')).execFileSync(process.env.CHROME_BIN, ['--version']).toString())[0];
const browser = await puppeteer.launch({
    executablePath: process.env.CHROME_BIN,
    headless: true,
    defaultViewport: {width: 1400, height: 1000},
    args: ['--disable-gpu', '--disable-blink-features=AutomationControlled'],
});

async function record(name, url) {
    const dir = path.join(corpus, name);
    if (fs.existsSync(dir)) {
        console.log(`${name}: already recorded`);
        return;
    }
    fs.mkdirSync(path.join(dir, 'bodies'), {recursive: true});
    const context = await browser.createBrowserContext();
    const page = await context.newPage();
    await page.setUserAgent({userAgent: `Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${version}.0.0.0 Safari/537.36`});
    const responses = [];
    const pending = [];
    page.on('response', (r) => pending.push((async () => {
        const request = r.request();
        const entry = {method: request.method(), url: r.url(), status: r.status(), headers: r.headers()};
        try {
            const body = await r.buffer();
            entry.body = crypto.createHash('sha1').update(body).digest('hex');
            fs.writeFileSync(path.join(dir, 'bodies', entry.body), body);
        } catch {
            // Redirects and preflights have no body
        }
        responses.push(entry);
    })()));
    const client = await page.createCDPSession();
    const sheets = new Map();
    client.on('CSS.styleSheetAdded', ({header}) => sheets.set(header.styleSheetId, header));
    client.on('CSS.styleSheetRemoved', ({styleSheetId}) => sheets.delete(styleSheetId));
    await client.send('DOM.enable');
    await client.send('CSS.enable');
    await page.goto(url, {waitUntil: 'load', timeout: 45000}).catch((err) => console.log(`${name}: ${err.message}`));
    await new Promise((r) => setTimeout(r, 4000));
    // Loads what appears on scrolling
    await page.evaluate(async () => {
        for (let i = 1; i <= 4; i++) {
            scrollTo(0, i * 900);
            await new Promise((r) => setTimeout(r, 400));
        }
        scrollTo(0, 0);
    });
    await new Promise((r) => setTimeout(r, 1000));

    const files = [];
    await client.send('DOM.getDocument', {depth: -1, pierce: true});
    const texts = [];
    for (const header of sheets.values()) {
        if (header.origin !== 'regular') {
            continue;
        }
        const text = await client.send('CSS.getStyleSheetText', {styleSheetId: header.styleSheetId}).then((r) => r.text, () => '');
        texts.push({header, text});
    }
    // Every owner element gets the number of its text
    for (const {header, text} of texts) {
        if (header.isConstructed || !header.ownerNode) {
            continue;
        }
        const {object} = await client.send('DOM.resolveNode', {backendNodeId: header.ownerNode}).catch(() => ({}));
        if (object) {
            const n = files.push(text) - 1;
            await client.send('Runtime.callFunctionOn', {objectId: object.objectId, functionDeclaration: 'function (n) { this.localName && this.setAttribute("data-bench-sheet", n); }', arguments: [{value: n}]});
        }
    }
    const {html, adopted} = await page.evaluate(() => {
        const roots = [];
        const adopted = {sheets: [], roots: []};
        const sheetIds = new Map();
        const visit = (root) => {
            if (root.adoptedStyleSheets.length > 0) {
                const ids = root.adoptedStyleSheets.map((s) => {
                    if (!sheetIds.has(s)) {
                        sheetIds.set(s, adopted.sheets.push([...s.cssRules].map((r) => r.cssText).join('\n')) - 1);
                    }
                    return sheetIds.get(s);
                });
                const n = adopted.roots.push(ids) - 1;
                (root.host ?? document.documentElement).setAttribute('data-bench-adopted', n);
            }
            root.querySelectorAll('*').forEach((el) => {
                if (el.shadowRoot) {
                    roots.push(el.shadowRoot);
                    visit(el.shadowRoot);
                }
            });
        };
        visit(document);
        const attrs = [...document.documentElement.attributes].map((a) => ` ${a.name}="${a.value.replaceAll('&', '&amp;').replaceAll('"', '&quot;')}"`).join('');
        return {html: `<!DOCTYPE html><html${attrs}>${document.documentElement.getHTML({serializableShadowRoots: true, shadowRoots: roots})}</html>`, adopted};
    });
    await Promise.allSettled(pending);
    const snapshot = html
        .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '')
        .replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe>/gi, '')
        .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, '')
        .replace(/<meta[^>]+content-security-policy[^>]*>/gi, '')
        .replace(/<base\b[^>]*>/gi, '')
        .replace(/<link\b[^>]*rel="?(preload|modulepreload|prefetch|preconnect|dns-prefetch)[^>]*>/gi, '')
        .replace(/<link\b[^>]*data-bench-sheet="(\d+)"[^>]*>/g, (m, n) => {
            const media = /\bmedia="([^"]*)"/.exec(m);
            return `<link rel="stylesheet" href="/sheet-${n}.css"${media ? ` media="${media[1]}"` : ''}>`;
        })
        .replace(/(<style\b[^>]*data-bench-sheet="(\d+)"[^>]*>)[\s\S]*?<\/style>/g, (_, tag, n) => `${tag}${files[n].replaceAll('</style', '<\\/style')}</style>`);
    fs.writeFileSync(path.join(dir, 'snapshot.html'), snapshot);
    fs.writeFileSync(path.join(dir, 'sheets.json'), JSON.stringify(files));
    fs.writeFileSync(path.join(dir, 'adopted.json'), JSON.stringify(adopted));
    fs.writeFileSync(path.join(dir, 'responses.json'), JSON.stringify({url, responses}));
    const count = await page.evaluate(() => document.querySelectorAll('*').length);
    console.log(`${name}: ${count} elements, ${files.length} sheets, ${(files.join('').length / 1024).toFixed(0)} KB of CSS, ${adopted.roots.length} roots with ${adopted.sheets.length} adopted sheets, ${responses.length} responses, title ${JSON.stringify((await page.title()).slice(0, 60))}`);
    await context.close();
}

const queue = sites.map((s) => [s.slice(0, s.indexOf('=')), s.slice(s.indexOf('=') + 1)]);
await Promise.all(Array.from({length: 6}, async () => {
    let site;
    while ((site = queue.shift())) {
        await record(...site).catch((err) => console.log(`${site[0]}: failed: ${err.message}`));
    }
}));
await browser.close();
