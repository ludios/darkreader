import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import puppeteer from 'puppeteer-core';

const types = {svg: 'image/svg+xml', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif'};

export function launch(width = 1000, height = 800) {
    return puppeteer.launch({executablePath: process.env.CHROME_BIN, headless: true, args: ['--disable-gpu'], defaultViewport: {width, height}});
}

// Serves the images of the corpus and a page
export async function serve(corpus, html = '<!doctype html>') {
    const server = http.createServer((request, response) => {
        const file = path.join(corpus, 'img', path.basename(request.url));
        const isPage = request.url === '/';
        if (!isPage && !fs.existsSync(file)) {
            response.writeHead(404).end();
            return;
        }
        response.setHeader('content-type', isPage ? 'text/html' : types[path.extname(file).slice(1)]);
        response.end(isPage ? html : fs.readFileSync(file));
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    return `http://127.0.0.1:${server.address().port}/`;
}

export const readJSON = (...parts) => JSON.parse(fs.readFileSync(path.join(...parts), 'utf8'));
