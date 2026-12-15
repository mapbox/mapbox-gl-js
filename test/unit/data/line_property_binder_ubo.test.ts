import {test, expect, describe} from '../../util/vitest';
import {LinePropertiesUBO} from '../../../src/data/bucket/line_properties_ubo';
import {LinePropertyBinderUBO, FLOORWIDTH_BIT} from '../../../src/data/bucket/line_property_binder_ubo';
import {HEADER_DATA_DRIVEN_MASK} from '../../../src/data/bucket/paint_property_ubo';
import LineStyleLayer from '../../../src/style/style_layer/line_style_layer';
import {CanonicalTileID} from '../../../src/source/tile_id';
import EvaluationParameters from '../../../src/style/evaluation_parameters';

import type {Feature} from '../../../src/style-spec/expression';
import type {VectorTileLayer} from '@mapbox/vector-tile';
import type {LayerSpecification} from '../../../src/style-spec/types';

describe('LinePropertyBinderUBO', () => {
    function createTestLayer(paintProperties: Record<string, unknown> = {}, layoutProperties: Record<string, unknown> = {}) {
        const layer = new LineStyleLayer({
            id: 'test-layer',
            type: 'line',
            layout: layoutProperties,
            paint: paintProperties
        } as unknown as LayerSpecification, '', null);
        layer.recalculate(new EvaluationParameters(0), []);
        return layer;
    }

    function createTestFeature(properties: Record<string, unknown> = {}, id?: number | string) {
        return {
            type: 2 as const, // LineString
            properties,
            id,
            geometry: []
        } as unknown as Feature;
    }

    describe('constructor', () => {
        test('initializes with correct defaults', () => {
            const layer = createTestLayer();
            const binder = new LinePropertyBinderUBO(layer, 10, null, 'US');

            expect(binder.layer).toBe(layer);
            expect(binder.zoom).toEqual(10);
            expect(binder.lut).toBeNull();
            expect(binder.worldview).toEqual('US');
            expect(binder.featureCount).toEqual(0);
            expect(binder.ubos).toEqual([]);
        });

        test('maxFeaturesPerBatch is unbounded when all properties are constant', () => {
            const layer = createTestLayer({'line-color': 'red', 'line-width': 4});
            const binder = new LinePropertyBinderUBO(layer, 10, null);
            expect(binder.isAllConstant).toBe(true);
            expect(binder.maxFeaturesPerBatch).toEqual(Number.MAX_SAFE_INTEGER);
        });

        test('maxFeaturesPerBatch fits data-driven blocks in the UBO', () => {
            // line-width data-driven → line-floorwidth (derived from line-width, see
            // LineStyleLayer.recalculate()) is also data-driven → 2 properties x 4-dword blocks
            // = 8-dword block → floor(4096 / 8) = 512 per batch.
            const layer = createTestLayer({'line-width': ['get', 'width']});
            const binder = new LinePropertyBinderUBO(layer, 10, null);
            expect(binder.maxFeaturesPerBatch).toEqual(512);
        });
    });

    describe('updateHeader', () => {
        test('all-constant layer produces zero dataDrivenMask', () => {
            const layer = createTestLayer({'line-color': 'red', 'line-opacity': 0.8});
            const binder = new LinePropertyBinderUBO(layer, 10, null);

            expect(binder.header[HEADER_DATA_DRIVEN_MASK]).toEqual(0);
            expect(binder.isAllConstant).toBe(true);
        });

        test('data-driven line-width sets its bit in dataDrivenMask', () => {
            const layer = createTestLayer({'line-width': ['get', 'width']});
            const binder = new LinePropertyBinderUBO(layer, 10, null);

            expect(binder.header[HEADER_DATA_DRIVEN_MASK] & (1 << 4)).not.toEqual(0); // bit 4 = line-width
        });

        // Regression test: a constant line-color whose `-use-theme` companion is data-driven still
        // needs a per-feature UBO block, because the LUT-vs-no-LUT decision varies per feature even
        // though the raw color value doesn't. Without this, the color is wrongly treated as fully
        // constant and every feature gets whichever feature's use-theme decision happened to be
        // cached last (found via a failing render test:
        // color-theme/use-theme/data-driven-use-theme-constant-line-color).
        test('constant line-color with data-driven line-color-use-theme is forced data-driven', () => {
            const layer = createTestLayer({
                'line-color': 'grey',
                'line-color-use-theme': ['match', ['get', 'road-type'], 'street', 'none', 'default']
            });
            const binder = new LinePropertyBinderUBO(layer, 10, null);

            expect(binder.header[HEADER_DATA_DRIVEN_MASK] & 0b1).not.toEqual(0); // bit 0 = line-color
            expect(binder.isAllConstant).toBe(false);
        });

        test('constant line-color with constant line-color-use-theme stays constant', () => {
            const layer = createTestLayer({
                'line-color': 'grey',
                'line-color-use-theme': 'none'
            });
            const binder = new LinePropertyBinderUBO(layer, 10, null);

            expect(binder.header[HEADER_DATA_DRIVEN_MASK] & 0b1).toEqual(0);
            expect(binder.isAllConstant).toBe(true);
        });

        test('data-driven line-border-color with constant line-border-color-use-theme is data-driven via its own value', () => {
            const layer = createTestLayer({
                'line-border-color': ['get', 'border_color'],
                'line-border-color-use-theme': 'none'
            });
            const binder = new LinePropertyBinderUBO(layer, 10, null);

            expect(binder.header[HEADER_DATA_DRIVEN_MASK] & 0b10).not.toEqual(0); // bit 1 = line-border-color
        });
    });

    describe('populateUBO / getConstantUniformValues', () => {
        test('populateUBO writes a data-driven width into the properties buffer', () => {
            const layer = createTestLayer({'line-width': ['get', 'width']});
            const binder = new LinePropertyBinderUBO(layer, 10, null);
            const canonical = new CanonicalTileID(0, 0, 0);

            const localIndex = binder.populateUBO(createTestFeature({width: 6}), 0, canonical, []);
            expect(localIndex).toEqual(0);
            binder.finalize();

            expect(binder.ubos.length).toEqual(1);
            // line-width is offset 0 (only data-driven prop): [min, max, zm, zM]
            expect(binder.ubos[0].propertiesData[0]).toBeCloseTo(6, 5);
            expect(binder.ubos[0].propertiesData[1]).toBeCloseTo(6, 5);
        });

        test('populateUBO stores a zoom step as the shader\'s [start, scale] ramp', () => {
            const layer = createTestLayer({'line-width': ['step', ['zoom'], ['get', 'width'], 10.5, ['*', 2, ['get', 'width']]]});
            const binder = new LinePropertyBinderUBO(layer, 10, null);
            const canonical = new CanonicalTileID(0, 0, 0);

            binder.populateUBO(createTestFeature({width: 6}), 0, canonical, []);
            binder.finalize();

            // The step at 10.5 is zm == zM == 0.5 relative to floor zoom 10, stored as a ramp of
            // 1/1024 zoom levels ending at 0.5.
            expect(Array.from(binder.ubos[0].propertiesData.subarray(0, 4))).toEqual([6, 12, 0.5 - 1 / 1024, 1024]);
        });

        test('populateUBO never leaks a previous feature\'s dash position into a miss', () => {
            // evalFlatScratch (the flat evaluation buffer) is a module-level buffer shared across
            // every populateUBO() call — a feature populated with no dashPosition must not inherit
            // whatever the previous feature's dash rect left there.
            const layer = createTestLayer({'line-dasharray': ['get', 'dash']});
            const binder = new LinePropertyBinderUBO(layer, 10, null);
            const canonical = new CanonicalTileID(0, 0, 0);

            binder.populateUBO(createTestFeature({dash: [2, 2]}), 0, canonical, [], null, undefined, {tl: [10, 20], br: [30, 40]});
            binder.populateUBO(createTestFeature({dash: [10, 4]}), 1, canonical, [], null, undefined, undefined);
            binder.finalize();

            // line-dasharray is the only data-driven prop, so its block offset is 0.
            expect(binder.ubos[0].propertiesData.subarray(4, 8)).toEqual(new Float32Array([0, 0, 0, 0]));
        });

        test('getConstantUniformValues returns defaults for an all-constant layer', () => {
            const layer = createTestLayer({'line-width': 3, 'line-opacity': 0.5});
            const binder = new LinePropertyBinderUBO(layer, 10, null);

            const cv = binder.getConstantUniformValues(null);
            expect(cv.width).toEqual(3);
            expect(cv.opacity).toEqual(0.5);
        });
    });

    describe('updateFeatures', () => {
        function createStateBinder() {
            const layer = createTestLayer({'line-opacity': ['case', ['boolean', ['feature-state', 'hover'], false], 1, 0.5]});
            const binder = new LinePropertyBinderUBO(layer, 10, null);
            const feature = createTestFeature({}, 1);
            binder.populateUBO(feature, 0, new CanonicalTileID(0, 0, 0), []);
            binder.finalize();
            const vtLayer = {feature: () => feature} as unknown as VectorTileLayer;
            return {layer, binder, vtLayer};
        }

        test('returns true when a changed feature belongs to the binder', () => {
            const {layer, binder, vtLayer} = createStateBinder();
            expect(binder.updateFeatures(new Set([1]), layer, vtLayer, new CanonicalTileID(0, 0, 0), [], {1: {hover: true}})).toBe(true);
        });

        test('returns false when no changed feature belongs to the binder', () => {
            const {layer, binder, vtLayer} = createStateBinder();
            expect(binder.updateFeatures(new Set([2]), layer, vtLayer, new CanonicalTileID(0, 0, 0), [], {2: {hover: true}})).toBe(false);
        });

        test('returns false when re-applying a state that does not change the stored values', () => {
            const {layer, binder, vtLayer} = createStateBinder();
            binder.updateFeatures(new Set([1]), layer, vtLayer, new CanonicalTileID(0, 0, 0), [], {1: {hover: true}});
            expect(binder.updateFeatures(new Set([1]), layer, vtLayer, new CanonicalTileID(0, 0, 0), [], {1: {hover: true}})).toBe(false);
        });

        test('returns true when a color changes between two NaN bit patterns', () => {
            // Opaque colors with blue >= 128 pack to RGBA8 bits that are NaN as floats, so the
            // change is only visible when slots are compared bitwise.
            const layer = createTestLayer({'line-color': ['case', ['boolean', ['feature-state', 'hover'], false], '#ffffff', '#0000ff']});
            const binder = new LinePropertyBinderUBO(layer, 10, null);
            const feature = createTestFeature({}, 1);
            binder.populateUBO(feature, 0, new CanonicalTileID(0, 0, 0), []);
            binder.finalize();
            const vtLayer = {feature: () => feature} as unknown as VectorTileLayer;

            expect(binder.updateFeatures(new Set([1]), layer, vtLayer, new CanonicalTileID(0, 0, 0), [], {1: {hover: true}})).toBe(true);
            const bits = binder.ubos[0].propertiesBits();
            expect([bits[0], bits[1]]).toEqual([0xFFFFFFFF, 0xFFFFFFFF]);
        });
    });

    describe('updateDynamicExpressions', () => {
        function createLightBinder() {
            const layer = createTestLayer({'line-opacity': ['*', ['get', 'opacity'], ['measure-light', 'brightness']]});
            const binder = new LinePropertyBinderUBO(layer, 10, null);
            const feature = createTestFeature({opacity: 1}, 1);
            binder.populateUBO(feature, 0, new CanonicalTileID(0, 0, 0), [], 0);
            binder.finalize();
            const vtLayer = {feature: () => feature} as unknown as VectorTileLayer;
            return {layer, binder, vtLayer};
        }

        test('returns true when the brightness changes the stored values', () => {
            const {layer, binder, vtLayer} = createLightBinder();
            expect(binder.updateDynamicExpressions(layer, vtLayer, new CanonicalTileID(0, 0, 0), [], {}, 1)).toBe(true);
        });

        test('returns false when the brightness does not change the stored values', () => {
            const {layer, binder, vtLayer} = createLightBinder();
            binder.updateDynamicExpressions(layer, vtLayer, new CanonicalTileID(0, 0, 0), [], {}, 1);
            expect(binder.updateDynamicExpressions(layer, vtLayer, new CanonicalTileID(0, 0, 0), [], {}, 1)).toBe(false);
        });
    });

    describe('updatePaint', () => {
        function changePaint(layer: LineStyleLayer, name: string, value: unknown) {
            layer.setPaintProperty(name as never, value as never);
            layer.updateTransitions({transition: {duration: 0, delay: 0}, now: 0});
            layer.recalculate(new EvaluationParameters(10), []);
        }

        test('is unchanged until the layer paint changes', () => {
            const layer = createTestLayer({'line-width': ['get', 'width']});
            const binder = new LinePropertyBinderUBO(layer, 10, null);
            binder.updatePaint(layer);
            expect(binder.updatePaint(layer)).toEqual('unchanged');
        });

        test('only refreshes constants when feature blocks store no constants', () => {
            const layer = createTestLayer({'line-width': ['get', 'width']});
            const binder = new LinePropertyBinderUBO(layer, 10, null);
            binder.updatePaint(layer);
            changePaint(layer, 'line-opacity', 0.5);
            expect(binder.updatePaint(layer)).toEqual('constants');
        });

        test('asks for a feature update when a constant color is stored per feature', () => {
            const layer = createTestLayer({
                'line-color': 'grey',
                'line-color-use-theme': ['match', ['get', 'road-type'], 'street', 'none', 'default']
            });
            const binder = new LinePropertyBinderUBO(layer, 10, null);
            binder.updatePaint(layer);
            changePaint(layer, 'line-color', 'blue');
            expect(binder.updatePaint(layer)).toEqual('features');
        });

        test('asks for a feature update on the first call when a constant color is stored per feature', () => {
            const layer = createTestLayer({
                'line-color': 'grey',
                'line-color-use-theme': ['match', ['get', 'road-type'], 'street', 'none', 'default']
            });
            const binder = new LinePropertyBinderUBO(layer, 10, null);
            expect(binder.updatePaint(layer)).toEqual('features');
        });

    });

    describe('batching', () => {
        test('allocates as many batches as needed, each feature keeping its own slot', () => {
            // line-width data-driven → line-floorwidth also becomes data-driven (see
            // "maxFeaturesPerBatch fits data-driven blocks in the UBO" above), so the block is 2
            // vec4 = 8 dwords → floor(8 / 8) = 1 feature/batch here, and 20 features need 20
            // batches, past the 12 that per-batch binding points used to allow on a 24-binding device.
            const layer = createTestLayer({'line-width': ['get', 'width']});
            const binder = new LinePropertyBinderUBO(layer, 10, null, '', 8);
            expect(binder.maxFeaturesPerBatch).toEqual(1);
            const canonical = new CanonicalTileID(0, 0, 0);

            const count = 20;
            const indices = Array.from({length: count}, (_, i) => binder.populateUBO(createTestFeature({width: i + 1}), i, canonical, []));
            expect(indices).toEqual(new Array(count).fill(0));
            expect(binder.ubos.length).toEqual(count);
            expect(new Set(binder.ubos.map(ubo => ubo.propertiesData[0])).size).toEqual(count);
        });
    });

    describe('FLOORWIDTH_BIT', () => {
        test('is a single bit matching line-floorwidth in the property list', () => {
            expect(FLOORWIDTH_BIT).toBeGreaterThan(0);
            expect(FLOORWIDTH_BIT & (FLOORWIDTH_BIT - 1)).toEqual(0); // power of two
        });
    });
});

describe('LinePropertiesUBO', () => {
    test('header dwords accommodate 10 properties plus shared color zoom', () => {
        expect(LinePropertiesUBO.HEADER_DWORDS % 4).toEqual(0); // whole uvec4s
        expect(LinePropertiesUBO.HEADER_DWORDS).toBeGreaterThanOrEqual(3 + 10);
    });
});
