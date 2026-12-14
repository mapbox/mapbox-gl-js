import {test, expect} from '../../util/vitest';
import writePbf, {restoreJsonValues} from '../../../src/source/vector_tile_to_pbf';
import {PbfReader} from 'pbf';
import {VectorTile} from '@mapbox/vector-tile';

import type {Feature} from '../../../src/source/geojson_wrapper';

test('loadData does not error on non-numeric feature IDs', () => {
    const features: Feature[] = [{
        id: "41e1195014088091",
        type: 4,
        tags: {},
        x: 0,
        y: 0
    }, {
        id: "-Infinity",
        type: 4,
        tags: {},
        x: 0,
        y: 0
    }, {
        id: "NaN",
        type: 4,
        tags: {},
        x: 0,
        y: 0
    }];

    expect(() => {
        writePbf({test: features});
    }).not.toThrowError();
});

test('does not encode empty rings', () => {
    const features: Feature[] = [{
        id: 1,
        type: 2,
        tags: {},
        geometry: [new Int32Array([0, 0]), new Int32Array(0)]
    }];

    expect(() => {
        const buf = writePbf({test: features});
        const tile = new VectorTile(new PbfReader(buf));
        tile.layers.test.feature(0).loadGeometry();
    }).not.toThrowError();
});

test('restoreJsonValues parses back stringified arrays and objects but not plain strings', () => {
    const point = {type: 4, x: 0, y: 0} as const;
    const features: Feature[] = [
        {...point, id: 1, tags: {values: [0, 'red'], nested: {a: 1}}},
        // the same text as the stringified array, stored as a string
        {...point, id: 2, tags: {values: '[0,"red"]', nested: 'plain'}}
    ];
    const buf = writePbf({test: features});
    const layers = new VectorTile(new PbfReader(buf)).layers;
    restoreJsonValues(layers, buf.buffer as ArrayBuffer);

    expect([layers.test.feature(0).properties, layers.test.feature(1).properties]).toEqual([
        {values: [0, 'red'], nested: {a: 1}},
        {values: '[0,"red"]', nested: 'plain'}
    ]);
});
