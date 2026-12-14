// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-nocheck
import {test, expect, vi} from '../../util/vitest';
import {PbfReader} from 'pbf';
import {VectorTile} from '@mapbox/vector-tile';
import {CollisionBoxArray} from '../../../src/data/array_types';
import {performSymbolLayout, postRasterizationSymbolLayout, SymbolBucketConstants} from '../../../src/symbol/symbol_layout';
import {Placement} from '../../../src/symbol/placement';
import Transform from '../../../src/geo/transform';
import {OverscaledTileID, CanonicalTileID, UnwrappedTileID} from '../../../src/source/tile_id';
import Tile from '../../../src/source/tile';
import Point from '@mapbox/point-geometry';
import TriangleGridIndex from '../../../src/util/triangle_grid_index';
import {transformAabbToMerc} from '../../../3d-style/source/replacement_source';
import {ActiveClip, ClipIndex} from '../../../3d-style/source/clip_index';
import {LayerTypeMask} from '../../../3d-style/util/conflation';
import CrossTileSymbolIndex from '../../../src/symbol/cross_tile_symbol_index';
import FeatureIndex from '../../../src/data/feature_index';
import {createSymbolBucket} from '../../util/create_symbol_layer';
import {getProjection} from '../../../src/geo/projection/index';
import vectorStub from '../../fixtures/mbsv5-6-18-23.vector.pbf?arraybuffer';
import glyphData from '../../fixtures/fontstack-glyphs.json';
import SegmentVector from '../../../src/data/segment';
import SymbolBucket, {generatedSymbolId} from '../../../src/data/bucket/symbol_bucket';
import SymbolStyleLayer from '../../../src/style/style_layer/symbol_style_layer';
import featureFilter from '../../../src/style-spec/feature_filter/index';
import {GlobalPlacement} from '../../../src/placement/global_placement';
import {getSymbolPlacementTileProjectionMatrix} from '../../../src/geo/projection/projection_util';
import EXTENT from '../../../src/style-spec/data/extent';
import {makeFQID} from '../../../src/util/fqid';
import {subgroupOrderForLayerPosition} from '../../../src/placement/symbol_placement_parameters';
import {symbolVariantKey, SymbolVariantOrientation, SymbolVariantVisibility} from '../../../src/placement/types';

import type CollisionIndex from '../../../src/symbol/collision_index';
import type {BucketPart} from '../../../src/symbol/placement';

// Load a point feature from fixture tile.
// eslint-disable-next-line @typescript-eslint/no-unsafe-argument
const vt = new VectorTile(new PbfReader(vectorStub));
const feature = vt.layers.place_label.feature(10);

/*eslint new-cap: 0*/
const collisionBoxArray = new CollisionBoxArray();
const INSTANT_FADE_DURATION = 0;
const transform = new Transform();
transform.width = 100;
transform.height = 100;
transform.cameraToCenterDistance = 100;

const stacks = {'Test': glyphData};
const glyphPositions = {'Test': {}};
const glyphPositonMap = glyphPositions['Test'];
for (const id in glyphData.glyphs) {
    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access
    glyphPositonMap[id] = glyphData.glyphs[id].rect;
}

function bucketSetup(text = 'abcde', layout = {}, globalPlacement = true) {
    const bucket = createSymbolBucket('test', 'Test', text, collisionBoxArray, {globalPlacement, layout});
    bucket.bucketInstanceId = SymbolBucket.maxBucketInstanceId++;
    return bucket;
}

test('SymbolBucket clamps the scale factor to the size scale ranges', () => {
    const sizeAt = (scaleFactor?: number) => {
        const bucket = bucketSetup();
        bucket.populate([{feature}], {iconDependencies: {}, glyphDependencies: {}, scaleFactor});
        return [bucket.evaluateTextSizeForZoom(0).uSize, bucket.evaluateIconSizeForZoom(0).uSize];
    };

    expect(sizeAt()).toEqual([16, 1]);
    expect(sizeAt(1.5)).toEqual([24, 1.5]);
    expect(sizeAt(0)).toEqual([16 * 0.8, 0.8]);
    expect(sizeAt(5)).toEqual([32, 2]);
});

test('SymbolBucket', () => {
    const bucketA = bucketSetup('abcde', {}, false);
    const bucketB = bucketSetup('abcde', {}, false);
    const projection = getProjection({name: 'mercator'});
    const options = {iconDependencies: {}, glyphDependencies: {}};
    const placement = new Placement(transform, 0, true);
    const tileID = new OverscaledTileID(0, 0, 0, 0, 0);
    const crossTileSymbolIndex = new CrossTileSymbolIndex();
    const painter = {transform: {projection}};

    // add feature from bucket A
    bucketA.populate([{feature}], options);
    const bucketAData = performSymbolLayout(bucketA, stacks, glyphPositions, null, null, null, null, null, projection);

    postRasterizationSymbolLayout(bucketA, bucketAData, null, null, null, null, projection, null, null, {});

    const tileA = new Tile(tileID, 512, 0, painter);
    tileA.latestFeatureIndex = new FeatureIndex(tileID);
    tileA.buckets = {test: bucketA};
    tileA.collisionBoxArray = collisionBoxArray;

    // add same feature from bucket B
    bucketB.populate([{feature}], options);
    const bucketBData = performSymbolLayout(bucketB, stacks, glyphPositions, null, null, null, null, null, projection);

    postRasterizationSymbolLayout(bucketB, bucketBData, null, null, null, null, projection, null, null, {});
    const tileB = new Tile(tileID, 512, 0, painter);
    tileB.buckets = {test: bucketB};
    tileB.collisionBoxArray = collisionBoxArray;

    crossTileSymbolIndex.addLayer(bucketA.layers[0], [tileA, tileB], 0.0, projection);

    const place = (layer, tile) => {
        const parts: BucketPart[] = [];
        // eslint-disable-next-line @typescript-eslint/no-unsafe-argument
        placement.getBucketParts(parts, layer, tile, false);
        for (const part of parts) {
            placement.placeLayerBucketPart(part, new Set(), false);
        }
    };
    const ci = placement.collisionIndex as CollisionIndex;
    const a = ci.grid.keysLength();
    place(bucketA.layers[0], tileA);
    const b = ci.grid.keysLength();
    expect(a).not.toEqual(b);

    const a2 = ci.grid.keysLength();
    place(bucketB.layers[0], tileB);
    const b2 = ci.grid.keysLength();
    expect(b2).toEqual(a2);
});

