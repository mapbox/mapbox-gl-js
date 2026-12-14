// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-nocheck
import {
    test,
    expect,
    vi,
    createMap as globalCreateMap,
    waitFor,
    equalWithPrecision,
} from '../../../util/vitest';
import simulate, {constructTouch} from '../../../util/simulate_interaction';
import land from '../../../util/fixtures/land.json';

function createMap(clickTolerance, dragPan) {
    return globalCreateMap({
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        clickTolerance: clickTolerance || 0,
        // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
        dragPan: dragPan || true,
        interactive: true
    });
}

// MouseEvent.buttons = 1 // left button
const buttons = 1;

test.skip('DragPanHandler fires dragstart, drag, and dragend events at appropriate times in response to a mouse-triggered drag', () => {
    const map = createMap();

    const dragstart = vi.fn();
    const drag      = vi.fn();
    const dragend   = vi.fn();

    map.on('dragstart', dragstart);
    map.on('drag',      drag);
    map.on('dragend',   dragend);

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mousedown(map.getCanvas());
    map._renderTaskQueue.run();
    expect(dragstart).not.toHaveBeenCalled();
    expect(drag).not.toHaveBeenCalled();
    expect(dragend).not.toHaveBeenCalled();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mousemove(window.document, {buttons, clientX: 10, clientY: 10});
    map._renderTaskQueue.run();
    expect(dragstart).toHaveBeenCalledTimes(1);
    expect(drag).toHaveBeenCalledTimes(1);
    expect(dragend).not.toHaveBeenCalled();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mouseup(window.document);
    map._renderTaskQueue.run();
    expect(dragstart).toHaveBeenCalledTimes(1);
    expect(drag).toHaveBeenCalledTimes(1);
    expect(dragend).toHaveBeenCalledTimes(1);

    map.remove();
});

test('DragPanHandler captures mousemove events during a mouse-triggered drag (receives them even if they occur outside the map)', () => {
    const map = createMap();

    const dragstart = vi.fn();
    const drag      = vi.fn();
    const dragend   = vi.fn();

    map.on('dragstart', dragstart);
    map.on('drag',      drag);
    map.on('dragend',   dragend);

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mousedown(map.getCanvas());
    map._renderTaskQueue.run();
    expect(dragstart).not.toHaveBeenCalled();
    expect(drag).not.toHaveBeenCalled();
    expect(dragend).not.toHaveBeenCalled();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mousemove(window.document.body, {buttons, clientX: 10, clientY: 10});
    map._renderTaskQueue.run();
    expect(dragstart).toHaveBeenCalledTimes(1);
    expect(drag).toHaveBeenCalledTimes(1);
    expect(dragend).not.toHaveBeenCalled();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mouseup(window.document);
    map._renderTaskQueue.run();
    expect(dragstart).toHaveBeenCalledTimes(1);
    expect(drag).toHaveBeenCalledTimes(1);
    expect(dragend).toHaveBeenCalledTimes(1);

    map.remove();
});

test.skip('DragPanHandler fires dragstart, drag, and dragend events at appropriate times in response to a touch-triggered drag', () => {
    const map = createMap();
    const target = map.getCanvas();

    const dragstart = vi.fn();
    const drag      = vi.fn();
    const dragend   = vi.fn();

    map.on('dragstart', dragstart);
    map.on('drag',      drag);
    map.on('dragend',   dragend);

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.touchstart(target, {touches: [constructTouch(target, {target, clientX: 0, clientY: 0})]});
    map._renderTaskQueue.run();
    expect(dragstart).not.toHaveBeenCalled();
    expect(drag).not.toHaveBeenCalled();
    expect(dragend).not.toHaveBeenCalled();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.touchmove(target, {touches: [constructTouch(target, {target, clientX: 10, clientY: 10})]});
    map._renderTaskQueue.run();
    expect(dragstart).toHaveBeenCalledTimes(1);
    expect(drag).toHaveBeenCalledTimes(1);
    expect(dragend).not.toHaveBeenCalled();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.touchend(target);
    map._renderTaskQueue.run();
    expect(dragstart).toHaveBeenCalledTimes(1);
    expect(drag).toHaveBeenCalledTimes(1);
    expect(dragend).toHaveBeenCalledTimes(1);

    map.remove();
});

