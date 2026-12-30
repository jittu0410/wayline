import { useEffect, useRef, useState } from 'react';
import {
  Map as GoogleMap,
  AdvancedMarker,
  InfoWindow,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import { ExternalLink, Plus, Star } from 'lucide-react';
import { usePlaceDetails } from '../hooks/usePlaceDetails';
import type {
  LatLngPoint,
  LivePhotoItem,
  NavigationStep,
  RouteLegSummary,
  TravelModeKey,
  TripStop,
} from '../types/trip';
import { formatDistance, formatDuration, isQuotaError } from '../utils/geo';
import type { LiveGpsState } from './LiveNavigationPanel';
import { PlacePhotoFrame } from './PlacePhotoCard';

export interface DiscoveredPlacePreview {
  placeId: string;
  name: string;
  subtitle?: string;
  location: LatLngPoint;
  rating?: number;
  userRatingCount?: number;
  category?: string;
  detourKm?: number | null;
  distanceFromUserKm?: number | null;
  extraDetourKm?: number | null;
  extraDetourMinutes?: number | null;
  isOpenNow?: boolean | null;
  isAhead?: boolean | null;
  progressRatio?: number | null;
  suggestedDay?: number | null;
  photo?: LivePhotoItem | null;
  googleMapsURI?: string;
}

interface RouteComputeResult {
  legs: RouteLegSummary[];
  steps: NavigationStep[];
  totalDistanceMeters: number;
  totalDurationMillis: number;
  path: LatLngPoint[];
  optimizedOrder?: number[];
}

interface RouteMapViewProps {
  stops: TripStop[];
  travelMode: TravelModeKey;
  selectedStopId: string | null;
  onSelectStop: (id: string | null) => void;
  discoveredPlaces: DiscoveredPlacePreview[];
  onAddDiscoveredPlace?: (place: DiscoveredPlacePreview) => void;
  onRouteComputed?: (result: RouteComputeResult) => void;
  onRouteError?: (msg: string | null) => void;
  optimizeRequestToken?: number;
  onOptimizedOrder?: (newWaypointIndices: number[]) => void;
  liveGps?: LiveGpsState | null;
  focusLocation?: LatLngPoint | null;
  focusToken?: number;
  rerouteOrigin?: LatLngPoint | null;
  retryToken?: number;
}

function serializeRouteStops(stops: TripStop[]): string {
  return stops
    .map(
      (s) =>
        `${s.id}:${s.kind}:${s.placeId ?? ''}:${
          s.location ? `${s.location.lat.toFixed(4)},${s.location.lng.toFixed(4)}` : s.name
        }`
    )
    .join('|');
}

function extractLatLng(val: unknown): LatLngPoint | undefined {
  if (!val || typeof val !== 'object') return undefined;
  const maybe = val as {
    lat?: number | (() => number);
    lng?: number | (() => number);
    location?: { lat?: number | (() => number); lng?: number | (() => number) };
  };
  const target = maybe.location ?? maybe;
  if (target.lat === undefined || target.lng === undefined) return undefined;
  const lat = typeof target.lat === 'function' ? target.lat() : target.lat;
  const lng = typeof target.lng === 'function' ? target.lng() : target.lng;
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return undefined;
  return { lat, lng };
}

function MapCameraController({
  focusLocation,
  focusToken,
  liveGps,
}: {
  focusLocation?: LatLngPoint | null;
  focusToken?: number;
  liveGps?: LiveGpsState | null;
}) {
  const map = useMap();
  const lastFocusRef = useRef<number>(0);

  useEffect(() => {
    if (!map || !focusLocation || !focusToken) return;
    if (lastFocusRef.current === focusToken) return;
    lastFocusRef.current = focusToken;
    map.panTo(focusLocation);
    const z = map.getZoom() ?? 10;
    if (z < 14) map.setZoom(15);
  }, [map, focusLocation, focusToken]);

  useEffect(() => {
    if (!map || !liveGps || liveGps.isSimulated) return;
    map.panTo(liveGps.position);
  }, [map, liveGps?.position.lat, liveGps?.position.lng, liveGps?.isSimulated]);

  return null;
}

function isTransientRouteRpcError(err: unknown): boolean {
  const msg = String(err ?? '');
  return (
    msg.includes('Rpc failed due to xhr error') ||
    msg.includes('error code: 6') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('DEADLINE_EXCEEDED') ||
    msg.includes('ABORTED') ||
    msg.includes('UNKNOWN') ||
    msg.includes('Failed to fetch') ||
    msg.includes('NetworkError')
  );
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function RoutePolylineController({
  stops,
  travelMode,
  onRouteComputed,
  onRouteError,
  optimizeRequestToken = 0,
  onOptimizedOrder,
  rerouteOrigin,
  retryToken = 0,
}: {
  stops: TripStop[];
  travelMode: TravelModeKey;
  onRouteComputed?: (res: RouteComputeResult) => void;
  onRouteError?: (msg: string | null) => void;
  optimizeRequestToken?: number;
  onOptimizedOrder?: (order: number[]) => void;
  rerouteOrigin?: LatLngPoint | null;
  retryToken?: number;
}) {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');
  const coreLib = useMapsLibrary('core');

  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const requestSeqRef = useRef(0);
  const lastOptimizeTokenRef = useRef(optimizeRequestToken);
  const callbacksRef = useRef({ onRouteComputed, onRouteError, onOptimizedOrder });

  useEffect(() => {
    callbacksRef.current = { onRouteComputed, onRouteError, onOptimizedOrder };
  });

  const rerouteKey = rerouteOrigin
    ? `${rerouteOrigin.lat.toFixed(4)},${rerouteOrigin.lng.toFixed(4)}`
    : '';
  const routeKey = `${travelMode}::${serializeRouteStops(stops)}::opt${optimizeRequestToken}::rr${rerouteKey}::rt${retryToken}`;

  useEffect(() => {
    if (!map || !routesLib || !coreLib) return;

    const clearPolylines = () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };

    const drawFallbackPreviewLine = (points: LatLngPoint[]) => {
      clearPolylines();
      if (points.length < 2) return;
      const line = new google.maps.Polyline({
        path: points,
        geodesic: true,
        strokeColor: '#64748B',
        strokeOpacity: 0,
        strokeWeight: 3,
        icons: [
          {
            icon: {
              path: 'M 0,-1 0,1',
              strokeOpacity: 0.75,
              scale: 3,
            },
            offset: '0',
            repeat: '12px',
          },
        ],
      });
      line.setMap(map);
      polylinesRef.current = [line];

      const bounds = new coreLib.LatLngBounds();
      points.forEach((pt) => bounds.extend(pt));
      map.fitBounds(bounds, 64);
    };

    const validStops = stops.filter((s) => s.location || s.name.trim().length > 0);
    if (validStops.length < 2) {
      clearPolylines();
      callbacksRef.current.onRouteError?.(null);
      callbacksRef.current.onRouteComputed?.({
        legs: [],
        steps: [],
        totalDistanceMeters: 0,
        totalDurationMillis: 0,
        path: validStops.flatMap((s) => (s.location ? [s.location] : [])),
      });
      if (validStops.length === 1 && validStops[0].location) {
        map.panTo(validStops[0].location);
        map.setZoom(11);
      }
      lastFetchedKeyRef.current = routeKey;
      return;
    }

    const optimizeTriggered = optimizeRequestToken !== lastOptimizeTokenRef.current;
    if (lastFetchedKeyRef.current === routeKey) return;

    let cancelled = false;
    const seq = ++requestSeqRef.current;

    const toWaypointInput = (s: TripStop) =>
      s.location
        ? { lat: s.location.lat, lng: s.location.lng }
        : s.subtitle
        ? `${s.name}, ${s.subtitle}`
        : s.name;

    const origin = validStops[0];
    const destination = validStops[validStops.length - 1];
    // Google Routes API supports up to 25 intermediate waypoints.
    const intermediates = validStops.slice(1, -1).slice(0, 25);
    const shouldOptimize = optimizeTriggered && intermediates.length >= 2;
    const hasUnresolvedCoords = validStops.some((s) => Boolean(s.placeId) && !s.location);

    const buildRequest = (withOptimize: boolean): google.maps.routes.ComputeRoutesRequest => {
      const fields = ['path', 'legs', 'distanceMeters', 'durationMillis', 'viewport'];
      if (withOptimize) {
        fields.push('optimizedIntermediateWaypointIndices');
      }
      return {
        origin: rerouteOrigin ?? toWaypointInput(origin),
        destination: toWaypointInput(destination),
        intermediates:
          intermediates.length > 0
            ? intermediates.map((s) => ({ location: toWaypointInput(s) }))
            : undefined,
        travelMode,
        ...(withOptimize ? { optimizeWaypointOrder: true } : {}),
        fields,
        internalUsageAttributionIds: ['gmp_mcp_codeassist_v1_aistudio'],
      };
    };

    const runWithRetry = async () => {
      let attempt = 0;
      const maxRetries = 2;
      let useOptimize = shouldOptimize;

      while (!cancelled && requestSeqRef.current === seq) {
        try {
          const response = await routesLib.Route.computeRoutes(buildRequest(useOptimize));
          if (cancelled || requestSeqRef.current !== seq) return;

          lastOptimizeTokenRef.current = optimizeRequestToken;
          lastFetchedKeyRef.current = routeKey;
          clearPolylines();

          const route = response.routes?.[0];
          if (!route) {
            callbacksRef.current.onRouteError?.(
              'No route found between those points for this travel mode.'
            );
            return;
          }

          const newLines = route.createPolylines({
            polylineOptions: {
              strokeColor: '#0F766E',
              strokeOpacity: 0.9,
              strokeWeight: 5,
            },
          });
          newLines.forEach((p) => p.setMap(map));
          polylinesRef.current = newLines;

          if (route.viewport) {
            map.fitBounds(route.viewport, 64);
          } else if (route.path && route.path.length > 0) {
            const bounds = new coreLib.LatLngBounds();
            route.path.forEach((pt) => bounds.extend(pt));
            map.fitBounds(bounds, 64);
          }

          const pathPoints: LatLngPoint[] = (route.path ?? []).map((pt) => {
            const anyPt = pt as { lat: number | (() => number); lng: number | (() => number) };
            return {
              lat: typeof anyPt.lat === 'function' ? anyPt.lat() : anyPt.lat,
              lng: typeof anyPt.lng === 'function' ? anyPt.lng() : anyPt.lng,
            };
          });

          const routeLegs: RouteLegSummary[] = (route.legs ?? []).map((leg, idx) => ({
            fromName: validStops[idx]?.name ?? `Stop ${idx + 1}`,
            toName: validStops[idx + 1]?.name ?? `Stop ${idx + 2}`,
            distanceMeters: leg.distanceMeters ?? 0,
            durationMillis: leg.durationMillis ?? 0,
          }));

          const navSteps: NavigationStep[] = [];
          (route.legs ?? []).forEach((leg, legIdx) => {
            const toName = validStops[legIdx + 1]?.name ?? `Stop ${legIdx + 2}`;
            const rawSteps = (leg as unknown as {
              steps?: Array<{
                instructions?: string;
                maneuver?: string;
                distanceMeters?: number;
                staticDurationMillis?: number;
                startLocation?: unknown;
                endLocation?: unknown;
              }>;
            }).steps ?? [];

            rawSteps.forEach((step, stepIdx) => {
              const instructions =
                step.instructions?.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim() ||
                `Continue toward ${toName}`;
              navSteps.push({
                id: `leg${legIdx}_step${stepIdx}`,
                legIndex: legIdx,
                legToName: toName,
                instructions,
                maneuver: step.maneuver,
                distanceMeters: step.distanceMeters ?? 0,
                durationMillis: step.staticDurationMillis ?? 0,
                startLocation: extractLatLng(step.startLocation),
                endLocation: extractLatLng(step.endLocation),
              });
            });
          });

          callbacksRef.current.onRouteError?.(null);
          callbacksRef.current.onRouteComputed?.({
            legs: routeLegs,
            steps: navSteps,
            totalDistanceMeters:
              route.distanceMeters ??
              routeLegs.reduce((sum, l) => sum + l.distanceMeters, 0),
            totalDurationMillis:
              route.durationMillis ??
              routeLegs.reduce((sum, l) => sum + l.durationMillis, 0),
            path: pathPoints,
          });

          const optOrder = route.optimizedIntermediateWaypointIndices;
          if (useOptimize && Array.isArray(optOrder) && optOrder.length === intermediates.length) {
            callbacksRef.current.onOptimizedOrder?.(optOrder);
          }
          return;
        } catch (err) {
          if (cancelled || requestSeqRef.current !== seq) return;

          if (isQuotaError(err)) {
            window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
            callbacksRef.current.onRouteError?.(
              'Route quota limit reached right now. Please try again shortly.'
            );
            console.warn('Route.computeRoutes quota error:', err);
            return;
          }

          if (useOptimize && attempt === 0) {
            // Fall back to standard route ordering if optimization fails.
            useOptimize = false;
            lastOptimizeTokenRef.current = optimizeRequestToken;
            attempt += 1;
            continue;
          }

          if (isTransientRouteRpcError(err) && attempt < maxRetries) {
            const backoffMs = attempt === 0 ? 500 : 1200;
            attempt += 1;
            await waitMs(backoffMs);
            continue;
          }

          // Graceful fallback: show a dashed stop-order preview line and allow retry
          // without locking routeKey as permanently succeeded.
          const previewCoords: LatLngPoint[] = [
            ...(rerouteOrigin ? [rerouteOrigin] : []),
            ...validStops.flatMap((s) => (s.location ? [s.location] : [])),
          ];
          drawFallbackPreviewLine(previewCoords);
          callbacksRef.current.onRouteComputed?.({
            legs: [],
            steps: [],
            totalDistanceMeters: 0,
            totalDurationMillis: 0,
            path: previewCoords,
          });
          callbacksRef.current.onRouteError?.(
            isTransientRouteRpcError(err)
              ? 'Live road routing could not be reached right now. Showing a direct preview line between your stops — retry or open directions in Google Maps.'
              : 'Could not calculate route. Check the stop names or try another travel mode.'
          );
          console.warn('Route.computeRoutes unavailable:', err);
          return;
        }
      }
    };

    // Debounce slightly longer while newly added stops resolve exact coordinates
    // so we send one clean coordinate-based RPC instead of aborting an earlier name-based call.
    const delayMs = optimizeTriggered ? 0 : hasUnresolvedCoords ? 400 : 120;
    const timerId = window.setTimeout(() => {
      if (!cancelled && requestSeqRef.current === seq) {
        void runWithRetry();
      }
    }, delayMs);

    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
    };
  }, [map, routesLib, coreLib, routeKey, travelMode, optimizeRequestToken]);

  useEffect(() => {
    return () => {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
    };
  }, []);

  return null;
}

