import {test, describe, expect, vi} from '../../util/vitest';
import {getPNGResponse} from '../../util/network';
import VectorTileWorkerSource from '../../../src/source/vector_tile_worker_source';
import RasterTileSource from '../../../src/source/raster_tile_source';
import StyleLayerIndex from '../../../src/style/style_layer_index';
import {isHttpNotFound} from '../../../src/util/ajax';
import {getProjection} from '../../../src/geo/projection/index';
import {processTileJSON, resolveTileProvider} from '../../../src/source/tile_provider';
import {version} from '../../../package.json';
import {RequestManager} from '../../../src/util/mapbox';

import type {TileProvider, TileDataResponse} from '../../../src/source/tile_provider';
import type {RequestParameters, RequestTransformFunction} from '../../../src/util/ajax';
import type {WorkerSourceOptions, WorkerSourceVectorTileRequest} from '../../../src/source/worker_source';
import type {Map as MapboxMap} from '../../../src/ui/map';
import type RasterTile from '../../../src/source/tile';
import type Dispatcher from '../../../src/util/dispatcher';

type Tile = {z: number; x: number; y: number};
type TileOptions = {request: RequestParameters; signal: AbortSignal};

const actor = {send: () => {}, scheduler: undefined} as unknown as WorkerSourceOptions['actor'];

function makeParams(): WorkerSourceVectorTileRequest {
    return {
        type: 'vector',
        uid: 1,
        source: 'test-source',
        scope: '',
        tileID: {overscaledZ: 3, wrap: 0, canonical: {x: 1, y: 2, z: 3}},
        tileZoom: 3,
        zoom: 3,
        maxZoom: 22,
        tileSize: 512,
        pixelRatio: 1,
        showCollisionBoxes: false,
        promoteId: null,
        brightness: 0,
        scaleFactor: 1,
        lut: null,
        projection: getProjection({name: 'mercator'}),
        request: {url: 'http://example.com/tile'},
    } as unknown as WorkerSourceVectorTileRequest;
}

function makeSource(
    loadTileFn: (tile: Tile, options: TileOptions) => Promise<TileDataResponse<ArrayBuffer> | null>,
) {
    const provider: TileProvider<ArrayBuffer> = {
        loadTile(tile: Tile, options: TileOptions) { return loadTileFn(tile, options); }
    };
    return new VectorTileWorkerSource({
        actor,
        layerIndex: new StyleLayerIndex(),
        availableImages: [],
        availableModels: {},
        isSpriteLoaded: true,
        tileProvider: provider,
    });
}

test('loadTileData with provider - happy path with TileDataResponse', async () => {
    const data = new ArrayBuffer(8);
    const loadTile = vi.fn<(tile: Tile, options: TileOptions) => Promise<TileDataResponse<ArrayBuffer>>>()
        .mockResolvedValue({data, cacheControl: 'max-age=300', expires: 'Thu, 01 Jan 2099 00:00:00 GMT'});

    const source = makeSource(loadTile);
    const callback = vi.fn();

    source.loadTileData(makeParams(), callback);
    await vi.waitFor(() => expect(callback).toHaveBeenCalled());

    expect(callback).toHaveBeenCalledWith(null, {
        rawData: data,
        headers: new Headers([
            ['cache-control', 'max-age=300'],
            ['expires', 'Thu, 01 Jan 2099 00:00:00 GMT'],
        ]),
    });

    expect(loadTile).toHaveBeenCalledWith(
        {z: 3, x: 1, y: 2},
        expect.objectContaining({
            request: {url: 'http://example.com/tile'},
        }),
    );
});

test('loadTile with provider - null response produces 404 that triggers SourceCache overscaling', async () => {
    const source = makeSource(vi.fn().mockResolvedValue(null));

    // loadTile propagates the error from loadTileData as a rejection.
    // SourceCache._tileLoaded checks isHttpNotFound(err) to decide
    // whether to look up a parent tile for overscaling.
    const err = await source.loadTile(makeParams()).catch(e => e) as Error;
    expect(err).toBeInstanceOf(Error);
    expect(err.message).toBe('Tile not found');
    expect(isHttpNotFound(err)).toBe(true);
});

test('loadTileData with provider - {data: null} produces empty tile callback', async () => {
    const source = makeSource(vi.fn().mockResolvedValue({data: null}));
    const callback = vi.fn();

    source.loadTileData(makeParams(), callback);
    await vi.waitFor(() => expect(callback).toHaveBeenCalled());

    expect(callback).toHaveBeenCalledWith(null, null);
});

test('loadTileData with provider - rejection propagates as Error', async () => {
    const source = makeSource(vi.fn().mockRejectedValue(new Error('network failure')));
    const callback = vi.fn();
    source.loadTileData(makeParams(), callback);
    await vi.waitFor(() => expect(callback).toHaveBeenCalled());
    const err = callback.mock.calls[0][0] as Error;
    expect(err).toBeInstanceOf(Error);
    expect(err.message).toBe('network failure');
});

