// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-nocheck
import {describe, test, expect} from '../../util/vitest';
import createStyleLayer from '../../../src/style/create_style_layer';
import FillStyleLayer from '../../../src/style/style_layer/fill_style_layer';
import PlacementGroupStyleLayer from '../../../src/style/style_layer/placement_group_style_layer';
import Color from '../../../src/style-spec/util/color';

import type {SymbolLayerSpecification} from '../../../src';
import type {LayerSpecification} from '../../../src/style-spec/types';

describe('StyleLayer', () => {
    test('instantiates the correct subclass', () => {
        const layer = createStyleLayer({type: 'fill'});

        expect(layer instanceof FillStyleLayer).toBeTruthy();
    });
});

describe('StyleLayer#setPaintProperty', () => {
    test('sets new property value', () => {
        const layer = createStyleLayer({
            "id": "background",
            "type": "background"
        });

        layer.setPaintProperty('background-color', 'blue');

        expect(layer.getPaintProperty('background-color')).toEqual('blue');
    });

    test('updates property value', () => {
        const layer = createStyleLayer({
            "id": "background",
            "type": "background",
            "paint": {
                "background-color": "red"
            }
        });

        layer.setPaintProperty('background-color', 'blue');

        expect(layer.getPaintProperty('background-color')).toEqual('blue');
    });

    test('unsets value', () => {
        const layer = createStyleLayer({
            "id": "background",
            "type": "background",
            "paint": {
                "background-color": "red",
                "background-opacity": 1
            }
        });

        layer.setPaintProperty('background-color', null);
        layer.updateTransitions({});
        layer.recalculate({zoom: 0});

        expect(layer.paint.get('background-color')).toEqual(new Color(0, 0, 0, 1));
        expect(layer.getPaintProperty('background-color')).toEqual(undefined);
        expect(layer.paint.get('background-opacity')).toEqual(1);
        expect(layer.getPaintProperty('background-opacity')).toEqual(1);
    });

    test('preserves existing transition', () => {
        const layer = createStyleLayer({
            "id": "background",
            "type": "background",
            "paint": {
                "background-color": "red",
                "background-color-transition": {
                    duration: 600
                }
            }
        });

        layer.setPaintProperty('background-color', 'blue');

        expect(layer.getPaintProperty('background-color-transition')).toEqual({duration: 600});
    });

    test('sets transition', () => {
        const layer = createStyleLayer({
            "id": "background",
            "type": "background",
            "paint": {
                "background-color": "red"
            }
        });

        layer.setPaintProperty('background-color-transition', {duration: 400});

        expect(layer.getPaintProperty('background-color-transition')).toEqual({duration: 400});
    });

    test('can unset fill-outline-color #2886', () => {
        const layer = createStyleLayer({
            id: 'building',
            type: 'fill',
            source: 'streets',
            paint: {
                'fill-color': '#00f'
            }
        });

        layer.setPaintProperty('fill-outline-color', '#f00');
        layer.updateTransitions({});
        layer.recalculate({zoom: 0});
        // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
        expect(layer.paint.get('fill-outline-color').value).toEqual({kind: 'constant', value: new Color(1, 0, 0, 1)});

        layer.setPaintProperty('fill-outline-color', undefined);
        layer.updateTransitions({});
        layer.recalculate({zoom: 0});
        // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
        expect(layer.paint.get('fill-outline-color').value).toEqual({kind: 'constant', value: new Color(0, 0, 1, 1)});
    });

    test(
        'can transition fill-outline-color from undefined to a value #3657',
        () => {
            const layer = createStyleLayer({
                id: 'building',
                type: 'fill',
                source: 'streets',
                paint: {
                    'fill-color': '#00f'
                }
            });

            // setup: set and then unset fill-outline-color so that, when we then try
            // to re-set it, StyleTransition#calculate() attempts interpolation
            layer.setPaintProperty('fill-outline-color', '#f00');
            layer.updateTransitions({});
            layer.recalculate({zoom: 0});

            layer.setPaintProperty('fill-outline-color', undefined);
            layer.updateTransitions({});
            layer.recalculate({zoom: 0});

            // re-set fill-outline-color and get its value, triggering the attempt
            // to interpolate between undefined and #f00
            layer.setPaintProperty('fill-outline-color', '#f00');
            layer.updateTransitions({});
            layer.recalculate({zoom: 0});

            layer.paint.get('fill-outline-color');
        }
    );

    test('sets null property value', () => {
        const layer = createStyleLayer({
            "id": "background",
            "type": "background"
        });

        layer.setPaintProperty('background-color-transition', null);

        expect(layer.getPaintProperty('background-color-transition')).toEqual(undefined);
    });
});

