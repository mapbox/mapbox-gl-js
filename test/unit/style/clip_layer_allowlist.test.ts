// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-nocheck
import {describe, test, expect} from '../../util/vitest';
import {newStubStyle} from './utils';
import {makeFQID} from '../../../src/util/fqid';
import {mockFetch} from '../../util/network';
import {getClipLayerSources, getClipLayerTargets} from '../../../src/style/clip_layer_resolution';

import type Style from '../../../src/style/style';
import type ClipStyleLayer from '../../../src/style/style_layer/clip_style_layer';

function createStyleJSON(properties) {
    return {version: 8, sources: {}, layers: [], ...properties};
}

function createBasemapJSON() {
    return createStyleJSON({
        sources: {
            points: {type: 'geojson', data: {type: 'FeatureCollection', features: []}}
        },
        featuresets: {
            pois: {selectors: [{layer: 'poi-a'}]}
        },
        layers: [
            {id: 'poi-a', type: 'symbol', source: 'points'},
            {id: 'poi-b', type: 'symbol', source: 'points'}
        ]
    });
}

function createEraser(clipLayerLayers: unknown[]) {
    return {id: 'eraser', type: 'clip', source: 'eraser', layout: {'clip-layer-layers': clipLayerLayers}};
}

const eraserSource = {type: 'geojson', data: {type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]]}};

async function getStyleAfterLoad(styleJSON) {
    const {style} = newStubStyle();
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
    style.loadJSON(styleJSON);
    await new Promise((resolve) => { style.on('style.load', resolve); });
    style.update({});
    return style;
}

async function getTargetsAfterLoad(styleJSON) {
    const {style} = newStubStyle();
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
    style.loadJSON(styleJSON);
    await new Promise((resolve) => { style.on('style.load', resolve); });
    style.update({});
    return getClipLayerTargets(style, style.getOwnLayer('eraser'));
}

describe('getClipLayerTargets', () => {
    test('is null for a clip layer without clip-layer-layers', async () => {
        const targets = await getTargetsAfterLoad(createStyleJSON({
            sources: {eraser: eraserSource},
            layers: [{id: 'eraser', type: 'clip', source: 'eraser', layout: {'clip-layer-types': ['symbol']}}]
        }));

        expect(targets).toBe(null);
    });

    test('resolves a layer id in the clip layer\'s own style', async () => {
        const targets = await getTargetsAfterLoad(createStyleJSON({
            sources: {
                buildings: {type: 'geojson', data: {type: 'FeatureCollection', features: []}},
                eraser: eraserSource
            },
            layers: [
                {id: 'extrusion-a', type: 'fill-extrusion', source: 'buildings'},
                {id: 'extrusion-b', type: 'fill-extrusion', source: 'buildings'},
                createEraser(['extrusion-a'])
            ]
        }));

        expect(targets).toEqual(new Set(['extrusion-a']));
    });

    test('does not resolve a layer id in an imported style', async () => {
        const targets = await getTargetsAfterLoad(createStyleJSON({
            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
            imports: [{id: 'basemap', url: '', data: createBasemapJSON()}],
            sources: {eraser: eraserSource},
            layers: [createEraser(['poi-a'])]
        }));

        expect(targets).toEqual(new Set(['poi-a']));
    });

    test('resolves a featureset in the clip layer\'s own style', async () => {
        const targets = await getTargetsAfterLoad(createStyleJSON({
            sources: {
                points: {type: 'geojson', data: {type: 'FeatureCollection', features: []}},
                eraser: eraserSource
            },
            featuresets: {
                pois: {selectors: [{layer: 'poi-a'}, {layer: 'poi-b'}]}
            },
            layers: [
                {id: 'poi-a', type: 'symbol', source: 'points'},
                {id: 'poi-b', type: 'symbol', source: 'points'},
                {id: 'poi-c', type: 'symbol', source: 'points'},
                createEraser([{featuresetId: 'pois'}])
            ]
        }));

        expect(targets).toEqual(new Set(['poi-a', 'poi-b']));
    });

    test('resolves a featureset in an import', async () => {
        const targets = await getTargetsAfterLoad(createStyleJSON({
            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
            imports: [{id: 'basemap', url: '', data: createBasemapJSON()}],
            sources: {eraser: eraserSource},
            layers: [createEraser([{featuresetId: 'pois', importId: 'basemap'}])]
        }));

        expect(targets).toEqual(new Set([makeFQID('poi-a', 'basemap')]));
    });

    test('ignores a missing featureset', async () => {
        const targets = await getTargetsAfterLoad(createStyleJSON({
            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
            imports: [{id: 'basemap', url: '', data: createBasemapJSON()}],
            sources: {eraser: eraserSource},
            layers: [createEraser([{featuresetId: 'missing', importId: 'basemap'}])]
        }));

        expect(targets).toEqual(new Set());
    });

    test('ignores a missing import', async () => {
        const targets = await getTargetsAfterLoad(createStyleJSON({
            sources: {eraser: eraserSource},
            layers: [createEraser([{featuresetId: 'pois', importId: 'missing'}])]
        }));

        expect(targets).toEqual(new Set());
    });

    test('reflects a clip-layer-layers update', async () => {
        const {style} = newStubStyle();
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        style.loadJSON(createStyleJSON({
            sources: {eraser: eraserSource},
            layers: [createEraser(['extrusion-a'])]
        }));
        await new Promise((resolve) => { style.on('style.load', resolve); });
        style.update({});
        getClipLayerTargets(style, style.getOwnLayer('eraser'));
        style.setLayoutProperty('eraser', 'clip-layer-layers', ['extrusion-b']);

        expect(getClipLayerTargets(style, style.getOwnLayer('eraser'))).toEqual(new Set(['extrusion-b']));
    });

    test('resolves no layers from an import that is still loading', async () => {
        const {style} = newStubStyle();
        let requested: () => void;
        const importRequested = new Promise<void>((resolve) => { requested = resolve; });
        mockFetch({
            '/basemap.json': () => {
                requested();
                return new Promise(() => {});
            }
        });

        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        style.loadJSON(createStyleJSON({
            sources: {eraser: eraserSource},
            layers: [createEraser([{featuresetId: 'pois', importId: 'basemap'}])]
        }));
        await new Promise((resolve) => { style.on('style.load', resolve); });
        style.addImport({id: 'basemap', url: '/basemap.json'});
        await importRequested;

        expect(getClipLayerTargets(style, style.getOwnLayer('eraser'))).toEqual(new Set());
    });
});

