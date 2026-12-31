import '../support/polyfills';
import {DEFAULT_THEME} from '../../../src/defaults';
import type {DynamicThemeFix} from '../../../src/definitions';
import {createOrUpdateDynamicTheme, removeDynamicTheme} from '../../../src/inject/dynamic-theme';
import {getImageDetails} from '../../../src/inject/dynamic-theme/image';
import {resetChromeRuntimeMessageStub, stubBackgroundFetchResponse, stubChromeRuntimeMessage} from '../support/background-stub';
import {getEchoURL} from '../support/echo-client';
import {multiline, timeout, waitForEvent} from '../support/test-utils';

const theme = {
    ...DEFAULT_THEME,
    darkSchemeBackgroundColor: 'black',
    darkSchemeTextColor: 'white',
};
let container: HTMLElement;

beforeEach(() => {
    container = document.body;
    container.innerHTML = '';
});

afterEach(() => {
    removeDynamicTheme();
    container.innerHTML = '';
});

function svgToDataURL(svg: string) {
    return `data:image/svg+xml;base64,${btoa(svg)}`;
}

function crossOriginImageURL(svg: string) {
    const url = getEchoURL(svg, 'image/svg+xml');
    stubBackgroundFetchResponse(url, svgToDataURL(svg));
    return url;
}

function getSVGImageCSS(svg: string, width: number, height: number, selector: string) {
    return multiline(
        `${selector} {`,
        `    background-image: url("${svgToDataURL(svg)}");`,
        '    background-position: center;',
        '    background-repeat: no-repeat;',
        '    background-size: cover;',
        '    display: inline-block;',
        `    height: ${height}px;`,
        `    width: ${width}px;`,
        '}',
    );
}

const images = {
    darkIcon: multiline(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" width="8" height="8">',
        '    <rect fill="black" width="100%" height="100%" />',
        '    <rect fill="#444" width="50%" height="50%" />',
        '</svg>',
    ),
    lightIcon: multiline(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" width="8" height="8">',
        '    <rect fill="white" width="100%" height="100%" />',
        '    <rect fill="#aaa" width="50%" height="50%" />',
        '</svg>',
    ),
    darkTransparentIcon: multiline(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" width="8" height="8">',
        '    <circle fill="black" cx="4" cy="4" r="3" />',
        '</svg>',
    ),
    lightTransparentIcon: multiline(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" width="8" height="8">',
        '    <circle fill="white" cx="4" cy="4" r="3" />',
        '</svg>',
    ),
    viewBoxOnlyIcon: multiline(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8">',
        '    <circle fill="black" cx="4" cy="4" r="3" />',
        '</svg>',
    ),
    viewBoxOnlyStrokeIcon: multiline(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" stroke="black" stroke-width="1">',
        '    <circle fill="none" cx="4" cy="4" r="3" />',
        '</svg>',
    ),
    largeDarkImage: multiline(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" width="1024" height="1024">',
        '    <rect fill="black" width="100%" height="100%" />',
        '    <rect fill="#444" width="50%" height="50%" />',
        '</svg>',
    ),
    largeLightImage: multiline(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8" width="1024" height="1024">',
        '    <rect fill="white" width="100%" height="100%" />',
        '    <rect fill="#aaa" width="50%" height="50%" />',
        '</svg>',
    ),
};

async function urlToImage(url: string) {
    return new Promise<HTMLImageElement>((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = () => reject(`Unable to load image ${url}`);
        image.src = url;
    });
}

async function getBgImageInfo(bgImageValue: string) {
    const bgImageURL = bgImageValue.match(/^url\("(.*)"\)$/)![1];
    const image = await urlToImage(bgImageURL);

    const width = 8;
    const height = 8;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0, width, height);

    const d = context.getImageData(0, 0, width, height).data;
    let lightPixels = 0;
    let darkPixels = 0;
    let opaquePixels = 0;
    for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
            const i = 4 * (x + width * y);
            const r = d[i + 0];
            const g = d[i + 1];
            const b = d[i + 2];
            const a = d[i + 3];
            if (a > 127) {
                opaquePixels++;
                const lightness = (r + g + b) / 3 / 255;
                if (lightness > 0.7) {
                    lightPixels++;
                } else if (lightness < 0.3) {
                    darkPixels++;
                }
            }
        }
    }
    return {
        lightness: lightPixels / opaquePixels,
        darkness: darkPixels / opaquePixels,
    };
}

