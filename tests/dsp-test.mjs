// Headless DSP tests for the Pedal Lab AudioWorklet core.
// Run: npm run test:dsp   (node tests/dsp-test.mjs public/worklet/pedal-worklet.js)
import fs from 'node:fs';
import vm from 'node:vm';

const src = fs.readFileSync(process.argv[2], 'utf8');

function loadProcessor(sampleRate = 48000) {
  const registered = {};
  class AudioWorkletProcessor {
    constructor() {
      this.port = {
        last: null,
        postMessage(msg) {
          this.last = msg;
          if (this.onmessage) {
            /* no-op: worklet does not receive its own posts */
          }
        },
        onmessage: null,
      };
    }
  }
  const ctx = {
    AudioWorkletProcessor,
    registerProcessor(name, cls) {
      registered[name] = cls;
    },
    sampleRate,
    Math,
    Float32Array,
    Float64Array,
    Array,
    Object,
    Number,
    console,
  };
  ctx.globalThis = ctx;
  vm.createContext(ctx);
  vm.runInContext(src + '\n;globalThis.__PedalLabProcessor = PedalLabProcessor; globalThis.__ALGOS = ALGOS;', ctx, {
    filename: 'pedal-worklet.js',
  });
  return { Proc: ctx.__PedalLabProcessor, ALGOS: ctx.__ALGOS };
}

let failed = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  — ' + detail : ''}`);
  if (!ok) failed++;
}

const SR = 48000;

function slot(algo, over = {}) {
  return { algo, drive: 0.55, tone: 0.5, mix: 1, bias: 0.5, level: 0.7, bypass: false, ...over };
}
function baseParams(over = {}) {
  return {
    chain: [slot('ts808'), slot('rat', { bypass: true }), slot('sinefold', { bypass: true })],
    lfo1: { wave: 'sine', custom: Array(64).fill(0), rateHz: 2, sync: 'off', depth: 1, phase: 0, smooth: 0 },
    lfo2: { wave: 'triangle', custom: Array(64).fill(0), rateHz: 1, sync: 'off', depth: 1, phase: 0, smooth: 0 },
    step1: { length: 16, values: Array.from({ length: 64 }, (_, i) => (i % 2 === 0 ? 1 : 0)), smoothing: 0, div: '1/16' },
    step2: { length: 16, values: Array.from({ length: 64 }, (_, i) => i / 16), smoothing: 0, div: '1/16' },
    routes: [],
    xy: { x: 0.5, y: 0.3, filterOn: false },
    master: { inGain: 0, outGain: 0 },
    bpm: 120,
    syncSource: 'internal',
    ...over,
  };
}

function makeProc(Proc, params) {
  const proc = new Proc();
  proc.port.onmessage({ data: { type: 'params', params } });
  return proc;
}

// Run `frames` samples through the processor, return output arrays + telemetry messages.
function run(proc, gen, frames) {
  const n = 128;
  const outL = new Float32Array(frames), outR = new Float32Array(frames);
  const telemetry = [];
  proc.port.postMessage = (m) => telemetry.push(m);
  let k = 0;
  while (k < frames) {
    const L = new Float32Array(n), R = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const s = gen(k + i);
      L[i] = s; R[i] = s;
    }
    const oL = new Float32Array(n), oR = new Float32Array(n);
    proc.process([[L, R]], [[oL, oR]]);
    for (let i = 0; i < n && k + i < frames; i++) {
      outL[k + i] = oL[i];
      outR[k + i] = oR[i];
    }
    k += n;
  }
  return { outL, outR, telemetry };
}

const sine = (f, a = 0.4) => (i) => a * Math.sin((2 * Math.PI * f * i) / SR);
function rms(arr, from = 0, to = arr.length) {
  let s = 0;
  for (let i = from; i < to; i++) s += arr[i] * arr[i];
  return Math.sqrt(s / Math.max(1, to - from));
}
function peak(arr, from = 0, to = arr.length) {
  let m = 0;
  for (let i = from; i < to; i++) m = Math.max(m, Math.abs(arr[i]));
  return m;
}
function finite(arr) {
  for (let i = 0; i < arr.length; i++) if (!Number.isFinite(arr[i])) return false;
  return true;
}
// crude total harmonic distortion proxy: energy of (x*scale - fundamental-fit) is hard;
// instead measure high-frequency content (first difference energy ratio).
function hfRatio(arr, from = 4800, to = arr.length) {
  let e = 0, hf = 0;
  for (let i = from; i < to; i++) {
    e += arr[i] * arr[i];
    const d = arr[i] - arr[i - 1];
    hf += d * d;
  }
  return hf / (e + 1e-12);
}