test('SymbolBucket#addToPlacement places a real symbol via the new placement pipeline', () => {
    const bucket = bucketSetup();
    const projection = getProjection({name: 'mercator'});
    const options = {iconDependencies: {}, glyphDependencies: {}};

    bucket.populate([{feature}], options);
    const bucketData = performSymbolLayout(bucket, stacks, glyphPositions, null, null, null, null, null, projection);
    postRasterizationSymbolLayout(bucket, bucketData, null, null, null, null, projection, null, null, {});

    const tileID = new OverscaledTileID(0, 0, 0, 0, 0);
    const placementTransform = new Transform();
    placementTransform.resize(100, 100);

    const posMatrix = getSymbolPlacementTileProjectionMatrix(tileID, projection, placementTransform, 'mercator');
    const invMatrix = projection.createInversionMatrix(placementTransform, tileID.canonical);
    const mercatorCenter: [number, number] = [0, 0];
    const textPixelRatio = 512 / EXTENT;
    const tile = {tileID, collisionBoxArray, latestFeatureIndex: null, holdingForFade: () => false};

    const globalPlacement = new GlobalPlacement();
    const showSymbolVariantSpy = vi.spyOn(bucket, 'showSymbolVariant');
    const FADE_SETTLED_HIDDEN = 2;
    const FADE_ANIMATING_VISIBLE = 1;
    const FADE_SETTLED_VISIBLE = 3;

    globalPlacement.startPlacement(0, 100, 100);
    globalPlacement.startSymbolSourceProcessing(bucket);
    bucket.addToPlacement(globalPlacement, posMatrix, invMatrix, mercatorCenter, placementTransform, textPixelRatio, tile, null, new Map(), 0, null, null, INSTANT_FADE_DURATION);

    // addToPlacement seeds the (until now empty) fade buffer with one settled-hidden entry per glyph
    // vertex, since new placement never runs Placement#updateBucketOpacities to build it from scratch.
    expect(bucket.text.fadeVertexArray.length).toEqual(bucket.text.layoutVertexArray.length);
    for (let i = 0; i < bucket.text.fadeVertexArray.length; i++) {
        expect(bucket.text.fadeVertexArray.int32[i * 2]).toEqual(0);
        expect(bucket.text.fadeVertexArray.int32[i * 2 + 1]).toEqual(FADE_SETTLED_HIDDEN);
    }

    globalPlacement.finishSourceProcessing();
    globalPlacement.finishPlacementRun(INSTANT_FADE_DURATION);

    // The fixture's single point feature has no colliding neighbor, so it should place successfully
    // (was invisible -> now visible), proving id allocation, size evaluation, anchor projection and
    // the collision grid all agree end to end.
    expect(showSymbolVariantSpy).toHaveBeenCalledOnce();
    // showSymbolVariant retargeted the placed text's glyph vertices to visible, referenced to the
    // timestamp the run was started with and not yet marked settled.
    for (let i = 0; i < bucket.text.fadeVertexArray.length; i++) {
        expect(bucket.text.fadeVertexArray.int32[i * 2]).toEqual(0); // refTime === run timestamp
        expect(bucket.text.fadeVertexArray.int32[i * 2 + 1]).toEqual(FADE_ANIMATING_VISIBLE);
    }
    // Recorded so the next run feeds this instance's priority back as VARIANT_VISIBLE.
    expect(Array.from(bucket.text.fade.visible)).toEqual([1]);

    // A second run with the same (still non-colliding) symbol should keep it visible without a
    // redundant showSymbolVariant call, since there is no visibility transition.
    showSymbolVariantSpy.mockClear();
    globalPlacement.startPlacement(1, 100, 100);
    globalPlacement.startSymbolSourceProcessing(bucket);
    bucket.addToPlacement(globalPlacement, posMatrix, invMatrix, mercatorCenter, placementTransform, textPixelRatio, tile, null, new Map(), 0, null, null, INSTANT_FADE_DURATION);
    globalPlacement.finishSourceProcessing();
    globalPlacement.finishPlacementRun(INSTANT_FADE_DURATION);

    expect(showSymbolVariantSpy).not.toHaveBeenCalled();
    for (let i = 0; i < bucket.text.fadeVertexArray.length; i++) {
        expect(bucket.text.fadeVertexArray.int32[i * 2 + 1]).toEqual(FADE_SETTLED_VISIBLE);
    }

    // A tile returning from the cache drops new placement's decisions: everything hides and the
    // per-instance visibility record clears, so a stale "visible" doesn't outrank on-screen symbols.
    bucket.resetPlacementVisibility();

    expect(Array.from(bucket.text.fade.visible)).toEqual([0]);
    for (let i = 0; i < bucket.text.opacityVertexArray.length; i++) {
        expect(bucket.text.opacityVertexArray.uint32[i]).toEqual(0);
    }
});

test('SymbolBucket#defaultPlacedTextSymbolIndex returns -1 for an icon-only instance', () => {
    const bucket = bucketSetup();

    // hasTextData() is bucket-wide: this bucket has real text elsewhere, but this particular
    // instance placed none of the four text variants (e.g. its text-field evaluated to empty) --
    // the only signal available to _updateFadeState before it indexes into text.placedSymbolArray.
    const iconOnlyInstance = {
        rightJustifiedTextSymbolIndex: -1,
        centerJustifiedTextSymbolIndex: -1,
        leftJustifiedTextSymbolIndex: -1,
        verticalPlacedTextSymbolIndex: -1
    };

    expect(bucket.defaultPlacedTextSymbolIndex(iconOnlyInstance)).toEqual(-1);
});

test('SymbolBucket#updateZOffset does not throw for a symbol with no vertices', () => {
    const bucket = bucketSetup();
    bucket.createArrays();
    bucket.symbolInstances = {
        length: 1,
        get: () => ({
            zOffset: 2,
            numHorizontalGlyphVertices: 0,
            numVerticalGlyphVertices: 0,
            numIconVertices: 0,
            numVerticalIconVertices: 0,
            placedIconSymbolIndex: -1,
            verticalPlacedIconSymbolIndex: -1
        })
    };
    bucket.zOffsetBuffersNeedUpload = true;

    expect(() => bucket.updateZOffset()).not.toThrow();
});

const PLACE_LABEL_SOURCE_LAYER_INDEX = 3;
const PLACE_LABEL_FEATURE_INDEX = 10;

// Clipping state with a single clip whose polygon covers the whole tile
function createFullTileClipping(tileId: UnwrappedTileID) {
    const min = new Point(0, 0);
    const max = new Point(EXTENT, EXTENT);
    const vertices = [
        new Point(min.x, min.y),
        new Point(max.x, min.y),
        new Point(max.x, max.y),
        new Point(min.x, max.y)
    ];
    const indices = [0, 1, 2, 2, 3, 0];
    const grid = new TriangleGridIndex(vertices, indices, 6);
    const footprint = {vertices: new Float64Array(vertices.flatMap(p => [p.x, p.y])), indices, grid, min, max};

    const clip = new ActiveClip({layer: {fqid: 'clip'}, sources: [], clipMask: LayerTypeMask.Symbol, clipScope: [], targets: null, mode: 'exclude', fallback: 'show'}, 0);
    const bounds = transformAabbToMerc(min, max, tileId);
    clip.regions = [{min: bounds.min, max: bounds.max, footprint, tileId}];
    clip.min = bounds.min;
    clip.max = bounds.max;
    clip.version = 1;

    return {clipIndex: new ClipIndex(), clips: [clip]};
}

test('SymbolBucket#addToPlacement wraps a fade reference time past the 32-bit range', () => {
    const bucket = bucketSetup();
    const projection = getProjection({name: 'mercator'});
    const options = {iconDependencies: {}, glyphDependencies: {}};

    bucket.populate([{feature}], options);
    const bucketData = performSymbolLayout(bucket, stacks, glyphPositions, null, null, null, null, null, projection);
    postRasterizationSymbolLayout(bucket, bucketData, null, null, null, null, projection, null, null, {});

    const tileID = new OverscaledTileID(0, 0, 0, 0, 0);
    const placementTransform = new Transform();
    placementTransform.resize(100, 100);

    const posMatrix = getSymbolPlacementTileProjectionMatrix(tileID, projection, placementTransform, 'mercator');
    const invMatrix = projection.createInversionMatrix(placementTransform, tileID.canonical);
    const mercatorCenter: [number, number] = [0, 0];
    const textPixelRatio = 512 / EXTENT;
    const tile = {tileID, collisionBoxArray, latestFeatureIndex: null, holdingForFade: () => false};

    const globalPlacement = new GlobalPlacement();

    const epochNow = 1757500000123;
    const wrapped = epochNow | 0;
    expect(wrapped).not.toEqual(epochNow); // the value really does need wrapping

    globalPlacement.startPlacement(epochNow, 100, 100);
    globalPlacement.startSymbolSourceProcessing(bucket);
    bucket.addToPlacement(globalPlacement, posMatrix, invMatrix, mercatorCenter, placementTransform, textPixelRatio, tile, null, new Map(), 0, null, null, INSTANT_FADE_DURATION);
    globalPlacement.finishSourceProcessing();
    globalPlacement.finishPlacementRun(INSTANT_FADE_DURATION);

    for (let i = 0; i < bucket.text.fadeVertexArray.length; i++) {
        expect(bucket.text.fadeVertexArray.int32[i * 2]).toEqual(wrapped);
    }
    // The CPU keeps the unwrapped value, so its own fade math never has to undo the wrap.
    expect(bucket.text.fade.refTime[0]).toEqual(epochNow);
});

