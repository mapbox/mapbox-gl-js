import {HEADER_DATA_DRIVEN_MASK, HEADER_BLOCK_SIZE_VEC4, packColorBits} from './paint_property_ubo';
import Color from '../../style-spec/util/color';
import EvaluationParameters from '../../style/evaluation_parameters';
import {PossiblyEvaluatedPropertyValue, LIGHT_DEPENDENCY, type PossiblyEvaluatedValue} from '../../style/properties';

import type {PaintPropertiesUBO} from './paint_property_ubo';
import type StyleLayer from '../../style/style_layer';
import type {LUT} from '../../util/lut';
import type {Feature, FeatureState, CameraExpression, CompositeExpression, StylePropertyExpression, GlobalProperties} from '../../style-spec/expression';
import type {CanonicalTileID} from '../../source/tile_id';
import type {ImageId} from '../../style-spec/expression/types/image_id';
import type Context from '../../gl/context';
import type {VectorTileLayer} from '@mapbox/vector-tile';
import type {FormattedSection} from '../../style-spec/expression/types/formatted';
import type SymbolAppearance from '../../style/appearance';

// Previous contents of the feature block being rewritten by _writeFeatureBlock; grown on demand.
let blockScratch = new Uint32Array(64);

/**
 * True if `prop` is a data-driven paint property whose expression reads feature-state.
 * Constants and camera-only expressions return false.
 */
export function isPaintStateDependent(prop: unknown): boolean {
    if (!(prop instanceof PossiblyEvaluatedPropertyValue)) return false;
    const inner = prop.value;
    return (inner.kind === 'source' || inner.kind === 'composite') && inner.isStateDependent;
}

/**
 * Determines if LUT should be ignored based on use-theme property.
 */
export function shouldIgnoreLut(
    lutExpression: PossiblyEvaluatedValue<string> | undefined,
    feature: Feature,
    featureState: FeatureState,
    availableImages: ImageId[],
    canonical?: CanonicalTileID,
    brightness?: number | null,
    formattedSection?: FormattedSection,
    worldview?: string
): boolean {
    if (!lutExpression) return false;

    if (lutExpression.kind === 'constant') {
        return lutExpression.value === 'none';
    }

    // Data-driven (source/composite) use-theme: evaluate against the feature.
    const value = lutExpression.evaluate(
        {zoom: 0, brightness, worldview} as GlobalProperties,
        feature,
        featureState,
        canonical,
        availableImages,
        formattedSection
    );
    return value === 'none';
}

/**
 * Shared context for property evaluation. `formattedSection`/`activeAppearance` are meaningful
 * only for symbol (per-section color overrides, active appearance overrides); line always leaves
 * them undefined.
 */
export type EvaluationContext = {
    feature: Feature;
    featureState: FeatureState;
    canonical: CanonicalTileID;
    availableImages: ImageId[];
    params: EvaluationParameters;
    paramsNext: EvaluationParameters;
    formattedSection?: FormattedSection;
    activeAppearance?: SymbolAppearance | null;
};

export type ZoomExpression = CameraExpression | CompositeExpression;

// Keys are the live unevaluated-expression objects a camera expression was un-baked from
// (disjoint per layer, since each layer owns its own transitionable-paint / appearance objects),
// so a single cache safely serves every binder instance.
const cameraWrapCache = new WeakMap<object, object>();

// Width in zoom levels of the ramp that stands in for a step (zm == zM). A power of two, so that
// zm - ZOOM_STEP_RAMP is exact for the integer and half-integer stops zm usually takes.
const ZOOM_STEP_RAMP = 1 / 1024;

const EMPTY_FEATURE: Feature = {type: 1, id: undefined, properties: {}, geometry: []};

/**
 * Shared base for per-layer paint-property UBO binders (SymbolPropertyBinderUBO,
 * LinePropertyBinderUBO). Owns feature tracking, batching, zoom-range bookkeeping, and the
 * constant-uniform cache; layer-specific layout (property names/count, header shape, per-property
 * evaluation) is supplied through the abstract hooks below.
 *
 * `TLayer` is the concrete style layer type, `TConstantUniforms` the shape returned by
 * getConstantUniformValues(), `TUBO` the concrete PaintPropertiesUBO subclass this binder manages.
 */
export abstract class PaintPropertyBinderUBO<TLayer extends StyleLayer, TConstantUniforms, TUBO extends PaintPropertiesUBO> {
    layer: TLayer;
    zoom: number;
    lut: LUT | null;
    worldview: string;

    // Per-feature tracking, in insertion (populate) order. One entry per populateUBO call;
    // the entry's index IS the feature's global index (see _writeFeatureBlock).
    // These parallel arrays are the only feature-tracking state transferred worker→main;
    // the lookup maps below are rebuilt lazily on the main thread.
    allFeatureVtIndices: number[];                          // vector-tile feature index per entry
    allFeatureIds: Array<string | number | undefined>;      // feature id per entry (if any)
    // Formatted section per entry (for per-section color overrides). Symbol-only: line leaves
    // this undefined, and populateUBO/_reevaluateAt guard every read/write on its presence.
    allFormattedSections?: Array<FormattedSection | null>;

