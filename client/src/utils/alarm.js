// A two-tone siren built entirely from the Web Audio API — no audio file
// to bundle, host, or have blocked by a slow connection.
//
// A note on "full volume even on silent mode": that's only partly
// possible from a website, and it's worth being honest about the split.
// On iPhone, the hardware mute switch silences all non-critical-alert
// audio system-wide — every website, no exceptions — and the "critical
// alert" bypass Apple offers is a special entitlement granted to a
// handful of native safety apps, never to web pages. On Android, sound
// played through the Web Audio API generally goes out on the media
// volume stream, which most silent/DND profiles don't touch (only the
// ringer/notification streams) — so it often *does* still play in
// "silent" mode there, but it's not a guaranteed override, and it's
// silenced too if the phone's media volume itself is turned down. What
// this file actually does is squeeze out the most volume + attention
// Web Audio can honestly deliver: peak gain right up near the clipping
// point, run through a compressor so it stays loud without turning into
// harsh distortion, plus vibration as a second, independent channel that
// silent mode never touches on either platform.

let audioContext = null;
let masterGainNode = null;
let isPlaying = false;
let beepIntervalId = null;
let vibrateIntervalId = null;

function getContext() {
  if (!audioContext) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    audioContext = new AudioContextClass();

    // A compressor + a near-maximum master gain gets meaningfully louder
    // perceived output than just cranking each tone's own gain, without
    // the harsh clipping/crackle that comes from simply setting gain to
    // 1.0 on multiple overlapping oscillators.
    const compressor = audioContext.createDynamicsCompressor();
    compressor.threshold.value = -12;
    compressor.knee.value = 6;
    compressor.ratio.value = 12;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.15;

    masterGainNode = audioContext.createGain();
    masterGainNode.gain.value = 1.0;

    compressor.connect(masterGainNode).connect(audioContext.destination);
    audioContext._safezoneCompressor = compressor; // tones connect into this
  }
  return audioContext;
}

/**
 * Browsers block audio from starting on its own — it has to begin inside a
 * real user gesture (a tap/click handler). Call this from that handler to
 * "warm up" the audio context; playAlarm() can then reuse it later, even
 * from a socket event that arrives outside of any click.
 */
export function unlockAudio() {
  const ctx = getContext();
  if (ctx.state === 'suspended') ctx.resume();

  const buffer = ctx.createBuffer(1, 1, 22050);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  src.connect(ctx.destination);
  src.start(0);
}

function playSirenBeep(ctx) {
  const now = ctx.currentTime;
  const target = ctx._safezoneCompressor;

  [880, 587].forEach((frequency, i) => {
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = 'square';
    oscillator.frequency.value = frequency;

    const start = now + i * 0.32;
    gain.gain.setValueAtTime(0.0001, start);
    // Peak gain pushed close to 1.0 (was 0.6) — the compressor above
    // absorbs the extra headroom instead of letting it clip harshly.
    gain.gain.exponentialRampToValueAtTime(0.95, start + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.3);

    oscillator.connect(gain).connect(target);
    oscillator.start(start);
    oscillator.stop(start + 0.31);
  });
}

export function playAlarm() {
  if (isPlaying) return;
  isPlaying = true;

  const ctx = getContext();
  if (ctx.state === 'suspended') ctx.resume();

  playSirenBeep(ctx);
  beepIntervalId = setInterval(() => playSirenBeep(ctx), 650);

  // Vibration is the one channel silent/DND modes never touch on either
  // platform, so it's not just a nice-to-have here — it's the most
  // reliable part of this whole alarm.
  if (navigator.vibrate) {
    const pattern = [400, 150, 400, 150, 400];
    navigator.vibrate(pattern);
    const cycleMs = pattern.reduce((a, b) => a + b, 0) + 300;
    vibrateIntervalId = setInterval(() => navigator.vibrate(pattern), cycleMs);
  }
}

export function stopAlarm() {
  isPlaying = false;
  if (beepIntervalId) clearInterval(beepIntervalId);
  if (vibrateIntervalId) clearInterval(vibrateIntervalId);
  beepIntervalId = null;
  vibrateIntervalId = null;
  if (navigator.vibrate) navigator.vibrate(0);
}