test('SymbolBucket#addToPlacement hides a symbol clipped by a clip layer polygon', () => {
    const bucket = bucketSetup();
    const projection = getProjection({name: 'mercator'});
    const options = {iconDependencies: {}, glyphDependencies: {}};

    bucket.populate([{feature}], options);
    const bucketData = performSymbolLayout(bucket, stacks, glyphPositions, null, null, null, null, null, projection);
    postRasterizationSymbolLayout(bucket, bucketData, null, null, null, null, projection, null, null, {});

    const tileID = new OverscaledTileID(0, 0, 0, 0, 0);
    const placementTransform = new Transform();
    placementTransform.resize(100, 100);

    const posMatrix = getSymbolPlacementTileProjectionMatrix(tileID, projection, placementTransform, 'mercator');
    const invMatrix = projection.createInversionMatrix(placementTransform, tileID.canonical);
    const mercatorCenter: [number, number] = [0, 0];
    const textPixelRatio = 512 / EXTENT;
    const tile = {tileID, collisionBoxArray, latestFeatureIndex: null, holdingForFade: () => false};

    const clipping = createFullTileClipping(new UnwrappedTileID(0, new CanonicalTileID(0, 0, 0)));

    const globalPlacement = new GlobalPlacement();
    const showSymbolVariantSpy = vi.spyOn(bucket, 'showSymbolVariant');

    globalPlacement.startPlacement(0, 100, 100);
    globalPlacement.startSymbolSourceProcessing(bucket);
    bucket.addToPlacement(globalPlacement, posMatrix, invMatrix, mercatorCenter, placementTransform, textPixelRatio, tile, null, new Map(), 0, {}, clipping, INSTANT_FADE_DURATION);
    globalPlacement.finishSourceProcessing();
    globalPlacement.finishPlacementRun(INSTANT_FADE_DURATION);

    // The symbol's anchor falls inside the clip footprint, so no geometry was fed for it: it never
    // gets a chance to place, unlike the equivalent unclipped run in the previous test.
    expect(showSymbolVariantSpy).not.toHaveBeenCalled();
    expect(Array.from(bucket.text.fade.visible)).toEqual([0]);
    for (let i = 0; i < bucket.text.opacityVertexArray.length; i++) {
        expect(bucket.text.opacityVertexArray.uint32[i]).toEqual(0);
    }
});

function setUpForChildCoverageTest() {
    const bucket = bucketSetup();
    const projection = getProjection({name: 'mercator'});
    const options = {iconDependencies: {}, glyphDependencies: {}};

    bucket.populate([{feature}], options);
    const bucketData = performSymbolLayout(bucket, stacks, glyphPositions, null, null, null, null, null, projection);
    postRasterizationSymbolLayout(bucket, bucketData, null, null, null, null, projection, null, null, {});

    const tileID = new OverscaledTileID(0, 0, 0, 0, 0);
    const placementTransform = new Transform();
    placementTransform.resize(100, 100);

    const posMatrix = getSymbolPlacementTileProjectionMatrix(tileID, projection, placementTransform, 'mercator');
    const invMatrix = projection.createInversionMatrix(placementTransform, tileID.canonical);
    const mercatorCenter: [number, number] = [0, 0];
    const textPixelRatio = 512 / EXTENT;
    const tile = {tileID, collisionBoxArray, latestFeatureIndex: null, holdingForFade: () => false};

    return {bucket, tile, posMatrix, invMatrix, mercatorCenter, placementTransform, textPixelRatio};
}

test('SymbolBucket#addToPlacement hides a symbol owned by a rendered child tile', () => {
    const {bucket, tile, posMatrix, invMatrix, mercatorCenter, placementTransform, textPixelRatio} = setUpForChildCoverageTest();
    bucket.ensurePlacementState();
    bucket.nonOwnedSymbols[0] = 1;

    const globalPlacement = new GlobalPlacement();
    const showSymbolVariantSpy = vi.spyOn(bucket, 'showSymbolVariant');

    globalPlacement.startPlacement(0, 100, 100);
    globalPlacement.startSymbolSourceProcessing(bucket);
    bucket.addToPlacement(globalPlacement, posMatrix, invMatrix, mercatorCenter, placementTransform, textPixelRatio, tile, null, new Map(), 0, null, null, INSTANT_FADE_DURATION);
    globalPlacement.finishSourceProcessing();
    globalPlacement.finishPlacementRun(INSTANT_FADE_DURATION);

    // The symbol is owned by a child tile, so no geometry was fed for it: it never gets a chance to
    // place, unlike the equivalent unshadowed run in the "places a real symbol" test above.
    expect(showSymbolVariantSpy).not.toHaveBeenCalled();
    expect(Array.from(bucket.text.fade.visible)).toEqual([0]);
});

test('SymbolBucket#addToPlacement hides the symbols of a tile held for fading', () => {
    const {bucket, tile, posMatrix, invMatrix, mercatorCenter, placementTransform, textPixelRatio} = setUpForChildCoverageTest();
    tile.holdingForFade = () => true;

    const globalPlacement = new GlobalPlacement();
    const showSymbolVariantSpy = vi.spyOn(bucket, 'showSymbolVariant');

    globalPlacement.startPlacement(0, 100, 100);
    globalPlacement.startSymbolSourceProcessing(bucket);
    bucket.addToPlacement(globalPlacement, posMatrix, invMatrix, mercatorCenter, placementTransform, textPixelRatio, tile, null, new Map(), 0, null, null, INSTANT_FADE_DURATION);
    globalPlacement.finishSourceProcessing();
    globalPlacement.finishPlacementRun(INSTANT_FADE_DURATION);

    expect(showSymbolVariantSpy).not.toHaveBeenCalled();
    expect(Array.from(bucket.text.fade.visible)).toEqual([0]);
});

test('SymbolBucket#addToPlacement still places a symbol not owned by a rendered child tile', () => {
    const {bucket, tile, posMatrix, invMatrix, mercatorCenter, placementTransform, textPixelRatio} = setUpForChildCoverageTest();
    bucket.ensurePlacementState();

    const globalPlacement = new GlobalPlacement();
    const showSymbolVariantSpy = vi.spyOn(bucket, 'showSymbolVariant');

    globalPlacement.startPlacement(0, 100, 100);
    globalPlacement.startSymbolSourceProcessing(bucket);
    bucket.addToPlacement(globalPlacement, posMatrix, invMatrix, mercatorCenter, placementTransform, textPixelRatio, tile, null, new Map(), 0, null, null, INSTANT_FADE_DURATION);
    globalPlacement.finishSourceProcessing();
    globalPlacement.finishPlacementRun(INSTANT_FADE_DURATION);

    expect(showSymbolVariantSpy).toHaveBeenCalledOnce();
    expect(Array.from(bucket.text.fade.visible)).toEqual([1]);
});

