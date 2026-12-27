// Pedal Lab DSP core — AudioWorkletProcessor (plain JS, deterministic, no allocations in process()).
// Chain: Input gain (mod) -> 3 pedal slots -> XY state-variable filter (cutoff=X, resonance=Y)
//        -> Output gain (mod). Modulation sources: LFO 1, LFO 2, Step Morphose 1, Step Morphose 2.
// Routing: sum of source * amount per target (targets: XY X/Y, gains, slot params, LFO rate/phase).

const SR = sampleRate;

// ---------------------------------------------------------------- helpers
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const frac = (x) => x - Math.floor(x);
const TICK = 16; // samples between modulation control ticks
const STEP_BEATS = { '1/4': 1, '1/8': 0.5, '1/16': 0.25, '1/32': 0.125 };
const BEATS = { '4/1': 16, '2/1': 8, '1/1': 4, '1/2': 2, '1/4': 1, '1/8': 0.5, '1/16': 0.25, '1/8T': 1 / 3, '1/16T': 1 / 6 };

// fixed pre-emphasis one-pole coefficients
const A_LOW = 1 - Math.exp(-2 * Math.PI * 220 / SR);
const A_MID = 1 - Math.exp(-2 * Math.PI * 1200 / SR);
const A_SCOOP = 1 - Math.exp(-2 * Math.PI * 1700 / SR);
const DC_R = 0.9985;

function foldTri(x) {
  // reflect into [-1, 1]
  if (x > -1 && x < 1) return x;
  const v = ((x + 1) % 4 + 4) % 4;
  return v < 2 ? v - 1 : 3 - v;
}

// ---------------------------------------------------------------- algorithm table (~51 pedals)
const D = {
  pre: [2, 60], shape: 'soft', cut: 0, mid: 0, scoop: 0, asym: 0.25, biasAmt: 0.5, clean: 0, threshold: 0.75, oct: 0.6,
};
const A = (o) => ({ ...D, ...o });

