'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import {
  LFO_WAVES,
  SOURCES,
  STEP_DIVS,
  SYNC_DIVS,
  clamp01,
  divToHz,
  evalLfo,
  evalSteps,
  makeRouteId,
  randomizeSteps,
  targetCatalog,
  targetLabel,
  type LabParams,
  type LfoParams,
  type LfoWave,
  type ModSourceId,
  type ModTargetId,
  type Route,
  type StepParams,
  type TargetInfo,
} from '@/lib/modulation';
import { pedalInfo } from '@/lib/pedals';
import type { TelemetryMod } from '@/lib/engine';
import { Slider, Toggle } from './ui';

export interface CcMap {
  id: string;
  cc: number;
  target: string;
}

interface Props {
  params: LabParams;
  update: (fn: (p: LabParams) => LabParams) => void;
  telemetry: TelemetryMod | null;
  ccMaps: CcMap[];
  setCcMaps: (fn: (prev: CcMap[]) => CcMap[]) => void;
  learnId: string | null;
  setLearnId: (id: string | null) => void;
  midiStatus: string;
  onEnableMidi: () => void;
}

function clone<T>(v: T): T {
  return JSON.parse(JSON.stringify(v)) as T;
}

function useCanvas(draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void, deps: unknown[]) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const drawRef = useRef(draw);
  drawRef.current = draw;
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const dpr = typeof window !== 'undefined' ? window.devicePixelRatio || 1 : 1;
    const rect = cv.getBoundingClientRect();
    const w = Math.max(1, Math.round(rect.width));
    const h = Math.max(1, Math.round(rect.height));
    if (cv.width !== w * dpr || cv.height !== h * dpr) {
      cv.width = w * dpr;
      cv.height = h * dpr;
    }
    const c = cv.getContext('2d');
    if (!c) return;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, w, h);
    drawRef.current(c, w, h);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return ref;
}

// ============================================================ LFO card

