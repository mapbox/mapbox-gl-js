import DepthMode from '../gl/depth_mode';
import StencilMode, {STENCIL_MASK_BIT} from '../gl/stencil_mode';
import ColorMode from '../gl/color_mode';
import CullFaceMode from '../gl/cull_face_mode';
import {clippingMaskUniformValues} from './program/clipping_mask_program';
import {getIdealTiles, isClipTileKnown} from '../../3d-style/source/clip_index';
import {warnOnce} from '../util/util';

import type Painter from './painter';
import type SourceCache from '../source/source_cache';
import type Tile from '../source/tile';
import type {OverscaledTileID} from '../source/tile_id';
import type VertexBuffer from '../gl/vertex_buffer';
import type IndexBuffer from '../gl/index_buffer';
import type SegmentVector from '../data/segment';
import type {ActiveClip, ClipFallback, ClipMode} from '../../3d-style/source/clip_index';
import type ClipBucket from '../data/bucket/clip_bucket';
import type FillBucket from '../data/bucket/fill_bucket';

/**
 * Clips layers per pixel (raster and custom layers, by clip layers and `raster-mask`) with polygons drawn
 * into the stencil buffer.
 *
 * The clip is the high stencil bit (`STENCIL_MASK_BIT`), set where the layer must not draw. No shader
 * changes are needed: GL tests `(ref & mask) FUNC (stencil & mask)`, and a clipped layer's tile refs stay in
 * the low 7 bits, so its `GEQUAL`/`EQUAL` tests fail wherever the bit is set.
 *
 *   intersect + hide: set all, clear the polygons
 *   intersect + show: set all, clear the ideal tiles, set the known tiles, clear the polygons
 *   exclude + show:   clear all, set the polygons
 *   exclude + hide:   clear all, set the ideal tiles, clear the known tiles, set the polygons
 *
 * See the render tests in `clip-layer/raster`, `clip-layer/custom` and `raster-mask`.
 */

export type ClipGeometry = {
    layoutVertexBuffer: VertexBuffer;
    indexBuffer: IndexBuffer;
    segments: SegmentVector;
};

export type StencilClipSource = {
    sourceCache: SourceCache;
    isTileKnown: (tile: Tile) => boolean;
    getGeometry: (tile: Tile) => ClipGeometry | null | undefined;
};

export type StencilClip = {
    // The clip polygons are the union of the geometry of all of these sources
    sources: Array<StencilClipSource>;
    mode: ClipMode;
    fallback: ClipFallback;
};

function clipCoordsFor(painter: Painter, sourceCache: SourceCache): Array<OverscaledTileID> {
    const {terrain} = painter;
    if (terrain && terrain.renderingToTexture) {
        // Under draping we are rendering into a single proxy tile's framebuffer, so we need
        // the clip source's tiles proxied into that same tile space.
        // ProxiedTileID extends OverscaledTileID and carries the proxy-space projMatrix.
        return terrain.getCurrentProxiedCoords(sourceCache.id) || [];
    }
    return sourceCache.getVisibleCoordinates();
}

function drawFullTarget(painter: Painter, ref: number) {
    const {context} = painter;
    const gl = context.gl;

    painter.getOrCreateProgram('clippingMask').draw(painter, gl.TRIANGLES,
        DepthMode.disabled,
        new StencilMode({func: gl.ALWAYS, mask: 0}, ref, STENCIL_MASK_BIT, gl.KEEP, gl.KEEP, gl.REPLACE),
        ColorMode.disabled, CullFaceMode.disabled,
        clippingMaskUniformValues(painter.identityMat),
        '$stencil-clip', painter.viewportBuffer,
        painter.quadTriangleIndexBuffer, painter.viewportSegments);
}

