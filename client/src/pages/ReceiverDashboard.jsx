import { useCallback, useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import MapView from '../components/MapView.jsx';
import RadiusSelector from '../components/RadiusSelector.jsx';
import AlertOverlay from '../components/AlertOverlay.jsx';
import Buddy from '../components/Buddy.jsx';
import { useGeolocation } from '../hooks/useGeolocation';
import { getSocket, joinSocketSession } from '../lib/socket';
import { playAlarm, stopAlarm, unlockAudio } from '../utils/alarm';

const MOVE_THRESHOLD_METERS = 15;
const MIN_UPDATE_INTERVAL_MS = 4000;

// A cheap flat-earth approximation used only to decide whether a new GPS
// fix moved far enough to be worth sending. The server always recomputes
// the real, authoritative distance with the full Haversine formula.
function roughlyMoved(a, b) {
  const dLat = (b.lat - a.lat) * 111320;
  const dLng = (b.lng - a.lng) * 111320 * Math.cos((a.lat * Math.PI) / 180);
  return Math.sqrt(dLat * dLat + dLng * dLng) >= MOVE_THRESHOLD_METERS;
}

export default function ReceiverDashboard({ code, token }) {
  const navigate = useNavigate();
  const [connectionState, setConnectionState] = useState('connecting'); // connecting | connected | reconnecting | error
  const [connectError, setConnectError] = useState(null);
  const [state, setState] = useState(null);
  const [alert, setAlert] = useState(null);
  const [notifPermission, setNotifPermission] = useState(
    typeof Notification !== 'undefined' ? Notification.permission : 'unsupported'
  );

  const { position, error: geoError } = useGeolocation(true);
  const lastSentRef = useRef({ pos: null, at: 0 });

  useEffect(() => {
    let cancelled = false;
    const socket = getSocket();

    joinSocketSession(code, token)
      .then((ack) => {
        if (cancelled) return;
        setConnectionState('connected');
        setState(ack.state);
      })
      .catch((err) => {
        if (!cancelled) {
          setConnectionState('error');
          setConnectError(err.message);
        }
      });

    const onState = (payload) => setState(payload);

    const onGeofenceAlert = (payload) => {
      setAlert(payload);
      playAlarm();
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        navigator.serviceWorker?.getRegistration().then((reg) => {
          reg?.showNotification('SafeZone alert', {
            body: `The Sender is within ${Math.round(payload.radiusMeters)}m (${Math.round(payload.distanceMeters)}m away).`,
            vibrate: [400, 150, 400],
            tag: 'safezone-alert',
            requireInteraction: true,
          });
        });
      }
    };

    const onSessionEnded = () => {
      stopAlarm();
      navigate('/', { replace: true });
    };

    const onDisconnect = () => setConnectionState('reconnecting');

    const onReconnect = () => {
      setConnectionState('connecting');
      joinSocketSession(code, token).then((ack) => {
        setConnectionState('connected');
        setState(ack.state);
      });
    };

    socket.on('state:update', onState);
    socket.on('geofence:alert', onGeofenceAlert);
    socket.on('session:ended', onSessionEnded);
    socket.on('disconnect', onDisconnect);
    socket.io.on('reconnect', onReconnect);

    return () => {
      cancelled = true;
      socket.off('state:update', onState);
      socket.off('geofence:alert', onGeofenceAlert);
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

  const [isTestAlert, setIsTestAlert] = useState(false);

  const handleDismiss = useCallback(() => {
    stopAlarm();
    setAlert(null);
    if (!isTestAlert) getSocket().emit('alarm:dismiss');
    setIsTestAlert(false);
  }, [isTestAlert]);

  const handleTestAlarm = useCallback(() => {
    unlockAudio();
    playAlarm();
    setIsTestAlert(true);
    setAlert({ distanceMeters: null });
  }, []);

  async function handleEnableNotifications() {
    unlockAudio();
    if (typeof Notification === 'undefined') return;
    setNotifPermission(await Notification.requestPermission());
  }

  const handleRadiusChange = useCallback((radiusMeters) => {
    getSocket().emit('radius:update', { radiusMeters });
  }, []);

  const handleArm = useCallback(() => {
    unlockAudio(); // this click is as good a moment as any to re-confirm audio is unlocked
    getSocket().emit('monitoring:arm');
  }, []);

  const handleStop = useCallback(() => {
    stopAlarm();
    getSocket().emit('session:stop');
    sessionStorage.removeItem(`safezone:${code}:token`);
    sessionStorage.removeItem(`safezone:${code}:role`);
    navigate('/', { replace: true });
  }, [code, navigate]);

  const watcherPos = state?.watcher?.location || null;
  const sharerPos = state?.sharer?.location || null;
  const radiusMeters = state?.radiusMeters ?? 1000;
  const isInside = state?.status === 'inside';
  const hasSharer = Boolean(state?.sharer);
  const isArmed = Boolean(state?.armed);

  return (
    <div className="min-h-screen flex flex-col px-4 sm:px-6 py-4 max-w-2xl mx-auto w-full">
      <header className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-2">
          <Buddy size={36} animated={false} />
          <span className="font-display font-extrabold text-paper tracking-tight text-lg">SafeZone</span>
        </div>
        <ConnectionBadge state={connectionState} />
      </header>

      {alert && <AlertOverlay distanceMeters={alert.distanceMeters} isTest={isTestAlert} onDismiss={handleDismiss} />}

      {connectError && (
        <p className="mb-4 text-sm text-klaxon font-bold">Couldn't connect: {connectError}</p>
      )}
      {geoError && <p className="mb-4 text-sm text-caution font-bold">{geoError.message}</p>}
      {!hasSharer && (
        <p className="mb-4 text-sm text-dim font-semibold">
          Share code <span className="font-mono font-bold text-paper tracking-widest">{code}</span>{' '}
          with the Sender to start.
        </p>
      )}

      <div className="flex-1 min-h-[280px] mb-5 relative">
        <MapView
          watcherPos={watcherPos}
          sharerPos={sharerPos}
          radiusMeters={radiusMeters}
          alertActive={isInside}
          watcherLabel="Receiver"
          sharerLabel="Sender"
        />
      </div>

      <div className="toon-card p-5 space-y-5">
        {!isArmed && (
          <div className="space-y-2">
            <button
              type="button"
              onClick={handleArm}
              disabled={!hasSharer}
              className="toon-btn w-full bg-trace text-paper font-display font-bold text-lg py-3.5"
            >
              ▶️ Start monitoring
            </button>
            {!hasSharer && (
              <p className="text-xs text-dim font-semibold text-center">
                Waiting for the Sender to connect first.
              </p>
            )}
            {hasSharer && (
              <p className="text-xs text-dim font-semibold text-center">
                Wherever things stand the moment you press this becomes the baseline — nothing
                alerts until the Sender moves into range *after* that.
              </p>
            )}
          </div>
        )}

        <div className="flex items-end justify-between">
          <div>
            <p className="font-mono text-4xl font-extrabold text-paper leading-none">
              {formatDistance(state?.distanceMeters)}
            </p>
            <p
              className={`text-sm mt-1.5 font-bold ${
                !isArmed ? 'text-dim' : isInside ? 'text-klaxon' : 'text-trace'
              }`}
            >
              {!isArmed ? 'not monitoring yet' : isInside ? '🚨 inside the zone' : '✅ safe distance'}
            </p>
          </div>
        </div>

        <div>
          <span className="block font-display font-bold text-paper mb-2">📏 Alert radius</span>
          <RadiusSelector value={radiusMeters} onChange={handleRadiusChange} />
        </div>

        <button
          type="button"
          onClick={handleTestAlarm}
          className="toon-pill w-full bg-white text-paper font-display font-bold text-sm py-2.5"
        >
          🔊 Test alarm
        </button>

        {notifPermission !== 'granted' && notifPermission !== 'unsupported' && (
          <button
            type="button"
            onClick={handleEnableNotifications}
            className="text-sm text-trace font-bold hover:underline"
          >
            🔔 Enable browser notifications
          </button>
        )}

        <button
          type="button"
          onClick={handleStop}
          className="text-sm text-dim font-bold hover:text-klaxon transition-colors"
        >
          End session
        </button>
      </div>
    </div>
  );
}

function ConnectionBadge({ state }) {
  const map = {
    connecting: { text: 'Connecting…', color: 'text-caution' },
    connected: { text: 'Live', color: 'text-trace' },
    reconnecting: { text: 'Reconnecting…', color: 'text-caution' },
    error: { text: 'Connection error', color: 'text-klaxon' },
  };
  const { text, color } = map[state] || map.connecting;
  return (
    <span className={`toon-pill inline-flex items-center gap-1.5 bg-white px-3 py-1.5 text-xs font-display font-bold ${color}`}>
      <span className="w-1.5 h-1.5 rounded-full bg-current" />
      {text}
    </span>
  );
}

function formatDistance(meters) {
  if (meters == null) return '—';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(2)} km`;
}
