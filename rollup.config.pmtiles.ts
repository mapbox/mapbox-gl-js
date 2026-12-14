import {plugins} from './build/rollup_plugins.ts';

import type {RollupOptions} from 'rollup';

export default {
    input: 'src/source/pmtiles_provider.ts',
    output: {file: 'dist/mapbox-gl-pmtiles-provider.js', format: 'es', sourcemap: true},
    plugins: plugins({production: true, minified: true, test: false, keepClassNames: false, format: 'esm'})
} satisfies RollupOptions;