function drawTileFootprint(painter: Painter, tile: Tile | null | undefined, projMatrix: Float32Array, stencilMode: StencilMode) {
    const gl = painter.context.gl;
    // Proxy tiles are always in mercator space; see `Painter#_renderTileClippingMasks` for the
    // non-draped case.
    const {tileBoundsBuffer, tileBoundsIndexBuffer, tileBoundsSegments} = !tile || (painter.terrain && painter.terrain.renderingToTexture) ?
        painter.getMercatorTileBoundsBuffers() : painter.getTileBoundsBuffers(tile);

    painter.getOrCreateProgram('clippingMask').draw(painter, gl.TRIANGLES,
        DepthMode.disabled, stencilMode, ColorMode.disabled, CullFaceMode.disabled,
        clippingMaskUniformValues(projMatrix),
        '$stencil-clip', tileBoundsBuffer,
        tileBoundsIndexBuffer, tileBoundsSegments);
}

function drawGeometry(painter: Painter, geometry: ClipGeometry, coord: OverscaledTileID, stencilMode: StencilMode) {
    const gl = painter.context.gl;
    if (geometry.segments.get().length === 0) return;

    painter.getOrCreateProgram('clippingMask').draw(painter, gl.TRIANGLES,
        DepthMode.disabled, stencilMode, ColorMode.disabled, CullFaceMode.disabled,
        clippingMaskUniformValues(coord.projMatrix),
        '$stencil-clip', geometry.layoutVertexBuffer,
        geometry.indexBuffer, geometry.segments);
}

function drawIdealTiles(painter: Painter, sources: Array<StencilClipSource>, ref: number, stencilMode: StencilMode) {
    const {terrain, transform} = painter;
    const draped = !!terrain && terrain.renderingToTexture;

    if (sources.length === 0) {
        drawFullTarget(painter, ref);
        return;
    }

    for (const {sourceCache} of sources) {
        const idealTiles = getIdealTiles(sourceCache);
        if (!idealTiles) {
            drawFullTarget(painter, ref);
            return;
        }

        for (const tileID of idealTiles) {
            if (draped) {
                const matrix = terrain.getCurrentProxyMatrix(tileID);
                if (matrix) drawTileFootprint(painter, null, matrix, stencilMode);
            } else {
                drawTileFootprint(painter, sourceCache.getTileByID(tileID.key), transform.calculateProjMatrix(tileID.toUnwrapped()) as Float32Array, stencilMode);
            }
        }
    }
}

// An additive clip only removes content inside its polygons, so it can be drawn on top of other clips
export function isAdditiveClip(clip: StencilClip): boolean {
    return clip.mode === 'exclude' && clip.fallback === 'show';
}

// A clip layer drawn in the stencil buffer, with the polygons of its clip buckets, or of the fill buckets of its
// clip-layer-geometry
export function stencilClipForClipLayer(clip: ActiveClip): StencilClip {
    return {
        sources: clip.sources.map(({cache, layer}) => ({
            sourceCache: cache,
            isTileKnown: tile => isClipTileKnown(tile, layer),
            getGeometry: tile => {
                const bucket = tile.getBucket(layer);
                if (!bucket) return null;
                if (layer.type === 'clip') return (bucket as ClipBucket).clipGeometry;
                const {bufferData} = bucket as FillBucket;
                if (!bufferData.layoutVertexBuffer || !bufferData.indexBuffer) return null;
                return {layoutVertexBuffer: bufferData.layoutVertexBuffer, indexBuffer: bufferData.indexBuffer, segments: bufferData.triangleSegments};
            }
        })),
        mode: clip.mode,
        fallback: clip.fallback
    };
}

// A clip layer that can't be applied (`unsupported`, or another clip already needs the full algorithm) is
// ignored with `show` fallback, and makes the layer 'unavailable' with `hide`.
export function addClipLayers(layerId: string, clips: Array<StencilClip>, clipLayers: ReadonlyArray<ActiveClip> | null, unsupported: string | null): Array<StencilClip> | 'unavailable' | null {
    for (const clipLayer of clipLayers || []) {
        const clip = stencilClipForClipLayer(clipLayer);
        const ignored = clip.fallback === 'hide' ? `layer "${layerId}" is not drawn` : `it is drawn without this clip`;
        if (unsupported) {
            warnOnce(`clip layer "${clipLayer.layer.id}" can't clip layer "${layerId}", ${unsupported}; ${ignored}.`);
            if (clip.fallback === 'hide') return 'unavailable';
            continue;
        }
        if (!isAdditiveClip(clip) && clips.length > 0 && !isAdditiveClip(clips[0]!)) {
            warnOnce(`clip layer "${clipLayer.layer.id}" can't clip layer "${layerId}" together with another clip: only one clip using clip-layer-mode: intersect or clip-layer-fallback: hide is supported per layer; ${ignored}.`);
            if (clip.fallback === 'hide') return 'unavailable';
            continue;
        }
        if (isAdditiveClip(clip)) clips.push(clip);
        else clips.unshift(clip);
    }

    return clips.length > 0 ? clips : null;
}

