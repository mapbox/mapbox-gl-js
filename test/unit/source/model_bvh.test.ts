import {describe, test, expect} from '../../util/vitest';
import {ModelBVH} from '../../../3d-style/source/model_bvh';

const LEAF = 0xFFFF;

// 12 triangles of an axis-aligned cube from min to max, mixed windings
function cubeTriangles(min: [number, number, number], max: [number, number, number], firstVertex: number) {
    const [x0, y0, z0] = min;
    const [x1, y1, z1] = max;
    const vertices = [
        x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0,
        x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1,
    ];
    const local = [
        0, 2, 1, 0, 3, 2, // bottom
        4, 5, 6, 4, 6, 7, // top
        0, 1, 5, 0, 5, 4, // front
        2, 3, 7, 2, 7, 6, // back
        0, 4, 7, 0, 7, 3, // left
        1, 2, 6, 1, 6, 5, // right
    ];
    return {vertices, indices: local.map(i => i + firstVertex)};
}

// One leaf holding the cube [-0.5, 0.5]^3
function createCubeBVH(): ModelBVH {
    const cube = cubeTriangles([-0.5, -0.5, -0.5], [0.5, 0.5, 0.5], 0);
    const bvh = new ModelBVH();
    bvh._nodeMin = new Float32Array([-0.5, -0.5, -0.5]);
    bvh._nodeMax = new Float32Array([0.5, 0.5, 0.5]);
    bvh._nodeData = new Uint32Array([LEAF, cube.indices.length, 0]);
    bvh._indices = new Uint16Array(cube.indices);
    bvh.setVertices(new Float32Array(cube.vertices));
    return bvh;
}

// Root with two leaves: cube A at x in [-3, -1] (front child), cube B at x in [1, 3] (back child)
function createTwoCubeBVH(): ModelBVH {
    const a = cubeTriangles([-3, -1, -1], [-1, 1, 1], 0);
    const b = cubeTriangles([1, -1, -1], [3, 1, 1], 8);
    const bvh = new ModelBVH();
    bvh._nodeMin = new Float32Array([-3, -1, -1, -3, -1, -1, 1, -1, -1]);
    bvh._nodeMax = new Float32Array([3, 1, 1, -1, 1, 1, 3, 1, 1]);
    bvh._nodeData = new Uint32Array([
        2, 0, 0,
        LEAF, a.indices.length, 0,
        LEAF, b.indices.length, a.indices.length,
    ]);
    bvh._indices = new Uint16Array([...a.indices, ...b.indices]);
    bvh.setVertices(new Float32Array([...a.vertices, ...b.vertices]));
    return bvh;
}

describe('ModelBVH#raycast', () => {
    test('returns the distance to the closest face', () => {
        expect(createCubeBVH().raycast([0, 0, -5], [0, 0, 1])).toBeCloseTo(4.5, 5);
    });

    test('returns null when the ray misses', () => {
        expect(createCubeBVH().raycast([0, 0, 10], [1, 0, 0])).toBeNull();
    });

    test('ignores hits behind the origin', () => {
        expect(createCubeBVH().raycast([0, 0, 0], [0, 0, 1])).toBeCloseTo(0.5, 5);
    });

    test('returns null when the geometry is entirely behind the origin', () => {
        expect(createCubeBVH().raycast([0, 0, 5], [0, 0, 1])).toBeNull();
    });

    test('ignores hits at or beyond maxDistance', () => {
        expect(createCubeBVH().raycast([0, 0, -5], [0, 0, 1], 4)).toBeNull();
    });

    test('returns hits within maxDistance', () => {
        expect(createCubeBVH().raycast([0, 0, -5], [0, 0, 1], 5)).toBeCloseTo(4.5, 5);
    });

    test('returns null without vertices', () => {
        const bvh = createCubeBVH();
        bvh._vertices = undefined;
        expect(bvh.raycast([0, 0, -5], [0, 0, 1])).toBeNull();
    });

    test('finds the closest hit in the front child', () => {
        expect(createTwoCubeBVH().raycast([-10, 0, 0], [1, 0, 0])).toBeCloseTo(7, 5);
    });

    test('finds the closest hit in the back child', () => {
        expect(createTwoCubeBVH().raycast([10, 0, 0], [-1, 0, 0])).toBeCloseTo(7, 5);
    });
});