function LfoCard({
  index,
  params,
  update,
  telemetry,
}: {
  index: 0 | 1;
  params: LabParams;
  update: (fn: (p: LabParams) => LabParams) => void;
  telemetry: TelemetryMod | null;
}) {
  const key = index === 0 ? 'lfo1' : 'lfo2';
  const lfo = params[key];
  const color = index === 0 ? '#22d3ee' : '#c084fc';
  const phaseLive = index === 0 ? telemetry?.lfo1Phase ?? 0 : telemetry?.lfo2Phase ?? 0;
  const valueLive = index === 0 ? telemetry?.lfo1 ?? 0 : telemetry?.lfo2 ?? 0;
  const drawing = useRef(false);

  const setLfo = (patch: Partial<LfoParams>) => {
    update((p) => {
      const q = clone(p);
      q[key] = { ...q[key], ...patch };
      return q;
    });
  };

  const cv = useCanvas(
    (c, w, h) => {
      c.strokeStyle = 'rgba(255,255,255,0.06)';
      c.lineWidth = 1;
      for (let i = 1; i < 8; i++) {
        const x = (w * i) / 8;
        c.beginPath();
        c.moveTo(x, 0);
        c.lineTo(x, h);
        c.stroke();
      }
      c.beginPath();
      c.moveTo(0, h / 2);
      c.lineTo(w, h / 2);
      c.stroke();

      c.strokeStyle = color;
      c.lineWidth = 2;
      c.shadowColor = color;
      c.shadowBlur = 8;
      c.beginPath();
      const N = 400;
      for (let i = 0; i <= N; i++) {
        const ph = i / N;
        const v = evalLfo(lfo, ph) * clamp01(lfo.depth);
        const x = ph * w;
        const y = h / 2 - v * (h / 2 - 6);
        if (i === 0) c.moveTo(x, y);
        else c.lineTo(x, y);
      }
      c.stroke();
      c.shadowBlur = 0;

      if (lfo.wave === 'custom') {
        c.fillStyle = 'rgba(255,255,255,0.55)';
        const n = lfo.custom.length;
        for (let i = 0; i < n; i++) {
          c.beginPath();
          c.arc((i / n) * w, h / 2 - lfo.custom[i] * (h / 2 - 6), 1.6, 0, Math.PI * 2);
          c.fill();
        }
      }

      const px = clamp01(phaseLive) * w;
      c.strokeStyle = 'rgba(255,255,255,0.4)';
      c.setLineDash([3, 3]);
      c.beginPath();
      c.moveTo(px, 0);
      c.lineTo(px, h);
      c.stroke();
      c.setLineDash([]);
      const dotY = h / 2 - valueLive * (h / 2 - 6);
      c.fillStyle = '#ffffff';
      c.beginPath();
      c.arc(px, dotY, 4, 0, Math.PI * 2);
      c.fill();
    },
    [lfo, color, phaseLive, valueLive]
  );

  const drawFromEvent = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = clamp01((e.clientX - r.left) / r.width);
    const py = clamp01((e.clientY - r.top) / r.height);
    const idx = Math.min(lfo.custom.length - 1, Math.floor(px * lfo.custom.length));
    const val = Math.round((1 - 2 * py) * 100) / 100;
    update((p) => {
      const q = clone(p);
      const next = q[key].custom.slice();
      next[idx] = val;
      q[key].custom = next;
      return q;
    });
  };

  const syncHz = lfo.sync !== 'off' ? divToHz(lfo.sync, params.bpm) : lfo.rateHz;
  const xmodRoutes = params.routes.filter((r) => r.on && (r.target === `lfo${index + 1}.rate` || r.target === `lfo${index + 1}.phase`));

  return (
    <section className="panel lfo" style={{ ['--c' as string]: color }}>
      <div className="panel__head">
        <h3>
          <span className="dot" style={{ background: color }} /> LFO {index + 1}
        </h3>
        <span className="badge" style={{ borderColor: color, color }}>
          {syncHz.toFixed(2)} Hz
        </span>
      </div>

      <canvas
        ref={cv}
        className={`wave${lfo.wave === 'custom' ? ' is-drawable' : ''}`}
        height={120}
        onPointerDown={(e) => {
          if (lfo.wave !== 'custom') return;
          drawing.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          drawFromEvent(e);
        }}
        onPointerMove={(e) => {
          if (lfo.wave === 'custom' && drawing.current) drawFromEvent(e);
        }}
        onPointerUp={(e) => {
          drawing.current = false;
          try {
            e.currentTarget.releasePointerCapture(e.pointerId);
          } catch {
            /* ignore */
          }
        }}
      />
      {lfo.wave === 'custom' && <div className="hint hint--tight">Draw the waveform: drag across the canvas.</div>}

      <div className="grid-2">
        <label className="select">
          <span>Waveform</span>
          <select value={lfo.wave} onChange={(e) => setLfo({ wave: e.target.value as LfoWave })}>
            {LFO_WAVES.map((w) => (
              <option key={w.id} value={w.id}>
                {w.label}
              </option>
            ))}
          </select>
        </label>
        <label className="select">
          <span>Tempo sync</span>
          <select value={lfo.sync} onChange={(e) => setLfo({ sync: e.target.value })}>
            <option value="off">Free rate (Hz)</option>
            {SYNC_DIVS.map((d) => (
              <option key={d.id} value={d.id}>
                Sync {d.label}
              </option>
            ))}
          </select>
        </label>
      </div>

      {lfo.sync === 'off' ? (
        <Slider
          label="Rate"
          value={lfo.rateHz}
          min={0.05}
          max={10}
          step={0.01}
          onChange={(v) => setLfo({ rateHz: v })}
          format={(v) => `${v.toFixed(2)} Hz`}
          accent={color}
        />
      ) : (
        <Slider
          label={`Sync ${lfo.sync} @ ${params.bpm.toFixed(1)} BPM`}
          value={Math.round(syncHz * 100) / 100}
          min={0.01}
          max={30}
          step={0.01}
          onChange={(v) => setLfo({ sync: 'off', rateHz: Math.max(0.05, Math.min(10, v)) })}
          format={(v) => `${v.toFixed(2)} Hz`}
          accent={color}
          title="Drag to switch to free rate"
        />
      )}

      <div className="grid-2">
        <Slider
          label="Depth"
          value={Math.round(lfo.depth * 100)}
          min={0}
          max={100}
          onChange={(v) => setLfo({ depth: v / 100 })}
          format={(v) => `${Math.round(v)}%`}
          accent={color}
        />
        <Slider
          label="Phase"
          value={Math.round(lfo.phase * 100)}
          min={0}
          max={100}
          onChange={(v) => setLfo({ phase: v / 100 })}
          format={(v) => `${Math.round(v * 3.6)}°`}
          accent={color}
        />
      </div>
      <div className="grid-2">
        <Slider
          label="Smooth"
          value={Math.round(lfo.smooth * 100)}
          min={0}
          max={100}
          onChange={(v) => setLfo({ smooth: v / 100 })}
          format={(v) => `${Math.round(v)}%`}
          accent={color}
        />
        {lfo.wave === 'custom' ? (
          <button
            type="button"
            className="btn btn--small"
            onClick={() =>
              setLfo({
                custom: Array.from({ length: 64 }, () => Math.round((Math.random() * 2 - 1) * 100) / 100),
              })
            }
          >
            Randomize shape
          </button>
        ) : (
          <div className="xmod-info">
            {xmodRoutes.map((r) => (
              <span key={r.id} className="tag">
                x-mod {r.target.endsWith('.rate') ? 'rate' : 'phase'}: {SOURCES.find((s) => s.id === r.source)?.label}{' '}
                {r.amount > 0 ? '+' : ''}
                {r.amount}%
              </span>
            ))}
            {xmodRoutes.length === 0 && <span className="tag tag--muted">No rate/phase cross-mod yet</span>}
          </div>
        )}
      </div>
    </section>
  );
}

