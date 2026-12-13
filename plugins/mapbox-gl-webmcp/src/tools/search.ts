import {isPlacesId, searchCategories, searchCategory, searchDetails, searchForward} from './search-api';
import {walkingDetours} from './search-detour';
import {limitSchema, mapboxAPIURL, pick} from './utils';

import type {MapboxGLModule, MapboxWebMCPTool} from '../index';
import type {Infer, ObjectSchema} from '../schema';
import type {SearchArea, SearchPlace, SearchURL} from './search-api';

const longitude = {type: 'number', minimum: -180, maximum: 180} as const;
const latitude = {type: 'number', minimum: -90, maximum: 90} as const;
const bbox = {
    type: 'object',
    properties: {west: longitude, south: latitude, east: longitude, north: latitude},
    required: ['west', 'south', 'east', 'north'],
    additionalProperties: false,
    description: 'Restrict results to this box.'
} as const;
const near = {
    type: 'string',
    description: 'Bias results toward a city, area or "longitude,latitude". Use "find" coordinates for landmarks. Unresolved names may use IP proximity. bbox overrides near.'
} as const;
const detailsFields = ['popularity', 'walkingEntrance', 'openingHours', 'website', 'permanentlyClosed'] as const;
const enrichmentFields = [...detailsFields, 'attributes', 'busyness'] as const;
const placeFields = ['id', 'name', 'lngLat', 'type'] as const;
const sharedFields = [...placeFields, 'address', 'categoryIds'] as const;
const properties = {
    type: 'array',
    items: {enum: [...sharedFields, 'bbox', 'categories', ...enrichmentFields]}
} as const;
const inputSchema = {
    type: 'object',
    oneOf: [
        {
            type: 'object',
            properties: {
                action: {enum: ['find']},
                query: {type: 'string'},
                near,
                bbox,
                limit: {...limitSchema, maximum: 10},
                properties
            },
            required: ['action', 'query'],
            additionalProperties: false
        },
        {
            type: 'object',
            properties: {
                action: {enum: ['discover']},
                query: {type: 'string', description: 'Text such as "public art".'},
                categories: {type: 'array', items: {type: 'string'}, description: 'IDs from "categories". With query, filter matches by these IDs.'},
                near,
                bbox,
                route: {
                    type: 'object',
                    properties: {
                        geometry: {
                            type: 'object',
                            properties: {
                                type: {enum: ['LineString']},
                                coordinates: {type: 'array', items: {type: 'array', items: {type: 'number'}}}
                            },
                            required: ['type', 'coordinates'],
                            additionalProperties: false,
                            description: 'geometry from "route".'
                        },
                        maxDetourMinutes: {type: 'number', minimum: 1, maximum: 30, description: 'Budget of 1 to 30 minutes. Search Box estimates detours. With walkingDetour, keep only measured detours at or below budget.'},
                        lngLats: {
                            type: 'array',
                            items: {type: 'object', properties: {lng: longitude, lat: latitude}, required: ['lng', 'lat'], additionalProperties: false},
                            description: 'The 2 to 24 original walking stops in order.'
                        }
                    },
                    required: ['geometry'],
                    additionalProperties: false
                },
                preferLesserKnown: {
                    type: 'boolean',
                    description: 'Prefer lower scores where available. Treat scores as general popularity.'
                },
                limit: {...limitSchema, maximum: 25, description: 'Caps results and detour measurements. Text searches return up to 10 places.'},
                properties: {...properties, items: {enum: [...properties.items.enum, 'walkingDetour']},
                    description: 'For walkingDetour, pass limit and route.lngLats. Each detour adds one stop and returns duration (extra walking seconds from Directions) and insertAfterIndex (zero-based in route.lngLats). Matrix estimates insertion for 3 or more stops. Request walkingEntrance and lngLat. Verify the combined walk with "route" using walkingEntrance or, if missing, lngLat.'}
            },
            required: ['action'],
            additionalProperties: false
        },
        {
            type: 'object',
            properties: {
                action: {enum: ['categories']},
                query: {type: 'string'},
                limit: {...limitSchema, default: 10},
                properties: {type: 'array', items: {enum: ['id', 'name']}}
            },
            required: ['action', 'query'],
            additionalProperties: false
        },
        {
            type: 'object',
            properties: {
                action: {enum: ['details']},
                ids: {type: 'array', items: {type: 'string'}, description: 'POI IDs from "find" or "discover". unprocessed lists unsupported IDs and supported IDs after the first 100.'},
                properties: {...properties, items: {enum: [...sharedFields, ...enrichmentFields]}}
            },
            required: ['action', 'ids'],
            additionalProperties: false
        }
    ]
} as const satisfies ObjectSchema;

