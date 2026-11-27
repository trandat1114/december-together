export interface ScheduledVoice {
  readonly endTime: number;
  stop(time?: number): void;
}

const MIN_GAIN = 0.0001;

function clamp(value: number, min = 0, max = 1): number {
  return Math.min(max, Math.max(min, value));
}

function velocityGain(velocity: number, ceiling: number): number {
  // A gentle curve keeps a fully scored note comfortably below the limiter.
  return ceiling * Math.pow(clamp(velocity), 0.82);
}

export function midiToFrequency(midi: number): number {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

interface VoiceGraph {
  readonly output: GainNode;
  readonly sources: readonly AudioScheduledSourceNode[];
  readonly nodes: readonly AudioNode[];
  readonly endTime: number;
}

function finishGraph(graph: VoiceGraph): ScheduledVoice {
  let stopped = false;
  let endedSources = 0;
  let disconnected = false;

  const disconnect = (): void => {
    if (disconnected) {
      return;
    }
    disconnected = true;
    for (const node of graph.nodes) {
      try {
        node.disconnect();
      } catch {
        // Disconnecting an already released node is harmless.
      }
    }
  };

  for (const source of graph.sources) {
    source.onended = (): void => {
      endedSources += 1;
      if (endedSources >= graph.sources.length) {
        disconnect();
      }
    };
  }

  return {
    endTime: graph.endTime,
    stop(time): void {
      if (stopped) {
        return;
      }
      stopped = true;
      const stopAt = time ?? graph.endTime;
      const now = graph.sources[0]?.context.currentTime ?? stopAt;
      const release = Math.max(0.04, stopAt - now);
      graph.output.gain.cancelScheduledValues(now);
      graph.output.gain.setValueAtTime(Math.max(MIN_GAIN, graph.output.gain.value), now);
      graph.output.gain.exponentialRampToValueAtTime(MIN_GAIN, now + release);
      for (const source of graph.sources) {
        try {
          source.stop(now + release + 0.025);
        } catch {
          // A source that already ended cannot be stopped again.
        }
      }
      if (release <= 0.05) {
        disconnect();
      }
    },
  };
}

function scheduleEnvelope(
  gain: GainNode,
  time: number,
  peak: number,
  attack: number,
  holdUntil: number,
  release: number,
): number {
  const releaseStart = Math.max(time + attack, holdUntil);
  const endTime = releaseStart + release;
  gain.gain.cancelScheduledValues(time);
  gain.gain.setValueAtTime(MIN_GAIN, time);
  gain.gain.exponentialRampToValueAtTime(Math.max(MIN_GAIN, peak), time + Math.max(0.005, attack));
  gain.gain.setValueAtTime(Math.max(MIN_GAIN, peak), releaseStart);
  gain.gain.exponentialRampToValueAtTime(MIN_GAIN, endTime);
  return endTime;
}

function startSources(sources: readonly AudioScheduledSourceNode[], time: number): void {
  for (const source of sources) {
    source.start(time);
  }
}

export function celesta(
  context: AudioContext,
  destination: AudioNode,
  time: number,
  midi: number,
  velocity: number,
  duration: number,
): ScheduledVoice {
  const frequency = midiToFrequency(midi);
  const carrier = context.createOscillator();
  carrier.type = 'sine';
  carrier.frequency.setValueAtTime(frequency, time);

  const modulator = context.createOscillator();
  modulator.type = 'sine';
  modulator.frequency.setValueAtTime(frequency * 2.01, time);
  const modulation = context.createGain();
  modulation.gain.setValueAtTime(frequency * 0.85, time);
  modulation.gain.exponentialRampToValueAtTime(Math.max(1, frequency * 0.04), time + 0.65);
  modulator.connect(modulation);
  modulation.connect(carrier.frequency);

  const envelope = context.createGain();
  const peak = velocityGain(velocity, 0.105);
  const releaseStart = time + Math.max(0.16, Math.min(Math.max(0.16, duration * 0.35), 0.55));
  const endTime = scheduleEnvelope(envelope, time, peak, 0.008, releaseStart, 2.0);
  envelope.connect(destination);
  carrier.connect(envelope);
  startSources([carrier, modulator], time);
  carrier.stop(endTime + 0.03);
  modulator.stop(endTime + 0.03);

  return finishGraph({
    output: envelope,
    sources: [carrier, modulator],
    nodes: [envelope, carrier, modulator, modulation],
    endTime,
  });
}

export function softPluck(
  context: AudioContext,
  destination: AudioNode,
  time: number,
  midi: number,
  velocity: number,
  duration: number,
): ScheduledVoice {
  const frequency = midiToFrequency(midi);
  const oscillator = context.createOscillator();
  oscillator.type = 'triangle';
  oscillator.frequency.setValueAtTime(frequency, time);

  const filter = context.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.setValueAtTime(0.7, time);
  filter.frequency.setValueAtTime(Math.min(2200, frequency * 5.4), time);
  filter.frequency.exponentialRampToValueAtTime(Math.max(480, frequency * 1.8), time + Math.min(1.2, duration));

  const envelope = context.createGain();
  const peak = velocityGain(velocity, 0.13);
  const releaseStart = time + Math.max(0.08, duration);
  const endTime = scheduleEnvelope(envelope, time, peak, 0.012, releaseStart, 0.22);
  oscillator.connect(filter);
  filter.connect(envelope);
  envelope.connect(destination);
  oscillator.start(time);
  oscillator.stop(endTime + 0.03);

  return finishGraph({ output: envelope, sources: [oscillator], nodes: [envelope, oscillator, filter], endTime });
}

export function pad(
  context: AudioContext,
  destination: AudioNode,
  time: number,
  midi: number,
  velocity: number,
  duration: number,
): ScheduledVoice {
  const frequency = midiToFrequency(midi);
  const filter = context.createBiquadFilter();
  filter.type = 'lowpass';
  filter.Q.setValueAtTime(0.55, time);
  filter.frequency.setValueAtTime(820, time);
  filter.frequency.linearRampToValueAtTime(1200, time + 0.9);

  const oscillators: OscillatorNode[] = [];
  for (const [type, detune] of [
    ['sawtooth', -7],
    ['triangle', 0],
    ['triangle', 7],
  ] as const) {
    const oscillator = context.createOscillator();
    oscillator.type = type;
    oscillator.detune.setValueAtTime(detune, time);
    oscillator.frequency.setValueAtTime(frequency, time);
    oscillator.connect(filter);
    oscillators.push(oscillator);
  }

  const envelope = context.createGain();
  const peak = velocityGain(velocity, 0.045);
  const releaseStart = time + Math.max(0.6, duration);
  const endTime = scheduleEnvelope(envelope, time, peak, 0.6, releaseStart, 1.5);
  filter.connect(envelope);
  envelope.connect(destination);
  startSources(oscillators, time);
  for (const oscillator of oscillators) {
    oscillator.stop(endTime + 0.04);
  }

  return finishGraph({ output: envelope, sources: oscillators, nodes: [envelope, filter, ...oscillators], endTime });
}

export function bass(
  context: AudioContext,
  destination: AudioNode,
  time: number,
  midi: number,
  velocity: number,
  duration: number,
): ScheduledVoice {
  const frequency = midiToFrequency(midi);
  const fundamental = context.createOscillator();
  fundamental.type = 'sine';
  fundamental.frequency.setValueAtTime(frequency, time);
  const harmonic = context.createOscillator();
  harmonic.type = 'triangle';
  harmonic.frequency.setValueAtTime(frequency * 2, time);

  const harmonicGain = context.createGain();
  harmonicGain.gain.setValueAtTime(0.13, time);
  const mix = context.createGain();
  fundamental.connect(mix);
  harmonic.connect(harmonicGain);
  harmonicGain.connect(mix);

  const envelope = context.createGain();
  const peak = velocityGain(velocity, 0.09);
  const releaseStart = time + Math.max(0.08, duration);
  const endTime = scheduleEnvelope(envelope, time, peak, 0.035, releaseStart, 0.25);
  mix.connect(envelope);
  envelope.connect(destination);
  startSources([fundamental, harmonic], time);
  fundamental.stop(endTime + 0.03);
  harmonic.stop(endTime + 0.03);

  return finishGraph({
    output: envelope,
    sources: [fundamental, harmonic],
    nodes: [envelope, mix, harmonicGain, fundamental, harmonic],
    endTime,
  });
}

export function bell(
  context: AudioContext,
  destination: AudioNode,
  time: number,
  midi: number,
  velocity: number,
  duration: number,
): ScheduledVoice {
  const frequency = midiToFrequency(midi);
  const mix = context.createGain();
  const partials: OscillatorNode[] = [];
  const partialGains: GainNode[] = [];
  const partialAmplitudes = [1, 0.3, 0.16, 0.08] as const;
  const partialRatios = [1, 2.71, 4.07, 5.83] as const;

  for (let index = 0; index < partialRatios.length; index += 1) {
    const ratio = partialRatios[index] ?? 1;
    const amplitude = partialAmplitudes[index] ?? 0.08;
    const oscillator = context.createOscillator();
    oscillator.type = 'sine';
    oscillator.frequency.setValueAtTime(frequency * ratio, time);
    const partialGain = context.createGain();
    partialGain.gain.setValueAtTime(amplitude, time);
    oscillator.connect(partialGain);
    partialGain.connect(mix);
    partials.push(oscillator);
    partialGains.push(partialGain);
  }

  const envelope = context.createGain();
  const peak = velocityGain(velocity, 0.028);
  const releaseStart = time + Math.max(0.12, duration * 0.35);
  const endTime = scheduleEnvelope(envelope, time, peak, 0.012, releaseStart, Math.max(0.7, duration));
  mix.connect(envelope);
  envelope.connect(destination);
  startSources(partials, time);
  for (const oscillator of partials) {
    oscillator.stop(endTime + 0.04);
  }

  return finishGraph({
    output: envelope,
    sources: partials,
    nodes: [envelope, mix, ...partialGains, ...partials],
    endTime,
  });
}
