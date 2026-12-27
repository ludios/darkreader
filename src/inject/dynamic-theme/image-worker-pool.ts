import AsyncQueue from '../../utils/async-queue';
import {getDuration} from '../../utils/time';

import {analyzeImage} from './image-analysis';
import type {ImageAnalysis, ImageAnalysisRequest} from './image-analysis';
// @ts-expect-error The build puts the code here, see tasks/rollup-plugin-source.js
import workerSource from './image-worker?source';

interface Task {
    request: ImageAnalysisRequest;
    startTime?: number;
    resolve: (analysis: ImageAnalysis) => void;
    reject: (reason: any) => void;
}

interface WorkerResponse {
    analysis?: ImageAnalysis;
    error?: string;
}

// Half of the cores, as most have two threads
const MAX_WORKERS_COUNT = Math.min(8, Math.ceil((navigator.hardwareConcurrency || 4) / 4));
const MAX_IDLE_TIME = getDuration({seconds: 10});
// Usually it's less than 40 ms
const MAX_ANALYSIS_TIME = 100;

const pageQueue = new AsyncQueue();
let areWorkersBlocked = false;
let workerURL: string | null = null;
let stopTimeoutId: ReturnType<typeof setTimeout> | undefined;
const waitingTasks: Task[] = [];
let idleWorkers: Worker[] = [];
const startingWorkers = new Set<Worker>();
const busyWorkers = new Map<Worker, Task>();
let maxTasksCount = Math.ceil(MAX_WORKERS_COUNT / 2);

function runInPage({request, resolve, reject}: Task) {
    pageQueue.addTask(() => analyzeImage(request).then(resolve, reject));
}

function terminateWorkers() {
    [...idleWorkers, ...startingWorkers, ...busyWorkers.keys()].forEach((worker) => worker.terminate());
    // The workers own the pixels, so another one can't do it
    busyWorkers.forEach(({reject}) => reject('The worker was terminated'));
    idleWorkers = [];
    startingWorkers.clear();
    busyWorkers.clear();
}

function onWorkersBlocked() {
    areWorkersBlocked = true;
    terminateWorkers();
    waitingTasks.splice(0).forEach((task) => runInPage(task));
}

// If an analysis takes long, other programs or the page itself need the processor
function adjustTasksCount(duration: number) {
    maxTasksCount = duration > MAX_ANALYSIS_TIME ?
        Math.max(1, maxTasksCount / 2) :
        Math.min(MAX_WORKERS_COUNT, maxTasksCount + 1 / maxTasksCount);
}

export function getMaxTasksCount(): number {
    return areWorkersBlocked ? 1 : Math.floor(maxTasksCount);
}

function startWorker() {
    workerURL = workerURL ?? URL.createObjectURL(new Blob([workerSource], {type: 'text/javascript'}));
    const worker = new Worker(workerURL);
    startingWorkers.add(worker);
    worker.onmessage = ({data: {analysis, error}}: MessageEvent<WorkerResponse>) => {
        const task = busyWorkers.get(worker);
        startingWorkers.delete(worker);
        busyWorkers.delete(worker);
        idleWorkers.push(worker);
        if (task) {
            adjustTasksCount(performance.now() - task.startTime!);
            analysis ? task.resolve(analysis) : task.reject(error);
        }
        runTasks();
    };
    worker.onerror = onWorkersBlocked;
}

function runTasks() {
    while (waitingTasks.length > startingWorkers.size && startingWorkers.size + busyWorkers.size < getMaxTasksCount()) {
        const worker = idleWorkers.pop();
        if (!worker) {
            startWorker();
            continue;
        }
        const task = waitingTasks.shift()!;
        const {image} = task.request;
        task.startTime = performance.now();
        busyWorkers.set(worker, task);
        worker.postMessage(task.request, ['data' in image ? image.data.buffer : image]);
    }

    clearTimeout(stopTimeoutId);
    if (startingWorkers.size + busyWorkers.size === 0) {
        stopTimeoutId = setTimeout(terminateWorkers, MAX_IDLE_TIME);
    }
}

export function analyzeInWorker(request: ImageAnalysisRequest): Promise<ImageAnalysis> {
    return new Promise((resolve, reject) => {
        const task = {request, resolve, reject};
        if (areWorkersBlocked) {
            runInPage(task);
            return;
        }
        waitingTasks.push(task);
        try {
            runTasks();
        } catch (err) {
            onWorkersBlocked();
        }
    });
}

export function stopImageWorkers(): void {
    terminateWorkers();
    areWorkersBlocked = false;
    waitingTasks.splice(0).forEach(({reject}) => reject('The analysis was cancelled'));
    pageQueue.stop();
}