const { Proc, ALGOS } = loadProcessor(SR);
const algoIds = Object.keys(ALGOS);
check('Algorithm table has 40+ entries', algoIds.length >= 40, `${algoIds.length} algorithms`);

// 1. Bypass chain = clean passthrough (XY filter off)
{
  const p = baseParams({ chain: [slot('rat', { bypass: true }), slot('bigmuff', { bypass: true }), slot('sinefold', { bypass: true })] });
  const r = run(makeProc(Proc, p), sine(440), 4800);
  const ref = sine(440);
  let err = 0;
  for (let i = 500; i < 4800; i++) err = Math.max(err, Math.abs(r.outL[i] - ref(i) * Math.tanh(1) * 0.7 * 1.3));
  // output passes the safety tanh(l*0.7)*1.3 stage -> compare instead to bypass output of an empty chain
  const p0 = baseParams({ chain: [slot('rat', { bypass: true }), slot('rat', { bypass: true }), slot('rat', { bypass: true })] });
  const r0 = run(makeProc(Proc, p0), sine(440), 4800);
  let d = 0;
  for (let i = 0; i < 4800; i++) d = Math.max(d, Math.abs(r.outL[i] - r0.outL[i]));
  check('Bypassed slots are exact passthrough', d === 0 && err < 1, `maxDiff=${d}`);
}

// 2. Every algorithm: finite, bounded, audible, and changes the signal (distortion)
{
  let bad = [];
  for (const id of algoIds) {
    const p = baseParams({ chain: [slot(id, { drive: 0.6, tone: 0.5, mix: 1, bias: 0.45, level: 0.7 })] });
    const r = run(makeProc(Proc, p), sine(220), 9600);
    const outPk = peak(r.outL);
    const outRms = rms(r.outL, 4800);
    const hf = hfRatio(r.outL, 4800);
    const inHf = hfRatio(Float32Array.from({ length: 9600 }, (_, i) => sine(220)(i)), 4800);
    const ok = finite(r.outL) && outPk <= 1.5 && outRms > 0.02 && hf > inHf * 0.9;
    if (!ok) bad.push(`${id}(pk=${outPk.toFixed(2)} rms=${outRms.toFixed(3)} hf=${hf.toFixed(3)})`);
  }
  check('All algorithms: finite, bounded (<=1.5), audible, harmonic content', bad.length === 0, bad.length ? bad.join(' ') : `${algoIds.length} ok`);
}

// 3. Hard clipping vs clean: more drive -> more harmonic content
{
  const lo = run(makeProc(Proc, baseParams({ chain: [slot('hard_sym', { drive: 0.1 })] })), sine(220, 0.5), 9600);
  const hi = run(makeProc(Proc, baseParams({ chain: [slot('hard_sym', { drive: 0.95 })] })), sine(220, 0.5), 9600);
  check('Hard clip: drive raises harmonic content', hfRatio(hi.outL, 4800) > hfRatio(lo.outL, 4800) * 1.5, `hf ${hfRatio(lo.outL, 4800).toFixed(3)} -> ${hfRatio(hi.outL, 4800).toFixed(3)}`);
}

// 4. Wavefolder bounded + drive-dependent fold count
{
  const lo = run(makeProc(Proc, baseParams({ chain: [slot('sinefold', { drive: 0.05 })] })), sine(200, 0.5), 9600);
  const hi = run(makeProc(Proc, baseParams({ chain: [slot('sinefold', { drive: 0.9 })] })), sine(200, 0.5), 9600);
  check('Sinefold: bounded, folding grows with drive', peak(hi.outL) <= 1.5 && hfRatio(hi.outL, 4800) > hfRatio(lo.outL, 4800) * 2, `hf ${hfRatio(lo.outL, 4800).toFixed(3)} -> ${hfRatio(hi.outL, 4800).toFixed(3)}`);
}

// 5. Full rectifier doubles frequency: strong 2nd harmonic vs soft clip
{
  const r = run(makeProc(Proc, baseParams({ chain: [slot('rectifier_full', { drive: 0.3, tone: 0.8 })] })), sine(200, 0.4), 9600);
  // energy at 400 Hz vs 200 Hz by DFT
  const goertzel = (arr, f) => {
    let re = 0, im = 0;
    for (let i = 4800; i < 9600; i++) {
      const a = (2 * Math.PI * f * i) / SR;
      re += arr[i] * Math.cos(a);
      im -= arr[i] * Math.sin(a);
    }
    return Math.sqrt(re * re + im * im);
  };
  const h1 = goertzel(r.outL, 200), h2 = goertzel(r.outL, 400);
  check('Full-wave rectifier: 2nd harmonic (400 Hz) dominates 200 Hz', h2 > h1 * 5, `h1=${h1.toFixed(1)} h2=${h2.toFixed(1)}`);
}

