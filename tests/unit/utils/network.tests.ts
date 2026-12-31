import {loadAsText, shouldIgnoreCors} from '../../../src/utils/network';

const originalFetch = globalThis.fetch;

beforeEach(() => {
    // Hosts aren't checked in tests
    (globalThis as any).__TEST__ = false;
});

afterEach(() => {
    (globalThis as any).__TEST__ = true;
    globalThis.fetch = originalFetch;
});

it('should not load from hosts of the local network', () => {
    expect(shouldIgnoreCors(new URL('https://router/'))).toBe(true);
    expect(shouldIgnoreCors(new URL('https://router../'))).toBe(true);
    expect(shouldIgnoreCors(new URL('https://192.168.0.1/'))).toBe(true);
    expect(shouldIgnoreCors(new URL('https://cdn.example.com/'))).toBe(false);
});

it('should only check the hosts of redirects to other origins', async () => {
    const load = async (redirectURL: string) => {
        globalThis.fetch = async (_, options) => {
            const response = new Response('h1 {}', {headers: {'Content-Type': 'text/css'}});
            const properties = options?.redirect === 'manual' ? {type: 'opaqueredirect'} : {redirected: true, url: redirectURL};
            Object.entries(properties).forEach(([key, value]) => Object.defineProperty(response, key, {value}));
            return response;
        };
        return await loadAsText('https://wiki/style.css', 'text/css', 'https://wiki');
    };
    expect(await load('https://wiki/style.v2.css')).toBe('h1 {}');
    await expect(load('https://router/style.css')).rejects.toThrow('Cross-origin limit reached');
});