test('DragPanHandler prevents mousemove events from firing during a drag (#1555)', () => {
    const map = createMap();

    const mousemove = vi.fn();
    map.on('mousemove', mousemove);

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mousedown(map.getCanvasContainer());
    map._renderTaskQueue.run();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mousemove(window.document, {buttons, clientX: 10, clientY: 10});
    map._renderTaskQueue.run();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mouseup(window.document);
    map._renderTaskQueue.run();

    expect(mousemove).not.toHaveBeenCalled();

    map.remove();
});

test('DragPanHandler ends a mouse-triggered drag if the window blurs', () => {
    const map = createMap();

    const dragend = vi.fn();
    map.on('dragend', dragend);

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mousedown(map.getCanvas());
    map._renderTaskQueue.run();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mousemove(window.document, {buttons, clientX: 10, clientY: 10});
    map._renderTaskQueue.run();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.blur(window);
    map._renderTaskQueue.run();

    expect(dragend).toHaveBeenCalledTimes(1);

    map.remove();
});

test('DragPanHandler does not end a touch-triggered drag if the window blurs', () => {
    const map = createMap();
    const target = map.getCanvas();

    const dragend = vi.fn();
    map.on('dragend', dragend);

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.touchstart(target, {touches: [constructTouch(target, {target, clientX: 0, clientY: 0})]});
    map._renderTaskQueue.run();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.touchmove(target, {touches: [constructTouch(target, {target, clientX: 10, clientY: 10})]});
    map._renderTaskQueue.run();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.blur(window);
    map._renderTaskQueue.run();

    expect(dragend).not.toHaveBeenCalled();

    map.remove();
});

test.skip('DragPanHandler does not end a touch-triggered drag if the window resizes', () => {
    const map = createMap();
    const target = map.getCanvas();

    const dragend = vi.fn();
    map.on('dragend', dragend);

    const drag = vi.fn();
    map.on('drag', drag);

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.touchstart(target, {touches: [constructTouch(target, {target, clientX: 0, clientY: 0})]});
    map._renderTaskQueue.run();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.touchmove(target, {touches: [constructTouch(target, {target, clientX: 10, clientY: 10})]});
    map._renderTaskQueue.run();

    map.resize();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.touchmove(target, {touches: [constructTouch(target, {target, clientX: 20, clientY: 10})]});
    map._renderTaskQueue.run();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.touchend(target);
    map._renderTaskQueue.run();

    expect(drag).toHaveBeenCalledTimes(2);
    expect(dragend).toHaveBeenCalledTimes(1);

    map.remove();
});

test('DragPanHandler requests a new render frame after each mousemove event', () => {
    const map = createMap();
    const requestFrame = vi.spyOn(map.handlers, '_requestFrame');

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mousedown(map.getCanvas());
    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mousemove(window.document, {buttons, clientX: 10, clientY: 10});
    expect(requestFrame).toHaveBeenCalled();

    map._renderTaskQueue.run();

    // https://github.com/mapbox/mapbox-gl-js/issues/6063
    requestFrame.mockClear();
    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mousemove(window.document, {buttons, clientX: 20, clientY: 20});
    expect(requestFrame).toHaveBeenCalledTimes(1);

    map.remove();
});

