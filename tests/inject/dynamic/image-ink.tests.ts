import '../support/polyfills';
import {readImageCache, writeImageCache} from '../../../src/background/image-cache';
import {DEFAULT_THEME} from '../../../src/defaults';
import type {DynamicThemeFix} from '../../../src/definitions';
import {cleanDynamicThemeCache, createOrUpdateDynamicTheme, removeDynamicTheme} from '../../../src/inject/dynamic-theme';
import {tryConvertDataURLToBlobSync} from '../../../src/inject/dynamic-theme/image';
import {createCutout} from '../../../src/inject/dynamic-theme/image-analysis';
import type {ImageAnalysis} from '../../../src/inject/dynamic-theme/image-analysis';
import type {ImagePixels, Refinement} from '../../../src/inject/dynamic-theme/image-model';
import {MessageTypeCStoBG} from '../../../src/utils/message';
import {resetChromeRuntimeMessageStub, stubBackgroundFetchResponse, stubChromeRuntimeMessage} from '../support/background-stub';
import {getEchoURL} from '../support/echo-client';
import {multiline, timeout} from '../support/test-utils';

const theme = {
    ...DEFAULT_THEME,
    darkSchemeBackgroundColor: 'black',
    darkSchemeTextColor: 'white',
};

const INK_ATTR = 'data-darkreader-ink';
const CUTOUT_ATTR = 'data-darkreader-cutout';
let container: HTMLElement;

beforeEach(() => {
    container = document.body;
    container.innerHTML = '';
});

afterEach(() => {
    removeDynamicTheme();
    container.innerHTML = '';
});

function createSVG(...content: string[]) {
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 80" width="100" height="80">${content.join('')}</svg>`;
}

function svgToDataURL(svg: string) {
    return `data:image/svg+xml;base64,${btoa(svg)}`;
}

const axes = '<path d="M10,0 v70 h90" fill="none" stroke="black" stroke-width="4" />';
const labeledBox = '<rect fill="#ccddff" x="20" y="10" width="70" height="50" /><path d="M30,20 v30 m10,0 v-30 m10,0 v30 m10,0 v-30" stroke="black" stroke-width="4" />';

const images = {
    plot: createSVG(axes, '<path d="M20,60 L90,10" stroke="red" stroke-width="4" />'),
    diagram: createSVG(axes, labeledBox),
    htmlPlot: createSVG(axes, '<foreignObject width="9" height="9"><p xmlns="http://www.w3.org/1999/xhtml">1</p></foreignObject>'),
    lightPlot: createSVG(axes.replace('black', 'white')),
    opaquePlot: createSVG('<rect fill="white" width="100%" height="100%" />', axes),
};

function addImage(src: string, parent: ParentNode = container) {
    const image = new Image();
    image.src = src;
    parent.append(image);
    return image;
}

async function waitFor(condition: () => boolean) {
    for (let i = 0; i < 200; i++) {
        if (condition()) {
            return;
        }
        await timeout(10);
    }
    throw new Error(`Timeout waiting for ${condition}`);
}

async function waitForInk(...elements: Element[]) {
    await waitFor(() => elements.every((element) => element.hasAttribute(INK_ATTR)));
}

// Images are analyzed in the order of their appearance, but several at once
async function waitForPreviousImages(parent: ParentNode = container) {
    const image = addImage(svgToDataURL(createSVG(axes, `<!-- ${Math.random()} -->`)), parent);
    await waitForInk(image);
    await timeout(100);
    image.remove();
}

function getFilteredPixels(image: HTMLImageElement, ...points: Array<[x: number, y: number]>) {
    const {filter, paddingTop, paddingRight, paddingBottom, paddingLeft} = getComputedStyle(image);
    const [top, right, bottom, left] = [paddingTop, paddingRight, paddingBottom, paddingLeft].map(parseFloat);
    const canvas = document.createElement('canvas');
    canvas.width = left + 100 + right;
    canvas.height = top + 80 + bottom;
    const context = canvas.getContext('2d')!;
    context.filter = filter;
    context.drawImage(image, left, top, 100, 80);
    return points.map(([x, y]) => Array.from(context.getImageData(x, y, 1, 1).data));
}

