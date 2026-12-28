import type {RGBA} from '../../utils/color';
import {createMaskURL} from '../../utils/png';

import {analyzeCutout, CUTOUT_MARGIN} from './cutout-analysis';
import {analyzeInk} from './ink-analysis';
import type {InkDetails} from './ink-analysis';

// This also runs in workers, so it can't use the document

// Results are stored for later visits. Increase this if other results are possible after a change, here
// or in how the pixels are read, or if they are stored in another way, so that no old result is used
export const IMAGE_ANALYSIS_VERSION = 18;

export interface Cutout {
    fill: RGBA;
    // What has to be subtracted from the image
    backgroundURL: string;
    // Where dark text has to become light
    labelsURL: string | null;
    // Position of these two relative to the image
    position: Record<'x' | 'y' | 'width' | 'height', number>;
    // Whether a model could find a better edge, see src/offscreen
    canBeRefined: boolean;
}

export interface ImageAnalysis {
    ink: InkDetails | null;
    cutout: Cutout | null;
}

export interface ImageAnalysisRequest {
    image: ImageData | ImageBitmap;
    canHaveCutout: boolean;
}

export async function createCutout({data, width: imageWidth, height: imageHeight}: ImageData, objectMask?: Uint8Array): Promise<Cutout | null> {
    const cutout = analyzeCutout(data, imageWidth, imageHeight, objectMask);
    if (!cutout) {
        return null;
    }
    const {fill, width, height, opacity, labels, isLight} = cutout;
    return {
        fill,
        backgroundURL: await createMaskURL(fill, opacity.map((value) => 255 - value), width, height),
        labelsURL: labels && await createMaskURL({r: 0, g: 0, b: 0}, labels, width, height),
        position: {
            x: -CUTOUT_MARGIN / imageWidth,
            y: -CUTOUT_MARGIN / imageHeight,
            width: width / imageWidth,
            height: height / imageHeight,
        },
        canBeRefined: isLight && !objectMask,
    };
}

export function readBitmap(bitmap: ImageBitmap) {
    const {width, height} = bitmap;
    const context = new OffscreenCanvas(width, height).getContext('2d', {willReadFrequently: true})!;
    context.drawImage(bitmap, 0, 0);
    bitmap.close();
    return context.getImageData(0, 0, width, height);
}

export async function analyzeImage({image, canHaveCutout}: ImageAnalysisRequest): Promise<ImageAnalysis> {
    const pixels = 'data' in image ? image : readBitmap(image);
    const ink = analyzeInk(pixels.data, pixels.width, pixels.height);
    return {ink, cutout: ink || !canHaveCutout ? null : await createCutout(pixels)};
}
