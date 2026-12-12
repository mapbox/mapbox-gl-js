import StyleLayer from '../style_layer';
import ClipBucket from '../../data/bucket/clip_bucket';
import {getLayoutProperties, getPaintProperties} from './clip_style_layer_properties';
import {clone} from '../../util/util';

import type {PossiblyEvaluated, ConfigOptions} from '../properties';
import type {BucketParameters} from '../../data/bucket';
import type {LayoutProps, PaintProps} from './clip_style_layer_properties';
import type {LayerSpecification, LayoutSpecification, ClipLayerSpecification, ClipLayerTargetSpecification} from '../../style-spec/types';
import type {LUT} from "../../util/lut";
import type {RuntimeModuleType} from '../style_layer';

type ClipLayout = NonNullable<ClipLayerSpecification['layout']>;

class ClipStyleLayer extends StyleLayer {
    override type!: 'clip';

    override layout!: PossiblyEvaluated<LayoutProps>;
    override paint!: PossiblyEvaluated<PaintProps>;

    // clip-layer-layers entries can be objects, which aren't valid expressions, so they're kept outside the
    // property system. null means implicit targeting. Only replaced when set, so the style can cache its targets.
    clipLayerTargets: ReadonlyArray<ClipLayerTargetSpecification> | null;
    // clip-layer-geometry, kept here for the same reason. null when the layer uses its own source.
    clipLayerGeometry: ClipLayerTargetSpecification | null;
    // Set by the style
    needsStencilGeometry: boolean;

    constructor(layer: LayerSpecification, scope: string, lut: LUT | null, options?: ConfigOptions | null) {
        const properties = {
            layout: getLayoutProperties(),
            paint: getPaintProperties()
        };
        super(layer, properties, scope, lut, options);
        // The base constructor sets layout properties before this class's fields are initialized
        this.clipLayerTargets = null;
        this.clipLayerGeometry = null;
        this.needsStencilGeometry = false;
        const layout = (layer as ClipLayerSpecification).layout;
        if (layout) {
            this._setClipLayerTargets(layout['clip-layer-layers']);
            this._setClipLayerGeometry(layout['clip-layer-geometry']);
        }
    }

    override getLayoutProperty<T extends keyof LayoutSpecification>(name: T): LayoutSpecification[T] | undefined {
        let value: ClipLayout['clip-layer-layers'] | ClipLayout['clip-layer-geometry'];
        if (name === 'clip-layer-layers') {
            value = this.clipLayerTargets ? this.clipLayerTargets.slice() : undefined;
        } else if (name === 'clip-layer-geometry') {
            value = this.clipLayerGeometry ? clone(this.clipLayerGeometry) : undefined;
        } else {
            return super.getLayoutProperty(name);
        }
        // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-assertion -- comparing name doesn't narrow T, and without the cast the return type is too complex to represent (TS2590)
        return value as LayoutSpecification[T];
    }

    override setLayoutProperty<T extends keyof LayoutSpecification>(name: string, value: LayoutSpecification[T]): void {
        if (name === 'clip-layer-layers') {
            this._setClipLayerTargets(value as ClipLayout['clip-layer-layers']);
            return;
        }
        if (name === 'clip-layer-geometry') {
            this._setClipLayerGeometry(value as ClipLayout['clip-layer-geometry']);
            return;
        }
        super.setLayoutProperty(name, value);
    }

    _setClipLayerTargets(entries?: Array<ClipLayerTargetSpecification> | null) {
        this.clipLayerTargets = entries && entries.length > 0 ? clone(entries) : null;
    }

    _setClipLayerGeometry(geometry?: ClipLayerTargetSpecification | null) {
        this.clipLayerGeometry = geometry ? clone(geometry) : null;
    }

    override serialize(): LayerSpecification {
        const output = super.serialize() as ClipLayerSpecification;
        if (this.clipLayerTargets) {
            output.layout = {...output.layout, 'clip-layer-layers': clone(this.clipLayerTargets) as Array<ClipLayerTargetSpecification>};
        }
        if (this.clipLayerGeometry) {
            output.layout = {...output.layout, 'clip-layer-geometry': clone(this.clipLayerGeometry)};
        }
        return output;
    }

    // Defaults to show for clip layers using only the original properties, for compatibility
    getClipFallback(): 'hide' | 'show' {
        if (this.getLayoutProperty('clip-layer-fallback') !== undefined) {
            return this.layout.get('clip-layer-fallback');
        }
        const usesNewProperties = !!this.clipLayerTargets || !!this.clipLayerGeometry ||
            this.getLayoutProperty('clip-layer-mode') !== undefined || this.clipsWithStencil();
        return usesNewProperties ? 'hide' : 'show';
    }

    clipsWithStencil(): boolean {
        const types = this.layout.get('clip-layer-types');
        return types.includes('raster') || types.includes('custom');
    }

    // Stencil clipping lives in the raster-array module. The style checks layers listed in clip-layer-layers.
    override mayUse(type: RuntimeModuleType): boolean {
        return type === 'RasterArray' && !!this.layout && this.clipsWithStencil();
    }

    override createBucket(parameters: BucketParameters<this>): ClipBucket {
        return new ClipBucket(parameters);
    }

    override is3D(terrainEnabled?: boolean): boolean {
        return true;
    }
}

export default ClipStyleLayer;
