import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUp,
  ChevronDown,
  ChevronUp,
  CornerUpLeft,
  CornerUpRight,
  Crosshair,
  ExternalLink,
  Flag,
  LocateFixed,
  Merge,
  Navigation,
  Play,
  RotateCw,
  Square,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { LatLngPoint, NavigationStep } from '../types/trip';
import { formatDistance, formatDuration, haversineKm } from '../utils/geo';

export interface LiveGpsState {
  position: LatLngPoint;
  heading: number | null;
  speedMps: number | null;
  accuracyMeters: number | null;
  isSimulated: boolean;
}

interface LiveNavigationPanelProps {
  steps: NavigationStep[];
  routePath: LatLngPoint[];
  totalDistanceMeters: number;
  totalDurationMillis: number;
  mapsUrl: string | null;
  activeGps: LiveGpsState | null;
  onGpsUpdate: (gps: LiveGpsState | null) => void;
  onFocusLocation: (pt: LatLngPoint) => void;
  onRerouteFromGps: (pt: LatLngPoint) => void;
  onRecenter: () => void;
  onClose: () => void;
  autoStartGps?: boolean;
}

function ManeuverIcon({ maneuver, className = 'w-7 h-7' }: { maneuver?: string; className?: string }) {
  const m = (maneuver ?? '').toUpperCase();
  if (m.includes('LEFT')) return <CornerUpLeft className={className} />;
  if (m.includes('RIGHT')) return <CornerUpRight className={className} />;
  if (m.includes('UTURN')) return <RotateCw className={className} />;
  if (m.includes('ROUNDABOUT')) return <RotateCw className={className} />;
  if (m.includes('MERGE') || m.includes('RAMP') || m.includes('FORK')) {
    return <Merge className={className} />;
  }
  if (m.includes('ARRIVE') || m.includes('DESTINATION')) {
    return <Flag className={className} />;
  }
  return <ArrowUp className={className} />;
}

