import { useState } from 'react';
import { Camera, ExternalLink, MapPin, Star } from 'lucide-react';
import { usePlaceDetails } from '../hooks/usePlaceDetails';
import type { LivePhotoItem } from '../types/trip';

interface PlacePhotoFrameProps {
  photo?: LivePhotoItem | null;
  alt: string;
  aspectClass?: string;
  className?: string;
  fallbackTitle?: string;
  showAttribution?: boolean;
}

/**
 * Renders a live Google Places photo with required author attribution link
 * and a clean zero-broken-image CSS fallback container.
 */
export function PlacePhotoFrame({
  photo,
  alt,
  aspectClass = 'aspect-[16/10]',
  className = '',
  fallbackTitle,
  showAttribution = true,
}: PlacePhotoFrameProps) {
  const [failed, setFailed] = useState(false);

  if (!photo?.uri || failed) {
    return (
      <div
        className={`relative w-full ${aspectClass} bg-slate-100 flex flex-col items-center justify-center text-slate-400 p-4 overflow-hidden ${className}`}
        role="img"
        aria-label={alt}
      >
        <MapPin className="w-6 h-6 mb-1.5 stroke-[1.5] text-slate-300" />
        <span className="text-xs font-medium text-slate-500 text-center line-clamp-1">
          {fallbackTitle || alt}
        </span>
      </div>
    );
  }

  const primaryAttr = photo.attributions?.[0];

  return (
    <div className={`relative w-full ${aspectClass} overflow-hidden bg-slate-100 ${className}`}>
      <img
        src={photo.uri}
        alt={alt}
        referrerPolicy="no-referrer"
        loading="lazy"
        onError={() => setFailed(true)}
        className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
      />
      {showAttribution && primaryAttr && (
        <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 via-black/30 to-transparent px-2.5 pt-5 pb-1.5">
          {primaryAttr.uri ? (
            <a
              href={primaryAttr.uri}
              target="_blank"
              rel="noopener noreferrer"
              onClick={(e) => e.stopPropagation()}
              className="inline-flex items-center gap-1 text-[11px] text-white/90 hover:text-white hover:underline truncate max-w-full"
            >
              <Camera className="w-2.5 h-2.5 shrink-0" />
              <span className="truncate">{primaryAttr.displayName}</span>
            </a>
          ) : (
            <span className="inline-flex items-center gap-1 text-[11px] text-white/90 truncate max-w-full">
              <Camera className="w-2.5 h-2.5 shrink-0" />
              <span className="truncate">{primaryAttr.displayName}</span>
            </span>
          )}
        </div>
      )}
    </div>
  );
}

interface StopPhotoCardProps {
  placeId?: string;
  title: string;
  subtitle?: string;
  metaLine?: string;
  onClick?: () => void;
  action?: React.ReactNode;
}

export function StopPhotoCard({
  placeId,
  title,
  subtitle,
  metaLine,
  onClick,
  action,
}: StopPhotoCardProps) {
  const { details, isLoading } = usePlaceDetails(placeId);
  const heroPhoto = details?.photos?.[0] ?? null;

  return (
    <div
      onClick={onClick}
      className={`group bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col transition-colors hover:border-slate-300 ${
        onClick ? 'cursor-pointer' : ''
      }`}
    >
      {isLoading && !heroPhoto ? (
        <div className="aspect-[16/10] w-full bg-slate-100 animate-pulse" />
      ) : (
        <PlacePhotoFrame
          photo={heroPhoto}
          alt={title}
          fallbackTitle={title}
          aspectClass="aspect-[16/10]"
        />
      )}

      <div className="p-3.5 flex flex-col flex-1 gap-1.5">
        <div className="flex items-start justify-between gap-2">
          <h4 className="text-sm font-semibold text-slate-900 line-clamp-1">
            {title}
          </h4>
          {details?.rating != null && (
            <span className="inline-flex items-center gap-0.5 text-xs font-medium text-slate-700 tabular-nums shrink-0">
              <Star className="w-3 h-3 fill-amber-400 text-amber-400" />
              {details.rating.toFixed(1)}
            </span>
          )}
        </div>

        {(subtitle || details?.primaryTypeDisplayName) && (
          <p className="text-xs text-slate-500 line-clamp-1">
            {details?.primaryTypeDisplayName || subtitle}
          </p>
        )}

        {metaLine && (
          <p className="text-[11px] font-mono text-slate-500 tabular-nums mt-0.5">
            {metaLine}
          </p>
        )}

        {(action || details?.googleMapsURI) && (
          <div className="mt-auto pt-2 flex items-center justify-between gap-2 border-t border-slate-100">
            <div>{action}</div>
            {details?.googleMapsURI && (
              <a
                href={details.googleMapsURI}
                target="_blank"
                rel="noopener noreferrer"
                onClick={(e) => e.stopPropagation()}
                className="inline-flex items-center gap-1 text-[11px] text-slate-500 hover:text-teal-700 shrink-0"
              >
                Maps
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
