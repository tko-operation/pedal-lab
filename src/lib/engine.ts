import type { LabParams } from './modulation';
import { generateDemoTrack } from './demoTrack';

export type SourceKind = 'none' | 'file' | 'demo' | 'mic';

export interface TelemetryMod {
  lfo1: number;
  lfo2: number;
  step1: number;
  step2: number;
  lfo1Phase: number;
  lfo2Phase: number;
  step1Pos: number;
  step2Pos: number;
  xyX: number;
  xyY: number;
}

export interface EngineState {
  ready: boolean;
  playing: boolean;
  sourceKind: SourceKind;
  sourceName: string;
  sampleRate: number;
}

export class PedalEngine {
  ctx: AudioContext | null = null;
  node: AudioWorkletNode | null = null;
  params: LabParams | null = null;
  kind: SourceKind = 'none';
  sourceName = '';
  playing = false;

  onTelemetry: ((m: TelemetryMod) => void) | null = null;
  onState: ((s: EngineState) => void) | null = null;

  private initPromise: Promise<void> | null = null;
  private bufferSrc: AudioBufferSourceNode | null = null;
  private micNode: MediaStreamAudioSourceNode | null = null;
  private micStream: MediaStream | null = null;
  private demoBuffer: AudioBuffer | null = null;

  state(): EngineState {
    return {
      ready: !!this.ctx,
      playing: this.playing,
      sourceKind: this.kind,
      sourceName: this.sourceName,
      sampleRate: this.ctx ? this.ctx.sampleRate : 0,
    };
  }

  private emit() {
    this.onState?.(this.state());
  }

  async init(): Promise<void> {
    if (this.ctx) return;
    if (this.initPromise) return this.initPromise;
    this.initPromise = (async () => {
      const Ctor: typeof AudioContext =
        window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new Ctor({ latencyHint: 'interactive' });
      await ctx.audioWorklet.addModule('/worklet/pedal-worklet.js');
      const node = new AudioWorkletNode(ctx, 'pedal-lab-processor', {
        numberOfInputs: 1,
        numberOfOutputs: 1,
        outputChannelCount: [2],
        channelCount: 2,
        channelCountMode: 'explicit',
        channelInterpretation: 'speakers',
      });
      node.port.onmessage = (ev: MessageEvent) => {
        const d = ev.data;
        if (d && d.type === 'telemetry' && this.onTelemetry) this.onTelemetry(d.mod as TelemetryMod);
      };
      node.connect(ctx.destination);
      this.ctx = ctx;
      this.node = node;
      if (this.params) node.port.postMessage({ type: 'params', params: this.params });
      this.emit();
    })();
    return this.initPromise;
  }

  setParams(p: LabParams) {
    this.params = p;
    if (this.node) this.node.port.postMessage({ type: 'params', params: p });
  }

  resetPhases() {
    if (this.node) this.node.port.postMessage({ type: 'resetPhases' });
  }

  private stopSources() {
    if (this.bufferSrc) {
      try {
        this.bufferSrc.stop();
      } catch {
        /* not started */
      }
      this.bufferSrc.disconnect();
      this.bufferSrc = null;
    }
    if (this.micNode) {
      this.micNode.disconnect();
      this.micNode = null;
    }
    if (this.micStream) {
      this.micStream.getTracks().forEach((t) => t.stop());
      this.micStream = null;
    }
  }

  private async startBuffer(buffer: AudioBuffer, name: string, kind: 'file' | 'demo') {
    await this.init();
    const ctx = this.ctx!;
    this.stopSources();
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.connect(this.node!);
    await ctx.resume();
    src.start();
    this.bufferSrc = src;
    this.kind = kind;
    this.sourceName = name;
    this.playing = true;
    this.emit();
  }

  async playDemo() {
    await this.init();
    const ctx = this.ctx!;
    if (!this.demoBuffer) this.demoBuffer = generateDemoTrack(ctx.sampleRate).build(ctx);
    await this.startBuffer(this.demoBuffer, 'Demo groove (126 BPM, 4 bars)', 'demo');
  }

  async loadFile(file: File) {
    await this.init();
    const ctx = this.ctx!;
    const data = await file.arrayBuffer();
    const buf = await ctx.decodeAudioData(data);
    await this.startBuffer(buf, file.name, 'file');
  }

  async enableMic() {
    await this.init();
    const ctx = this.ctx!;
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    this.stopSources();
    const src = ctx.createMediaStreamSource(stream);
    src.connect(this.node!);
    await ctx.resume();
    this.micStream = stream;
    this.micNode = src;
    this.kind = 'mic';
    this.sourceName = 'Microphone / line in';
    this.playing = true;
    this.emit();
  }

  async togglePlayback() {
    if (!this.ctx || this.kind === 'none') return;
    if (this.ctx.state === 'running') await this.ctx.suspend();
    else await this.ctx.resume();
    this.playing = this.ctx.state === 'running';
    this.emit();
  }

  async dispose() {
    this.stopSources();
    if (this.node) {
      this.node.disconnect();
      this.node.port.onmessage = null;
      this.node = null;
    }
    if (this.ctx) {
      try {
        await this.ctx.close();
      } catch {
        /* already closed */
      }
      this.ctx = null;
    }
    this.playing = false;
  }
}
