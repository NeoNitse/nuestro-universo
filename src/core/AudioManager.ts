import { resolvePublicAssetPath } from '../data/memories';

declare const __HAS_CUSTOM_THEME_MP3__: boolean;

const AUDIO_FILE_RELATIVE_PATH = './audio/theme.mp3';
const MP3_TARGET_VOLUME = 0.48;
const SYNTH_PAD_TARGET_GAIN = 0.24;
const FADE_IN_DURATION_SEC = 2.5;
const MUTE_RAMP_SEC = 0.2;
const MP3_LOAD_TIMEOUT_MS = 6000;

type AudioAvailabilityCallback = (available: boolean) => void;

export class AudioManager {
  private audioContext: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private audioElement: HTMLAudioElement | null = null;

  private padOscillators: OscillatorNode[] = [];
  private padNodes: AudioNode[] = [];
  private mp3FadeFrameId: number | null = null;
  private mp3TimeoutId: number | null = null;

  private usingMp3 = false;
  private fallbackPadStarted = false;
  private available = false;
  private availabilityReported = false;
  private onAvailabilityCallback?: AudioAvailabilityCallback;
  private userMuted = false;
  private started = false;
  private isDisposed = false;

  private readonly handleMp3Fallback = (): void => {
    if (this.isDisposed || this.usingMp3 || this.fallbackPadStarted) return;
    this.cleanupAudioElement();
    this.startAmbientSpacePad();
    this.reportAvailability();
  };

  private reportAvailability(): void {
    if (this.availabilityReported) return;
    this.availabilityReported = true;
    this.onAvailabilityCallback?.(this.available);
  }

  public unlockAndPlay(onAvailabilityResolved?: AudioAvailabilityCallback): void {
    if (this.started || this.isDisposed) return;
    this.started = true;
    this.onAvailabilityCallback = onAvailabilityResolved;

    const AudioContextCtor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

    // 1. Synchronous Web Audio creation & resume inside user tap gesture (Safari iPadOS / Android)
    if (AudioContextCtor) {
      try {
        this.audioContext = new AudioContextCtor();
        void this.audioContext.resume().catch(() => undefined);

        this.masterGain = this.audioContext.createGain();
        this.masterGain.gain.value = this.userMuted ? 0 : 1;
        this.masterGain.connect(this.audioContext.destination);
        this.available = true;

        this.playWarpWhoosh();
      } catch {
        this.audioContext = null;
        this.masterGain = null;
      }
    }

    // 2. If no custom MP3 is bundled in public/audio/theme.mp3, skip doomed 404 request on static hosts
    const hasCustomMp3 =
      typeof __HAS_CUSTOM_THEME_MP3__ !== 'undefined' && __HAS_CUSTOM_THEME_MP3__;

    if (!hasCustomMp3) {
      this.startAmbientSpacePad();
      this.reportAvailability();
      return;
    }

    // 3. Synchronous HTMLAudioElement play() attempt inside the exact same tap gesture
    try {
      const audio = new Audio();
      audio.loop = true;
      audio.preload = 'auto';
      audio.volume = 0;
      audio.muted = this.userMuted;
      audio.src = resolvePublicAssetPath(AUDIO_FILE_RELATIVE_PATH);
      this.audioElement = audio;

      audio.addEventListener('error', this.handleMp3Fallback, { once: true });

      this.mp3TimeoutId = window.setTimeout(() => {
        this.mp3TimeoutId = null;
        this.handleMp3Fallback();
      }, MP3_LOAD_TIMEOUT_MS);

      const playPromise = audio.play();
      if (playPromise !== undefined) {
        playPromise
          .then(() => {
            this.clearMp3Timeout();
            if (this.isDisposed || this.fallbackPadStarted || !this.audioElement) return;
            this.usingMp3 = true;
            this.available = true;
            this.audioElement.muted = this.userMuted;
            if (document.hidden) {
              this.audioElement.pause();
            }
            this.reportAvailability();
            this.startMp3FadeIn();
          })
          .catch(() => {
            this.clearMp3Timeout();
            this.handleMp3Fallback();
            this.reportAvailability();
          });
      } else {
        this.clearMp3Timeout();
        this.usingMp3 = true;
        this.available = true;
        this.reportAvailability();
        this.startMp3FadeIn();
      }
    } catch {
      this.clearMp3Timeout();
      this.handleMp3Fallback();
      this.reportAvailability();
    }
  }