test('DragPanHandler can interleave with another handler', () => {
    // https://github.com/mapbox/mapbox-gl-js/issues/6106
    const map = createMap();

    const dragstart = vi.fn();
    const drag      = vi.fn();
    const dragend   = vi.fn();

    map.on('dragstart', dragstart);
    map.on('drag',      drag);
    map.on('dragend',   dragend);

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mousedown(map.getCanvas());
    map._renderTaskQueue.run();
    expect(dragstart).not.toHaveBeenCalled();
    expect(drag).not.toHaveBeenCalled();
    expect(dragend).not.toHaveBeenCalled();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mousemove(window.document, {buttons, clientX: 10, clientY: 10});
    map._renderTaskQueue.run();
    expect(dragstart).toHaveBeenCalledTimes(1);
    expect(drag).toHaveBeenCalledTimes(1);
    expect(dragend).not.toHaveBeenCalled();

    // simulate a scroll zoom
    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.wheel(map.getCanvas(), {type: 'wheel', deltaY: -simulate.magicWheelZoomDelta});
    map._renderTaskQueue.run();
    expect(dragstart).toHaveBeenCalledTimes(1);
    expect(drag).toHaveBeenCalledTimes(1);
    expect(dragend).not.toHaveBeenCalled();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mousemove(window.document, {buttons, clientX: 20, clientY: 20});
    map._renderTaskQueue.run();
    expect(dragstart).toHaveBeenCalledTimes(1);
    expect(drag).toHaveBeenCalledTimes(2);
    expect(dragend).not.toHaveBeenCalled();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mouseup(window.document);
    map._renderTaskQueue.run();
    expect(dragstart).toHaveBeenCalledTimes(1);
    expect(drag).toHaveBeenCalledTimes(2);
    expect(dragend).toHaveBeenCalledTimes(1);

    map.remove();
});

['ctrl', 'shift'].forEach((modifier) => {
    test(`DragPanHandler does not begin a drag if the ${modifier} key is down on mousedown`, () => {
        const map = createMap();
        expect(map.dragRotate.isEnabled()).toBeTruthy();

        const dragstart = vi.fn();
        const drag      = vi.fn();
        const dragend   = vi.fn();

        map.on('dragstart', dragstart);
        map.on('drag',      drag);
        map.on('dragend',   dragend);

        // eslint-disable-next-line @typescript-eslint/no-unsafe-call
        simulate.mousedown(map.getCanvas(), {buttons, [`${modifier}Key`]: true});
        map._renderTaskQueue.run();
        expect(dragstart).not.toHaveBeenCalled();
        expect(drag).not.toHaveBeenCalled();
        expect(dragend).not.toHaveBeenCalled();

        // eslint-disable-next-line @typescript-eslint/no-unsafe-call
        simulate.mousemove(map.getCanvas(), {buttons, [`${modifier}Key`]: true, clientX: 10, clientY: 10});
        map._renderTaskQueue.run();
        expect(dragstart).not.toHaveBeenCalled();
        expect(drag).not.toHaveBeenCalled();
        expect(dragend).not.toHaveBeenCalled();

        // eslint-disable-next-line @typescript-eslint/no-unsafe-call
        simulate.mouseup(map.getCanvas(), {[`${modifier}Key`]: true});
        map._renderTaskQueue.run();
        expect(dragstart).not.toHaveBeenCalled();
        expect(drag).not.toHaveBeenCalled();
        expect(dragend).not.toHaveBeenCalled();

        map.remove();
    });

    test(`DragPanHandler still ends a drag if the ${modifier} key is down on mouseup`, () => {
        const map = createMap();
        expect(map.dragRotate.isEnabled()).toBeTruthy();

        const dragstart = vi.fn();
        const drag      = vi.fn();
        const dragend   = vi.fn();

        map.on('dragstart', dragstart);
        map.on('drag',      drag);
        map.on('dragend',   dragend);

        // eslint-disable-next-line @typescript-eslint/no-unsafe-call
        simulate.mousedown(map.getCanvas());
        map._renderTaskQueue.run();
        expect(dragstart).not.toHaveBeenCalled();
        expect(drag).not.toHaveBeenCalled();
        expect(dragend).not.toHaveBeenCalled();

        // eslint-disable-next-line @typescript-eslint/no-unsafe-call
        simulate.mouseup(map.getCanvas(), {[`${modifier}Key`]: true});
        map._renderTaskQueue.run();
        expect(dragstart).not.toHaveBeenCalled();
        expect(drag).not.toHaveBeenCalled();
        expect(dragend).not.toHaveBeenCalled();

        // eslint-disable-next-line @typescript-eslint/no-unsafe-call
        simulate.mousemove(map.getCanvas(), {buttons, clientX: 10, clientY: 10});
        map._renderTaskQueue.run();
        expect(dragstart).not.toHaveBeenCalled();
        expect(drag).not.toHaveBeenCalled();
        expect(dragend).not.toHaveBeenCalled();

        map.remove();
    });
});

