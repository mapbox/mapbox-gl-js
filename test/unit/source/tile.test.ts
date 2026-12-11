import {describe, test, expect, vi} from '../../util/vitest';
import Tile from '../../../src/source/tile';
import {OverscaledTileID} from '../../../src/source/tile_id';
import writePbf from '../../../src/source/vector_tile_to_pbf';
import FeatureIndex from '../../../src/data/feature_index';
import {CollisionBoxArray} from '../../../src/data/array_types';
import {serialize, deserialize} from '../../../src/util/web_worker_transfer';
// @ts-expect-error: TypeScript does not know how to import .pbf files
import rawTileData from '../../fixtures/mbsv5-6-18-23.vector.pbf?arraybuffer';

import type GeoJSON from 'geojson';
import type Painter from '../../../src/render/painter';
import type {Bucket} from '../../../src/data/bucket';
import type {Feature} from '../../../src/source/geojson_wrapper';
import type {ExpiryData} from '../../../src/util/util';
import type {default as GeoJSONFeature} from '../../../src/util/vectortile_to_geojson';
import type {WorkerSourceVectorTileResult} from '../../../src/source/worker_source';

describe('querySourceFeatures', () => {
    const features: Feature[] = [{
        id: '1',
        type: 4,
        x: 0,
        y: 0,
        tags: {oneway: true}
    }];

    test('geojson tile', () => {
        const tile = new Tile(new OverscaledTileID(3, 0, 2, 1, 2), 512, 22);
        let result: GeoJSONFeature[] = [];

        tile.querySourceFeatures(result, {});
        expect(result.length).toEqual(0);

        const layers = {_geojsonTileLayer: features};
        tile.loadVectorData(
            createVectorData({rawTileData: writePbf(layers) as unknown as ArrayBuffer}),
            createPainter()
        );

        result = [];
        tile.querySourceFeatures(result);
        expect(result.length).toEqual(1);
        expect((result[0].geometry as GeoJSON.Point).coordinates).toEqual([-90, 0]);

        result = [];
        tile.querySourceFeatures(result, {});
        expect(result.length).toEqual(1);
        expect(result[0].properties).toEqual(features[0].tags);

        result = [];
        tile.querySourceFeatures(result, {filter: ['==', 'oneway', true]});
        expect(result.length).toEqual(1);

        result = [];
        tile.querySourceFeatures(result, {filter: ['!=', 'oneway', true]});
        expect(result.length).toEqual(0);

        result = [];
        const polygon = {type: "Polygon",  coordinates: [[[-91, -1], [-89, -1], [-89, 1], [-91, 1], [-91, -1]]]};
        tile.querySourceFeatures(result, {filter: ['within', polygon]});
        expect(result.length).toEqual(1);
    });

    test('geojson tile with array and object properties', () => {
        const tile = new Tile(new OverscaledTileID(3, 0, 2, 1, 2), 512, 22);
        const tags = {list: [1, 'a'], object: {a: 1}, json: '[1,"a"]'};
        tile.loadVectorData(
            createVectorData({rawTileData: writePbf({_geojsonTileLayer: [{id: 1, type: 4, x: 0, y: 0, tags}]}) as unknown as ArrayBuffer}),
            createPainter()
        );

        const all: GeoJSONFeature[] = [];
        tile.querySourceFeatures(all, {});
        const filtered: GeoJSONFeature[] = [];
        tile.querySourceFeatures(filtered, {filter: ['==', ['at', 1, ['get', 'list']], 'a']});

        expect({properties: all.map(f => f.properties), filtered: filtered.length}).toEqual({properties: [tags], filtered: 1});
    });

    test('empty geojson tile', () => {
        const tile = new Tile(new OverscaledTileID(1, 0, 1, 1, 1), 512, 22);
        let result: GeoJSONFeature[] = [];

        tile.querySourceFeatures(result, {});
        expect(result.length).toEqual(0);

        const layers: Record<string, Feature[]> = {_geojsonTileLayer: []};
        tile.latestRawTileData = writePbf(layers) as unknown as ArrayBuffer;

        result = [];
        expect(() => { tile.querySourceFeatures(result); }).not.toThrowError();
        expect(result.length).toEqual(0);
    });

    test('vector tile', () => {
        const tile = new Tile(new OverscaledTileID(1, 0, 1, 1, 1), 512, 22);
        let result: GeoJSONFeature[] = [];

        result = [];
        tile.querySourceFeatures(result, {});
        expect(result.length).toEqual(0);

        tile.loadVectorData(
            createVectorData({rawTileData: rawTileData as ArrayBuffer}),
            createPainter()
        );

        result = [];
        tile.querySourceFeatures(result, {'sourceLayer': 'does-not-exist'});
        expect(result.length).toEqual(0);

        result = [];
        tile.querySourceFeatures(result, {'sourceLayer': 'road'});
        expect(result.length).toEqual(3);

        result = [];
        tile.querySourceFeatures(result, {'sourceLayer': 'road', filter: ['==', 'class', 'main']});
        expect(result.length).toEqual(1);

        result = [];
        tile.querySourceFeatures(result, {'sourceLayer': 'road', filter: ['!=', 'class', 'main']});
        expect(result.length).toEqual(2);
    });

    test('loadVectorData unloads existing data before overwriting it', () => {
        const tile = new Tile(new OverscaledTileID(1, 0, 1, 1, 1), 512, 22);
        tile.state = 'loaded';
        vi.spyOn(tile, 'unloadVectorData').mockImplementation(() => {});
        const painter: Painter = {} as Painter;

        tile.loadVectorData(null, painter);

        expect(tile.unloadVectorData).toHaveBeenCalledWith();
    });

    test('loadVectorData preserves the most recent rawTileData', () => {
        const tile = new Tile(new OverscaledTileID(1, 0, 1, 1, 1), 512, 22);
        tile.state = 'loaded';

        tile.loadVectorData(
            createVectorData({rawTileData: rawTileData as ArrayBuffer}),
            createPainter()
        );
        tile.loadVectorData(
            createVectorData(),
            createPainter()
        );

        const features: GeoJSONFeature[] = [];
        tile.querySourceFeatures(features, {'sourceLayer': 'road'});
        expect(features.length).toEqual(3);
    });
});

