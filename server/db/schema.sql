-- LNCT Bus Tracker SQLite Schema
PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  college_id TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL CHECK (role IN ('student', 'admin')) DEFAULT 'student',
  password_hash TEXT,
  created_at DATETIME DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS routes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  number INTEGER NOT NULL UNIQUE,
  name TEXT NOT NULL,
  end_time TEXT NOT NULL,
  direction TEXT NOT NULL DEFAULT 'to_college',
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS stops (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  normalized_name TEXT NOT NULL UNIQUE,
  aliases TEXT NOT NULL DEFAULT '[]',
  lat REAL,
  lng REAL,
  geocode_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (geocode_status IN ('pending', 'ok', 'needs_review', 'manual'))
);

CREATE TABLE IF NOT EXISTS route_stops (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  route_id INTEGER NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  stop_id INTEGER NOT NULL REFERENCES stops(id) ON DELETE CASCADE,
  sequence INTEGER NOT NULL,
  scheduled_time TEXT NOT NULL,
  dist_from_start_m REAL NOT NULL DEFAULT 0,
  UNIQUE (route_id, sequence)
);

CREATE TABLE IF NOT EXISTS live_reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  route_id INTEGER NOT NULL REFERENCES routes(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  accuracy REAL NOT NULL,
  ts INTEGER NOT NULL,
  accepted INTEGER NOT NULL DEFAULT 1,
  reject_reason TEXT
);

CREATE TABLE IF NOT EXISTS route_status (
  route_id INTEGER PRIMARY KEY REFERENCES routes(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'not_started'
    CHECK (status IN ('not_started', 'running', 'reached', 'no_data')),
  last_stop_seq INTEGER,
  snapped_lat REAL,
  snapped_lng REAL,
  progress_m REAL NOT NULL DEFAULT 0,
  delay_min INTEGER NOT NULL DEFAULT 0,
  contributors INTEGER NOT NULL DEFAULT 0,
  updated_at INTEGER
);

CREATE INDEX IF NOT EXISTS idx_route_stops_route ON route_stops(route_id, sequence);
CREATE INDEX IF NOT EXISTS idx_route_stops_stop ON route_stops(stop_id);
CREATE INDEX IF NOT EXISTS idx_live_reports_route_ts ON live_reports(route_id, ts);
CREATE INDEX IF NOT EXISTS idx_live_reports_user_ts ON live_reports(user_id, ts);