const ALGOS = {
  // Overdrive
  ts808: A({ pre: [2, 80], shape: 'soft', cut: 0.8, mid: 0.9, asym: 0.25, biasAmt: 0.4 }),
  ts9: A({ pre: [2, 90], shape: 'soft', cut: 0.7, mid: 0.75, asym: 0.25 }),
  ts7: A({ pre: [3, 120], shape: 'soft', cut: 0.85, mid: 0.85, asym: 0.3 }),
  klon: A({ pre: [1.5, 40], shape: 'diode', cut: 0.2, mid: 0.5, clean: 0.4, asym: 0.2 }),
  bluesbreaker: A({ pre: [1.5, 45], shape: 'soft', cut: 0.15, mid: 0.15, asym: 0.2 }),
  bd2: A({ pre: [1.5, 60], shape: 'soft', cut: 0.2, mid: 0.25, asym: 0.3 }),
  odr1: A({ pre: [1.5, 55], shape: 'soft', cut: 0.1, mid: 0.2, asym: 0.2 }),
  timmy: A({ pre: [1.5, 50], shape: 'soft', cut: 0.35, mid: 0.1, asym: 0.15 }),
  dod250: A({ pre: [2, 80], shape: 'hard', cut: 0.4, asym: 0.15, threshold: 0.75 }),
  electra_sho: A({ pre: [1.5, 50], shape: 'soft', cut: 0.1, mid: 0.1, asym: 0.2 }),
  // Distortion
  rat: A({ pre: [3, 110], shape: 'hard', cut: 0.3, scoop: 0.1, asym: 0.3, threshold: 0.7 }),
  ds1: A({ pre: [3, 110], shape: 'hard', cut: 0.25, scoop: 0.35, asym: 0.25, threshold: 0.7 }),
  ds1w: A({ pre: [2.5, 95], shape: 'hard', cut: 0.2, scoop: 0.25, asym: 0.2, threshold: 0.75 }),
  ds1x: A({ pre: [3, 130], shape: 'multiband', cut: 0.15, mid: 0.2 }),
  hm2: A({ pre: [3, 130], shape: 'hard', cut: 0.1, mid: 0.9, scoop: 0.6, asym: 0.4, threshold: 0.65 }),
  mt2: A({ pre: [3, 140], shape: 'hard', cut: 0.1, mid: 0.7, scoop: 0.3, asym: 0.3, threshold: 0.65 }),
  marshall_box: A({ pre: [2, 100], shape: 'triode', cut: 0.1, mid: 0.35, asym: 0.35, biasAmt: 0.8 }),
  mesa_friedman: A({ pre: [3, 140], shape: 'soft', cut: 0.05, mid: 0.4, scoop: 0.2, asym: 0.45, biasAmt: 0.7 }),
  hard_sym: A({ pre: [2, 100], shape: 'hard', cut: 0, asym: 0, threshold: 0.8 }),
  hard_asym: A({ pre: [2, 100], shape: 'hard', cut: 0, asym: 0.55, biasAmt: 0.5, threshold: 0.8 }),
  soft_feedback: A({ pre: [2, 90], shape: 'soft', cut: 0.1, mid: 0.2, asym: 0.2 }),
  diode_ladder: A({ pre: [2, 90], shape: 'diodeLadder', cut: 0.15, mid: 0.3, asym: 0.25 }),
  // Fuzz
  fuzzface_ge: A({ pre: [4, 150], shape: 'soft', cut: 0.35, mid: 0.3, asym: 0.6, biasAmt: 0.9 }),
  fuzzface_si: A({ pre: [5, 180], shape: 'soft', cut: 0.25, mid: 0.45, asym: 0.55, biasAmt: 0.9 }),
  tonebender: A({ pre: [5, 200], shape: 'soft', cut: 0.3, mid: 0.5, asym: 0.5, biasAmt: 0.8 }),
  bigmuff: A({ pre: [4, 170], shape: 'soft', cut: 0.1, mid: 0.3, scoop: 0.75, asym: 0.4 }),
  octavia: A({ pre: [4, 150], shape: 'oct', cut: 0.25, mid: 0.4, oct: 0.55, asym: 0.4 }),
  superfuzz: A({ pre: [4, 160], shape: 'oct', cut: 0.1, scoop: 0.45, oct: 0.7, asym: 0.35 }),
  foxx_tone: A({ pre: [4, 150], shape: 'oct', cut: 0.2, mid: 0.4, oct: 0.65, asym: 0.3 }),
  fuzz_tone: A({ pre: [3, 120], shape: 'fuzzGate', cut: 0.6, mid: 0.4, asym: 0.4, biasAmt: 1.2 }),
  fuzz_factory: A({ pre: [4, 200], shape: 'fuzzStarve', cut: 0.3, mid: 0.5, asym: 0.6, biasAmt: 1.4 }),
  fuzzrite: A({ pre: [4, 160], shape: 'hard', cut: 0.45, mid: 0.6, asym: 0.8, threshold: 0.6 }),
  red_llama: A({ pre: [2, 90], shape: 'cubic', cut: 0.2, mid: 0.4, asym: 0.35 }),
  harmonic_percolator: A({ pre: [3, 130], shape: 'soft', cut: 0.2, mid: 0.35, asym: 0.75, biasAmt: 1.5 }),
  // Saturation & tube
  transistor_sat: A({ pre: [1.2, 30], shape: 'soft', cut: 0.05, mid: 0.15, asym: 0.3, biasAmt: 0.5 }),
  triode_tube: A({ pre: [1.2, 40], shape: 'triode', cut: 0.05, mid: 0.25, asym: 0.45, biasAmt: 0.8 }),
  tape_sat: A({ pre: [1.2, 30], shape: 'tape', cut: 0.05, mid: 0.1, asym: 0.3, biasAmt: 0.6 }),
  transformer_sat: A({ pre: [1.2, 35], shape: 'transformer', cut: 0, mid: 0.1, asym: 0.35, biasAmt: 0.6 }),
  console_sat: A({ pre: [1, 8], shape: 'soft', cut: 0, mid: 0.05, asym: 0.15 }),
  gated_starved: A({ pre: [3, 120], shape: 'fuzzGate', cut: 0.3, mid: 0.3, asym: 0.5, biasAmt: 1.3 }),
  // Wavefolder
  sinefold: A({ pre: [1.5, 25], shape: 'foldSine', cut: 0.05, asym: 0.2, biasAmt: 0.5 }),
  serge_folder: A({ pre: [1.5, 22], shape: 'triFold', cut: 0.05, asym: 0.3, mid: 0.15, biasAmt: 0.8 }),
  buchla_folder: A({ pre: [1.5, 20], shape: 'buchla', cut: 0.05, asym: 0.4, mid: 0.2, biasAmt: 1.0 }),
  thru_zero_folder: A({ pre: [1.5, 20], shape: 'thruZero', cut: 0.05, asym: 0.3, biasAmt: 0.6 }),
  // Digital & object
  bitcrusher: A({ pre: [1, 1], shape: 'quant', cut: 0, asym: 0, biasAmt: 0 }),
  sample_reducer: A({ pre: [1, 1], shape: 'shaperate', cut: 0, asym: 0, biasAmt: 0 }),
  chebyshev: A({ pre: [1.2, 8], shape: 'cheb', cut: 0.05, asym: 0.2, biasAmt: 0.4 }),
  rectifier_full: A({ pre: [1.2, 20], shape: 'rectFull', cut: 0.05, asym: 0.25, biasAmt: 0.4 }),
  rectifier_half: A({ pre: [1.2, 20], shape: 'rectHalf', cut: 0.05, asym: 0.25, biasAmt: 0.4 }),
  multiband_clip: A({ pre: [2, 80], shape: 'multiband', cut: 0.05, asym: 0.2, biasAmt: 0.4 }),
  plasma_arc: A({ pre: [3, 120], shape: 'plasma', cut: 0.1, mid: 0.3, asym: 0.4, biasAmt: 0.8 }),
};

