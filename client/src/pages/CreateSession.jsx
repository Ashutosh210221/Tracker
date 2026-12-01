import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import RadiusSelector from '../components/RadiusSelector.jsx';
import Buddy from '../components/Buddy.jsx';
import { createSession } from '../lib/api';
import { unlockAudio } from '../utils/alarm';

export default function CreateSession() {
  const navigate = useNavigate();
  const [radius, setRadius] = useState(1000);
  const [status, setStatus] = useState('idle'); // idle | locating | creating | error
  const [error, setError] = useState(null);

  function handleSubmit(e) {
    e.preventDefault();
    setError(null);

    unlockAudio(); // must run inside this click handler to satisfy autoplay rules

    if (!('geolocation' in navigator)) {
      setError('This browser does not support location access, so SafeZone cannot work here.');
      setStatus('error');
      return;
    }

    setStatus('locating');
    navigator.geolocation.getCurrentPosition(
      async () => {
        try {
          setStatus('creating');
          const session = await createSession({ radiusMeters: radius });
          sessionStorage.setItem(`safezone:${session.code}:token`, session.token);
          sessionStorage.setItem(`safezone:${session.code}:role`, 'watcher');
          navigate(`/session/${session.code}`);
        } catch (err) {
          setError(err.message || 'Could not create the session. Please try again.');
          setStatus('error');
        }
      },
      (geoErr) => {
        setError(
          geoErr.code === geoErr.PERMISSION_DENIED
            ? 'Location permission was denied. SafeZone needs your location to measure distance — allow it and try again.'
            : 'Could not get your location. Check that location services are turned on and try again.'
        );
        setStatus('error');
      },
      { enableHighAccuracy: true, timeout: 20000 }
    );
  }

  const busy = status === 'locating' || status === 'creating';

  return (
    <div className="min-h-screen flex items-center justify-center px-6 py-12">
      <form onSubmit={handleSubmit} className="toon-card w-full max-w-md p-6 sm:p-8 space-y-6">
        <div className="flex items-center gap-3">
          <Buddy size={56} />
          <div>
            <h1 className="font-display text-2xl font-bold text-paper mb-0.5">Set up as Receiver</h1>
            <p className="text-dim text-sm leading-relaxed font-semibold">
              You'll get a code to send to the Sender.
            </p>
          </div>
        </div>

        <div>
          <span className="block font-display font-bold text-paper mb-2">📏 Alert radius</span>
          <RadiusSelector value={radius} onChange={setRadius} disabled={busy} />
        </div>

        {error && <p className="text-sm text-klaxon font-semibold leading-relaxed">{error}</p>}

        <button
          type="submit"
          disabled={busy}
          className="toon-btn w-full bg-trace text-paper font-display font-bold text-lg py-3.5"
        >
          {status === 'locating' && 'Getting your location…'}
          {status === 'creating' && 'Creating session…'}
          {(status === 'idle' || status === 'error') && '🚀 Allow location & create session'}
        </button>

        <p className="text-xs text-dim text-center leading-relaxed font-semibold">
          Your browser will ask for location permission — that's what lets SafeZone measure
          distance.
        </p>
      </form>
    </div>
  );
}
