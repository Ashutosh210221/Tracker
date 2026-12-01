import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import {
  createSession,
  findParticipantByToken,
  getSession,
  joinSession,
  publicSessionInfo,
  touchSession,
} from '../sessionStore.js';

const router = Router();

const MIN_RADIUS = 50;
const MAX_RADIUS = 20000; // 20km — generous upper bound, still keeps radius inputs sane

// Slows down brute-force guessing of session codes without getting in the
// way of someone who mistypes a code a couple of times.
const joinLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'TOO_MANY_ATTEMPTS' },
});

function normalizeCode(code) {
  return String(code || '').trim().toUpperCase();
}

// POST /api/sessions — the Receiver creates a session
router.post('/', (req, res) => {
  const { radiusMeters } = req.body || {};

  const radius = Number(radiusMeters);
  if (!Number.isFinite(radius) || radius < MIN_RADIUS || radius > MAX_RADIUS) {
    return res.status(400).json({ error: 'INVALID_RADIUS' });
  }

  const session = createSession({ radiusMeters: radius });

  res.status(201).json({
    code: session.code,
    token: session.watcher.token,
    radiusMeters: session.radiusMeters,
  });
});

// GET /api/sessions/:code — lets the join page show a clear error *before*
// asking for a sensitive permission it might not even need.
router.get('/:code', (req, res) => {
  const session = getSession(normalizeCode(req.params.code));
  if (!session) return res.status(404).json({ error: 'SESSION_NOT_FOUND' });
  res.json(publicSessionInfo(session));
});

// POST /api/sessions/:code/join — the Sender joins with just the code
router.post('/:code/join', joinLimiter, (req, res) => {
  const code = normalizeCode(req.params.code);

  const result = joinSession(code);
  if (result.error) {
    const statusByError = { SESSION_NOT_FOUND: 404, SESSION_FULL: 409 };
    return res.status(statusByError[result.error] || 400).json({ error: result.error });
  }

  const { session } = result;
  touchSession(session);

  res.status(201).json({
    token: session.sharer.token,
    radiusMeters: session.radiusMeters,
  });
});

// POST /api/sessions/:code/push-subscription — opt-in background alerts
router.post('/:code/push-subscription', (req, res) => {
  const code = normalizeCode(req.params.code);
  const { token, subscription } = req.body || {};

  const session = getSession(code);
  if (!session) return res.status(404).json({ error: 'SESSION_NOT_FOUND' });

  const match = findParticipantByToken(session, token);
  if (!match) return res.status(403).json({ error: 'INVALID_TOKEN' });

  match.participant.pushSubscription = subscription || null;
  res.json({ ok: true });
});

export default router;