describe('StyleLayer#paintVersion', () => {
    test('changes when a paint property changes', () => {
        const layer = createStyleLayer({id: 'background', type: 'background'});
        const version = layer.paintVersion;

        layer.setPaintProperty('background-opacity', 0.5);
        layer.updateTransitions({transition: {duration: 0}, now: 0});

        expect(layer.paintVersion).not.toEqual(version);
    });

    test('changes on every recalculation of a transition, including the last one', () => {
        const layer = createStyleLayer({id: 'background', type: 'background'});
        layer.setPaintProperty('background-opacity', 0.5);
        layer.updateTransitions({transition: {duration: 100}, now: 0});

        const versions = [50, 150, 200].map(now => {
            layer.recalculate({zoom: 0, now});
            return layer.paintVersion;
        });

        expect(new Set(versions).size).toEqual(2);
        expect(versions[2]).toEqual(versions[1]);
    });
});

describe('StyleLayer#setLayoutProperty', () => {
    test('sets new property value', () => {
        const layer = createStyleLayer({
            "id": "symbol",
            "type": "symbol"
        });

        layer.setLayoutProperty('text-transform', 'lowercase');

        expect(layer.getLayoutProperty('text-transform')).toEqual('lowercase');
    });

    test('updates property value', () => {
        const layer = createStyleLayer({
            "id": "symbol",
            "type": "symbol",
            "layout": {
                "text-transform": "uppercase"
            }
        });

        layer.setLayoutProperty('text-transform', 'lowercase');

        expect(layer.getLayoutProperty('text-transform')).toEqual('lowercase');
    });

    test('unsets property value', () => {
        const layer = createStyleLayer({
            "id": "symbol",
            "type": "symbol",
            "layout": {
                "text-transform": "uppercase"
            }
        });

        layer.setLayoutProperty('text-transform', null);
        layer.recalculate({zoom: 0});

        // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
        expect(layer.layout.get('text-transform').value).toEqual({kind: 'constant', value: 'none'});
        expect(layer.getLayoutProperty('text-transform')).toEqual(undefined);
    });

    test('updates visibility for custom layer', () => {
        const layer = createStyleLayer({type: 'custom'});
        layer.setLayoutProperty('visibility', 'none');
        expect(layer.getLayoutProperty('visibility')).toEqual('none');
    });

    test('updates visibility for clip layer', () => {
        const layer = createStyleLayer({
            id: 'clip',
            type: 'clip',
            source: 'composite',
            layout: {
                visibility: 'none'
            }
        });

        expect(layer.getLayoutProperty('visibility')).toEqual('none');
        expect(layer.isHidden(0)).toBeTruthy();
    });
});

describe('StyleLayer#serialize', () => {
    function createSymbolLayer(layer) {
        return {id: 'symbol',
            type: 'symbol',
            paint: {
                'text-color': 'blue'
            },
            layout: {
                'text-transform': 'uppercase'
            }, ...layer};
    }

    test('serializes layers', () => {
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        expect(createStyleLayer(createSymbolLayer()).serialize()).toEqual(createSymbolLayer());
    });

    test('serializes functions', () => {
        const layerPaint = {
            'text-color': {
                base: 2,
                stops: [[0, 'red'], [1, 'blue']]
            }
        };

        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        expect(createStyleLayer(createSymbolLayer({paint: layerPaint})).serialize().paint).toEqual(layerPaint);
    });

    test('serializes added paint properties', () => {
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        const layer = createStyleLayer(createSymbolLayer());
        layer.setPaintProperty('text-halo-color', 'orange');

        expect(layer.serialize().paint['text-halo-color']).toEqual('orange');
        expect(layer.serialize().paint['text-color']).toEqual('blue');
    });

    test('serializes added layout properties', () => {
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        const layer = createStyleLayer(createSymbolLayer());
        layer.setLayoutProperty('text-size', 20);

        expect(layer.serialize().layout['text-transform']).toEqual('uppercase');
        expect(layer.serialize().layout['text-size']).toEqual(20);
    });

    test('serializes "visibility" of "visible"', () => {
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        const layer = createStyleLayer(createSymbolLayer());
        layer.setLayoutProperty('visibility', 'visible');

        expect(layer.serialize().layout['visibility']).toEqual('visible');
    });

    test('serializes "visibility" of "none"', () => {
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        const layer = createStyleLayer(createSymbolLayer());
        layer.setLayoutProperty('visibility', 'none');

        expect(layer.serialize().layout['visibility']).toEqual('none');
    });

    test('serializes "visibility" of undefined', () => {
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        const layer = createStyleLayer(createSymbolLayer());
        layer.setLayoutProperty('visibility', undefined);

        expect(layer.serialize().layout['visibility']).toEqual(undefined);
    });
});

