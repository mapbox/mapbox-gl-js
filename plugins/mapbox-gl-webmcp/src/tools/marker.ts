import {newPopup, popupOptionsSchema} from './popup';
import {applyEach, each, lngLatSchema, pick} from './utils';

import type {Map as MapboxMap, Marker, MarkerOptions} from 'mapbox-gl';
import type {MapboxGLModule, MapboxWebMCPTool} from '../index';
import type {Infer, ObjectSchema} from '../schema';

const markerFields = {
    id: {type: 'string', description: 'A marker id from "add" or "list".'},
    lngLat: lngLatSchema,
    html: {type: 'string', description: 'An element in place of the default marker.'},
    color: {type: 'string'},
    scale: {type: 'number'},
    anchor: {type: 'string'},
    offset: {type: 'array', items: {type: 'number'}, description: '[x, y] in pixels. Negative x moves left and negative y moves up.'},
    rotation: {type: 'number'},
    rotationAlignment: {type: 'string'},
    pitchAlignment: {type: 'string'},
    occludedOpacity: {type: 'number'},
    className: {type: 'string'},
    altitude: {type: 'number'},
    draggable: {type: 'boolean'},
    clickTolerance: {type: 'number'},
    popup: {...popupOptionsSchema, description: 'The popup that a click on the marker opens.'},
    popupOpen: {type: 'boolean', description: 'Open or close the marker popup. The marker needs a popup.'}
} as const;
const {id: markerId, ...newMarkerFields} = markerFields;
const {lngLat, rotation, draggable, popup, popupOpen} = markerFields;
const properties = {type: 'array', items: {enum: ['id', 'lngLat', 'offset', 'rotation', 'rotationAlignment', 'pitchAlignment', 'occludedOpacity', 'altitude', 'draggable', 'popup']}, description: 'A marker without a popup returns null for popup.'} as const;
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
                markers: {type: 'array', items: {type: 'object', properties: newMarkerFields, additionalProperties: false}, default: []},
                properties
            },
            required: ['action'],
            additionalProperties: false
        },
        {
            type: 'object',
            properties: {
                action: {enum: ['set']},
                markers: {type: 'array', items: {type: 'object', properties: {id: markerId, lngLat, rotation, draggable, popup, popupOpen}, additionalProperties: false}, default: []},
                properties
            },
            required: ['action'],
            additionalProperties: false
        },
        {type: 'object', properties: {action: {enum: ['remove']}, ids: {type: 'array', items: {type: 'string'}}, properties}, required: ['action'], additionalProperties: false}
    ]
} as const satisfies ObjectSchema;
type Input = Infer<typeof inputSchema>;
type Of<A extends Input['action']> = Extract<Input, {action: A}>;
type Markers = Map<string, Marker>;

const mapMarkers = new WeakMap<MapboxMap, Markers>();
let markersOnPage = 0;

function shown(map: MapboxMap, markers: Markers): Markers {
    return new Map([...markers].filter(([, marker]) => map.getContainer().contains(marker.getElement())));
}

function listMarkers(markers: Markers) {
    return Array.from(markers, ([id, marker]) => {
        const {lng, lat} = marker.getLngLat();
        const {x, y} = marker.getOffset();
        const popup = marker.getPopup();
        return {
            id, lngLat: {lng, lat},
            offset: [x, y],
            rotation: marker.getRotation(),
            rotationAlignment: marker.getRotationAlignment(),
            pitchAlignment: marker.getPitchAlignment(),
            occludedOpacity: marker.getOccludedOpacity(),
            altitude: marker.getAltitude(),
            draggable: marker.isDraggable(),
            ...(popup && {popup: {isOpen: popup.isOpen()}})
        };
    });
}

function setPopupOpen(marker: Marker, open: boolean): void {
    const popup = marker.getPopup();
    if (!popup) throw new Error('The marker has no popup.');
    if (popup.isOpen() !== open) marker.togglePopup();
}

