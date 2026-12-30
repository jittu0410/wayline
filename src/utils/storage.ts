import { TRAVELLER_COLORS, type Trip } from '../types/trip';

const STORAGE_KEY = 'wayline_trips_v1';
const ACTIVE_KEY = 'wayline_active_trip_id_v1';

export function uid(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 10)
      : Math.random().toString(36).slice(2, 12);
  return `${prefix}_${rand}`;
}

export function todayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function loadTrips(): Trip[] {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isValidTrip);
  } catch {
    return [];
  }
}

export function saveTrips(trips: Trip[]): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trips));
  } catch {
    // Ignore storage quota errors silently
  }
}

export function loadActiveTripId(): string | null {
  try {
    return window.localStorage.getItem(ACTIVE_KEY);
  } catch {
    return null;
  }
}

export function saveActiveTripId(id: string | null): void {
  try {
    if (id) {
      window.localStorage.setItem(ACTIVE_KEY, id);
    } else {
      window.localStorage.removeItem(ACTIVE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

export function isValidTrip(obj: unknown): obj is Trip {
  if (!obj || typeof obj !== 'object') return false;
  const t = obj as Partial<Trip>;
  return (
    typeof t.id === 'string' &&
    typeof t.name === 'string' &&
    typeof t.totalDays === 'number' &&
    Array.isArray(t.stops) &&
    Array.isArray(t.travellers) &&
    Array.isArray(t.expenses)
  );
}

export function createBlankTrip(params: {
  name: string;
  description?: string;
  startDate: string;
  totalDays: number;
  currency: string;
  totalBudget: number;
  travellerNames: string[];
  origin?: { name: string; subtitle?: string; placeId?: string; location?: { lat: number; lng: number } };
  destination?: { name: string; subtitle?: string; placeId?: string; location?: { lat: number; lng: number } };
  waypoints?: Array<{ name: string; subtitle?: string; placeId?: string; location?: { lat: number; lng: number } }>;
}): Trip {
  const now = new Date().toISOString();
  const safeDays = Math.max(1, Math.min(60, Math.round(params.totalDays || 10)));
  const names = params.travellerNames
    .map((n) => n.trim())
    .filter(Boolean);
  const finalNames = names.length > 0 ? names : ['You'];

  const travellers = finalNames.map((name, idx) => ({
    id: uid('tr'),
    name,
    color: TRAVELLER_COLORS[idx % TRAVELLER_COLORS.length],
    role: (idx === 0 ? 'organizer' : 'member') as 'organizer' | 'member',
  }));

  const stops: Trip['stops'] = [];
  if (params.origin?.name) {
    stops.push({
      id: uid('stop'),
      kind: 'origin',
      name: params.origin.name,
      subtitle: params.origin.subtitle,
      placeId: params.origin.placeId,
      location: params.origin.location,
      day: 1,
      slot: 'morning',
      order: 0,
      status: 'planned',
      estimatedCost: 0,
      notes: 'Starting point',
    });
  }

  const mids = params.waypoints ?? [];
  mids.forEach((wp, idx) => {
    const spreadDay = Math.max(
      1,
      Math.min(
        safeDays,
        1 + Math.round(((idx + 1) / (mids.length + 1)) * (safeDays - 1))
      )
    );
    stops.push({
      id: uid('stop'),
      kind: 'waypoint',
      name: wp.name,
      subtitle: wp.subtitle,
      placeId: wp.placeId,
      location: wp.location,
      day: spreadDay,
      slot: 'afternoon',
      order: idx + 1,
      status: 'must_visit',
      estimatedCost: 0,
    });
  });

  if (params.destination?.name) {
    stops.push({
      id: uid('stop'),
      kind: 'destination',
      name: params.destination.name,
      subtitle: params.destination.subtitle,
      placeId: params.destination.placeId,
      location: params.destination.location,
      day: safeDays,
      slot: 'evening',
      order: mids.length + 1,
      status: 'must_visit',
      estimatedCost: 0,
      notes: 'Main destination',
    });
  }

  const budget = Math.max(0, params.totalBudget || 0);
  return {
    id: uid('trip'),
    name: params.name.trim() || 'Untitled Trip',
    description: params.description?.trim() || '',
    startDate: params.startDate || todayIso(),
    totalDays: safeDays,
    currency: params.currency || 'INR',
    totalBudget: budget,
    categoryBudgets: {
      transport: Math.round(budget * 0.25),
      fuel_tolls: Math.round(budget * 0.1),
      stay: Math.round(budget * 0.3),
      food: Math.round(budget * 0.2),
      activities: Math.round(budget * 0.1),
      shopping: Math.round(budget * 0.03),
      misc: Math.round(budget * 0.02),
    },
    travelMode: 'DRIVING',
    stops,
    travellers,
    expenses: [],
    settlements: [],
    polls: [],
    checklist: [
      { id: uid('chk'), label: 'Government ID / Passports', category: 'documents', scope: 'group', done: false },
      { id: uid('chk'), label: 'Phone chargers & power bank', category: 'gear', scope: 'group', assignedToId: travellers[0]?.id, done: false },
      { id: uid('chk'), label: 'First-aid kit & essential medicines', category: 'medical', scope: 'group', done: false },
      { id: uid('chk'), label: 'Booking confirmations & offline route map', category: 'bookings', scope: 'group', done: false },
    ],
    bookings: [],
    journal: [],
    activity: [
      {
        id: uid('act'),
        actor: travellers[0]?.name ?? 'Organizer',
        summary: `Created "${params.name.trim() || 'Untitled Trip'}" (${safeDays} days, ${travellers.length} traveller${travellers.length === 1 ? '' : 's'})`,
        createdAt: now,
      },
    ],
    createdAt: now,
    updatedAt: now,
  };
}
