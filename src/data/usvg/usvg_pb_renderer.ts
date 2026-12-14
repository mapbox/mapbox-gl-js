import {PaintOrder, PathCommand, LineCap, LineJoin, PathRule, MaskType} from './usvg_pb_decoder';
import Color from '../../style-spec/util/color';
import offscreenCanvasSupported from '../../util/offscreen_canvas_supported';

import type {RasterizationOptions} from '../../style-spec/expression/types/image_variant';
import type {UsvgTree, Icon, Group, Node, Path, Transform, ClipPath, Mask, LinearGradient, RadialGradient, Variable} from './usvg_pb_decoder';

class ColorReplacements {
    static calculate(params: RasterizationOptions['params'] = {}, variables: Variable[] = []): Map<string, Color> {
        const replacements = new Map<string, Color>();
        const variablesMap = new Map<string, Color>();

        if (Object.keys(params).length === 0) {
            return replacements;
        }

        variables.forEach((variable) => {
            variablesMap.set(variable.name, variable.rgb_color || new Color(0, 0, 0));
        });

        for (const [key, value] of Object.entries(params)) {
            const variable = variablesMap.get(key);
            if (variable) {
                replacements.set(variable.toString(), value);
            } else {
                console.warn(`Ignoring unknown image variable "${key}"`);
            }
        }

        return replacements;
    }
}

function getStyleColor(iconColor: Color, opacity: number = 255, colorReplacements: Map<string, Color>) {
    const color = colorReplacements.get(iconColor.toString()) || iconColor;
    if (opacity === 255) return color.toString();
    return new Color(color.r, color.g, color.b, color.a * opacity / 255).toString();
}

type Context = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;

// Pool of 2D contexts reused across renderIcon calls, indexed by nesting depth.
// Rendering is synchronous, so only one context per depth is live at a time.
const contextPool: Context[] = [];
let contextDepth = 0;

function acquireContext(width: number, height: number): Context {
    if (contextDepth >= contextPool.length) {
        const ctx = offscreenCanvasSupported() ?
            new OffscreenCanvas(width, height).getContext('2d', {willReadFrequently: true})! :
            document.createElement('canvas').getContext('2d', {willReadFrequently: true})!;
        contextPool.push(ctx);
    }
    const ctx = contextPool[contextDepth++]!;
    ctx.canvas.width = width;
    ctx.canvas.height = height;
    return ctx;
}

function releaseContext() {
    contextDepth--;
}

/**
 * Renders a uSVG icon to an ImageData object.
 *
 * @param icon uSVG icon.
 * @param options Rasterization options.
 * @returns ImageData object.
 */
export function renderIcon(icon: Icon, options: RasterizationOptions): ImageData {
    const colorReplacements = ColorReplacements.calculate(options.params, icon.metadata ? icon.metadata.variables : []);
    const tree = icon.usvg_tree!;

    const naturalWidth = tree.width;
    const naturalHeight = tree.height;

    const renderedWidth = Math.max(1, Math.round(naturalWidth * options.sx!)); // transform.sx
    const renderedHeight = Math.max(1, Math.round(naturalHeight * options.sy!)); // transform.sy

    // We need to apply transform to reflect icon size change
    const finalTr = new DOMMatrix([
        renderedWidth / naturalWidth, 0,
        0, renderedHeight / naturalHeight,
        0, 0
    ]);

    const context = acquireContext(renderedWidth, renderedHeight);

    renderNodes(context, finalTr, tree, tree, colorReplacements);
    const imageData = context.getImageData(0, 0, renderedWidth, renderedHeight);
    releaseContext();
    return imageData;
}

function renderNodes(context: Context, transform: DOMMatrix, tree: UsvgTree, parent: Group, colorReplacements: Map<string, Color>) {
    for (const node of parent.children) {
        renderNode(context, transform, tree, node, colorReplacements);
    }
}

