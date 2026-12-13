const express = require('express');
const { getDb } = require('../db');
const { requireAdmin } = require('../middleware/auth');
const { recomputeRouteDistances } = require('../db/seed');
const { normalizeStopName } = require('../utils/geo');
const { buildRouteStatusView } = require('../services/trackingEngine');

function createAdminRouter(broadcastRouteUpdate) {
  const router = express.Router();
  router.use(requireAdmin);

  /**
   * GET /api/admin/stops
   * List all stops, optionally filtered by geocode_status=needs_review.
   */
  router.get('/stops', (req, res) => {
    const db = getDb();
    const filter = req.query.status;
    const stops = filter
      ? db.prepare('SELECT * FROM stops WHERE geocode_status = ? ORDER BY name ASC').all(filter)
      : db.prepare('SELECT * FROM stops ORDER BY name ASC').all();
    res.json({ stops });
  });

  /**
   * PUT /api/admin/stops/:id
   * Update stop name or coordinates manually, and recompute affected route distances.
   */
  router.put('/stops/:id', (req, res) => {
    const id = parseInt(req.params.id, 10);
    const { name, lat, lng } = req.body || {};
    const db = getDb();
    const existing = db.prepare('SELECT * FROM stops WHERE id = ?').get(id);
    if (!existing) return res.status(404).json({ error: 'Stop not found' });

    const newName = name ? String(name).trim() : existing.name;
    const newLat = lat !== undefined && lat !== null ? Number(lat) : existing.lat;
    const newLng = lng !== undefined && lng !== null ? Number(lng) : existing.lng;
    const status = newLat != null && newLng != null ? 'manual' : 'needs_review';

    db.prepare(
      `UPDATE stops SET name = ?, lat = ?, lng = ?, geocode_status = ? WHERE id = ?`
    ).run(newName, newLat, newLng, status, id);

    const affectedRoutes = db
      .prepare('SELECT DISTINCT route_id FROM route_stops WHERE stop_id = ?')
      .all(id);
    for (const row of affectedRoutes) {
      recomputeRouteDistances(db, row.route_id);
      const route = db.prepare('SELECT * FROM routes WHERE id = ?').get(row.route_id);
      if (route && broadcastRouteUpdate) {
        broadcastRouteUpdate(buildRouteStatusView(db, route));
      }
    }

    const updated = db.prepare('SELECT * FROM stops WHERE id = ?').get(id);
    return res.json({ stop: updated });
  });

  /**
   * POST /api/admin/routes
   * Create a new route with stops.
   */
  router.post('/routes', (req, res) => {
    const { number, name, end_time, stops } = req.body || {};
    if (!number || !name || !Array.isArray(stops) || stops.length === 0) {
      return res.status(400).json({ error: 'number, name, and non-empty stops array are required' });
    }
    const db = getDb();
    const existing = db.prepare('SELECT id FROM routes WHERE number = ?').get(Number(number));
    if (existing) {
      return res.status(409).json({ error: `Route ${number} already exists` });
    }

    const routeId = saveRouteWithStops(db, {
      number: Number(number),
      name: String(name).trim(),
      end_time: end_time || stops[stops.length - 1].scheduled_time || '10:10',
      stops,
    });

    const route = db.prepare('SELECT * FROM routes WHERE id = ?').get(routeId);
    const view = buildRouteStatusView(db, route);
    if (broadcastRouteUpdate) broadcastRouteUpdate(view);
    return res.status(201).json(view);
  });

  /**
   * PUT /api/admin/routes/:number
   * Edit an existing route's metadata and/or stop timetable.
   */
  router.put('/routes/:number', (req, res) => {
    const num = parseInt(req.params.number, 10);
    const { name, end_time, is_active, stops } = req.body || {};
    const db = getDb();
    const route = db.prepare('SELECT * FROM routes WHERE number = ?').get(num);
    if (!route) return res.status(404).json({ error: 'Route not found' });

    const routeId = saveRouteWithStops(db, {
      routeId: route.id,
      number: num,
      name: name ? String(name).trim() : route.name,
      end_time: end_time || route.end_time,
      is_active: is_active !== undefined ? (is_active ? 1 : 0) : route.is_active,
      stops: Array.isArray(stops) ? stops : null,
    });

    const updated = db.prepare('SELECT * FROM routes WHERE id = ?').get(routeId);
    const view = buildRouteStatusView(db, updated);
    if (broadcastRouteUpdate) broadcastRouteUpdate(view);
    return res.json(view);
  });

  /**
   * DELETE /api/admin/routes/:number
   */
  router.delete('/routes/:number', (req, res) => {
    const num = parseInt(req.params.number, 10);
    const db = getDb();
    const info = db.prepare('DELETE FROM routes WHERE number = ?').run(num);
    if (info.changes === 0) return res.status(404).json({ error: 'Route not found' });
    return res.json({ deleted: true, number: num });
  });

  /**
   * POST /api/admin/import
   * Bulk import routes from JSON array or CSV text.
   * JSON format: [{ number, name, end_time, stops: [{ name, scheduled_time, lat?, lng? }] }]
   * CSV format: route_number,route_name,stop_name,scheduled_time,lat,lng
   */
  router.post('/import', (req, res) => {
    const { format, data } = req.body || {};
    if (!data) return res.status(400).json({ error: 'data is required' });

    let parsedRoutes = [];
    try {
      if (format === 'csv' || typeof data === 'string') {
        parsedRoutes = parseCsvRoutes(String(data));
      } else if (Array.isArray(data)) {
        parsedRoutes = data;
      } else {
        return res.status(400).json({ error: 'Unsupported import payload' });
      }
    } catch (err) {
      return res.status(400).json({ error: `Parse error: ${err.message}` });
    }

    const db = getDb();
    let importedCount = 0;
    for (const r of parsedRoutes) {
      if (!r.number || !Array.isArray(r.stops) || r.stops.length === 0) continue;
      const existing = db.prepare('SELECT id FROM routes WHERE number = ?').get(Number(r.number));
      const routeId = saveRouteWithStops(db, {
        routeId: existing?.id,
        number: Number(r.number),
        name: r.name || `Route ${r.number}`,
        end_time: r.end_time || r.stops[r.stops.length - 1].scheduled_time || '10:10',
        stops: r.stops,
      });
      const route = db.prepare('SELECT * FROM routes WHERE id = ?').get(routeId);
      if (route && broadcastRouteUpdate) broadcastRouteUpdate(buildRouteStatusView(db, route));
      importedCount++;
    }

    return res.json({ imported_routes: importedCount });
  });

  return router;
}

