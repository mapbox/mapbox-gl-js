import {applyEach, each, lngLatSchema, pick} from './utils';

import type {Map as MapboxMap, Popup, PopupOptions} from 'mapbox-gl';
import type {MapboxGLModule, MapboxWebMCPTool} from '../index';
import type {Infer, ObjectSchema} from '../schema';

export const popupOptionsSchema = {
    type: 'object',
    properties: {
        text: {type: 'string'},
        html: {type: 'string', description: 'HTML content. If you also pass text, html replaces it.'},
        closeButton: {type: 'boolean'},
        closeOnClick: {type: 'boolean', description: 'Set false to keep the popup open when the user clicks the map.'},
        closeOnMove: {type: 'boolean'},
        focusAfterOpen: {type: 'boolean'},
        anchor: {type: 'string'},
        offset: {type: ['number', 'array', 'object'], description: 'Offset in pixels. Pass a distance, an [x, y] pair, or an object mapping anchor names to [x, y] pairs.'},
        className: {type: 'string'},
        maxWidth: {type: 'string', description: 'CSS max-width, such as "300px". Use "none" to size to the content.'},
        altitude: {type: 'number'}
    },
    additionalProperties: false
} as const;

export function newPopup(mapboxgl: MapboxGLModule, elementId: string, {text, html, ...options}: Infer<typeof popupOptionsSchema>): Popup {
    const popup = new mapboxgl.Popup(options as PopupOptions);
    if (text !== undefined) popup.setText(text);
    if (html !== undefined) popup.setHTML(html);
    // GL JS makes a new popup element each time the popup opens.
    popup.on('open', () => {
        popup.getElement()!.id = elementId;
    });
    return popup;
}

const ids = {type: 'array', items: {type: 'string'}} as const;
const properties = {type: 'array', items: {enum: ['id', 'lngLat', 'maxWidth']}} as const;
const inputSchema = {
    type: 'object',
    oneOf: [
        {
            type: 'object',
            properties: {action: {enum: ['list']}, properties},
            required: ['action'],
            additionalProperties: false
        },
        {
            type: 'object',
            properties: {
                action: {enum: ['add']},
                popups: {type: 'array', items: {type: 'object', properties: {lngLat: lngLatSchema, ...popupOptionsSchema.properties}, required: ['lngLat'], additionalProperties: false}, default: []},
                properties
            },
            required: ['action'],
            additionalProperties: false
        },
        {
            type: 'object',
            properties: {
                action: {enum: ['set']},
                popups: {
                    type: 'array',
                    items: {
                        type: 'object',
                        properties: {id: {type: 'string', description: 'Required for each update. Use a popup id from "add" or "list".'}, lngLat: lngLatSchema, text: popupOptionsSchema.properties.text, html: popupOptionsSchema.properties.html},
                        additionalProperties: false
                    },
                    default: []
                },
                properties
            },
            required: ['action'],
            additionalProperties: false
        },
        {type: 'object', properties: {action: {enum: ['remove']}, ids, properties}, required: ['action'], additionalProperties: false}
    ]
} as const satisfies ObjectSchema;
type Input = Infer<typeof inputSchema>;
type Of<A extends Input['action']> = Extract<Input, {action: A}>;
type Popups = Map<string, Popup>;

const mapPopups = new WeakMap<MapboxMap, Popups>();
let popupsOnPage = 0;

function open(popups: Popups): Popups {
    return new Map([...popups].filter(([, popup]) => popup.isOpen()));
}

function listPopups(popups: Popups) {
    return Array.from(popups, ([id, popup]) => {
        const {lng, lat} = popup.getLngLat();
        return {id, lngLat: {lng, lat}, maxWidth: popup.getMaxWidth()};
    });
}

function addPopups(map: MapboxMap, mapboxgl: MapboxGLModule, popups: Popups, {popups: given}: Of<'add'>) {
    if (!given.length) throw new Error('Give the popups to add.');
    const added: string[] = [];
    applyEach(map, given.map(({lngLat, ...options}, i) => [`popups[${i}]`, () => {
        const id = `mapbox-webmcp-popup-${++popupsOnPage}`;
        const popup = newPopup(mapboxgl, id, options).setLngLat([lngLat.lng, lngLat.lat]).addTo(map);
        popups.set(id, popup);
        added.push(id);
    }]), 'The other popups opened. List the popups to see them.');
    return listPopups(open(popups)).filter((p) => added.includes(p.id));
}

function setPopups(map: MapboxMap, popups: Popups, {popups: given}: Of<'set'>) {
    if (!given.length) throw new Error('Give the popups to update, each with its id.');
    const unique = each(map, open(popups), 'Popup', given.map(({id}) => id ?? ''), 'update', (popup, id) => given.filter((input) => input.id === id).flatMap(({lngLat, text, html}) => {
        const parts: [string, () => unknown][] = [];
        if (lngLat) parts.push([`Popup "${id}" lngLat`, () => popup.setLngLat([lngLat.lng, lngLat.lat])]);
        if (text !== undefined) parts.push([`Popup "${id}" text`, () => popup.setText(text)]);
        if (html !== undefined) parts.push([`Popup "${id}" html`, () => popup.setHTML(html)]);
        return parts;
    }));
    return listPopups(open(popups)).filter((p) => unique.includes(p.id));
}

function removePopups(map: MapboxMap, popups: Popups, {ids}: Of<'remove'>) {
    each(map, open(popups), 'Popup', ids, 'remove', (popup, id) => [[`Popup "${id}"`, () => {
        popup.remove();
        popups.delete(id);
    }]]);
    return listPopups(open(popups));
}

export const popup: MapboxWebMCPTool<typeof inputSchema> = {
    title: 'Popups',
    description: `Open or edit standalone popups. Use the marker tool for popups that open on marker click.
Use ids from "add" or "list" to edit or remove open popups. "remove" returns the remaining open popups. If a batch reports an error, check which changes applied before retrying. Use "list" for open ids and positions. Inspect the map to verify text or HTML changes.`,
    inputSchema,
    execute(input, map, mapboxgl) {
        const popups: Popups = mapPopups.get(map) ?? new Map<string, Popup>();
        mapPopups.set(map, popups);
        switch (input.action) {
        case 'list': return {value: listPopups(open(popups)).map((p) => pick(p, input.properties))};
        case 'add': return {value: addPopups(map, mapboxgl, popups, input).map((p) => pick(p, input.properties))};
        case 'set': return {value: setPopups(map, popups, input).map((p) => pick(p, input.properties))};
        case 'remove': return {value: removePopups(map, popups, input).map((p) => pick(p, input.properties))};
        }
    }
};