function getKnownTiles(painter: Painter, clip: StencilClip): Array<{source: StencilClipSource, tile: Tile, coord: OverscaledTileID}> {
    const tiles: Array<{source: StencilClipSource, tile: Tile, coord: OverscaledTileID}> = [];
    for (const source of clip.sources) {
        for (const coord of clipCoordsFor(painter, source.sourceCache)) {
            const tile = source.sourceCache.getTile(coord);
            if (tile && source.isTileKnown(tile)) tiles.push({source, tile, coord});
        }
    }
    return tiles;
}

function drawPolygons(painter: Painter, tiles: Array<{source: StencilClipSource, tile: Tile, coord: OverscaledTileID}>, stencilMode: StencilMode) {
    for (const {source, tile, coord} of tiles) {
        const geometry = source.getGeometry(tile);
        if (geometry) drawGeometry(painter, geometry, coord, stencilMode);
    }
}

// At most one clip may be non-additive, and it must come first. Call immediately before the layer's tiles are
// drawn, after any other stencil allocation for the layer (which may clear the buffer), and call
// `clearStencilClip` once the layer has been drawn.
export function renderStencilClips(painter: Painter, clips: Array<StencilClip>) {
    const gl = painter.context.gl;
    const setBit = new StencilMode({func: gl.ALWAYS, mask: 0}, STENCIL_MASK_BIT, STENCIL_MASK_BIT, gl.KEEP, gl.KEEP, gl.REPLACE);
    const clearBit = new StencilMode({func: gl.ALWAYS, mask: 0}, 0, STENCIL_MASK_BIT, gl.KEEP, gl.KEEP, gl.REPLACE);

    let first = 0;
    if (clips.length > 0 && !isAdditiveClip(clips[0]!)) {
        renderStencilClip(painter, clips[0]!, setBit, clearBit);
        first = 1;
    } else {
        drawFullTarget(painter, 0);
    }

    for (let i = first; i < clips.length; i++) {
        drawPolygons(painter, getKnownTiles(painter, clips[i]!), setBit);
    }
}

function renderStencilClip(painter: Painter, clip: StencilClip, setBit: StencilMode, clearBit: StencilMode) {
    const tiles = getKnownTiles(painter, clip);

    // Start over the whole target, since earlier layers can leave the bit set (e.g. the stencil pass of
    // semi-transparent lines). Footprints go before polygons, so overlapping tiles don't overwrite drawn polygons.
    const intersect = clip.mode === 'intersect';
    drawFullTarget(painter, intersect ? STENCIL_MASK_BIT : 0);

    if (clip.fallback === (intersect ? 'show' : 'hide')) {
        const unknownRef = intersect ? 0 : STENCIL_MASK_BIT;
        drawIdealTiles(painter, clip.sources, unknownRef, intersect ? clearBit : setBit);
        for (const {tile, coord} of tiles) {
            drawTileFootprint(painter, tile, coord.projMatrix as Float32Array, intersect ? setBit : clearBit);
        }
    }

    drawPolygons(painter, tiles, intersect ? clearBit : setBit);
}

export function clearStencilClip(painter: Painter) {
    drawFullTarget(painter, 0);
}

export function stencilModeWithClip(painter: Painter, stencilMode: Readonly<StencilMode> | undefined): Readonly<StencilMode> {
    const gl = painter.context.gl;

    if (!stencilMode || stencilMode === StencilMode.disabled || stencilMode.test.mask === 0) {
        return new StencilMode({func: gl.EQUAL, mask: STENCIL_MASK_BIT}, 0, 0, gl.KEEP, gl.KEEP, gl.KEEP);
    }
    return stencilMode;
}