// ============================================================ Step Morphose editor

function drawStepEditor(
  c: CanvasRenderingContext2D,
  w: number,
  h: number,
  active: StepParams,
  ghost: StepParams,
  activeColor: string,
  ghostColor: string,
  playhead: number,
  selected: number,
  big: boolean
) {
  const padT = 10;
  const padB = 12;
  const plotH = h - padT - padB;

  c.strokeStyle = 'rgba(255,255,255,0.06)';
  c.lineWidth = 1;
  for (let g = 0; g <= 4; g++) {
    const y = padT + (plotH * g) / 4;
    c.beginPath();
    c.moveTo(0, y);
    c.lineTo(w, y);
    c.stroke();
  }

  const drawSeq = (sp: StepParams, color: string, alpha: number) => {
    const n = sp.length;
    const bw = w / n;
    for (let i = 0; i < n; i++) {
      const v = sp.values[i] ?? 0;
      const y = padT + plotH * (1 - v);
      c.fillStyle = color;
      c.globalAlpha = alpha * 0.34;
      c.fillRect(i * bw + Math.min(1.5, bw * 0.12), y, Math.max(1, bw - Math.min(3, bw * 0.24)), padT + plotH - y);
      c.globalAlpha = alpha;
      c.fillRect(i * bw + Math.min(1.5, bw * 0.12), padT, Math.max(1, bw - Math.min(3, bw * 0.24)), 2.5);
    }
    c.globalAlpha = alpha;
    c.strokeStyle = color;
    c.lineWidth = big ? 2.6 : 2;
    c.shadowColor = color;
    c.shadowBlur = alpha > 0.6 ? 8 : 0;
    c.beginPath();
    const N = 600;
    for (let i = 0; i <= N; i++) {
      const ph = i / N;
      const v = evalSteps(sp, ph);
      const x = ph * w;
      const y = padT + plotH * (1 - v);
      if (i === 0) c.moveTo(x, y);
      else c.lineTo(x, y);
    }
    c.stroke();
    c.shadowBlur = 0;
    c.globalAlpha = 1;
  };

  // ghost first: the other sequence, transparent, behind the active one
  drawSeq(ghost, ghostColor, 0.4);

  if (selected >= 0 && selected < active.length) {
    const n = active.length;
    c.fillStyle = 'rgba(255,255,255,0.07)';
    c.fillRect((selected / n) * w, 0, w / n, h);
  }

  drawSeq(active, activeColor, 1);

  const n = active.length;
  const bw = w / n;
  for (let i = 0; i < n; i++) {
    const v = active.values[i] ?? 0;
    const cx = i * bw + bw / 2;
    const cy = padT + plotH * (1 - v);
    c.fillStyle = '#ffffff';
    c.globalAlpha = selected === i ? 1 : 0.75;
    c.beginPath();
    c.arc(cx, cy, selected === i ? 4.5 : 3, 0, Math.PI * 2);
    c.fill();
    if (big && n <= 16) {
      c.fillStyle = 'rgba(255,255,255,0.55)';
      c.font = '10px ui-monospace, monospace';
      c.textAlign = 'center';
      c.fillText(v.toFixed(2), cx, h - 2);
    }
  }
  c.globalAlpha = 1;

  const px = clamp01(playhead) * w;
  c.strokeStyle = 'rgba(255,255,255,0.75)';
  c.lineWidth = 1.5;
  c.beginPath();
  c.moveTo(px, 0);
  c.lineTo(px, h);
  c.stroke();
}

