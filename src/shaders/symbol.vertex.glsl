#include "_prelude_fog.vertex.glsl"
#include "_prelude_terrain.vertex.glsl"
#include "_prelude_shadow.vertex.glsl"
#include "_prelude_ubo_properties.glsl"

#define USING_APPEARANCE 1.0

in ivec4 a_pos_offset;
in uvec4 a_tex_size;
in ivec4 a_pixeloffset;
in vec4 a_projected_pos;
// a_fade_ref_time.x: fade reference time
// a_fade_ref_time.y: fade state -- bit 0 is the target (0 hidden, 1 visible), bit 1 marks
// the fade as settled, in which case x is ignored entirely
#define FADE_TIME_HALF_PERIOD 2147483648u
#define FADE_TIME_PERIOD 4294967296.0
#ifdef GLOBAL_PLACEMENT_FADE
in highp ivec2 a_fade_ref_time;
#endif
#ifdef LEGACY_PLACEMENT_FADE
in uint a_fade_opacity;
#endif

#ifdef Z_OFFSET
in float a_auto_z_offset;
#endif
#ifdef PROJECTION_GLOBE_VIEW
in ivec4 a_globe_anchor;
in vec3 a_globe_normal;
#endif

#ifdef ICON_TRANSITION
in uvec2 a_texb;
#endif

#if defined(OCCLUSION_QUERIES) && defined(GLOBAL_PLACEMENT_FADE)
// a_occlusion_fade_ref_time.x: occlusion fade reference time
// a_occlusion_fade_ref_time.y: occlusion fade state -- bit 0 is the target (0 occluded, 1 not occluded),
// bit 1 marks the fade as settled, in which case x is ignored entirely
in highp ivec2 a_occlusion_fade_ref_time;
#endif
#if defined(OCCLUSION_QUERIES) && defined(LEGACY_PLACEMENT_FADE)
in float a_occlusion_query_opacity;
#endif

#ifdef ELEVATED_ROADS
in vec3 a_x_axis;
in vec3 a_y_axis;

uniform float u_normal_scale;
#endif

#ifdef INDICATOR_CUTOUT
out highp float v_z_offset;
#else
#ifdef RENDER_SHADOWS
out highp float v_z_offset;
#endif
#endif

// contents of a_size vary based on the type of property value
// used for {text,icon}-size.
// For constants, a_size is disabled.
// For source functions, we bind only one value per vertex: the value of {text,icon}-size evaluated for the current feature.
// For composite functions:
// [ text-size(lowerZoomStop, feature),
//   text-size(upperZoomStop, feature) ]
uniform bool u_is_size_zoom_constant;
uniform bool u_is_size_feature_constant;
uniform highp float u_size_t; // used to interpolate between zoom stops when size is a composite function
uniform highp float u_size; // used when size is both zoom and feature constant
uniform mat4 u_matrix;
#ifdef RENDER_SHADOWS
uniform mat4 u_inv_matrix;
#endif
uniform mat4 u_label_plane_matrix;
uniform mat4 u_coord_matrix;
uniform bool u_is_text;
uniform bool u_elevation_from_sea;
uniform bool u_pitch_with_map;
uniform bool u_rotate_symbol;
#pragma mapbox: frame-uniform highp float u_aspect_ratio;
uniform highp float u_camera_to_center_distance;
// u_now is in milliseconds, the same wrapping uint32 counter as a_fade_ref_time.x. Integers rather
// than floats because a float32 carries only 24 bits of mantissa: exact to 1ms for the first
// 2^24 ms (4.66 h) of the clock, coarser after that, and hopeless for a wall-clock epoch (~36 h
// per ulp). int32 holds 1ms exactly across its whole +/-24.9 day range, so a caller can feed raw
// epoch milliseconds instead of inventing a session-relative clock.
#ifdef GLOBAL_PLACEMENT_FADE
uniform highp int u_now;
uniform float u_fade_duration;
#endif
#ifdef LEGACY_PLACEMENT_FADE
#pragma mapbox: frame-uniform highp float u_fade_change;
#endif
uniform vec2 u_texsize;
#ifdef PROJECTION_GLOBE_VIEW
uniform vec3 u_up_vector;
#endif
#ifdef RENDER_TEXT_AND_SYMBOL
uniform vec2 u_texsize_icon;
#endif
uniform bool u_is_halo;