test('DragPanHandler does not begin a drag on right button mousedown', () => {
    const map = createMap();
    map.dragRotate.disable();

    const dragstart = vi.fn();
    const drag      = vi.fn();
    const dragend   = vi.fn();

    map.on('dragstart', dragstart);
    map.on('drag',      drag);
    map.on('dragend',   dragend);

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mousedown(map.getCanvas(), {buttons: 2, button: 2});
    map._renderTaskQueue.run();
    expect(dragstart).not.toHaveBeenCalled();
    expect(drag).not.toHaveBeenCalled();
    expect(dragend).not.toHaveBeenCalled();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mousemove(map.getCanvas(), {buttons: 2, clientX: 10, clientY: 10});
    map._renderTaskQueue.run();
    expect(dragstart).not.toHaveBeenCalled();
    expect(drag).not.toHaveBeenCalled();
    expect(dragend).not.toHaveBeenCalled();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mouseup(map.getCanvas(),   {buttons: 0, button: 2});
    map._renderTaskQueue.run();
    expect(dragstart).not.toHaveBeenCalled();
    expect(drag).not.toHaveBeenCalled();
    expect(dragend).not.toHaveBeenCalled();

    map.remove();
});

test('DragPanHandler does not end a drag on right button mouseup', () => {
    const map = createMap();
    map.dragRotate.disable();

    const dragstart = vi.fn();
    const drag      = vi.fn();
    const dragend   = vi.fn();

    map.on('dragstart', dragstart);
    map.on('drag',      drag);
    map.on('dragend',   dragend);

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mousedown(map.getCanvas());
    map._renderTaskQueue.run();
    expect(dragstart).not.toHaveBeenCalled();
    expect(drag).not.toHaveBeenCalled();
    expect(dragend).not.toHaveBeenCalled();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mousemove(window.document, {buttons, clientX: 10, clientY: 10});
    map._renderTaskQueue.run();
    expect(dragstart).toHaveBeenCalledTimes(1);
    expect(drag).toHaveBeenCalledTimes(1);
    expect(dragend).not.toHaveBeenCalled();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mousedown(window.document, {buttons: buttons + 2, button: 2});
    map._renderTaskQueue.run();
    expect(dragstart).toHaveBeenCalledTimes(1);
    expect(drag).toHaveBeenCalledTimes(1);
    expect(dragend).not.toHaveBeenCalled();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mouseup(window.document, {buttons, button: 2});
    map._renderTaskQueue.run();
    expect(dragstart).toHaveBeenCalledTimes(1);
    expect(drag).toHaveBeenCalledTimes(1);
    expect(dragend).not.toHaveBeenCalled();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mousemove(window.document, {buttons, clientX: 20, clientY: 20});
    map._renderTaskQueue.run();
    expect(dragstart).toHaveBeenCalledTimes(1);
    expect(drag).toHaveBeenCalledTimes(2);
    expect(dragend).not.toHaveBeenCalled();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mouseup(window.document);
    map._renderTaskQueue.run();
    expect(dragstart).toHaveBeenCalledTimes(1);
    expect(drag).toHaveBeenCalledTimes(2);
    expect(dragend).toHaveBeenCalledTimes(1);

    map.remove();
});

