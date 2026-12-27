// Pedal Lab anchor library: 51 drive / distortion / fuzz / saturation / folder / digital algorithms.
// The ids match the ALGO_DEFS table in public/worklet/pedal-worklet.js.

export type PedalCategory = 'Overdrive' | 'Distortion' | 'Fuzz' | 'Saturation & Tube' | 'Wavefolder' | 'Digital & Object';

export interface PedalInfo {
  id: string;
  name: string;
  category: PedalCategory;
  blurb: string;
  defaults: { drive: number; tone: number; mix: number; bias: number; level: number };
}

const d = (drive = 0.55, tone = 0.5, mix = 1, bias = 0.5, level = 0.7) => ({ drive, tone, mix, bias, level });

export const PEDALS: PedalInfo[] = [
  // ---------------- Overdrive ----------------
  { id: 'ts808', name: 'Tube Screamer TS808', category: 'Overdrive', blurb: 'Mid-focused soft clipping, bass cut before gain.', defaults: d(0.55, 0.5, 1, 0.52, 0.72) },
  { id: 'ts9', name: 'Tube Screamer TS9', category: 'Overdrive', blurb: 'The classic mid hump, slightly more open top.', defaults: d(0.58, 0.55, 1, 0.52, 0.72) },
  { id: 'ts7', name: 'Tube Screamer TS7', category: 'Overdrive', blurb: 'Hotter TS gain range, tighter lows.', defaults: d(0.68, 0.5, 1, 0.5, 0.7) },
  { id: 'klon', name: 'Klon Centaur', category: 'Overdrive', blurb: 'Parallel clean blend + upper-mid boost and diode clip.', defaults: d(0.5, 0.55, 0.65, 0.5, 0.75) },
  { id: 'bluesbreaker', name: 'Marshall Bluesbreaker', category: 'Overdrive', blurb: 'Transparent soft clip, gentler mids than a TS.', defaults: d(0.55, 0.55, 1, 0.5, 0.72) },
  { id: 'bd2', name: 'Boss BD-2 Blues Driver', category: 'Overdrive', blurb: 'Dynamic, amp-like discrete gain stage.', defaults: d(0.6, 0.5, 1, 0.52, 0.72) },
  { id: 'odr1', name: 'Nobels ODR-1', category: 'Overdrive', blurb: 'Wide-band overdrive with a Spectrum tone control.', defaults: d(0.55, 0.6, 1, 0.5, 0.72) },
  { id: 'timmy', name: 'Timmy / Jan Ray', category: 'Overdrive', blurb: 'Open overdrive with separate bass and treble cut.', defaults: d(0.55, 0.55, 1, 0.5, 0.72) },
  { id: 'dod250', name: 'DOD 250 / MXR Distortion+', category: 'Overdrive', blurb: 'Op-amp + clipping diodes, gritty classic.', defaults: d(0.62, 0.55, 1, 0.54, 0.7) },
  { id: 'electra_sho', name: 'Electra Distortion / SHO', category: 'Overdrive', blurb: 'Minimalist FET/BJT preamp drive.', defaults: d(0.6, 0.55, 1, 0.5, 0.75) },

  // ---------------- Distortion ----------------
  { id: 'rat', name: 'ProCo RAT / RAT2', category: 'Distortion', blurb: 'Hard clipping + inverted Filter lowpass.', defaults: d(0.68, 0.45, 1, 0.55, 0.68) },
  { id: 'ds1', name: 'Boss DS-1', category: 'Distortion', blurb: 'Sharp hard clipping with a natural mid scoop.', defaults: d(0.68, 0.5, 1, 0.55, 0.68) },
  { id: 'ds1w', name: 'Boss DS-1W Waza Craft', category: 'Distortion', blurb: 'DS-1 Standard/Custom voicing with better dynamics.', defaults: d(0.62, 0.55, 1, 0.52, 0.7) },
  { id: 'ds1x', name: 'Boss DS-1X', category: 'Distortion', blurb: 'MDP/DSP-style dynamic multi-band distortion.', defaults: d(0.65, 0.55, 1, 0.5, 0.7) },
  { id: 'hm2', name: 'Boss HM-2 Heavy Metal', category: 'Distortion', blurb: 'Chainsaw: two steep fixed EQ peaks.', defaults: d(0.8, 0.6, 1, 0.55, 0.62) },
  { id: 'mt2', name: 'Boss MT-2 Metal Zone', category: 'Distortion', blurb: 'Heavy gain + parametric mid EQ.', defaults: d(0.8, 0.55, 1, 0.55, 0.62) },
  { id: 'marshall_box', name: 'Marshall-in-a-Box (JFET)', category: 'Distortion', blurb: 'Preamp + power-amp style saturation.', defaults: d(0.65, 0.55, 1, 0.52, 0.7) },
  { id: 'mesa_friedman', name: 'Mesa / Friedman Amp-in-a-Box', category: 'Distortion', blurb: 'High-gain sag and compression profile.', defaults: d(0.75, 0.55, 1, 0.5, 0.65) },
  { id: 'hard_sym', name: 'Hard Clip (symmetrical)', category: 'Distortion', blurb: 'Steep threshold clip, rich odd harmonics.', defaults: d(0.65, 0.55, 1, 0.5, 0.68) },
  { id: 'hard_asym', name: 'Hard Clip (asymmetrical)', category: 'Distortion', blurb: 'Different +/- thresholds add even harmonics.', defaults: d(0.65, 0.55, 1, 0.62, 0.68) },
  { id: 'soft_feedback', name: 'Soft Clip (feedback diodes)', category: 'Distortion', blurb: 'Rounder knee and amp-like compression.', defaults: d(0.6, 0.55, 1, 0.52, 0.72) },
  { id: 'diode_ladder', name: 'Diode Ladder / Clipper', category: 'Distortion', blurb: 'Staged diode saturation (synth/pedal hybrid).', defaults: d(0.65, 0.5, 1, 0.55, 0.68) },

  // ---------------- Fuzz ----------------
  { id: 'fuzzface_ge', name: 'Fuzz Face (Ge)', category: 'Fuzz', blurb: 'Two-transistor impedance-sensitive germanium fuzz.', defaults: d(0.7, 0.45, 1, 0.45, 0.62) },
  { id: 'fuzzface_si', name: 'Fuzz Face (Si)', category: 'Fuzz', blurb: 'Brighter silicon Fuzz Face with more gain.', defaults: d(0.74, 0.55, 1, 0.5, 0.6) },
  { id: 'tonebender', name: 'Tone Bender Mk II', category: 'Fuzz', blurb: 'Three-transistor tight, sustaining fuzz.', defaults: d(0.74, 0.5, 1, 0.52, 0.6) },
  { id: 'bigmuff', name: 'Big Muff Pi', category: 'Fuzz', blurb: 'Four-stage wall of sound with a mid scoop.', defaults: d(0.7, 0.55, 1, 0.5, 0.65) },
  { id: 'octavia', name: 'Octavia', category: 'Fuzz', blurb: 'Upper-octave harmonic fuzz.', defaults: d(0.7, 0.55, 1, 0.55, 0.62) },
  { id: 'superfuzz', name: 'Superfuzz', category: 'Fuzz', blurb: 'Octave fuzz with a scooped tone.', defaults: d(0.72, 0.5, 1, 0.55, 0.62) },
  { id: 'foxx_tone', name: 'Foxx Tone Machine', category: 'Fuzz', blurb: 'Rich octave-up fuzz.', defaults: d(0.7, 0.55, 1, 0.55, 0.62) },
  { id: 'fuzz_tone', name: 'Maestro Fuzz-Tone FZ-1', category: 'Fuzz', blurb: 'Dry, thin 60s gated fuzz.', defaults: d(0.62, 0.6, 1, 0.35, 0.65) },
  { id: 'fuzz_factory', name: 'Z.Vex Fuzz Factory', category: 'Fuzz', blurb: 'Oscillating, bias-starved experimental fuzz.', defaults: d(0.75, 0.5, 1, 0.3, 0.55) },
  { id: 'fuzzrite', name: 'Mosrite Fuzzrite', category: 'Fuzz', blurb: 'Sharp, saw-like garage fuzz.', defaults: d(0.72, 0.6, 1, 0.55, 0.62) },
  { id: 'red_llama', name: 'Way Huge Red Llama (CMOS)', category: 'Fuzz', blurb: 'Logic-chip gritty drive.', defaults: d(0.68, 0.5, 1, 0.5, 0.68) },
  { id: 'harmonic_percolator', name: 'Harmonic Percolator', category: 'Fuzz', blurb: 'Hybrid transistor fuzz; bias shifts the harmonics.', defaults: d(0.68, 0.5, 1, 0.6, 0.65) },

  // ---------------- Saturation & Tube ----------------
  { id: 'transistor_sat', name: 'Transistor Saturation (BJT/JFET)', category: 'Saturation & Tube', blurb: 'Soft saturation + sag without a diode pair.', defaults: d(0.55, 0.55, 1, 0.52, 0.75) },
  { id: 'triode_tube', name: 'Tube / Triode Stage', category: 'Saturation & Tube', blurb: 'Warm tube response, Miller top, asymmetric bias.', defaults: d(0.55, 0.55, 1, 0.56, 0.75) },
  { id: 'tape_sat', name: 'Tape Saturation', category: 'Saturation & Tube', blurb: 'Hysteresis, soft headroom compression, tape bias.', defaults: d(0.55, 0.55, 1, 0.5, 0.78) },
  { id: 'transformer_sat', name: 'Transformer Saturation', category: 'Saturation & Tube', blurb: 'Core saturation with rounded lows.', defaults: d(0.55, 0.5, 1, 0.52, 0.78) },
  { id: 'console_sat', name: 'Console / Bus Saturator', category: 'Saturation & Tube', blurb: 'Subtle analog-channel harmonic glue.', defaults: d(0.45, 0.55, 1, 0.5, 0.8) },
  { id: 'gated_starved', name: 'Gated / Starved Bias Clip', category: 'Saturation & Tube', blurb: 'Low voltage sag, sputtering envelope distortion.', defaults: d(0.65, 0.5, 1, 0.35, 0.68) },

  // ---------------- Wavefolder ----------------
  { id: 'sinefold', name: 'Sinefold', category: 'Wavefolder', blurb: 'Soft, musical sine wave folding (West Coast style).', defaults: d(0.6, 0.55, 1, 0.5, 0.68) },
  { id: 'serge_folder', name: 'Triangle / Serge Wavefolder', category: 'Wavefolder', blurb: 'Multi-stage folder with metallic overtones.', defaults: d(0.62, 0.55, 1, 0.5, 0.65) },
  { id: 'buchla_folder', name: 'Lockhart / Buchla Folder', category: 'Wavefolder', blurb: 'Classic wavefolder, sensitive to drive and symmetry.', defaults: d(0.58, 0.5, 1, 0.5, 0.65) },
  { id: 'thru_zero_folder', name: 'Thru-Zero / Feedback Folder', category: 'Wavefolder', blurb: 'Feedback folder that reacts to modulation.', defaults: d(0.62, 0.55, 1, 0.55, 0.62) },

  // ---------------- Digital & Object ----------------
  { id: 'bitcrusher', name: 'Bitcrusher', category: 'Digital & Object', blurb: 'Amplitude quantisation: stepped bit depth.', defaults: d(0.5, 0.55, 1, 0.5, 0.68) },
  { id: 'sample_reducer', name: 'Sample Rate Reducer / S&H', category: 'Digital & Object', blurb: 'Aliasing sample-rate reduction and hold.', defaults: d(0.45, 0.55, 1, 0.5, 0.68) },
  { id: 'chebyshev', name: 'WaveShaper (Chebyshev)', category: 'Digital & Object', blurb: 'Direct harmonic weighting with a polynomial curve.', defaults: d(0.55, 0.55, 1, 0.5, 0.65) },
  { id: 'rectifier_full', name: 'Rectifier (Full-wave)', category: 'Digital & Object', blurb: 'Rectification doubles the frequency, octave grit.', defaults: d(0.55, 0.55, 1, 0.5, 0.68) },
  { id: 'rectifier_half', name: 'Rectifier (Half-wave)', category: 'Digital & Object', blurb: 'Half-wave rectification: buzzy, asymmetric.', defaults: d(0.55, 0.55, 1, 0.5, 0.68) },
  { id: 'multiband_clip', name: 'Spectral / Multiband Clip', category: 'Digital & Object', blurb: 'Per-band clipping with dynamic thresholds.', defaults: d(0.65, 0.5, 1, 0.5, 0.68) },
  { id: 'plasma_arc', name: 'Plasma / Arc Distortion', category: 'Digital & Object', blurb: 'Extreme electric-arc character, safely limited.', defaults: d(0.7, 0.5, 1, 0.5, 0.6) },
];

export const CATEGORIES: PedalCategory[] = ['Overdrive', 'Distortion', 'Fuzz', 'Saturation & Tube', 'Wavefolder', 'Digital & Object'];

export function pedalInfo(id: string): PedalInfo {
  return PEDALS.find((p) => p.id === id) ?? PEDALS[0];
}

export function defaultPedal(id = 'ts808'): { algo: string; drive: number; tone: number; mix: number; bias: number; level: number; bypass: boolean } {
  const info = pedalInfo(id);
  return { algo: id, ...info.defaults, bypass: false };
}
