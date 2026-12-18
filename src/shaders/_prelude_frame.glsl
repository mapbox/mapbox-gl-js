// Frame-scoped uniforms (binding point 0). Both stages; explicit member precisions required.
layout(std140) uniform FrameUniforms {
    highp float u_exaggeration;

    // Symbols
    highp float u_aspect_ratio;
    highp float u_fade_change;

    // Lines
    highp vec2 u_units_to_pixels;

    // Depth occlusion against the depth buffer copy
    highp vec2 u_depth_size_inv;
    highp vec2 u_depth_range_unpack;
    highp float u_occluder_half_size;
    highp float u_occlusion_depth_offset;
    mediump float u_far_z_cutoff;

    // Shadows, only set while the frame renders shadows
    mediump vec3 u_shadow_direction;
    mediump float u_shadow_intensity;
    highp vec3 u_ground_shadow_factor;
    mediump float u_shadow_texel_size;
    mediump vec2 u_fade_range;

    // Globe camera, only read while drawing in globe view
    highp mat4 u_proj_matrix;
    highp mat4 u_merc_matrix;
    highp vec3 u_up_dir;
    highp float u_zoom_transition;
    highp float u_height_lift;
    highp vec2 u_merc_center;

    // Fog and globe silhouette (frustum corner directions).
    mediump vec4 u_fog_color;
    mediump vec2 u_fog_range;
    mediump float u_fog_horizon_blend;
    mediump vec2 u_fog_vertical_limit;
    highp vec2 u_viewport;
    highp vec3 u_frustum_tl;
    highp float u_globe_radius;
    highp vec3 u_frustum_tr;
    highp vec3 u_frustum_br;
    highp int u_is_globe;
    highp vec3 u_frustum_bl;
    highp vec3 u_globe_pos;
};
