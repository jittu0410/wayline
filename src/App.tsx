import { useEffect, useMemo, useRef, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import {
  ChevronDown,
  Flag,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { CrewTab } from './components/CrewTab';
import { ExpensesTab } from './components/ExpensesTab';
import { ItineraryTab } from './components/ItineraryTab';
import {
  PlaceSearchInput,
  type SelectedPlaceResult,
} from './components/PlaceSearchInput';
import { RoutePlannerTab } from './components/RoutePlannerTab';
import { StopDetailDrawer } from './components/StopDetailDrawer';
import { TripSetupModal } from './components/TripSetupModal';
import { VaultTab } from './components/VaultTab';
import {
  TRAVELLER_COLORS,
  type AppTab,
  type BookingDoc,
  type ChecklistItem,
  type DaySlot,
  type Expense,
  type TravelModeKey,
  type Trip,
  type TripStop,
} from './types/trip';
import {
  createBlankTrip,
  isValidTrip,
  loadActiveTripId,
  loadTrips,
  saveActiveTripId,
  saveTrips,
  todayIso,
  uid,
} from './utils/storage';

const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string) || '';
const HERO_BANNER = '/src/assets/images/wayline_horizon_banner_1798527043758.jpg';

const NAV_ITEMS: Array<{ key: AppTab; label: string }> = [
  { key: 'route', label: 'Route' },
  { key: 'itinerary', label: 'Itinerary' },
  { key: 'expenses', label: 'Expenses' },
  { key: 'crew', label: 'Crew' },
  { key: 'vault', label: 'Vault' },
];

function QuickStartLanding({
  onCreateTrip,
  onImportTrip,
  onPlaceResolved,
}: {
  onCreateTrip: (trip: Trip) => void;
  onImportTrip: (trip: Trip) => void;
  onPlaceResolved?: (place: SelectedPlaceResult) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [origin, setOrigin] = useState<SelectedPlaceResult | null>(null);
  const [destination, setDestination] = useState<SelectedPlaceResult | null>(null);
  const [waypoints, setWaypoints] = useState<SelectedPlaceResult[]>([]);
  const [daysInput, setDaysInput] = useState('10');
  const [groupSizeInput, setGroupSizeInput] = useState('4');
  const [currency, setCurrency] = useState('INR');
  const [error, setError] = useState<string | null>(null);

  const clampInt = (raw: string, min: number, max: number, fallback: number) => {
    const parsed = parseInt(raw, 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.max(min, Math.min(max, parsed));
  };

  const handleQuickCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!origin) {
      setError('Please pick a starting point from the search dropdown.');
      return;
    }
    if (!destination) {
      setError('Please pick an ending destination from the search dropdown.');
      return;
    }

    const finalDays = clampInt(daysInput, 1, 60, 10);
    const finalGroup = clampInt(groupSizeInput, 1, 50, 1);

    const travellerNames = Array.from({ length: finalGroup }, (_, i) =>
      i === 0 ? 'You' : `Traveller ${i + 1}`
    );

    const trip = createBlankTrip({
      name: `${origin.name} to ${destination.name}`,
      startDate: todayIso(),
      totalDays: finalDays,
      currency,
      totalBudget: 0,
      travellerNames,
      origin,
      destination,
      waypoints,
    });
    onCreateTrip(trip);
  };

  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (isValidTrip(parsed)) {
          onImportTrip(parsed);
        } else {
          setError('That file does not look like a valid Wayline trip backup.');
        }
      } catch {
        setError('Could not parse that JSON backup file.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-12">
      {/* Split Hero: Left Headline & Quick Google-Maps-Style Form / Right Banner */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        <div className="lg:col-span-6 flex flex-col justify-center gap-6">
          <div>
            <p className="text-xs font-medium text-teal-700 mb-2">
              Any route · Any group size · Any duration
            </p>
            <h1 className="text-4xl sm:text-5xl font-bold tracking-tight text-slate-900 leading-[1.08] [text-wrap:balance]">
              Plan the whole journey, from first stop to last bill.
            </h1>
            <p className="text-base text-slate-600 mt-4 leading-relaxed max-w-xl">
              Enter your starting point, destination, and any places to visit along the way. Wayline pulls live routes, real photos of every stop, day-by-day plans, voting polls, and smart group expense splits.
            </p>
          </div>

          <form
            onSubmit={handleQuickCreate}
            className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3.5 shadow-sm"
          >
            <PlaceSearchInput
              label="Starting point"
              placeholder="Where are you starting from?"
              value={origin?.name ?? ''}
              leftIcon={<span className="w-2.5 h-2.5 rounded-full bg-teal-700 inline-block ml-0.5" />}
              onSelect={(p) => {
                setOrigin(p);
                setError(null);
              }}
              onPlaceResolved={(resolved) => {
                setOrigin((prev) =>
                  prev && prev.placeId === resolved.placeId
                    ? { ...prev, location: resolved.location, subtitle: prev.subtitle ?? resolved.subtitle }
                    : prev
                );
                onPlaceResolved?.(resolved);
              }}
              onClear={() => setOrigin(null)}
            />

            {waypoints.length > 0 && (
              <div className="space-y-1.5 pl-3 border-l border-dashed border-slate-300">
                {waypoints.map((wp, idx) => (
                  <div
                    key={`${wp.placeId}-${idx}`}
                    className="flex items-center justify-between gap-2 px-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs"
                  >
                    <span className="truncate font-medium text-slate-800">
                      {idx + 1}. {wp.name}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setWaypoints((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <Trash2 className="w-3 h-3" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <PlaceSearchInput
              label="Add stops on the way (optional)"
              placeholder="Add cities, viewpoints, temples, cafes, or attractions…"
              clearOnSelect
              biasCenter={origin?.location ?? destination?.location ?? null}
              leftIcon={<Plus className="w-4 h-4" />}
              onSelect={(p) =>
                setWaypoints((prev) =>
                  prev.some((w) => w.placeId && p.placeId && w.placeId === p.placeId)
                    ? prev
                    : [...prev, p]
                )
              }
              onPlaceResolved={(resolved) => {
                setWaypoints((prev) =>
                  prev.map((w) =>
                    w.placeId === resolved.placeId
                      ? { ...w, location: resolved.location, subtitle: w.subtitle ?? resolved.subtitle }
                      : w
                  )
                );
                onPlaceResolved?.(resolved);
              }}
            />

            <PlaceSearchInput
              label="Ending destination"
              placeholder="Where are you heading?"
              value={destination?.name ?? ''}
              leftIcon={<Flag className="w-4 h-4 text-slate-900" />}
              onSelect={(p) => {
                setDestination(p);
                setError(null);
              }}
              onPlaceResolved={(resolved) => {
                setDestination((prev) =>
                  prev && prev.placeId === resolved.placeId
                    ? { ...prev, location: resolved.location, subtitle: prev.subtitle ?? resolved.subtitle }
                    : prev
                );
                onPlaceResolved?.(resolved);
              }}
              onClear={() => setDestination(null)}
            />

            <div className="grid grid-cols-3 gap-3 pt-1">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Days
                </label>
                <div className="flex items-center border border-slate-200 rounded-lg overflow-hidden bg-white focus-within:border-teal-600">
                  <button
                    type="button"
                    aria-label="Decrease days"
                    onClick={() =>
                      setDaysInput(String(clampInt(daysInput, 1, 60, 10) - 1 < 1 ? 1 : clampInt(daysInput, 1, 60, 10) - 1))
                    }
                    className="w-7 h-9 text-slate-500 hover:bg-slate-50 hover:text-slate-900 cursor-pointer shrink-0"
                  >
                    -
                  </button>
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    aria-label="Number of days"
                    value={daysInput}
                    placeholder="10"
                    onChange={(e) => {
                      const digits = e.target.value.replace(/\D/g, '').slice(0, 2);
                      setDaysInput(digits);
                    }}
                    onBlur={() => {
                      setDaysInput(String(clampInt(daysInput, 1, 60, 10)));
                    }}
                    className="w-full h-9 text-center text-sm font-mono tabular-nums text-slate-900 focus:outline-none min-w-0"
                  />
                  <button
                    type="button"
                    aria-label="Increase days"
                    onClick={() =>
                      setDaysInput(String(Math.min(60, clampInt(daysInput, 1, 60, 10) + 1)))
                    }
                    className="w-7 h-9 text-slate-500 hover:bg-slate-50 hover:text-slate-900 cursor-pointer shrink-0"
                  >
                    +
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Travellers
                </label>
                <div className="flex items-center border border-slate-200 rounded-lg overflow-hidden bg-white focus-within:border-teal-600">
                  <button
                    type="button"
                    aria-label="Decrease travellers"
                    onClick={() =>
                      setGroupSizeInput(String(Math.max(1, clampInt(groupSizeInput, 1, 50, 4) - 1)))
                    }
                    className="w-7 h-9 text-slate-500 hover:bg-slate-50 hover:text-slate-900 cursor-pointer shrink-0"
                  >
                    -
                  </button>
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    aria-label="Number of travellers"
                    value={groupSizeInput}
                    placeholder="4"
                    onChange={(e) => {
                      const digits = e.target.value.replace(/\D/g, '').slice(0, 2);
                      setGroupSizeInput(digits);
                    }}
                    onBlur={() => {
                      setGroupSizeInput(String(clampInt(groupSizeInput, 1, 50, 1)));
                    }}
                    className="w-full h-9 text-center text-sm font-mono tabular-nums text-slate-900 focus:outline-none min-w-0"
                  />
                  <button
                    type="button"
                    aria-label="Increase travellers"
                    onClick={() =>
                      setGroupSizeInput(String(Math.min(50, clampInt(groupSizeInput, 1, 50, 4) + 1)))
                    }
                    className="w-7 h-9 text-slate-500 hover:bg-slate-50 hover:text-slate-900 cursor-pointer shrink-0"
                  >
                    +
                  </button>
                </div>
              </div>
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Currency
                </label>
                <select
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value)}
                  className="w-full h-9 px-2 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-900 focus:outline-none focus:border-teal-600"
                >
                  <option value="INR">INR (₹)</option>
                  <option value="USD">USD ($)</option>
                  <option value="EUR">EUR (€)</option>
                  <option value="GBP">GBP (£)</option>
                  <option value="JPY">JPY (¥)</option>
                  <option value="AED">AED</option>
                  <option value="SGD">SGD</option>
                  <option value="THB">THB</option>
                </select>
              </div>
            </div>

            {error && <p className="text-xs text-rose-600">{error}</p>}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
              <button
                type="submit"
                className="flex-1 sm:flex-none px-6 py-2.5 bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap"
              >
                Start planning route
              </button>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                Import shared JSON
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="application/json"
                className="hidden"
                onChange={handleImport}
              />
            </div>
          </form>
        </div>

        <div className="lg:col-span-6 relative rounded-2xl overflow-hidden border border-slate-200 min-h-[320px] lg:min-h-[560px] bg-slate-100">
          <img
            src={HERO_BANNER}
            alt="Open scenic highway winding toward mountain ridges at sunrise"
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/75 via-slate-950/30 to-transparent p-6 text-white">
            <p className="text-sm font-medium">
              Every trip starts completely yours.
            </p>
            <p className="text-xs text-white/80 mt-1 max-w-md leading-relaxed">
              No locked city templates or fixed group limits. Add real stops along your exact route and view live photos of each destination.
            </p>
          </div>
        </div>
      </div>

      {/* Concise 3-column capability strip */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6 border-t border-slate-200 pt-8">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            01. Route-first stop discovery
          </h2>
          <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
            Discover top attractions, viewpoints, food stops, and stays along your exact corridor with live detour distances, order optimization, and real place photos.
          </p>
        </div>
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            02. Unlimited people &amp; flexible splits
          </h2>
          <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
            Split any expense equally, by exact amount, percentage, or shares across any subset of travellers—with automatic minimum-transfer debt simplification.
          </p>
        </div>
        <div>
          <h2 className="text-sm font-semibold text-slate-900">
            03. Voting, packing &amp; offline brief
          </h2>
          <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
            Let the crew vote on stop ideas, assign shared gear, save PNRs and permits, pin notes, export CSV/JSON backups, and print an offline brief for low-signal highways.
          </p>
        </div>
      </div>
    </main>
  );
}

export default function App() {
  const [trips, setTrips] = useState<Trip[]>(() => loadTrips());
  const [activeTripId, setActiveTripId] = useState<string | null>(() => {
    const saved = loadActiveTripId();
    const loaded = loadTrips();
    if (saved && loaded.some((t) => t.id === saved)) return saved;
    return loaded[0]?.id ?? null;
  });
  const [activeTab, setActiveTab] = useState<AppTab>('route');
  const [setupModalOpen, setSetupModalOpen] = useState(false);
  const [selectedStopDrawerId, setSelectedStopDrawerId] = useState<string | null>(null);
  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [switcherOpen, setSwitcherOpen] = useState(false);

  useEffect(() => {
    saveTrips(trips);
  }, [trips]);

  useEffect(() => {
    saveActiveTripId(activeTripId);
  }, [activeTripId]);

  useEffect(() => {
    const onQuota = () => setQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuota);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuota);
  }, []);

  const notify = (msg: string) => {
    setToast(msg);
    window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
    }, 2800);
  };

  const activeTrip = useMemo(
    () => trips.find((t) => t.id === activeTripId) ?? null,
    [trips, activeTripId]
  );

  const updateActiveTrip = (
    updater: (trip: Trip) => Trip,
    activitySummary?: string
  ) => {
    if (!activeTripId) return;
    setTrips((prev) =>
      prev.map((t) => {
        if (t.id !== activeTripId) return t;
        const next = updater(t);
        const now = new Date().toISOString();
        const actor = next.travellers[0]?.name ?? 'Organizer';
        const activity = activitySummary
          ? [
              { id: uid('act'), actor, summary: activitySummary, createdAt: now },
              ...next.activity,
            ].slice(0, 120)
          : next.activity;
        return { ...next, activity, updatedAt: now };
      })
    );
  };

  const handleCreateTrip = (newTrip: Trip) => {
    setTrips((prev) => [newTrip, ...prev]);
    setActiveTripId(newTrip.id);
    setActiveTab('route');
    notify(`Created "${newTrip.name}"`);
  };

  const handleImportTrip = (imported: Trip) => {
    const uniqueTrip: Trip = {
      ...imported,
      id: trips.some((t) => t.id === imported.id) ? uid('trip') : imported.id,
      updatedAt: new Date().toISOString(),
    };
    setTrips((prev) => [uniqueTrip, ...prev]);
    setActiveTripId(uniqueTrip.id);
    setActiveTab('route');
    notify(`Loaded "${uniqueTrip.name}"`);
  };

  const handleDeleteTrip = (tripId: string) => {
    const remaining = trips.filter((t) => t.id !== tripId);
    setTrips(remaining);
    setActiveTripId(remaining[0]?.id ?? null);
    setSwitcherOpen(false);
    notify('Trip removed');
  };

  // Stop mutators
  const setOrigin = (place: SelectedPlaceResult) => {
    updateActiveTrip((t) => {
      const existing = t.stops.find((s) => s.kind === 'origin');
      if (existing) {
        return {
          ...t,
          stops: t.stops.map((s) =>
            s.id === existing.id
              ? {
                  ...s,
                  name: place.name,
                  subtitle: place.subtitle,
                  placeId: place.placeId,
                  location: place.location,
                }
              : s
          ),
        };
      }
      const newStop: TripStop = {
        id: uid('stop'),
        kind: 'origin',
        name: place.name,
        subtitle: place.subtitle,
        placeId: place.placeId,
        location: place.location,
        day: 1,
        slot: 'morning',
        order: 0,
        status: 'planned',
        estimatedCost: 0,
      };
      return { ...t, stops: [newStop, ...t.stops] };
    }, `Set starting point to ${place.name}`);
  };

  const setDestination = (place: SelectedPlaceResult) => {
    updateActiveTrip((t) => {
      const existing = t.stops.find((s) => s.kind === 'destination');
      if (existing) {
        return {
          ...t,
          stops: t.stops.map((s) =>
            s.id === existing.id
              ? {
                  ...s,
                  name: place.name,
                  subtitle: place.subtitle,
                  placeId: place.placeId,
                  location: place.location,
                }
              : s
          ),
        };
      }
      const maxOrder = t.stops.reduce((m, s) => Math.max(m, s.order), 0);
      const newStop: TripStop = {
        id: uid('stop'),
        kind: 'destination',
        name: place.name,
        subtitle: place.subtitle,
        placeId: place.placeId,
        location: place.location,
        day: t.totalDays,
        slot: 'evening',
        order: maxOrder + 1,
        status: 'must_visit',
        estimatedCost: 0,
      };
      return { ...t, stops: [...t.stops, newStop] };
    }, `Set destination to ${place.name}`);
  };

  const handlePlaceResolved = (resolved: SelectedPlaceResult) => {
    if (!resolved.placeId || !resolved.location) return;
    setTrips((prev) =>
      prev.map((t) => {
        const stopNeedsUpdate = t.stops.some(
          (s) =>
            s.placeId === resolved.placeId &&
            (!s.location || (!s.subtitle && resolved.subtitle))
        );
        const pollNeedsUpdate = t.polls.some(
          (p) =>
            p.placeId === resolved.placeId &&
            (!p.location || (!p.subtitle && resolved.subtitle))
        );
        if (!stopNeedsUpdate && !pollNeedsUpdate) return t;
        return {
          ...t,
          stops: t.stops.map((s) =>
            s.placeId === resolved.placeId
              ? {
                  ...s,
                  location: resolved.location,
                  subtitle: s.subtitle ?? resolved.subtitle,
                }
              : s
          ),
          polls: t.polls.map((p) =>
            p.placeId === resolved.placeId
              ? {
                  ...p,
                  location: resolved.location,
                  subtitle: p.subtitle ?? resolved.subtitle,
                }
              : p
          ),
        };
      })
    );
  };

  const addWaypoint = (
    place: SelectedPlaceResult,
    targetDay?: number,
    slot: DaySlot = 'afternoon'
  ) => {
    const existingDuplicate = activeTrip?.stops.some(
      (s) =>
        s.kind === 'waypoint' &&
        Boolean(place.placeId) &&
        s.placeId === place.placeId
    );
    if (existingDuplicate) {
      notify(`"${place.name}" is already in your stops`);
      return;
    }

    updateActiveTrip((t) => {
      const duplicate = t.stops.some(
        (s) =>
          s.kind === 'waypoint' &&
          Boolean(place.placeId) &&
          s.placeId === place.placeId
      );
      if (duplicate) return t;
      const mids = t.stops.filter((s) => s.kind === 'waypoint');
      const maxMidOrder = mids.reduce((m, s) => Math.max(m, s.order), 0);
      const newStop: TripStop = {
        id: uid('stop'),
        kind: 'waypoint',
        name: place.name,
        subtitle: place.subtitle,
        placeId: place.placeId,
        location: place.location,
        day: Math.max(1, Math.min(t.totalDays, targetDay ?? Math.ceil(t.totalDays / 2))),
        slot,
        order: maxMidOrder + 1,
        status: 'must_visit',
        estimatedCost: 0,
      };
      return { ...t, stops: [...t.stops, newStop] };
    }, `Added stop "${place.name}"`);
    notify(`Added "${place.name}" to your route`);
  };

  const updateStop = (stopId: string, patch: Partial<TripStop>) => {
    updateActiveTrip((t) => ({
      ...t,
      stops: t.stops.map((s) => (s.id === stopId ? { ...s, ...patch } : s)),
    }));
  };

  const removeStop = (stopId: string) => {
    updateActiveTrip((t) => {
      const target = t.stops.find((s) => s.id === stopId);
      if (target && selectedStopDrawerId === stopId) setSelectedStopDrawerId(null);
      return {
        ...t,
        stops: t.stops.filter((s) => s.id !== stopId),
      };
    }, 'Removed a stop');
  };

  const moveWaypoint = (stopId: string, direction: 'up' | 'down') => {
    updateActiveTrip((t) => {
      const mids = t.stops
        .filter((s) => s.kind === 'waypoint')
        .sort((a, b) => a.order - b.order);
      const idx = mids.findIndex((s) => s.id === stopId);
      if (idx === -1) return t;
      const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (swapIdx < 0 || swapIdx >= mids.length) return t;
      const copy = [...mids];
      [copy[idx], copy[swapIdx]] = [copy[swapIdx], copy[idx]];
      const orderById: Record<string, number> = {};
      copy.forEach((s, i) => (orderById[s.id] = i + 1));
      return {
        ...t,
        stops: t.stops.map((s) =>
          s.kind === 'waypoint' ? { ...s, order: orderById[s.id] ?? s.order } : s
        ),
      };
    });
  };

  const reorderWaypoints = (newOrderIds: string[]) => {
    updateActiveTrip((t) => {
      const orderById: Record<string, number> = {};
      newOrderIds.forEach((id, i) => (orderById[id] = i + 1));
      return {
        ...t,
        stops: t.stops.map((s) =>
          s.kind === 'waypoint' && orderById[s.id] != null
            ? { ...s, order: orderById[s.id] }
            : s
        ),
      };
    }, 'Optimized stop order');
  };

  const drawerStop =
    activeTrip?.stops.find((s) => s.id === selectedStopDrawerId) ?? null;

  return (
    <APIProvider
      apiKey={MAPS_API_KEY}
      libraries={['places', 'routes', 'core', 'marker']}
      language="en"
    >
      <div className="min-h-screen flex flex-col bg-slate-50 text-slate-900">
        {/* Case A Demo Key Quota Banner */}
        {quotaExceeded && (
          <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
            <span>
              Google Maps Platform quota reached. If you are the app owner, visit{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-semibold text-amber-950 hover:text-amber-800"
              >
                maps developer site
              </a>{' '}
              for instructions to update your account.
            </span>
          </div>
        )}

        {/* Strict 3-Zone Top Bar Contract */}
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
            {/* Zone 1: Single-line Wordmark */}
            <button
              type="button"
              onClick={() => setActiveTab('route')}
              className="text-xl font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0 cursor-pointer"
              style={{ fontFamily: 'var(--font-display)' }}
            >
              Wayline
            </button>

            {/* Zone 2: 5 crisp single-line nav links */}
            {activeTrip && (
              <nav className="hidden md:flex items-center gap-7">
                {NAV_ITEMS.map((item) => {
                  const active = activeTab === item.key;
                  return (
                    <button
                      key={item.key}
                      type="button"
                      onClick={() => setActiveTab(item.key)}
                      className={`h-16 inline-flex items-center text-sm font-medium border-b-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'border-teal-700 text-slate-900'
                          : 'border-transparent text-slate-500 hover:text-slate-900'
                      }`}
                    >
                      {item.label}
                    </button>
                  );
                })}
              </nav>
            )}

            {/* Zone 3: 1 primary action */}
            <button
              type="button"
              onClick={() => setSetupModalOpen(true)}
              className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              New trip
            </button>
          </div>
        </header>

        {/* Body */}
        {!activeTrip ? (
          <QuickStartLanding
            onCreateTrip={handleCreateTrip}
            onImportTrip={handleImportTrip}
            onPlaceResolved={handlePlaceResolved}
          />
        ) : (
          <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 pb-24 md:pb-12 space-y-6">
            {/* Active Trip Contextual Toolbar (below header) */}
            <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-4">
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setSwitcherOpen((v) => !v)}
                  className="inline-flex items-center gap-2 text-2xl sm:text-3xl font-bold text-slate-900 hover:text-teal-800 transition-colors cursor-pointer text-left"
                >
                  <span className="truncate max-w-[75vw] sm:max-w-lg">
                    {activeTrip.name}
                  </span>
                  <ChevronDown className="w-5 h-5 text-slate-400 shrink-0" />
                </button>

                <p className="text-xs text-slate-500 mt-1 tabular-nums">
                  <span>{activeTrip.totalDays} days</span>
                  <span className="mx-1.5 text-slate-300">·</span>
                  <span>
                    {activeTrip.travellers.length} traveller
                    {activeTrip.travellers.length === 1 ? '' : 's'}
                  </span>
                  <span className="mx-1.5 text-slate-300">·</span>
                  <span>{activeTrip.stops.length} stops</span>
                  <span className="mx-1.5 text-slate-300">·</span>
                  <span>{activeTrip.currency}</span>
                </p>

                {switcherOpen && (
                  <div className="absolute left-0 mt-2 w-72 z-30 bg-white border border-slate-200 rounded-xl shadow-xl overflow-hidden">
                    <div className="px-3.5 py-2 border-b border-slate-100 text-[11px] font-medium text-slate-500">
                      Your trips ({trips.length})
                    </div>
                    <ul className="max-h-60 overflow-y-auto thin-scroll divide-y divide-slate-100">
                      {trips.map((t) => (
                        <li
                          key={t.id}
                          className={`flex items-center justify-between gap-2 px-3.5 py-2.5 text-sm ${
                            t.id === activeTrip.id ? 'bg-teal-50/70' : 'hover:bg-slate-50'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => {
                              setActiveTripId(t.id);
                              setSwitcherOpen(false);
                            }}
                            className="text-left min-w-0 flex-1 cursor-pointer"
                          >
                            <p className="font-medium text-slate-900 truncate">
                              {t.name}
                            </p>
                            <p className="text-[11px] text-slate-500 tabular-nums">
                              {t.totalDays} days · {t.travellers.length} people
                            </p>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDeleteTrip(t.id)}
                            aria-label={`Delete ${t.name}`}
                            className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </li>
                      ))}
                    </ul>
                    <button
                      type="button"
                      onClick={() => {
                        setSwitcherOpen(false);
                        setSetupModalOpen(true);
                      }}
                      className="w-full px-3.5 py-2.5 border-t border-slate-100 text-xs font-medium text-teal-700 hover:bg-slate-50 text-left flex items-center gap-1.5 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Create another trip
                    </button>
                  </div>
                )}
              </div>
            </div>

            {activeTab === 'route' && (
              <RoutePlannerTab
                trip={activeTrip}
                onSetOrigin={setOrigin}
                onSetDestination={setDestination}
                onAddWaypoint={addWaypoint}
                onPlaceResolved={handlePlaceResolved}
                onRemoveStop={removeStop}
                onMoveWaypoint={moveWaypoint}
                onReorderWaypoints={reorderWaypoints}
                onChangeTravelMode={(mode: TravelModeKey) =>
                  updateActiveTrip((t) => ({ ...t, travelMode: mode }))
                }
                onOpenStopDetails={(id) => setSelectedStopDrawerId(id)}
                onNotify={notify}
              />
            )}

            {activeTab === 'itinerary' && (
              <ItineraryTab
                trip={activeTrip}
                onAddWaypoint={addWaypoint}
                onPlaceResolved={handlePlaceResolved}
                onAddCustomActivity={(day, slot, name, cost, notes) => {
                  updateActiveTrip(
                    (t) => ({
                      ...t,
                      stops: [
                        ...t.stops,
                        {
                          id: uid('act'),
                          kind: 'activity',
                          name,
                          day,
                          slot,
                          order: t.stops.length + 1,
                          status: 'planned',
                          estimatedCost: cost,
                          notes: notes || undefined,
                        },
                      ],
                    }),
                    `Added activity "${name}" to Day ${day}`
                  );
                }}
                onUpdateStop={updateStop}
                onDeleteStop={removeStop}
                onOpenStopDetails={(id) => setSelectedStopDrawerId(id)}
                onChangeTotalDays={(days) =>
                  updateActiveTrip((t) => ({
                    ...t,
                    totalDays: days,
                    stops: t.stops.map((s) =>
                      s.day > days ? { ...s, day: days } : s
                    ),
                  }))
                }
              />
            )}

            {activeTab === 'expenses' && (
              <ExpensesTab
                trip={activeTrip}
                onAddExpense={(exp: Omit<Expense, 'id' | 'createdAt'>) => {
                  updateActiveTrip(
                    (t) => ({
                      ...t,
                      expenses: [
                        {
                          ...exp,
                          id: uid('exp'),
                          createdAt: new Date().toISOString(),
                        },
                        ...t.expenses,
                      ],
                    }),
                    `Logged expense "${exp.title}"`
                  );
                  notify(`Saved "${exp.title}"`);
                }}
                onDeleteExpense={(id) =>
                  updateActiveTrip((t) => ({
                    ...t,
                    expenses: t.expenses.filter((e) => e.id !== id),
                  }))
                }
                onRecordSettlement={(fromId, toId, amount, method) => {
                  updateActiveTrip(
                    (t) => ({
                      ...t,
                      settlements: [
                        {
                          id: uid('stl'),
                          fromId,
                          toId,
                          amount,
                          date: todayIso(),
                          method,
                        },
                        ...t.settlements,
                      ],
                    }),
                    'Recorded settlement transfer'
                  );
                }}
                onUpdateBudget={(totalBudget) =>
                  updateActiveTrip((t) => ({ ...t, totalBudget }))
                }
                onNotify={notify}
              />
            )}

            {activeTab === 'crew' && (
              <CrewTab
                trip={activeTrip}
                onAddTraveller={(name, upi) => {
                  updateActiveTrip(
                    (t) => ({
                      ...t,
                      travellers: [
                        ...t.travellers,
                        {
                          id: uid('tr'),
                          name,
                          color:
                            TRAVELLER_COLORS[
                              t.travellers.length % TRAVELLER_COLORS.length
                            ],
                          role: 'member',
                          upiOrHandle: upi,
                        },
                      ],
                    }),
                    `Added traveller ${name}`
                  );
                  notify(`Added ${name} to the trip`);
                }}
                onRemoveTraveller={(id) =>
                  updateActiveTrip((t) => ({
                    ...t,
                    travellers: t.travellers.filter((tr) => tr.id !== id),
                  }))
                }
                onAddPoll={(place, suggestedDay) => {
                  const alreadyInPolls = activeTrip.polls.some(
                    (p) => Boolean(place.placeId) && p.placeId === place.placeId
                  );
                  if (alreadyInPolls) {
                    notify(`"${place.name}" is already in voting`);
                    return;
                  }
                  updateActiveTrip(
                    (t) => {
                      if (
                        t.polls.some(
                          (p) => Boolean(place.placeId) && p.placeId === place.placeId
                        )
                      ) {
                        return t;
                      }
                      return {
                        ...t,
                        polls: [
                          {
                            id: uid('poll'),
                            title: place.name,
                            placeId: place.placeId,
                            location: place.location,
                            subtitle: place.subtitle,
                            suggestedBy: t.travellers[0]?.id ?? 'you',
                            suggestedDay,
                            upvotes: [t.travellers[0]?.id ?? 'you'],
                            downvotes: [],
                            createdAt: new Date().toISOString(),
                          },
                          ...t.polls,
                        ],
                      };
                    },
                    `Suggested "${place.name}" for voting`
                  );
                }}
                onPlaceResolved={handlePlaceResolved}
                onVotePoll={(pollId, voterId, dir) => {
                  updateActiveTrip((t) => ({
                    ...t,
                    polls: t.polls.map((p) => {
                      if (p.id !== pollId) return p;
                      const ups = p.upvotes.filter((id) => id !== voterId);
                      const downs = p.downvotes.filter((id) => id !== voterId);
                      if (dir === 'up') {
                        if (!p.upvotes.includes(voterId)) ups.push(voterId);
                      } else {
                        if (!p.downvotes.includes(voterId)) downs.push(voterId);
                      }
                      return { ...p, upvotes: ups, downvotes: downs };
                    }),
                  }));
                }}
                onPromotePoll={(pollId) => {
                  const poll = activeTrip.polls.find((p) => p.id === pollId);
                  if (!poll) return;
                  const newStopId = uid('stop');
                  updateActiveTrip(
                    (t) => {
                      const mids = t.stops.filter((s) => s.kind === 'waypoint');
                      const maxOrder = mids.reduce((m, s) => Math.max(m, s.order), 0);
                      return {
                        ...t,
                        stops: [
                          ...t.stops,
                          {
                            id: newStopId,
                            kind: 'waypoint',
                            name: poll.title,
                            subtitle: poll.subtitle,
                            placeId: poll.placeId,
                            location: poll.location,
                            day: poll.suggestedDay ?? Math.ceil(t.totalDays / 2),
                            slot: 'afternoon',
                            order: maxOrder + 1,
                            status: 'must_visit',
                            estimatedCost: 0,
                          },
                        ],
                        polls: t.polls.map((p) =>
                          p.id === pollId ? { ...p, promotedToStopId: newStopId } : p
                        ),
                      };
                    },
                    `Promoted "${poll.title}" to route`
                  );
                  notify(`Added "${poll.title}" to the route!`);
                }}
                onDeletePoll={(pollId) =>
                  updateActiveTrip((t) => ({
                    ...t,
                    polls: t.polls.filter((p) => p.id !== pollId),
                  }))
                }
                onAddChecklistItem={(
                  label,
                  category: ChecklistItem['category'],
                  scope,
                  assignedToId
                ) => {
                  updateActiveTrip((t) => ({
                    ...t,
                    checklist: [
                      ...t.checklist,
                      {
                        id: uid('chk'),
                        label,
                        category,
                        scope,
                        assignedToId,
                        done: false,
                      },
                    ],
                  }));
                }}
                onToggleChecklistItem={(id) => {
                  updateActiveTrip((t) => ({
                    ...t,
                    checklist: t.checklist.map((c) =>
                      c.id === id ? { ...c, done: !c.done } : c
                    ),
                  }));
                }}
                onDeleteChecklistItem={(id) => {
                  updateActiveTrip((t) => ({
                    ...t,
                    checklist: t.checklist.filter((c) => c.id !== id),
                  }));
                }}
                onAddJournal={(day, authorId, title, body) => {
                  updateActiveTrip((t) => ({
                    ...t,
                    journal: [
                      {
                        id: uid('jrn'),
                        day,
                        authorId,
                        title,
                        body,
                        createdAt: new Date().toISOString(),
                      },
                      ...t.journal,
                    ],
                  }));
                }}
                onTogglePinJournal={(id) => {
                  updateActiveTrip((t) => ({
                    ...t,
                    journal: t.journal.map((j) =>
                      j.id === id ? { ...j, pinned: !j.pinned } : j
                    ),
                  }));
                }}
                onDeleteJournal={(id) => {
                  updateActiveTrip((t) => ({
                    ...t,
                    journal: t.journal.filter((j) => j.id !== id),
                  }));
                }}
              />
            )}

            {activeTab === 'vault' && (
              <VaultTab
                trip={activeTrip}
                onAddBooking={(doc: Omit<BookingDoc, 'id'>) => {
                  updateActiveTrip(
                    (t) => ({
                      ...t,
                      bookings: [{ ...doc, id: uid('doc') }, ...t.bookings],
                    }),
                    `Saved booking "${doc.title}"`
                  );
                  notify(`Saved "${doc.title}"`);
                }}
                onDeleteBooking={(id) =>
                  updateActiveTrip((t) => ({
                    ...t,
                    bookings: t.bookings.filter((b) => b.id !== id),
                  }))
                }
                onImportTrip={handleImportTrip}
                onNotify={notify}
              />
            )}
          </main>
        )}

        {/* Mobile Bottom Tab Bar (<= 15% mobile height cap) */}
        {activeTrip && (
          <nav className="md:hidden fixed inset-x-0 bottom-0 z-30 bg-white border-t border-slate-200 grid grid-cols-5 h-14 no-print">
            {NAV_ITEMS.map((item) => {
              const active = activeTab === item.key;
              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setActiveTab(item.key)}
                  className={`flex items-center justify-center text-xs font-medium cursor-pointer ${
                    active ? 'text-teal-700 bg-teal-50/50' : 'text-slate-500'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>
        )}

        <TripSetupModal
          open={setupModalOpen}
          onClose={() => setSetupModalOpen(false)}
          onCreateTrip={handleCreateTrip}
          onPlaceResolved={handlePlaceResolved}
        />

        <StopDetailDrawer
          stop={drawerStop}
          totalDays={activeTrip?.totalDays ?? 10}
          currency={activeTrip?.currency ?? 'INR'}
          onClose={() => setSelectedStopDrawerId(null)}
          onUpdate={updateStop}
          onDelete={removeStop}
        />

        {toast && (
          <div className="fixed bottom-20 md:bottom-6 right-4 sm:right-6 z-50 px-4 py-2.5 bg-slate-900 text-white text-xs font-medium rounded-lg shadow-lg">
            {toast}
          </div>
        )}
      </div>
    </APIProvider>
  );
}
