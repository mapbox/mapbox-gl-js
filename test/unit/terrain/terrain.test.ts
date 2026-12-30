// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-nocheck
import {
    describe,
    test,
    beforeAll,
    beforeEach,
    expect,
    waitFor,
    vi,
    createMap,
    doneAsync,
} from '../../util/vitest';
import {getPNGResponse} from '../../util/network';
import DEMData from '../../../src/data/dem_data';
import {RGBAImage} from '../../../src/util/image';
import MercatorCoordinate, {MAX_MERCATOR_LATITUDE} from '../../../src/geo/mercator_coordinate';
import {OverscaledTileID} from '../../../src/source/tile_id';
import styleSpec from '../../../src/style-spec/reference/latest';
import Terrain, {terrainEnabled} from '../../../src/style/terrain';
import Tile from '../../../src/source/tile';
import {VertexMorphing} from '../../../src/terrain/draw_terrain_raster';
import {fixedLngLat, fixedCoord, fixedPoint} from '../../util/fixed';
import Point from '@mapbox/point-geometry';
import LngLat from '../../../src/geo/lng_lat';
import Marker from '../../../src/ui/marker';
import Popup from '../../../src/ui/popup';
import simulate from '../../util/simulate_interaction';
import browser from '../../../src/util/browser';
import * as DOM from '../../../src/util/dom';
import {Map, AVERAGE_ELEVATION_SAMPLING_INTERVAL, AVERAGE_ELEVATION_EASE_TIME} from '../../../src/ui/map';
import {createConstElevationDEM, setMockElevationTerrain} from '../../util/dem_mock';
import RasterDEMTileSource from '../../../src/source/raster_dem_tile_source';
import vectorStub from '../../util/fixtures/10/301/384.pbf?arraybuffer';
import {mat4, vec4} from 'gl-matrix';

function createStyle() {
    return {
        version: 8,
        center: [180, 0],
        zoom: 14,
        sources: {},
        layers: []
    };
}

const TILE_SIZE = 128;
const zeroDem = createConstElevationDEM(0, TILE_SIZE);

const createGradientDEM = () => {
    const pixels = new Uint8Array((TILE_SIZE + 2) * (TILE_SIZE + 2) * 4);
    // 1, 134, 160 encodes 0m.
    const word = [1, 134, 160];
    for (let j = 1; j < TILE_SIZE + 1; j++) {
        for (let i = 1; i < TILE_SIZE + 1; i++) {
            const index = (j * (TILE_SIZE + 2) + i) * 4;
            pixels[index] = word[0];
            pixels[index + 1] = word[1];
            pixels[index + 2] = word[2];
            // Increment word for next pixel.
            word[2] += 1;
            if (word[2] === 256) {
                word[2] = 0;
                word[1] += 1;
            }
            if (word[1] === 256) {
                word[1] = 0;
                word[0] += 1;
            }
        }
    }
    return new DEMData(0, new RGBAImage({height: TILE_SIZE + 2, width: TILE_SIZE + 2}, pixels), "mapbox");
};

const createNegativeGradientDEM = () => {
    const pixels = new Uint8Array((TILE_SIZE + 2) * (TILE_SIZE + 2) * 4);
    // 1, 134, 160 encodes 0m.
    const word = [1, 134, 160];
    for (let j = 1; j < TILE_SIZE + 1; j++) {
        for (let i = 1; i < TILE_SIZE + 1; i++) {
            const index = (j * (TILE_SIZE + 2) + i) * 4;
            pixels[index] = word[0];
            pixels[index + 1] = word[1];
            pixels[index + 2] = word[2];
            // Decrement word for next pixel.
            word[2] -= 1;
            if (word[2] === 0) {
                word[2] = 256;
                word[1] -= 1;
            }
            if (word[1] === 0) {
                word[1] = 256;
                word[0] -= 1;
            }
        }
    }
    return new DEMData(0, new RGBAImage({height: TILE_SIZE + 2, width: TILE_SIZE + 2}, pixels), "mapbox");
};

