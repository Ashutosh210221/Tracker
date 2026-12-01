import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import http from 'node:http';
import express from 'express';
import cors from 'cors';
import { Server } from 'socket.io';

import sessionsRouter from './routes/sessions.js';
import { registerSocketHandlers } from './socketHandlers.js';
import { loadPersistedSessions, sessionCount, startCleanupLoop } from './sessionStore.js';
import { getPublicKey } from './push.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 4000;
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || 'http://localhost:5173';

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: CLIENT_ORIGIN, methods: ['GET', 'POST'] },
});

app.use(cors({ origin: CLIENT_ORIGIN }));
app.use(express.json());

app.get('/api/health', (req, res) => {
  res.json({ ok: true, sessions: sessionCount() });
});

app.get('/api/push/public-key', (req, res) => {
  res.json({ publicKey: getPublicKey() });
});

app.use('/api/sessions', sessionsRouter);

// In production, one Express process serves the built React app AND the
// API AND Socket.IO, all on one port. That means testing on two real
// phones only needs a single HTTPS tunnel (see the README) instead of two.
const clientDistDir = path.join(__dirname, '..', '..', 'client', 'dist');
app.use(express.static(clientDistDir));

// SPA fallback: any GET that isn't an API or Socket.IO request falls
// through to index.html so React Router can handle client-side routes
// like /session/ABC123 on a full page load. Written as plain middleware
// (no wildcard route pattern) so it behaves the same across Express
// versions and can't be tripped up by path-pattern syntax changes.
app.use((req, res, next) => {
  if (req.method !== 'GET' || req.path.startsWith('/api') || req.path.startsWith('/socket.io')) {
    return next();
  }
  res.sendFile(path.join(clientDistDir, 'index.html'), (err) => {
    if (err) next();
  });
});

registerSocketHandlers(io);
loadPersistedSessions();
startCleanupLoop();

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE') {
    console.error(
      `\nPort ${PORT} is already in use — is another SafeZone server (or something else) already running?\n` +
        `Stop it first, or set a different PORT in server/.env.\n`
    );
    process.exit(1);
  }
  throw err;
});

server.listen(PORT, () => {
  console.log(`SafeZone server listening on http://localhost:${PORT}`);
});
