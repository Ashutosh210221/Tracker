import { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import Buddy from '../components/Buddy.jsx';
import { getSessionInfo, joinSession } from '../lib/api';
import { unlockAudio } from '../utils/alarm';

export default function JoinSession() {
  const navigate = useNavigate();
  const { code: codeFromUrl } = useParams();
  const [code, setCode] = useState(codeFromUrl ? codeFromUrl.toUpperCase() : '');
  const [status, setStatus] = useState('idle');
  const [error, setError] = useState(null);

  async function handleSubmit(e) {
    e.preventDefault();
    setError(null);

    const trimmedCode = code.trim().toUpperCase();
    if (!trimmedCode) return setError('Enter the session code you were given.');

    unlockAudio();

    try {
      setStatus('checking');
      const info = await getSessionInfo(trimmedCode);
      if (info.hasSharer) {
        setError('This session already has a Sender connected.');
        setStatus('error');
        return;
      }

      if (!('geolocation' in navigator)) {
        setError('This browser does not support location access, so it cannot share your location.');
        setStatus('error');
        return;
      }

      setStatus('locating');
      navigator.geolocation.getCurrentPosition(
        async () => {
          try {
            setStatus('joining');
            const joined = await joinSession(trimmedCode);
            sessionStorage.setItem(`safezone:${trimmedCode}:token`, joined.token);
            sessionStorage.setItem(`safezone:${trimmedCode}:role`, 'sharer');
            navigate(`/session/${trimmedCode}`);
          } catch (err) {
            setError(err.message || 'Could not join that session.');
            setStatus('error');
          }
        },
        () => {
          setError('Location permission is required to share your location. Allow it and try again.');
          setStatus('error');
        },
        { enableHighAccuracy: true, timeout: 20000 }
      );
    } catch (err) {
      setError(err.message || 'Something went wrong. Please try again.');
      setStatus('error');
    }
  }

  const busy = ['checking', 'locating', 'joining'].includes(status);

  return (
    <div className="min-h-screen flex items-center justify-center px-6 py-12">
      <form onSubmit={handleSubmit} className="toon-card w-full max-w-md p-6 sm:p-8 space-y-6">
        <div className="flex items-center gap-3">
          <Buddy size={56} />
          <div>
            <h1 className="font-display text-2xl font-bold text-paper mb-0.5">Set up as Sender</h1>
            <p className="text-dim text-sm leading-relaxed font-semibold">
              Your spot stays visible on your own screen, and you can stop any time.
            </p>
          </div>
        </div>

        <div>
          <label htmlFor="join-code" className="block font-display font-bold text-paper mb-2">
            🔑 Session code
          </label>
          <input
            id="join-code"
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase())}
            placeholder="e.g. AB12CD"
            maxLength={6}
            className="toon-card w-full px-3.5 py-3 tracking-[0.3em] text-center font-mono text-lg font-bold text-paper placeholder:tracking-normal placeholder:font-sans placeholder:font-semibold placeholder:text-dim shadow-none"
          />
        </div>

        {error && <p className="text-sm text-klaxon font-semibold leading-relaxed">{error}</p>}

        <button
          type="submit"
          disabled={busy}
          className="toon-btn w-full bg-bubblegum text-paper font-display font-bold text-lg py-3.5"
        >
          {status === 'checking' && 'Checking code…'}
          {status === 'locating' && 'Getting your location…'}
          {status === 'joining' && 'Joining…'}
          {(status === 'idle' || status === 'error') && '📍 Allow location & start sharing'}
        </button>
      </form>
    </div>
  );
}