#ifdef PROJECTION_GLOBE_VIEW
uniform vec3 u_tile_id;
uniform mat4 u_inv_rot_matrix;
#pragma mapbox: frame-uniform highp vec2 u_merc_center;
uniform vec3 u_camera_forward;
#pragma mapbox: frame-uniform highp float u_zoom_transition;
uniform vec3 u_ecef_origin;
uniform mat4 u_tile_matrix;
// Set when the CPU has already projected a_projected_pos (line labels, variable anchors), including the
// globe-to-mercator blend. A uniform rather than a define so these draws share the globe shader variant.
uniform bool u_projected_pos_on_viewport;
#endif

out vec2 v_tex_a;
#ifdef ICON_TRANSITION
out vec2 v_tex_b;
#endif

out float v_draw_halo;
out vec3 v_gamma_scale_size_fade_opacity;
#ifdef RENDER_TEXT_AND_SYMBOL
out float is_sdf;
out vec2 v_tex_a_icon;
#endif

#ifdef RENDER_SHADOWS
uniform mat4 u_light_matrix_0;
uniform mat4 u_light_matrix_1;

out highp vec4 v_pos_light_view_0;
out highp vec4 v_pos_light_view_1;
out highp float v_depth;
#endif

/// Symbol paint properties header size (in vec4 units).
///
/// Header size is determined by the number of properties and the information we need to
/// store for each property.
#define SPP_HEADER_SIZE_VEC4 4u

/// Paint properties for a symbol layer.
struct SymbolPaintProperties {
    /// Non-premultiplied render fill color.
    vec4 fill_np_color;
    /// Non-premultiplied render halo color.
    vec4 halo_np_color;
    float opacity;
    float halo_width;
    float halo_blur;
    float emissive_strength;
    float occlusion_opacity;
    float z_offset;
    /// Per-feature translate in label-plane (viewport pixel) units, before anchor rotation.
    /// Rotated by u_spp_translate_rotation and added to pos before u_coord_matrix multiply.
    vec2 translate;
};

/// Constant paint properties values shared for all features.
uniform lowp vec4 u_spp_fill_np_color;
uniform lowp vec4 u_spp_halo_np_color;
uniform lowp float u_spp_opacity;
uniform lowp float u_spp_halo_width;
uniform lowp float u_spp_halo_blur;
uniform lowp float u_spp_emissive_strength;
uniform lowp float u_spp_occlusion_opacity;
uniform highp float u_spp_z_offset;
/// [cos(angle), sin(angle)] for translate-anchor rotation; [1,0] = no rotation (viewport anchor).
uniform lowp vec2 u_spp_translate_rotation;

/// Fractional part of the current render zoom used to derive every data-driven property's
/// zoom-interpolation factor from its packed [start, scale] zoom range (see zoomFactor() in _prelude_ubo_properties.glsl).
uniform highp float u_spp_zoom_fraction;

/// Per-feature index used to look up the feature's data-driven paint property block in
/// the u_properties uniform buffer.
in float a_feature_index;

layout(std140) uniform SymbolPaintPropertiesHeaderUniform {
    /// Header contains information about the following:
    /// - Mask for which properties are data-driven (32-bit bitmask, 1 bit per property)
    /// - DZR mask: which properties carry a per-feature zoom range in their own (2-vec4) block
    ///   rather than a 1-vec4 block with no zoom range or a shared range from the header (1 bit
    ///   per property; for color this means DifferentZoomRanges, for translate — which has no
    ///   shared-zoom header slot — this means zoom-dependent at all)
    /// - Size of a data-driven single block (in vec4 units)
    /// - Slot offset of each property within a data-driven block (in vec4 units)
    /// - Shared [start, scale] zoom range for fill/halo color, used when that color's own block doesn't
    ///   carry a per-feature zoom range
    uvec4 header[SPP_HEADER_SIZE_VEC4];
} u_spp_header;

