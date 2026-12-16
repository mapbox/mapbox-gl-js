/** @typedef {import('../../src/ui/map').Map} MapboxMap */
/** @typedef {import('../../src/style/style_layer/custom_style_layer').CustomLayerRenderEmissiveMode} EmissiveMode */
/** @typedef {{z: number, x: number, y: number}} TileID */
/** @typedef {WebGLProgram & {aPos?: number, uColor?: WebGLUniformLocation, uMatrix?: WebGLUniformLocation, uElevation?: WebGLUniformLocation}} TestProgram */
/** @typedef {import('../../src/style/style_layer/custom_style_layer').CustomLayerRenderParameters} RenderParameters */

class NullIsland {
    constructor() {
        this.id = 'null-island';
        this.type = 'custom';
        this.renderingMode = '2d';
    }

    /**
     * @param {MapboxMap} map
     * @param {WebGL2RenderingContext} gl
     */
    onAdd(map, gl) {
        const vertexSource = `
        uniform mat4 u_matrix;
        void main() {
            gl_Position = u_matrix * vec4(0.5, 0.5, 0.0, 1.0);
            gl_PointSize = 20.0;
        }`;

        const fragmentSource = `
        void main() {
            gl_FragColor = vec4(1.0, 0.0, 0.0, 1.0);
        }`;

        const vertexShader = gl.createShader(gl.VERTEX_SHADER);
        gl.shaderSource(vertexShader, vertexSource);
        gl.compileShader(vertexShader);
        const fragmentShader = gl.createShader(gl.FRAGMENT_SHADER);
        gl.shaderSource(fragmentShader, fragmentSource);
        gl.compileShader(fragmentShader);

        this.program = /** @type {TestProgram} */ (gl.createProgram());
        gl.attachShader(this.program, vertexShader);
        gl.attachShader(this.program, fragmentShader);
        gl.linkProgram(this.program);
    }

    /**
     * @param {WebGL2RenderingContext} gl
     * @param {number[]} matrix
     */
    render(gl, matrix) {
        gl.useProgram(this.program);
        gl.uniformMatrix4fv(gl.getUniformLocation(this.program, "u_matrix"), false, matrix);
        gl.drawArrays(gl.POINTS, 0, 1);
    }
}

// A 2D custom layer that enables depth writes itself, like a three.js scene with default materials.
// It draws a quad over the western half of the area around null island at a given elevation.
class DepthWriting2D {
    /**
     * @param {string} id
     * @param {number} elevationMeters
     */
    constructor(id, elevationMeters) {
        this.id = id;
        this.type = 'custom';
        this.renderingMode = '2d';
        this.elevation = elevationMeters / 40075016.68557849;
    }

    /**
     * @param {MapboxMap} map
     * @param {WebGL2RenderingContext} gl
     */
    onAdd(map, gl) {
        const vertexSource = `
        attribute vec2 aPos;
        uniform mat4 uMatrix;
        uniform float uElevation;
        void main() {
            gl_Position = uMatrix * vec4(aPos, uElevation, 1.0);
        }`;

        const fragmentSource = `
        void main() {
            gl_FragColor = vec4(1.0, 0.0, 1.0, 1.0);
        }`;

        const vertexShader = gl.createShader(gl.VERTEX_SHADER);
        gl.shaderSource(vertexShader, vertexSource);
        gl.compileShader(vertexShader);
        const fragmentShader = gl.createShader(gl.FRAGMENT_SHADER);
        gl.shaderSource(fragmentShader, fragmentSource);
        gl.compileShader(fragmentShader);

        this.program = /** @type {TestProgram} */ (gl.createProgram());
        gl.attachShader(this.program, vertexShader);
        gl.attachShader(this.program, fragmentShader);
        gl.linkProgram(this.program);

        this.program.aPos = gl.getAttribLocation(this.program, "aPos");
        this.program.uMatrix = gl.getUniformLocation(this.program, "uMatrix");
        this.program.uElevation = gl.getUniformLocation(this.program, "uElevation");

        const d = 0.00001;
        this.vertexBuffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
            0.5 - d, 0.5 - d,
            0.5, 0.5 - d,
            0.5 - d, 0.5 + d,
            0.5, 0.5 + d]), gl.STATIC_DRAW);
    }

    /**
     * @param {WebGL2RenderingContext} gl
     * @param {number[]} matrix
     */
    render(gl, matrix) {
        gl.enable(gl.DEPTH_TEST);
        gl.depthFunc(gl.LESS);
        gl.depthMask(true);
        gl.useProgram(this.program);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer);
        gl.enableVertexAttribArray(this.program.aPos);
        gl.vertexAttribPointer(this.program.aPos, 2, gl.FLOAT, false, 0, 0);
        gl.uniformMatrix4fv(this.program.uMatrix, false, matrix);
        gl.uniform1f(this.program.uElevation, this.elevation);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
}