function bucketSetupWithPlacementProps(placementPriority?: number, placementGroup?: string): SymbolBucket {
    const paint: Record<string, number> = {};
    if (placementPriority !== undefined) paint['placement-priority'] = placementPriority;
    if (placementGroup !== undefined) paint['placement-group'] = placementGroup;
    const layer = new SymbolStyleLayer({
        id: 'test',
        type: 'symbol',
        layout: {'text-font': ['Test'], 'text-field': 'abcde'},
        paint,
        filter: featureFilter()
    }, 'scope');
    layer.recalculate({zoom: 0});
    const bucket = new SymbolBucket({
        overscaling: 1,
        zoom: 0,
        collisionBoxArray,
        layers: [layer],
        sourceLayerIndex: PLACE_LABEL_SOURCE_LAYER_INDEX,
        projection: {name: 'mercator'},
        globalPlacement: true
    });
    bucket.bucketInstanceId = SymbolBucket.maxBucketInstanceId++;
    return bucket;
}

function fixtureFeatureIndex(tileID: OverscaledTileID, promoteId?: string): FeatureIndex {
    const featureIndex = new FeatureIndex(tileID, promoteId);
    // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
    featureIndex.rawTileData = vectorStub;
    return featureIndex;
}

function placeAndCapturePriority(bucket: SymbolBucket, groupOrders: Map<string, number>, styleLayerOrder: number, withFeatureIndex = false, featureStates = {}, promoteId?: string) {
    const projection = getProjection({name: 'mercator'});
    const options = {iconDependencies: {}, glyphDependencies: {}};
    bucket.populate([{feature, index: PLACE_LABEL_FEATURE_INDEX, sourceLayerIndex: PLACE_LABEL_SOURCE_LAYER_INDEX}], options);
    const bucketData = performSymbolLayout(bucket, stacks, glyphPositions, null, null, null, null, null, projection);
    postRasterizationSymbolLayout(bucket, bucketData, null, null, null, null, projection, null, null, {});

    const tileID = new OverscaledTileID(0, 0, 0, 0, 0);
    const placementTransform = new Transform();
    placementTransform.resize(100, 100);
    const posMatrix = getSymbolPlacementTileProjectionMatrix(tileID, projection, placementTransform, 'mercator');
    const invMatrix = projection.createInversionMatrix(placementTransform, tileID.canonical);
    const mercatorCenter: [number, number] = [0, 0];
    const textPixelRatio = 512 / EXTENT;
    const tile = {tileID, collisionBoxArray, latestFeatureIndex: withFeatureIndex ? fixtureFeatureIndex(tileID, promoteId) : null, holdingForFade: () => false};

    const globalPlacement = new GlobalPlacement();
    const startVariantSpy = vi.spyOn(globalPlacement, 'startSymbolVariantProcessing');

    globalPlacement.startPlacement(0, 100, 100);
    globalPlacement.startSymbolSourceProcessing(bucket);
    bucket.addToPlacement(globalPlacement, posMatrix, invMatrix, mercatorCenter, placementTransform, textPixelRatio, tile, null, groupOrders, styleLayerOrder, featureStates, null, INSTANT_FADE_DURATION);
    globalPlacement.finishSourceProcessing();
    globalPlacement.finishPlacementRun(INSTANT_FADE_DURATION);

    expect(startVariantSpy).toHaveBeenCalledOnce();
    return startVariantSpy.mock.calls[0][1];
}

test('SymbolBucket#addToPlacement feeds placement-priority and a matched placement-group order', () => {
    const bucket = bucketSetupWithPlacementProps(5, 'group-a');
    const groupOrders = new Map([[makeFQID('group-a', 'scope'), 42]]);

    const priority = placeAndCapturePriority(bucket, groupOrders, 7);

    expect(priority.symbolPlacementPriority).toEqual(5);
    expect(priority.placementSubgroupOrder).toEqual(42);
    expect(priority.styleLayerOrder).toEqual(7);
});

test('SymbolBucket#addToPlacement falls back to the layer\'s implicit group when placement-group is unset', () => {
    const bucket = bucketSetupWithPlacementProps(undefined, undefined);

    const priority = placeAndCapturePriority(bucket, new Map(), 7);

    expect(priority.symbolPlacementPriority).toEqual(0);
    expect(priority.placementSubgroupOrder).toEqual(subgroupOrderForLayerPosition(7));
});

test('SymbolBucket#addToPlacement falls back to the layer\'s implicit group when placement-group matches no layer', () => {
    const bucket = bucketSetupWithPlacementProps(undefined, 'no-such-group');

    const priority = placeAndCapturePriority(bucket, new Map(), 7);

    expect(priority.symbolPlacementPriority).toEqual(0);
    expect(priority.placementSubgroupOrder).toEqual(subgroupOrderForLayerPosition(7));
});

// The fixture feature (`place_label` #10, Rochester) carries scalerank 4 and type "city".
test('SymbolBucket#addToPlacement evaluates a data-driven placement-priority per feature', () => {
    const bucket = bucketSetupWithPlacementProps(['get', 'scalerank'], undefined);

    const priority = placeAndCapturePriority(bucket, new Map(), 7, true);

    expect(priority.symbolPlacementPriority).toEqual(4);
});

test('SymbolBucket#addToPlacement resolves a data-driven placement-group per feature', () => {
    const bucket = bucketSetupWithPlacementProps(undefined, ['get', 'type']);
    const groupOrders = new Map([[makeFQID('city', 'scope'), 42]]);

    const priority = placeAndCapturePriority(bucket, groupOrders, 7, true);

    expect(priority.placementSubgroupOrder).toEqual(42);
});

test('SymbolBucket#addToPlacement falls back to the implicit group when a data-driven placement-group matches no layer', () => {
    const bucket = bucketSetupWithPlacementProps(undefined, ['get', 'type']);

    const priority = placeAndCapturePriority(bucket, new Map(), 7, true);

    expect(priority.placementSubgroupOrder).toEqual(subgroupOrderForLayerPosition(7));
});

test('SymbolBucket#addToPlacement resolves a feature-state-driven placement-group per feature', () => {
    const bucket = bucketSetupWithPlacementProps(undefined, ['feature-state', 'grp']);
    const groupOrders = new Map([[makeFQID('stateful-group', 'scope'), 42]]);
    const featureStates = {[String(feature.id)]: {grp: 'stateful-group'}};

    const priority = placeAndCapturePriority(bucket, groupOrders, 7, true, featureStates);

    expect(priority.placementSubgroupOrder).toEqual(42);
});

test('SymbolBucket#addToPlacement evaluates a feature-state-driven placement-priority per feature', () => {
    const bucket = bucketSetupWithPlacementProps(['feature-state', 'prio'], undefined);
    const featureStates = {[String(feature.id)]: {prio: 9}};

    const priority = placeAndCapturePriority(bucket, new Map(), 7, true, featureStates);

    expect(priority.symbolPlacementPriority).toEqual(9);
});

test('SymbolBucket#addToPlacement resolves feature state by the promoted id when promoteId is configured', () => {
    const bucket = bucketSetupWithPlacementProps(['feature-state', 'prio'], undefined);
    // `osm_id` on the fixture feature (-1517267225) differs from its raw vector-tile `feature.id`
    // (18446744072192285000); feature state must be looked up under the promoted value.
    const featureStates = {[String(feature.properties.osm_id)]: {prio: 9}};

    const priority = placeAndCapturePriority(bucket, new Map(), 7, true, featureStates, 'osm_id');

    expect(priority.symbolPlacementPriority).toEqual(9);
});