/// Fixed slot offset within the data-driven block, in vec4 units:
/// - 1 vec4 for scalar properties: [min, max, start, scale]
/// - 1 vec4 for translate when not zoom-dependent: [tx, ty, tx, ty]
/// - 2 vec4 for translate when zoom-dependent: [tx_min, ty_min, tx_max, ty_max], [start, scale, pad, pad]
/// - 1 vec4 for color when Independent/SameZoomRange: [minRGBA8, maxRGBA8, pad, pad]
/// - 2 vec4 for color when DifferentZoomRanges: [minRGBA8, maxRGBA8, pad, pad], [start, scale, pad, pad]
layout(std140) uniform SymbolPaintPropertiesUniform {
    /// Buffer contains vec4 aligned data-driven blocks (a single block per feature,
    /// multiple blocks for multiple features). Declared as uints because color slots hold raw
    /// RGBA8 bits, which can be NaN patterns as floats; float slots are read with uintBitsToFloat.
    uvec4 properties[MAX_UBO_SIZE_VEC4];
} u_spp_properties;

layout(std140) uniform SymbolPaintPropertiesIndexUniform {
    /// Maps each feature index to its corresponding data-driven block index within
    /// the u_properties uniform buffer.
    uvec4 block_indices[MAX_UBO_SIZE_VEC4];
} u_spp_index;

/// Symbol paint properties need to be interpolated and passed to the fragment shader.
out lowp float v_opacity;
out lowp vec4 v_fill_np_color;
out lowp vec4 v_halo_np_color;
out lowp float v_halo_width;
out lowp float v_halo_blur;
#ifdef LIGHTING_3D_MODE
out lowp float v_emissive_strength;
#endif

/// Returns the component of a uvec4 at the given index.
///
/// Implemented with explicit swizzles to avoid old Adreno driver bugs with
/// dynamic vector component indexing.
uint uvec4At(uvec4 v, uint index) {
    return (index == 0u) ? v.x :
           (index == 1u) ? v.y :
           (index == 2u) ? v.z : v.w;
}

/// Reads a properties slot that holds floats.
vec4 floatSlot(uint index) {
    return uintBitsToFloat(u_spp_properties.properties[index]);
}

/// Read a data-driven color property: slot 0 always packs [minRGBA8, maxRGBA8, pad, pad]. When
/// dzr (DifferentZoomRanges) is 1, slot 1 packs this feature's own [start, scale, pad, pad];
/// otherwise the shared headerZoom range (from the header, same for every feature) is used.
/// Falls back to the constant uniform when the property isn't data-driven.
/// When dzr == 0u, base + offsetVec4 + dzr re-reads the value slot (always in-bounds). Its color
/// bits may be NaN as floats, so the zoom range is selected rather than mixed.
vec4 readColor(uint base, bool isDataDriven, uint offsetVec4, uint dzr, vec2 headerZoom, vec4 fallbackValue) {
    if (!isDataDriven) return fallbackValue;
    uvec2 value = u_spp_properties.properties[base + offsetVec4].xy;
    vec2 blockZoom = floatSlot(base + offsetVec4 + dzr).xy;
    vec2 zr = dzr != 0u ? blockZoom : headerZoom;
    return mix(unpackRGBA8(value.x), unpackRGBA8(value.y), zoomFactor(zr.x, zr.y, u_spp_zoom_fraction));
}

/// Read a data-driven scalar property: one vec4 slot packing [min, max, start, scale].
/// Falls back to the constant uniform when the property isn't data-driven.
float readScalar(uint base, bool isDataDriven, uint offsetVec4, float fallbackValue) {
    if (!isDataDriven) return fallbackValue;
    vec4 slot = floatSlot(base + offsetVec4);
    return unpack_mix_vec2(slot.xy, zoomFactor(slot.z, slot.w, u_spp_zoom_fraction));
}

/// Read the data-driven translate property: slot 0 packs [tx_min, ty_min, tx_max, ty_max]. When
/// dzr (this property is zoom-dependent) is 1, slot 1 packs this feature's own [start, scale, pad, pad]
/// and the value is zoom-mixed; otherwise (dzr == 0) the value is constant, min == max. Falls back
/// to (0, 0) — translate has no constant-uniform fallback.
/// Branchless zoom-range selection: when dzr == 0u, base + offsetVec4 + dzr harmlessly re-reads
/// the value slot (always in-bounds) and the resulting t == 0.0 picks .xy (== .zw when non-zoom).
vec2 readTranslate(uint base, bool isDataDriven, uint offsetVec4, uint dzr) {
    if (!isDataDriven) return vec2(0.0);
    vec4 value = floatSlot(base + offsetVec4);
    vec2 blockZoom = floatSlot(base + offsetVec4 + dzr).xy;
    float t = zoomFactor(blockZoom.x, blockZoom.y, u_spp_zoom_fraction) * float(dzr);
    return mix(value.xy, value.zw, t);
}

