import RasterArrayTileSource from '../src/source/raster_array_tile_source';
import {resolveRasterClips} from '../src/render/raster_mask';
import {addClipLayers, renderStencilClips, clearStencilClip, stencilModeWithClip} from '../src/render/stencil_clip';
// Side-effect import: registers the RasterArrayTile factory (see raster_array_plugin) so
// core's SourceCache can build tiles, and — transitively, via raster_array_tile_source —
// registers MRTData for main-thread deserialization.
import '../src/source/raster_array_tile';

export const RasterArray = {
    RasterArrayTileSource,
    resolveRasterClips,
    addClipLayers,
    renderStencilClips,
    clearStencilClip,
    stencilModeWithClip,
};
