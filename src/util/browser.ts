import assert from '../style-spec/util/assert';
import offscreenCanvasSupported from './offscreen_canvas_supported';
import {warnOnce} from './util';

import type {Cancelable} from '../types/cancelable';

let linkEl: HTMLAnchorElement | undefined;

let reducedMotionQuery: MediaQueryList;

let stubTime: number | undefined;

let canvas: HTMLCanvasElement | undefined;

let hasCanvasFingerprintNoise: boolean | undefined;

/**
 * @private
 */
const exported = {
    requestIdleCallback: (callback: (deadline: IdleDeadline) => void): number | undefined => {
        if (typeof requestIdleCallback !== 'undefined') {
            return requestIdleCallback(callback);
        } else {
            // Fallback for environments without requestIdleCallback: emulate a fresh idle
            // window (50ms is the spec maximum) via setTimeout so callers that rely on
            // deadline.timeRemaining() still make progress.
            setTimeout(() => callback({didTimeout: false, timeRemaining: () => 50}), 0);
        }
    },

    /**
     * Returns either performance.now() or a value set by setNow.
     * @returns {number} Time value in milliseconds.
     */
    now(): number {
        if (stubTime !== undefined) {
            return stubTime;
        }
        return performance.now();
    },
    setNow(time: number) {
        stubTime = time;
    },

    restoreNow() {
        stubTime = undefined;
    },

    frame(fn: (paintStartTimestamp: number) => void): Cancelable {
        const frame = requestAnimationFrame(fn);
        return {cancel: () => cancelAnimationFrame(frame)};
    },

    getImageData(img: ImageBitmap | HTMLImageElement, padding: number = 0): ImageData {
        const {width, height} = img;

        if (!canvas) {
            canvas = document.createElement('canvas');
        }

        const context = canvas.getContext('2d', {willReadFrequently: true});
        if (!context) {
            throw new Error('failed to create canvas 2d context');
        }

        if (width > canvas.width || height > canvas.height) {
            canvas.width = width;
            canvas.height = height;
        }

        context.clearRect(-padding, -padding, width + 2 * padding, height + 2 * padding);
        context.drawImage(img, 0, 0, width, height);
        return context.getImageData(-padding, -padding, width + 2 * padding, height + 2 * padding);
    },

    resolveURL(path: string): string {
        if (!linkEl) linkEl = document.createElement('a');
        linkEl.href = path;
        return linkEl.href;
    },

    get devicePixelRatio(): number { return window.devicePixelRatio; },
    get prefersReducedMotion(): boolean {
        if (!window.matchMedia) return false;
        // Lazily initialize media query.
        reducedMotionQuery ??= window.matchMedia('(prefers-reduced-motion: reduce)');
        return reducedMotionQuery.matches;
    },

    /**
     * Returns true if the browser has OffscreenCanvas support and
     * adds noise to Canvas2D operations used for image decoding to prevent fingerprinting.
     */
    hasCanvasFingerprintNoise(): boolean {
        if (hasCanvasFingerprintNoise !== undefined) {
            return hasCanvasFingerprintNoise;
        }

        if (!offscreenCanvasSupported()) {
            hasCanvasFingerprintNoise = false;
            return false;
        }

        assert(self.OffscreenCanvas, 'OffscreenCanvas is not supported');

        let readData: ImageData;
        let inc = 0;
        try {
            const offscreenCanvas = new OffscreenCanvas(255 / 3, 1);
            const offscreenCanvasContext = offscreenCanvas.getContext('2d', {willReadFrequently: true});
            assert(offscreenCanvasContext, 'OffscreenCanvas 2D context unavailable');
            // getImageData is lossy with premultiplied alpha.
            for (let i = 0; i < offscreenCanvas.width; ++i) {
                offscreenCanvasContext.fillStyle = `rgba(${inc++},${inc++},${inc++}, 255)`;
                offscreenCanvasContext.fillRect(i, 0, 1, 1);
            }
            readData = offscreenCanvasContext.getImageData(0, 0, offscreenCanvas.width, offscreenCanvas.height);
        } catch (e) {
            // on error, assume noise: currently noise is checked only to see if terrain needs to be disabled,
            // so we assume there is noise because a disabled terrain is better than an incorrectly rendered terrain.
            warnOnce(`Canvas2D pixel readback failed (${(e as Error).name}), treating it as fingerprinting noise.`);
            hasCanvasFingerprintNoise = true;
            return true;
        }
        inc = 0;
        for (let i = 0; i < readData.data.length; ++i) {
            if (i % 4 !== 3 && inc++ !== readData.data[i]) {
                hasCanvasFingerprintNoise = true;
                return true;
            }
        }
        hasCanvasFingerprintNoise = false;
        return false;
    }
};

export default exported;

export const {setNow, restoreNow} = exported;
