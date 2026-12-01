import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Buddy from '../components/Buddy.jsx';
import { useGeolocation } from '../hooks/useGeolocation';
import { getSocket, joinSocketSession } from '../lib/socket';

const MOVE_THRESHOLD_METERS = 15;
const MIN_UPDATE_INTERVAL_MS = 4000;

function roughlyMoved(a, b) {
  const dLat = (b.lat - a.lat) * 111320;
  const dLng = (b.lng - a.lng) * 111320 * Math.cos((a.lat * Math.PI) / 180);
  return Math.sqrt(dLat * dLat + dLng * dLng) >= MOVE_THRESHOLD_METERS;
}

// The Sender's whole view, deliberately: this page never shows a map,
// distance, zone status, or any alert of any kind. It has nothing to show
// them because the server never sends this connection anything about the
// geofence in the first place — geofence:alert and push notifications are
// only ever addressed to the Receiver's socket (see socketHandlers.js).
// This screen only tracks its own connection lifecycle; it doesn't need
// state:update at all, since it has nothing to do with that data.
export default function SenderView({ code, token }) {
  const navigate = useNavigate();
  const [connectionState, setConnectionState] = useState('connecting');
  const { position, error: geoError } = useGeolocation(true);
  const lastSentRef = useRef({ pos: null, at: 0 });

  useEffect(() => {
    let cancelled = false;
    const socket = getSocket();

    joinSocketSession(code, token)
      .then(() => {
        if (!cancelled) setConnectionState('connected');
      })
      .catch(() => {
        if (!cancelled) setConnectionState('error');
      });

    const onSessionEnded = () => navigate('/', { replace: true });
    const onDisconnect = () => setConnectionState('reconnecting');
    const onReconnect = () => {
      joinSocketSession(code, token).then(() => setConnectionState('connected'));
    };

    socket.on('session:ended', onSessionEnded);
    socket.on('disconnect', onDisconnect);
    socket.io.on('reconnect', onReconnect);

    return () => {
      cancelled = true;
      socket.off('session:ended', onSessionEnded);
      socket.off('disconnect', onDisconnect);
      socket.io.off('reconnect', onReconnect);
    };
  }, [code, token, navigate]);

  useEffect(() => {
    if (!position || connectionState !== 'connected') return;
    const { pos: lastPos, at: lastAt } = lastSentRef.current;
    const now = Date.now();

    if (!lastPos || roughlyMoved(lastPos, position) || now - lastAt >= MIN_UPDATE_INTERVAL_MS) {
      getSocket().emit('location:update', {
        lat: position.lat,
        lng: position.lng,
        accuracy: position.accuracy,
      });
      lastSentRef.current = { pos: position, at: now };
    }
  }, [position, connectionState]);

  const handleStop = useCallback(() => {
    getSocket().emit('session:stop');
    sessionStorage.removeItem(`safezone:${code}:token`);
    sessionStorage.removeItem(`safezone:${code}:role`);
    navigate('/', { replace: true });
  }, [code, navigate]);

  return (
    <div className="min-h-screen flex flex-col items-center justify-center px-6 py-12 text-center max-w-sm mx-auto w-full">
      <div className="toon-card w-full p-6">
        <div className="mb-4 flex justify-center">
          <Buddy size={72} />
        </div>
        <p className="text-sm text-dim font-bold mb-1">📍 Location sharing active</p>
        <h1 className="font-display text-xl font-extrabold text-paper mb-6">Shared with the Receiver</h1>

        <div className="flex items-center justify-center gap-2 text-sm mb-6">
          <span
            className={`w-2 h-2 rounded-full ${
              connectionState === 'connected' ? 'bg-trace' : 'bg-caution'
            }`}
          />
          <span className="text-dim font-semibold">
            {connectionState === 'connected' && 'Live — updating in real time'}
            {connectionState === 'connecting' && 'Connecting…'}
            {connectionState === 'reconnecting' && 'Reconnecting…'}
            {connectionState === 'error' && 'Connection error'}
          </span>
        </div>

        {geoError && <p className="mb-6 text-sm text-caution font-bold">{geoError.message}</p>}

        <button
          type="button"
          onClick={handleStop}
          className="toon-btn w-full bg-white text-paper font-display font-bold py-3.5 hover:text-klaxon transition-colors"
        >
          Stop sharing
        </button>
      </div>
    </div>
  );
}
