import {IMAGE_ANALYSIS_VERSION} from '../inject/dynamic-theme/image-analysis';
import type {Cutout, ImageAnalysis} from '../inject/dynamic-theme/image-analysis';
import type {InkDetails} from '../inject/dynamic-theme/ink-analysis';

import {logWarn} from './utils/log';

// Remembers what the analysis has found in the images of all pages. This is a hash table: most images have
// nothing to remember, so each record of the database is a bucket with several images.

const DATABASE_NAME = 'image-analysis-v';
const STORE_NAME = 'buckets';
const MAX_IMAGES_COUNT = 500000;
const MAX_BUCKET_SIZE = 8;
const BUCKETS_COUNT = MAX_IMAGES_COUNT / MAX_BUCKET_SIZE;

interface StoredCutout extends Omit<Cutout, 'backgroundURL' | 'labelsURL'> {
    background: Uint8Array;
    labels: Uint8Array | null;
}

// It's null if nothing was found
type StoredAnalysis = {ink?: InkDetails; cutout?: StoredCutout} | null;

// The keys are hashes, the oldest image comes first
type Bucket = Map<number, StoredAnalysis>;

const MASK_URL_PREFIX = 'data:image/png;base64,';

function decodeMask(url: string) {
    return Uint8Array.from(atob(url.slice(MASK_URL_PREFIX.length)), (char) => char.charCodeAt(0));
}

function encodeMask(mask: Uint8Array) {
    return `${MASK_URL_PREFIX}${btoa(String.fromCharCode(...mask))}`;
}

function pack({ink, cutout}: ImageAnalysis): StoredAnalysis {
    if (cutout) {
        const {backgroundURL, labelsURL, ...rest} = cutout;
        return {cutout: {...rest, background: decodeMask(backgroundURL), labels: labelsURL ? decodeMask(labelsURL) : null}};
    }
    return ink ? {ink} : null;
}

function unpack(analysis: StoredAnalysis): ImageAnalysis {
    if (analysis?.cutout) {
        const {background, labels, ...rest} = analysis.cutout;
        return {ink: null, cutout: {...rest, backgroundURL: encodeMask(background), labelsURL: labels ? encodeMask(labels) : null}};
    }
    return {ink: analysis?.ink ?? null, cutout: null};
}

function getResult<T>(request: IDBRequest<T>) {
    return new Promise<T>((resolve, reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

let connection: Promise<IDBDatabase> | null = null;

export function connectToImageCache(): Promise<IDBDatabase> {
    if (!connection) {
        const request = indexedDB.open(`${DATABASE_NAME}${IMAGE_ANALYSIS_VERSION}`);
        request.onupgradeneeded = () => {
            request.result.createObjectStore(STORE_NAME);
            // Takes milliseconds, while emptying a full database takes seconds
            for (let version = 1; version < IMAGE_ANALYSIS_VERSION; version++) {
                indexedDB.deleteDatabase(`${DATABASE_NAME}${version}`);
            }
        };
        connection = getResult(request);
        connection.then((database) => database.onclose = () => connection = null, () => connection = null);
    }
    return connection;
}

// Shorter than a URL, and doesn't tell which pages were visited
async function getHash(key: string) {
    const digest = new DataView(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key)));
    // A number can hold integers of 53 bits
    return digest.getUint32(0) * 2 ** 21 + (digest.getUint32(4) >>> 11);
}

function getBucket(store: IDBObjectStore, id: number) {
    return getResult<Bucket | undefined>(store.get(id));
}

/** Returns null for the images that aren't known */
export async function readImageCache(keys: string[]): Promise<Array<ImageAnalysis | null>> {
    try {
        const [database, ...hashes] = await Promise.all([connectToImageCache(), ...keys.map(getHash)]);
        const store = database.transaction(STORE_NAME).objectStore(STORE_NAME);
        return await Promise.all(hashes.map(async (hash) => {
            const analysis = (await getBucket(store, hash % BUCKETS_COUNT))?.get(hash);
            return analysis === undefined ? null : unpack(analysis);
        }));
    } catch (err) {
        logWarn('Unable to read the image cache', err);
        return keys.map(() => null);
    }
}

export async function writeImageCache(analyses: Record<string, ImageAnalysis>): Promise<void> {
    try {
        const additions = new Map<number, Bucket>();
        await Promise.all(Object.entries(analyses).map(async ([key, analysis]) => {
            const hash = await getHash(key);
            const id = hash % BUCKETS_COUNT;
            additions.set(id, (additions.get(id) ?? new Map()).set(hash, pack(analysis)));
        }));
        const store = (await connectToImageCache()).transaction(STORE_NAME, 'readwrite', {durability: 'relaxed'}).objectStore(STORE_NAME);
        await Promise.all(Array.from(additions, async ([id, added]) => {
            const known = Array.from(await getBucket(store, id) ?? []).filter(([hash]) => !added.has(hash));
            store.put(new Map([...known, ...added].slice(-MAX_BUCKET_SIZE)), id);
        }));
    } catch (err) {
        logWarn('Unable to write to the image cache', err);
    }
}
