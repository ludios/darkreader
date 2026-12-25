import type {ImageDetails} from '../../../src/inject/dynamic-theme/image';

const storage = new Map<string, string>();

beforeEach(() => {
    storage.clear();
    jest.useFakeTimers();
    (globalThis as any).sessionStorage = {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => storage.set(key, value),
    };
});

afterEach(() => {
    jest.useRealTimers();
    delete (globalThis as any).sessionStorage;
});

async function visitPage(urls: string[]) {
    // Each page has its own instance of the module
    jest.resetModules();
    const {readImageDetailsCache, writeImageDetailsCache} = await import('../../../src/inject/cache');
    const missing = urls.filter((url) => !readImageDetailsCache(url));
    missing.forEach((url) => writeImageDetailsCache(url, {src: url} as ImageDetails));
    jest.runAllTimers();
    return missing;
}

test('Image details are kept while visiting pages with other images', async () => {
    const [a, b, c] = ['a', 'b', 'c'].map((name) => `https://example.com/${name}.png`);
    expect(await visitPage([a, b])).toEqual([a, b]);
    expect(await visitPage([a, c])).toEqual([c]);
    expect(await visitPage([a, b, c])).toEqual([]);
});