function makeSlotState() {
  return {
    lpL: 0, lpM: 0, lpS: 0, // pre-emphasis one-poles
    odd: 0, // odd-symmetric tanh pre stage (ladder)
    hold: 0, holdCount: 0, // sample-rate reducer
    prevIn: 0, dcOut: 0, // DC blocker
    toneL: 0, // post tone one-pole
    env: 0, osc: 0, oscPhase: 0, // gate / starve
    fb: 0, mem: 0, // feedback folder / tape hysteresis
    b1: 0, b2: 0, // multiband band split
  };
}

class PedalLabProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.params = null;
    this.rt = []; // compiled routes
    this.src = new Float32Array(4);
    this.dSlot = new Float32Array(15);
    this.tSlot = new Float32Array(15);
    this.toneA = new Float32Array(3);
    this.dLfoRate = new Float32Array(2);
    this.dLfoPhase = new Float32Array(2);
    this.dX = 0; this.dY = 0; this.dIn = 0; this.dOut = 0;
    this.tX = 0.5; this.tY = 0.5; this.tInGain = 1; this.tOutGain = 1;
    this.stLfo = [
      { phase: 0, sm: 0, hz: 1, cycles: 0 },
      { phase: 0, sm: 0, hz: 1, cycles: 0 },
    ];
    this.stSteps = [{ phase: 0, value: 0 }, { phase: 0, value: 0 }];
    this.stXY = [{ low: 0, band: 0 }, { low: 0, band: 0 }];
    this.slotState = [0, 1, 2].map(() => [makeSlotState(), makeSlotState()]);
    this.tickCountdown = 0;
    this.blockCount = 0;
    this.peak = 0;
    this.telemetry = { lfo1: 0, lfo2: 0, step1: 0, step2: 0, lfo1Phase: 0, lfo2Phase: 0, step1Pos: 0, step2Pos: 0, xyX: 0.5, xyY: 0.5 };

    this.port.onmessage = (e) => {
      const d = e.data;
      if (!d) return;
      if (d.type === 'params') {
        this.params = d.params;
        this.compileRoutes();
      } else if (d.type === 'resetPhases') {
        this.resetPhases();
      }
    };
  }

  resetPhases() {
    for (let l = 0; l < 2; l++) { this.stLfo[l].phase = 0; this.stLfo[l].sm = 0; this.stLfo[l].cycles = 0; }
    for (let s = 0; s < 2; s++) { this.stSteps[s].phase = 0; this.stSteps[s].value = 0; }
  }

  compileRoutes() {
    const p = this.params;
    const out = [];
    if (!p || !p.routes) { this.rt = out; return; }
    const srcIdx = { lfo1: 0, lfo2: 1, step1: 2, step2: 3 };
    for (const r of p.routes) {
      if (!r || !r.on) continue;
      const si = srcIdx[r.source];
      if (si === undefined) continue;
      const t = r.target || '';
      let kind = -1, idx = 0, slot = 0, field = 0;
      if (t === 'xy.x') { kind = 0; idx = 0; }
      else if (t === 'xy.y') { kind = 0; idx = 1; }
      else if (t === 'in') kind = 1;
      else if (t === 'out') kind = 2;
      else if (t === 'lfo1.rate') { kind = 3; idx = 0; }
      else if (t === 'lfo2.rate') { kind = 3; idx = 1; }
      else if (t === 'lfo1.phase') { kind = 4; idx = 0; }
      else if (t === 'lfo2.phase') { kind = 4; idx = 1; }
      else if (/^s[0-2]\.(drive|tone|mix|bias|level)$/.test(t)) {
        kind = 5;
        slot = t.charCodeAt(1) - 48;
        const f = t.slice(3);
        field = f === 'drive' ? 0 : f === 'tone' ? 1 : f === 'mix' ? 2 : f === 'bias' ? 3 : 4;
      }
      if (kind < 0) continue;
      out.push({ src: si, kind, idx, slot, field, amt: clamp((r.amount || 0) / 100, -1, 1) });
    }
    // preallocate route contributions array for the tick loop
    this.dRoute = new Float32Array(out.length);
    this.rt = out;
  }

  lfoRateHz(lp, bpm) {
    if (lp.sync && lp.sync !== 'off') {
      const beats = BEATS[lp.sync] ?? 1;
      return (bpm / 60) / beats;
    }
    return lp.rateHz;
  }

  rand01(k, seed) {
    const v = Math.sin(k * 12.9898 + seed * 78.233) * 43758.5453;
    return v - Math.floor(v);
  }

  lfoRaw(lp, ph, st, idx) {
    const p = frac(ph);
    switch (lp.wave) {
      case 'sine': return Math.sin(2 * Math.PI * p);
      case 'triangle': return 4 * Math.abs(p - 0.5) - 1;
      case 'sawUp': return 2 * p - 1;
      case 'sawDown': return 1 - 2 * p;
      case 'square': return p < 0.5 ? 1 : -1;
      case 'random': {
        // sample & hold: one value per cycle (deterministic hash of the cycle number)
        const c = Math.floor(st.phase + lp.phase);
        return this.rand01(c + idx * 17, 1.7 + idx * 3.1) * 2 - 1;
      }
      case 'randomSmooth': {
        // 4 random targets per cycle, linearly interpolated
        const x = p * 4;
        const i = Math.floor(x);
        const fr = x - i;
        const base = Math.floor(st.phase + lp.phase) * 4;
        const a = this.rand01(base + i + idx * 31, 2.3 + idx * 5.3) * 2 - 1;
        const b = this.rand01(base + i + 1 + idx * 31, 2.3 + idx * 5.3) * 2 - 1;
        return a + (b - a) * fr;
      }
      case 'custom': {
        const cw = lp.custom;
        if (!cw || cw.length < 2) return 0;
        const x = p * cw.length;
        const i = Math.floor(x);
        const fr = x - i;
        const a = cw[i % cw.length] ?? 0;
        const b = cw[(i + 1) % cw.length] ?? 0;
        return a + (b - a) * fr;
      }
      default: return 0;
    }
  }

  stepValue(sp, phase) {
    const n = sp.length | 0;
    if (n < 1) return 0;
    const pos = frac(phase) * n;
    const i = Math.floor(pos);
    const fr = pos - i;
    const a = sp.values[i] ?? 0;
    const b = sp.values[(i + 1) % n] ?? 0;
    const tri = a + (b - a) * fr;
    return a + (tri - a) * clamp(sp.smoothing ?? 0, 0, 1);
  }

  controlTick(dt) {
    const p = this.params;
    if (!p) return;
    const src = this.src;
    const bpm = clamp(p.bpm || 120, 20, 300);

    // 1) Step Morphose sources
    for (let s = 0; s < 2; s++) {
      const sp = p['step' + (s + 1)];
      if (!sp) { src[2 + s] = 0; continue; }
      const beats = STEP_BEATS[sp.div] ?? 0.25;
      const rateHz = (bpm / 60) / beats;
      const st = this.stSteps[s];
      st.phase = frac(st.phase + rateHz * dt);
      src[2 + s] = 2 * this.stepValue(sp, st.phase) - 1;
      st.value = src[2 + s];
    }

    // 2) LFO 1/2 (rate and phase cross-modulation from the previous tick's routes)
    for (let l = 0; l < 2; l++) {
      const lp = p['lfo' + (l + 1)];
      if (!lp) { src[l] = 0; continue; }
      const st = this.stLfo[l];
      const baseHz = this.lfoRateHz(lp, bpm);
      const rateMod = Math.pow(2, 2 * clamp(this.dLfoRate[l], -2, 2));
      const hz = clamp(baseHz * rateMod, 0.005, 60);
      st.hz = hz;
      st.phase = frac(st.phase + hz * dt);
      const ph = st.phase + (lp.phase || 0) + 0.5 * this.dLfoPhase[l];
      const raw = clamp(this.lfoRaw(lp, ph, st, l), -1, 1);
      const tau = 0.0002 + clamp(lp.smooth ?? 0, 0, 1) * 0.08;
      const c = 1 - Math.exp(-dt / tau);
      st.sm += c * (raw - st.sm);
      src[l] = st.sm * clamp(lp.depth ?? 1, 0, 1);
    }

    // 3) Route accumulation
    const rt = this.rt;
    const route = this.dRoute;
    for (let i = 0; i < rt.length; i++) route[i] = src[rt[i].src] * rt[i].amt;
    this.dSlot.fill(0);
    this.dX = 0; this.dY = 0; this.dIn = 0; this.dOut = 0;
    let nlr0 = 0, nlr1 = 0, nlp0 = 0, nlp1 = 0;
    for (let i = 0; i < rt.length; i++) {
      const r = rt[i];
      const v = route[i];
      switch (r.kind) {
        case 0: if (r.idx === 0) this.dX += v; else this.dY += v; break;
        case 1: this.dIn += v; break;
        case 2: this.dOut += v; break;
        case 3: if (r.idx === 0) nlr0 += v; else nlr1 += v; break;
        case 4: if (r.idx === 0) nlp0 += v; else nlp1 += v; break;
        case 5: this.dSlot[r.slot * 5 + r.field] += v; break;
        default: break;
      }
    }
    this.dLfoRate[0] = nlr0; this.dLfoRate[1] = nlr1;
    this.dLfoPhase[0] = nlp0; this.dLfoPhase[1] = nlp1;

    // 4) Modulated target snapshot
    for (let s = 0; s < 3; s++) {
      const slot = p.chain && p.chain[s];
      for (let f = 0; f < 5; f++) {
        const base = slot ? (f === 0 ? slot.drive : f === 1 ? slot.tone : f === 2 ? slot.mix : f === 3 ? slot.bias : slot.level) : 0;
        this.tSlot[s * 5 + f] = clamp(base + this.dSlot[s * 5 + f], 0, 1);
      }
      const tone = this.tSlot[s * 5 + 1];
      const fc = 500 * Math.pow(24, tone);
      this.toneA[s] = 1 - Math.exp((-2 * Math.PI * Math.min(fc, 0.45 * SR)) / SR);
    }
    this.tX = clamp((p.xy ? p.xy.x : 0.5) + this.dX, 0, 1);
    this.tY = clamp((p.xy ? p.xy.y : 0.5) + this.dY, 0, 1);
    const inDb = clamp((p.master ? p.master.inGain : 0) + this.dIn * 12, -24, 12);
    const outDb = clamp((p.master ? p.master.outGain : 0) + this.dOut * 12, -24, 12);
    this.tInGain = Math.pow(10, inDb / 20);
    this.tOutGain = Math.pow(10, outDb / 20);

    // telemetry snapshot
    const t = this.telemetry;
    t.lfo1 = src[0]; t.lfo2 = src[1]; t.step1 = src[2]; t.step2 = src[3];
    t.lfo1Phase = frac(this.stLfo[0].phase + (p.lfo1 ? p.lfo1.phase : 0));
    t.lfo2Phase = frac(this.stLfo[1].phase + (p.lfo2 ? p.lfo2.phase : 0));
    t.step1Pos = this.stSteps[0].phase;
    t.step2Pos = this.stSteps[1].phase;
    t.xyX = this.tX; t.xyY = this.tY;
  }

  // ---------------------------------------------------------------- pedal DSP
  pedalSample(cfg, st, x, drive, tone, bias, toneA) {
    if (!cfg) return x;
    const g = cfg.pre[0] * Math.pow(cfg.pre[1] / cfg.pre[0], drive);

    // pre-emphasis: bass cut + mid hump / scoop (one-pole differences)
    st.lpL += A_LOW * (x - st.lpL);
    st.lpM += A_MID * (x - st.lpM);
    let y = x - cfg.cut * st.lpL + cfg.mid * (st.lpM - st.lpL);
    if (cfg.scoop > 0) {
      st.lpS += A_SCOOP * (x - st.lpS);
      y -= cfg.scoop * (st.lpS - st.lpL);
    }
    y *= g;

    const bOff = (bias - 0.5) * cfg.biasAmt;
    let o;
    switch (cfg.shape) {
      case 'soft': {
        const t = y + bOff;
        o = Math.tanh(t + cfg.asym * 0.4 * t * Math.abs(t));
        break;
      }
      case 'cubic': {
        const t = y + bOff;
        const c = clamp(t * 0.75, -1.6, 1.6);
        o = clamp(1.5 * (c - (c * c * c) / 3), -1.2, 1.2);
        break;
      }
      case 'hard': {
        const thP = cfg.threshold;
        const thN = cfg.threshold * (1 - cfg.asym * 0.7);
        const t = y + bOff * 0.5;
        if (t > thP) o = thP + Math.tanh((t - thP) * 2) * 0.08;
        else if (t < -thN) o = -thN - Math.tanh((-t - thN) * 2) * 0.08;
        else o = t;
        o = clamp(o, -1.2, 1.2);
        break;
      }
      case 'diode': {
        const th = 0.55 + bOff * 0.4;
        const t = y + bOff * 0.4;
        if (t >= 0) o = t < th ? t : th + Math.tanh((t - th) * 3.5) * 0.12;
        else o = t > -th ? t : -th - Math.tanh((-t - th) * 3.5) * 0.12;
        break;
      }
      case 'diodeLadder': {
        let t = y + bOff;
        for (let k = 0; k < 4; k++) t = Math.tanh(t * 1.15 + bOff * 0.3) * 0.85;
        o = t * 1.4;
        break;
      }
      case 'foldSine': {
        o = Math.sin(y * 1.9 + bOff * 1.5);
        break;
      }
      case 'triFold': {
        o = foldTri(foldTri(y * 1.5 + bOff * 1.2) * 1.7);
        break;
      }
      case 'buchla': {
        o = foldTri(foldTri(y * 1.3 + bOff) * 1.9 + bOff * 0.6);
        break;
      }
      case 'thruZero': {
        o = foldTri(y * 1.6 + st.fb + bOff);
        st.fb = clamp(o * (0.2 + 0.55 * drive), -0.8, 0.8);
        break;
      }
      case 'oct': {
        const c = Math.tanh(y + bOff);
        o = c * (1 - cfg.oct) + (Math.abs(c) * 2 - 1) * cfg.oct;
        break;
      }
      case 'cheb': {
        const t = clamp(y * 0.55 + bOff * 0.5, -1, 1);
        const t2 = t * t;
        const T3 = 4 * t2 * t - 3 * t;
        const T5 = 16 * t2 * t2 * t - 20 * t2 * t + 5 * t;
        const w = 0.35 + 0.45 * drive;
        o = Math.tanh(((1 - w) * t + w * (0.6 * T3 + 0.4 * T5)) * 1.1);
        break;
      }
      case 'rectFull': {
        const c = Math.tanh(y * 0.8 + bOff);
        o = (Math.abs(c) * 2 - 1) * 0.9;
        break;
      }
      case 'rectHalf': {
        const c = Math.tanh(y * 0.8 + bOff);
        o = (Math.max(c, 0) * 2 - 0.8) * 0.9;
        break;
      }
      case 'quant': {
        const c = Math.tanh(y * 0.8);
        const bits = Math.max(1.5, 14 - drive * 11);
        const lev = Math.pow(2, bits - 1);
        o = Math.round(c * lev) / lev;
        break;
      }
      case 'shaperate': {
        const c = Math.tanh(y * 0.8);
        const factor = 1 + drive * 47;
        if (st.holdCount <= 0) { st.hold = c; st.holdCount = factor; }
        st.holdCount -= 1;
        o = st.hold;
        break;
      }
      case 'multiband': {
        const loHz = 260, hiHz = 2400;
        const a1 = 1 - Math.exp(-2 * Math.PI * loHz / SR);
        const a2 = 1 - Math.exp(-2 * Math.PI * hiHz / SR);
        st.b1 += a1 * (y - st.b1);
        st.b2 += a2 * (y - st.b2);
        const lo = st.b1;
        const mid = st.b2 - st.b1;
        const hi = y - st.b2;
        o = Math.tanh(lo * 1.5 + bOff) * 0.55 + Math.tanh(mid * 1.5) * 0.55 + Math.tanh(hi * 1.8) * 0.5;
        break;
      }
      case 'triode': {
        // Miller capacitance: one-pole lowpass in the stage
        st.lpS += 0.42 * (y - st.lpS);
        const t = st.lpS + bOff;
        o = Math.tanh(t * 0.85 + 0.22 * t * Math.abs(t));
        break;
      }
      case 'tape': {
        const t = y + (bias - 0.5) * 0.8;
        const s = Math.tanh(t * 0.9 + st.mem * (0.15 + 0.35 * bias));
        st.mem += 0.06 * (s - st.mem);
        o = s;
        break;
      }
      case 'transformer': {
        st.lpS += 0.55 * (y - st.lpS);
        const t = st.lpS + 0.18 * (y - st.lpS) + bOff * 0.6;
        o = Math.tanh(t * 0.8 + 0.16 * t * Math.abs(t));
        break;
      }
      case 'fuzzGate': {
        const ay = Math.abs(y);
        st.env += 0.004 * (ay - st.env);
        const gth = 0.03 + (1 - bias) * 0.16;
        const open = st.env > gth ? 1 : 0;
        o = Math.tanh((y + bOff) * (0.45 + 0.9 * open)) * 0.95;
        break;
      }
      case 'fuzzStarve': {
        const starve = 0.55 + 0.35 * (1 - bias) + 0.35 * drive;
        st.oscPhase += (2 * Math.PI * (1400 + 2600 * (1 - bias))) / SR;
        if (st.oscPhase > 2 * Math.PI) st.oscPhase -= 2 * Math.PI;
        const oscAmp = Math.max(0, 0.45 - bias) * 0.5 * (0.3 + drive);
        const t = y * (0.5 + 0.5 * starve) + (y > 0.6 ? bOff : 0);
        o = Math.tanh(t * 1.1) + Math.sin(st.oscPhase) * oscAmp * (0.4 + 0.6 * Math.abs(Math.tanh(y * 2)));
        o = clamp(o, -1, 1);
        break;
      }
      case 'plasma': {
        const t = Math.tanh(y * 1.15 + bOff);
        const arc = (t * t - 0.33) * (0.5 + Math.abs(t));
        o = Math.tanh(2.8 * t + 1.7 * arc + bOff);
        break;
      }
      default:
        o = Math.tanh(y);
    }

    // DC blocker (skipped for quantiser / sample-rate reducer: they must stay stepped)
    if (cfg.shape !== 'quant' && cfg.shape !== 'shaperate') {
      const dc = o - st.prevIn + DC_R * st.dcOut;
      st.prevIn = o;
      st.dcOut = dc;
      o = dc;
    }

    // post tone: one-pole lowpass blended by the tone control (tone=1 -> open, tone=0 -> filtered)
    st.toneL += toneA * (o - st.toneL);
    o = (1 - tone) * st.toneL + tone * o;

    // clean blend (Klon etc.) + mix + level
    if (cfg.clean > 0) o = o * (1 - cfg.clean) + x * cfg.clean;
    return o;
  }

  process(inputs, outputs) {
    const out = outputs[0];
    const outL = out[0];
    const outR = out[1] || out[0];
    const n = outL.length;
    const input = inputs[0];
    const inL = input && input[0];
    const inR = input && (input[1] || input[0]);
    const p = this.params;

    if (!p) {
      outL.fill(0);
      if (out[1]) out[1].fill(0);
      return true;
    }

    const dt = TICK / SR;
    const chain = p.chain || [];
    const cfg = this.cfgCache || (this.cfgCache = [null, null, null]);
    // resolve algorithm configs when chain changes
    for (let s = 0; s < 3; s++) {
      const id = chain[s] ? chain[s].algo : '';
      if (cfg[s] === null || cfg[s].id !== id) {
        const base = ALGOS[id] || ALGOS.ts808;
        cfg[s] = { id, c: { ...base } };
      }
    }
    const xyOn = p.xy && p.xy.filterOn !== false;
    const stXY = this.stXY;
    let f = 0, q = 1;
    let peak = this.peak;

    for (let i = 0; i < n; i++) {
      if (this.tickCountdown <= 0) {
        this.controlTick(dt);
        this.tickCountdown = TICK;
        // XY filter coefficients
        const cut = clamp(150 * Math.pow(2, this.tX * 6.4), 60, 0.35 * SR);
        f = 2 * Math.sin((Math.PI * cut) / SR);
        q = 1 / (0.7 + this.tY * 7.5);
      }
      this.tickCountdown--;

      let l = (inL ? inL[i] : 0) * this.tInGain;
      let r = (inR ? inR[i] : 0) * this.tInGain;

      // pedal slots
      for (let s = 0; s < 3; s++) {
        const slot = chain[s];
        if (!slot || slot.bypass) continue;
        const def = cfg[s].c;
        const b = s * 5;
        const drive = this.tSlot[b], tone = this.tSlot[b + 1], mix = this.tSlot[b + 2];
        const bias = this.tSlot[b + 3], level = this.tSlot[b + 4];
        const stL = this.slotState[s][0], stR = this.slotState[s][1];
        const tA = this.toneA[s];
        const wetL = this.pedalSample(def, stL, l, drive, tone, bias, tA) * level;
        const wetR = this.pedalSample(def, stR, r, drive, tone, bias, tA) * level;
        l = l * (1 - mix) + wetL * mix;
        r = r * (1 - mix) + wetR * mix;
      }

      // XY state-variable lowpass
      if (xyOn) {
        let sL = stXY[0];
        sL.low += f * sL.band;
        const hL = l - sL.low - q * sL.band;
        sL.band += f * hL;
        l = sL.low;

        let sR = stXY[1];
        sR.low += f * sR.band;
        const hR = r - sR.low - q * sR.band;
        sR.band += f * hR;
        r = sR.low;
      }

      l *= this.tOutGain;
      r *= this.tOutGain;
      // safety limiter: never emit non-finite or huge values
      if (!(l > -8 && l < 8)) l = 0;
      if (!(r > -8 && r < 8)) r = 0;
      l = Math.tanh(l * 0.7) * 1.3;
      r = Math.tanh(r * 0.7) * 1.3;
      outL[i] = l;
      outR[i] = r;
      const aL = l < 0 ? -l : l, aR = r < 0 ? -r : r;
      if (aL > peak) peak = aL;
      if (aR > peak) peak = aR;
    }

    this.peak = peak;
    this.blockCount++;
    if ((this.blockCount & 7) === 0) {
      this.peak = 0;
      this.port.postMessage({
        type: 'telemetry',
        mod: {
          lfo1: this.telemetry.lfo1, lfo2: this.telemetry.lfo2,
          step1: this.telemetry.step1, step2: this.telemetry.step2,
          lfo1Phase: this.telemetry.lfo1Phase, lfo2Phase: this.telemetry.lfo2Phase,
          step1Pos: this.telemetry.step1Pos, step2Pos: this.telemetry.step2Pos,
          xyX: this.telemetry.xyX, xyY: this.telemetry.xyY,
        },
      });
    }
    return true;
  }
}

registerProcessor('pedal-lab-processor', PedalLabProcessor);
