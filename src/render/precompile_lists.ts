// Generated from cold loads; do not edit.
import type {ProgramSteps} from './precompile_step_costs';

export type PrecompileZoomGroup = {name: string; min: number; max: number};
export type PrecompileListEntry = {key: string; steps: ProgramSteps};
export type PrecompileList = {idleWindow: number; entries: Array<PrecompileListEntry>};
export type PrecompileStyleLists = {defaultZoom: number; zoomGroups: Array<PrecompileZoomGroup>; lists: Record<string, PrecompileList>};

const STANDARD: Record<string, PrecompileList> = {
    flat: {idleWindow: 888, entries: [
        {key: 'clippingMask', steps: [4, 4, 2]},
        {key: 'background/LIGHTING_3D_MODE', steps: [9, 15, 2]},
        {key: 'fill//u_fill-bridge-guard-rail-color/u_fill-opacity/u_fill-pattern/u_fill-tunnel-structure-color/u_fill-z-offset/z_fill-color/z_fill-outline-color/LIGHTING_3D_MODE', steps: [13, 20, 3]},
        {key: 'fill//u_fill-bridge-guard-rail-color/u_fill-color/u_fill-opacity/u_fill-outline-color/u_fill-pattern/u_fill-tunnel-structure-color/u_fill-z-offset/LIGHTING_3D_MODE', steps: [14, 12, 2]},
        {key: 'fill//a_fill-color/a_fill-outline-color/u_fill-bridge-guard-rail-color/u_fill-opacity/u_fill-pattern/u_fill-tunnel-structure-color/u_fill-z-offset/LIGHTING_3D_MODE', steps: [7, 5, 2]},
        {key: 'fill//a_fill-color/a_fill-outline-color/u_fill-bridge-guard-rail-color/u_fill-pattern/u_fill-tunnel-structure-color/u_fill-z-offset/z_fill-opacity/LIGHTING_3D_MODE', steps: [13, 20, 2]},
        {key: 'line/LIGHTING_3D_MODE/MAX_UBO_SIZE_VEC4/ELEVATED', steps: [100, 196, 164]},
        {key: 'groundShadow/RENDER_SHADOWS', steps: [35, 14, 4]},
        {key: 'symbol/LIGHTING_3D_MODE/Z_OFFSET/LEGACY_PLACEMENT_FADE/MAX_UBO_SIZE_VEC4', steps: [35, 183, 3]},
    ]},
    globe: {idleWindow: 1214, entries: [
        {key: 'clippingMask', steps: [4, 4, 2]},
        {key: 'stars', steps: [10, 13, 2]},
        {key: 'globeAtmosphere/FOG/PROJECTION_GLOBE_VIEW/FOG', steps: [64, 14, 3]},
        {key: 'globeAtmosphere/FOG/PROJECTION_GLOBE_VIEW/FOG/ALPHA_PASS', steps: [65, 5, 3]},
        {key: 'background/USE_MRT1', steps: [9, 9, 2]},
        {key: 'globeRaster/LIGHTING_3D_MODE/LIGHTING_3D_ALPHA_EMISSIVENESS/TERRAIN/FOG/PROJECTION_GLOBE_VIEW', steps: [54, 79, 4]},
        {key: 'globeRaster/LIGHTING_3D_MODE/LIGHTING_3D_ALPHA_EMISSIVENESS/TERRAIN/FOG/GLOBE_POLES/PROJECTION_GLOBE_VIEW', steps: [11, 37, 4]},
        {key: 'fill//a_fill-color/a_fill-outline-color/u_fill-bridge-guard-rail-color/u_fill-opacity/u_fill-pattern/u_fill-tunnel-structure-color/u_fill-z-offset/USE_MRT1', steps: [11, 19, 3]},
        {key: 'fill//u_fill-bridge-guard-rail-color/u_fill-color/u_fill-opacity/u_fill-outline-color/u_fill-pattern/u_fill-tunnel-structure-color/u_fill-z-offset/USE_MRT1', steps: [10, 13, 3]},
        {key: 'fill//u_fill-bridge-guard-rail-color/u_fill-opacity/u_fill-pattern/u_fill-tunnel-structure-color/u_fill-z-offset/z_fill-color/z_fill-outline-color/USE_MRT1', steps: [6, 6, 2]},
        {key: 'line/RENDER_TO_TEXTURE/MAX_UBO_SIZE_VEC4/USE_MRT1', steps: [94, 140, 110]},
        {key: 'symbol/LIGHTING_3D_MODE/TERRAIN/PROJECTION_GLOBE_VIEW/Z_OFFSET/LEGACY_PLACEMENT_FADE/MAX_UBO_SIZE_VEC4', steps: [36, 289, 6]},
    ]},
    terrain: {idleWindow: 877, entries: [
        {key: 'clippingMask', steps: [4, 4, 1]},
        {key: 'background/LIGHTING_3D_MODE', steps: [9, 14, 2]},
        {key: 'background/USE_MRT1', steps: [9, 9, 2]},
        {key: 'terrainRaster/LIGHTING_3D_MODE/LIGHTING_3D_ALPHA_EMISSIVENESS/TERRAIN', steps: [22, 26, 3]},
        {key: 'fill//a_fill-color/a_fill-outline-color/u_fill-bridge-guard-rail-color/u_fill-opacity/u_fill-pattern/u_fill-tunnel-structure-color/u_fill-z-offset/USE_MRT1', steps: [11, 19, 3]},
        {key: 'fill//u_fill-bridge-guard-rail-color/u_fill-color/u_fill-opacity/u_fill-outline-color/u_fill-pattern/u_fill-tunnel-structure-color/u_fill-z-offset/USE_MRT1', steps: [11, 14, 2]},
        {key: 'fill//a_fill-color/a_fill-outline-color/u_fill-bridge-guard-rail-color/u_fill-pattern/u_fill-tunnel-structure-color/u_fill-z-offset/z_fill-opacity/USE_MRT1', steps: [10, 20, 2]},
        {key: 'line/RENDER_TO_TEXTURE/MAX_UBO_SIZE_VEC4/USE_MRT1', steps: [96, 131, 108]},
        {key: 'fill//u_fill-bridge-guard-rail-color/u_fill-opacity/u_fill-pattern/u_fill-tunnel-structure-color/u_fill-z-offset/z_fill-color/z_fill-outline-color/USE_MRT1', steps: [6, 6, 4]},
        {key: 'symbol/LIGHTING_3D_MODE/TERRAIN/Z_OFFSET/LEGACY_PLACEMENT_FADE/MAX_UBO_SIZE_VEC4', steps: [35, 214, 4]},
    ]},
    landmarks: {idleWindow: 889, entries: [
        {key: 'clippingMask', steps: [4, 4, 2]},
        {key: 'background/LIGHTING_3D_MODE', steps: [8, 14, 2]},
        {key: 'fill//a_fill-color/a_fill-outline-color/u_fill-bridge-guard-rail-color/u_fill-opacity/u_fill-pattern/u_fill-tunnel-structure-color/u_fill-z-offset/LIGHTING_3D_MODE', steps: [13, 19, 2]},
        {key: 'fill//a_fill-color/a_fill-outline-color/u_fill-bridge-guard-rail-color/u_fill-pattern/u_fill-tunnel-structure-color/u_fill-z-offset/z_fill-opacity/LIGHTING_3D_MODE', steps: [14, 20, 3]},
        {key: 'fill//u_fill-bridge-guard-rail-color/u_fill-color/u_fill-opacity/u_fill-outline-color/u_fill-pattern/u_fill-tunnel-structure-color/u_fill-z-offset/LIGHTING_3D_MODE', steps: [12, 13, 3]},
        {key: 'groundShadow/RENDER_SHADOWS/NORMAL_OFFSET', steps: [35, 13, 3]},
        {key: 'line/LIGHTING_3D_MODE/MAX_UBO_SIZE_VEC4/ELEVATED', steps: [99, 196, 164]},
        {key: 'modelDepth', steps: [7, 10, 4]},
        {key: 'circle//u_circle-blur/u_circle-color/u_circle-opacity/u_circle-radius/u_circle-stroke-color/u_circle-stroke-opacity/u_circle-stroke-width/LIGHTING_3D_MODE/PITCH_WITH_MAP/SCALE_WITH_MAP', steps: [27, 20, 3]},
        {key: 'model/LIGHTING_3D_MODE/HAS_TEXTURE_u_occlusionTexture/HAS_ATTRIBUTE_a_uv_2f/HAS_ATTRIBUTE_a_normal_4n/HAS_ATTRIBUTE_a_feature/UNPREMULT_TEXTURE_IN_SHADER/RENDER_SHADOWS/NORMAL_OFFSET/SHADOWS_SINGLE_CASCADE/OCCLUSION_TEXTURE_TRANSFORM', steps: [105, 67, 53]},
        {key: 'model/LIGHTING_3D_MODE/HAS_ATTRIBUTE_a_color_4f/HAS_ATTRIBUTE_a_feature/RENDER_SHADOWS/SHADOWS_SINGLE_CASCADE', steps: [139, 57, 44]},
        {key: 'symbol/LIGHTING_3D_MODE/Z_OFFSET/LEGACY_PLACEMENT_FADE/MAX_UBO_SIZE_VEC4', steps: [35, 179, 4]},
        {key: 'model/LIGHTING_3D_MODE/HAS_TEXTURE_u_occlusionTexture/HAS_ATTRIBUTE_a_normal_4n/HAS_ATTRIBUTE_a_feature/UNPREMULT_TEXTURE_IN_SHADER/RENDER_SHADOWS/NORMAL_OFFSET/SHADOWS_SINGLE_CASCADE/OCCLUSION_TEXTURE_TRANSFORM', steps: [96, 68, 53]},
    ]},
    threeD: {idleWindow: 881, entries: [
        {key: 'clippingMask', steps: [4, 4, 1]},
        {key: 'background/LIGHTING_3D_MODE', steps: [9, 14, 2]},
        {key: 'fillExtrusionDepth//a_fill-extrusion-base/a_fill-extrusion-color/a_fill-extrusion-emissive-strength/a_fill-extrusion-flood-light-wall-radius/a_fill-extrusion-height/u_fill-extrusion-line-width/u_fill-extrusion-pattern/HAS_CENTROID', steps: [7, 25, 2]},
        {key: 'fillExtrusion//a_fill-extrusion-base/a_fill-extrusion-color/a_fill-extrusion-emissive-strength/a_fill-extrusion-flood-light-wall-radius/a_fill-extrusion-height/u_fill-extrusion-line-width/u_fill-extrusion-pattern/LIGHTING_3D_MODE/FAUX_AO/HAS_CENTROID/RENDER_SHADOWS/NORMAL_OFFSET/SHADOWS_SINGLE_CASCADE', steps: [54, 77, 53]},
        {key: 'fillExtrusionGroundEffect//a_fill-extrusion-flood-light-ground-radius/SDF_SUBPASS/HAS_CENTROID', steps: [17, 30, 4]},
        {key: 'groundShadow/RENDER_SHADOWS', steps: [33, 13, 3]},
        {key: 'fillExtrusionGroundEffect//a_fill-extrusion-flood-light-ground-radius/HAS_CENTROID', steps: [9, 27, 3]},
        {key: 'fill//a_fill-color/a_fill-outline-color/u_fill-bridge-guard-rail-color/u_fill-pattern/u_fill-tunnel-structure-color/u_fill-z-offset/z_fill-opacity/LIGHTING_3D_MODE', steps: [13, 20, 3]},
        {key: 'fill//u_fill-bridge-guard-rail-color/u_fill-color/u_fill-opacity/u_fill-outline-color/u_fill-pattern/u_fill-tunnel-structure-color/u_fill-z-offset/LIGHTING_3D_MODE', steps: [13, 12, 3]},
        {key: 'fill//a_fill-color/a_fill-outline-color/u_fill-bridge-guard-rail-color/u_fill-opacity/u_fill-pattern/u_fill-tunnel-structure-color/u_fill-z-offset/LIGHTING_3D_MODE', steps: [13, 19, 3]},
        {key: 'line/LIGHTING_3D_MODE/MAX_UBO_SIZE_VEC4/ELEVATED', steps: [98, 203, 168]},
        {key: 'circle//u_circle-blur/u_circle-color/u_circle-opacity/u_circle-radius/u_circle-stroke-color/u_circle-stroke-opacity/u_circle-stroke-width/LIGHTING_3D_MODE/PITCH_WITH_MAP/SCALE_WITH_MAP', steps: [26, 20, 4]},
        {key: 'groundShadow/RENDER_SHADOWS/NORMAL_OFFSET', steps: [7, 5, 3]},
        {key: 'modelDepth/MODEL_POSITION_ON_GPU', steps: [4, 18, 2]},
        {key: 'modelDepth', steps: [4, 9, 2]},
        {key: 'modelDepth/MODEL_POSITION_ON_GPU/INSTANCED_ARRAYS', steps: [4, 19, 2]},
        {key: 'model/LIGHTING_3D_MODE/MODEL_POSITION_ON_GPU/HAS_ATTRIBUTE_a_color_3f/HAS_ATTRIBUTE_a_normal_4n/UNPREMULT_TEXTURE_IN_SHADER/RENDER_SHADOWS/NORMAL_OFFSET', steps: [115, 57, 48]},
        {key: 'model/LIGHTING_3D_MODE/HAS_TEXTURE_u_occlusionTexture/HAS_ATTRIBUTE_a_uv_2f/HAS_ATTRIBUTE_a_normal_4n/HAS_ATTRIBUTE_a_feature/UNPREMULT_TEXTURE_IN_SHADER/RENDER_SHADOWS/NORMAL_OFFSET/SHADOWS_SINGLE_CASCADE/OCCLUSION_TEXTURE_TRANSFORM', steps: [104, 69, 52]},
        {key: 'model/LIGHTING_3D_MODE/HAS_ATTRIBUTE_a_color_4f/HAS_ATTRIBUTE_a_feature/RENDER_SHADOWS/SHADOWS_SINGLE_CASCADE', steps: [140, 63, 45]},
        {key: 'model/LIGHTING_3D_MODE/MODEL_POSITION_ON_GPU/INSTANCED_ARRAYS/HAS_ATTRIBUTE_a_color_3f/HAS_ATTRIBUTE_a_normal_4n/UNPREMULT_TEXTURE_IN_SHADER/RENDER_SHADOWS/NORMAL_OFFSET', steps: [17, 58, 52]},
        {key: 'symbol/LIGHTING_3D_MODE/Z_OFFSET/LEGACY_PLACEMENT_FADE/MAX_UBO_SIZE_VEC4', steps: [36, 193, 7]},
    ]},
};