SymbolPaintProperties readSymbolPaintProperties() {
    // Header dword layout: [0][0] = data-driven bitmask, [0][1] = DZR bitmask (one bit per
    // property), [0][2] = block size in vec4 units, [0][3] and onward = per-property slot offsets
    // within the block (in vec4 units). [3] = shared zoom range for fill/halo color.
    uint dataDrivenMask = u_spp_header.header[0][0];
    uint dzrMask        = u_spp_header.header[0][1];
    uint blockSizeVec4  = u_spp_header.header[0][2];

    // DZR (DifferentZoomRanges) bit per property: 1 if this feature's zoom range lives in its own
    // block, 0 if it's shared for all features and read from the header instead.
    uint fillColorDzr = dzrMask & 1u;
    uint haloColorDzr = (dzrMask >> 1u) & 1u;
    vec2 fillColorHeaderZoom = uintBitsToFloat(u_spp_header.header[3].xy);
    vec2 haloColorHeaderZoom = uintBitsToFloat(u_spp_header.header[3].zw);

    uint featureIndex = uint(a_feature_index);
    uvec4 indexSlot = u_spp_index.block_indices[featureIndex / 4u];
    uint base = uvec4At(indexSlot, featureIndex % 4u) * blockSizeVec4;

    SymbolPaintProperties props;
    props.fill_np_color     = readColor(base, (dataDrivenMask & (1u << 0u)) != 0u, u_spp_header.header[0][3], fillColorDzr, fillColorHeaderZoom, u_spp_fill_np_color);
    props.halo_np_color     = readColor(base, (dataDrivenMask & (1u << 1u)) != 0u, u_spp_header.header[1][0], haloColorDzr, haloColorHeaderZoom, u_spp_halo_np_color);
    props.opacity           = readScalar(base, (dataDrivenMask & (1u << 2u)) != 0u, u_spp_header.header[1][1], u_spp_opacity);
    props.halo_width        = readScalar(base, (dataDrivenMask & (1u << 3u)) != 0u, u_spp_header.header[1][2], u_spp_halo_width);
    props.halo_blur         = readScalar(base, (dataDrivenMask & (1u << 4u)) != 0u, u_spp_header.header[1][3], u_spp_halo_blur);
    props.emissive_strength = readScalar(base, (dataDrivenMask & (1u << 5u)) != 0u, u_spp_header.header[2][0], u_spp_emissive_strength);
    props.occlusion_opacity = readScalar(base, (dataDrivenMask & (1u << 6u)) != 0u, u_spp_header.header[2][1], u_spp_occlusion_opacity);
    props.z_offset          = readScalar(base, (dataDrivenMask & (1u << 7u)) != 0u, u_spp_header.header[2][2], u_spp_z_offset);
    uint translateDzr = (dzrMask >> 8u) & 1u;
    props.translate         = readTranslate(base, (dataDrivenMask & (1u << 8u)) != 0u, u_spp_header.header[2][3], translateDzr);
    return props;
}

vec2 unpack_opacity(uint packedOpacity) {
    return vec2(float(packedOpacity / 2u) / 127.0, float(packedOpacity & 1u));
}

#ifdef GLOBAL_PLACEMENT_FADE
// Opacity of a fade at the current time, from its reference time (x) and state (y). Not clamped to [0, 1].
float fade_ref_time_opacity(highp ivec2 fade_ref_time) {
    highp int fade_state = fade_ref_time.y;
    float fade_target = float(fade_state & 1);
    highp uint fade_elapsed_bits = uint(u_now) - uint(fade_ref_time.x);
    float fade_elapsed = float(fade_elapsed_bits);
    if (fade_elapsed_bits >= FADE_TIME_HALF_PERIOD) fade_elapsed -= FADE_TIME_PERIOD;
    bool fade_settled = (fade_state & 2) != 0;
    float fade_t = (fade_settled || u_fade_duration == 0.0) ? 1.0 : fade_elapsed / u_fade_duration;
    return fade_target > 0.5 ? fade_t : 1.0 - fade_t;
}
#endif

