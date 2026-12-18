import {UniformMatrix4f} from '../../../src/render/uniform_binding';

import type {mat4} from 'gl-matrix';
import type {UniformValues} from '../../../src/render/uniform_binding';
import type Context from '../../../src/gl/context';

export type GroundShadowUniformsType = {
    ['u_matrix']: UniformMatrix4f;
};

const groundShadowUniforms = (context: Context): GroundShadowUniformsType => ({
    'u_matrix': new UniformMatrix4f(context)
});

const groundShadowUniformValues = (matrix: mat4): UniformValues<GroundShadowUniformsType> => ({
    'u_matrix': matrix
});

export {
    groundShadowUniforms,
    groundShadowUniformValues
};