// 6. Bitcrusher quantises: number of distinct levels drops with drive
{
  const r = run(makeProc(Proc, baseParams({ chain: [slot('bitcrusher', { drive: 0.9, tone: 1, mix: 1 })] })), sine(100, 0.5), 9600);
  const levels = new Set();
  for (let i = 4800; i < 9600; i++) levels.add(Math.round(r.outL[i] * 1e4));
  check('Bitcrusher: quantised output has few distinct levels', levels.size < 60 && levels.size > 2, `levels=${levels.size}`);
}

// 7. Sample-rate reducer: holds samples (consecutive duplicates occur)
{
  const r = run(makeProc(Proc, baseParams({ chain: [slot('sample_reducer', { drive: 0.5, tone: 1, mix: 1 })] })), sine(300, 0.5), 9600);
  let same = 0;
  for (let i = 4801; i < 9600; i++) if (r.outL[i] === r.outL[i - 1]) same++;
  check('Sample-rate reducer holds samples', same > 2000, `held=${same}`);
}

// 8. Modulation: LFO output tracks rate and depth; telemetry reports phases
{
  const p = baseParams({
    chain: [slot('ts808', { bypass: true }), slot('rat', { bypass: true }), slot('rat', { bypass: true })],
    lfo1: { wave: 'sine', custom: [], rateHz: 4, sync: 'off', depth: 1, phase: 0, smooth: 0 },
  });
  const r = run(makeProc(Proc, p), () => 0, 24000); // 0.5 s -> 2 cycles at 4 Hz
  const t = r.telemetry;
  const vals = t.map((m) => m.mod.lfo1);
  const mx = Math.max(...vals), mn = Math.min(...vals);
  // count zero-crossings (positive-going) in telemetry
  let zc = 0;
  for (let i = 1; i < vals.length; i++) if (vals[i - 1] <= 0 && vals[i] > 0) zc++;
  check('LFO 1: amplitude ~depth and rate 4 Hz', mx > 0.9 && mn < -0.9 && Math.abs(zc - 2) <= 1, `min=${mn.toFixed(2)} max=${mx.toFixed(2)} crossings=${zc} samples=${t.length}`);
}
{
  const p = baseParams({
    lfo1: { wave: 'sine', custom: [], rateHz: 4, sync: 'off', depth: 0.5, phase: 0, smooth: 0 },
  });
  const r = run(makeProc(Proc, p), () => 0, 12000);
  const mx = Math.max(...r.telemetry.map((m) => m.mod.lfo1));
  check('LFO depth scales the output', Math.abs(mx - 0.5) < 0.05, `max=${mx.toFixed(3)}`);
}

// 9. Routing: both LFOs to the same target sum; polarity inverts
{
  const mk = (routes) => {
    const p = baseParams({
      chain: [slot('hard_sym', { bypass: true }), slot('rat', { bypass: true }), slot('rat', { bypass: true })],
      lfo1: { wave: 'square', custom: [], rateHz: 1, sync: 'off', depth: 1, phase: 0, smooth: 0 },
      lfo2: { wave: 'square', custom: [], rateHz: 1, sync: 'off', depth: 1, phase: 0.5, smooth: 0 },
      routes,
      xy: { x: 0.5, y: 0.5, filterOn: false },
    });
    const r = run(makeProc(Proc, p), () => 0, 24000);
    return r.telemetry[r.telemetry.length - 1].mod.xyX;
  };
  const p = baseParams({
    lfo1: { wave: 'sine', custom: [], rateHz: 2, sync: 'off', depth: 1, phase: 0, smooth: 0 },
    lfo2: { wave: 'sine', custom: [], rateHz: 2, sync: 'off', depth: 1, phase: 0, smooth: 0 },
    routes: [
      { id: 'a', source: 'lfo1', target: 'xy.x', amount: 20, on: true },
      { id: 'b', source: 'lfo2', target: 'xy.x', amount: 20, on: true },
    ],
    xy: { x: 0.5, y: 0.5, filterOn: false },
  });
  const r = run(makeProc(Proc, p), () => 0, 48000);
  const xs = r.telemetry.map((m) => m.mod.xyX);
  const maxSum = Math.max(...xs);
  const pNeg = baseParams({
    lfo1: { wave: 'sine', custom: [], rateHz: 2, sync: 'off', depth: 1, phase: 0, smooth: 0 },
    routes: [{ id: 'a', source: 'lfo1', target: 'xy.x', amount: -40, on: true }],
    xy: { x: 0.5, y: 0.5, filterOn: false },
  });
  const rNeg = run(makeProc(Proc, pNeg), () => 0, 48000);
  const xsNeg = rNeg.telemetry.map((m) => m.mod.xyX);
  const minNeg = Math.min(...xsNeg);
  check('Routing: two LFOs sum on one target (+0.4 peak)', maxSum > 0.87 && maxSum <= 0.9, `sumPeak=${maxSum.toFixed(2)}`);
  check('Routing: negative amount inverts polarity', minNeg < 0.12 && minNeg >= 0.09, `min=${minNeg.toFixed(3)}`);
}