class DepthWriting2DGround extends DepthWriting2D {
    constructor() {
        super('depth-writing-2d-ground', 0);
    }
}

class DepthWriting2DElevated extends DepthWriting2D {
    constructor() {
        super('depth-writing-2d-elevated', 30);
    }
}

class Tent3D {
    constructor() {
        this.id = 'tent-3d';
        this.type = 'custom';
        this.renderingMode = '3d';
    }

    /**
     * @param {MapboxMap} map
     * @param {WebGL2RenderingContext} gl
     */
    onAdd(map, gl) {

        const vertexSource = `

        attribute vec3 aPos;
        uniform mat4 uMatrix;

        void main() {
            gl_Position = uMatrix * vec4(aPos, 1.0);
        }
        `;

        const fragmentSource = `
        void main() {
            gl_FragColor = vec4(1.0, 0.0, 0.0, 1.0);
        }
        `;

        const vertexShader = gl.createShader(gl.VERTEX_SHADER);
        gl.shaderSource(vertexShader, vertexSource);
        gl.compileShader(vertexShader);
        const fragmentShader = gl.createShader(gl.FRAGMENT_SHADER);
        gl.shaderSource(fragmentShader, fragmentSource);
        gl.compileShader(fragmentShader);

        this.program = /** @type {TestProgram} */ (gl.createProgram());
        gl.attachShader(this.program, vertexShader);
        gl.attachShader(this.program, fragmentShader);
        gl.linkProgram(this.program);
        gl.validateProgram(this.program);

        this.program.aPos = gl.getAttribLocation(this.program, "aPos");
        this.program.uMatrix = gl.getUniformLocation(this.program, "uMatrix");

        const x = 0.5 - 0.015;
        const y = 0.5 - 0.01;
        const z = 0.01;
        const d = 0.01;

        const vertexArray = new Float32Array([
            x, y, 0,
            x + d, y, 0,
            x, y + d, z,
            x + d, y + d, z,
            x, y + d + d, 0,
            x + d, y + d + d, 0]);
        const indexArray = new Uint16Array([
            0, 1, 2,
            1, 2, 3,
            2, 3, 4,
            3, 4, 5
        ]);

        this.vertexBuffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, vertexArray, gl.STATIC_DRAW);
        this.indexBuffer = gl.createBuffer();
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indexBuffer);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indexArray, gl.STATIC_DRAW);
    }

    /**
     * @param {WebGL2RenderingContext} gl
     * @param {number[]} matrix
     */
    render(gl, matrix) {
        gl.useProgram(this.program);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indexBuffer);
        gl.enableVertexAttribArray(this.program.aPos);
        gl.vertexAttribPointer(this.program.aPos, 3, gl.FLOAT, false, 0, 0);
        gl.uniformMatrix4fv(this.program.uMatrix, false, matrix);
        gl.drawElements(gl.TRIANGLES, 12, gl.UNSIGNED_SHORT, 0);
    }
}

class TriangleDraped {
    constructor() {
        this.id = 'triangle-draped';
        this.type = 'custom';
        this.renderingMode = '3d';
    }

