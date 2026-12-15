import React from 'react';
import { ExternalLink, Loader2, MapPin, Sparkles } from 'lucide-react';
import { MapsGroundingInsight } from '../types/fixnow';

interface MapsGroundingPanelProps {
  insight: MapsGroundingInsight | null;
  loading: boolean;
  error: string | null;
  onRefresh?: () => void;
  title?: string;
}

export const MapsGroundingPanel: React.FC<MapsGroundingPanelProps> = ({
  insight,
  loading,
  error,
  onRefresh,
  title = 'Google Maps Location Context',
}) => {
  if (!loading && !insight && !error) return null;

  return (
    <div className="rounded-2xl border border-slate-200 bg-slate-50/90 p-4 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="inline-flex items-center gap-1.5 text-xs font-bold text-[#0B1B36]">
          <Sparkles className="w-3.5 h-3.5 text-emerald-700" />
          <span>{title}</span>
        </span>
        {onRefresh && (
          <button
            type="button"
            disabled={loading}
            onClick={onRefresh}
            className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-emerald-700 hover:text-emerald-800 hover:bg-emerald-50 disabled:opacity-50 inline-flex items-center justify-center text-center min-h-[34px]"
          >
            {loading ? 'Checking...' : 'Refresh'}
          </button>
        )}
      </div>

      {loading && (
        <div className="flex items-center gap-2 text-xs text-slate-600">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-700" />
          <span>Fetching live Google Maps area details...</span>
        </div>
      )}

      {error && !loading && (
        <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2">
          {error}
        </p>
      )}

      {insight && !loading && (
        <div className="space-y-2.5">
          <p className="text-xs text-slate-700 leading-relaxed whitespace-pre-line">
            {insight.summary}
          </p>

          {insight.links.length > 0 && (
            <div className="pt-1 border-t border-slate-200/80 space-y-1.5">
              <p className="text-[11px] font-semibold text-slate-500">
                Google Maps Places & References
              </p>
              <div className="flex flex-wrap gap-2">
                {insight.links.map((link) => (
                  <a
                    key={link.uri}
                    href={link.uri}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white border border-slate-200 hover:border-emerald-600/50 text-[11px] font-semibold text-emerald-800"
                  >
                    <MapPin className="w-3 h-3 text-emerald-700 shrink-0" />
                    <span className="truncate max-w-[200px]">{link.title}</span>
                    <ExternalLink className="w-3 h-3 shrink-0" />
                  </a>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
