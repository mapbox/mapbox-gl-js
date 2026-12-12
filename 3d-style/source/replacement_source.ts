import Point from '@mapbox/point-geometry';
import EXTENT from '../../src/style-spec/data/extent';
import {triangleIntersectsTriangle, polygonContainsPoint} from '../../src/util/intersection_tests';

import type {UnwrappedTileID, CanonicalTileID} from '../../src/source/tile_id';
import type {Bucket} from '../../src/data/bucket';
import type {Footprint, TileFootprint} from '../util/conflation';
import type SourceCache from '../../src/source/source_cache';
import type {ActiveClip, ClipIndex} from './clip_index';

export const ReplacementOrderLandmark = Number.MAX_SAFE_INTEGER;
export const ReplacementOrderBuilding = ReplacementOrderLandmark - 1;

// Abstract interface that acts as a source for footprints used in the replacement process
interface FootprintSource {
    getSourceId: () => string;
    getFootprints: () => Array<TileFootprint>;
    getOrder: () => number;
    // Clips affecting the source's layer: landmarks touching their polygons are hidden
    getClips: () => ReadonlyArray<ActiveClip> | null;
}

type Region = {
    min: Point // in tile;
    max: Point;
    sourceId: string;
    footprint: Footprint;
    footprintTileId: UnwrappedTileID;
    order: number;
};

type RegionData = {
    min: Point // in mercator;
    max: Point;
    hiddenByOverlap: boolean;
    priority: number;
    tileId: UnwrappedTileID;
    footprint: Footprint;
    order: number;
    clips: ReadonlyArray<ActiveClip> | null;
};

class ReplacementSource {
    _updateTime: number;
    _sourceIds: Array<string>;
    _activeRegions: Array<RegionData>;
    _prevRegions: Array<RegionData>;
    _clipIndexUpdateTime: number;

    constructor() {
        this._updateTime = 0;
        this._sourceIds = [];
        this._activeRegions = [];
        this._prevRegions = [];
        this._clipIndexUpdateTime = 0;
    }

    clear() {
        if (this._activeRegions.length > 0) {
            ++this._updateTime;
        }

        this._activeRegions = [];
        this._prevRegions = [];
    }

    get updateTime(): number {
        return this._updateTime;
    }

    getReplacementRegionsForTile(id: UnwrappedTileID): Array<Region> {
        const tileBounds = transformAabbToMerc(new Point(0, 0), new Point(EXTENT, EXTENT), id);
        const result: Array<Region> = [];

        for (const region of this._activeRegions) {
            if (region.hiddenByOverlap) {
                continue;
            }

            if (!regionsOverlap(tileBounds, region)) {
                continue;
            }

            const bounds = transformAabbToTile(region.min, region.max, id);
            result.push({
                min: bounds.min,
                max: bounds.max,
                sourceId: this._sourceIds[region.priority]!,
                footprint: region.footprint,
                footprintTileId: region.tileId,
                order: region.order
            });
        }

        return result;
    }

    setSources(sources: Array<{
        layer: string;
        cache: SourceCache;
        order: number;
        clips: ReadonlyArray<ActiveClip> | null;
    }>, clipIndex: ClipIndex | null) {
        this._setSources(sources.map(source => {
            return {
                getSourceId: () => {
                    return source.cache.id;
                },
                getFootprints: () => {
                    const footprints: Array<TileFootprint> = [];

                    for (const id of source.cache.getVisibleCoordinates()) {
                        const tile = source.cache.getTile(id);
                        const bucket: Bucket | null | undefined = tile.buckets[source.layer];
                        if (bucket) {
                            bucket.updateFootprints(id.toUnwrapped(), footprints);
                        }
                    }

                    return footprints;
                },
                getOrder: () => {
                    return source.order;
                },
                getClips: () => {
                    return source.clips;
                }
            };
        }), clipIndex);
    }

    _addSource(source: FootprintSource) {
        const footprints = source.getFootprints();

        if (footprints.length === 0) {
            return;
        }
        const order = source.getOrder();
        const clips = source.getClips();

        for (const fp of footprints) {
            if (!fp.footprint) {
                continue;
            }

            const bounds = transformAabbToMerc(fp.footprint.min, fp.footprint.max, fp.id);

            this._activeRegions.push({
                min: bounds.min,
                max: bounds.max,
                hiddenByOverlap: false,
                priority: this._sourceIds.length,
                tileId: fp.id,
                footprint: fp.footprint,
                order,
                clips
            });
        }

        this._sourceIds.push(source.getSourceId());
    }

