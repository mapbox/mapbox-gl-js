// Generated from cold loads; do not edit.
import type {ProgramSteps} from './precompile_step_costs';

export type PrecompileZoomGroup = {name: string; min: number; max: number};
export type PrecompileListEntry = {key: string; steps: ProgramSteps};
export type PrecompileList = {idleWindow: number; entries: Array<PrecompileListEntry>};
export type PrecompileStyleLists = {defaultZoom: number; zoomGroups: Array<PrecompileZoomGroup>; lists: Record<string, PrecompileList>};

const STANDARD: Record<string, PrecompileList> = {
    flat: {idleWindow: 896, entries: [
        {key: 'clippingMask', steps: [6, 4, 1]},
        {key: 'background/LIGHTING_3D_MODE', steps: [9, 15, 2]},
        {key: 'fill//u_fill-bridge-guard-rail-color/u_fill-opacity/u_fill-pattern/u_fill-tunnel-structure-color/u_fill-z-offset/z_fill-color/z_fill-outline-color/LIGHTING_3D_MODE', steps: [13, 19, 2]},
        {key: 'fill//u_fill-bridge-guard-rail-color/u_fill-color/u_fill-opacity/u_fill-outline-color/u_fill-pattern/u_fill-tunnel-structure-color/u_fill-z-offset/LIGHTING_3D_MODE', steps: [13, 13, 2]},
        {key: 'fill//a_fill-color/a_fill-outline-color/u_fill-bridge-guard-rail-color/u_fill-opacity/u_fill-pattern/u_fill-tunnel-structure-color/u_fill-z-offset/LIGHTING_3D_MODE', steps: [7, 6, 2]},
        {key: 'fill//a_fill-color/a_fill-outline-color/u_fill-bridge-guard-rail-color/u_fill-pattern/u_fill-tunnel-structure-color/u_fill-z-offset/z_fill-opacity/LIGHTING_3D_MODE', steps: [13, 20, 3]},
        {key: 'line/LIGHTING_3D_MODE/MAX_UBO_SIZE_VEC4/ELEVATED', steps: [108, 195, 166]},
        {key: 'groundShadow/RENDER_SHADOWS', steps: [34, 13, 4]},
        {key: 'symbol/LIGHTING_3D_MODE/Z_OFFSET/LEGACY_PLACEMENT_FADE/MAX_UBO_SIZE_VEC4', steps: [35, 182, 3]},
    ]},
    globe: {idleWindow: 1221, entries: [
        {key: 'clippingMask', steps: [4, 4, 2]},
        {key: 'stars', steps: [10, 13, 2]},
        {key: 'globeAtmosphere/FOG/PROJECTION_GLOBE_VIEW/FOG', steps: [63, 14, 3]},
        {key: 'globeAtmosphere/FOG/PROJECTION_GLOBE_VIEW/FOG/ALPHA_PASS', steps: [59, 6, 3]},
        {key: 'background/USE_MRT1', steps: [9, 10, 2]},
        {key: 'globeRaster/LIGHTING_3D_MODE/LIGHTING_3D_ALPHA_EMISSIVENESS/TERRAIN/FOG/PROJECTION_GLOBE_VIEW', steps: [60, 79, 4]},
        {key: 'globeRaster/LIGHTING_3D_MODE/LIGHTING_3D_ALPHA_EMISSIVENESS/TERRAIN/FOG/GLOBE_POLES/PROJECTION_GLOBE_VIEW', steps: [11, 38, 4]},
        {key: 'fill//u_fill-bridge-guard-rail-color/u_fill-color/u_fill-opacity/u_fill-outline-color/u_fill-pattern/u_fill-tunnel-structure-color/u_fill-z-offset/USE_MRT1', steps: [10, 12, 3]},
        {key: 'fill//a_fill-color/a_fill-outline-color/u_fill-bridge-guard-rail-color/u_fill-opacity/u_fill-pattern/u_fill-tunnel-structure-color/u_fill-z-offset/USE_MRT1', steps: [11, 18, 3]},
        {key: 'fill//u_fill-bridge-guard-rail-color/u_fill-opacity/u_fill-pattern/u_fill-tunnel-structure-color/u_fill-z-offset/z_fill-color/z_fill-outline-color/USE_MRT1', steps: [6, 5, 3]},
        {key: 'line/RENDER_TO_TEXTURE/MAX_UBO_SIZE_VEC4/USE_MRT1', steps: [94, 130, 118]},
        {key: 'symbol/LIGHTING_3D_MODE/TERRAIN/PROJECTION_GLOBE_VIEW/Z_OFFSET/LEGACY_PLACEMENT_FADE/MAX_UBO_SIZE_VEC4', steps: [35, 288, 6]},
    ]},
    terrain: {idleWindow: 891, entries: [
        {key: 'clippingMask', steps: [5, 4, 2]},
        {key: 'background/LIGHTING_3D_MODE', steps: [9, 15, 2]},
        {key: 'background/USE_MRT1', steps: [9, 9, 2]},
        {key: 'terrainRaster/LIGHTING_3D_MODE/LIGHTING_3D_ALPHA_EMISSIVENESS/TERRAIN', steps: [21, 26, 3]},
        {key: 'fill//a_fill-color/a_fill-outline-color/u_fill-bridge-guard-rail-color/u_fill-opacity/u_fill-pattern/u_fill-tunnel-structure-color/u_fill-z-offset/USE_MRT1', steps: [11, 19, 3]},
        {key: 'fill//u_fill-bridge-guard-rail-color/u_fill-color/u_fill-opacity/u_fill-outline-color/u_fill-pattern/u_fill-tunnel-structure-color/u_fill-z-offset/USE_MRT1', steps: [10, 13, 3]},
        {key: 'fill//a_fill-color/a_fill-outline-color/u_fill-bridge-guard-rail-color/u_fill-pattern/u_fill-tunnel-structure-color/u_fill-z-offset/z_fill-opacity/USE_MRT1', steps: [11, 20, 3]},
        {key: 'line/RENDER_TO_TEXTURE/MAX_UBO_SIZE_VEC4/USE_MRT1', steps: [102, 131, 107]},
        {key: 'fill//u_fill-bridge-guard-rail-color/u_fill-opacity/u_fill-pattern/u_fill-tunnel-structure-color/u_fill-z-offset/z_fill-color/z_fill-outline-color/USE_MRT1', steps: [5, 6, 3]},
        {key: 'symbol/LIGHTING_3D_MODE/TERRAIN/Z_OFFSET/LEGACY_PLACEMENT_FADE/MAX_UBO_SIZE_VEC4', steps: [34, 210, 3]},
    ]},
    landmarks: {idleWindow: 899, entries: [
        {key: 'clippingMask', steps: [4, 5, 2]},
        {key: 'background/LIGHTING_3D_MODE', steps: [9, 14, 2]},
        {key: 'fill//a_fill-color/a_fill-outline-color/u_fill-bridge-guard-rail-color/u_fill-pattern/u_fill-tunnel-structure-color/u_fill-z-offset/z_fill-opacity/LIGHTING_3D_MODE', steps: [13, 20, 3]},
        {key: 'fill//a_fill-color/a_fill-outline-color/u_fill-bridge-guard-rail-color/u_fill-opacity/u_fill-pattern/u_fill-tunnel-structure-color/u_fill-z-offset/LIGHTING_3D_MODE', steps: [13, 19, 3]},
        {key: 'fill//u_fill-bridge-guard-rail-color/u_fill-color/u_fill-opacity/u_fill-outline-color/u_fill-pattern/u_fill-tunnel-structure-color/u_fill-z-offset/LIGHTING_3D_MODE', steps: [13, 12, 3]},
        {key: 'groundShadow/RENDER_SHADOWS/NORMAL_OFFSET', steps: [33, 13, 3]},
        {key: 'line/LIGHTING_3D_MODE/MAX_UBO_SIZE_VEC4/ELEVATED', steps: [99, 195, 168]},
        {key: 'modelDepth', steps: [7, 9, 3]},
        {key: 'modelDepthPrepass/HAS_ATTRIBUTE_a_uv_2f/HAS_ATTRIBUTE_a_normal_4n/HAS_ATTRIBUTE_a_feature/UNPREMULT_TEXTURE_IN_SHADER/RENDER_SHADOWS/NORMAL_OFFSET', steps: [7, 66, 19]},
        {key: 'circle//u_circle-blur/u_circle-color/u_circle-opacity/u_circle-radius/u_circle-stroke-color/u_circle-stroke-opacity/u_circle-stroke-width/LIGHTING_3D_MODE/PITCH_WITH_MAP/SCALE_WITH_MAP', steps: [27, 21, 3]},
        {key: 'model/LIGHTING_3D_MODE/HAS_TEXTURE_u_occlusionTexture/HAS_ATTRIBUTE_a_uv_2f/HAS_ATTRIBUTE_a_normal_4n/HAS_ATTRIBUTE_a_feature/UNPREMULT_TEXTURE_IN_SHADER/RENDER_SHADOWS/NORMAL_OFFSET/SHADOWS_SINGLE_CASCADE/OCCLUSION_TEXTURE_TRANSFORM', steps: [104, 8, 52]},
        {key: 'model/LIGHTING_3D_MODE/HAS_ATTRIBUTE_a_color_4f/HAS_ATTRIBUTE_a_feature/RENDER_SHADOWS/SHADOWS_SINGLE_CASCADE', steps: [147, 59, 44]},
        {key: 'symbol/LIGHTING_3D_MODE/Z_OFFSET/LEGACY_PLACEMENT_FADE/MAX_UBO_SIZE_VEC4', steps: [35, 180, 4]},
        {key: 'model/LIGHTING_3D_MODE/HAS_TEXTURE_u_occlusionTexture/HAS_ATTRIBUTE_a_normal_4n/HAS_ATTRIBUTE_a_feature/UNPREMULT_TEXTURE_IN_SHADER/RENDER_SHADOWS/NORMAL_OFFSET/SHADOWS_SINGLE_CASCADE/OCCLUSION_TEXTURE_TRANSFORM', steps: [97, 72, 53]},
        {key: 'modelDepthPrepass/HAS_ATTRIBUTE_a_normal_4n/HAS_ATTRIBUTE_a_feature/UNPREMULT_TEXTURE_IN_SHADER/RENDER_SHADOWS/NORMAL_OFFSET', steps: [7, 9, 21]},
    ]},
    threeD: {idleWindow: 891, entries: [
        {key: 'clippingMask', steps: [4, 5, 2]},
        {key: 'background/LIGHTING_3D_MODE', steps: [9, 15, 3]},
        {key: 'fillExtrusionDepth//a_fill-extrusion-base/a_fill-extrusion-color/a_fill-extrusion-emissive-strength/a_fill-extrusion-flood-light-wall-radius/a_fill-extrusion-height/u_fill-extrusion-line-width/u_fill-extrusion-pattern/HAS_CENTROID', steps: [7, 25, 2]},
        {key: 'fillExtrusion//a_fill-extrusion-base/a_fill-extrusion-color/a_fill-extrusion-emissive-strength/a_fill-extrusion-flood-light-wall-radius/a_fill-extrusion-height/u_fill-extrusion-line-width/u_fill-extrusion-pattern/LIGHTING_3D_MODE/FAUX_AO/HAS_CENTROID/RENDER_SHADOWS/NORMAL_OFFSET/SHADOWS_SINGLE_CASCADE', steps: [53, 73, 53]},
        {key: 'groundShadow/RENDER_SHADOWS', steps: [33, 13, 4]},
        {key: 'fillExtrusionGroundEffect//a_fill-extrusion-flood-light-ground-radius/SDF_SUBPASS/HAS_CENTROID', steps: [16, 30, 3]},
        {key: 'fillExtrusionGroundEffect//a_fill-extrusion-flood-light-ground-radius/HAS_CENTROID', steps: [9, 26, 3]},
        {key: 'fill//a_fill-color/a_fill-outline-color/u_fill-bridge-guard-rail-color/u_fill-pattern/u_fill-tunnel-structure-color/u_fill-z-offset/z_fill-opacity/LIGHTING_3D_MODE', steps: [13, 20, 3]},
        {key: 'fill//u_fill-bridge-guard-rail-color/u_fill-color/u_fill-opacity/u_fill-outline-color/u_fill-pattern/u_fill-tunnel-structure-color/u_fill-z-offset/LIGHTING_3D_MODE', steps: [13, 12, 2]},
        {key: 'fill//a_fill-color/a_fill-outline-color/u_fill-bridge-guard-rail-color/u_fill-opacity/u_fill-pattern/u_fill-tunnel-structure-color/u_fill-z-offset/LIGHTING_3D_MODE', steps: [13, 19, 3]},
        {key: 'line/LIGHTING_3D_MODE/MAX_UBO_SIZE_VEC4/ELEVATED', steps: [105, 197, 167]},
        {key: 'circle//u_circle-blur/u_circle-color/u_circle-opacity/u_circle-radius/u_circle-stroke-color/u_circle-stroke-opacity/u_circle-stroke-width/LIGHTING_3D_MODE/PITCH_WITH_MAP/SCALE_WITH_MAP', steps: [27, 20, 4]},
        {key: 'groundShadow/RENDER_SHADOWS/NORMAL_OFFSET', steps: [7, 5, 3]},
        {key: 'modelDepth', steps: [4, 9, 2]},
        {key: 'modelDepth/MODEL_POSITION_ON_GPU', steps: [3, 18, 2]},
        {key: 'modelDepth/MODEL_POSITION_ON_GPU/INSTANCED_ARRAYS', steps: [4, 21, 2]},
        {key: 'model/LIGHTING_3D_MODE/MODEL_POSITION_ON_GPU/HAS_ATTRIBUTE_a_color_3f/HAS_ATTRIBUTE_a_normal_4n/UNPREMULT_TEXTURE_IN_SHADER/RENDER_SHADOWS/NORMAL_OFFSET', steps: [107, 56, 49]},
        {key: 'model/LIGHTING_3D_MODE/HAS_TEXTURE_u_occlusionTexture/HAS_ATTRIBUTE_a_uv_2f/HAS_ATTRIBUTE_a_normal_4n/HAS_ATTRIBUTE_a_feature/UNPREMULT_TEXTURE_IN_SHADER/RENDER_SHADOWS/NORMAL_OFFSET/SHADOWS_SINGLE_CASCADE/OCCLUSION_TEXTURE_TRANSFORM', steps: [103, 69, 53]},
        {key: 'model/LIGHTING_3D_MODE/MODEL_POSITION_ON_GPU/INSTANCED_ARRAYS/HAS_ATTRIBUTE_a_color_3f/HAS_ATTRIBUTE_a_normal_4n/UNPREMULT_TEXTURE_IN_SHADER/RENDER_SHADOWS/NORMAL_OFFSET', steps: [18, 60, 51]},
        {key: 'model/LIGHTING_3D_MODE/HAS_ATTRIBUTE_a_color_4f/HAS_ATTRIBUTE_a_feature/RENDER_SHADOWS/SHADOWS_SINGLE_CASCADE', steps: [141, 58, 44]},
        {key: 'symbol/LIGHTING_3D_MODE/Z_OFFSET/LEGACY_PLACEMENT_FADE/MAX_UBO_SIZE_VEC4', steps: [36, 189, 8]},
    ]},
};