function StepCanvas({
  active,
  ghost,
  activeColor,
  ghostColor,
  playhead,
  selected,
  onSelect,
  onEdit,
  big,
}: {
  active: StepParams;
  ghost: StepParams;
  activeColor: string;
  ghostColor: string;
  playhead: number;
  selected: number;
  onSelect: (i: number) => void;
  onEdit: (i: number, v: number) => void;
  big: boolean;
}) {
  const drawing = useRef(false);
  const cv = useCanvas(
    (c, w, h) => drawStepEditor(c, w, h, active, ghost, activeColor, ghostColor, playhead, selected, big),
    [active, ghost, activeColor, ghostColor, playhead, selected, big]
  );
  const editFromEvent = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = clamp01((e.clientX - r.left) / r.width);
    const y = clamp01((e.clientY - r.top - 10) / Math.max(1, r.height - 22));
    const idx = Math.min(active.length - 1, Math.floor(x * active.length));
    onSelect(idx);
    onEdit(idx, Math.round(clamp01(1 - y) * 100) / 100);
  };
  return (
    <canvas
      ref={cv}
      className={`steps${big ? ' steps--big' : ''}`}
      height={big ? 340 : 180}
      onPointerDown={(e) => {
        drawing.current = true;
        e.currentTarget.setPointerCapture(e.pointerId);
        editFromEvent(e);
      }}
      onPointerMove={(e) => {
        if (drawing.current) editFromEvent(e);
      }}
      onPointerUp={(e) => {
        drawing.current = false;
        try {
          e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
          /* ignore */
        }
      }}
      onPointerCancel={() => {
        drawing.current = false;
      }}
    />
  );
}

// ============================================================ Fullscreen overlapped editor

function MorphoseOverlay({
  params,
  update,
  telemetry,
  onClose,
}: {
  params: LabParams;
  update: (fn: (p: LabParams) => LabParams) => void;
  telemetry: TelemetryMod | null;
  onClose: () => void;
}) {
  const [active, setActive] = useState<0 | 1>(0);
  const [selected, setSelected] = useState(0);
  const keyA = active === 0 ? 'step1' : 'step2';
  const keyB = active === 0 ? 'step2' : 'step1';
  const a = params[keyA];
  const b = params[keyB];
  const colorA = active === 0 ? '#f5c451' : '#fb923c';
  const colorB = active === 0 ? '#fb923c' : '#f5c451';

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const setStep = (key: 'step1' | 'step2', patch: Partial<StepParams>) => {
    update((p) => {
      const q = clone(p);
      q[key] = { ...q[key], ...patch };
      return q;
    });
  };

  const controls = (key: 'step1' | 'step2', idx: 0 | 1, color: string) => {
    const sp = params[key];
    const sel = Math.min(selected, sp.length - 1);
    return (
      <div className={`overlay__ctrl${active === idx ? ' is-active' : ''}`} style={{ ['--c' as string]: color }}>
        <button type="button" className="btn btn--small" onClick={() => setActive(idx)} disabled={active === idx}>
          <span className="dot" style={{ background: color }} /> Step Morphose {idx + 1} {active === idx ? '(editing)' : '— edit'}
        </button>
        <div className="grid-2">
          <label className="select">
            <span>Length</span>
            <select value={sp.length} onChange={(e) => setStep(key, { length: parseInt(e.target.value, 10) })}>
              {[8, 16, 32, 64].map((l) => (
                <option key={l} value={l}>
                  {l} steps
                </option>
              ))}
            </select>
          </label>
          <label className="select">
            <span>Step rate</span>
            <select value={sp.div} onChange={(e) => setStep(key, { div: e.target.value })}>
              {STEP_DIVS.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
          </label>
        </div>
        <Slider
          label="Smoothing (steps → triangles)"
          value={Math.round(sp.smoothing * 100)}
          min={0}
          max={100}
          onChange={(v) => setStep(key, { smoothing: v / 100 })}
          format={(v) => `${Math.round(v)}%`}
          accent={color}
        />
        <div className="row row--wrap">
          <button type="button" className="btn btn--small" onClick={() => setStep(key, { values: randomizeSteps(sp.values, sp.length) })}>
            Randomize all
          </button>
          <button type="button" className="btn btn--small" onClick={() => setStep(key, { values: randomizeSteps(sp.values, sp.length, sel) })}>
            Randomize step {String(sel + 1).padStart(2, '0')}
          </button>
        </div>
        <Slider
          label={`Step ${String(sel + 1).padStart(2, '0')} value`}
          value={Math.round((sp.values[sel] ?? 0) * 100)}
          min={0}
          max={100}
          onChange={(v) => {
            const vals = sp.values.slice();
            vals[sel] = v / 100;
            setStep(key, { values: vals });
          }}
          format={(v) => (v / 100).toFixed(2)}
          accent={color}
        />
      </div>
    );
  };

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-label="Step Morphose overlapped editor">
      <div className="overlay__box">
        <header className="overlay__head">
          <div>
            <h2>Step Morphose — overlapped editor</h2>
            <p className="hint hint--tight">
              Both sequences are drawn on top of each other. Bright curve = active sequence, translucent = the other. Drag to edit the active
              sequence. Use the two cards below to change which one is being edited.
            </p>
          </div>
          <button type="button" className="btn btn--gold" onClick={onClose}>
            Close ✕
          </button>
        </header>
        <div className="overlay__canvas">
          <StepCanvas
            active={a}
            ghost={b}
            activeColor={colorA}
            ghostColor={colorB}
            playhead={clamp01(active === 0 ? telemetry?.step1Pos ?? 0 : telemetry?.step2Pos ?? 0)}
            selected={Math.min(selected, a.length - 1)}
            onSelect={setSelected}
            onEdit={(i, v) => {
              const vals = a.values.slice();
              vals[i] = v;
              setStep(keyA, { values: vals });
            }}
            big
          />
          <div className="overlay__legend">
            <span>
              <i style={{ background: colorA }} /> {active === 0 ? 'Step 1' : 'Step 2'} (active, {a.length} steps)
            </span>
            <span>
              <i style={{ background: colorB, opacity: 0.5 }} /> {active === 0 ? 'Step 2' : 'Step 1'} (overlay ghost, {b.length} steps)
            </span>
          </div>
        </div>
        <div className="overlay__controls">
          {controls('step1', 0, '#f5c451')}
          {controls('step2', 1, '#fb923c')}
        </div>
      </div>
    </div>
  );
}

