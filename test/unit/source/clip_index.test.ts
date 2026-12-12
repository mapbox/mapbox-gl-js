// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-nocheck
/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument */
import {describe, test, expect} from '../../util/vitest';
import {newStubStyle} from '../style/utils';
import {ClipIndex, TileClipping} from '../../../3d-style/source/clip_index';
import {CanonicalTileID, OverscaledTileID} from '../../../src/source/tile_id';
import TriangleGridIndex from '../../../src/util/triangle_grid_index';
import EXTENT from '../../../src/style-spec/data/extent';
import Point from '@mapbox/point-geometry';
import {LayerTypeMask} from '../../../3d-style/util/conflation';
import {makeFQID} from '../../../src/util/fqid';

const empty = {type: 'geojson', data: {type: 'FeatureCollection', features: []}};

async function loadStyle(layers) {
    const {style} = newStubStyle();
    style.loadJSON({
        version: 8,
        sources: {
            points: empty,
            zones: empty,
            eraser: empty,
            composite: {type: 'vector', tiles: ['http://example.com/{z}/{x}/{y}.pbf']}
        },
        layers
    });
    await new Promise((resolve) => { style.on('style.load', resolve); });
    style.update({});
    return style;
}

function createClipIndex(style, clipIds) {
    const clipIndex = new ClipIndex();
    clipIndex.setClips(style, clipIds.map(id => {
        const layer = style.getOwnLayer(id);
        let clipMask = LayerTypeMask.None;
        for (const type of layer.layout.get('clip-layer-types')) {
            clipMask |= {model: LayerTypeMask.Model, symbol: LayerTypeMask.Symbol}[type];
        }
        const clipScope = layer.layout.get('clip-layer-scope').map(scope => makeFQID(scope, layer.scope));
        return {layer, sources: [{cache: style.getLayerSourceCache(layer), layer}], clipMask, clipScope};
    }));
    return clipIndex;
}

function getClipIdsFor(style, clipIndex, layerId) {
    const clips = clipIndex.getClipsFor(style, style.getOwnLayer(layerId));
    return clips ? clips.map(clip => clip.layer.id) : null;
}

const symbol = (id) => ({id, type: 'symbol', source: 'points'});
const geojsonExtrusion = (id) => ({id, type: 'fill-extrusion', source: 'zones'});
const buildingExtrusion = (id) => ({id, type: 'fill-extrusion', source: 'composite', 'source-layer': 'building'});
const clip = (id, layout = {}) => ({id, type: 'clip', source: 'eraser', layout});

describe('ClipIndex#getClipsFor', () => {
    test('returns a clip layer for a symbol layer below it with symbol in clip-layer-types', async () => {
        const style = await loadStyle([symbol('poi'), clip('eraser', {'clip-layer-types': ['symbol']})]);

        expect(getClipIdsFor(style, createClipIndex(style, ['eraser']), 'poi')).toEqual(['eraser']);
    });

    test('returns null for a symbol layer above a clip layer', async () => {
        const style = await loadStyle([clip('eraser', {'clip-layer-types': ['symbol']}), symbol('poi')]);

        expect(getClipIdsFor(style, createClipIndex(style, ['eraser']), 'poi')).toBe(null);
    });

    test('returns null for a symbol layer when symbol isn\'t in clip-layer-types', async () => {
        const style = await loadStyle([symbol('poi'), clip('eraser', {'clip-layer-types': ['model']})]);

        expect(getClipIdsFor(style, createClipIndex(style, ['eraser']), 'poi')).toBe(null);
    });

    test('returns null for a symbol layer outside clip-layer-scope', async () => {
        const style = await loadStyle([symbol('poi'), clip('eraser', {'clip-layer-types': ['symbol'], 'clip-layer-scope': ['basemap']})]);

        expect(getClipIdsFor(style, createClipIndex(style, ['eraser']), 'poi')).toBe(null);
    });

    test('returns a clip layer for a building fill-extrusion below it, whatever its clip-layer-types', async () => {
        const style = await loadStyle([buildingExtrusion('buildings'), clip('eraser')]);

        expect(getClipIdsFor(style, createClipIndex(style, ['eraser']), 'buildings')).toEqual(['eraser']);
    });

    test('returns null for another fill-extrusion below a clip layer', async () => {
        const style = await loadStyle([geojsonExtrusion('zones'), clip('eraser')]);

        expect(getClipIdsFor(style, createClipIndex(style, ['eraser']), 'zones')).toBe(null);
    });

    test('returns the same result while the clips are unchanged', async () => {
        const style = await loadStyle([symbol('poi'), clip('eraser', {'clip-layer-types': ['symbol']})]);
        const clipIndex = createClipIndex(style, ['eraser']);

        expect(clipIndex.getClipsFor(style, style.getOwnLayer('poi'))).toBe(clipIndex.getClipsFor(style, style.getOwnLayer('poi')));
    });
});

