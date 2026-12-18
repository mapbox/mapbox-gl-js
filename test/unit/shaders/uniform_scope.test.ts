import {describe, expect, test} from '../../util/vitest';
import preludeFrame from '../../../src/shaders/_prelude_frame.glsl';
import {createFrameUniformMap, parseFrameBlock, processFrameUniforms} from '../../../build/frame_uniforms';
import {frameUniformCtors} from '../../../src/render/frame_uniforms';
import {
    Uniform1f,
    Uniform1i,
    Uniform2f,
    Uniform3f,
    Uniform4f,
    UniformMatrix2f,
    UniformMatrix3f,
    UniformMatrix4f
} from '../../../src/render/uniform_binding';

const frameByName = createFrameUniformMap(preludeFrame);

describe('frame uniforms', () => {
    test('replaces a frame-uniform annotation with a regular declaration', () => {
        const result = processFrameUniforms(`
    #pragma mapbox: frame-uniform highp float u_exaggeration;
`, frameByName);

        expect(result.source).toBe(`
    uniform highp float u_exaggeration;
`);
        expect(result.frameUniforms).toEqual([
            {name: 'u_exaggeration', precision: 'highp', type: 'float'}
        ]);
    });

    test('keeps code that minification joined onto an annotation line', () => {
        const result = processFrameUniforms(
            '#pragma mapbox: frame-uniform highp float u_exaggeration;uniform mediump mat4 u_fog_matrix;',
            frameByName
        );
        expect(result.source).toBe('uniform highp float u_exaggeration;uniform mediump mat4 u_fog_matrix;');
    });

    test('rejects an annotation without an inline declaration', () => {
        expect(() => processFrameUniforms(`
#pragma mapbox: frame-uniform
`, frameByName, 'terrain.glsl')).toThrow(/terrain\.glsl:2: malformed frame-uniform annotation/);
    });

    test('rejects a declaration that disagrees with _prelude_frame.glsl', () => {
        expect(() => processFrameUniforms(`
#pragma mapbox: frame-uniform mediump float u_exaggeration;
`, frameByName)).toThrow(/expected highp float/);
    });

    test('rejects an unannotated declaration of a FrameUniforms member', () => {
        expect(() => processFrameUniforms(`
uniform highp float u_exaggeration;
`, frameByName)).toThrow(/must use #pragma mapbox: frame-uniform/);
    });

    test('reads the member order from _prelude_frame.glsl', () => {
        const order = parseFrameBlock(preludeFrame);
        expect(new Set(order.map(({name}) => name)).size).toBe(order.length);
        expect(order[0]).toEqual({name: 'u_exaggeration', precision: 'highp', type: 'float'});
        expect(order.at(-1).name).toBe('u_globe_pos');
    });

    test('frameUniformCtors matches _prelude_frame.glsl members and types', () => {
        const expectedCtor = {
            float: Uniform1f,
            int: Uniform1i,
            uint: Uniform1i,
            vec2: Uniform2f,
            vec3: Uniform3f,
            vec4: Uniform4f,
            mat2: UniformMatrix2f,
            mat3: UniformMatrix3f,
            mat4: UniformMatrix4f,
        };
        const order = parseFrameBlock(preludeFrame);
        expect(Object.keys(frameUniformCtors).sort()).toEqual(order.map(({name}) => name).sort());
        for (const {name, type} of order) {
            expect(frameUniformCtors[name]).toBe(expectedCtor[type as keyof typeof expectedCtor]);
        }
    });
});
