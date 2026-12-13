import { useState, useEffect, useRef } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import {
  Radio,
  ShieldCheck,
  MapPin,
  AlertCircle,
  CheckCircle2,
  Square,
  LocateFixed,
  LogOut,
} from 'lucide-react';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';

export function SharePage() {
  const [searchParams] = useSearchParams();
  const preselectedRoute = searchParams.get('route');
  const { user, loginStudent, logout } = useAuth();

  // Login state
  const [collegeId, setCollegeId] = useState('');
  const [authError, setAuthError] = useState('');
  const [authLoading, setAuthLoading] = useState(false);

  // Location & eligible routes state
  const [locating, setLocating] = useState(false);
  const [locError, setLocError] = useState('');
  const [currentPos, setCurrentPos] = useState(null);
  const [eligibleRoutes, setEligibleRoutes] = useState([]);
  const [selectedRouteNum, setSelectedRouteNum] = useState(
    preselectedRoute ? Number(preselectedRoute) : null
  );

  // Consent & active sharing state
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [lastPingInfo, setLastPingInfo] = useState(null);
  const [pingError, setPingError] = useState('');
  const [reachedMessage, setReachedMessage] = useState('');

  const watchIdRef = useRef(null);
  const latestCoordsRef = useRef(null);
  const intervalRef = useRef(null);
  const sharingRouteRef = useRef(null);

  useEffect(() => {
    return () => {
      cleanupWatchers();
    };
  }, []);

  function cleanupWatchers() {
    if (watchIdRef.current != null && navigator.geolocation) {
      navigator.geolocation.clearWatch(watchIdRef.current);
      watchIdRef.current = null;
    }
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }

  async function handleStudentLogin(e) {
    e.preventDefault();
    setAuthError('');
    setAuthLoading(true);
    try {
      await loginStudent(collegeId);
    } catch (err) {
      setAuthError(err.message);
    } finally {
      setAuthLoading(false);
    }
  }

  function detectNearbyRoutes() {
    if (!navigator.geolocation) {
      setLocError('Geolocation is not supported by your browser.');
      return;
    }
    setLocating(true);
    setLocError('');
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const { latitude, longitude, accuracy } = pos.coords;
        setCurrentPos({ lat: latitude, lng: longitude, accuracy: Math.round(accuracy) });
        try {
          const res = await apiFetch(
            `/api/routes/nearby?lat=${latitude}&lng=${longitude}`
          );
          const list = res.eligible_routes || [];
          setEligibleRoutes(list);
          if (preselectedRoute) {
            const match = list.find((r) => r.number === Number(preselectedRoute));
            if (match) {
              setSelectedRouteNum(match.number);
            } else {
              setSelectedRouteNum(list[0]?.number || null);
            }
          } else {
            setSelectedRouteNum(list[0]?.number || null);
          }
        } catch (err) {
          setLocError(err.message);
        } finally {
          setLocating(false);
        }
      },
      (err) => {
        setLocating(false);
        setLocError(
          err.code === 1
            ? 'Location permission denied. Please enable GPS permission in your browser.'
            : 'Unable to determine your GPS position. Move near a bus window and try again.'
        );
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 5000 }
    );
  }

  useEffect(() => {
    if (user && !sharing) {
      detectNearbyRoutes();
    }
  }, [user]);

  async function sendPing(routeNumber, coords) {
    if (!coords) return;
    try {
      const res = await apiFetch('/api/live/ping', {
        method: 'POST',
        body: JSON.stringify({
          route_number: routeNumber,
          lat: coords.latitude,
          lng: coords.longitude,
          accuracy: coords.accuracy,
          ts: Date.now(),
        }),
      });
      setPingError('');
      setLastPingInfo({
        at: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
        accuracy: Math.round(coords.accuracy),
        live: res.live,
      });

      if (res.auto_stopped) {
        cleanupWatchers();
        setSharing(false);
        setReachedMessage(
          `Bus ${routeNumber} entered LNCT College geofence. Sharing stopped automatically!`
        );
      }
    } catch (err) {
      setPingError(err.message);
    }
  }

  function startSharing() {
    if (!selectedRouteNum || !consentAccepted || !navigator.geolocation) return;
    setPingError('');
    setReachedMessage('');
    setSharing(true);
    sharingRouteRef.current = selectedRouteNum;

    if (currentPos) {
      const initial = {
        latitude: currentPos.lat,
        longitude: currentPos.lng,
        accuracy: currentPos.accuracy,
      };
      latestCoordsRef.current = initial;
      sendPing(selectedRouteNum, initial);
    }

    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        latestCoordsRef.current = pos.coords;
      },
      (err) => {
        setPingError(`GPS error: ${err.message}`);
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
    );

    // Send GPS update every 12 seconds (within 10-15s requirement)
    intervalRef.current = setInterval(() => {
      if (latestCoordsRef.current) {
        sendPing(sharingRouteRef.current, latestCoordsRef.current);
      }
    }, 12000);
  }

  async function stopSharing() {
    const rNum = sharingRouteRef.current || selectedRouteNum;
    cleanupWatchers();
    setSharing(false);
    if (rNum) {
      try {
        await apiFetch('/api/live/stop', {
          method: 'POST',
          body: JSON.stringify({ route_number: rNum }),
        });
      } catch {
        // ignore network errors on stop
      }
    }
  }

  // Step 1: College ID / Roll Number Login Gate
  if (!user) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-lnct-navy/10 text-lnct-navy flex items-center justify-center">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-lg font-extrabold text-lnct-navy">
              Student Verification
            </h1>
            <p className="text-xs text-slate-500">
              Sign in with your LNCT roll number or college email to prevent fake bus reports.
            </p>
          </div>
        </div>

        <form onSubmit={handleStudentLogin} className="space-y-3">
          <label className="block">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-600">
              Roll Number or College Email
            </span>
            <input
              type="text"
              required
              value={collegeId}
              onChange={(e) => setCollegeId(e.target.value)}
              placeholder="e.g. 0103CS221045 or name@lnct.ac.in"
              className="mt-1.5 w-full px-3.5 py-3 rounded-xl border-2 border-slate-200 focus:border-lnct-navy focus:outline-none text-sm font-medium"
            />
          </label>

          {authError && (
            <p className="text-xs font-semibold text-rose-600 bg-rose-50 p-2.5 rounded-xl">
              {authError}
            </p>
          )}

          <button
            type="submit"
            disabled={authLoading}
            className="w-full py-3.5 rounded-xl bg-lnct-navy text-white font-bold text-sm shadow-sm hover:bg-lnct-navyDark disabled:opacity-60"
          >
            {authLoading ? 'Verifying...' : 'Continue to Bus Sharing'}
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Signed-in Banner */}
      <div className="bg-white rounded-2xl border border-slate-200 px-4 py-3 flex items-center justify-between">
        <div className="text-xs">
          <span className="text-slate-500">Signed in as </span>
          <span className="font-bold text-lnct-navy">{user.college_id}</span>
        </div>
        {!sharing && (
          <button
            type="button"
            onClick={logout}
            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-500 hover:text-rose-600"
          >
            <LogOut className="w-3.5 h-3.5" /> Switch ID
          </button>
        )}
      </div>

      {reachedMessage && (
        <div className="bg-emerald-50 border-2 border-emerald-300 rounded-2xl p-4 flex items-start gap-3">
          <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
          <div className="text-sm font-semibold text-emerald-900">
            {reachedMessage}
          </div>
        </div>
      )}

      {/* Active Sharing Screen */}
      {sharing ? (
        <div className="bg-white rounded-2xl border-2 border-lnct-crimson shadow-md p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <span className="w-3 h-3 rounded-full bg-lnct-crimson animate-ping" />
              <h1 className="text-lg font-extrabold text-slate-900">
                Sharing Bus {selectedRouteNum} Live
              </h1>
            </div>
            <Link
              to={`/route/${selectedRouteNum}`}
              className="text-xs font-bold text-lnct-navy underline"
            >
              View Map
            </Link>
          </div>

          <p className="text-xs text-slate-600 bg-slate-50 rounded-xl p-3">
            Your identity is hidden. Other students only see the bus marker on Route{' '}
            <b>{selectedRouteNum}</b>. Sharing auto-stops at LNCT College or after 15 min without updates.
          </p>

          {lastPingInfo && (
            <div className="grid grid-cols-2 gap-2.5 text-xs">
              <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3">
                <span className="text-emerald-700 font-semibold block">Last Ping</span>
                <span className="text-sm font-extrabold text-emerald-950">
                  {lastPingInfo.at}
                </span>
                <span className="block text-[11px] text-emerald-700">
                  Accuracy &plusmn;{lastPingInfo.accuracy}m
                </span>
              </div>
              <div className="bg-slate-50 border border-slate-200 rounded-xl p-3">
                <span className="text-slate-500 font-semibold block">Computed Status</span>
                <span className="text-sm font-extrabold text-lnct-navy">
                  {lastPingInfo.live?.status_label || 'Running'}
                </span>
                {lastPingInfo.live?.next_stop && (
                  <span className="block text-[11px] text-slate-600 truncate">
                    Next: {lastPingInfo.live.next_stop.name}
                  </span>
                )}
              </div>
            </div>
          )}

          {pingError && (
            <div className="bg-amber-50 border border-amber-300 text-amber-900 rounded-xl p-3 text-xs font-medium flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{pingError}</span>
            </div>
          )}

          <button
            type="button"
            onClick={stopSharing}
            className="w-full py-4 rounded-2xl bg-lnct-crimson text-white font-extrabold text-base shadow-md flex items-center justify-center gap-2 hover:bg-red-800 active:scale-[0.99]"
          >
            <Square className="w-5 h-5 fill-white" /> Stop Sharing Location
          </button>
        </div>
      ) : (
        /* Setup & Consent Screen */
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h1 className="text-lg font-extrabold text-lnct-navy flex items-center gap-2">
                <Radio className="w-5 h-5 text-lnct-crimson" />
                I&apos;m on this bus
              </h1>
              <p className="text-xs text-slate-500 mt-0.5">
                Only routes within 300 m of your GPS position are shown.
              </p>
            </div>
            <button
              type="button"
              onClick={detectNearbyRoutes}
              disabled={locating}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-bold text-lnct-navy"
            >
              <LocateFixed className="w-4 h-4" />
              {locating ? 'Locating...' : 'Refresh GPS'}
            </button>
          </div>

          {locError && (
            <div className="bg-rose-50 border border-rose-200 text-rose-800 rounded-xl p-3 text-xs font-medium">
              {locError}
            </div>
          )}

          {currentPos && (
            <div className="text-xs text-slate-600 bg-slate-50 rounded-xl px-3 py-2 flex items-center gap-2">
              <MapPin className="w-4 h-4 text-lnct-crimson shrink-0" />
              <span>
                GPS locked ({currentPos.lat.toFixed(4)}, {currentPos.lng.toFixed(4)}, &plusmn;
                {currentPos.accuracy}m)
              </span>
            </div>
          )}

          {!locating && eligibleRoutes.length === 0 && !locError && (
            <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 text-xs text-amber-950 space-y-1.5">
              <p className="font-bold">No bus routes found within 300 m of your location.</p>
              <p>
                To prevent fake reports, you can only share location while near or on an active LNCT bus route.
              </p>
            </div>
          )}

          {eligibleRoutes.length > 0 && (
            <>
              <div className="space-y-2">
                <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Select Your Bus ({eligibleRoutes.length} nearby)
                </span>
                <div className="space-y-2">
                  {eligibleRoutes.map((r) => (
                    <button
                      key={r.number}
                      type="button"
                      onClick={() => setSelectedRouteNum(r.number)}
                      className={`w-full text-left p-3 rounded-xl border-2 flex items-center justify-between transition ${
                        selectedRouteNum === r.number
                          ? 'border-lnct-navy bg-blue-50/50'
                          : 'border-slate-200 hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <span className="w-9 h-9 rounded-lg bg-lnct-navy text-white font-extrabold text-sm flex items-center justify-center">
                          {r.number}
                        </span>
                        <div>
                          <p className="font-bold text-sm text-slate-900">{r.name}</p>
                          <p className="text-xs text-slate-500">
                            {r.distance_m}m from route &middot; Near {r.nearest_stop}
                          </p>
                        </div>
                      </div>
                      <span
                        className={`w-5 h-5 rounded-full border-2 flex items-center justify-center ${
                          selectedRouteNum === r.number
                            ? 'border-lnct-navy bg-lnct-navy'
                            : 'border-slate-300'
                        }`}
                      >
                        {selectedRouteNum === r.number && (
                          <span className="w-2 h-2 rounded-full bg-white" />
                        )}
                      </span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Explicit Privacy & Consent Box */}
              <label className="flex items-start gap-3 bg-slate-50 border border-slate-200 rounded-xl p-3.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={consentAccepted}
                  onChange={(e) => setConsentAccepted(e.target.checked)}
                  className="mt-1 w-4 h-4 accent-lnct-navy shrink-0"
                />
                <span className="text-xs text-slate-700 leading-relaxed">
                  <b>I consent to share my anonymous bus location</b> every 12 seconds while riding. My roll number/email is never shown to other students, and sharing stops automatically when the bus reaches LNCT College or after 15 minutes of inactivity.
                </span>
              </label>

              <button
                type="button"
                disabled={!selectedRouteNum || !consentAccepted}
                onClick={startSharing}
                className="w-full py-4 rounded-2xl bg-lnct-crimson text-white font-extrabold text-base shadow-md hover:bg-red-800 disabled:opacity-40 disabled:cursor-not-allowed transition"
              >
                Start Sharing Live Location
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
