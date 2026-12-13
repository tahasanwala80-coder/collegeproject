# LNCT Bus Tracker

A mobile-first, crowdsourced live bus tracking web app for **LNCT Bhopal** (Routes 1–30 across Bhopal, Sehore, Obedullahganj/Mandideep, Raisen, and Vidisha) inspired by *Where Is My Train*. Built with React, Vite, Tailwind CSS, Leaflet + OpenStreetMap, Node.js, Express, Socket.io, and SQLite.

---

## 1. Setup Steps

### Prerequisites
- Node.js 18+ (tested on Node v22)

### Backend Setup
```bash
cd server
npm install
npm run seed          # Seeds all 30 routes, 169 stops, and demo users into server/db/lnct.db
npm run dev           # Starts Express + Socket.io on http://localhost:4000
```

### Frontend Setup
```bash
cd client
npm install
npm run dev           # Starts Vite dev server on http://localhost:5173 (proxies /api & /socket.io)
```

### Optional: Live Nominatim Geocoding
```bash
cd server
npm run geocode             # Geocodes any missing/flagged stops via Nominatim (1 req/sec)
npm run geocode -- --all    # Re-geocodes all stops and writes server/data/geocode-review.json
```

### Demo Credentials
- **Student Login (for "I'm on this bus"):** Any roll number (`0103cs221001`) or `@lnct.ac.in` email
- **Admin Panel (`/admin`):** `admin@lnct.ac.in` / `lnctadmin123` (override via `ADMIN_PASSWORD`)

---

## 2. Architecture Diagram (Slide-Ready)

```mermaid
flowchart TB
    subgraph Clients["Mobile & Web Clients (HTTPS)"]
        Waiting["Student at Stop<br/>Fuzzy Search • Leaflet Map • Timeline"]
        Rider["Student on Bus<br/>Consent • Geolocation watchPosition (12s)"]
        Admin["Transport Admin<br/>Edit Routes • Fix Geocodes • CSV/JSON Import"]
    end

    subgraph Server["Node.js Backend (Express + Socket.io)"]
        Auth["JWT Auth<br/>(Roll No / Admin)"]
        Engine["Tracking Engine<br/>1. Accuracy ≤100m & ≤300m Corridor Check<br/>2. Spatial Median + Outlier Rejection<br/>3. Polyline Snap, Delay & Revised ETA<br/>4. College 200m Geofence & 15m Expiry"]
        Sockets["Socket.io Rooms<br/>(route:N, routes:summary)"]
    end

    subgraph Storage["Persistence & Seed Tools"]
        DB[("SQLite (lnct.db)<br/>routes, stops, route_stops,<br/>live_reports, route_status, users")]
        Nominatim["Nominatim Geocoder<br/>+ geocode-review.json"]
    end

    Waiting <-->|"REST + WebSocket"| Sockets
    Rider -->|"POST /api/live/ping"| Auth --> Engine
    Admin -->|"CRUD / Import"| Auth --> DB
    Engine <--> DB
    Engine --> Sockets
    Nominatim -.->|"Seed / Review"| DB
```

---

## 3. Backend API Reference

### Auth
- `POST /api/auth/student`
  - Request: `{ "college_id": "0103CS221045" }`
  - Response: `{ "token": "<jwt>", "user": { "id": 4, "college_id": "0103cs221045", "role": "student" } }`
- `POST /api/auth/admin`
  - Request: `{ "college_id": "admin@lnct.ac.in", "password": "lnctadmin123" }`
  - Response: `{ "token": "<jwt>", "user": { "id": 1, "college_id": "admin@lnct.ac.in", "role": "admin" } }`

### Routes & Search
- `GET /api/routes` — All 30 routes with `route`, `live` status, and `stops`.
- `GET /api/routes/:number` — Full route details, polyline stops with `revised_time`, and `live` status.
- `GET /api/routes/stops/search?q=chetak` — Returns matching stops and all passing routes + scheduled times.
- `GET /api/routes/nearby?lat=23.2370&lng=77.4405` — Returns only routes within 300 m of the rider.

### Crowdsourced Live Tracking (JWT Required)
- `POST /api/live/ping`
  - Request: `{ "route_number": 8, "lat": 23.2370, "lng": 77.4405, "accuracy": 14, "ts": 1734073860000 }`
  - Response (`200`): `{ "accepted": true, "auto_stopped": false, "live": { "status": "running", "delay_min": 6, "next_stop": { "name": "LNCT College", "revised_time": "10:16" } } }`
  - Rejection (`403` off-route): `{ "error": "You appear to be 1420m away from Route 8..." }`
- `POST /api/live/stop` — Immediately removes rider's active ping on one-tap stop.

### Admin (Admin JWT Required)
- `GET /api/admin/stops?status=needs_review`
- `PUT /api/admin/stops/:id` — Update stop name/coordinates manually.
- `POST /api/admin/routes` / `PUT /api/admin/routes/:number` / `DELETE /api/admin/routes/:number`
- `POST /api/admin/import` — Bulk import from `{ "format": "csv" | "json", "data": ... }`.

---

## 4. Route Snapping, Delay & ETA Algorithm

1. **Privacy & Quality Gate**: Incoming GPS readings with `accuracy > 100 m` are ignored. Using an equirectangular local meter projection, the point is projected onto every stop-to-stop segment `[stop_i, stop_{i+1}]` of the route. If the shortest perpendicular distance exceeds **300 m**, the ping is rejected.
2. **Multi-Rider Median Aggregation**: From all accepted pings in the last **90 seconds** (latest ping per unique `user_id`), the server calculates the component-wise **spatial median** `(medianLat, medianLng)`, discards any outlier `> 400 m` from the median, and recomputes the median.
3. **Snapping & Delay**: The median position is snapped onto the nearest segment `[stop_i, stop_{i+1}]` at fraction $t \in [0, 1]$. Expected scheduled time is interpolated:
   $$T_{\text{expected}} = T_i + t \cdot (T_{i+1} - T_i), \qquad \text{delay\_min} = \text{round}(T_{\text{actual}} - T_{\text{expected}})$$
   Every upcoming stop $k > \text{last\_stop\_seq}$ receives $\text{revised\_ETA}_k = T_k + \text{delay\_min}$.
4. **Geofence & Fallback**: Entering within **200 m** of the final `LNCT College` stop marks the bus `reached` and auto-stops sharing. Data older than **2 min** is flagged **stale**; after **15 min** without updates, the bus resets to `No live data`.

---

## 5. Test Plan & Demo Simulator

### Automated Unit Tests
```bash
cd server
npm test
```
Verifies accuracy >100 m rejection, >300 m off-route rejection, multi-rider spatial median + outlier handling, delay + revised ETA math, and college geofence auto-stop.

### Live GPS Replay Demo (No Real Bus Needed)
1. Start the backend (`cd server && npm run dev`) and frontend (`cd client && npm run dev`).
2. Open `http://localhost:5173/route/8` (or `/route/7`) on your phone or browser.
3. In another terminal, replay simulated GPS movement with a 6-minute delay:
   ```bash
   cd server
   npm run simulate -- --route=8 --delay=6 --interval=2000 --steps=4
   ```
4. Watch the bus marker animate live along the Leaflet polyline, status chip turn amber (`Delayed 6 min`), stop timeline advance, and sharing auto-stop upon reaching LNCT College.