function renderNode(context: Context, transform: DOMMatrix, tree: UsvgTree, node: Node, colorReplacements: Map<string, Color>) {
    if (node.group) {
        context.save();
        renderGroup(context, transform, tree, node.group, colorReplacements);
        context.restore();
    } else if (node.path) {
        context.save();
        renderPath(context, transform, tree, node.path, colorReplacements);
        context.restore();
    } else {
        assert(false, 'Not implemented');
    }
}

function shouldIsolate(group: Group, hasClipPath: boolean, hasMask: boolean): boolean {
    return group.opacity !== 255 || hasClipPath || hasMask;
}

function renderGroup(context: Context, transform: DOMMatrix, tree: UsvgTree, group: Group, colorReplacements: Map<string, Color>) {
    const mask = group.mask_idx != null ? tree.masks[group.mask_idx] : null;
    const clipPath = group.clip_path_idx != null ? tree.clip_paths[group.clip_path_idx] : null;

    if (group.transform) {
        transform = makeTransform(group.transform).preMultiplySelf(transform);
    }

    if (!shouldIsolate(group, clipPath != null, mask != null)) {
        renderNodes(context, transform, tree, group, colorReplacements);
        return;
    }

    const groupContext = acquireContext(context.canvas.width, context.canvas.height);

    renderNodes(groupContext, transform, tree, group, colorReplacements);

    if (clipPath) {
        applyClipPath(groupContext, transform, tree, clipPath);
    }
    if (mask) {
        applyMask(groupContext, transform, tree, mask, colorReplacements);
    }

    context.globalAlpha = group.opacity! / 255;
    context.drawImage(groupContext.canvas, 0, 0);
    releaseContext();
}

function renderPath(context: Context, transform: DOMMatrix, tree: UsvgTree, path: Path, colorReplacements: Map<string, Color>) {
    context.setTransform(transform);

    if (path.paint_order === PaintOrder.PAINT_ORDER_FILL_AND_STROKE) {
        fillPath(context, tree, path, colorReplacements);
        strokePath(context, tree, path, colorReplacements);
    } else {
        strokePath(context, tree, path, colorReplacements);
        fillPath(context, tree, path, colorReplacements);
    }
}

function fillPath(context: Context, tree: UsvgTree, path: Path, colorReplacements: Map<string, Color>) {
    const fill = path.fill;
    if (!fill) return;

    const alpha = fill.opacity! / 255;

    context.save();

    context.beginPath();
    buildPath(path, context);

    switch (fill.paint) {
    case 'rgb_color': {
        context.fillStyle = getStyleColor(fill.rgb_color!, fill.opacity, colorReplacements);
        break;
    }
    case 'linear_gradient_idx': {
        const linearGradient = tree.linear_gradients[fill.linear_gradient_idx!]!;
        if (linearGradient.transform) {
            context.setTransform(makeTransform(linearGradient.transform).preMultiplySelf(context.getTransform()));
        }
        context.fillStyle = convertLinearGradient(context, linearGradient, alpha, colorReplacements);
        break;
    }
    case 'radial_gradient_idx': {
        const radialGradient = tree.radial_gradients[fill.radial_gradient_idx!]!;
        if (radialGradient.transform) {
            context.setTransform(makeTransform(radialGradient.transform).preMultiplySelf(context.getTransform()));
        }
        context.fillStyle = convertRadialGradient(context, radialGradient, alpha, colorReplacements);
    }
    }

    context.fill(getFillRule(path));
    context.restore();
}

function getFillRule(path: Path): CanvasFillRule | undefined {
    return path.rule === PathRule.PATH_RULE_NON_ZERO ? 'nonzero' :
        path.rule === PathRule.PATH_RULE_EVEN_ODD ? 'evenodd' : undefined;
}