function SelectedStopInfoWindow({
  stop,
  onClose,
}: {
  stop: TripStop;
  onClose: () => void;
}) {
  const { details } = usePlaceDetails(stop.placeId);
  if (!stop.location) return null;

  return (
    <InfoWindow position={stop.location} onCloseClick={onClose}>
      <div className="w-60 font-sans text-slate-900">
        {details?.photos?.[0] && (
          <div className="mb-2 rounded-md overflow-hidden">
            <PlacePhotoFrame
              photo={details.photos[0]}
              alt={stop.name}
              aspectClass="aspect-[16/9]"
            />
          </div>
        )}
        <p className="text-xs text-teal-700 font-medium capitalize">
          {stop.kind === 'origin'
            ? 'Starting point'
            : stop.kind === 'destination'
            ? 'Destination'
            : `Day ${stop.day} · Stop`}
        </p>
        <p className="text-sm font-semibold text-slate-900 mt-0.5 leading-snug">
          {stop.name}
        </p>
        {(details?.rating != null || stop.subtitle) && (
          <div className="flex items-center gap-1.5 text-xs text-slate-500 mt-1">
            {details?.rating != null && (
              <span className="inline-flex items-center gap-0.5 text-slate-700 font-medium tabular-nums">
                <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                {details.rating.toFixed(1)}
              </span>
            )}
            {details?.userRatingCount != null && (
              <span className="tabular-nums">({details.userRatingCount.toLocaleString()})</span>
            )}
          </div>
        )}
        {stop.subtitle && (
          <p className="text-xs text-slate-500 mt-1 line-clamp-2">{stop.subtitle}</p>
        )}
        {details?.googleMapsURI && (
          <a
            href={details.googleMapsURI}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:underline mt-2"
          >
            Open in Google Maps
            <ExternalLink className="w-3 h-3" />
          </a>
        )}
      </div>
    </InfoWindow>
  );
}

