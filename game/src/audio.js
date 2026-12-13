// Emberfall Wardens — all sound is synthesized with WebAudio: no audio files, no network.
// Short oscillator/noise voices for UI and combat, plus a slow two-chord lantern pad
// underneath. The context is created lazily on the first user gesture (browser policy).

let ctx = null;
let master = null;
let musicTimer = null;
let chordStep = 0;
export let muted = false;

export function ensureAudio() {
  if (ctx) {
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ctx = new AC();
  master = ctx.createGain();
  master.gain.value = muted ? 0 : 0.5;
  master.connect(ctx.destination);
  startPad();
  return ctx;
}

export function toggleMute() {
  muted = !muted;
  if (master) master.gain.value = muted ? 0 : 0.5;
  return muted;
}

function tone(freq, dur, type = 'sine', vol = 0.2, slideTo = null, delay = 0) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
  gain.gain.setValueAtTime(0, t0);
  gain.gain.linearRampToValueAtTime(vol, t0 + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(gain).connect(master);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

function noiseBurst(dur, vol = 0.25, filterFreq = 1200, delay = 0) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + delay;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buffer = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buffer;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = filterFreq;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(vol, t0);
  gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(filter).connect(gain).connect(master);
  src.start(t0);
}

// A quiet D-minor / Bb-major pad: two detuned triangles per chord, crossfading slowly.
const CHORDS = [
  [146.83, 220.0, 293.66, 349.23],
  [116.54, 174.61, 233.08, 293.66],
  [130.81, 196.0, 261.63, 329.63],
  [110.0, 164.81, 220.0, 261.63],
];
function startPad() {
  if (musicTimer) return;
  const playChord = () => {
    if (!ctx) return;
    const chord = CHORDS[chordStep % CHORDS.length];
    chordStep++;
    for (const freq of chord) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      osc.detune.value = (Math.random() - 0.5) * 6;
      const t0 = ctx.currentTime;
      gain.gain.setValueAtTime(0, t0);
      gain.gain.linearRampToValueAtTime(0.035, t0 + 1.6);
      gain.gain.linearRampToValueAtTime(0, t0 + 4.4);
      osc.connect(gain).connect(master);
      osc.start(t0);
      osc.stop(t0 + 4.5);
    }
    // A sparse lantern chime on top, pentatonic so it never clashes.
    if (Math.random() < 0.7) {
      const notes = [587.33, 698.46, 880.0, 1046.5];
      tone(notes[Math.floor(Math.random() * notes.length)], 1.4, 'sine', 0.045, null, 0.8 + Math.random());
    }
  };
  playChord();
  musicTimer = setInterval(playChord, 4200);
}

// Named sound effects used across main.js / ai.js resolution.
export const sfx = {
  select() { tone(660, 0.08, 'triangle', 0.12); },
  hover() { tone(880, 0.04, 'sine', 0.04); },
  move() { noiseBurst(0.18, 0.08, 500); tone(196, 0.14, 'triangle', 0.06, 147); },
  deny() { tone(160, 0.16, 'square', 0.07, 110); },
  bow() { noiseBurst(0.12, 0.16, 2600); tone(1200, 0.18, 'sawtooth', 0.05, 300); },
  sword() { noiseBurst(0.14, 0.2, 3400); tone(880, 0.12, 'sawtooth', 0.06, 220); },
  fire() { noiseBurst(0.45, 0.28, 700); tone(90, 0.4, 'sine', 0.22, 45); },
  hit() { noiseBurst(0.16, 0.3, 900); tone(140, 0.18, 'triangle', 0.2, 70); },
  crit() { tone(1320, 0.22, 'square', 0.1, 1760); noiseBurst(0.2, 0.3, 1800); },
  miss() { noiseBurst(0.2, 0.1, 2000); tone(500, 0.2, 'sine', 0.05, 900); },
  heal() { tone(523.25, 0.5, 'sine', 0.12); tone(783.99, 0.6, 'sine', 0.1, null, 0.12); },
  ward() { tone(392, 0.4, 'triangle', 0.14); tone(587.33, 0.5, 'triangle', 0.1, null, 0.1); },
  blink() { tone(300, 0.3, 'sine', 0.14, 1400); },
  death() { tone(220, 0.7, 'sawtooth', 0.1, 40); noiseBurst(0.5, 0.18, 400); },
  turn() { tone(440, 0.25, 'triangle', 0.12); tone(659.25, 0.35, 'triangle', 0.12, null, 0.14); },
  enemyTurn() { tone(174.61, 0.4, 'sawtooth', 0.08); tone(130.81, 0.5, 'sawtooth', 0.08, null, 0.16); },
  victory() { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(f, 0.7, 'triangle', 0.16, null, i * 0.16)); },
  defeat() { [392, 329.63, 261.63, 196].forEach((f, i) => tone(f, 0.8, 'triangle', 0.14, null, i * 0.22)); },
  boon() { tone(783.99, 0.5, 'sine', 0.14); tone(1174.66, 0.7, 'sine', 0.12, null, 0.14); },
};
