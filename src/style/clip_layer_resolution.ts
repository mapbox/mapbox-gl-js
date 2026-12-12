import {warnOnce} from '../util/util';
import {makeFQID, getNameFromFQID} from '../util/fqid';
import {LayerTypeMask} from '../../3d-style/util/conflation';

import type Style from './style';
import type ClipStyleLayer from './style_layer/clip_style_layer';
import type FillStyleLayer from './style_layer/fill_style_layer';
import type {ClipDescription, ClipSource} from '../../3d-style/source/clip_index';
import type {ClipLayerFeaturesetTargetSpecification} from '../style-spec/types';

// Resolves what clip layers clip with and what they target. Lives in the lazily-loaded raster utils
// module with the ClipIndex; the style only keeps the caches and invalidates them.

const clipLayerTypeMasks: Record<'model' | 'symbol' | 'raster' | 'custom', number> = {
    model: LayerTypeMask.Model,
    symbol: LayerTypeMask.Symbol,
    raster: LayerTypeMask.Raster,
    custom: LayerTypeMask.Custom
};

// Describes a visible clip layer for the ClipIndex, or returns null when the clip layer's polygons
// can't be used yet (e.g. its source isn't used)
export function getClipDescription(style: Style, layer: ClipStyleLayer, zoom: number): ClipDescription | null {
    // Without polygon sources (e.g. an import still loading), the clip data is unknown
    const sources = getClipLayerSources(style, layer, zoom);
    if (!layer.clipLayerGeometry && (sources.length === 0 || !sources[0]!.cache.used)) return null;

    let clipMask = LayerTypeMask.None;
    for (const type of layer.layout.get('clip-layer-types')) {
        clipMask |= clipLayerTypeMasks[type];
    }
    const clipScope: string[] = [];
    for (const scope of layer.layout.get('clip-layer-scope')) {
        clipScope.push(makeFQID(scope, layer.scope));
    }
    return {
        layer,
        sources,
        clipMask,
        clipScope,
        targets: getClipLayerTargets(style, layer),
        mode: layer.layout.get('clip-layer-mode'),
        fallback: layer.getClipFallback()
    };
}

export function clipLayerTargetsUseStencil(style: Style, layer: ClipStyleLayer): boolean {
    const targets = getClipLayerTargets(style, layer);
    if (!targets) return false;
    for (const fqid of targets) {
        const target = style._mergedLayers[fqid];
        if (target && (target.type === 'raster' || target.type === 'custom')) return true;
    }
    return false;
}

// Returns the fqids of the layers explicitly targeted by a clip layer through clip-layer-layers, or null
// when the clip layer targets implicitly. String entries name layers in the clip layer's own style; layers of
// imported styles can only be targeted through featureset entries
export function getClipLayerTargets(style: Style, layer: ClipStyleLayer): ReadonlySet<string> | null {
    const entries = layer.clipLayerTargets;
    if (!entries) return null;

    const cached = style._clipLayerTargets.get(layer.fqid);
    if (cached && cached.entries === entries) return cached.targets;

    const targets = new Set<string>();
    for (const entry of entries) {
        if (typeof entry === 'string') {
            targets.add(makeFQID(entry, layer.scope));
        } else {
            for (const fqid of resolveClipLayerFeatureset(style, layer, entry)) targets.add(fqid);
        }
    }

    style._clipLayerTargets.set(layer.fqid, {entries, targets});
    return targets;
}

// The layers whose polygons a clip layer clips with: the clip layer itself, or the fill layers of its
// clip-layer-geometry. Empty when they aren't available, e.g. while an import is loading.
export function getClipLayerSources(style: Style, layer: ClipStyleLayer, zoom: number): Array<ClipSource> {
    if (!layer.clipLayerGeometry) {
        const cache = style.getLayerSourceCache(layer);
        return cache ? [{cache, layer}] : [];
    }

    const terrainEnabled = !!style.terrain;
    const sources: Array<ClipSource> = [];
    for (const fillLayer of getClipGeometryLayers(style, layer)) {
        // Hidden layers have no polygons: their buckets aren't built, and their source may not be loaded
        if (fillLayer.isHidden(zoom)) {
            warnOnce(`clip-layer-geometry of "${layer.id}": layer "${fillLayer.id}" is hidden at the current zoom or by its visibility, so its polygons aren't used. Use "fill-opacity": 0 to keep it invisible.`);
            continue;
        }
        // Elevated fills keep their polygons in another buffer layout
        if (fillLayer.is3D(terrainEnabled)) {
            warnOnce(`clip-layer-geometry of "${layer.id}": elevated fill layer "${fillLayer.id}" isn't supported.`);
            continue;
        }
        const cache = style.getLayerSourceCache(fillLayer);
        if (cache) sources.push({cache, layer: fillLayer});
    }
    return sources;
}