  private clearMp3Timeout(): void {
    if (this.mp3TimeoutId !== null) {
      window.clearTimeout(this.mp3TimeoutId);
      this.mp3TimeoutId = null;
    }
  }

  private startMp3FadeIn(): void {
    if (!this.audioElement) return;
    const startTime = performance.now();

    const stepFade = (now: number): void => {
      if (this.isDisposed || !this.audioElement || !this.usingMp3) {
        this.mp3FadeFrameId = null;
        return;
      }

      const elapsedSec = (now - startTime) * 0.001;
      const progress = Math.min(Math.max(elapsedSec / FADE_IN_DURATION_SEC, 0), 1);
      this.audioElement.volume = MP3_TARGET_VOLUME * progress;

      if (progress < 1) {
        this.mp3FadeFrameId = window.requestAnimationFrame(stepFade);
      } else {
        this.mp3FadeFrameId = null;
      }
    };

    this.mp3FadeFrameId = window.requestAnimationFrame(stepFade);
  }

  private playWarpWhoosh(): void {
    if (!this.audioContext || !this.masterGain) return;

    const ctx = this.audioContext;
    const now = ctx.currentTime;
    const duration = 2.15;

    const sampleRate = ctx.sampleRate;
    const frameCount = Math.floor(sampleRate * duration);
    const noiseBuffer = ctx.createBuffer(1, frameCount, sampleRate);
    const channel = noiseBuffer.getChannelData(0);

    let lastOut = 0;
    for (let i = 0; i < frameCount; i++) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.04 * white) / 1.04;
      channel[i] = lastOut * 2.8;
    }

    const noiseSource = ctx.createBufferSource();
    noiseSource.buffer = noiseBuffer;

    const bandpass = ctx.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.Q.value = 1.5;
    bandpass.frequency.setValueAtTime(115, now);
    bandpass.frequency.exponentialRampToValueAtTime(760, now + 0.85);
    bandpass.frequency.exponentialRampToValueAtTime(140, now + duration);

    const whooshGain = ctx.createGain();
    whooshGain.gain.setValueAtTime(0.0001, now);
    whooshGain.gain.linearRampToValueAtTime(0.18, now + 0.65);
    whooshGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    const subOsc = ctx.createOscillator();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(68, now);
    subOsc.frequency.exponentialRampToValueAtTime(124, now + 0.8);
    subOsc.frequency.exponentialRampToValueAtTime(55, now + duration);

    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.0001, now);
    subGain.gain.linearRampToValueAtTime(0.09, now + 0.55);
    subGain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    noiseSource.connect(bandpass);
    bandpass.connect(whooshGain);
    whooshGain.connect(this.masterGain);

    subOsc.connect(subGain);
    subGain.connect(this.masterGain);

    noiseSource.start(now);
    noiseSource.stop(now + duration + 0.05);
    subOsc.start(now);
    subOsc.stop(now + duration + 0.05);

    subOsc.onended = () => {
      noiseSource.disconnect();
      bandpass.disconnect();
      whooshGain.disconnect();
      subOsc.disconnect();
      subGain.disconnect();
    };
  }

  private startAmbientSpacePad(): void {
    if (!this.audioContext || !this.masterGain || this.fallbackPadStarted) return;

    this.fallbackPadStarted = true;
    this.available = true;

    const ctx = this.audioContext;
    if (ctx.state === 'suspended' && !document.hidden && !this.userMuted) {
      void ctx.resume().catch(() => undefined);
    }

    const now = ctx.currentTime;

    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.setValueAtTime(340, now);
    lowpass.Q.value = 0.65;

    const filterLfo = ctx.createOscillator();
    filterLfo.type = 'sine';
    filterLfo.frequency.value = 0.065;

    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 85;
    filterLfo.connect(lfoGain);
    lfoGain.connect(lowpass.frequency);

    const padEnvelope = ctx.createGain();
    padEnvelope.gain.setValueAtTime(0.0001, now);
    padEnvelope.gain.linearRampToValueAtTime(SYNTH_PAD_TARGET_GAIN, now + FADE_IN_DURATION_SEC);

    lowpass.connect(padEnvelope);
    padEnvelope.connect(this.masterGain);

    const voices: ReadonlyArray<readonly [number, OscillatorType, number]> = [
      [110.0, 'sine', 0.28],
      [164.81, 'triangle', 0.17],
      [219.75, 'triangle', 0.11],
      [220.28, 'triangle', 0.11],
      [277.18, 'sine', 0.09],
      [329.63, 'sine', 0.07],
    ];

    for (const [freq, type, voiceGainVal] of voices) {
      const osc = ctx.createOscillator();
      osc.type = type;
      osc.frequency.value = freq;

      const vGain = ctx.createGain();
      vGain.gain.value = voiceGainVal;

      osc.connect(vGain);
      vGain.connect(lowpass);
      osc.start(now);

      this.padOscillators.push(osc);
      this.padNodes.push(vGain);
    }

    filterLfo.start(now);
    this.padOscillators.push(filterLfo);
    this.padNodes.push(lfoGain, lowpass, padEnvelope);

    if (document.hidden) {
      void ctx.suspend().catch(() => undefined);
    }
  }

  public isAudioAvailable(): boolean {
    return this.available;
  }

  public isMuted(): boolean {
    return this.userMuted;
  }

  public toggleMute(): boolean {
    this.userMuted = !this.userMuted;

    if (this.audioElement) {
      this.audioElement.muted = this.userMuted;
      if (this.usingMp3 && !this.userMuted && this.audioElement.paused && !document.hidden) {
        void this.audioElement.play().catch(() => undefined);
      }
    }

    if (this.audioContext && this.masterGain) {
      if (!this.userMuted && this.audioContext.state === 'suspended' && !document.hidden) {
        void this.audioContext.resume().catch(() => undefined);
      }
      const now = this.audioContext.currentTime;
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setValueAtTime(this.masterGain.gain.value, now);
      this.masterGain.gain.linearRampToValueAtTime(this.userMuted ? 0 : 1, now + MUTE_RAMP_SEC);
    }

    return this.userMuted;
  }

  public pauseByVisibility(): void {
    if (this.audioElement && !this.audioElement.paused) {
      this.audioElement.pause();
    }
    if (this.audioContext && this.audioContext.state === 'running') {
      void this.audioContext.suspend().catch(() => undefined);
    }
  }

  public resumeByVisibility(): void {
    if (this.userMuted || !this.available) return;

    if (this.usingMp3 && this.audioElement && this.audioElement.paused) {
      void this.audioElement.play().catch(() => undefined);
    }
    if (this.audioContext && this.audioContext.state === 'suspended') {
      void this.audioContext.resume().catch(() => undefined);
    }
  }

  private cleanupAudioElement(): void {
    this.clearMp3Timeout();
    if (this.mp3FadeFrameId !== null) {
      window.cancelAnimationFrame(this.mp3FadeFrameId);
      this.mp3FadeFrameId = null;
    }
    if (this.audioElement) {
      this.audioElement.removeEventListener('error', this.handleMp3Fallback);
      this.audioElement.pause();
      this.audioElement.removeAttribute('src');
      this.audioElement.load();
      this.audioElement = null;
    }
  }

  public dispose(): void {
    if (this.isDisposed) return;
    this.isDisposed = true;

    this.cleanupAudioElement();

    for (const osc of this.padOscillators) {
      try {
        osc.stop();
        osc.disconnect();
      } catch {
        // Already stopped
      }
    }
    this.padOscillators.length = 0;

    for (const node of this.padNodes) {
      node.disconnect();
    }
    this.padNodes.length = 0;

    if (this.masterGain) {
      this.masterGain.disconnect();
      this.masterGain = null;
    }

    if (this.audioContext) {
      void this.audioContext.close().catch(() => undefined);
      this.audioContext = null;
    }

    this.available = false;
  }
}
