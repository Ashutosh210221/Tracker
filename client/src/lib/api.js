import { ensureAnonymousUser, supabase } from './supabase';

async function rpc(name, args) {
  await ensureAnonymousUser();
  const { data, error } = await supabase.rpc(name, args);
  if (error) {
    const message = error.message || 'Supabase request failed.';
    const friendly = message.includes('SESSION_FULL')
      ? 'This session already has a Sender connected.'
      : message.includes('SESSION_NOT_FOUND')
        ? 'No session found with that code.'
        : message.includes('TOO_MANY_ATTEMPTS')
          ? 'Too many attempts — please wait a few minutes and try again.'
          : message.includes('INVALID_RADIUS')
            ? 'Please choose a valid radius.'
            : message;
    throw new Error(friendly);
  }
  return data;
}

export function createSession({ radiusMeters }) {
  return rpc('safezone_create_session', { p_radius_meters: radiusMeters }).then((session) => ({
    ...session,
    token: 'receiver',
  }));
}

export function getSessionInfo(code) {
  return rpc('safezone_get_session', { p_code: code });
}

export function joinSession(code) {
  return rpc('safezone_join_session', { p_code: code }).then((session) => ({
    ...session,
    token: 'sender',
  }));
}

export function getSessionState(code) {
  return rpc('safezone_get_session_state', { p_code: code });
}