test('SymbolBucket#addToPlacement ignores feature state keyed by the raw vector-tile id when promoteId is configured', () => {
    const bucket = bucketSetupWithPlacementProps(['feature-state', 'prio'], undefined);
    // Keyed by the raw `feature.id` rather than the promoted `osm_id` -- must not match, proving
    // the lookup uses the promoted id (via FeatureIndex#getId) and not `feature.id` directly.
    const featureStates = {[String(feature.id)]: {prio: 9}};

    const priority = placeAndCapturePriority(bucket, new Map(), 7, true, featureStates, 'osm_id');

    expect(priority.symbolPlacementPriority).toEqual(0);
});

test('SymbolBucket#addToPlacement falls back to the implicit group when no feature state is set for the feature', () => {
    const bucket = bucketSetupWithPlacementProps(undefined, ['coalesce', ['feature-state', 'grp'], 'group-a']);
    const groupOrders = new Map([[makeFQID('group-a', 'scope'), 11], [makeFQID('stateful-group', 'scope'), 42]]);

    const priority = placeAndCapturePriority(bucket, groupOrders, 7, true, {});

    expect(priority.placementSubgroupOrder).toEqual(11);
});

test('SymbolBucket#addToPlacement falls back to the implicit group when a data-driven placement-group has no feature', () => {
    const bucket = bucketSetupWithPlacementProps(undefined, ['get', 'type']);
    const groupOrders = new Map([[makeFQID('city', 'scope'), 42]]);

    const priority = placeAndCapturePriority(bucket, groupOrders, 7, false);

    expect(priority.placementSubgroupOrder).toEqual(subgroupOrderForLayerPosition(7));
});

test('SymbolBucket#resetPlacementVisibility is a no-op before the bucket has ever been fed to new placement', () => {
    const bucket = bucketSetup();
    const options = {iconDependencies: {}, glyphDependencies: {}};
    const projection = getProjection({name: 'mercator'});

    bucket.populate([{feature}], options);
    const bucketData = performSymbolLayout(bucket, stacks, glyphPositions, null, null, null, null, null, projection);
    postRasterizationSymbolLayout(bucket, bucketData, null, null, null, null, projection, null, null, {});

    expect(() => bucket.resetPlacementVisibility()).not.toThrow();
    expect(bucket.text.opacityVertexArray.length).toEqual(0);
});

function laidOutBucket(layout = {}, globalPlacement = true): SymbolBucket {
    const bucket = bucketSetup('abcde', layout, globalPlacement);
    const projection = getProjection({name: 'mercator'});
    bucket.populate([{feature}], {iconDependencies: {}, glyphDependencies: {}});
    const bucketData = performSymbolLayout(bucket, stacks, glyphPositions, null, null, null, null, null, projection);
    postRasterizationSymbolLayout(bucket, bucketData, null, null, null, null, projection, null, null, {});
    return bucket;
}

test('SymbolBucket keys a symbol variant by its text anchor', () => {
    expect(laidOutBucket().symbolVariantKeys[0]).toEqual(symbolVariantKey('center', SymbolVariantOrientation.HORIZONTAL));
    expect(laidOutBucket({'text-anchor': 'top'}).symbolVariantKeys[0]).toEqual(symbolVariantKey('top', SymbolVariantOrientation.HORIZONTAL));
});

test('SymbolBucket lays out no symbol variants for legacy placement', () => {
    expect(laidOutBucket({'text-variable-anchor': ['left', 'right']}, false).symbolVariantKeys).toBe(null);
});

test('SymbolBucket lays out a single symbol variant without text-variable-anchor', () => {
    const bucket = laidOutBucket();

    expect(bucket.symbolVariantKeys.length).toEqual(1);
    expect(Array.from(bucket.symbolVariantStart)).toEqual([0, 1]);
});

test('SymbolBucket lays out the vertices of text parts by absolute index across segments', () => {
    const originalMax = SegmentVector.MAX_VERTEX_ARRAY_LENGTH;
    // One symbol of 5 glyphs (20 vertices) per segment
    SegmentVector.MAX_VERTEX_ARRAY_LENGTH = 20;
    try {
        const bucket = bucketSetup();
        const projection = getProjection({name: 'mercator'});
        bucket.populate([{feature}, {feature}, {feature}], {iconDependencies: {}, glyphDependencies: {}});
        const bucketData = performSymbolLayout(bucket, stacks, glyphPositions, null, null, null, null, null, projection);
        postRasterizationSymbolLayout(bucket, bucketData, null, null, null, null, projection, null, null, {});

        expect(bucket.text.segments.get().map(s => s.vertexOffset)).toEqual([0, 20, 40]);
        expect(Array.from(bucket.text.partVertexStart)).toEqual([0, 20, 40]);
    } finally {
        SegmentVector.MAX_VERTEX_ARRAY_LENGTH = originalMax;
    }
});

test('SymbolBucket lays out a single symbol variant without text for text-variable-anchor', () => {
    const bucket = laidOutBucket({'text-variable-anchor': ['left', 'right']});

    expect(bucket.symbolVariantKeys.length).toEqual(1);
    expect(bucket.text.variantPartIndex[0]).toEqual(-1);
});

test('SymbolBucket#takePlacementStateFrom continues the source symbol\'s fade', () => {
    const FADE_ANIMATING_VISIBLE = 1;
    const source = laidOutBucket();
    source.ensurePlacementState();
    source.showSymbolVariant({symbolId: generatedSymbolId(source.bucketInstanceId, 0), variantIdx: 0}, 42, INSTANT_FADE_DURATION);

    const target = laidOutBucket();
    expect(target.takePlacementStateFrom(source, 0, 0)).toBe(true);

    expect(Array.from(target.text.fade.visible)).toEqual([1]);
    expect(target.text.fade.refTime[0]).toEqual(42);
    expect(target.hasActiveFade()).toBe(true);
    expect(target.text.fadeVertexArray.length).toEqual(target.text.layoutVertexArray.length);
    for (let i = 0; i < target.text.fadeVertexArray.length; i++) {
        expect(target.text.fadeVertexArray.int32[i * 2]).toEqual(42);
        expect(target.text.fadeVertexArray.int32[i * 2 + 1]).toEqual(FADE_ANIMATING_VISIBLE);
    }
});

test('SymbolBucket#takePlacementStateFrom hides the source copy at once', () => {
    const source = laidOutBucket();
    source.ensurePlacementState();
    source.showSymbolVariant({symbolId: generatedSymbolId(source.bucketInstanceId, 0), variantIdx: 0}, 42, INSTANT_FADE_DURATION);

    laidOutBucket().takePlacementStateFrom(source, 0, 0);

    expect(Array.from(source.text.fade.visible)).toEqual([0]);
    expect(source.hasActiveFade()).toBe(false);
});

test('SymbolBucket#takePlacementStateFrom of a hidden, settled source leaves the target as is', () => {
    const source = laidOutBucket();
    source.ensurePlacementState();

    const target = laidOutBucket();
    target.ensurePlacementState();
    target.showSymbolVariant({symbolId: generatedSymbolId(target.bucketInstanceId, 0), variantIdx: 0}, 7, INSTANT_FADE_DURATION);
    expect(target.takePlacementStateFrom(source, 0, 0)).toBe(false);

    expect(Array.from(target.text.fade.visible)).toEqual([1]);
    expect(target.text.fade.refTime[0]).toEqual(7);
});