describe('StyleLayer#serialize', () => {
    function createSymbolLayer(layer) {
        return {id: 'symbol',
            type: 'symbol',
            paint: {
                'text-color': 'blue'
            },
            layout: {
                'text-transform': 'uppercase'
            },
            appearances: [
                {
                    "condition": ["==", ["feature-state", "availability"], "partial"],
                    "properties": {
                        "icon-image": ["image", "charging-station", {"params": {"fill": "orange"}}],
                        "icon-size": 1.1
                    }
                },
                {
                    "condition": ["==", ["feature-state", "availability"], "none"],
                    "properties": {
                        "icon-image": ["image", "charging-station", {"params": {"fill": "red"}}],
                        "icon-size": 1
                    }
                }
            ], ...layer};
    }

    test('serializes layers', () => {
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        expect(createStyleLayer(createSymbolLayer()).serialize()).toEqual(createSymbolLayer());
    });

    test('serializes functions', () => {
        const layerPaint = {
            'text-color': {
                base: 2,
                stops: [[0, 'red'], [1, 'blue']]
            }
        };

        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        expect(createStyleLayer(createSymbolLayer({paint: layerPaint})).serialize().paint).toEqual(layerPaint);
    });

    test('serializes added paint properties', () => {
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        const layer = createStyleLayer(createSymbolLayer());
        layer.setPaintProperty('text-halo-color', 'orange');

        expect(layer.serialize().paint['text-halo-color']).toEqual('orange');
        expect(layer.serialize().paint['text-color']).toEqual('blue');
    });

    test('serializes added layout properties', () => {
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        const layer = createStyleLayer(createSymbolLayer());
        layer.setLayoutProperty('text-size', 20);

        expect(layer.serialize().layout['text-transform']).toEqual('uppercase');
        expect(layer.serialize().layout['text-size']).toEqual(20);
    });

    test('layer.paint is never undefined', () => {
        const layer = createStyleLayer({type: 'fill'});
        // paint is never undefined
        expect(layer.paint).toBeTruthy();
    });
});

describe('StyleLayer#appearances', () => {
    function createSymbolLayer(layer): SymbolLayerSpecification {
        return {id: 'symbol',
            type: 'symbol',
            paint: {
                'text-color': 'blue'
            },
            layout: {
                'text-transform': 'uppercase'
            },
            appearances: [
                {
                    "condition": ["==", ["feature-state", "availability"], "partial"],
                    "properties": {
                        "icon-image": ["image", "charging-station", {"params": {"fill": "orange"}}],
                        "icon-size": 1.1
                    }
                },
                {
                    "name": "No availability",
                    "condition": ["==", ["feature-state", "availability"], "none"],
                    "properties": {
                        "icon-image": ["image", "charging-station", {"params": {"fill": "red"}}],
                        "icon-size": 1
                    }
                },
                {
                    "name": "Boolean condition",
                    "condition": true,
                    "properties": {
                        "icon-image": ["image", "charging-station", {"params": {"fill": "red"}}],
                        "icon-size": 1
                    }
                },
                {
                    "name": "Feature property",
                    "condition": ["==", ["get", "prop"], "A"],
                    "properties": {
                        "icon-image": ["image", "charging-station", {"params": {"fill": "red"}}],
                        "icon-size": 1
                    }
                },
                {
                    "name": "Zoom-based expression",
                    "condition": ["==", ["zoom"], 10],
                    "properties": {
                        "icon-image": ["image", "charging-station", {"params": {"fill": "red"}}],
                        "icon-size": 1
                    }
                }
            ], ...layer};
    }

    test('Correctly parses appearances', () => {

        const symbolLayer = createSymbolLayer();

        const styleLayer = createStyleLayer(symbolLayer);
        const appearances = styleLayer.getAppearances();

        expect(appearances.length).toEqual(symbolLayer.appearances.length);
        appearances.forEach((a, index) => {
            expect(a.getName(), symbolLayer.appearances[index].name);
            const properties = a.getUnevaluatedLayoutProperties();
            Object.keys(symbolLayer.appearances[index].properties).forEach(k => {
                expect(properties._properties.properties[k]).toBeDefined();
            });

            expect(a.getName(), symbolLayer.appearances[index].name);
            expect(a.getCondition().expression.serialize(), symbolLayer.appearances[index].condition);
        });
    });

    test('Correctly checks conditions', () => {

        const symbolLayer = createSymbolLayer();

        const styleLayer = createStyleLayer(symbolLayer);
        const appearances = styleLayer.getAppearances();

        expect(appearances[0].isActive({})).toBe(false);
        expect(appearances[0].isActive({featureState: {availability: 'none'}})).toBe(false);
        expect(appearances[0].isActive({featureState: {availability: 'partial'}})).toBe(true);
        expect(appearances[1].isActive({featureState: {availability: 'none'}})).toBe(true);
        expect(appearances[1].isActive({featureState: {availability: 'partial'}})).toBe(false);
        expect(appearances[2].isActive({})).toBe(true);
        expect(appearances[3].isActive({feature: {properties: {prop: "A"}}})).toBe(true);
        expect(appearances[3].isActive({feature: {properties: {prop: "B"}}})).toBe(false);
        expect(appearances[4].isActive({globals: {zoom: 10}})).toBe(true);
        expect(appearances[4].isActive({globals: {zoom: 11}})).toBe(false);
    });

    test('Properties evaluate to the correct value', () => {

        const symbolLayer = createSymbolLayer();

        const styleLayer = createStyleLayer(symbolLayer);
        const appearances = styleLayer.getAppearances();

        appearances.forEach((a, index) => {
            const properties = a.getUnevaluatedLayoutProperties();
            Object.keys(symbolLayer.appearances[index].properties).forEach(k => {
                expect(properties.getValue(k)).toEqual(symbolLayer.appearances[index].properties[k]);
            });
        });

    });
});