    _computeReplacement(clipIndex: ClipIndex | null) {
        this._activeRegions.sort((a, b) => {
            return a.priority - b.priority || comparePoint(a.min, b.min) || comparePoint(a.max, b.max) || a.order - b.order;
        });

        // Check if active regions have changed since last update
        let regionsChanged = this._activeRegions.length !== this._prevRegions.length;

        if (!regionsChanged) {
            let idx = 0;

            while (!regionsChanged && idx !== this._activeRegions.length) {
                const curr = this._activeRegions[idx]!;
                const prev = this._prevRegions[idx]!;

                regionsChanged = curr.priority !== prev.priority || !boundsEquals(curr, prev) || (curr.order !== prev.order) || curr.clips !== prev.clips;
                this._activeRegions[idx]!.hiddenByOverlap = prev.hiddenByOverlap;
                ++idx;
            }
        }

        // Landmarks are also hidden where clip layers above them have polygons
        const clipIndexUpdateTime = clipIndex ? clipIndex.updateTime : 0;
        const clipsChanged = clipIndexUpdateTime !== this._clipIndexUpdateTime;
        this._clipIndexUpdateTime = clipIndexUpdateTime;

        if (!regionsChanged && !clipsChanged) {
            return;
        }

        const hiddenBefore = regionsChanged ? null : this._activeRegions.map(region => region.hiddenByOverlap);

        const firstRegionOfNextPriority = (idx: number) => {
            const regs = this._activeRegions;

            if (idx >= regs.length) {
                return idx;
            }

            const priority = regs[idx]!.priority;
            while (idx < regs.length && regs[idx]!.priority === priority) {
                ++idx;
            }

            return idx;
        };

        // Travel through all regions and hide landmark regions overlapping with clip polygons
        // or with regions of higher priority.
        let rangeBegin = 0;
        let rangeEnd = firstRegionOfNextPriority(rangeBegin);

        while (rangeBegin !== rangeEnd) {
            let idx = rangeBegin;
            const prevRangeEnd = rangeBegin;

            while (idx !== rangeEnd) {
                const active = this._activeRegions[idx]!;

                // Go through each footprint in the current priority level
                // and check whether they've been occluded by any other regions
                // with higher priority
                active.hiddenByOverlap = active.order === ReplacementOrderLandmark && !!clipIndex &&
                    clipIndex.isFootprintClipped(active.clips, active.footprint, active.tileId, active);

                for (let prevIdx = 0; !active.hiddenByOverlap && prevIdx < prevRangeEnd; prevIdx++) {
                    const prev = this._activeRegions[prevIdx]!;

                    if (prev.hiddenByOverlap) {
                        continue;
                    }

                    if (active.order !== ReplacementOrderLandmark) {
                        continue;
                    }

                    if (regionsOverlap(active, prev)) {
                        active.hiddenByOverlap = footprintsIntersect(active.footprint, active.tileId, prev.footprint, prev.tileId);
                    }
                }

                ++idx;
            }

            rangeBegin = rangeEnd;
            rangeEnd = firstRegionOfNextPriority(rangeBegin);
        }

        if (!hiddenBefore || this._activeRegions.some((region, i) => region.hiddenByOverlap !== hiddenBefore[i])) {
            ++this._updateTime;
        }
    }

    _setSources(sources: Array<FootprintSource>, clipIndex: ClipIndex | null) {
        [this._prevRegions, this._activeRegions] = [this._activeRegions, []];
        this._sourceIds = [];

        for (let i = sources.length - 1; i >= 0; i--) {
            this._addSource(sources[i]!);
        }

        this._computeReplacement(clipIndex);
    }
}

function comparePoint(a: Point, b: Point): number {
    return a.x - b.x || a.y - b.y;
}

function boundsEquals(
    a: {
        min: Point;
        max: Point;
    },
    b: {
        min: Point;
        max: Point;
    },
): boolean {
    return comparePoint(a.min, b.min) === 0 && comparePoint(a.max, b.max) === 0;
}

function regionsOverlap(
    a: {
        min: Point;
        max: Point;
    },
    b: {
        min: Point;
        max: Point;
    },
): boolean {
    if (a.min.x > b.max.x || a.max.x < b.min.x)
        return false;
    else if (a.min.y > b.max.y || a.max.y < b.min.y)
        return false;
    return true;
}

function regionsEquals(a: Array<Region>, b: Array<Region>): boolean {
    if (a.length !== b.length) {
        return false;
    }

    for (let i = 0; i < a.length; i++) {
        if (a[i]!.sourceId !== b[i]!.sourceId || !boundsEquals(a[i]!, b[i]!) || a[i]!.order !== b[i]!.order) {
            return false;
        }
    }

    return true;
}

function transformAabbToMerc(min: Point, max: Point, id: UnwrappedTileID): {
    min: Point;
    max: Point;
} {
    const invExtent = 1.0 / EXTENT;
    const invTiles = 1.0 / (1 << id.canonical.z);

    const minx = (min.x * invExtent + id.canonical.x) * invTiles + id.wrap;
    const maxx = (max.x * invExtent + id.canonical.x) * invTiles + id.wrap;
    const miny = (min.y * invExtent + id.canonical.y) * invTiles;
    const maxy = (max.y * invExtent + id.canonical.y) * invTiles;

    return {
        min: new Point(minx, miny),
        max: new Point(maxx, maxy)
    };
}