describe('getClipLayerSources', () => {
    const fills = (style: Style, layer: string) => getClipLayerSources(style, style.getOwnLayer<ClipStyleLayer>(layer), 0).map(({layer}) => layer.fqid);

    test('returns the clip layer for a clip layer with a source', async () => {
        const style = await getStyleAfterLoad(createStyleJSON({
            sources: {eraser: eraserSource},
            layers: [{id: 'eraser', type: 'clip', source: 'eraser'}]
        }));

        expect(fills(style, 'eraser')).toEqual(['eraser']);
    });

    test('returns a fill layer named by clip-layer-geometry', async () => {
        const style = await getStyleAfterLoad(createStyleJSON({
            sources: {eraser: eraserSource},
            layers: [{id: 'water', type: 'fill', source: 'eraser'}, {id: 'eraser', type: 'clip', layout: {'clip-layer-geometry': 'water'}}]
        }));

        expect(fills(style, 'eraser')).toEqual(['water']);
    });

    test('returns the fill layers of a featureset in an import', async () => {
        const style = await getStyleAfterLoad(createStyleJSON({
            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
            imports: [{id: 'basemap', url: '', data: createStyleJSON({
                sources: {water: eraserSource},
                featuresets: {water: {selectors: [{layer: 'water-fill'}, {layer: 'water-line'}]}},
                layers: [{id: 'water-fill', type: 'fill', source: 'water'}, {id: 'water-line', type: 'line', source: 'water'}]
            })}],
            layers: [{id: 'eraser', type: 'clip', layout: {'clip-layer-geometry': {featuresetId: 'water', importId: 'basemap'}}}]
        }));

        expect(fills(style, 'eraser')).toEqual([makeFQID('water-fill', 'basemap')]);
    });

    test('returns no layers for a missing featureset', async () => {
        const style = await getStyleAfterLoad(createStyleJSON({
            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
            imports: [{id: 'basemap', url: '', data: createBasemapJSON()}],
            layers: [{id: 'eraser', type: 'clip', layout: {'clip-layer-geometry': {featuresetId: 'missing', importId: 'basemap'}}}]
        }));

        expect(fills(style, 'eraser')).toEqual([]);
    });

    test('marks the fill layers so their buckets keep their polygons', async () => {
        const style = await getStyleAfterLoad(createStyleJSON({
            sources: {eraser: eraserSource},
            layers: [{id: 'water', type: 'fill', source: 'eraser'}, {id: 'eraser', type: 'clip', layout: {'clip-layer-geometry': 'water'}}]
        }));
        getClipLayerSources(style, style.getOwnLayer('eraser'), 0);

        expect(style.getOwnLayer('water').isClipGeometry).toBe(true);
    });
});
