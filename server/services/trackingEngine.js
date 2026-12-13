const {
  haversineMeters,
  snapToRoutePolyline,
  computeRobustMedianPoint,
  parseTimeToMinutes,
  formatMinutesToHHMM,
  getMinutesOfDayIST,
} = require('../utils/geo');

const MAX_ACCURACY_M = 100;
const MAX_ROUTE_CORRIDOR_M = 300;
const ACTIVE_WINDOW_MS = 90 * 1000; // 90 seconds active contributor window
const STALE_THRESHOLD_MS = 2 * 60 * 1000; // 2 minutes stale marker
const AUTO_STOP_MS = 15 * 60 * 1000; // 15 minutes auto-stop
const COLLEGE_GEOFENCE_M = 200; // 200 meters around College stop
const OUTLIER_DIST_M = 400; // discard readings >400m from spatial median

function getRouteStopsOrdered(db, routeId) {
  return db
    .prepare(
      `SELECT rs.id as route_stop_id, rs.sequence, rs.scheduled_time, rs.dist_from_start_m,
              s.id as stop_id, s.name, s.normalized_name, s.aliases, s.lat, s.lng, s.geocode_status
       FROM route_stops rs
       JOIN stops s ON s.id = rs.stop_id
       WHERE rs.route_id = ?
       ORDER BY rs.sequence ASC`
    )
    .all(routeId);
}

/**
 * Compute live status view + stop ETAs for a route, respecting stale & 15-min fallback rules.
 */
function buildRouteStatusView(db, routeRow, nowMs = Date.now()) {
  const stops = getRouteStopsOrdered(db, routeRow.id);
  const rawStatus = db
    .prepare('SELECT * FROM route_status WHERE route_id = ?')
    .get(routeRow.id);

  const ageMs = rawStatus?.updated_at ? nowMs - rawStatus.updated_at : Infinity;
  const isReached = rawStatus?.status === 'reached' && ageMs <= 60 * 60 * 1000;
  const hasLiveData = Boolean(
    rawStatus &&
      rawStatus.updated_at &&
      (isReached || (rawStatus.status === 'running' && ageMs <= AUTO_STOP_MS))
  );
  const isStale = hasLiveData && !isReached && ageMs > STALE_THRESHOLD_MS;

  const lastStopSeq = hasLiveData ? rawStatus.last_stop_seq : null;
  const delayMin = hasLiveData ? rawStatus.delay_min : 0;

  let nextStop = null;
  const enrichedStops = stops.map((s) => {
    const passed = hasLiveData && lastStopSeq != null && s.sequence <= lastStopSeq;
    const isLastPassed = hasLiveData && lastStopSeq != null && s.sequence === lastStopSeq;
    const isNext =
      hasLiveData &&
      !isReached &&
      lastStopSeq != null &&
      !passed &&
      nextStop === null;

    const schedMin = parseTimeToMinutes(s.scheduled_time);
    const revisedTime =
      hasLiveData && !passed && schedMin != null
        ? formatMinutesToHHMM(schedMin + delayMin)
        : s.scheduled_time;

    const item = {
      sequence: s.sequence,
      stop_id: s.stop_id,
      name: s.name,
      lat: s.lat,
      lng: s.lng,
      geocode_status: s.geocode_status,
      scheduled_time: s.scheduled_time,
      revised_time: revisedTime,
      passed,
      is_last_passed: isLastPassed,
      is_next: isNext,
    };
    if (isNext) nextStop = item;
    return item;
  });

  // Derive human-friendly status & color tier
  let effectiveStatus = 'no_data';
  let statusTier = 'grey'; // green | amber | red | grey
  let statusLabel = 'No live data';

  if (isReached) {
    effectiveStatus = 'reached';
    statusTier = 'green';
    statusLabel = 'Reached college';
  } else if (hasLiveData) {
    effectiveStatus = 'running';
    if (delayMin <= 2) {
      statusTier = 'green';
      statusLabel = delayMin < -1 ? `${Math.abs(delayMin)} min early` : 'On time';
    } else if (delayMin < 10) {
      statusTier = 'amber';
      statusLabel = `Delayed ${delayMin} min`;
    } else {
      statusTier = 'red';
      statusLabel = `Delayed ${delayMin} min`;
    }
  } else {
    const firstSched = stops[0] ? parseTimeToMinutes(stops[0].scheduled_time) : null;
    const nowIst = getMinutesOfDayIST(nowMs);
    if (firstSched != null && nowIst < firstSched - 15) {
      effectiveStatus = 'not_started';
      statusLabel = `Starts at ${stops[0].scheduled_time}`;
    } else {
      effectiveStatus = 'no_data';
      statusLabel = 'No live data';
    }
  }

  return {
    route: {
      id: routeRow.id,
      number: routeRow.number,
      name: routeRow.name,
      end_time: routeRow.end_time,
      direction: routeRow.direction,
      start_time: stops[0]?.scheduled_time || null,
      start_stop: stops[0]?.name || null,
      stop_count: stops.length,
    },
    live: {
      status: effectiveStatus,
      status_tier: statusTier,
      status_label: statusLabel,
      has_live_data: hasLiveData,
      is_stale: isStale,
      last_stop_seq: lastStopSeq,
      last_stop_name:
        lastStopSeq != null
          ? enrichedStops.find((s) => s.sequence === lastStopSeq)?.name || null
          : null,
      next_stop: nextStop,
      delay_min: delayMin,
      snapped_lat: hasLiveData ? rawStatus.snapped_lat : null,
      snapped_lng: hasLiveData ? rawStatus.snapped_lng : null,
      contributors: hasLiveData ? rawStatus.contributors : 0,
      updated_at: hasLiveData ? rawStatus.updated_at : null,
      age_seconds: hasLiveData && rawStatus.updated_at ? Math.round(ageMs / 1000) : null,
    },
    stops: enrichedStops,
  };
}

