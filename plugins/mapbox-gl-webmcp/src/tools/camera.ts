import {featureByRef, featureRefSchema, idle, lngLatSchema, positions, queryType, target} from './utils';

import type {Position} from 'geojson';
import type {EasingOptions, Map as MapboxMap} from 'mapbox-gl';
import type {MapboxGLModule, MapboxWebMCPTool} from '../index';
import type {Infer, ObjectSchema} from '../schema';

const position = {center: lngLatSchema, zoom: {type: 'number'}} as const;
const around = {around: lngLatSchema} as const;
const view = {
    bearing: {type: 'number'},
    pitch: {type: 'number'},
    padding: {
        type: ['number', 'object'],
        properties: {top: {type: 'number'}, bottom: {type: 'number'}, left: {type: 'number'}, right: {type: 'number'}},
        additionalProperties: false,
        description: 'Padding in pixels. A number applies to all four sides.'
    },
    retainPadding: {type: 'boolean', description: 'Set false to keep padding from carrying over to later moves.'},
    preloadOnly: {type: 'boolean', description: 'Preload tiles at the destination without moving the camera.'}
} as const;
const animation = {
    animate: {type: 'boolean'},
    duration: {type: 'number', description: 'Animation duration in milliseconds.'},
    essential: {type: 'boolean', description: 'Set true only when the user asks to see the motion. This animates even when the user prefers reduced motion.'},
    offset: {type: 'array', items: {type: 'number'}}
} as const;
const flight = {
    curve: {type: 'number'},
    speed: {type: 'number'},
    screenSpeed: {type: 'number'},
    maxDuration: {type: 'number'},
    minZoom: {type: 'number', description: 'Requested zoom at the peak of the flight. This overrides curve.'}
} as const;
const inputSchema = {
    type: 'object',
    oneOf: [
        {type: 'object', properties: {action: {enum: ['get']}}, required: ['action'], additionalProperties: false},
        {type: 'object', properties: {action: {enum: ['jump']}, ...position, ...around, ...view}, required: ['action'], additionalProperties: false},
        {type: 'object', properties: {action: {enum: ['ease']}, ...position, ...around, ...view, ...animation}, required: ['action'], additionalProperties: false},
        {type: 'object', properties: {action: {enum: ['fly']}, ...position, ...view, ...animation, ...flight}, required: ['action'], additionalProperties: false},
        {
            type: 'object',
            properties: {
                action: {enum: ['fit']},
                ...view,
                ...animation,
                maxZoom: {type: 'number', description: 'Highest zoom allowed when fitting the bounds.'},
                linear: {type: 'boolean', description: 'true eases to the bounds. false flies, and then curve, speed, screenSpeed, maxDuration and minZoom apply.'},
                ...flight,
                features: {type: 'array', items: featureRefSchema, default: [], description: 'Use targets and ids from feature "query".'},
                lngLats: {type: 'array', items: lngLatSchema, default: []}
            },
            required: ['action'],
            additionalProperties: false
        }
    ]
} as const satisfies ObjectSchema;
type Input = Infer<typeof inputSchema>;
type Of<A extends Input['action']> = Extract<Input, {action: A}>;

function getCamera(map: MapboxMap) {
    const {lng, lat} = map.getCenter();
    return {center: {lng, lat}, zoom: map.getZoom(), bearing: map.getBearing(), pitch: map.getPitch()};
}

const METHODS = {jump: 'jumpTo', ease: 'easeTo', fly: 'flyTo'} as const;

async function move(map: MapboxMap, mapboxgl: MapboxGLModule, {action, ...options}: Of<'jump' | 'ease' | 'fly'>) {
    // GL JS jumpTo sets the zoom before it reads the center, so a bad LngLat must throw before the call.
    for (const lngLat of [options.center, 'around' in options ? options.around : undefined]) if (lngLat) mapboxgl.LngLat.convert(lngLat);
    map[METHODS[action]](options as EasingOptions);
    const rendered = await idle(map);
    return {value: getCamera(map), ...rendered};
}

async function fitBounds(map: MapboxMap, mapboxgl: MapboxGLModule, {action, features, lngLats, ...options}: Of<'fit'>) {
    const all: Position[] = [
        ...features.flatMap((ref) => featureByRef(map, ref).flatMap((f) => positions(f.geometry))),
        ...lngLats.map((l) => mapboxgl.LngLat.convert(l).toArray())
    ];
    if (all.length === 0) throw new Error('Give at least one feature or LngLat to fit.');
    const queried = [...new Set(features.map((ref) => queryType(target(map, ref.target))))];
    const box = all.reduce((b, [lng, lat]) => b.extend([lng, lat]), new mapboxgl.LngLatBounds());
    if (!map.cameraForBounds(box, options as EasingOptions)) throw new Error('The features do not fit on screen.');
    map.fitBounds(box, options as EasingOptions);
    const rendered = await idle(map);
    return {value: {...getCamera(map), ...(queried.length && {query: queried.join(' and ')})}, ...rendered};
}

export const camera: MapboxWebMCPTool<typeof inputSchema> = {
    title: 'Camera',
    description: 'Read or move the camera. Use "jump" to reach an area before querying it. For "fit", supply at least one entry in features or lngLats. Pass the current bearing and pitch to preserve both.',
    inputSchema,
    execute(input, map, mapboxgl) {
        switch (input.action) {
        case 'get': return {value: getCamera(map)};
        case 'jump':
        case 'ease':
        case 'fly': return move(map, mapboxgl, input);
        case 'fit': return fitBounds(map, mapboxgl, input);
        }
    }
};
