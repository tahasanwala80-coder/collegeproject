import { useState, useEffect } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import { ArrowLeft, Radio, Star, Users, AlertTriangle, Clock } from 'lucide-react';
import { apiFetch, getSocket } from '../api/client';
import { StatusChip } from '../components/StatusChip';
import { RouteMap } from '../components/RouteMap';
import { StopTimeline } from '../components/StopTimeline';

const MY_ROUTES_KEY = 'lnct_my_routes';

export function RouteDetailPage() {
  const { number } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [focusStop, setFocusStop] = useState(null);
  const [pinned, setPinned] = useState(() => {
    try {
      const list = JSON.parse(localStorage.getItem(MY_ROUTES_KEY) || '[]');
      return list.includes(Number(number));
    } catch {
      return false;
    }
  });

  useEffect(() => {
    let active = true;
    setLoading(true);
    apiFetch(`/api/routes/${number}`)
      .then((res) => {
        if (!active) return;
        setData(res);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err.message || 'Failed to load route');
        setLoading(false);
      });

    const socket = getSocket();
    socket.emit('subscribe:route', Number(number));
    const onUpdate = (updatedView) => {
      if (updatedView?.route?.number === Number(number)) {
        setData(updatedView);
      }
    };
    socket.on('route:update', onUpdate);

    return () => {
      active = false;
      socket.emit('unsubscribe:route', Number(number));
      socket.off('route:update', onUpdate);
    };
  }, [number]);

  function togglePin() {
    const num = Number(number);
    try {
      const list = JSON.parse(localStorage.getItem(MY_ROUTES_KEY) || '[]');
      const next = list.includes(num)
        ? list.filter((n) => n !== num)
        : [...list, num].sort((a, b) => a - b);
      localStorage.setItem(MY_ROUTES_KEY, JSON.stringify(next));
      setPinned(next.includes(num));
    } catch {
      // ignore storage errors
    }
  }

  if (loading) {
    return (
      <div className="space-y-4 animate-pulse">
        <div className="h-28 bg-white rounded-2xl border border-slate-200" />
        <div className="h-64 bg-slate-200 rounded-2xl" />
        <div className="h-64 bg-white rounded-2xl border border-slate-200" />
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="bg-white rounded-2xl border border-rose-200 p-6 text-center space-y-3">
        <p className="text-rose-700 font-semibold">{error || 'Route not found'}</p>
        <button
          type="button"
          onClick={() => navigate('/')}
          className="px-4 py-2 rounded-xl bg-lnct-navy text-white text-sm font-semibold"
        >
          Back to All Buses
        </button>
      </div>
    );
  }

  const { route, live, stops } = data;

  // Build headline matching UI requirement:
  // "Bus 7 is 6 min late, next stop Chetak Bridge, ETA 09:51"
  let headline = '';
  if (live.status === 'reached') {
    headline = `Bus ${route.number} has reached LNCT College`;
  } else if (live.has_live_data) {
    const timingText =
      live.delay_min > 2
        ? `${live.delay_min} min late`
        : live.delay_min < -1
        ? `${Math.abs(live.delay_min)} min early`
        : 'on time';
    headline = live.next_stop
      ? `Bus ${route.number} is ${timingText}, next stop ${live.next_stop.name}, ETA ${live.next_stop.revised_time}`
      : `Bus ${route.number} is ${timingText}`;
  } else {
    headline = `No live data — Showing scheduled timetable (${route.start_time} – ${route.end_time})`;
  }

  const cardBg =
    live.status_tier === 'red'
      ? 'border-rose-300 bg-rose-50/70'
      : live.status_tier === 'amber'
      ? 'border-amber-300 bg-amber-50/70'
      : live.status_tier === 'green'
      ? 'border-emerald-300 bg-emerald-50/70'
      : 'border-slate-200 bg-white';

  return (
    <div className="space-y-4">
      {/* Back & Action Row */}
      <div className="flex items-center justify-between gap-2">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-sm font-bold text-lnct-navy px-2.5 py-1.5 rounded-xl hover:bg-white transition"
        >
          <ArrowLeft className="w-4 h-4" /> All Buses
        </Link>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={togglePin}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-bold text-slate-700 shadow-sm"
          >
            <Star
              className={`w-4 h-4 ${
                pinned ? 'text-amber-500 fill-amber-500' : 'text-slate-400'
              }`}
            />
            {pinned ? 'Saved' : 'Save'}
          </button>
          <Link
            to={`/share?route=${route.number}`}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-lnct-crimson text-white text-xs font-bold shadow-sm hover:bg-red-800 transition"
          >
            <Radio className="w-3.5 h-3.5" /> I&apos;m on this bus
          </Link>
        </div>
      </div>

      {/* Top: Status Card */}
      <section className={`rounded-2xl border-2 p-4 shadow-sm space-y-2.5 ${cardBg}`}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Route {route.number} &middot; {route.name}
            </p>
            <h1 className="text-base sm:text-lg font-extrabold text-slate-900 mt-1 leading-snug">
              {headline}
            </h1>
          </div>
          <StatusChip live={live} size="lg" />
        </div>

        <div className="flex items-center flex-wrap gap-3 text-xs text-slate-600 pt-1">
          {live.has_live_data ? (
            <>
              <span className="inline-flex items-center gap-1 font-semibold">
                <Users className="w-3.5 h-3.5 text-lnct-navy" />
                {live.contributors} anonymous rider{live.contributors === 1 ? '' : 's'} sharing
              </span>
              {live.age_seconds != null && (
                <span className="inline-flex items-center gap-1">
                  <Clock className="w-3.5 h-3.5" />
                  Updated {live.age_seconds < 60 ? `${live.age_seconds}s` : `${Math.floor(live.age_seconds / 60)}m`} ago
                </span>
              )}
              {live.is_stale && (
                <span className="inline-flex items-center gap-1 text-amber-800 font-bold">
                  <AlertTriangle className="w-3.5 h-3.5" /> Live data stale (&gt;2 min)
                </span>
              )}
            </>
          ) : (
            <span className="text-slate-500">
              Nobody on this bus is sharing GPS right now. Tap &ldquo;I&apos;m on this bus&rdquo; if you&apos;re riding!
            </span>
          )}
        </div>
      </section>

      {/* Middle: Leaflet Map */}
      <RouteMap stops={stops} live={live} focusStop={focusStop} />

      {/* Bottom: Stop Timeline */}
      <StopTimeline
        stops={stops}
        hasLiveData={live.has_live_data}
        onSelectStop={(stop) => setFocusStop(stop)}
      />
    </div>
  );
}
