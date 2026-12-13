/**
 * Geospatial & schedule time helpers for LNCT Bus Tracker.
 */

const EARTH_RADIUS_M = 6371000;

function toRad(deg) {
  return (deg * Math.PI) / 180;
}

/**
 * Haversine distance in meters between two WGS84 coordinates.
 */
function haversineMeters(lat1, lng1, lat2, lng2) {
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/**
 * Local equirectangular projection (meters) relative to an origin lat/lng.
 * Accurate within a few meters across Bhopal/Sehore/Vidisha (<100 km).
 */
function toLocalXY(lat, lng, refLat, refLng) {
  const cosLat = Math.cos(toRad(refLat));
  const x = toRad(lng - refLng) * EARTH_RADIUS_M * cosLat;
  const y = toRad(lat - refLat) * EARTH_RADIUS_M;
  return { x, y };
}

/**
 * Project point P(lat, lng) onto segment A -> B.
 * Returns { distMeters, t (0..1), projLat, projLng }.
 */
function projectPointToSegment(pLat, pLng, aLat, aLng, bLat, bLng) {
  const refLat = (aLat + bLat) / 2;
  const refLng = (aLng + bLng) / 2;
  const p = toLocalXY(pLat, pLng, refLat, refLng);
  const a = toLocalXY(aLat, aLng, refLat, refLng);
  const b = toLocalXY(bLat, bLng, refLat, refLng);

  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const lenSq = abx * abx + aby * aby;

  let t = 0;
  if (lenSq > 0) {
    t = ((p.x - a.x) * abx + (p.y - a.y) * aby) / lenSq;
    t = Math.max(0, Math.min(1, t));
  }

  const projX = a.x + t * abx;
  const projY = a.y + t * aby;
  const dx = p.x - projX;
  const dy = p.y - projY;

  return {
    distMeters: Math.sqrt(dx * dx + dy * dy),
    t,
    projLat: aLat + t * (bLat - aLat),
    projLng: aLng + t * (bLng - aLng),
  };
}

/**
 * Snap a point onto an ordered list of stops with coordinates.
 * Each stop has { sequence, lat, lng, scheduled_time, dist_from_start_m }.
 */
function snapToRoutePolyline(lat, lng, routeStops) {
  const validStops = routeStops.filter((s) => s.lat != null && s.lng != null);
  if (validStops.length === 0) return null;
  if (validStops.length === 1) {
    const d = haversineMeters(lat, lng, validStops[0].lat, validStops[0].lng);
    return {
      distToRouteMeters: d,
      snappedLat: validStops[0].lat,
      snappedLng: validStops[0].lng,
      progressMeters: 0,
      lastStopSeq: validStops[0].sequence,
      nextStopSeq: null,
      segmentT: 0,
      segStartStop: validStops[0],
      segEndStop: validStops[0],
    };
  }

  let best = null;
  for (let i = 0; i < validStops.length - 1; i++) {
    const a = validStops[i];
    const b = validStops[i + 1];
    const proj = projectPointToSegment(lat, lng, a.lat, a.lng, b.lat, b.lng);
    if (!best || proj.distMeters < best.distToRouteMeters) {
      const segLen = Math.max(0, b.dist_from_start_m - a.dist_from_start_m);
      const progressMeters = a.dist_from_start_m + proj.t * segLen;
      // Treat as having reached stop b when within 60m or t >= 0.98
      const passedEnd = proj.t >= 0.98 || haversineMeters(proj.projLat, proj.projLng, b.lat, b.lng) <= 60;
      best = {
        distToRouteMeters: proj.distMeters,
        snappedLat: proj.projLat,
        snappedLng: proj.projLng,
        progressMeters,
        lastStopSeq: passedEnd ? b.sequence : a.sequence,
        nextStopSeq: passedEnd
          ? (i + 2 < validStops.length ? validStops[i + 2].sequence : null)
          : b.sequence,
        segmentT: proj.t,
        segStartStop: a,
        segEndStop: b,
      };
    }
  }
  return best;
}

/**
 * Compute spatial median (component-wise median) and discard outliers > maxDistMeters from median.
 */
function computeRobustMedianPoint(points, maxOutlierDistMeters = 400) {
  if (!points || points.length === 0) return null;
  if (points.length === 1) {
    return { lat: points[0].lat, lng: points[0].lng, usedCount: 1 };
  }

  const medianOf = (arr) => {
    const sorted = [...arr].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 !== 0
      ? sorted[mid]
      : (sorted[mid - 1] + sorted[mid]) / 2;
  };

  const medLat = medianOf(points.map((p) => p.lat));
  const medLng = medianOf(points.map((p) => p.lng));

  const inliers = points.filter(
    (p) => haversineMeters(p.lat, p.lng, medLat, medLng) <= maxOutlierDistMeters
  );
  const pool = inliers.length > 0 ? inliers : points;

  return {
    lat: medianOf(pool.map((p) => p.lat)),
    lng: medianOf(pool.map((p) => p.lng)),
    usedCount: pool.length,
  };
}

/**
 * Convert "HH:MM" into minutes since midnight.
 */
function parseTimeToMinutes(hhmm) {
  if (!hhmm || typeof hhmm !== 'string') return null;
  const [h, m] = hhmm.split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}

/**
 * Format minutes since midnight (wrapping 24h) back to "HH:MM".
 */
function formatMinutesToHHMM(totalMinutes) {
  const wrapped = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
  const h = String(Math.floor(wrapped / 60)).padStart(2, '0');
  const m = String(wrapped % 60).padStart(2, '0');
  return `${h}:${m}`;
}

/**
 * Get current IST (Asia/Kolkata) minutes since midnight from a timestamp (ms).
 * Allows overriding via SIM_TIME_MIN in simulation/testing if needed.
 */
function getMinutesOfDayIST(tsMs = Date.now()) {
  const istOffsetMs = 5.5 * 60 * 60 * 1000;
  const d = new Date(tsMs + istOffsetMs);
  return d.getUTCHours() * 60 + d.getUTCMinutes() + d.getUTCSeconds() / 60;
}

function normalizeStopName(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/[.\-()]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

module.exports = {
  haversineMeters,
  projectPointToSegment,
  snapToRoutePolyline,
  computeRobustMedianPoint,
  parseTimeToMinutes,
  formatMinutesToHHMM,
  getMinutesOfDayIST,
  normalizeStopName,
};