    // Lazily built on the main thread (omitted from serialization). Map a featureId / vtFeatureIndex
    // to the positions in allFeature* that reference it, for O(1) targeted updates.
    // featureVertexRangesFromId backs feature-state updates; featureVertexRangesFromVtIndex backs
    // symbol's appearance updates, which dispatch by vt index rather than featureId — line never
    // reads it, but _ensureRangeMaps builds both maps unconditionally, so it exists on line
    // instances too (empty, unused; omitted from serialization all the same).
    featureVertexRangesFromId: Map<string | number, number[]> | null;
    featureVertexRangesFromVtIndex: Map<number, number[]> | null;

    // UBO batches
    ubos: TUBO[];
    featureCount: number;       // Total across all batches

    // Header (built once in the constructor, describes layout of each UBO batch), shared with
    // every batch's headerData; index it with the HEADER_* constants (and any layer-specific ones).
    header!: Uint32Array;
    maxFeaturesPerBatch!: number; // computed from header

    // True when no paint property is data-driven (dataDrivenMask === 0). Such binders carry no
    // per-feature block — constants go through uniforms — so every feature shares entry 0.
    isAllConstant!: boolean;

    // Cached result of getConstantUniformValues (main-thread only, excluded from serialization).
    // Invalidated when the layer paint or brightness changes.
    cachedConstantUniforms: TConstantUniforms | null;
    cachedConstantBrightness: number | null | undefined;
    // Identity of the layer.paint object the cache was computed from. layer.recalculate() produces a
    // fresh paint object on every Style.update() a paint/config change triggers, so an identity change
    // means constant paint values may have changed. Guards against a stale cached color when a paint
    // update does not come with a live transition (e.g. root transition {duration: 0}); see #13702.
    cachedConstantPaint: object | null;

    // Tracks current active appearance per vtFeatureIndex (main-thread only, excluded from
    // serialization). Symbol-only: set up lazily by updateFeaturePaintForAppearance; line never
    // touches it, so _reevaluateAt's read is guarded on its presence.
    activeAppearanceByVtIndex?: Map<number, SymbolAppearance | null> | null;

    uboSizeDwords: number;

    // True when a property whose layer value isn't data-driven is still stored in per-feature blocks (e.g. forced
    // there by a data-driven companion property), so a change of that value has to rewrite every feature.
    hasConstantsInBlocks!: boolean;

    // The layer's paintVersion that this binder last caught up with (main-thread only, see updatePaint).
    paintVersion: number | undefined;

    // Per-property zoom classification, one byte per property, computed in updateHeader (subclass:
    // symbol's 3-way ZOOM_* enum, line's plain 0/1 boolean). CPU-side bookkeeping that decides what
    // evaluateAllProperties computes; the shader only gets the DZR bit through the header.
    // Serialized (see register() calls in the subclasses) so the main-thread instance can read it
    // after worker transfer, since `layer` is omitted there.
    zoomDependency!: Uint8Array;

    // [zm, zM] pairs per zoom-dependent property, computed in updateHeader. evaluateAllProperties
    // copies the shared pair into every feature's zoom-ready block slot; symbol's
    // appearance-zoom-stops properties compute their [zm, zM] per feature instead.
    sharedZoomRanges!: Float32Array;
    _floorZoom!: number;

    protected abstract _propNames(): readonly string[];
    protected abstract _headerDwords(): number;
    protected abstract _createUBO(batchIndex: number): TUBO;
    protected abstract _flatScratch(): Float32Array;
    // Uint32Array view of the same buffer as _flatScratch(), for color slots (see packColorBits).
    protected abstract _flatScratchBits(): Uint32Array;
    protected abstract updateHeader(): void;
    protected abstract _recomputeSharedRanges(): void;
    protected abstract _evaluatePropertyAt(i: number, ctx: EvaluationContext): void;
    protected abstract _buildConstantUniforms(brightness: number | null | undefined): TConstantUniforms;

    /**
     * Bitmask of properties that must not be rewritten by the update path (feature-state /
     * dynamic-expression changes), because they aren't populated from an expression at all and
     * `evaluateAllProperties` has nothing meaningful to re-evaluate for them — e.g. line's
     * `line-dasharray`, populated once from the tile's line atlas at bucket-population time (see
     * LinePropertyBinderUBO). Default: no such properties.
     */
    protected _immutableAfterPopulateMask(): number {
        return 0;
    }

    constructor(layer: TLayer, zoom: number, lut: LUT | null, worldview: string = '', uboSizeDwords?: number | null) {
        this.layer = layer;
        this.zoom = zoom;
        this.lut = lut;
        this.worldview = worldview;
        this.uboSizeDwords = uboSizeDwords || 4096;

        this.allFeatureVtIndices = [];
        this.allFeatureIds = [];
        this.featureVertexRangesFromId = null;
        this.featureVertexRangesFromVtIndex = null;
        this.ubos = [];
        this.featureCount = 0;

        this.cachedConstantUniforms = null;
        this.cachedConstantBrightness = undefined;
        this.cachedConstantPaint = null;
    }