describe('IMAGE ANALYSIS', () => {
    it('should analyze dark icon', async () => {
        const details = await getImageDetails(svgToDataURL(images.darkIcon));
        expect(details.width).toBe(8);
        expect(details.height).toBe(8);
        expect(details.isDark).toBe(true);
        expect(details.isLight).toBe(false);
        expect(details.isTransparent).toBe(false);
        expect(details.isLarge).toBe(false);
    });

    it('should analyze light icon', async () => {
        const details = await getImageDetails(svgToDataURL(images.lightIcon));
        expect(details.width).toBe(8);
        expect(details.height).toBe(8);
        expect(details.isDark).toBe(false);
        expect(details.isLight).toBe(true);
        expect(details.isTransparent).toBe(false);
        expect(details.isLarge).toBe(false);
    });

    it('should analyze dark transparent icon', async () => {
        const details = await getImageDetails(svgToDataURL(images.darkTransparentIcon));
        expect(details.width).toBe(8);
        expect(details.height).toBe(8);
        expect(details.isDark).toBe(true);
        expect(details.isLight).toBe(false);
        expect(details.isTransparent).toBe(true);
        expect(details.isLarge).toBe(false);
    });

    it('should use viewBox size for SVG without width and height', async () => {
        const details = await getImageDetails(svgToDataURL(images.viewBoxOnlyIcon));
        expect(details.useViewBox).toBe(true);
        expect(details.width).toBe(8);
        expect(details.height).toBe(8);
    });

    it('should use viewBox size for SVG with XML declaration', async () => {
        const details = await getImageDetails(svgToDataURL(`<?xml version="1.0" encoding="UTF-8"?>\n${images.viewBoxOnlyIcon}`));
        expect(details.useViewBox).toBe(true);
        expect(details.width).toBe(8);
        expect(details.height).toBe(8);
    });

    it('should use viewBox size for SVG with leading comment', async () => {
        const details = await getImageDetails(svgToDataURL(`<!-- icon -->\n${images.viewBoxOnlyIcon}`));
        expect(details.useViewBox).toBe(true);
        expect(details.width).toBe(8);
        expect(details.height).toBe(8);
    });

    it('should use viewBox size for SVG with leading whitespace', async () => {
        const details = await getImageDetails(svgToDataURL(`\n${images.viewBoxOnlyIcon}`));
        expect(details.useViewBox).toBe(true);
        expect(details.width).toBe(8);
        expect(details.height).toBe(8);
    });

    it('should use viewBox size for SVG with stroke-width on root element', async () => {
        const details = await getImageDetails(svgToDataURL(images.viewBoxOnlyStrokeIcon));
        expect(details.useViewBox).toBe(true);
        expect(details.width).toBe(8);
        expect(details.height).toBe(8);
    });

    it('should not use viewBox size for SVG with width and height', async () => {
        const details = await getImageDetails(svgToDataURL(images.darkTransparentIcon));
        expect(details.useViewBox).toBe(false);
    });

    it('should not analyze large image', async () => {
        const details = await getImageDetails(svgToDataURL(images.largeDarkImage));
        expect(details.width).toBe(1024);
        expect(details.height).toBe(1024);
        expect(details.isLarge).toBe(true);
    });

    it('should invert dark icons', async () => {
        container.innerHTML = multiline(
            '<style>',
            getSVGImageCSS(images.darkTransparentIcon, 16, 16, 'i'),
            '</style>',
            '<h1>Dark icon <i></i></h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        await waitForEvent('__darkreader__test__asyncQueueComplete');
        await timeout(500);
        const bgImageValue = getComputedStyle(container.querySelector('i')!).backgroundImage;
        const info = await getBgImageInfo(bgImageValue);
        expect(info.darkness).toBe(0);
        expect(info.lightness).toBe(1);
    });

    it('should not invert light icons', async () => {
        container.innerHTML = multiline(
            '<style>',
            getSVGImageCSS(images.lightTransparentIcon, 16, 16, 'i'),
            '</style>',
            '<h1>Light icon <i></i></h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        const bgImageValue = getComputedStyle(container.querySelector('i')!).backgroundImage;
        const info = await getBgImageInfo(bgImageValue);
        expect(info.darkness).toBe(0);
        expect(info.lightness).toBe(1);
    });

    it('should not invert dark backgrounds', async () => {
        container.innerHTML = multiline(
            '<style>',
            getSVGImageCSS(images.largeDarkImage, 320, 320, 'h1'),
            '</style>',
            '<h1>Dark background</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        const bgImageValue = getComputedStyle(container.querySelector('h1')!).backgroundImage;
        const info = await getBgImageInfo(bgImageValue);
        expect(info.darkness).toBe(1);
        expect(info.lightness).toBe(0);
    });

    it('should hide light backgrounds', async () => {
        container.innerHTML = multiline(
            '<style>',
            getSVGImageCSS(images.largeLightImage, 320, 320, 'h1'),
            '</style>',
            '<h1>Light background</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        await waitForEvent('__darkreader__test__asyncQueueComplete');
        const bgImageValue = getComputedStyle(container.querySelector('h1')!).backgroundImage;
        expect(bgImageValue).toBe('none');
    });

    it('should ignore image analysis', async () => {
        container.innerHTML = multiline(
            '<style>',
            getSVGImageCSS(images.darkTransparentIcon, 16, 16, 'i'),
            '</style>',
            '<h1>Dark icon <i></i></h1>',
        );
        const fixes: DynamicThemeFix[] = [{
            url: ['*'],
            invert: [''],
            css: '',
            ignoreInlineStyle: ['.'],
            ignoreImageAnalysis: ['*'],
            ignoreCSSUrl: [],
            disableStyleSheetsProxy: false,
            disableCustomElementRegistryProxy: false,
        }];
        createOrUpdateDynamicTheme(theme, fixes, false);
        const backgroundImage = getComputedStyle(container.querySelector('i')!).backgroundImage;
        expect(backgroundImage).toContain('data:');
    });

    it('should analyze images when their selectors are not ignored anymore', async () => {
        container.innerHTML = multiline(
            '<style>',
            getSVGImageCSS(images.darkTransparentIcon, 16, 16, 'i'),
            '</style>',
            '<h1>Dark icon <i></i></h1>',
        );
        const fixes: DynamicThemeFix = {
            url: ['*'],
            invert: [''],
            css: '',
            ignoreInlineStyle: ['.'],
            ignoreImageAnalysis: ['*'],
            ignoreCSSUrl: [],
            disableStyleSheetsProxy: false,
            disableCustomElementRegistryProxy: false,
        };
        createOrUpdateDynamicTheme(theme, [fixes], false);
        const icon = container.querySelector('i')!;
        expect(getComputedStyle(icon).backgroundImage).toContain('data:');

        createOrUpdateDynamicTheme(theme, [{...fixes, ignoreImageAnalysis: []}], false);
        for (let i = 0; i < 40 && getComputedStyle(icon).backgroundImage.includes('data:'); i++) {
            await timeout(50);
        }
        const info = await getBgImageInfo(getComputedStyle(icon).backgroundImage);
        expect(info.darkness).toBe(0);
        expect(info.lightness).toBe(1);
    });

    it('should only change gradients if the correction of icons and backdrops is off', async () => {
        container.innerHTML = multiline(
            '<style>',
            getSVGImageCSS(images.darkTransparentIcon, 16, 16, 'i'),
            `    h1 { background-image: url('data:image/svg+xml;utf8,${images.largeLightImage.replaceAll('\n', '')}'), linear-gradient(red, white); }`,
            '</style>',
            '<h1>Dark icon <i></i></h1>',
        );
        const icon = container.querySelector('i')!;
        const heading = container.querySelector('h1')!;
        const iconImage = getComputedStyle(icon).backgroundImage;
        const [headingImage] = getComputedStyle(heading).backgroundImage.split(', linear-gradient');
        const isIconChanged = () => getComputedStyle(icon).backgroundImage !== iconImage;

        createOrUpdateDynamicTheme({...theme, correctIconsAndBackdrops: false}, null, false);
        await timeout(100);
        expect(isIconChanged()).toBeFalse();
        expect(getComputedStyle(heading).backgroundImage).toBe(`${headingImage}, linear-gradient(rgb(204, 0, 0), rgb(0, 0, 0))`);

        createOrUpdateDynamicTheme(theme, null, false);
        for (let i = 0; i < 40 && !isIconChanged(); i++) {
            await timeout(50);
        }
        const info = await getBgImageInfo(getComputedStyle(icon).backgroundImage);
        expect(info.lightness).toBe(1);

        createOrUpdateDynamicTheme({...theme, correctIconsAndBackdrops: false}, null, false);
        expect(isIconChanged()).toBeFalse();
    });

    it('should resolve URLs in inline styles against the document', async () => {
        const base = document.createElement('base');
        base.href = '/nested/';
        document.head.append(base);
        document.body.style.backgroundImage = 'url("icon.svg")';
        const backgroundImage = getComputedStyle(document.body).backgroundImage;
        try {
            expect(backgroundImage).toContain('/nested/icon.svg');
            createOrUpdateDynamicTheme({...theme, correctIconsAndBackdrops: false}, null, false);
            expect(getComputedStyle(document.body).backgroundImage).toBe(backgroundImage);
        } finally {
            removeDynamicTheme();
            document.body.removeAttribute('style');
            base.remove();
        }
    });

    it('should correct icons in variables again after the correction was off', async () => {
        const icon = svgToDataURL(images.darkTransparentIcon);
        container.innerHTML = multiline(
            '<style>',
            `    :root { --icon: url("${icon}"); }`,
            '    i { background-image: var(--icon); }',
            '</style>',
            `<i style='--icon: url("${icon}")'></i>`,
        );
        const element = container.querySelector('i')!;
        const waitForCorrection = async () => {
            for (let i = 0; i < 40 && !getComputedStyle(element).backgroundImage.includes('blob:'); i++) {
                await timeout(50);
            }
            expect(getComputedStyle(element).backgroundImage).toContain('blob:');
        };
        createOrUpdateDynamicTheme(theme, null, false);
        await waitForCorrection();

        createOrUpdateDynamicTheme({...theme, correctIconsAndBackdrops: false}, null, false);
        expect(getComputedStyle(element).backgroundImage).toContain(icon);

        createOrUpdateDynamicTheme(theme, null, false);
        await waitForCorrection();
    });

    it('should handle background-image with URL and gradient', async () => {
        container.innerHTML = multiline(
            '<style>',
            `    h1 { background-image: url("${svgToDataURL(images.lightIcon)}"), linear-gradient(red, white);`,
            '</style>',
            '<h1>Weird color <strong>Power</strong>!</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        await waitForEvent('__darkreader__test__asyncQueueComplete');
        expect(getComputedStyle(container.querySelector('h1')!).backgroundImage).toMatch(/^url\("blob:.*"\), linear-gradient\(rgb\(204, 0, 0\), rgb\(0, 0, 0\)\)$/);
    });

    it('should handle background-image with non-base64 data URL', async () => {
        container.innerHTML = multiline(
            '<style>',
            `    h1 { background-image: url('data:image/svg+xml,<svg xmlns="http://www.w3.org/2000/svg" width="6" height="3">%3Cpath%20d%3D%22m0%202.5%20l2%20-1.5%20l1%200%20l2%201.5%20l1%200%22%20stroke%3D%22%23d11%22%20fill%3D%22none%22%20stroke-width%3D%22.7%22%2F%3E</svg>');`,
            '</style>',
            '<h1>Weird color <strong>Power</strong>!</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        await waitForEvent('__darkreader__test__asyncQueueComplete');
        expect(getComputedStyle(container.querySelector('h1')!).backgroundImage).toMatch(/^url\("blob:.*"\)$/);
    });

    it('should let images of the same origin come from the HTTP cache', async () => {
        const url = `${location.origin}/icon.svg`;
        const fetchSpy = spyOn(window, 'fetch').and.callFake(async () => new Response(images.darkIcon, {headers: {'Content-Type': 'image/svg+xml'}}));
        const details = await getImageDetails(url);
        expect(details.isDark).toBe(true);
        expect(fetchSpy.calls.count()).toBe(1);
        expect(fetchSpy.calls.argsFor(0)[0]).toBe(url);
        expect(fetchSpy.calls.argsFor(0)[1]!.cache).toBe('default');
    });

    it('should not fetch an SVG that is in the style already', async () => {
        const fetchSpy = spyOn(window, 'fetch').and.callThrough();
        const svg = '<svg xmlns=%22http://www.w3.org/2000/svg%22 width=%228%22 height=%228%22><rect width=%228%22 height=%228%22 fill=%22%23222%22/></svg>';
        const details = await getImageDetails(`data:image/svg+xml;utf8,${svg}`);
        expect(details.isDark).toBe(true);
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    it('should handle background-image with URL and gradient (revered)', async () => {
        container.innerHTML = multiline(
            '<style>',
            `    h1 { background-image: linear-gradient(red, white), url("${svgToDataURL(images.lightIcon)}");`,
            '</style>',
            '<h1>Weird color <strong>Power</strong>!</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        await waitForEvent('__darkreader__test__asyncQueueComplete');
        await timeout(500);
        expect(getComputedStyle(container.querySelector('h1')!).backgroundImage).toMatch(/^linear-gradient\(rgb\(204, 0, 0\), rgb\(0, 0, 0\)\), url\("blob:.*"\)$/);
    });

    it('should analyze image when its selector appears after style updates', async () => {
        container.innerHTML = multiline(
            '<style class="test-image-style">',
            getSVGImageCSS(images.darkTransparentIcon, 16, 16, 'i.icon'),
            '</style>',
            '<h1>Dark icon</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        const sheet = container.querySelector<HTMLStyleElement>('.test-image-style')!.sheet!;
        for (let i = 0; i < 3; i++) {
            sheet.insertRule(`.update-${i} { color: red }`, sheet.cssRules.length);
            await timeout(0);
        }
        const icon = document.createElement('i');
        icon.classList.add('icon');
        container.querySelector('h1')!.append(icon);
        await waitForEvent('__darkreader__test__asyncQueueComplete');
        await timeout(500);
        const bgImageValue = getComputedStyle(container.querySelector('i')!).backgroundImage;
        const info = await getBgImageInfo(bgImageValue);
        expect(info.darkness).toBe(0);
        expect(info.lightness).toBe(1);
    });

    it('should analyze image when its selector appears in one of many added siblings', async () => {
        container.innerHTML = multiline(
            '<style>',
            getSVGImageCSS(images.darkTransparentIcon, 16, 16, 'i.icon'),
            '</style>',
            '<div class="list"></div>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        await timeout(0);
        container.querySelector('.list')!.innerHTML = multiline(
            '<p>One</p>',
            '<p>Two <i class="icon"></i></p>',
            '<p>Three</p>',
        );
        await waitForEvent('__darkreader__test__asyncQueueComplete');
        await timeout(500);
        const bgImageValue = getComputedStyle(container.querySelector('i')!).backgroundImage;
        const info = await getBgImageInfo(bgImageValue);
        expect(info.darkness).toBe(0);
        expect(info.lightness).toBe(1);
    });

    it('should analyze image when siblings added next to a lot of content make its parent match', async () => {
        container.innerHTML = multiline(
            '<style>',
            getSVGImageCSS(images.darkTransparentIcon, 16, 16, '.list:has(.new)'),
            '</style>',
            `<div class="list">${'<p>Old</p>'.repeat(40)}</div>`,
        );
        createOrUpdateDynamicTheme(theme, null, false);
        await timeout(0);
        container.querySelector('.list')!.insertAdjacentHTML('beforeend', '<p class="new">New</p><p class="new">New</p>');
        await waitForEvent('__darkreader__test__asyncQueueComplete');
        await timeout(500);
        const bgImageValue = getComputedStyle(container.querySelector('.list')!).backgroundImage;
        const info = await getBgImageInfo(bgImageValue);
        expect(info.darkness).toBe(0);
        expect(info.lightness).toBe(1);
    });

    it('should regenerate images on color changes without fixes', async () => {
        container.innerHTML = multiline(
            '<style>',
            getSVGImageCSS(images.lightIcon, 16, 16, 'i'),
            '</style>',
            '<h1>Light icon <i></i></h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        await waitForEvent('__darkreader__test__asyncQueueComplete');
        const prevBgImage = getComputedStyle(container.querySelector('i')!).backgroundImage;
        expect(prevBgImage).toMatch(/^url\("blob:.*"\)$/);

        createOrUpdateDynamicTheme({...theme, brightness: 50}, null, false);
        await waitForEvent('__darkreader__test__asyncQueueComplete');
        const bgImage = getComputedStyle(container.querySelector('i')!).backgroundImage;
        expect(bgImage).toMatch(/^url\("blob:.*"\)$/);
        expect(bgImage).not.toBe(prevBgImage);
    });

    it('should handle background-image with empty URLs', async () => {
        container.innerHTML = multiline(
            '<style>',
            `    h1 { background-image: url(''), url(''), url("${svgToDataURL(images.lightIcon)}");`,
            '</style>',
            '<h1>Weird color <strong>Power</strong>!</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        await waitForEvent('__darkreader__test__asyncQueueComplete');
        expect(getComputedStyle(container.querySelector('h1')!).backgroundImage).toMatch(/^url\(""\), url\(""\), url\("blob:.*"\)$/);
    });

    it('should keep images that can not be converted next to gradients', async () => {
        const nativeFetch = window.fetch;
        spyOn(window, 'fetch').and.callFake((url, options) => {
            return String(url).startsWith('data:') ? Promise.reject(new Error('Not allowed')) : nativeFetch(url, options);
        });
        const svg = '<svg xmlns=\\"http://www.w3.org/2000/svg\\" width=\\"8\\" height=\\"8\\"><rect width=\\"8\\" height=\\"8\\" fill=\\"red\\"/></svg>';
        container.innerHTML = multiline(
            '<style>',
            `    h1 { background-image: url("data:image/svg+xml;utf8,${svg}"), linear-gradient(white, white); }`,
            '</style>',
            '<h1>Icon <strong>and gradient</strong>!</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        await timeout(100);
        const {backgroundImage} = getComputedStyle(container.querySelector('h1')!);
        expect(backgroundImage).toMatch(/^url\("data:image\/svg.*"\), linear-gradient\(rgb\(0, 0, 0\), rgb\(0, 0, 0\)\)$/);
    });

    it('should not load the page for references to its elements', async () => {
        const fetchSpy = spyOn(window, 'fetch').and.callThrough();
        container.innerHTML = multiline(
            '<svg width="0" height="0"><filter id="tint"><feOffset dx="0" /></filter></svg>',
            '<style>',
            '    :root { --tint: url(#tint); }',
            '    h1 { filter: var(--tint); }',
            '</style>',
            '<h1>Tinted <strong>heading</strong>!</h1>',
        );
        createOrUpdateDynamicTheme(theme, null, false);
        await timeout(100);
        expect(getComputedStyle(container.querySelector('h1')!).filter).toBe('url("#tint")');
        expect(fetchSpy).not.toHaveBeenCalled();
    });

    describe('cross-origin images', () => {
        let darkURL: string;
        let lightURL: string;

        beforeEach(() => {
            stubChromeRuntimeMessage();
            darkURL = crossOriginImageURL(images.darkTransparentIcon);
            lightURL = crossOriginImageURL(images.lightTransparentIcon);
        });
        afterEach(() => resetChromeRuntimeMessageStub());

        it('should apply filters to dark icons', async () => {
            container.innerHTML = multiline(
                '<style>',
                '    i {',
                `        background-image: url("${darkURL}");`,
                '        background-repeat: no-repeat;',
                '        background-size: 16px;',
                '        display: inline-block;',
                '        width: 16px;',
                '        height: 16px;',
                '    }',
                '</style>',
                '<h1>Icon <i></i></h1>',
            );
            createOrUpdateDynamicTheme(theme, null, false);
            await waitForEvent('__darkreader__test__asyncQueueComplete');
            const filter = getComputedStyle(container.querySelector('i')!).filter;
            expect(filter).toBe('invert(1) hue-rotate(180deg) contrast(0.9)');
        });

        it('should remove filters when the correction of icons and backdrops is turned off', async () => {
            container.innerHTML = multiline(
                '<style>',
                `    :root { --icon: url("${darkURL}"); }`,
                `    i { background: url("${darkURL}") no-repeat; }`,
                '    b { background: var(--icon) no-repeat; }',
                '</style>',
                '<h1>Icons <i></i> <b></b></h1>',
            );
            const getFilters = () => ['i', 'b'].map((selector) => getComputedStyle(container.querySelector(selector)!).filter);
            const waitForFilters = async () => {
                for (let i = 0; i < 40 && getFilters().includes('none'); i++) {
                    await timeout(50);
                }
                expect(getFilters()).not.toContain('none');
            };
            createOrUpdateDynamicTheme(theme, null, false);
            await waitForFilters();

            createOrUpdateDynamicTheme({...theme, correctIconsAndBackdrops: false}, null, false);
            await timeout(100);
            expect(getFilters()).toEqual(['none', 'none']);

            createOrUpdateDynamicTheme(theme, null, false);
            await waitForFilters();
        });

        it('should not apply filters to light icons', async () => {
            container.innerHTML = multiline(
                '<style>',
                '    i {',
                `        background-image: url("${lightURL}");`,
                '        background-repeat: no-repeat;',
                '        background-size: 16px;',
                '        display: inline-block;',
                '        width: 16px;',
                '        height: 16px;',
                '    }',
                '</style>',
                '<h1>Icon <i></i></h1>',
            );
            createOrUpdateDynamicTheme(theme, null, false);
            await waitForEvent('__darkreader__test__asyncQueueComplete');
            const filter = getComputedStyle(container.querySelector('i')!).filter;
            expect(filter).toBe('none');
        });

        it('should handle icons in @media correctly', async () => {
            container.innerHTML = multiline(
                '<style>',
                '    i {',
                `        background-image: url("${darkURL}");`,
                '        background-repeat: no-repeat;',
                '        background-size: 16px;',
                '        display: inline-block;',
                '        width: 16px;',
                '        height: 16px;',
                '    }',
                '    @media (forced-colors: active) {',
                '        i {',
                `            background-image: url("${lightURL}");`,
                '        }',
                '    }',
                '</style>',
                '<h1>Icon <i></i></h1>',
            );
            createOrUpdateDynamicTheme(theme, null, false);
            await waitForEvent('__darkreader__test__asyncQueueComplete');
            const filter = getComputedStyle(container.querySelector('i')!).filter;
            expect(filter).toBe('invert(1) hue-rotate(180deg) contrast(0.9)');
        });
    });
});
