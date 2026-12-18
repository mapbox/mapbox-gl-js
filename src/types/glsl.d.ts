declare module '*/_prelude_frame.glsl' {
    const content: string;
    export type FrameUniformType = 'float' | 'int' | 'vec2' | 'vec3' | 'vec4' | 'mat4';
    export const frameUniformGroups: ReadonlyArray<readonly [FrameUniformType, ReadonlyArray<string>]>;
    export default content;
}

declare module '*.glsl' {
    const content: string;
    export default content;
}
