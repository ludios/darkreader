// @ts-check
import path from 'node:path';

import * as rollup from 'rollup';
import typescript from 'typescript';

const SUFFIX = '?source';

/**
 * Makes `import code from './file?source'` return the code of `file.ts` together with what it imports,
 * as a string. Content scripts can only start workers from such code.
 * @returns {import('rollup').Plugin}
 */
export default function rollupPluginSource() {
    return {
        name: 'source',
        resolveId(id, importer) {
            return id.endsWith(SUFFIX) ? path.resolve(path.dirname(String(importer)), id) : null;
        },
        async load(id) {
            if (!id.endsWith(SUFFIX)) {
                return null;
            }
            const bundle = await rollup.rollup({
                input: id.slice(0, -SUFFIX.length),
                plugins: [{
                    name: 'typescript-without-checks',
                    resolveId: (id, importer) => `${path.resolve(path.dirname(importer ?? ''), id)}.ts`,
                    transform: (code) => typescript.transpileModule(code, {
                        compilerOptions: {
                            target: typescript.ScriptTarget.ES2019,
                            module: typescript.ModuleKind.ES2015,
                            removeComments: true,
                        },
                    }).outputText,
                }],
            });
            bundle.watchFiles.forEach((file) => this.addWatchFile(file));
            const {output} = await bundle.generate({format: 'iife', strict: true});
            return `export default ${JSON.stringify(output[0].code)};`;
        },
    };
}
