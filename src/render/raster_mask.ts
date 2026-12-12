import {makeFQID} from '../util/fqid';
import {warnOnce} from '../util/util';
import {isClipTileKnown} from '../../3d-style/source/clip_index';
import {addClipLayers} from './stencil_clip';

import type Painter from './painter';
import type {ActiveClip} from '../../3d-style/source/clip_index';
import type FillBucket from '../data/bucket/fill_bucket';
import type RasterStyleLayer from '../style/style_layer/raster_style_layer';
import type {TypedStyleLayer} from '../style/style_layer/typed_style_layer';
import type {StencilClip, StencilClipSource} from './stencil_clip';

/**
 * `raster-mask` clips a raster layer to the polygons of another (`fill`) layer, without
 * modifying that layer or requiring the raster layer to be reordered. The mask is drawn into the
 * stencil buffer (see `stencil_clip.ts`), with `hide` fallback: nothing is drawn where the mask
 * data isn't known yet.
 *
 * Only visible, non-elevated `fill` layers are supported as masks, and `raster-elevation > 0`
 * is unsupported because such layers leave the draped batch and take a different draw path.
 * Whenever the mask can't be satisfied — the referenced layer, import or featureset is missing,
 * not loaded yet or unsupported — the raster layer is not drawn at all, the same as where the
 * mask tiles haven't loaded.
 */

// The layer has a mask that can't be applied (see above), so it must not be drawn.
export type RasterMaskResolution = StencilClip | 'unavailable';

/**
 * Finds the layers that make up the mask.
 *
 * Without `raster-mask-import`, `maskId` is a layer in the raster layer's own scope.
 *
 * With `raster-mask-import`, `maskId` names a featureset published by that import, and the mask is
 * made of the layers the featureset selects.
 */
function getMaskLayers(style: Painter['style'], layer: RasterStyleLayer, maskId: string, importId: string | undefined): Array<TypedStyleLayer> {
    if (!importId) {
        const found = style.getLayer(makeFQID(maskId, layer.scope));
        if (!found) {
            warnOnce(`raster-mask: no layer found with id "${maskId}" (referenced by layer "${layer.id}"); the raster layer is not drawn.`);
            return [];
        }
        return [found];
    }

    const owner = style.getFragmentStyle(layer.scope);
    const fragment = owner ? owner.getFragmentStyle(importId) : undefined;
    if (!fragment) {
        warnOnce(`raster-mask: no import found with id "${importId}" (referenced by layer "${layer.id}"); the raster layer is not drawn.`);
        return [];
    }

    // The import's style is still loading: its featuresets and layers aren't known yet.
    if (!fragment._loaded || !fragment.stylesheet) return [];

    const featuresets = fragment.stylesheet.featuresets;
    const featureset = featuresets ? featuresets[maskId] : undefined;
    if (!featureset) {
        warnOnce(`raster-mask: import "${importId}" has no featureset "${maskId}" (referenced by layer "${layer.id}"); the raster layer is not drawn.`);
        return [];
    }

    const layers = new Set<TypedStyleLayer>();
    for (const selector of featureset.selectors!) {
        const found = fragment.getOwnLayer(selector.layer);
        if (found) layers.add(found);
    }
    if (!layers.size) {
        warnOnce(`raster-mask: featureset "${maskId}" of import "${importId}" selects no layers (referenced by layer "${layer.id}"); the raster layer is not drawn.`);
    }
    return Array.from(layers);
}

export function resolveRasterMask(painter: Painter, layer: RasterStyleLayer): RasterMaskResolution | null {
    const maskId = layer.paint.get('raster-mask');
    if (!maskId) return null;

    // Elevated rasters take a different draw path, with their own 3D stencil refs.
    if (layer.paint.get('raster-elevation') > 0) {
        warnOnce(`raster-mask: not supported together with "raster-elevation" (layer "${layer.id}"); the raster layer is not drawn.`);
        return 'unavailable';
    }

    const style = painter.style;
    const importId = layer.paint.get('raster-mask-import') || undefined;
    const terrainEnabled = !!(painter.terrain && painter.terrain.enabled);

    const sources: Array<StencilClipSource> = [];
    for (const maskLayer of getMaskLayers(style, layer, maskId, importId)) {
        // Only polygons can cover an area. A featureset may also select lines, symbols and so on.
        if (maskLayer.type !== 'fill') {
            warnOnce(`raster-mask: layer "${maskLayer.id}" is of type "${maskLayer.type}"; only "fill" layers are used as a mask (referenced by layer "${layer.id}").`);
            continue;
        }

        // Hidden layers have no geometry: their buckets are never built, and their source may not
        // be loaded at all.
        if (maskLayer.isHidden(painter.transform.zoom)) {
            warnOnce(`raster-mask: layer "${maskLayer.id}" is hidden at the current zoom or by its visibility, so it is not part of the mask of layer "${layer.id}". Use "fill-opacity": 0 to keep a mask layer invisible.`);
            continue;
        }

        // Elevated fills live in a separate buffer layout.
        if (maskLayer.is3D(terrainEnabled)) {
            warnOnce(`raster-mask: elevated fill layer "${maskLayer.id}" is not supported as a mask (referenced by layer "${layer.id}").`);
            continue;
        }

        const sourceCache = style.getLayerSourceCache(maskLayer);
        if (!sourceCache) {
            warnOnce(`raster-mask: no source found for layer "${maskLayer.id}" (referenced by layer "${layer.id}").`);
            continue;
        }

        const fillLayer = maskLayer;
        sources.push({
            sourceCache,
            isTileKnown: tile => isClipTileKnown(tile, fillLayer),
            getGeometry: tile => {
                const bucket = tile.getBucket(fillLayer) as FillBucket | null | undefined;
                const bufferData = bucket ? bucket.bufferData : null;
                if (!bufferData || !bufferData.layoutVertexBuffer || !bufferData.indexBuffer) return null;
                return {layoutVertexBuffer: bufferData.layoutVertexBuffer, indexBuffer: bufferData.indexBuffer, segments: bufferData.triangleSegments};
            }
        });
    }

    // Without any usable mask layer there is no clip data, so the raster layer is not drawn.
    if (!sources.length) return 'unavailable';

    return {
        sources,
        mode: layer.paint.get('raster-mask-mode') === 'clip-path-exclude' ? 'exclude' : 'intersect',
        fallback: 'hide'
    };
}

/**
 * The clips of a raster layer, in the order `renderStencilClips` expects: its `raster-mask` and the clip layers
 * targeting it (see `addClipLayers`). Returns null when it has none, and 'unavailable' when it must not be drawn.
 */
export function resolveRasterClips(painter: Painter, layer: RasterStyleLayer, clipLayers: ReadonlyArray<ActiveClip> | null): Array<StencilClip> | 'unavailable' | null {
    const mask = resolveRasterMask(painter, layer);
    if (mask === 'unavailable') return 'unavailable';

    const unsupported = layer.paint.get('raster-elevation') > 0 ? 'which uses raster-elevation' : null;
    return addClipLayers(layer.id, mask ? [mask] : [], clipLayers, unsupported);
}
