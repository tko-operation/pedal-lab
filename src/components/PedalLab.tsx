'use client';

import { useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { CATEGORIES, PEDALS, defaultPedal, pedalInfo, type PedalCategory, type PedalInfo } from '@/lib/pedals';
import { SOURCES, clamp01, type LabParams, type PedalSlotParams } from '@/lib/modulation';
import type { TelemetryMod } from '@/lib/engine';
import { Slider, Toggle } from './ui';

interface Props {
  params: LabParams;
  update: (fn: (p: LabParams) => LabParams) => void;
  selectedSlot: number;
  setSelectedSlot: (i: number) => void;
  telemetry: TelemetryMod | null;
}

type Field = 'drive' | 'tone' | 'mix' | 'bias' | 'level';

const FIELDS: { key: Field; label: string }[] = [
  { key: 'drive', label: 'Drive' },
  { key: 'tone', label: 'Tone' },
  { key: 'mix', label: 'Mix' },
  { key: 'bias', label: 'Bias' },
  { key: 'level', label: 'Level' },
];

export default function PedalLab({ params, update, selectedSlot, setSelectedSlot, telemetry }: Props) {
  const [category, setCategory] = useState<PedalCategory | 'All'>('All');
  const [search, setSearch] = useState('');
  const padRef = useRef<HTMLDivElement | null>(null);
  const dragging = useRef(false);

  const setSlotField = (slotIdx: number, field: Field, v: number) => {
    update((p) => {
      const q = JSON.parse(JSON.stringify(p)) as LabParams;
      q.chain[slotIdx][field] = v;
      return q;
    });
  };
  const setSlotBypass = (slotIdx: number, bypass: boolean) => {
    update((p) => {
      const q = JSON.parse(JSON.stringify(p)) as LabParams;
      q.chain[slotIdx].bypass = bypass;
      return q;
    });
  };
  const loadPedal = (info: PedalInfo, slotIdx: number) => {
    update((p) => {
      const q = JSON.parse(JSON.stringify(p)) as LabParams;
      q.chain[slotIdx] = { ...defaultPedal(info.id), bypass: false };
      return q;
    });
    setSelectedSlot(slotIdx);
  };

  const list = useMemo(() => {
    const s = search.trim().toLowerCase();
    return PEDALS.filter(
      (p) =>
        (category === 'All' || p.category === category) &&
        (!s || p.name.toLowerCase().includes(s) || p.blurb.toLowerCase().includes(s))
    );
  }, [category, search]);

  const setXY = (x: number, y: number) => {
    update((p) => ({
      ...p,
      xy: { ...p.xy, x: Math.round(clamp01(x) * 100) / 100, y: Math.round(clamp01(y) * 100) / 100 },
    }));
  };
  const xyFromEvent = (e: ReactPointerEvent<HTMLDivElement>) => {
    const el = padRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setXY((e.clientX - r.left) / r.width, 1 - (e.clientY - r.top) / r.height);
  };

  const live = telemetry ?? { lfo1: 0, lfo2: 0, step1: 0, step2: 0, xyX: params.xy.x, xyY: params.xy.y };
  const modded = (slotIdx: number, field: Field): string[] => {
    const target = `s${slotIdx}.${field}`;
    const names: string[] = [];
    for (const r of params.routes) {
      if (r.on && r.target === target) {
        const s = SOURCES.find((x) => x.id === r.source);
        if (s) names.push(s.label);
      }
    }
    return names;
  };

  return (
    <div className="lab">
      <div className="lab__chain">
        <div className="sec-head">
          <h2>Anchor chain</h2>
          <span className="sec-head__hint">3 pedal slots · pick a slot, then load an algorithm from the library</span>
        </div>

        {params.chain.map((slot: PedalSlotParams, i: number) => {
          const info = pedalInfo(slot.algo);
          const routed = params.routes
            .filter((r) => r.on && r.target.startsWith(`s${i}.`))
            .map((r) => SOURCES.find((s) => s.id === r.source)?.color ?? '#f5c451');
          return (
            <section
              key={i}
              className={`slot${selectedSlot === i ? ' is-selected' : ''}${slot.bypass ? ' is-bypassed' : ''}`}
              onClick={() => setSelectedSlot(i)}
            >
              <header className="slot__head">
                <span className="slot__num">{String(i + 1).padStart(2, '0')}</span>
                <div className="slot__title">
                  <div className="slot__name">{info.name}</div>
                  <div className="slot__cat">{info.category}</div>
                </div>
                {routed.length > 0 && (
                  <span className="slot__mods" title="Modulation routed to this slot">
                    {routed.slice(0, 4).map((c, k) => (
                      <i key={k} style={{ background: c }} />
                    ))}
                  </span>
                )}
                <Toggle
                  on={!slot.bypass}
                  accent="#f5c451"
                  title={slot.bypass ? 'Bypassed' : 'Active'}
                  onClick={() => setSlotBypass(i, !slot.bypass)}
                >
                  {slot.bypass ? 'Bypassed' : 'Active'}
                </Toggle>
              </header>

              <div className="slot__params">
                {FIELDS.map((f) => {
                  const mods = modded(i, f.key);
                  return (
                    <Slider
                      key={f.key}
                      label={
                        <>
                          {f.label}
                          {mods.length > 0 && (
                            <span className="slider__mods" title={`Modulated by ${mods.join(', ')}`}>
                              {mods.map((m, k) => (
                                <i key={k} style={{ background: SOURCES.find((s) => s.label === m)?.color }} />
                              ))}
                            </span>
                          )}
                        </>
                      }
                      value={Math.round(slot[f.key] * 100)}
                      min={0}
                      max={100}
                      onChange={(v) => setSlotField(i, f.key, v / 100)}
                      format={(v) => `${Math.round(v)}%`}
                      accent="#f5c451"
                    />
                  );
                })}
              </div>
            </section>
          );
        })}

        <div className="panel master">
          <div className="panel__head">
            <h3>Master</h3>
          </div>
          <div className="grid-2">
            <Slider
              label="Input gain"
              value={params.master.inGain}
              min={-24}
              max={12}
              step={0.5}
              onChange={(v) => update((p) => ({ ...p, master: { ...p.master, inGain: v } }))}
              format={(v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`}
              accent="#22d3ee"
            />
            <Slider
              label="Output gain"
              value={params.master.outGain}
              min={-24}
              max={12}
              step={0.5}
              onChange={(v) => update((p) => ({ ...p, master: { ...p.master, outGain: v } }))}
              format={(v) => `${v > 0 ? '+' : ''}${v.toFixed(1)} dB`}
              accent="#22d3ee"
            />
          </div>
          <div className="live-mods">
            {SOURCES.map((s, k) => {
              const v = k === 0 ? live.lfo1 : k === 1 ? live.lfo2 : k === 2 ? live.step1 : live.step2;
              const w = Math.min(50, Math.abs(v) * 50);
              return (
                <div className="live-mod" key={s.id}>
                  <span className="live-mod__label" style={{ color: s.color }}>
                    {s.label}
                  </span>
                  <div className="live-mod__track">
                    <span className="live-mod__mid" />
                    <span
                      className="live-mod__bar"
                      style={{ background: s.color, left: v >= 0 ? '50%' : `${50 - w}%`, width: `${w}%` }}
                    />
                  </div>
                  <span className="live-mod__val">
                    {v >= 0 ? '+' : ''}
                    {v.toFixed(2)}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <div className="lab__side">
        <div className="panel xy-panel">
          <div className="panel__head">
            <h3>XY pad</h3>
            <Toggle
              on={params.xy.filterOn}
              accent="#22d3ee"
              title="XY filter: X = cutoff, Y = resonance"
              onClick={() => update((p) => ({ ...p, xy: { ...p.xy, filterOn: !p.xy.filterOn } }))}
            >
              {params.xy.filterOn ? 'XY filter on' : 'XY filter off'}
            </Toggle>
          </div>
          <div
            className="xy-pad"
            ref={padRef}
            onPointerDown={(e) => {
              dragging.current = true;
              e.currentTarget.setPointerCapture(e.pointerId);
              xyFromEvent(e);
            }}
            onPointerMove={(e) => {
              if (dragging.current) xyFromEvent(e);
            }}
            onPointerUp={(e) => {
              dragging.current = false;
              try {
                e.currentTarget.releasePointerCapture(e.pointerId);
              } catch {
                /* ignore */
              }
            }}
            onPointerCancel={() => {
              dragging.current = false;
            }}
          >
            <span className="xy-pad__axis xy-pad__axis--x">X · filter cutoff</span>
            <span className="xy-pad__axis xy-pad__axis--y">Y · resonance</span>
            <span className="xy-pad__cross xy-pad__cross--v" style={{ left: `${params.xy.x * 100}%` }} />
            <span className="xy-pad__cross xy-pad__cross--h" style={{ top: `${(1 - params.xy.y) * 100}%` }} />
            <span
              className="xy-pad__base"
              style={{ left: `${params.xy.x * 100}%`, top: `${(1 - params.xy.y) * 100}%` }}
              title="Base position"
            />
            <span
              className="xy-pad__live"
              style={{ left: `${clamp01(live.xyX) * 100}%`, top: `${(1 - clamp01(live.xyY)) * 100}%` }}
              title="Live position (base + modulation)"
            />
          </div>
          <div className="grid-2">
            <Slider
              label="X (base)"
              value={Math.round(params.xy.x * 100)}
              min={0}
              max={100}
              onChange={(v) => setXY(v / 100, params.xy.y)}
              format={(v) => `${Math.round(v)}%`}
              accent="#22d3ee"
            />
            <Slider
              label="Y (base)"
              value={Math.round(params.xy.y * 100)}
              min={0}
              max={100}
              onChange={(v) => setXY(params.xy.x, v / 100)}
              format={(v) => `${Math.round(v)}%`}
              accent="#c084fc"
            />
          </div>
          <p className="hint">
            Route LFO 1, LFO 2, Step Morphose 1 and/or Step Morphose 2 to <b>XY X</b> and <b>XY Y</b> in the Modulation tab. Step Morphose 1 → X
            and Step Morphose 2 → Y is the classic 2D setup.
          </p>
        </div>

        <div className="panel library">
          <div className="panel__head">
            <h3>Anchor library</h3>
            <span className="badge">{PEDALS.length} algorithms</span>
          </div>
          <div className="library__tools">
            <div className="chips">
              {(['All', ...CATEGORIES] as (PedalCategory | 'All')[]).map((c) => (
                <button
                  type="button"
                  key={c}
                  className={`chip${category === c ? ' chip--on' : ''}`}
                  onClick={() => setCategory(c)}
                >
                  {c}
                </button>
              ))}
            </div>
            <input
              className="search"
              placeholder="Search pedals…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              aria-label="Search pedals"
            />
          </div>
          <div className="library__list">
            {list.map((p) => {
              const active = params.chain[selectedSlot]?.algo === p.id;
              return (
                <button
                  type="button"
                  key={p.id}
                  className={`pedal-row${active ? ' is-active' : ''}`}
                  onClick={() => loadPedal(p, selectedSlot)}
                  title={`Load into slot ${selectedSlot + 1}`}
                >
                  <span className="pedal-row__dot" data-cat={p.category} />
                  <span className="pedal-row__text">
                    <span className="pedal-row__name">{p.name}</span>
                    <span className="pedal-row__blurb">{p.blurb}</span>
                  </span>
                  <span className="pedal-row__cat">{p.category}</span>
                </button>
              );
            })}
            {list.length === 0 && <div className="empty">No algorithm matches “{search}”.</div>}
          </div>
          <p className="hint">Click loads the pedal into slot {selectedSlot + 1} with its own starting values for Drive / Tone / Mix / Bias / Level.</p>
        </div>
      </div>
    </div>
  );
}
