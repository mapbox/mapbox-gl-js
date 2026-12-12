// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-nocheck
import {describe, test, expect} from '../../../util/vitest';
import createStyleLayer from '../../../../src/style/create_style_layer';

import type ClipStyleLayer from '../../../../src/style/style_layer/clip_style_layer';

describe('ClipStyleLayer#clipLayerTargets', () => {
    test('is null (implicit targeting) when clip-layer-layers is unset', () => {
        const layer = createStyleLayer({id: 'clip', type: 'clip'}, '') as ClipStyleLayer;

        expect(layer.clipLayerTargets).toBe(null);
    });

    test('is null (implicit targeting) when clip-layer-layers is empty', () => {
        const layer = createStyleLayer({id: 'clip', type: 'clip', layout: {'clip-layer-layers': []}}, '') as ClipStyleLayer;

        expect(layer.clipLayerTargets).toBe(null);
    });

    test('keeps layer id and featureset entries', () => {
        const layer = createStyleLayer({
            id: 'clip',
            type: 'clip',
            layout: {
                'clip-layer-layers': ['buildings', {featuresetId: 'poi', importId: 'basemap'}]
            }
        }, '') as ClipStyleLayer;

        expect(layer.clipLayerTargets).toEqual(['buildings', {featuresetId: 'poi', importId: 'basemap'}]);
    });

    test('reflects a layout property update', () => {
        const layer = createStyleLayer({id: 'clip', type: 'clip'}, '') as ClipStyleLayer;
        layer.setLayoutProperty('clip-layer-layers', [{featuresetId: 'poi'}]);

        expect(layer.clipLayerTargets).toEqual([{featuresetId: 'poi'}]);
    });

    test('returns the entries from getLayoutProperty', () => {
        const layer = createStyleLayer({id: 'clip', type: 'clip', layout: {'clip-layer-layers': ['buildings', {featuresetId: 'poi'}]}}, '') as ClipStyleLayer;

        expect(layer.getLayoutProperty('clip-layer-layers')).toEqual(['buildings', {featuresetId: 'poi'}]);
    });

    test('serializes the entries', () => {
        const layer = createStyleLayer({id: 'clip', type: 'clip', layout: {'clip-layer-layers': ['buildings', {featuresetId: 'poi'}]}}, '') as ClipStyleLayer;

        expect(layer.serialize().layout).toEqual({'clip-layer-layers': ['buildings', {featuresetId: 'poi'}]});
    });
});

describe('ClipStyleLayer#getClipFallback', () => {
    function getFallback(layout: Record<string, unknown>) {
        const layer = createStyleLayer({id: 'clip', type: 'clip', layout}, '') as ClipStyleLayer;
        layer.recalculate({zoom: 0} as never, []);
        return layer.getClipFallback();
    }

    test('defaults to show for a clip layer using only clip-layer-types', () => {
        expect(getFallback({'clip-layer-types': ['symbol']})).toBe('show');
    });

    test('defaults to hide for a clip layer with clip-layer-layers', () => {
        expect(getFallback({'clip-layer-layers': ['poi']})).toBe('hide');
    });

    test('defaults to hide for a clip layer with raster in clip-layer-types', () => {
        expect(getFallback({'clip-layer-types': ['symbol', 'raster']})).toBe('hide');
    });

    test('defaults to hide for a clip layer with custom in clip-layer-types', () => {
        expect(getFallback({'clip-layer-types': ['custom']})).toBe('hide');
    });

    test('defaults to hide for a clip layer with clip-layer-mode', () => {
        expect(getFallback({'clip-layer-mode': 'exclude'})).toBe('hide');
    });

    test('uses clip-layer-fallback: show when set on a clip layer with clip-layer-layers', () => {
        expect(getFallback({'clip-layer-layers': ['poi'], 'clip-layer-fallback': 'show'})).toBe('show');
    });

    test('uses clip-layer-fallback: hide when set on a clip layer using only clip-layer-types', () => {
        expect(getFallback({'clip-layer-types': ['symbol'], 'clip-layer-fallback': 'hide'})).toBe('hide');
    });
});

describe('ClipStyleLayer#mayUse', () => {
    test('may use the raster-array module with raster in clip-layer-types', () => {
        const layer = createStyleLayer({id: 'clip', type: 'clip', layout: {'clip-layer-types': ['raster']}}, '') as ClipStyleLayer;
        layer.recalculate({zoom: 0} as never, []);

        expect(layer.mayUse('RasterArray')).toBe(true);
    });

    test('may use the raster-array module with custom in clip-layer-types', () => {
        const layer = createStyleLayer({id: 'clip', type: 'clip', layout: {'clip-layer-types': ['custom']}}, '') as ClipStyleLayer;
        layer.recalculate({zoom: 0} as never, []);

        expect(layer.mayUse('RasterArray')).toBe(true);
    });

    test('doesn\'t use the raster-array module without raster in clip-layer-types', () => {
        const layer = createStyleLayer({id: 'clip', type: 'clip', layout: {'clip-layer-types': ['symbol']}}, '') as ClipStyleLayer;
        layer.recalculate({zoom: 0} as never, []);

        expect(layer.mayUse('RasterArray')).toBe(false);
    });
});

describe('ClipStyleLayer#clipLayerGeometry', () => {
    test('keeps a featureset reference', () => {
        const layer = createStyleLayer({id: 'clip', type: 'clip', layout: {'clip-layer-geometry': {featuresetId: 'water', importId: 'basemap'}}}, '') as ClipStyleLayer;

        expect(layer.getLayoutProperty('clip-layer-geometry')).toEqual({featuresetId: 'water', importId: 'basemap'});
    });

    test('serializes the reference', () => {
        const layer = createStyleLayer({id: 'clip', type: 'clip', layout: {'clip-layer-geometry': 'water-fill'}}, '') as ClipStyleLayer;

        expect(layer.serialize().layout).toEqual({'clip-layer-geometry': 'water-fill'});
    });

    test('defaults clip-layer-fallback to hide', () => {
        const layer = createStyleLayer({id: 'clip', type: 'clip', layout: {'clip-layer-geometry': 'water-fill'}}, '') as ClipStyleLayer;
        layer.recalculate({zoom: 0} as never, []);

        expect(layer.getClipFallback()).toBe('hide');
    });
});
