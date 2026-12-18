import {
    Uniform1f,
    Uniform1i,
    Uniform2f,
    Uniform3f,
    Uniform4f,
    UniformMatrix4f
} from './uniform_binding';
import {frameUniformGroups} from '../shaders/_prelude_frame.glsl';

import type Context from '../gl/context';
import type {UniformBindings} from './uniform_binding';

export type ScopedUniformBinding = [string, UniformBindings[string]];

type UniformCtor = new (context: Context) => UniformBindings[string];

const uniformTypeSpecs = {
    float: [Uniform1f, 1],
    int: [Uniform1i, 1],
    vec2: [Uniform2f, 2],
    vec3: [Uniform3f, 3],
    vec4: [Uniform4f, 4],
    mat4: [UniformMatrix4f, 16]
} as const;

export const frameUniformCtors: Record<string, UniformCtor> = {};
for (const [type, names] of frameUniformGroups) {
    const [Ctor] = uniformTypeSpecs[type];
    for (const name of names) {
        frameUniformCtors[name] = Ctor;
    }
}

/**
 * CPU frame-scope state. Each linked program owns bindings for the subset it declares and applies
 * this state once per generation.
 */
export default class FrameUniforms {
    generation: number;
    _values: Record<string, number | ArrayLike<number>>;

    constructor(_context: Context) {
        this.generation = 0;
        this._values = {};
        for (const [type, names] of frameUniformGroups) {
            const [, components] = uniformTypeSpecs[type];
            for (const name of names) {
                this._values[name] = components === 1 ? 0 : new Float32Array(components);
            }
        }
    }

    set(name: string, value: number | ArrayLike<number>) {
        if (!(name in this._values)) throw new Error(`FrameUniforms has no member ${name}`);
        this._values[name] = value;
    }

    upload() {
        this.generation++;
    }

    bind(program: WebGLProgram, bindings: ReadonlyArray<ScopedUniformBinding>) {
        for (const [name, uniform] of bindings) {
            uniform.set(program, name, this._values[name]);
        }
    }

    destroy() {
        this._values = {};
    }
}

export function frameUniformBindings(
    context: Context,
    program: WebGLProgram
): ReadonlyArray<ScopedUniformBinding> {
    const gl = context.gl;
    const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number;
    const bindings: ScopedUniformBinding[] = [];
    for (let i = 0; i < count; i++) {
        const info = gl.getActiveUniform(program, i);
        if (!info) continue;
        const Ctor = frameUniformCtors[info.name];
        if (Ctor) {
            const uniform = new Ctor(context);
            if (uniform.fetchUniformLocation(program, info.name)) {
                bindings.push([info.name, uniform]);
            }
        }
    }
    return bindings;
}
