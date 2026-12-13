const { describe, it, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const os = require('os');

describe('Tracking Engine & Geospatial Algorithms', () => {
  let dbModule;
  let tmpDbPath;

  beforeEach(() => {
    tmpDbPath = path.join(os.tmpdir(), `lnct-test-${Date.now()}-${Math.random().toString(16).slice(2)}.db`);
    process.env.DB_PATH = tmpDbPath;
    delete require.cache[require.resolve('../db')];
    delete require.cache[require.resolve('../db/seed')];
    dbModule = require('../db');
    const { seedDatabase } = require('../db/seed');
    seedDatabase({ reset: true });
  });

  afterEach(() => {
    dbModule.closeDb();
    if (fs.existsSync(tmpDbPath)) fs.unlinkSync(tmpDbPath);
  });

  it('rejects pings with accuracy > 100m and pings > 300m off-route', () => {
    const db = dbModule.getDb();
    const { processLivePing } = require('../services/trackingEngine');
    const route7 = db.prepare('SELECT * FROM routes WHERE number = 7').get();
    const student = db.prepare(`SELECT * FROM users WHERE college_id = '0103cs221001'`).get();

    // Low accuracy > 100m
    const badAcc = processLivePing({
      db,
      routeId: route7.id,
      userId: student.id,
      lat: 23.2332,
      lng: 77.4342,
      accuracy: 150,
      simTimeMin: 9 * 60 + 30,
    });
    assert.equal(badAcc.ok, false);
    assert.equal(badAcc.statusCode, 422);

    // Off-route (>300m away from Route 7, e.g. Sehore)
    const offRoute = processLivePing({
      db,
      routeId: route7.id,
      userId: student.id,
      lat: 23.2032,
      lng: 77.0844,
      accuracy: 15,
      simTimeMin: 9 * 60 + 30,
    });
    assert.equal(offRoute.ok, false);
    assert.equal(offRoute.statusCode, 403);
  });

  it('computes spatial median ignoring outliers, snaps to route, calculates delay & revised ETAs', () => {
    const db = dbModule.getDb();
    const { processLivePing } = require('../services/trackingEngine');
    const route8 = db.prepare('SELECT * FROM routes WHERE number = 8').get();
    // Route 8: Jyoti Talkies (09:40) -> Chetak Bridge (09:45) -> LNCT College (10:10)

    db.prepare(`INSERT INTO users (college_id, role) VALUES ('u2', 'student'), ('u3', 'student')`).run();
    const users = db.prepare(`SELECT id FROM users WHERE role = 'student'`).all();
    const nowMs = Date.now();

    // Two honest riders right at Chetak Bridge (23.2370, 77.4405) at 09:51 (6 min late!)
    const r1 = processLivePing({
      db,
      routeId: route8.id,
      userId: users[0].id,
      lat: 23.2370,
      lng: 77.4405,
      accuracy: 12,
      ts: nowMs,
      simTimeMin: 9 * 60 + 51,
    });
    assert.equal(r1.ok, true);

    const r2 = processLivePing({
      db,
      routeId: route8.id,
      userId: users[1].id,
      lat: 23.2371,
      lng: 77.4406,
      accuracy: 10,
      ts: nowMs,
      simTimeMin: 9 * 60 + 51,
    });
    assert.equal(r2.ok, true);

    // Third rider sends an outlier 250m off-axis (still inside 300m corridor or shifted along route)
    const r3 = processLivePing({
      db,
      routeId: route8.id,
      userId: users[2].id,
      lat: 23.2352,
      lng: 77.4382,
      accuracy: 25,
      ts: nowMs,
      simTimeMin: 9 * 60 + 51,
    });
    assert.equal(r3.ok, true);
    assert.equal(r3.view.live.contributors, 3);
    assert.equal(r3.view.live.status, 'running');
    assert.equal(r3.view.live.delay_min, 6);
    assert.equal(r3.view.live.next_stop.name, 'LNCT College');
    assert.equal(r3.view.live.next_stop.revised_time, '10:16');
  });

  it('auto-stops when bus enters LNCT College 200m geofence', () => {
    const db = dbModule.getDb();
    const { processLivePing } = require('../services/trackingEngine');
    const route8 = db.prepare('SELECT * FROM routes WHERE number = 8').get();
    const student = db.prepare(`SELECT * FROM users WHERE college_id = '0103cs221001'`).get();

    const reached = processLivePing({
      db,
      routeId: route8.id,
      userId: student.id,
      lat: 23.2513,
      lng: 77.5249,
      accuracy: 15,
      simTimeMin: 10 * 60 + 12,
    });
    assert.equal(reached.ok, true);
    assert.equal(reached.autoStopped, true);
    assert.equal(reached.view.live.status, 'reached');
    assert.equal(reached.view.live.status_label, 'Reached college');
  });
});
