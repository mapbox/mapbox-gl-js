import {test, expect, vi, waitFor} from '../../util/vitest';
import {Map} from '../../../src/index.esm';
import {HD} from '../../../modules/hd_main_esm';
import {Lite} from '../../../modules/lite_main_esm';
import {makeContainer, settle} from './helpers';

test('mercator line with line-z-offset and no terrain does not load Lite or HD', async () => {
    vi.spyOn(Map.prototype, '_detectMissingCSS').mockImplementation(() => {});
    const geojson = {
        type: 'FeatureCollection' as const,
        features: [{
            type: 'Feature' as const,
            properties: {scale: 0.5},
            geometry: {type: 'LineString' as const, coordinates: [[0, 0], [0.001, 0.001]]},
        }],
    };
    const map = new Map({
        testMode: true,
        container: makeContainer(),
        zoom: 10,
        pitch: 45,
        center: [0, 0],
        interactive: false,
        attributionControl: false,
        performanceMetricsCollection: false,
        precompilePrograms: false,
        style: {
            version: 8,
            sources: {geo: {type: 'geojson', data: geojson}},
            layers: [{
                id: 'bridge',
                type: 'line',
                source: 'geo',
                layout: {
                    'line-elevation-reference': 'sea',
                    'line-z-offset': 15,
                    'line-elevation-ground-scale': ['get', 'scale'],
                },
                paint: {
                    'line-color': '#0088ff',
                    'line-width': 6,
                },
            }],
        },
    });
    map._authenticate = () => {};
    try {
        await waitFor(map, 'idle');
        await settle();
        expect(Lite.loaded).toBeUndefined();
        expect(HD.loaded).toBeUndefined();
    } finally {
        map.remove();
    }
});
