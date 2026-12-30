import { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Clock,
  ExternalLink,
  Globe,
  Phone,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { usePlaceDetails } from '../hooks/usePlaceDetails';
import {
  DAY_SLOTS,
  STOP_STATUS_META,
  type DaySlot,
  type StopStatus,
  type TripStop,
} from '../types/trip';
import { getCurrencySymbol } from '../utils/finance';
import { PlacePhotoFrame } from './PlacePhotoCard';

interface StopDetailDrawerProps {
  stop: TripStop | null;
  totalDays: number;
  currency: string;
  onClose: () => void;
  onUpdate: (stopId: string, patch: Partial<TripStop>) => void;
  onDelete: (stopId: string) => void;
}

export function StopDetailDrawer({
  stop,
  totalDays,
  currency,
  onClose,
  onUpdate,
  onDelete,
}: StopDetailDrawerProps) {
  const { details, isLoading } = usePlaceDetails(stop?.placeId);
  const [photoIdx, setPhotoIdx] = useState(0);

  useEffect(() => {
    setPhotoIdx(0);
  }, [stop?.id]);

  if (!stop) return null;

  const photos = details?.photos ?? [];
  const activePhoto = photos[photoIdx] ?? null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-900/30 backdrop-blur-[1px]">
      <div className="absolute inset-0" onClick={onClose} />
      <aside className="relative z-10 w-full max-w-md bg-white h-full border-l border-slate-200 shadow-2xl flex flex-col">
        {/* Top bar */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200">
          <p className="text-xs font-medium text-slate-500 capitalize">
            {stop.kind === 'origin'
              ? 'Starting point'
              : stop.kind === 'destination'
              ? 'Ending point'
              : stop.kind === 'activity'
              ? 'Custom activity'
              : 'Along-the-route stop'}
          </p>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close stop details"
            className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto thin-scroll">
          {/* Live photo gallery */}
          <div className="relative">
            {isLoading && photos.length === 0 ? (
              <div className="aspect-[16/10] w-full bg-slate-100 animate-pulse" />
            ) : (
              <PlacePhotoFrame
                photo={activePhoto}
                alt={stop.name}
                fallbackTitle={stop.name}
                aspectClass="aspect-[16/10]"
              />
            )}

            {photos.length > 1 && (
              <>
                <button
                  type="button"
                  aria-label="Previous photo"
                  onClick={() =>
                    setPhotoIdx((i) => (i - 1 + photos.length) % photos.length)
                  }
                  className="absolute left-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-black/75 cursor-pointer"
                >
                  <ChevronLeft className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  aria-label="Next photo"
                  onClick={() => setPhotoIdx((i) => (i + 1) % photos.length)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-black/55 text-white flex items-center justify-center hover:bg-black/75 cursor-pointer"
                >
                  <ChevronRight className="w-4 h-4" />
                </button>
                <span className="absolute top-3 right-3 px-2 py-0.5 rounded bg-black/60 text-[11px] font-mono text-white tabular-nums">
                  {photoIdx + 1} / {photos.length}
                </span>
              </>
            )}
          </div>

          {photos.length > 1 && (
            <div className="flex gap-1.5 px-5 pt-3 overflow-x-auto thin-scroll">
              {photos.map((p, idx) => (
                <button
                  key={p.uri}
                  type="button"
                  onClick={() => setPhotoIdx(idx)}
                  className={`w-14 h-10 shrink-0 rounded overflow-hidden border-2 cursor-pointer transition-opacity ${
                    idx === photoIdx
                      ? 'border-teal-700 opacity-100'
                      : 'border-transparent opacity-65 hover:opacity-100'
                  }`}
                >
                  <img
                    src={p.uri}
                    alt={`${stop.name} preview ${idx + 1}`}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </button>
              ))}
            </div>
          )}

          {/* Header & live Places info */}
          <div className="p-5 space-y-5">
            <div>
              <h2 className="text-xl font-bold text-slate-900 leading-tight">
                {stop.name}
              </h2>
              {(details?.formattedAddress || stop.subtitle) && (
                <p className="text-sm text-slate-500 mt-1">
                  {details?.formattedAddress || stop.subtitle}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 mt-3">
                {details?.rating != null && (
                  <span className="inline-flex items-center gap-1 font-semibold text-slate-900 tabular-nums">
                    <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                    {details.rating.toFixed(1)}
                    {details.userRatingCount != null && (
                      <span className="font-normal text-slate-500">
                        ({details.userRatingCount.toLocaleString()})
                      </span>
                    )}
                  </span>
                )}
                {details?.primaryTypeDisplayName && (
                  <>
                    <span className="text-slate-300">·</span>
                    <span>{details.primaryTypeDisplayName}</span>
                  </>
                )}
                {details?.googleMapsURI && (
                  <>
                    <span className="text-slate-300">·</span>
                    <a
                      href={details.googleMapsURI}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-teal-700 font-medium hover:underline"
                    >
                      Open in Google Maps
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </>
                )}
              </div>

              {(details?.websiteURI || details?.nationalPhoneNumber) && (
                <div className="flex flex-wrap gap-4 mt-3 text-xs text-slate-600">
                  {details.nationalPhoneNumber && (
                    <a
                      href={`tel:${details.nationalPhoneNumber}`}
                      className="inline-flex items-center gap-1.5 hover:text-teal-700 font-mono"
                    >
                      <Phone className="w-3.5 h-3.5" />
                      {details.nationalPhoneNumber}
                    </a>
                  )}
                  {details.websiteURI && (
                    <a
                      href={details.websiteURI}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 hover:text-teal-700"
                    >
                      <Globe className="w-3.5 h-3.5" />
                      Website
                    </a>
                  )}
                </div>
              )}

              {details?.weekdayDescriptions && details.weekdayDescriptions.length > 0 && (
                <details className="mt-3 text-xs text-slate-600">
                  <summary className="inline-flex items-center gap-1.5 font-medium text-slate-700 cursor-pointer hover:text-teal-700">
                    <Clock className="w-3.5 h-3.5" />
                    Opening hours
                  </summary>
                  <ul className="mt-2 space-y-1 pl-5 text-slate-500">
                    {details.weekdayDescriptions.map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                  </ul>
                </details>
              )}
            </div>

            <div className="h-px bg-slate-100" />

            {/* Editable trip planning metadata */}
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Day
                  </label>
                  <select
                    value={stop.day}
                    onChange={(e) =>
                      onUpdate(stop.id, { day: Number(e.target.value) })
                    }
                    className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-lg text-sm text-slate-900 focus:outline-none focus:border-teal-600"
                  >
                    {Array.from({ length: totalDays }, (_, i) => i + 1).map(
                      (d) => (
                        <option key={d} value={d}>
                          Day {d}
                        </option>
                      )
                    )}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Time slot
                  </label>
                  <select
                    value={stop.slot}
                    onChange={(e) =>
                      onUpdate(stop.id, { slot: e.target.value as DaySlot })
                    }
                    className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-lg text-sm text-slate-900 focus:outline-none focus:border-teal-600"
                  >
                    {DAY_SLOTS.map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Status
                  </label>
                  <select
                    value={stop.status}
                    onChange={(e) =>
                      onUpdate(stop.id, { status: e.target.value as StopStatus })
                    }
                    className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-lg text-sm text-slate-900 focus:outline-none focus:border-teal-600"
                  >
                    {Object.entries(STOP_STATUS_META).map(([k, meta]) => (
                      <option key={k} value={k}>
                        {meta.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 mb-1">
                    Est. cost ({getCurrencySymbol(currency)})
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={stop.estimatedCost || ''}
                    placeholder="0"
                    onChange={(e) =>
                      onUpdate(stop.id, {
                        estimatedCost: Math.max(0, Number(e.target.value) || 0),
                      })
                    }
                    className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-lg text-sm font-mono tabular-nums text-slate-900 focus:outline-none focus:border-teal-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Booking / PNR / Ticket reference
                </label>
                <input
                  type="text"
                  value={stop.bookingRef ?? ''}
                  placeholder="Optional confirmation code"
                  onChange={(e) =>
                    onUpdate(stop.id, { bookingRef: e.target.value })
                  }
                  className="w-full h-9 px-2.5 bg-white border border-slate-200 rounded-lg text-sm font-mono text-slate-900 focus:outline-none focus:border-teal-600"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  Notes for the group
                </label>
                <textarea
                  rows={3}
                  value={stop.notes ?? ''}
                  placeholder="Best time to visit, parking tips, food to try, entry rules…"
                  onChange={(e) => onUpdate(stop.id, { notes: e.target.value })}
                  className="w-full p-2.5 bg-white border border-slate-200 rounded-lg text-sm text-slate-900 focus:outline-none focus:border-teal-600 resize-none"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="px-5 py-3.5 border-t border-slate-200 flex items-center justify-between">
          <button
            type="button"
            onClick={() => {
              onDelete(stop.id);
              onClose();
            }}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-rose-600 hover:text-rose-700 cursor-pointer px-2 py-1.5 rounded hover:bg-rose-50"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Remove stop
          </button>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 bg-slate-900 text-white text-xs font-medium rounded-lg hover:bg-slate-800 cursor-pointer"
          >
            Done
          </button>
        </div>
      </aside>
    </div>
  );
}