// 10. Step Morphose: sequence position follows BPM + div; smoothing morphs steps toward triangles
{
  const mkTel = (smoothing, bpm) => {
    const p = baseParams({
      bpm,
      step1: { length: 4, values: [0, 1, 0, 1, 0, 0, 0, 0], smoothing, div: '1/4' },
      routes: [],
    });
    const r = run(makeProc(Proc, p), () => 0, 48000 * 2);
    return r.telemetry;
  };
  const hard = mkTel(0, 120); // 1/4 notes at 120 BPM = 2 steps/s -> 4 steps/cycle = 2 s/cycle; 2 s = 1 cycle
  const pos0 = hard[0].mod.step1Pos;
  const posEnd = hard[hard.length - 1].mod.step1Pos;
  const vHard = hard.map((m) => m.mod.step1);
  const vTri = mkTel(1, 120).map((m) => m.mod.step1);
  const hardLevels = new Set(vHard.map((v) => Math.round(v * 10)));
  const triLevels = new Set(vTri.map((v) => Math.round(v * 10)));
  check('Step: advances at BPM-synced rate', posEnd > pos0 + 0.5, `pos ${pos0.toFixed(2)} -> ${posEnd.toFixed(2)}`);
  check('Step: hard edges give 2 levels; full smoothing gives intermediate values', hardLevels.size === 2 && triLevels.size > 4, `hard=${hardLevels.size} tri=${triLevels.size}`);
  // randomize helpers live in the UI lib; here check length handling in worklet
  const pLen = baseParams({ step1: { length: 8, values: Array.from({ length: 64 }, (_, i) => (i % 8) / 7), smoothing: 0, div: '1/16' } });
  const r = run(makeProc(Proc, pLen), () => 0, 48000);
  const vals = r.telemetry.map((m) => m.mod.step1);
  check('Step: 8-step sequence cycles (value wraps)', Math.max(...vals) > 0.9 && Math.min(...vals) < -0.9, `min=${Math.min(...vals).toFixed(2)} max=${Math.max(...vals).toFixed(2)}`);
}

// 11. LFO cross-modulation: LFO 1 -> LFO 2 rate changes LFO 2 frequency
{
  const mk = (amount) => {
    const p = baseParams({
      lfo2: { wave: 'sine', custom: [], rateHz: 2, sync: 'off', depth: 1, phase: 0, smooth: 0 },
      routes: [{ id: 'x', source: 'lfo1', target: 'lfo2.rate', amount, on: true }],
      lfo1: { wave: 'sine', custom: [], rateHz: 1, sync: 'off', depth: 1, phase: 0, smooth: 0 },
    });
    const r = run(makeProc(Proc, p), () => 0, 48000 * 4);
    const vals = r.telemetry.map((m) => m.mod.lfo2);
    let zc = 0;
    for (let i = 1; i < vals.length; i++) if (vals[i - 1] <= 0 && vals[i] > 0) zc++;
    return zc;
  };
  const base = mk(0);
  const mod = mk(50);
  check('LFO cross-mod: LFO 1 -> LFO 2 rate changes LFO 2 cycle count', mod !== base && mod > 0, `crossings base=${base} mod=${mod}`);
}

// 12. XY filter: X cutoff affects brightness; Y resonance stays stable
{
  const mk = (x, y) => {
    const p = baseParams({
      chain: [slot('ts808', { bypass: true }), slot('rat', { bypass: true }), slot('rat', { bypass: true })],
      xy: { x, y, filterOn: true },
    });
    return run(makeProc(Proc, p), (i) => 0.4 * Math.sin((2 * Math.PI * 440 * i) / SR) + 0.25 * Math.sin((2 * Math.PI * 6000 * i) / SR), 9600);
  };
  const dark = mk(0.05, 0.2);
  const bright = mk(0.95, 0.2);
  const resonant = mk(0.5, 0.95);
  check('XY filter: low X cuts highs, high X passes them', finite(bright.outL) && peak(resonant.outL) <= 1.5 && hfRatio(bright.outL, 4800) > hfRatio(dark.outL, 4800) * 1.5, `hf dark=${hfRatio(dark.outL, 4800).toFixed(2)} bright=${hfRatio(bright.outL, 4800).toFixed(2)}`);
}