    /**
     * Completes construction once the subclass has set its own fields (e.g. symbol's `isText`),
     * which `updateHeader()` (called here, polymorphically) may depend on. Must be the last call
     * in every subclass constructor.
     */
    protected _finishInitialization(): void {
        // header, sharedZoomRanges and zoomDependency share one buffer so they transfer as one
        const propCount = this._propNames().length;
        const headerDwords = this._headerDwords();
        const headerBytes = headerDwords * 4;
        const buffer = new ArrayBuffer(headerBytes + propCount * 9);
        this.header = new Uint32Array(buffer, 0, headerDwords);
        this.sharedZoomRanges = new Float32Array(buffer, headerBytes, propCount * 2);
        this.zoomDependency = new Uint8Array(buffer, headerBytes + propCount * 8, propCount);
        this._floorZoom = Math.floor(this.zoom);
        this.updateHeader();
        this.isAllConstant = this.header[HEADER_DATA_DRIVEN_MASK] === 0;

        // Max features per UBO batch = how many data-driven blocks fit in one buffer.
        // All-constant layers have no per-feature block, so a single batch holds every feature.
        const blockDwords = this.header[HEADER_BLOCK_SIZE_VEC4]! * 4;
        this.maxFeaturesPerBatch = blockDwords === 0 ? Number.MAX_SAFE_INTEGER : Math.floor(this.uboSizeDwords / blockDwords);
    }

    /**
     * Compute the zoom-interpolation range [zm, zM] that contains floorZoom and write it into
     * `out[outOffset..outOffset+1]` as [start, scale], the form the shader's zoomFactor reads:
     * clamp((zoomFraction - start) * scale, 0, 1). Must match GL Native's encodeZoomRange.
     *
     * The shader (and getConstantUniformValues) mixes LINEARLY between the min/max sampled at the
     * surrounding integer zooms, so the interpolation curve shape (exponential base, cubic-bezier) is
     * approximated as linear within each integer zoom step
     *
     * For step expressions (interpolationType == null):
     *   If a boundary falls in (floorZoom, floorZoom+1], zm = zM = t where t = boundary - floorZoom.
     *   If no boundary in range, zm = zM = 1.0 (stays at floorZoom's value throughout).
     *   A step is stored as a ramp of ZOOM_STEP_RAMP zoom levels ending at t.
     *
     * For interpolate expressions (interpolationType != null):
     *   If a stop falls in (floorZoom, floorZoom+1), use zm = stop - floorZoom to delay the
     *   transition start.
     *   zM is always 1.0 (transition ends at the next integer zoom).
     *
     * `expr` is a live composite/camera expression (or anything else, which yields the
     * default [0, 1]).
     */
    protected _computeZoomRange(expr: unknown, floorZoom: number, out: Float32Array, outOffset: number): void {
        // Default mix range: interpolate across the whole integer zoom step.
        let zm = 0.0;
        let zM = 1.0;

        const e = expr as ZoomExpression | undefined;
        const stops = e && (e.kind === 'composite' || e.kind === 'camera') ? e.zoomStops : null;

        // zoomStops are validated to be in strictly ascending order, so stops[0] is the lowest.
        if (stops && stops.length > 0) {
            if (e!.interpolationType == null) {
                // Step expression: the value holds constant across the step (zm == zM == 1.0)
                // unless a boundary falls strictly inside it, where it jumps at that normalized
                // position (zm == zM == stop - floorZoom).
                zm = zM = 1.0;
                for (const stop of stops) {
                    if (stop > floorZoom && stop < floorZoom + 1) {
                        zm = zM = stop - floorZoom;
                        break;
                    }
                }
            } else if (stops[0]! > floorZoom && stops[0]! < floorZoom + 1) {
                // Interpolation whose first stop falls inside this step: the value is clamped
                // constant until that stop, so delay the transition start to its normalized
                // position — e.g. ["interpolate", ["linear"], ["zoom"], 1.5, 0, 2, 1] at
                // floorZoom=1 begins at zm=0.5. Otherwise the transition spans the whole step
                // from zm=0, matching the plain mix(min, max, u_zoom) path.
                zm = stops[0]! - floorZoom;
            }
        }

        out[outOffset] = zM > zm ? zm : zm - ZOOM_STEP_RAMP;
        out[outOffset + 1] = zM > zm ? 1 / (zM - zm) : 1 / ZOOM_STEP_RAMP;
    }

    /**
     * Resolve a paint property by name, un-baking a camera (zoom-only) expression that
     * possiblyEvaluate collapsed to a constant so it interpolates across zoom like a composite.
     * This is line's simple form (paint.get() + un-bake); symbol overrides it with its
     * appearance/formatted-section-aware version, using the same call signature so the shared
     * `_evaluateColorValue`/`_evaluateFloatValue` below can call it polymorphically.
     */
    protected _resolveProp<T>(propName: string, activeAppearance?: unknown, isUseTheme: boolean = false, formattedSection?: FormattedSection): PossiblyEvaluatedPropertyValue<T> | undefined {
        const pe = this._paintGet<T>(propName);
        if (!pe || typeof pe.isConstant !== 'function' || !pe.isConstant()) return pe;
        const source = this._layerUnevaluated(propName);
        return this._unbakeCamera(pe, source);
    }

