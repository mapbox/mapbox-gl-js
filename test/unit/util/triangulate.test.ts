import {describe, test, expect} from '../../util/vitest';
import Point from '@mapbox/point-geometry';
import {triangulate} from '../../../src/util/triangulate';

const ring = (...coords: Array<[number, number]>) => coords.map(([x, y]) => new Point(x, y));
const getSquare = () => ring([0, 0], [10, 0], [10, 10], [0, 10], [0, 0]);
const getBowtie = () => ring([0, 0], [4, 4], [0, 4], [4, 0], [0, 0]);

// Total area of triangles, as indices into the points of all rings from the given one
function area(polygon: Point[][], indices: number[], firstPoint = 0): number {
    const points = polygon.flatMap(ring => ring.slice(firstPoint));
    let sum = 0;
    for (let i = 0; i < indices.length; i += 3) {
        const [a, b, c] = indices.slice(i, i + 3).map(k => points[k]);
        sum += Math.abs((b.x - a.x) * (c.y - a.y) - (c.x - a.x) * (b.y - a.y)) / 2;
    }
    return sum;
}

describe('triangulate', () => {
    test('leaves a clean polygon as is', () => {
        const rings = [getSquare(), ring([2, 2], [2, 8], [8, 8], [8, 2], [2, 2])];
        const polygon = rings.slice();
        triangulate(polygon);
        expect(polygon.every((ring, i) => ring === rings[i])).toBe(true);
    });

    test('replaces the rings of a self-intersecting polygon with closed ones that do not cross', () => {
        const polygon = [getBowtie()];
        triangulate(polygon);
        expect(polygon).toEqual([
            ring([2, 2], [0, 0], [4, 0], [2, 2]),
            ring([2, 2], [4, 4], [0, 4], [2, 2])
        ]);
    });

    test.each([0, 1] as const)('indexes the points of all repaired rings starting from %i', (firstPoint) => {
        const polygon = [getBowtie()];
        const indices = triangulate(polygon, firstPoint);
        expect(area(polygon, indices, firstPoint)).toBe(8);
    });

    test('repairs a hole that sticks out', () => {
        const polygon = [getSquare(), ring([5, 5], [5, 7], [15, 7], [15, 5], [5, 5])];
        const indices = triangulate(polygon);
        expect(area(polygon, indices)).toBe(100);
    });

    test('keeps a polygon if nothing is left after repairing it', () => {
        // Tracing a ring back cancels it out
        const retraced = [...getSquare(), ...getSquare().reverse().slice(1)];
        const polygon = [retraced];
        triangulate(polygon);
        expect(polygon[0]).toBe(retraced);
    });
});
