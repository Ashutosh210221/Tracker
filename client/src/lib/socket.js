import { supabase, ensureAnonymousUser } from './supabase';
import { getSessionState } from './api';
import { haversineDistanceMeters } from './geo';

// Supabase Realtime replaces the Socket.IO server. Only the Sender's live
// position is broadcast; the Receiver combines it with their local GPS fix.
// Coordinates and derived distance never enter Postgres.
const handlers = new Map();
const ioHandlers = new Map();
let channel = null;
let current = null;
let state = null;
let remoteLocation = null;
let localLocation = null;
let previousInside = null;

function fire(event, payload) {
  for (const callback of handlers.get(event) || []) callback(payload);
}

function fireIo(event, payload) {
  for (const callback of ioHandlers.get(event) || []) callback(payload);
}

function distance() {
  if (current?.role !== 'watcher' || !localLocation || !remoteLocation) return null;
  return haversineDistanceMeters(localLocation, remoteLocation);
}

function publishReceiverState() {
  if (current?.role !== 'watcher' || !state) return;
  const distanceMeters = distance();
  if (state.armed && distanceMeters != null) {
    const inside = distanceMeters <= state.radiusMeters;
    if (previousInside === null) {
      state.status = inside ? 'inside' : 'safe';
      state.acknowledged = true;
      previousInside = inside;
    } else if (inside && !previousInside) {
      state.status = 'inside';
      state.acknowledged = false;
      fire('geofence:alert', { distanceMeters, radiusMeters: state.radiusMeters });
      previousInside = true;
    } else if (!inside && previousInside) {
      state.status = 'safe';
      state.acknowledged = true;
      previousInside = false;
    }
  }
  state.distanceMeters = distanceMeters;
  state.watcher = { connected: true, location: localLocation };
  state.sharer = state.hasSharer
    ? { connected: state.sharerConnected ?? false, location: remoteLocation }
    : null;
  fire('state:update', { ...state });
}

function emitBroadcast(event, payload) {
  if (!channel) return Promise.resolve('CLOSED');
  return channel.send({ type: 'broadcast', event, payload });
}

async function callRpc(name, args) {
  const { data, error } = await supabase.rpc(name, args);
  if (error) throw error;
  return data;
}

const socket = {
  connected: false,
  io: {
    on(event, callback) {
      const list = ioHandlers.get(event) || [];
      list.push(callback);
      ioHandlers.set(event, list);
    },
    off(event, callback) {
      ioHandlers.set(event, (ioHandlers.get(event) || []).filter((fn) => fn !== callback));
    },
  },
  on(event, callback) {
    const list = handlers.get(event) || [];
    list.push(callback);
    handlers.set(event, list);
  },
  off(event, callback) {
    handlers.set(event, (handlers.get(event) || []).filter((fn) => fn !== callback));
  },
  emit(event, payload = {}) {
    if (!current) return;
    if (event === 'location:update') {
      if (current.role === 'sharer') emitBroadcast('location', payload);
      else {
        localLocation = payload;
        publishReceiverState();
      }
    } else if (event === 'radius:update' && current.role === 'watcher') {
      callRpc('safezone_set_radius', { p_code: current.code, p_radius_meters: payload.radiusMeters })
        .then((result) => {
          state.radiusMeters = result.radiusMeters;
          previousInside = null;
          publishReceiverState();
          emitBroadcast('settings', { radiusMeters: result.radiusMeters, armed: state.armed });
        }).catch((error) => console.error('Could not update alert radius:', error));
    } else if (event === 'monitoring:arm' && current.role === 'watcher') {
      callRpc('safezone_arm_session', { p_code: current.code }).then(() => {
        state.armed = true;
        previousInside = distance() == null ? null : distance() <= state.radiusMeters;
        state.status = previousInside ? 'inside' : 'safe';
        state.acknowledged = true;
        publishReceiverState();
        emitBroadcast('settings', { radiusMeters: state.radiusMeters, armed: true });
      }).catch((error) => console.error('Could not start monitoring:', error));
    } else if (event === 'alarm:dismiss' && current.role === 'watcher') {
      callRpc('safezone_dismiss_alarm', { p_code: current.code }).catch((error) => console.error(error));
      if (state) state.acknowledged = true;
      emitBroadcast('dismissed', {});
    } else if (event === 'session:stop') {
      emitBroadcast('ended', {}).catch(() => 'error').finally(() => {
        callRpc('safezone_end_session', { p_code: current.code }).catch((error) => console.error(error));
        fire('session:ended', { reason: 'SESSION_STOPPED' });
      });
    }
  },
};

export function getSocket() {
  return socket;
}

export async function joinSocketSession(code) {
  await ensureAnonymousUser();
  if (channel) await supabase.removeChannel(channel);

  const info = await getSessionState(code);
  current = { code, role: info.role, sessionId: info.sessionId };
  remoteLocation = null;
  localLocation = null;
  previousInside = null;
  state = {
    radiusMeters: info.radiusMeters,
    status: 'safe',
    acknowledged: true,
    armed: info.armed,
    distanceMeters: null,
    hasSharer: info.hasSharer,
    sharerConnected: false,
  };

  channel = supabase.channel(`safezone:${info.sessionId}`, {
    config: { private: true, presence: { key: info.role } },
  });
  channel.on('broadcast', { event: 'location' }, ({ payload }) => {
    if (current.role !== 'watcher') return;
    remoteLocation = payload;
    state.hasSharer = true;
    state.sharerConnected = true;
    publishReceiverState();
  });
  channel.on('broadcast', { event: 'settings' }, ({ payload }) => {
    if (current.role !== 'watcher') return;
    state.radiusMeters = payload.radiusMeters;
    state.armed = payload.armed;
    previousInside = null;
    publishReceiverState();
  });
  channel.on('broadcast', { event: 'dismissed' }, () => {
    if (state) state.acknowledged = true;
    if (current.role === 'watcher') publishReceiverState();
  });
  channel.on('broadcast', { event: 'ended' }, () => fire('session:ended', { reason: 'SESSION_STOPPED' }));
  channel.on('presence', { event: 'sync' }, () => {
    const presence = channel.presenceState();
    state.sharerConnected = Boolean(presence.sharer?.length);
    state.hasSharer = state.hasSharer || state.sharerConnected;
    if (current.role === 'watcher') publishReceiverState();
    fire('peer:status', { role: 'sharer', connected: state.sharerConnected });
  });

  let hasSubscribed = false;
  let wasDisconnected = false;
  await new Promise((resolve, reject) => {
    channel.subscribe(async (status) => {
      if (status === 'SUBSCRIBED') {
        socket.connected = true;
        await channel.track({ role: info.role, onlineAt: new Date().toISOString() });
        if (hasSubscribed && wasDisconnected) fireIo('reconnect');
        hasSubscribed = true;
        wasDisconnected = false;
        resolve();
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        socket.connected = false;
        wasDisconnected = hasSubscribed;
        reject(new Error(`Realtime connection failed (${status}). Check Supabase Realtime and channel policies.`));
      } else if (status === 'CLOSED') {
        socket.connected = false;
        wasDisconnected = hasSubscribed;
        fire('disconnect');
      }
    });
  });

  const initialState = {
    ...state,
    watcher: { connected: true, location: localLocation },
    sharer: state.hasSharer ? { connected: state.sharerConnected, location: null } : null,
  };
  if (info.role === 'watcher') publishReceiverState();
  return { ok: true, role: info.role, state: initialState };
}
