import {lngLatSchema, fetchAPI, pick, profileSchema} from './utils';

import type {LineString} from 'geojson';
import type {MapboxWebMCPTool} from '../index';
import type {ObjectSchema} from '../schema';

const inputSchema = {
    type: 'object',
    properties: {
        profile: profileSchema,
        lngLats: {type: 'array', items: lngLatSchema, description: 'Start, any stops, then end.'},
        properties: {type: 'array', items: {enum: ['distance', 'duration', 'geometry']}, description: 'Request geometry for a GeoJSON LineString. Pass it as inline source data to layer "add" or as route.geometry to search "discover". For walkingDetour, copy the full lngLats input to route.lngLats.'}
    },
    required: ['profile', 'lngLats'],
    additionalProperties: false
} as const satisfies ObjectSchema;

type Directions = {routes: {distance: number; duration: number; geometry: LineString}[]};

export const route: MapboxWebMCPTool<typeof inputSchema> = {
    title: 'Route',
    description: 'Route distance (meters) and duration (seconds).',
    inputSchema,
    async execute({profile, lngLats, properties}, map, _mapboxgl, accessToken) {
        const {routes: [{distance, duration, geometry}]} = await fetchAPI<Directions>(map, accessToken, 'directions/v5', profile, lngLats, {geometries: 'geojson', overview: 'full'});
        return {value: pick({distance, duration, geometry}, properties ?? ['distance', 'duration'])};
    }
};
