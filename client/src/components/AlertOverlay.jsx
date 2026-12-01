import Buddy from './Buddy.jsx';

// Despite the filename (kept to avoid touching other files' imports), this
// is deliberately NOT a full-screen takeover. It renders inline, in normal
// document flow, above the map — so the Receiver can see the alert AND
// keep watching the live map at the same time, which is the whole point
// of an alert like this. The loud siren + vibration (see utils/alarm.js)
// carry the "you cannot miss this" job; this banner just needs to be
// clearly visible, not blocking.
export default function AlertOverlay({ distanceMeters, isTest = false, onDismiss }) {
  return (
    <div
      role="alert"
      className="toon-card banner-flash-bg mb-4 px-4 py-3 flex items-center justify-between gap-3 border-panel-line"
    >
      <div className="flex items-center gap-3 min-w-0">
        <div className="shrink-0">
          <Buddy size={44} mood="alert" />
        </div>
        <div className="min-w-0">
          <p className="font-display font-extrabold text-paper leading-tight truncate">
            {isTest ? 'Testing, testing! 🎤' : "Someone's nearby!"}
          </p>
          <p className="text-paper/80 text-sm font-mono font-bold">
            {isTest ? 'this is what an alert looks like' : formatDistance(distanceMeters)}
          </p>
        </div>
      </div>

      <button
        type="button"
        onClick={onDismiss}
        className="toon-btn shrink-0 bg-white text-paper font-display font-bold text-sm px-4 py-2"
      >
        Got it!
      </button>
    </div>
  );
}

function formatDistance(meters) {
  if (meters == null) return '—';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(2)} km`;
}
