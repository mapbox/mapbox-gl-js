import {applyEach, features, filterSchema, idle, importStyle, isToolFilter, ownId, OWN_PREFIX, pick, propertiesSchema, target, throwErrorEvents, TOOL_FILTER, watched} from './utils';

import type {FilterSpecification, LayerSpecification, Map as MapboxMap} from 'mapbox-gl';
import type {MapboxWebMCPTool} from '../index';
import type {Infer, ObjectSchema} from '../schema';

const layerId = {type: 'string'} as const;
const importId = {type: 'string'} as const;
const properties = {...propertiesSchema, description: 'Select layer fields such as ["id", "paint"]. Missing fields return null.'} as const;
const inputSchema = {
    type: 'object',
    oneOf: [
        {type: 'object', properties: {action: {enum: ['list']}, importId, properties}, required: ['action'], additionalProperties: false},
        {type: 'object', properties: {action: {enum: ['get']}, layerId, importId, properties}, required: ['action'], additionalProperties: false},
        {
            type: 'object',
            properties: {
                action: {enum: ['set']},
                layerId,
                importId,
                filter: {...filterSchema, type: ['array', 'null'], description: `${filterSchema.description} It combines with the style's filter. Use null to remove the tool's filter. For a root style layer, matched counts source features that pass the resulting filter, or error explains why GL JS could not count them.`},
                layout: {type: 'object'},
                paint: {type: 'object'}
            },
            required: ['action'],
            additionalProperties: false
        },
        {
            type: 'object',
            properties: {action: {enum: ['add']}, layer: {type: 'object', description: 'A GL JS layer specification.'}, beforeId: {type: 'string', description: 'Insert before this existing layer id in the same slot.'}, properties},
            required: ['action', 'layer'],
            additionalProperties: false
        },
        {type: 'object', properties: {action: {enum: ['remove']}, layerId, properties}, required: ['action'], additionalProperties: false}
    ]
} as const satisfies ObjectSchema;
type Input = Infer<typeof inputSchema>;
type Of<A extends Input['action']> = Extract<Input, {action: A}>;
type Group = 'filter' | 'layout' | 'paint';
type Layer = {id: string; filter?: FilterSpecification} & Partial<Record<'layout' | 'paint', Record<string, unknown>>>;

function styleIn(map: MapboxMap, importId: string | undefined) {
    const spec = importId ? importStyle(map, importId) : undefined;
    return {spec, layers: (spec?.data ?? map.getStyle()).layers};
}

function layerIn(map: MapboxMap, layerId: string | undefined, importId: string | undefined) {
    if (layerId === undefined) throw new Error('Give a layerId. List the layers to see them.');
    const {spec, layers} = styleIn(map, importId);
    const layer = layers.find(({id}) => id === layerId) as Layer | undefined;
    if (!layer) throw new Error(`No layer "${layerId}" ${importId ? `in import "${importId}"` : 'in the root style'}. List the layers to see them.`);
    return {spec, layer};
}

function setPart(map: MapboxMap, {layerId, importId}: Of<'set'>, group: Group, name: string, value: unknown) {
    const {spec, layer} = layerIn(map, layerId, importId);
    const id = layer.id;
    if (group === 'filter') {
        const app = (isToolFilter(layer.filter) ? (layer.filter as unknown[])[3] as FilterSpecification | undefined : layer.filter) ?? null;
        value = value === null ? app : ['all', TOOL_FILTER, value, ...(app !== null ? [app] : [])];
    }
    if (!spec) {
        if (group === 'filter') map.setFilter(id, value as FilterSpecification | null);
        else if (group === 'layout') map.setLayoutProperty(id, name as never, value as never);
        else map.setPaintProperty(id, name as never, value as never);
        return;
    }
    const next = structuredClone(spec);
    const copy = next.data!.layers.find((l) => l.id === id) as Layer;
    const values = group === 'filter' ? copy as Record<string, unknown> : (copy[group] ??= {});
    if (value === null) delete values[name];
    else values[name] = value;
    map.updateImport(next.id, next);
}

