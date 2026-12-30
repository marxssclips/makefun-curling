// Procedural WebAudio synthesizer for Granite & Gold: Curling Club.
// Zero external audio files — every sound is crafted from oscillators and filtered noise.

export function createAudio() {
  let ctx = null;
  let master = null;
  let noiseBuf = null;
  let rumbleGain = null;
  let rumbleFilter = null;
  let sweepGain = null;
  let sweepFilter = null;
  let muted = false;
  let unlocked = false;

  function ensureContext() {
    if (unlocked) return true;
    const AudioCtx = typeof window !== 'undefined' ? (window.AudioContext || window.webkitAudioContext) : null;
    if (!AudioCtx) return false;
    try {
      ctx = new AudioCtx();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.72;
      master.connect(ctx.destination);

      // 2 seconds of reusable white/pink-ish noise buffer
      const length = ctx.sampleRate * 2;
      noiseBuf = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      let b0 = 0;
      let b1 = 0;
      let b2 = 0;
      for (let i = 0; i < length; i += 1) {
        const white = Math.random() * 2 - 1;
        b0 = 0.997 * b0 + white * 0.029;
        b1 = 0.985 * b1 + white * 0.032;
        b2 = 0.950 * b2 + white * 0.048;
        data[i] = (b0 + b1 + b2 + white * 0.28) * 1.1;
      }

      // Continuous low stone rumble loop
      const rumbleSrc = ctx.createBufferSource();
      rumbleSrc.buffer = noiseBuf;
      rumbleSrc.loop = true;
      rumbleFilter = ctx.createBiquadFilter();
      rumbleFilter.type = 'bandpass';
      rumbleFilter.frequency.value = 115;
      rumbleFilter.Q.value = 1.6;
      rumbleGain = ctx.createGain();
      rumbleGain.gain.value = 0;
      rumbleSrc.connect(rumbleFilter);
      rumbleFilter.connect(rumbleGain);
      rumbleGain.connect(master);
      rumbleSrc.start();

      // Continuous broom sweep swish loop
      const sweepSrc = ctx.createBufferSource();
      sweepSrc.buffer = noiseBuf;
      sweepSrc.loop = true;
      sweepFilter = ctx.createBiquadFilter();
      sweepFilter.type = 'bandpass';
      sweepFilter.frequency.value = 1950;
      sweepFilter.Q.value = 1.1;
      sweepGain = ctx.createGain();
      sweepGain.gain.value = 0;
      sweepSrc.connect(sweepFilter);
      sweepFilter.connect(sweepGain);
      sweepGain.connect(master);
      sweepSrc.start();

      unlocked = true;
      return true;
    } catch {
      return false;
    }
  }

  function unlock() {
    if (!ensureContext()) return;
    if (ctx && ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
  }

  function setMuted(next) {
    muted = !!next;
    if (master && ctx) {
      master.gain.setTargetAtTime(muted ? 0 : 0.72, ctx.currentTime, 0.03);
    }
  }

  function toggleMute() {
    setMuted(!muted);
    return muted;
  }

  function isMuted() {
    return muted;
  }

  /** Smoothly drive continuous ice rumble & broom sweep audio from live physics. */
  function updateLoops(maxStoneSpeed, sweepAmount, broomPhase) {
    if (!unlocked || !ctx) return;
    const now = ctx.currentTime;

    // Stone pebble rumble scales softly with speed
    const speedNorm = Math.min(1, maxStoneSpeed / 560);
    const targetRumble = maxStoneSpeed > 8 ? 0.035 + speedNorm * 0.19 : 0;
    rumbleGain.gain.setTargetAtTime(targetRumble, now, 0.06);
    rumbleFilter.frequency.setTargetAtTime(78 + speedNorm * 135, now, 0.06);

    // Broom swish pulses back and forth rhythmically
    const swishEnv = sweepAmount > 0.12 && maxStoneSpeed > 12
      ? sweepAmount * (0.45 + 0.55 * Math.abs(Math.sin(broomPhase))) * 0.24
      : 0;
    sweepGain.gain.setTargetAtTime(swishEnv, now, 0.035);
    sweepFilter.frequency.setTargetAtTime(1400 + Math.abs(Math.sin(broomPhase)) * 1250, now, 0.03);
  }

  /** Crisp granite-on-granite clack scaled by collision speed. */
  function playCollide(impactSpeed) {
    if (muted || !ensureContext() || !ctx) return;
    const now = ctx.currentTime;
    const strength = Math.max(0.12, Math.min(1, impactSpeed / 460));

    // 1. Sharp transient click
    const click = ctx.createOscillator();
    click.type = 'triangle';
    click.frequency.setValueAtTime(1250 + Math.random() * 180, now);
    click.frequency.exponentialRampToValueAtTime(290, now + 0.055);
    const clickGain = ctx.createGain();
    clickGain.gain.setValueAtTime(0.32 * strength, now);
    clickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.06);
    click.connect(clickGain);
    clickGain.connect(master);
    click.start(now);
    click.stop(now + 0.065);

    // 2. Hard granite stone ring (two inharmonic bandpass bursts)
    const freqs = [1180 + Math.random() * 90, 2410 + Math.random() * 140];
    for (let i = 0; i < freqs.length; i += 1) {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      const filt = ctx.createBiquadFilter();
      filt.type = 'bandpass';
      filt.frequency.value = freqs[i];
      filt.Q.value = i === 0 ? 7.5 : 9.0;
      const g = ctx.createGain();
      const peak = (i === 0 ? 0.52 : 0.34) * strength;
      g.gain.setValueAtTime(peak, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + (i === 0 ? 0.14 : 0.095));
      src.connect(filt);
      filt.connect(g);
      g.connect(master);
      src.start(now, Math.random() * 0.8, 0.16);
    }
  }

  /** Soft stone release whoosh leaving the hack. */
  function playRelease(power) {
    if (muted || !ensureContext() || !ctx) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.setValueAtTime(240, now);
    filt.frequency.exponentialRampToValueAtTime(520 + power * 420, now + 0.09);
    filt.frequency.exponentialRampToValueAtTime(160, now + 0.24);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.001, now);
    g.gain.linearRampToValueAtTime(0.18 + power * 0.14, now + 0.04);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.26);
    src.connect(filt);
    filt.connect(g);
    g.connect(master);
    src.start(now, Math.random() * 0.5, 0.28);
  }

  /** Muted wooden sideboard thud or hog-line removal cue. */
  function playOut() {
    if (muted || !ensureContext() || !ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(135, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.18);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.24, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.20);
    osc.connect(g);
    g.connect(master);
    osc.start(now);
    osc.stop(now + 0.21);
  }

  /** Subtle warm wooden click for UI buttons and curl toggle. */
  function playClick(pitch = 620) {
    if (muted || !ensureContext() || !ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(pitch, now);
    osc.frequency.exponentialRampToValueAtTime(pitch * 0.55, now + 0.04);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.12, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.045);
    osc.connect(g);
    g.connect(master);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  /** Warm brass/bell chime arpeggio when an end concludes. */
  function playScoreChime(points, isPlayerTeam) {
    if (muted || !ensureContext() || !ctx) return;
    const now = ctx.currentTime;
    const notes = isPlayerTeam
      ? [523.25, 659.25, 783.99, 1046.5]
      : [440, 523.25, 659.25];
    const count = points === 0 ? 2 : notes.length;
    for (let i = 0; i < count; i += 1) {
      const t = now + i * 0.105;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(notes[i], t);
      const over = ctx.createOscillator();
      over.type = 'triangle';
      over.frequency.setValueAtTime(notes[i] * 2, t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.16, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.001, t + 0.65);
      const og = ctx.createGain();
      og.gain.setValueAtTime(0.035, t);
      og.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
      osc.connect(g);
      over.connect(og);
      og.connect(g);
      g.connect(master);
      osc.start(t);
      over.start(t);
      osc.stop(t + 0.7);
      over.stop(t + 0.4);
    }
  }

  /** Triumphant (or dignified) final match chord. */
  function playMatchFanfare(playerWon) {
    if (muted || !ensureContext() || !ctx) return;
    const now = ctx.currentTime;
    const chord = playerWon ? [261.63, 329.63, 392.0, 523.25, 659.25] : [220, 261.63, 329.63, 392.0];
    for (let i = 0; i < chord.length; i += 1) {
      const t = now + i * 0.09;
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(chord[i], t);
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.001, t);
      g.gain.linearRampToValueAtTime(0.11, t + 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, t + 1.35);
      osc.connect(g);
      g.connect(master);
      osc.start(t);
      osc.stop(t + 1.4);
    }
  }

  /** Short, warm crowd swell for scoring ends and clean takeouts. */
  function playCrowdCheer(strength = 1) {
    if (muted || !ensureContext() || !ctx) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 620;
    filter.Q.value = 0.7;
    const gain = ctx.createGain();
    const level = Math.max(0.08, Math.min(1, strength)) * 0.10;
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(level, now + 0.12);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.75);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(master);
    src.start(now, Math.random() * 0.7, 0.8);
    src.stop(now + 0.8);
  }

  return {
    unlock,
    setMuted,
    toggleMute,
    isMuted,
    updateLoops,
    playCollide,
    playRelease,
    playOut,
    playClick,
    playScoreChime,
    playMatchFanfare,
    playCrowdCheer,
  };
}
