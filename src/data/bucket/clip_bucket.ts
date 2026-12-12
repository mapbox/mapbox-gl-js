import earcut from 'earcut';
import classifyRings from '../../util/classify_rings';
import assert from '../../style-spec/util/assert';
import {register} from '../../util/web_worker_transfer';
import {loadRenderGeometry} from '../load_geometry';
import toEvaluationFeature from '../evaluation_feature';
import EvaluationParameters from '../../style/evaluation_parameters';
import TriangleGridIndex from '../../util/triangle_grid_index';
import Point from "@mapbox/point-geometry";
import {FillLayoutArray} from '../array_types';
import {fillLayoutAttributes} from './fill_attributes';
import SegmentVector from '../segment';
import {TriangleIndexArray} from '../index_array_type';

import type {CanonicalTileID, UnwrappedTileID} from '../../source/tile_id';
import type {
    Bucket,
    BucketParameters,
    BucketFeature,
    IndexedFeature,
    PopulateParameters
} from '../bucket';
import type ClipStyleLayer from '../../style/style_layer/clip_style_layer';
import type Context from '../../gl/context';
import type {FeatureStates} from '../../source/source_state';
import type {TileTransform} from '../../geo/projection/tile_transform';
import type {Footprint, TileFootprint} from '../../../3d-style/util/conflation';
import type {VectorTileLayer} from '@mapbox/vector-tile';
import type {SpritePositions} from '../../util/image';
import type {TypedStyleLayer} from '../../style/style_layer/typed_style_layer';
import type {ImageId} from '../../style-spec/expression/types/image_id';
import type {GlobalProperties} from '../../style-spec/expression';
import type {ClipGeometry} from '../../render/stencil_clip';

const EARCUT_MAX_RINGS = 500;

class ClipBucket implements Bucket {
    index: number;
    zoom: number;
    layers: Array<ClipStyleLayer>;
    layerIds: Array<string>;
    stateDependentLayers!: Array<ClipStyleLayer>;
    stateDependentLayerIds: Array<string>;
    hasPattern: boolean;

    footprints: Array<Footprint>;
    // Only uploaded when the clip layer clips raster or custom layers
    clipGeometry: ClipGeometry | null;

    worldview: string | undefined;
    hasAppearances: boolean | null;

    constructor(options: BucketParameters<ClipStyleLayer>) {
        this.zoom = options.zoom;
        this.layers = options.layers;
        this.layerIds = this.layers.map(layer => layer.fqid);
        this.index = options.index;
        this.hasPattern = false;

        this.stateDependentLayerIds = this.layers.filter((l) => l.isStateDependent()).map((l) => l.id);
        this.footprints = [];
        this.clipGeometry = null;

        this.worldview = options.worldview;
        this.hasAppearances = null;
    }

    getClipFootprints(): Array<Footprint> {
        return this.footprints;
    }

    updateFootprints(id: UnwrappedTileID, footprints: Array<TileFootprint>) {
        for (const footprint of this.footprints) {
            footprints.push({
                footprint,
                id
            });
        }
    }

    updateAppearances(_canonical?: CanonicalTileID, _featureState?: FeatureStates, _availableImages?: Array<ImageId>, _globalProperties?: GlobalProperties) {
        return {
            hasLayoutChanges: false,
            hasUboChanges: false
        };
    }

    populate(features: Array<IndexedFeature>, options: PopulateParameters, canonical: CanonicalTileID, tileTransform: TileTransform) {
        const bucketFeatures: BucketFeature[] = [];

        const globalProperties = new EvaluationParameters(this.zoom, {worldview: this.worldview, activeFloors: options.activeFloors});
        for (const {feature, id, index, sourceLayerIndex} of features) {
            const needGeometry = this.layers[0]!._featureFilter.needGeometry;
            const evaluationFeature = toEvaluationFeature(feature, needGeometry);

            if (!this.layers[0]!._featureFilter.filter(globalProperties, evaluationFeature, canonical))
                continue;

            const bucketFeature: BucketFeature = {
                id,
                properties: feature.properties,
                type: feature.type,
                sourceLayerIndex,
                index,
                geometry: loadRenderGeometry(feature, evaluationFeature, needGeometry, canonical, tileTransform),
                patterns: {}
            };

            bucketFeatures.push(bucketFeature);
        }

        for (const bucketFeature of bucketFeatures) {
            const {geometry, index, sourceLayerIndex} = bucketFeature;

            this.addFeature(bucketFeature, geometry, index, canonical, {}, options.availableImages, options.brightness);
            options.featureIndex.insert(geometry, index, sourceLayerIndex, this.index);
        }
    }

