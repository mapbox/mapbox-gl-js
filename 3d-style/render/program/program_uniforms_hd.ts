import {buildingUniforms, buildingBloomUniforms, buildingDepthUniforms} from './building_program';
import {elevatedStructuresDepthUniforms, elevatedStructuresUniforms, elevatedStructuresDepthReconstructUniforms} from './elevated_structures_program';
import {rasterParticleUniforms, rasterParticleTextureUniforms, rasterParticleDrawUniforms, rasterParticleUpdateUniforms} from '../../../src/render/program/raster_particle_program';
import {snowUniforms} from '../../../src/precipitation/snow_program';
import {rainUniforms} from "../../../src/precipitation/rain_program";
import {vignetteUniforms} from "../../../src/precipitation/vignette_program";

export const programUniforms = {
    building: buildingUniforms,
    buildingBloom: buildingBloomUniforms,
    buildingDepth: buildingDepthUniforms,
    // Same uniform values as the color pass; those its fragment shader leaves out are compiled out at link time.
    buildingDepthPrepass: buildingUniforms,
    elevatedStructuresDepth: elevatedStructuresDepthUniforms,
    elevatedStructures: elevatedStructuresUniforms,
    elevatedStructuresDepthReconstruct: elevatedStructuresDepthReconstructUniforms,
    rasterParticle: rasterParticleUniforms,
    rasterParticleTexture: rasterParticleTextureUniforms,
    rasterParticleDraw: rasterParticleDrawUniforms,
    rasterParticleUpdate: rasterParticleUpdateUniforms,
    snowParticle: snowUniforms,
    rainParticle: rainUniforms,
    vignette: vignetteUniforms
} as const;

export type ProgramUniformsHDType = {
    [K in keyof typeof programUniforms]: ReturnType<typeof programUniforms[K]>;
};

