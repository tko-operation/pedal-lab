// Shared modulation model: LFO 1/2, dual Step Morphose, routing matrix, MIDI CC map.
// The same shapes are consumed by the UI and sent to public/worklet/pedal-worklet.js.

export type LfoWave = 'sine' | 'triangle' | 'sawUp' | 'sawDown' | 'square' | 'random' | 'randomSmooth' | 'custom';

export const LFO_WAVES: { id: LfoWave; label: string }[] = [
  { id: 'sine', label: 'Sine' },
  { id: 'triangle', label: 'Triangle' },
  { id: 'sawUp', label: 'Saw Up' },
  { id: 'sawDown', label: 'Saw Down' },
  { id: 'square', label: 'Square' },
  { id: 'random', label: 'Random (S&H)' },
  { id: 'randomSmooth', label: 'Random Smooth' },
  { id: 'custom', label: 'Custom (draw)' },
];

export const SYNC_DIVS: { id: string; label: string; beats: number }[] = [
  { id: '4/1', label: '4/1', beats: 16 },
  { id: '2/1', label: '2/1', beats: 8 },
  { id: '1/1', label: '1/1', beats: 4 },
  { id: '1/2', label: '1/2', beats: 2 },
  { id: '1/4', label: '1/4', beats: 1 },
  { id: '1/8', label: '1/8', beats: 0.5 },
  { id: '1/16', label: '1/16', beats: 0.25 },
  { id: '1/8T', label: '1/8T', beats: 1 / 3 },
  { id: '1/16T', label: '1/16T', beats: 1 / 6 },
];

export const STEP_DIVS = ['1/4', '1/8', '1/16', '1/32'];

export function beatsForDiv(div: string): number {
  return SYNC_DIVS.find((d) => d.id === div)?.beats ?? 1;
}

export interface LfoParams {
  wave: LfoWave;
  custom: number[]; // 64 points in [-1, 1]
  rateHz: number; // used when sync === 'off'
  sync: string; // 'off' or a division id
  depth: number; // 0..1
  phase: number; // 0..1
  smooth: number; // 0..1
}

export interface StepParams {
  length: number; // 8 | 16 | 32 | 64
  values: number[]; // 0..1, length entries used
  smoothing: number; // 0..1: 0 = hard steps, 1 = triangle interpolation
  div: string; // step length in beats (synced to BPM)
}

export interface Route {
  id: string;
  source: ModSourceId;
  target: ModTargetId;
  amount: number; // -100..100 (sign = polarity, magnitude = amount)
  on: boolean;
}

export type ModSourceId = 'lfo1' | 'lfo2' | 'step1' | 'step2';

export const SOURCES: { id: ModSourceId; label: string; color: string }[] = [
  { id: 'lfo1', label: 'LFO 1', color: '#22d3ee' },
  { id: 'lfo2', label: 'LFO 2', color: '#c084fc' },
  { id: 'step1', label: 'Step Morphose 1', color: '#f5c451' },
  { id: 'step2', label: 'Step Morphose 2', color: '#fb923c' },
];

export type ModTargetId =
  | 'xy.x'
  | 'xy.y'
  | 'in'
  | 'out'
  | 'lfo1.rate'
  | 'lfo1.phase'
  | 'lfo2.rate'
  | 'lfo2.phase'
  | `s${number}.${'drive' | 'tone' | 'mix' | 'bias' | 'level'}`;

export const SLOT_TARGET_FIELDS = ['drive', 'tone', 'mix', 'bias', 'level'] as const;

export interface TargetInfo {
  id: ModTargetId;
  label: string;
  group: string;
}

