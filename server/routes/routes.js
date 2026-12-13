const express = require('express');
const { getDb } = require('../db');
const {
  buildRouteStatusView,
  findEligibleRoutesForPosition,
} = require('../services/trackingEngine');

const router = express.Router();

/**
 * GET /api/routes
 * List all active routes with live summary and stop list (for client fuzzy search).
 */
router.get('/', (req, res) => {
  const db = getDb();
  const routes = db
    .prepare('SELECT * FROM routes WHERE is_active = 1 ORDER BY number ASC')
    .all();
  const nowMs = Date.now();
  const list = routes.map((r) => buildRouteStatusView(db, r, nowMs));
  res.json({ routes: list, server_time: nowMs });
});

/**
 * GET /api/routes/nearby?lat=...&lng=...
 * Return routes within 300m of the user's current position for crowdsourcing eligibility.
 */
router.get('/nearby', (req, res) => {
  const lat = parseFloat(req.query.lat);
  const lng = parseFloat(req.query.lng);
  if (Number.isNaN(lat) || Number.isNaN(lng)) {
    return res.status(400).json({ error: 'Valid lat and lng query parameters are required' });
  }
  const db = getDb();
  const eligible = findEligibleRoutesForPosition(db, lat, lng);
  res.json({ eligible_routes: eligible, max_distance_m: 300 });
});

/**
 * GET /api/routes/stops/search?q=...
 * Search stops by name/alias and return passing routes + scheduled times.
 */
router.get('/stops/search', (req, res) => {
  const q = String(req.query.q || '').trim().toLowerCase();
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT s.id as stop_id, s.name as stop_name, s.aliases, s.lat, s.lng,
              rs.scheduled_time, rs.sequence,
              r.id as route_id, r.number as route_number, r.name as route_name, r.end_time
       FROM stops s
       JOIN route_stops rs ON rs.stop_id = s.id
       JOIN routes r ON r.id = rs.route_id
       WHERE r.is_active = 1
       ORDER BY s.name ASC, r.number ASC`
    )
    .all();

  const grouped = new Map();
  for (const row of rows) {
    const aliases = JSON.parse(row.aliases || '[]');
    const matches =
      !q ||
      row.stop_name.toLowerCase().includes(q) ||
      aliases.some((a) => a.toLowerCase().includes(q));
    if (!matches) continue;

    if (!grouped.has(row.stop_id)) {
      grouped.set(row.stop_id, {
        stop_id: row.stop_id,
        name: row.stop_name,
        aliases,
        lat: row.lat,
        lng: row.lng,
        routes: [],
      });
    }
    grouped.get(row.stop_id).routes.push({
      route_id: row.route_id,
      route_number: row.route_number,
      route_name: row.route_name,
      scheduled_time: row.scheduled_time,
      end_time: row.end_time,
    });
  }

  res.json({ stops: Array.from(grouped.values()) });
});

/**
 * GET /api/routes/:number
 * Get full route details, polyline stops, and live status by route number (1..30).
 */
router.get('/:number', (req, res) => {
  const num = parseInt(req.params.number, 10);
  if (Number.isNaN(num)) {
    return res.status(400).json({ error: 'Invalid route number' });
  }
  const db = getDb();
  const route = db
    .prepare('SELECT * FROM routes WHERE number = ? AND is_active = 1')
    .get(num);

  if (!route) {
    return res.status(404).json({ error: `Route ${num} not found` });
  }
  res.json(buildRouteStatusView(db, route, Date.now()));
});

module.exports = router;
