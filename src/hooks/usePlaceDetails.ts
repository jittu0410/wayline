import { useEffect, useState } from 'react';
import { useMapsLibrary } from '@vis.gl/react-google-maps';
import type { LivePlaceDetails, LivePhotoItem } from '../types/trip';
import { isQuotaError } from '../utils/geo';

// Session-only in-memory cache (never written to localStorage — ToS compliant)
const memoryCache: Record<string, LivePlaceDetails> = {};
const inflight: Record<string, Promise<LivePlaceDetails | null> | undefined> = {};
const failedIds: Record<string, boolean> = {};
const subscribers = new Map<string, Set<(details: LivePlaceDetails | null) => void>>();

// Shared session-level circuit breaker when daily GetPlaceRequest quota is exhausted
let getPlaceQuotaExhausted = false;
let quotaBannerDispatched = false;

export function isGetPlaceQuotaExhausted(): boolean {
  return getPlaceQuotaExhausted;
}

export function markGetPlaceQuotaExhausted(err?: unknown): void {
  const alreadyMarked = getPlaceQuotaExhausted;
  getPlaceQuotaExhausted = true;
  if (!quotaBannerDispatched) {
    quotaBannerDispatched = true;
    window.dispatchEvent(new CustomEvent('gmp-quota-exceeded'));
  }
  if (!alreadyMarked && err !== undefined) {
    console.warn('Places GetPlace quota reached for this session; pausing further place detail lookups.', err);
  }
}

function notifySubscribers(placeId: string, details: LivePlaceDetails | null): void {
  const listeners = subscribers.get(placeId);
  if (!listeners) return;
  listeners.forEach((fn) => fn(details));
}

function extractPhotos(
  photos: google.maps.places.Photo[] | undefined,
  maxPhotos = 6
): LivePhotoItem[] {
  if (!photos || photos.length === 0) return [];
  return photos.slice(0, maxPhotos).map((p) => ({
    uri: p.getURI({ maxWidth: 960, maxHeight: 640 }),
    attributions: (p.authorAttributions ?? []).map((a) => ({
      displayName: a.displayName || 'Google Maps contributor',
      uri: a.uri || undefined,
    })),
  }));
}

const PLACE_DETAIL_FIELDS = [
  'id',
  'displayName',
  'formattedAddress',
  'location',
  'rating',
  'userRatingCount',
  'priceLevel',
  'googleMapsURI',
  'websiteURI',
  'nationalPhoneNumber',
  'regularOpeningHours',
  'primaryTypeDisplayName',
  'photos',
];

export async function fetchPlaceDetailsFromObject(
  place: google.maps.places.Place,
  fallbackId?: string
): Promise<LivePlaceDetails | null> {
  const key = place.id || fallbackId || '';
  if (key && memoryCache[key]) return memoryCache[key];
  if ((key && failedIds[key]) || getPlaceQuotaExhausted) return null;
  if (key && inflight[key]) return inflight[key]!;

  const promise = (async () => {
    try {
      await place.fetchFields({ fields: PLACE_DETAIL_FIELDS });
      const primed = primePlaceDetailsCache(place);
      if (key && !place.id && primed) {
        memoryCache[key] = primed;
        notifySubscribers(key, primed);
      }
      return primed;
    } catch (err) {
      if (key) failedIds[key] = true;
      if (isQuotaError(err)) {
        markGetPlaceQuotaExhausted(err);
      } else {
        console.warn('Could not load live place details:', err);
      }
      if (key) notifySubscribers(key, null);
      return null;
    } finally {
      if (key) delete inflight[key];
    }
  })();

  if (key) {
    inflight[key] = promise;
  }
  return promise;
}

