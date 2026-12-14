import {warnOnce} from '../src/util/util';

import type * as RasterUtilsWorkerImports from './raster_utils_worker_imports';

// Live binding — set by `prepareRasterUtils()` once the raster-array worker chunk finishes
// loading. The worker checks it before invoking the source.
export let RasterArrayTileWorkerSource: typeof RasterUtilsWorkerImports.RasterArrayTileWorkerSource | undefined;

let pending: Promise<void> | null = null;

export function prepareRasterUtils(): Promise<void> {
    if (pending !== null) return pending;
    pending = import('./raster_utils_worker_imports').then((mod) => {
        RasterArrayTileWorkerSource = mod.RasterArrayTileWorkerSource;
    }).catch(() => {
        pending = null;
        warnOnce('Could not load raster utils module.');
    });
    return pending;
}
