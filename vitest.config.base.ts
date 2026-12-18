import fs from 'fs';
import {createFilter} from '@rollup/pluginutils';
import arraybuffer from 'vite-plugin-arraybuffer';
import {playwright} from '@vitest/browser-playwright';
import {FRAME_PRELUDE_REGEX, createFrameUniformMap, parseFrameUniformGroups, processFrameUniforms} from './build/frame_uniforms.ts';

import type {BrowserConfigOptions, InlineConfig} from 'vitest/node';
import type {UserConfig} from 'vite';

export const isCI = process.env.CI === 'true';

const defaultReporters: InlineConfig['reporters'] = isCI ?
    [['verbose', {summary: false}]] :
    [['default']];

export function chromiumBrowser(extraLaunchOptions: Record<string, unknown> = {}): BrowserConfigOptions {
    const launchOptions = {channel: isCI ? 'chromium' : 'chrome', ...extraLaunchOptions};
    return {
        provider: playwright({launchOptions}),
        instances: [{browser: 'chromium'}],
    };
}

function glsl(include: string[]) {
    const filter = createFilter(include);
    const frameByName = createFrameUniformMap(
        fs.readFileSync(new URL('./src/shaders/_prelude_frame.glsl', import.meta.url), 'utf8')
    );
    return {
        name: 'glsl',
        transform(code: string, id: string) {
            if (!filter(id)) return;
            const isFramePrelude = FRAME_PRELUDE_REGEX.test(id);
            const lowered = isFramePrelude ? code : processFrameUniforms(code, frameByName, id).source;
            const extraExports = isFramePrelude ?
                `\nexport const frameUniformGroups = ${JSON.stringify(parseFrameUniformGroups(code))};` :
                '';
            return {
                code: `export default ${JSON.stringify(lowered)};${extraExports}`
            };
        }
    };
}

const baseConfig: UserConfig = {
    test: {
        retry: isCI ? 2 : 0,
        testTimeout: 5_000,
        reporters: defaultReporters,
        fileParallelism: false,
        browser: {
            enabled: true,
            headless: true,
            screenshotFailures: false,
        },
        // Some fixtures hardcode this port
        api: {port: 63315},
        restoreMocks: true,
        unstubGlobals: true,
    },
    plugins: [
        glsl(['./src/shaders/*.glsl', './3d-style/shaders/*.glsl']),
        arraybuffer(),
    ],
};

export default baseConfig;
