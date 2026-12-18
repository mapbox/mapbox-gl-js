export type FrameUniformDeclaration = {
    name: string;
    precision: 'lowp' | 'mediump' | 'highp';
    type: string;
};

const COMMENT_REGEX = /\/\*[\s\S]*?\*\/|\/\/[^\n]*/g;
const BLOCK_REGEX = /\buniform\s+FrameUniforms\s*\{([^}]*)\}/;
const MEMBER_REGEX = /^(lowp|mediump|highp)\s+(float|int|vec[234]|mat4)\s+(u_[A-Za-z0-9_]+)$/;
// The build joins the line after a semicolon onto it, so code can follow the declaration on a pragma line.
const FRAME_PRAGMA_REGEX = /^#pragma\s+mapbox:\s+frame-uniform\s+([^;]*;)(.*)$/;
const ANY_SCOPE_PRAGMA_REGEX = /^#pragma\s+mapbox:\s+\S*(?:scope|uniform)\b/;
const DECLARATION_REGEX = /^uniform\s+(lowp|mediump|highp)\s+([A-Za-z_][A-Za-z0-9_]*)\s+(u_[A-Za-z0-9_]+)\s*;$/;
const LOOSE_UNIFORM_REGEX = /^uniform\s+(?:(?:lowp|mediump|highp)\s+)?[A-Za-z_][A-Za-z0-9_]*\s+(u_[A-Za-z0-9_]+)\b/;

export const FRAME_PRELUDE_REGEX = /[/\\]_prelude_frame\.glsl$/;

export function parseFrameBlock(source: string): FrameUniformDeclaration[] {
    const block = BLOCK_REGEX.exec(source.replace(COMMENT_REGEX, ''));
    if (!block) throw new Error('_prelude_frame.glsl does not declare uniform FrameUniforms');

    const declarations: FrameUniformDeclaration[] = [];
    for (const memberSource of block[1].split(';')) {
        const trimmed = memberSource.trim();
        if (!trimmed) continue;
        const member = MEMBER_REGEX.exec(trimmed);
        if (!member) throw new Error(`Unsupported FrameUniforms member in _prelude_frame.glsl: ${trimmed}`);
        declarations.push({
            precision: member[1] as FrameUniformDeclaration['precision'],
            type: member[2],
            name: member[3]
        });
    }
    return declarations;
}

export function parseFrameUniformGroups(source: string): Array<[string, string[]]> {
    const byType = new Map<string, string[]>();
    for (const {type, name} of parseFrameBlock(source)) {
        let names = byType.get(type);
        if (!names) {
            names = [];
            byType.set(type, names);
        }
        names.push(name);
    }
    return Array.from(byType.entries());
}

export function createFrameUniformMap(preludeSource: string): ReadonlyMap<string, FrameUniformDeclaration> {
    return new Map(parseFrameBlock(preludeSource).map((declaration) => [declaration.name, declaration]));
}

export type ProcessedFrameUniforms = {
    source: string;
    frameUniforms: FrameUniformDeclaration[];
};

/**
 * Replaces each `#pragma mapbox: frame-uniform <declaration>` with the regular uniform declaration it
 * carries, validating it against `FrameUniforms` in `_prelude_frame.glsl`.
 */
export function processFrameUniforms(
    source: string,
    frameByName: ReadonlyMap<string, FrameUniformDeclaration>,
    sourceName: string = 'shader'
): ProcessedFrameUniforms {
    const lines = source.split('\n');
    const frameUniforms: FrameUniformDeclaration[] = [];
    const seen = new Set<string>();

    for (let index = 0; index < lines.length; index++) {
        const line = lines[index];
        const trimmed = line.trim();
        const location = `${sourceName}:${index + 1}`;
        const pragma = FRAME_PRAGMA_REGEX.exec(trimmed);
        if (!pragma) {
            if (ANY_SCOPE_PRAGMA_REGEX.test(trimmed)) throw new Error(`${location}: malformed frame-uniform annotation`);
            const loose = LOOSE_UNIFORM_REGEX.exec(trimmed);
            if (loose && frameByName.has(loose[1])) {
                throw new Error(`${location}: ${loose[1]} is a FrameUniforms member and must use #pragma mapbox: frame-uniform`);
            }
            continue;
        }

        const declarationSource = `uniform ${pragma[1]}`;
        const match = DECLARATION_REGEX.exec(declarationSource);
        if (!match) throw new Error(`${location}: frame-uniform annotation must contain a regular numeric uniform declaration`);

        const [, precision, type, name] = match;
        const expected = frameByName.get(name);
        if (!expected) throw new Error(`${location}: ${name} is not a FrameUniforms member in _prelude_frame.glsl`);
        if (expected.type !== type || expected.precision !== precision) {
            throw new Error(`${location}: ${name} is ${precision} ${type}, expected ${expected.precision} ${expected.type}`);
        }
        if (seen.has(name)) throw new Error(`${location}: duplicate frame uniform ${name}`);
        seen.add(name);
        frameUniforms.push(expected);
        const indentation = line.slice(0, line.length - line.trimStart().length);
        lines[index] = `${indentation}${declarationSource}${pragma[2]}`;
    }

    return {source: lines.join('\n'), frameUniforms};
}
