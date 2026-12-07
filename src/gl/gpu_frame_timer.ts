// EXT_disjoint_timer_query_webgl2 is not available as a TypeScript type
type DisjointTimerQuery = {
    TIME_ELAPSED_EXT: number;
    GPU_DISJOINT_EXT: number;
};

const MAX_PENDING_QUERIES = 8;

class GpuFrameTimer {
    gl: WebGL2RenderingContext;
    ext: DisjointTimerQuery;
    active: WebGLQuery | null;
    activeStart: number;
    pending: Array<{query: WebGLQuery, start: number}>;

    static create(gl: WebGL2RenderingContext): GpuFrameTimer | null {
        const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2') as DisjointTimerQuery | null;
        return ext ? new GpuFrameTimer(gl, ext) : null;
    }

    constructor(gl: WebGL2RenderingContext, ext: DisjointTimerQuery) {
        this.gl = gl;
        this.ext = ext;
        this.active = null;
        this.activeStart = 0;
        this.pending = [];
    }

    begin() {
        if (this.active) return;
        this.active = this.gl.createQuery();
        this.activeStart = performance.now();
        this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, this.active);
    }

    end() {
        if (!this.active) return;
        this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
        this.pending.push({query: this.active, start: this.activeStart});
        this.active = null;

        if (this.pending.length > MAX_PENDING_QUERIES) {
            this.gl.deleteQuery(this.pending.shift()!.query);
        }
    }

    // Calls `onResult` with the start time and GPU time in milliseconds of each finished frame, oldest first.
    // A disjoint event invalidates every pending frame, and reading the flag clears it, so it is read once.
    collect(onResult: (startMs: number, gpuTimeMs: number) => void) {
        const gl = this.gl;
        if (this.pending.length === 0) return;

        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        const disjoint: boolean = gl.getParameter(this.ext.GPU_DISJOINT_EXT);
        if (disjoint) {
            for (const {query} of this.pending) gl.deleteQuery(query);
            this.pending = [];
            return;
        }

        while (this.pending.length > 0) {
            const {query, start} = this.pending[0]!;
            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
            const available: boolean = gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE);
            if (!available) break;

            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
            const elapsedNs: number = gl.getQueryParameter(query, gl.QUERY_RESULT);
            gl.deleteQuery(query);
            this.pending.shift();

            onResult(start, elapsedNs / 1e6);
        }
    }
}

export default GpuFrameTimer;
