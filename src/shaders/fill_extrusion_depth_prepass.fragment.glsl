// Fragment shader for the fill-extrusion depth-only prepass. The program pairs it with the
// color pass vertex shader (fill_extrusion.vertex.glsl), so gl_Position is the same code in both
// passes by construction. This stage must discard exactly the fragments fill_extrusion.fragment.glsl
// discards, and nothing else: the color pass later draws with depth-equal, so any depth written
// here for a fragment the color pass drops would occlude what is behind it. Everything else from
// the color pass (shadow sampling, lighting, fog, AO) is left out.
#include "_prelude_feature_cutout.fragment.glsl"

#if defined(RENDER_FRONT_CUTOFF) || defined(ROUTE_CORRIDOR)
in float v_dither_opacity;
#endif

// Must match fill_extrusion.fragment.glsl. The shared vertex shader is expanded
// against this fragment's pragma set, and a missing name changes the vertex source.
#pragma mapbox: define highp float emissive_strength

void main() {
    #pragma mapbox: initialize highp float emissive_strength

    vec4 color = vec4(1.0);

#ifdef RENDER_CUTOFF
    // Read so the varying stays live for the pipeline (see building_depth_prepass.fragment.glsl).
    color *= v_cutoff_opacity;
    // fill_extrusion.fragment.glsl only discards fully cut-off fragments on this define
    // combination.
#ifdef LIGHTING_3D_MODE
#ifdef RENDER_SHADOWS
    if (v_cutoff_opacity == 0.0) {
        discard;
    }
#endif // RENDER_SHADOWS
#endif // LIGHTING_3D_MODE
#endif // RENDER_CUTOFF

#if defined(RENDER_FRONT_CUTOFF) || defined(ROUTE_CORRIDOR)
    if (v_dither_opacity < 1.0) {
        int index = viewport_dither_index(gl_FragCoord.xy);
        if (v_dither_opacity < DITHER_THRESHOLDS[index]) {
            discard;
        }
    }
#endif

#ifdef FEATURE_CUTOUT
    // Only called for its dither discard; the returned color is not used.
    color = apply_feature_cutout(color, gl_FragCoord, get_cutout_factors(gl_FragCoord).x, 0.0);
#endif

    glFragColor = color;
}