export function RouteMapView({
  stops,
  travelMode,
  selectedStopId,
  onSelectStop,
  discoveredPlaces,
  onAddDiscoveredPlace,
  onRouteComputed,
  onRouteError,
  optimizeRequestToken,
  onOptimizedOrder,
  liveGps,
  focusLocation,
  focusToken,
  rerouteOrigin,
  retryToken = 0,
}: RouteMapViewProps) {
  const [activeDiscovered, setActiveDiscovered] =
    useState<DiscoveredPlacePreview | null>(null);
  const [liveRouteStats, setLiveRouteStats] = useState<{
    distance: number;
    duration: number;
  } | null>(null);

  const selectedStop = stops.find((s) => s.id === selectedStopId) ?? null;

  const firstCoord =
    stops.find((s) => s.location)?.location ?? { lat: 20.5937, lng: 78.9629 };

  return (
    <div className="relative w-full h-full min-h-[420px] rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
      <GoogleMap
        defaultCenter={firstCoord}
        defaultZoom={stops.length > 0 ? 6 : 4}
        mapId="DEMO_MAP_ID"
        gestureHandling="greedy"
        disableDefaultUI={false}
        mapTypeControl={true}
        streetViewControl={true}
        fullscreenControl={true}
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        className="w-full h-full"
      >
        <MapCameraController
          focusLocation={focusLocation}
          focusToken={focusToken}
          liveGps={liveGps}
        />

        <RoutePolylineController
          stops={stops}
          travelMode={travelMode}
          optimizeRequestToken={optimizeRequestToken}
          onOptimizedOrder={onOptimizedOrder}
          rerouteOrigin={rerouteOrigin}
          retryToken={retryToken}
          onRouteError={onRouteError}
          onRouteComputed={(res) => {
            setLiveRouteStats(
              res.totalDistanceMeters > 0
                ? {
                    distance: res.totalDistanceMeters,
                    duration: res.totalDurationMillis,
                  }
                : null
            );
            onRouteComputed?.(res);
          }}
        />

        {liveGps && (
          <AdvancedMarker
            position={liveGps.position}
            zIndex={100}
            title={liveGps.isSimulated ? 'Preview position' : 'Your live location'}
          >
            <div className="relative flex items-center justify-center w-10 h-10">
              <span className="absolute inset-0 rounded-full bg-sky-500/25" />
              <div
                className="relative w-5 h-5 rounded-full bg-sky-600 border-2 border-white shadow-lg flex items-center justify-center"
                style={
                  liveGps.heading != null
                    ? { transform: `rotate(${liveGps.heading}deg)` }
                    : undefined
                }
              >
                {liveGps.heading != null && (
                  <span className="absolute -top-2 w-0 h-0 border-l-[5px] border-r-[5px] border-b-[8px] border-l-transparent border-r-transparent border-b-sky-600" />
                )}
              </div>
            </div>
          </AdvancedMarker>
        )}

        {stops.map((stop, idx) => {
          if (!stop.location) return null;
          const isSelected = stop.id === selectedStopId;
          const isOrigin = stop.kind === 'origin';
          const isDest = stop.kind === 'destination';
          const label = isOrigin ? 'A' : isDest ? 'B' : String(idx);
          const bgClass = isOrigin
            ? 'bg-teal-700 text-white border-white'
            : isDest
            ? 'bg-slate-900 text-white border-white'
            : 'bg-white text-slate-900 border-teal-700';

          return (
            <AdvancedMarker
              key={stop.id}
              position={stop.location}
              zIndex={isSelected ? 50 : isOrigin || isDest ? 30 : 20}
              onClick={() => {
                setActiveDiscovered(null);
                onSelectStop(stop.id);
              }}
              title={stop.name}
            >
              <div
                className={`flex items-center justify-center rounded-full border-2 font-mono text-xs font-semibold shadow-md transition-transform ${bgClass} ${
                  isSelected ? 'w-9 h-9 scale-110 ring-4 ring-teal-500/25' : 'w-8 h-8 hover:scale-105'
                }`}
              >
                {label}
              </div>
            </AdvancedMarker>
          );
        })}

        {discoveredPlaces.map((dp) => (
          <AdvancedMarker
            key={dp.placeId}
            position={dp.location}
            zIndex={10}
            onClick={() => {
              onSelectStop(null);
              setActiveDiscovered(dp);
            }}
            title={dp.name}
          >
            <div className="w-6 h-6 rounded-full bg-amber-500 text-white border-2 border-white shadow flex items-center justify-center hover:scale-110 transition-transform">
              <Plus className="w-3.5 h-3.5 stroke-[2.5]" />
            </div>
          </AdvancedMarker>
        ))}

        {selectedStop && (
          <SelectedStopInfoWindow
            stop={selectedStop}
            onClose={() => onSelectStop(null)}
          />
        )}

        {activeDiscovered && (
          <InfoWindow
            position={activeDiscovered.location}
            onCloseClick={() => setActiveDiscovered(null)}
          >
            <div className="w-60 font-sans text-slate-900">
              {activeDiscovered.photo && (
                <div className="mb-2 rounded-md overflow-hidden">
                  <PlacePhotoFrame
                    photo={activeDiscovered.photo}
                    alt={activeDiscovered.name}
                    aspectClass="aspect-[16/9]"
                  />
                </div>
              )}
              <p className="text-xs text-amber-700 font-medium">
                {activeDiscovered.isAhead === false ? 'Behind you' : 'Along your route'}
                {activeDiscovered.detourKm != null
                  ? ` · ${activeDiscovered.detourKm} km off route`
                  : ''}
              </p>
              <p className="text-sm font-semibold text-slate-900 mt-0.5 leading-snug">
                {activeDiscovered.name}
              </p>
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-700 mt-1 tabular-nums">
                {activeDiscovered.rating != null && (
                  <span className="inline-flex items-center gap-1">
                    <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                    <span className="font-medium">{activeDiscovered.rating.toFixed(1)}</span>
                    {activeDiscovered.userRatingCount != null && (
                      <span className="text-slate-500">
                        ({activeDiscovered.userRatingCount.toLocaleString()})
                      </span>
                    )}
                  </span>
                )}
                {activeDiscovered.isOpenNow != null && (
                  <span
                    className={`font-medium ${
                      activeDiscovered.isOpenNow ? 'text-emerald-700' : 'text-rose-600'
                    }`}
                  >
                    {activeDiscovered.isOpenNow ? 'Open now' : 'Closed'}
                  </span>
                )}
              </div>
              {(activeDiscovered.distanceFromUserKm != null ||
                activeDiscovered.extraDetourMinutes != null) && (
                <p className="text-[11px] font-mono text-slate-500 mt-1 tabular-nums">
                  {activeDiscovered.distanceFromUserKm != null
                    ? `${activeDiscovered.distanceFromUserKm} km away`
                    : ''}
                  {activeDiscovered.distanceFromUserKm != null &&
                  activeDiscovered.extraDetourMinutes != null
                    ? ' · '
                    : ''}
                  {activeDiscovered.extraDetourMinutes != null
                    ? activeDiscovered.extraDetourMinutes === 0
                      ? 'Right on route'
                      : `+${activeDiscovered.extraDetourMinutes} min detour`
                    : ''}
                </p>
              )}
              {onAddDiscoveredPlace && (
                <button
                  type="button"
                  onClick={() => {
                    onAddDiscoveredPlace(activeDiscovered);
                    setActiveDiscovered(null);
                  }}
                  className="mt-2.5 w-full py-1.5 px-3 rounded-md bg-teal-700 text-white text-xs font-medium hover:bg-teal-800 cursor-pointer flex items-center justify-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {activeDiscovered.suggestedDay
                    ? `Add to Day ${activeDiscovered.suggestedDay}`
                    : 'Add as stop'}
                </button>
              )}
            </div>
          </InfoWindow>
        )}
      </GoogleMap>

      {liveRouteStats && (
        <div className="pointer-events-none absolute top-3 left-3 bg-white/95 backdrop-blur border border-slate-200 rounded-lg px-3.5 py-2 shadow-sm flex items-center gap-4">
          <div>
            <p className="text-[11px] text-slate-500">Total distance</p>
            <p className="text-sm font-semibold font-mono text-slate-900 tabular-nums">
              {formatDistance(liveRouteStats.distance)}
            </p>
          </div>
          <div className="h-7 w-px bg-slate-200" />
          <div>
            <p className="text-[11px] text-slate-500">Est. travel time</p>
            <p className="text-sm font-semibold font-mono text-slate-900 tabular-nums">
              {formatDuration(liveRouteStats.duration)}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