    /**
     * If `source` is a zoom-only expression, return a PossiblyEvaluatedPropertyValue wrapping
     * the live expression so it interpolates across zoom like a composite.
     */
    protected _unbakeCamera<T>(pe: PossiblyEvaluatedPropertyValue<T>, source: unknown): PossiblyEvaluatedPropertyValue<T> {
        const expr = source && (source as {expression?: {kind?: string}}).expression;
        if (!expr || (expr as {kind?: string}).kind !== 'camera') return pe;
        let wrapped = cameraWrapCache.get(source) as PossiblyEvaluatedPropertyValue<T> | undefined;
        if (!wrapped) {
            wrapped = new PossiblyEvaluatedPropertyValue<T>(pe.property, expr as unknown as never, pe.parameters, pe.iconImageUseTheme);
            cameraWrapCache.set(source, wrapped);
        }
        return wrapped;
    }

    protected _layerUnevaluated(propName: string): {expression?: StylePropertyExpression} | undefined {
        return this.layer.getPaintPropertyValue(propName);
    }

    /**
     * The zoom-dependent expression behind an unevaluated PropertyValue or null if it isn't zoom-dependent.
     */
    protected _zoomExprOf(source: {expression?: StylePropertyExpression} | undefined): ZoomExpression | null {
        const expr = source && source.expression;
        if (!expr) return null;
        return (expr.kind === 'composite' || expr.kind === 'camera') ? expr : null;
    }

    /** Evaluate a property at the given zoom params, with the verbose shared argument list filled in. */
    protected _evalAt<T>(prop: PossiblyEvaluatedPropertyValue<T>, params: EvaluationParameters, ctx: EvaluationContext): T {
        return prop.property.evaluate(
            prop.value, params, ctx.feature, ctx.featureState,
            ctx.canonical, ctx.availableImages, prop.iconImageUseTheme, ctx.formattedSection
        );
    }

    /**
     * Read a paint property directly off `this.layer.paint._values`, bypassing paint.get()'s
     * compile-time key restriction — this is line's original approach (needed there for the
     * synthetic `line-floorwidth` property, which has no entry in PaintProps) and is provably
     * identical to paint.get() for every real property too (see properties.ts:621's PossiblyEvaluated#get,
     * which is exactly `this._values[name]`), so it serves both layers here.
     */
    protected _paintGet<T>(propName: string): PossiblyEvaluatedPropertyValue<T> | undefined {
        const paint = this.layer.paint as unknown as {_values: Record<string, PossiblyEvaluatedPropertyValue<T> | undefined>};
        return paint._values[propName];
    }

    /**
     * Resolve the LUT to apply to a color property: `null` when the property's `-use-theme` value
     * opts out of the layer LUT, `this.lut` otherwise.
     */
    protected _effectiveLut(
        useThemeProp: PossiblyEvaluatedPropertyValue<string> | undefined,
        feature: Feature,
        featureState: FeatureState,
        availableImages: ImageId[],
        canonical?: CanonicalTileID,
        brightness?: number | null,
        formattedSection?: FormattedSection
    ): LUT | null {
        const useThemeValue = useThemeProp && typeof useThemeProp !== 'string' ? useThemeProp.value : undefined;
        return shouldIgnoreLut(
            useThemeValue, feature, featureState, availableImages,
            canonical, brightness, formattedSection, this.worldview
        ) ? null : this.lut;
    }

    /**
     * Compute the per-feature zoom range [zm, zM] for the resolved property and write it as two
     * floats into the flat buffer at zoomFlatOffset/+1. The shader derives the interpolation factor
     * from these and the current render-zoom fraction.
     */
    protected _writeZoomRange(prop: unknown, zoomFlatOffset: number): void {
        const expr = prop && (prop as {value?: unknown}).value;
        this._computeZoomRange(expr, this._floorZoom, this._flatScratch(), zoomFlatOffset);
    }

    /**
     * Write a data-driven property's [zm, zM] range into the flat buffer:
     *   appearance-zoom-stops (symbol only) → per-feature range, derived from this feature's
     *                         resolved expression.
     *   shared-stop zoom-dep  → the layer's shared range (computed once in updateHeader), so every
     *                           feature's block carries the same [zm, zM] the shader mixes against.
     *   non-zoom              → [0, 0] (irrelevant — the value slot duplicates min into max).
     */
    protected _writePropertyZoomRange(i: number, isZoomDep: boolean, hasAppearanceZoomStops: boolean, prop: unknown, zoomFlatOffset: number): void {
        const flat = this._flatScratch();
        if (hasAppearanceZoomStops) {
            this._writeZoomRange(prop, zoomFlatOffset);
        } else if (isZoomDep) {
            flat[zoomFlatOffset] = this.sharedZoomRanges[i * 2]!;
            flat[zoomFlatOffset + 1] = this.sharedZoomRanges[i * 2 + 1]!;
        } else {
            flat[zoomFlatOffset] = 0;
            flat[zoomFlatOffset + 1] = 0;
        }
    }

