import Point from '@mapbox/point-geometry';

/**
 * Distinct edges, each as a pair of opposite directed ones, c and c ^ 1: heads[c] is the point c goes to, and flows[c]
 * is how many times the rings pass it. The ones from the same point are linked lists: first.get(point), then others[c].
 */
type Graph = {heads: number[]; flows: number[]; cuts: boolean[]; first: Map<number, number>; others: Array<number | undefined>};

type MidpointIndex = {ids: Uint32Array; xs: Int32Array; ys: Int32Array};

// Points are packed as (y << 16) | (x + 32768), so that comparing them as numbers orders them by y, then x.
const pack = (p: Point): number => (Math.round(p.y) << 16) | (Math.round(p.x) + 0x8000);
const getX = (p: number): number => (p & 0xffff) - 0x8000;
const getY = (p: number): number => p >> 16;

/**
 * Repair a polygon with integer snap rounding, filling its rings together by the non-zero rule, and split it along
 * cuts. Rings may cross, overlap and be closed or not, but holes have to be wound opposite to the outer ring.
 *
 * @param {Array<Array<Point>>} rings Rings with coordinates in Int16 range, which get rounded.
 * @param {Array<Array<Point>>} cuts Segments of two points to split the fill along, in the same range.
 * @returns {Array<Array<Array<Point>>>} Polygons to triangulate separately, each with an outer ring and holes, closed
 * and wound like in vector tiles (positive and negative area respectively). Pieces share the points along cuts.
 * @private
 */
export function polysnap(rings: Point[][], cuts?: Point[][]): Point[][][] {
    const from: number[] = [];
    const to: number[] = [];

    const addRing = (ring: Point[]) => {
        if (ring.length === 0) return;
        let a = pack(ring.at(-1)!);
        for (const p of ring) {
            const b = pack(p);
            if (a === b) continue;
            from.push(a);
            to.push(b);
            a = b;
        }
    };
    for (const ring of rings) addRing(ring);

    // A cut is a ring that goes there and back, so it adds nothing to the winding.
    const firstCut = from.length;
    if (cuts) for (const cut of cuts) addRing(cut);

    const graph = buildGraph(from, to, firstCut, findHits(from, to));
    return groupLoops(traceLoops(graph, findBoundary(graph)));
}

// Find the points each edge has to pass through, endpoints and rounded crossings whose pixels it meets, as
// keys that sort by the distance along the edge and end with the packed point.
function findHits(from: number[], to: number[]): number[][] {
    const n = from.length;
    const hits: number[][] = [];
    const crossings: Set<number> = new Set();

    // Record p if edge e passes its pixel, the half-open square around it.
    const addHit = (e: number, p: number) => {
        const a = from[e]!;
        const b = to[e]!;
        const ax = getX(a);
        const ay = getY(a);
        const px = getX(p) - ax;
        const py = getY(p) - ay;
        const dx = getX(b) - ax;
        const dy = getY(b) - ay;
        if (p === a || p === b || px * (px - dx) > 0 || py * (py - dy) > 0) return;
        const s = Math.abs(dx) + Math.abs(dy);
        const d = 2 * (dx * py - dy * px);
        // A line through just a corner of the square counts only at the lower left one.
        if (Math.abs(d) < s || (d === s && dx >= 0 && dy <= 0) || (d === -s && dx <= 0 && dy >= 0)) {
            (hits[e] ||= []).push((Math.abs(px) + Math.abs(py)) * 2 ** 32 + (p >>> 0));
        }
    };

    // Go through the edges by min y, testing each against the following ones until they start above it.
    const minYs = new Int32Array(n);
    for (let e = 0; e < n; e++) minYs[e] = getY(Math.min(from[e]!, to[e]!));
    const order = sortIds(minYs);
    for (let i = 0; i < n; i++) {
        const e = order[i]!;
        const ax = getX(from[e]!);
        const ay = getY(from[e]!);
        const bx = getX(to[e]!);
        const by = getY(to[e]!);
        const minX = Math.min(ax, bx);
        const maxX = Math.max(ax, bx);
        const maxY = Math.max(ay, by);
        for (let j = i + 1; j < n; j++) {
            const f = order[j]!;
            if (minYs[f]! > maxY) break;
            const cx = getX(from[f]!);
            const dx = getX(to[f]!);
            if ((cx > maxX && dx > maxX) || (cx < minX && dx < minX)) continue;
            const cy = getY(from[f]!);
            const dy = getY(to[f]!);
            // Every end of an edge starts another one, so test just the starts.
            addHit(e, from[f]!);
            addHit(f, from[e]!);

            const oa = orient(cx, cy, dx, dy, ax, ay);
            const ob = orient(cx, cy, dx, dy, bx, by);
            if (oa * ob >= 0 || orient(ax, ay, bx, by, cx, cy) * orient(ax, ay, bx, by, dx, dy) >= 0) continue;
            // This rounds exactly: a quotient of such integers is either a tie or further from it than the float error.
            const x = ax + Math.round((bx - ax) * oa / (oa - ob));
            const y = ay + Math.round((by - ay) * oa / (oa - ob));
            crossings.add((y << 16) | (x + 0x8000));
        }
    }

    // Crossings are found by y as packed points, so their order is all the index needed.
    const points = Int32Array.from(crossings).sort();
    for (let e = 0; points.length && e < n; e++) {
        const max = Math.max(from[e]!, to[e]!) | 0xffff;
        for (let i = lowerBound(points, Math.min(from[e]!, to[e]!) & ~0xffff); points[i]! <= max; i++) addHit(e, points[i]!);
    }
    return hits;
}

