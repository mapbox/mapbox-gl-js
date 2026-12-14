import Point from '@mapbox/point-geometry';
import EXTENT from '../../src/style-spec/data/extent';
import {LayerTypeMask} from '../util/conflation';
import {getOuterScopeFromFQID} from '../../src/util/fqid';
import {warnOnce} from '../../src/util/util';
import {footprintsIntersect, pointInFootprint, regionsOverlap, transformAabbToMerc, transformAabbToTile, transformPointToTile} from './replacement_source';

import type {CanonicalTileID, OverscaledTileID, UnwrappedTileID} from '../../src/source/tile_id';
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

// The inputs of a clip source's regions and coverage, much cheaper to compare than to recompute them
type SourceSignature = {
    tileKeys: Array<number>;
    footprints: Array<Array<Footprint>>;
    idealKeys: Array<number> | null;
};

export type ClipMode = 'exclude' | 'intersect';
export type ClipFallback = 'hide' | 'show';

// The clips affecting one layer, with the index they belong to
export type LayerClipping = {
    clipIndex: ClipIndex;
    clips: ReadonlyArray<ActiveClip>;
};

// A layer whose polygons a clip layer clips with: the clip layer itself, or a fill layer of its clip-layer-geometry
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
    targets: ReadonlySet<string> | null;
    mode: ClipMode;
    fallback: ClipFallback;
};

// A clip layer that is active this frame, the polygons of its visible tiles, and where its data is known
export class ActiveClip {
    layer: ClipStyleLayer;
    sources: Array<ClipSource>;
    // Position of the clip layer in the style's layer order
    order: number;
    clipMask: number;
    clipScope: Array<string>;
    // Explicit targets (clip-layer-layers), or null for implicit targeting
    targets: ReadonlySet<string> | null;
    mode: ClipMode;
    fallback: ClipFallback;
    regions: Array<ClipRegionData>;
    min: Point;
    max: Point;
    // Coverage (see getIdealTiles), tracked unless the clip can't hide anything where its data is
    // unknown (exclude + show). Null ideal tiles mean the data is unknown wherever it isn't rendered.
    idealTiles: Array<OverscaledTileID> | null;
    renderableTiles: Array<OverscaledTileID>;
    idealRects: Array<Rect> | null;
    renderableRects: Array<Rect>;
    // Bumps whenever the regions or the coverage change
    version: number;
    // What the regions and the coverage were last computed from, or null before the first update
    signatures: Array<SourceSignature> | null;

    constructor(description: ClipDescription, order: number) {
        this.layer = description.layer;
        this.sources = description.sources;
        this.order = order;
        this.clipMask = description.clipMask;
        this.clipScope = description.clipScope;
        this.targets = description.targets;
        this.mode = description.mode;
        this.fallback = description.fallback;
        this.regions = [];
        this.min = new Point(Infinity, Infinity);
        this.max = new Point(-Infinity, -Infinity);
        this.idealTiles = [];
        this.renderableTiles = [];
        this.idealRects = [];
        this.renderableRects = [];
        this.version = 0;
        this.signatures = null;
    }

