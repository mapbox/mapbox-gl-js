// Fragment shader for the model depth-only prepass (landmarks and single models drawn in two
// passes). The program pairs it with the color pass vertex shader (model.vertex.glsl), so
// gl_Position is the same code in both passes by construction. This stage must discard exactly the
// fragments model.fragment.glsl discards, and nothing else: the color pass later draws with
// depth-equal, so any depth written here for a fragment the color pass drops would occlude what is
// behind it. Shadow sampling, PBR lighting, fog and the material textures that only feed color are
// left out.
//
// The attribute pragmas must list the same names as model.fragment.glsl: the shared vertex shader
// is expanded against the fragment's pragma set, and a missing name changes the vertex source.
#include "_prelude_feature_cutout.fragment.glsl"

#ifdef DITHERED_DISCARD
uniform float u_dithered_discard_threshold;
#endif

#pragma mapbox: define-attribute highp vec4 normal_4n
#pragma mapbox: define-attribute highp vec3 color_3f
#pragma mapbox: define-attribute highp vec4 color_4f
#pragma mapbox: define-attribute highp vec2 uv_2f

#pragma mapbox: initialize-attribute highp vec4 normal_4n
#pragma mapbox: initialize-attribute highp vec3 color_3f
#pragma mapbox: initialize-attribute highp vec4 color_4f
#pragma mapbox: initialize-attribute highp vec2 uv_2f

#ifdef HAS_TEXTURE_u_baseColorTexture
uniform sampler2D u_baseColorTexture;
uniform bool u_baseTextureIsAlpha;
uniform bool u_alphaMask;
uniform float u_alphaCutoff;
#endif

#if defined(FEATURE_CUTOUT_VERTEX) || defined(ROUTE_CORRIDOR)
in highp float v_cutout_factor;
#endif

#ifdef TERRAIN_FRAGMENT_OCCLUSION
in highp float v_depth;
uniform highp sampler2D u_depthTexture;
uniform highp vec2 u_inv_depth_size;

bool isOccluded() {
    highp vec2 coord = fragcoord_to_framebuffer_uv(gl_FragCoord.xy, u_inv_depth_size);
    highp float depth = storage_depth_to_native_ndc_z(texture(u_depthTexture, coord).r);

    return v_depth > depth + native_depth_epsilon(0.0005);
}
#endif

void main() {

#ifdef TERRAIN_FRAGMENT_OCCLUSION
    if (isOccluded()) {
        discard;
    }
#endif

    // Same tests as getBaseColor() in model.fragment.glsl. The unpremultiply has to stay: the alpha
    // texture test reads the red channel after it.
#if defined (HAS_TEXTURE_u_baseColorTexture) && defined (HAS_ATTRIBUTE_a_uv_2f)
    vec4 texColor = texture(u_baseColorTexture, uv_2f);
    if(u_alphaMask) {
        if (texColor.w < u_alphaCutoff) {
            discard;
        }
    }

#ifdef UNPREMULT_TEXTURE_IN_SHADER
    texColor = vec4(unpremultiplyColor(texColor), 1.0);
#endif

    if(u_baseTextureIsAlpha) {
        if (texColor.r < 0.5) {
            discard;
        }
    }
#endif

#ifdef DITHERED_DISCARD
    // Same LOD cross-fade dither as model.fragment.glsl.
    if (abs(u_dithered_discard_threshold) < 1.0) {
        float ditherValue = fract(52.9829189 * fract(0.06711056 * gl_FragCoord.x + 0.00583715 * gl_FragCoord.y));
        float compareValue = mix(1.0 - ditherValue, ditherValue, step(0.0, u_dithered_discard_threshold));
        if (abs(u_dithered_discard_threshold) < compareValue) {
            discard;
        }
    }
#endif

    vec4 color = vec4(1.0);
#ifdef ROUTE_CORRIDOR
    int index = viewport_dither_index(gl_FragCoord.xy);
    if (v_cutout_factor < DITHER_THRESHOLDS[index]) {
        discard;
    }
#else
#ifdef FEATURE_CUTOUT_VERTEX
    apply_feature_cutout_dither(gl_FragCoord, v_cutout_factor);
#else
#ifdef FEATURE_CUTOUT
    // Only called for its dither discard; the returned color is not used.
    color = apply_feature_cutout(color, gl_FragCoord, get_cutout_factors(gl_FragCoord).x, 0.0);
#endif
#endif
#endif

    glFragColor = color;
}