// ============================================================ main tab

export default function ModulationTab({
  params,
  update,
  telemetry,
  ccMaps,
  setCcMaps,
  learnId,
  setLearnId,
  midiStatus,
  onEnableMidi,
}: Props) {
  const [morphActive, setMorphActive] = useState<0 | 1>(0);
  const [selectedStep, setSelectedStep] = useState(0);
  const [overlay, setOverlay] = useState(false);

  const activeKey = morphActive === 0 ? 'step1' : 'step2';
  const ghostKey = morphActive === 0 ? 'step2' : 'step1';
  const active = params[activeKey];
  const ghost = params[ghostKey];
  const activeColor = '#f5c451';
  const ghostColor = '#fb923c';

  const catalog: TargetInfo[] = useMemo(
    () => targetCatalog(params.chain.map((c) => pedalInfo(c.algo).name)),
    [params.chain]
  );
  const groups = useMemo(() => {
    const map = new Map<string, TargetInfo[]>();
    for (const t of catalog) {
      const arr = map.get(t.group) ?? [];
      arr.push(t);
      map.set(t.group, arr);
    }
    return Array.from(map.entries());
  }, [catalog]);

  const setStepField = useCallback(
    (patch: Partial<StepParams>) => {
      update((p) => {
        const q = clone(p);
        const k = morphActive === 0 ? 'step1' : 'step2';
        q[k] = { ...q[k], ...patch };
        return q;
      });
    },
    [morphActive, update]
  );

  const editStep = (i: number, v: number) => {
    const vals = active.values.slice();
    vals[i] = v;
    setStepField({ values: vals });
  };

  const setRoutes = (fn: (routes: Route[]) => Route[]) => {
    update((p) => {
      const q = clone(p);
      q.routes = fn(q.routes);
      return q;
    });
  };
  const patchRoute = (id: string, patch: Partial<Route>) =>
    setRoutes((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const addRoute = () => setRoutes((rs) => [...rs, { id: makeRouteId(), source: 'lfo1', target: 'xy.x', amount: 30, on: true }]);
  const removeRoute = (id: string) => setRoutes((rs) => rs.filter((r) => r.id !== id));

  const sel = Math.min(selectedStep, active.length - 1);
  const morphPlayhead = clamp01(morphActive === 0 ? telemetry?.step1Pos ?? 0 : telemetry?.step2Pos ?? 0);

  return (
    <div className="mod">
      <div className="mod__lfo">
        <LfoCard index={0} params={params} update={update} telemetry={telemetry} />
        <LfoCard index={1} params={params} update={update} telemetry={telemetry} />
      </div>

      <section className="panel morph" style={{ ['--c' as string]: activeColor }}>
        <div className="panel__head">
          <h3>
            <span className="dot" style={{ background: activeColor }} /> Step Morphose
          </h3>
          <div className="row row--wrap">
            <button type="button" className={`tabmini${morphActive === 0 ? ' is-on' : ''}`} onClick={() => setMorphActive(0)}>
              Step 1
            </button>
            <button type="button" className={`tabmini tabmini--2${morphActive === 1 ? ' is-on' : ''}`} onClick={() => setMorphActive(1)}>
              Step 2
            </button>
            <button type="button" className="btn btn--gold btn--small" onClick={() => setOverlay(true)}>
              ⤢ Expand overlapped editor
            </button>
          </div>
        </div>

        <StepCanvas
          active={active}
          ghost={ghost}
          activeColor={activeColor}
          ghostColor={ghostColor}
          playhead={morphPlayhead}
          selected={sel}
          onSelect={setSelectedStep}
          onEdit={editStep}
          big={false}
        />
        <div className="morph__legend">
          <span>
            <i style={{ background: activeColor }} /> Step {morphActive + 1}: {active.length} steps, {active.div} notes
          </span>
          <span>
            <i style={{ background: ghostColor, opacity: 0.45 }} /> Step {morphActive === 0 ? 2 : 1} ghost (transparent overlay)
          </span>
          <span className="morph__playhead">
            playhead: step {Math.min(active.length, Math.floor(morphPlayhead * active.length) + 1)}
          </span>
        </div>

        <div className="morph__controls">
          <div className="grid-2">
            <label className="select">
              <span>Sequence length</span>
              <select value={active.length} onChange={(e) => setStepField({ length: parseInt(e.target.value, 10) })}>
                {[8, 16, 32, 64].map((l) => (
                  <option key={l} value={l}>
                    {l} steps
                  </option>
                ))}
              </select>
            </label>
            <label className="select">
              <span>Step rate (sync)</span>
              <select value={active.div} onChange={(e) => setStepField({ div: e.target.value })}>
                {STEP_DIVS.map((d) => (
                  <option key={d} value={d}>
                    {d} notes
                  </option>
                ))}
              </select>
            </label>
          </div>
          <Slider
            label="Smoothing — hard steps → triangles"
            value={Math.round(active.smoothing * 100)}
            min={0}
            max={100}
            onChange={(v) => setStepField({ smoothing: v / 100 })}
            format={(v) => `${Math.round(v)}%`}
            accent={activeColor}
          />
          <div className="row row--wrap">
            <button
              type="button"
              className="btn btn--small"
              onClick={() => setStepField({ values: randomizeSteps(active.values, active.length) })}
            >
              🎲 Randomize sequence
            </button>
            <button
              type="button"
              className="btn btn--small"
              onClick={() => setStepField({ values: randomizeSteps(active.values, active.length, sel) })}
            >
              🎲 Randomize step {String(sel + 1).padStart(2, '0')}
            </button>
            <span className="hint hint--tight">
              Drag on the canvas to set steps. Step smooth blends each step toward a triangle between neighbours.
            </span>
          </div>
          <div className="grid-2">
            <Slider
              label={`Step ${String(sel + 1).padStart(2, '0')} value`}
              value={Math.round((active.values[sel] ?? 0) * 100)}
              min={0}
              max={100}
              onChange={(v) => editStep(sel, v / 100)}
              format={(v) => (v / 100).toFixed(2)}
              accent={activeColor}
            />
            <div className="xmod-info">
              <span className="tag tag--muted">
                {params.routes.filter((r) => r.on && r.source === (morphActive === 0 ? 'step1' : 'step2')).length} active routes from Step{' '}
                {morphActive + 1}
              </span>
            </div>
          </div>
        </div>
      </section>

      <section className="panel routing">
        <div className="panel__head">
          <h3>Modulation routing</h3>
          <div className="row">
            <span className="badge">{params.routes.filter((r) => r.on).length} active</span>
            <button type="button" className="btn btn--gold btn--small" onClick={addRoute}>
              + Add route
            </button>
          </div>
        </div>
        <p className="hint hint--tight">
          Any source can drive many targets. Both LFOs can hit the same target (their values sum). Amount is bipolar: negative = inverted
          polarity. LFO 1 / LFO 2 Rate &amp; Phase targets create cross-modulation between the two LFOs.
        </p>

        <div className="routes">
          <div className="routes__head">
            <span>Source</span>
            <span>Target</span>
            <span>Amount &amp; polarity</span>
            <span>Live</span>
            <span />
          </div>
          {params.routes.map((r) => {
            const srcInfo = SOURCES.find((s) => s.id === r.source) ?? SOURCES[0];
            const liveVal = telemetry
              ? r.source === 'lfo1'
                ? telemetry.lfo1
                : r.source === 'lfo2'
                  ? telemetry.lfo2
                  : r.source === 'step1'
                    ? telemetry.step1
                    : telemetry.step2
              : 0;
            const eff = liveVal * (r.amount / 100);
            const barW = Math.min(50, Math.abs(eff) * 50);
            return (
              <div className={`route${r.on ? '' : ' is-off'}`} key={r.id}>
                <label className="select select--compact">
                  <span className="sr-only">Source</span>
                  <span className="dot" style={{ background: srcInfo.color }} />
                  <select value={r.source} onChange={(e) => patchRoute(r.id, { source: e.target.value as ModSourceId })}>
                    {SOURCES.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="select select--compact">
                  <span className="sr-only">Target</span>
                  <select value={r.target} onChange={(e) => patchRoute(r.id, { target: e.target.value as ModTargetId })}>
                    {groups.map(([g, items]) => (
                      <optgroup key={g} label={g}>
                        {items.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.label}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </label>
                <div className="route__amt" style={{ ['--c' as string]: srcInfo.color }}>
                  <input
                    type="range"
                    min={-100}
                    max={100}
                    step={1}
                    value={r.amount}
                    onChange={(e) => patchRoute(r.id, { amount: parseInt(e.target.value, 10) })}
                    aria-label={`Amount for ${srcInfo.label} to ${targetLabel(r.target, catalog)}`}
                  />
                  <span className={`route__val${r.amount > 0 ? ' is-pos' : r.amount < 0 ? ' is-neg' : ''}`}>
                    {r.amount > 0 ? '+' : ''}
                    {r.amount}% {r.amount < 0 ? '▼ inv' : r.amount > 0 ? '▲' : ''}
                  </span>
                </div>
                <div className="route__live" title="Live modulated contribution">
                  <div className="route__live-track">
                    <span className="route__live-mid" />
                    <span
                      className="route__live-bar"
                      style={{
                        background: r.amount < 0 ? '#fb7185' : srcInfo.color,
                        left: eff >= 0 ? '50%' : `${50 - barW}%`,
                        width: `${barW}%`,
                      }}
                    />
                  </div>
                  <span className="route__live-val">{r.amount !== 0 ? (eff >= 0 ? '+' : '') + eff.toFixed(2) : '—'}</span>
                </div>
                <div className="row">
                  <Toggle
                    on={r.on}
                    accent={srcInfo.color}
                    onClick={() => patchRoute(r.id, { on: !r.on })}
                    title={r.on ? 'Route active' : 'Route off'}
                  >
                    {r.on ? 'On' : 'Off'}
                  </Toggle>
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => removeRoute(r.id)}
                    title="Remove route"
                    aria-label="Remove route"
                  >
                    ✕
                  </button>
                </div>
              </div>
            );
          })}
          {params.routes.length === 0 && <div className="empty">No routes yet. Press “+ Add route”.</div>}
        </div>

        <div className="quick">
          <span className="quick__label">Quick start:</span>
          <button
            type="button"
            className="btn btn--small"
            onClick={() =>
              setRoutes((rs) => [
                ...rs,
                { id: makeRouteId(), source: 'lfo1', target: 'lfo2.rate', amount: 30, on: true },
                { id: makeRouteId(), source: 'lfo2', target: 'lfo1.phase', amount: 25, on: true },
              ])
            }
          >
            LFO 1 → LFO 2 rate + LFO 2 → LFO 1 phase
          </button>
          <button
            type="button"
            className="btn btn--small"
            onClick={() =>
              setRoutes((rs) => [
                ...rs,
                { id: makeRouteId(), source: 'step1', target: 'xy.x', amount: 45, on: true },
                { id: makeRouteId(), source: 'step2', target: 'xy.y', amount: 45, on: true },
              ])
            }
          >
            Step 1 → XY X, Step 2 → XY Y
          </button>
          <button
            type="button"
            className="btn btn--small"
            onClick={() =>
              setRoutes((rs) => [
                ...rs,
                { id: makeRouteId(), source: 'lfo1', target: 's0.drive', amount: 30, on: true },
                { id: makeRouteId(), source: 'lfo2', target: 's0.drive', amount: 30, on: true },
              ])
            }
          >
            LFO 1 + LFO 2 → same target (Slot 1 Drive)
          </button>
        </div>
      </section>

      <section className="panel midi">
        <div className="panel__head">
          <h3>MIDI sync &amp; automation</h3>
          <div className="row">
            <span className="badge">{midiStatus === 'ready' ? 'MIDI connected' : `MIDI: ${midiStatus}`}</span>
            {midiStatus !== 'ready' && (
              <button type="button" className="btn btn--small" onClick={onEnableMidi}>
                Enable MIDI
              </button>
            )}
          </div>
        </div>
        <div className="midi__grid">
          <div>
            <h4>Clock sync</h4>
            <p className="hint hint--tight">
              Enable MIDI and start the clock in your DAW (Ableton Live, etc.). MIDI clock (24 ticks / beat) sets the BPM and switches synced
              LFOs and Step Morphose sequencers to the host tempo. Start / Continue resets the LFO and step phases.
            </p>
            <label className="select">
              <span>Clock source</span>
              <select
                value={params.syncSource}
                onChange={(e) => update((p) => ({ ...p, syncSource: e.target.value as 'internal' | 'midi' }))}
              >
                <option value="internal">Internal BPM</option>
                <option value="midi">MIDI clock (host)</option>
              </select>
            </label>
            <Slider
              label="Internal BPM"
              value={params.bpm}
              min={40}
              max={240}
              step={0.5}
              onChange={(v) => update((p) => ({ ...p, bpm: v, syncSource: 'internal' }))}
              format={(v) => `${v.toFixed(1)} BPM`}
              accent="#22d3ee"
            />
          </div>
          <div>
            <h4>CC automation map</h4>
            <p className="hint hint--tight">
              Record or draw automation on a MIDI CC in your DAW (e.g. CC 74). Press Learn, then move the knob in the DAW — the first incoming CC
              is bound — or type the CC number. Incoming CC values set the mapped target (0–127 → 0..1).
            </p>
            <div className="cc-list">
              {ccMaps.map((m) => (
                <div className="cc-row" key={m.id}>
                  <label className="select select--compact">
                    <span className="sr-only">Target</span>
                    <select
                      value={m.target}
                      onChange={(e) =>
                        setCcMaps((prev) => prev.map((x) => (x.id === m.id ? { ...x, target: e.target.value } : x)))
                      }
                    >
                      {groups.map(([g, items]) => (
                        <optgroup key={g} label={g}>
                          {items.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.label}
                            </option>
                          ))}
                        </optgroup>
                      ))}
                    </select>
                  </label>
                  <input
                    className="cc-num"
                    type="number"
                    min={0}
                    max={127}
                    value={m.cc}
                    onChange={(e) => {
                      const cc = Math.max(0, Math.min(127, parseInt(e.target.value, 10) || 0));
                      setCcMaps((prev) => prev.map((x) => (x.id === m.id ? { ...x, cc } : x)));
                    }}
                    aria-label="CC number"
                  />
                  <button
                    type="button"
                    className={`btn btn--small${learnId === m.id ? ' btn--gold' : ''}`}
                    onClick={() => setLearnId(learnId === m.id ? null : m.id)}
                    disabled={midiStatus !== 'ready'}
                    title={midiStatus !== 'ready' ? 'Enable MIDI first' : 'Learn the next incoming CC'}
                  >
                    {learnId === m.id ? 'Waiting for CC…' : 'Learn'}
                  </button>
                  <button
                    type="button"
                    className="icon-btn"
                    aria-label="Remove CC mapping"
                    onClick={() => setCcMaps((prev) => prev.filter((x) => x.id !== m.id))}
                  >
                    ✕
                  </button>
                </div>
              ))}
              <button
                type="button"
                className="btn btn--small"
                onClick={() =>
                  setCcMaps((prev) => [
                    ...prev,
                    { id: 'cc' + Math.random().toString(36).slice(2, 7), cc: 0, target: 's0.tone' },
                  ])
                }
              >
                + Add CC mapping
              </button>
            </div>
          </div>
        </div>
      </section>

      {overlay && <MorphoseOverlay params={params} update={update} telemetry={telemetry} onClose={() => setOverlay(false)} />}
    </div>
  );
}