void main() {
    // Paint property initializations.
    SymbolPaintProperties paint_properties = readSymbolPaintProperties();
    lowp float opacity = paint_properties.opacity;
    v_opacity = opacity;
    v_fill_np_color = paint_properties.fill_np_color;
    v_halo_np_color = paint_properties.halo_np_color;
    v_halo_width = paint_properties.halo_width;
    v_halo_blur = paint_properties.halo_blur;
#ifdef LIGHTING_3D_MODE
    v_emissive_strength = paint_properties.emissive_strength;
#endif
    lowp float occlusion_opacity = paint_properties.occlusion_opacity;
    highp float z_offset = paint_properties.z_offset;

    vec2 a_pos = vec2(a_pos_offset.xy);
    vec2 a_offset = vec2(a_pos_offset.zw);

    vec2 a_tex = vec2(a_tex_size.xy);
    vec2 a_size = vec2(a_tex_size.zw);

    float a_size_min = floor(a_size[0] * 0.5);
    float a_size_max =  floor(a_size[1] * 0.5);
    float a_apperance = a_size[1] - 2.0 * a_size_max;
    vec2 a_pxoffset = vec2(a_pixeloffset.xy);
    vec2 a_min_font_scale = vec2(a_pixeloffset.zw) / 256.0;

    highp float segment_angle = -a_projected_pos[3];
    float size;

    // When rendering appearances, we use a_size_max to store the size
    if (a_apperance == USING_APPEARANCE) {
        size = a_size_max / 128.0;
    } else if (!u_is_size_zoom_constant && !u_is_size_feature_constant) {
        size = mix(a_size_min, a_size_max, u_size_t) / 128.0;
    } else if (u_is_size_zoom_constant && !u_is_size_feature_constant) {
        size = a_size_min / 128.0;
    } else {
        size = u_size;
    }

    vec2 tile_anchor = a_pos;
    float e = u_elevation_from_sea ? z_offset : z_offset + elevation(tile_anchor);
#ifdef Z_OFFSET
    e += a_auto_z_offset;
#endif

    vec3 h = elevationVector(tile_anchor) * e;

    float globe_occlusion_fade;
    vec3 world_pos;
    vec3 mercator_pos;
    vec3 world_pos_globe;
#ifdef PROJECTION_GLOBE_VIEW
    mercator_pos = mercator_tile_position(u_inv_rot_matrix, tile_anchor, u_tile_id, u_merc_center);
    world_pos_globe = vec3(a_globe_anchor) + h;
    world_pos = mix_globe_mercator(world_pos_globe, mercator_pos, u_zoom_transition);

    vec4 ecef_point = u_tile_matrix * vec4(world_pos, 1.0);
    vec3 origin_to_point = ecef_point.xyz - u_ecef_origin;

    // Occlude symbols that are on the non-visible side of the globe sphere
    globe_occlusion_fade = dot(origin_to_point, u_camera_forward) >= 0.0 ? 0.0 : 1.0;
#else
    world_pos = vec3(tile_anchor, 0) + h;
    globe_occlusion_fade = 1.0;
#endif

    vec4 projected_point = u_matrix * vec4(world_pos, 1);

    highp float camera_to_anchor_distance = projected_point.w;
    // If the label is pitched with the map, layout is done in pitched space,
    // which makes labels in the distance smaller relative to viewport space.
    // We counteract part of that effect by multiplying by the perspective ratio.
    // If the label isn't pitched with the map, we do layout in viewport space,
    // which makes labels in the distance larger relative to the features around
    // them. We counteract part of that effect by dividing by the perspective ratio.
    highp float distance_ratio = u_pitch_with_map ?
        camera_to_anchor_distance / u_camera_to_center_distance :
        u_camera_to_center_distance / camera_to_anchor_distance;
    highp float perspective_ratio = clamp(
        0.5 + 0.5 * distance_ratio,
        0.0, // Prevents oversized near-field symbols in pitched/overzoomed tiles
        1.5);

    size *= perspective_ratio;

    float font_scale = u_is_text ? size / 24.0 : size;

    highp float symbol_rotation = 0.0;
    if (u_rotate_symbol) {
        // Point labels with 'rotation-alignment: map' are horizontal with respect to tile units
        // To figure out that angle in projected space, we draw a short horizontal line in tile
        // space, project it, and measure its angle in projected space.
        vec4 offsetprojected_point;
        vec2 a;
#ifdef PROJECTION_GLOBE_VIEW
        // Use x-axis of the label plane for displacement (x_axis = cross(normal, vec3(0, -1, 0)))
        vec3 displacement = vec3(a_globe_normal.z, 0, -a_globe_normal.x);
        offsetprojected_point = u_matrix * vec4(vec3(a_globe_anchor) + displacement, 1);
        vec4 projected_point_globe = u_matrix * vec4(world_pos_globe, 1);
        a = projected_point_globe.xy / projected_point_globe.w;
#else
        offsetprojected_point = u_matrix * vec4(tile_anchor + vec2(1, 0), 0, 1);
        a = projected_point.xy / projected_point.w;
#endif
        vec2 b = offsetprojected_point.xy / offsetprojected_point.w;

        symbol_rotation = atan((b.y - a.y) / u_aspect_ratio, b.x - a.x);
    }

    vec4 projected_pos;
#ifdef PROJECTION_GLOBE_VIEW
    if (u_projected_pos_on_viewport) {
        projected_pos = u_label_plane_matrix * vec4(a_projected_pos.xyz + h, 1.0);
    } else {
        vec3 proj_pos = mix_globe_mercator(a_projected_pos.xyz, mercator_pos, u_zoom_transition) + h;
        projected_pos = u_label_plane_matrix * vec4(proj_pos, 1.0);
    }
#else
    projected_pos = u_label_plane_matrix * vec4(a_projected_pos.xy, h.z, 1.0);
#endif

    highp float angle_sin = sin(segment_angle + symbol_rotation);
    highp float angle_cos = cos(segment_angle + symbol_rotation);
    mat2 rotation_matrix = mat2(angle_cos, -1.0 * angle_sin, angle_sin, angle_cos);

    float z = 0.0;
    vec2 offset = rotation_matrix * (a_offset / 32.0 * max(a_min_font_scale, font_scale) + a_pxoffset / 16.0);
#ifdef TERRAIN
#ifdef PITCH_WITH_MAP_TERRAIN
    vec4 tile_pos = u_label_plane_matrix_inv * vec4(a_projected_pos.xy + offset, 0.0, 1.0);
    z = elevation(tile_pos.xy);
#endif
#endif

#ifdef Z_OFFSET
    z += u_pitch_with_map ? a_auto_z_offset + z_offset : 0.0;
#else
    z += u_pitch_with_map ? z_offset : 0.0;
#endif

    // Symbols might end up being behind the camera. Move them AWAY.
    float occlusion_fade = globe_occlusion_fade;

    float out_fade_opacity = occlusion_fade;
#ifdef GLOBAL_PLACEMENT_FADE
    out_fade_opacity = clamp(fade_ref_time_opacity(a_fade_ref_time), 0.0, occlusion_fade);
#endif
#ifdef LEGACY_PLACEMENT_FADE
    vec2 fade_opacity = unpack_opacity(a_fade_opacity);
    float fade_change = fade_opacity[1] > 0.5 ? u_fade_change : -u_fade_change;
    out_fade_opacity = max(0.0, min(occlusion_fade, fade_opacity[0] + fade_change));
#endif

#ifdef DEPTH_OCCLUSION
    float depth_occlusion = occlusionFadeMultiSample(projected_point);
    float depth_occlusion_multplier = mix(occlusion_opacity, 1.0, depth_occlusion);
    out_fade_opacity *= depth_occlusion_multplier;
#endif

#ifdef OCCLUSION_QUERIES
    float occlusion_query_opacity = 1.0;
#ifdef GLOBAL_PLACEMENT_FADE
    occlusion_query_opacity = clamp(fade_ref_time_opacity(a_occlusion_fade_ref_time), 0.0, 1.0);
#endif
#ifdef LEGACY_PLACEMENT_FADE
    occlusion_query_opacity = a_occlusion_query_opacity;
#endif
    float occludedFadeMultiplier = mix(occlusion_opacity, 1.0, occlusion_query_opacity);
    out_fade_opacity *= occludedFadeMultiplier;
#endif

#ifdef Z_TEST_OCCLUSION
    out_fade_opacity *= occlusion_opacity;
#endif

    float alpha = opacity * out_fade_opacity;
    float hidden = float(alpha == 0.0 || projected_point.w <= 0.0 || occlusion_fade == 0.0);

    vec3 pos;
#ifdef PROJECTION_GLOBE_VIEW
    // Map aligned labels in globe view are aligned to the surface of the globe
    vec3 xAxis = u_pitch_with_map ? normalize(cross(a_globe_normal, u_up_vector)) : vec3(1, 0, 0);
    vec3 yAxis = u_pitch_with_map ? normalize(cross(a_globe_normal, xAxis)) : vec3(0, 1, 0);

    pos = projected_pos.xyz / projected_pos.w + xAxis * offset.x + yAxis * offset.y;
#else
#ifdef ELEVATED_ROADS
    vec3 xAxis = vec3(a_x_axis.xy, a_x_axis.z * u_normal_scale);
    vec3 yAxis = vec3(a_y_axis.xy, a_y_axis.z * u_normal_scale);

    pos = projected_pos.xyz / projected_pos.w + xAxis * offset.x + yAxis * offset.y;
#else // ELEVATED_ROADS
    pos = vec3(projected_pos.xy / projected_pos.w + offset, z);
#endif // ELEVATED_ROADS
#endif
    gl_Position = mix(u_coord_matrix * vec4(pos, 1.0), AWAY, hidden);

    // Apply per-feature translate (in label-plane / viewport-pixel units).
    // Rotate by u_spp_translate_rotation to handle translate-anchor (identity for viewport anchor).
    // Adding (u_coord_matrix * vec4(rotated_tr, 0, 0)).xy to gl_Position is equivalent to
    // shifting pos.xy by rotated_tr before the u_coord_matrix multiply.
    {
        vec2 tr = paint_properties.translate;
        vec2 rotated_tr = vec2(
            u_spp_translate_rotation.x * tr.x - u_spp_translate_rotation.y * tr.y,
            u_spp_translate_rotation.y * tr.x + u_spp_translate_rotation.x * tr.y
        );
        gl_Position.xy += (u_coord_matrix * vec4(rotated_tr, 0.0, 0.0)).xy;
    }

    float gamma_scale = gl_Position.w;

    // Cast to float is required to fix a rendering error in Swiftshader
    v_draw_halo = (u_is_halo && float(gl_InstanceID) == 0.0) ? 1.0 : 0.0;

    v_gamma_scale_size_fade_opacity = vec3(gamma_scale, size, out_fade_opacity);
    v_tex_a = a_tex / u_texsize;
#ifdef RENDER_TEXT_AND_SYMBOL
    is_sdf = a_size[0] - 2.0 * a_size_min;
    v_tex_a_icon = a_tex / u_texsize_icon;
#endif
#ifdef ICON_TRANSITION
    v_tex_b = vec2(a_texb) / u_texsize;
#endif

#ifdef RENDER_SHADOWS
    vec4 shd_pos = u_inv_matrix * vec4(pos, 1.0);
    vec3 shd_pos0 = shd_pos.xyz;
    vec3 shd_pos1 = shd_pos.xyz;
#ifdef NORMAL_OFFSET
    vec3 shd_pos_offset = shadow_normal_offset(vec3(0.0, 0.0, 1.0));
    shd_pos0 += shd_pos_offset * shadow_normal_offset_multiplier0();
    shd_pos1 += shd_pos_offset * shadow_normal_offset_multiplier1();
#endif
    v_pos_light_view_0 = u_light_matrix_0 * vec4(shd_pos0, 1);
    v_pos_light_view_1 = u_light_matrix_1 * vec4(shd_pos1, 1);
    v_depth = gl_Position.w;
#endif

    // pos is in label-plane space (CPU-projected for line labels), so fog is evaluated at the tile-space anchor.
#ifdef FOG
    v_fog_pos = fog_position(world_pos);
#endif

#ifdef INDICATOR_CUTOUT
    v_z_offset = e;
#else
#ifdef RENDER_SHADOWS
    v_z_offset = e;
#endif
#endif
}
