import {test, expect, describe, vi} from '../../util/vitest';
import {ModelPartStyleUBO, MODEL_PART_STYLE_FLOATS} from '../../../3d-style/data/bucket/model_part_style_ubo';
import Context from '../../../src/gl/context';

describe('ModelPartStyleUBO', () => {
    test('constructor does not throw when the WebGL context is lost', () => {
        const gl = window.document.createElement('canvas').getContext('webgl2');
        const context = new Context(gl);
        vi.spyOn(context.gl, 'createBuffer').mockReturnValue(null);

        expect(() => new ModelPartStyleUBO(context, new Float32Array(MODEL_PART_STYLE_FLOATS))).not.toThrow();
    });

    test('bind does not throw for a program created on a lost context', () => {
        const gl = window.document.createElement('canvas').getContext('webgl2');
        const context = new Context(gl);
        const ubo = new ModelPartStyleUBO(context, new Float32Array(MODEL_PART_STYLE_FLOATS));

        expect(() => ubo.bind(context, null)).not.toThrow();
    });
});
