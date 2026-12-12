import {warnOnce} from '../src/util/util';

import type {RasterUtils as RasterUtilsType} from './raster_utils_main_imports';

// The raster utils module holds the RasterArrayTileSource / RasterArrayTile classes, the MRT
// decoder, raster masks and clip layers (ClipIndex and stencil clipping). It is loaded lazily
// on first use of a `raster-array` source (see lazy_source_types), a `raster-mask` or a clip
// layer, so this code stays out of the always-loaded core bundle.
export const RasterUtils: Partial<typeof RasterUtilsType> = {};

let pending: Promise<void> | null = null;

export function prepareRasterUtils(): Promise<void> {
    if (pending !== null) return pending;
    pending = import('./raster_utils_main_imports').then(({RasterUtils: rasterUtilsModule}) => {
        Object.assign(RasterUtils, rasterUtilsModule);
    }).catch(() => {
        pending = null;
        warnOnce('Could not load raster utils module.');
    });
    return pending;
}