function strokePath(context: Context, tree: UsvgTree, path: Path, colorReplacements: Map<string, Color>) {
    const stroke = path.stroke;
    if (!stroke) return;

    const hasCap = stroke.linecap === LineCap.LINE_CAP_ROUND || stroke.linecap === LineCap.LINE_CAP_SQUARE;
    const path2d = buildPath(path, new Path2D(), hasCap ? stroke.width! * 1e-3 : 0);
    context.lineWidth = stroke.width!;
    context.miterLimit = stroke.miterlimit!;
    context.setLineDash(stroke.dasharray);
    context.lineDashOffset = stroke.dashoffset!;

    const alpha = stroke.opacity! / 255;

    switch (stroke.paint) {
    case 'rgb_color': {
        context.strokeStyle = getStyleColor(stroke.rgb_color!, stroke.opacity, colorReplacements);
        break;
    }
    case 'linear_gradient_idx':
        context.strokeStyle = convertLinearGradient(context, tree.linear_gradients[stroke.linear_gradient_idx!]!, alpha, colorReplacements, true);
        break;
    case 'radial_gradient_idx':
        context.strokeStyle = convertRadialGradient(context, tree.radial_gradients[stroke.radial_gradient_idx!]!, alpha, colorReplacements, true);
    }

    switch (stroke.linejoin) {
    case LineJoin.LINE_JOIN_MITER_CLIP:
    case LineJoin.LINE_JOIN_MITER:
        context.lineJoin = 'miter';
        break;
    case LineJoin.LINE_JOIN_ROUND:
        context.lineJoin = 'round';
        break;
    case LineJoin.LINE_JOIN_BEVEL:
        context.lineJoin = 'bevel';
    }

    switch (stroke.linecap) {
    case LineCap.LINE_CAP_BUTT:
        context.lineCap = 'butt';
        break;
    case LineCap.LINE_CAP_ROUND:
        context.lineCap = 'round';
        break;
    case LineCap.LINE_CAP_SQUARE:
        context.lineCap = 'square';
    }

    context.stroke(path2d);
}

function convertLinearGradient(context: Context, gradient: LinearGradient, alpha: number, colorReplacements: Map<string, Color>, transformGradient: boolean = false): CanvasGradient | string {
    if (gradient.stops.length === 1) {
        const stop = gradient.stops[0]!;
        return getStyleColor(stop.rgb_color!, stop.opacity! * alpha, colorReplacements);
    }

    const {x1, y1, x2, y2} = gradient;
    let start = new DOMPoint(x1, y1);
    let end = new DOMPoint(x2, y2);

    if (transformGradient) {
        const tr = makeTransform(gradient.transform);
        start = tr.transformPoint(start);
        end = tr.transformPoint(end);
    }

    const linearGradient = context.createLinearGradient(start.x, start.y, end.x, end.y);
    for (const stop of gradient.stops) {
        linearGradient.addColorStop(stop.offset!, getStyleColor(stop.rgb_color!, stop.opacity! * alpha, colorReplacements));
    }

    return linearGradient;
}

function convertRadialGradient(context: Context, gradient: RadialGradient, alpha: number, colorReplacements: Map<string, Color>, transformGradient: boolean = false): CanvasGradient | string {
    if (gradient.stops.length === 1) {
        const stop = gradient.stops[0]!;
        return getStyleColor(stop.rgb_color!, stop.opacity! * alpha, colorReplacements);
    }

    const tr = makeTransform(gradient.transform);
    const {fx, fy, fr, cx, cy, r} = gradient;
    let start = new DOMPoint(fx, fy);
    let end = new DOMPoint(cx, cy);
    let r1 = fr!;
    let r2 = r!;

    if (transformGradient) {
        start = tr.transformPoint(start);
        end = tr.transformPoint(end);
        const uniformScale = (tr.a + tr.d) / 2;
        r1 = fr! * uniformScale;
        r2 = gradient.r! * uniformScale;
    }

    const radialGradient = context.createRadialGradient(start.x, start.y, r1, end.x, end.y, r2);
    for (const stop of gradient.stops) {
        radialGradient.addColorStop(stop.offset!, getStyleColor(stop.rgb_color!, stop.opacity! * alpha, colorReplacements));
    }

    return radialGradient;
}