test('DragPanHandler does not begin a drag if preventDefault is called on the mousedown event', () => {
    const map = createMap();

    map.on('mousedown', e => e.preventDefault());

    const dragstart = vi.fn();
    const drag      = vi.fn();
    const dragend   = vi.fn();

    map.on('dragstart', dragstart);
    map.on('drag',      drag);
    map.on('dragend',   dragend);

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mousedown(map.getCanvas());
    map._renderTaskQueue.run();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mousemove(map.getCanvas(), {buttons, clientX: 10, clientY: 10});
    map._renderTaskQueue.run();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mouseup(map.getCanvas());
    map._renderTaskQueue.run();

    expect(dragstart).not.toHaveBeenCalled();
    expect(drag).not.toHaveBeenCalled();
    expect(dragend).not.toHaveBeenCalled();

    map.remove();
});

test('DragPanHandler does not begin a drag if preventDefault is called on the touchstart event', () => {
    const map = createMap();
    const target = map.getCanvas();

    map.on('touchstart', e => e.preventDefault());

    const dragstart = vi.fn();
    const drag      = vi.fn();
    const dragend   = vi.fn();

    map.on('dragstart', dragstart);
    map.on('drag',      drag);
    map.on('dragend',   dragend);

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.touchstart(map.getCanvas(), {touches: [constructTouch(target, {target, clientX: 0, clientY: 0})]});
    map._renderTaskQueue.run();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.touchmove(window.document, {touches: [constructTouch(target, {target, clientX: 10, clientY: 10})]});
    map._renderTaskQueue.run();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.touchend(window.document);
    map._renderTaskQueue.run();

    expect(dragstart).not.toHaveBeenCalled();
    expect(drag).not.toHaveBeenCalled();
    expect(dragend).not.toHaveBeenCalled();

    map.remove();
});

test('DragPanHandler does not begin a drag if preventDefault is called on the touchstart event (delegated)', () => {
    const map = createMap();
    const target = map.getCanvas();

    vi.spyOn(map, 'getLayer').mockImplementation(() => true);
    vi.spyOn(map, 'queryRenderedFeatures').mockImplementation(() => [{}]);

    map.on('touchstart', 'point', (e) => {
        e.preventDefault();
    });

    const dragstart = vi.fn();
    const drag      = vi.fn();
    const dragend   = vi.fn();

    map.on('dragstart', dragstart);
    map.on('drag',      drag);
    map.on('dragend',   dragend);

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.touchstart(map.getCanvas(), {touches: [constructTouch(target, {target, clientX: 0, clientY: 0})]});
    map._renderTaskQueue.run();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.touchmove(window.document, {touches: [constructTouch(target, {target, clientX: 10, clientY: 10})]});
    map._renderTaskQueue.run();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.touchend(window.document);
    map._renderTaskQueue.run();

    expect(dragstart).not.toHaveBeenCalled();
    expect(drag).not.toHaveBeenCalled();
    expect(dragend).not.toHaveBeenCalled();

    map.remove();
});

test('Dragging to the left', async () => {
    const map = createMap({
        zoom: 1,
        fadeDuration: 0,
        center: [0, 0],
        style: {
            version: 9,
            sources: {
                land: {
                    type: 'geojson',
                    data: land
                }
            },
            layers: [
                {
                    id: 'background',
                    type: 'background',
                    paint: {
                        'background-color': '#72d0f2'
                    }
                },
                {
                    id: 'land',
                    type: 'fill',
                    source: 'land',
                    paint: {
                        'fill-color': '#f0e9e1'
                    }
                }
            ]
        }
    });

    await waitFor(map, 'load');

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mousedown(map.getCanvas());
    map._renderTaskQueue.run();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mousemove(window.document, {buttons, clientX: 50, clientY: 0});
    map._renderTaskQueue.run();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mouseup(window.document);
    map._renderTaskQueue.run();

    const {lat, lng} = map.getCenter();

    expect(equalWithPrecision(-35.15596, lng, 0.001)).toBeTruthy();
    expect(equalWithPrecision(-0.00029, lat, 0.001)).toBeTruthy();
});