describe('Tile#isLessThan', () => {
    test('correctly sorts tiles', () => {
        const tiles = [
            new OverscaledTileID(9, 0, 9, 146, 195),
            new OverscaledTileID(9, 0, 9, 147, 195),
            new OverscaledTileID(9, 0, 9, 148, 195),
            new OverscaledTileID(9, 0, 9, 149, 195),
            new OverscaledTileID(9, 1, 9, 144, 196),
            new OverscaledTileID(9, 0, 9, 145, 196),
            new OverscaledTileID(9, 0, 9, 146, 196),
            new OverscaledTileID(9, 1, 9, 147, 196),
            new OverscaledTileID(9, 0, 9, 145, 194),
            new OverscaledTileID(9, 0, 9, 149, 196),
            new OverscaledTileID(10, 0, 10, 293, 391),
            new OverscaledTileID(10, 0, 10, 291, 390),
            new OverscaledTileID(10, 1, 10, 293, 390),
            new OverscaledTileID(10, 0, 10, 294, 390),
            new OverscaledTileID(10, 0, 10, 295, 390),
            new OverscaledTileID(10, 0, 10, 291, 391),
        ];

        const sortedTiles = tiles.sort((a, b) => { return a.isLessThan(b) ? -1 : b.isLessThan(a) ? 1 : 0; });

        expect(sortedTiles).toEqual([
            new OverscaledTileID(9, 0, 9, 145, 194),
            new OverscaledTileID(9, 0, 9, 145, 196),
            new OverscaledTileID(9, 0, 9, 146, 195),
            new OverscaledTileID(9, 0, 9, 146, 196),
            new OverscaledTileID(9, 0, 9, 147, 195),
            new OverscaledTileID(9, 0, 9, 148, 195),
            new OverscaledTileID(9, 0, 9, 149, 195),
            new OverscaledTileID(9, 0, 9, 149, 196),
            new OverscaledTileID(10, 0, 10, 291, 390),
            new OverscaledTileID(10, 0, 10, 291, 391),
            new OverscaledTileID(10, 0, 10, 293, 391),
            new OverscaledTileID(10, 0, 10, 294, 390),
            new OverscaledTileID(10, 0, 10, 295, 390),
            new OverscaledTileID(9, 1, 9, 144, 196),
            new OverscaledTileID(9, 1, 9, 147, 196),
            new OverscaledTileID(10, 1, 10, 293, 390),
        ]);
    });
});