    get tracksCoverage(): boolean {
        return this.mode === 'intersect' || this.fallback === 'hide';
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
    return clip.order === order && clip.clipMask === description.clipMask && clip.targets === description.targets &&
        clip.mode === description.mode && clip.fallback === description.fallback && sameSources(clip.sources, description.sources) &&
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
    hasStencilClips: boolean;

    constructor() {
        this._clips = [];
        this._versionCounter = 0;
        this._updateTime = 0;
        this._targetsCache = new Map();
        this._targetsCacheOrderVersion = -1;
        this._positions = new Map();
        this._positionsOrderVersion = -1;
        this.hasStencilClips = false;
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
        this.hasStencilClips = false;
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
            this._warnUnsupportedTargets(style);
            this.hasStencilClips = clips.some(clip => usesStencil(style, clip));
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
            if (clip.targets ? clip.targets.has(layer.fqid) && isSupportedTarget(style, layer) : clipsImplicitly(style, clip, layer, position)) {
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
        const tileClips: Array<TileClip> = [];
        const excludeRegions: Array<ClipRegion> = [];
        for (const clip of clips) {
            const regions: Array<ClipRegion> = [];
            if (regionsOverlap(tileBounds, clip)) {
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

            // Without coverage tracking, a clip can only affect the tile through its polygons
            if (!clip.tracksCoverage && regions.length === 0) continue;

            tileClips.push({
                mode: clip.mode,
                fallback: clip.fallback,
                regions,
                idealRects: clip.idealRects ? rectsInTile(clip.idealRects, tileBounds, id) : null,
                renderableRects: rectsInTile(clip.renderableRects, tileBounds, id)
            });
            if (clip.mode === 'exclude') excludeRegions.push(...regions);
        }

        return tileClips.length > 0 ? new TileClipping(id.canonical, tileClips, excludeRegions) : null;
    }

    // Whether a landmark is clipped: with exclude, when its footprint touches a polygon, and with intersect,
    // when its center is outside every polygon. Bounds are in mercator coordinates.
    isFootprintClipped(clips: ReadonlyArray<ActiveClip> | null, footprint: Footprint, tileId: UnwrappedTileID, bounds: Rect): boolean {
        if (!clips) return false;

        const x = (bounds.min.x + bounds.max.x) / 2;
        const y = (bounds.min.y + bounds.max.y) / 2;
        for (const clip of clips) {
            if (clip.tracksCoverage) {
                if (!isKnownAt(clip.idealRects, clip.renderableRects, x, y)) {
                    if (clip.fallback === 'hide') return true;
                    continue;
                }
                if (clip.mode === 'intersect') {
                    if (!regionsContainMercatorPoint(clip.regions, x, y)) return true;
                    continue;
                }
            }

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

    // Returns whether the regions or the coverage changed
    _updateClip(clip: ActiveClip): boolean {
        const signatures = clip.sources.map(({cache, layer}) => getSourceSignature(cache, layer));
        if (clip.signatures && sameSignatures(signatures, clip.signatures)) return false;
        clip.signatures = signatures;

        // With several sources, the data is known wherever any of them is (see getIdealTiles)
        const renderableTiles: Array<OverscaledTileID> = [];
        let idealTiles: Array<OverscaledTileID> | null = clip.sources.length > 0 ? [] : null;
        const regions: Array<ClipRegionData> = [];
        const min = new Point(Infinity, Infinity);
        const max = new Point(-Infinity, -Infinity);
        for (const {cache, layer} of clip.sources) {
            for (const id of cache.getVisibleCoordinates()) {
                const tile = cache.getTile(id);
                // Tiles whose polygons aren't known yet don't count as covered
                if (!isClipTileKnown(tile, layer)) continue;
                const footprints = getTileFootprints(tile, layer);
                if (!footprints) continue;

                renderableTiles.push(id);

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

            const sourceIdealTiles = getIdealTiles(cache);
            if (!sourceIdealTiles) idealTiles = null;
            else if (idealTiles) idealTiles.push(...sourceIdealTiles);
        }

        const prev = clip.regions;
        let changed = regions.length !== prev.length;
        for (let i = 0; !changed && i < regions.length; i++) {
            changed = regions[i]!.footprint !== prev[i]!.footprint || regions[i]!.tileId.key !== prev[i]!.tileId.key;
        }

        clip.regions = regions;
        clip.min = min;
        clip.max = max;

        if (clip.tracksCoverage) {
            if (!sameTiles(idealTiles, clip.idealTiles) || !sameTiles(renderableTiles, clip.renderableTiles)) {
                clip.idealTiles = idealTiles;
                clip.renderableTiles = renderableTiles;
                clip.idealRects = idealTiles ? idealTiles.map(tileRect) : null;
                clip.renderableRects = renderableTiles.map(tileRect);
                changed = true;
            }
        }

        return changed;
    }

    _warnUnsupportedTargets(style: Style) {
        for (const clip of this._clips) {
            if (!clip.targets) continue;
            for (const fqid of clip.targets) {
                const layer = style._mergedLayers[fqid];
                if (layer && !isSupportedTarget(style, layer)) {
                    warnOnce(`clip-layer-layers of "${clip.layer.id}" lists "${layer.id}", but ${layer.type} layers${layer.type === 'model' ? ' with this source type' : ''} can't be clipped.`);
                }
            }
        }
    }
}

function usesStencil(style: Style, clip: ActiveClip): boolean {
    if (clip.clipMask & (LayerTypeMask.Raster | LayerTypeMask.Custom)) return true;
    if (!clip.targets) return false;
    for (const fqid of clip.targets) {
        const layer = style._mergedLayers[fqid];
        if (layer && (layer.type === 'raster' || layer.type === 'custom')) return true;
    }
    return false;
}

function getSourceType(style: Style, layer: TypedStyleLayer): string | undefined {
    const sourceCache = style.getLayerSourceCache(layer);
    return sourceCache ? sourceCache.getSource().type : undefined;
}

// Layer types that clip layers can remove content from
function isSupportedTarget(style: Style, layer: TypedStyleLayer): boolean {
    switch (layer.type) {
    case 'symbol':
    case 'fill-extrusion':
    case 'building':
    case 'raster':
    case 'custom':
        return true;
    case 'model': {
        const sourceType = getSourceType(style, layer);
        return sourceType === 'vector' || sourceType === 'geojson' || sourceType === 'batched-model';
    }
    default:
        return false;
    }
}

// The implicit rule: a clip layer affects the layers below it. Symbols, models, rasters and custom layers must
// also be of a type in clip-layer-types and within clip-layer-scope; landmarks, buildings and building
// fill-extrusions are always affected.
function clipsImplicitly(style: Style, clip: ActiveClip, layer: TypedStyleLayer, position: number | undefined): boolean {
    if (position === undefined || clip.order < position) return false;

    switch (layer.type) {
    case 'symbol':
        return !!(clip.clipMask & LayerTypeMask.Symbol) && !scopeSkipsClipping(layer.scope, clip.clipScope);
    case 'raster':
        return !!(clip.clipMask & LayerTypeMask.Raster) && !scopeSkipsClipping(layer.scope, clip.clipScope);
    case 'custom':
        return !!(clip.clipMask & LayerTypeMask.Custom) && !scopeSkipsClipping(layer.scope, clip.clipScope);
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

type FootprintBucket = {getClipFootprints?: () => Array<Footprint> | null} | null | undefined;

// Shared so that tiles without polygons compare equal by identity (see sameSignatures)
const NO_FOOTPRINTS: Array<Footprint> = [];

// A tile's clip polygons, or null when its bucket hasn't kept them yet. A tile without a bucket has none.
function getTileFootprints(tile: Tile, layer: TypedStyleLayer): Array<Footprint> | null {
    const bucket = tile.getBucket(layer) as FootprintBucket;
    if (!bucket || !bucket.getClipFootprints) return NO_FOOTPRINTS;
    return bucket.getClipFootprints();
}

function getSourceSignature(cache: SourceCache, layer: TypedStyleLayer): SourceSignature {
    const tileKeys: Array<number> = [];
    const footprints: Array<Array<Footprint>> = [];
    for (const key of cache.getRenderableIds()) {
        const tile = cache.getTileByID(key);
        if (!isClipTileKnown(tile, layer)) continue;
        const tileFootprints = getTileFootprints(tile, layer);
        if (!tileFootprints) continue;
        tileKeys.push(key);
        footprints.push(tileFootprints);
    }
    const idealTiles = getIdealTiles(cache);
    return {tileKeys, footprints, idealKeys: idealTiles ? idealTiles.map(id => id.key) : null};
}

function sameKeys(a: Array<number> | null, b: Array<number> | null): boolean {
    if (a === b) return true;
    if (!a || !b || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
        if (a[i] !== b[i]) return false;
    }
    return true;
}

function sameSignatures(a: Array<SourceSignature>, b: Array<SourceSignature>): boolean {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
        const sa = a[i]!, sb = b[i]!;
        if (!sameKeys(sa.tileKeys, sb.tileKeys) || !sameKeys(sa.idealKeys, sb.idealKeys)) return false;
        // Footprints are compared by identity: a bucket's array only changes when it is rebuilt
        for (let j = 0; j < sa.footprints.length; j++) {
            if (sa.footprints[j] !== sb.footprints[j]) return false;
        }
    }
    return true;
}

// The tiles a clip source wants to render at this view. Its data is unknown inside them wherever it has no
// renderable tile, and known (as empty) outside them, e.g. outside its bounds or below its minzoom. Null
// when the data is unknown wherever it has no renderable tile: while the source's metadata is loading or
// failed to load, or while the source is paused (its ideal tiles aren't updated then).
export function getIdealTiles(cache: SourceCache): Array<OverscaledTileID> | null {
    return cache._sourceLoaded && !cache._paused ? cache._idealTileIDs : null;
}

function sameTiles(a: Array<OverscaledTileID> | null, b: Array<OverscaledTileID> | null): boolean {
    if (a === b) return true;
    if (!a || !b || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
        if (a[i]!.key !== b[i]!.key) return false;
    }
    return true;
}

function tileRect(id: OverscaledTileID): Rect {
    return transformAabbToMerc(new Point(0, 0), new Point(EXTENT, EXTENT), id.toUnwrapped());
}

function rectsInTile(rects: Array<Rect>, tileBounds: Rect, id: UnwrappedTileID): Array<Rect> {
    const result: Array<Rect> = [];
    for (const rect of rects) {
        if (regionsOverlap(tileBounds, rect)) result.push(transformAabbToTile(rect.min, rect.max, id));
    }
    return result;
}

function rectsContain(rects: Array<Rect>, x: number, y: number): boolean {
    for (const rect of rects) {
        if (rect.min.x <= x && x <= rect.max.x && rect.min.y <= y && y <= rect.max.y) return true;
    }
    return false;
}

function isKnownAt(idealRects: Array<Rect> | null, renderableRects: Array<Rect>, x: number, y: number): boolean {
    return (!!idealRects && !rectsContain(idealRects, x, y)) || rectsContain(renderableRects, x, y);
}

function regionsContainMercatorPoint(regions: Array<ClipRegionData>, x: number, y: number): boolean {
    for (const region of regions) {
        if (region.min.x > x || x > region.max.x || region.min.y > y || y > region.max.y) continue;

        const id = region.tileId;
        const tiles = 1 << id.canonical.z;
        const p = new Point(((x - id.wrap) * tiles - id.canonical.x) * EXTENT, (y * tiles - id.canonical.y) * EXTENT);
        if (pointInFootprint(p, region.footprint)) return true;
    }
    return false;
}

// A clip prepared for one tile: polygons and coverage in the tile's coordinates
type TileClip = {
    mode: ClipMode;
    fallback: ClipFallback;
    regions: Array<ClipRegion>;
    idealRects: Array<Rect> | null;
    renderableRects: Array<Rect>;
};

// Tests content of one tile, in tile coordinates, against the clips affecting its layer
export class TileClipping {
    canonical: CanonicalTileID;
    clips: Array<TileClip>;
    // Polygons of the exclude clips, which remove fill-extrusions and buildings they touch
    excludeRegions: Array<ClipRegion>;

    constructor(canonical: CanonicalTileID, clips: Array<TileClip>, excludeRegions: Array<ClipRegion>) {
        this.canonical = canonical;
        this.clips = clips;
        this.excludeRegions = excludeRegions;
    }

    // Whether content anchored at a point is clipped
    isPointClipped(x: number, y: number): boolean {
        for (const clip of this.clips) {
            if (this._isClipped(clip, x, y, true)) return true;
        }
        return false;
    }

    // Whether a footprint with the given center is clipped, apart from touching the polygons of exclude clips
    // (see excludeRegions)
    isCenterClipped(x: number, y: number): boolean {
        for (const clip of this.clips) {
            if (this._isClipped(clip, x, y, false)) return true;
        }
        return false;
    }

    _isClipped(clip: TileClip, x: number, y: number, testExcludePolygons: boolean): boolean {
        if (clip.mode === 'exclude' && clip.fallback === 'show') {
            // Unknown areas have no polygons yet, so they show content without a coverage test
            return testExcludePolygons && this._regionsContain(clip.regions, x, y);
        }
        if (!isKnownAt(clip.idealRects, clip.renderableRects, x, y)) {
            return clip.fallback === 'hide';
        }
        if (clip.mode === 'intersect') {
            return !this._regionsContain(clip.regions, x, y);
        }
        return testExcludePolygons && this._regionsContain(clip.regions, x, y);
    }

    _regionsContain(regions: Array<ClipRegion>, x: number, y: number): boolean {
        for (const region of regions) {
            if (region.min.x > x || x > region.max.x || region.min.y > y || y > region.max.y) continue;
            const p = transformPointToTile(x, y, this.canonical, region.footprintTileId.canonical);
            if (pointInFootprint(p, region.footprint)) return true;
        }
        return false;
    }
}