test('vector worker rejects ImageBitmap response with a clear error', async () => {
    const bitmap = await createImageBitmap(await getPNGResponse());
    const source = new VectorTileWorkerSource({
        actor,
        layerIndex: new StyleLayerIndex(),
        availableImages: [],
        availableModels: {},
        isSpriteLoaded: true,
        tileProvider: {loadTile: vi.fn().mockResolvedValue({data: bitmap})},
    });

    const callback = vi.fn();
    source.loadTileData(makeParams(), callback);
    await vi.waitFor(() => expect(callback).toHaveBeenCalled());

    const err = callback.mock.calls[0][0] as Error;
    expect(err).toBeInstanceOf(Error);
    expect(err.message).toMatch(/require ArrayBuffer/);
    expect(callback.mock.calls[0][1]).toBeUndefined();
});

test('loadTileData with provider - cancellation aborts and ignores settlement', async () => {
    let resolve: (value: TileDataResponse<ArrayBuffer>) => void = (_v) => {};
    const loadTile = vi.fn()
        .mockImplementation(() => {
            return new Promise<TileDataResponse<ArrayBuffer>>(r => { resolve = r; });
        });

    const source = makeSource(loadTile);
    const callback = vi.fn();

    const cancel = source.loadTileData(makeParams(), callback);

    cancel();

    // After cancel, callback should NOT have been called (abort just returns early)
    expect(callback).not.toHaveBeenCalled();

    resolve({data: new ArrayBuffer(4)});
    // Wait a tick - the abort guard should prevent callback from being called
    await new Promise<void>(r => { setTimeout(r, 10); });
    expect(callback).not.toHaveBeenCalled();
});

test('raster source forwards transformRequest headers to provider.loadTile', async () => {
    const transformRequest: RequestTransformFunction = (url) => ({url, headers: {Authorization: 'SECRET'}});
    const source = new RasterTileSource('id', {type: 'raster'}, {send() {}} as unknown as Dispatcher, undefined);
    source.map = {_requestManager: new RequestManager(transformRequest)} as unknown as MapboxMap;

    let capturedRequest: RequestParameters;
    const provider: TileProvider<ArrayBuffer> = {
        loadTile: vi.fn().mockImplementation((_tile: Tile, options: TileOptions) => {
            capturedRequest = options.request;
            return Promise.resolve(null);
        }),
    };
    const tile = {tileID: {canonical: {z: 0, x: 0, y: 0}}} as unknown as RasterTile;

    await new Promise(resolve => {
        source.loadTileWithProvider(tile, provider, 'http://example.com/tile.png', new AbortController(), () => resolve(undefined));
    });

    expect(capturedRequest.headers.Authorization).toBe('SECRET');
});

describe('processTileJSON', () => {
    function mockRequestManager(): RequestManager {
        return {
            canonicalizeTileset: vi.fn((_result: unknown, _url: unknown) => ['https://canonical/{z}/{x}/{y}']),
        } as unknown as RequestManager;
    }

    test('returns processed TileJSON when tileJSON is provided', () => {
        const rm = mockRequestManager();
        const options = {type: 'vector' as const, url: 'https://example.com/tiles'};
        const tileJSON = {tiles: ['https://example.com/{z}/{x}/{y}.pbf']};

        const result = processTileJSON(options, tileJSON, rm);
        expect(result).not.toBeInstanceOf(Error);
        expect(result).toHaveProperty('tiles');
    });

    test('falls back to options.tiles when tileJSON is null and tiles exist', () => {
        const rm = mockRequestManager();
        const tiles = ['https://example.com/{z}/{x}/{y}.pbf'];
        const options = {type: 'vector' as const, tiles};

        const result = processTileJSON(options, null, rm);
        expect(result).not.toBeInstanceOf(Error);
        expect(result).toEqual({tiles});
    });

    test('returns Error when tileJSON is null and no tiles available', () => {
        const rm = mockRequestManager();
        const options = {type: 'vector' as const, url: 'https://example.com/tiles'};

        const result = processTileJSON(options, null, rm);
        expect(result).toBeInstanceOf(Error);
        expect((result as Error).message).toBe('TileJSON is missing required "tiles" property');
    });

});

describe('resolveTileProvider', () => {
    test('defaults pmtiles to the provider file in the versioned GL JS CDN folder', () => {
        expect(resolveTileProvider({type: 'vector', url: 'https://example.com/a.pmtiles'})).toEqual({
            name: 'pmtiles',
            url: `https://api.mapbox.com/mapbox-gl-js/v${version}/mapbox-gl-pmtiles-provider.js`,
        });
    });
});
