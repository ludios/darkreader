import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const types = {svg: 'image/svg+xml', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', jpeg: 'image/jpeg', jpg: 'image/jpeg'};

export function launch(width = 1000, height = 800) {
    return puppeteer.launch({executablePath: process.env.CHROME_BIN, headless: true, args: ['--disable-gpu'], defaultViewport: {width, height}});
}

// With the built extension (Chrome, MV3). A hidden tab doesn't analyze images: only show one page per browser
export async function launchWithExtension(directory) {
    const browser = await puppeteer.launch({
        executablePath: process.env.CHROME_BIN, headless: true, enableExtensions: true, pipe: true,
        args: ['--disable-gpu', '--mute-audio'], defaultViewport: {width: 1300, height: 1000},
    });
    await browser.installExtension(path.resolve(directory));
    await new Promise((resolve) => setTimeout(resolve, 1500));
    return browser;
}

// Serves the images of the corpus and a page
export async function serve(corpus, html = '<!doctype html>', headers = {}) {
    const server = http.createServer((request, response) => {
        const file = path.join(corpus, 'img', path.basename(request.url));
        const isPage = request.url === '/';
        if (!isPage && !fs.existsSync(file)) {
            response.writeHead(404).end();
            return;
        }
        Object.entries(headers).forEach(([name, value]) => response.setHeader(name, value));
        response.setHeader('content-type', isPage ? 'text/html' : types[path.extname(file).slice(1)]);
        response.end(isPage ? html : fs.readFileSync(file));
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    return `http://127.0.0.1:${server.address().port}/`;
}

export const readJSON = (...parts) => JSON.parse(fs.readFileSync(path.join(...parts), 'utf8'));
