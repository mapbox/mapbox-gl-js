import {applyEach, featuresets, idle, importStyle, isFeatureset, layers, ownId, OWN_PREFIX, pick, propertiesSchema, stateKeys, target, targetInputs, throwErrorEvents} from './utils';

import type {ExpressionSpecification, ImportSpecification, LightsSpecification, Map as MapboxMap} from 'mapbox-gl';
import type {MapboxWebMCPTool} from '../index';
import type {Infer, ObjectSchema} from '../schema';

const LEFT_OUT = ['layers', 'sources', 'color-theme', 'metadata'];

const inputSchema = {
    type: 'object',
    oneOf: [
        {
            type: 'object',
            properties: {
                action: {enum: ['get']},
                properties: {...propertiesSchema, description: `Select root level properties or derived fields. Request ${LEFT_OUT.join(', ')} explicitly. Missing fields return null.`},
                importId: {type: 'string', description: 'Read the imported style. Omit importId to read the root style.'}
            },
            required: ['action'],
            additionalProperties: false
        },
        {
            type: 'object',
            properties: {
                action: {enum: ['set']},
                config: {type: 'object', description: 'Configuration property values by import id, then property name. Use "" for the root style.'},
                projection: {type: 'string', description: 'Such as "globe".'},
                language: {type: 'string', description: 'Such as "fr".'},
                terrain: {
                    type: ['object', 'null'],
                    description: 'To enable terrain, supply the id of a raster-dem source. Use the source tool to find or add one, for example with url "mapbox://mapbox.mapbox-terrain-dem-v1". Omit source to adjust exaggeration on active terrain. Use null to turn off terrain.',
                    properties: {source: {type: 'string'}, exaggeration: {type: ['number', 'array']}},
                    additionalProperties: false
                },
                fog: {type: ['object', 'null']},
                lights: {type: ['array', 'null']},
                rain: {type: ['object', 'null']},
                snow: {type: ['object', 'null']},
                worldview: {type: ['string', 'null']}
            },
            required: ['action'],
            additionalProperties: false
        },
        {
            type: 'object',
            properties: {
                action: {enum: ['addImport']},
                import: {type: 'object', description: 'A GL JS import specification.'},
                beforeId: {type: 'string', description: 'Insert before this existing import id. With an unknown id, the call can add the import and still return an error.'}
            },
            required: ['action', 'import'],
            additionalProperties: false
        },
        {type: 'object', properties: {action: {enum: ['removeImport']}, importId: {type: 'string', description: 'Use an id from "get" with properties ["imports"].'}}, required: ['action'], additionalProperties: false}
    ]
} as const satisfies ObjectSchema;
type Input = Infer<typeof inputSchema>;
type Of<A extends Input['action']> = Extract<Input, {action: A}>;
type Terrain = {source?: string; exaggeration?: number | ExpressionSpecification};

function configOf(map: MapboxMap, ids: string[]) {
    const config: Record<string, Record<string, unknown>> = {};
    const schema: Record<string, object> = {};
    for (const id of ids) {
        const options = map.getSchema(id) ?? {};
        if (!Object.keys(options).length) continue;
        const values = map.getConfig(id) ?? {};
        config[id] = Object.fromEntries(Object.keys(options).map((name) => [name, values[name]]));
        schema[id] = options;
    }
    return {config, schema};
}

function targets(map: MapboxMap, descriptors: ReturnType<typeof targetInputs>) {
    return descriptors.map((descriptor) => {
        const t = target(map, descriptor);
        const keys = stateKeys(map, t);
        return {target: t.target, ...(isFeatureset(t) ? {layers: layers(map, t).flatMap((l) => (l ? [l.id] : []))} : {type: t.type}), ...(keys.length && {featureStateKeys: keys})};
    });
}

function getStyle(map: MapboxMap, {properties, importId}: Of<'get'>) {
    const spec = importId ? importStyle(map, importId) : undefined;
    const style = (spec?.data ?? map.getStyle()) as Record<string, unknown> & {imports?: {id: string; url?: string}[]};
    const [language] = [map.getLanguage()].flat();
    const worldview = map.getWorldview();
    const wanted = (key: string) => !properties || properties.includes(key);
    const fromGetters = {terrain: map.getTerrain(), fog: map.getFog(), lights: map.getLights(), rain: map.getRain(), snow: map.getSnow()};
    const result = {
        ...style,
        ...((wanted('config') || wanted('schema')) && configOf(map, spec ? [spec.id] : ['', ...(style.imports ?? []).map(({id}) => id)])),
        ...(wanted('targets') && {targets: targets(map, spec ? featuresets(map).filter(({target: t}) => t.importId === spec.id).map(({target: t}) => t) : targetInputs(map))}),
        ...(style.imports && {imports: style.imports.map(({id, url}) => ({id, url}))}),
        ...(!spec && {...Object.fromEntries(Object.entries(fromGetters).filter(([, value]) => value != null)), projection: map.getProjection().name, ...(language !== undefined && {language}), ...(worldview != null && {worldview})})
    };
    return properties ? pick(result, properties) : Object.fromEntries(Object.entries(result).filter(([key]) => !LEFT_OUT.includes(key)));
}