export function LiveNavigationPanel({
  steps,
  routePath,
  totalDistanceMeters,
  totalDurationMillis,
  mapsUrl,
  activeGps,
  onGpsUpdate,
  onFocusLocation,
  onRerouteFromGps,
  onRecenter,
  onClose,
  autoStartGps = true,
}: LiveNavigationPanelProps) {
  const [mode, setMode] = useState<'idle' | 'gps' | 'preview'>('idle');
  const [currentStepIdx, setCurrentStepIdx] = useState(0);
  const [voiceEnabled, setVoiceEnabled] = useState(true);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [showAllSteps, setShowAllSteps] = useState(false);

  const watchIdRef = useRef<number | null>(null);
  const simTimerRef = useRef<number | null>(null);
  const lastSpokenStepRef = useRef<number>(-1);
  const autoStartedRef = useRef(false);
  const stepsRef = useRef(steps);
  stepsRef.current = steps;

  const currentStep = steps[currentStepIdx] ?? null;
  const nextStep = steps[currentStepIdx + 1] ?? null;

  const speak = (text: string) => {
    if (!voiceEnabled || typeof window === 'undefined' || !('speechSynthesis' in window)) {
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.rate = 1;
      utter.lang = 'en-US';
      window.speechSynthesis.speak(utter);
    } catch {
      // Ignore speech synthesis errors on restricted browsers
    }
  };

  // Announce current step when it changes during live GPS or preview
  useEffect(() => {
    if (mode === 'idle' || !currentStep) return;
    if (lastSpokenStepRef.current === currentStepIdx) return;
    lastSpokenStepRef.current = currentStepIdx;

    const distStr =
      currentStep.distanceMeters > 0
        ? `In ${formatDistance(currentStep.distanceMeters)}, `
        : '';
    speak(`${distStr}${currentStep.instructions}`);
  }, [mode, currentStepIdx, currentStep, voiceEnabled]);

  const stopAll = () => {
    if (watchIdRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    if (simTimerRef.current !== null) {
      window.clearInterval(simTimerRef.current);
      simTimerRef.current = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    lastSpokenStepRef.current = -1;
    setMode('idle');
    onGpsUpdate(null);
  };

  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
      if (simTimerRef.current !== null) {
        window.clearInterval(simTimerRef.current);
      }
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, []);

  const startLiveGps = () => {
    stopAll();
    setGpsError(null);

    if (!navigator.geolocation) {
      setGpsError('Live GPS is not available in this browser. Try Preview mode or open Google Maps.');
      return;
    }

    setMode('gps');
    setCurrentStepIdx(0);

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        const pt: LatLngPoint = {
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        };
        onGpsUpdate({
          position: pt,
          heading: Number.isFinite(pos.coords.heading) ? pos.coords.heading : null,
          speedMps: Number.isFinite(pos.coords.speed) ? pos.coords.speed : null,
          accuracyMeters: Number.isFinite(pos.coords.accuracy)
            ? Math.round(pos.coords.accuracy)
            : null,
          isSimulated: false,
        });

        // Auto-advance step when user approaches the end of the current step
        setCurrentStepIdx((idx) => {
          const currentSteps = stepsRef.current;
          const step = currentSteps[idx];
          if (step?.endLocation && haversineKm(pt, step.endLocation) < 0.08) {
            return Math.min(currentSteps.length - 1, idx + 1);
          }
          return idx;
        });
      },
      (err) => {
        setGpsError(
          err.code === 1
            ? 'Location access was denied. Allow location permission for live GPS, or use Preview mode.'
            : 'Could not lock onto GPS signal right now. Try Preview mode or open Google Maps.'
        );
        stopAll();
      },
      {
        enableHighAccuracy: true,
        maximumAge: 2000,
        timeout: 15000,
      }
    );
  };

  // Automatically enable live GPS tracking (and prompt for location permission)
  // once when the user opens Live Navigation.
  useEffect(() => {
    if (!autoStartGps || autoStartedRef.current) return;
    autoStartedRef.current = true;
    startLiveGps();
  }, [autoStartGps]);

  const startPreview = () => {
    stopAll();
    setGpsError(null);
    if (steps.length === 0) return;

    setMode('preview');
    setCurrentStepIdx(0);

    const firstPt = steps[0].startLocation ?? routePath[0];
    if (firstPt) {
      onGpsUpdate({
        position: firstPt,
        heading: 0,
        speedMps: 16.6, // ~60 km/h preview
        accuracyMeters: null,
        isSimulated: true,
      });
      onFocusLocation(firstPt);
    }

    simTimerRef.current = window.setInterval(() => {
      setCurrentStepIdx((prev) => {
        const next = prev + 1;
        if (next >= steps.length) {
          if (simTimerRef.current !== null) {
            window.clearInterval(simTimerRef.current);
            simTimerRef.current = null;
          }
          return prev;
        }
        const pt = steps[next].startLocation ?? steps[next].endLocation;
        if (pt) {
          onGpsUpdate({
            position: pt,
            heading: null,
            speedMps: 16.6,
            accuracyMeters: null,
            isSimulated: true,
          });
          onFocusLocation(pt);
        }
        return next;
      });
    }, 4500);
  };

  const remainingDistance = useMemo(() => {
    return steps
      .slice(currentStepIdx)
      .reduce((sum, s) => sum + (s.distanceMeters || 0), 0);
  }, [steps, currentStepIdx]);

  const remainingDuration = useMemo(() => {
    return steps
      .slice(currentStepIdx)
      .reduce((sum, s) => sum + (s.durationMillis || 0), 0);
  }, [steps, currentStepIdx]);

  const distToNextTurnMeters = useMemo(() => {
    if (!activeGps || !currentStep?.endLocation) {
      return currentStep?.distanceMeters ?? 0;
    }
    if (activeGps.isSimulated) return currentStep.distanceMeters;
    return Math.round(haversineKm(activeGps.position, currentStep.endLocation) * 1000);
  }, [activeGps, currentStep]);

  const isOffRoute = useMemo(() => {
    if (!activeGps || activeGps.isSimulated || routePath.length < 2) return false;
    const sampleStep = Math.max(1, Math.floor(routePath.length / 80));
    let minKm = Infinity;
    for (let i = 0; i < routePath.length; i += sampleStep) {
      const d = haversineKm(activeGps.position, routePath[i]);
      if (d < minKm) minKm = d;
    }
    return minKm > 0.15; // >150m from route path
  }, [activeGps, routePath]);

  const speedKmh =
    activeGps?.speedMps != null && activeGps.speedMps >= 0
      ? Math.round(activeGps.speedMps * 3.6)
      : null;

  return (
    <div className="bg-slate-900 text-white rounded-xl overflow-hidden shadow-lg border border-slate-800">
      {/* Top maneuver banner */}
      <div className="p-4 flex items-start justify-between gap-4 bg-teal-800">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="w-12 h-12 rounded-lg bg-white/15 flex items-center justify-center shrink-0">
            <ManeuverIcon maneuver={currentStep?.maneuver} className="w-7 h-7 text-white" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-mono text-teal-100 tabular-nums">
              {mode === 'gps'
                ? 'LIVE GPS'
                : mode === 'preview'
                ? 'ROUTE PREVIEW'
                : 'READY TO NAVIGATE'}
              {currentStep
                ? ` · ${formatDistance(distToNextTurnMeters)}`
                : ''}
            </p>
            <p className="text-base sm:text-lg font-bold leading-snug mt-0.5">
              {currentStep
                ? currentStep.instructions
                : 'Add a starting point and destination to load turn-by-turn steps.'}
            </p>
            {nextStep && (
              <p className="text-xs text-teal-100/90 mt-1 truncate">
                Then: {nextStep.instructions}
              </p>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            stopAll();
            onClose();
          }}
          aria-label="Exit navigation"
          className="p-1.5 rounded-lg text-teal-100 hover:text-white hover:bg-white/10 cursor-pointer shrink-0"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      {/* Live metrics bar */}
      <div className="px-4 py-3 grid grid-cols-3 sm:grid-cols-4 gap-3 bg-slate-900 border-b border-slate-800 text-xs">
        <div>
          <p className="text-slate-400">Remaining</p>
          <p className="font-mono font-semibold text-sm tabular-nums mt-0.5">
            {formatDistance(remainingDistance || totalDistanceMeters)}
          </p>
        </div>
        <div>
          <p className="text-slate-400">ETA duration</p>
          <p className="font-mono font-semibold text-sm tabular-nums mt-0.5">
            {formatDuration(remainingDuration || totalDurationMillis)}
          </p>
        </div>
        <div>
          <p className="text-slate-400">Step</p>
          <p className="font-mono font-semibold text-sm tabular-nums mt-0.5">
            {steps.length > 0 ? `${currentStepIdx + 1} / ${steps.length}` : '—'}
          </p>
        </div>
        <div className="hidden sm:block">
          <p className="text-slate-400">Speed</p>
          <p className="font-mono font-semibold text-sm tabular-nums mt-0.5">
            {speedKmh != null ? `${speedKmh} km/h` : '—'}
          </p>
        </div>
      </div>

      {/* Off-route alert */}
      {isOffRoute && activeGps && (
        <div className="px-4 py-2.5 bg-amber-500/15 border-b border-amber-500/30 flex items-center justify-between gap-3 text-xs text-amber-200">
          <span>You appear off the planned route.</span>
          <button
            type="button"
            onClick={() => onRerouteFromGps(activeGps.position)}
            className="px-3 py-1 bg-amber-400 text-slate-950 font-semibold rounded-md cursor-pointer hover:bg-amber-300 shrink-0"
          >
            Reroute from here
          </button>
        </div>
      )}

      {gpsError && (
        <div className="px-4 py-2.5 bg-rose-500/15 border-b border-rose-500/30 text-xs text-rose-200">
          {gpsError}
        </div>
      )}

      {/* Controls */}
      <div className="px-4 py-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {mode !== 'gps' ? (
            <button
              type="button"
              onClick={startLiveGps}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-teal-600 hover:bg-teal-500 text-white text-xs font-medium rounded-lg cursor-pointer"
            >
              <Navigation className="w-3.5 h-3.5" />
              Start live GPS
            </button>
          ) : (
            <button
              type="button"
              onClick={stopAll}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-rose-600 hover:bg-rose-500 text-white text-xs font-medium rounded-lg cursor-pointer"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              Stop GPS
            </button>
          )}

          {mode !== 'preview' ? (
            <button
              type="button"
              onClick={startPreview}
              disabled={steps.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-800 hover:bg-slate-700 text-slate-100 text-xs font-medium rounded-lg cursor-pointer disabled:opacity-40"
            >
              <Play className="w-3.5 h-3.5" />
              Preview turns
            </button>
          ) : (
            <button
              type="button"
              onClick={stopAll}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-slate-700 hover:bg-slate-600 text-white text-xs font-medium rounded-lg cursor-pointer"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              Stop preview
            </button>
          )}

          <button
            type="button"
            onClick={() => setVoiceEnabled((v) => !v)}
            aria-label={voiceEnabled ? 'Mute voice guidance' : 'Enable voice guidance'}
            className="inline-flex items-center gap-1 px-2.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs rounded-lg cursor-pointer"
          >
            {voiceEnabled ? (
              <Volume2 className="w-3.5 h-3.5 text-teal-400" />
            ) : (
              <VolumeX className="w-3.5 h-3.5 text-slate-400" />
            )}
            Voice
          </button>

          {activeGps && (
            <button
              type="button"
              onClick={onRecenter}
              className="inline-flex items-center gap-1 px-2.5 py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs rounded-lg cursor-pointer"
            >
              <LocateFixed className="w-3.5 h-3.5" />
              Recenter
            </button>
          )}
        </div>

        <div className="flex items-center gap-2">
          {mapsUrl && (
            <a
              href={mapsUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-white text-slate-900 hover:bg-slate-100 text-xs font-medium rounded-lg whitespace-nowrap"
            >
              <Crosshair className="w-3.5 h-3.5" />
              Open Google Maps Nav
              <ExternalLink className="w-3 h-3" />
            </a>
          )}
        </div>
      </div>

      {/* Collapsible turn-by-turn steps list */}
      {steps.length > 0 && (
        <div className="border-t border-slate-800">
          <button
            type="button"
            onClick={() => setShowAllSteps((v) => !v)}
            className="w-full px-4 py-2.5 flex items-center justify-between text-xs text-slate-300 hover:bg-slate-800/70 cursor-pointer"
          >
            <span>All turn-by-turn steps ({steps.length})</span>
            {showAllSteps ? (
              <ChevronUp className="w-3.5 h-3.5" />
            ) : (
              <ChevronDown className="w-3.5 h-3.5" />
            )}
          </button>

          {showAllSteps && (
            <ol className="max-h-60 overflow-y-auto thin-scroll divide-y divide-slate-800">
              {steps.map((step, idx) => {
                const isCurrent = idx === currentStepIdx;
                return (
                  <li key={step.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setCurrentStepIdx(idx);
                        const pt = step.startLocation ?? step.endLocation;
                        if (pt) onFocusLocation(pt);
                      }}
                      className={`w-full px-4 py-2.5 text-left flex items-start gap-3 text-xs cursor-pointer transition-colors ${
                        isCurrent ? 'bg-teal-900/50 text-white' : 'text-slate-300 hover:bg-slate-800/60'
                      }`}
                    >
                      <ManeuverIcon
                        maneuver={step.maneuver}
                        className={`w-4 h-4 shrink-0 mt-0.5 ${
                          isCurrent ? 'text-teal-300' : 'text-slate-500'
                        }`}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="leading-snug">{step.instructions}</p>
                        <p className="text-[11px] font-mono text-slate-400 mt-0.5 tabular-nums">
                          {formatDistance(step.distanceMeters)} · {formatDuration(step.durationMillis)}
                          {step.legToName ? ` · toward ${step.legToName}` : ''}
                        </p>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ol>
          )}
        </div>
      )}
    </div>
  );
}