export async function fetchLivePlaceDetails(
  placesLib: google.maps.PlacesLibrary,
  placeId: string,
  maxPhotos = 6
): Promise<LivePlaceDetails | null> {
  if (!placeId) return null;
  if (memoryCache[placeId]) return memoryCache[placeId];
  if (failedIds[placeId] || getPlaceQuotaExhausted) return null;
  if (inflight[placeId]) return inflight[placeId]!;

  const promise = (async () => {
    try {
      const place = new placesLib.Place({ id: placeId });
      await place.fetchFields({ fields: PLACE_DETAIL_FIELDS });

      const details: LivePlaceDetails = {
        placeId,
        displayName: place.displayName ?? undefined,
        formattedAddress: place.formattedAddress ?? undefined,
        rating: place.rating ?? undefined,
        userRatingCount: place.userRatingCount ?? undefined,
        priceLevel: place.priceLevel ?? undefined,
        googleMapsURI: place.googleMapsURI ?? undefined,
        websiteURI: place.websiteURI ?? undefined,
        nationalPhoneNumber: place.nationalPhoneNumber ?? undefined,
        weekdayDescriptions: place.regularOpeningHours?.weekdayDescriptions ?? undefined,
        primaryTypeDisplayName: place.primaryTypeDisplayName ?? undefined,
        location: place.location
          ? { lat: place.location.lat(), lng: place.location.lng() }
          : undefined,
        photos: extractPhotos(place.photos, maxPhotos),
        fetchedAt: Date.now(),
      };

      memoryCache[placeId] = details;
      notifySubscribers(placeId, details);
      return details;
    } catch (err) {
      failedIds[placeId] = true;
      if (isQuotaError(err)) {
        markGetPlaceQuotaExhausted(err);
      } else {
        console.warn('Could not load live place details:', err);
      }
      notifySubscribers(placeId, null);
      return null;
    } finally {
      delete inflight[placeId];
    }
  })();

  inflight[placeId] = promise;
  return promise;
}

export function primePlaceDetailsCache(place: google.maps.places.Place): LivePlaceDetails | null {
  if (!place.id) return null;
  const existing = memoryCache[place.id];
  const incomingPhotos = extractPhotos(place.photos, 6);

  const merged: LivePlaceDetails = {
    placeId: place.id,
    displayName: place.displayName ?? existing?.displayName,
    formattedAddress: place.formattedAddress ?? existing?.formattedAddress,
    rating: place.rating ?? existing?.rating,
    userRatingCount: place.userRatingCount ?? existing?.userRatingCount,
    priceLevel: place.priceLevel ?? existing?.priceLevel,
    googleMapsURI: place.googleMapsURI ?? existing?.googleMapsURI,
    websiteURI: place.websiteURI ?? existing?.websiteURI,
    nationalPhoneNumber: place.nationalPhoneNumber ?? existing?.nationalPhoneNumber,
    weekdayDescriptions:
      place.regularOpeningHours?.weekdayDescriptions ?? existing?.weekdayDescriptions,
    primaryTypeDisplayName:
      place.primaryTypeDisplayName ?? existing?.primaryTypeDisplayName,
    location: place.location
      ? { lat: place.location.lat(), lng: place.location.lng() }
      : existing?.location,
    photos: incomingPhotos.length > 0 ? incomingPhotos : existing?.photos ?? [],
    fetchedAt: Date.now(),
  };
  memoryCache[place.id] = merged;
  notifySubscribers(place.id, merged);
  return merged;
}

export function usePlaceDetails(placeId?: string): {
  details: LivePlaceDetails | null;
  isLoading: boolean;
} {
  const placesLib = useMapsLibrary('places');
  const [details, setDetails] = useState<LivePlaceDetails | null>(
    placeId ? memoryCache[placeId] ?? null : null
  );
  const [isLoading, setIsLoading] = useState<boolean>(
    Boolean(
      placeId &&
        !memoryCache[placeId] &&
        !failedIds[placeId] &&
        !getPlaceQuotaExhausted
    )
  );

  useEffect(() => {
    if (!placeId) {
      setDetails(null);
      setIsLoading(false);
      return;
    }

    // Subscribe to cache updates (e.g., primed in background by PlaceSearchInput or LiveStopDiscovery)
    const listener = (updated: LivePlaceDetails | null) => {
      setDetails(updated);
      setIsLoading(false);
    };
    let setForId = subscribers.get(placeId);
    if (!setForId) {
      setForId = new Set();
      subscribers.set(placeId, setForId);
    }
    setForId.add(listener);

    if (memoryCache[placeId]) {
      setDetails(memoryCache[placeId]);
      setIsLoading(false);
      return () => {
        setForId?.delete(listener);
      };
    }

    if (!placesLib || failedIds[placeId] || getPlaceQuotaExhausted) {
      setIsLoading(false);
      return () => {
        setForId?.delete(listener);
      };
    }

    let cancelled = false;
    setIsLoading(true);
    fetchLivePlaceDetails(placesLib, placeId).then((res) => {
      if (cancelled) return;
      setDetails(res);
      setIsLoading(false);
    });

    return () => {
      cancelled = true;
      setForId?.delete(listener);
    };
  }, [placesLib, placeId]);

  return { details, isLoading };
}