test('SymbolBucket#takePlacementStateFrom moves only the symbol visibility when no variant key matches', () => {
    const source = laidOutBucket();
    source.ensurePlacementState();
    source.showSymbolVariant({symbolId: generatedSymbolId(source.bucketInstanceId, 0), variantIdx: 0}, 42, INSTANT_FADE_DURATION);

    // The target's only variant has another anchor, so another key, than the source's
    const target = laidOutBucket({'text-anchor': 'top'});
    expect(target.takePlacementStateFrom(source, 0, 0)).toBe(true);

    expect([target.symbolVisible[0], target.variantVisible[0], target.text.fade.visible[0]]).toEqual([1, 0, 0]);
    expect([source.symbolVisible[0], source.variantVisible[0], source.text.fade.visible[0]]).toEqual([0, 0, 0]);
});

test('SymbolBucket#takePlacementStateFrom of a hidden source with no variant key matching leaves both symbols as is', () => {
    const source = laidOutBucket();
    source.ensurePlacementState();
    const symbolId = generatedSymbolId(source.bucketInstanceId, 0);
    source.showSymbolVariant({symbolId, variantIdx: 0}, 42, INSTANT_FADE_DURATION);
    source.hideSymbolVariant({symbolId, variantIdx: 0}, 1000, 300);

    const target = laidOutBucket({'text-anchor': 'top'});
    expect(target.takePlacementStateFrom(source, 0, 0)).toBe(false);

    // The target got no placement state, the source keeps fading out
    expect(Array.from(target.variantVisible)).toEqual([]);
    expect([source.text.fade.visible[0], source.text.fade.refTime[0], source.text.fade.running[0]]).toEqual([0, 1000, 1]);
});

// Replaces the variants of a laid out single-symbol bucket with one variant per given text part,
// of the given increasing keys (0, 1, ... by default). Each placed text of the bucket becomes the
// text part of the same index. The text and icon parts of a variant share the same fade logic, so
// icon parts, if given, have no vertices.
function withTextVariants(bucket: SymbolBucket, textParts: Array<number>, keys: Array<number> = textParts.map((_, i) => i), iconParts: Array<number> = textParts.map(() => -1)): SymbolBucket {
    const placedTexts = bucket.text.placedSymbolArray;
    bucket.symbolVariantKeys = new Uint8Array(keys);
    bucket.text.variantPartIndex = new Int32Array(textParts);
    bucket.text.partVertexStart = new Uint32Array(placedTexts.length);
    bucket.text.partVertexCount = new Uint32Array(placedTexts.length);
    for (let i = 0; i < placedTexts.length; i++) {
        bucket.text.partVertexStart[i] = placedTexts.get(i).vertexStartIndex;
        bucket.text.partVertexCount[i] = placedTexts.get(i).numGlyphs * 4;
    }
    bucket.icon.variantPartIndex = new Int32Array(iconParts);
    const iconPartCount = Math.max(-1, ...iconParts) + 1;
    bucket.icon.partVertexStart = new Uint32Array(iconPartCount);
    bucket.icon.partVertexCount = new Uint32Array(iconPartCount);
    bucket.symbolVariantStart = new Uint32Array([0, textParts.length]);
    bucket.ensurePlacementState();
    return bucket;
}

// Placement hides the visible variant of a symbol before it shows another one
function showThenSwitchVariant(bucket: SymbolBucket) {
    const symbolId = generatedSymbolId(bucket.bucketInstanceId, 0);
    bucket.showSymbolVariant({symbolId, variantIdx: 0}, 42, INSTANT_FADE_DURATION);
    bucket.hideSymbolVariant({symbolId, variantIdx: 0}, 1000, 300);
    bucket.showSymbolVariant({symbolId, variantIdx: 1}, 1000, 300);
}

test('SymbolBucket switches the visible variant', () => {
    const bucket = withTextVariants(laidOutBucket(), [0, 0]);
    showThenSwitchVariant(bucket);

    expect([bucket.variantVisible[0], bucket.variantVisible[1]]).toEqual([0, 1]);
});

test('SymbolBucket keeps a part shared by the variants placement switches between fully visible', () => {
    const bucket = withTextVariants(laidOutBucket(), [0, 0]);
    showThenSwitchVariant(bucket);

    // A fade-in referenced a full fade duration back is fully visible at once
    expect(bucket.text.fade.visible[0]).toEqual(1);
    expect(bucket.text.fade.refTime[0]).toEqual(1000 - 300);
});

test('SymbolBucket fades out the part of the old variant and in the part of the new one', () => {
    // A multi-line label is laid out once per justification
    const bucket = laidOutBucket({'text-variable-anchor': ['left', 'right'], 'text-field': 'abc\nde', 'text-justify': 'auto'});
    expect(bucket.text.placedSymbolArray.length).toBeGreaterThanOrEqual(2);
    withTextVariants(bucket, [0, 1]);
    showThenSwitchVariant(bucket);

    expect([bucket.text.fade.visible[0], bucket.text.fade.refTime[0]]).toEqual([0, 1000]);
    expect([bucket.text.fade.visible[1], bucket.text.fade.refTime[1]]).toEqual([1, 1000]);
});

test('SymbolBucket#takePlacementStateFrom moves a part shared by matched variants once', () => {
    const source = withTextVariants(laidOutBucket(), [0, 0]);
    source.showSymbolVariant({symbolId: generatedSymbolId(source.bucketInstanceId, 0), variantIdx: 0}, 42, INSTANT_FADE_DURATION);

    const target = withTextVariants(laidOutBucket(), [0, 0]);
    expect(target.takePlacementStateFrom(source, 0, 0)).toBe(true);

    expect([target.variantVisible[0], target.variantVisible[1]]).toEqual([1, 0]);
    expect([target.text.fade.visible[0], target.text.fade.refTime[0]]).toEqual([1, 42]);
    expect([source.variantVisible[0], source.text.fade.visible[0]]).toEqual([0, 0]);
    expect(source.hasActiveFade()).toBe(false);
});

test('SymbolBucket#takePlacementStateFrom matches variants by key, skipping the ones the source lacks', () => {
    const source = withTextVariants(laidOutBucket(), [0, 0], [0, 2]);
    source.showSymbolVariant({symbolId: generatedSymbolId(source.bucketInstanceId, 0), variantIdx: 1}, 42, INSTANT_FADE_DURATION);

    const target = withTextVariants(laidOutBucket(), [0, 0], [1, 2]);
    expect(target.takePlacementStateFrom(source, 0, 0)).toBe(true);

    expect([target.variantVisible[0], target.variantVisible[1]]).toEqual([0, 1]);
    expect([target.text.fade.visible[0], target.text.fade.refTime[0]]).toEqual([1, 42]);
});

// A bucket of a single symbol with two placed texts, as a multi-line label is laid out once per justification
function twoTextBucket(): SymbolBucket {
    const bucket = laidOutBucket({'text-variable-anchor': ['left', 'right'], 'text-field': 'abc\nde', 'text-justify': 'auto'});
    expect(bucket.text.placedSymbolArray.length).toBeGreaterThanOrEqual(2);
    return bucket;
}

