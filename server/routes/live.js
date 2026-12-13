const express = require('express');
const { getDb } = require('../db');
const { requireAuth } = require('../middleware/auth');
const {
  processLivePing,
  stopRiderSharing,
  buildRouteStatusView,
} = require('../services/trackingEngine');

function createLiveRouter(broadcastRouteUpdate) {
  const router = express.Router();

  /**
   * POST /api/live/ping
   * Submit a crowdsourced GPS ping from an authenticated rider.
   */
  router.post('/ping', requireAuth, (req, res) => {
    const { route_id, route_number, lat, lng, accuracy, ts, sim_time_min } = req.body || {};
    const db = getDb();

    let resolvedRouteId = route_id ? parseInt(route_id, 10) : null;
    if (!resolvedRouteId && route_number != null) {
      const r = db.prepare('SELECT id FROM routes WHERE number = ?').get(parseInt(route_number, 10));
      resolvedRouteId = r?.id || null;
    }

    if (!resolvedRouteId || typeof lat !== 'number' || typeof lng !== 'number') {
      return res.status(400).json({ error: 'route_id (or route_number), lat, and lng are required' });
    }

    const result = processLivePing({
      db,
      routeId: resolvedRouteId,
      userId: req.user.id,
      lat,
      lng,
      accuracy: typeof accuracy === 'number' ? accuracy : 20,
      ts: typeof ts === 'number' ? ts : Date.now(),
      simTimeMin: sim_time_min != null ? Number(sim_time_min) : null,
    });

    if (!result.ok) {
      return res.status(result.statusCode || 400).json({
        error: result.error,
        distance_m: result.distance_m,
      });
    }

    if (broadcastRouteUpdate) {
      broadcastRouteUpdate(result.view);
    }

    return res.json({
      accepted: true,
      auto_stopped: result.autoStopped,
      live: result.view.live,
    });
  });

  /**
   * POST /api/live/stop
   * One-tap stop sharing for the logged-in rider.
   */
  router.post('/stop', requireAuth, (req, res) => {
    const { route_id, route_number } = req.body || {};
    const db = getDb();
    let resolvedRouteId = route_id ? parseInt(route_id, 10) : null;
    if (!resolvedRouteId && route_number != null) {
      const r = db.prepare('SELECT id FROM routes WHERE number = ?').get(parseInt(route_number, 10));
      resolvedRouteId = r?.id || null;
    }
    if (!resolvedRouteId) {
      return res.status(400).json({ error: 'route_id or route_number is required' });
    }

    const result = stopRiderSharing({
      db,
      routeId: resolvedRouteId,
      userId: req.user.id,
    });

    if (result?.view && broadcastRouteUpdate) {
      broadcastRouteUpdate(result.view);
    }
    return res.json({ stopped: true, live: result?.view?.live || null });
  });

  /**
   * POST /api/live/reset/:number
   * Reset a route back to "no_data" (useful after running a simulation demo).
   */
  router.post('/reset/:number', requireAuth, (req, res) => {
    const num = parseInt(req.params.number, 10);
    const db = getDb();
    const route = db.prepare('SELECT * FROM routes WHERE number = ?').get(num);
    if (!route) return res.status(404).json({ error: 'Route not found' });

    db.prepare('DELETE FROM live_reports WHERE route_id = ?').run(route.id);
    db.prepare(
      `UPDATE route_status
       SET status = 'no_data', last_stop_seq = NULL, snapped_lat = NULL, snapped_lng = NULL,
           progress_m = 0, delay_min = 0, contributors = 0, updated_at = NULL
       WHERE route_id = ?`
    ).run(route.id);

    const view = buildRouteStatusView(db, route);
    if (broadcastRouteUpdate) broadcastRouteUpdate(view);
    return res.json({ reset: true, view });
  });

  return router;
}

module.exports = createLiveRouter;
