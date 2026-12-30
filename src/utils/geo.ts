import type { LatLngPoint, TravelModeKey, TripStop } from '../types/trip';

export function haversineKm(a: LatLngPoint, b: LatLngPoint): number {
  const R = 6371;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const s =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(Math.min(1, s)));
}

function toRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

export function minDistanceToPathKm(
  point: LatLngPoint,
  path: LatLngPoint[]
): number | null {
  if (path.length === 0) return null;
  let best = Infinity;
  // Sample path for fast performance on long multi-day routes
  const step = Math.max(1, Math.floor(path.length / 80));
  for (let i = 0; i < path.length; i += step) {
    const d = haversineKm(point, path[i]);
    if (d < best) best = d;
  }
  const last = path[path.length - 1];
  const dLast = haversineKm(point, last);
  if (dLast < best) best = dLast;
  return Math.round(best * 10) / 10;
}

export function sampleRouteMidpoints(
  path: LatLngPoint[],
  count = 3
): LatLngPoint[] {
  if (path.length === 0) return [];
  if (path.length <= count) return path;
  const result: LatLngPoint[] = [];
  for (let i = 1; i <= count; i++) {
    const idx = Math.min(
      path.length - 1,
      Math.round((i / (count + 1)) * (path.length - 1))
    );
    result.push(path[idx]);
  }
  return result;
}

export function formatDistance(meters: number): string {
  if (!Number.isFinite(meters) || meters <= 0) return '—';
  if (meters < 1000) return `${Math.round(meters)} m`;
  const km = meters / 1000;
  return km >= 100 ? `${Math.round(km).toLocaleString()} km` : `${km.toFixed(1)} km`;
}

export function formatDuration(millis: number): string {
  if (!Number.isFinite(millis) || millis <= 0) return '—';
  const totalMins = Math.round(millis / 60000);
  const days = Math.floor(totalMins / (60 * 24));
  const hours = Math.floor((totalMins % (60 * 24)) / 60);
  const mins = totalMins % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`;
  return `${Math.max(1, mins)}m`;
}

export function getDayDateString(startDate: string, dayNumber: number): string {
  if (!startDate) return `Day ${dayNumber}`;
  const d = new Date(`${startDate}T12:00:00`);
  if (Number.isNaN(d.getTime())) return `Day ${dayNumber}`;
  d.setDate(d.getDate() + (dayNumber - 1));
  return d.toLocaleDateString('en-US', {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
}

export function buildGoogleMapsDirectionsUrl(
  stops: TripStop[],
  mode: TravelModeKey
): string | null {
  const ordered = getOrderedRouteStops(stops).filter(
    (s) => s.location || s.name
  );
  if (ordered.length < 2) return null;

  const toParam = (s: TripStop) =>
    s.location ? `${s.location.lat},${s.location.lng}` : s.name;

  const origin = encodeURIComponent(toParam(ordered[0]));
  const destination = encodeURIComponent(toParam(ordered[ordered.length - 1]));
  const mids = ordered.slice(1, -1).slice(0, 9).map(toParam);
  const modeMap: Record<TravelModeKey, string> = {
    DRIVING: 'driving',
    TWO_WHEELER: 'driving',
    WALKING: 'walking',
    BICYCLING: 'bicycling',
  };

  let url = `https://www.google.com/maps/dir/?api=1&origin=${origin}&destination=${destination}&travelmode=${modeMap[mode]}`;
  if (mids.length > 0) {
    url += `&waypoints=${encodeURIComponent(mids.join('|'))}`;
  }
  return url;
}

export function getOrderedRouteStops(stops: TripStop[]): TripStop[] {
  const routeStops = stops.filter((s) => s.kind !== 'activity');
  return [...routeStops].sort((a, b) => {
    const rank = (k: TripStop['kind']) =>
      k === 'origin' ? 0 : k === 'waypoint' ? 1 : 2;
    if (rank(a.kind) !== rank(b.kind)) return rank(a.kind) - rank(b.kind);
    return a.order - b.order;
  });
}

export function isQuotaError(err: unknown): boolean {
  const msg = String(err ?? '');
  return (
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('OVER_QUERY_LIMIT') ||
    msg.includes('QuotaExceededError') ||
    msg.includes('OverQuotaMapError') ||
    msg.includes('429')
  );
}

