import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import {
  BedDouble,
  Clock,
  Compass,
  ExternalLink,
  Fuel,
  Landmark,
  Loader2,
  LocateFixed,
  MapPin,
  Mountain,
  Navigation,
  Plus,
  RefreshCw,
  Route,
  Sparkles,
  Star,
  Utensils,
  Zap,
} from 'lucide-react';
import { primePlaceDetailsCache } from '../hooks/usePlaceDetails';
import type { LatLngPoint, TravelModeKey, TripStop } from '../types/trip';
import {
  circleToBoundsLiteral,
  estimateExtraDetour,
  findNearestPointOnPath,
  getPointAtProgress,
  haversineKm,
  isQuotaError,
  minDistanceToPathKm,
  suggestBestDayForProgress,
} from '../utils/geo';
import type { LiveGpsState } from './LiveNavigationPanel';
import { PlacePhotoFrame } from './PlacePhotoCard';
import type { DiscoveredPlacePreview } from './RouteMapView';

type CategoryKey = 'must_visit' | 'viewpoints' | 'food' | 'stays' | 'fuel_rest';
type FuelSubFilter = 'all' | 'fuel' | 'ev' | 'rest';
type SortMode = 'smart' | 'nearest' | 'rating' | 'detour';

interface CategoryConfig {
  key: CategoryKey;
  label: string;
  icon: React.ReactNode;
  mode: 'nearby' | 'text';
  primaryTypes?: string[];
  textQuery?: string;
}

const CATEGORIES: CategoryConfig[] = [
  {
    key: 'must_visit',
    label: 'Must-visit',
    icon: <Landmark className="w-3.5 h-3.5" />,
    mode: 'nearby',
    primaryTypes: [
      'tourist_attraction',
      'historical_landmark',
      'museum',
      'monument',
      'cultural_landmark',
    ],
  },
  {
    key: 'viewpoints',
    label: 'Viewpoints',
    icon: <Mountain className="w-3.5 h-3.5" />,
    mode: 'text',
    textQuery: 'scenic viewpoint waterfall hill sunset valley photography spot',
  },
  {
    key: 'food',
    label: 'Food & cafes',
    icon: <Utensils className="w-3.5 h-3.5" />,
    mode: 'text',
    textQuery: 'famous local restaurant regional food cafe highway restaurant',
  },
  {
    key: 'stays',
    label: 'Stays',
    icon: <BedDouble className="w-3.5 h-3.5" />,
    mode: 'nearby',
    primaryTypes: ['hotel', 'resort_hotel', 'lodging', 'guest_house'],
  },
  {
    key: 'fuel_rest',
    label: 'Fuel & rest',
    icon: <Fuel className="w-3.5 h-3.5" />,
    mode: 'nearby',
    primaryTypes: ['gas_station', 'electric_vehicle_charging_station', 'rest_stop'],
  },
];

const RADIUS_OPTIONS = [10, 25, 50, 100] as const;

interface LiveStopDiscoveryProps {
  routePath: LatLngPoint[];
  orderedStops: TripStop[];
  travelMode: TravelModeKey;
  totalDays: number;
  existingPlaceIds: Set<string>;
  liveGps: LiveGpsState | null;
  onGpsUpdate: (gps: LiveGpsState | null) => void;
  onResultsChange: (places: DiscoveredPlacePreview[]) => void;
  onAddStop: (place: DiscoveredPlacePreview, targetDay: number) => void;
  onFocusOnMap: (place: DiscoveredPlacePreview) => void;
}

const PLACE_FIELDS = [
  'id',
  'displayName',
  'formattedAddress',
  'location',
  'rating',
  'userRatingCount',
  'primaryTypeDisplayName',
  'googleMapsURI',
  'photos',
  'regularOpeningHours',
];

const MIN_REFRESH_INTERVAL_MS = 5000;
const GEOCODE_MOVE_THRESHOLD_KM = 15;

