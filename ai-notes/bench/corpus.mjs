// The recorded pages (see record.mjs) and a browser that loads them, for the other scripts here.
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

export function readSites(corpus, names) {
    const read = (site, f) => fs.readFileSync(path.join(corpus, site, f), 'utf8');
    const recorded = fs.readdirSync(corpus).filter((site) => fs.existsSync(path.join(corpus, site, 'snapshot.html')));
    const unknown = names?.filter((name) => !recorded.includes(name)) ?? [];
    if (recorded.length === 0 || unknown.length > 0) {
        throw new Error(`Not recorded in ${corpus}: ${unknown.join(', ') || 'any site'}`);
    }
    return new Map((names ?? recorded)
        .map((site) => [site, {html: read(site, 'snapshot.html'), sheets: JSON.parse(read(site, 'sheets.json')), adopted: read(site, 'adopted.json')}]));
}

/**
 * Serves each site at http://SITE.ANYTHING.test/ for the browsers that launch() starts
 */
export async function serveSites(sites) {
    const server = http.createServer((request, response) => {
        const site = sites.get(request.headers.host.split('.')[0]);
        const sheet = /^\/sheet-(\d+)\.css$/.exec(request.url);
        if (site && request.url === '/') {
            response.writeHead(200, {'content-type': 'text/html; charset=utf-8'}).end(site.html);
        } else if (site && sheet) {
            response.writeHead(200, {'content-type': 'text/css; charset=utf-8'}).end(site.sheets[sheet[1]]);
        } else {
            response.writeHead(404).end();
        }
    });
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const launch = () => puppeteer.launch({
        executablePath: process.env.CHROME_BIN,
        headless: true,
        defaultViewport: {width: 1400, height: 1000},
        args: ['--disable-gpu', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', `--host-resolver-rules=MAP * 127.0.0.1:${server.address().port}`],
    });
    return {launch, close: () => server.close()};
}

// Runs in the page. Markup can't have constructed sheets, so they are adopted after the load.
export const adoptSheets = (json) => {
    const {sheets, roots} = JSON.parse(json);
    const constructed = sheets.map((text) => {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(text);
        return sheet;
    });
    const visit = (root) => root.querySelectorAll('*').forEach((el) => {
        const n = el.getAttribute('data-bench-adopted');
        if (n != null) {
            (el === document.documentElement ? document : el.shadowRoot ?? document).adoptedStyleSheets = roots[n].map((i) => constructed[i]);
        }
        el.shadowRoot && visit(el.shadowRoot);
    });
    visit(document);
};

/**
 * Turns Dark Reader on as soon as there is a root element, as content scripts do
 */
export const getStartScript = (code) => `(() => {
    const start = () => { ${code}; window.DarkReader.setFetchMethod(window.fetch); window.DarkReader.enable(); };
    document.documentElement ? start() : new MutationObserver((_, o) => { o.disconnect(); start(); }).observe(document, {childList: true});
})()\n//# sourceURL=dr.js`;