test('TouchPanHandler keeps the drag alive when a camera setter is called from a drag handler', () => {
    const map = createMap();
    const target = map.getCanvas();

    let dragCount = 0;
    map.on('drag', () => {
        dragCount++;
        map.setPitch(map.getPitch() + 1);
    });

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.touchstart(target, {touches: [constructTouch(target, {target, identifier: 1, clientX: 0, clientY: 0})]});
    map._renderTaskQueue.run();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.touchmove(target, {touches: [constructTouch(target, {target, identifier: 1, clientX: 0, clientY: 10})]});
    map._renderTaskQueue.run();
    expect(dragCount).toBe(1);

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.touchmove(target, {touches: [constructTouch(target, {target, identifier: 1, clientX: 0, clientY: 20})]});
    map._renderTaskQueue.run();
    expect(dragCount).toBe(2);

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.touchend(target);
    map._renderTaskQueue.run();

    map.remove();
});

test('DragPanHandler keeps the drag alive when a camera setter is called from a drag handler (GLJS-1102)', () => {
    const map = createMap();

    let dragCount = 0;
    map.on('drag', () => {
        dragCount++;
        map.setPitch(map.getPitch() + 1);
    });

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mousedown(map.getCanvas());
    map._renderTaskQueue.run();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mousemove(window.document, {buttons, clientX: 10, clientY: 10});
    map._renderTaskQueue.run();
    expect(dragCount).toBe(1);

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mousemove(window.document, {buttons, clientX: 20, clientY: 20});
    map._renderTaskQueue.run();
    expect(dragCount).toBe(2);

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mouseup(window.document);
    map._renderTaskQueue.run();

    map.remove();
});

test('map.stop() ends an in-progress drag even while the pointer is still down', () => {
    const map = createMap();

    const drag = vi.fn();
    map.on('drag', drag);

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mousedown(map.getCanvas());
    map._renderTaskQueue.run();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mousemove(window.document, {buttons, clientX: 10, clientY: 10});
    map._renderTaskQueue.run();
    expect(drag).toHaveBeenCalledTimes(1);

    // The public stop() uses keepGesture 'never' and tears down even a live gesture.
    map.stop();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mousemove(window.document, {buttons, clientX: 20, clientY: 20});
    map._renderTaskQueue.run();
    expect(drag).toHaveBeenCalledTimes(1);

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mouseup(window.document);
    map._renderTaskQueue.run();

    map.remove();
});

test('DragPanHandler#getInertiaOptions returns an empty object when no options were set', () => {
    const map = createMap();

    expect(map.dragPan.getInertiaOptions()).toEqual({});
});

test('DragPanHandler#getInertiaOptions returns the options given to enable', () => {
    const map = createMap();
    map.dragPan.enable({maxSpeed: 0});

    expect(map.dragPan.getInertiaOptions().maxSpeed).toEqual(0);
});

test('DragPanHandler#setInertiaOptions does not enable the handler', () => {
    const map = createMap();
    map.dragPan.disable();
    map.dragPan.setInertiaOptions({maxSpeed: 0});

    expect(map.dragPan.isEnabled()).toEqual(false);
});

test('DragPanHandler#setInertiaOptions replaces the inertia options', () => {
    const map = createMap();
    map.dragPan.setInertiaOptions({maxSpeed: 0, deceleration: 1000});

    expect(map.dragPan.getInertiaOptions()).toEqual({maxSpeed: 0, deceleration: 1000});
});

test('DragPanHandler#setInertiaOptions with a zero maximum speed stops the pan inertia', () => {
    const map = createMap();
    map.dragPan.setInertiaOptions({maxSpeed: 0});
    const easeTo = vi.spyOn(map, 'easeTo');

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mousedown(map.getCanvas());
    map._renderTaskQueue.run();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mousemove(window.document, {buttons, clientX: 10, clientY: 10});
    map._renderTaskQueue.run();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mousemove(window.document, {buttons, clientX: 20, clientY: 20});
    map._renderTaskQueue.run();

    // eslint-disable-next-line @typescript-eslint/no-unsafe-call
    simulate.mouseup(window.document);
    map._renderTaskQueue.run();

    expect(easeTo.mock.calls[0][0].offset).toEqual({x: 0, y: 0});
});