export interface PathMatch {
  index: number;
  point: LatLngPoint;
  distanceKm: number;
  progressRatio: number;
}

/**
 * Finds the nearest vertex on a route polyline to `target` along with normalized
 * progress ratio (0 = start, 1 = destination).
 */
export function findNearestPointOnPath(
  target: LatLngPoint,
  path: LatLngPoint[]
): PathMatch | null {
  if (path.length === 0) return null;
  if (path.length === 1) {
    return {
      index: 0,
      point: path[0],
      distanceKm: Math.round(haversineKm(target, path[0]) * 10) / 10,
      progressRatio: 0,
    };
  }

  let bestIdx = 0;
  let bestDist = Infinity;
  const step = Math.max(1, Math.floor(path.length / 240));
  for (let i = 0; i < path.length; i += step) {
    const d = haversineKm(target, path[i]);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  const lastIdx = path.length - 1;
  const dLast = haversineKm(target, path[lastIdx]);
  if (dLast < bestDist) {
    bestDist = dLast;
    bestIdx = lastIdx;
  }

  // Refine locally around bestIdx when sampled
  if (step > 1) {
    const start = Math.max(0, bestIdx - step);
    const end = Math.min(lastIdx, bestIdx + step);
    for (let i = start; i <= end; i++) {
      const d = haversineKm(target, path[i]);
      if (d < bestDist) {
        bestDist = d;
        bestIdx = i;
      }
    }
  }

  return {
    index: bestIdx,
    point: path[bestIdx],
    distanceKm: Math.round(bestDist * 10) / 10,
    progressRatio: lastIdx > 0 ? bestIdx / lastIdx : 0,
  };
}

/**
 * Returns the route point corresponding to a normalized progress ratio [0, 1].
 */
export function getPointAtProgress(
  path: LatLngPoint[],
  progressRatio: number
): LatLngPoint | null {
  if (path.length === 0) return null;
  const clamped = Math.max(0, Math.min(1, progressRatio));
  const idx = Math.min(path.length - 1, Math.round(clamped * (path.length - 1)));
  return path[idx];
}

/**
 * Computes approximate extra round-trip detour distance (km) and travel time (min)
 * required to visit a place located `offRouteKm` from the planned route.
 */
export function estimateExtraDetour(
  offRouteKm: number | null,
  travelMode: TravelModeKey
): { detourKm: number; extraMinutes: number } | null {
  if (offRouteKm == null || !Number.isFinite(offRouteKm)) return null;
  if (offRouteKm <= 0.3) return { detourKm: 0, extraMinutes: 0 };

  // Round-trip off-highway factor (~1.25 accounts for road winding vs straight-line)
  const detourKm = Math.round(offRouteKm * 2 * 1.25 * 10) / 10;
  const avgSpeedKmh: Record<TravelModeKey, number> = {
    DRIVING: 52,
    TWO_WHEELER: 42,
    BICYCLING: 17,
    WALKING: 4.5,
  };
  const speed = avgSpeedKmh[travelMode] ?? 50;
  const extraMinutes = Math.max(1, Math.round((detourKm / speed) * 60));
  return { detourKm, extraMinutes };
}

/**
 * Converts a center point + radius (km) into a LatLngBoundsLiteral for Places search restriction.
 */
export function circleToBoundsLiteral(
  center: LatLngPoint,
  radiusKm: number
): google.maps.LatLngBoundsLiteral {
  const latDelta = radiusKm / 111.32;
  const cosLat = Math.max(0.15, Math.cos(toRad(center.lat)));
  const lngDelta = radiusKm / (111.32 * cosLat);
  return {
    north: Math.min(89.9, center.lat + latDelta),
    south: Math.max(-89.9, center.lat - latDelta),
    east: Math.min(179.9, center.lng + lngDelta),
    west: Math.max(-179.9, center.lng - lngDelta),
  };
}

/**
 * Maps a route progress ratio [0, 1] to the best matching trip day [1, totalDays].
 */
export function suggestBestDayForProgress(
  progressRatio: number,
  totalDays: number
): number {
  const safeDays = Math.max(1, totalDays);
  const clamped = Math.max(0, Math.min(1, progressRatio));
  return Math.max(1, Math.min(safeDays, Math.floor(clamped * safeDays) + 1));
}