// Split the edges at their hits, merging the parts that coincide. Edges from firstCut on are cuts.
function buildGraph(from: number[], to: number[], firstCut: number, hits: number[][]): Graph {
    const heads: number[] = [];
    const flows: number[] = [];
    const cuts: boolean[] = [];
    const first: Map<number, number> = new Map();
    const others: Array<number | undefined> = [];

    const addEdge = (a: number, b: number, cut: boolean) => {
        let c = first.get(a);
        while (c !== undefined && heads[c] !== b) c = others[c];
        if (c === undefined) {
            c = heads.length;
            heads.push(b, a);
            flows.push(0, 0);
            cuts.push(false);
            others.push(first.get(a), first.get(b));
            first.set(a, c);
            first.set(b, c + 1);
        }
        flows[c]!++;
        cuts[c >> 1] ||= cut;
    };

    for (let e = 0; e < from.length; e++) {
        let a = from[e]!;
        const keys = hits[e];
        if (keys) for (const key of keys.sort((a, b) => a - b)) {
            const b = key | 0;
            if (a !== b) addEdge(a, b, e >= firstCut);
            a = b;
        }
        addEdge(a, to[e]!, e >= firstCut);
    }
    return {heads, flows, cuts, first, others};
}

// Mark directed edges with the fill on their left and none on their right, and cuts within the fill both ways.
function findBoundary({heads, flows, cuts}: Graph): Uint8Array {
    const index = indexMids(heads);
    const windings = new Int32Array(cuts.length);
    for (let c = 0; c < heads.length; c += 2) {
        const flow = flows[c]! - flows[c + 1]!;
        if (flow) castRays(heads[c + 1]!, heads[c]!, flow, index, windings);
    }

    const boundary = new Uint8Array(heads.length);
    for (let c = 0; c < heads.length; c += 2) {
        const flow = flows[c]! - flows[c + 1]!;
        // That's the winding to the left of the edge going up.
        const left = windings[c >> 1]! + (heads[c + 1]! < heads[c]! ? 0 : flow);
        const right = left - flow;
        if (!cuts[c >> 1] && (left === 0) === (right === 0)) continue;
        boundary[c] = +(left !== 0);
        boundary[c + 1] = +(right !== 0);
    }
    return boundary;
}

// Link boundary edges into loops, splitting them at repeated points.
function traceLoops({heads, first, others}: Graph, boundary: Uint8Array): number[][] {
    // Continue with the first edge clockwise from the way back, or back along a cut if there's no other.
    const next = (edge: number): number => {
        const p = heads[edge]!;
        const back = heads[edge ^ 1]!;
        const x = getX(p);
        const y = getY(p);
        const rx = getX(back) - x;
        const ry = getY(back) - y;
        let best = edge;
        let bestHalf = 5;
        let px = 0;
        let py = 0;
        for (let c = first.get(p); c !== undefined; c = others[c]) {
            if (!boundary[c]) continue;
            const dx = getX(heads[c]!) - x;
            const dy = getY(heads[c]!) - y;
            const cross = dx * ry - dy * rx;
            // The half turn it's in: under one, exactly one, over one or a full turn.
            const half = cross > 0 ? 1 : cross < 0 ? 3 : dx * rx + dy * ry > 0 ? 4 : 2;
            if (half < bestHalf || (half === bestHalf && px * dy - py * dx > 0)) {
                best = c;
                bestHalf = half;
                px = dx;
                py = dy;
            }
        }
        return best;
    };

    const loops: number[][] = [];
    const walk: number[] = [];
    const position: Map<number, number> = new Map();
    for (let start = 0; start < heads.length; start++) {
        for (let c = start; boundary[c] === 1; c = next(c)) {
            boundary[c] = 2; // passed
            const p = heads[c ^ 1]!;
            position.set(p, walk.length);
            walk.push(p);
            const i = position.get(heads[c]!);
            if (i === undefined) continue;
            const loop = walk.splice(i);
            for (const p of loop) position.delete(p);
            loops.push(loop);
        }
    }
    return loops;
}

