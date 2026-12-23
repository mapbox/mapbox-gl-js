import earcut, {lastDeviation} from 'earcut';
import {polysnap} from './polysnap';

import type Point from '@mapbox/point-geometry';

// Tile coordinates are integers, so a clean triangulation has exactly zero deviation. The tolerance is for
// fractional ones (e.g. extrusions split for globe), and is less than what a unit of area makes in any polygon.
const MAX_DEVIATION = 1e-10;

/**
 * Triangulate a polygon with closed rings. If it can't be done cleanly because the rings cross or overlap, repair
 * it first, replacing its rings in place. There can be several outer rings then, each followed by its holes.
 *
 * @param {Array<Array<Point>>} polygon An outer ring followed by holes.
 * @param {number} firstPoint Index of the first point to use in each ring: 1 to skip the closing duplicates.
 * @returns {Array<number>} Triangles as indices into the used points of all rings in order.
 * @private
 */
export function triangulate(polygon: Point[][], firstPoint: 0 | 1 = 0): number[] {
    const vertices: number[] = [];
    const holes: number[] = [];
    flatten(polygon, firstPoint, vertices, holes);

    const indices = earcut(vertices, holes);
    if (lastDeviation() <= MAX_DEVIATION) return indices;

    const pieces = polysnap(polygon);
    // Keep polygons that are too thin to have any area left, since their outlines can still be visible.
    if (pieces.length === 0) return indices;

    polygon.length = 0;
    indices.length = 0;
    let offset = 0;
    for (const piece of pieces) {
        vertices.length = 0;
        holes.length = 0;
        flatten(piece, firstPoint, vertices, holes);
        for (const index of earcut(vertices, holes)) indices.push(offset + index);
        for (const ring of piece) polygon.push(ring);
        offset += vertices.length / 2;
    }
    return indices;
}

function flatten(polygon: Point[][], firstPoint: number, vertices: number[], holes: number[]) {
    for (let r = 0; r < polygon.length; r++) {
        const ring = polygon[r]!;
        if (ring.length === 0) continue;
        if (r > 0) holes.push(vertices.length / 2);
        for (let i = firstPoint; i < ring.length; i++) vertices.push(ring[i]!.x, ring[i]!.y);
    }
}