describe('expiring tiles', () => {
    test('regular tiles do not expire', () => {
        const tile = new Tile(new OverscaledTileID(1, 0, 1, 1, 1), 512, 22);
        tile.state = 'loaded';
        tile.timeAdded = Date.now();

        expect((tile as Tile & ExpiryData).cacheControl).toBeFalsy();
        expect((tile as Tile & ExpiryData).expires).toBeFalsy();
    });

    test('set, get expiry', () => {
        const tile = new Tile(new OverscaledTileID(1, 0, 1, 1, 1), 512, 22);
        tile.state = 'loaded';
        tile.timeAdded = Date.now();

        expect((tile as Tile & ExpiryData).cacheControl).toBeFalsy();
        expect((tile as Tile & ExpiryData).expires).toBeFalsy();

        tile.setExpiryData({
            cacheControl: 'max-age=60'
        });

        // times are fuzzy, so we'll give this a little leeway:
        let expiryTimeout = tile.getExpiryTimeout() as number;
        expect(expiryTimeout >= 56000 && expiryTimeout <= 60000).toBeTruthy();

        const date = new Date();
        date.setMinutes(date.getMinutes() + 10);
        date.setMilliseconds(0);

        tile.setExpiryData({
            expires: date.toString()
        });

        expiryTimeout = tile.getExpiryTimeout() as number;
        expect(expiryTimeout > 598000 && expiryTimeout < 600000).toBeTruthy();
    });

    test('exponential backoff handling', () => {
        const tile = new Tile(new OverscaledTileID(1, 0, 1, 1, 1), 512, 22);
        tile.state = 'loaded';
        tile.timeAdded = Date.now();

        tile.setExpiryData({
            cacheControl: 'max-age=10'
        });

        const expiryTimeout = tile.getExpiryTimeout() as number;
        expect(expiryTimeout >= 8000 && expiryTimeout <= 10000).toBeTruthy();

        const justNow = new Date();
        justNow.setSeconds(justNow.getSeconds() - 1);

        // every time we set a tile's expiration to a date already expired,
        // it assumes it comes from a new HTTP response, so this is counted
        // as an extra expired tile request
        tile.setExpiryData({
            expires: justNow
        });
        expect(tile.getExpiryTimeout()).toEqual(1000);

        tile.setExpiryData({
            expires: justNow
        });
        expect(tile.getExpiryTimeout()).toEqual(2000);
        tile.setExpiryData({
            expires: justNow
        });
        expect(tile.getExpiryTimeout()).toEqual(4000);

        tile.setExpiryData({
            expires: justNow
        });
        expect(tile.getExpiryTimeout()).toEqual(8000);
    });

    test('sets lastModifiedTime from the Last-Modified value', () => {
        const tile = new Tile(new OverscaledTileID(1, 0, 1, 1, 1), 512, 22);
        tile.setExpiryData({lastModified: 'Wed, 21 Oct 2015 07:28:00 GMT'});
        expect(tile.lastModifiedTime).toEqual(Date.UTC(2015, 9, 21, 7, 28));
    });

    test('clears lastModifiedTime when a response has no Last-Modified value', () => {
        const tile = new Tile(new OverscaledTileID(1, 0, 1, 1, 1), 512, 22);
        tile.setExpiryData({lastModified: 'Wed, 21 Oct 2015 07:28:00 GMT'});
        tile.setExpiryData({lastModified: null});
        expect(tile.lastModifiedTime).toBeNull();
    });

    test('keeps lastModifiedTime when the data has no headers', () => {
        const tile = new Tile(new OverscaledTileID(1, 0, 1, 1, 1), 512, 22);
        tile.setExpiryData({lastModified: 'Wed, 21 Oct 2015 07:28:00 GMT'});
        tile.setExpiryData({});
        expect(tile.lastModifiedTime).toEqual(Date.UTC(2015, 9, 21, 7, 28));
    });

    test('ignores an invalid Last-Modified value', () => {
        const tile = new Tile(new OverscaledTileID(1, 0, 1, 1, 1), 512, 22);
        tile.setExpiryData({lastModified: 'not a date'});
        expect(tile.lastModifiedTime).toBeNull();
    });
});

function createVectorData(options?: {buckets?: Bucket[]; rawTileData?: ArrayBuffer}): WorkerSourceVectorTileResult {
    const collisionBoxArray = new CollisionBoxArray();
    return ({collisionBoxArray: deserialize(serialize(collisionBoxArray)),
        featureIndex: deserialize(serialize(new FeatureIndex(new OverscaledTileID(1, 0, 1, 1, 1)))),
        buckets: [], ...options}) as WorkerSourceVectorTileResult;
}

function createPainter(styleStub = {}): Painter {
    return {style: styleStub} as Painter;
}
