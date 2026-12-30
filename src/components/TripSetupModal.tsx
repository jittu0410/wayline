import { useState } from 'react';
import { Flag, MapPin, Plus, Trash2, Users, X } from 'lucide-react';
import { CURRENCIES, type Trip } from '../types/trip';
import { createBlankTrip, todayIso } from '../utils/storage';
import { PlaceSearchInput, type SelectedPlaceResult } from './PlaceSearchInput';

interface TripSetupModalProps {
  open: boolean;
  onClose: () => void;
  onCreateTrip: (trip: Trip) => void;
  onPlaceResolved?: (place: SelectedPlaceResult) => void;
  canClose?: boolean;
}

export function TripSetupModal({
  open,
  onClose,
  onCreateTrip,
  onPlaceResolved,
  canClose = true,
}: TripSetupModalProps) {
  const [name, setName] = useState('');
  const [origin, setOrigin] = useState<SelectedPlaceResult | null>(null);
  const [destination, setDestination] = useState<SelectedPlaceResult | null>(null);
  const [waypoints, setWaypoints] = useState<SelectedPlaceResult[]>([]);
  const [startDate, setStartDate] = useState(todayIso());
  const [totalDaysInput, setTotalDaysInput] = useState('10');
  const [currency, setCurrency] = useState('INR');
  const [totalBudget, setTotalBudget] = useState('');
  const [travellerInput, setTravellerInput] = useState('');
  const [travellers, setTravellers] = useState<string[]>(['You']);
  const [error, setError] = useState<string | null>(null);

  if (!open) return null;

  const clampDays = (raw: string) => {
    const parsed = parseInt(raw, 10);
    if (!Number.isFinite(parsed)) return 10;
    return Math.max(1, Math.min(60, parsed));
  };

  const addTraveller = () => {
    const clean = travellerInput.trim();
    if (!clean) return;
    setTravellers((prev) => [...prev, clean]);
    setTravellerInput('');
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!origin) {
      setError('Pick a starting point from the search suggestions.');
      return;
    }
    if (!destination) {
      setError('Pick an ending destination from the search suggestions.');
      return;
    }

    const tripName =
      name.trim() || `${origin.name} to ${destination.name}`;

    const newTrip = createBlankTrip({
      name: tripName,
      startDate,
      totalDays: clampDays(totalDaysInput),
      currency,
      totalBudget: Number(totalBudget) || 0,
      travellerNames: travellers,
      origin,
      destination,
      waypoints,
    });

    onCreateTrip(newTrip);
    // Reset wizard
    setName('');
    setOrigin(null);
    setDestination(null);
    setWaypoints([]);
    setTotalDaysInput('10');
    setTotalBudget('');
    setTravellers(['You']);
    setError(null);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/45 backdrop-blur-[2px]">
      <div className="bg-white border border-slate-200 rounded-2xl shadow-2xl w-full max-w-2xl max-h-[92vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Plan a new trip</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Choose your starting point, destination, any stops in between, duration, and group.
            </p>
          </div>
          {canClose && (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close modal"
              className="p-1.5 text-slate-500 hover:text-slate-900 hover:bg-slate-100 rounded-lg cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <form
          onSubmit={handleSubmit}
          className="p-6 overflow-y-auto thin-scroll space-y-5"
        >
          {/* Route section */}
          <div className="space-y-3">
            <PlaceSearchInput
              label="Starting point *"
              placeholder="Where are you starting from? (e.g., city, station, airport)"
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

            {/* Optional in-between stops */}
            {waypoints.length > 0 && (
              <div className="space-y-2 pl-4 border-l border-dashed border-slate-300">
                {waypoints.map((wp, idx) => (
                  <div
                    key={`${wp.placeId}-${idx}`}
                    className="flex items-center justify-between gap-2 px-3 py-2 bg-slate-50 border border-slate-200 rounded-lg text-sm"
                  >
                    <div className="min-w-0 flex items-center gap-2">
                      <span className="font-mono text-xs text-slate-500 w-5 shrink-0">
                        {idx + 1}.
                      </span>
                      <span className="font-medium text-slate-900 truncate">
                        {wp.name}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        setWaypoints((prev) => prev.filter((_, i) => i !== idx))
                      }
                      aria-label={`Remove ${wp.name}`}
                      className="text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <PlaceSearchInput
              label="Add stops along the way (optional)"
              placeholder="Add any city, viewpoint, temple, cafe, or attraction in between…"
              clearOnSelect
              biasCenter={origin?.location ?? destination?.location ?? null}
              leftIcon={<Plus className="w-4 h-4" />}
              onSelect={(p) => {
                setWaypoints((prev) =>
                  prev.some((w) => w.placeId && p.placeId && w.placeId === p.placeId)
                    ? prev
                    : [...prev, p]
                );
              }}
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
              label="Ending destination *"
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
          </div>

          <div className="h-px bg-slate-100" />

          {/* Trip basics */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                Trip name (optional)
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={
                  origin && destination
                    ? `${origin.name} to ${destination.name}`
                    : 'e.g., Summer Road Trip'
                }
                className="w-full h-10 px-3 bg-white border border-slate-200 rounded-lg text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                Start date
              </label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full h-10 px-3 bg-white border border-slate-200 rounded-lg text-sm font-mono text-slate-900 focus:outline-none focus:border-teal-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                Number of days
              </label>
              <div className="flex items-center border border-slate-200 rounded-lg overflow-hidden bg-white focus-within:border-teal-600">
                <button
                  type="button"
                  aria-label="Decrease days"
                  onClick={() => setTotalDaysInput(String(Math.max(1, clampDays(totalDaysInput) - 1)))}
                  className="w-9 h-10 text-slate-500 hover:bg-slate-50 hover:text-slate-900 cursor-pointer shrink-0"
                >
                  -
                </button>
                <input
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  value={totalDaysInput}
                  placeholder="10"
                  onChange={(e) => {
                    setTotalDaysInput(e.target.value.replace(/\D/g, '').slice(0, 2));
                  }}
                  onBlur={() => setTotalDaysInput(String(clampDays(totalDaysInput)))}
                  className="w-full h-10 text-center text-sm font-mono tabular-nums text-slate-900 focus:outline-none min-w-0"
                />
                <button
                  type="button"
                  aria-label="Increase days"
                  onClick={() => setTotalDaysInput(String(Math.min(60, clampDays(totalDaysInput) + 1)))}
                  className="w-9 h-10 text-slate-500 hover:bg-slate-50 hover:text-slate-900 cursor-pointer shrink-0"
                >
                  +
                </button>
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                Currency
              </label>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
                className="w-full h-10 px-3 bg-white border border-slate-200 rounded-lg text-sm text-slate-900 focus:outline-none focus:border-teal-600"
              >
                {CURRENCIES.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1.5">
                Total group budget (optional)
              </label>
              <input
                type="number"
                min="0"
                value={totalBudget}
                onChange={(e) => setTotalBudget(e.target.value)}
                placeholder="e.g., 80000"
                className="w-full h-10 px-3 bg-white border border-slate-200 rounded-lg text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:border-teal-600"
              />
            </div>
          </div>

          {/* Unlimited travellers */}
          <div>
            <label className="flex items-center gap-1.5 text-xs font-medium text-slate-600 mb-1.5">
              <Users className="w-3.5 h-3.5" />
              Travellers ({travellers.length} — add as many as you want)
            </label>
            <div className="flex gap-2 mb-2.5">
              <input
                type="text"
                value={travellerInput}
                onChange={(e) => setTravellerInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addTraveller();
                  }
                }}
                placeholder="Type a friend's name and press Add"
                className="flex-1 h-9 px-3 bg-white border border-slate-200 rounded-lg text-sm text-slate-900 focus:outline-none focus:border-teal-600"
              />
              <button
                type="button"
                onClick={addTraveller}
                className="px-4 h-9 bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-medium rounded-lg cursor-pointer shrink-0"
              >
                Add
              </button>
            </div>
            <div className="flex flex-wrap gap-2">
              {travellers.map((t, idx) => (
                <span
                  key={`${t}-${idx}`}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-slate-100 rounded-md text-xs text-slate-800"
                >
                  {t}
                  {travellers.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        setTravellers((prev) => prev.filter((_, i) => i !== idx))
                      }
                      aria-label={`Remove ${t}`}
                      className="text-slate-400 hover:text-rose-600 cursor-pointer"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}
                </span>
              ))}
            </div>
          </div>

          {error && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-lg text-xs text-rose-700 flex items-center gap-2">
              <MapPin className="w-4 h-4 shrink-0" />
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-2 border-t border-slate-100">
            {canClose && (
              <button
                type="button"
                onClick={onClose}
                className="px-4 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 cursor-pointer"
              >
                Cancel
              </button>
            )}
            <button
              type="submit"
              className="px-5 py-2.5 bg-teal-700 hover:bg-teal-800 text-white text-sm font-medium rounded-lg transition-colors cursor-pointer"
            >
              Build my route
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