type Input = Infer<typeof inputSchema>;
type Find = Extract<Input, {action: 'find'}>;
type Discover = Extract<Input, {action: 'discover'}>;

const discoverFields = [...placeFields, 'address', 'categories'];

function searchArea(input: Find | Discover): SearchArea {
    const near = input.near?.trim();
    const area: SearchArea = {};
    if (near) area.near = near;
    if (input.bbox) {
        const {west, south, east, north} = input.bbox;
        if (west >= east || south >= north) throw new Error('Give a bounding box with west less than east and south less than north.');
        area.bbox = [west, south, east, north];
    }
    return area;
}

function byPopularity(places: SearchPlace[]): SearchPlace[] {
    const measured = places.filter((place): place is SearchPlace & {popularity: number} => place.popularity !== undefined);
    measured.sort((a, b) => a.popularity - b.popularity);
    let index = 0;
    return places.map((place) => (place.popularity === undefined ? place : measured[index++]));
}

function samePlace(first: SearchPlace, second: SearchPlace, LngLat: MapboxGLModule['LngLat']): boolean {
    if (first.type !== 'poi' || second.type !== 'poi' || !first.fullAddress || !second.fullAddress) return false;
    const firstCategories = first.categoryIds;
    const secondCategories = second.categoryIds;
    if (!firstCategories?.length || !secondCategories?.length) return false;
    const normalize = (value: string) => value.normalize().trim().toLowerCase();
    return normalize(first.name) === normalize(second.name) &&
        normalize(first.fullAddress) === normalize(second.fullAddress) &&
        (firstCategories.every(id => secondCategories.includes(id)) || secondCategories.every(id => firstCategories.includes(id))) &&
        LngLat.convert(first.lngLat).distanceTo(LngLat.convert(second.lngLat)) <= 10;
}

function interleave(groups: SearchPlace[][], LngLat: MapboxGLModule['LngLat']): SearchPlace[] {
    const places: SearchPlace[] = [];
    const originals: SearchPlace[][] = [];
    const indexes = new Map<string, number>();
    const length = Math.max(...groups.map((group) => group.length));
    for (let i = 0; i < length; i++) {
        for (const group of groups) {
            const place = group[i];
            if (!place) continue;
            const existingIndex = indexes.get(place.id);
            const index = existingIndex ?? originals.findIndex(members => members.every(member => samePlace(member, place, LngLat)));
            if (index === -1) {
                indexes.set(place.id, places.length);
                places.push(place);
                originals.push([place]);
                continue;
            }
            if (existingIndex === undefined) originals[index].push(place);
            indexes.set(place.id, index);
            const first = places[index];
            const known = Object.fromEntries(Object.entries(first).filter(([, value]) => value !== undefined));
            const id = !isPlacesId(first.id) && isPlacesId(place.id) ? place.id : first.id;
            const merged = {...place, ...known, id};
            for (const field of ['categories', 'categoryIds'] as const) {
                if (first[field] && place[field]) merged[field] = [...new Set([...first[field], ...place[field]])];
            }
            places[index] = merged;
        }
    }
    return places;
}

async function enrichPlaces(urlFor: SearchURL, places: SearchPlace[], fields: string[], notes: string[]) {
    const requested = enrichmentFields.filter(field => fields.includes(field));
    const detour = fields.includes('walkingDetour');
    const ids = places.filter(place => place.type === 'poi' && (requested.some(field => place[field] === undefined) ||
        (detour && !place.walkingEntrance && isPlacesId(place.id)))).map(place => place.id);
    if (!ids.length) return places;
    if (detour) requested.push('walkingEntrance');
    try {
        const details = await searchDetails(urlFor, ids);
        if (details.missing.length || details.unprocessed.length) notes.push('Mapbox Places Details could not provide details for some places.');
        const byId = new Map(details.places.map(place => [place.id, place]));
        return places.map(place => {
            const detail = byId.get(place.id);
            if (!detail) return place;
            return {...place, ...pick(detail, requested.filter(field => place[field] === undefined && detail[field] !== undefined))};
        });
    } catch {
        notes.push('Mapbox Places Details did not return results.');
        return places;
    }
}