function saveRouteWithStops(db, { routeId, number, name, end_time, is_active = 1, stops }) {
  return db.transaction(() => {
    let targetId = routeId;
    if (targetId) {
      db.prepare(
        `UPDATE routes SET name = ?, end_time = ?, is_active = ? WHERE id = ?`
      ).run(name, end_time, is_active, targetId);
    } else {
      const info = db
        .prepare(
          `INSERT INTO routes (number, name, end_time, direction, is_active)
           VALUES (?, ?, ?, 'to_college', ?)`
        )
        .run(number, name, end_time, is_active);
      targetId = info.lastInsertRowid;
      db.prepare(
        `INSERT INTO route_status (route_id, status, delay_min, contributors)
         VALUES (?, 'no_data', 0, 0)`
      ).run(targetId);
    }

    if (stops) {
      db.prepare('DELETE FROM route_stops WHERE route_id = ?').run(targetId);
      const getStop = db.prepare('SELECT * FROM stops WHERE normalized_name = ?');
      const insertStop = db.prepare(
        `INSERT INTO stops (name, normalized_name, aliases, lat, lng, geocode_status)
         VALUES (?, ?, ?, ?, ?, ?)`
      );
      const updateStopCoords = db.prepare(
        `UPDATE stops SET lat = ?, lng = ?, geocode_status = 'manual' WHERE id = ?`
      );
      const insertRouteStop = db.prepare(
        `INSERT INTO route_stops (route_id, stop_id, sequence, scheduled_time, dist_from_start_m)
         VALUES (?, ?, ?, ?, 0)`
      );

      stops.forEach((s, idx) => {
        const sName = String(s.name).trim();
        const norm = normalizeStopName(sName);
        let stopRow = getStop.get(norm);
        const hasCoords = s.lat != null && s.lng != null && s.lat !== '' && s.lng !== '';

        if (!stopRow) {
          insertStop.run(
            sName,
            norm,
            JSON.stringify([sName]),
            hasCoords ? Number(s.lat) : null,
            hasCoords ? Number(s.lng) : null,
            hasCoords ? 'manual' : 'needs_review'
          );
          stopRow = getStop.get(norm);
        } else if (hasCoords) {
          updateStopCoords.run(Number(s.lat), Number(s.lng), stopRow.id);
        }

        insertRouteStop.run(
          targetId,
          stopRow.id,
          idx + 1,
          String(s.scheduled_time || s.time || '09:30').trim()
        );
      });

      recomputeRouteDistances(db, targetId);
    }

    return targetId;
  })();
}

function parseCsvRoutes(csvText) {
  const lines = csvText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];

  const startIdx = lines[0].toLowerCase().includes('route_number') ? 1 : 0;
  const byRoute = new Map();

  for (let i = startIdx; i < lines.length; i++) {
    const cols = lines[i].split(',').map((c) => c.trim());
    if (cols.length < 4) continue;
    const [numStr, routeName, stopName, schedTime, latStr, lngStr] = cols;
    const number = parseInt(numStr, 10);
    if (Number.isNaN(number)) continue;

    if (!byRoute.has(number)) {
      byRoute.set(number, {
        number,
        name: routeName || `Route ${number}`,
        stops: [],
      });
    }
    byRoute.get(number).stops.push({
      name: stopName,
      scheduled_time: schedTime,
      lat: latStr ? parseFloat(latStr) : null,
      lng: lngStr ? parseFloat(lngStr) : null,
    });
  }

  return Array.from(byRoute.values()).map((r) => ({
    ...r,
    end_time: r.stops[r.stops.length - 1]?.scheduled_time || '10:10',
  }));
}

module.exports = createAdminRouter;
