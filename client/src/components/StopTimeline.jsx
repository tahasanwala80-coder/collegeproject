import { CheckCircle2, MapPin, Navigation } from 'lucide-react';

export function StopTimeline({ stops = [], hasLiveData = false, onSelectStop }) {
  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-base font-bold text-lnct-navy">Stop Timeline</h2>
        <span className="text-xs font-medium text-slate-500">{stops.length} stops</span>
      </div>

      <div className="relative pl-6 space-y-0">
        {stops.map((stop, idx) => {
          const isLast = idx === stops.length - 1;
          const delayedEta =
            hasLiveData && !stop.passed && stop.revised_time !== stop.scheduled_time;

          return (
            <button
              key={stop.sequence}
              type="button"
              onClick={() => onSelectStop && onSelectStop(stop)}
              className={`w-full text-left relative pb-5 last:pb-1 group focus:outline-none`}
            >
              {/* Vertical connector line */}
              {!isLast && (
                <span
                  className={`absolute -left-[17px] top-4 bottom-0 w-0.5 ${
                    stop.passed ? 'bg-emerald-400' : 'bg-slate-200'
                  }`}
                />
              )}

              {/* Timeline node dot */}
              <span
                className={`absolute -left-6 top-0.5 w-4 h-4 rounded-full flex items-center justify-center border-2 ${
                  stop.is_next
                    ? 'bg-amber-500 border-amber-200 ring-4 ring-amber-100'
                    : stop.is_last_passed
                    ? 'bg-emerald-600 border-emerald-200 ring-4 ring-emerald-100'
                    : stop.passed
                    ? 'bg-emerald-500 border-emerald-500 text-white'
                    : isLast
                    ? 'bg-lnct-crimson border-rose-200'
                    : 'bg-white border-lnct-navy'
                }`}
              >
                {stop.passed && !stop.is_last_passed && (
                  <CheckCircle2 className="w-3 h-3 text-white" />
                )}
              </span>

              <div
                className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2 transition ${
                  stop.is_next
                    ? 'bg-amber-50 border border-amber-200'
                    : stop.is_last_passed
                    ? 'bg-emerald-50 border border-emerald-200'
                    : 'group-hover:bg-slate-50'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span
                      className={`font-semibold text-sm ${
                        stop.passed && !stop.is_last_passed
                          ? 'text-slate-400'
                          : 'text-slate-900'
                      }`}
                    >
                      {stop.name}
                    </span>
                    {stop.is_last_passed && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-600 text-white uppercase">
                        <Navigation className="w-2.5 h-2.5" /> Last Crossed
                      </span>
                    )}
                    {stop.is_next && (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-amber-500 text-white uppercase">
                        <MapPin className="w-2.5 h-2.5" /> Next Stop
                      </span>
                    )}
                    {stop.lat == null && (
                      <span className="text-[10px] text-rose-600 font-medium">
                        (No GPS pin)
                      </span>
                    )}
                  </div>
                </div>

                <div className="text-right shrink-0">
                  {delayedEta ? (
                    <div className="flex flex-col items-end">
                      <span className="text-sm font-bold text-amber-700">
                        {stop.revised_time}
                      </span>
                      <span className="text-[11px] text-slate-400 line-through">
                        {stop.scheduled_time}
                      </span>
                    </div>
                  ) : (
                    <span
                      className={`text-sm font-bold ${
                        stop.passed ? 'text-slate-400' : 'text-lnct-navy'
                      }`}
                    >
                      {stop.scheduled_time}
                    </span>
                  )}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
