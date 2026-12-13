export function StatusChip({ live, size = 'sm' }) {
  const tier = live?.status_tier || 'grey';
  const label = live?.status_label || 'No live data';

  const palette = {
    green: 'bg-emerald-100 text-emerald-900 border-emerald-300',
    amber: 'bg-amber-100 text-amber-950 border-amber-300',
    red: 'bg-rose-100 text-rose-900 border-rose-300',
    grey: 'bg-slate-100 text-slate-700 border-slate-300',
  };

  const dot = {
    green: 'bg-emerald-600',
    amber: 'bg-amber-500',
    red: 'bg-rose-600',
    grey: 'bg-slate-400',
  };

  const pad = size === 'lg' ? 'px-3 py-1.5 text-sm' : 'px-2.5 py-1 text-xs';

  return (
    <span
      className={`inline-flex items-center gap-1.5 font-semibold rounded-full border whitespace-nowrap ${palette[tier] || palette.grey} ${pad}`}
    >
      <span
        className={`w-2 h-2 rounded-full ${dot[tier] || dot.grey} ${
          live?.status === 'running' && !live?.is_stale ? 'animate-pulse' : ''
        }`}
      />
      <span>{label}</span>
      {live?.is_stale && <span className="text-[10px] opacity-75">(Stale)</span>}
    </span>
  );
}
