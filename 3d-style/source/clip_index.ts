import Point from '@mapbox/point-geometry';
import EXTENT from '../../src/style-spec/data/extent';
import {LayerTypeMask} from '../util/conflation';
import {getOuterScopeFromFQID} from '../../src/util/fqid';
import {footprintsIntersect, pointInFootprint, regionsOverlap, transformAabbToMerc, transformAabbToTile, transformPointToTile} from './replacement_source';

import type {CanonicalTileID, UnwrappedTileID} from '../../src/source/tile_id';
import type Tile from '../../src/source/tile';
import type {Footprint} from '../util/conflation';
import type SourceCache from '../../src/source/source_cache';
import type ClipStyleLayer from '../../src/style/style_layer/clip_style_layer';
import type Style from '../../src/style/style';
import type {TypedStyleLayer} from '../../src/style/style_layer/typed_style_layer';

// A clip polygon in the coordinate space of the tile it was requested for
export type ClipRegion = {
    min: Point;
    max: Point;
    footprint: Footprint;
    footprintTileId: UnwrappedTileID;
};

type ClipRegionData = {
    min: Point // in mercator;
    max: Point;
    footprint: Footprint;
    tileId: UnwrappedTileID;
};

type Rect = {
    min: Point;
    max: Point;
};

// What a clip source's regions are computed from: its renderable tiles whose polygons are known, with the
// footprints of their buckets. Comparing it is much cheaper than recomputing the regions.
type SourceSignature = {
    tileKeys: Array<number>;
    footprints: Array<Array<Footprint> | null>;
};

// The clips affecting one layer, with the index they belong to
export type LayerClipping = {
    clipIndex: ClipIndex;
    clips: ReadonlyArray<ActiveClip>;
};

// A layer whose polygons a clip layer clips with
export type ClipSource = {
    cache: SourceCache;
    layer: TypedStyleLayer;
};

export type ClipDescription = {
    layer: ClipStyleLayer;
    // Empty when the polygons aren't available, so the clip data is unknown everywhere
    sources: Array<ClipSource>;
    clipMask: number;
    clipScope: Array<string>;
};

// A clip layer that is active this frame, and the polygons of its visible tiles
export class ActiveClip {
    layer: ClipStyleLayer;
    sources: Array<ClipSource>;
    // Position of the clip layer in the style's layer order
    order: number;
    clipMask: number;
    clipScope: Array<string>;
    regions: Array<ClipRegionData>;
    min: Point;
    max: Point;
    // Bumps whenever the regions change
    version: number;
    // What the regions were last computed from, or null before the first update
    signatures: Array<SourceSignature> | null;

    constructor(description: ClipDescription, order: number) {
        this.layer = description.layer;
        this.sources = description.sources;
        this.order = order;
        this.clipMask = description.clipMask;
        this.clipScope = description.clipScope;
        this.regions = [];
        this.min = new Point(Infinity, Infinity);
        this.max = new Point(-Infinity, -Infinity);
        this.version = 0;
        this.signatures = null;
    }
}

function scopeSkipsClipping(scope: string, scopes: Array<string>): boolean {
    if (scopes.length === 0) return false;
    let current: string = scope;
    while (current !== '') {
        if (scopes.includes(current)) return false;
        current = getOuterScopeFromFQID(current);
    }
    return true;
}

function sameSources(a: Array<ClipSource>, b: Array<ClipSource>): boolean {
    return a.length === b.length && a.every((source, i) => source.cache === b[i]!.cache && source.layer === b[i]!.layer);
}

function sameDescription(clip: ActiveClip, description: ClipDescription, order: number): boolean {
    return clip.order === order && clip.clipMask === description.clipMask && sameSources(clip.sources, description.sources) &&
        clip.clipScope.join('\u001F') === description.clipScope.join('\u001F');
}

// Clipping of symbols and 3D content by clip layers. Rebuilt by the painter every frame from the active clip
// layers; consumers ask which clips affect a layer (getClipsFor) and which clip polygons touch a tile
// (getRegionsForTile), and re-check when a clip's version changes.
export class ClipIndex {
    _clips: Array<ActiveClip>;
    _versionCounter: number;
    _updateTime: number;
    _targetsCache: Map<string, ReadonlyArray<ActiveClip> | null>;
    _targetsCacheOrderVersion: number;
    _positions: Map<string, number>;
    _positionsOrderVersion: number;

    constructor() {
        this._clips = [];
        this._versionCounter = 0;
        this._updateTime = 0;
        this._targetsCache = new Map();
        this._targetsCacheOrderVersion = -1;
        this._positions = new Map();
        this._positionsOrderVersion = -1;
    }

    // Bumps whenever any clip's regions change, or clips are added, removed or reconfigured
    get updateTime(): number {
        return this._updateTime;
    }

    get clips(): ReadonlyArray<ActiveClip> {
        return this._clips;
    }

