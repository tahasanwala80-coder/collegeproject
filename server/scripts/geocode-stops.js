/**
 * Geocode stops via OpenStreetMap Nominatim and flag any failures for manual admin review.
 * Usage:
 *   npm run geocode             (geocodes only stops with pending/needs_review or missing lat/lng)
 *   npm run geocode -- --all    (re-geocodes every stop via Nominatim, 1 req/sec)
 */
const fs = require('fs');
const path = require('path');
const { getDb, closeDb } = require('../db');
const { recomputeRouteDistances } = require('../db/seed');

const REVIEW_PATH = path.join(__dirname, '../data/geocode-review.json');

// Bounding box covering Bhopal, Sehore, Obedullahganj/Mandideep, Raisen, Vidisha
const MP_BOUNDS = {
  minLat: 22.85,
  maxLat: 23.65,
  minLng: 76.95,
  maxLng: 78.05,
};

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function inRegionBounds(lat, lng) {
  return (
    lat >= MP_BOUNDS.minLat &&
    lat <= MP_BOUNDS.maxLat &&
    lng >= MP_BOUNDS.minLng &&
    lng <= MP_BOUNDS.maxLng
  );
}

function buildSearchQuery(stopName) {
  const lower = stopName.toLowerCase();
  if (lower.includes('sehore')) return `${stopName}, Sehore, Madhya Pradesh, India`;
  if (lower.includes('vidisha')) return `${stopName}, Vidisha, Madhya Pradesh, India`;
  if (lower === 'raisen') return `Raisen, Madhya Pradesh, India`;
  if (lower.includes('obedullah') || lower.includes('mandideep')) {
    return `${stopName}, Raisen, Madhya Pradesh, India`;
  }
  if (lower.includes('lnct')) return `LNCT University, Kalchuri Nagar, Raisen Road, Bhopal, India`;
  return `${stopName}, Bhopal, Madhya Pradesh, India`;
}

async function queryNominatim(query) {
  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.searchParams.set('q', query);
  url.searchParams.set('format', 'json');
  url.searchParams.set('limit', '1');
  url.searchParams.set('countrycodes', 'in');

  const res = await fetch(url.toString(), {
    headers: {
      'User-Agent': 'LNCT-Bus-Tracker-MiniProject/1.0 (college-transport-tracker)',
      Accept: 'application/json',
    },
  });
  if (!res.ok) {
    throw new Error(`Nominatim HTTP ${res.status}`);
  }
  const data = await res.json();
  return Array.isArray(data) && data.length > 0 ? data[0] : null;
}

async function runGeocoder({ forceAll = false } = {}) {
  const db = getDb();
  const stops = forceAll
    ? db.prepare('SELECT * FROM stops ORDER BY id').all()
    : db
        .prepare(
          `SELECT * FROM stops
           WHERE lat IS NULL OR lng IS NULL OR geocode_status IN ('pending', 'needs_review')
           ORDER BY id`
        )
        .all();

  console.log(`[geocode] Stops queued for Nominatim lookup: ${stops.length}`);

  const updateOk = db.prepare(
    `UPDATE stops SET lat = ?, lng = ?, geocode_status = 'ok' WHERE id = ?`
  );
  const updateFlagged = db.prepare(
    `UPDATE stops SET geocode_status = 'needs_review' WHERE id = ?`
  );

  const flagged = [];
  let succeeded = 0;

  for (const stop of stops) {
    const query = buildSearchQuery(stop.name);
    try {
      const hit = await queryNominatim(query);
      if (hit) {
        const lat = parseFloat(hit.lat);
        const lng = parseFloat(hit.lon);
        if (inRegionBounds(lat, lng)) {
          updateOk.run(lat, lng, stop.id);
          succeeded++;
          console.log(`  [OK] ${stop.name} -> (${lat.toFixed(5)}, ${lng.toFixed(5)})`);
        } else {
          updateFlagged.run(stop.id);
          flagged.push({
            id: stop.id,
            name: stop.name,
            query,
            reason: `Out of Bhopal/MP bounds (${lat.toFixed(4)}, ${lng.toFixed(4)})`,
          });
          console.warn(`  [FLAG] ${stop.name}: out of bounds`);
        }
      } else {
        updateFlagged.run(stop.id);
        flagged.push({ id: stop.id, name: stop.name, query, reason: 'No Nominatim result' });
        console.warn(`  [FLAG] ${stop.name}: no result`);
      }
    } catch (err) {
      updateFlagged.run(stop.id);
      flagged.push({ id: stop.id, name: stop.name, query, reason: err.message });
      console.error(`  [ERR] ${stop.name}: ${err.message}`);
    }
    // Nominatim usage policy: max 1 request per second
    await sleep(1100);
  }

  // Recompute cumulative distances for all routes
  const routes = db.prepare('SELECT id FROM routes').all();
  for (const r of routes) {
    recomputeRouteDistances(db, r.id);
  }

  // Export all currently flagged stops for manual fixing
  const allFlagged = db
    .prepare(`SELECT id, name, lat, lng, geocode_status FROM stops WHERE geocode_status = 'needs_review'`)
    .all();

  fs.writeFileSync(
    REVIEW_PATH,
    JSON.stringify({ generatedAt: new Date().toISOString(), flagged: allFlagged, lastRunErrors: flagged }, null, 2)
  );

  console.log(`[geocode] Done. Succeeded: ${succeeded}, Needs manual review: ${allFlagged.length}`);
  console.log(`[geocode] Review report saved to ${REVIEW_PATH}`);
}

if (require.main === module) {
  const forceAll = process.argv.includes('--all');
  runGeocoder({ forceAll })
    .then(() => closeDb())
    .catch((err) => {
      console.error(err);
      closeDb();
      process.exit(1);
    });
}

module.exports = { runGeocoder };
