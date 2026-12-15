/// Maximum size of UBO (uniform buffer object).
///
/// Specs guarantees a minimum of 16KB, but some devices support larger UBOs,
/// and this value can be set at runtime based on device capabilities.
#ifndef MAX_UBO_SIZE_VEC4
#define MAX_UBO_SIZE_VEC4 1024u
#endif

/// Zoom-interpolation factor from a property's stored zoom range. The CPU stores the range
/// [zm, zM] as [start, scale] = [zm, 1 / (zM - zm)] (see _computeZoomRange in
/// paint_property_binder_ubo.ts and encodeZoomRange in GL Native), so this needs no
/// division or branch; a step (zm == zM) is stored as a ramp of 1/1024 zoom levels ending at zm.
/// Clamped to [0, 1]: unlike the old per-frame floor(renderZoom) fraction, zoomFraction is now the
/// offset from the bucket's own (fixed) floor zoom, so it isn't bounded to [0, 1) by
/// construction — a tile can keep rendering many zoom levels away from where its bucket was built
/// (overscaling).
float zoomFactor(float start, float scale, float zoomFraction) {
    return clamp((zoomFraction - start) * scale, 0.0, 1.0);
}

/// Unpacks a color stored as RGBA8 bits, red in the low byte. Color slots of the properties
/// buffers are read as uints because these bits can be NaN patterns as floats.
vec4 unpackRGBA8(uint bits) {
    return vec4((uvec4(bits) >> uvec4(0u, 8u, 16u, 24u)) & 255u) / 255.0;
}
