import resolve from '@rollup/plugin-node-resolve';
import commonjs from '@rollup/plugin-commonjs';
import strip from '@rollup/plugin-strip';
import json from '@rollup/plugin-json';
import esbuild from 'rollup-plugin-esbuild';
import path from 'path';
import {fileURLToPath} from 'url';

// Build es modules?
const esm = 'esm' in process.env;

const __dirname = fileURLToPath(new URL('.', import.meta.url));

// The validators are mutually recursive through the `validate` dispatcher;
// that cycle is benign (function-only modules), so hide it and keep all other logs.
const validatePath = path.join(__dirname, 'validate') + path.sep;
/** @type {import('rollup').LogHandlerWithDefault} */
function onLog(level, log, handler) {
    if (log.code === 'CIRCULAR_DEPENDENCY' && log.ids.every(id => id.startsWith(validatePath))) return;
    handler(level, log);
}

const config = [{
    input: `${__dirname}style-spec.ts`,
    output: {
        name: 'mapboxGlStyleSpecification',
        file: `${__dirname}/dist/${esm ? 'index.es.js' : 'index.cjs'}`,
        format: esm ? 'esm' : 'umd',
        sourcemap: true
    },
    onLog,
    plugins: [
        esbuild({tsconfig: `${__dirname}/../../tsconfig.browser.json`}),
        json(),
        strip({
            sourceMap: true,
            functions: ['assert', 'assert.*'],
            include: ['**/*.ts']
        }),
        resolve({
            browser: true,
            preferBuiltins: false
        }),
        commonjs()
    ]
}];

export default config;
