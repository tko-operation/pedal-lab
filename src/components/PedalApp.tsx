'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { applyTargetValue, cloneParams, defaultLabParams, type LabParams } from '@/lib/modulation';
import { PedalEngine, type EngineState, type TelemetryMod } from '@/lib/engine';
import PedalLab from './PedalLab';
import ModulationTab, { type CcMap } from './ModulationTab';

interface MidiInputLike {
  onmidimessage: ((e: { data: Uint8Array }) => void) | null;
}
interface MidiAccessLike {
  inputs: Map<string, MidiInputLike>;
  onstatechange: (() => void) | null;
}

export default function PedalApp() {
  const [params, setParams] = useState<LabParams>(() => defaultLabParams());
  const [tab, setTab] = useState<'pedal' | 'mod'>('pedal');
  const [selectedSlot, setSelectedSlot] = useState(0);
  const [telemetry, setTelemetry] = useState<TelemetryMod | null>(null);
  const [engineState, setEngineState] = useState<EngineState>({
    ready: false,
    playing: false,
    sourceKind: 'none',
    sourceName: '',
    sampleRate: 0,
  });
  const [midiStatus, setMidiStatus] = useState<'off' | 'ready' | 'denied' | 'unsupported'>('off');
  const [ccMaps, setCcMaps] = useState<CcMap[]>([
    { id: 'cc1', cc: 74, target: 's0.drive' },
    { id: 'cc2', cc: 71, target: 'xy.x' },
  ]);
  const [learnId, setLearnId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState('');

  const engineRef = useRef<PedalEngine | null>(null);
  const paramsRef = useRef(params);
  paramsRef.current = params;
  const ccMapsRef = useRef(ccMaps);
  ccMapsRef.current = ccMaps;
  const learnRef = useRef<string | null>(null);
  learnRef.current = learnId;
  const clockRef = useRef({ last: 0, sum: 0, count: 0, lastUpdate: 0 });

  // ---- load / persist ----
  useEffect(() => {
    try {
      const raw = localStorage.getItem('pedalLab.v1');
      if (raw) {
        const loaded = JSON.parse(raw) as Partial<LabParams>;
        if (loaded && Array.isArray(loaded.chain) && loaded.chain.length === 3) {
          setParams((prev) => ({ ...prev, ...loaded }));
        }
      }
    } catch {
      /* ignore corrupt storage */
    }
  }, []);
  useEffect(() => {
    const t = setTimeout(() => {
      try {
        localStorage.setItem('pedalLab.v1', JSON.stringify(params));
      } catch {
        /* storage full / disabled */
      }
    }, 300);
    return () => clearTimeout(t);
  }, [params]);

  const update = useCallback((fn: (p: LabParams) => LabParams) => setParams((prev) => fn(prev)), []);

  const getEngine = useCallback(() => {
    if (!engineRef.current) {
      const eng = new PedalEngine();
      eng.onTelemetry = (m) => setTelemetry(m);
      eng.onState = (s) => setEngineState(s);
      eng.setParams(paramsRef.current);
      engineRef.current = eng;
    }
    return engineRef.current;
  }, []);

  useEffect(() => {
    engineRef.current?.setParams(params);
  }, [params]);

  useEffect(
    () => () => {
      engineRef.current?.dispose();
    },
    []
  );

  // ---- transport ----
  const onDemo = async () => {
    setLoadError('');
    try {
      await getEngine().playDemo();
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Could not start audio');
    }
  };
  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setLoadError('');
    try {
      await getEngine().loadFile(file);
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Could not decode the file');
    }
  };
  const onMic = async () => {
    setLoadError('');
    try {
      await getEngine().enableMic();
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : 'Microphone permission denied');
    }
  };
  const onPlay = async () => {
    await getEngine().togglePlayback();
  };

  // ---- MIDI ----
  const handleMidi = useCallback((data: Uint8Array) => {
    if (!data || data.length < 1) return;
    const status = data[0] & 0xf0;
    if (data[0] === 0xf8) {
      // MIDI clock: 24 ticks per quarter note
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      const c = clockRef.current;
      if (c.last > 0) {
        const delta = now - c.last;
        if (delta > 1 && delta < 1000) {
          c.sum += delta;
          c.count += 1;
        }
      }
      c.last = now;
      if (c.count >= 24 && now - c.lastUpdate > 300) {
        const avg = c.sum / c.count;
        const bpm = Math.min(240, Math.max(40, 60000 / (avg * 24)));
        c.sum = 0;
        c.count = 0;
        c.lastUpdate = now;
        setParams((prev) => ({
          ...prev,
          syncSource: 'midi',
          bpm: Math.round(bpm * 10) / 10,
        }));
      }
      return;
    }
    if (data[0] === 0xfa || data[0] === 0xfb) {
      engineRef.current?.resetPhases();
      return;
    }
    if (status === 0xb0 && data.length >= 3) {
      const cc = data[1];
      const val = data[2] / 127;
      const learning = learnRef.current;
      if (learning) {
        learnRef.current = null;
        setLearnId(null);
        setCcMaps((prev) => prev.map((m) => (m.id === learning ? { ...m, cc } : m)));
        return;
      }
      const map = ccMapsRef.current.find((m) => m.cc === cc);
      if (map) setParams((prev) => applyTargetValue(prev, map.target, val));
    }
  }, []);

  const enableMidi = useCallback(async () => {
    const nav = navigator as unknown as { requestMIDIAccess?: () => Promise<MidiAccessLike> };
    if (!nav.requestMIDIAccess) {
      setMidiStatus('unsupported');
      return;
    }
    try {
      const access = await nav.requestMIDIAccess();
      const attach = () => {
        access.inputs.forEach((input) => {
          input.onmidimessage = (ev) => handleMidi(ev.data);
        });
      };
      attach();
      access.onstatechange = attach;
      setMidiStatus('ready');
    } catch {
      setMidiStatus('denied');
    }
  }, [handleMidi]);

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <div className="brand__mark">
            <svg viewBox="0 0 64 64" width="30" height="30" aria-hidden="true">
              <rect width="64" height="64" rx="14" fill="#15121d" />
              <path
                d="M8 40 C14 40 14 18 22 18 C30 18 30 46 38 46 C46 46 46 24 56 24"
                fill="none"
                stroke="#22d3ee"
                strokeWidth="4"
                strokeLinecap="round"
              />
              <circle cx="22" cy="18" r="3.4" fill="#c084fc" />
              <circle cx="38" cy="46" r="3.4" fill="#f5c451" />
            </svg>
          </div>
          <div>
            <div className="brand__name">PEDAL LAB</div>
            <div className="brand__sub">Anchor pedals · modulation laboratory</div>
          </div>
        </div>

        <div className="transport">
          <button type="button" className="btn btn--gold" onClick={onDemo}>
            ▶ Demo groove
          </button>
          <label className="btn">
            Open audio
            <input
              type="file"
              accept="audio/*"
              onChange={(e) => {
                void onFile(e.target.files?.[0]);
                e.currentTarget.value = '';
              }}
            />
          </label>
          <button type="button" className="btn" onClick={onMic}>
            Mic
          </button>
          <button type="button" className="btn" onClick={onPlay} disabled={engineState.sourceKind === 'none'}>
            {engineState.playing ? '❚❚ Pause' : '▶ Play'}
          </button>
          <span className="transport__status">
            {engineState.sourceKind === 'none'
              ? 'No source — pick Demo groove, a file or Mic'
              : `${engineState.sourceName}${engineState.sampleRate ? ` · ${Math.round(engineState.sampleRate)} Hz` : ''}`}
          </span>
        </div>

        <div className="topmeta">
          <div className="bpm">
            <span className="bpm__value">{params.bpm.toFixed(1)}</span>
            <span className="bpm__unit">BPM</span>
            <span className={`bpm__src${params.syncSource === 'midi' ? ' is-on' : ''}`}>
              {params.syncSource === 'midi' ? 'MIDI clock' : 'Internal'}
            </span>
          </div>
          <button type="button" className={`btn${midiStatus === 'ready' ? ' btn--on' : ''}`} onClick={() => void enableMidi()}>
            {midiStatus === 'ready' ? '● MIDI on' : midiStatus === 'off' ? 'Enable MIDI' : `MIDI ${midiStatus}`}
          </button>
        </div>
      </header>

      {loadError && <div className="error-bar">{loadError}</div>}

      <nav className="tabs">
        <button type="button" className={`tab${tab === 'pedal' ? ' is-on' : ''}`} onClick={() => setTab('pedal')}>
          Pedal Lab <span>anchor pedals · XY</span>
        </button>
        <button type="button" className={`tab${tab === 'mod' ? ' is-on' : ''}`} onClick={() => setTab('mod')}>
          Modulation <span>LFO 1/2 · Step Morphose · routing</span>
        </button>
      </nav>

      <main className="main">
        {tab === 'pedal' ? (
          <PedalLab
            params={params}
            update={update}
            selectedSlot={selectedSlot}
            setSelectedSlot={setSelectedSlot}
            telemetry={telemetry}
          />
        ) : (
          <ModulationTab
            params={params}
            update={update}
            telemetry={telemetry}
            ccMaps={ccMaps}
            setCcMaps={setCcMaps}
            learnId={learnId}
            setLearnId={setLearnId}
            midiStatus={midiStatus}
            onEnableMidi={() => void enableMidi()}
          />
        )}
      </main>

      <footer className="foot">
        Pedal Lab · {engineState.ready ? 'audio worklet ready' : 'audio starts on first transport press'} · 'Pedal Lab'
        reference voices are voiced after their classics; no trademarks are used to model exact circuits; 'all sound, no clones'.
        <span className="foot__hint">Tip: both LFOs can route to the same target — add two routes. Step Morphose 1/2 can drive XY X and Y separately.</span>
      </footer>
    </div>
  );
}
