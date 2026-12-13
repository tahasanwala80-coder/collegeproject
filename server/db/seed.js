const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { getDb, closeDb } = require('./index');
const { haversineMeters, normalizeStopName } = require('../utils/geo');

const RAW_PATH = path.join(__dirname, '../data/routes-raw.json');
const KNOWN_COORDS_PATH = path.join(__dirname, '../data/known-coords.json');

function hashPassword(pw) {
  return crypto.createHash('sha256').update(String(pw)).digest('hex');
}

function recomputeRouteDistances(db, routeId) {
  const rows = db
    .prepare(
      `SELECT rs.id, rs.sequence, s.lat, s.lng
       FROM route_stops rs
       JOIN stops s ON s.id = rs.stop_id
       WHERE rs.route_id = ?
       ORDER BY rs.sequence ASC`
    )
    .all(routeId);

  let cumulative = 0;
  let prev = null;
  const upd = db.prepare('UPDATE route_stops SET dist_from_start_m = ? WHERE id = ?');

  for (const row of rows) {
    if (row.lat != null && row.lng != null) {
      if (prev) {
        cumulative += haversineMeters(prev.lat, prev.lng, row.lat, row.lng);
      }
      prev = { lat: row.lat, lng: row.lng };
    }
    upd.run(Math.round(cumulative), row.id);
  }
}

function seedDatabase({ reset = false } = {}) {
  const db = getDb();
  const routesData = JSON.parse(fs.readFileSync(RAW_PATH, 'utf8'));
  const knownCoords = fs.existsSync(KNOWN_COORDS_PATH)
    ? JSON.parse(fs.readFileSync(KNOWN_COORDS_PATH, 'utf8'))
    : {};

  const run = db.transaction(() => {
    if (reset) {
      db.exec(`
        DELETE FROM live_reports;
        DELETE FROM route_status;
        DELETE FROM route_stops;
        DELETE FROM stops;
        DELETE FROM routes;
      `);
    }

    // Default demo users (student + transport admin)
    const upsertUser = db.prepare(
      `INSERT INTO users (college_id, role, password_hash)
       VALUES (?, ?, ?)
       ON CONFLICT(college_id) DO NOTHING`
    );
    upsertUser.run('admin@lnct.ac.in', 'admin', hashPassword(process.env.ADMIN_PASSWORD || 'lnctadmin123'));
    upsertUser.run('0103cs221001', 'student', null);
    upsertUser.run('student@lnct.ac.in', 'student', null);

    const insertRoute = db.prepare(
      `INSERT INTO routes (number, name, end_time, direction, is_active)
       VALUES (?, ?, ?, 'to_college', 1)
       ON CONFLICT(number) DO UPDATE SET
         name = excluded.name,
         end_time = excluded.end_time`
    );
    const getRouteByNum = db.prepare('SELECT id FROM routes WHERE number = ?');

    const getStopByNorm = db.prepare('SELECT * FROM stops WHERE normalized_name = ?');
    const insertStop = db.prepare(
      `INSERT INTO stops (name, normalized_name, aliases, lat, lng, geocode_status)
       VALUES (?, ?, ?, ?, ?, ?)`
    );
    const updateStopAliases = db.prepare('UPDATE stops SET aliases = ? WHERE id = ?');

    const upsertRouteStop = db.prepare(
      `INSERT INTO route_stops (route_id, stop_id, sequence, scheduled_time, dist_from_start_m)
       VALUES (?, ?, ?, ?, 0)
       ON CONFLICT(route_id, sequence) DO UPDATE SET
         stop_id = excluded.stop_id,
         scheduled_time = excluded.scheduled_time`
    );

    const ensureStatus = db.prepare(
      `INSERT INTO route_status (route_id, status, delay_min, contributors)
       VALUES (?, 'no_data', 0, 0)
       ON CONFLICT(route_id) DO NOTHING`
    );

    let stopCount = 0;
    let routeStopCount = 0;

    for (const r of routesData) {
      insertRoute.run(r.number, r.name, r.end_time);
      const routeRow = getRouteByNum.get(r.number);
      ensureStatus.run(routeRow.id);

      // Clear stale extra sequences if route length shrank
      db.prepare('DELETE FROM route_stops WHERE route_id = ? AND sequence > ?').run(
        routeRow.id,
        r.stops.length
      );

      r.stops.forEach((s, idx) => {
        const norm = normalizeStopName(s.name);
        const aliases = Array.from(new Set([...(s.aliases || []), s.name]));
        let stopRow = getStopByNorm.get(norm);

        if (!stopRow) {
          const kc = knownCoords[norm];
          insertStop.run(
            s.name,
            norm,
            JSON.stringify(aliases),
            kc ? kc.lat : null,
            kc ? kc.lng : null,
            kc ? (kc.status || 'ok') : 'needs_review'
          );
          stopRow = getStopByNorm.get(norm);
          stopCount++;
        } else {
          const existing = JSON.parse(stopRow.aliases || '[]');
          const merged = Array.from(new Set([...existing, ...aliases]));
          if (merged.length !== existing.length) {
            updateStopAliases.run(JSON.stringify(merged), stopRow.id);
          }
        }

        upsertRouteStop.run(routeRow.id, stopRow.id, idx + 1, s.time);
        routeStopCount++;
      });

      recomputeRouteDistances(db, routeRow.id);
    }

    return { routes: routesData.length, newStops: stopCount, routeStops: routeStopCount };
  });

  const stats = run();
  console.log('[seed] Seeded database:', stats);
  return stats;
}

if (require.main === module) {
  const reset = process.argv.includes('--reset');
  seedDatabase({ reset });
  closeDb();
}

module.exports = { seedDatabase, recomputeRouteDistances, hashPassword };
