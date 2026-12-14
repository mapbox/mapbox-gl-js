// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-nocheck
/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument */
import {describe, test, expect, vi} from '../../util/vitest';
import {newStubStyle} from '../style/utils';
import {ClipIndex, TileClipping} from '../../../3d-style/source/clip_index';
import {CanonicalTileID, OverscaledTileID} from '../../../src/source/tile_id';
import TriangleGridIndex from '../../../src/util/triangle_grid_index';
import EXTENT from '../../../src/style-spec/data/extent';
import Point from '@mapbox/point-geometry';
import {LayerTypeMask} from '../../../3d-style/util/conflation';
import {makeFQID} from '../../../src/util/fqid';
import {getClipLayerSources, getClipLayerTargets} from '../../../src/style/clip_layer_resolution';

const empty = {type: 'geojson', data: {type: 'FeatureCollection', features: []}};

async function loadStyle(layers) {
    const {style} = newStubStyle();
    style.loadJSON({
        version: 8,
        sources: {
            points: empty,
            zones: empty,
            eraser: empty,
            composite: {type: 'vector', tiles: ['http://example.com/{z}/{x}/{y}.pbf']},
            imagery: {type: 'raster', tiles: ['http://example.com/{z}/{x}/{y}.png']}
        },
        layers
    });
    await new Promise((resolve) => { style.on('style.load', resolve); });
    style.update({});
    return style;
}

function describeClips(style, clipIds) {
    return clipIds.map(id => {
        const layer = style.getOwnLayer(id);
        let clipMask = LayerTypeMask.None;
        for (const type of layer.layout.get('clip-layer-types')) {
            clipMask |= {model: LayerTypeMask.Model, symbol: LayerTypeMask.Symbol, raster: LayerTypeMask.Raster, custom: LayerTypeMask.Custom}[type];
        }
        const clipScope = layer.layout.get('clip-layer-scope').map(scope => makeFQID(scope, layer.scope));
        return {layer, sources: getClipLayerSources(style, layer, 0), clipMask, clipScope, targets: getClipLayerTargets(style, layer), mode: layer.layout.get('clip-layer-mode'), fallback: layer.getClipFallback()};
    });
}