const CLASSIC: Record<string, PrecompileList> = {
    globe: {idleWindow: 668, entries: [
        {key: 'clippingMask', steps: [4, 4, 2]},
        {key: 'globeAtmosphere/FOG/PROJECTION_GLOBE_VIEW/FOG', steps: [63, 14, 3]},
        {key: 'globeAtmosphere/FOG/PROJECTION_GLOBE_VIEW/FOG/ALPHA_PASS', steps: [59, 6, 4]},
        {key: 'background', steps: [8, 10, 2]},
        {key: 'globeRaster/FOG/PROJECTION_GLOBE_VIEW', steps: [45, 54, 3]},
        {key: 'globeRaster/FOG/GLOBE_POLES/PROJECTION_GLOBE_VIEW', steps: [9, 20, 4]},
        {key: 'fill//u_fill-bridge-guard-rail-color/u_fill-color/u_fill-opacity/u_fill-outline-color/u_fill-pattern/u_fill-tunnel-structure-color/u_fill-z-offset', steps: [9, 12, 2]},
        {key: 'fillOutline//u_fill-bridge-guard-rail-color/u_fill-color/u_fill-opacity/u_fill-outline-color/u_fill-pattern/u_fill-tunnel-structure-color/u_fill-z-offset', steps: [12, 14, 3]},
        {key: 'line/RENDER_TO_TEXTURE/MAX_UBO_SIZE_VEC4', steps: [91, 131, 102]},
        {key: 'symbol/PROJECTION_GLOBE_VIEW/Z_OFFSET/LEGACY_PLACEMENT_FADE/MAX_UBO_SIZE_VEC4', steps: [31, 258, 6]},
    ]},
    flat: {idleWindow: 348, entries: [
        {key: 'clippingMask', steps: [4, 4, 2]},
        {key: 'background', steps: [8, 9, 2]},
        {key: 'fill//u_fill-bridge-guard-rail-color/u_fill-color/u_fill-opacity/u_fill-outline-color/u_fill-pattern/u_fill-tunnel-structure-color/u_fill-z-offset', steps: [9, 12, 2]},
        {key: 'fillOutline//u_fill-bridge-guard-rail-color/u_fill-color/u_fill-opacity/u_fill-outline-color/u_fill-pattern/u_fill-tunnel-structure-color/u_fill-z-offset', steps: [12, 14, 2]},
        {key: 'line/MAX_UBO_SIZE_VEC4/ELEVATED', steps: [93, 199, 157]},
        {key: 'symbol/Z_OFFSET/LEGACY_PLACEMENT_FADE/MAX_UBO_SIZE_VEC4', steps: [30, 173, 5]},
    ]},
};