    isEmpty(): boolean {
        return this.footprints.length === 0;
    }

    uploadPending(): boolean {
        return !this.clipGeometry && this.footprints.length > 0 && this.layers.some(layer => layer.needsStencilGeometry);
    }

    upload(context: Context) {
        if (!this.uploadPending()) return;

        const {layoutVertexArray, indexArray, segments} = this.createGeometryArrays();
        this.clipGeometry = {
            layoutVertexBuffer: context.createVertexBuffer(layoutVertexArray, fillLayoutAttributes.members),
            indexBuffer: context.createIndexBuffer(indexArray),
            segments
        };
    }

    update(_states: FeatureStates, _vtLayer: VectorTileLayer, _availableImages: ImageId[], _imagePositions: SpritePositions, _layers: ReadonlyArray<TypedStyleLayer>, _isBrightnessChanged: boolean, _brightness?: number | null) {
    }

    destroy() {
        if (!this.clipGeometry) return;
        this.clipGeometry.layoutVertexBuffer.destroy();
        this.clipGeometry.indexBuffer.destroy();
        this.clipGeometry.segments.destroy();
        this.clipGeometry = null;
    }

    createGeometryArrays(): {layoutVertexArray: FillLayoutArray; indexArray: TriangleIndexArray; segments: SegmentVector} {
        const layoutVertexArray = new FillLayoutArray();
        const indexArray = new TriangleIndexArray();
        const segments = new SegmentVector();

        for (const {vertices, indices} of this.footprints) {
            const numVertices = vertices.length / 2;
            const segment = segments.prepareSegment(numVertices, layoutVertexArray, indexArray);
            const firstVertex = segment.vertexLength;

            for (let i = 0; i < vertices.length; i += 2) {
                layoutVertexArray.emplaceBack(vertices[i]!, vertices[i + 1]!);
            }
            for (let i = 0; i < indices.length; i += 3) {
                indexArray.emplaceBack(firstVertex + indices[i]!, firstVertex + indices[i + 1]!, firstVertex + indices[i + 2]!);
            }

            segment.vertexLength += numVertices;
            segment.primitiveLength += indices.length / 3;
        }

        return {layoutVertexArray, indexArray, segments};
    }

    addFeature(feature: BucketFeature, geometry: Array<Array<Point>>, index: number, canonical: CanonicalTileID, imagePositions: SpritePositions, _availableImages: ImageId[] = [], _brightness?: number | null) {
        for (const polygon of classifyRings(geometry, EARCUT_MAX_RINGS)) {
            const points: Array<Point> = [];
            const flattened = [];
            const holeIndices = [];

            const min = new Point(Infinity, Infinity);
            const max = new Point(-Infinity, -Infinity);

            for (const ring of polygon) {
                if (ring.length === 0) {
                    continue;
                }

                if (ring !== polygon[0]) {
                    holeIndices.push(flattened.length / 2);
                }

                for (let i = 0; i < ring.length; i++) {
                    flattened.push(ring[i]!.x);
                    flattened.push(ring[i]!.y);
                    points.push(ring[i]!);

                    min.x = Math.min(min.x, ring[i]!.x);
                    min.y = Math.min(min.y, ring[i]!.y);
                    max.x = Math.max(max.x, ring[i]!.x);
                    max.y = Math.max(max.y, ring[i]!.y);
                }
            }

            const indices = new Uint32Array(earcut(flattened, holeIndices));
            assert(indices.length % 3 === 0);

            const grid = new TriangleGridIndex(points, indices, 8, 256);
            this.footprints.push({
                vertices: new Float64Array(flattened),
                indices,
                grid,
                min,
                max,
            });
        }
    }
}

register(ClipBucket, 'ClipBucket', {omit: ['layers', 'clipGeometry']});

export default ClipBucket;