async function setStyle(map: MapboxMap, input: Of<'set'>) {
    const config = Object.entries(input.config ?? {}).flatMap(([id, values]) => {
        if (typeof values !== 'object' || values === null || Array.isArray(values)) throw new Error(`The config of "${id}" must be an object of configuration property names and values.`);
        return Object.entries(values as Record<string, unknown>).map(([name, value]) => [id, name, value] as const);
    });
    const next = input.terrain as Terrain | null | undefined;
    const {projection, fog, rain, snow, lights, language, worldview} = input;
    const changes: [string, () => unknown][] = config.map(([id, name, value]) => ['config', () => map.setConfigProperty(id, name, value)]);
    if (projection) changes.push(['projection', () => map.setProjection(projection)]);
    if (fog !== undefined) changes.push(['fog', () => map.setFog(fog)]);
    if (rain !== undefined) changes.push(['rain', () => map.setRain(rain)]);
    if (snow !== undefined) changes.push(['snow', () => map.setSnow(snow)]);
    if (lights !== undefined) changes.push(['lights', () => map.setLights(lights as LightsSpecification[] | null)]);
    const emptyTerrainWhileOn = next && Object.keys(next).length === 0 && map.getTerrain();
    if (next !== undefined && !emptyTerrainWhileOn) changes.push(['terrain', () => map.setTerrain(next)]);
    if (language) changes.push(['language', () => map.setLanguage(language)]);
    if (worldview !== undefined) changes.push(['worldview', () => map.setWorldview(worldview)]);
    applyEach(map, changes, 'The other fields changed. Read the style with "get" to see it.');
    const rendered = await idle(map);
    const read = Object.fromEntries(Array.from(new Set(config.map(([id]) => id)), (id) => [id, Object.fromEntries(config.filter(([of]) => of === id).map(([, name]) => [name, map.getConfigProperty(id, name) as unknown]))]));
    const readBack: Record<string, () => unknown> = {
        projection: () => map.getProjection().name,
        language: () => map.getLanguage(),
        terrain: () => map.getTerrain(),
        fog: () => map.getFog(),
        lights: () => map.getLights(),
        rain: () => map.getRain(),
        snow: () => map.getSnow(),
        worldview: () => map.getWorldview()
    };
    const given = Object.keys(input).filter((key) => key in readBack);
    return {value: {...(config.length && {config: read}), ...Object.fromEntries(given.map((key) => [key, readBack[key]() ?? null]))}, ...rendered};
}

function importIds(map: MapboxMap): string[] {
    return (map.getStyle().imports ?? []).map(({id}) => id);
}

function listImports(map: MapboxMap) {
    return (map.getStyle().imports ?? []).map(({id, url}) => ({id, url}));
}

// GL JS loads an import after addImport returns, and its error event does not name the import.
async function addImport(map: MapboxMap, {import: spec, beforeId}: Of<'addImport'>) {
    const id = ownId('import', (spec as {id?: string}).id);
    const had = importIds(map).includes(id);
    let refused: Error | undefined;
    try {
        throwErrorEvents(map, () => map.addImport(spec as ImportSpecification, beforeId));
    } catch (e) {
        // GL JS adds the import also when it reports that beforeId is not one of its imports.
        if (had || !importIds(map).includes(id) || !(e instanceof Error)) throw e;
        refused = e;
    }
    let reported: Error | undefined;
    let loaded = false;
    const onError = ({error}: {error: Error}) => { reported ??= error; };
    const onLoad = () => { loaded = true; };
    map.on('error', onError);
    map.on('style.import.load', onLoad);
    let rendered: {note?: string};
    try {
        rendered = await idle(map);
    } finally {
        map.off('error', onError);
        map.off('style.import.load', onLoad);
    }
    if (reported && !loaded) {
        map.removeImport(id);
        throw new Error(`${refused ? `${refused.message}\n` : ''}The import "${id}" did not load, so the tool removed it. GL JS reported this error during the wait: ${reported.message}`);
    }
    if (refused) {
        const ids = importIds(map);
        const next = ids[ids.indexOf(id) + 1];
        throw new Error(`${refused.message} GL JS added the import "${id}" anyway${next ? `, before the import "${next}"` : ''}.`);
    }
    return {value: listImports(map), ...rendered};
}

async function removeImport(map: MapboxMap, {importId}: Of<'removeImport'>) {
    const id = ownId('import', importId);
    throwErrorEvents(map, () => map.removeImport(id));
    const rendered = await idle(map);
    return {value: listImports(map), ...rendered};
}

export const style: MapboxWebMCPTool<typeof inputSchema> = {
    title: 'Style',
    description: `Read or change the map style and its imports.
Before changing configuration properties, call "get" with properties ["config", "schema"] for values and allowed inputs by import id. For feature queries or feature state, request ["targets"]. For author metadata, request ["metadata", "featuresets"] and pass importId for an imported style.
"set" returns the changed fields. If any change fails, use "get" to check which changes applied.
"addImport" requires import.id and "removeImport" requires importId. Both require ids that start with "${OWN_PREFIX}" and return the import list.`,
    inputSchema,
    execute(input, map) {
        switch (input.action) {
        case 'get': return {value: getStyle(map, input)};
        case 'set': return setStyle(map, input);
        case 'addImport': return addImport(map, input);
        case 'removeImport': return removeImport(map, input);
        }
    }
};