const CLASSIC: Record<string, PrecompileList> = {
    globe: {idleWindow: 665, entries: [
        {key: 'clippingMask', steps: [4, 4, 2]},
        {key: 'globeAtmosphere/FOG/PROJECTION_GLOBE_VIEW/FOG', steps: [64, 15, 4]},
        {key: 'globeAtmosphere/FOG/PROJECTION_GLOBE_VIEW/FOG/ALPHA_PASS', steps: [60, 6, 3]},
        {key: 'background', steps: [8, 9, 2]},
        {key: 'globeRaster/FOG/PROJECTION_GLOBE_VIEW', steps: [54, 52, 4]},
        {key: 'globeRaster/FOG/GLOBE_POLES/PROJECTION_GLOBE_VIEW', steps: [9, 20, 4]},
        {key: 'fill//u_fill-bridge-guard-rail-color/u_fill-color/u_fill-opacity/u_fill-outline-color/u_fill-pattern/u_fill-tunnel-structure-color/u_fill-z-offset', steps: [9, 13, 2]},
        {key: 'fillOutline//u_fill-bridge-guard-rail-color/u_fill-color/u_fill-opacity/u_fill-outline-color/u_fill-pattern/u_fill-tunnel-structure-color/u_fill-z-offset', steps: [13, 14, 3]},
        {key: 'line/RENDER_TO_TEXTURE/MAX_UBO_SIZE_VEC4', steps: [92, 132, 104]},
        {key: 'symbol/PROJECTION_GLOBE_VIEW/Z_OFFSET/LEGACY_PLACEMENT_FADE/MAX_UBO_SIZE_VEC4', steps: [34, 259, 6]},
    ]},
    flat: {idleWindow: 353, entries: [
        {key: 'clippingMask', steps: [4, 5, 2]},
        {key: 'background', steps: [8, 9, 2]},
        {key: 'fill//u_fill-bridge-guard-rail-color/u_fill-color/u_fill-opacity/u_fill-outline-color/u_fill-pattern/u_fill-tunnel-structure-color/u_fill-z-offset', steps: [9, 12, 3]},
        {key: 'fillOutline//u_fill-bridge-guard-rail-color/u_fill-color/u_fill-opacity/u_fill-outline-color/u_fill-pattern/u_fill-tunnel-structure-color/u_fill-z-offset', steps: [12, 14, 3]},
        {key: 'line/MAX_UBO_SIZE_VEC4/ELEVATED', steps: [94, 200, 159]},
        {key: 'symbol/Z_OFFSET/LEGACY_PLACEMENT_FADE/MAX_UBO_SIZE_VEC4', steps: [30, 175, 5]},
    ]},
};

