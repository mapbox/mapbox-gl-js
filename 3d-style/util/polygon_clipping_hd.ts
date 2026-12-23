import {clipPolygon} from '../../src/util/polygon_clipping';
import {clipLines} from '../../src/util/line_clipping';
import {polysnap} from '../../src/util/polysnap';

import type Point from '@mapbox/point-geometry';
import type {EdgeIterator} from '../elevation/elevation_feature';

// Coordinate limit for cuts, as polysnap needs them in Int16 range
const MAX_COORD = (1 << 15) - 1;

/**
 * Clip a polygon with closed rings to a box.
 *
 * @private
 */
export function clip(polygon: Point[][], min: Point, max: Point): Point[][][] {
    let clipped = clipPolygon([polygon], min.x, max.x, 0);
    clipped = clipPolygon(clipped, min.y, max.y, 1);

    // Parts of a clipped ring can be connected along the box sides, and snapping separates them.
    return clipped.length ? polysnap(clipped[0]!) : [];
}

/**
 * Split a polygon along edges, each extended both ways by a fraction of its length. The pieces have exactly the
 * same points along the cuts, which elevated structures rely on to match their edges.
 *
 * @private
 */
export function polygonSubdivision(polygon: Point[][], subdivisionEdges: EdgeIterator, edgeExtension: number = 0): Point[][][] {
    const lines: Point[][] = [];
    for (; subdivisionEdges.valid(); subdivisionEdges.next()) {
        const [a, b] = subdivisionEdges.get();
        const extension = b.sub(a)._mult(edgeExtension);
        // The extensions are separate segments so that rounding them doesn't tilt the edge itself.
        lines.push([a.sub(extension)._round(), a], [a, b], [b, b.add(extension)._round()]);
    }

    return polysnap(polygon, clipLines(lines, -MAX_COORD, -MAX_COORD, MAX_COORD, MAX_COORD));
}
