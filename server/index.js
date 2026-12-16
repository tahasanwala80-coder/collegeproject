require('dotenv').config();
const http = require('http');
const express = require('express');
const cors = require('cors');
const { Server } = require('socket.io');

const { getDb } = require('./db');
const { seedDatabase } = require('./db/seed');
const { sweepExpiredRoutes } = require('./services/trackingEngine');

const authRouter = require('./routes/auth');
const routesRouter = require('./routes/routes');
const createLiveRouter = require('./routes/live');
const createAdminRouter = require('./routes/admin');

const PORT = parseInt(process.env.PORT || '4000', 10);

// Ensure DB is initialized and seeded if empty
const db = getDb();
const routeCount = db.prepare('SELECT COUNT(*) as c FROM routes').get().c;
if (routeCount === 0) {
  seedDatabase();
}

const app = express();
app.use(cors());
app.use(express.json({ limit: '2mb' }));

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
});

function broadcastRouteUpdate(routeView) {
  if (!routeView?.route) return;
  io.to(`route:${routeView.route.number}`).emit('route:update', routeView);
  io.emit('routes:summary', {
    route: routeView.route,
    live: routeView.live,
  });
}

io.on('connection', (socket) => {
  socket.on('subscribe:route', (routeNumber) => {
    socket.join(`route:${routeNumber}`);
  });
  socket.on('unsubscribe:route', (routeNumber) => {
    socket.leave(`route:${routeNumber}`);
  });
});

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', time: Date.now() });
});

app.use('/api/auth', authRouter);
app.use('/api/routes', routesRouter);
app.use('/api/live', createLiveRouter(broadcastRouteUpdate));
app.use('/api/admin', createAdminRouter(broadcastRouteUpdate));

// Serve the built React app
const path = require('path');
const clientDist = path.join(__dirname, '../client/dist');
app.use(express.static(clientDist));
app.get(/^(?!\/api).*/, (_req, res) => {
  res.sendFile(path.join(clientDist, 'index.html'));
});

// Sweep stale/expired buses every 30s
const sweepTimer = setInterval(() => {
  try {
    sweepExpiredRoutes(db, broadcastRouteUpdate);
  } catch (err) {
    console.error('[sweep] Error:', err.message);
  }
}, 30 * 1000);
sweepTimer.unref();

server.listen(PORT, () => {
  console.log(`LNCT Bus Tracker server running on http://localhost:${PORT}`);
});