async function setLayer(map: MapboxMap, input: Of<'set'>) {
    const {layerId, importId, filter} = input;
    const [layout, paint] = [input.layout, input.paint] as (Record<string, unknown> | undefined)[];
    const parts = [
        ...(filter !== undefined ? [['filter', 'filter', filter]] : []),
        ...Object.entries(layout ?? {}).map(([name, value]) => ['layout', name, value]),
        ...Object.entries(paint ?? {}).map(([name, value]) => ['paint', name, value])
    ] as [Group, string, unknown][];
    if (!parts.length) throw new Error('Give filter, layout or paint.');
    applyEach(map, parts.map(([group, name, value]) => [name, () => setPart(map, input, group, name, value)]), 'The other parts changed. Get the layer to see it.');
    const rendered = await idle(map);
    const {layer} = layerIn(map, layerId, importId);
    const read = (group: 'layout' | 'paint', given?: object) => given && {[group]: Object.fromEntries(Object.keys(given).map((name) => [name, layer[group]?.[name] ?? null]))};
    let count = {};
    if (filter !== undefined && !importId) {
        try {
            count = {matched: features(map, target(map, {layerId: layer.id})).length};
        } catch (e) {
            count = {error: e instanceof Error ? e.message : String(e)};
        }
    }
    return {
        value: {
            layerId,
            ...(filter !== undefined && {filter: isToolFilter(layer.filter) ? (layer.filter as unknown[])[2] : null}),
            ...read('layout', layout),
            ...read('paint', paint),
            ...count
        },
        ...rendered
    };
}

function getLayer(map: MapboxMap, {layerId, importId, properties}: Of<'get'>) {
    return pick(layerIn(map, layerId, importId).layer, properties);
}

function listLayers(map: MapboxMap, {importId, properties}: Of<'list'>) {
    return styleIn(map, importId).layers.map((l) => pick(l, properties ?? ['id', 'type', 'source', 'source-layer']));
}

async function addLayer(map: MapboxMap, {layer: spec, beforeId, properties}: Of<'add'>) {
    const id = ownId('layer', (spec as {id?: string}).id);
    const hadLayer = Boolean(map.getLayer(id));
    const hadSource = Boolean(map.getSource(id));
    try {
        // GL JS adds an inline source under the layer id before it checks the layer, and loads it after addLayer returns.
        const {failed, rendered} = await watched(map, id, () => map.addLayer(spec as LayerSpecification, beforeId));
        if (failed) throw failed;
        return {value: pick(map.getStyle().layers.find((l) => l.id === id)!, properties), ...rendered};
    } catch (e) {
        if (!hadLayer && map.getLayer(id)) map.removeLayer(id);
        if (!hadSource && map.getSource(id)) map.removeSource(id);
        throw e;
    }
}

async function removeLayer(map: MapboxMap, {layerId, properties = ['id', 'type']}: Of<'remove'>) {
    const id = ownId('layer', layerId);
    throwErrorEvents(map, () => map.removeLayer(id));
    const rendered = await idle(map);
    return {value: map.getStyle().layers.filter((l) => l.id.startsWith(OWN_PREFIX)).map((l) => pick(l, properties)), ...rendered};
}

export const layer: MapboxWebMCPTool<typeof inputSchema> = {
    title: 'Layers',
    description: `Read or edit style layers. Pass importId to read or edit a layer in an imported style.
"list" returns id, type, source and source-layer by default. Use a layer id from "list" for "get", "set" or "remove".
For "set", use null for a paint or layout property to reset it. If any change fails, read the layer to check which changes applied.
"add" requires layer.id and "remove" requires layerId. Both work on root style layers with ids starting with "${OWN_PREFIX}". "remove" returns the remaining layers with that prefix, with id and type by default.`,
    inputSchema,
    execute(input, map) {
        switch (input.action) {
        case 'list': return {value: listLayers(map, input)};
        case 'get': return {value: getLayer(map, input)};
        case 'set': return setLayer(map, input);
        case 'add': return addLayer(map, input);
        case 'remove': return removeLayer(map, input);
        }
    }
};
