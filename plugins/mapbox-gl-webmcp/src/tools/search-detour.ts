import {searchWalkingDuration, searchWalkingMatrix} from './search-api';

import type {SearchPlace, SearchURL} from './search-api';

type LngLat = SearchPlace['lngLat'];
type Detour = {duration: number; insertAfterIndex: number};

const matrixCoordinateLimit = 25;
const legsPerBatch = 8;

function indices(length: number, start = 0): number[] {
    return Array.from({length}, (_, index) => start + index);
}

async function scoreLegs(
    urlFor: SearchURL,
    anchors: LngLat[],
    candidates: LngLat[],
    legOffset: number,
    detours: (Detour | null)[]
): Promise<boolean> {
    const legCount = anchors.length - 1;
    const before = indices(legCount);
    const after = indices(legCount, 1);
    const baselineSources = legCount === 1 ? [0, 1] : before;
    const baseline = await searchWalkingMatrix(urlFor, anchors, baselineSources, after);
    const candidateCount = matrixCoordinateLimit - anchors.length;
    const batches = [];
    for (let start = 0; start < candidates.length; start += candidateCount) {
        const batch = candidates.slice(start, start + candidateCount);
        const coordinates = [...anchors, ...batch];
        const stops = indices(batch.length, anchors.length);
        // Matrix requires two elements.
        const destinations = legCount * stops.length === 1 ? [...stops, 1] : stops;
        const sources = legCount * stops.length === 1 ? [...stops, 0] : stops;
        batches.push(Promise.all([
            searchWalkingMatrix(urlFor, coordinates, before, destinations),
            searchWalkingMatrix(urlFor, coordinates, sources, after)
        ]));
    }

    const results = await Promise.allSettled(batches);
    for (const [batch, result] of results.entries()) {
        if (result.status === 'rejected') continue;
        const [inbound, outbound] = result.value;
        const start = batch * candidateCount;
        const size = Math.min(candidateCount, candidates.length - start);
        for (let leg = 0; leg < legCount; leg++) {
            const direct = baseline[leg][leg];
            if (direct === null) continue;
            for (let candidate = 0; candidate < size; candidate++) {
                const toPlace = inbound[leg][candidate];
                const fromPlace = outbound[candidate][leg];
                if (toPlace === null || fromPlace === null) continue;
                const duration = toPlace + fromPlace - direct;
                const index = start + candidate;
                const best = detours[index];
                const insertAfterIndex = legOffset + leg;
                if (!best || duration < best.duration || (duration === best.duration && insertAfterIndex < best.insertAfterIndex)) {
                    detours[index] = {duration, insertAfterIndex};
                }
            }
        }
    }
    return results.some((result) => result.status === 'rejected');
}

export async function walkingDetours(urlFor: SearchURL, lngLats: LngLat[], places: SearchPlace[]): Promise<{detours: (Detour | null)[]; failed: boolean}> {
    const candidates = places.map((place) => place.walkingEntrance ?? place.lngLat);
    const scores: (Detour | null)[] = candidates.map(() => null);
    if (!candidates.length) return {detours: [], failed: false};

    const [baseline] = await Promise.allSettled([searchWalkingDuration(urlFor, lngLats)]);
    if (baseline.status === 'rejected') return {detours: scores, failed: true};
    if (baseline.value === null) return {detours: scores, failed: false};
    const originalDuration = baseline.value;

    let failed = false;
    if (lngLats.length > 2) {
        const batches = [];
        for (let start = 0; start < lngLats.length - 1; start += legsPerBatch) {
            const anchors = lngLats.slice(start, start + legsPerBatch + 1);
            batches.push(scoreLegs(urlFor, anchors, candidates, start, scores));
        }
        const results = await Promise.allSettled(batches);
        failed = results.some((result) => result.status === 'rejected' || result.value);
    }

    const results = await Promise.allSettled(candidates.map(async (candidate, index) => {
        const insertAfterIndex = lngLats.length === 2 ? 0 : scores[index]?.insertAfterIndex;
        if (insertAfterIndex === undefined) return null;
        const stops = [...lngLats.slice(0, insertAfterIndex + 1), candidate, ...lngLats.slice(insertAfterIndex + 1)];
        const duration = await searchWalkingDuration(urlFor, stops);
        return duration === null ? null : {duration: Number((duration - originalDuration).toFixed(3)), insertAfterIndex};
    }));
    return {
        detours: results.map((result) => (result.status === 'fulfilled' ? result.value : null)),
        failed: failed || results.some((result) => result.status === 'rejected')
    };
}