function renderClipPath(context: Context, transform: DOMMatrix, tree: UsvgTree, clipPath: ClipPath) {
    const tr = clipPath.transform ? makeTransform(clipPath.transform).preMultiplySelf(transform) : transform;
    const groupContext = acquireContext(context.canvas.width, context.canvas.height);

    for (const node of clipPath.children) {
        if (node.group) {
            renderClipPath(groupContext, tr, tree, node.group);

        } else if (node.path) {
            const path = node.path;
            const path2d = new Path2D();
            path2d.addPath(makePath2d(path), tr);
            groupContext.fill(path2d, getFillRule(path));
        }
    }

    const selfClipPath = clipPath.clip_path_idx != null ? tree.clip_paths[clipPath.clip_path_idx] : null;
    if (selfClipPath) {
        applyClipPath(groupContext, tr, tree, selfClipPath);
    }

    context.globalCompositeOperation = 'source-over';
    context.drawImage(groupContext.canvas, 0, 0);
    releaseContext();
}

function applyClipPath(context: Context, transform: DOMMatrix, tree: UsvgTree, clipPath: ClipPath) {
    const maskContext = acquireContext(context.canvas.width, context.canvas.height);

    renderClipPath(maskContext, transform, tree, clipPath);

    // Canvas doesn't support mixed fill rules in a single clip path, so we'll use masking via canvas compositing instead of context.clip
    context.globalCompositeOperation = 'destination-in';
    context.drawImage(maskContext.canvas, 0, 0);
    releaseContext();
}

function applyMask(context: Context, transform: DOMMatrix, tree: UsvgTree, mask: Mask, colorReplacements: Map<string, Color>) {
    if (mask.children.length === 0) {
        return;
    }

    const childMask = mask.mask_idx != null ? tree.masks[mask.mask_idx] : null;
    if (childMask) {
        applyMask(context, transform, tree, childMask, colorReplacements);
    }

    const width = context.canvas.width;
    const height = context.canvas.height;

    const maskContext = acquireContext(width, height);

    // clip mask to its defined size
    const maskWidth = mask.width;
    const maskHeight = mask.height;
    const maskLeft = mask.left;
    const maskTop = mask.top;
    const clipPath = new Path2D();
    const rect = new Path2D();
    rect.rect(maskLeft!, maskTop!, maskWidth!, maskHeight!);
    clipPath.addPath(rect, transform);
    maskContext.clip(clipPath);

    for (const node of mask.children) {
        renderNode(maskContext, transform, tree, node, colorReplacements);
    }

    const maskImageData = maskContext.getImageData(0, 0, width, height);
    const maskData = maskImageData.data;

    if (mask.mask_type === MaskType.MASK_TYPE_LUMINANCE) {
        // Set alpha to luminance
        for (let i = 0; i < maskData.length; i += 4) {
            const r = maskData[i]!;
            const g = maskData[i + 1]!;
            const b = maskData[i + 2]!;
            const a = maskData[i + 3]! / 255;
            const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
            maskData[i + 3] = luminance * a;
        }
    }

    maskContext.putImageData(maskImageData, 0, 0);

    context.globalCompositeOperation = 'destination-in';
    context.drawImage(maskContext.canvas, 0, 0);
    releaseContext();
}

// Transform
// sx kx tx
// ky sy ty
//  0  0  1
function makeTransform(transform?: Transform) {
    return transform ?
        new DOMMatrix([transform.sx!, transform.ky!, transform.kx!, transform.sy!, transform.tx!, transform.ty!]) :
        new DOMMatrix();
}

/**
 * Replays a uSVG path onto a canvas path.
 *
 * @param zeroLengthExtent Length of a horizontal segment added to each zero-length subpath.
 * SVG draws round and square caps on zero-length subpaths, but canvas drops them (each browser differently);
 * the added segment makes every browser draw the caps. SVG would orient square caps along the nearest
 * non-zero segment instead, when the path has one.
 */
