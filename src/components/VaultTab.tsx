import { useRef, useState } from 'react';
import {
  Check,
  Copy,
  Download,
  ExternalLink,
  Printer,
  Trash2,
  Upload,
} from 'lucide-react';
import type { BookingDoc, Trip } from '../types/trip';
import { downloadTripJson } from '../utils/finance';
import { isValidTrip } from '../utils/storage';

interface VaultTabProps {
  trip: Trip;
  onAddBooking: (doc: Omit<BookingDoc, 'id'>) => void;
  onDeleteBooking: (id: string) => void;
  onImportTrip: (trip: Trip) => void;
  onNotify: (msg: string) => void;
}

const DOC_TYPES: Array<{ value: BookingDoc['type']; label: string }> = [
  { value: 'train', label: 'Train / Rail' },
  { value: 'flight', label: 'Flight' },
  { value: 'bus', label: 'Bus' },
  { value: 'hotel', label: 'Hotel / Stay' },
  { value: 'rental', label: 'Car / Bike rental' },
  { value: 'permit', label: 'Entry permit / Pass' },
  { value: 'emergency', label: 'Emergency contact' },
  { value: 'other', label: 'Other' },
];

export function VaultTab({
  trip,
  onAddBooking,
  onDeleteBooking,
  onImportTrip,
  onNotify,
}: VaultTabProps) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState('');
  const [type, setType] = useState<BookingDoc['type']>('hotel');
  const [referenceCode, setReferenceCode] = useState('');
  const [provider, setProvider] = useState('');
  const [link, setLink] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1800);
    } catch {
      onNotify('Could not copy to clipboard.');
    }
  };

  const handleImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!isValidTrip(parsed)) {
          onNotify('Invalid trip backup file.');
          return;
        }
        onImportTrip(parsed);
        onNotify(`Imported "${parsed.name}"`);
      } catch {
        onNotify('Could not read JSON backup file.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">
            Booking vault &amp; offline backup
          </h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Keep PNRs, hotel confirmations, permits, emergency numbers, and printable backups in one place.
          </p>
        </div>

        <div className="flex flex-wrap gap-2 no-print">
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium rounded-lg cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Print trip brief
          </button>
          <button
            type="button"
            onClick={() => {
              downloadTripJson(trip);
              onNotify('Downloaded JSON trip backup');
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-xs font-medium rounded-lg cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Share / Export JSON
          </button>
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-lg cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Import trip
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json"
            className="hidden"
            onChange={handleImport}
          />
        </div>
      </div>

      {/* Add booking reference */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <h3 className="text-base font-bold text-slate-900">
          PNRs, confirmations &amp; emergency contacts
        </h3>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!title.trim() || !referenceCode.trim()) return;
            onAddBooking({
              title: title.trim(),
              type,
              referenceCode: referenceCode.trim(),
              provider: provider.trim() || undefined,
              link: link.trim() || undefined,
            });
            setTitle('');
            setReferenceCode('');
            setProvider('');
            setLink('');
          }}
          className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 no-print"
        >
          <select
            value={type}
            onChange={(e) => setType(e.target.value as BookingDoc['type'])}
            className="sm:col-span-2 h-9 px-2 bg-white border border-slate-200 rounded-lg text-xs"
          >
            {DOC_TYPES.map((dt) => (
              <option key={dt.value} value={dt.value}>
                {dt.label}
              </option>
            ))}
          </select>
          <input
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Title (e.g., Night train / Hotel)"
            className="sm:col-span-3 h-9 px-3 border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-teal-600"
          />
          <input
            type="text"
            required
            value={referenceCode}
            onChange={(e) => setReferenceCode(e.target.value)}
            placeholder="PNR / Code / Phone"
            className="sm:col-span-3 h-9 px-3 border border-slate-200 rounded-lg text-xs font-mono focus:outline-none focus:border-teal-600"
          />
          <input
            type="url"
            value={link}
            onChange={(e) => setLink(e.target.value)}
            placeholder="Link (optional)"
            className="sm:col-span-2 h-9 px-3 border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-teal-600"
          />
          <button
            type="submit"
            className="sm:col-span-2 h-9 bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium rounded-lg cursor-pointer"
          >
            Save
          </button>
        </form>

        {trip.bookings.length === 0 ? (
          <p className="text-xs text-slate-400 py-6 text-center border border-dashed border-slate-200 rounded-lg">
            No bookings saved yet. Add train PNRs, flight codes, hotels, or emergency contacts above.
          </p>
        ) : (
          <div className="divide-y divide-slate-100">
            {trip.bookings.map((doc) => (
              <div
                key={doc.id}
                className="py-3 flex flex-wrap items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900">
                    {doc.title}
                  </p>
                  <p className="text-xs text-slate-500 capitalize">
                    {DOC_TYPES.find((d) => d.value === doc.type)?.label ?? doc.type}
                    {doc.provider ? ` · ${doc.provider}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => void handleCopy(doc.id, doc.referenceCode)}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-slate-100 hover:bg-slate-200 rounded text-xs font-mono text-slate-900 cursor-pointer"
                  >
                    {doc.referenceCode}
                    {copiedId === doc.id ? (
                      <Check className="w-3 h-3 text-teal-700" />
                    ) : (
                      <Copy className="w-3 h-3 text-slate-500" />
                    )}
                  </button>
                  {doc.link && (
                    <a
                      href={doc.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-teal-700 hover:text-teal-800"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                    </a>
                  )}
                  <button
                    type="button"
                    onClick={() => onDeleteBooking(doc.id)}
                    className="text-slate-400 hover:text-rose-600 cursor-pointer no-print"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Activity log */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-3 print-break-inside-avoid">
        <h3 className="text-base font-bold text-slate-900">Activity history</h3>
        {trip.activity.length === 0 ? (
          <p className="text-xs text-slate-400">No activity recorded yet.</p>
        ) : (
          <ol className="divide-y divide-slate-100 max-h-80 overflow-y-auto thin-scroll">
            {[...trip.activity].slice(0, 40).map((act) => (
              <li
                key={act.id}
                className="py-2.5 flex items-center justify-between gap-3 text-xs"
              >
                <span className="text-slate-800">
                  <strong className="font-semibold">{act.actor}</strong> ·{' '}
                  {act.summary}
                </span>
                <span className="font-mono text-slate-400 whitespace-nowrap shrink-0">
                  {new Date(act.createdAt).toLocaleDateString('en-US', {
                    month: 'short',
                    day: 'numeric',
                  })}
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