export function targetCatalog(slotAlgos: string[]): TargetInfo[] {
  const out: TargetInfo[] = [
    { id: 'xy.x', label: 'XY pad — X axis (filter cutoff)', group: 'XY pad' },
    { id: 'xy.y', label: 'XY pad — Y axis (resonance)', group: 'XY pad' },
    { id: 'in', label: 'Input gain', group: 'Master' },
    { id: 'out', label: 'Output gain', group: 'Master' },
    { id: 'lfo1.rate', label: 'LFO 1 — Rate (x-mod)', group: 'LFO cross-mod' },
    { id: 'lfo1.phase', label: 'LFO 1 — Phase (x-mod)', group: 'LFO cross-mod' },
    { id: 'lfo2.rate', label: 'LFO 2 — Rate (x-mod)', group: 'LFO cross-mod' },
    { id: 'lfo2.phase', label: 'LFO 2 — Phase (x-mod)', group: 'LFO cross-mod' },
  ];
  for (let s = 0; s < 3; s++) {
    const name = slotAlgos[s] ?? `Slot ${s + 1}`;
    for (const f of SLOT_TARGET_FIELDS) {
      out.push({ id: `s${s}.${f}`, label: `Slot ${s + 1} (${name}) — ${f[0].toUpperCase()}${f.slice(1)}`, group: 'Pedal slots' });
    }
  }
  return out;
}

export function targetLabel(id: string, catalog: TargetInfo[]): string {
  return catalog.find((t) => t.id === id)?.label ?? id;
}

export interface PedalSlotParams {
  algo: string;
  drive: number;
  tone: number;
  mix: number;
  bias: number;
  level: number;
  bypass: boolean;
}

export interface XyParams {
  x: number; // 0..1
  y: number; // 0..1
  filterOn: boolean;
}

export interface LabParams {
  chain: PedalSlotParams[];
  lfo1: LfoParams;
  lfo2: LfoParams;
  step1: StepParams;
  step2: StepParams;
  routes: Route[];
  xy: XyParams;
  master: { inGain: number; outGain: number }; // dB, -24..12
  bpm: number;
  syncSource: 'internal' | 'midi';
}

// ------------------------------------------------------------------ defaults

export function defaultCustomWave(kind: '1' | '2' = '1'): number[] {
  const out: number[] = [];
  for (let i = 0; i < 64; i++) {
    const p = i / 64;
    if (kind === '1') out.push(Math.sin(2 * Math.PI * p) * (0.65 + 0.35 * Math.sin(2 * Math.PI * 2 * p)));
    else out.push(Math.tanh(3 * Math.sin(2 * Math.PI * p + 0.6)) * (1 - 0.4 * Math.cos(2 * Math.PI * p)));
  }
  return out;
}

export function defaultSteps(index: 0 | 1): StepParams {
  const vals: number[] = [];
  for (let i = 0; i < 64; i++) {
    if (index === 0) {
      // triangle-ish ramp with a few accents
      const tri = 1 - Math.abs(((i % 16) / 16) * 2 - 1);
      vals.push(Math.round((0.15 + 0.8 * tri) * 100) / 100);
    } else {
      // pseudo-random deterministic pattern
      const r = Math.abs(Math.sin(i * 12.9898 + 4.1414) * 43758.5453) % 1;
      vals.push(Math.round((0.1 + 0.8 * r) * 100) / 100);
    }
  }
  return { length: 16, values: vals, smoothing: index === 0 ? 0.2 : 0.45, div: '1/16' };
}

export function defaultLfo(index: 0 | 1): LfoParams {
  return index === 0
    ? { wave: 'sine', custom: defaultCustomWave('1'), rateHz: 1.2, sync: 'off', depth: 0.8, phase: 0, smooth: 0.05 }
    : { wave: 'triangle', custom: defaultCustomWave('2'), rateHz: 0.66, sync: 'off', depth: 0.7, phase: 0.25, smooth: 0.1 };
}

export function defaultRoutes(): Route[] {
  return [
    { id: 'r1', source: 'lfo1', target: 's0.drive', amount: 35, on: true },
    { id: 'r2', source: 'step2', target: 'xy.y', amount: 45, on: true },
    { id: 'r3', source: 'step1', target: 'xy.x', amount: 40, on: true },
  ];
}