function buildPath<T extends CanvasPath = Path2D>(path: Path, path2d: T, zeroLengthExtent: number = 0): T {
    const step = path.step!;

    let x = path.diffs[0]! * step;
    let y = path.diffs[1]! * step;
    path2d.moveTo(x, y);

    // tracked per subpath, reset at each moveTo and closePath
    let subpathStartX = x;
    let subpathStartY = y;
    let subpathHasSegment = false;
    let subpathStaysAtStart = true;
    const extendIfZeroLength = (): boolean => {
        if (zeroLengthExtent <= 0 || !subpathHasSegment || !subpathStaysAtStart) return false;
        path2d.lineTo(subpathStartX + zeroLengthExtent, subpathStartY);
        return true;
    };

    for (let i = 0, j = 2; i < path.commands.length; i++) {
        switch (path.commands[i]) {
        case PathCommand.PATH_COMMAND_MOVE: {
            extendIfZeroLength();
            x += path.diffs[j++]! * step;
            y += path.diffs[j++]! * step;
            path2d.moveTo(x, y);
            subpathStartX = x;
            subpathStartY = y;
            subpathHasSegment = false;
            subpathStaysAtStart = true;
            break;
        }
        case PathCommand.PATH_COMMAND_LINE: {
            x += path.diffs[j++]! * step;
            y += path.diffs[j++]! * step;
            path2d.lineTo(x, y);
            subpathHasSegment = true;
            subpathStaysAtStart = subpathStaysAtStart && x === subpathStartX && y === subpathStartY;
            break;
        }
        case PathCommand.PATH_COMMAND_QUAD: {
            const cpx = x + path.diffs[j++]! * step;
            const cpy = y + path.diffs[j++]! * step;
            x = cpx + path.diffs[j++]! * step;
            y = cpy + path.diffs[j++]! * step;
            path2d.quadraticCurveTo(cpx, cpy, x, y);
            subpathHasSegment = true;
            subpathStaysAtStart = subpathStaysAtStart && cpx === subpathStartX && cpy === subpathStartY && x === subpathStartX && y === subpathStartY;
            break;
        }
        case PathCommand.PATH_COMMAND_CUBIC: {
            const cp1x = x + path.diffs[j++]! * step;
            const cp1y = y + path.diffs[j++]! * step;
            const cp2x = cp1x + path.diffs[j++]! * step;
            const cp2y = cp1y + path.diffs[j++]! * step;
            x = cp2x + path.diffs[j++]! * step;
            y = cp2y + path.diffs[j++]! * step;
            path2d.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, x, y);
            subpathHasSegment = true;
            subpathStaysAtStart = subpathStaysAtStart && cp1x === subpathStartX && cp1y === subpathStartY && cp2x === subpathStartX && cp2y === subpathStartY && x === subpathStartX && y === subpathStartY;
            break;
        }
        case PathCommand.PATH_COMMAND_CLOSE: {
            // `M x y Z` counts as a zero-length subpath too; closing one would make Chrome drop it again,
            // so it stays open and the next subpath starts back at the start point as closePath() would
            subpathHasSegment = true;
            if (extendIfZeroLength()) {
                path2d.moveTo(subpathStartX, subpathStartY);
            } else {
                path2d.closePath();
            }
            subpathHasSegment = false;
            subpathStaysAtStart = true;
            break;
        }
        default:
            assert(false, `Unknown path command "${path.commands[i]}"`);
        }
    }

    // An open last subpath has no following moveTo to trigger this check; a closed one was handled at its close
    extendIfZeroLength();

    return path2d;
}

function makePath2d(path: Path): Path2D {
    return buildPath(path, new Path2D());
}

function assert(condition: boolean, message: string) {
    console.assert(condition, message);
}