    /**
     * Evaluate a color property and write it into the flat buffer in UBO-ready, zoom-ready format
     * (non-premultiplied RGBA8 bits): flat[offset..offset+3] = [minRGBA8, maxRGBA8, 0, 0].
     * Non-zoom properties duplicate min into max so the shader's branchless mix degenerates to it.
     *
     * `zoomFlatOffset` doubles as a "does this property's block have a per-feature zoom slot?"
     * flag: symbol passes the real flat offset (colors get one for DifferentZoomRanges), line
     * always passes -1 (its color block has no zoom slot — the range lives only in the header).
     */
    protected _evaluateColorValue(
        propName: string,
        i: number,
        isZoomDep: boolean,
        hasAppearanceZoomStops: boolean,
        zoomFlatOffset: number,
        ctx: EvaluationContext,
        flatOffset: number
    ): void {
        const prop = this._resolveProp<Color>(propName, ctx.activeAppearance, false, ctx.formattedSection);
        const flatBits = this._flatScratchBits();

        if (zoomFlatOffset >= 0) {
            this._writePropertyZoomRange(i, isZoomDep, hasAppearanceZoomStops, prop, zoomFlatOffset);
        }

        flatBits[flatOffset + 2] = 0;
        flatBits[flatOffset + 3] = 0;

        if (!prop) {
            flatBits[flatOffset] = 0;
            flatBits[flatOffset + 1] = 0;
            return;
        }

        // Use-theme: prefer appearance's value when it defines the color, fall back to layer's.
        const useThemeProp = this._resolveProp<string>(`${propName}-use-theme`, ctx.activeAppearance, true);
        const effectiveLut = this._effectiveLut(
            useThemeProp,
            ctx.feature, ctx.featureState, ctx.availableImages,
            ctx.canonical, ctx.params.brightness, ctx.formattedSection
        );

        const colorMin = prop.isConstant() ? prop.constantOr(Color.transparent) : this._evalAt(prop, ctx.params, ctx) || Color.transparent;

        // Non-premultiplied — the fragment shader does vec4(np_color.rgb * np_color.a, np_color.a).
        const minNP = colorMin.toNonPremultipliedRenderColor(effectiveLut);
        flatBits[flatOffset] = packColorBits(minNP);

        if (isZoomDep) {
            // zoom-dependent ⟹ data-driven composite (never constant), so evaluate the next-zoom color directly.
            const maxNP = (this._evalAt(prop, ctx.paramsNext, ctx) || Color.transparent).toNonPremultipliedRenderColor(effectiveLut);
            flatBits[flatOffset + 1] = packColorBits(maxNP);
        } else {
            flatBits[flatOffset + 1] = flatBits[flatOffset];
        }
    }

    /**
     * Evaluate a float property and write it into the flat buffer in UBO-ready, zoom-ready format:
     * flat[offset..offset+1] = [min, max]. Non-zoom properties duplicate min into max so the
     * shader's branchless mix degenerates to it. `defaultVal` differs per layer: symbol special-
     * cases `*-opacity` to default to 1, line reads a per-property default table.
     */
    protected _evaluateFloatValue(
        propName: string,
        i: number,
        isZoomDep: boolean,
        hasAppearanceZoomStops: boolean,
        zoomFlatOffset: number,
        ctx: EvaluationContext,
        flatOffset: number,
        defaultVal: number
    ): void {
        const prop = this._resolveProp<number>(propName, ctx.activeAppearance);
        const flat = this._flatScratch();

        this._writePropertyZoomRange(i, isZoomDep, hasAppearanceZoomStops, prop, zoomFlatOffset);

        // Constants (no prop / constant DataDrivenProperty) are never zoom-dependent, so they
        // feed min and the max slot below duplicates it.
        const min =
            !prop ? defaultVal :
            prop.isConstant() ? prop.constantOr(defaultVal) :
            this._evalAt(prop, ctx.params, ctx);

        const minVal = min ?? defaultVal;
        flat[flatOffset] = minVal;

        if (isZoomDep) {
            const max = this._evalAt(prop!, ctx.paramsNext, ctx);
            flat[flatOffset + 1] = max ?? defaultVal;
        } else {
            flat[flatOffset + 1] = minVal;
        }
    }

    /**
     * Evaluate every paint property and return their UBO-ready values in the subclass's flat
     * scratch buffer (see `_flatScratch`/`_flatOffsets`). Loops over `_propNames()`, dispatching
     * each property's color/float/(symbol-only translate) evaluation to `_evaluatePropertyAt`.
     */
    evaluateAllProperties(
        feature: Feature,
        featureState: FeatureState,
        canonical: CanonicalTileID,
        availableImages: ImageId[],
        brightness?: number | null,
        formattedSection?: FormattedSection,
        activeAppearance?: SymbolAppearance | null
    ): Float32Array {
        const options = {brightness, worldview: this.worldview} as {brightness?: number; worldview: string};
        const params = new EvaluationParameters(this.zoom, options);
        const paramsNext = new EvaluationParameters(this.zoom + 1, options);
        const ctx: EvaluationContext = {feature, featureState, canonical, availableImages, params, paramsNext, formattedSection, activeAppearance};

        const propCount = this._propNames().length;
        for (let i = 0; i < propCount; i++) {
            this._evaluatePropertyAt(i, ctx);
        }

        return this._flatScratch();
    }

