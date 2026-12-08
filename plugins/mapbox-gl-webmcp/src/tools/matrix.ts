import {limitSchema, lngLatSchema, fetchAPI, pick, profileSchema} from './utils';

import type {MapboxWebMCPTool} from '../index';
import type {ObjectSchema} from '../schema';

const inputSchema = {
    type: 'object',
    properties: {
        profile: profileSchema,
        origin: lngLatSchema,
        destinations: {type: 'array', items: lngLatSchema},
        sort: {enum: ['duration', 'distance'], description: 'Sort ascending before limit, with nulls last.'},
        limit: {...limitSchema, description: 'total counts destinations before limit.'},
        properties: {type: 'array', items: {enum: ['index', 'duration', 'distance']}}
    },
    required: ['profile', 'origin', 'destinations'],
    additionalProperties: false
} as const satisfies ObjectSchema;

type Matrix = {code: 'Ok'; durations: (number | null)[][]; distances: (number | null)[][]} | {code: 'NoRoute'};
type Directions = {routes: {distance: number; duration: number}[]};

export const matrix: MapboxWebMCPTool<typeof inputSchema> = {
    title: 'Matrix',
    description: `Distance (meters) and duration (seconds) from origin to each destination.
For the closest, use sort "distance" and limit 1. index is the zero-based position in destinations. Directions verifies zero-length Matrix results between different coordinates. Distance and duration are null when the tool cannot find a route.`,
    inputSchema,
    async execute({profile, origin, destinations, sort, limit, properties}, map, _mapboxgl, accessToken) {
        // The Matrix API refuses a request with fewer than 2 results, so 1 destination also asks for the origin.
        const requested = destinations.length === 1 ? [...destinations, origin] : destinations;
        const body = await fetchAPI<Matrix>(map, accessToken, 'directions-matrix/v1', profile, [origin, ...requested], {
            sources: '0',
            destinations: requested.map((_, i) => i + 1).join(';'),
            annotations: 'duration,distance'
        }, ['Ok', 'NoRoute']);
        if (body.code === 'Ok' && [body.durations, body.distances].some((table) => table?.[0]?.length !== requested.length)) throw new Error('The Matrix API returned an incomplete matrix.');
        const included = sort ? destinations : destinations.slice(0, limit);
        const rows = await Promise.all(included.map(async (destination, index) => {
            if (body.code === 'NoRoute') return {index, duration: null, distance: null};
            const duration = body.durations[0][index];
            const distance = body.distances[0][index];
            // Matrix can snap separate coordinates to the same road point even when Directions finds no route.
            if (duration === 0 && distance === 0 && (origin.lng !== destination.lng || origin.lat !== destination.lat)) {
                const result = await fetchAPI<Directions>(map, accessToken, 'directions/v5', profile, [origin, destination], {overview: 'false'}).catch(() => null);
                const route = result?.routes?.[0];
                return {index, duration: route?.duration ?? null, distance: route?.distance ?? null};
            }
            return {index, duration, distance};
        }));
        if (sort) rows.sort((a, b) => (a[sort] ?? Infinity) - (b[sort] ?? Infinity));
        return {value: {total: destinations.length, destinations: rows.slice(0, limit).map((row) => pick(row, properties))}};
    }
};