    /**
     * @param {MapboxMap} map
     * @param {WebGL2RenderingContext} gl
     */
    onAdd(map, gl) {
        const vertexSource = `
        attribute vec2 aPos;
        void main() {
            gl_Position = vec4(aPos, 1.0, 1.0);
        }`;

        const fragmentSource = `
        void main() {
            gl_FragColor = vec4(0.0, 0.5, 0.0, 0.5);
        }`;

        const vertexShader = gl.createShader(gl.VERTEX_SHADER);
        gl.shaderSource(vertexShader, vertexSource);
        gl.compileShader(vertexShader);
        const fragmentShader = gl.createShader(gl.FRAGMENT_SHADER);
        gl.shaderSource(fragmentShader, fragmentSource);
        gl.compileShader(fragmentShader);

        this.program = /** @type {TestProgram} */ (gl.createProgram());
        gl.attachShader(this.program, vertexShader);
        gl.attachShader(this.program, fragmentShader);
        gl.linkProgram(this.program);

        this.program.aPos = gl.getAttribLocation(this.program, "aPos");

        const verts = new Float32Array([0, 0.5, 0.5, -0.5, -0.5, -0.5]);
        this.vertexBuffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
    }

    shouldRerenderTiles() {
        return true;
    }

    /**
     * @param {WebGL2RenderingContext} gl
     */
    renderToTile(gl) {
        gl.useProgram(this.program);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer);
        gl.enableVertexAttribArray(this.program.aPos);
        gl.vertexAttribPointer(this.program.aPos, 2, gl.FLOAT, false, 0, 0);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 3);
    }

    render() {
    }
}

class TriangleDrapedEmissive {
    constructor() {
        this.id = 'triangle-draped-emissive';
        this.type = 'custom';
        this.renderingMode = '3d';
    }

    /**
     * @param {MapboxMap} map
     * @param {WebGL2RenderingContext} gl
     */
    onAdd(map, gl) {
        this.hasDualSourceBlending = !!gl.getExtension('WEBGL_blend_func_extended');

        /** @type {Record<string, TestProgram>} */
        this.programs = {
            base: this._createProgram(gl, []),
            'mrt': this._createProgram(gl, ['EMISSIVE_MODE_MRT']),
            'mrt-rgba': this._createProgram(gl, ['EMISSIVE_MODE_MRT_RGBA']),
        };

        if (this.hasDualSourceBlending) {
            this.programs['dual-source-blending'] = this._createProgram(gl, ['EMISSIVE_MODE_DUAL_SOURCE_BLENDING']);
        }

        const verts = new Float32Array([0, 0.5, 0.5, -0.5, -0.5, -0.5]);
        this.vertexBuffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
    }

    /**
     * @param {WebGL2RenderingContext} gl
     * @param {string[]} defines
     * @returns {TestProgram}
     */
    _createProgram(gl, defines) {
        const defineBlock = defines.map((d) => `#define ${d}`).join('\n');

        const vertexSource = `#version 300 es
        ${defineBlock}
        in vec2 aPos;
        void main() {
            gl_Position = vec4(aPos, 1.0, 1.0);
        }`;

        const fragmentSource = `#version 300 es
        ${defineBlock}
        #if defined(GL_EXT_blend_func_extended) && defined(EMISSIVE_MODE_DUAL_SOURCE_BLENDING)
        #extension GL_EXT_blend_func_extended : require
        #endif
        precision highp float;
        layout(location = 0) out vec4 glFragColor;

        #if defined(EMISSIVE_MODE_MRT) || defined(EMISSIVE_MODE_MRT_RGBA)
            layout(location = 1) out vec4 out_Target1;
        #elif defined(EMISSIVE_MODE_DUAL_SOURCE_BLENDING)
            layout(location = 0, index = 1) out vec4 glFragColorSrc1;
        #endif

        void storeEmissiveColor(vec4 color, float emissiveStrength) {
            #ifdef EMISSIVE_MODE_DUAL_SOURCE_BLENDING
                glFragColorSrc1 = vec4(vec3(0.0), emissiveStrength);
            #endif

            #ifdef EMISSIVE_MODE_MRT_RGBA
                out_Target1 = vec4(color.rgb * emissiveStrength, color.a);
            #endif

            #ifdef EMISSIVE_MODE_MRT
                out_Target1 = vec4(glFragColor.a* emissiveStrength, 0.0, 0.0, glFragColor.a);
            #endif
        }

        void main() {
            vec4 col_rgba = vec4(0.0, 0.5, 0.0, 0.5);
            float emissive_strength = 1.0;
            glFragColor = vec4(col_rgba.rgb * col_rgba.a, col_rgba.a); // premult alpha

            storeEmissiveColor(glFragColor,emissive_strength);
        }`;

        const label = defines.join(',') || 'none';

        const vertexShader = gl.createShader(gl.VERTEX_SHADER);
        gl.shaderSource(vertexShader, vertexSource);
        gl.compileShader(vertexShader);
        if (!gl.getShaderParameter(vertexShader, gl.COMPILE_STATUS)) {
            console.error(`triangle-draped-emissive[${label}]: vertex shader compile error:`, gl.getShaderInfoLog(vertexShader));
        }
        const fragmentShader = gl.createShader(gl.FRAGMENT_SHADER);
        gl.shaderSource(fragmentShader, fragmentSource);
        gl.compileShader(fragmentShader);
        if (!gl.getShaderParameter(fragmentShader, gl.COMPILE_STATUS)) {
            console.error(`triangle-draped-emissive[${label}]: fragment shader compile error:`, gl.getShaderInfoLog(fragmentShader));
        }

        const program = /** @type {TestProgram} */ (gl.createProgram());
        gl.attachShader(program, vertexShader);
        gl.attachShader(program, fragmentShader);
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
            console.error(`triangle-draped-emissive[${label}]: program link error:`, gl.getProgramInfoLog(program));
        }