describe('IMAGE INK', () => {
    it('should make black lines light and hardly change other colors', async () => {
        const image = addImage(svgToDataURL(images.plot));
        createOrUpdateDynamicTheme(theme, null, false);
        await waitForInk(image);
        expect(getFilteredPixels(image, [10, 30], [55, 35], [90, 60])).toEqual([
            [255, 255, 255, 255],
            [255, 38, 38, 255],
            [0, 0, 0, 0],
        ]);
    });

    it('should keep black text inside of light shapes', async () => {
        const image = addImage(svgToDataURL(images.diagram));
        createOrUpdateDynamicTheme(theme, null, false);
        await waitForInk(image);
        const [line, text, box] = getFilteredPixels(image, [10, 30], [50, 35], [25, 35]);
        expect(line).toEqual([255, 255, 255, 255]);
        expect(text).toEqual([0, 0, 0, 255]);
        expect(box).toEqual([204, 221, 255, 255]);
    });

    it('should not change other images', async () => {
        const light = addImage(svgToDataURL(images.lightPlot));
        const opaque = addImage(svgToDataURL(images.opaquePlot));
        createOrUpdateDynamicTheme(theme, null, false);
        await waitForPreviousImages();
        expect(light.hasAttribute(INK_ATTR)).toBe(false);
        expect(opaque.hasAttribute(INK_ATTR)).toBe(false);
        expect(opaque.hasAttribute(CUTOUT_ATTR)).toBe(false);
    });

    it('should not change images that have filters, or are over other images or light colors', async () => {
        container.innerHTML = multiline(
            '<style class="testcase-style">',
            '    .filter { filter: invert(1); }',
            '    .light { background: white; }',
            '    .board { position: relative; }',
            '    .board img + img { background: white; left: 50px; position: absolute; top: 50px; width: 25px; }',
            '</style>',
            `<img class="filter" src="${svgToDataURL(images.plot)}">`,
            `<div class="filter"><img src="${svgToDataURL(images.plot)}"></div>`,
            `<div class="light"><img src="${svgToDataURL(images.plot)}"></div>`,
            `<div class="board"><img src="${svgToDataURL(images.opaquePlot)}" width="200"><img src="${svgToDataURL(images.plot)}"></div>`,
            `<img class="fix" src="${svgToDataURL(images.plot)}">`,
        );
        const fixes = {
            url: ['*'],
            invert: ['.fix'],
            css: '.light { background: white !important; }',
            ignoreInlineStyle: [],
            ignoreImageAnalysis: [],
        } as unknown as DynamicThemeFix;
        createOrUpdateDynamicTheme(theme, [fixes], false);
        await waitForPreviousImages();
        expect(container.querySelector(`[${INK_ATTR}]`)).toBeNull();
    });

    it('should change images on a panel that hides another image', async () => {
        container.innerHTML = multiline(
            '<div style="position: relative">',
            `    <img src="${svgToDataURL(images.opaquePlot)}" width="300">`,
            '    <div style="background: white; left: 50px; position: absolute; top: 50px; width: 150px">',
            `        <img src="${svgToDataURL(images.plot)}">`,
            '    </div>',
            '</div>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        await waitForInk(container.querySelector('div div img')!);
    });

    it('should override "filter: none" unless it is important', async () => {
        container.innerHTML = multiline(
            '<style>',
            '    #page .logo img { filter: none; }',
            '    .original { filter: none !important; }',
            '</style>',
            '<div id="page"><a class="logo"></a></div>',
        );
        const image = addImage(svgToDataURL(images.plot), container.querySelector('.logo')!);
        const inline = addImage(svgToDataURL(images.plot));
        inline.style.filter = 'none';
        const original = addImage(svgToDataURL(images.diagram), container.querySelector('.logo')!);
        original.classList.add('original');
        createOrUpdateDynamicTheme(theme, null, false);
        await waitForInk(image, inline, original);
        expect(getComputedStyle(image).filter).toContain('#darkreader-ink-');
        expect(getComputedStyle(inline).filter).toContain('#darkreader-ink-');
        expect(getComputedStyle(original).filter).toBe('none');
    });

    it('should remove the background of a changed image', async () => {
        const image = addImage(svgToDataURL(images.plot));
        image.style.background = `url("${svgToDataURL(createSVG('<rect fill="white" width="50" height="40" />'))}")`;
        // Only for the backgrounds of elements
        const fixes = {url: ['*'], invert: [], css: '', ignoreInlineStyle: ['img'], ignoreImageAnalysis: ['*']} as unknown as DynamicThemeFix;
        createOrUpdateDynamicTheme(theme, [fixes], false);
        await waitForInk(image);
        expect(getComputedStyle(image).backgroundImage).toBe('none');
    });

    it('should handle images from other origins', async () => {
        // An origin is only asked once
        const [readableURL, htmlURL] = [images.plot, images.htmlPlot].map((svg) => {
            return `${getEchoURL(svg, 'image/svg+xml').replace('localhost:9966/echo', '127.0.0.1:9966/echo.svg')}&cors=1`;
        });
        const vectorURL = getEchoURL(images.diagram, 'image/svg+xml');
        const rasterURL = getEchoURL(images.plot, 'image/svg+xml');

        const plot = addImage(svgToDataURL(images.plot));
        await waitFor(() => plot.complete);
        const canvas = document.createElement('canvas');
        canvas.width = 100;
        canvas.height = 80;
        canvas.getContext('2d')!.drawImage(plot, 0, 0);
        plot.remove();

        stubChromeRuntimeMessage();
        stubBackgroundFetchResponse(vectorURL, svgToDataURL(images.diagram).replace(';', ';charset=utf-8;'));
        stubBackgroundFetchResponse(rasterURL, canvas.toDataURL());
        try {
            const elements = [readableURL, htmlURL, vectorURL, rasterURL].map((url) => addImage(url));
            createOrUpdateDynamicTheme(theme, null, false);
            await waitForInk(...elements);
            expect(elements.map((image) => image.getAttribute(INK_ATTR))).toEqual(['all', 'all', '5', 'all']);
        } finally {
            resetChromeRuntimeMessageStub();
        }
    });

    it('should measure lines in the image instead of the element', async () => {
        const elements = [addImage(svgToDataURL(images.diagram)), addImage(svgToDataURL(images.diagram))];
        elements[1].style.cssText = 'height: 80px; object-fit: contain; width: 300px;';
        createOrUpdateDynamicTheme(theme, null, false);
        await waitForInk(...elements);
        expect(elements.map((image) => image.getAttribute(INK_ATTR))).toEqual(['5', '5']);
    });

    it('should not change images after the theme is removed', async () => {
        const url = getEchoURL(images.plot, 'image/svg+xml');
        const image = addImage(url);
        stubChromeRuntimeMessage();
        stubBackgroundFetchResponse(url, svgToDataURL(images.plot));
        const {sendMessage} = chrome.runtime;
        let isRemoved = false;
        (chrome.runtime as any).sendMessage = (message: any) => {
            removeDynamicTheme();
            isRemoved = true;
            sendMessage(message);
        };
        try {
            createOrUpdateDynamicTheme(theme, null, false);
            await waitFor(() => isRemoved);
            await timeout(200);
            expect(image.hasAttribute(INK_ATTR)).toBe(false);
        } finally {
            resetChromeRuntimeMessageStub();
        }
    });

    it('should handle added and changed images', async () => {
        createOrUpdateDynamicTheme(theme, null, false);
        const image = addImage(svgToDataURL(images.plot));
        await waitForInk(image);
        expect(image.getAttribute(INK_ATTR)).toBe('all');

        image.src = svgToDataURL(images.lightPlot);
        await waitFor(() => !image.hasAttribute(INK_ATTR));
        await waitForPreviousImages();
        expect(image.hasAttribute(INK_ATTR)).toBe(false);

        // Loaded before it's added
        const detached = new Image();
        detached.src = svgToDataURL(images.diagram);
        await waitFor(() => detached.complete);
        await timeout(50);
        container.append(detached);
        await waitForInk(detached);
        expect(getComputedStyle(detached).filter).toContain('#darkreader-ink-');
        expect(container.querySelector('.darkreader--ink')).toBeNull();
    });

    it('should handle images inside of shadow roots', async () => {
        const shadowRoot = container.appendChild(document.createElement('div')).attachShadow({mode: 'open'});
        const image = addImage(svgToDataURL(images.plot), shadowRoot);
        createOrUpdateDynamicTheme(theme, null, false);
        await waitForInk(image);
        expect(getComputedStyle(image).filter).toContain('#darkreader-ink-all');
        expect(shadowRoot.querySelector('#darkreader-ink-all')).not.toBeNull();

        container.append(image);
        await waitFor(() => document.querySelector('#darkreader-ink-all') != null);
        expect(getComputedStyle(image).filter).toContain('#darkreader-ink-all');

        shadowRoot.append(image);
        removeDynamicTheme();
        expect(image.hasAttribute(INK_ATTR)).toBe(false);
        expect(shadowRoot.querySelector('#darkreader-ink-all')).toBeNull();
        expect(document.querySelector('#darkreader-ink-all')).toBeNull();
    });

    it('should react to theme updates', async () => {
        const image = addImage(svgToDataURL(images.plot));
        const fixes = {url: ['*'], invert: [], css: '', ignoreInlineStyle: [], ignoreImageAnalysis: []} as unknown as DynamicThemeFix;
        createOrUpdateDynamicTheme(theme, [fixes], false);
        await waitForInk(image);
        createOrUpdateDynamicTheme({...theme, darkSchemeTextColor: '#cccccc'}, [fixes], false);
        const [line] = getFilteredPixels(image, [10, 30]);
        expect(line).toEqual([204, 204, 204, 255]);

        createOrUpdateDynamicTheme({...theme, mode: 0}, null, false);
        expect(image.hasAttribute(INK_ATTR)).toBe(false);
        expect(document.querySelector('#darkreader-ink-all')).toBeNull();

        createOrUpdateDynamicTheme(theme, null, false);
        await waitForInk(image);

        removeDynamicTheme();
        expect(image.hasAttribute(INK_ATTR)).toBe(false);
        expect(getComputedStyle(image).filter).toBe('none');
    });
});

describe('IMAGE CUTOUT', () => {
    function createPNG(...rects: Array<[color: string, x: number, y: number, width: number, height: number]>) {
        const canvas = document.createElement('canvas');
        canvas.width = 100;
        canvas.height = 80;
        const context = canvas.getContext('2d')!;
        rects.forEach(([color, ...rect]) => {
            context.fillStyle = color;
            context.clearRect(...rect);
            context.fillRect(...rect);
        });
        return canvas.toDataURL();
    }

    function createProduct(background: string) {
        return createPNG([background, 0, 0, 100, 80], ['red', 20, 10, 60, 60]);
    }

    const product = createProduct('white');

    // The numbers of the size have to be separate from those of the encoded quotes
    function getScalableURL(color: string, width: number) {
        const rects = `<rect fill="white" width="100" height="80" /><rect fill="${color}" x="20" y="10" width="60" height="60" />`;
        return `${getEchoURL(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 80" width="+${width}" height="+${width * 0.8}">${rects}</svg>`, 'image/svg+xml')}&cors=1`;
    }

    function addScalableProduct(color: string, width: number) {
        const file = tryConvertDataURLToBlobSync(product);
        // As if the image wasn't an SVG, which could be animated
        spyOn(window, 'fetch').and.callFake(async () => new Response(file));
        const image = addImage('');
        image.crossOrigin = 'anonymous';
        image.src = getScalableURL(color, width);
        return image;
    }

    async function waitForCutouts(...elements: Element[]) {
        await waitFor(() => elements.every((element) => element.hasAttribute(CUTOUT_ATTR)));
    }

    function getCutoutFilter(image: HTMLImageElement) {
        const [, id] = /^url\("#(.*)"\)$/.exec(getComputedStyle(image).filter) ?? [];
        return id ? (image.getRootNode() as Document | ShadowRoot).getElementById(id) : null;
    }

    // The filter gets its images a bit later, and until then, Firefox can refuse to read the result
    async function waitForFilteredPixel(image: HTMLImageElement, point: [x: number, y: number], color: number[]) {
        await waitFor(() => {
            try {
                return String(getFilteredPixels(image, point)[0]) === String(color);
            } catch (err) {
                return false;
            }
        });
    }

    it('should hide the white around an object', async () => {
        const image = addImage(product);
        createOrUpdateDynamicTheme(theme, null, false);
        await waitForCutouts(image);
        await waitForFilteredPixel(image, [2, 2], [0, 0, 0, 0]);
        expect(getFilteredPixels(image, [50, 40], [97, 77])).toEqual([[255, 0, 0, 255], [0, 0, 0, 0]]);
        expect(image.hasAttribute(INK_ATTR)).toBe(false);
    });

    it('should make dark text beside an object light', async () => {
        const createImage = (background: string) => {
            return createPNG([background, 0, 0, 100, 80], ['red', 40, 10, 40, 40], ['black', 10, 20, 4, 20], ['navy', 50, 60, 20, 3], ['transparent', 20, 60, 20, 3]);
        };
        container.innerHTML = '<div style="background: #dddddd"></div>';
        const white = addImage(createImage('white'));
        const gray = addImage(createImage('#dddddd'), container.firstElementChild!);
        createOrUpdateDynamicTheme(theme, null, false);
        await waitForCutouts(white, gray);
        for (const image of [white, gray]) {
            await waitForFilteredPixel(image, [2, 2], [0, 0, 0, 0]);
            await waitForFilteredPixel(image, [11, 30], [255, 255, 255, 255]);
            const [besideText, object, navy, transparent] = getFilteredPixels(image, [15, 30], [60, 30], [60, 61], [30, 61]);
            expect(besideText).toEqual([0, 0, 0, 0]);
            expect(object).toEqual([255, 0, 0, 255]);
            expect(navy[0]).toBeGreaterThan(200);
            expect(transparent).toEqual([0, 0, 0, 0]);
        }
    });

    it('should replace blending with the background', async () => {
        const image = addImage(product);
        image.style.mixBlendMode = 'multiply';
        createOrUpdateDynamicTheme(theme, null, false);
        await waitForCutouts(image);
        expect(getComputedStyle(image).mixBlendMode).toBe('normal');
    });

    it('should fit the filter to the image', async () => {
        const contain = addImage(product);
        contain.style.cssText = 'height: 100px; object-fit: contain; width: 200px;';
        const cover = addImage(product);
        cover.style.cssText = 'height: 100px; object-fit: cover; width: 200px;';
        createOrUpdateDynamicTheme(theme, null, false);
        await waitForCutouts(contain, cover);
        const getAspectRatio = (image: HTMLImageElement) => getCutoutFilter(image)!.querySelector('feImage')!.getAttribute('preserveAspectRatio');
        expect(getAspectRatio(contain)).toBe('xMidYMid meet');
        expect(getAspectRatio(cover)).toBe('xMidYMid slice');
    });

    it('should fit the filter to an image with padding', async () => {
        const image = addImage(product);
        // This background looks like the one of the page
        image.style.cssText = 'background: white; padding: 10px 30px 20px 50px;';
        createOrUpdateDynamicTheme(theme, null, false);
        await waitForCutouts(image);
        await waitForFilteredPixel(image, [52, 12], [0, 0, 0, 0]);
        // The object is at 70-130 and 20-80
        expect(getFilteredPixels(image, [67, 50], [72, 50], [127, 50], [132, 50], [100, 17], [100, 22], [100, 77], [100, 82])).toEqual([
            [0, 0, 0, 0],
            [255, 0, 0, 255],
            [255, 0, 0, 255],
            [0, 0, 0, 0],
            [0, 0, 0, 0],
            [255, 0, 0, 255],
            [255, 0, 0, 255],
            [0, 0, 0, 0],
        ]);
    });

    it('should fit the filter again if an image with padding is resized', async () => {
        const image = addImage(product);
        image.style.cssText = 'box-sizing: border-box; height: 100px; padding: 10px; width: 120px;';
        createOrUpdateDynamicTheme(theme, null, false);
        await waitForCutouts(image);
        const getWidth = () => Number(getCutoutFilter(image)!.querySelector('feImage')!.getAttribute('width'));
        const getX = () => Number(getCutoutFilter(image)!.querySelector('feImage')!.getAttribute('x'));
        // The data is larger than the image by 4 of its 100 pixels on each side
        expect(getWidth()).toBeCloseTo(1.08 * 100 / 120);
        expect(getX()).toBeCloseTo((10 - 0.04 * 100) / 120);

        image.style.width = '220px';
        await waitFor(() => Math.abs(getWidth() - 1.08 * 200 / 220) < 0.001);
        expect(getX()).toBeCloseTo((10 - 0.04 * 200) / 220);
        expect(image.hasAttribute(CUTOUT_ATTR)).toBe(true);
    });

    it('should change an image with padding again after it was too small', async () => {
        const image = addImage(product);
        image.style.cssText = 'box-sizing: border-box; height: 100px; padding: 10px; width: 120px;';
        createOrUpdateDynamicTheme({...theme, correctDiagrams: false}, null, false);
        await waitForCutouts(image);
        image.style.width = '40px';
        await waitFor(() => !image.hasAttribute(CUTOUT_ATTR));
        image.style.width = '120px';
        await waitForCutouts(image);
        expect(image.hasAttribute(CUTOUT_ATTR)).toBe(true);
    });

    it('should hide another color only if the page has it behind the image', async () => {
        container.innerHTML = '<div style="background: #dde6ee"></div><div style="background: #eedddd"></div>';
        const [same, other] = Array.from(container.children, (panel) => addImage(createProduct('#dde6ee'), panel));
        createOrUpdateDynamicTheme(theme, null, false);
        await waitForCutouts(same);
        await waitForPreviousImages();
        expect(other.hasAttribute(CUTOUT_ATTR)).toBe(false);
    });

    it('should not change images that have boxes, or are over pictures, small or animated', async () => {
        container.innerHTML = multiline(
            `<img src="${product}" style="border: 1px solid gray">`,
            `<img src="${product}" style="border-bottom: 1px solid gray">`,
            `<img src="${product}" style="background: orange; padding: 5px">`,
            `<img src="${product}" style="background: linear-gradient(red, blue); padding: 5px">`,
            `<img src="${product}" style="box-shadow: 0 0 5px gray">`,
            `<img src="${product}" style="object-fit: contain; object-position: left">`,
            `<img src="${product}" width="20">`,
            `<img src="${product}" style="transform: scale(0.2)">`,
            `<img src="${product}" style="box-sizing: border-box; padding: 10px; width: 50px">`,
            `<div style="background-image: url('${product}')"><img src="${product}"></div>`,
            `<div style="position: relative"><img src="${svgToDataURL(images.opaquePlot)}"><img src="${product}" style="left: 0; position: absolute"></div>`,
            '<img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAADwAAAAwCAMAAAB64Ok7AAAACVBMVEX////cAAAAAMiOEj+LAAAACGFjVEwAAAACAAAAAPONk3AAAAAaZmNUTAAAAAAAAAA8AAAAMAAAAAAAAAAAAAEAAgAAI93GcAAAACNJREFUeNrtyzERAAAIBKC3f2kbOHsKOwn8UCNZlmV5W4YrGiHgAtHthXVwAAAAGmZjVEwAAAABAAAAPAAAADAAAAAAAAAAAAABAAIAALiuLKQAAAAoZmRBVAAAAAJ42u3LsQ0AAAgDoMb/j/YDZ6Owk8APNZJlWZa3ZbiiAThQBaGElNqiAAAAAElFTkSuQmCC">',
        );
        // An image has no size before it's loaded
        await Promise.all(Array.from(container.querySelectorAll('img'), (image) => image.decode()));
        createOrUpdateDynamicTheme(theme, null, false);
        await waitForPreviousImages();
        expect(container.querySelector(`[${CUTOUT_ATTR}]`)).toBeNull();
    });

    const photo = createPNG(['green', 0, 0, 100, 40], ['blue', 0, 40, 100, 40]);

    function getJPEGURL(id: number, host: string) {
        return `${getEchoURL(images.opaquePlot, 'image/svg+xml').replace('localhost:9966/echo', `${host}:9966/echo.jpg`)}&id=${id}`;
    }

    it('should stop downloading photos from an origin that has nothing else', async () => {
        stubChromeRuntimeMessage();
        const downloads: string[] = [];
        const {sendMessage} = chrome.runtime;
        (chrome.runtime as any).sendMessage = (message: any) => {
            downloads.push(new URL(message.data.url).hostname);
            sendMessage(message);
        };
        const showImages = async (host: string, contents: string[]) => {
            const elements = contents.map((content, i) => {
                const url = getJPEGURL(i, host);
                stubBackgroundFetchResponse(url, content);
                return addImage(url);
            });
            await waitFor(() => elements.every((image) => image.complete));
            await timeout(500);
        };
        try {
            createOrUpdateDynamicTheme(theme, null, false);
            await showImages('localhost', Array(12).fill(photo));
            expect(downloads.length).toBe(8);
            downloads.splice(0);
            await showImages('127.0.0.1', Array(12).fill(product));
            expect(downloads.length).toBe(12);
            expect(container.querySelectorAll(`[${CUTOUT_ATTR}]`).length).toBe(12);
        } finally {
            resetChromeRuntimeMessageStub();
        }
    });

    it('should download photos from an origin where a product was found on an earlier visit', async () => {
        const urls = Array.from({length: 12}, (_, i) => getJPEGURL(i, 'localhost'));
        const analysis = {ink: null, cutout: {fill: {r: 255, g: 255, b: 255}, backgroundURL: product, labelsURL: null, position: {x: 0, y: 0, width: 1, height: 1}}};
        stubChromeRuntimeMessage();
        const {sendMessage} = chrome.runtime;
        (chrome.runtime as any).id = 'test';
        (chrome.runtime as any).sendMessage = (message: any, callback: (response: any) => void) => {
            if (message.type === MessageTypeCStoBG.READ_IMAGE_CACHE) {
                callback(message.data.map((key: string) => key.startsWith(`${urls[0]} `) ? analysis : null));
            } else {
                sendMessage(message);
            }
        };
        try {
            urls.forEach((url, i) => stubBackgroundFetchResponse(url, i < 9 ? photo : product));
            createOrUpdateDynamicTheme(theme, null, false);
            urls.slice(0, 9).forEach((url) => addImage(url));
            await waitForCutouts(container.firstElementChild!);
            await timeout(500);
            await waitForCutouts(...urls.slice(9).map((url) => addImage(url)));
        } finally {
            delete (chrome.runtime as any).id;
            resetChromeRuntimeMessageStub();
        }
    });

    it('should handle all images if the theme is removed and added again while they load', async () => {
        stubChromeRuntimeMessage();
        try {
            for (const delay of [0, 10, 20, 40, 80, 160]) {
                container.innerHTML = '';
                const elements = Array.from({length: 40}, (_, i) => {
                    const url = `${getEchoURL(images.opaquePlot, 'image/svg+xml').replace('/echo', '/echo.jpg')}&id=${delay}-${i}`;
                    stubBackgroundFetchResponse(url, product);
                    return addImage(url);
                });
                await waitFor(() => elements.every((image) => image.complete));
                createOrUpdateDynamicTheme(theme, null, false);
                await timeout(delay);
                removeDynamicTheme();
                createOrUpdateDynamicTheme(theme, null, false);
                await waitFor(() => elements.every((image) => image.hasAttribute(CUTOUT_ATTR))).catch(() => {
                    fail(`Removed after ${delay} ms: ${container.querySelectorAll(`[${CUTOUT_ATTR}]`).length} of 40 images`);
                });
                removeDynamicTheme();
            }
        } finally {
            resetChromeRuntimeMessageStub();
        }
    });

    it('should change images before they are scrolled into view', async () => {
        container.innerHTML = multiline(
            '<div style="height: 500vh"></div>',
            `<img src="${product}">`,
            '<div style="height: 500px; overflow: auto">',
            `    <div style="height: 2000px"></div><img src="${product}">`,
            '</div>',
            '<div style="height: 1000vh"></div>',
            `<img src="${product}">`,
        );
        const [distant, scrolled, tooDistant] = container.querySelectorAll('img');
        createOrUpdateDynamicTheme(theme, null, false);
        await waitForCutouts(distant, scrolled);
        await timeout(100);
        expect(tooDistant.hasAttribute(CUTOUT_ATTR)).toBe(false);
        tooDistant.scrollIntoView();
        await waitForCutouts(tooDistant);
        scrollTo(0, 0);
    });

    it('should check distant images again when they get near', async () => {
        container.innerHTML = `<div style="height: 500vh"></div><img src="${product}" style="filter: blur(5px)">`;
        const image = container.querySelector('img')!;
        createOrUpdateDynamicTheme(theme, null, false);
        await waitForPreviousImages();
        image.style.filter = '';
        await timeout(100);
        expect(image.hasAttribute(CUTOUT_ATTR)).toBe(false);
        image.scrollIntoView();
        await waitForCutouts(image);
        scrollTo(0, 0);
    });

    it('should restore distant images that get a filter from the page', async () => {
        container.innerHTML = `<div style="height: 500vh"></div><img src="${product}">`;
        const image = container.querySelector('img')!;
        createOrUpdateDynamicTheme(theme, null, false);
        await waitForCutouts(image);
        image.style.filter = 'grayscale(1)';
        image.scrollIntoView();
        await waitFor(() => !image.hasAttribute(CUTOUT_ATTR));
        expect(getComputedStyle(image).filter).toBe('grayscale(1)');
        scrollTo(0, 0);
    });

    it('should restore distant images that turn out to be over a picture', async () => {
        container.innerHTML = multiline(
            '<div style="height: 500vh"></div>',
            '<div style="position: relative">',
            `    <img src="${product}" style="left: 0; position: absolute">`,
            '</div>',
        );
        const image = container.querySelector('img')!;
        createOrUpdateDynamicTheme(theme, null, false);
        await waitForCutouts(image);
        const picture = addImage(svgToDataURL(images.opaquePlot), image.parentElement!);
        await waitFor(() => picture.complete);
        image.scrollIntoView();
        await waitFor(() => !image.hasAttribute(CUTOUT_ATTR));
        scrollTo(0, 0);
    });

    it('should not override an important filter', async () => {
        const image = addImage(product);
        image.classList.add('original');
        const fixes = {url: ['*'], invert: [], css: '.original { filter: none !important; }', ignoreInlineStyle: [], ignoreImageAnalysis: []} as unknown as DynamicThemeFix;
        createOrUpdateDynamicTheme(theme, [fixes], false);
        await waitForCutouts(image);
        expect(getComputedStyle(image).filter).toBe('none');
    });

    it('should handle images inside of shadow roots', async () => {
        const shadowRoot = container.appendChild(document.createElement('div')).attachShadow({mode: 'open'});
        const image = addImage(product, shadowRoot);
        createOrUpdateDynamicTheme(theme, null, false);
        await waitForCutouts(image);
        expect(getCutoutFilter(image)).not.toBeNull();

        container.append(image);
        await waitFor(() => getCutoutFilter(image) !== null);
        expect(getCutoutFilter(image)).not.toBeNull();
    });

    it('should handle an image that is moved to another root while its filter is loading', async () => {
        const shadowRoot = container.appendChild(document.createElement('div')).attachShadow({mode: 'open'});
        shadowRoot.innerHTML = '<style>.box { border: 5px solid gray; }</style>';
        const otherImage = addImage(product, shadowRoot);
        createOrUpdateDynamicTheme(theme, null, false);
        await waitForCutouts(otherImage);
        const images = [57, 58].map((height) => addImage(createPNG(['white', 0, 0, 100, 80], ['red', 20, 10, 60, height])));
        const [image, imageInBox] = images;
        imageInBox.classList.add('box');
        const observer = new MutationObserver(() => {
            if (document.querySelectorAll('[id^="darkreader-cutout-"]').length === 2) {
                observer.disconnect();
                shadowRoot.append(...images);
            }
        });
        observer.observe(document.documentElement, {childList: true, subtree: true});
        try {
            await waitForCutouts(image);
            await timeout(100);
        } finally {
            observer.disconnect();
        }
        expect(image.getRootNode()).toBe(shadowRoot);
        expect(getCutoutFilter(image)).not.toBeNull();
        expect(imageInBox.hasAttribute(CUTOUT_ATTR)).toBe(false);
    });

    it('should replace the filters of a previous version of the extension', async () => {
        const image = addImage(product);
        createOrUpdateDynamicTheme(theme, null, false);
        await waitForCutouts(image);
        cleanDynamicThemeCache();
        image.remove();

        const other = addImage(createPNG(['white', 0, 0, 100, 80], ['red', 5, 5, 40, 40]));
        createOrUpdateDynamicTheme(theme, null, false);
        await waitForCutouts(other);
        await waitForFilteredPixel(other, [2, 2], [0, 0, 0, 0]);
        expect(getFilteredPixels(other, [10, 10], [60, 40])).toEqual([[255, 0, 0, 255], [0, 0, 0, 0]]);
    });

    it('should react to changed images and themes', async () => {
        const image = addImage(product);
        createOrUpdateDynamicTheme(theme, null, false);
        await waitForCutouts(image);

        createOrUpdateDynamicTheme({...theme, darkSchemeBackgroundColor: '#222222'}, null, false);
        await waitForCutouts(image);
        expect(getCutoutFilter(image)).not.toBeNull();

        image.src = svgToDataURL(images.opaquePlot);
        await waitFor(() => !image.hasAttribute(CUTOUT_ATTR));
        expect(getComputedStyle(image).filter).toBe('none');

        image.src = product;
        await waitForCutouts(image);
        createOrUpdateDynamicTheme({...theme, mode: 0}, null, false);
        expect(image.hasAttribute(CUTOUT_ATTR)).toBe(false);

        createOrUpdateDynamicTheme(theme, null, false);
        await waitForCutouts(image);
        removeDynamicTheme();
        expect(image.hasAttribute(CUTOUT_ATTR)).toBe(false);
        expect(getComputedStyle(image).filter).toBe('none');
    });

    it('should change an image after the data of its filter is loaded', async () => {
        const image = addImage(createPNG(['white', 0, 0, 100, 80], ['red', 20, 10, 60, 59]));
        const changed = new Promise((resolve) => new MutationObserver(resolve).observe(image, {attributeFilter: [CUTOUT_ATTR]}));
        createOrUpdateDynamicTheme(theme, null, false);
        await changed;
        expect(getFilteredPixels(image, [2, 2], [50, 40])).toEqual([[0, 0, 0, 0], [255, 0, 0, 255]]);
    });

    it('should change images if the page stops the events of their filters', async () => {
        const onLoad = (event: Event) => (event.target as Element).localName === 'feImage' && event.stopImmediatePropagation();
        document.addEventListener('load', onLoad, true);
        try {
            const image = addImage(product);
            createOrUpdateDynamicTheme(theme, null, false);
            await waitForCutouts(image);
        } finally {
            document.removeEventListener('load', onLoad, true);
        }
    });

    it('should keep the cutout until a larger version of the image is analyzed', async () => {
        const image = addScalableProduct('red', 100);
        createOrUpdateDynamicTheme(theme, null, false);
        await waitForCutouts(image);

        const replace = async (url: string) => {
            const id = image.getAttribute(CUTOUT_ATTR);
            let isKept = true;
            const observer = new MutationObserver(() => isKept = isKept && image.hasAttribute(CUTOUT_ATTR));
            observer.observe(image, {attributeFilter: [CUTOUT_ATTR]});
            image.src = url;
            await waitFor(() => image.hasAttribute(CUTOUT_ATTR) && image.getAttribute(CUTOUT_ATTR) !== id);
            observer.disconnect();
            return isKept;
        };
        expect(await replace(getScalableURL('red', 200))).toBe(true);
        expect(image.naturalWidth).toBe(200);
        expect(await replace(getScalableURL('blue', 100))).toBe(false);
        expect(await replace(`${getScalableURL('red', 100)}&product=1234`)).toBe(false);
        expect(await replace(`${getScalableURL('red', 200)}&product=5678`)).toBe(false);
    });

    it('should analyze a larger version of a distant image before it gets near', async () => {
        container.innerHTML = '<div style="height: 500vh"></div>';
        const image = addScalableProduct('red', 100);
        createOrUpdateDynamicTheme(theme, null, false);
        await waitForCutouts(image);
        const id = image.getAttribute(CUTOUT_ATTR);
        image.src = getScalableURL('red', 200);
        await waitFor(() => image.getAttribute(CUTOUT_ATTR) !== id);
        expect(image.hasAttribute(CUTOUT_ATTR)).toBe(true);
    });

    it('should keep the cutout if the image gets near while a larger version is loading', async () => {
        container.innerHTML = `<div style="height: 500vh"></div><img src="${product}">`;
        const image = container.querySelector('img')!;
        createOrUpdateDynamicTheme(theme, null, false);
        await waitForCutouts(image);
        Object.defineProperty(image, 'complete', {value: false});
        image.scrollIntoView();
        await timeout(200);
        expect(image.hasAttribute(CUTOUT_ATTR)).toBe(true);
        scrollTo(0, 0);
    });

    it('should insert the filter of a larger version in another root', async () => {
        const shadowRoot = container.appendChild(document.createElement('div')).attachShadow({mode: 'open'});
        const otherImage = addImage(product, shadowRoot);
        const image = addScalableProduct('red', 100);
        createOrUpdateDynamicTheme(theme, null, false);
        await waitForCutouts(image, otherImage);
        image.remove();
        image.src = getScalableURL('red', 200);
        await new Promise((resolve) => image.addEventListener('load', resolve, {once: true}));
        const filters: Array<Element | null> = [];
        const observer = new MutationObserver(() => filters.push(getCutoutFilter(image)));
        observer.observe(image, {attributeFilter: [CUTOUT_ATTR]});
        shadowRoot.append(image);
        const id = image.getAttribute(CUTOUT_ATTR);
        await waitFor(() => image.getAttribute(CUTOUT_ATTR) !== id);
        observer.disconnect();
        expect(filters.every(Boolean)).toBe(true);
    });

    it('should follow the options of the theme', async () => {
        const plot = addImage(svgToDataURL(images.plot));
        const object = addImage(product);
        createOrUpdateDynamicTheme({...theme, replaceImageBackgrounds: false}, null, false);
        await waitForInk(plot);
        await timeout(100);
        expect(getComputedStyle(object).filter).toBe('none');

        createOrUpdateDynamicTheme({...theme, correctDiagrams: false}, null, false);
        await waitForCutouts(object);
        await timeout(100);
        expect(getComputedStyle(plot).filter).toBe('none');

        createOrUpdateDynamicTheme({...theme, correctDiagrams: false, replaceImageBackgrounds: false}, null, false);
        await timeout(100);
        expect(getComputedStyle(plot).filter).toBe('none');
        expect(getComputedStyle(object).filter).toBe('none');
        expect(document.querySelector('.darkreader--ink')).toBeNull();

        createOrUpdateDynamicTheme(theme, null, false);
        await waitForInk(plot);
        await waitForCutouts(object);

        // What the other option did stays
        createOrUpdateDynamicTheme({...theme, correctDiagrams: false}, null, false);
        expect(object.hasAttribute(CUTOUT_ATTR)).toBe(true);
        await waitFor(() => !plot.hasAttribute(INK_ATTR));
        expect(object.hasAttribute(CUTOUT_ATTR)).toBe(true);
    });

    it('should check images again when backgrounds are not hidden anymore', async () => {
        const cover = svgToDataURL('<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024"><rect fill="white" width="100%" height="100%" /></svg>');
        container.innerHTML = `<style>.cover { background: url("${cover}") center / cover; }</style><div class="cover"></div>`;
        const panel = container.querySelector('.cover')!;
        createOrUpdateDynamicTheme(theme, null, false);
        await waitFor(() => getComputedStyle(panel).backgroundImage === 'none');
        const plot = addImage(svgToDataURL(images.plot), panel);
        await waitForInk(plot);

        createOrUpdateDynamicTheme({...theme, correctIconsAndBackdrops: false}, null, false);
        await waitFor(() => !plot.hasAttribute(INK_ATTR));
        expect(getComputedStyle(panel).backgroundImage).toContain('url(');
    });

    it('should work if the page blocks workers', async () => {
        const NativeWorker = window.Worker;
        let blockedWorkersCount = 0;
        (window as any).Worker = class {
            onerror: () => void;
            constructor() {
                blockedWorkersCount++;
                setTimeout(() => this.onerror());
            }
            terminate() {}
        };
        try {
            const elements = Array.from({length: 5}, () => addImage(product));
            await waitFor(() => elements.every((image) => image.complete));
            createOrUpdateDynamicTheme(theme, null, false);
            await waitForCutouts(...elements);
            expect(blockedWorkersCount).toBeGreaterThan(0);
        } finally {
            window.Worker = NativeWorker;
        }
    });

    describe('Refinement', () => {
        const {sendMessage} = chrome.runtime;
        const paleProduct = createPNG(['white', 0, 0, 100, 80], ['#ececec', 20, 10, 60, 60]);
        let requests: ImagePixels[] = [];
        let respond: () => Promise<Refinement | null>;

        beforeEach(() => {
            requests = [];
            (chrome.runtime as any).id = 'test';
            (chrome.runtime as any).sendMessage = async ({type, data}: any, callback: (response: any) => void) => {
                if (type === MessageTypeCStoBG.REFINE_CUTOUT) {
                    requests.push(data);
                    const refinement = await respond();
                    (chrome.runtime as any).lastError = refinement ? undefined : new Error('The message port closed');
                    callback(refinement);
                    delete (chrome.runtime as any).lastError;
                } else {
                    // There is none if an earlier spec stores its results now
                    sendMessage?.({type, data}, callback as any);
                }
            };
        });

        afterEach(() => {
            delete (chrome.runtime as any).id;
            chrome.runtime.sendMessage = sendMessage;
        });

        // As if the model had only found the left half
        const refinedURL = createPNG(['black', 50, 0, 50, 80]);

        async function refine(): Promise<Refinement> {
            const {data, width, height} = requests.at(-1)!;
            const pixels = new ImageData(new Uint8ClampedArray(Uint8Array.fromBase64(data).buffer), width, height);
            const {fill, position} = (await createCutout(pixels))!;
            return {cutout: {fill, position, backgroundURL: refinedURL, labelsURL: null, canBeRefined: false}, isModelMissing: false};
        }

        const isRefined = (image: HTMLImageElement) => getCutoutFilter(image)?.querySelector('feImage')!.getAttribute('href') === refinedURL;

        it('should replace the cutouts of pale objects', async () => {
            let start: () => void;
            const started = new Promise<void>((resolve) => start = resolve);
            respond = async () => {
                await started;
                return await refine();
            };
            const images = [paleProduct, paleProduct, product].map((url) => addImage(url));
            createOrUpdateDynamicTheme({...theme, refineImageCutouts: true}, null, false);
            await waitForCutouts(...images);
            const ids = images.map((image) => image.getAttribute(CUTOUT_ATTR));
            start!();
            await waitFor(() => images.slice(0, 2).every((image, i) => image.getAttribute(CUTOUT_ATTR) !== ids[i]));
            expect(images[2].getAttribute(CUTOUT_ATTR)).toBe(ids[2]);
            expect(requests.every(({width, height}) => width === 100 && height === 80)).toBe(true);
            await waitForFilteredPixel(images[0], [30, 40], [236, 236, 236, 255]);
            await waitForFilteredPixel(images[0], [70, 40], [0, 0, 0, 0]);
        });

        it('should keep a refined cutout until it is refined in another size', async () => {
            const refineInModel = chrome.runtime.sendMessage;
            (chrome.runtime as any).sendMessage = ({type, data}: any, callback: (response: any) => void) => {
                type === MessageTypeCStoBG.READ_IMAGE_CACHE ? callback([]) : refineInModel({type, data}, callback);
            };
            respond = refine;
            const image = addScalableProduct('#ececec', 100);
            createOrUpdateDynamicTheme({...theme, refineImageCutouts: true}, null, false);
            await waitFor(() => isRefined(image));

            let start: () => void;
            const started = new Promise<void>((resolve) => start = resolve);
            respond = async () => {
                await started;
                return await refine();
            };
            const id = image.getAttribute(CUTOUT_ATTR);
            image.src = getScalableURL('#ececec', 200);
            await waitFor(() => requests.length === 2);
            await timeout(50);
            expect(image.getAttribute(CUTOUT_ATTR)).toBe(id);
            start!();
            await waitFor(() => image.getAttribute(CUTOUT_ATTR) !== id);
            expect(isRefined(image)).toBe(true);

            respond = async () => null;
            image.src = getScalableURL('#ececec', 150);
            await waitFor(() => requests.length === 3 && !isRefined(image));
            expect(image.hasAttribute(CUTOUT_ATTR)).toBe(true);

            // The first cutout of a larger version doesn't wait for the model
            respond = () => new Promise(() => {});
            const firstId = image.getAttribute(CUTOUT_ATTR);
            image.src = getScalableURL('#ececec', 250);
            await waitFor(() => image.getAttribute(CUTOUT_ATTR) !== firstId);
            expect(image.hasAttribute(CUTOUT_ATTR)).toBe(true);
        });

        it('should not keep a refined cutout that does not fit anymore', async () => {
            const refineInModel = chrome.runtime.sendMessage;
            (chrome.runtime as any).sendMessage = ({type, data}: any, callback: (response: any) => void) => {
                type === MessageTypeCStoBG.READ_IMAGE_CACHE ? callback([]) : refineInModel({type, data}, callback);
            };
            respond = refine;
            const image = addScalableProduct('#ececec', 100);
            image.style.padding = '10px';
            createOrUpdateDynamicTheme({...theme, refineImageCutouts: true}, null, false);
            await waitFor(() => isRefined(image));
            respond = () => new Promise(() => {});
            image.src = getScalableURL('#ececec', 200);
            await waitFor(() => !isRefined(image));
            expect(image.hasAttribute(CUTOUT_ATTR)).toBe(true);
            expect(Number(getCutoutFilter(image)!.querySelector('feImage')!.getAttribute('width'))).toBeCloseTo(1.04 * 200 / 220);
        });

        it('should remove a refined cutout at once if it is not allowed anymore', async () => {
            const refineInModel = chrome.runtime.sendMessage;
            (chrome.runtime as any).sendMessage = ({type, data}: any, callback: (response: any) => void) => {
                type === MessageTypeCStoBG.READ_IMAGE_CACHE ? callback([]) : refineInModel({type, data}, callback);
            };
            respond = refine;
            const image = addScalableProduct('#ececec', 100);
            createOrUpdateDynamicTheme({...theme, refineImageCutouts: true}, null, false);
            await waitFor(() => isRefined(image));
            respond = () => new Promise(() => {});
            image.style.border = '5px solid gray';
            image.src = getScalableURL('#ececec', 200);
            await waitFor(() => !image.hasAttribute(CUTOUT_ATTR));
            await timeout(50);
            expect(requests.length).toBe(1);
        });

        it('should keep the cutouts if the model is not available', async () => {
            respond = async () => ({cutout: null, isModelMissing: true});
            const image = addImage(paleProduct);
            createOrUpdateDynamicTheme({...theme, refineImageCutouts: true}, null, false);
            await waitFor(() => requests.length === 1);
            const id = image.getAttribute(CUTOUT_ATTR);
            expect(id).not.toBeNull();
            const otherImage = addImage(createPNG(['white', 0, 0, 100, 80], ['#eaeaea', 20, 10, 60, 60]));
            await waitForCutouts(otherImage);
            await timeout(100);
            expect(image.getAttribute(CUTOUT_ATTR)).toBe(id);
            expect(requests.length).toBe(1);

            respond = refine;
            createOrUpdateDynamicTheme(theme, null, false);
            createOrUpdateDynamicTheme({...theme, refineImageCutouts: true}, null, false);
            await waitFor(() => [image, otherImage].every(isRefined));
        });

        it('should continue if there is no better cutout for an image', async () => {
            const images: HTMLImageElement[] = [];
            createOrUpdateDynamicTheme({...theme, refineImageCutouts: true}, null, false);
            for (const refinement of [null, {cutout: null, isModelMissing: false}]) {
                respond = async () => refinement;
                images.push(addImage(createPNG(['white', 0, 0, 100, 80], ['#ececec', 20, 10, 60, 60 - images.length])));
                await waitFor(() => requests.length === images.length);
            }
            respond = refine;
            const image = addImage(paleProduct);
            await waitFor(() => isRefined(image));
            expect(images.map(isRefined)).toEqual([false, false]);
            expect(images.every((image) => image.hasAttribute(CUTOUT_ATTR))).toBe(true);
        });

        it('should work after the theme was removed during a request', async () => {
            respond = () => new Promise(() => {});
            const images = [50, 55, 60].map((height) => addImage(createPNG(['white', 0, 0, 100, 80], ['#ececec', 20, 10, 60, height])));
            createOrUpdateDynamicTheme({...theme, refineImageCutouts: true}, null, false);
            await waitFor(() => requests.length === 2);
            removeDynamicTheme();
            respond = refine;
            createOrUpdateDynamicTheme({...theme, refineImageCutouts: true}, null, false);
            await waitFor(() => images.every(isRefined));
        });

        it('should not use the model without the option', async () => {
            const image = addImage(paleProduct);
            createOrUpdateDynamicTheme(theme, null, false);
            await waitForCutouts(image);
            await timeout(100);
            expect(requests.length).toBe(0);
        });

        it('should stop when the option is turned off', async () => {
            let start: () => void;
            const started = new Promise<void>((resolve) => start = resolve);
            respond = async () => {
                await started;
                return await refine();
            };
            const images = [50, 55, 60].map((height) => addImage(createPNG(['white', 0, 0, 100, 80], ['#ececec', 20, 10, 60, height])));
            createOrUpdateDynamicTheme({...theme, refineImageCutouts: true}, null, false);
            await waitForCutouts(...images);
            await waitFor(() => requests.length === 2);
            createOrUpdateDynamicTheme(theme, null, false);
            start!();
            await timeout(200);
            expect(images.map(isRefined)).toEqual([false, false, false]);
            expect(requests.length).toBe(2);
        });

        it('should store both cutouts', async () => {
            const file = tryConvertDataURLToBlobSync(paleProduct);
            const product = createSVG('<rect fill="white" width="100%" height="100%" />', '<rect fill="#ececec" x="20" y="10" width="60" height="60" />');
            const url = `${getEchoURL(product, 'image/svg+xml')}&cors=1&id=${Math.random()}`;
            // As if the image wasn't an SVG, which could be animated
            spyOn(window, 'fetch').and.callFake(async () => new Response(file));
            respond = refine;
            const stored: Record<string, ImageAnalysis> = {};
            const refineInModel = chrome.runtime.sendMessage;
            (chrome.runtime as any).sendMessage = ({type, data}: any, callback: (response: any) => void) => {
                if (type === MessageTypeCStoBG.READ_IMAGE_CACHE) {
                    callback(data.map((key: string) => stored[key] ?? null));
                } else if (type === MessageTypeCStoBG.WRITE_IMAGE_CACHE) {
                    Object.assign(stored, data);
                } else {
                    refineInModel({type, data}, callback);
                }
            };
            const visit = async (refineImageCutouts: boolean) => {
                removeDynamicTheme();
                container.innerHTML = '';
                const image = addImage('');
                image.crossOrigin = 'anonymous';
                image.src = url;
                createOrUpdateDynamicTheme({...theme, refineImageCutouts}, null, false);
                await waitForCutouts(image);
                await waitFor(() => isRefined(image) === refineImageCutouts);
                await timeout(100);
                expect(isRefined(image)).toBe(refineImageCutouts);
            };
            await visit(true);
            // An earlier spec can store its results now
            await waitFor(() => Object.keys(stored).filter((key) => key.startsWith(url)).length === 2);
            await visit(false);
            await visit(true);
            expect(requests.length).toBe(1);
        });
    });
});

describe('IMAGE CACHE', () => {
    const {sendMessage} = chrome.runtime;
    const writtenKeys: string[] = [];
    let foundCount = 0;

    beforeEach(() => {
        writtenKeys.splice(0);
        foundCount = 0;
        (chrome.runtime as any).id = 'test';
        (chrome.runtime as any).sendMessage = async ({type, data}: any, callback: (response: any) => void) => {
            if (type === MessageTypeCStoBG.READ_IMAGE_CACHE) {
                const analyses = await readImageCache(data);
                foundCount += analyses.filter(Boolean).length;
                callback(analyses);
            } else if (type === MessageTypeCStoBG.WRITE_IMAGE_CACHE) {
                await writeImageCache(data);
                writtenKeys.push(...Object.keys(data));
            }
        };
    });

    afterEach(() => {
        delete (chrome.runtime as any).id;
        chrome.runtime.sendMessage = sendMessage;
    });

    const getURL = (svg: string, id: number) => `${getEchoURL(svg, 'image/svg+xml')}&cors=1&id=${id}`;

    it('should use the analysis of an earlier visit', async () => {
        const id = Math.random();
        const visit = async () => {
            const [plot, lightPlot, dataImage] = [getURL(images.plot, id), getURL(images.lightPlot, id), svgToDataURL(images.plot)].map((url) => {
                const image = addImage('');
                image.crossOrigin = 'anonymous';
                image.src = url;
                return image;
            });
            createOrUpdateDynamicTheme(theme, null, false);
            await waitForInk(plot, dataImage);
            expect(plot.getAttribute(INK_ATTR)).toBe('all');
            expect(lightPlot.hasAttribute(INK_ATTR)).toBe(false);
        };
        // Another spec could have analyzed an image just before
        const getWrittenKeys = () => writtenKeys.filter((key) => key.includes(`id=${id}`)).sort();
        await visit();
        await waitFor(() => getWrittenKeys().length === 2);
        expect(getWrittenKeys()).toEqual([getURL(images.lightPlot, id), getURL(images.plot, id)].map((url) => `${url} 100x80`).sort());
        expect(foundCount).toBe(0);

        removeDynamicTheme();
        container.innerHTML = '';
        await visit();
        expect(foundCount).toBe(2);
        await timeout(1100);
        expect(getWrittenKeys().length).toBe(2);
    });

    it('should not mix up images that are replaced during the lookup', async () => {
        const id = Math.random();
        const [url, nextURL] = [getURL(images.plot, id), getURL('<svg xmlns="http://www.w3.org/2000/svg" width="3" height="3" />', id)];
        const image = addImage('');
        image.crossOrigin = 'anonymous';
        image.src = url;
        await waitFor(() => image.complete && image.naturalWidth > 0);
        const {sendMessage} = chrome.runtime;
        (chrome.runtime as any).sendMessage = async (message: any, callback: any) => {
            if (image.src === url) {
                image.src = nextURL;
                await waitFor(() => image.complete && image.currentSrc === nextURL);
            }
            sendMessage(message, callback);
        };
        createOrUpdateDynamicTheme(theme, null, false);
        const keys = [`${url} 100x80`, `${nextURL} 3x3`];
        await waitFor(() => keys.every((key) => writtenKeys.includes(key)));
        const [plot, nextImage] = await readImageCache(keys);
        expect(plot!.ink).not.toBeNull();
        expect(nextImage!.ink).toBeNull();
    });

    it('should not remember an image if its file is unavailable', async () => {
        spyOn(window, 'fetch').and.callFake(async () => new Response('Unavailable', {status: 503}));
        const product = createSVG('<rect fill="white" width="100%" height="100%" />', '<rect fill="red" x="20" y="10" width="60" height="60" />');
        const id = Math.random();
        const urls = [images.plot, product].map((svg) => getURL(svg, id));
        urls.forEach((url) => {
            const image = addImage('');
            image.crossOrigin = 'anonymous';
            image.src = url;
        });
        createOrUpdateDynamicTheme(theme, null, false);
        await waitForInk(container.firstElementChild!);
        await timeout(1100);
        expect(writtenKeys.filter((key) => key.includes(`id=${id}`))).toEqual([`${urls[0]} 100x80`]);
    });

    it('should not analyze images after the theme was removed', async () => {
        const image = addImage('');
        image.crossOrigin = 'anonymous';
        image.src = getURL(images.plot, Math.random());
        const {sendMessage} = chrome.runtime;
        (chrome.runtime as any).sendMessage = (message: any, callback: any) => {
            removeDynamicTheme();
            sendMessage(message, callback);
        };
        createOrUpdateDynamicTheme(theme, null, false);
        await waitFor(() => image.complete);
        await timeout(1500);
        expect(writtenKeys.filter((key) => key.startsWith(image.src))).toEqual([]);
    });

    it('should analyze the image if the background page fails', async () => {
        (chrome.runtime as any).sendMessage = () => {
            throw new Error('Extension context invalidated');
        };
        const image = addImage('');
        image.crossOrigin = 'anonymous';
        image.src = getURL(images.plot, Math.random());
        createOrUpdateDynamicTheme(theme, null, false);
        await waitForInk(image);
        expect(image.getAttribute(INK_ATTR)).toBe('all');
    });
});
