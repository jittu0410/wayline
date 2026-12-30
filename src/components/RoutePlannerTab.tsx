import { useCallback, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Bike,
  Car,
  ExternalLink,
  Footprints,
  Navigation,
  Plus,
  Route,
  Trash2,
} from 'lucide-react';
import type {
  LatLngPoint,
  NavigationStep,
  RouteLegSummary,
  TravelModeKey,
  Trip,
  TripStop,
} from '../types/trip';
import {
  buildGoogleMapsDirectionsUrl,
  formatDistance,
  formatDuration,
  getOrderedRouteStops,
} from '../utils/geo';
import {
  LiveNavigationPanel,
  type LiveGpsState,
} from './LiveNavigationPanel';
import { LiveStopDiscovery } from './LiveStopDiscovery';
import { StopPhotoCard } from './PlacePhotoCard';
import { PlaceSearchInput, type SelectedPlaceResult } from './PlaceSearchInput';
import {
  RouteMapView,
  type DiscoveredPlacePreview,
} from './RouteMapView';

interface RoutePlannerTabProps {
  trip: Trip;
  onSetOrigin: (place: SelectedPlaceResult) => void;
  onSetDestination: (place: SelectedPlaceResult) => void;
  onAddWaypoint: (place: SelectedPlaceResult, targetDay?: number) => void;
  onPlaceResolved?: (place: SelectedPlaceResult) => void;
  onRemoveStop: (stopId: string) => void;
  onMoveWaypoint: (stopId: string, direction: 'up' | 'down') => void;
  onReorderWaypoints: (newOrderIds: string[]) => void;
  onChangeTravelMode: (mode: TravelModeKey) => void;
  onOpenStopDetails: (stopId: string) => void;
  onNotify: (msg: string) => void;
}

const TRAVEL_MODES: Array<{ key: TravelModeKey; label: string; icon: React.ReactNode }> = [
  { key: 'DRIVING', label: 'Drive', icon: <Car className="w-3.5 h-3.5" /> },
  { key: 'TWO_WHEELER', label: '2-Wheel', icon: <Bike className="w-3.5 h-3.5" /> },
  { key: 'WALKING', label: 'Walk', icon: <Footprints className="w-3.5 h-3.5" /> },
  { key: 'BICYCLING', label: 'Cycle', icon: <Bike className="w-3.5 h-3.5" /> },
];