        program.aPos = gl.getAttribLocation(program, 'aPos');
        return program;
    }

    shouldRerenderTiles() {
        return true;
    }

    /**
     * @param {WebGL2RenderingContext} gl
     * @param {TileID} tileId
     * @param {{emissiveMode?: EmissiveMode}} [parameters]
     */
    renderToTile(gl, tileId, parameters) {
        const program = this.programs[parameters && parameters.emissiveMode] || this.programs.base;
        gl.useProgram(program);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer);
        gl.enableVertexAttribArray(program.aPos);
        gl.vertexAttribPointer(program.aPos, 2, gl.FLOAT, false, 0, 0);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 3);
    }

    /**
     * @param {EmissiveMode} emissiveMode
     */
    supportsEmissiveMode(emissiveMode) {
        if (emissiveMode === 'dual-source-blending') return this.hasDualSourceBlending;
        return true;
    }

    render() {
    }
}

class WrappedTileDraped {
    constructor() {
        this.id = 'wrapped-tile-draped';
        this.type = 'custom';
        this.renderingMode = '3d';
        this.wrapTileId = true;
    }

    /**
     * @param {MapboxMap} map
     * @param {WebGL2RenderingContext} gl
     */
    onAdd(map, gl) {
        const vertexSource = `
        attribute vec2 a_pos;
        void main() {
            gl_Position = vec4(a_pos, 1.0, 1.0);
        }`;

        const fragmentSource = `
        precision highp float;
        uniform vec3 u_color;
        void main() {
            gl_FragColor = vec4(u_color, 0.5);
        }`;

        const vertexShader = gl.createShader(gl.VERTEX_SHADER);
        gl.shaderSource(vertexShader, vertexSource);
        gl.compileShader(vertexShader);
        const fragmentShader = gl.createShader(gl.FRAGMENT_SHADER);
        gl.shaderSource(fragmentShader, fragmentSource);
        gl.compileShader(fragmentShader);

        this.program = /** @type {TestProgram} */ (gl.createProgram());
        gl.attachShader(this.program, vertexShader);
        gl.attachShader(this.program, fragmentShader);
        gl.linkProgram(this.program);

        this.program.aPos = gl.getAttribLocation(this.program, "a_pos");
        this.program.uColor = gl.getUniformLocation(this.program, "u_color");

        const verts = new Float32Array([1, 1, 1, -1, -1, -1, -1, -1, -1, 1, 1, 1]);
        this.vertexBuffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, verts, gl.STATIC_DRAW);
    }

    shouldRerenderTiles() {
        return true;
    }

    /**
     * @param {TileID} tileId
     */
    getColor(tileId) {
        if (tileId.x < 0) {
            return [0, 0, 0];
        } else {
            return [255, 0, 0];
        }
    }

    /**
     * @param {WebGL2RenderingContext} gl
     * @param {TileID} tileId
     */
    renderToTile(gl, tileId) {
        gl.useProgram(this.program);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer);
        gl.enableVertexAttribArray(this.program.aPos);
        gl.vertexAttribPointer(this.program.aPos, 2, gl.FLOAT, false, 0, 0);
        const color = this.getColor(tileId);
        gl.uniform3f(this.program.uColor, color[0], color[1], color[2]);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    render() {
    }
}