describe('Elevation', () => {
    const dem = createGradientDEM();

    describe('elevation sampling', () => {
        let map: any;

        beforeAll(async () => {
            map = createMap();
            await waitFor(map, 'style.load');
            setMockElevationTerrain(map, zeroDem, TILE_SIZE);
            await waitFor(map, 'render');
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            await vi.waitUntil(() => !!map.painter.terrain, {timeout: 3000});
        });

        const elevationError = -1;

        test('Sample', () => {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            const elevation = map.painter.terrain.getAtPoint({x: 0.51, y: 0.49}, elevationError);
            expect(elevation).toEqual(0);
        });

        test('Invalid sample position', () => {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            const elevation1 = map.painter.terrain.getAtPoint({x: 0.5, y: 1.1}, elevationError);
            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            const elevation2 = map.painter.terrain.getAtPoint({x: 1.15, y: -0.001}, elevationError);
            expect(elevation1).toEqual(elevationError);
            expect(elevation2).toEqual(elevationError);
        });
    });

    describe('Out of bounds when sampling 514x514 tile', () => {
        let map: any;

        beforeAll(async () => {
            map = createMap({zoom: 15.1, center: [11.594417, 48.095821]});
            await waitFor(map, 'style.load');
            setMockElevationTerrain(map, zeroDem, 512, 11);
            await waitFor(map, 'render');
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            await vi.waitUntil(() => !!map.painter.terrain, {timeout: 3000});
        });

        test('Sample', () => {
            const points = [[8191, 8191, 1]];
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.painter.terrain.getForTilePoints(new OverscaledTileID(15, 0, 15, 17439, 11377), points);
            expect(points[0][2]).toEqual(0);
        });
    });

    describe('Throws error if style update tries to remove terrain DEM source', () => {
        let map: any;

        beforeAll(async () => {
            map = createMap();
            await waitFor(map, 'style.load');
            setMockElevationTerrain(map, zeroDem, TILE_SIZE);
            await waitFor(map, 'render');
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            await vi.waitUntil(() => !!map.painter.terrain, {timeout: 3000});
        });

        test('remove source', () => {
            const stub = vi.spyOn(console, 'error').mockImplementation(() => {});
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.removeSource('mapbox-dem');
            expect(stub).toHaveBeenCalledOnce();
        });
    });

    test('mapbox-gl-js#13665: removeSource before the first render under globe projection does not throw', async () => {
        const map = createMap({projection: 'globe'});
        await waitFor(map, 'style.load');
        map.addSource('repro-src', {type: 'geojson', data: {type: 'FeatureCollection', features: []}});
        expect(() => map.removeSource('repro-src')).not.toThrowError();
    });

    test('style diff=false removes dem source', async () => {
        const map = createMap();
        await waitFor(map, "style.load");
        setMockElevationTerrain(map, zeroDem, TILE_SIZE);
        await waitFor(map, "render");
        await vi.waitUntil(() => !!map.painter.terrain, {timeout: 3000});
        map._updateTerrain();
        const elevationError = -1;
        const terrain = map.painter.terrain;
        const elevation1 = map.painter.terrain?.getAtPoint({x: 0.5, y: 0.5}, elevationError);
        expect(elevation1).toEqual(0);

        map.setStyle(createStyle(), {diff: false});

        const elevation2 = terrain?.getAtPoint({x: 0.5, y: 0.5}, elevationError);
        expect(elevation2).toEqual(elevationError);
    });

    describe('interpolation', () => {
        let map: any, cache: any, dx: any, coord: any;

        beforeEach(async () => {
            // eslint-disable-next-line @typescript-eslint/require-await
            vi.spyOn(window, 'fetch').mockImplementation(async (req) => {
                // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
                return new window.Response(vectorStub);
            });
            map = createMap({
                style: createStyle()
            });

            await waitFor(map, 'style.load');

            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.addSource('mapbox-dem', {
                "type": "raster-dem",
                "tiles": ['http://example.com/{z}/{x}/{y}.png'],
                "tileSize": TILE_SIZE,
                "maxzoom": 14
            });

            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            cache = map.style.getOwnSourceCache('mapbox-dem');
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            cache.used = cache._sourceLoaded = true;
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            cache._loadTile = (tile, callback) => {
                // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
                tile.dem = dem;
                // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
                tile.needsHillshadePrepare = true;
                // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
                tile.needsDEMTextureUpload = true;
                // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
                tile.state = 'loaded';
                // eslint-disable-next-line @typescript-eslint/no-unsafe-call
                callback(null);
            };
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.setTerrain({"source": "mapbox-dem"});
            await waitFor(map, 'load');
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            await vi.waitUntil(() => !!map.painter.terrain, {timeout: 3000});
            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            cache = map.style.getOwnSourceCache('mapbox-dem');

            const tilesAtTileZoom = 1 << 14;
            // Calculate offset to neighbor value in dem bitmap.
            dx = 1 / (tilesAtTileZoom * TILE_SIZE);

            coord = MercatorCoordinate.fromLngLat({lng: 180, lat: 0});
        });

        test('terrain tiles loaded wrap', () => {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            const tile = cache.getTile(new OverscaledTileID(14, 1, 14, 0, 8192));
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            expect(tile.dem).toBeTruthy();
        });

        test('terrain tiles loaded no wrap', () => {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            const tile = cache.getTile(new OverscaledTileID(14, 0, 14, 16383, 8192));
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            expect(tile.dem).toBeTruthy();
        });

        test('terrain at coord should be 0', () => {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            expect(map.painter.terrain.getAtPoint(coord)).toEqual(0);
        });

        test('dx', () => {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            const elevationDx = map.painter.terrain.getAtPoint({x: coord.x + dx, y: coord.y}, 0);
            expect(Math.abs(elevationDx - 0.1) < 1e-8).toBeTruthy();
        });

        test('dy', () => {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            const elevationDy = map.painter.terrain.getAtPoint({x: coord.x, y: coord.y + dx}, 0);
            const expectation = TILE_SIZE * 0.1;
            expect(Math.abs(elevationDy - expectation) < 1e-6).toBeTruthy();
        });

        test('dx/3 dy/3', () => {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            const elevation = map.painter.terrain.getAtPoint({x: coord.x + dx / 3, y: coord.y + dx / 3}, 0);
            const expectation = (2 * TILE_SIZE + 2) * 0.1 / 6;
            expect(Math.abs(elevation - expectation) < 1e-9).toBeTruthy();
        });

        test('-dx -wrap', () => {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            const elevation = map.painter.terrain.getAtPoint({x: coord.x - dx, y: coord.y}, 0);
            const expectation = (TILE_SIZE - 1) * 0.1;
            expect(Math.abs(elevation - expectation) < 1e-6).toBeTruthy();
        });

        test('-1.5dx -wrap', () => {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            const elevation = map.painter.terrain.getAtPoint({x: coord.x - 1.5 * dx, y: coord.y}, 0);
            const expectation = (TILE_SIZE - 1.5) * 0.1;
            expect(Math.abs(elevation - expectation) < 1e-7).toBeTruthy();
        });

        test('disable terrain', async () => {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            expect(map.painter.terrain).toBeTruthy();
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.setTerrain(null);
            await waitFor(map, "render");
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            expect(map.painter.terrain).toBeFalsy();
            await waitFor(map, "idle");
        });
    });

    describe('elevation.isDataAvailableAtPoint', () => {
        let map: any;
        beforeEach(async () => {
            vi.spyOn(window, 'fetch').mockImplementation(async (req) => {
                return new window.Response(await getPNGResponse());
            });
            map = createMap();
            await waitFor(map, 'style.load');
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.addSource('mapbox-dem', {
                "type": "raster-dem",
                "tiles": ['http://example.com/{z}/{x}/{y}.png'],
                TILE_SIZE,
                "maxzoom": 14
            });
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.setTerrain({"source": "mapbox-dem"});
            await waitFor(map, 'render');
        });

        test('Sample before loading DEMs', () => {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            expect(map.painter.terrain.isDataAvailableAtPoint({x: 0.5, y: 0.5})).toBeFalsy();
        });

        test('Sample within after loading', async () => {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            const cache = map.style.getOwnSourceCache('mapbox-dem');
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            cache.used = cache._sourceLoaded = true;
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            cache._loadTile = (tile, callback) => {
                // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
                tile.dem = zeroDem;
                // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
                tile.needsHillshadePrepare = true;
                // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
                tile.needsDEMTextureUpload = true;
                // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
                tile.state = 'loaded';
                // eslint-disable-next-line @typescript-eslint/no-unsafe-call
                callback(null);
            };
            await waitFor(map, 'render');
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            expect(map.painter.terrain.isDataAvailableAtPoint({x: 0.5, y: 0.5})).toBeTruthy();
        });

        test('Sample outside after loading', () => {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            expect(map.painter.terrain.getAtPoint({x: 0.5, y: 1.1})).toBeFalsy();
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            expect(map.painter.terrain.getAtPoint({x: 1.15, y: -0.001})).toBeFalsy();
        });
    });

    test('map._updateAverageElevation', async () => {
        vi.spyOn(window, 'fetch').mockImplementation(async (req) => {
            return new window.Response(await getPNGResponse());
        });
        const map = createMap({
            style: Object.assign(createStyle(), {
                layers: [{
                    "id": "background",
                    "type": "background",
                    "paint": {
                        "background-color": "black"
                    }
                }]
            })
        });
        map.setPitch(85);
        map.setZoom(12);

        await waitFor(map, "style.load");
        map.addSource('mapbox-dem', {
            "type": "raster-dem",
            "tiles": ['http://example.com/{z}/{x}/{y}.png'],
            "tileSize": TILE_SIZE,
            "maxzoom": 14
        });
        const cache = map.style.getOwnSourceCache('mapbox-dem');
        cache.used = cache._sourceLoaded = true;
        cache._loadTile = (tile, callback) => {
            // Elevate tiles above center.
            tile.dem = createGradientDEM();
            tile.state = 'loaded';
            callback(null);
        };
        map.setTerrain({"source": "mapbox-dem"});
        expect(map.transform.averageElevation).toEqual(0);

        await waitFor(map, "render");
        map._updateTerrain();
        map._isInitialLoad = false;

        expect(map.painter.averageElevationNeedsEasing()).toBeFalsy();

        map.setFog({});
        map.setPitch(85);
        expect(map.painter.averageElevationNeedsEasing()).toBeTruthy();

        let changed: any;
        let timestamp: any;

        timestamp = browser.now();
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        changed = map._updateAverageElevation(timestamp);
        expect(changed).toBeFalsy();
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        expect(map._averageElevation.isEasing(timestamp)).toBeFalsy();
        expect(map.transform.averageElevation).toEqual(0);

        timestamp += AVERAGE_ELEVATION_SAMPLING_INTERVAL;
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        changed = map._updateAverageElevation(timestamp);
        expect(changed).toBeFalsy();
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        expect(map._averageElevation.isEasing(timestamp)).toBeFalsy();
        expect(map.transform.averageElevation).toEqual(0);

        map.setZoom(13);
        map.setPitch(70);
        map.setCenter([map.getCenter().lng + 0.01, map.getCenter().lat]);

        timestamp += AVERAGE_ELEVATION_SAMPLING_INTERVAL;
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        changed = map._updateAverageElevation(timestamp);
        expect(changed).toBeTruthy();
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        expect(map._averageElevation.isEasing(timestamp)).toBeTruthy();
        expect(map.transform.averageElevation).toEqual(0);

        const assertAlmostEqual = (actual, expected, epsilon = 1e-3) => {
            const decimals = Math.max(0, Math.ceil(-Math.log10(epsilon)));
            // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
            expect(actual).toBeCloseTo(expected, decimals);
        };

        timestamp += AVERAGE_ELEVATION_EASE_TIME * 0.5;
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        changed = map._updateAverageElevation(timestamp);
        expect(changed).toBeTruthy();
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        expect(map._averageElevation.isEasing(timestamp)).toBeTruthy();
        assertAlmostEqual(map.transform.averageElevation, 804.9699836040813);

        timestamp += AVERAGE_ELEVATION_EASE_TIME * 0.5;
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        changed = map._updateAverageElevation(timestamp);
        expect(changed).toBeTruthy();
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        expect(map._averageElevation.isEasing(timestamp)).toBeTruthy();
        assertAlmostEqual(map.transform.averageElevation, 1609.9399672081627);

        timestamp += AVERAGE_ELEVATION_SAMPLING_INTERVAL;
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        changed = map._updateAverageElevation(timestamp);
        expect(changed).toBeFalsy();
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        expect(map._averageElevation.isEasing(timestamp)).toBeFalsy();
        assertAlmostEqual(map.transform.averageElevation, 1609.9399672081627);
    });

    test('mapbox-gl-js-internal#91', () => {
        const data = {
            "type": "FeatureCollection",
            "features": [{
                "type": "Feature",
                "properties": {},
                "geometry": {
                    "type": "LineString",
                    "coordinates": []
                }
            }]
        };
        const map = createMap({
            style: Object.assign(createStyle(), {
                projection: {
                    name: 'mercator'
                },
                sources: {
                    trace: {
                        type: 'geojson',
                        data
                    }
                },
                layers: [{
                    "id": "background",
                    "type": "background",
                    "paint": {
                        "background-color": "black"
                    }
                }, {
                    'id': 'trace',
                    'type': 'line',
                    'source': 'trace',
                    'paint': {
                        'line-color': "red",
                        'line-width': 5,
                        'line-opacity': 1
                    }
                }]
            })
        });
        map.on('style.load', () => {
            setMockElevationTerrain(map, zeroDem, TILE_SIZE);
            const source = map.getSource('trace');
            data.features[0].geometry.coordinates = [
                [180, 0],
                [180.1, 0],
                [180.2, 0.1]
            ];
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call
            source.setData(data);
            expect(source.loaded()).toEqual(false);
            const onLoaded = (e) => {
                // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
                if (e.sourceDataType === 'visibility') return;
                source.off('data', onLoaded);
                expect(map.getSource('trace').loaded()).toEqual(true);
                let beganRenderingContent = false;
                map.on('render', () => {
                    const gl = map.painter.context.gl;
                    const pixels = new Uint8Array(gl.drawingBufferWidth * gl.drawingBufferHeight * 4);
                    gl.readPixels(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
                    const centerOffset = map._containerWidth / 2 * (map._containerHeight + 1) * 4;
                    const isCenterRendered = pixels[centerOffset] === 255;
                    if (!beganRenderingContent) {
                        beganRenderingContent = isCenterRendered;
                        if (beganRenderingContent) {
                            data.features[0].geometry.coordinates.push([180.1, 0.1]);
                            // eslint-disable-next-line @typescript-eslint/no-unsafe-call
                            source.setData(data);
                            expect(map.getSource('trace').loaded()).toEqual(false);
                        }
                    } else {
                        // Previous trace data should be rendered while loading update.
                        expect(isCenterRendered).toBeTruthy();
                        setTimeout(() => map.remove(), 0); // avoids re-triggering render after t.end. Don't remove while in render().
                    }
                });
            };
            source.on('data', onLoaded);
        });
    });

    describe('mapbox-gl-js-internal#281', () => {
        let map: any;

        beforeEach(async () => {
            const {wait, withAsync} = doneAsync();
            const data = {
                "type": "FeatureCollection",
                "features": [{
                    "type": "Feature",
                    "properties": {},
                    "geometry": {
                        "type": "LineString",
                        "coordinates": []
                    }
                }]
            };
            vi.spyOn(window, 'fetch').mockImplementation(async (req) => {
                return new window.Response(await getPNGResponse());
            });
            map = createMap({
                style: {
                    version: 8,
                    center: [85, 85],
                    zoom: 2.1,
                    sources: {
                        'mapbox-dem': {
                            type: "raster-dem",
                            tiles: ['http://example.com/{z}/{x}/{y}.png'],
                            tileSize: 512,
                            maxzoom: 14
                        }
                    },
                    layers: [{
                        "id": "background",
                        "type": "background",
                        "paint": {
                            "background-color": "black"
                        }
                    }]
                }
            });

            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.on('style.load', withAsync((_, doneRef) => {
                // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
                map.addSource('trace', {type: 'geojson', data});
                // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
                map.addLayer({
                    'id': 'trace',
                    'type': 'line',
                    'source': 'trace',
                    'paint': {
                        'line-color': 'yellow',
                        'line-opacity': 0.75,
                        'line-width': 5
                    }
                });
                // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
                const cache = map.style.getOwnSourceCache('mapbox-dem');
                // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
                cache._loadTile = (tile, callback) => {
                    const pixels = new Uint8Array((512 + 2) * (512 + 2) * 4);
                    // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
                    tile.dem = new DEMData(0, new RGBAImage({height: 512 + 2, width: 512 + 2}, pixels));
                    // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
                    tile.needsHillshadePrepare = true;
                    // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
                    tile.needsDEMTextureUpload = true;
                    // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
                    tile.state = 'loaded';
                    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
                    callback(null);
                };
                // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
                cache.used = cache._sourceLoaded = true;
                // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
                map.setTerrain({"source": "mapbox-dem"});
                // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
                map.once('render', () => {
                    // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
                    map._updateTerrain();
                    // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
                    map.painter.style.on('data', (event) => {
                        // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
                        if (event.sourceCacheId === 'other:trace') {
                            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
                            doneRef.resolve();
                        }
                    });
                    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
                    const cache = map.style.getOwnSourceCache('trace');
                    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access
                    cache.transform = map.painter.transform;
                    // z0 isn't an ideal tile at this zoom, so a map update would remove it if it's still loading
                    // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
                    cache.update = () => {};
                    // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
                    cache._addTile(new OverscaledTileID(0, 0, 0, 0, 0));
                    // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
                    cache.onAdd(map);
                    // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
                    cache.reload();
                    // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
                    cache.used = cache._sourceLoaded = true;
                });
            }));

            await wait;
        });

        test('Source other:trace is cleared from cache', () => {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            expect(Object.hasOwn(map.painter.terrain._tilesDirty as object, 'other:trace')).toBeTruthy();
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            expect(map.painter.terrain._tilesDirty['other:trace']['0']).toBeTruthy();
        });
    });

    test('mapbox-gl-js-internal#349', async () => {
        vi.spyOn(RasterDEMTileSource.prototype, 'loadTile').mockImplementation((tile, callback) => {
            tile.state = 'loaded';
            callback(null);
        });

        const map = createMap({
            style: {
                version: 8,
                center: [85, 85],
                zoom: 2.1,
                sources: {
                    'mapbox-dem': {
                        type: "raster-dem",
                        tiles: ['http://example.com/{z}/{x}/{y}.png'],
                        tileSize: 512,
                        maxzoom: 14
                    }
                },
                layers: [{
                    "id": "background",
                    "type": "background",
                    "paint": {
                        "background-color": "black"
                    }
                }]
            }
        });
        await waitFor(map, "style.load");
        const customLayer = {
            id: 'custom',
            type: 'custom',
            onAdd: () => {},
            render: () => {}
        };
        map.addLayer(customLayer);
        map.setTerrain({"source": "mapbox-dem"});
        await waitFor(map, "render");
        // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
        expect((map.painter.terrain as any)._shouldDisableRenderCache()).toBeFalsy();
        await waitFor(map, "idle");
    });

    describe('mapbox-gl-js-internal#32', () => {
        let map: any, tr: any;
        beforeEach(async () => {
            const {withAsync, wait} = doneAsync();
            // eslint-disable-next-line @typescript-eslint/require-await
            vi.spyOn(window, 'fetch').mockImplementation(async (req) => {
                // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
                return new window.Response(vectorStub);
            });
            map = createMap({
                style: {
                    version: 8,
                    center: [85, 85],
                    zoom: 2.1,
                    layers: [],
                    sources: {
                        'mapbox-dem': {
                            type: "raster-dem",
                            tiles: ['http://example.com/{z}/{x}/{y}.png'],
                            tileSize: 512,
                            maxzoom: 14
                        }
                    }
                }
            });

            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.on('style.load', withAsync((_, doneRef) => {
                // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
                const cache = map.style.getOwnSourceCache('mapbox-dem');
                // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
                cache._loadTile = (tile, callback) => {
                    const pixels = new Uint8Array((512 + 2) * (512 + 2) * 4);
                    // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
                    tile.dem = new DEMData(0, new RGBAImage({height: 512 + 2, width: 512 + 2}, pixels));
                    // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
                    tile.needsHillshadePrepare = true;
                    // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
                    tile.needsDEMTextureUpload = true;
                    // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
                    tile.state = 'loaded';
                    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
                    callback(null);
                };
                // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
                cache.used = cache._sourceLoaded = true;
                // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
                tr = map.painter.transform.clone();
                // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
                map.setTerrain({"source": "mapbox-dem"});
                // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
                map.once('render', () => {
                    // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
                    map._updateTerrain();
                    // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
                    doneRef.resolve();
                });
            }));

            await wait;
        });

        test('center is not further constrained', () => {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            expect(tr.center).toEqual(map.painter.transform.center);
        });
    });
});

// eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
const spec = styleSpec.terrain;

describe('Terrain style', () => {
    test('Terrain defaults', () => {
        const terrain = new Terrain({});
        terrain.recalculate({zoom: 0});

        // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
        expect(terrain.properties.get('source')).toEqual(spec.source.default);
        // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
        expect(terrain.properties.get('exaggeration')).toEqual(spec.exaggeration.default);
    });

    test('Exaggeration with stops function', () => {
        const terrain = new Terrain({
            source: "dem",
            exaggeration: {
                stops: [[15, 0.2], [17, 0.8]]
            }
        });
        terrain.recalculate({zoom: 16});

        expect(terrain.properties.get('exaggeration')).toEqual(0.5);
    });
});

function nearlyEquals(a, b, eps = 0.000000001) {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-member-access
    return Object.keys(a).length >= 2 && Object.keys(a).every(key => Math.abs(a[key] - b[key]) < eps);
}

test('Raycast projection 2D/3D', async () => {
    const map = createMap({
        style: {
            version: 8,
            center: [0, 0],
            zoom: 14,
            sources: {},
            layers: [{
                "id": "background",
                "type": "background",
                "paint": {
                    "background-color": "black"
                }
            }],
            pitch: 80
        }
    });

    await waitFor(map, 'style.load');

    setMockElevationTerrain(map, zeroDem, TILE_SIZE);

    await waitFor(map, 'render');
    map._updateTerrain();

    const transform = map.transform;
    const cx = transform.width / 2;
    const cy = transform.height / 2;
    expect(fixedLngLat(transform.pointLocation(new Point(cx, cy)))).toEqual({lng: 0, lat: 0});
    expect(fixedCoord(transform.pointCoordinate(new Point(cx, cy)))).toEqual({x: 0.5, y: 0.5, z: 0});
    expect(nearlyEquals(fixedPoint(transform.locationPoint(new LngLat(0, 0))), {x: cx, y: cy})).toBeTruthy();
    // Lower precision as we are raycasting using GPU depth render.
    expect(nearlyEquals(fixedLngLat(transform.pointLocation3D(new Point(cx, cy))), {lng: 0, lat: 0}, 0.00006)).toBeTruthy();
    expect(nearlyEquals(fixedCoord(transform.pointCoordinate3D(new Point(cx, cy))), {x: 0.5, y: 0.5, z: 0}, 0.000001)).toBeTruthy();
    expect(nearlyEquals(fixedPoint(transform.locationPoint3D(new LngLat(0, 0))), {x: cx, y: cy})).toBeTruthy();

    // above horizon:
    const skyPoint = new Point(cx, 0);
    // raycast implementation returns null as there is no point at the top.
    expect(transform.elevation.pointCoordinate(skyPoint)).toEqual(null);

    expect(transform.elevation.pointCoordinate(new Point(transform.width, transform.height))).toBeTruthy();
    expect(transform.elevation.pointCoordinate(new Point(transform.width, transform.height))[2].toFixed(10)).toEqual('-0.0000000000');

    const coord2D = transform.pointCoordinate(skyPoint);
    const coord3D = transform.pointCoordinate3D(skyPoint);
    expect(nearlyEquals(coord2D, coord3D, 0.001)).toBeTruthy();

    // Screen points above horizon line should return locations on the horizon line.
    const latLng3D = transform.pointLocation3D(skyPoint);
    const latLng2D = transform.pointLocation(skyPoint);

    expect(latLng2D.lng).toBe(latLng3D.lng);
    // Small differences in screen position, close to the horizon, becomes a large distance in latitude.
    expect(latLng2D.lat.toFixed(0)).toBe(latLng3D.lat.toFixed(0));

    const horizonPoint3D = transform.locationPoint3D(latLng3D);
    const horizonPoint2D = transform.locationPoint(latLng2D);

    expect(horizonPoint3D.x.toFixed(7)).toEqual(cx.toFixed(7));
    expect(horizonPoint2D.x.toFixed(7)).toBe(cx.toFixed(7));
    expect(horizonPoint2D.x.toFixed(7)).toBe(horizonPoint3D.x.toFixed(7));

    expect(transform.horizonLineFromTop()).toBe(52.39171520871443);
    expect(horizonPoint2D.y.toFixed(7)).toBe(transform.horizonLineFromTop().toFixed(7));
    expect((horizonPoint2D.y / 10).toFixed(0)).toBe((horizonPoint3D.y / 10).toFixed(0));

    // disable terrain.
    map.setTerrain(null);

    await waitFor(map, 'render');
    expect(map.painter.terrain).toBeFalsy();
    const latLng = transform.pointLocation3D(skyPoint);
    expect(latLng).toStrictEqual(latLng2D);

    expect(fixedLngLat(transform.pointLocation(new Point(cx, cy)))).toEqual({lng: 0, lat: 0});
    expect(fixedCoord(transform.pointCoordinate(new Point(cx, cy)))).toEqual({x: 0.5, y: 0.5, z: 0});
    expect(nearlyEquals(fixedPoint(transform.locationPoint(new LngLat(0, 0))), {x: cx, y: cy})).toBeTruthy();
    // Higher precision as we are using the same as for 2D, given there is no terrain.
    expect(nearlyEquals(fixedLngLat(transform.pointLocation3D(new Point(cx, cy))), {lng: 0, lat: 0})).toBeTruthy();
    expect(nearlyEquals(fixedCoord(transform.pointCoordinate3D(new Point(cx, cy))), {x: 0.5, y: 0.5, z: 0})).toBeTruthy();
    expect(nearlyEquals(fixedPoint(transform.locationPoint3D(new LngLat(0, 0))), {x: cx, y: cy})).toBeTruthy();
});

function createInteractiveMap(clickTolerance, dragPan) {
    vi.spyOn(Map.prototype, '_detectMissingCSS').mockImplementation(() => {});
    return new Map({
        container: DOM.create('div', '', window.document.body),
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        clickTolerance: clickTolerance || 0,
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        dragPan: dragPan || true,
        testMode: true,
        interactive: true,
        style: {
            version: 8,
            center: [0, 0],
            zoom: 15.7,
            sources: {},
            layers: [{
                "id": "background",
                "type": "background",
                "paint": {
                    "background-color": "black"
                }
            }],
            pitch: 0
        }
    });
}

describe('Drag pan ortho', () => {
    let map: any, cache: any;

    const assertAlmostEqual = (actual, expected, epsilon = 1e-3) => {
        expect(Math.abs(actual - expected) < epsilon).toBeTruthy();
    };

    beforeEach(async () => {
        // eslint-disable-next-line @typescript-eslint/require-await
        vi.spyOn(window, 'fetch').mockImplementation(async () => {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
            return new window.Response(vectorStub);
        });
        map = createInteractiveMap();

        await waitFor(map, 'style.load');
        // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
        map.addSource('mapbox-dem', {
            "type": "raster-dem",
            "tiles": ['http://example.com/{z}/{x}/{y}.png'],
            "tileSize": TILE_SIZE,
            "maxzoom": 14
        });
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
        cache = map.style.getOwnSourceCache('mapbox-dem');
        // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
        cache.used = cache._sourceLoaded = true;
    });

    const mockDem = (dem, cache) => {
        // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
        cache._loadTile = (tile, callback) => {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access
            tile.dem = dem;
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            tile.needsHillshadePrepare = true;
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            tile.needsDEMTextureUpload = true;
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            tile.state = 'loaded';
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call
            callback(null);
        };
    };

    test('ortho camera & drag over zero pitch elevation', async () => {
        mockDem(createNegativeGradientDEM(), cache);
        // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
        map.setTerrain({"source": "mapbox-dem"});
        // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
        map.setPitch(0);
        // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
        map.setZoom(15.7);
        // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
        map.setCamera({"camera-projection": "orthographic"});
        await waitFor(map, "render");

        // MouseEvent.buttons = 1 // left button
        const buttons = 1;
        // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
        map._updateTerrain();
        // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
        expect(map.getZoom()).toEqual(15.7);

        const dragstart = vi.fn();
        const drag      = vi.fn();
        const dragend   = vi.fn();

        // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
        map.on('dragstart', dragstart);
        // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
        map.on('drag',      drag);
        // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
        map.on('dragend',   dragend);

        // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
        simulate.mousedown(map.getCanvas());
        // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
        map._renderTaskQueue.run();
        // eslint-disable-next-line @typescript-eslint/no-unsafe-call
        simulate.mousemove(window.document.body, {buttons, clientX: 15, clientY: 15});
        // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
        map._renderTaskQueue.run();
        expect(dragstart).toHaveBeenCalledTimes(1);
        expect(drag).toHaveBeenCalledTimes(1);
        expect(dragend).not.toHaveBeenCalled();

        // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
        simulate.mouseup(map.getCanvas());
        // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
        map._renderTaskQueue.run();
        expect(dragstart).toHaveBeenCalledTimes(1);
        expect(drag).toHaveBeenCalledTimes(1);
        expect(dragend).toHaveBeenCalledTimes(1);

        // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
        expect(map.getZoom()).toEqual(15.7); // recenter on pitch.

        // Still in ortho
        // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
        map.setPitch(5);
        // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
        simulate.mousedown(map.getCanvas());
        // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
        map._renderTaskQueue.run();
        // eslint-disable-next-line @typescript-eslint/no-unsafe-call
        simulate.mousemove(window.document.body, {buttons, clientX: 15, clientY: 15});
        // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
        map._renderTaskQueue.run();

        // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
        simulate.mouseup(map.getCanvas());
        // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
        map._renderTaskQueue.run();
        expect(dragend).toHaveBeenCalledTimes(2);
        // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
        assertAlmostEqual(map.getZoom(), 13.35, 0.01);

        // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
        map.setPitch(0);
        // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
        simulate.mousedown(map.getCanvas());
        // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
        map._renderTaskQueue.run();
        // eslint-disable-next-line @typescript-eslint/no-unsafe-call
        simulate.mousemove(window.document.body, {buttons, clientX: 15, clientY: 15});
        // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
        map._renderTaskQueue.run();

        // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
        simulate.mouseup(map.getCanvas());
        // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
        map._renderTaskQueue.run();
        expect(dragend).toHaveBeenCalledTimes(3);
        // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
        assertAlmostEqual(map.getZoom(), 13.35, 0.01); // no pitch, keep old zoom.

        // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
        map.remove();
    });

    test('orthographic terrain projection and raycast stay aligned', async () => {
        mockDem(createConstElevationDEM(1000, TILE_SIZE), cache);
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        const terrainMap: Map = map;
        terrainMap.setTerrain({"source": "mapbox-dem"});
        terrainMap.setZoom(12);
        terrainMap.setPitch(10);
        terrainMap.setCamera({"camera-projection": "orthographic"});
        await waitFor(terrainMap, "render");
        terrainMap._updateTerrain();

        const lngLat = new LngLat(0.01, 0.01);
        terrainMap.addSource('point', {
            type: 'geojson',
            data: {type: 'Point', coordinates: lngLat.toArray()}
        });
        terrainMap.addLayer({
            id: 'circle',
            type: 'circle',
            source: 'point',
            paint: {'circle-radius': 3}
        });
        await waitFor(terrainMap, 'idle');

        const transform = terrainMap.transform;
        const coordinate = transform.locationCoordinate(lngLat);
        const worldPoint = [coordinate.x * transform.worldSize, coordinate.y * transform.worldSize, 1000, 1];
        const renderedPixelMatrix = mat4.multiply([], transform.labelPlaneMatrix, transform.projMatrix);
        vec4.transformMat4(worldPoint, worldPoint, renderedPixelMatrix);
        const renderedPoint = new Point(worldPoint[0] / worldPoint[3], worldPoint[1] / worldPoint[3]);
        const unprojected = terrainMap.unproject(renderedPoint);

        expect(nearlyEquals(unprojected, lngLat, 0.00001)).toBeTruthy();
        expect(terrainMap.queryRenderedFeatures(terrainMap.project(lngLat), {layers: ['circle']})).toHaveLength(1);
        terrainMap.remove();
    });
});

describe('Negative Elevation', () => {
    let map: any, cache: any;

    beforeAll(async () => {
        // eslint-disable-next-line @typescript-eslint/require-await
        vi.spyOn(window, 'fetch').mockImplementation(async (req) => {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
            return new window.Response(vectorStub);
        });
        map = createMap({
            style: createStyle()
        });
        await waitFor(map, 'style.load');
        // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
        map.addSource('mapbox-dem', {
            "type": "raster-dem",
            "tiles": ['http://example.com/{z}/{x}/{y}.png'],
            "tileSize": TILE_SIZE,
            "maxzoom": 14
        });
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
        cache = map.style.getOwnSourceCache('mapbox-dem');
        // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
        cache.used = cache._sourceLoaded = true;
    });

    const mockDem = (dem, cache) => {
        // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
        cache._loadTile = (tile, callback) => {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access
            tile.dem = dem;
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            tile.needsHillshadePrepare = true;
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            tile.needsDEMTextureUpload = true;
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            tile.state = 'loaded';
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call
            callback(null);
        };
    };

    const assertAlmostEqual = (actual, expected, epsilon = 1e-3) => {
        expect(Math.abs(actual - expected) < epsilon).toBeTruthy();
    };

    describe('sampling with negative elevation', () => {
        beforeAll(async () => {
            mockDem(createNegativeGradientDEM(), cache);
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.setTerrain({"source": "mapbox-dem"});
            await waitFor(map, 'render');
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map._updateTerrain();
        });

        test('negative elevation', () => {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            const minElevation = map.painter.terrain.getMinElevationBelowMSL();
            assertAlmostEqual(minElevation, -1671.55);
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            cache.clearTiles();
        });
    });

    describe('sampling with negative elevation and exaggeration', () => {
        beforeAll(async () => {
            mockDem(createNegativeGradientDEM(), cache);
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.setTerrain({"source": "mapbox-dem", "exaggeration": 1.5});
            await waitFor(map, 'render');
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map._updateTerrain();
        });

        test('negative elevation with exaggeration', () => {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            const minElevation = map.painter.terrain.getMinElevationBelowMSL();
            assertAlmostEqual(minElevation, -2507.325);
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            cache.clearTiles();
        });
    });

    describe('sampling with no negative elevation', () => {
        beforeAll(async () => {
            mockDem(createGradientDEM(), cache);
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.setTerrain({"source": "mapbox-dem"});
            await waitFor(map, 'render');
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map._updateTerrain();
        });

        test('no negative elevation', () => {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            const minElevation = map.painter.terrain.getMinElevationBelowMSL();
            expect(minElevation).toEqual(0);
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            cache.clearTiles();
        });
    });
});

describe('Vertex morphing', () => {
    const createTile = (id) => {
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        const tile = new Tile(id);
        tile.demTexture = {};
        tile.state = 'loaded';
        return tile;
    };

    test('Morph single tile', () => {
        const morphing = new VertexMorphing();
        const coord = new OverscaledTileID(2, 0, 2, 1, 1);
        const src = createTile(new OverscaledTileID(4, 0, 4, 8, 15));
        const dst = createTile(new OverscaledTileID(5, 0, 5, 8, 15));

        morphing.newMorphing(coord.key, src, dst, 0, 250);
        let values = morphing.getMorphValuesForProxy(coord.key);
        expect(values).toBeTruthy();

        // Initial state
        expect(values.from).toEqual(src);
        expect(values.to).toEqual(dst);
        expect(values.phase).toEqual(0);

        morphing.update(125);

        // Half way through
        values = morphing.getMorphValuesForProxy(coord.key);
        expect(values).toBeTruthy();
        expect(values.from).toEqual(src);
        expect(values.to).toEqual(dst);
        expect(values.phase).toEqual(0.5);

        // Done
        values = morphing.getMorphValuesForProxy(250);
        expect(values).toBeFalsy();
    });

    test('Queue dem tiles', () => {
        const morphing = new VertexMorphing();
        const coord = new OverscaledTileID(2, 0, 2, 1, 1);
        const src = createTile(new OverscaledTileID(4, 0, 4, 8, 15));
        const dst = createTile(new OverscaledTileID(5, 0, 5, 8, 15));
        const intermediate = createTile(new OverscaledTileID(5, 0, 5, 9, 16));
        const queued = createTile(new OverscaledTileID(6, 0, 5, 9, 16));

        // Intermediate steps are expected to be discarded and only destination tile matters for queued morphing
        morphing.newMorphing(coord.key, src, dst, 0, 500);
        morphing.newMorphing(coord.key, dst, intermediate, 0, 500);
        morphing.newMorphing(coord.key, src, queued, 0, 500);
        let values = morphing.getMorphValuesForProxy(coord.key);
        expect(values).toBeTruthy();

        morphing.update(250);
        values = morphing.getMorphValuesForProxy(coord.key);
        expect(values).toBeTruthy();
        expect(values.from).toEqual(src);
        expect(values.to).toEqual(dst);
        expect(values.phase).toEqual(0.5);

        // Expect to find the `queued` tile. `intermediate` should have been discarded
        morphing.update(500);
        values = morphing.getMorphValuesForProxy(coord.key);
        expect(values).toBeTruthy();
        expect(values.from).toEqual(dst);
        expect(values.to).toEqual(queued);
        expect(values.phase).toEqual(0.0);

        morphing.update(750);
        values = morphing.getMorphValuesForProxy(coord.key);
        expect(values).toBeTruthy();
        expect(values.from).toEqual(dst);
        expect(values.to).toEqual(queued);
        expect(values.phase).toEqual(0.5);

        morphing.update(1000);
        values = morphing.getMorphValuesForProxy(coord.key);
        expect(values).toBeFalsy();
    });

    test('Queue dem tiles multiple times', () => {
        const morphing = new VertexMorphing();
        const coord = new OverscaledTileID(2, 0, 2, 1, 1);
        const src = createTile(new OverscaledTileID(4, 0, 4, 8, 15));
        const dst = createTile(new OverscaledTileID(5, 0, 5, 8, 15));
        const duplicate0 = createTile(new OverscaledTileID(5, 0, 5, 8, 15));
        const duplicate1 = createTile(new OverscaledTileID(5, 0, 5, 8, 15));
        const duplicate2 = createTile(new OverscaledTileID(5, 0, 5, 8, 15));

        morphing.newMorphing(coord.key, src, dst, 0, 100);
        morphing.newMorphing(coord.key, src, duplicate0, 0, 100);
        morphing.newMorphing(coord.key, src, duplicate1, 0, 100);
        morphing.newMorphing(coord.key, src, duplicate2, 0, 100);
        let values = morphing.getMorphValuesForProxy(coord.key);
        expect(values).toBeTruthy();

        morphing.update(75);
        values = morphing.getMorphValuesForProxy(coord.key);
        expect(values).toBeTruthy();
        expect(values.from).toEqual(src);
        expect(values.to).toEqual(dst);
        expect(values.phase).toEqual(0.75);

        morphing.update(110);
        values = morphing.getMorphValuesForProxy(coord.key);
        expect(values).toBeFalsy();
    });

    test('Expired data', () => {
        const morphing = new VertexMorphing();
        const coord = new OverscaledTileID(2, 0, 2, 1, 1);
        const src = createTile(new OverscaledTileID(4, 0, 4, 8, 15));
        const dst = createTile(new OverscaledTileID(5, 0, 5, 8, 15));
        const queued = createTile(new OverscaledTileID(6, 0, 5, 9, 16));

        morphing.newMorphing(coord.key, src, dst, 0, 1000);
        morphing.newMorphing(coord.key, dst, queued, 0, 1000);

        morphing.update(200);
        let values = morphing.getMorphValuesForProxy(coord.key);
        expect(values).toBeTruthy();
        expect(values.from).toEqual(src);
        expect(values.to).toEqual(dst);
        expect(values.phase).toEqual(0.2);

        // source tile is expired
        src.state = 'unloaded';
        morphing.update(300);
        values = morphing.getMorphValuesForProxy(coord.key);
        expect(values).toBeTruthy();
        expect(values.from).toEqual(dst);
        expect(values.to).toEqual(queued);
        expect(values.phase).toEqual(0.0);

        const newQueued = createTile(new OverscaledTileID(7, 0, 7, 9, 16));
        morphing.newMorphing(coord.key, queued, newQueued, 1000);

        // The target tile is expired. The morphing operation should be cancelled
        queued.state = 'unloaded';
        morphing.update(500);
        values = morphing.getMorphValuesForProxy(coord.key);
        expect(values).toBeFalsy();
    });
});

function isLayerOrderingCorrect(map: Map): boolean {
    const style = map.painter.style;
    const layerCount = style.order.length;
    let drapedMax = -1;
    let immediateMin = layerCount;
    for (let i = 0; i < layerCount; ++i) {
        if (style.isLayerDraped(style._mergedLayers[style.order[i]])) {
            drapedMax = Math.max(drapedMax, i);
        } else {
            immediateMin = Math.min(immediateMin, i);
        }
    }
    return immediateMin > drapedMax;
}

describe('Render cache efficiency', () => {
    describe('Optimized for terrain, various efficiency', () => {
        let map: any;
        beforeEach(async () => {
            // Stub console.warn to prevent test fail
            vi.spyOn(console, 'warn').mockImplementation(() => {});
            // eslint-disable-next-line @typescript-eslint/require-await
            vi.spyOn(window, 'fetch').mockImplementation(async (req) => {
                // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
                return new window.Response(vectorStub);
            });
            map = createMap({
                style: {
                    version: 8,
                    center: [85, 85],
                    zoom: 2.1,
                    sources: {
                        'mapbox-dem': {
                            type: 'raster-dem',
                            tiles: ['http://example.com/{z}/{x}/{y}.png'],
                            tileSize: 512,
                            maxzoom: 14
                        },
                        geojson: {
                            type: 'geojson',
                            data: {
                                type: 'Point',
                                coordinates: [
                                    0,
                                    0
                                ]
                            }
                        }
                    },
                    layers: []
                }
            });
            await waitFor(map, 'style.load');
            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            const cache = map.style.getOwnSourceCache('mapbox-dem');
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            cache._loadTile = (tile, callback) => {
                const pixels = new Uint8Array((512 + 2) * (512 + 2) * 4);
                // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
                tile.dem = new DEMData(0, new RGBAImage({height: 512 + 2, width: 512 + 2}, pixels));
                // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
                tile.needsHillshadePrepare = true;
                // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
                tile.needsDEMTextureUpload = true;
                // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
                tile.state = 'loaded';
                // eslint-disable-next-line @typescript-eslint/no-unsafe-call
                callback(null);
            };
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.setTerrain({'source': 'mapbox-dem'});
            await waitFor(map, 'render');
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map._updateTerrain();
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.addLayer({
                'id': 'background',
                'type': 'background'
            });
        });

        test('Cache efficiency 1', () => {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.addLayer({
                'id': 'undraped1',
                'type': 'symbol',
                'source': 'geojson'
            });
            // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
            expect(isLayerOrderingCorrect(map)).toBeTruthy();
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.removeLayer('undraped1');
        });

        test('Cache efficiency 2', () => {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.addLayer({
                'id': 'draped1',
                'type': 'fill',
                'source': 'geojson'
            });
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.addLayer({
                'id': 'draped2',
                'type': 'fill',
                'source': 'geojson'
            });
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.addLayer({
                'id': 'undraped1',
                'type': 'symbol',
                'source': 'geojson'
            });
            // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
            expect(isLayerOrderingCorrect(map)).toBeTruthy();
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.removeLayer('draped1');
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.removeLayer('draped2');
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.removeLayer('undraped1');
        });

        test('Cache efficiency 3', () => {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.addLayer({
                'id': 'draped1',
                'type': 'fill',
                'source': 'geojson'
            });
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.addLayer({
                'id': 'draped2',
                'type': 'fill',
                'source': 'geojson'
            });
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.addLayer({
                'id': 'undraped1',
                'type': 'symbol',
                'source': 'geojson'
            });
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.addLayer({
                'id': 'draped3',
                'type': 'fill',
                'source': 'geojson'
            });
            // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
            expect(isLayerOrderingCorrect(map)).toBeTruthy();
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.removeLayer('draped1');
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.removeLayer('draped2');
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.removeLayer('draped3');
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.removeLayer('undraped1');
        });

        test('Cache efficiency 4', () => {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.addLayer({
                'id': 'draped1',
                'type': 'fill',
                'source': 'geojson'
            });
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.addLayer({
                'id': 'undraped1',
                'type': 'symbol',
                'source': 'geojson'
            });
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.addLayer({
                'id': 'draped2',
                'type': 'fill',
                'source': 'geojson'
            });
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.addLayer({
                'id': 'draped3',
                'type': 'fill',
                'source': 'geojson'
            });
            // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
            expect(isLayerOrderingCorrect(map)).toBeTruthy();
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.removeLayer('draped1');
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.removeLayer('draped2');
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.removeLayer('draped3');
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.removeLayer('undraped1');
        });
    });

    describe('Optimized for terrain, 100% efficiency', () => {
        let map: any;
        beforeEach(async () => {
            // Stub console.warn to prevent test fail
            vi.spyOn(console, 'warn').mockImplementation(() => {});
            // eslint-disable-next-line @typescript-eslint/require-await
            vi.spyOn(window, 'fetch').mockImplementation(async (req) => {
                // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
                return new window.Response(vectorStub);
            });
            map = createMap({
                style: {
                    version: 8,
                    center: [85, 85],
                    zoom: 2.1,
                    sources: {
                        'mapbox-dem': {
                            type: 'raster-dem',
                            tiles: ['http://example.com/{z}/{x}/{y}.png'],
                            tileSize: 512,
                            maxzoom: 14
                        },
                        geojson: {
                            type: 'geojson',
                            data: {
                                type: 'Point',
                                coordinates: [
                                    0,
                                    0
                                ]
                            }
                        }
                    },
                    layers: []
                }
            });
            await waitFor(map, 'style.load');
            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            const cache = map.style.getOwnSourceCache('mapbox-dem');
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            cache._loadTile = (tile, callback) => {
                const pixels = new Uint8Array((512 + 2) * (512 + 2) * 4);
                // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
                tile.dem = new DEMData(0, new RGBAImage({height: 512 + 2, width: 512 + 2}, pixels));
                // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
                tile.needsHillshadePrepare = true;
                // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
                tile.needsDEMTextureUpload = true;
                // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
                tile.state = 'loaded';
                // eslint-disable-next-line @typescript-eslint/no-unsafe-call
                callback(null);
            };
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.setTerrain({'source': 'mapbox-dem'});
            await waitFor(map, 'render');
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map._updateTerrain();
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.addLayer({
                'id': 'background',
                'type': 'background'
            });
        });

        test('Cache efficiency 1', () => {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.addLayer({
                'id': 'undraped1',
                'type': 'symbol',
                'source': 'geojson'
            });
            // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
            expect(isLayerOrderingCorrect(map)).toBeTruthy();
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.removeLayer('undraped1');
        });

        test('Cache efficiency 2', () => {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.addLayer({
                'id': 'draped1',
                'type': 'fill',
                'source': 'geojson'
            });
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.addLayer({
                'id': 'draped2',
                'type': 'fill',
                'source': 'geojson'
            });
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.addLayer({
                'id': 'undraped1',
                'type': 'symbol',
                'source': 'geojson'
            });
            // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
            expect(isLayerOrderingCorrect(map)).toBeTruthy();
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.removeLayer('draped1');
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.removeLayer('draped2');
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.removeLayer('undraped1');
        });

        test('Cache efficiency 3', () => {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.addLayer({
                'id': 'draped1',
                'type': 'fill',
                'source': 'geojson'
            });
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.addLayer({
                'id': 'draped2',
                'type': 'fill',
                'source': 'geojson'
            });
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.addLayer({
                'id': 'undraped1',
                'type': 'symbol',
                'source': 'geojson'
            });
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.addLayer({
                'id': 'draped3',
                'type': 'fill',
                'source': 'geojson'
            });
            // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
            expect(isLayerOrderingCorrect(map)).toBeTruthy();
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.removeLayer('draped1');
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.removeLayer('draped2');
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.removeLayer('draped3');
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.removeLayer('undraped1');
        });

        test('Cache efficiency 4', () => {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.addLayer({
                'id': 'draped1',
                'type': 'fill',
                'source': 'geojson'
            });
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.addLayer({
                'id': 'undraped1',
                'type': 'symbol',
                'source': 'geojson'
            });
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.addLayer({
                'id': 'draped2',
                'type': 'fill',
                'source': 'geojson'
            });
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.addLayer({
                'id': 'draped3',
                'type': 'fill',
                'source': 'geojson'
            });
            // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
            expect(isLayerOrderingCorrect(map)).toBeTruthy();
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.removeLayer('draped1');
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.removeLayer('draped2');
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.removeLayer('draped3');
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.removeLayer('undraped1');
        });
    });
});

describe('Marker interaction and raycast', () => {
    let map: any, marker: any, tr: any;

    beforeAll(async () => {
        map = createMap({
            style: Object.assign(createStyle(), {
                layers: [{
                    "id": "background",
                    "type": "background",
                    "paint": {
                        "background-color": "black"
                    }
                }]
            })
        });
        // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
        map.setPitch(85);
        // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
        map.setZoom(13);

        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access
        tr = map.transform;
        marker = new Marker({draggable: true})
            // eslint-disable-next-line @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-member-access
            .setLngLat(tr.center)
            // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
            .addTo(map)
            .setPopup(new Popup().setHTML(`a popup content`))
            .togglePopup();

        await waitFor(map, 'style.load');
    });

    test('marker positioned in center', () => {
        // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
        expect(map.project(marker.getLngLat()).y).toEqual(tr.height / 2);
        // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
        expect(tr.locationPoint3D(marker.getLngLat()).y).toEqual(tr.height / 2);
        // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
        expect(marker.getPopup()._pos).toEqual(new Point(tr.width / 2, tr.height / 2));
    });

    describe('interaction', () => {
        let terrainTop: any, terrainTopLngLat: any;

        beforeAll(async () => {
            // eslint-disable-next-line @typescript-eslint/require-await
            vi.spyOn(window, 'fetch').mockImplementation(async (req) => {
                // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
                return new window.Response(vectorStub);
            });
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.addSource('mapbox-dem', {
                "type": "raster-dem",
                "tiles": ['http://example.com/{z}/{x}/{y}.png'],
                "tileSize": TILE_SIZE,
                "maxzoom": 14
            });
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            map.transform._horizonShift = 0;
            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            const cache = map.style.getOwnSourceCache('mapbox-dem');
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            cache.used = cache._sourceLoaded = true;
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            cache._loadTile = (tile, callback) => {
            // Elevate tiles above center.
                // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
                tile.dem = createConstElevationDEM(300 * (tr.zoom - tile.tileID.overscaledZ), TILE_SIZE);
                // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
                tile.needsHillshadePrepare = true;
                // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
                tile.needsDEMTextureUpload = true;
                // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
                tile.state = 'loaded';
                // eslint-disable-next-line @typescript-eslint/no-unsafe-call
                callback(null);
            };
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.setTerrain({"source": "mapbox-dem"});
            await waitFor(map, 'render');
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map._updateTerrain();
            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            terrainTopLngLat = tr.pointLocation3D(new Point(tr.width / 2, 0)); // gets clamped at the top of terrain
            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            terrainTop = tr.locationPoint3D(terrainTopLngLat);
        });

        test('no changes at center', () => {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            expect(map.project(marker.getLngLat()).y).toEqual(tr.height / 2);
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            expect(tr.locationPoint3D(marker.getLngLat()).y).toEqual(tr.height / 2);
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            expect(marker.getPopup()._pos).toEqual(new Point(tr.width / 2, tr.height / 2));
        });

        test('terrain is above horizon line', () => {
        // With a bit of tweaking (given that const terrain planes are used), terrain is above horizon line.
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-call
            expect(terrainTop.y < tr.horizonLineFromTop()).toBeTruthy();
        });

        test('Drag above clamps at horizon', () => {
        // Offset marker down, 2 pixels under terrain top above horizon.
            // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
            const startPos = new Point(0, 7)._add(terrainTop);
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            marker.setLngLat(tr.pointLocation3D(startPos));
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            expect(Math.abs(tr.locationPoint3D(marker.getLngLat()).y - startPos.y)).toBeLessThan(3);
            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            const el = marker.getElement();

            // eslint-disable-next-line @typescript-eslint/no-unsafe-call
            simulate.mousedown(el);
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call
            simulate.mousemove(el, {clientX: 0, clientY: -40});
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call
            simulate.mouseup(el);

            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            const endPos = tr.locationPoint3D(marker.getLngLat());
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            expect(Math.abs(endPos.x - startPos.x)).toBeLessThan(0.00000000001);
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument
            expect(endPos.y).toBeCloseTo(terrainTop.y, 5);
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            expect(marker.getPopup()._pos).toEqual(endPos);
        });

        test('Drag below / behind camera', () => {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-member-access
            const startPos = new Point(terrainTop.x, tr.height - 20);
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            marker.setLngLat(tr.pointLocation3D(startPos));
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            expect(Math.abs(tr.locationPoint3D(marker.getLngLat()).y - startPos.y) < 0.000001).toBeTruthy();
            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            const el = marker.getElement();

            // eslint-disable-next-line @typescript-eslint/no-unsafe-call
            simulate.mousedown(el);
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call
            simulate.mousemove(el, {clientX: 0, clientY: 40});
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call
            simulate.mouseup(el);

            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            const endPos = tr.locationPoint3D(marker.getLngLat());
            // eslint-disable-next-line @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-member-access
            expect(Math.round(endPos.y)).toEqual(Math.round(startPos.y) + 40);
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            expect(marker.getPopup()._pos).toEqual(endPos);
        });

        test('Occluded', async () => {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
            marker._fadeTimer = null;
            // Occlusion is happening with Timers API. Advance them
            vi.spyOn(window, 'setTimeout').mockImplementation((cb) => cb());
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            marker.setLngLat(terrainTopLngLat);
            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument
            const bottomLngLat = tr.pointLocation3D(new Point(terrainTop.x, tr.height));
            // Raycast returns distance to closer point evaluates to occluded marker.
            vi.spyOn(tr, 'pointLocation3D').mockImplementation(() => bottomLngLat);
            await waitFor(map, "render");
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            expect(marker.getElement().style.opacity).toEqual("0.2");
        });

        test(`Marker updates position on removing terrain (#10982)`, async () => {
            const update = vi.spyOn(marker, "_update");
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.setTerrain(null);
            await waitFor(map, 'render');
            expect(update).toHaveBeenCalledTimes(1);
        });

        test(`Marker updates position on adding terrain (#10982)`, async () => {
            const update = vi.spyOn(marker, "_update");
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            map.setTerrain({"source": "mapbox-dem"});
            await waitFor(map, 'render');
            expect(update).toHaveBeenCalledTimes(1);
        });
    });
});

describe('terrain getBounds', () => {
    test('should has correct coordinates of center', async () => {
        // eslint-disable-next-line @typescript-eslint/require-await
        vi.spyOn(window, 'fetch').mockImplementation(async (req) => {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
            return new window.Response(vectorStub);
        });
        const map = createMap({
            style: Object.assign(createStyle(), {
                layers: [{
                    "id": "background",
                    "type": "background",
                    "paint": {
                        "background-color": "black"
                    }
                }]
            })
        });
        map.setPitch(85);
        map.setZoom(13);
        map.transform._horizonShift = 0;

        const tr = map.transform;
        await waitFor(map, 'style.load');

        map.addSource('mapbox-dem', {
            "type": "raster-dem",
            "tiles": ['http://example.com/{z}/{x}/{y}.png'],
            "tileSize": TILE_SIZE,
            "maxzoom": 14
        });
        const cache = map.style.getOwnSourceCache('mapbox-dem');
        cache.used = cache._sourceLoaded = true;
        cache._loadTile = (tile, callback) => {
            // Elevate tiles above center.
            tile.dem = createConstElevationDEM(300 * (tr.zoom - tile.tileID.overscaledZ), TILE_SIZE);
            tile.needsHillshadePrepare = true;
            tile.needsDEMTextureUpload = true;
            tile.state = 'loaded';
            callback(null);
        };
        expect(map.getBounds().getCenter().lng.toFixed(7)).toEqual('-0.0000000');
        expect(map.getBounds().getCenter().lat.toFixed(10)).toEqual('-42.5358013246');

        map.setTerrain({"source": "mapbox-dem"});
        await waitFor(map, 'render');

        map._updateTerrain();

        // As tiles above center are elevated, center of bounds is closer to camera.
        expect(map.getBounds().getCenter().lng.toFixed(4)).toEqual('0.0000');
        expect(map.getBounds().getCenter().lat.toFixed(10)).toEqual('-42.5482497247');

        map.setPitch(0);

        await waitFor(map, 'render');

        expect(map.getBounds().getCenter().lng.toFixed(10)).toEqual('-0.0000000000');
        expect(map.getBounds().getCenter().lat.toFixed(10)).toEqual('0.0000000000');
    });

    test('recognizes padding', async () => {
        const style = createStyle();
        const map = createMap({style, zoom: 1, bearing: 45});

        map.setPadding({
            left: 100,
            right: 10,
            top: 10,
            bottom: 10
        });
        map.setCenter([0, 0]);

        await waitFor(map, 'style.load');

        setMockElevationTerrain(map, zeroDem, TILE_SIZE);

        await waitFor(map, 'render');
        expect(map.transform.elevation).toBeTruthy();
        const padded = toFixed(map.getBounds().toArray());
        map.setPadding({
            left: 0,
            right: 0,
            top: 0,
            bottom: 0
        });
        const unpadded = toFixed(map.getBounds().toArray());
        expect(padded).not.toBe(unpadded);
        expect(toFixed([[-33.5599507477, -31.7907658998], [33.5599507477, 31.7907658998]])).toStrictEqual(padded);
        expect(toFixed([[-49.7184455522, -44.4454158060], [49.7184455522, 44.4454158060]])).toStrictEqual(unpadded);
    });

    test('Does not overflow at poles', async () => {
        const map = createMap({zoom: 2, center: [0, 90], pitch: 80});
        await waitFor(map, 'style.load');
        setMockElevationTerrain(map, zeroDem, TILE_SIZE);
        await waitFor(map, 'render');
        expect(map.transform.elevation).toBeTruthy();
        const bounds = map.getBounds();
        expect(bounds.getNorth().toFixed(6)).toBe(MAX_MERCATOR_LATITUDE.toFixed(6));
        expect(toFixed(bounds.toArray())).toStrictEqual(toFixed([[-23.3484820899, 77.6464759596], [23.3484820899, 85.0511287798]]));

        map.setBearing(180);
        map.setCenter({lng: 0, lat: -90});

        const sBounds = map.getBounds();
        expect(sBounds.getSouth().toFixed(6)).toBe((-MAX_MERCATOR_LATITUDE).toFixed(6));
        expect(toFixed(sBounds.toArray())).toStrictEqual(toFixed([[-23.3484820899, -85.0511287798], [23.3484820899, -77.6464759596]]));
    });

    test('getBoundsForCamera ignores terrain', async () => {
        const style = createStyle();
        const map = createMap({style, center: [10, 45], zoom: 10, pitch: 45});
        await waitFor(map, 'style.load');
        const {bounds: expected} = map.getBoundsForCamera({});

        setMockElevationTerrain(map, createGradientDEM(), TILE_SIZE);
        await waitFor(map, 'idle');

        expect(map.getBoundsForCamera({}).bounds.toArray()).toEqual(expected.toArray());
    });

    test("Does not break with no visible DEM tiles (#10610)", async () => {
        const style = createStyle();
        const map = createMap({style, zoom: 1, bearing: 45});
        map.setCenter([0, 0]);
        await waitFor(map, 'load');
        setMockElevationTerrain(map, zeroDem, TILE_SIZE);
        map.setTerrain({source: "mapbox-dem"});
        await waitFor(map, 'render');
        expect(map.transform.elevation).toBeTruthy();
        const bounds = toFixed(map.getBounds().toArray());

        // Mocking the behavior when the map zooms quickly
        map.transform.elevation._visibleDemTiles = [];

        expect(toFixed([
            [-49.7184455522, -44.445415806],
            [49.7184455522, 44.445415806],
        ])).toStrictEqual(bounds);
    });

    function toFixed(bounds) {
        const n = 9;
        return [
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            [bounds[0][0].toFixed(n), bounds[0][1].toFixed(n)],
            // eslint-disable-next-line @typescript-eslint/no-unsafe-call, @typescript-eslint/no-unsafe-member-access
            [bounds[1][0].toFixed(n), bounds[1][1].toFixed(n)]
        ];
    }

});

test('terrain recursively loads parent tiles on 404', async () => {
    // eslint-disable-next-line @typescript-eslint/require-await
    vi.spyOn(window, 'fetch').mockImplementation(async (req) => {
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        return new window.Response(vectorStub);
    });
    const style = createStyle();
    const map = createMap({style, center: [0, 0], zoom: 16});

    await waitFor(map, 'style.load');

    map.addSource('mapbox-dem', {
        'type': 'raster-dem',
        'tiles': ['http://example.com/{z}/{x}/{y}.png'],
        'tileSize': TILE_SIZE,
        'maxzoom': 14
    });

    const cache = map.style.getOwnSourceCache('mapbox-dem');
    cache.used = cache._sourceLoaded = true;
    cache._loadTile = (tile, callback) => {
        if (tile.tileID.canonical.z > 10) {
            setTimeout(callback, 0, {status: 404});
        } else {
            tile.state = 'loaded';
            callback(null);
        }
    };

    map.setTerrain({'source': 'mapbox-dem'});

    await waitFor(map, 'idle');

    expect(cache.getRenderableIds()).toEqual([
        new OverscaledTileID(10, 0, 10, 512, 512).key,
        new OverscaledTileID(10, 0, 10, 511, 512).key,
        new OverscaledTileID(10, 0, 10, 512, 511).key,
        new OverscaledTileID(10, 0, 10, 511, 511).key,
    ]);

    expect(cache.getIds()).toEqual([
        new OverscaledTileID(10, 0, 10, 512, 512).key,
        new OverscaledTileID(10, 0, 10, 511, 512).key,
        new OverscaledTileID(10, 0, 10, 512, 511).key,
        new OverscaledTileID(10, 0, 10, 511, 511).key,
        new OverscaledTileID(11, 0, 11, 1024, 1024).key,
        new OverscaledTileID(11, 0, 11, 1023, 1024).key,
        new OverscaledTileID(11, 0, 11, 1024, 1023).key,
        new OverscaledTileID(11, 0, 11, 1023, 1023).key,
        new OverscaledTileID(12, 0, 12, 2048, 2048).key,
        new OverscaledTileID(12, 0, 12, 2047, 2048).key,
        new OverscaledTileID(12, 0, 12, 2048, 2047).key,
        new OverscaledTileID(12, 0, 12, 2047, 2047).key,
        new OverscaledTileID(13, 0, 13, 4096, 4096).key,
        new OverscaledTileID(13, 0, 13, 4095, 4096).key,
        new OverscaledTileID(13, 0, 13, 4096, 4095).key,
        new OverscaledTileID(13, 0, 13, 4095, 4095).key,
        new OverscaledTileID(14, 0, 14, 8192, 8192).key,
        new OverscaledTileID(14, 0, 14, 8191, 8192).key,
        new OverscaledTileID(14, 0, 14, 8192, 8191).key,
        new OverscaledTileID(14, 0, 14, 8191, 8191).key,
    ]);
});

describe('#hasCanvasFingerprintNoise', () => {
    test('Dynamic terrain', async () => {
        // eslint-disable-next-line @typescript-eslint/require-await
        vi.spyOn(window, 'fetch').mockImplementation(async (req) => {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
            return new window.Response(vectorStub);
        });
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.spyOn(browser, 'hasCanvasFingerprintNoise').mockImplementation(() => true);

        const style = createStyle();
        const map = createMap({style, center: [0, 0], zoom: 16});
        await waitFor(map, 'style.load');

        map.addSource('mapbox-dem', {
            type: 'raster-dem',
            tiles: ['http://example.com/{z}/{x}/{y}.png'],
            tileSize: TILE_SIZE,
            maxzoom: 14
        });

        map.setTerrain({source: 'mapbox-dem'});

        await waitFor(map, 'render');

        expect(!!map.painter.terrain).toBeFalsy();
    });

    test('Terrain in Style', async () => {
        // eslint-disable-next-line @typescript-eslint/require-await
        vi.spyOn(window, 'fetch').mockImplementation(async (req) => {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
            return new window.Response(vectorStub);
        });
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.spyOn(browser, 'hasCanvasFingerprintNoise').mockImplementation(() => true);

        const style = {
            version: 8,
            layers: [],
            sources: {
                'mapbox-dem': {
                    type: 'raster-dem',
                    tiles: ['http://example.com/{z}/{x}/{y}.png'],
                    tileSize: TILE_SIZE,
                    maxzoom: 14
                }
            },
            terrain: {
                source: 'mapbox-dem'
            }
        };

        const map = createMap({style, center: [0, 0], zoom: 16});
        await waitFor(map, 'style.load');

        await waitFor(map, 'render');

        expect(!!map.painter.terrain).toBeFalsy();
    });

    test('Terrain in Style fragment', async () => {
        // eslint-disable-next-line @typescript-eslint/require-await
        vi.spyOn(window, 'fetch').mockImplementation(async (req) => {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
            return new window.Response(vectorStub);
        });
        // eslint-disable-next-line @typescript-eslint/no-unused-vars
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.spyOn(browser, 'hasCanvasFingerprintNoise').mockImplementation(() => true);

        const style = {
            version: 8,
            layers: [],
            sources: {},
            imports: [{
                id: 'basemap',
                url: '',
                data: {
                    version: 8,
                    layers: [],
                    sources: {
                        'mapbox-dem': {
                            type: 'raster-dem',
                            tiles: ['http://example.com/{z}/{x}/{y}.png'],
                            tileSize: TILE_SIZE,
                            maxzoom: 14
                        }
                    },
                    terrain: {
                        source: 'mapbox-dem'
                    }
                }
            }]
        };

        const map = createMap({style, center: [0, 0], zoom: 16});
        await waitFor(map, 'style.load');

        await waitFor(map, 'render');

        expect(!!map.painter.terrain).toBeFalsy();
    });
});

describe('terrainEnabled', () => {
    const transform = {zoom: 16, projection: {requiresDraping: false}};
    const drapingTransform = {zoom: 16, projection: {requiresDraping: true}};
    const zoomDependent = (exagAtZoom) => ({
        isZoomDependent: () => true,
        getExaggeration: () => exagAtZoom,
    });
    const constant = {
        isZoomDependent: () => false,
        getExaggeration: () => 1,
    };

    test('false when there is no style', () => {
        expect(terrainEnabled(null, transform)).toEqual(false);
        expect(terrainEnabled(undefined, transform)).toEqual(false);
    });

    test('false when the style has no terrain', () => {
        expect(terrainEnabled({terrain: null}, transform)).toEqual(false);
        expect(terrainEnabled({}, transform)).toEqual(false);
    });

    test('true with terrain but no transform (cannot evaluate exaggeration)', () => {
        expect(terrainEnabled({terrain: constant}, null)).toEqual(true);
    });

    test('true under a draping projection regardless of exaggeration', () => {
        expect(terrainEnabled({terrain: zoomDependent(0)}, drapingTransform)).toEqual(true);
    });

    test('true for constant (non-zoom-dependent) terrain', () => {
        expect(terrainEnabled({terrain: constant}, transform)).toEqual(true);
    });

    test('zoom-dependent terrain follows exaggeration at the current zoom', () => {
        expect(terrainEnabled({terrain: zoomDependent(1)}, transform)).toEqual(true);
        expect(terrainEnabled({terrain: zoomDependent(0)}, transform)).toEqual(false);
    });
});
