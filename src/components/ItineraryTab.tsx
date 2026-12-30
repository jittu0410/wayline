import { useMemo, useState } from 'react';
import { Check, Plus, Trash2 } from 'lucide-react';
import { usePlaceDetails } from '../hooks/usePlaceDetails';
import {
  DAY_SLOTS,
  STOP_STATUS_META,
  type DaySlot,
  type StopStatus,
  type Trip,
  type TripStop,
} from '../types/trip';
import { formatMoney } from '../utils/finance';
import { getDayDateString } from '../utils/geo';
import { PlacePhotoFrame } from './PlacePhotoCard';
import { PlaceSearchInput, type SelectedPlaceResult } from './PlaceSearchInput';

interface ItineraryTabProps {
  trip: Trip;
  onAddWaypoint: (place: SelectedPlaceResult, targetDay?: number, slot?: DaySlot) => void;
  onPlaceResolved?: (place: SelectedPlaceResult) => void;
  onAddCustomActivity: (day: number, slot: DaySlot, name: string, cost: number, notes: string) => void;
  onUpdateStop: (stopId: string, patch: Partial<TripStop>) => void;
  onDeleteStop: (stopId: string) => void;
  onOpenStopDetails: (stopId: string) => void;
  onChangeTotalDays: (days: number) => void;
}