    clear() {
        if (this._clips.length === 0) return;
        this._clips = [];
        this._targetsCache.clear();
        ++this._updateTime;
    }

    setClips(style: Style, descriptions: Array<ClipDescription>) {
        const positions = this._getPositions(style);
        let configChanged = descriptions.length !== this._clips.length;
        const clips: Array<ActiveClip> = [];

        for (let i = 0; i < descriptions.length; i++) {
            const description = descriptions[i]!;
            const order = positions.get(description.layer.fqid) ?? -1;
            let clip = this._clips[i];
            if (!clip || clip.layer !== description.layer || !sameDescription(clip, description, order)) {
                clip = new ActiveClip(description, order);
                configChanged = true;
            }
            if (this._updateClip(clip)) {
                clip.version = ++this._versionCounter;
                ++this._updateTime;
            }
            clips.push(clip);
        }

        this._clips = clips;

        if (configChanged) {
            this._targetsCache.clear();
            ++this._updateTime;
        }
    }

    // Returns the clips affecting a layer, or null when none do. The result is cached until the clips are
    // reconfigured or the layer order changes, so it can be compared by identity.
    getClipsFor(style: Style, layer: TypedStyleLayer): ReadonlyArray<ActiveClip> | null {
        if (this._clips.length === 0) return null;

        if (this._targetsCacheOrderVersion !== style._mergedOrderVersion) {
            this._targetsCache.clear();
            this._targetsCacheOrderVersion = style._mergedOrderVersion;
        }

        let result = this._targetsCache.get(layer.fqid);
        if (result !== undefined) return result;

        const position = this._getPositions(style).get(layer.fqid);
        const clips: Array<ActiveClip> = [];
        for (const clip of this._clips) {
            if (clipsLayer(style, clip, layer, position)) {
                clips.push(clip);
            }
        }

        result = clips.length > 0 ? clips : null;
        this._targetsCache.set(layer.fqid, result);
        return result;
    }

    // A number that changes whenever the regions of any of the given clips change
    getVersion(clips: ReadonlyArray<ActiveClip> | null): number {
        let version = 0;
        if (clips) {
            for (const clip of clips) version = Math.max(version, clip.version);
        }
        return version;
    }

    // The clips affecting a layer, prepared for testing the content of one of its tiles, or null when none
    // of them can affect the tile
    getTileClipping(clips: ReadonlyArray<ActiveClip> | null, id: UnwrappedTileID): TileClipping | null {
        if (!clips) return null;

        const tileBounds = transformAabbToMerc(new Point(0, 0), new Point(EXTENT, EXTENT), id);
        const regions: Array<ClipRegion> = [];
        for (const clip of clips) {
            if (!regionsOverlap(tileBounds, clip)) continue;

            for (const region of clip.regions) {
                if (!regionsOverlap(tileBounds, region)) continue;

                const bounds = transformAabbToTile(region.min, region.max, id);
                regions.push({
                    min: bounds.min,
                    max: bounds.max,
                    footprint: region.footprint,
                    footprintTileId: region.tileId
                });
            }
        }

        return regions.length > 0 ? new TileClipping(id.canonical, regions) : null;
    }

    // Whether a landmark is clipped, i.e. its footprint touches a polygon. Bounds are in mercator coordinates.
    isFootprintClipped(clips: ReadonlyArray<ActiveClip> | null, footprint: Footprint, tileId: UnwrappedTileID, bounds: Rect): boolean {
        if (!clips) return false;

        for (const clip of clips) {
            if (!regionsOverlap(bounds, clip)) continue;

            for (const region of clip.regions) {
                if (regionsOverlap(bounds, region) && footprintsIntersect(footprint, tileId, region.footprint, region.tileId)) {
                    return true;
                }
            }
        }

        return false;
    }

    _getPositions(style: Style): Map<string, number> {
        if (this._positionsOrderVersion !== style._mergedOrderVersion) {
            this._positions = new Map();
            for (let i = 0; i < style._mergedOrder.length; i++) {
                this._positions.set(style._mergedOrder[i]!, i);
            }
            this._positionsOrderVersion = style._mergedOrderVersion;
        }
        return this._positions;
    }

