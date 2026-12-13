import RasterArrayTileSource from '../src/source/raster_array_tile_source';
import {resolveRasterClips} from '../src/render/raster_mask';
import {addClipLayers, renderStencilClips, clearStencilClip, stencilModeWithClip} from '../src/render/stencil_clip';
import {ClipIndex} from '../3d-style/source/clip_index';
import {getClipDescription, clipLayerTargetsUseStencil, updateClipGeometryFlags} from '../src/style/clip_layer_resolution';
// Side-effect import: registers the RasterArrayTile factory (see raster_array_plugin) so
// core's SourceCache can build tiles, and — transitively, via raster_array_tile_source —
// registers MRTData for main-thread deserialization.
import '../src/source/raster_array_tile';

export const RasterUtils = {
    RasterArrayTileSource,
    ClipIndex,
    getClipDescription,
    clipLayerTargetsUseStencil,
    updateClipGeometryFlags,
    resolveRasterClips,
    addClipLayers,
    renderStencilClips,
    clearStencilClip,
    stencilModeWithClip,
};