describe('TileClipping', () => {
    const canonical = new CanonicalTileID(0, 0, 0);

    // A clip polygon covering the west half of the tile
    function createRegion() {
        const min = new Point(0, 0);
        const max = new Point(EXTENT / 2, EXTENT);
        const vertices = [new Point(min.x, min.y), new Point(max.x, min.y), new Point(max.x, max.y), new Point(min.x, max.y)];
        const indices = [0, 1, 2, 2, 3, 0];
        const footprint = {vertices: new Float64Array(vertices.flatMap(p => [p.x, p.y])), indices, grid: new TriangleGridIndex(vertices, indices, 6), min, max};
        return {min, max, footprint, footprintTileId: {canonical}};
    }

    const west = [EXTENT / 4, EXTENT / 2];
    const east = [EXTENT * 3 / 4, EXTENT / 2];

    test('clips points inside the polygons', () => {
        const tileClipping = new TileClipping(canonical, [createRegion()]);

        expect([tileClipping.isPointClipped(...west), tileClipping.isPointClipped(...east)]).toEqual([true, false]);
    });
});

describe('ClipIndex#setClips', () => {
    // A source cache with one tile per entry, each with a bucket holding the entry's footprints
    function createSource(tiles) {
        const source = {
            tiles,
            getRenderableIds: () => source.tiles.map(({id}) => id.key),
            getVisibleCoordinates: () => source.tiles.map(({id}) => id),
            getTile: (id) => source.tiles.find(tile => tile.id.key === id.key),
            getTileByID: (key) => source.tiles.find(tile => tile.id.key === key)
        };
        return source;
    }

    function createTile(z, x, y, footprints) {
        const bucket = {getClipFootprints: () => bucket.footprints, footprints};
        const tile = {id: new OverscaledTileID(z, 0, z, x, y), state: 'loaded', hasData: () => true, getBucket: () => tile.hasBucket ? bucket : null, hasBucket: true, bucket};
        return tile;
    }

    function createFootprint() {
        return {min: new Point(0, 0), max: new Point(EXTENT / 2, EXTENT / 2), vertices: new Float64Array(0), indices: new Uint32Array(0), grid: null};
    }

    async function setClips(clipIndex, source) {
        const style = await loadStyle([clip('eraser')]);
        const layer = style.getOwnLayer('eraser');
        const description = {layer, sources: [{cache: source, layer}], clipMask: LayerTypeMask.Symbol, clipScope: []};
        return () => clipIndex.setClips(style, [description]);
    }

    test('reads the polygons of the tiles', async () => {
        const clipIndex = new ClipIndex();
        const update = await setClips(clipIndex, createSource([createTile(1, 0, 0, [createFootprint()])]));
        update();

        expect(clipIndex.clips[0].regions.length).toBe(1);
    });

    test('keeps the regions while the tiles are unchanged', async () => {
        const clipIndex = new ClipIndex();
        const update = await setClips(clipIndex, createSource([createTile(1, 0, 0, [createFootprint()])]));
        update();
        const regions = clipIndex.clips[0].regions;
        update();

        expect(clipIndex.clips[0].regions).toBe(regions);
    });

    test('keeps updateTime while the tiles are unchanged', async () => {
        const clipIndex = new ClipIndex();
        const update = await setClips(clipIndex, createSource([createTile(1, 0, 0, [createFootprint()])]));
        update();
        const updateTime = clipIndex.updateTime;
        update();

        expect(clipIndex.updateTime).toBe(updateTime);
    });

    test('reads the polygons of a tile that is added', async () => {
        const clipIndex = new ClipIndex();
        const source = createSource([createTile(1, 0, 0, [createFootprint()])]);
        const update = await setClips(clipIndex, source);
        update();
        source.tiles.push(createTile(1, 1, 0, [createFootprint()]));
        update();

        expect(clipIndex.clips[0].regions.length).toBe(2);
    });

    test('reads the polygons a bucket gets after the tile was added', async () => {
        const clipIndex = new ClipIndex();
        const tile = createTile(1, 0, 0, []);
        const update = await setClips(clipIndex, createSource([tile]));
        update();
        tile.bucket.footprints = [createFootprint()];
        update();

        expect(clipIndex.clips[0].regions.length).toBe(1);
    });

    test('bumps the version of a clip when its polygons change', async () => {
        const clipIndex = new ClipIndex();
        const tile = createTile(1, 0, 0, []);
        const update = await setClips(clipIndex, createSource([tile]));
        update();
        const version = clipIndex.getVersion(clipIndex.clips);
        tile.bucket.footprints = [createFootprint()];
        update();

        expect(clipIndex.getVersion(clipIndex.clips)).toBeGreaterThan(version);
    });
});
