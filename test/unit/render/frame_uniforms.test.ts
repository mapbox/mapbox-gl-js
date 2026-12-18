import {describe, test, expect, vi} from '../../util/vitest';
import Context from '../../../src/gl/context';
import FrameUniforms from '../../../src/render/frame_uniforms';
import Program from '../../../src/render/program';

import type {IUniform, UniformBindings} from '../../../src/render/uniform_binding';

function createContext() {
    return new Context(document.createElement('canvas').getContext('webgl2'));
}

describe('FrameUniforms', () => {
    test('stores registered values and advances the generation when published', () => {
        const frame = new FrameUniforms(createContext());
        frame.set('u_exaggeration', 2);
        expect(frame._values.u_exaggeration).toBe(2);
        expect(frame.generation).toBe(0);
        frame.upload();
        expect(frame.generation).toBe(1);
        frame.destroy();
    });

    test('binds only the supplied program subset', () => {
        const frame = new FrameUniforms(createContext());
        frame.set('u_exaggeration', 3);
        const set = vi.fn();
        const binding = {set} as unknown as IUniform<unknown>;
        const program = {} as WebGLProgram;
        frame.bind(program, [['u_exaggeration', binding]]);
        expect(set).toHaveBeenCalledWith(program, 'u_exaggeration', 3);
        frame.destroy();
    });

    test('rejects unknown members', () => {
        const frame = new FrameUniforms(createContext());
        expect(() => frame.set('u_missing', 1)).toThrow('no member u_missing');
        frame.destroy();
    });

    test('applies each generation once to each program', () => {
        const context = createContext();
        vi.spyOn(context.program, 'set').mockImplementation(() => {});
        const bind = vi.fn();
        const frame = {generation: 1, bind} as unknown as FrameUniforms;
        const makeProgram = () => ({
            _pending: false,
            failedToCreate: false,
            frameUniformGeneration: -1,
            program: {} as WebGLProgram,
            frameUniforms: [],
            _ensureReady: vi.fn()
        }) as unknown as Program<UniformBindings>;
        const first = makeProgram();
        const second = makeProgram();

        Program.prototype._setFrameUniformValues.call(first, context, frame);
        Program.prototype._setFrameUniformValues.call(second, context, frame);
        Program.prototype._setFrameUniformValues.call(first, context, frame);
        expect(bind).toHaveBeenCalledTimes(2);

        frame.generation++;
        Program.prototype._setFrameUniformValues.call(first, context, frame);
        Program.prototype._setFrameUniformValues.call(second, context, frame);
        expect(bind).toHaveBeenCalledTimes(4);
    });
});
