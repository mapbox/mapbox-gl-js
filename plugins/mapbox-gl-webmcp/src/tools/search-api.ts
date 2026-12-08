import type {LineString} from 'geojson';
import type {LngLatLike} from 'mapbox-gl';

export type SearchURL = (endpoint: string, query: URLSearchParams) => string;

type LngLat = Extract<LngLatLike, {lng: number; lat: number}>;

export type SearchPlace = {
    id: string;
    name: string;
    lngLat: LngLat;
    type: string;
    address?: string;
    fullAddress?: string;
    bbox?: number[];
    categories?: string[];
    categoryIds?: string[];
    popularity?: number;
    walkingEntrance?: LngLat;
    openingHours?: string | {periods: unknown[]};
    website?: string;
    permanentlyClosed?: boolean;
    attributes?: Record<string, unknown>;
    busyness?: Record<string, number[]>;
};

export type SearchArea = {
    bbox?: [west: number, south: number, east: number, north: number];
    near?: string;
    limit?: number;
    route?: {geometry: LineString; maxDetourMinutes?: number};
};

type SearchResult = {places: SearchPlace[]; attribution?: string; clippedAtLimit: boolean};
type DetailsResult = {places: SearchPlace[]; missing: string[]; unprocessed: string[]};

const base64Url = /^[A-Za-z0-9_-]+$/;
const placesUrn = /^urn:mbxpoi:(?:[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}|mapbox-n[0-9]+)$/;
const marks = /\p{M}/gu;
const wordSeparator = /[^\p{L}\p{N}]+/u;

function object(value: unknown): Record<string, unknown> | undefined {
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : undefined;
}

function text(value: unknown): string | undefined {
    return typeof value === 'string' && value.length ? value : undefined;
}

function strings(value: unknown): string[] | undefined {
    return Array.isArray(value) && value.every(item => typeof item === 'string') ? value : undefined;
}

function number(value: unknown): number | undefined {
    return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function toLngLat(lng: unknown, lat: unknown): LngLat | undefined {
    const longitude = number(lng);
    const latitude = number(lat);
    if (longitude === undefined || latitude === undefined || Math.abs(longitude) > 180 || Math.abs(latitude) > 90) return;
    return {lng: longitude, lat: latitude};
}

function walkingEntrance(value: unknown): LngLat | undefined {
    const points = object(value)?.routable_points;
    if (!Array.isArray(points)) return;
    for (const entry of points) {
        const point = object(entry);
        if (point?.name !== 'walking') continue;
        const lngLat = toLngLat(point.longitude, point.latitude);
        if (lngLat) return lngLat;
    }
}

function boxPlace(value: unknown): SearchPlace {
    const feature = object(value);
    const geometry = object(feature?.geometry);
    const coordinates = geometry?.coordinates;
    const properties = object(feature?.properties);
    const id = text(properties?.mapbox_id);
    const name = text(properties?.name);
    const type = text(properties?.feature_type);
    const lngLat = geometry?.type === 'Point' && Array.isArray(coordinates) && toLngLat(coordinates[0], coordinates[1]);
    if (!properties || !id || !name || !type || !lngLat) throw new Error('Mapbox Search Box returned an invalid place.');

    const bbox = properties.bbox;
    const metadata = object(properties.metadata);
    const periods = object(metadata?.open_hours)?.periods;
    const fullAddress = text(properties.full_address);
    return {
        id,
        name,
        lngLat,
        type,
        address: fullAddress ?? text(properties.place_formatted),
        fullAddress,
        bbox: Array.isArray(bbox) && bbox.length === 4 && bbox.every(value => number(value) !== undefined) ? bbox : undefined,
        categories: strings(properties.poi_category),
        categoryIds: strings(properties.poi_category_ids),
        walkingEntrance: walkingEntrance(properties.coordinates),
        openingHours: Array.isArray(periods) && periods.length ? {periods} : undefined,
        website: text(metadata?.website)
    };
}

function hourlyBusyness(telemetry: unknown): SearchPlace['busyness'] {
    const scores = object(object(telemetry)?.activity_score);
    if (!scores) return;
    const days: Record<string, number[]> = {};
    for (const day of ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun']) {
        const hours = scores[day];
        if (Array.isArray(hours) && hours.length === 24 &&
            hours.every((score: unknown): score is number => typeof score === 'number' && Number.isInteger(score) && score >= 0 && score <= 100)) {
            days[day] = hours;
        }
    }
    if (Object.keys(days).length) return days;
}

function detailedPlace(value: unknown): SearchPlace {
    const place = object(value);
    const id = text(place?.mapbox_id);
    const name = text(place?.name);
    const coordinates = object(place?.coordinates);
    const lngLat = toLngLat(coordinates?.longitude, coordinates?.latitude);
    if (!place || !id || !name || !lngLat) throw new Error('Mapbox Places returned an invalid place.');

    return {
        id,
        name,
        lngLat,
        type: 'poi',
        address: text(place.full_address),
        categoryIds: strings(place.categories),
        popularity: number(object(place.score)?.popularity),
        walkingEntrance: walkingEntrance(coordinates),
        openingHours: text(place.opening_hours),
        website: text(place.website),
        permanentlyClosed: typeof place.permanently_closed === 'boolean' ? place.permanently_closed : undefined,
        attributes: object(place.attributes),
        busyness: hourlyBusyness(place.telemetry)
    };
}

function encodeRoute({coordinates}: LineString): string {
    if (coordinates.length < 2) throw new Error('Give a route LineString with at least two coordinates.');
    let result = '';
    let previousLng = 0;
    let previousLat = 0;
    for (const [longitude, latitude] of coordinates) {
        if (!toLngLat(longitude, latitude)) throw new Error('Give valid longitude and latitude values for the route LineString.');
        const lng = Math.round(longitude * 1e6);
        const lat = Math.round(latitude * 1e6);
        for (const delta of [lat - previousLat, lng - previousLng]) {
            let value = delta < 0 ? ~(delta << 1) : delta << 1;
            while (value >= 32) {
                result += String.fromCharCode((32 | (value & 31)) + 63);
                value >>>= 5;
            }
            result += String.fromCharCode(value + 63);
        }
        previousLng = lng;
        previousLat = lat;
    }
    return result;
}

async function request(urlFor: SearchURL, endpoint: string, query: URLSearchParams, api: string, body?: object) {
    const response = await fetch(urlFor(endpoint, query), {
        signal: AbortSignal.timeout(30000),
        ...(body && {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)})
    });
    if (!response.ok) throw new Error(`${api} returned HTTP ${response.status}.`);
    const result: unknown = await response.json();
    return object(result);
}