function ItineraryStopRow({
  stop,
  currency,
  totalDays,
  onUpdate,
  onDelete,
  onOpen,
}: {
  stop: TripStop;
  currency: string;
  totalDays: number;
  onUpdate: (patch: Partial<TripStop>) => void;
  onDelete: () => void;
  onOpen: () => void;
}) {
  const { details } = usePlaceDetails(stop.placeId);
  const visited = stop.status === 'visited';

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-3.5 flex flex-col sm:flex-row gap-3.5 items-stretch hover:border-slate-300 transition-colors">
      {stop.placeId && (
        <button
          type="button"
          onClick={onOpen}
          className="w-full sm:w-28 shrink-0 rounded-lg overflow-hidden cursor-pointer"
        >
          <PlacePhotoFrame
            photo={details?.photos?.[0]}
            alt={stop.name}
            fallbackTitle={stop.name}
            aspectClass="aspect-[16/10] sm:aspect-[4/3]"
            showAttribution={false}
          />
        </button>
      )}

      <div className="flex-1 min-w-0 flex flex-col gap-1">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() =>
                onUpdate({ status: visited ? 'planned' : 'visited' })
              }
              aria-label={visited ? 'Mark not visited' : 'Mark visited'}
              className={`w-5 h-5 rounded-full border flex items-center justify-center shrink-0 cursor-pointer transition-colors ${
                visited
                  ? 'bg-teal-700 border-teal-700 text-white'
                  : 'border-slate-300 hover:border-teal-600'
              }`}
            >
              {visited && <Check className="w-3 h-3" />}
            </button>
            <button
              type="button"
              onClick={onOpen}
              className={`text-sm font-semibold text-left truncate cursor-pointer hover:text-teal-700 ${
                visited ? 'line-through text-slate-400' : 'text-slate-900'
              }`}
            >
              {stop.name}
            </button>
          </div>
          <span
            className={`text-xs font-medium shrink-0 ${
              STOP_STATUS_META[stop.status].tone
            }`}
          >
            {STOP_STATUS_META[stop.status].label}
          </span>
        </div>

        {(stop.subtitle || stop.notes) && (
          <p className="text-xs text-slate-500 line-clamp-2 pl-7">
            {stop.notes || stop.subtitle}
          </p>
        )}

        <div className="mt-auto pt-2 pl-7 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={stop.day}
              onChange={(e) => onUpdate({ day: Number(e.target.value) })}
              aria-label="Move to day"
              className="h-7 px-2 bg-slate-50 border border-slate-200 rounded text-xs text-slate-700 focus:outline-none focus:border-teal-600"
            >
              {Array.from({ length: totalDays }, (_, i) => i + 1).map((d) => (
                <option key={d} value={d}>
                  Day {d}
                </option>
              ))}
            </select>
            <select
              value={stop.slot}
              onChange={(e) => onUpdate({ slot: e.target.value as DaySlot })}
              aria-label="Move to slot"
              className="h-7 px-2 bg-slate-50 border border-slate-200 rounded text-xs text-slate-700 focus:outline-none focus:border-teal-600"
            >
              {DAY_SLOTS.map((s) => (
                <option key={s.key} value={s.key}>
                  {s.label}
                </option>
              ))}
            </select>
            {stop.bookingRef && (
              <span className="font-mono text-[11px] text-slate-600">
                Ref: {stop.bookingRef}
              </span>
            )}
          </div>

          <div className="flex items-center gap-3">
            {stop.estimatedCost > 0 && (
              <span className="font-mono tabular-nums font-medium text-slate-800">
                {formatMoney(stop.estimatedCost, currency)}
              </span>
            )}
            <button
              type="button"
              onClick={onDelete}
              aria-label={`Remove ${stop.name}`}
              className="text-slate-400 hover:text-rose-600 cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export function ItineraryTab({
  trip,
  onAddWaypoint,
  onPlaceResolved,
  onAddCustomActivity,
  onUpdateStop,
  onDeleteStop,
  onOpenStopDetails,
  onChangeTotalDays,
}: ItineraryTabProps) {
  const [activeDay, setActiveDay] = useState(1);
  const [addingCustom, setAddingCustom] = useState(false);
  const [customName, setCustomName] = useState('');
  const [customSlot, setCustomSlot] = useState<DaySlot>('afternoon');
  const [customCost, setCustomCost] = useState('');
  const [customNotes, setCustomNotes] = useState('');

  const safeDay = Math.min(activeDay, trip.totalDays);

  const dayStops = useMemo(
    () => trip.stops.filter((s) => s.day === safeDay),
    [trip.stops, safeDay]
  );

  const dayCost = dayStops.reduce((sum, s) => sum + (s.estimatedCost || 0), 0);
  const dayVisited = dayStops.filter((s) => s.status === 'visited').length;

  const handleCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!customName.trim()) return;
    onAddCustomActivity(
      safeDay,
      customSlot,
      customName.trim(),
      Math.max(0, Number(customCost) || 0),
      customNotes.trim()
    );
    setCustomName('');
    setCustomCost('');
    setCustomNotes('');
    setAddingCustom(false);
  };

  const biasCenter =
    dayStops.find((s) => s.location)?.location ??
    trip.stops.find((s) => s.location)?.location ??
    null;

  return (
    <div className="space-y-6">
      {/* Header + Day Count Control */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">
            Day-by-day itinerary
          </h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Organize every place, activity, and stay across {trip.totalDays} days. Move stops between days anytime.
          </p>
        </div>

        <div className="flex items-center gap-2 text-xs">
          <span className="text-slate-500">Trip length:</span>
          <button
            type="button"
            onClick={() => onChangeTotalDays(Math.max(1, trip.totalDays - 1))}
            className="w-7 h-7 rounded border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 cursor-pointer"
          >
            -
          </button>
          <span className="font-mono font-semibold tabular-nums px-2 text-slate-900">
            {trip.totalDays} days
          </span>
          <button
            type="button"
            onClick={() => onChangeTotalDays(Math.min(60, trip.totalDays + 1))}
            className="w-7 h-7 rounded border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 cursor-pointer"
          >
            +
          </button>
        </div>
      </div>

      {/* Horizontal Day Selector Ribbon */}
      <div className="flex gap-2 overflow-x-auto thin-scroll pb-2">
        {Array.from({ length: trip.totalDays }, (_, i) => i + 1).map((d) => {
          const count = trip.stops.filter((s) => s.day === d).length;
          const isActive = d === safeDay;
          return (
            <button
              key={d}
              type="button"
              onClick={() => setActiveDay(d)}
              className={`px-3.5 py-2.5 rounded-xl border text-left shrink-0 transition-colors cursor-pointer min-w-[96px] ${
                isActive
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-800 border-slate-200 hover:border-slate-300'
              }`}
            >
              <p className="text-xs font-semibold font-mono tabular-nums">
                Day {d}
              </p>
              <p
                className={`text-[11px] mt-0.5 truncate ${
                  isActive ? 'text-slate-300' : 'text-slate-500'
                }`}
              >
                {getDayDateString(trip.startDate, d)}
              </p>
              <p
                className={`text-[11px] mt-1 font-mono tabular-nums ${
                  isActive ? 'text-teal-300' : 'text-slate-400'
                }`}
              >
                {count} stop{count === 1 ? '' : 's'}
              </p>
            </button>
          );
        })}
      </div>

      {/* Active Day Summary & Quick Add Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h3 className="text-lg font-bold text-slate-900">
            Day {safeDay} · {getDayDateString(trip.startDate, safeDay)}
          </h3>
          <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
            {dayStops.length} planned · {dayVisited} visited · Est. cost{' '}
            {formatMoney(dayCost, trip.currency)}
          </p>
        </div>

        <div className="flex flex-col sm:flex-row gap-2.5 lg:min-w-[440px]">
          <PlaceSearchInput
            className="flex-1"
            placeholder={`Add a Google Maps place to Day ${safeDay}…`}
            clearOnSelect
            biasCenter={biasCenter}
            leftIcon={<Plus className="w-4 h-4" />}
            onSelect={(p) => onAddWaypoint(p, safeDay, 'afternoon')}
            onPlaceResolved={onPlaceResolved}
          />
          <button
            type="button"
            onClick={() => setAddingCustom((v) => !v)}
            className="px-4 h-10 border border-slate-200 bg-slate-50 hover:bg-slate-100 text-slate-800 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
          >
            + Custom note
          </button>
        </div>
      </div>

      {addingCustom && (
        <form
          onSubmit={handleCustomSubmit}
          className="bg-white border border-slate-200 rounded-xl p-5 grid grid-cols-1 sm:grid-cols-4 gap-3"
        >
          <input
            type="text"
            required
            value={customName}
            onChange={(e) => setCustomName(e.target.value)}
            placeholder="Activity title (e.g., Check-in, Sunset boat ride)"
            className="sm:col-span-2 h-9 px-3 border border-slate-200 rounded-lg text-sm focus:outline-none focus:border-teal-600"
          />
          <select
            value={customSlot}
            onChange={(e) => setCustomSlot(e.target.value as DaySlot)}
            className="h-9 px-2.5 border border-slate-200 rounded-lg text-sm bg-white focus:outline-none focus:border-teal-600"
          >
            {DAY_SLOTS.map((s) => (
              <option key={s.key} value={s.key}>
                {s.label}
              </option>
            ))}
          </select>
          <input
            type="number"
            min="0"
            value={customCost}
            onChange={(e) => setCustomCost(e.target.value)}
            placeholder="Est. cost"
            className="h-9 px-3 border border-slate-200 rounded-lg text-sm font-mono tabular-nums focus:outline-none focus:border-teal-600"
          />
          <input
            type="text"
            value={customNotes}
            onChange={(e) => setCustomNotes(e.target.value)}
            placeholder="Optional details or booking notes"
            className="sm:col-span-3 h-9 px-3 border border-slate-200 rounded-lg text-sm focus:outline-none focus:border-teal-600"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setAddingCustom(false)}
              className="px-3 h-9 text-xs text-slate-600 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 h-9 bg-teal-700 text-white text-xs font-medium rounded-lg hover:bg-teal-800 cursor-pointer"
            >
              Save
            </button>
          </div>
        </form>
      )}

      {/* Time Slot Sections */}
      <div className="space-y-6">
        {DAY_SLOTS.map((slot) => {
          const items = dayStops.filter((s) => s.slot === slot.key);
          return (
            <section key={slot.key} className="space-y-2.5">
              <div className="flex items-center justify-between border-b border-slate-200 pb-1.5">
                <h4 className="text-sm font-semibold text-slate-900">
                  {slot.label}
                </h4>
                <span className="text-xs font-mono text-slate-400 tabular-nums">
                  {items.length} item{items.length === 1 ? '' : 's'}
                </span>
              </div>

              {items.length === 0 ? (
                <p className="text-xs text-slate-400 py-2">
                  Nothing scheduled for {slot.label.toLowerCase()} yet.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {items.map((stop) => (
                    <ItineraryStopRow
                      key={stop.id}
                      stop={stop}
                      currency={trip.currency}
                      totalDays={trip.totalDays}
                      onUpdate={(patch) => onUpdateStop(stop.id, patch)}
                      onDelete={() => onDeleteStop(stop.id)}
                      onOpen={() => onOpenStopDetails(stop.id)}
                    />
                  ))}
                </div>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