test('SymbolBucket#takePlacementStateFrom moves the fade-out of a shared part to the variant that showed it last', () => {
    const source = withTextVariants(twoTextBucket(), [0, 0]);
    showThenSwitchVariant(source);
    source.hideSymbolVariant({symbolId: generatedSymbolId(source.bucketInstanceId, 0), variantIdx: 1}, 1100, 300);

    const target = withTextVariants(twoTextBucket(), [0, 1]);
    expect(target.takePlacementStateFrom(source, 0, 0)).toBe(true);

    expect([target.text.fade.visible[0], target.text.fade.running[0]]).toEqual([0, 0]);
    expect([target.text.fade.visible[1], target.text.fade.refTime[1], target.text.fade.running[1]]).toEqual([0, 1100, 1]);
});

test('SymbolBucket#takePlacementStateFrom moves a shared visible part to the visible variant only', () => {
    const source = withTextVariants(twoTextBucket(), [0, 0]);
    source.showSymbolVariant({symbolId: generatedSymbolId(source.bucketInstanceId, 0), variantIdx: 1}, 42, INSTANT_FADE_DURATION);

    const target = withTextVariants(twoTextBucket(), [0, 1]);
    expect(target.takePlacementStateFrom(source, 0, 0)).toBe(true);

    expect([target.variantVisible[0], target.variantVisible[1]]).toEqual([0, 1]);
    expect([target.text.fade.visible[0], target.text.fade.running[0]]).toEqual([0, 0]);
    expect([target.text.fade.visible[1], target.text.fade.refTime[1]]).toEqual([1, 42]);
});

test('SymbolBucket#takePlacementStateFrom gives a part shared in the target the state of the visible variant', () => {
    const source = withTextVariants(twoTextBucket(), [0, 1]);
    showThenSwitchVariant(source);

    const target = withTextVariants(twoTextBucket(), [0, 0]);
    expect(target.takePlacementStateFrom(source, 0, 0)).toBe(true);

    expect([target.variantVisible[0], target.variantVisible[1]]).toEqual([0, 1]);
    expect(target.text.fade.visible[0]).toEqual(1);
    expect(target.text.fade.runningCount).toEqual(1);
    expect(source.hasActiveFade()).toBe(false);
});

test('SymbolBucket#takePlacementStateFrom fades in a part of the visible variant the source copy lacks', () => {
    const source = withTextVariants(laidOutBucket(), [-1]);
    source.showSymbolVariant({symbolId: generatedSymbolId(source.bucketInstanceId, 0), variantIdx: 0}, 42, INSTANT_FADE_DURATION);

    const target = withTextVariants(laidOutBucket(), [0]);
    expect(target.takePlacementStateFrom(source, 0, 0)).toBe(true);

    // The variant has no other part to fade in along with, so it shows at once
    expect(target.variantVisible[0]).toEqual(1);
    expect([target.text.fade.visible[0], target.text.fade.refTime[0], target.text.fade.running[0]]).toEqual([1, 0, 1]);
    expect(target.text.fade.runningCount).toEqual(1);
});

test('SymbolBucket#takePlacementStateFrom fades in a part the source copy lacks along with the variant\'s other part', () => {
    const source = withTextVariants(laidOutBucket(), [-1], [0], [0]);
    source.showSymbolVariant({symbolId: generatedSymbolId(source.bucketInstanceId, 0), variantIdx: 0}, 42, 300);

    const target = withTextVariants(laidOutBucket(), [0], [0], [0]);
    expect(target.takePlacementStateFrom(source, 0, 0)).toBe(true);

    expect([target.icon.fade.visible[0], target.icon.fade.refTime[0]]).toEqual([1, 42]);
    expect([target.text.fade.visible[0], target.text.fade.refTime[0]]).toEqual([1, 42]);
});

test('SymbolBucket#takePlacementStateFrom fades in the only part of the visible variant along with the source copy\'s other part', () => {
    const source = withTextVariants(laidOutBucket(), [0]);
    source.showSymbolVariant({symbolId: generatedSymbolId(source.bucketInstanceId, 0), variantIdx: 0}, 42, 300);

    const target = withTextVariants(laidOutBucket(), [-1], [0], [0]);
    expect(target.takePlacementStateFrom(source, 0, 0)).toBe(true);

    expect([target.icon.fade.visible[0], target.icon.fade.refTime[0], target.icon.fade.running[0]]).toEqual([1, 42, 1]);
});

test('SymbolBucket#takePlacementStateFrom moves the fade-out of a shared part to the variant that showed it last at the same time', () => {
    // Variants shown in the same placement run, as with a mocked clock
    const source = withTextVariants(twoTextBucket(), [0, 0]);
    const symbolId = generatedSymbolId(source.bucketInstanceId, 0);
    source.showSymbolVariant({symbolId, variantIdx: 0}, 1000, 300);
    source.hideSymbolVariant({symbolId, variantIdx: 0}, 1000, 300);
    source.showSymbolVariant({symbolId, variantIdx: 1}, 1000, 300);
    source.hideSymbolVariant({symbolId, variantIdx: 1}, 1000, 300);

    const target = withTextVariants(twoTextBucket(), [0, 1]);
    expect(target.takePlacementStateFrom(source, 0, 0)).toBe(true);

    // Variant 1 showed the part last, and its part here is 1
    expect([target.text.fade.visible[0], target.text.fade.running[0]]).toEqual([0, 0]);
    expect([target.text.fade.visible[1], target.text.fade.running[1]]).toEqual([0, 1]);
});

test('SymbolBucket keeps the symbol visible while one of its variants is', () => {
    const bucket = withTextVariants(laidOutBucket(), [0, 0]);
    showThenSwitchVariant(bucket);
    expect(bucket.symbolVisible[0]).toEqual(1);

    bucket.hideSymbolVariant({symbolId: generatedSymbolId(bucket.bucketInstanceId, 0), variantIdx: 1}, 1100, 300);
    expect(bucket.symbolVisible[0]).toEqual(0);
});

test('SymbolBucket#takePlacementStateFrom moves the fade of an icon shared by all variants when no variant key matches', () => {
    const source = withTextVariants(laidOutBucket(), [0], [0], [0]);
    source.showSymbolVariant({symbolId: generatedSymbolId(source.bucketInstanceId, 0), variantIdx: 0}, 42, INSTANT_FADE_DURATION);

    const target = withTextVariants(laidOutBucket(), [0], [1], [0]);
    expect(target.takePlacementStateFrom(source, 0, 0)).toBe(true);

    expect([target.icon.fade.visible[0], target.icon.fade.refTime[0]]).toEqual([1, 42]);
    expect([target.symbolVisible[0], target.variantVisible[0], target.text.fade.visible[0]]).toEqual([1, 0, 0]);
    expect([source.symbolVisible[0], source.icon.fade.visible[0]]).toEqual([0, 0]);
});

test('SymbolBucket#takePlacementStateFrom moves the fade of a shared icon when the visible variant has no match', () => {
    // Variant 1 is visible, variant 0 fades out its text
    const source = withTextVariants(twoTextBucket(), [0, 1], [0, 1], [0, 0]);
    showThenSwitchVariant(source);

    const target = withTextVariants(twoTextBucket(), [0, 1], [0, 2], [0, 0]);
    expect(target.takePlacementStateFrom(source, 0, 0)).toBe(true);

    expect([target.variantVisible[0], target.variantVisible[1]]).toEqual([0, 0]);
    expect([target.text.fade.visible[0], target.text.fade.refTime[0]]).toEqual([0, 1000]);
    expect([target.icon.fade.visible[0], target.icon.fade.refTime[0]]).toEqual([1, 1000 - 300]);
    expect(target.symbolVisible[0]).toEqual(1);
});