function getClipGeometryLayers(style: Style, layer: ClipStyleLayer): Array<FillStyleLayer> {
    const geometry = layer.clipLayerGeometry;
    if (!geometry) return [];
    const cached = style._clipLayerGeometry.get(layer.fqid);
    if (cached && cached.geometry === geometry) return cached.layers;

    const fqids = typeof geometry === 'string' ? [makeFQID(geometry, layer.scope)] : resolveClipLayerFeatureset(style, layer, geometry);
    const layers: Array<FillStyleLayer> = [];
    for (const fqid of fqids) {
        const fillLayer = style._mergedLayers[fqid];
        if (!fillLayer) {
            warnOnce(`clip-layer-geometry of "${layer.id}" references the layer "${getNameFromFQID(fqid)}", which doesn't exist.`);
        } else if (fillLayer.type !== 'fill') {
            // Only polygons cover an area; a featureset may also select lines, symbols and so on
            warnOnce(`clip-layer-geometry of "${layer.id}": layer "${fillLayer.id}" is of type "${fillLayer.type}"; only "fill" layers are used.`);
        } else {
            layers.push(fillLayer);
            if (!fillLayer.isClipGeometry) {
                // Buckets only keep their polygons once the layer is marked, so loaded tiles are built again
                fillLayer.isClipGeometry = true;
                const cache = style.getLayerSourceCache(fillLayer);
                if (cache) cache.reload();
            }
        }
    }

    style._clipLayerGeometry.set(layer.fqid, {geometry, layers});
    return layers;
}

// Unmarks the fill layers no clip layer uses as clip-layer-geometry anymore, so their buckets stop keeping
// polygons. Hidden clip layers count, so that zooming in and out doesn't reload the fill layers' sources.
export function updateClipGeometryFlags(style: Style) {
    if (!style._clipGeometryFlagsStale) return;
    style._clipGeometryFlagsStale = false;

    const used = new Set<FillStyleLayer>();
    for (const layer of Object.values(style._mergedLayers)) {
        if (layer.type === 'clip') {
            for (const fillLayer of getClipGeometryLayers(style, layer)) used.add(fillLayer);
        }
    }
    for (const layer of Object.values(style._mergedLayers)) {
        if (layer.type === 'fill' && layer.isClipGeometry && !used.has(layer)) layer.isClipGeometry = false;
    }
}

// Returns the fqids of the layers of a featureset referenced by a clip layer. importId is relative to the
// clip layer's own style
function resolveClipLayerFeatureset(style: Style, layer: ClipStyleLayer, {featuresetId, importId}: ClipLayerFeaturesetTargetSpecification): Array<string> {
    const owner = style.getFragmentStyle(layer.scope);
    if (!owner) return [];

    let target = owner;
    if (importId) {
        const fragment = owner.fragments.find(({id}) => id === importId);
        if (!fragment) {
            warnOnce(`clip-layer-layers of "${layer.id}" references the import "${importId}", which doesn't exist.`);
            return [];
        }
        target = fragment.style;
    }

    // An import that is still loading has no stylesheet yet
    if (!target.stylesheet) return [];

    if (!target.stylesheet.featuresets || !target.stylesheet.featuresets[featuresetId]) {
        warnOnce(`clip-layer-layers of "${layer.id}" references the featureset "${featuresetId}", which doesn't exist.`);
        return [];
    }

    return target.getFeaturesetLayers(featuresetId).map(l => l.fqid);
}
