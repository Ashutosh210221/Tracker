import { endSession, findParticipantByToken, getSession, touchSession } from './sessionStore.js';
import { haversineDistanceMeters } from './geo.js';
import { sendPush } from './push.js';

const MIN_RADIUS = 50;
const MAX_RADIUS = 20000;

function roomName(code) {
  return `session:${code}`;
}

function buildStatePayload(session) {
  const distanceMeters =
    session.watcher.location && session.sharer?.location
      ? haversineDistanceMeters(session.watcher.location, session.sharer.location)
      : null;

  return {
    radiusMeters: session.radiusMeters,
    status: session.zoneStatus,
    acknowledged: session.alertAcknowledged,
    armed: session.armed,
    distanceMeters,
    watcher: {
      connected: session.watcher.connected,
      location: session.watcher.location,
    },
    sharer: session.sharer
      ? {
          connected: session.sharer.connected,
          location: session.sharer.location,
        }
      : null,
  };
}

export function registerSocketHandlers(io) {
  io.on('connection', (socket) => {
    socket.data.code = null;
    socket.data.role = null;

    // Step 2 of auth: the REST create/join call already handed out a
    // token; the socket now presents that token to bind this live
    // connection to a role in the session.
    socket.on('session:join', ({ code, token } = {}, ack) => {
      const session = getSession(String(code || '').toUpperCase());
      if (!session) return ack?.({ ok: false, error: 'SESSION_NOT_FOUND' });

      const match = findParticipantByToken(session, token);
      if (!match) return ack?.({ ok: false, error: 'INVALID_TOKEN' });

      match.participant.socketId = socket.id;
      match.participant.connected = true;
      match.participant.disconnectedAt = null;

      socket.data.code = session.code;
      socket.data.role = match.role;
      socket.join(roomName(session.code));

      touchSession(session);
      io.to(roomName(session.code)).emit('peer:status', { role: match.role, connected: true });
      io.to(roomName(session.code)).emit('state:update', buildStatePayload(session));

      ack?.({ ok: true, role: match.role, state: buildStatePayload(session) });
    });

    socket.on('location:update', ({ lat, lng, accuracy } = {}) => {
      const { code, role } = socket.data;
      if (!code || !role || typeof lat !== 'number' || typeof lng !== 'number') return;

      const session = getSession(code);
      if (!session) return;

      const participant = role === 'watcher' ? session.watcher : session.sharer;
      if (!participant) return;

      participant.location = { lat, lng, accuracy: accuracy ?? null, updatedAt: Date.now() };
      touchSession(session);

      // The server is the sole source of truth for distance and the alert
      // trigger — the client only ever displays what it's told here. That
      // way both phones always agree, and the logic can't be spoofed by
      // editing one page's JavaScript.
      const distance =
        session.watcher.location && session.sharer?.location
          ? haversineDistanceMeters(session.watcher.location, session.sharer.location)
          : null;

      // Nothing about the geofence matters until the Receiver has armed
      // monitoring — see monitoring:arm below. This is what stops an
      // instant, spurious alert from firing the moment two phones that
      // start out right next to each other (e.g. both still in the same
      // house) report their very first location.
      if (distance !== null && session.armed) {
        const isInside = distance <= session.radiusMeters;

        if (!session.baselineSet) {
          // The first measurement after arming establishes the starting
          // point silently — it's not a "transition" into the zone, it's
          // just where things already stood the moment monitoring began.
          session.zoneStatus = isInside ? 'inside' : 'safe';
          session.alertAcknowledged = true;
          session.baselineSet = true;
        } else {
          const wasInside = session.zoneStatus === 'inside';

          if (isInside && !wasInside) {
            // Edge-triggered: fires once on the moment of crossing in, not
            // on every subsequent update while still inside. The loop of
            // the alarm sound itself is a client-side concern once it
            // starts.
            session.zoneStatus = 'inside';
            session.alertAcknowledged = false;

            if (session.watcher.socketId) {
              io.to(session.watcher.socketId).emit('geofence:alert', {
                distanceMeters: distance,
                radiusMeters: session.radiusMeters,
              });
            }
            sendPush(session.watcher.pushSubscription, {
              title: 'SafeZone alert',
              body: `The Sender is within your ${Math.round(session.radiusMeters)}m zone (${Math.round(distance)}m away).`,
            });
          } else if (!isInside && wasInside) {
            // Leaving the zone re-arms the alert for next time.
            session.zoneStatus = 'safe';
            session.alertAcknowledged = true;
          }
        }
      }

      io.to(roomName(code)).emit('state:update', buildStatePayload(session));
    });

    socket.on('radius:update', ({ radiusMeters } = {}) => {
      const { code, role } = socket.data;
      if (!code || role !== 'watcher') return;

      const session = getSession(code);
      if (!session) return;

      const radius = Number(radiusMeters);
      if (!Number.isFinite(radius) || radius < MIN_RADIUS || radius > MAX_RADIUS) return;

      session.radiusMeters = radius;
      touchSession(session);
      io.to(roomName(code)).emit('state:update', buildStatePayload(session));
    });

    // The Receiver explicitly opts in to when the geofence starts
    // mattering — nothing before this point can trigger an alert.
    socket.on('monitoring:arm', () => {
      const { code, role } = socket.data;
      if (!code || role !== 'watcher') return;

      const session = getSession(code);
      if (!session) return;

      session.armed = true;

      // Establish the baseline from whatever positions are ALREADY known
      // right now — not from whatever location:update happens to arrive
      // next. That distinction matters: if we waited for the next
      // update, any real movement between pressing "Start monitoring"
      // and that next GPS ping would get silently absorbed as "the
      // baseline" instead of correctly firing an alert.
      const distance =
        session.watcher.location && session.sharer?.location
          ? haversineDistanceMeters(session.watcher.location, session.sharer.location)
          : null;

      if (distance !== null) {
        session.zoneStatus = distance <= session.radiusMeters ? 'inside' : 'safe';
        session.alertAcknowledged = true;
        session.baselineSet = true;
      } else {
        // Positions for both sides aren't known yet — fall back to
        // treating the next location:update as the baseline instead
        // (see the handler above).
        session.baselineSet = false;
      }

      touchSession(session);
      io.to(roomName(code)).emit('state:update', buildStatePayload(session));
    });

    socket.on('alarm:dismiss', () => {
      const { code, role } = socket.data;
      if (!code || role !== 'watcher') return;

      const session = getSession(code);
      if (!session) return;

      session.alertAcknowledged = true;
      io.to(roomName(code)).emit('state:update', buildStatePayload(session));
    });

    // Used by both "Stop monitoring" (watcher) and "Stop sharing" (sharer)
    // — either side can end the session at any time.
    socket.on('session:stop', () => {
      const { code, role } = socket.data;
      if (!code || !role) return;

      const session = getSession(code);
      if (!session) return;

      io.to(roomName(code)).emit('session:ended', {
        reason: role === 'watcher' ? 'WATCHER_STOPPED' : 'SHARER_STOPPED',
      });
      endSession(code);
    });

    socket.on('disconnect', () => {
      const { code, role } = socket.data;
      if (!code || !role) return;

      const session = getSession(code);
      if (!session) return;

      const participant = role === 'watcher' ? session.watcher : session.sharer;
      if (participant && participant.socketId === socket.id) {
        participant.connected = false;
        participant.disconnectedAt = Date.now();
        io.to(roomName(code)).emit('peer:status', { role, connected: false });
      }
    });
  });
}
