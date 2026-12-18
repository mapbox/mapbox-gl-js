import {UniformMatrix4f} from './uniform_binding';

import type Context from '../gl/context';
import type FrameUniforms from './frame_uniforms';
import type Painter from './painter';

export type FogUniformsType = {
    ['u_fog_matrix']: UniformMatrix4f;
};

export const fogUniforms = (context: Context): FogUniformsType => ({
    'u_fog_matrix': new UniformMatrix4f(context)
});

// The frustum and globe values are set without fog too: the globe silhouette antialiasing reads them.
export const setFogFrameUniforms = (frame: FrameUniforms, painter: Painter) => {
    const tr = painter.transform;
    // Unset until the transform has a size.
    const frustumCorners = tr.frustumCorners;
    if (frustumCorners) {
        frame.set('u_frustum_tl', frustumCorners.TL);
        frame.set('u_frustum_tr', frustumCorners.TR);
        frame.set('u_frustum_br', frustumCorners.BR);
        frame.set('u_frustum_bl', frustumCorners.BL);
    }
    frame.set('u_globe_pos', tr.globeCenterInViewSpace);
    frame.set('u_globe_radius', tr.globeRadius);
    frame.set('u_viewport', [painter.width, painter.height]);
    frame.set('u_is_globe', +(tr.projection.name === 'globe'));

    const fog = painter.style.fog;
    if (!fog) return;

    const ignoreLUT = fog.properties.get('color-use-theme') === 'none';
    const fogColor = fog.properties.get('color').toNonPremultipliedRenderColor(ignoreLUT ? null : painter.style.getLut(fog.scope)).toArray01();
    fogColor[3] = fog.getOpacity(tr.pitch);
    const [verticalRangeMin, verticalRangeMax] = fog.properties.get('vertical-range');
    frame.set('u_fog_color', fogColor);
    frame.set('u_fog_range', fog.getRangeForProjection());
    frame.set('u_fog_horizon_blend', fog.properties.get('horizon-blend'));
    frame.set('u_fog_vertical_limit', [Math.min(verticalRangeMin, verticalRangeMax), verticalRangeMax]);
};
