/**
 * GPS Movement Simulator for LNCT Bus Tracker
 * Replays interpolated GPS coordinates along any route (1-30) against the live server
 * so you can demo real-time map movement, delay calculation, outlier filtering,
 * and college geofence auto-stop without riding an actual bus.
 *
 * Usage:
 *   npm run simulate -- --route=7 --delay=6 --interval=2000 --steps=4
 *   (requires the backend server running on http://localhost:4000)
 */
const API_URL = process.env.API_URL || 'http://localhost:4000';

function parseArgs() {
  const args = { route: 7, delay: 6, interval: 2000, steps: 3, reset: true };
  for (const arg of process.argv.slice(2)) {
    const [k, v] = arg.replace(/^--/, '').split('=');
    if (k === 'route') args.route = parseInt(v, 10) || 7;
    if (k === 'delay') args.delay = parseInt(v, 10) || 0;
    if (k === 'interval') args.interval = parseInt(v, 10) || 2000;
    if (k === 'steps') args.steps = parseInt(v, 10) || 3;
    if (k === 'no-reset') args.reset = false;
  }
  return args;
}

function toMin(hhmm) {
  const [h, m] = hhmm.split(':').map(Number);
  return h * 60 + m;
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

async function postJson(path, body, token) {
  const res = await fetch(`${API_URL}${path}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
  return data;
}

async function main() {
  const { route: routeNum, delay, interval, steps, reset } = parseArgs();
  console.log(`[sim] Starting bus simulation for Route ${routeNum} (+${delay} min delay)...`);

  // Sign in two simulated student riders
  const u1 = await postJson('/api/auth/student', { college_id: '0103sim001' });
  const u2 = await postJson('/api/auth/student', { college_id: '0103sim002' });

  if (reset) {
    await postJson(`/api/live/reset/${routeNum}`, {}, u1.token);
  }

  const routeRes = await fetch(`${API_URL}/api/routes/${routeNum}`);
  if (!routeRes.ok) throw new Error(`Failed to fetch Route ${routeNum}`);
  const routeData = await routeRes.json();
  const stops = routeData.stops.filter((s) => s.lat != null && s.lng != null);

  if (stops.length < 2) {
    throw new Error(`Route ${routeNum} needs at least 2 geocoded stops`);
  }

  console.log(`[sim] Route ${routeNum}: ${routeData.route.name} (${stops.length} stops)`);

  for (let i = 0; i < stops.length - 1; i++) {
    const a = stops[i];
    const b = stops[i + 1];
    const tA = toMin(a.scheduled_time);
    const tB = toMin(b.scheduled_time);

    for (let s = 0; s < steps; s++) {
      const frac = s / steps;
      const lat = a.lat + frac * (b.lat - a.lat);
      const lng = a.lng + frac * (b.lng - a.lng);
      const simTimeMin = tA + frac * (tB - tA) + delay;

      // Rider 1 sends accurate point; Rider 2 sends slightly noisy point
      const p1 = await postJson(
        '/api/live/ping',
        {
          route_number: routeNum,
          lat,
          lng,
          accuracy: 14,
          ts: Date.now(),
          sim_time_min: simTimeMin,
        },
        u1.token
      );

      await postJson(
        '/api/live/ping',
        {
          route_number: routeNum,
          lat: lat + 0.00015,
          lng: lng - 0.00012,
          accuracy: 22,
          ts: Date.now(),
          sim_time_min: simTimeMin,
        },
        u2.token
      );

      console.log(
        `[sim] ${a.name} -> ${b.name} (${Math.round(frac * 100)}%) | ${p1.live.status_label} | Next: ${
          p1.live.next_stop ? `${p1.live.next_stop.name} (ETA ${p1.live.next_stop.revised_time})` : 'College'
        }`
      );
      await sleep(interval);
    }
  }

  // Final arrival ping inside LNCT College geofence for both simulated riders
  const lastStop = stops[stops.length - 1];
  const arrivalPayload = {
    route_number: routeNum,
    lat: lastStop.lat,
    lng: lastStop.lng,
    accuracy: 12,
    ts: Date.now(),
    sim_time_min: toMin(lastStop.scheduled_time) + delay,
  };
  await postJson('/api/live/ping', arrivalPayload, u2.token);
  const finalPing = await postJson('/api/live/ping', arrivalPayload, u1.token);

  console.log(
    `[sim] Arrived at ${lastStop.name}: status=${finalPing.live.status}, auto_stopped=${finalPing.auto_stopped}`
  );
}

main().catch((err) => {
  console.error('[sim] Error:', err.message);
  process.exit(1);
});
