import {analyzeImage} from './image-analysis';
import type {ImageAnalysisRequest} from './image-analysis';

addEventListener('message', async ({data}: MessageEvent<ImageAnalysisRequest>) => {
    try {
        postMessage({analysis: await analyzeImage(data)});
    } catch (err) {
        postMessage({error: String(err)});
    }
});

// The policy of the page can block workers, so nothing is sent before this
postMessage({});