    /**
     * Returns true if any layer paint property read by this binder depends on feature-state.
     * When false, feature-state changes alone cannot alter UBO contents, so updateFeatures can be
     * skipped on feature-state updates. Symbol additionally checks its appearances (see override).
     *
     * Called per bucket.update with the fresh `layer` argument (not `this.layer`, which may not
     * have been reassigned yet) so runtime setPaintProperty edits are picked up.
     */
    hasStateDependentPaint(layer: TLayer): boolean {
        const paint = layer.paint as unknown as {_values: Record<string, unknown>};
        for (const name of this._propNames()) {
            if (isPaintStateDependent(paint._values[name])) return true;
        }
        return false;
    }

    /**
     * Returns true if any property stored in per-feature blocks depends on light (`measure-light`).
     * When false, brightness changes alone cannot alter UBO contents (constant uniforms are
     * re-evaluated at draw time), so updateDynamicExpressions can be skipped. Checks the
     * unevaluated value, since a constant stored per feature (e.g. forced there by an appearance)
     * evaluates to a constant with no light information.
     *
     * Called per bucket.update with the fresh `layer` argument so runtime setPaintProperty edits
     * are picked up.
     */
    hasLightDependentBlocks(layer: TLayer): boolean {
        const mask = this.header[HEADER_DATA_DRIVEN_MASK];
        const names = this._propNames();
        for (let i = 0; i < names.length; i++) {
            if ((mask! & (1 << i)) && this._dependsOnLight(layer, names[i]!)) return true;
        }
        return false;
    }

    protected _dependsOnLight(layer: TLayer, name: string): boolean {
        // Derived properties (e.g. `line-floorwidth`, evaluated from `line-width`) have no unevaluated value of
        // their own; their source property has its own bit and is checked separately.
        const value = layer.getPaintPropertyValue(name);
        return !!value && (value.deps & LIGHT_DEPENDENCY) !== 0;
    }

    /**
     * Get the current number of batches.
     */
    getCurrentBatchIndex(): number {
        if (this.maxFeaturesPerBatch === 0) return 0;
        return Math.floor(this.featureCount / this.maxFeaturesPerBatch);
    }

    /**
     * Write an already-evaluated property set into the UBO slot for the feature at insertion
     * position `i`, re-deriving its batch/local index inline. Returns whether a write happened.
     *
     * The feature's global index equals its insertion position in the data-driven case (populateUBO
     * pushes once and increments featureCount once per feature) and is 0 in the all-constant case
     * (every feature deduplicates to entry 0). batch/local then follow from maxFeaturesPerBatch, as
     * in populateUBO — so this reproduces the slot populateUBO chose without storing it per feature.
     */
    protected _writeFeatureBlock(i: number, allValues: Float32Array): 'missing' | 'unchanged' | 'changed' {
        const globalFeatureIndex = this.isAllConstant ? 0 : i;
        const batchIndex = Math.floor(globalFeatureIndex / this.maxFeaturesPerBatch);
        const localFeatureIndex = globalFeatureIndex % this.maxFeaturesPerBatch;
        const ubo = this.ubos[batchIndex];
        if (!ubo) return 'missing';

        // Compare against the previous block so callers can tell a real change from a re-evaluation
        // to the same values: tiles with appearances re-apply the full feature state every frame.
        const size = ubo.headerData[HEADER_BLOCK_SIZE_VEC4]! * 4;
        const base = localFeatureIndex * size;
        // Compare bits, not floats: packed color slots are often NaNs, and Object.is(NaN, NaN) is true.
        const bits = ubo.propertiesBits();
        if (blockScratch.length < size) blockScratch = new Uint32Array(size);
        for (let k = 0; k < size; k++) blockScratch[k] = bits[base + k]!;

        ubo.writeDataDrivenBlock(allValues, localFeatureIndex, this._immutableAfterPopulateMask());

        for (let k = 0; k < size; k++) {
            if (blockScratch[k] !== bits[base + k]) return 'changed';
        }
        return 'unchanged';
    }

    /**
     * Rebuild the Feature for the entry at insertion position `i` from the vector tile, re-evaluate
     * its paint properties (honoring feature-state and, for symbol, the current active appearance),
     * and write the result into its UBO slot. Shared by the feature-state and dynamic-expression
     * update paths. Symbol's appearance/formatted-section reads degrade to line's plain behavior
     * (undefined) when those fields aren't populated. Returns whether the stored block changed.
     */
    protected _reevaluateAt(
        i: number,
        vtLayer: VectorTileLayer,
        canonical: CanonicalTileID,
        availableImages: ImageId[],
        featureStates: {[key: string | number]: FeatureState},
        brightness?: number | null
    ): boolean {
        if (!vtLayer) return false;
        const vtFeatureIndex = this.allFeatureVtIndices[i]!;
        const vtFeature = vtLayer.feature(vtFeatureIndex);
        if (!vtFeature) return false;

        const featureId = this.allFeatureIds[i];
        const featureState = featureId != null ? (featureStates[featureId] || {}) : {};

        const feature: Feature = {
            type: vtFeature.type,
            id: featureId,
            properties: vtFeature.properties || {},
            geometry: []
        };

        const activeAppearance = this.activeAppearanceByVtIndex ? this.activeAppearanceByVtIndex.get(vtFeatureIndex) : undefined;
        const formattedSection = this.allFormattedSections ? this.allFormattedSections[i] : undefined;
        const allValues = this.evaluateAllProperties(feature, featureState, canonical, availableImages, brightness, formattedSection || undefined, activeAppearance);
        return this._writeFeatureBlock(i, allValues) === 'changed';
    }

