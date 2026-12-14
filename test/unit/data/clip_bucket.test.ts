// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-nocheck
import {describe, test, expect} from '../../util/vitest';
import Point from '@mapbox/point-geometry';
import ClipBucket from '../../../src/data/bucket/clip_bucket';
import createStyleLayer from '../../../src/style/create_style_layer';

function createBucket() {
    const layer = createStyleLayer({id: 'clip', type: 'clip', source: 'clip'}, '');
    layer.recalculate({zoom: 0}, []);
    return new ClipBucket({layers: [layer], zoom: 0, index: 0});
}

function square(x: number, y: number, size: number) {
    return [new Point(x, y), new Point(x + size, y), new Point(x + size, y + size), new Point(x, y + size), new Point(x, y)];
}

describe('ClipBucket#createGeometryArrays', () => {
    test('creates a vertex for every footprint vertex', () => {
        const bucket = createBucket();
        bucket.addFeature({}, [square(0, 0, 10), square(20, 0, 10)], 0, null, {});

        expect(bucket.createGeometryArrays().layoutVertexArray.length).toBe(10);
    });

    test('creates the footprints\' triangles', () => {
        const bucket = createBucket();
        bucket.addFeature({}, [square(0, 0, 10), square(20, 0, 10)], 0, null, {});

        expect(bucket.createGeometryArrays().segments.get()[0].primitiveLength).toBe(bucket.footprints[0].indices.length / 3 + bucket.footprints[1].indices.length / 3);
    });

    test('offsets the indices of later footprints to their vertices', () => {
        const bucket = createBucket();
        bucket.addFeature({}, [square(0, 0, 10), square(20, 0, 10)], 0, null, {});
        const {indexArray} = bucket.createGeometryArrays();

        const firstTriangleCount = bucket.footprints[0].indices.length / 3;
        expect(indexArray.uint16[firstTriangleCount * 3]).toBe(bucket.footprints[1].indices[0] + 5);
    });
});

describe('ClipBucket#uploadPending', () => {
    test('is false for a clip layer that doesn\'t clip in the stencil buffer', () => {
        const bucket = createBucket();
        bucket.addFeature({}, [square(0, 0, 10)], 0, null, {});

        expect(bucket.uploadPending()).toBe(false);
    });

    test('is true for a clip layer that clips in the stencil buffer', () => {
        const bucket = createBucket();
        bucket.layers[0].needsStencilGeometry = true;
        bucket.addFeature({}, [square(0, 0, 10)], 0, null, {});

        expect(bucket.uploadPending()).toBe(true);
    });

    test('is false without polygons', () => {
        const bucket = createBucket();
        bucket.layers[0].needsStencilGeometry = true;

        expect(bucket.uploadPending()).toBe(false);
    });
});
