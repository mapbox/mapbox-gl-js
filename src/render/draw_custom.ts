export default drawCustom;

import DepthMode from '../gl/depth_mode';
import StencilMode, {STENCIL_MASK_BIT} from '../gl/stencil_mode';
import {warnOnce} from '../util/util';
import {globeToMercatorTransition, cameraPositionInECEF} from './../geo/projection/globe_util';
import {GLOBE_RADIUS} from '../geo/projection/globe_constants';
import {vec3} from 'gl-matrix';
import assert from '../style-spec/util/assert';
import {RasterUtils} from '../../modules/raster_utils_main';

import type Painter from './painter';
import type {EmissiveMode} from './painter';
import type {OverscaledTileID} from '../source/tile_id';
import type SourceCache from '../source/source_cache';
import type {CustomStyleLayer, CustomLayerRenderEmissiveMode, CustomLayerRenderParameters} from '../style/style_layer/custom_style_layer';
import type {StencilClip} from './stencil_clip';

// Map internal EmissiveMode to values exposed via public custom layer API.
// 'constant' is intentionnally missing -> mapped to undefined.
const emissiveModeToCustomLayerMode: Partial<Record<EmissiveMode, CustomLayerRenderEmissiveMode>> = {
    'dual-source-blending': 'dual-source-blending',
    'mrt-fallback': 'mrt',
    'mrt-full-rgba': 'mrt-rgba'
};

// One object per frame, shared by every custom layer drawn in it.
function getCustomLayerRenderParameters(painter: Painter): CustomLayerRenderParameters {
    if (painter._customRenderArgs && painter._customRenderArgsFrameCounter === painter.frameCounter) {
        return painter._customRenderArgs;
    }
    const tr = painter.transform;
    const isGlobe = tr.projection.name === 'globe';

    // Horizon points satisfy (C/|C|) * p = R^2/|C|, so n = C/|C| and d = -R^2/|C|.
    let globeClippingPlane: [number, number, number, number] | null = null;
    let globeCenterInScreenPixels: [number, number] | null = null;
    if (isGlobe) {
        const cam = cameraPositionInECEF(tr);
        const camLen = vec3.length(cam);
        if (camLen > 0) {
            const n = vec3.scale([], cam, 1 / camLen);
            const d = -(GLOBE_RADIUS * GLOBE_RADIUS) / camLen;
            globeClippingPlane = [n[0], n[1], n[2], d];
        }
        const center = tr.projection.globeCenterToScreenPoint(tr);
        if (center) {
            globeCenterInScreenPixels = [center.x, center.y];
        }
    }

    const input: CustomLayerRenderParameters = {
        projectionMatrix: new Float64Array(tr.getCameraToClipMatrix()),
        viewMatrix: new Float64Array(tr.getWorldToCameraMatrix()),
        globeClippingPlane,
        globeCenterInScreenPixels,
    };
    painter._customRenderArgs = input;
    painter._customRenderArgsFrameCounter = painter.frameCounter;
    return input;
}

function resolveClips(painter: Painter, layer: CustomStyleLayer): Array<StencilClip> | 'unavailable' | null {
    const clipLayers = painter.getClipsFor(layer);
    if (!clipLayers) return null;

    // Skip the layer until the lazily-loaded module has loaded rather than drawing it unclipped
    if (!RasterUtils.addClipLayers) return 'unavailable';

    // The clip is drawn flat, so it doesn't match a curved or elevated surface rendered with render()
    const draped = !!painter.terrain && painter.terrain.renderingToTexture;
    const surfaceNotFlat = painter.transform.projection.name === 'globe' || (!!painter.terrain && painter.terrain.exaggeration() > 0);
    const unsupported = !draped && surfaceNotFlat ? 'which is rendered with render() on globe or terrain, where clipping requires renderToTile' : null;
    return RasterUtils.addClipLayers(layer.id, [], clipLayers, unsupported);
}

