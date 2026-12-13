import { useState, useEffect } from 'react';
import { ShieldCheck, Plus, Trash2, Upload, MapPin, Save, LogOut } from 'lucide-react';
import { apiFetch } from '../api/client';
import { useAuth } from '../context/AuthContext';

export function AdminPage() {
  const { user, loginAdmin, logout } = useAuth();
  const [adminId, setAdminId] = useState('admin@lnct.ac.in');
  const [password, setPassword] = useState('');
  const [authError, setAuthError] = useState('');

  const [tab, setTab] = useState('routes'); // routes | stops | import
  const [routes, setRoutes] = useState([]);
  const [selectedRouteNum, setSelectedRouteNum] = useState(1);
  const [editRouteName, setEditRouteName] = useState('');
  const [editEndTime, setEditEndTime] = useState('10:10');
  const [editStops, setEditStops] = useState([]);

  const [stops, setStops] = useState([]);
  const [stopFilter, setStopFilter] = useState('needs_review');

  const [importFormat, setImportFormat] = useState('csv');
  const [importText, setImportText] = useState(
    'route_number,route_name,stop_name,scheduled_time,lat,lng\n31,Kolar Demo - LNCT College,Bima Kunj,09:20,23.1840,77.4185\n31,Kolar Demo - LNCT College,LNCT College,10:10,23.2513,77.5249'
  );
  const [message, setMessage] = useState('');

  const isAdmin = user?.role === 'admin';

  useEffect(() => {
    if (isAdmin) {
      loadRoutes();
      loadStops();
    }
  }, [isAdmin, stopFilter]);

  async function loadRoutes() {
    const res = await apiFetch('/api/routes');
    const list = res.routes || [];
    setRoutes(list);
    const current = list.find((r) => r.route.number === selectedRouteNum) || list[0];
    if (current) selectRouteForEdit(current);
  }

  async function loadStops() {
    const qs = stopFilter === 'all' ? '' : `?status=${stopFilter}`;
    const res = await apiFetch(`/api/admin/stops${qs}`);
    setStops(res.stops || []);
  }

  function selectRouteForEdit(item) {
    setSelectedRouteNum(item.route.number);
    setEditRouteName(item.route.name);
    setEditEndTime(item.route.end_time);
    setEditStops(
      (item.stops || []).map((s) => ({
        name: s.name,
        scheduled_time: s.scheduled_time,
        lat: s.lat ?? '',
        lng: s.lng ?? '',
      }))
    );
  }

  async function handleAdminLogin(e) {
    e.preventDefault();
    setAuthError('');
    try {
      await loginAdmin(adminId, password);
    } catch (err) {
      setAuthError(err.message);
    }
  }

  async function saveRouteEdits() {
    setMessage('');
    try {
      await apiFetch(`/api/admin/routes/${selectedRouteNum}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: editRouteName,
          end_time: editEndTime,
          stops: editStops,
        }),
      });
      setMessage(`Saved Route ${selectedRouteNum} successfully.`);
      loadRoutes();
    } catch (err) {
      setMessage(`Error: ${err.message}`);
    }
  }

  async function saveStopCoords(stop) {
    setMessage('');
    try {
      await apiFetch(`/api/admin/stops/${stop.id}`, {
        method: 'PUT',
        body: JSON.stringify({
          name: stop.name,
          lat: stop.lat !== '' && stop.lat != null ? Number(stop.lat) : null,
          lng: stop.lng !== '' && stop.lng != null ? Number(stop.lng) : null,
        }),
      });
      setMessage(`Updated coordinates for ${stop.name}.`);
      loadStops();
    } catch (err) {
      setMessage(`Error: ${err.message}`);
    }
  }

  async function handleImport() {
    setMessage('');
    try {
      const payload =
        importFormat === 'json' ? JSON.parse(importText) : importText;
      const res = await apiFetch('/api/admin/import', {
        method: 'POST',
        body: JSON.stringify({ format: importFormat, data: payload }),
      });
      setMessage(`Imported/updated ${res.imported_routes} route(s).`);
      loadRoutes();
    } catch (err) {
      setMessage(`Import error: ${err.message}`);
    }
  }

  if (!isAdmin) {
    return (
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-xl bg-lnct-navy text-white flex items-center justify-center">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-lg font-extrabold text-lnct-navy">
              Transport Admin Login
            </h1>
            <p className="text-xs text-slate-500">
              Manage routes, stop timings, geocodes, and CSV/JSON imports.
            </p>
          </div>
        </div>

        <form onSubmit={handleAdminLogin} className="space-y-3">
          <label className="block">
            <span className="text-xs font-bold uppercase text-slate-600">Admin ID</span>
            <input
              type="text"
              value={adminId}
              onChange={(e) => setAdminId(e.target.value)}
              className="mt-1 w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
            />
          </label>
          <label className="block">
            <span className="text-xs font-bold uppercase text-slate-600">Password</span>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Default demo: lnctadmin123"
              className="mt-1 w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm"
            />
          </label>
          {authError && (
            <p className="text-xs font-semibold text-rose-600 bg-rose-50 p-2.5 rounded-xl">
              {authError}
            </p>
          )}
          <button
            type="submit"
            className="w-full py-3 rounded-xl bg-lnct-navy text-white font-bold text-sm"
          >
            Sign In as Admin
          </button>
        </form>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="bg-white rounded-2xl border border-slate-200 px-4 py-3 flex items-center justify-between">
        <div>
          <h1 className="text-base font-extrabold text-lnct-navy">Transport Admin</h1>
          <p className="text-xs text-slate-500">{user.college_id}</p>
        </div>
        <button
          type="button"
          onClick={logout}
          className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-rose-600"
        >
          <LogOut className="w-4 h-4" /> Logout
        </button>
      </div>

      {/* Tabs */}
      <div className="flex gap-2 bg-white p-1.5 rounded-2xl border border-slate-200">
        {[
          { id: 'routes', label: 'Edit Routes' },
          { id: 'stops', label: 'Stop Coords' },
          { id: 'import', label: 'JSON / CSV Import' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`flex-1 py-2 rounded-xl text-xs font-bold transition ${
              tab === t.id
                ? 'bg-lnct-navy text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-100'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {message && (
        <div className="bg-blue-50 border border-blue-200 text-lnct-navy rounded-xl p-3 text-xs font-semibold">
          {message}
        </div>
      )}

      {tab === 'routes' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block">
              <span className="text-xs font-bold text-slate-500 uppercase">Route</span>
              <select
                value={selectedRouteNum}
                onChange={(e) => {
                  const item = routes.find((r) => r.route.number === Number(e.target.value));
                  if (item) selectRouteForEdit(item);
                }}
                className="mt-1 w-full px-3 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold"
              >
                {routes.map((r) => (
                  <option key={r.route.number} value={r.route.number}>
                    Route {r.route.number} — {r.route.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-xs font-bold text-slate-500 uppercase">Route Name</span>
              <input
                type="text"
                value={editRouteName}
                onChange={(e) => setEditRouteName(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </label>
            <label className="block">
              <span className="text-xs font-bold text-slate-500 uppercase">End Time</span>
              <input
                type="text"
                value={editEndTime}
                onChange={(e) => setEditEndTime(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-xl border border-slate-300 text-sm"
              />
            </label>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold uppercase text-slate-500">
                Stops ({editStops.length})
              </span>
              <button
                type="button"
                onClick={() =>
                  setEditStops([...editStops, { name: '', scheduled_time: '09:30', lat: '', lng: '' }])
                }
                className="inline-flex items-center gap-1 text-xs font-bold text-lnct-navy bg-slate-100 px-2.5 py-1 rounded-lg"
              >
                <Plus className="w-3.5 h-3.5" /> Add Stop
              </button>
            </div>

            {editStops.map((s, idx) => (
              <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
                <input
                  type="text"
                  value={s.name}
                  placeholder="Stop name"
                  onChange={(e) => {
                    const copy = [...editStops];
                    copy[idx].name = e.target.value;
                    setEditStops(copy);
                  }}
                  className="col-span-6 px-2.5 py-2 rounded-lg border border-slate-200 text-xs"
                />
                <input
                  type="text"
                  value={s.scheduled_time}
                  placeholder="HH:MM"
                  onChange={(e) => {
                    const copy = [...editStops];
                    copy[idx].scheduled_time = e.target.value;
                    setEditStops(copy);
                  }}
                  className="col-span-4 px-2.5 py-2 rounded-lg border border-slate-200 text-xs"
                />
                <button
                  type="button"
                  onClick={() => setEditStops(editStops.filter((_, i) => i !== idx))}
                  aria-label="Remove stop"
                  className="col-span-2 flex justify-center p-2 text-rose-600 hover:bg-rose-50 rounded-lg"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={saveRouteEdits}
            className="w-full py-3 rounded-xl bg-lnct-navy text-white font-bold text-sm flex items-center justify-center gap-2"
          >
            <Save className="w-4 h-4" /> Save Route {selectedRouteNum}
          </button>
        </div>
      )}

      {tab === 'stops' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase text-slate-500 flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5" /> Geocoded Stops ({stops.length})
            </span>
            <select
              value={stopFilter}
              onChange={(e) => setStopFilter(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold"
            >
              <option value="needs_review">Flagged (needs_review)</option>
              <option value="all">All Stops</option>
            </select>
          </div>

          {stops.length === 0 ? (
            <p className="text-xs text-slate-500 py-4 text-center">
              All stops have valid coordinates! Switch filter to &ldquo;All Stops&rdquo; to adjust any pin.
            </p>
          ) : (
            <div className="space-y-2 max-h-96 overflow-y-auto pr-1">
              {stops.map((s) => (
                <div
                  key={s.id}
                  className="border border-slate-200 rounded-xl p-2.5 space-y-2"
                >
                  <div className="flex items-center justify-between text-xs font-bold text-slate-800">
                    <span>{s.name}</span>
                    <span className="text-[10px] uppercase px-2 py-0.5 rounded bg-slate-100 text-slate-600">
                      {s.geocode_status}
                    </span>
                  </div>
                  <div className="grid grid-cols-5 gap-1.5">
                    <input
                      type="number"
                      step="0.0001"
                      value={s.lat ?? ''}
                      placeholder="Lat"
                      onChange={(e) =>
                        setStops(
                          stops.map((item) =>
                            item.id === s.id ? { ...item, lat: e.target.value } : item
                          )
                        )
                      }
                      className="col-span-2 px-2 py-1.5 rounded-lg border border-slate-200 text-xs"
                    />
                    <input
                      type="number"
                      step="0.0001"
                      value={s.lng ?? ''}
                      placeholder="Lng"
                      onChange={(e) =>
                        setStops(
                          stops.map((item) =>
                            item.id === s.id ? { ...item, lng: e.target.value } : item
                          )
                        )
                      }
                      className="col-span-2 px-2 py-1.5 rounded-lg border border-slate-200 text-xs"
                    />
                    <button
                      type="button"
                      onClick={() => saveStopCoords(s)}
                      className="col-span-1 bg-lnct-navy text-white rounded-lg text-xs font-bold"
                    >
                      Save
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'import' && (
        <div className="bg-white rounded-2xl border border-slate-200 p-4 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase text-slate-500">
              Bulk Import Routes
            </span>
            <select
              value={importFormat}
              onChange={(e) => setImportFormat(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs font-semibold"
            >
              <option value="csv">CSV</option>
              <option value="json">JSON</option>
            </select>
          </div>

          <textarea
            rows={8}
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            className="w-full p-3 rounded-xl border border-slate-300 font-mono text-xs"
          />

          <button
            type="button"
            onClick={handleImport}
            className="w-full py-3 rounded-xl bg-lnct-navy text-white font-bold text-sm flex items-center justify-center gap-2"
          >
            <Upload className="w-4 h-4" /> Import Routes
          </button>
        </div>
      )}
    </div>
  );
}
