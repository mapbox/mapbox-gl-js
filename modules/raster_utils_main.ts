import * as module from './raster_utils_main_imports';

export const RasterUtils: Partial<typeof module.RasterUtils> = module.RasterUtils;

export async function prepareRasterUtils(): Promise<void> { return Promise.resolve(); }