function transformAabbToTile(min: Point, max: Point, id: UnwrappedTileID): {
    min: Point;
    max: Point;
} {
    const tiles = 1 << id.canonical.z;

    const minx = ((min.x - id.wrap) * tiles - id.canonical.x) * EXTENT;
    const maxx = ((max.x - id.wrap) * tiles - id.canonical.x) * EXTENT;
    const miny = (min.y * tiles - id.canonical.y) * EXTENT;
    const maxy = (max.y * tiles - id.canonical.y) * EXTENT;

    return {
        min: new Point(minx, miny),
        max: new Point(maxx, maxy)
    };
}

// Footprint triangle corners for the intersection tests, which take points; calls are synchronous
const fpA = new Point(0, 0);
const fpB = new Point(0, 0);
const fpC = new Point(0, 0);
const fpTriangle = [fpA, fpB, fpC];

function setFootprintTriangle(footprint: Footprint, triIdx: number) {
    const {vertices, indices} = footprint;
    const a = indices[triIdx * 3]! * 2, b = indices[triIdx * 3 + 1]! * 2, c = indices[triIdx * 3 + 2]! * 2;
    fpA.x = vertices[a]!; fpA.y = vertices[a + 1]!;
    fpB.x = vertices[b]!; fpB.y = vertices[b + 1]!;
    fpC.x = vertices[c]!; fpC.y = vertices[c + 1]!;
}

function footprintTrianglesIntersect(
    footprint: Footprint,
    vertices: Array<Point>,
    indices: Array<number> | Uint16Array | Uint32Array,
    indexOffset: number,
    indexCount: number,
    baseVertex: number,
    padding: number,
): boolean {
    const candidateTriangles: number[] = [];

    for (let i = indexOffset; i < indexOffset + indexCount; i += 3) {
        const a = vertices[indices[i + 0]! + baseVertex]!;
        const b = vertices[indices[i + 1]! + baseVertex]!;
        const c = vertices[indices[i + 2]! + baseVertex]!;

        const mnx = Math.min(a.x, b.x, c.x);
        const mxx = Math.max(a.x, b.x, c.x);
        const mny = Math.min(a.y, b.y, c.y);
        const mxy = Math.max(a.y, b.y, c.y);

        candidateTriangles.length = 0;
        footprint.grid.query(new Point(mnx, mny), new Point(mxx, mxy), candidateTriangles);

        for (let j = 0; j < candidateTriangles.length; j++) {
            setFootprintTriangle(footprint, candidateTriangles[j]!);

            if (triangleIntersectsTriangle(fpA, fpB, fpC, a, b, c, padding)) {
                return true;
            }
        }
    }

    return false;
}

function footprintsIntersect(a: Footprint, aTile: UnwrappedTileID, b: Footprint, bTile: UnwrappedTileID): boolean {
    if (!a || !b) {
        return false;
    }

    // Convert vertices of the smaller footprint to the coordinate space of the larger one
    const sameTile = aTile.canonical.equals(bTile.canonical) && aTile.wrap === bTile.wrap;
    if (!sameTile && b.vertices.length < a.vertices.length) {
        return footprintsIntersect(b, bTile, a, aTile);
    }

    const srcId = aTile.canonical;
    const dstId = bTile.canonical;
    const zDiff = Math.pow(2.0, dstId.z - srcId.z);

    const queryVertices: Array<Point> = [];
    for (let i = 0; i < a.vertices.length; i += 2) {
        const x = a.vertices[i], y = a.vertices[i + 1];
        queryVertices.push(sameTile ? new Point(x!, y!) : new Point(
            (x! + srcId.x * EXTENT) * zDiff - dstId.x * EXTENT,
            (y! + srcId.y * EXTENT) * zDiff - dstId.y * EXTENT));
    }

    return footprintTrianglesIntersect(b, queryVertices, a.indices, 0, a.indices.length, 0, 0);
}

function transformPointToTile(x: number, y: number, src: CanonicalTileID, dst: CanonicalTileID): Point {
    // convert a point in src tile coordinates to dst tile coordinates.
    const zDiff = Math.pow(2.0, dst.z - src.z);
    const xf = (x + src.x * EXTENT) * zDiff - dst.x * EXTENT;
    const yf = (y + src.y * EXTENT) * zDiff - dst.y * EXTENT;
    return new Point(xf, yf);
}

function pointInFootprint(p: Point, footprint: Footprint): boolean {
    // get a list of all triangles that potentially cover this point.
    const candidateTriangles: number[] = [];
    footprint.grid.queryPoint(p, candidateTriangles);

    // finally check if the point is in any of the triangles.
    for (let j = 0; j < candidateTriangles.length; j++) {
        setFootprintTriangle(footprint, candidateTriangles[j]!);

        if (polygonContainsPoint(fpTriangle, p)) {
            return true;
        }
    }

    return false;
}

export type {TileFootprint, FootprintSource, Region};
export {ReplacementSource, regionsEquals, regionsOverlap, footprintsIntersect, footprintTrianglesIntersect, transformAabbToMerc, transformAabbToTile, transformPointToTile, pointInFootprint};