function createClipIndex(style, clipIds) {
    const clipIndex = new ClipIndex();
    clipIndex.setClips(style, describeClips(style, clipIds));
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

    test('returns a clip layer for a raster layer below it with raster in clip-layer-types', async () => {
        const style = await loadStyle([{id: 'imagery', type: 'raster', source: 'imagery'}, clip('eraser', {'clip-layer-types': ['raster']})]);

        expect(getClipIdsFor(style, createClipIndex(style, ['eraser']), 'imagery')).toEqual(['eraser']);
    });

    test('returns null for a raster layer below a clip layer without raster in clip-layer-types', async () => {
        const style = await loadStyle([{id: 'imagery', type: 'raster', source: 'imagery'}, clip('eraser', {'clip-layer-types': ['symbol']})]);

        expect(getClipIdsFor(style, createClipIndex(style, ['eraser']), 'imagery')).toBe(null);
    });

    test('returns a clip layer for a listed raster layer above it', async () => {
        const style = await loadStyle([clip('eraser', {'clip-layer-layers': ['imagery']}), {id: 'imagery', type: 'raster', source: 'imagery'}]);

        expect(getClipIdsFor(style, createClipIndex(style, ['eraser']), 'imagery')).toEqual(['eraser']);
    });

    test('returns a clip layer for a custom layer below it with custom in clip-layer-types', async () => {
        const style = await loadStyle([clip('eraser', {'clip-layer-types': ['custom']})]);
        style.addLayer({id: 'quad', type: 'custom', render: () => {}}, 'eraser');
        style.update({});

        expect(getClipIdsFor(style, createClipIndex(style, ['eraser']), 'quad')).toEqual(['eraser']);
    });

    test('reports stencil clips for a clip layer listing a custom layer', async () => {
        const style = await loadStyle([clip('eraser', {'clip-layer-layers': ['quad']})]);
        style.addLayer({id: 'quad', type: 'custom', render: () => {}});
        style.update({});

        expect(createClipIndex(style, ['eraser']).hasStencilClips).toBe(true);
    });

    test('reports stencil clips once a listed raster layer is added above the clip layer', async () => {
        const style = await loadStyle([clip('eraser', {'clip-layer-layers': ['imagery']})]);
        const clipIndex = createClipIndex(style, ['eraser']);
        expect(clipIndex.hasStencilClips).toBe(false);

        style.addLayer({id: 'imagery', type: 'raster', source: 'imagery'});
        style.update({});
        clipIndex.setClips(style, describeClips(style, ['eraser']));

        expect(clipIndex.hasStencilClips).toBe(true);
    });

    test('returns a clip layer for a building fill-extrusion below it, whatever its clip-layer-types', async () => {
        const style = await loadStyle([buildingExtrusion('buildings'), clip('eraser')]);

        expect(getClipIdsFor(style, createClipIndex(style, ['eraser']), 'buildings')).toEqual(['eraser']);
    });

    test('returns null for another fill-extrusion below a clip layer without clip-layer-layers', async () => {
        const style = await loadStyle([geojsonExtrusion('zones'), clip('eraser')]);

        expect(getClipIdsFor(style, createClipIndex(style, ['eraser']), 'zones')).toBe(null);
    });

    test('returns a clip layer for a listed fill-extrusion above it', async () => {
        const style = await loadStyle([clip('eraser', {'clip-layer-layers': ['zones']}), geojsonExtrusion('zones')]);

        expect(getClipIdsFor(style, createClipIndex(style, ['eraser']), 'zones')).toEqual(['eraser']);
    });

    test('returns null for an unlisted layer below a clip layer with clip-layer-layers', async () => {
        const style = await loadStyle([symbol('poi'), buildingExtrusion('buildings'), clip('eraser', {'clip-layer-types': ['symbol'], 'clip-layer-layers': ['zones']})]);
        const clipIndex = createClipIndex(style, ['eraser']);

        expect([getClipIdsFor(style, clipIndex, 'poi'), getClipIdsFor(style, clipIndex, 'buildings')]).toEqual([null, null]);
    });

    test('returns only the clip layers targeting a layer', async () => {
        const style = await loadStyle([
            geojsonExtrusion('red'),
            geojsonExtrusion('blue'),
            clip('clip-red', {'clip-layer-layers': ['red']}),
            clip('clip-blue', {'clip-layer-layers': ['blue']})
        ]);
        const clipIndex = createClipIndex(style, ['clip-red', 'clip-blue']);

        expect([getClipIdsFor(style, clipIndex, 'red'), getClipIdsFor(style, clipIndex, 'blue')]).toEqual([['clip-red'], ['clip-blue']]);
    });

    test('returns null for a listed layer of a type that can\'t be clipped', async () => {
        const style = await loadStyle([{id: 'zones-fill', type: 'fill', source: 'zones'}, clip('eraser', {'clip-layer-layers': ['zones-fill']})]);

        expect(getClipIdsFor(style, createClipIndex(style, ['eraser']), 'zones-fill')).toBe(null);
    });

    test('warns about a listed layer of a type that can\'t be clipped', async () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const style = await loadStyle([{id: 'zones-line', type: 'line', source: 'zones'}, clip('eraser', {'clip-layer-layers': ['zones-line']})]);
        createClipIndex(style, ['eraser']);

        expect(warn).toHaveBeenCalledWith('clip-layer-layers of "eraser" lists "zones-line", but line layers can\'t be clipped.');
    });

    test('returns the same result while the clips are unchanged', async () => {
        const style = await loadStyle([symbol('poi'), clip('eraser', {'clip-layer-types': ['symbol']})]);
        const clipIndex = createClipIndex(style, ['eraser']);

        expect(clipIndex.getClipsFor(style, style.getOwnLayer('poi'))).toBe(clipIndex.getClipsFor(style, style.getOwnLayer('poi')));
    });

    test('reflects a change of clip-layer-layers', async () => {
        const style = await loadStyle([geojsonExtrusion('zones'), clip('eraser', {'clip-layer-layers': ['zones']})]);
        const clipIndex = createClipIndex(style, ['eraser']);
        clipIndex.getClipsFor(style, style.getOwnLayer('zones'));
        style.setLayoutProperty('eraser', 'clip-layer-layers', ['other']);
        const layer = style.getOwnLayer('eraser');
        clipIndex.setClips(style, [{layer, sources: getClipLayerSources(style, layer, 0), clipMask: LayerTypeMask.None, clipScope: [], targets: getClipLayerTargets(style, layer), mode: 'exclude', fallback: 'hide'}]);

        expect(getClipIdsFor(style, clipIndex, 'zones')).toBe(null);
    });
});