test('SymbolBucket#takePlacementStateFrom leaves both symbols as is when no variant key matches and the icon depends on the variant', () => {
    // Variant 0 fades out its text and icon
    const source = withTextVariants(twoTextBucket(), [0, 1], [0, 1], [0, 1]);
    const symbolId = generatedSymbolId(source.bucketInstanceId, 0);
    source.showSymbolVariant({symbolId, variantIdx: 0}, 42, INSTANT_FADE_DURATION);
    source.hideSymbolVariant({symbolId, variantIdx: 0}, 1000, 300);

    const target = withTextVariants(twoTextBucket(), [0, 1], [2, 3], [0, 1]);
    expect(target.takePlacementStateFrom(source, 0, 0)).toBe(false);

    expect([target.icon.fade.visible[0], target.icon.fade.running[0]]).toEqual([0, 0]);
    expect([source.icon.fade.visible[0], source.icon.fade.refTime[0], source.icon.fade.running[0]]).toEqual([0, 1000, 1]);
});

// Runs placement of the bucket's single symbol at `timestamp`, as a copy visible with none of its
// variants, which shows a text it took from another copy. Returns the priority it fed placement.
function placeVisibleSymbolWithoutVisibleVariant(holdingForFade: boolean) {
    const {bucket, tile, posMatrix, invMatrix, mercatorCenter, placementTransform, textPixelRatio} = setUpForChildCoverageTest();
    tile.holdingForFade = () => holdingForFade;
    bucket.ensurePlacementState();
    bucket.symbolVisible[0] = 1;
    bucket.text.fade.visible[0] = 1;

    const globalPlacement = new GlobalPlacement();
    const startVariantSpy = vi.spyOn(globalPlacement, 'startSymbolVariantProcessing');
    globalPlacement.startPlacement(1000, 100, 100);
    globalPlacement.startSymbolSourceProcessing(bucket);
    bucket.addToPlacement(globalPlacement, posMatrix, invMatrix, mercatorCenter, placementTransform, textPixelRatio, tile, null, new Map(), 0, null, null, 300);
    globalPlacement.finishSourceProcessing();
    globalPlacement.finishPlacementRun(300);

    return {bucket, priority: startVariantSpy.mock.calls[0][1]};
}

test('SymbolBucket#addToPlacement feeds a symbol visible with none of its variants as visible', () => {
    const {priority} = placeVisibleSymbolWithoutVisibleVariant(true);
    expect(priority.symbolVariantVisibility).toEqual(SymbolVariantVisibility.SYMBOL_VISIBLE_VARIANT_INVISIBLE);
});

test('SymbolBucket#addToPlacement fades out a symbol visible with none of its variants if placement shows none', () => {
    const {bucket} = placeVisibleSymbolWithoutVisibleVariant(true);
    expect(bucket.symbolVisible[0]).toEqual(0);
    expect([bucket.text.fade.visible[0], bucket.text.fade.refTime[0], bucket.text.fade.running[0]]).toEqual([0, 1000, 1]);
});

test('SymbolBucket#addToPlacement keeps a symbol visible with none of its variants fully visible if placement shows one', () => {
    const {bucket} = placeVisibleSymbolWithoutVisibleVariant(false);
    expect([bucket.symbolVisible[0], bucket.variantVisible[0]]).toEqual([1, 1]);
    // A fade-in referenced a full fade duration back is fully visible at once
    expect([bucket.text.fade.visible[0], bucket.text.fade.refTime[0]]).toEqual([1, 1000 - 300]);
});

test('SymbolBucket integer overflow', () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(SymbolBucketConstants, 'MAX_GLYPHS', 'get').mockImplementation(() => 5);

    const bucket = bucketSetup();
    const projection = getProjection({name: 'mercator'});
    const options = {iconDependencies: {}, glyphDependencies: {}};

    bucket.populate([{feature}], options);
    const fakeRect = {w: 10, h: 10};
    const bucketData = performSymbolLayout(bucket, stacks, {'Test': {97: fakeRect, 98: fakeRect, 99: fakeRect, 100: fakeRect, 101: fakeRect, 102: fakeRect}}, null, null, null, null, null, null, projection);
    postRasterizationSymbolLayout(bucket, bucketData, null, null, null, null, projection, null, null, {});

    expect(console.warn).toHaveBeenCalledTimes(1);
    expect(
        // eslint-disable-next-line @typescript-eslint/no-unsafe-member-access
        console.warn.mock.calls[0][0]
    ).toMatch(/Too many glyphs being rendered in a tile./);
});

test('SymbolBucket detects rtl text', () => {
    const rtlBucket = bucketSetup('مرحبا');
    const ltrBucket = bucketSetup('hello');
    const options = {iconDependencies: {}, glyphDependencies: {}};
    rtlBucket.populate([{feature}], options);
    ltrBucket.populate([{feature}], options);

    expect(rtlBucket.hasRTLText).toBeTruthy();
    expect(ltrBucket.hasRTLText).toBeFalsy();
});

test('SymbolBucket detects rtl text mixed with ltr text', () => {
    const mixedBucket = bucketSetup('مرحبا translates to hello');
    const options = {iconDependencies: {}, glyphDependencies: {}};
    mixedBucket.populate([{feature}], options);

    expect(mixedBucket.hasRTLText).toBeTruthy();
});

test('sortFeatures multi-segment: disables sorting when multiple segments exist', () => {
    // When a tile has enough symbols to overflow MAX_VERTEX_ARRAY_LENGTH, multiple render
    // segments are created. Viewport-y sorting across segment boundaries is unsupported
    // so sortFeatures must disable sorting by setting sortFeaturesByY to false and returning early
    const projection = getProjection({name: 'mercator'});
    const originalMax = SegmentVector.MAX_VERTEX_ARRAY_LENGTH;
    SegmentVector.MAX_VERTEX_ARRAY_LENGTH = 20;

    try {
        const layer = new SymbolStyleLayer({
            id: 'test-multi-seg',
            type: 'symbol',
            layout: {
                'text-font': ['Test'],
                'text-field': 'abcdefghij',
                'symbol-z-order': 'viewport-y',
                'text-allow-overlap': true
            },
            filter: featureFilter()
        }, '');
        layer.recalculate({zoom: 0});

        const collisionBoxArrayLocal = new CollisionBoxArray();
        const bucket = new SymbolBucket({
            overscaling: 1,
            zoom: 0,
            collisionBoxArray: collisionBoxArrayLocal,
            layers: [layer],
            projection: {name: 'mercator'}
        });

        bucket.populate([{feature}, {feature}, {feature}, {feature}, {feature}], {iconDependencies: {}, glyphDependencies: {}});

        const glyphMap = {'Test': {}};
        for (const id in glyphData.glyphs) {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access
            glyphMap['Test'][id] = glyphData.glyphs[id].rect;
        }

        const bucketData = performSymbolLayout(bucket, {'Test': glyphData}, glyphMap, null, null, null, null, null, null, projection);
        postRasterizationSymbolLayout(bucket, bucketData, null, null, null, null, projection, null, null, {});

        // Verify precondition: sortFeaturesByY must be true before calling sortFeatures.
        expect(bucket.sortFeaturesByY).toBe(true);

        bucket.sortFeatures(Math.PI / 4);

        // Multiple segments must have been created by the reduced MAX_VERTEX_ARRAY_LENGTH.
        expect(bucket.text.segments.get().length).toBeGreaterThan(1);

        // The guard must have disabled sorting to prevent cross-segment index corruption.
        expect(bucket.sortFeaturesByY).toBe(false);
    } finally {
        SegmentVector.MAX_VERTEX_ARRAY_LENGTH = originalMax;
    }
});

