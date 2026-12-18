#include "_prelude_fog.fragment.glsl"
#include "_prelude_lighting.glsl"

uniform sampler2D u_image0;
#ifdef LIGHTING_3D_ALPHA_EMISSIVENESS
uniform sampler2D u_image1;
uniform float u_emissive_texture_available;
#endif
#pragma mapbox: frame-uniform mediump float u_far_z_cutoff;

in vec2 v_pos0;

#ifndef FOG
#pragma mapbox: frame-uniform highp vec3 u_frustum_tl;
#pragma mapbox: frame-uniform highp vec3 u_frustum_tr;
#pragma mapbox: frame-uniform highp vec3 u_frustum_br;
#pragma mapbox: frame-uniform highp vec3 u_frustum_bl;
#pragma mapbox: frame-uniform highp vec3 u_globe_pos;
#pragma mapbox: frame-uniform highp float u_globe_radius;
#pragma mapbox: frame-uniform highp vec2 u_viewport;
#endif

void main() {
    vec4 color;
#ifdef CUSTOM_ANTIALIASING
    highp vec2 uv = fragcoord_to_bottom_left_uv(gl_FragCoord.xy, u_viewport);
    highp vec3 ray_dir = mix(
        mix(u_frustum_tl, u_frustum_tr, uv.x),
        mix(u_frustum_bl, u_frustum_br, uv.x),
        1.0 - uv.y);

    highp vec3 dir = normalize(ray_dir);

    highp vec3 closest_point = dot(u_globe_pos, dir) * dir;
    highp float norm_dist_from_center = 1.0 - length(closest_point - u_globe_pos) / u_globe_radius;

    const float antialias_pixel = 2.0;
    highp float antialias_factor = antialias_pixel * fwidth(norm_dist_from_center);
    highp float antialias = smoothstep(0.0, antialias_factor, norm_dist_from_center);

    vec4 raster = texture(u_image0, v_pos0);
#ifdef LIGHTING_3D_MODE
#ifdef LIGHTING_3D_ALPHA_EMISSIVENESS
#ifdef USE_MRT1_RGBA
    // u_image1 stores the emissive-only premultiplied color contribution (exact, not a
    // scalar estimate), so the unlit portion is recovered by direct subtraction.
    // Uniform branch so the sample is skipped when no emissive attachment is bound.
    vec4 emissive_premult = vec4(0.0);
    if (u_emissive_texture_available > 0.5) {
        emissive_premult = texture(u_image1, v_pos0);
    }
    vec3 unlit_base = raster.rgb - emissive_premult.rgb;
    raster.rgb = apply_lighting_ground(vec4(unlit_base, 1.0)).rgb + emissive_premult.rgb;
    color = vec4(clamp(raster.rgb, vec3(0), vec3(1)) * antialias, antialias);
#else
    float emissive_strength = raster.a;
    if (u_emissive_texture_available > 0.5) {
        emissive_strength = texture(u_image1, v_pos0).r;
    }
    raster = apply_lighting_with_emission_ground(raster, emissive_strength);
    color = vec4(clamp(raster.rgb, vec3(0), vec3(1)) * antialias, antialias);
#endif // USE_MRT1_RGBA
#else // LIGHTING_3D_ALPHA_EMISSIVENESS
    raster = apply_lighting_ground(raster);
    color = vec4(raster.rgb * antialias, raster.a * antialias);
#endif // !LIGHTING_3D_ALPHA_EMISSIVENESS
#else // LIGHTING_3D_MODE
    color = vec4(raster.rgb * antialias, raster.a * antialias);
#endif // !LIGHTING_3D_MODE
#else // CUSTOM_ANTIALIASING
    color = texture(u_image0, v_pos0);
#ifdef LIGHTING_3D_MODE
#ifdef LIGHTING_3D_ALPHA_EMISSIVENESS
#ifdef USE_MRT1_RGBA
    // See comment above on why u_image1 holds an exact premultiplied contribution.
    vec4 emissive_premult = vec4(0.0);
    if (u_emissive_texture_available > 0.5) {
        emissive_premult = texture(u_image1, v_pos0);
    }
    vec3 unlit_base = color.rgb - emissive_premult.rgb;
    color.rgb = apply_lighting_ground(vec4(unlit_base, 1.0)).rgb + emissive_premult.rgb;
    color.a = 1.0;
#else
    float emissive_strength = color.a;
    if (u_emissive_texture_available > 0.5) {
        emissive_strength = texture(u_image1, v_pos0).r;
    }
    color = apply_lighting_with_emission_ground(color, emissive_strength);
    color.a = 1.0;
#endif // LIGHTING_3D_ALPHA_EMISSIVENESS
#else // LIGHTING_3D_ALPHA_EMISSIVENESS
    color = apply_lighting_ground(color);
#endif // LIGHTING_3D_ALPHA_EMISSIVENESS
#endif // LIGHTING_3D_MODE
#endif // !CUSTOM_ANTIALIASING
#ifdef FOG
    color = fog_dither(fog_apply_premultiplied(color, v_fog_pos));
#endif
    color *= 1.0 - step(u_far_z_cutoff, 1.0 / gl_FragCoord.w);
    glFragColor = color;
#ifdef OVERDRAW_INSPECTOR
    glFragColor = vec4(1.0);
#endif
    HANDLE_WIREFRAME_DEBUG;
}