    // Returns whether the regions changed
    _updateClip(clip: ActiveClip): boolean {
        const signatures = clip.sources.map(({cache, layer}) => getSourceSignature(cache, layer));
        if (clip.signatures && sameSignatures(signatures, clip.signatures)) return false;
        clip.signatures = signatures;

        const regions: Array<ClipRegionData> = [];
        const min = new Point(Infinity, Infinity);
        const max = new Point(-Infinity, -Infinity);
        for (const {cache, layer} of clip.sources) {
            for (const id of cache.getVisibleCoordinates()) {
                const tile = cache.getTile(id);
                if (!isClipTileKnown(tile, layer)) continue;

                const footprints = getTileFootprints(tile, layer);
                if (!footprints) continue;

                const tileId = id.toUnwrapped();
                for (const footprint of footprints) {
                    const bounds = transformAabbToMerc(footprint.min, footprint.max, tileId);
                    regions.push({min: bounds.min, max: bounds.max, footprint, tileId});
                    min.x = Math.min(min.x, bounds.min.x);
                    min.y = Math.min(min.y, bounds.min.y);
                    max.x = Math.max(max.x, bounds.max.x);
                    max.y = Math.max(max.y, bounds.max.y);
                }
            }
        }

        const prev = clip.regions;
        let changed = regions.length !== prev.length;
        for (let i = 0; !changed && i < regions.length; i++) {
            changed = regions[i]!.footprint !== prev[i]!.footprint || regions[i]!.tileId.key !== prev[i]!.tileId.key;
        }

        clip.regions = regions;
        clip.min = min;
        clip.max = max;

        return changed;
    }
}

function getSourceType(style: Style, layer: TypedStyleLayer): string | undefined {
    const sourceCache = style.getLayerSourceCache(layer);
    return sourceCache ? sourceCache.getSource().type : undefined;
}

// A clip layer affects the layers below it. Symbols and models must also be of a type in clip-layer-types and
// within clip-layer-scope; landmarks, buildings and building fill-extrusions are always affected.
function clipsLayer(style: Style, clip: ActiveClip, layer: TypedStyleLayer, position: number | undefined): boolean {
    if (position === undefined || clip.order < position) return false;

    switch (layer.type) {
    case 'symbol':
        return !!(clip.clipMask & LayerTypeMask.Symbol) && !scopeSkipsClipping(layer.scope, clip.clipScope);
    case 'model': {
        const sourceType = getSourceType(style, layer);
        if (sourceType === 'batched-model') return true;
        return (sourceType === 'vector' || sourceType === 'geojson') && !!(clip.clipMask & LayerTypeMask.Model) && !scopeSkipsClipping(layer.scope, clip.clipScope);
    }
    case 'fill-extrusion':
    case 'building':
        return style.isLayerConflated(layer, style.getLayerSourceCache(layer)?.getSource() ?? null);
    default:
        return false;
    }
}

// A tile's clip data is known once it has loaded. A tile reloading (e.g. after the clip layer was added) may not
// have a bucket for the layer yet, which doesn't mean it has no polygons. Without a bucket, a loaded tile has none.
export function isClipTileKnown(tile: Tile, layer: TypedStyleLayer): boolean {
    return tile.hasData() && (tile.state !== 'reloading' || !!tile.getBucket(layer));
}

type FootprintBucket = {getClipFootprints?: () => Array<Footprint>} | null | undefined;

function getTileFootprints(tile: Tile, layer: TypedStyleLayer): Array<Footprint> | null {
    const bucket = tile.getBucket(layer) as FootprintBucket;
    return bucket && bucket.getClipFootprints ? bucket.getClipFootprints() : null;
}

function getSourceSignature(cache: SourceCache, layer: TypedStyleLayer): SourceSignature {
    const tileKeys: Array<number> = [];
    const footprints: Array<Array<Footprint> | null> = [];
    for (const key of cache.getRenderableIds()) {
        const tile = cache.getTileByID(key);
        if (!isClipTileKnown(tile, layer)) continue;
        tileKeys.push(key);
        footprints.push(getTileFootprints(tile, layer));
    }
    return {tileKeys, footprints};
}

function sameKeys(a: Array<number>, b: Array<number>): boolean {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
        if (a[i] !== b[i]) return false;
    }
    return true;
}

function sameSignatures(a: Array<SourceSignature>, b: Array<SourceSignature>): boolean {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
        const sa = a[i]!, sb = b[i]!;
        if (!sameKeys(sa.tileKeys, sb.tileKeys)) return false;
        // Footprints are compared by identity: a bucket's array only changes when it is rebuilt
        for (let j = 0; j < sa.footprints.length; j++) {
            if (sa.footprints[j] !== sb.footprints[j]) return false;
        }
    }
    return true;
}

// Tests content of one tile, in tile coordinates, against the polygons of the clips affecting its layer
export class TileClipping {
    canonical: CanonicalTileID;
    // The clip polygons touching the tile, which also remove fill-extrusions and buildings they touch
    regions: Array<ClipRegion>;

    constructor(canonical: CanonicalTileID, regions: Array<ClipRegion>) {
        this.canonical = canonical;
        this.regions = regions;
    }

    // Whether content anchored at a point is clipped
    isPointClipped(x: number, y: number): boolean {
        for (const region of this.regions) {
            if (region.min.x > x || x > region.max.x || region.min.y > y || y > region.max.y) continue;
            const p = transformPointToTile(x, y, this.canonical, region.footprintTileId.canonical);
            if (pointInFootprint(p, region.footprint)) return true;
        }
        return false;
    }
}
