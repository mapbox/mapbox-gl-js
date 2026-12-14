import {ownId, OWN_PREFIX, pick, propertiesSchema, throwErrorEvents, watched} from './utils';

import type {GeoJSON} from 'geojson';
import type {Map as MapboxMap, SourceSpecification} from 'mapbox-gl';
import type {MapboxWebMCPTool} from '../index';
import type {Infer, ObjectSchema} from '../schema';

const sourceId = {type: 'string'} as const;
const properties = {...propertiesSchema, description: 'Select source fields. Missing fields return null.'} as const;
const inputSchema = {
    type: 'object',
    oneOf: [
        {type: 'object', properties: {action: {enum: ['list']}, properties}, required: ['action'], additionalProperties: false},
        {type: 'object', properties: {action: {enum: ['get']}, sourceId, properties}, required: ['action'], additionalProperties: false},
        {
            type: 'object',
            properties: {action: {enum: ['add']}, sourceId, source: {type: 'object', description: 'A GL JS source specification.'}, properties},
            required: ['action', 'source'],
            additionalProperties: false
        },
        {type: 'object', properties: {action: {enum: ['remove']}, sourceId, properties}, required: ['action'], additionalProperties: false},
        {
            type: 'object',
            properties: {action: {enum: ['set']}, sourceId, data: {type: ['object', 'string'], description: 'GeoJSON or its URL.'}, properties},
            required: ['action', 'data'],
            additionalProperties: false
        }
    ]
} as const satisfies ObjectSchema;
type Input = Infer<typeof inputSchema>;
type Of<A extends Input['action']> = Extract<Input, {action: A}>;

function listSources(map: MapboxMap) {
    return Object.entries(map.getStyle().sources).map(([id, spec]) => ({...spec, id}));
}

function sourceIn(map: MapboxMap, id: string, properties: string[] | undefined) {
    return pick({...map.getStyle().sources[id], id}, properties);
}

function getSource(map: MapboxMap, {sourceId, properties}: Of<'get'>) {
    if (sourceId === undefined) throw new Error('Give a sourceId. List the sources to see them.');
    if (!map.getStyle().sources[sourceId]) throw new Error(`No source "${sourceId}" in the root style. List the sources to see them.`);
    return sourceIn(map, sourceId, properties);
}

async function addSource(map: MapboxMap, {sourceId, source, properties}: Of<'add'>) {
    const own = ownId('source', sourceId);
    const {failed, rendered} = await watched(map, own, () => map.addSource(own, source as SourceSpecification));
    if (failed) {
        map.removeSource(own);
        throw failed;
    }
    return {value: sourceIn(map, own, properties), ...rendered};
}

function removeSource(map: MapboxMap, {sourceId, properties}: Of<'remove'>) {
    const own = ownId('source', sourceId);
    throwErrorEvents(map, () => map.removeSource(own));
    return listSources(map).filter((s) => s.id.startsWith(OWN_PREFIX)).map((s) => pick(s, properties ?? ['id', 'type']));
}

async function setData(map: MapboxMap, {sourceId, data, properties}: Of<'set'>) {
    const own = ownId('source', sourceId);
    const source = map.getSource(own);
    if (source?.type !== 'geojson') throw new Error(`No GeoJSON source "${own}". List the sources to see them.`);
    const {failed, rendered} = await watched(map, own, () => source.setData(data as GeoJSON | string));
    if (failed) throw failed;
    return {value: sourceIn(map, own, properties), ...rendered};
}

export const source: MapboxWebMCPTool<typeof inputSchema> = {
    title: 'Sources',
    description: `Read or edit root style sources. Use "list" to find source ids for layers or terrain. "list" and "remove" return id and type by default. "remove" lists the remaining sources with the "${OWN_PREFIX}" prefix. Before "remove", remove dependent layers. If terrain uses the source, change or disable terrain with style "set" first.
Use sourceId with that prefix to add a source, replace its GeoJSON data with "set", or remove it. "get", "add" and "set" return the full source by default. For large GeoJSON, pass properties ["id", "type"] to omit data from the result.`,
    inputSchema,
    execute(input, map) {
        switch (input.action) {
        case 'list': return {value: listSources(map).map((s) => pick(s, input.properties ?? ['id', 'type']))};
        case 'get': return {value: getSource(map, input)};
        case 'add': return addSource(map, input);
        case 'remove': return {value: removeSource(map, input)};
        case 'set': return setData(map, input);
        }
    }
};
