// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-nocheck
/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument */
import {describe, test, expect} from '../../util/vitest';
import {newStubStyle} from './utils';
import {getClipLayerSources} from '../../../src/style/clip_layer_resolution';

const empty = {type: 'geojson', data: {type: 'FeatureCollection', features: []}};

async function loadStyle(layers) {
    const {style} = newStubStyle();
    style.loadJSON({version: 8, sources: {zones: empty}, layers});
    await new Promise((resolve) => { style.on('style.load', resolve); });
    style.update({});
    return style;
}

const fill = (id) => ({id, type: 'fill', source: 'zones'});
const clip = (geometry, properties = {}) => ({id: 'eraser', type: 'clip', layout: {'clip-layer-geometry': geometry}, ...properties});

// Resolves the clip layer's geometry, as the painter does every frame
function useClipGeometry(style) {
    getClipLayerSources(style, style.getOwnLayer('eraser'), 0);
}

describe('FillStyleLayer#isClipGeometry', () => {
    test('is cleared once the clip layer is removed', async () => {
        const style = await loadStyle([fill('water'), clip('water')]);
        useClipGeometry(style);
        style.removeLayer('eraser');
        style.update({});

        expect(style.getOwnLayer('water').isClipGeometry).toBe(false);
    });

    test('is cleared once clip-layer-geometry references another layer', async () => {
        const style = await loadStyle([fill('water'), fill('parks'), clip('water')]);
        useClipGeometry(style);
        style.setLayoutProperty('eraser', 'clip-layer-geometry', 'parks');
        style.update({});

        expect(style.getOwnLayer('water').isClipGeometry).toBe(false);
    });

    test('stays set while the clip layer is hidden at the current zoom', async () => {
        const style = await loadStyle([fill('water'), clip('water', {minzoom: 10})]);
        useClipGeometry(style);
        style.addLayer(fill('parks'));
        style.update({});

        expect(style.getOwnLayer('water').isClipGeometry).toBe(true);
    });
});

describe('Style#setLayoutProperty clip-layer-geometry', () => {
    const clipWithSource = {id: 'eraser', type: 'clip', source: 'zones'};

    test('is ignored for a clip layer with a source', async () => {
        const style = await loadStyle([fill('water'), clipWithSource]);
        style.on('error', () => {});
        style.setLayoutProperty('eraser', 'clip-layer-geometry', 'water');

        expect(style.getLayoutProperty('eraser', 'clip-layer-geometry')).toBeUndefined();
    });

    test('cannot be removed from a clip layer without a source', async () => {
        const style = await loadStyle([fill('water'), clip('water')]);
        style.on('error', () => {});
        style.setLayoutProperty('eraser', 'clip-layer-geometry', null);

        expect(style.getLayoutProperty('eraser', 'clip-layer-geometry')).toEqual('water');
    });

    test('fires an error when switching a clip layer away from its source', async () => {
        const style = await loadStyle([fill('water'), clipWithSource]);
        const errors = [];
        style.on('error', ({error}) => errors.push(error.message));
        style.setLayoutProperty('eraser', 'clip-layer-geometry', 'water');

        expect(errors).toEqual(["layers.eraser.layout.clip-layer-geometry: can't be added to a clip layer with a source, or removed from one without. Add the layer again instead."]);
    });
});
