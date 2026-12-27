import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

import {IMAGE_ANALYSIS_VERSION} from '../../../src/inject/dynamic-theme/image-analysis';

test('The version changes together with the analysis', () => {
    const hash = createHash('sha256');
    [
        'inject/dynamic-theme/cutout-analysis.ts',
        'inject/dynamic-theme/image-analysis.ts',
        'inject/dynamic-theme/ink-analysis.ts',
        'offscreen/object-model.ts',
        'utils/png.ts',
    ].forEach((file) => {
        hash.update(readFileSync(`src/${file}`));
    });
    // The results are stored for later visits. If an image could get another result now, increase
    // IMAGE_ANALYSIS_VERSION. In any case, update these two values
    expect([IMAGE_ANALYSIS_VERSION, hash.digest('hex').slice(0, 12)]).toEqual([12, 'fb07b286e22a']);
});
