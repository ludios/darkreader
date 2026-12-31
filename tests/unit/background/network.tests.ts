import {createFileLoader} from '../../../src/background/utils/network';

const originalFetch = globalThis.fetch;
const originalChrome = (globalThis as any).chrome;
let requestsCount: number;

beforeEach(() => {
    requestsCount = 0;
    globalThis.fetch = async (url) => {
        requestsCount++;
        const isFound = !String(url).includes('missing');
        return new Response(`${requestsCount}`, {status: isFound ? 200 : 404, headers: {'Content-Type': 'text/css'}});
    };
    (globalThis as any).chrome = {alarms: {create: () => {}, onAlarm: {addListener: () => {}}}};
});

afterEach(() => {
    globalThis.fetch = originalFetch;
    (globalThis as any).chrome = originalChrome;
});

const url = 'https://cdn.example.com/style.css';

function createLoad(origin: string) {
    const loader = createFileLoader();
    return (url: string, isPrivate: boolean) => loader.get({url, origin, responseType: 'text', mimeType: 'text/css', forceCache: !isPrivate});
}

it('should only remember the files of normal windows', async () => {
    const load = createLoad('https://a.example.com');
    expect(await load(url, false)).toEqual({data: '1'});
    expect(await load(url, false)).toEqual({data: '1'});
    expect(await load(url, true)).toEqual({data: '2'});
    expect(await load(url, true)).toEqual({data: '3'});
    expect(await load(url, false)).toEqual({data: '1'});
});

it('should not share requests between private and normal windows', async () => {
    const load = createLoad('https://b.example.com');
    const responses = await Promise.all([load(url, false), load(url, true), load(url, false), load(url, true)]);
    expect(responses).toEqual([{data: '1'}, {data: '2'}, {data: '1'}, {data: '2'}]);
});

it('should count failures in private windows separately', async () => {
    const load = createLoad('https://c.example.com');
    for (let i = 0; i < 16; i++) {
        await load(`https://cdn.example.com/missing-${i}.css`, true);
    }
    expect((await load(url, true)).error?.message).toMatch(/^Too many failed requests/);
    expect((await load(url, false)).error).toBeUndefined();
});
