import { customAlphabet } from 'nanoid';
import { db } from './db.js';

// Ambiguous characters (0/O, 1/I) are excluded so a code is easy to read
// aloud or type on a phone keyboard without mistakes.
const CODE_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const generateCode = customAlphabet(CODE_ALPHABET, 6);
const generateToken = customAlphabet(
  'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789',
  32
);

// Internally this still uses "watcher" / "sharer" as the field names —
// that's just implementation detail. Everywhere a person actually sees
// text, the roles are called "Receiver" (watcher) and "Sender" (sharer).
// Nobody enters a name; a session only ever has these two fixed roles.
const sessions = new Map();

const JOIN_WINDOW_MS = 15 * 60 * 1000; // a fresh code stops working if unused this long
const INACTIVITY_TIMEOUT_MS = 45 * 60 * 1000; // an active session dies after this much silence
const RECONNECT_GRACE_MS = 5 * 60 * 1000; // time allowed to reconnect after a dropped socket

const upsertStmt = db.prepare(`
  INSERT INTO sessions (code, created_at, last_activity, radius_meters, watcher_token, sharer_token)
  VALUES (@code, @createdAt, @lastActivity, @radiusMeters, @watcherToken, @sharerToken)
  ON CONFLICT(code) DO UPDATE SET
    last_activity = excluded.last_activity,
    radius_meters = excluded.radius_meters,
    sharer_token = excluded.sharer_token
`);
const deleteStmt = db.prepare('DELETE FROM sessions WHERE code = ?');
const selectAllStmt = db.prepare('SELECT * FROM sessions');

function makeParticipant(token) {
  return {
    token: token || generateToken(),
    socketId: null,
    connected: false,
    disconnectedAt: null,
    location: null, // { lat, lng, accuracy, updatedAt } — never persisted, see db.js
    pushSubscription: null,
  };
}

/** Writes only the durable fields of a session to disk. Best-effort: a
 * write failure here should never take down a live in-memory session. */
function persist(session) {
  try {
    upsertStmt.run({
      code: session.code,
      createdAt: session.createdAt,
      lastActivity: session.lastActivity,
      radiusMeters: session.radiusMeters,
      watcherToken: session.watcher.token,
      sharerToken: session.sharer?.token ?? null,
    });
  } catch (err) {
    console.warn('[db] failed to persist session (continuing in-memory only):', err.message);
  }
}

function forget(code) {
  try {
    deleteStmt.run(code);
  } catch (err) {
    console.warn('[db] failed to remove persisted session:', err.message);
  }
}

/** Rebuilds the in-memory cache from disk on startup. Sessions that have
 * clearly gone stale while the server was down are dropped immediately
 * rather than resurrected. */
export function loadPersistedSessions() {
  const now = Date.now();
  let loaded = 0;

  for (const row of selectAllStmt.all()) {
    const tooOld = now - row.last_activity > INACTIVITY_TIMEOUT_MS;
    const neverJoinedAndExpired = !row.sharer_token && now - row.created_at > JOIN_WINDOW_MS;

    if (tooOld || neverJoinedAndExpired) {
      forget(row.code);
      continue;
    }

    sessions.set(row.code, {
      code: row.code,
      createdAt: row.created_at,
      lastActivity: row.last_activity,
      radiusMeters: row.radius_meters,
      zoneStatus: 'safe',
      alertAcknowledged: true,
      armed: false,
      baselineSet: false,
      watcher: makeParticipant(row.watcher_token),
      sharer: row.sharer_token ? makeParticipant(row.sharer_token) : null,
    });
    loaded += 1;
  }

  if (loaded > 0) {
    console.log(`[db] restored ${loaded} session(s) from a previous run`);
  }
}

export function createSession({ radiusMeters }) {
  let code;
  do {
    code = generateCode();
  } while (sessions.has(code));

  const session = {
    code,
    createdAt: Date.now(),
    lastActivity: Date.now(),
    radiusMeters,
    zoneStatus: 'safe',
    alertAcknowledged: true,
    armed: false,
    baselineSet: false,
    watcher: makeParticipant(),
    sharer: null,
  };

  sessions.set(code, session);
  persist(session);
  return session;
}

export function getSession(code) {
  return sessions.get(code) || null;
}

export function joinSession(code) {
  const session = sessions.get(code);
  if (!session) return { error: 'SESSION_NOT_FOUND' };
  if (session.sharer) return { error: 'SESSION_FULL' };

  session.sharer = makeParticipant();
  session.lastActivity = Date.now();
  persist(session);
  return { session };
}

export function findParticipantByToken(session, token) {
  if (!token) return null;
  if (session.watcher?.token === token) return { role: 'watcher', participant: session.watcher };
  if (session.sharer?.token === token) return { role: 'sharer', participant: session.sharer };
  return null;
}

export function endSession(code) {
  sessions.delete(code);
  forget(code);
}

export function touchSession(session) {
  session.lastActivity = Date.now();
  // Also covers radius changes, since radius:update calls this right
  // after mutating session.radiusMeters directly.
  persist(session);
}

export function publicSessionInfo(session) {
  return {
    code: session.code,
    radiusMeters: session.radiusMeters,
    hasSharer: Boolean(session.sharer),
  };
}

export function sessionCount() {
  return sessions.size;
}

/** A participant counts as "gone" once they've had a fair chance to connect and haven't. */
function isParticipantGone(participant, now, sinceFallback) {
  if (!participant) return true;
  if (participant.connected) return false;
  const since = participant.disconnectedAt ?? sinceFallback;
  return now - since > RECONNECT_GRACE_MS;
}

function cleanupSessions() {
  const now = Date.now();
  for (const [code, session] of sessions.entries()) {
    const neverJoined = !session.sharer && now - session.createdAt > JOIN_WINDOW_MS;
    const wentQuiet = now - session.lastActivity > INACTIVITY_TIMEOUT_MS;

    let bothGone = false;
    if (session.sharer) {
      bothGone =
        isParticipantGone(session.watcher, now, session.createdAt) &&
        isParticipantGone(session.sharer, now, session.lastActivity);
    }

    if (neverJoined || wentQuiet || bothGone) {
      sessions.delete(code);
      forget(code);
    }
  }
}

export function startCleanupLoop() {
  return setInterval(cleanupSessions, 60 * 1000);
}