describe('StyleLayer#globalPlacementPriorities', () => {
    test('instantiates a source-less placement-group layer', () => {
        const layer = createStyleLayer({id: 'group', type: 'placement-group'});

        expect(layer instanceof PlacementGroupStyleLayer).toBeTruthy();
    });

    test('parses placement-priority and placement-group symbol paint properties', () => {
        const symbolLayer: SymbolLayerSpecification = {
            id: 'symbol',
            type: 'symbol',
            source: 'source',
            'source-layer': 'source-layer',
            paint: {
                'placement-priority': 5,
                'placement-group': 'group'
            }
        };

        const styleLayer = createStyleLayer(symbolLayer);
        styleLayer.recalculate({zoom: 0, zoomHistory: {}});

        // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
        expect(styleLayer.paint.get('placement-priority').value).toEqual({kind: 'constant', value: 5});
        // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
        expect(styleLayer.paint.get('placement-group').value).toEqual({kind: 'constant', value: 'group'});
    });
});

describe('StyleLayer#hasRoadElevation', () => {
    const create = (layer: LayerSpecification) => {
        const styleLayer = createStyleLayer(layer);
        styleLayer.recalculate({zoom: 0, zoomHistory: {}});
        return styleLayer;
    };

    const line = (reference?: string) => create({
        id: 'l',
        type: 'line',
        source: 's',
        layout: reference ? {'line-elevation-reference': reference} : {}
    });

    test('a line referencing hd-road-markup follows HD road elevation', () => {
        expect(line('hd-road-markup').hasRoadElevation()).toEqual(true);
    });

    test.each(['ground', 'sea'])('a line referencing %s does not follow HD road elevation', (reference) => {
        expect(line(reference).hasRoadElevation()).toEqual(false);
    });

    test.each(['ground', 'sea'])('a line referencing %s is still elevated', (reference) => {
        expect(line(reference).hasElevation()).toEqual(true);
    });

    test('a line without an elevation reference does not follow HD road elevation', () => {
        expect(line().hasRoadElevation()).toEqual(false);
    });

    test('a symbol using symbol-z-elevate does not follow HD road elevation', () => {
        const layer = create({id: 's', type: 'symbol', source: 's', layout: {'symbol-z-elevate': true}});
        expect(layer.hasRoadElevation()).toEqual(false);
    });

    test('a symbol referencing hd-road-markup follows HD road elevation', () => {
        const layer = create({id: 's', type: 'symbol', source: 's', layout: {'symbol-elevation-reference': 'hd-road-markup'}});
        expect(layer.hasRoadElevation()).toEqual(true);
    });

    test('a fill referencing hd-road-base follows HD road elevation', () => {
        const layer = create({id: 'f', type: 'fill', source: 's', layout: {'fill-elevation-reference': 'hd-road-base'}});
        expect(layer.hasRoadElevation()).toEqual(true);
    });

    test('a fill without an elevation reference does not follow HD road elevation', () => {
        const layer = create({id: 'f', type: 'fill', source: 's'});
        expect(layer.hasRoadElevation()).toEqual(false);
    });

    test('a circle referencing hd-road-markup follows HD road elevation', () => {
        const layer = create({id: 'c', type: 'circle', source: 's', layout: {'circle-elevation-reference': 'hd-road-markup'}});
        expect(layer.hasRoadElevation()).toEqual(true);
    });
});