describe('TileClipping', () => {
    const canonical = new CanonicalTileID(0, 0, 0);

    // A clip whose polygon covers the west half of the tile
    function createClip({mode = 'exclude', fallback = 'show', idealRects = [], renderableRects = []} = {}) {
        const min = new Point(0, 0);
        const max = new Point(EXTENT / 2, EXTENT);
        const vertices = [new Point(min.x, min.y), new Point(max.x, min.y), new Point(max.x, max.y), new Point(min.x, max.y)];
        const indices = [0, 1, 2, 2, 3, 0];
        const footprint = {vertices: new Float64Array(vertices.flatMap(p => [p.x, p.y])), indices, grid: new TriangleGridIndex(vertices, indices, 6), min, max};
        const regions = [{min, max, footprint, footprintTileId: {canonical}}];
        return {mode, fallback, regions, idealRects, renderableRects};
    }

    const west = [EXTENT / 4, EXTENT / 2];
    const east = [EXTENT * 3 / 4, EXTENT / 2];
    const wholeTile = {min: new Point(0, 0), max: new Point(EXTENT, EXTENT)};
    const northHalf = {min: new Point(0, 0), max: new Point(EXTENT, EXTENT / 2 - 1)};

    test('exclude clips points inside the polygons', () => {
        const tileClipping = new TileClipping(canonical, [createClip()], []);

        expect([tileClipping.isPointClipped(...west), tileClipping.isPointClipped(...east)]).toEqual([true, false]);
    });

    test('exclude leaves footprint centers to the polygon touch test', () => {
        const tileClipping = new TileClipping(canonical, [createClip()], []);

        expect(tileClipping.isCenterClipped(...west)).toBe(false);
    });

    test('intersect clips points outside the polygons', () => {
        const tileClipping = new TileClipping(canonical, [createClip({mode: 'intersect'})], []);

        expect([tileClipping.isPointClipped(...west), tileClipping.isCenterClipped(...east)]).toEqual([false, true]);
    });

    test('hide clips points where the data is unknown', () => {
        const tileClipping = new TileClipping(canonical, [createClip({fallback: 'hide', idealRects: [wholeTile], renderableRects: [northHalf]})], []);

        expect([tileClipping.isPointClipped(east[0], EXTENT / 4), tileClipping.isPointClipped(east[0], EXTENT * 3 / 4)]).toEqual([false, true]);
    });

    test('hide doesn\'t clip points outside the tiles the source wants to render', () => {
        const tileClipping = new TileClipping(canonical, [createClip({fallback: 'hide', idealRects: [northHalf]})], []);

        expect(tileClipping.isPointClipped(east[0], EXTENT * 3 / 4)).toBe(false);
    });

    test('hide clips every point without renderable data while the ideal tiles aren\'t known', () => {
        const tileClipping = new TileClipping(canonical, [createClip({fallback: 'hide', idealRects: null, renderableRects: [northHalf]})], []);

        expect([tileClipping.isPointClipped(east[0], EXTENT / 4), tileClipping.isPointClipped(east[0], EXTENT * 3 / 4)]).toEqual([false, true]);
    });

    test('show doesn\'t clip points where the data is unknown, even with intersect', () => {
        const tileClipping = new TileClipping(canonical, [createClip({mode: 'intersect', idealRects: [wholeTile]})], []);

        expect(tileClipping.isPointClipped(...east)).toBe(false);
    });

    test('a point is clipped when any clip clips it', () => {
        const tileClipping = new TileClipping(canonical, [createClip(), createClip({mode: 'intersect'})], []);

        expect([tileClipping.isPointClipped(...west), tileClipping.isPointClipped(...east)]).toEqual([true, true]);
    });
});

