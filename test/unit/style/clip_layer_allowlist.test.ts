// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-nocheck
import {describe, test, expect} from '../../util/vitest';
import {newStubStyle} from './utils';
import {makeFQID} from '../../../src/util/fqid';
import {mockFetch} from '../../util/network';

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

async function getTargetsAfterLoad(styleJSON) {
    const {style} = newStubStyle();
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
    style.loadJSON(styleJSON);
    await new Promise((resolve) => { style.on('style.load', resolve); });
    style.update({});
    return style.getClipLayerTargets(style.getOwnLayer('eraser'));
}

describe('Style#getClipLayerTargets', () => {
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
        style.getClipLayerTargets(style.getOwnLayer('eraser'));
        style.setLayoutProperty('eraser', 'clip-layer-layers', ['extrusion-b']);

        expect(style.getClipLayerTargets(style.getOwnLayer('eraser'))).toEqual(new Set(['extrusion-b']));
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

        expect(style.getClipLayerTargets(style.getOwnLayer('eraser'))).toEqual(new Set());
    });
});