function addMarker(map: MapboxMap, mapboxgl: MapboxGLModule, markers: Markers, {lngLat, html, popup: popupInput, popupOpen: __, ...options}: Of<'add'>['markers'][number]): string {
    if (!lngLat) throw new Error('A marker needs a lngLat.');
    const id = `mapbox-webmcp-marker-${++markersOnPage}`;
    let element: HTMLElement | undefined;
    if (html !== undefined) {
        element = map.getContainer().ownerDocument.createElement('div');
        element.innerHTML = html;
    }
    const marker = new mapboxgl.Marker({...options, element} as MarkerOptions).setLngLat([lngLat.lng, lngLat.lat]);
    marker.getElement().id = id;
    if (popupInput) marker.setPopup(newPopup(mapboxgl, `${id}-popup`, popupInput));
    markers.set(id, marker);
    marker.addTo(map);
    return id;
}

function addMarkers(map: MapboxMap, mapboxgl: MapboxGLModule, markers: Markers, {markers: given}: Of<'add'>) {
    if (!given.length) throw new Error('Give the markers to add.');
    const added: string[] = [];
    applyEach(map, given.flatMap((input, i): [string, () => unknown][] => {
        const add: [string, () => unknown] = [`markers[${i}]`, () => { added[i] = addMarker(map, mapboxgl, markers, input); }];
        const {popupOpen} = input;
        return popupOpen === undefined ? [add] : [add, [`markers[${i}] popupOpen`, () => added[i] && setPopupOpen(markers.get(added[i])!, popupOpen)]];
    }), 'The other changes applied. List the markers to see them.');
    return listMarkers(shown(map, markers)).filter((m) => added.includes(m.id));
}

function setMarkers(map: MapboxMap, mapboxgl: MapboxGLModule, markers: Markers, {markers: given}: Of<'set'>) {
    if (!given.length) throw new Error('Give the markers to update, each with its id.');
    const unique = each(map, shown(map, markers), 'Marker', given.map(({id}) => id ?? ''), 'update', (marker, id) => given.filter((input) => input.id === id).flatMap(({lngLat, rotation, draggable, popup, popupOpen}) => {
        const parts: [string, () => unknown][] = [];
        if (lngLat) parts.push([`Marker "${id}" lngLat`, () => marker.setLngLat([lngLat.lng, lngLat.lat])]);
        if (rotation !== undefined) parts.push([`Marker "${id}" rotation`, () => marker.setRotation(rotation)]);
        if (draggable !== undefined) parts.push([`Marker "${id}" draggable`, () => marker.setDraggable(draggable)]);
        if (popup) parts.push([`Marker "${id}" popup`, () => marker.setPopup(newPopup(mapboxgl, `${id}-popup`, popup))]);
        if (popupOpen !== undefined) parts.push([`Marker "${id}" popupOpen`, () => setPopupOpen(marker, popupOpen)]);
        return parts;
    }));
    return listMarkers(shown(map, markers)).filter((m) => unique.includes(m.id));
}

function removeMarkers(map: MapboxMap, markers: Markers, {ids}: Of<'remove'>) {
    each(map, shown(map, markers), 'Marker', ids, 'remove', (marker, id) => [[`Marker "${id}"`, () => {
        marker.remove();
        markers.delete(id);
    }]]);
    return listMarkers(shown(map, markers));
}

export const marker: MapboxWebMCPTool<typeof inputSchema> = {
    title: 'Markers',
    description: `Manage markers that this tool adds. Set popup on a marker for content that opens on click. Use the popup tool for standalone popups.
"add" requires lngLat for each marker. For "set", pass an id from "add" or "list" for each marker. "remove" returns the remaining markers. If a batch reports an error, use "list" to check which changes applied before retrying.`,
    inputSchema,
    execute(input, map, mapboxgl) {
        const markers: Markers = mapMarkers.get(map) ?? new Map<string, Marker>();
        mapMarkers.set(map, markers);
        switch (input.action) {
        case 'list': return {value: listMarkers(shown(map, markers)).map((m) => pick(m, input.properties))};
        case 'add': return {value: addMarkers(map, mapboxgl, markers, input).map((m) => pick(m, input.properties))};
        case 'set': return {value: setMarkers(map, mapboxgl, markers, input).map((m) => pick(m, input.properties))};
        case 'remove': return {value: removeMarkers(map, markers, input).map((m) => pick(m, input.properties))};
        }
    }
};