function drawCustom(painter: Painter, sourceCache: SourceCache, layer: CustomStyleLayer, coords: Array<OverscaledTileID>) {

    const context = painter.context;
    const implementation = layer.implementation;

    if (painter.transform.projection.unsupportedLayers && painter.transform.projection.unsupportedLayers.includes("custom") &&
        !(painter.terrain && (painter.terrain.renderingToTexture || painter.renderPass === 'offscreen') && layer.isDraped(sourceCache))) {
        warnOnce('Custom layers are not yet supported with this projection. Use mercator or globe to enable usage of custom layers.');
        return;
    }

    const renderParameters = getCustomLayerRenderParameters(painter);

    if (painter.renderPass === 'offscreen') {

        const prerender = implementation.prerender;
        if (prerender) {
            painter.setCustomLayerDefaults();
            context.setColorMode(painter.colorModeForRenderPass());

            if (painter.transform.projection.name === "globe") {
                const center = painter.transform.pointMerc;
                prerender.call(implementation, context.gl, painter.transform.customLayerMatrix() as number[], painter.transform.getProjection(), painter.transform.globeToMercatorMatrix()!,  globeToMercatorTransition(painter.transform.zoom), [center.x, center.y], painter.transform.pixelsPerMeterRatio, renderParameters);
            } else {
                prerender.call(implementation, context.gl, painter.transform.customLayerMatrix() as number[], undefined, undefined, undefined, undefined, undefined, renderParameters);
            }

            context.setDirty();
            painter.setBaseState();
        }

    } else if (painter.renderPass === 'translucent') {

        const clips = resolveClips(painter, layer);
        if (clips === 'unavailable') return;
        const layerRenderParameters = clips ? {...renderParameters, stencilClip: {ref: 0, mask: STENCIL_MASK_BIT}} : renderParameters;

        if (painter.terrain && painter.terrain.renderingToTexture) {
            assert(implementation.renderToTile);
            assert(coords.length === 1);
            const renderToTile = implementation.renderToTile;
            if (renderToTile) {
                const c = coords[0]!.canonical;
                const renderCoords = {
                    /*
                     * We intentionally baked wrap into x coordinate before and
                     * we need to keep backward-compatibility.
                     *
                     * https://github.com/mapbox/mapbox-gl-js/pull/12182/commits/8b9071f751b9ed9ae4389dce7fb2e30aae984f9d
                     */
                    x: c.x + coords[0]!.wrap * (implementation.wrapTileId ? 0 : (1 << c.z)),
                    y: c.y,
                    z: c.z
                };

                if (clips) RasterUtils.renderStencilClips!(painter, clips);
                const framebuffer = context.bindFramebuffer.get();

                context.setDepthMode(DepthMode.disabled);
                context.setStencilMode(clips ? RasterUtils.stencilModeWithClip!(painter, StencilMode.disabled) : StencilMode.disabled);
                context.setColorMode(painter.colorModeForRenderPass());
                painter.setCustomLayerDefaults();

                const emissiveMode = emissiveModeToCustomLayerMode[painter.emissiveMode];

                const gl = context.gl;
                const supportsEmissiveMode = implementation.supportsEmissiveMode;
                const outputsEmissiveColor = emissiveMode && supportsEmissiveMode && supportsEmissiveMode.call(implementation, emissiveMode);
                if (painter.isEmissiveMrtActive() && !outputsEmissiveColor) {
                    // In the emissive MRT-fallback path the proxy tile FBO is bound with two draw
                    // buffers ([COLOR_ATTACHMENT0, COLOR_ATTACHMENT1]). A custom layer's fragment
                    // shader only declares a single color output, so with both buffers enabled its
                    // color never lands in attachment 0. Restrict the custom draw to attachment 0.
                    gl.drawBuffers([gl.COLOR_ATTACHMENT0]);
                }

                renderToTile.call(implementation, context.gl, renderCoords, {...layerRenderParameters, emissiveMode});

                if (painter.isEmissiveMrtActive() && !outputsEmissiveColor) {
                    // Restore the draw buffer state expected by the rest of the render pipeline.
                    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
                }

                context.setDirty();
                if (clips) {
                    // The layer may have unbound the framebuffer
                    context.bindFramebuffer.set(framebuffer);
                    RasterUtils.clearStencilClip!(painter);
                }
                painter.setBaseState();
            }
            return;
        }

        if (clips) RasterUtils.renderStencilClips!(painter, clips);
        const framebuffer = context.bindFramebuffer.get();

        painter.setCustomLayerDefaults();

        context.setColorMode(painter.colorModeForRenderPass());
        context.setStencilMode(clips ? RasterUtils.stencilModeWithClip!(painter, StencilMode.disabled) : StencilMode.disabled);

        // A 2D custom layer below the first 3D layer may enable depth writes itself. Keep its depth just in front
        // of the cleared far plane: it passes LESS as well as LEQUAL, and cannot occlude 3D layers drawn after it.
        const below3D = implementation.renderingMode !== '3d' && painter.currentLayer < painter.opaquePassCutoff;
        const below3DDepth = 1 - 1 / (1 << 16);
        const depthMode = implementation.renderingMode === '3d' ?
            new DepthMode(painter.context.gl.LEQUAL, DepthMode.ReadWrite, painter.depthRangeFor3D) :
            below3D ? new DepthMode(painter.context.gl.LEQUAL, DepthMode.ReadOnly, [below3DDepth, below3DDepth]) :
            painter.depthModeForSublayer(0, DepthMode.ReadOnly);

        context.setDepthMode(depthMode);

        if (painter.transform.projection.name === "globe") {
            const center = painter.transform.pointMerc;
            implementation.render(context.gl, painter.transform.customLayerMatrix() as number[], painter.transform.getProjection(), painter.transform.globeToMercatorMatrix()!, globeToMercatorTransition(painter.transform.zoom), [center.x, center.y], painter.transform.pixelsPerMeterRatio, layerRenderParameters);
        } else {
            implementation.render(context.gl, painter.transform.customLayerMatrix() as number[], undefined, undefined, undefined, undefined, undefined, layerRenderParameters);
        }

        context.setDirty();
        if (clips) {
            // The layer may have unbound the framebuffer
            context.bindFramebuffer.set(framebuffer);
            RasterUtils.clearStencilClip!(painter);
        }
        painter.setBaseState();
        context.bindFramebuffer.set(null);
        // Clipping overwrote the stencil buffer, so tile clipping masks are drawn again for later layers
        if (clips) painter.resetStencilClippingMasks();
    }
}
