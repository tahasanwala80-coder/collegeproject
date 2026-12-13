import { useState, useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import Fuse from 'fuse.js';
import { Search, Star, Clock, MapPin, ChevronRight, X, Users } from 'lucide-react';
import { apiFetch, getSocket } from '../api/client';
import { StatusChip } from '../components/StatusChip';
import { RouteCardSkeleton } from '../components/LoadingSkeleton';

const MY_ROUTES_KEY = 'lnct_my_routes';

export function HomePage() {
  const [routes, setRoutes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [myRoutes, setMyRoutes] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem(MY_ROUTES_KEY) || '[]');
    } catch {
      return [];
    }
  });

  useEffect(() => {
    let active = true;
    apiFetch('/api/routes')
      .then((res) => {
        if (!active) return;
        setRoutes(res.routes || []);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setError(err.message || 'Could not load bus routes');
        setLoading(false);
      });

    const socket = getSocket();
    const onSummary = (payload) => {
      if (!payload?.route) return;
      setRoutes((prev) =>
        prev.map((item) =>
          item.route.number === payload.route.number
            ? { ...item, live: payload.live }
            : item
        )
      );
    };
    socket.on('routes:summary', onSummary);

    return () => {
      active = false;
      socket.off('routes:summary', onSummary);
    };
  }, []);

  function togglePin(routeNumber, e) {
    e.preventDefault();
    e.stopPropagation();
    setMyRoutes((prev) => {
      const next = prev.includes(routeNumber)
        ? prev.filter((n) => n !== routeNumber)
        : [...prev, routeNumber].sort((a, b) => a - b);
      localStorage.setItem(MY_ROUTES_KEY, JSON.stringify(next));
      return next;
    });
  }

  // Build deduplicated stop index with every passing route & scheduled time
  const stopIndex = useMemo(() => {
    const map = new Map();
    for (const item of routes) {
      for (const s of item.stops || []) {
        if (!map.has(s.stop_id)) {
          map.set(s.stop_id, {
            stop_id: s.stop_id,
            name: s.name,
            passingRoutes: [],
          });
        }
        map.get(s.stop_id).passingRoutes.push({
          number: item.route.number,
          name: item.route.name,
          scheduled_time: s.scheduled_time,
          revised_time: s.revised_time,
          live: item.live,
        });
      }
    }
    return Array.from(map.values());
  }, [routes]);

  const stopFuse = useMemo(
    () =>
      new Fuse(stopIndex, {
        keys: ['name'],
        threshold: 0.38,
        ignoreLocation: true,
      }),
    [stopIndex]
  );

  const routeFuse = useMemo(
    () =>
      new Fuse(routes, {
        keys: [
          { name: 'route.number', weight: 0.5 },
          { name: 'route.name', weight: 0.35 },
          { name: 'stops.name', weight: 0.15 },
        ],
        threshold: 0.36,
        ignoreLocation: true,
      }),
    [routes]
  );

  const trimmed = query.trim();

  const matchingStops = useMemo(() => {
    if (!trimmed) return [];
    // If purely numeric, prioritize route number matches over stop search
    if (/^\d+$/.test(trimmed)) return [];
    return stopFuse.search(trimmed, { limit: 6 }).map((r) => r.item);
  }, [trimmed, stopFuse]);

  const filteredRoutes = useMemo(() => {
    let list = routes;
    if (trimmed) {
      const numMatch = trimmed.match(/^(?:route\s*)?(\d+)$/i);
      if (numMatch) {
        const target = numMatch[1];
        list = routes.filter((r) => String(r.route.number).startsWith(target));
      } else {
        list = routeFuse.search(trimmed).map((r) => r.item);
      }
    }
    // Sort live running routes to top, then by route number
    return [...list].sort((a, b) => {
      const aLive = a.live?.status === 'running' ? 0 : a.live?.status === 'reached' ? 1 : 2;
      const bLive = b.live?.status === 'running' ? 0 : b.live?.status === 'reached' ? 1 : 2;
      if (aLive !== bLive) return aLive - bLive;
      return a.route.number - b.route.number;
    });
  }, [routes, trimmed, routeFuse]);

  const pinnedRoutes = useMemo(
    () => routes.filter((r) => myRoutes.includes(r.route.number)),
    [routes, myRoutes]
  );

  const liveCount = useMemo(
    () => routes.filter((r) => r.live?.status === 'running').length,
    [routes]
  );

  return (
    <div className="space-y-5">
      {/* Search Bar */}
      <div className="sticky top-14 z-30 bg-lnct-surface/95 backdrop-blur pt-1 pb-2">
        <div className="relative">
          <Search className="w-5 h-5 text-slate-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search stop (e.g. Chetak, Kolar) or bus no. (1-30)"
            className="w-full h-13 pl-12 pr-11 py-3.5 rounded-2xl bg-white border-2 border-slate-200 focus:border-lnct-navy focus:outline-none text-base font-medium shadow-sm placeholder:text-slate-400"
          />
          {query && (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="absolute right-3 top-1/2 -translate-y-1/2 p-1.5 rounded-full text-slate-400 hover:bg-slate-100"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-2xl p-4 text-sm font-medium">
          {error}
        </div>
      )}

      {/* Matching Stops (when searching by stop name) */}
      {matchingStops.length > 0 && (
        <section className="space-y-2.5">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 px-1">
            Stops matching &ldquo;{trimmed}&rdquo;
          </h2>
          {matchingStops.map((stop) => (
            <div
              key={stop.stop_id}
              className="bg-white rounded-2xl border border-slate-200 shadow-sm p-3.5 space-y-2.5"
            >
              <div className="flex items-center gap-2 text-lnct-navy font-bold text-sm">
                <MapPin className="w-4 h-4 text-lnct-crimson shrink-0" />
                <span>{stop.name}</span>
                <span className="text-xs font-medium text-slate-400 ml-auto">
                  {stop.passingRoutes.length} route{stop.passingRoutes.length > 1 ? 's' : ''}
                </span>
              </div>
              <div className="divide-y divide-slate-100">
                {stop.passingRoutes.map((pr) => (
                  <Link
                    key={`${stop.stop_id}-${pr.number}`}
                    to={`/route/${pr.number}`}
                    className="flex items-center justify-between py-2.5 px-1 hover:bg-slate-50 rounded-lg transition"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className="w-8 h-8 rounded-lg bg-lnct-navy text-white text-xs font-extrabold flex items-center justify-center shrink-0">
                        {pr.number}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-800 truncate">
                          {pr.name}
                        </p>
                        <p className="text-xs text-slate-500 flex items-center gap-1">
                          <Clock className="w-3 h-3" />
                          Scheduled {pr.scheduled_time}
                          {pr.revised_time !== pr.scheduled_time && (
                            <span className="text-amber-700 font-semibold">
                              &rarr; ETA {pr.revised_time}
                            </span>
                          )}
                        </p>
                      </div>
                    </div>
                    <StatusChip live={pr.live} />
                  </Link>
                ))}
              </div>
            </div>
          ))}
        </section>
      )}

      {/* My Routes Shortcuts */}
      {!trimmed && pinnedRoutes.length > 0 && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
              <Star className="w-3.5 h-3.5 text-amber-500 fill-amber-500" />
              My Routes
            </h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {pinnedRoutes.map((item) => (
              <RouteCard
                key={`pin-${item.route.number}`}
                item={item}
                pinned
                onTogglePin={togglePin}
              />
            ))}
          </div>
        </section>
      )}

      {/* All / Filtered Buses */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            {trimmed
              ? `Matching Buses (${filteredRoutes.length})`
              : `All Buses (${routes.length})`}
          </h2>
          {!loading && (
            <span className="text-xs font-semibold text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
              {liveCount} Live Now
            </span>
          )}
        </div>

        {loading ? (
          <div className="space-y-3">
            {[1, 2, 3, 4, 5].map((n) => (
              <RouteCardSkeleton key={n} />
            ))}
          </div>
        ) : filteredRoutes.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-slate-500 text-sm">
            No routes matched &ldquo;{trimmed}&rdquo;. Try another stop name or route number (1–30).
          </div>
        ) : (
          <div className="space-y-2.5">
            {filteredRoutes.map((item) => (
              <RouteCard
                key={item.route.number}
                item={item}
                pinned={myRoutes.includes(item.route.number)}
                onTogglePin={togglePin}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function RouteCard({ item, pinned, onTogglePin }) {
  const { route, live } = item;
  return (
    <Link
      to={`/route/${route.number}`}
      className="block bg-white rounded-2xl border border-slate-200 hover:border-lnct-navy/40 shadow-sm p-3.5 transition active:scale-[0.99]"
    >
      <div className="flex items-center gap-3">
        <div className="w-12 h-12 rounded-xl bg-lnct-navy text-white flex flex-col items-center justify-center shrink-0">
          <span className="text-[10px] uppercase tracking-wider opacity-75 font-semibold">
            Bus
          </span>
          <span className="text-lg font-extrabold leading-none">{route.number}</span>
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-bold text-slate-900 text-sm sm:text-base truncate">
              {route.name}
            </h3>
            <button
              type="button"
              onClick={(e) => onTogglePin(route.number, e)}
              aria-label={pinned ? 'Unpin route' : 'Save to My Routes'}
              className="p-1.5 -m-1 rounded-full hover:bg-slate-100 shrink-0"
            >
              <Star
                className={`w-4 h-4 ${
                  pinned ? 'text-amber-500 fill-amber-500' : 'text-slate-300'
                }`}
              />
            </button>
          </div>

          <div className="mt-1.5 flex items-center justify-between gap-2 flex-wrap">
            <StatusChip live={live} />
            <div className="text-xs text-slate-500 flex items-center gap-2">
              {live?.has_live_data && live.contributors > 0 && (
                <span className="inline-flex items-center gap-1 text-slate-600 font-medium">
                  <Users className="w-3 h-3" /> {live.contributors}
                </span>
              )}
              <span>
                {route.start_time} &rarr; {route.end_time}
              </span>
              <ChevronRight className="w-4 h-4 text-slate-400" />
            </div>
          </div>

          {live?.has_live_data && live.next_stop && (
            <p className="mt-1.5 text-xs font-medium text-lnct-navy bg-slate-50 rounded-lg px-2.5 py-1">
              Next: <b>{live.next_stop.name}</b> &middot; ETA{' '}
              <b>{live.next_stop.revised_time}</b>
            </p>
          )}
        </div>
      </div>
    </Link>
  );
}