async function searchBox(urlFor: SearchURL, endpoint: string, query: URLSearchParams, {bbox, near, limit, route}: SearchArea, categoryIds: string[] = []): Promise<SearchResult> {
    if (bbox) query.set('bbox', bbox.join(','));
    else if (near) query.set('near', near);
    if (limit !== undefined) query.set('limit', String(limit));
    query.set('exclude_fields', 'photos,reviews');

    let body;
    if (route) {
        query.set('sar_type', 'isochrone');
        body = {route: encodeRoute(route.geometry), 'route_geometry': 'polyline6'};
        if (route.maxDetourMinutes !== undefined) query.set('time_deviation', String(route.maxDetourMinutes));
    }
    const result = await request(urlFor, `/search/searchbox/v1/${endpoint}`, query, 'Mapbox Search Box', body);
    if (result?.type !== 'FeatureCollection' || !Array.isArray(result.features)) throw new Error('Mapbox Search Box returned an invalid result.');
    let places = result.features.map(boxPlace);
    if (bbox) {
        const [west, south, east, north] = bbox;
        places = places.filter(({lngLat: {lng, lat}}) => lng >= west && lng <= east && lat >= south && lat <= north);
    }
    if (route && categoryIds.length) {
        places = places.filter((place) => categoryIds.some((id) => place.categoryIds?.includes(id)));
    }
    const clippedAtLimit = !!route && result.features.length === limit && places.length < limit;
    return {places, attribution: text(result.attribution), clippedAtLimit};
}

export function searchForward(urlFor: SearchURL, query: string, {types, categoryIds, ...area}: SearchArea & {types?: string[]; categoryIds?: string[]} = {}): Promise<SearchResult> {
    const params = new URLSearchParams({q: query});
    if (types?.length) params.set('types', types.join(','));
    if (categoryIds?.length) params.set('poi_category', categoryIds.join(','));
    return searchBox(urlFor, 'forward', params, area, categoryIds);
}

export function searchCategory(urlFor: SearchURL, category: string, area: SearchArea = {}): Promise<SearchResult> {
    return searchBox(urlFor, `category/${encodeURIComponent(category)}`, new URLSearchParams(), area);
}

