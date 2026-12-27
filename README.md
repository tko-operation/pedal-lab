# Pedal Lab — Anchor Pedals & Modulation Laboratory

Pedal Lab is a web effects laboratory: **51 drive / distortion / fuzz / saturation / wavefolder / digital algorithms** in a 3-slot stereo chain, an **XY filter pad**, and a full **Modulation** tab with **LFO 1**, **LFO 2**, two **Step Morphose** sequencers and a flexible **Modulation Routing** matrix.

The complete DSP runs in a real-time `AudioWorkletProcessor` (plain JS, deterministic, pre-allocated, no allocations in `process()`). The UI is a Next.js app and deploys to Vercel.

## Live

- Live app: **https://pedal-lab-omega.vercel.app**
- Source: **https://github.com/tko-operation/pedal-lab**

Press **▶ Demo groove**, then open the **Modulation** tab to try LFO 1/2, the two Step Morphose editors (including **Expand overlapped editor**) and the routing matrix.

## Quick start

```bash
npm install
npm run dev        # http://localhost:3000
npm run build      # production build
npm run typecheck  # tsc --noEmit
npm run test:dsp   # headless AudioWorklet DSP tests (Node vm, no browser)
```

Requirements: Node 20+.

## What is in the app

### Pedal Lab tab (anchor pedals)

- **3-slot stereo chain** (`Input gain → slot 1 → slot 2 → slot 3 → XY filter → Output gain`). Click a slot to select it, then click a pedal in the library to load it. Each slot: **Drive, Tone, Mix, Bias, Level, Active/Bypass**.
- **XY pad**: drag to set X (filter cutoff, 150 Hz → ~13 kHz) and Y (resonance). The XY filter can be toggled on/off. A second dot shows the live modulated position.
- **Anchor library (51 algorithms)** grouped by category, with search. Each has its own starting Drive / Tone / Mix / Bias / Level:

| Category | Algorithms |
|---|---|
| Overdrive | Tube Screamer TS808 / TS9 / TS7, Klon Centaur, Marshall Bluesbreaker, Boss BD-2, Nobels ODR-1, Timmy / Jan Ray, DOD 250 / MXR Distortion+, Electra Distortion / SHO |
| Distortion | ProCo RAT / RAT2, Boss DS-1, DS-1W, DS-1X, HM-2, MT-2, Marshall-in-a-Box, Mesa / Friedman Amp-in-a-Box, Hard Clip (sym), Hard Clip (asym), Soft Clip (feedback diodes), Diode Ladder |
| Fuzz | Fuzz Face (Ge), Fuzz Face (Si), Tone Bender Mk II, Big Muff Pi, Octavia, Superfuzz, Foxx Tone Machine, Maestro Fuzz-Tone FZ-1, Z.Vex Fuzz Factory, Mosrite Fuzzrite, Way Huge Red Llama, Harmonic Percolator |
| Saturation & Tube | Transistor Saturation, Tube / Triode Stage, Tape Saturation, Transformer Saturation, Console / Bus Saturator, Gated / Starved Bias Clip |
| Wavefolder | Sinefold, Triangle / Serge Wavefolder, Lockhart / Buchla Folder, Thru-Zero / Feedback Folder |
| Digital & Object | Bitcrusher, Sample Rate Reducer / S&H, WaveShaper (Chebyshev), Rectifier (full-wave), Rectifier (half-wave), Spectral / Multiband Clip, Plasma / Arc Distortion |

All algorithms share a pre-emphasis (bass cut / mid hump / mid scoop), a native shaper and a post tone low-pass; special shapes implement their own physics (gated/starved fuzz, octave rectifier fuzz, feedback folding, hysteresis tape, quantiser, sample-hold, 3-band clip, etc.). Output is always bounded and finite.

### Modulation tab

- **LFO 1 (cyan)** and **LFO 2 (violet)** — independent LFOs: waveform (sine, triangle, saw up, saw down, square, random S&H, random smooth, **custom drawn**), rate (free Hz or **tempo sync** 4/1 … 1/16T), depth, phase, smooth smoothing. In **Custom** mode you draw the waveform directly on the canvas (64 points).
- **Step Morphose 1 & 2 (gold / orange)** — two 16-step sequencers. Features:
  - **Step 1 / Step 2 selector** with the other sequence drawn as a **transparent ghost** behind it for overlapped programming;
  - **sequence length 8 / 16 / 32 / 64** steps and synced step rate (1/4, 1/8, 1/16, 1/32 notes);
  - **Randomize sequence** and **Randomize selected step**;
  - **Smoothing** slider that morphs hard steps toward triangles between neighbours;
  - **Expand overlapped editor**: fullscreen view where both sequences are drawn on top of each other, with controls for both side by side.
- **Modulation Routing** (bottom of the tab) — every source can have **many targets**. A route = Source × Target × Amount (−100 … +100 %, negative = inverted polarity) × On/Off, plus a live bar showing the current contribution.
  - **Both LFOs can drive the same target at the same time** — their contributions sum.
  - **Step Morphose 1 can drive XY X and Step Morphose 2 can drive XY Y** (independent axes).
  - Targets: XY X, XY Y, Input gain, Output gain, **LFO 1/2 Rate and Phase** (cross-modulation), and per slot: Drive, Tone, Mix, Bias, Level.
  - **LFO cross-modulation**: route LFO 1 → LFO 2 Rate and/or LFO 2 → LFO 1 Phase to get complex evolving patterns without a third LFO. Rate is modulated exponentially (±2 octaves at 100 %), phase is offset additively.
  - Quick-start buttons: LFO 1 → LFO 2 rate + LFO 2 → LFO 1 phase; Step 1 → XY X, Step 2 → XY Y; LFO 1 + LFO 2 → same target.