export function LiveStopDiscovery({
  routePath,
  orderedStops,
  travelMode,
  totalDays,
  existingPlaceIds,
  liveGps,
  onGpsUpdate,
  onResultsChange,
  onAddStop,
  onFocusOnMap,
}: LiveStopDiscoveryProps) {
  const placesLib = useMapsLibrary('places');
  const geocodingLib = useMapsLibrary('geocoding');

  const originLoc = orderedStops.find((s) => s.kind === 'origin')?.location ?? null;
  const destLoc = orderedStops.find((s) => s.kind === 'destination')?.location ?? null;

  // Discovery controls
  const [category, setCategory] = useState<CategoryKey>('must_visit');
  const [fuelSubFilter, setFuelSubFilter] = useState<FuelSubFilter>('all');
  const [radiusKm, setRadiusKm] = useState<number>(25);
  const [openNowOnly, setOpenNowOnly] = useState(false);
  const [alongRouteOnly, setAlongRouteOnly] = useState(true);
  const [sortMode, setSortMode] = useState<SortMode>('smart');
  const [customQuery, setCustomQuery] = useState('');
  const [activeKeyword, setActiveKeyword] = useState('');
  const [selectedDayOverride, setSelectedDayOverride] = useState<number | 'auto'>('auto');

  // Location tracking state (can run independently even when full Live Nav is closed)
  const [gpsEnabled, setGpsEnabled] = useState(false);
  const [gpsStatus, setGpsStatus] = useState<'idle' | 'locating' | 'active' | 'denied' | 'unavailable'>('idle');
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [routeProgress, setRouteProgress] = useState<number>(0);
  const [areaLabel, setAreaLabel] = useState<string | null>(null);
  const watchIdRef = useRef<number | null>(null);

  // Results state
  const [results, setResults] = useState<DiscoveredPlacePreview[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastUpdatedLabel, setLastUpdatedLabel] = useState<string | null>(null);
  const [lastSearchAnchor, setLastSearchAnchor] = useState<LatLngPoint | null>(null);

  // Session-only in-memory caches (never persisted to localStorage per Google Maps ToS)
  const discoveryCacheRef = useRef<Map<string, DiscoveredPlacePreview[]>>(new Map());
  const geocodeCacheRef = useRef<Map<string, string>>(new Map());
  const lastGeocodeAnchorRef = useRef<LatLngPoint | null>(null);
  const lastFetchTimeRef = useRef<number>(0);
  const lastFetchAnchorRef = useRef<LatLngPoint | null>(null);
  const lastFetchParamsKeyRef = useRef<string>('');
  const requestSeqRef = useRef(0);

  // Keep effective path (actual road polyline, or stop coordinates fallback)
  const effectivePath = useMemo<LatLngPoint[]>(() => {
    if (routePath.length >= 2) return routePath;
    return orderedStops.flatMap((s) => (s.location ? [s.location] : []));
  }, [routePath, orderedStops]);

  // Determine the active anchor location (real GPS > route scrubber position > origin)
  const liveMatch = useMemo(() => {
    if (!liveGps || liveGps.isSimulated || effectivePath.length < 2) return null;
    return findNearestPointOnPath(liveGps.position, effectivePath);
  }, [liveGps, effectivePath]);

  const anchorInfo = useMemo<{
    point: LatLngPoint | null;
    source: 'gps' | 'route_preview' | 'origin' | 'none';
    progressRatio: number;
    offRouteKm: number | null;
  }>(() => {
    if (liveGps && !liveGps.isSimulated) {
      return {
        point: liveGps.position,
        source: 'gps',
        progressRatio: liveMatch?.progressRatio ?? routeProgress,
        offRouteKm: liveMatch?.distanceKm ?? null,
      };
    }

    if (effectivePath.length >= 2) {
      const pt = getPointAtProgress(effectivePath, routeProgress) ?? effectivePath[0];
      return {
        point: pt,
        source: 'route_preview',
        progressRatio: routeProgress,
        offRouteKm: 0,
      };
    }

    if (originLoc) {
      return {
        point: originLoc,
        source: 'origin',
        progressRatio: 0,
        offRouteKm: 0,
      };
    }

    if (destLoc) {
      return {
        point: destLoc,
        source: 'origin',
        progressRatio: 1,
        offRouteKm: 0,
      };
    }

    return {
      point: null,
      source: 'none',
      progressRatio: 0,
      offRouteKm: null,
    };
  }, [liveGps, liveMatch, effectivePath, routeProgress, originLoc, destLoc]);

  const autoSuggestedDay = useMemo(
    () => suggestBestDayForProgress(anchorInfo.progressRatio, totalDays),
    [anchorInfo.progressRatio, totalDays]
  );

  // Sync GPS active state if LiveNavigationPanel turns on live GPS externally
  useEffect(() => {
    if (liveGps && !liveGps.isSimulated) {
      setGpsStatus('active');
      setGpsError(null);
      if (liveMatch) {
        setRouteProgress(liveMatch.progressRatio);
      }
    } else if (!gpsEnabled) {
      setGpsStatus((prev) => (prev === 'active' || prev === 'locating' ? 'idle' : prev));
    }
  }, [liveGps, liveMatch, gpsEnabled]);

  const stopGpsWatch = useCallback(() => {
    if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    setGpsEnabled(false);
    setGpsStatus('idle');
    setGpsError(null);
    onGpsUpdate(null);
  }, [onGpsUpdate]);

  const startGpsWatch = useCallback(() => {
    setGpsError(null);
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setGpsStatus('unavailable');
      setGpsError('GPS is not supported in this browser. Use the route position slider below to explore along your journey.');
      return;
    }

    if (watchIdRef.current !== null) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }

    setGpsEnabled(true);
    setGpsStatus('locating');

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const pt: LatLngPoint = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        };
        setGpsStatus('active');
        setGpsError(null);
        onGpsUpdate({
          position: pt,
          heading: Number.isFinite(pos.coords.heading) ? pos.coords.heading : null,
          speedMps: Number.isFinite(pos.coords.speed) ? pos.coords.speed : null,
          accuracyMeters: Number.isFinite(pos.coords.accuracy)
            ? Math.round(pos.coords.accuracy)
            : null,
          isSimulated: false,
        });
      },
      (err) => {
        if (err.code === 1) {
          setGpsStatus('denied');
          setGpsError('Location permission denied. Allow location access for live road tracking, or drag the route position slider to explore upcoming stops.');
        } else {
          setGpsStatus('unavailable');
          setGpsError('Could not lock onto GPS signal right now. Using your planned route position instead.');
        }
        setGpsEnabled(false);
        if (watchIdRef.current !== null) {
          navigator.geolocation.clearWatch(watchIdRef.current);
          watchIdRef.current = null;
        }
      },
      {
        enableHighAccuracy: true,
        maximumAge: 5000,
        timeout: 15000,
      }
    );
  }, [onGpsUpdate]);

  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && typeof navigator !== 'undefined' && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  // Reverse-geocode the active anchor into a human-readable city/state label
  useEffect(() => {
    const pt = anchorInfo.point;
    if (!pt || !geocodingLib) return;

    const last = lastGeocodeAnchorRef.current;
    if (last && haversineKm(last, pt) < GEOCODE_MOVE_THRESHOLD_KM) {
      return;
    }

    const cacheKey = `${pt.lat.toFixed(1)},${pt.lng.toFixed(1)}`;
    const cached = geocodeCacheRef.current.get(cacheKey);
    if (cached) {
      lastGeocodeAnchorRef.current = pt;
      setAreaLabel(cached);
      return;
    }

    let cancelled = false;
    lastGeocodeAnchorRef.current = pt;
    const geocoder = new geocodingLib.Geocoder();
    geocoder
      .geocode({ location: pt })
      .then((res) => {
        if (cancelled) return;
        const comps = res.results?.[0]?.address_components ?? [];
        const locality =
          comps.find((c) => c.types.includes('locality'))?.long_name ??
          comps.find((c) => c.types.includes('administrative_area_level_2'))?.long_name ??
          comps.find((c) => c.types.includes('administrative_area_level_3'))?.long_name;
        const state = comps.find((c) =>
          c.types.includes('administrative_area_level_1')
        )?.long_name;
        const label =
          locality && state
            ? `${locality}, ${state}`
            : state || locality || res.results?.[0]?.formatted_address || null;
        if (label) {
          geocodeCacheRef.current.set(cacheKey, label);
          setAreaLabel(label);
        }
      })
      .catch(() => {
        // Silent fallback when reverse geocoding is unavailable
      });

    return () => {
      cancelled = true;
    };
  }, [anchorInfo.point?.lat, anchorInfo.point?.lng, geocodingLib]);

  const fetchDiscovery = useCallback(
    async (options?: { force?: boolean; anchorOverride?: LatLngPoint }) => {
      const anchor = options?.anchorOverride ?? anchorInfo.point;
      if (!placesLib) return;

      if (!anchor) {
        setError('Add a starting point and destination (or enable Live GPS) to discover stops near you.');
        setResults([]);
        onResultsChange([]);
        return;
      }

      const catConfig = CATEGORIES.find((c) => c.key === category) ?? CATEGORIES[0];
      const keyword = activeKeyword.trim();
      const paramsKey = `${category}::${fuelSubFilter}::${radiusKm}::${openNowOnly ? 1 : 0}::${keyword}`;

      // Check meaningful movement threshold when auto-refreshing
      if (!options?.force && lastFetchParamsKeyRef.current === paramsKey) {
        const prevAnchor = lastFetchAnchorRef.current;
        const moveThresholdKm = Math.max(3, Math.round(radiusKm * 0.25));
        const elapsed = Date.now() - lastFetchTimeRef.current;
        if (prevAnchor && haversineKm(prevAnchor, anchor) < moveThresholdKm) {
          return;
        }
        if (elapsed < MIN_REFRESH_INTERVAL_MS) {
          return;
        }
      }

      const gridKey = `${anchor.lat.toFixed(2)},${anchor.lng.toFixed(2)}::${paramsKey}`;
      const cached = !options?.force ? discoveryCacheRef.current.get(gridKey) : undefined;
      if (cached) {
        lastFetchAnchorRef.current = anchor;
        lastFetchParamsKeyRef.current = paramsKey;
        lastFetchTimeRef.current = Date.now();
        setLastSearchAnchor(anchor);
        setResults(cached);
        setError(null);
        setLastUpdatedLabel('Updated just now');
        return;
      }

      const seq = ++requestSeqRef.current;
      setLoading(true);
      setError(null);

      try {
        // Compute sample points: always include current anchor; when route has geometry
        // and radius is large (>= 50km), also include a lookahead point slightly ahead along the road.
        const samplePoints: LatLngPoint[] = [anchor];
        if (effectivePath.length >= 2 && radiusKm >= 50 && anchorInfo.progressRatio < 0.95) {
          const aheadRatio = Math.min(1, anchorInfo.progressRatio + 0.08);
          const aheadPt = getPointAtProgress(effectivePath, aheadRatio);
          if (aheadPt && haversineKm(anchor, aheadPt) >= 12) {
            samplePoints.push(aheadPt);
          }
        }

        const seen = new Set<string>();
        const aggregated: DiscoveredPlacePreview[] = [];

        const useTextMode = Boolean(keyword) || catConfig.mode === 'text';

        // Strict circle cap for Places searchNearby is 50,000 meters
        const nearbyRadiusMeters = Math.min(50000, Math.max(1000, radiusKm * 1000));
        const anchorProgress = anchorInfo.progressRatio;

        let activeTypes = catConfig.primaryTypes ?? [];
        if (!keyword && category === 'fuel_rest') {
          if (fuelSubFilter === 'fuel') activeTypes = ['gas_station'];
          else if (fuelSubFilter === 'ev') activeTypes = ['electric_vehicle_charging_station'];
          else if (fuelSubFilter === 'rest') activeTypes = ['rest_stop', 'gas_station'];
        }

        const searchPromises = samplePoints.map(async (centerPt) => {
          if (useTextMode) {
            const textQuery = keyword || catConfig.textQuery || 'tourist attraction';
            const bounds = circleToBoundsLiteral(centerPt, radiusKm);
            const { places } = await placesLib.Place.searchByText({
              textQuery,
              fields: PLACE_FIELDS,
              locationRestriction: bounds,
              isOpenNow: openNowOnly ? true : undefined,
              maxResultCount: 14,
              internalUsageAttributionIds: ['gmp_mcp_codeassist_v1_aistudio'],
            });
            return places ?? [];
          }

          const { places } = await placesLib.Place.searchNearby({
            fields: PLACE_FIELDS,
            includedPrimaryTypes: activeTypes,
            locationRestriction: {
              center: centerPt,
              radius: nearbyRadiusMeters,
            },
            rankPreference:
              category === 'fuel_rest'
                ? placesLib.SearchNearbyRankPreference.DISTANCE
                : placesLib.SearchNearbyRankPreference.POPULARITY,
            maxResultCount: 16,
            internalUsageAttributionIds: ['gmp_mcp_codeassist_v1_aistudio'],
          });
          return places ?? [];
        });

        const batches = await Promise.all(searchPromises);
        if (requestSeqRef.current !== seq) return;

        for (const batch of batches) {
          for (const place of batch) {
            if (!place.id || seen.has(place.id) || !place.location) continue;
            seen.add(place.id);
            primePlaceDetailsCache(place);

            const loc: LatLngPoint = {
              lat: place.location.lat(),
              lng: place.location.lng(),
            };
            const distFromUserKm = Math.round(haversineKm(anchor, loc) * 10) / 10;

            // Keep results strictly inside chosen radius (+ small 15% buffer for lookahead)
            if (distFromUserKm > radiusKm * 1.15 && samplePoints.length === 1) {
              continue;
            }

            let isOpenNow: boolean | null = null;
            if (place.regularOpeningHours && typeof place.isOpen === 'function') {
              try {
                const openResult = await place.isOpen();
                if (typeof openResult === 'boolean') isOpenNow = openResult;
              } catch {
                isOpenNow = null;
              }
            }

            if (openNowOnly && isOpenNow === false) {
              continue;
            }

            const offRouteKm =
              effectivePath.length >= 2 ? minDistanceToPathKm(loc, effectivePath) : null;
            const detourInfo = estimateExtraDetour(offRouteKm, travelMode);
            const pathMatch =
              effectivePath.length >= 2 ? findNearestPointOnPath(loc, effectivePath) : null;
            const placeProgress = pathMatch?.progressRatio ?? anchorProgress;
            const isAhead =
              effectivePath.length >= 2
                ? placeProgress >= Math.max(0, anchorProgress - 0.015)
                : null;
            const suggestedDay = suggestBestDayForProgress(placeProgress, totalDays);

            const firstPhoto = place.photos?.[0];

            aggregated.push({
              placeId: place.id,
              name: place.displayName || 'Unnamed place',
              subtitle: place.formattedAddress ?? undefined,
              location: loc,
              rating: place.rating ?? undefined,
              userRatingCount: place.userRatingCount ?? undefined,
              category: place.primaryTypeDisplayName ?? undefined,
              detourKm: offRouteKm,
              distanceFromUserKm: distFromUserKm,
              extraDetourKm: detourInfo?.detourKm ?? null,
              extraDetourMinutes: detourInfo?.extraMinutes ?? null,
              isOpenNow,
              isAhead,
              progressRatio: placeProgress,
              suggestedDay,
              googleMapsURI: place.googleMapsURI ?? undefined,
              photo: firstPhoto
                ? {
                    uri: firstPhoto.getURI({ maxWidth: 640, maxHeight: 400 }),
                    attributions: (firstPhoto.authorAttributions ?? []).map((a) => ({
                      displayName: a.displayName || 'Google Maps contributor',
                      uri: a.uri || undefined,
                    })),
                  }
                : null,
            });
          }
        }

        if (requestSeqRef.current !== seq) return;

        discoveryCacheRef.current.set(gridKey, aggregated);
        lastFetchAnchorRef.current = anchor;
        lastFetchParamsKeyRef.current = paramsKey;
        lastFetchTimeRef.current = Date.now();
        setLastSearchAnchor(anchor);
        setResults(aggregated);
        setLastUpdatedLabel(
          new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
        );

        if (aggregated.length === 0) {
          setError(
            openNowOnly
              ? 'No places open right now in this area. Try disabling "Open now" or widening the radius.'
              : 'No matching places found in this radius. Try increasing the radius or another category.'
          );
        }
      } catch (err) {
        if (requestSeqRef.current !== seq) return;
        if (isQuotaError(err)) {
          window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
          setError('Places quota limit reached briefly. Please try again in a moment.');
        } else {
          setError('Could not load nearby recommendations right now. Please retry.');
        }
        console.warn('LiveStopDiscovery failed:', err);
      } finally {
        if (requestSeqRef.current === seq) {
          setLoading(false);
        }
      }
    },
    [
      placesLib,
      anchorInfo.point,
      anchorInfo.progressRatio,
      category,
      fuelSubFilter,
      radiusKm,
      openNowOnly,
      activeKeyword,
      effectivePath,
      travelMode,
      totalDays,
      onResultsChange,
    ]
  );

  // Automatically fetch/refresh when anchor moves meaningfully OR category/filter/radius changes
  useEffect(() => {
    if (!placesLib || !anchorInfo.point) return;

    const timer = window.setTimeout(() => {
      void fetchDiscovery();
    }, 320);

    return () => window.clearTimeout(timer);
  }, [
    placesLib,
    anchorInfo.point?.lat,
    anchorInfo.point?.lng,
    category,
    fuelSubFilter,
    radiusKm,
    openNowOnly,
    activeKeyword,
    fetchDiscovery,
  ]);

  // Apply local smart filtering & sorting (instant, zero extra API calls!)
  const displayedPlaces = useMemo(() => {
    const corridorCapKm = Math.max(8, Math.round(radiusKm * 0.45));
    let filtered = results;

    if (alongRouteOnly && effectivePath.length >= 2) {
      const corridorHits = results.filter(
        (p) => p.detourKm == null || p.detourKm <= corridorCapKm
      );
      if (corridorHits.length > 0) {
        filtered = corridorHits;
      }
    }

    const scorePlace = (p: DiscoveredPlacePreview): number => {
      const dist = p.distanceFromUserKm ?? 50;
      const detour = p.detourKm ?? dist;
      const rating = p.rating ?? 3.8;
      const pop = Math.log10((p.userRatingCount ?? 10) + 1);
      const aheadBonus = p.isAhead === false ? -22 : 12;
      const openBonus = p.isOpenNow === true ? 6 : p.isOpenNow === false ? -10 : 0;

      if (category === 'fuel_rest') {
        return -detour * 3.2 - dist * 1.4 + rating * 3 + openBonus + aheadBonus * 0.6;
      }
      return -detour * 2.1 - dist * 0.4 + rating * 10 + pop * 6 + aheadBonus + openBonus;
    };

    const sorted = [...filtered].sort((a, b) => {
      if (sortMode === 'nearest') {
        return (a.distanceFromUserKm ?? 999) - (b.distanceFromUserKm ?? 999);
      }
      if (sortMode === 'rating') {
        const diff = (b.rating ?? 0) - (a.rating ?? 0);
        if (Math.abs(diff) > 0.05) return diff;
        return (b.userRatingCount ?? 0) - (a.userRatingCount ?? 0);
      }
      if (sortMode === 'detour') {
        return (a.detourKm ?? 999) - (b.detourKm ?? 999);
      }
      return scorePlace(b) - scorePlace(a);
    });

    return sorted.slice(0, 12);
  }, [results, alongRouteOnly, effectivePath.length, radiusKm, sortMode, category]);

  // Sync filtered pins onto the interactive map
  useEffect(() => {
    onResultsChange(displayedPlaces);
  }, [displayedPlaces, onResultsChange]);

  const handleAdd = (dp: DiscoveredPlacePreview) => {
    const dayToUse =
      selectedDayOverride === 'auto'
        ? dp.suggestedDay ?? autoSuggestedDay
        : selectedDayOverride;
    onAddStop(dp, dayToUse);
  };

  const progressPct = Math.round(anchorInfo.progressRatio * 100);
  const movedSinceLastKm =
    anchorInfo.point && lastSearchAnchor
      ? Math.round(haversineKm(lastSearchAnchor, anchorInfo.point) * 10) / 10
      : 0;

  return (
    <section className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
      {/* Header + Live Anchor Control */}
      <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-lg font-bold text-slate-900 flex items-center gap-2">
              <Compass className="w-5 h-5 text-teal-700" />
              Live stops along your route
            </h3>
            {anchorInfo.source === 'gps' && (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-medium text-emerald-700">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
                Live GPS active
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500">
            {anchorInfo.point ? (
              <>
                Showing live places around{' '}
                <span className="font-semibold text-slate-800">
                  {areaLabel || `${anchorInfo.point.lat.toFixed(2)}, ${anchorInfo.point.lng.toFixed(2)}`}
                </span>
                {effectivePath.length >= 2 && (
                  <span className="text-slate-400"> · {progressPct}% along route</span>
                )}
                {lastUpdatedLabel && (
                  <span className="text-slate-400"> · Updated {lastUpdatedLabel}</span>
                )}
                {movedSinceLastKm >= 1 && (
                  <span className="text-teal-700"> · +{movedSinceLastKm} km moved</span>
                )}
              </>
            ) : (
              'Add a starting point and destination above, or enable Live GPS to discover real places around you.'
            )}
          </p>
        </div>

        {/* Location Controls */}
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {gpsStatus === 'active' || gpsStatus === 'locating' ? (
            <button
              type="button"
              onClick={stopGpsWatch}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-emerald-700 hover:bg-emerald-800 text-white rounded-lg cursor-pointer whitespace-nowrap"
            >
              <LocateFixed className="w-3.5 h-3.5" />
              {gpsStatus === 'locating' ? 'Locating GPS…' : 'Tracking live GPS'}
            </button>
          ) : (
            <button
              type="button"
              onClick={startGpsWatch}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium bg-slate-900 hover:bg-slate-800 text-white rounded-lg cursor-pointer whitespace-nowrap"
            >
              <Navigation className="w-3.5 h-3.5" />
              Use live GPS
            </button>
          )}

          <button
            type="button"
            disabled={loading || !anchorInfo.point}
            onClick={() => void fetchDiscovery({ force: true })}
            title="Refresh recommendations for current location"
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 rounded-lg cursor-pointer disabled:opacity-50 whitespace-nowrap"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </div>
      </div>

      {/* Permission / GPS notice */}
      {gpsError && (
        <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3.5 py-2.5">
          {gpsError}
        </div>
      )}

      {/* Route Position Scrubber (when GPS is not actively overriding) */}
      {effectivePath.length >= 2 && anchorInfo.source !== 'gps' && (
        <div className="bg-slate-50 border border-slate-200 rounded-xl px-4 py-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-medium text-slate-700 flex items-center gap-1.5">
              <Route className="w-3.5 h-3.5 text-teal-700" />
              Explore position along route
              <span className="font-mono text-slate-500 tabular-nums">({progressPct}%)</span>
            </span>
            <div className="flex items-center gap-3 text-[11px] text-slate-500 truncate max-w-md">
              <span className="truncate">{orderedStops[0]?.name || 'Start'}</span>
              <span className="text-slate-300">→</span>
              <span className="truncate">
                {orderedStops[orderedStops.length - 1]?.name || 'Destination'}
              </span>
            </div>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            step={2}
            value={Math.round(routeProgress * 100)}
            aria-label="Position along planned route"
            onChange={(e) => {
              const ratio = Number(e.target.value) / 100;
              setRouteProgress(ratio);
            }}
            className="w-full accent-teal-700 cursor-pointer h-1.5"
          />
          <p className="text-[11px] text-slate-500">
            Slide anywhere along your trip to see attractions, viewpoints, food, stays, and fuel stops as if you were driving through that region. Or turn on <strong>Use live GPS</strong> to update automatically on the road.
          </p>
        </div>
      )}

      {/* Categories & Custom Keyword Search */}
      <div className="flex flex-col xl:flex-row gap-3">
        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((cat) => {
            const isActive = category === cat.key && !activeKeyword;
            return (
              <button
                key={cat.key}
                type="button"
                onClick={() => {
                  setCategory(cat.key);
                  setActiveKeyword('');
                  setCustomQuery('');
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                  isActive
                    ? 'bg-teal-700 text-white border-teal-700'
                    : 'bg-white text-slate-700 border-slate-200 hover:border-slate-300 hover:bg-slate-50'
                }`}
              >
                {cat.icon}
                {cat.label}
              </button>
            );
          })}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            setActiveKeyword(customQuery.trim());
          }}
          className="flex gap-2 flex-1 xl:max-w-sm xl:ml-auto"
        >
          <input
            type="text"
            value={customQuery}
            onChange={(e) => setCustomQuery(e.target.value)}
            placeholder="Search waterfalls, biryani, EV, temples…"
            className="flex-1 h-9 px-3 bg-white border border-slate-200 rounded-lg text-xs text-slate-900 focus:outline-none focus:border-teal-600"
          />
          <button
            type="submit"
            disabled={loading || !anchorInfo.point}
            className="inline-flex items-center gap-1.5 px-3.5 h-9 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-lg cursor-pointer shrink-0 disabled:opacity-50"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Search
          </button>
        </form>
      </div>

      {/* Fuel & Rest Sub-Filter */}
      {category === 'fuel_rest' && !activeKeyword && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-500">Show:</span>
          {(
            [
              { key: 'all', label: 'All stops', icon: <Fuel className="w-3 h-3" /> },
              { key: 'fuel', label: 'Petrol / diesel', icon: <Fuel className="w-3 h-3" /> },
              { key: 'ev', label: 'EV charging', icon: <Zap className="w-3 h-3" /> },
              { key: 'rest', label: 'Rest areas', icon: <Clock className="w-3 h-3" /> },
            ] as Array<{ key: FuelSubFilter; label: string; icon: React.ReactNode }>
          ).map((sub) => (
            <button
              key={sub.key}
              type="button"
              onClick={() => setFuelSubFilter(sub.key)}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border cursor-pointer ${
                fuelSubFilter === sub.key
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-slate-50 text-slate-600 border-slate-200 hover:bg-slate-100'
              }`}
            >
              {sub.icon}
              {sub.label}
            </button>
          ))}
        </div>
      )}

      {/* Smart Filters Bar: Radius, Open Now, Along Route, Sort, Target Day */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5 pt-2 border-t border-slate-100 text-xs">
        <div className="flex items-center gap-1.5">
          <span className="text-slate-500">Radius:</span>
          <select
            value={radiusKm}
            onChange={(e) => setRadiusKm(Number(e.target.value))}
            aria-label="Search radius"
            className="h-8 px-2 bg-slate-50 border border-slate-200 rounded-md font-mono text-xs text-slate-900 focus:outline-none focus:border-teal-600"
          >
            {RADIUS_OPTIONS.map((r) => (
              <option key={r} value={r}>
                {r} km
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-center gap-1.5">
          <span className="text-slate-500">Sort:</span>
          <select
            value={sortMode}
            onChange={(e) => setSortMode(e.target.value as SortMode)}
            aria-label="Sort recommendations"
            className="h-8 px-2 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-900 focus:outline-none focus:border-teal-600"
          >
            <option value="smart">Best along route</option>
            <option value="nearest">Nearest to me</option>
            <option value="rating">Highest rated</option>
            <option value="detour">Lowest detour</option>
          </select>
        </div>

        <div className="flex items-center gap-1.5">
          <span className="text-slate-500">Add to:</span>
          <select
            value={selectedDayOverride}
            onChange={(e) =>
              setSelectedDayOverride(
                e.target.value === 'auto' ? 'auto' : Number(e.target.value)
              )
            }
            aria-label="Target trip day"
            className="h-8 px-2 bg-slate-50 border border-slate-200 rounded-md text-xs text-slate-900 focus:outline-none focus:border-teal-600"
          >
            <option value="auto">Auto (Day {autoSuggestedDay})</option>
            {Array.from({ length: totalDays }, (_, i) => i + 1).map((d) => (
              <option key={d} value={d}>
                Day {d}
              </option>
            ))}
          </select>
        </div>

        <label className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={openNowOnly}
            onChange={(e) => setOpenNowOnly(e.target.checked)}
            className="accent-teal-700 rounded cursor-pointer"
          />
          Open now
        </label>

        {effectivePath.length >= 2 && (
          <label className="inline-flex items-center gap-1.5 text-slate-700 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={alongRouteOnly}
              onChange={(e) => setAlongRouteOnly(e.target.checked)}
              className="accent-teal-700 rounded cursor-pointer"
            />
            Along route only
          </label>
        )}

        {activeKeyword && (
          <button
            type="button"
            onClick={() => {
              setActiveKeyword('');
              setCustomQuery('');
            }}
            className="text-teal-700 hover:underline font-medium cursor-pointer ml-auto"
          >
            Clear "{activeKeyword}"
          </button>
        )}
      </div>

      {/* Status / Error */}
      {error && (
        <div className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3.5 py-2.5 flex items-center justify-between gap-3">
          <span>{error}</span>
          {anchorInfo.point && (
            <button
              type="button"
              onClick={() => void fetchDiscovery({ force: true })}
              className="text-teal-700 font-semibold hover:underline shrink-0 cursor-pointer"
            >
              Retry
            </button>
          )}
        </div>
      )}

      {/* Results Grid */}
      {loading && displayedPlaces.length === 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="h-64 rounded-xl border border-slate-200 bg-slate-50 animate-pulse"
            />
          ))}
        </div>
      ) : displayedPlaces.length > 0 ? (
        <div className="relative">
          {loading && (
            <div className="mb-3 inline-flex items-center gap-2 text-xs text-teal-700">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Updating recommendations for your location…
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {displayedPlaces.map((dp) => {
              const alreadyAdded = existingPlaceIds.has(dp.placeId);
              const targetDay =
                selectedDayOverride === 'auto'
                  ? dp.suggestedDay ?? autoSuggestedDay
                  : selectedDayOverride;

              return (
                <article
                  key={dp.placeId}
                  className="group bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col hover:border-slate-300 transition-colors"
                >
                  <PlacePhotoFrame
                    photo={dp.photo}
                    alt={dp.name}
                    fallbackTitle={dp.name}
                    aspectClass="aspect-[16/10]"
                  />
                  <div className="p-3.5 flex flex-col flex-1 gap-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <h4 className="text-sm font-semibold text-slate-900 line-clamp-1">
                        {dp.name}
                      </h4>
                      {dp.rating != null && (
                        <span className="inline-flex items-center gap-0.5 text-xs font-medium text-slate-800 tabular-nums shrink-0">
                          <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
                          {dp.rating.toFixed(1)}
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500">
                      <span className="truncate max-w-[70%]">
                        {dp.category || 'Point of interest'}
                      </span>
                      {dp.isOpenNow != null && (
                        <span
                          className={`text-[11px] font-medium ${
                            dp.isOpenNow ? 'text-emerald-700' : 'text-rose-600'
                          }`}
                        >
                          {dp.isOpenNow ? 'Open now' : 'Closed'}
                        </span>
                      )}
                    </div>

                    {/* Real-time distance & detour breakdown */}
                    <div className="text-[11px] font-mono text-slate-600 tabular-nums space-y-0.5 pt-0.5">
                      <p className="flex items-center justify-between gap-2">
                        <span>
                          {dp.distanceFromUserKm != null
                            ? `${dp.distanceFromUserKm} km away`
                            : 'Nearby'}
                        </span>
                        {dp.isAhead != null && (
                          <span
                            className={`text-[11px] font-sans font-medium ${
                              dp.isAhead ? 'text-teal-700' : 'text-slate-400'
                            }`}
                          >
                            {dp.isAhead ? 'Ahead' : 'Passed'}
                          </span>
                        )}
                      </p>
                      {dp.detourKm != null && (
                        <p className="text-slate-500">
                          {dp.extraDetourMinutes === 0
                            ? 'Right on route'
                            : `${dp.detourKm} km off route · +${dp.extraDetourMinutes ?? 1} min detour`}
                        </p>
                      )}
                    </div>

                    <div className="mt-auto pt-2.5 flex items-center justify-between gap-2 border-t border-slate-100">
                      <button
                        type="button"
                        disabled={alreadyAdded}
                        onClick={() => handleAdd(dp)}
                        className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                          alreadyAdded
                            ? 'bg-slate-100 text-slate-500 cursor-default'
                            : 'bg-teal-700 text-white hover:bg-teal-800'
                        }`}
                      >
                        <Plus className="w-3.5 h-3.5" />
                        {alreadyAdded ? 'Added' : `Add · Day ${targetDay}`}
                      </button>

                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => onFocusOnMap(dp)}
                          title="Show on map"
                          className="text-[11px] text-slate-500 hover:text-teal-700 inline-flex items-center gap-0.5 cursor-pointer"
                        >
                          <MapPin className="w-3 h-3" />
                          Map
                        </button>
                        {dp.googleMapsURI && (
                          <a
                            href={dp.googleMapsURI}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[11px] text-slate-500 hover:text-teal-700 inline-flex items-center gap-0.5"
                          >
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        )}
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      ) : !error ? (
        <div className="py-10 text-center text-sm text-slate-500 border border-dashed border-slate-200 rounded-xl">
          Enter a starting point and destination above — or click <strong>Use live GPS</strong> — to discover real, location-aware stops along your route.
        </div>
      ) : null}
    </section>
  );
}