class UnwrappedTileDraped extends WrappedTileDraped {
    constructor() {
        super();
        this.wrapTileId = false;
    }
}

// Covers the whole render target (the screen, or the tile in renderToTile) with a solid color, without touching
// the stencil state, so clip layers clip it through the stencil test it starts with
class FullscreenQuad {
    constructor() {
        this.id = 'fullscreen-quad';
        this.type = 'custom';
        this.renderingMode = '2d';
    }

    /**
     * @param {MapboxMap} map
     * @param {WebGL2RenderingContext} gl
     */
    onAdd(map, gl) {
        const vertexSource = `
        attribute vec2 aPos;
        void main() {
            gl_Position = vec4(aPos, 0.0, 1.0);
        }`;

        const fragmentSource = `
        void main() {
            gl_FragColor = vec4(0.0, 0.0, 1.0, 1.0);
        }`;

        const vertexShader = gl.createShader(gl.VERTEX_SHADER);
        gl.shaderSource(vertexShader, vertexSource);
        gl.compileShader(vertexShader);
        const fragmentShader = gl.createShader(gl.FRAGMENT_SHADER);
        gl.shaderSource(fragmentShader, fragmentSource);
        gl.compileShader(fragmentShader);

        this.program = /** @type {TestProgram} */ (gl.createProgram());
        gl.attachShader(this.program, vertexShader);
        gl.attachShader(this.program, fragmentShader);
        gl.linkProgram(this.program);

        this.program.aPos = gl.getAttribLocation(this.program, "aPos");

        this.vertexBuffer = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    }

    /**
     * @param {WebGL2RenderingContext} gl
     */
    draw(gl) {
        gl.useProgram(this.program);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.vertexBuffer);
        gl.enableVertexAttribArray(this.program.aPos);
        gl.vertexAttribPointer(this.program.aPos, 2, gl.FLOAT, false, 0, 0);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }

    /**
     * @param {WebGL2RenderingContext} gl
     */
    renderToTile(gl) {
        this.draw(gl);
    }

    /**
     * @param {WebGL2RenderingContext} gl
     */
    render(gl) {
        this.draw(gl);
    }
}

class FullscreenQuadRenderOnly extends FullscreenQuad {
    constructor() {
        super();
        this.id = 'fullscreen-quad-render-only';
        this.renderToTile = undefined;
    }
}

// Sets its own stencil state, as rendering libraries do, keeping the clip test passed in the render parameters
class FullscreenQuadOwnStencil extends FullscreenQuad {
    constructor() {
        super();
        this.id = 'fullscreen-quad-own-stencil';
    }

    /**
     * @override
     * @param {WebGL2RenderingContext} gl
     * @param {number[]} [matrix]
     * @param {unknown} [projection]
     * @param {unknown} [projectionToMercatorMatrix]
     * @param {unknown} [projectionToMercatorTransition]
     * @param {unknown} [centerInMercator]
     * @param {unknown} [pixelsPerMeterRatio]
     * @param {RenderParameters} [parameters]
     */
    render(gl, matrix, projection, projectionToMercatorMatrix, projectionToMercatorTransition, centerInMercator, pixelsPerMeterRatio, parameters) {
        gl.disable(gl.STENCIL_TEST);
        if (parameters && parameters.stencilClip) {
            gl.enable(gl.STENCIL_TEST);
            gl.stencilFunc(gl.EQUAL, parameters.stencilClip.ref, parameters.stencilClip.mask);
            gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
        }
        this.draw(gl);
    }
}

export default {
    "wrapped-tile-draped": WrappedTileDraped,
    "unwrapped-tile-draped": UnwrappedTileDraped,
    "triangle-draped": TriangleDraped,
    "triangle-draped-emissive": TriangleDrapedEmissive,
    "tent-3d": Tent3D,
    "depth-writing-2d-ground": DepthWriting2DGround,
    "depth-writing-2d-elevated": DepthWriting2DElevated,
    "null-island": NullIsland,
    "fullscreen-quad": FullscreenQuad,
    "fullscreen-quad-render-only": FullscreenQuadRenderOnly,
    "fullscreen-quad-own-stencil": FullscreenQuadOwnStencil
};