export const PRECOMPILE_LISTS: Record<string, PrecompileStyleLists> = {
    'mapbox://styles/mapbox/standard': {defaultZoom: 1.5, zoomGroups: [{name: 'flat', min: 6, max: 6}, {name: 'flat', min: 13.7, max: 14.2}, {name: 'globe', min: 0, max: 6}, {name: 'terrain', min: 6, max: 13.7}, {name: 'landmarks', min: 15, max: 15}, {name: 'landmarks', min: 14.2, max: 15}, {name: 'threeD', min: 15, max: 100}], lists: STANDARD},
    'mapbox://styles/mapbox/streets-v12': {defaultZoom: 2, zoomGroups: [{name: 'globe', min: 0, max: 6}, {name: 'flat', min: 6, max: 100}], lists: CLASSIC},
    'mapbox://styles/mapbox/light-v11': {defaultZoom: 11, zoomGroups: [{name: 'globe', min: 0, max: 6}, {name: 'flat', min: 6, max: 100}], lists: CLASSIC},
    'mapbox://styles/mapbox/dark-v11': {defaultZoom: 11, zoomGroups: [{name: 'globe', min: 0, max: 6}, {name: 'flat', min: 6, max: 100}], lists: CLASSIC},
    'mapbox://styles/mapbox/streets-v11': {defaultZoom: 3, zoomGroups: [{name: 'flat', min: 0, max: 100}], lists: CLASSIC},
};