export function RoutePlannerTab({
  trip,
  onSetOrigin,
  onSetDestination,
  onAddWaypoint,
  onPlaceResolved,
  onRemoveStop,
  onMoveWaypoint,
  onReorderWaypoints,
  onChangeTravelMode,
  onOpenStopDetails,
  onNotify,
}: RoutePlannerTabProps) {
  const orderedStops = useMemo(() => getOrderedRouteStops(trip.stops), [trip.stops]);
  const originStop = orderedStops.find((s) => s.kind === 'origin') ?? null;
  const destStop = orderedStops.find((s) => s.kind === 'destination') ?? null;
  const waypoints = orderedStops.filter((s) => s.kind === 'waypoint');

  const [selectedStopId, setSelectedStopId] = useState<string | null>(null);
  const [legs, setLegs] = useState<RouteLegSummary[]>([]);
  const [navSteps, setNavSteps] = useState<NavigationStep[]>([]);
  const [totalDistance, setTotalDistance] = useState(0);
  const [totalDuration, setTotalDuration] = useState(0);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [routePath, setRoutePath] = useState<LatLngPoint[]>([]);
  const [optimizeToken, setOptimizeToken] = useState(0);
  const [retryRouteToken, setRetryRouteToken] = useState(0);

  // Live Navigation & shared GPS state
  const [navOpen, setNavOpen] = useState(false);
  const [liveGps, setLiveGps] = useState<LiveGpsState | null>(null);
  const [focusLocation, setFocusLocation] = useState<LatLngPoint | null>(null);
  const [focusToken, setFocusToken] = useState(0);
  const [rerouteOrigin, setRerouteOrigin] = useState<LatLngPoint | null>(null);

  // Discovered pins rendered on the map
  const [discovered, setDiscovered] = useState<DiscoveredPlacePreview[]>([]);
  const targetDayForAdd = Math.max(
    1,
    Math.min(trip.totalDays, Math.ceil(trip.totalDays / 2))
  );

  const existingPlaceIds = useMemo(
    () => new Set(trip.stops.map((s) => s.placeId).filter(Boolean) as string[]),
    [trip.stops]
  );

  const biasCenter = useMemo<LatLngPoint | null>(() => {
    if (liveGps && !liveGps.isSimulated) return liveGps.position;
    if (routePath.length > 0) {
      return routePath[Math.floor(routePath.length / 2)];
    }
    return originStop?.location ?? destStop?.location ?? null;
  }, [liveGps, routePath, originStop?.location, destStop?.location]);

  const handleAddDiscovered = useCallback(
    (dp: DiscoveredPlacePreview, targetDay?: number) => {
      if (existingPlaceIds.has(dp.placeId)) {
        onNotify(`${dp.name} is already in your route.`);
        return;
      }
      const chosenDay = targetDay ?? dp.suggestedDay ?? targetDayForAdd;
      onAddWaypoint(
        {
          placeId: dp.placeId,
          name: dp.name,
          subtitle: dp.subtitle,
          location: dp.location,
        },
        chosenDay
      );
    },
    [existingPlaceIds, onAddWaypoint, onNotify, targetDayForAdd]
  );

  const handleFocusDiscovered = useCallback((dp: DiscoveredPlacePreview) => {
    setSelectedStopId(null);
    setFocusLocation(dp.location);
    setFocusToken((t) => t + 1);
  }, []);

  const mapsUrl = useMemo(
    () => buildGoogleMapsDirectionsUrl(orderedStops, trip.travelMode),
    [orderedStops, trip.travelMode]
  );

  return (
    <div className="space-y-6">
      {navOpen && (
        <LiveNavigationPanel
          autoStartGps
          steps={navSteps}
          routePath={routePath}
          totalDistanceMeters={totalDistance}
          totalDurationMillis={totalDuration}
          mapsUrl={mapsUrl}
          activeGps={liveGps}
          onGpsUpdate={setLiveGps}
          onFocusLocation={(pt) => {
            setFocusLocation(pt);
            setFocusToken((t) => t + 1);
          }}
          onRerouteFromGps={(pt) => {
            setRerouteOrigin(pt);
            onNotify('Recalculating live route from your location…');
          }}
          onRecenter={() => {
            if (liveGps) {
              setFocusLocation(liveGps.position);
              setFocusToken((t) => t + 1);
            }
          }}
          onClose={() => {
            setNavOpen(false);
            setLiveGps(null);
            setRerouteOrigin(null);
          }}
        />
      )}

      {/* Main Split Workspace: Left Google-Maps-style Route Builder / Right Live Map */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Left Route Panel */}
        <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-5 flex flex-col gap-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold text-slate-900">Route builder</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Start, destination, and unlimited stops in between.
              </p>
            </div>
            {orderedStops.length >= 2 && (
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setNavOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-white bg-teal-700 hover:bg-teal-800 rounded-lg whitespace-nowrap cursor-pointer"
                >
                  <Navigation className="w-3.5 h-3.5" />
                  Live nav
                </button>
                {mapsUrl && (
                  <a
                    href={mapsUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    title="Open in Google Maps app"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-700 border border-slate-200 bg-white hover:bg-slate-50 rounded-lg whitespace-nowrap"
                  >
                    Maps
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>
            )}
          </div>

          {/* Travel Mode Switcher */}
          <div className="grid grid-cols-4 gap-1 p-1 bg-slate-100 rounded-lg">
            {TRAVEL_MODES.map((m) => (
              <button
                key={m.key}
                type="button"
                onClick={() => onChangeTravelMode(m.key)}
                className={`flex items-center justify-center gap-1.5 py-1.5 px-2 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                  trip.travelMode === m.key
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {m.icon}
                <span className="hidden sm:inline">{m.label}</span>
              </button>
            ))}
          </div>

          {/* Vertical Origin -> Stops -> Destination list */}
          <div className="space-y-3">
            <PlaceSearchInput
              label="Starting point"
              placeholder="Search starting city or landmark…"
              value={originStop?.name ?? ''}
              leftIcon={
                <span className="w-2.5 h-2.5 rounded-full bg-teal-700 inline-block ml-0.5" />
              }
              onSelect={onSetOrigin}
              onPlaceResolved={onPlaceResolved}
            />

            {/* Intermediate Stops List */}
            {waypoints.length > 0 && (
              <div className="space-y-2 pl-3 border-l border-dashed border-slate-300">
                {waypoints.map((wp: TripStop, idx) => (
                  <div
                    key={wp.id}
                    className="group flex items-center gap-2 p-2.5 bg-slate-50 hover:bg-slate-100/80 border border-slate-200 rounded-lg transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedStopId(wp.id);
                        onOpenStopDetails(wp.id);
                      }}
                      className="flex items-center gap-2.5 min-w-0 flex-1 text-left cursor-pointer"
                    >
                      <span className="w-6 h-6 rounded-full bg-white border border-teal-700 text-slate-900 font-mono text-[11px] font-semibold flex items-center justify-center shrink-0">
                        {idx + 1}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-slate-900 truncate">
                          {wp.name}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate tabular-nums">
                          Day {wp.day}
                          {legs[idx] ? ` · ${formatDistance(legs[idx].distanceMeters)} (${formatDuration(legs[idx].durationMillis)})` : ''}
                        </p>
                      </div>
                    </button>

                    <div className="flex items-center gap-0.5 shrink-0">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => onMoveWaypoint(wp.id, 'up')}
                        aria-label="Move stop earlier"
                        className="p-1 text-slate-400 hover:text-slate-800 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === waypoints.length - 1}
                        onClick={() => onMoveWaypoint(wp.id, 'down')}
                        aria-label="Move stop later"
                        className="p-1 text-slate-400 hover:text-slate-800 disabled:opacity-30 cursor-pointer"
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveStop(wp.id)}
                        aria-label={`Remove ${wp.name}`}
                        className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <PlaceSearchInput
              label="Add a stop along the way"
              placeholder="Add any attraction, city, cafe, or viewpoint…"
              clearOnSelect
              biasCenter={biasCenter}
              leftIcon={<Plus className="w-4 h-4" />}
              onSelect={(p) => {
                onAddWaypoint(p, targetDayForAdd);
              }}
              onPlaceResolved={onPlaceResolved}
            />

            <PlaceSearchInput
              label="Ending destination"
              placeholder="Search your final destination…"
              value={destStop?.name ?? ''}
              leftIcon={
                <span className="w-2.5 h-2.5 rounded-sm bg-slate-900 inline-block ml-0.5" />
              }
              onSelect={onSetDestination}
              onPlaceResolved={onPlaceResolved}
            />
          </div>

          {/* Route Summary & Optimize */}
          <div className="mt-auto pt-4 border-t border-slate-100 space-y-3">
            {routeError && (
              <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 flex items-start justify-between gap-2">
                <span>{routeError}</span>
                <button
                  type="button"
                  onClick={() => {
                    setRouteError(null);
                    setRetryRouteToken((n) => n + 1);
                  }}
                  className="text-teal-700 font-semibold hover:underline shrink-0 cursor-pointer"
                >
                  Retry
                </button>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 text-xs text-slate-600">
              <div className="font-mono tabular-nums">
                {totalDistance > 0 ? (
                  <>
                    <span className="font-semibold text-slate-900">
                      {formatDistance(totalDistance)}
                    </span>
                    <span className="mx-1.5 text-slate-300">·</span>
                    <span>{formatDuration(totalDuration)}</span>
                    <span className="mx-1.5 text-slate-300">·</span>
                    <span>{orderedStops.length} stops</span>
                  </>
                ) : (
                  <span>{orderedStops.length} route point(s) set</span>
                )}
              </div>

              {waypoints.length >= 2 && (
                <button
                  type="button"
                  onClick={() => setOptimizeToken((n) => n + 1)}
                  className="inline-flex items-center gap-1 text-xs font-medium text-teal-700 hover:text-teal-800 cursor-pointer whitespace-nowrap"
                >
                  <Route className="w-3.5 h-3.5" />
                  Optimize order
                </button>
              )}
            </div>

            {legs.length > 0 && (
              <details className="text-xs text-slate-600">
                <summary className="cursor-pointer font-medium text-slate-700 hover:text-teal-700">
                  View leg-by-leg breakdown ({legs.length})
                </summary>
                <ol className="mt-2 space-y-1.5 divide-y divide-slate-100">
                  {legs.map((leg, i) => (
                    <li key={i} className="pt-1.5 flex items-center justify-between gap-2">
                      <span className="truncate">
                        {leg.fromName} → {leg.toName}
                      </span>
                      <span className="font-mono tabular-nums text-slate-500 whitespace-nowrap shrink-0">
                        {formatDistance(leg.distanceMeters)} · {formatDuration(leg.durationMillis)}
                      </span>
                    </li>
                  ))}
                </ol>
              </details>
            )}
          </div>
        </section>

        {/* Right Interactive Google Map */}
        <section className="lg:col-span-7 h-[480px] lg:h-auto lg:min-h-[580px]">
          <RouteMapView
            stops={orderedStops}
            travelMode={trip.travelMode}
            selectedStopId={selectedStopId}
            onSelectStop={setSelectedStopId}
            discoveredPlaces={discovered}
            onAddDiscoveredPlace={handleAddDiscovered}
            optimizeRequestToken={optimizeToken}
            liveGps={liveGps}
            focusLocation={focusLocation}
            focusToken={focusToken}
            rerouteOrigin={rerouteOrigin}
            retryToken={retryRouteToken}
            onOptimizedOrder={(newOrder) => {
              const newIds = newOrder.map((oldIdx) => waypoints[oldIdx]?.id).filter(Boolean) as string[];
              if (newIds.length === waypoints.length) {
                onReorderWaypoints(newIds);
                onNotify('Stops reordered for the shortest route!');
              }
            }}
            onRouteError={setRouteError}
            onRouteComputed={(res) => {
              setLegs(res.legs);
              setNavSteps(res.steps);
              setTotalDistance(res.totalDistanceMeters);
              setTotalDuration(res.totalDurationMillis);
              setRoutePath(res.path);
            }}
          />
        </section>
      </div>

      {/* Live Photos Gallery of User's Chosen Stops */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold text-slate-900">Your route in photos</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Live pictures pulled directly for the exact starting point, stops, and destination you entered.
            </p>
          </div>
          <p className="text-xs font-mono text-slate-500 tabular-nums">
            {orderedStops.length} place{orderedStops.length === 1 ? '' : 's'}
          </p>
        </div>

        {orderedStops.length === 0 ? (
          <div className="bg-white border border-dashed border-slate-300 rounded-xl p-10 text-center text-sm text-slate-500">
            Search your starting point and destination above to see live photos of every stop on your trip.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {orderedStops.map((stop, idx) => (
              <StopPhotoCard
                key={stop.id}
                placeId={stop.placeId}
                title={stop.name}
                subtitle={stop.subtitle}
                metaLine={
                  stop.kind === 'origin'
                    ? `Start · Day ${stop.day}`
                    : stop.kind === 'destination'
                    ? `End · Day ${stop.day}`
                    : `Stop ${idx} · Day ${stop.day}`
                }
                onClick={() => onOpenStopDetails(stop.id)}
                action={
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenStopDetails(stop.id);
                    }}
                    className="text-xs font-medium text-teal-700 hover:underline cursor-pointer"
                  >
                    Edit & photos
                  </button>
                }
              />
            ))}
          </div>
        )}
      </section>

      {/* Real-Time Location-Aware Stop Discovery */}
      <LiveStopDiscovery
        routePath={routePath}
        orderedStops={orderedStops}
        travelMode={trip.travelMode}
        totalDays={trip.totalDays}
        existingPlaceIds={existingPlaceIds}
        liveGps={liveGps}
        onGpsUpdate={setLiveGps}
        onResultsChange={setDiscovered}
        onAddStop={handleAddDiscovered}
        onFocusOnMap={handleFocusDiscovered}
      />
    </div>
  );
}
