import {describe, test, expect} from '../../util/vitest';
import earcut, {deviation, flatten} from 'earcut';
import Point from '@mapbox/point-geometry';
import {polysnap} from '../../../src/util/polysnap';

const ring = (...coords: number[]) => {
    const points: Point[] = [];
    for (let i = 0; i < coords.length; i += 2) points.push(new Point(coords[i], coords[i + 1]));
    return points;
};
const square = ring(0, 0, 10, 0, 10, 10, 0, 10);

// Total area of polygons, or NaN if any can't be triangulated cleanly
function area(polygons: Point[][][]): number {
    let sum = 0;
    for (const polygon of polygons) {
        const {vertices: v, holes} = flatten(polygon.map(ring => ring.map(p => [p.x, p.y])));
        const triangles = earcut(v, holes);
        if (deviation(v, holes, 2, triangles) !== 0) return NaN;
        for (let i = 0; i < triangles.length; i += 3) {
            const [a, b, c] = triangles.slice(i, i + 3).map(k => 2 * k) as [number, number, number];
            sum += Math.abs((v[b] - v[a]) * (v[c + 1] - v[a + 1]) - (v[c] - v[a]) * (v[b + 1] - v[a + 1])) / 2;
        }
    }
    return sum;
}

function pointsAtX(polygon: Point[][], x: number): number[] {
    return Array.from(new Set(polygon.flat().filter(p => p.x === x).map(p => p.y))).sort((a, b) => a - b);
}

function random(seed: number): () => number {
    return () => (seed = (seed * 48271) % 2147483647);
}

describe('polysnap', () => {
    test('repairs a bowtie into two triangles', () => {
        expect(polysnap([ring(0, 0, 4, 4, 0, 4, 4, 0)]).map(p => area([p]))).toEqual([4, 4]);
    });

    test('keeps a valid polygon with a hole', () => {
        expect(area(polysnap([square, ring(2, 2, 2, 8, 8, 8, 8, 2)]))).toBe(64);
    });

    test('fills overlaps between rings wound the same way', () => {
        expect(area(polysnap([square, ring(5, 5, 15, 5, 15, 15, 5, 15)]))).toBe(175);
    });

    test('fills the part a ring goes around twice', () => {
        // The inner square is a loop of the same ring
        expect(area(polysnap([ring(0, 0, 10, 0, 10, 10, 2, 10, 2, 2, 8, 2, 8, 8, 0, 8)]))).toBe(96);
    });

    test('cancels retraced edges', () => {
        expect(polysnap([ring(0, 0, 2, 0, 4, 0)])).toEqual([]);
    });

    test('assigns holes to the smallest polygon around them', () => {
        const hole = ring(1, 1, 1, 9, 9, 9, 9, 1);
        const island = ring(3, 3, 7, 3, 7, 7, 3, 7);
        const islandHole = ring(4, 4, 4, 6, 6, 6, 6, 4);
        const result = polysnap([square, hole, island, islandHole]);
        expect(result.map(p => area([p]))).toEqual([100 - 64, 16 - 4]);
    });

    test('gives both sides of a cut the same points', () => {
        // The hole's edge crosses the cut at a fractional point
        const pieces = polysnap([square, ring(3, 3, 4, 7, 8, 6)], [ring(5, -1, 5, 11)]);
        expect(pieces.length).toBe(2);
        expect(pointsAtX(pieces[0], 5)).toEqual(pointsAtX(pieces[1], 5));
    });

    test('ignores cuts that split nothing', () => {
        expect(polysnap([square], [ring(5, 2, 5, 8), ring(0, -1, 0, 11), ring(20, 0, 20, 10)])).toEqual(polysnap([square]));
    });

    test('returns polygons that triangulate cleanly for random input', () => {
        const rand = random(5);
        const failures = [];
        for (let n = 0; n < 1000; n++) {
            const size = [30, 300, 8000][rand() % 3];
            const coords = (length: number) => Array.from({length}, () => rand() % size - size / 2);
            const polygon = [ring(...coords(2 * (3 + rand() % 12)))];
            const cuts = Array.from({length: rand() % 4}, () => ring(...coords(4)));
            if (isNaN(area(polysnap(polygon, cuts)))) failures.push({polygon, cuts});
        }
        expect(failures).toEqual([]);
    });
});