export function defaultLabParams(): LabParams {
  return {
    chain: [
      { algo: 'ts808', drive: 0.6, tone: 0.52, mix: 1, bias: 0.52, level: 0.72, bypass: false },
      { algo: 'rat', drive: 0.45, tone: 0.5, mix: 0.5, bias: 0.55, level: 0.68, bypass: false },
      { algo: 'sinefold', drive: 0.4, tone: 0.55, mix: 0.45, bias: 0.5, level: 0.7, bypass: true },
    ],
    lfo1: defaultLfo(0),
    lfo2: defaultLfo(1),
    step1: defaultSteps(0),
    step2: defaultSteps(1),
    routes: defaultRoutes(),
    xy: { x: 0.62, y: 0.32, filterOn: true },
    master: { inGain: 0, outGain: 0 },
    bpm: 126,
    syncSource: 'internal',
  };
}

// ------------------------------------------------------------------ helpers

export function makeRouteId(): string {
  return 'r' + Math.random().toString(36).slice(2, 8);
}

/** Deterministic-ish randomize helper (UI-side random is fine; worklet never randomizes). */
export function randomizeSteps(values: number[], length: number, onlyStep?: number): number[] {
  const out = values.slice();
  if (onlyStep != null) {
    out[onlyStep] = Math.round(Math.random() * 100) / 100;
    return out;
  }
  for (let i = 0; i < length; i++) out[i] = Math.round(Math.random() * 100) / 100;
  return out;
}

export function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Step value at position x in [0,1) with smoothing (0 = hard step, 1 = triangle interpolation). */
export function evalSteps(p: StepParams, x: number): number {
  const n = p.length;
  const pos = ((x % 1) + 1) % 1 * n;
  const i = Math.floor(pos);
  const frac = pos - i;
  const a = p.values[i] ?? 0;
  const b = p.values[(i + 1) % n] ?? 0;
  const tri = a + (b - a) * frac;
  return a + (tri - a) * clamp01(p.smoothing);
}

/** LFO value at phase x in [0,1), used for both UI previews and tests. */
export function evalLfo(p: LfoParams, x: number): number {
  const ph = ((x % 1) + 1) % 1;
  switch (p.wave) {
    case 'sine':
      return Math.sin(2 * Math.PI * ph);
    case 'triangle':
      return 4 * Math.abs(ph - 0.5) - 1;
    case 'sawUp':
      return 2 * ph - 1;
    case 'sawDown':
      return 1 - 2 * ph;
    case 'square':
      return ph < 0.5 ? 1 : -1;
    case 'random':
    case 'randomSmooth': {
      const idx = Math.floor(ph * 16);
      const r = Math.abs(Math.sin((idx + 3) * 12.9898) * 43758.5453) % 1;
      return r * 2 - 1;
    }
    case 'custom': {
      const n = p.custom.length;
      const pos = ph * n;
      const i = Math.floor(pos);
      const frac = pos - i;
      const a = p.custom[i % n] ?? 0;
      const b = p.custom[(i + 1) % n] ?? 0;
      return a + (b - a) * frac;
    }
    default:
      return 0;
  }
}

export function divToHz(div: string, bpm: number): number {
  return bpm / 60 / beatsForDiv(div);
}

export function cloneParams(p: LabParams): LabParams {
  return JSON.parse(JSON.stringify(p)) as LabParams;
}

/** Set a routing / MIDI CC target (normalised value 0..1). Used by the MIDI CC map. */
export function applyTargetValue(p: LabParams, target: string, v01: number): LabParams {
  const q = cloneParams(p);
  const v = clamp01(v01);
  if (target === 'xy.x') q.xy.x = v;
  else if (target === 'xy.y') q.xy.y = v;
  else if (target === 'in') q.master.inGain = -24 + v * 36;
  else if (target === 'out') q.master.outGain = -24 + v * 36;
  else {
    const m = /^s([0-2])\.(drive|tone|mix|bias|level)$/.exec(target);
    if (m) {
      const slot = parseInt(m[1], 10);
      const field = m[2] as 'drive' | 'tone' | 'mix' | 'bias' | 'level';
      q.chain[slot][field] = v;
    }
  }
  return q;
}
