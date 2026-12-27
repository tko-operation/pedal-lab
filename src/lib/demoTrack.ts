// Deterministic built-in demo groove for Pedal Lab (no assets, generated on the fly).
// 8 s, 126 BPM, stereo: kick/snare/hats + bass + mid pluck + pad.

export function generateDemoTrack(sampleRate: number): { buffer: AudioBuffer | null; build: (ctx: AudioContext) => AudioBuffer } {
  // Exported as a factory so the engine can create the AudioBuffer with a real ctx.
  const build = (ctx: AudioContext): AudioBuffer => {
    const sr = ctx.sampleRate;
    const bpm = 126;
    const beat = 60 / bpm;
    const bars = 4;
    const total = Math.round(bars * 4 * beat * sr);
    const buf = ctx.createBuffer(2, total, sr);
    const L = buf.getChannelData(0);
    const R = buf.getChannelData(1);

    // deterministic noise
    let seed = 987654321 >>> 0;
    const rnd = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return (seed / 4294967296) * 2 - 1;
    };

    const add = (i: number, v: number, pan = 0) => {
      if (i < 0 || i >= total) return;
      const gl = pan <= 0 ? 1 : 1 - pan;
      const gr = pan >= 0 ? 1 : 1 + pan;
      L[i] += v * gl;
      R[i] += v * gr;
    };

    // --- kick on every beat (4-on-floor) ---
    const kickLen = Math.round(0.32 * sr);
    for (let b = 0; b < bars * 4; b++) {
      const start = Math.round(b * beat * sr);
      let ph = 0;
      for (let i = 0; i < kickLen; i++) {
        const t = i / sr;
        const f = 46 + 120 * Math.exp(-t / 0.028);
        ph += (2 * Math.PI * f) / sr;
        const env = Math.exp(-t / 0.11);
        const click = i < 90 ? rnd() * 0.25 * (1 - i / 90) : 0;
        add(start + i, Math.tanh((Math.sin(ph) * env * 1.3 + click) * 1.4) * 0.85);
      }
    }

    // --- snare on 2 and 4 ---
    const snareLen = Math.round(0.2 * sr);
    for (let b = 0; b < bars; b++) {
      for (const off of [1, 3]) {
        const start = Math.round((b * 4 + off) * beat * sr);
        let ph = 0;
        for (let i = 0; i < snareLen; i++) {
          const t = i / sr;
          ph += (2 * Math.PI * (170 + 40 * Math.exp(-t / 0.02))) / sr;
          const n = rnd() * Math.exp(-t / 0.075);
          add(start + i, (Math.sin(ph) * Math.exp(-t / 0.05) * 0.35 + n * 0.55) * 0.8, -0.05);
        }
      }
    }

    // --- hats on 8ths, open hat on the offbeat accent ---
    for (let b = 0; b < bars * 4; b++) {
      for (const sub of [0, 0.5]) {
        const start = Math.round((b + sub) * beat * sr);
        const open = sub === 0.5 && b % 2 === 1;
        const len = Math.round((open ? 0.16 : 0.045) * sr);
        let lp = 0;
        for (let i = 0; i < len; i++) {
          const t = i / sr;
          const n = rnd();
          const hp = n - lp;
          lp += 0.55 * (n - lp);
          add(start + i, hp * Math.exp(-t / (open ? 0.06 : 0.02)) * (open ? 0.2 : 0.16), sub === 0 ? 0.28 : -0.22);
        }
      }
    }

    // --- bass line (8th notes, A minor-ish pattern) ---
    const bassNotes = [55, 55, 82.41, 55, 73.42, 73.42, 65.41, 49];
    for (let step = 0; step < bars * 8; step++) {
      const start = Math.round(step * beat * 0.5 * sr);
      const f = bassNotes[step % bassNotes.length];
      const len = Math.round(beat * 0.46 * sr);
      let ph = 0;
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / sr;
        ph += (2 * Math.PI * f) / sr;
        const saw = ((ph / (2 * Math.PI)) % 1) * 2 - 1;
        const env = Math.min(1, t / 0.004) * Math.exp(-t / 0.16);
        lp += 0.08 * (saw - lp);
        add(start + i, Math.tanh((lp * 0.9 + Math.sin(ph) * 0.35) * env * 2.2) * 0.5);
      }
    }

    // --- pluck arpeggio (16ths, panned) ---
    const arpNotes = [440, 523.25, 659.25, 587.33, 392, 523.25, 783.99, 659.25];
    for (let step = 0; step < bars * 16; step++) {
      const start = Math.round(step * beat * 0.25 * sr);
      const f = arpNotes[(step * 3) % arpNotes.length] * (step % 32 >= 16 ? 1.5 : 1);
      const len = Math.round(0.22 * sr);
      let ph = 0;
      for (let i = 0; i < len; i++) {
        const t = i / sr;
        ph += (2 * Math.PI * f) / sr;
        const env = Math.min(1, t / 0.002) * Math.exp(-t / 0.07);
        const y = (Math.sin(ph) + 0.4 * Math.sin(2 * ph) + 0.2 * Math.sin(3 * ph)) * env * 0.16;
        add(start + i, y, step % 2 === 0 ? 0.35 : -0.35);
      }
    }

    // --- pad chord (2 bars per chord) ---
    const chords: number[][] = [
      [110, 164.81, 220, 261.63],
      [98, 146.83, 196, 246.94],
    ];
    for (let c = 0; c < 2; c++) {
      const start = Math.round(c * 8 * beat * sr);
      const len = Math.round(8 * beat * sr);
      for (const f of chords[c]) {
        for (let i = 0; i < len && start + i < total; i++) {
          const t = i / sr;
          const env = Math.min(1, t / 0.4) * Math.min(1, (len / sr - t) / 0.4);
          const y = (Math.sin(2 * Math.PI * f * t) + 0.3 * Math.sin(2 * Math.PI * f * 2.002 * t)) * env * 0.045;
          add(start + i, y, f % 2 < 1 ? 0.4 : -0.4);
        }
      }
    }

    // soft limiter on the whole loop
    for (let i = 0; i < total; i++) {
      L[i] = Math.tanh(L[i] * 0.82) * 0.92;
      R[i] = Math.tanh(R[i] * 0.82) * 0.92;
    }
    return buf;
  };
  void sampleRate;
  return { buffer: null, build };
}