/**
 * Process an incoming crowdsourced location ping from a student riding the bus.
 */
function processLivePing({ db, routeId, userId, lat, lng, accuracy, ts = Date.now(), simTimeMin = null }) {
  const route = db.prepare('SELECT * FROM routes WHERE id = ? AND is_active = 1').get(routeId);
  if (!route) {
    return { ok: false, statusCode: 404, error: 'Route not found' };
  }

  const stops = getRouteStopsOrdered(db, routeId);
  const insertReport = db.prepare(
    `INSERT INTO live_reports (route_id, user_id, lat, lng, accuracy, ts, accepted, reject_reason)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
  );

  // 1. Accuracy gate (>100 m ignored)
  if (typeof accuracy !== 'number' || Number.isNaN(accuracy) || accuracy > MAX_ACCURACY_M) {
    insertReport.run(routeId, userId, lat, lng, accuracy || 999, ts, 0, 'accuracy_gt_100m');
    return {
      ok: false,
      statusCode: 422,
      error: `GPS accuracy too low (${Math.round(accuracy || 0)}m > ${MAX_ACCURACY_M}m). Move near a window and retry.`,
    };
  }

  // 2. Route corridor gate (must be within 300m of the route polyline)
  const snapCheck = snapToRoutePolyline(lat, lng, stops);
  if (!snapCheck) {
    return { ok: false, statusCode: 400, error: 'Route has no geocoded stops yet' };
  }
  if (snapCheck.distToRouteMeters > MAX_ROUTE_CORRIDOR_M) {
    insertReport.run(routeId, userId, lat, lng, accuracy, ts, 0, 'off_route_gt_300m');
    return {
      ok: false,
      statusCode: 403,
      error: `You appear to be ${Math.round(snapCheck.distToRouteMeters)}m away from Route ${route.number}. Please select the bus you are actually riding.`,
      distance_m: Math.round(snapCheck.distToRouteMeters),
    };
  }

  // Record accepted ping
  insertReport.run(routeId, userId, lat, lng, accuracy, ts, 1, null);

  // 3. Recompute route status from active window (latest ping per unique contributor)
  return recomputeRouteFromActiveReports({ db, route, stops, nowMs: ts, simTimeMin });
}

function recomputeRouteFromActiveReports({ db, route, stops, nowMs = Date.now(), simTimeMin = null }) {
  const cutoff = nowMs - ACTIVE_WINDOW_MS;
  const recentRows = db
    .prepare(
      `SELECT lr.user_id, lr.lat, lr.lng, lr.accuracy, lr.ts
       FROM live_reports lr
       WHERE lr.route_id = ? AND lr.accepted = 1 AND lr.ts >= ?
       ORDER BY lr.ts DESC`
    )
    .all(route.id, cutoff);

  // Keep latest ping per user so one rider cannot dominate the median
  const latestByUser = new Map();
  for (const row of recentRows) {
    if (!latestByUser.has(row.user_id)) {
      latestByUser.set(row.user_id, row);
    }
  }

  const activePoints = Array.from(latestByUser.values());
  if (activePoints.length === 0) {
    db.prepare(
      `UPDATE route_status SET contributors = 0 WHERE route_id = ?`
    ).run(route.id);
    return {
      ok: true,
      autoStopped: false,
      view: buildRouteStatusView(db, route, nowMs),
    };
  }

  // 4. Spatial median + outlier rejection
  const median = computeRobustMedianPoint(activePoints, OUTLIER_DIST_M);
  const snapped = snapToRoutePolyline(median.lat, median.lng, stops);

  // 5. Check college geofence (final stop)
  const validStops = stops.filter((s) => s.lat != null && s.lng != null);
  const collegeStop = validStops[validStops.length - 1];
  const distToCollege = collegeStop
    ? haversineMeters(median.lat, median.lng, collegeStop.lat, collegeStop.lng)
    : Infinity;

  let status = 'running';
  let lastStopSeq = snapped.lastStopSeq;
  let autoStopped = false;

  if (collegeStop && distToCollege <= COLLEGE_GEOFENCE_M) {
    status = 'reached';
    lastStopSeq = collegeStop.sequence;
    autoStopped = true;
  }

  // 6. Compute delay = actual_time - interpolated_scheduled_time
  const startMin = parseTimeToMinutes(snapped.segStartStop.scheduled_time);
  const endMin = parseTimeToMinutes(snapped.segEndStop.scheduled_time);
  const expectedMin =
    startMin != null && endMin != null
      ? startMin + snapped.segmentT * (endMin - startMin)
      : startMin || endMin || 0;

  const actualMin = simTimeMin != null ? Number(simTimeMin) : getMinutesOfDayIST(nowMs);
  const delayMin = Math.round(actualMin - expectedMin);

  db.prepare(
    `INSERT INTO route_status (route_id, status, last_stop_seq, snapped_lat, snapped_lng, progress_m, delay_min, contributors, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(route_id) DO UPDATE SET
       status = excluded.status,
       last_stop_seq = excluded.last_stop_seq,
       snapped_lat = excluded.snapped_lat,
       snapped_lng = excluded.snapped_lng,
       progress_m = excluded.progress_m,
       delay_min = excluded.delay_min,
       contributors = excluded.contributors,
       updated_at = excluded.updated_at`
  ).run(
    route.id,
    status,
    lastStopSeq,
    snapped.snappedLat,
    snapped.snappedLng,
    Math.round(snapped.progressMeters),
    delayMin,
    activePoints.length,
    nowMs
  );

  return {
    ok: true,
    autoStopped,
    view: buildRouteStatusView(db, route, nowMs),
  };
}

/**
 * Stop sharing for a single rider on a route (removes their pings from the active window).
 */
function stopRiderSharing({ db, routeId, userId, nowMs = Date.now() }) {
  const route = db.prepare('SELECT * FROM routes WHERE id = ?').get(routeId);
  if (!route) return null;
  const cutoff = nowMs - ACTIVE_WINDOW_MS;
  db.prepare(
    `DELETE FROM live_reports WHERE route_id = ? AND user_id = ? AND ts >= ?`
  ).run(routeId, userId, cutoff);

  const stops = getRouteStopsOrdered(db, routeId);
  return recomputeRouteFromActiveReports({ db, route, stops, nowMs });
}

/**
 * Return all routes whose polyline passes within MAX_ROUTE_CORRIDOR_M (300m) of (lat, lng).
 */
function findEligibleRoutesForPosition(db, lat, lng) {
  const routes = db.prepare('SELECT * FROM routes WHERE is_active = 1 ORDER BY number ASC').all();
  const eligible = [];
  for (const r of routes) {
    const stops = getRouteStopsOrdered(db, r.id);
    const snap = snapToRoutePolyline(lat, lng, stops);
    if (snap && snap.distToRouteMeters <= MAX_ROUTE_CORRIDOR_M) {
      eligible.push({
        id: r.id,
        number: r.number,
        name: r.name,
        end_time: r.end_time,
        distance_m: Math.round(snap.distToRouteMeters),
        nearest_stop: snap.segStartStop?.name || null,
      });
    }
  }
  return eligible.sort((a, b) => a.distance_m - b.distance_m);
}

/**
 * Periodic sweep: expire stale routes (>15 min without updates) back to no_data.
 */
function sweepExpiredRoutes(db, onRouteUpdated) {
  const nowMs = Date.now();
  const staleThreshold = nowMs - AUTO_STOP_MS;
  const expired = db
    .prepare(
      `SELECT r.*
       FROM route_status rs
       JOIN routes r ON r.id = rs.route_id
       WHERE rs.status = 'running' AND rs.updated_at IS NOT NULL AND rs.updated_at < ?`
    )
    .all(staleThreshold);

  for (const r of expired) {
    db.prepare(
      `UPDATE route_status
       SET status = 'no_data', contributors = 0, snapped_lat = NULL, snapped_lng = NULL, last_stop_seq = NULL, delay_min = 0
       WHERE route_id = ?`
    ).run(r.id);
    if (onRouteUpdated) {
      onRouteUpdated(buildRouteStatusView(db, r, nowMs));
    }
  }
}

module.exports = {
  MAX_ACCURACY_M,
  MAX_ROUTE_CORRIDOR_M,
  STALE_THRESHOLD_MS,
  AUTO_STOP_MS,
  COLLEGE_GEOFENCE_M,
  getRouteStopsOrdered,
  buildRouteStatusView,
  processLivePing,
  stopRiderSharing,
  findEligibleRoutesForPosition,
  sweepExpiredRoutes,
};
