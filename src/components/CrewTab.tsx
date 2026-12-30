import { useState } from 'react';
import {
  Check,
  Pin,
  Plus,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  UserPlus,
} from 'lucide-react';
import type { ChecklistItem, Trip } from '../types/trip';
import { PlaceSearchInput, type SelectedPlaceResult } from './PlaceSearchInput';

interface CrewTabProps {
  trip: Trip;
  onAddTraveller: (name: string, upi?: string) => void;
  onRemoveTraveller: (id: string) => void;
  onAddPoll: (place: SelectedPlaceResult, suggestedDay?: number) => void;
  onPlaceResolved?: (place: SelectedPlaceResult) => void;
  onVotePoll: (pollId: string, voterId: string, dir: 'up' | 'down') => void;
  onPromotePoll: (pollId: string) => void;
  onDeletePoll: (pollId: string) => void;
  onAddChecklistItem: (
    label: string,
    category: ChecklistItem['category'],
    scope: 'group' | 'personal',
    assignedToId?: string
  ) => void;
  onToggleChecklistItem: (id: string) => void;
  onDeleteChecklistItem: (id: string) => void;
  onAddJournal: (day: number, authorId: string, title: string, body: string) => void;
  onTogglePinJournal: (id: string) => void;
  onDeleteJournal: (id: string) => void;
}

