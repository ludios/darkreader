import {createAsyncTasksQueue} from '../../../src/utils/throttle';

const frames = new Map<number, FrameRequestCallback>();
let nextFrameId = 1;

beforeEach(() => {
    frames.clear();
    globalThis.requestAnimationFrame = (callback) => {
        frames.set(nextFrameId, callback);
        return nextFrameId++;
    };
    globalThis.cancelAnimationFrame = (id) => frames.delete(id);
    // The queue dispatches an event for the Karma tests after each frame
    globalThis.document = {dispatchEvent: () => true} as any;
});

afterEach(() => {
    delete (globalThis as any).requestAnimationFrame;
    delete (globalThis as any).cancelAnimationFrame;
    delete (globalThis as any).document;
});

function runFrame() {
    const callbacks = Array.from(frames.values());
    frames.clear();
    callbacks.forEach((callback) => callback(0));
}

test('Async tasks queue runs the tasks added before a frame in that frame', () => {
    const queue = createAsyncTasksQueue();
    const log: string[] = [];
    queue.add(() => log.push('a'));
    queue.add(() => log.push('b'));
    expect(frames.size).toBe(1);
    runFrame();
    expect(log).toEqual(['a', 'b']);
    expect(frames.size).toBe(0);
});

test('Async tasks queue keeps running tasks after one throws', () => {
    const queue = createAsyncTasksQueue();
    const log: string[] = [];
    queue.add(() => log.push('a'));
    queue.add(() => {
        throw new Error('boom');
    });
    queue.add(() => log.push('c'));
    jest.useFakeTimers();
    runFrame();
    expect(log).toEqual(['a', 'c']);
    expect(frames.size).toBe(0);
    expect(() => jest.runAllTimers()).toThrow('boom');
    jest.useRealTimers();

    queue.add(() => log.push('d'));
    runFrame();
    expect(log).toEqual(['a', 'c', 'd']);
});