describe('ClipIndex#setClips', () => {
    // A source cache with one tile per entry, each with a bucket holding the entry's footprints
    function createSource(tiles) {
        const source = {
            _sourceLoaded: true,
            _paused: false,
            _idealTileIDs: [],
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

    async function setClips(clipIndex, source, mode = 'exclude') {
        const style = await loadStyle([clip('eraser')]);
        const layer = style.getOwnLayer('eraser');
        const description = {layer, sources: [{cache: source, layer}], clipMask: LayerTypeMask.Symbol, clipScope: [], targets: null, mode, fallback: 'show'};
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

    test('tracks the coverage when the tiles the source wants to render change', async () => {
        const clipIndex = new ClipIndex();
        const source = createSource([createTile(1, 0, 0, [])]);
        const update = await setClips(clipIndex, source, 'intersect');
        update();
        source._idealTileIDs = [new OverscaledTileID(1, 0, 1, 1, 0)];
        update();

        expect(clipIndex.clips[0].idealRects.length).toBe(1);
    });

    test('doesn\'t count a reloading tile without a bucket as covered', async () => {
        const clipIndex = new ClipIndex();
        const tile = createTile(1, 0, 0, []);
        tile.state = 'reloading';
        tile.hasBucket = false;
        const update = await setClips(clipIndex, createSource([tile]), 'intersect');
        update();

        expect(clipIndex.clips[0].renderableRects.length).toBe(0);
    });

    test('counts a reloading tile with a bucket as covered', async () => {
        const clipIndex = new ClipIndex();
        const tile = createTile(1, 0, 0, []);
        tile.state = 'reloading';
        const update = await setClips(clipIndex, createSource([tile]), 'intersect');
        update();

        expect(clipIndex.clips[0].renderableRects.length).toBe(1);
    });

    test('doesn\'t count a reloading tile whose bucket hasn\'t kept its polygons as covered', async () => {
        const clipIndex = new ClipIndex();
        const tile = createTile(1, 0, 0, null);
        tile.state = 'reloading';
        const update = await setClips(clipIndex, createSource([tile]), 'intersect');
        update();

        expect(clipIndex.clips[0].renderableRects.length).toBe(0);
    });

    test('reads the polygons once a reloading tile\'s rebuilt bucket arrives', async () => {
        const clipIndex = new ClipIndex();
        const tile = createTile(1, 0, 0, null);
        tile.state = 'reloading';
        const update = await setClips(clipIndex, createSource([tile]), 'intersect');
        update();
        tile.state = 'loaded';
        tile.bucket.footprints = [createFootprint()];
        update();

        expect([clipIndex.clips[0].regions.length, clipIndex.clips[0].renderableRects.length]).toEqual([1, 1]);
    });

    test('counts a loaded tile without a bucket as covered', async () => {
        const clipIndex = new ClipIndex();
        const tile = createTile(1, 0, 0, []);
        tile.hasBucket = false;
        const update = await setClips(clipIndex, createSource([tile]), 'intersect');
        update();

        expect(clipIndex.clips[0].renderableRects.length).toBe(1);
    });

    test('covers a tile once it has reloaded', async () => {
        const clipIndex = new ClipIndex();
        const tile = createTile(1, 0, 0, []);
        tile.state = 'reloading';
        tile.hasBucket = false;
        const update = await setClips(clipIndex, createSource([tile]), 'intersect');
        update();
        tile.state = 'loaded';
        update();

        expect(clipIndex.clips[0].renderableRects.length).toBe(1);
    });
});