export function CrewTab({
  trip,
  onAddTraveller,
  onRemoveTraveller,
  onAddPoll,
  onPlaceResolved,
  onVotePoll,
  onPromotePoll,
  onDeletePoll,
  onAddChecklistItem,
  onToggleChecklistItem,
  onDeleteChecklistItem,
  onAddJournal,
  onTogglePinJournal,
  onDeleteJournal,
}: CrewTabProps) {
  const [newName, setNewName] = useState('');
  const [newUpi, setNewUpi] = useState('');
  const [activeVoterId, setActiveVoterId] = useState(trip.travellers[0]?.id ?? '');

  // Checklist form
  const [chkLabel, setChkLabel] = useState('');
  const [chkCat, setChkCat] = useState<ChecklistItem['category']>('gear');
  const [chkScope, setChkScope] = useState<'group' | 'personal'>('group');
  const [chkAssignee, setChkAssignee] = useState('');

  // Journal form
  const [jDay, setJDay] = useState(1);
  const [jTitle, setJTitle] = useState('');
  const [jBody, setJBody] = useState('');

  const voter =
    trip.travellers.find((t) => t.id === activeVoterId)?.id ??
    trip.travellers[0]?.id ??
    '';

  const doneCount = trip.checklist.filter((c) => c.done).length;
  const readyPct =
    trip.checklist.length > 0
      ? Math.round((doneCount / trip.checklist.length) * 100)
      : 0;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-2xl font-bold text-slate-900">
            Crew, polls &amp; packing
          </h2>
          <p className="text-sm text-slate-500 mt-0.5">
            Add unlimited travellers, vote on suggested stops before adding them to the route, and assign shared gear.
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs">
          <span className="text-slate-500">Acting as:</span>
          <select
            value={voter}
            onChange={(e) => setActiveVoterId(e.target.value)}
            className="h-9 px-2.5 bg-white border border-slate-200 rounded-lg text-xs font-medium text-slate-900 focus:outline-none focus:border-teal-600"
          >
            {trip.travellers.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Travellers */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-bold text-slate-900">
            Travellers ({trip.travellers.length})
          </h3>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {trip.travellers.map((t) => (
            <div
              key={t.id}
              className="border border-slate-200 rounded-lg p-3 flex items-center justify-between gap-2"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <div
                  className="w-8 h-8 rounded-full text-white text-xs font-bold flex items-center justify-center shrink-0"
                  style={{ backgroundColor: t.color }}
                >
                  {t.name.slice(0, 2).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 truncate">
                    {t.name}
                  </p>
                  <p className="text-[11px] text-slate-500 capitalize">
                    {t.upiOrHandle || t.role}
                  </p>
                </div>
              </div>
              {trip.travellers.length > 1 && (
                <button
                  type="button"
                  onClick={() => onRemoveTraveller(t.id)}
                  aria-label={`Remove ${t.name}`}
                  className="text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!newName.trim()) return;
            onAddTraveller(newName.trim(), newUpi.trim() || undefined);
            setNewName('');
            setNewUpi('');
          }}
          className="flex flex-col sm:flex-row gap-2 pt-2 border-t border-slate-100"
        >
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Friend's name"
            className="flex-1 h-9 px-3 border border-slate-200 rounded-lg text-sm focus:outline-none focus:border-teal-600"
          />
          <input
            type="text"
            value={newUpi}
            onChange={(e) => setNewUpi(e.target.value)}
            placeholder="UPI ID or payment handle (optional)"
            className="sm:w-64 h-9 px-3 border border-slate-200 rounded-lg text-sm font-mono focus:outline-none focus:border-teal-600"
          />
          <button
            type="submit"
            className="inline-flex items-center justify-center gap-1.5 px-4 h-9 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-lg cursor-pointer shrink-0"
          >
            <UserPlus className="w-3.5 h-3.5" />
            Add traveller
          </button>
        </form>
      </section>

      {/* Stop Voting / Polls */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div>
            <h3 className="text-base font-bold text-slate-900">
              Stop voting &amp; ideas
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Suggest a place on Google Maps, let the crew upvote or skip, then promote winners straight to the route.
            </p>
          </div>

          <PlaceSearchInput
            placeholder="Suggest a place for the group to vote on…"
            clearOnSelect
            leftIcon={<Plus className="w-4 h-4" />}
            onSelect={(p) => onAddPoll(p)}
            onPlaceResolved={onPlaceResolved}
          />

          {trip.polls.length === 0 ? (
            <p className="text-xs text-slate-400 py-6 text-center border border-dashed border-slate-200 rounded-lg">
              No ideas in voting yet. Search a spot above to start a group poll.
            </p>
          ) : (
            <div className="divide-y divide-slate-100">
              {trip.polls.map((poll) => {
                const upActive = poll.upvotes.includes(voter);
                const downActive = poll.downvotes.includes(voter);
                return (
                  <div
                    key={poll.id}
                    className="py-3 flex flex-col gap-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 truncate">
                          {poll.title}
                        </p>
                        <p className="text-xs text-slate-500 truncate">
                          {poll.subtitle || 'Suggested stop'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onDeletePoll(poll.id)}
                        className="text-slate-400 hover:text-rose-600 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => onVotePoll(poll.id, voter, 'up')}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-xs font-mono tabular-nums cursor-pointer ${
                            upActive
                              ? 'bg-teal-50 border-teal-600 text-teal-800'
                              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          <ThumbsUp className="w-3 h-3" />
                          {poll.upvotes.length}
                        </button>
                        <button
                          type="button"
                          onClick={() => onVotePoll(poll.id, voter, 'down')}
                          className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-md border text-xs font-mono tabular-nums cursor-pointer ${
                            downActive
                              ? 'bg-rose-50 border-rose-500 text-rose-700'
                              : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                          }`}
                        >
                          <ThumbsDown className="w-3 h-3" />
                          {poll.downvotes.length}
                        </button>
                      </div>

                      {poll.promotedToStopId ? (
                        <span className="text-xs font-medium text-teal-700">
                          Added to route
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onPromotePoll(poll.id)}
                          className="text-xs font-medium text-teal-700 hover:underline cursor-pointer"
                        >
                          Add to route →
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* Shared Packing & Gear Checklist */}
        <section className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-bold text-slate-900">
                Packing &amp; shared gear
              </h3>
              <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                {doneCount} of {trip.checklist.length} ready ({readyPct}%)
              </p>
            </div>
          </div>

          <div className="h-1.5 bg-slate-100 rounded-full overflow-hidden">
            <div
              className="h-full bg-teal-700 rounded-full transition-all"
              style={{ width: `${readyPct}%` }}
            />
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!chkLabel.trim()) return;
              onAddChecklistItem(
                chkLabel.trim(),
                chkCat,
                chkScope,
                chkAssignee || undefined
              );
              setChkLabel('');
            }}
            className="grid grid-cols-1 sm:grid-cols-12 gap-2"
          >
            <input
              type="text"
              value={chkLabel}
              onChange={(e) => setChkLabel(e.target.value)}
              placeholder="Add item (e.g., Power bank, Umbrella)"
              className="sm:col-span-5 h-9 px-3 border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-teal-600"
            />
            <select
              value={chkCat}
              onChange={(e) =>
                setChkCat(e.target.value as ChecklistItem['category'])
              }
              className="sm:col-span-3 h-9 px-2 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-teal-600"
            >
              <option value="documents">Documents</option>
              <option value="gear">Gear</option>
              <option value="clothing">Clothing</option>
              <option value="medical">Medical</option>
              <option value="bookings">Bookings</option>
            </select>
            <select
              value={chkAssignee}
              onChange={(e) => setChkAssignee(e.target.value)}
              className="sm:col-span-2 h-9 px-2 bg-white border border-slate-200 rounded-lg text-xs focus:outline-none focus:border-teal-600"
            >
              <option value="">Anyone</option>
              {trip.travellers.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <button
              type="submit"
              onClick={() => setChkScope('group')}
              className="sm:col-span-2 h-9 bg-slate-900 hover:bg-slate-800 text-white text-xs font-medium rounded-lg cursor-pointer"
            >
              Add
            </button>
          </form>

          <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto thin-scroll">
            {trip.checklist.map((item) => {
              const assignee = trip.travellers.find(
                (t) => t.id === item.assignedToId
              )?.name;
              return (
                <div
                  key={item.id}
                  className="py-2.5 flex items-center justify-between gap-2"
                >
                  <button
                    type="button"
                    onClick={() => onToggleChecklistItem(item.id)}
                    className="flex items-center gap-2.5 text-left min-w-0 flex-1 cursor-pointer"
                  >
                    <span
                      className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                        item.done
                          ? 'bg-teal-700 border-teal-700 text-white'
                          : 'border-slate-300'
                      }`}
                    >
                      {item.done && <Check className="w-3 h-3" />}
                    </span>
                    <div className="min-w-0">
                      <p
                        className={`text-sm truncate ${
                          item.done
                            ? 'line-through text-slate-400'
                            : 'text-slate-900'
                        }`}
                      >
                        {item.label}
                      </p>
                      <p className="text-[11px] text-slate-500 capitalize">
                        {item.category}
                        {assignee ? ` · Assigned to ${assignee}` : ''}
                      </p>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteChecklistItem(item.id)}
                    className="text-slate-400 hover:text-rose-600 cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Trip Journal & Notes */}
      <section className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
        <h3 className="text-base font-bold text-slate-900">
          Shared notes &amp; travel journal
        </h3>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!jTitle.trim() && !jBody.trim()) return;
            onAddJournal(jDay, voter, jTitle.trim() || `Day ${jDay} note`, jBody.trim());
            setJTitle('');
            setJBody('');
          }}
          className="grid grid-cols-1 sm:grid-cols-12 gap-2.5"
        >
          <select
            value={jDay}
            onChange={(e) => setJDay(Number(e.target.value))}
            className="sm:col-span-2 h-9 px-2.5 bg-white border border-slate-200 rounded-lg text-xs"
          >
            {Array.from({ length: trip.totalDays }, (_, i) => i + 1).map((d) => (
              <option key={d} value={d}>
                Day {d}
              </option>
            ))}
          </select>
          <input
            type="text"
            value={jTitle}
            onChange={(e) => setJTitle(e.target.value)}
            placeholder="Title (e.g., Local food tips, Meeting spot)"
            className="sm:col-span-4 h-9 px-3 border border-slate-200 rounded-lg text-sm focus:outline-none focus:border-teal-600"
          />
          <input
            type="text"
            value={jBody}
            onChange={(e) => setJBody(e.target.value)}
            placeholder="Write a note or highlight for the group…"
            className="sm:col-span-4 h-9 px-3 border border-slate-200 rounded-lg text-sm focus:outline-none focus:border-teal-600"
          />
          <button
            type="submit"
            className="sm:col-span-2 h-9 bg-teal-700 hover:bg-teal-800 text-white text-xs font-medium rounded-lg cursor-pointer"
          >
            Post note
          </button>
        </form>

        {trip.journal.length === 0 ? (
          <p className="text-xs text-slate-400 py-4 text-center">
            No shared notes yet. Pin reminders, dress codes, or favorite spots here.
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {[...trip.journal]
              .sort((a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned)))
              .map((entry) => {
                const author =
                  trip.travellers.find((t) => t.id === entry.authorId)?.name ??
                  'Traveller';
                return (
                  <div
                    key={entry.id}
                    className={`border rounded-lg p-3.5 space-y-1.5 ${
                      entry.pinned
                        ? 'border-teal-200 bg-teal-50/40'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-semibold text-slate-900">
                          {entry.title}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Day {entry.day} · {author}
                        </p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => onTogglePinJournal(entry.id)}
                          aria-label="Pin note"
                          className={`p-1 cursor-pointer ${
                            entry.pinned
                              ? 'text-teal-700'
                              : 'text-slate-400 hover:text-slate-700'
                          }`}
                        >
                          <Pin className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteJournal(entry.id)}
                          aria-label="Delete note"
                          className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                    {entry.body && (
                      <p className="text-xs text-slate-600 leading-relaxed">
                        {entry.body}
                      </p>
                    )}
                  </div>
                );
              })}
          </div>
        )}
      </section>
    </div>
  );
}
