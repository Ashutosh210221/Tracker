// The app's mascot — a friendly little lookout with antenna "ears" who
// bounces happily while scanning and wiggles/worries when something's
// nearby. This carries most of the "fun" personality of the redesign, so
// everything else can stay simple and just be colorful and chunky around
// it.
export default function Buddy({ size = 64, mood = 'happy', animated = true }) {
  const isAlert = mood === 'alert';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      className={animated ? (isAlert ? 'buddy-wiggle' : 'buddy-bounce') : ''}
      role="img"
      aria-label={isAlert ? 'Buddy looking worried' : 'Buddy happily on watch'}
    >
      {/* antennae */}
      <line x1="34" y1="24" x2="34" y2="10" stroke="#2B2250" strokeWidth="4" strokeLinecap="round" />
      <line x1="66" y1="24" x2="66" y2="10" stroke="#2B2250" strokeWidth="4" strokeLinecap="round" />
      <circle cx="34" cy="8" r="6" fill={isAlert ? '#FF5A5F' : '#E65A9B'} stroke="#2B2250" strokeWidth="3" />
      <circle cx="66" cy="8" r="6" fill={isAlert ? '#FF5A5F' : '#E65A9B'} stroke="#2B2250" strokeWidth="3" />

      {/* body */}
      <circle cx="50" cy="56" r="34" fill={isAlert ? '#FFC93C' : '#FF7AB8'} stroke="#2B2250" strokeWidth="4" />

      {/* cheeks */}
      {!isAlert && (
        <>
          <ellipse cx="28" cy="62" rx="5" ry="3.5" fill="#ffffff" opacity="0.55" />
          <ellipse cx="72" cy="62" rx="5" ry="3.5" fill="#ffffff" opacity="0.55" />
        </>
      )}

      {/* eyes */}
      {isAlert ? (
        <>
          <circle cx="37" cy="52" r="9" fill="#ffffff" stroke="#2B2250" strokeWidth="3" />
          <circle cx="63" cy="52" r="9" fill="#ffffff" stroke="#2B2250" strokeWidth="3" />
          <circle cx="38" cy="53" r="4.5" fill="#2B2250" />
          <circle cx="64" cy="53" r="4.5" fill="#2B2250" />
        </>
      ) : (
        <>
          <circle cx="37" cy="52" r="8" fill="#ffffff" stroke="#2B2250" strokeWidth="3" />
          <circle cx="63" cy="52" r="8" fill="#ffffff" stroke="#2B2250" strokeWidth="3" />
          <circle cx="39" cy="50" r="4" fill="#2B2250" />
          <circle cx="65" cy="50" r="4" fill="#2B2250" />
        </>
      )}

      {/* mouth */}
      {isAlert ? (
        <ellipse cx="50" cy="70" rx="6" ry="8" fill="#2B2250" />
      ) : (
        <path d="M38 66 Q50 78 62 66" stroke="#2B2250" strokeWidth="4" fill="none" strokeLinecap="round" />
      )}
    </svg>
  );
}
