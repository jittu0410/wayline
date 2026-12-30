import React, { useEffect, useId, useRef, useState } from 'react';
import { Loader2, MapPin, Search, X } from 'lucide-react';
import { useAutocompleteSuggestions } from '../hooks/useAutocompleteSuggestions';
import {
  fetchPlaceDetailsFromObject,
  isGetPlaceQuotaExhausted,
} from '../hooks/usePlaceDetails';
import type { LatLngPoint } from '../types/trip';

export interface SelectedPlaceResult {
  placeId: string;
  name: string;
  subtitle?: string;
  location?: LatLngPoint;
}

interface PlaceSearchInputProps {
  placeholder?: string;
  value?: string;
  biasCenter?: LatLngPoint | null;
  onSelect: (place: SelectedPlaceResult) => void;
  onPlaceResolved?: (place: SelectedPlaceResult) => void;
  onClear?: () => void;
  autoFocus?: boolean;
  label?: string;
  leftIcon?: React.ReactNode;
  className?: string;
  clearOnSelect?: boolean;
}

export function PlaceSearchInput({
  placeholder = 'Search city, landmark, restaurant, or address…',
  value = '',
  biasCenter = null,
  onSelect,
  onPlaceResolved,
  onClear,
  autoFocus = false,
  label,
  leftIcon,
  className = '',
  clearOnSelect = false,
}: PlaceSearchInputProps) {
  const listboxId = useId();
  const [query, setQuery] = useState(value);
  const [open, setOpen] = useState(false);
  const [selectError, setSelectError] = useState<string | null>(null);
  const [hasTyped, setHasTyped] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);

  const wrapperRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const isFocusedRef = useRef(false);
  const lastPropValueRef = useRef(value);
  const selectingRef = useRef(false);
  const handledByPointerRef = useRef(false);
  const pointerStartRef = useRef<{ x: number; y: number; index: number } | null>(null);
  const onPlaceResolvedRef = useRef(onPlaceResolved);
  onPlaceResolvedRef.current = onPlaceResolved;

  // Only sync external `value` changes when they actually changed and the user
  // is not actively editing this field.
  useEffect(() => {
    if (value !== lastPropValueRef.current) {
      lastPropValueRef.current = value;
      if (!isFocusedRef.current) {
        setQuery(value);
        setHasTyped(false);
      }
    }
  }, [value]);

  useEffect(() => {
    const handleOutside = (e: PointerEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
        setActiveIndex(-1);
        pointerStartRef.current = null;
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    return () => document.removeEventListener('pointerdown', handleOutside);
  }, []);

  const { suggestions, isLoading, error, retry, resetSession } =
    useAutocompleteSuggestions(hasTyped ? query : '', biasCenter);

  const validSuggestions = suggestions.filter((s) => Boolean(s.placePrediction));

  // Keep activeIndex in bounds when the suggestion list updates.
  useEffect(() => {
    setActiveIndex((prev) => {
      if (validSuggestions.length === 0) return -1;
      if (prev >= validSuggestions.length) return 0;
      return prev;
    });
  }, [validSuggestions.length]);

  const handleChoose = (
    suggestion: google.maps.places.AutocompleteSuggestion
  ) => {
    if (selectingRef.current) return;
    const pred = suggestion.placePrediction;
    if (!pred) return;

    selectingRef.current = true;
    pointerStartRef.current = null;

    const placeId = pred.placeId || '';
    const mainName =
      pred.mainText?.text || pred.text?.text || query.trim();
    const subtitle = pred.secondaryText?.text || undefined;

    // Convert prediction to Place BEFORE resetting the session token so the
    // AutocompleteSessionToken remains properly associated with the selection.
    let placeObj: google.maps.places.Place | null = null;
    try {
      placeObj = pred.toPlace();
    } catch (err) {
      console.error('Failed to convert prediction to Place:', err);
    }

    // Close dropdown and reset autocomplete synchronously so no stale results
    // or extra clicks can race with state updates.
    setOpen(false);
    setHasTyped(false);
    setActiveIndex(-1);
    setSelectError(null);
    const nextQuery = clearOnSelect ? '' : mainName;
    setQuery(nextQuery);
    lastPropValueRef.current = nextQuery;
    resetSession();

    // Commit the selected place immediately on the first click/tap.
    onSelect({
      placeId,
      name: mainName,
      subtitle,
    });

    // Fetch coordinates + rich details once through the shared inflight cache
    // so StopPhotoCard never fires a duplicate GetPlaceRequest for the same stop.
    if (
      placeObj &&
      typeof placeObj.fetchFields === 'function' &&
      !isGetPlaceQuotaExhausted()
    ) {
      void fetchPlaceDetailsFromObject(placeObj, placeId).then((details) => {
        if (!details?.location) return;
        onPlaceResolvedRef.current?.({
          placeId: details.placeId || placeId,
          name: details.displayName || mainName,
          subtitle: subtitle || details.formattedAddress || undefined,
          location: details.location,
        });
      });
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open || !hasTyped || validSuggestions.length === 0) {
      if (e.key === 'Escape') {
        setOpen(false);
        setActiveIndex(-1);
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) =>
        prev < validSuggestions.length - 1 ? prev + 1 : 0
      );
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) =>
        prev > 0 ? prev - 1 : validSuggestions.length - 1
      );
    } else if (e.key === 'Enter') {
      const targetIndex = activeIndex >= 0 ? activeIndex : 0;
      const target = validSuggestions[targetIndex];
      if (target) {
        e.preventDefault();
        handleChoose(target);
      }
    } else if (e.key === 'Escape') {
      e.preventDefault();
      setOpen(false);
      setActiveIndex(-1);
    }
  };

  const showDropdown = open && hasTyped && query.trim().length >= 2;

  return (
    <div ref={wrapperRef} className={`relative ${className}`}>
      {label && (
        <label className="block text-xs font-medium text-slate-600 mb-1.5">
          {label}
        </label>
      )}
      <div className="relative flex items-center">
        <span className="pointer-events-none absolute left-3 text-slate-400">
          {isLoading ? (
            <Loader2 className="w-4 h-4 animate-spin text-teal-600" />
          ) : (
            leftIcon ?? <Search className="w-4 h-4" />
          )}
        </span>
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded={showDropdown}
          aria-controls={listboxId}
          aria-autocomplete="list"
          aria-activedescendant={
            showDropdown && activeIndex >= 0
              ? `${listboxId}-opt-${activeIndex}`
              : undefined
          }
          value={query}
          autoFocus={autoFocus}
          placeholder={placeholder}
          onChange={(e) => {
            selectingRef.current = false;
            handledByPointerRef.current = false;
            setQuery(e.target.value);
            setHasTyped(true);
            setActiveIndex(-1);
            setSelectError(null);
            setOpen(true);
          }}
          onFocus={() => {
            isFocusedRef.current = true;
            if (hasTyped && query.trim().length >= 2) {
              selectingRef.current = false;
              setOpen(true);
            }
          }}
          onBlur={() => {
            isFocusedRef.current = false;
          }}
          onKeyDown={handleKeyDown}
          className="w-full h-10 pl-9 pr-8 bg-white border border-slate-200 rounded-lg text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-teal-600/20 focus:border-teal-600 transition-colors"
        />
        {(query || onClear) && query.length > 0 && (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              selectingRef.current = false;
              handledByPointerRef.current = false;
              setQuery('');
              lastPropValueRef.current = '';
              setHasTyped(false);
              setOpen(false);
              setActiveIndex(-1);
              setSelectError(null);
              resetSession();
              onClear?.();
              inputRef.current?.focus();
            }}
            className="absolute right-2 p-1 text-slate-400 hover:text-slate-700 cursor-pointer rounded"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {selectError && (
        <p className="mt-1 text-xs text-rose-600">{selectError}</p>
      )}

      {showDropdown && (
        <div className="absolute left-0 right-0 mt-1.5 z-40 bg-white border border-slate-200 rounded-lg shadow-lg overflow-hidden max-h-72 overflow-y-auto thin-scroll">
          {error ? (
            <div className="p-3 text-xs text-slate-600 flex items-center justify-between gap-3">
              <span>Unable to fetch suggestions right now.</span>
              <button
                type="button"
                onClick={() => {
                  selectingRef.current = false;
                  retry();
                }}
                className="text-teal-700 font-medium hover:underline cursor-pointer shrink-0"
              >
                Retry
              </button>
            </div>
          ) : isLoading && validSuggestions.length === 0 ? (
            <div className="p-3 text-xs text-slate-500 flex items-center gap-2">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Searching places…
            </div>
          ) : validSuggestions.length === 0 ? (
            <div className="p-3 text-xs text-slate-500">
              No matching places found for "{query.trim()}".
            </div>
          ) : (
            <ul id={listboxId} role="listbox" className="divide-y divide-slate-100">
              {validSuggestions.map((s, idx) => {
                const pred = s.placePrediction!;
                const primaryText = pred.mainText?.text || pred.text?.text || '';
                const secondaryText = pred.secondaryText?.text;
                const isActive = idx === activeIndex;
                return (
                  <li
                    key={pred.placeId || `${idx}-${primaryText}`}
                    id={`${listboxId}-opt-${idx}`}
                    role="option"
                    aria-selected={isActive}
                  >
                    <button
                      type="button"
                      tabIndex={-1}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onPointerDown={(e) => {
                        if (e.pointerType === 'mouse') {
                          if (e.button !== 0) return;
                          e.preventDefault();
                          handledByPointerRef.current = true;
                          handleChoose(s);
                        } else {
                          pointerStartRef.current = {
                            x: e.clientX,
                            y: e.clientY,
                            index: idx,
                          };
                        }
                      }}
                      onPointerUp={(e) => {
                        if (e.pointerType === 'mouse') return;
                        const start = pointerStartRef.current;
                        pointerStartRef.current = null;
                        if (!start || start.index !== idx) return;
                        const dx = Math.abs(e.clientX - start.x);
                        const dy = Math.abs(e.clientY - start.y);
                        if (dx < 10 && dy < 10) {
                          e.preventDefault();
                          handledByPointerRef.current = true;
                          handleChoose(s);
                        }
                      }}
                      onPointerCancel={() => {
                        pointerStartRef.current = null;
                      }}
                      onClick={() => {
                        if (handledByPointerRef.current) {
                          handledByPointerRef.current = false;
                          return;
                        }
                        handleChoose(s);
                      }}
                      className={`w-full px-3 py-2.5 text-left transition-colors flex items-start gap-2.5 cursor-pointer select-none ${
                        isActive ? 'bg-slate-100' : 'hover:bg-slate-50'
                      }`}
                    >
                      <MapPin className="w-4 h-4 text-slate-400 shrink-0 mt-0.5" />
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium text-slate-900 truncate">
                          {primaryText}
                        </p>
                        {secondaryText && (
                          <p className="text-xs text-slate-500 truncate mt-0.5">
                            {secondaryText}
                          </p>
                        )}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