export const PRECOMPILE_LISTS: Record<string, PrecompileStyleLists> = {
    'mapbox://styles/mapbox/standard': {defaultZoom: 1.5, zoomGroups: [{name: 'flat', min: 6, max: 6}, {name: 'flat', min: 13.7, max: 14.2}, {name: 'globe', min: 0, max: 6}, {name: 'terrain', min: 6, max: 13.7}, {name: 'landmarks', min: 15, max: 15}, {name: 'landmarks', min: 14.2, max: 15}, {name: 'threeD', min: 15, max: 100}], lists: STANDARD},
    'mapbox://styles/mapbox/streets-v12': {defaultZoom: 2, zoomGroups: [{name: 'globe', min: 0, max: 6}, {name: 'flat', min: 6, max: 100}], lists: CLASSIC},
    'mapbox://styles/mapbox/light-v11': {defaultZoom: 11, zoomGroups: [{name: 'globe', min: 0, max: 6}, {name: 'flat', min: 6, max: 100}], lists: CLASSIC},
    'mapbox://styles/mapbox/dark-v11': {defaultZoom: 11, zoomGroups: [{name: 'globe', min: 0, max: 6}, {name: 'flat', min: 6, max: 100}], lists: CLASSIC},
    'mapbox://styles/mapbox/streets-v11': {defaultZoom: 3, zoomGroups: [{name: 'flat', min: 0, max: 100}], lists: CLASSIC},
};