async function discover(urlFor: SearchURL, input: Discover, LngLat: MapboxGLModule['LngLat']) {
    const area = searchArea(input);
    if (!area.near && !area.bbox && !input.route) throw new Error('Give near, bbox, or a route for "discover".');
    const query = input.query?.trim();
    const categories = [...new Set(input.categories?.map((category) => category.trim()).filter(Boolean))];
    if (!query && !categories.length) throw new Error('Give a query or categories for "discover".');
    if (input.route) area.route = input.route;
    const measureWalking = input.properties?.includes('walkingDetour');
    const stops = input.route?.lngLats;
    if (measureWalking && (!stops || stops.length < 2 || stops.length > 24 || input.limit === undefined)) {
        throw new Error('Give limit and the 2 to 24 original walking stops in route.lngLats to request walkingDetour.');
    }
    const maxCandidates = query ? 10 : 25;
    if (input.limit !== undefined || input.preferLesserKnown || (area.route && (area.bbox || (query && categories.length)))) area.limit = maxCandidates;
    const names = query ? [query] : categories;
    const settled = await Promise.allSettled(query ?
        [searchForward(urlFor, query, {...area, types: ['poi'], categoryIds: categories})] :
        categories.map((category) => searchCategory(urlFor, category, area)));
    const results = settled.flatMap((result) => (result.status === 'fulfilled' ? [result.value] : []));
    if (!results.length && settled[0].status === 'rejected') throw settled[0].reason;
    const failed = names.filter((_, i) => settled[i].status === 'rejected');
    const notes = failed.length ? [`Search did not finish for: ${failed.join(', ')}.`] : [];
    if (results.some(({clippedAtLimit}) => clippedAtLimit)) {
        notes.push('Search Box reached its route match limit before applying all filters. Other places may match.');
    }
    let places = interleave(results.map((result) => result.places), LngLat);
    if (!input.preferLesserKnown) places = places.slice(0, input.limit);
    const fields = input.properties ?? (input.preferLesserKnown ? [...discoverFields, 'popularity'] : discoverFields);
    const requested = [...fields];
    if (input.preferLesserKnown) requested.push('popularity');
    places = await enrichPlaces(urlFor, places, requested, notes);
    if (input.preferLesserKnown) places = byPopularity(places).slice(0, input.limit);
    const walking = measureWalking && stops && places.length ? await walkingDetours(urlFor, stops, places) : undefined;
    if (walking?.failed) notes.push('Mapbox could not check all walking detours.');
    const maxDetourMinutes = walking ? input.route?.maxDetourMinutes : undefined;
    const attributions = [...new Set(results.flatMap(({attribution}) => attribution ? [attribution] : []))];
    return {
        value: {
            places: places.flatMap((place, i) => {
                const walkingDetour = walking?.detours[i];
                if (maxDetourMinutes !== undefined &&
                    (!walkingDetour || Math.round(walkingDetour.duration * 1000) / 60_000 > maxDetourMinutes)) return [];
                return [pick({...place, walkingDetour}, fields)];
            }),
            ...(attributions.length && {attribution: attributions.join('\n')})
        },
        ...(notes.length && {note: notes.join(' ')})
    };
}

export const search: MapboxWebMCPTool<typeof inputSchema> = {
    title: 'Search',
    description: `Search Mapbox places independently of the map view.
Use "find" for names or addresses, "categories" to resolve category names or partial IDs, and "details" to enrich POIs by ID.
"discover" finds POIs. Pass query or categories, plus near, bbox or route.
Missing place fields return null. openingHours is text or {periods} with weekly hours. Request attributes or busyness in properties. busyness.sat[18] is the historical score at 18:00 local time on Saturday, from 0 to 100 relative to that place's peak.`,
    inputSchema,
    async execute(input, map, mapboxgl, accessToken) {
        const urlFor: SearchURL = (endpoint, query) => mapboxAPIURL(map, accessToken, endpoint, query);
        switch (input.action) {
        case 'find': {
            const query = input.query.trim();
            if (!query) throw new Error('Give a place name or address for "find".');
            const area = searchArea(input);
            if (input.limit !== undefined) area.limit = input.limit;
            const {places, attribution} = await searchForward(urlFor, query, area);
            const fields = input.properties ?? [...placeFields];
            const notes: string[] = [];
            const enriched = await enrichPlaces(urlFor, places, fields, notes);
            return {value: {places: enriched.map(place => pick(place, fields)), ...(attribution && {attribution})}, ...(notes.length && {note: notes.join(' ')})};
        }
        case 'discover':
            return discover(urlFor, input, mapboxgl.LngLat);
        case 'categories': {
            const {categories, attribution} = await searchCategories(urlFor, input.query);
            return {value: {categories: categories.slice(0, input.limit).map((category) => pick(category, input.properties)), ...(attribution && {attribution})}};
        }
        case 'details': {
            const ids = [...new Set(input.ids.map((id) => id.trim()).filter(Boolean))];
            if (!ids.length) throw new Error('Give the ids of points of interest. Use "find" or "discover" to see them.');
            const result = await searchDetails(urlFor, ids);
            const fields = input.properties ?? [...sharedFields, ...detailsFields];
            return {value: {...result, places: result.places.map((place) => pick(place, fields))}};
        }
        }
    }
};