export async function searchWalkingDuration(urlFor: SearchURL, lngLats: LngLat[]): Promise<number | null> {
    const coordinates = lngLats.map(({lng, lat}) => `${lng},${lat}`).join(';');
    const result = await request(urlFor, `/directions/v5/mapbox/walking/${coordinates}`, new URLSearchParams({overview: 'false'}), 'Mapbox Directions');
    if (result?.code === 'NoRoute' || result?.code === 'NoSegment') return null;
    const route = Array.isArray(result?.routes) ? object(result.routes[0]) : undefined;
    const duration = number(route?.duration);
    if (result?.code !== 'Ok' || duration === undefined || duration < 0) throw new Error('Mapbox Directions returned an invalid walking duration.');
    return duration;
}

export async function searchWalkingMatrix(urlFor: SearchURL, lngLats: LngLat[], sources: number[], destinations: number[]): Promise<(number | null)[][]> {
    const coordinates = lngLats.map(({lng, lat}) => `${lng},${lat}`).join(';');
    const params = new URLSearchParams({sources: sources.join(';'), destinations: destinations.join(';')});
    const result = await request(urlFor, `/directions-matrix/v1/mapbox/walking/${coordinates}`, params, 'Mapbox Matrix');
    if (result?.code === 'NoRoute') return sources.map(() => destinations.map(() => null));
    const durations = result?.durations;
    if (result?.code !== 'Ok' || !Array.isArray(durations) || durations.length !== sources.length ||
        !durations.every((row: unknown) => Array.isArray(row) && row.length === destinations.length &&
            row.every((value: unknown) => value === null || (typeof value === 'number' && Number.isFinite(value) && value >= 0)))) {
        throw new Error('Mapbox Matrix returned an invalid walking duration matrix.');
    }
    return durations as (number | null)[][];
}

function categoryWords(value: string): string[] {
    return value.normalize('NFD').replaceAll(marks, '').toLowerCase().split(wordSeparator).filter(Boolean);
}

function categoryMatch(value: string, terms: string[], phrase: string): number {
    const words = categoryWords(value);
    const name = words.join(' ');
    if (name === phrase) return 0;
    if (name.startsWith(phrase)) return 1;
    if (terms.every(term => words.some(word => word.startsWith(term)))) return 2;
    return Infinity;
}

export async function searchCategories(urlFor: SearchURL, query: string) {
    const terms = categoryWords(query);
    if (!terms.length) throw new Error('Give a category name or ID to search.');
    const phrase = terms.join(' ');
    const result = await request(urlFor, '/search/searchbox/v1/list/category', new URLSearchParams(), 'Mapbox Search Box');
    if (!Array.isArray(result?.listItems)) throw new Error('Mapbox Search Box returned an invalid category list.');
    const matches = result.listItems.flatMap((value: unknown) => {
        const item = object(value);
        const id = text(item?.canonical_id);
        const name = text(item?.name);
        if (!id || !name) throw new Error('Mapbox Search Box returned an invalid category.');
        const score = Math.min(categoryMatch(id, terms, phrase), categoryMatch(name, terms, phrase));
        return Number.isFinite(score) ? [{id, name, score}] : [];
    });
    matches.sort((a, b) => a.score - b.score || a.id.localeCompare(b.id, 'en'));
    return {categories: matches.map(({id, name}) => ({id, name})), attribution: text(result.attribution)};
}

export function isPlacesId(id: string): boolean {
    if (!base64Url.test(id) || id.length % 4 === 1) return false;
    const urn = atob(id.replaceAll('-', '+').replaceAll('_', '/'));
    return placesUrn.test(urn);
}

export async function searchDetails(urlFor: SearchURL, ids: string[]): Promise<DetailsResult> {
    const supportedIds = new Set(ids.filter(isPlacesId).slice(0, 100));
    const unprocessed = ids.filter(id => !supportedIds.has(id));
    if (!supportedIds.size) return {places: [], missing: [], unprocessed};

    const result = await request(urlFor, '/places/v1/details/retrieve', new URLSearchParams(), 'Mapbox Places', {ids: [...supportedIds]});
    if (!Array.isArray(result?.results)) throw new Error('Mapbox Places returned an invalid result.');
    return {
        places: result.results.map(detailedPlace),
        missing: strings(result.missing) ?? [],
        unprocessed: [...unprocessed, ...(strings(result.unprocessed) ?? [])]
    };
}
