// A style that imports Standard, inlined as Studio styles do, loads the Standard module from its JSON alone: the import
// has no layers that would load it, and precompile is off.
import {test, expect, vi, waitFor} from '../../util/vitest';
import {Map} from '../../../src/index.esm';
import {Standard} from '../../../modules/standard_main_esm';
import {makeContainer, waitForLoaded} from './helpers';

test('a style importing Standard loads the Standard module', async () => {
    vi.spyOn(Map.prototype, '_detectMissingCSS').mockImplementation(() => {});
    const map = new Map({
        testMode: true,
        container: makeContainer(),
        zoom: 1,
        center: [0, 0],
        interactive: false,
        attributionControl: false,
        performanceMetricsCollection: false,
        precompilePrograms: false,
        style: {
            version: 8,
            imports: [{id: 'basemap', url: 'mapbox://styles/mapbox/standard', data: {version: 8, sources: {}, layers: []}}],
            sources: {},
            layers: [],
        },
    });
    map._authenticate = () => {};
    try {
        await waitFor(map, 'load');
        await waitForLoaded(Standard);
        expect(Standard.loaded).toBe(true);
    } finally {
        map.remove();
    }
});