- **MIDI sync & automation**:
  - **MIDI clock** (24 ticks / beat) sets the BPM and switches synced LFOs and Step Morphose to host tempo; Start / Continue resets LFO & step phases. Enable with the **Enable MIDI** button (Web MIDI, Chrome/Edge/Firefox).
  - **CC automation map**: bind any target to a MIDI CC (type the number or press **Learn** and move the knob in the DAW). Incoming CC 0–127 sets the target value. In Ableton Live, record or draw automation on a MIDI CC lane to the Pedal Lab track; use MIDI clock for tempo sync.
  - Internal BPM 40–240 is available when no host clock is connected.

### Input

**Demo groove** (built-in 4-bar 126 BPM mix), **Open audio** (decode any file the browser supports) or **Mic / line input**. Loops continuously.

## Architecture

```
app/
  layout.tsx, page.tsx, globals.css, icon.svg
public/worklet/
  pedal-worklet.js        Pedal DSP core: 51 algorithms, modulation engine (LFO 1/2, Step Morphose 1/2,
                          routing, cross-mod), XY state-variable filter, 16-sample control tick,
                          telemetry (20 Hz), deterministic, bounded output
src/
  lib/
    pedals.ts             Anchor library metadata (51 algorithms, defaults, categories)
    modulation.ts         Types, defaults, target catalog, LFO/step evaluators, randomize helpers, CC apply
    engine.ts             AudioContext / worklet node / transport / telemetry
    demoTrack.ts          Deterministic demo groove generator
  components/
    PedalApp.tsx          State owner, transport, MIDI (clock + CC learn), tabs, persistence
    PedalLab.tsx          Slot chain, anchor library, XY pad, master + live modulation meters
    ModulationTab.tsx     LFO cards (waveform drawing), Step Morphose editor + overlapped overlay,
                          routing matrix, MIDI clock + CC map
    ui.tsx                Slider, Toggle
tests/dsp-test.mjs        Headless worklet tests (Node vm sandbox)
```

### Signal chain (worklet)

```
Input gain (mod) → Slot 1 → Slot 2 → Slot 3 → XY filter (cutoff=X, resonance=Y) → Output gain (mod)
                                ▲
Modulation engine (control tick every 16 samples):
  LFO 1 (phase/rate, custom wave, x-mod)      Step Morphose 1 (8–64 steps, smoothed)
  LFO 2 (phase/rate, custom wave, x-mod)      Step Morphose 2 (8–64 steps, smoothed)
        └────────── routes: source × amount → target (sum of all routes) ──────────┘
```

Modulation values: LFO output = waveform ∈ [−1, 1] × depth; Step Morphose output = 2 × stepValue − 1 (0.5 = no modulation). Target delta = Σ(source × amount / 100); targets are clamped to their valid range. XY cutoff = 150 Hz × 2^(6.4·X) and resonance Q = 0.7 + 7.5·Y.

## Tests

`npm run test:dsp` loads the worklet in a Node `vm` sandbox and checks:

- 51 algorithms exist; **every algorithm** is finite, bounded (≤ 1.5), audible and adds harmonic content;
- bypassed slots are bit-exact passthrough; slot Mix 0 equals dry;
- hard clipping and sine folding gain harmonic content with Drive; full-wave rectifier doubles the frequency (400 Hz dominates 200 Hz);
- bitcrusher quantises (7 distinct levels at high drive); sample-rate reducer holds samples;
- LFO amplitude/depth, rate, tempo sync (1/4 @ 120 vs 240 BPM), deterministic output;
- routing: two LFOs summing on one target, negative amount inverts polarity, routing to a slot parameter changes the audio;
- LFO cross-modulation (LFO 1 → LFO 2 rate) changes LFO 2 cycle count;
- Step Morphose: BPM-synced advance, hard steps = 2 levels vs smoothed = intermediate values, 8-step wrap;
- XY filter: low X cuts highs, high X passes them, resonant Y stays bounded;
- telemetry message shape.

## Known limits

- This is a web edition: "Ableton Live automation" is supported through **MIDI CC automation (with Learn) and MIDI clock**; there is no VST3/AU plugin yet. A native JUCE wrapper (APVTS + pluginval) is the next step.
- The pedal voicings are original digital approximations "after" each classic — they use the well-known control set (Drive/Tone/Mix/Bias/Level) and character, not circuit-accurate models or trademarks.
- No 8×/16× oversampling inside the worklet; output safety limiter (`tanh(l·0.7)·1.3`) keeps everything bounded.
- Mobile Safari does not expose Web MIDI; MIDI features need Chrome / Edge / Firefox (desktop).
- XY filter only affects audio when **XY filter on**; XY routing still moves the live dot.

## Deploy

Vercel-ready (zero config):

```bash
vercel        # preview
vercel --prod # production
```

## Licence

MIT