// Turn loops into polygons: positive ones are outer rings, and each hole goes to the smallest one around it.
function groupLoops(loops: number[][]): Point[][][] {
    const areas = new Float64Array(loops.length);
    const outers: number[] = [];
    const holes: number[] = [];
    for (let i = 0; i < loops.length; i++) {
        areas[i] = ringArea(loops[i]!);
        if (areas[i]! > 0) outers.push(i);
        else if (areas[i]! < 0) holes.push(i);
    }
    outers.sort((a, b) => areas[b]! - areas[a]!);

    const polygons: Point[][][] = [];
    for (const i of outers) polygons.push([toRing(loops[i]!)]);
    if (polygons.length === 0) return polygons;

    // Going from larger to smaller, the last outer ring around a hole is its parent.
    const parents = new Uint32Array(holes.length);
    if (outers.length > 1 && holes.length) {
        const edges: number[] = [];
        for (const i of holes) edges.push(loops[i]![0]!, loops[i]![1]!);
        const index = indexMids(edges);
        const windings = new Int32Array(holes.length);
        for (let i = 0; i < outers.length; i++) {
            const points = loops[outers[i]!]!;
            const area = areas[outers[i]!]!;
            windings.fill(0);
            for (let k = 0, j = points.length - 1; k < points.length; j = k++) castRays(points[j]!, points[k]!, 1, index, windings);
            // A loop of cuts within the fill is both a hole and an outer ring of the same area.
            for (let h = 0; h < holes.length; h++) if (windings[h] && area > -areas[holes[h]!]!) parents[h] = i;
        }
    }
    for (let h = 0; h < holes.length; h++) polygons[parents[h]!]!.push(toRing(loops[holes[h]!]!));
    return polygons;
}

function toRing(points: number[]): Point[] {
    const ring: Point[] = [];
    for (const p of points) ring.push(new Point(getX(p), getY(p)));
    ring.push(ring[0]!.clone());
    return ring;
}

// Twice the signed area of a ring, with the same sign as calculateSignedArea.
function ringArea(ring: number[]): number {
    let sum = 0;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        sum += getX(ring[j]!) * getY(ring[i]!) - getX(ring[i]!) * getY(ring[j]!);
    }
    return sum;
}

// Doubled midpoints of edges, given as flat pairs of packed points, sorted by y.
function indexMids(edges: number[]): MidpointIndex {
    const n = edges.length >> 1;
    const mids = new Int32Array(n);
    for (let i = 0; i < n; i++) mids[i] = getY(edges[2 * i]!) + getY(edges[2 * i + 1]!);
    const ids = sortIds(mids);
    const xs = new Int32Array(n);
    const ys = new Int32Array(n);
    for (let k = 0; k < n; k++) {
        const i = ids[k]!;
        xs[k] = getX(edges[2 * i]!) + getX(edges[2 * i + 1]!);
        ys[k] = mids[i]!;
    }
    return {ids, xs, ys};
}

// Add the flow of edge ab to the windings of the doubled midpoints whose rays to the left cross it. The rays are
// tilted infinitesimally up, and the tests aren't short-circuited because they're too random to predict.
function castRays(a: number, b: number, flow: number, {ids, xs, ys}: MidpointIndex, windings: Int32Array) {
    const low = Math.min(a, b);
    const high = Math.max(a, b);
    const ax = 2 * getX(low);
    const ay = 2 * getY(low);
    const bx = 2 * getX(high);
    const by = 2 * getY(high);
    if (a < b) flow = -flow;
    for (let i = lowerBound(ys, ay); ys[i]! <= by; i++) {
        const x = xs[i]!;
        const y = ys[i]!;
        const crosses = (+(y > ay) | +(x >= ax)) & (+(y < by) | +(x < bx)) & +(orient(ax, ay, bx, by, x, y) < 0);
        windings[ids[i]!]! += flow & -crosses;
    }
}

// Indices of values (integers above -2^20) in their sorted order.
function sortIds(values: ArrayLike<number>): Uint32Array {
    const n = values.length;
    const keys = new Float64Array(n);
    for (let i = 0; i < n; i++) keys[i] = (values[i]! + 2 ** 20) * 2 ** 32 + i;
    keys.sort();
    const ids = new Uint32Array(n);
    for (let i = 0; i < n; i++) ids[i] = keys[i]! >>> 0;
    return ids;
}

// Index of the first of sorted values that's at least the given one.
function lowerBound(values: Int32Array, value: number): number {
    let lo = 0;
    let hi = values.length;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (values[mid]! < value) lo = mid + 1;
        else hi = mid;
    }
    return lo;
}

// Positive if a, b, c turn left with y up. Exact for Int16 coordinates, doubled or not.
function orient(ax: number, ay: number, bx: number, by: number, cx: number, cy: number): number {
    return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}