    /**
     * Build the featureId / vtFeatureIndex → positions lookup maps from the insertion-order arrays.
     * Both maps are omitted from serialization and rebuilt lazily here on first main-thread use.
     */
    protected _ensureRangeMaps(): void {
        if (this.featureVertexRangesFromId) return;
        this.featureVertexRangesFromId = new Map();
        this.featureVertexRangesFromVtIndex = new Map();
        for (let i = 0; i < this.allFeatureVtIndices.length; i++) {
            const featureId = this.allFeatureIds[i];
            if (featureId != null) {
                let byId = this.featureVertexRangesFromId.get(featureId);
                if (!byId) this.featureVertexRangesFromId.set(featureId, byId = []);
                byId.push(i);
            }
            const vtFeatureIndex = this.allFeatureVtIndices[i]!;
            let byVtIndex = this.featureVertexRangesFromVtIndex.get(vtFeatureIndex);
            if (!byVtIndex) this.featureVertexRangesFromVtIndex.set(vtFeatureIndex, byVtIndex = []);
            byVtIndex.push(i);
        }
    }

    /**
     * Populates a UBO entry for a feature and returns its local index within the batch.
     */
    populateUBO(
        feature: Feature,
        vtFeatureIndex: number,
        canonical: CanonicalTileID,
        availableImages: ImageId[],
        brightness?: number | null,
        formattedSection?: FormattedSection
    ): number {
        const featureId = feature.id;

        // Resolve the global entry index. All-constant binders carry no per-feature block (constants
        // go through uniforms), so every feature shares entry 0 and only the first allocates.
        // Otherwise each feature gets a fresh entry.
        let globalFeatureIndex: number;
        let isNewEntry: boolean;
        if (this.isAllConstant) {
            globalFeatureIndex = 0;
            isNewEntry = this.featureCount === 0;
            if (isNewEntry) this.featureCount = 1;
        } else {
            globalFeatureIndex = this.featureCount++;
            isNewEntry = true;
        }

        // Determine batch and local index
        const batchIndex = Math.floor(globalFeatureIndex / this.maxFeaturesPerBatch);
        const localIndex = globalFeatureIndex % this.maxFeaturesPerBatch;

        if (isNewEntry) {
            // Create new batch if needed (shares the layer's header array). GPU buffers are
            // allocated lazily on the main thread after transfer; the worker passes no context.
            if (!this.ubos[batchIndex]) {
                this.ubos[batchIndex] = this._createUBO(batchIndex);
            }

            // Evaluate only when the result will actually be stored: an all-constant binder's
            // block is zero-sized (writeDataDrivenBlock no-ops below, constants go through
            // uniforms instead), so evaluating here would just discard the full per-property
            // evaluation (color packing, LUT resolution, ...) for every feature of every tile.
            if (!this.isAllConstant) {
                const allValues = this.evaluateAllProperties(feature, {}, canonical, availableImages, brightness, formattedSection);
                // Write data-driven block for this feature (no constant block — uniforms handle constants)
                this.ubos[batchIndex].writeDataDrivenBlock(allValues, localIndex);
            }
        }

        // Record the feature in insertion order. Its position is its global index, from which
        // _writeFeatureBlock re-derives batch/local; the lookup maps are built lazily on the main thread.
        this.allFeatureVtIndices.push(vtFeatureIndex);
        this.allFeatureIds.push(featureId!);
        if (this.allFormattedSections) this.allFormattedSections.push(formattedSection || null);

        return localIndex;
    }

    /**
     * Update specific features when feature-state changes.
     * Returns whether the stored values of any feature changed. Feature-state changes are sent to
     * every tile of the source, and tiles with appearances re-apply the full state every frame, so
     * most calls touch no feature of this binder or rewrite identical values.
     */
    updateFeatures(
        featureIds: Set<string | number>,
        styleLayer: TLayer,
        vtLayer: VectorTileLayer,
        canonical: CanonicalTileID,
        availableImages: ImageId[],
        featureStates: {[key: string | number]: FeatureState},
        brightness?: number | null
    ): boolean {
        this.layer = styleLayer;

        this._ensureRangeMaps();
        let changed = false;
        for (const featureId of featureIds) {
            const positions = this.featureVertexRangesFromId!.get(featureId);
            if (!positions) continue;
            for (const i of positions) {
                changed = this._reevaluateAt(i, vtLayer, canonical, availableImages, featureStates, brightness) || changed;
            }
        }
        return changed;
    }

