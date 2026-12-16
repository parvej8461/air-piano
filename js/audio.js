const SAMPLE_BASE = 'https://tonejs.github.io/audio/salamander/';
const SAMPLE_NAMES = ['A2', 'C3', 'D#3', 'F#3', 'A3', 'C4', 'D#4', 'F#4', 'A4', 'C5', 'D#5', 'F#5', 'A5', 'C6'];

const NOTE_OFFSETS = { C: 0, 'C#': 1, D: 2, 'D#': 3, E: 4, F: 5, 'F#': 6, G: 7, 'G#': 8, A: 9, 'A#': 10, B: 11 };

export function noteToMidi(name) {
  const match = name.match(/^([A-G]#?)(-?\d)$/);
  if (!match) throw new Error(`Bad note name: ${name}`);
  return (parseInt(match[2], 10) + 1) * 12 + NOTE_OFFSETS[match[1]];
}

export class PianoAudio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.samples = new Map();
    this.muted = false;
    this.useSynthFallback = false;
  }

  ensureContext() {
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.9;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  async loadSamples(onProgress) {
    this.ensureContext();
    let loaded = 0;
    const results = await Promise.allSettled(SAMPLE_NAMES.map(async (name) => {
      const response = await fetch(SAMPLE_BASE + encodeURIComponent(name) + '.mp3');
      if (!response.ok) throw new Error(`HTTP ${response.status} for ${name}`);
      const buffer = await this.ctx.decodeAudioData(await response.arrayBuffer());
      this.samples.set(noteToMidi(name), buffer);
      loaded += 1;
      if (onProgress) onProgress(loaded, SAMPLE_NAMES.length);
    }));
    if (this.samples.size === 0) {
      this.useSynthFallback = true;
      throw new Error(results.find((r) => r.status === 'rejected')?.reason?.message || 'No piano samples could be loaded');
    }
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master) this.master.gain.value = muted ? 0 : 0.9;
  }

  playNote(midi, velocity = 0.8) {
    if (!this.ctx || this.muted) return;
    const gain = clamp(velocity, 0.15, 1);
    if (!this.useSynthFallback && this.samples.size > 0) {
      this.playSample(midi, gain);
    } else {
      this.playSynth(midi, gain);
    }
  }

  playSample(midi, gain) {
    let sampleMidi = null;
    for (const key of this.samples.keys()) {
      if (key <= midi && (sampleMidi === null || key > sampleMidi)) sampleMidi = key;
    }
    if (sampleMidi === null) sampleMidi = Math.min(...this.samples.keys());
    const buffer = this.samples.get(sampleMidi);
    const now = this.ctx.currentTime;

    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = Math.pow(2, (midi - sampleMidi) / 12);

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0, now);
    env.gain.linearRampToValueAtTime(gain * 0.9, now + 0.004);
    env.gain.setTargetAtTime(0.0001, now + 0.02, 0.8);

    source.connect(env).connect(this.master);
    source.start(now);
    source.stop(now + 5);
    source.onended = () => { source.disconnect(); env.disconnect(); };
  }

  playSynth(midi, gain) {
    const freq = 440 * Math.pow(2, (midi - 69) / 12);
    const now = this.ctx.currentTime;

    const env = this.ctx.createGain();
    env.gain.setValueAtTime(0, now);
    env.gain.linearRampToValueAtTime(gain * 0.5, now + 0.005);
    env.gain.setTargetAtTime(0.0001, now + 0.02, 0.5);
    env.connect(this.master);

    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.value = freq;
    const harmonic = this.ctx.createOscillator();
    harmonic.type = 'sine';
    harmonic.frequency.value = freq * 2;
    const harmonicGain = this.ctx.createGain();
    harmonicGain.gain.value = 0.3;

    osc.connect(env);
    harmonic.connect(harmonicGain).connect(env);
    osc.start(now);
    harmonic.start(now);
    osc.stop(now + 3);
    harmonic.stop(now + 3);
    osc.onended = () => { osc.disconnect(); harmonic.disconnect(); harmonicGain.disconnect(); env.disconnect(); };
  }
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}