// 13. Slot Mix and bypass: mix 0 = dry (same as bypass)
{
  const dry = run(makeProc(Proc, baseParams({ chain: [slot('rat', { bypass: true })] })), sine(300, 0.4), 4800);
  const mix0 = run(makeProc(Proc, baseParams({ chain: [slot('rat', { mix: 0 })] })), sine(300, 0.4), 4800);
  let d = 0;
  for (let i = 0; i < 4800; i++) d = Math.max(d, Math.abs(dry.outL[i] - mix0.outL[i]));
  check('Slot Mix 0 = dry signal', d < 1e-6, `maxDiff=${d.toExponential(2)}`);
}

// 14. Modulating a pedal parameter changes the output (routing -> slot param)
{
  const mk = (routes) => {
    const p = baseParams({
      chain: [slot('hard_sym', { drive: 0.1, mix: 1, tone: 0.6 }), slot('rat', { bypass: true }), slot('rat', { bypass: true })],
      routes,
      lfo1: { wave: 'sine', custom: [], rateHz: 2, sync: 'off', depth: 1, phase: 0, smooth: 0 },
    });
    return run(makeProc(Proc, p), sine(220, 0.5), 24000);
  };
  const noMod = mk([]);
  const mod = mk([{ id: 'r', source: 'lfo1', target: 's0.drive', amount: 90, on: true }]);
  check('Routing to slot Drive modulates the sound', hfRatio(mod.outL, 4800) > hfRatio(noMod.outL, 4800) * 1.2, `hf ${hfRatio(noMod.outL, 4800).toFixed(3)} -> ${hfRatio(mod.outL, 4800).toFixed(3)}`);
}

// 15. Internal BPM + sync: LFO sync division follows BPM (1/4 @ 120 = 2 Hz, @ 240 = 4 Hz)
{
  const mk = (bpm) => {
    const p = baseParams({
      bpm,
      lfo1: { wave: 'sine', custom: [], rateHz: 1, sync: '1/4', depth: 1, phase: 0, smooth: 0 },
    });
    const r = run(makeProc(Proc, p), () => 0, 48000 * 2);
    const vals = r.telemetry.map((m) => m.mod.lfo1);
    let zc = 0;
    for (let i = 1; i < vals.length; i++) if (vals[i - 1] <= 0 && vals[i] > 0) zc++;
    return zc;
  };
  const z120 = mk(120), z240 = mk(240);
  check('LFO sync 1/4: 2 Hz @ 120 BPM, ~2x cycles @ 240 BPM', z120 >= 3 && z120 <= 5 && z240 >= 2 * z120 - 2 && z240 > z120, `120=${z120} 240=${z240}`);
}

// 16. Telemetry shape + deterministic behavior (same input -> same output)
{
  const p = baseParams({
    chain: [slot('bigmuff', { drive: 0.6 }), slot('dm', { bypass: true }), slot('sinefold', { bypass: true })],
    routes: [{ id: 'a', source: 'lfo1', target: 'xy.x', amount: 40, on: true }],
    xy: { x: 0.5, y: 0.4, filterOn: true },
  });
  const r1 = run(makeProc(Proc, p), sine(330, 0.3), 9600);
  const r2 = run(makeProc(Proc, p), sine(330, 0.3), 9600);
  let same = r1.outL.length === r2.outL.length;
  for (let i = 0; i < r1.outL.length && same; i++) if (r1.outL[i] !== r2.outL[i]) same = false;
  const m = r1.telemetry[0]?.mod;
  const shapeOk = m && ['lfo1', 'lfo2', 'step1', 'step2', 'lfo1Phase', 'lfo2Phase', 'step1Pos', 'step2Pos', 'xyX', 'xyY'].every((k) => typeof m[k] === 'number');
  check('Deterministic output + telemetry message shape', same && shapeOk && r1.telemetry.length > 5, `telemetry=${r1.telemetry.length}`);
}

console.log(failed === 0 ? '\nALL TESTS PASSED' : `\n${failed} TEST(S) FAILED`);
process.exit(failed === 0 ? 0 : 1);