    /**
     * Update all features when dynamic expressions change (brightness, config, images, paint props).
     *
     * Constant property changes are reflected through getConstantUniformValues() at draw time,
     * so only data-driven blocks need to be rewritten here. Returns whether the stored values of
     * any feature changed.
     */
    updateDynamicExpressions(
        styleLayer: TLayer,
        vtLayer: VectorTileLayer,
        canonical: CanonicalTileID,
        availableImages: ImageId[],
        featureStates: {[key: string | number]: FeatureState},
        brightness?: number | null
    ): boolean {
        this.layer = styleLayer;
        // Zoom stop values may have changed
        this._recomputeSharedRanges();
        // Skip per-feature re-evaluation when no data-driven properties: constant properties
        // are read from this.layer at draw time via getConstantUniformValues().
        if (this.header[HEADER_DATA_DRIVEN_MASK] === 0) return false;

        let changed = false;
        for (let i = 0; i < this.allFeatureVtIndices.length; i++) {
            changed = this._reevaluateAt(i, vtLayer, canonical, availableImages, featureStates, brightness) || changed;
        }
        return changed;
    }

    /**
     * Catch up with paint changes that don't relayout (constant values, transitions). Constants are read from the
     * layer at draw time, so usually only the shared zoom ranges need a refresh ('constants'). Feature blocks need
     * a re-evaluation ('features') when they store constants, including on the first call: workers don't receive
     * paint changes that don't relayout, so a tile loaded after one has blocks evaluated with the old paint.
     */
    updatePaint(layer: TLayer): 'unchanged' | 'constants' | 'features' {
        if (this.paintVersion === layer.paintVersion) return 'unchanged';
        this.paintVersion = layer.paintVersion;
        this.layer = layer;
        this._recomputeSharedRanges();
        return this.hasConstantsInBlocks ? 'features' : 'constants';
    }

    /**
     * Evaluate a constant color property for the uniform block, given its paint property name.
     * `fallback` differs per property (e.g. line-border-color has no default paint spec value, so
     * it falls back to transparent rather than opaque black).
     */
    protected _constantColor(
        propName: string,
        brightness: number | null | undefined,
        fallback: [number, number, number, number]
    ): [number, number, number, number] {
        const prop = this._paintGet<Color>(propName);
        if (!prop) return fallback;

        const useThemeProp = this._paintGet<string>(`${propName}-use-theme`);
        const effectiveLut = this._effectiveLut(useThemeProp, EMPTY_FEATURE, {}, [], undefined, brightness, undefined);
        return prop.constantOr(Color.transparent).toNonPremultipliedRenderColor(effectiveLut).toArray01();
    }

    /**
     * Evaluate a constant float property for the uniform block, given its paint property name.
     */
    protected _constantFloat(propName: string, defaultVal: number): number {
        const prop = this._paintGet<number>(propName);
        return prop ? prop.constantOr(defaultVal) : defaultVal;
    }

    /**
     * Return values for the constant-property uniforms. Called once per draw call.
     *
     * Camera (zoom-only) expressions come already evaluated at the current zoom, since the style
     * recalculates the paint of layers with such expressions on every zoom change, which also gives
     * layer.paint a new identity.
     */
    getConstantUniformValues(brightness?: number | null): TConstantUniforms {
        // Truthy check (not !== null) because the field may be undefined after worker→main
        // transfer (constructor is not called during deserialization, omitted fields stay undefined).
        if (this.cachedConstantUniforms &&
                this.cachedConstantPaint === this.layer.paint &&
                this.cachedConstantBrightness === brightness) {
            return this.cachedConstantUniforms;
        }

        const result = this._buildConstantUniforms(brightness);

        this.cachedConstantUniforms = result;
        this.cachedConstantBrightness = brightness;
        this.cachedConstantPaint = this.layer.paint;
        return result;
    }

    /**
     * Called once on the worker after all features are populated, before transfer. Trims each
     * batch's oversized `propertiesData` staging array down to the bytes actually written so the
     * dead tail doesn't cross the worker→main boundary.
     */
    finalize(): void {
        for (const ubo of this.ubos) {
            ubo.rightSizeForTransfer();
        }
    }

    /**
     * Upload all UBO batches to GPU.
     */
    upload(context: Context): void {
        for (const ubo of this.ubos) {
            ubo.upload(context);
        }
    }

    /**
     * Bind UBO for rendering.
     */
    bind(context: Context, program: WebGLProgram, batchIndex: number = 0): void {
        if (this.ubos[batchIndex]) {
            this.ubos[batchIndex].bind(context, program);
        }
    }

    /**
     * The UBO for a given batch, e.g. for re-binding it to a second program (debug wireframe).
     */
    getUBO(batchIndex: number = 0): PaintPropertiesUBO | undefined {
        return this.ubos[batchIndex];
    }

    /**
     * Release GPU resources and clear feature tracking data.
     */
    destroy(): void {
        for (const ubo of this.ubos) {
            ubo.destroy();
        }
        this.ubos = [];
        this.featureVertexRangesFromId = null;
        this.featureVertexRangesFromVtIndex = null;
        this.allFeatureVtIndices = [];
        this.allFeatureIds = [];
        this.featureCount = 0;
        this.maxFeaturesPerBatch = 0;
    }
}
