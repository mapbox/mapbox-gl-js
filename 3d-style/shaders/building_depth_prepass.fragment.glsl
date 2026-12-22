// Fragment shader for the building depth-only prepass. The program pairs it with the color pass
// vertex shader (building.vertex.glsl), so gl_Position is the same code in both passes by
// construction. This stage must discard exactly the fragments building.fragment.glsl discards, and
// nothing else: the color pass later draws with depth-equal, so any depth written here for a
// fragment the color pass drops would occlude what is behind it. Everything else from the color
// pass (shadow sampling, lighting, fog, facades) is left out.
#include "_prelude_feature_cutout.fragment.glsl"

#if defined(RENDER_FRONT_CUTOFF) || defined(ROUTE_CORRIDOR)
in float v_dither_opacity;
#endif

void main() {
    vec4 color = vec4(1.0);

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
