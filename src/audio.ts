// Lightweight procedural Web Audio synthesizer for crisp Minecraft-like SFX

class SoundEngine {
  private ctx: AudioContext | null = null;
  public muted = false;

  private ensureCtx(): AudioContext | null {
    if (this.muted) return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private playTone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType = 'triangle',
    gainVal = 0.14
  ) {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  private playNoise(duration: number, filterFreq: number, gainVal = 0.12) {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const bufferSize = Math.floor(ctx.sampleRate * duration);
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = filterFreq;

    const gain = ctx.createGain();
    const now = ctx.currentTime;
    gain.gain.setValueAtTime(gainVal, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    source.start(now);
  }

  playMineHit() {
    this.playNoise(0.07, 650, 0.1);
    this.playTone(170, 90, 0.07, 'square', 0.05);
  }

  playBlockBreak() {
    this.playNoise(0.14, 900, 0.18);
    this.playTone(220, 85, 0.12, 'triangle', 0.12);
  }

  playBlockPlace() {
    this.playTone(260, 160, 0.08, 'triangle', 0.14);
    this.playNoise(0.05, 1100, 0.08);
  }

  playStep(inWater = false) {
    if (inWater) {
      this.playNoise(0.12, 1200, 0.08);
    } else {
      this.playNoise(0.05, 500, 0.05);
    }
  }

  playSplash() {
    this.playNoise(0.26, 1500, 0.16);
    this.playTone(320, 140, 0.2, 'sine', 0.08);
  }

  playCraft() {
    this.playTone(523, 659, 0.09, 'triangle', 0.14);
    setTimeout(() => this.playTone(659, 880, 0.12, 'triangle', 0.14), 75);
  }

  playAdoptPet() {
    // Cheerful arpeggio!
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => {
      setTimeout(() => this.playTone(n, n * 1.02, 0.16, 'sine', 0.16), i * 85);
    });
  }

  playPetHappy(species: 'dog' | 'cat' | 'fox' | 'rabbit') {
    if (species === 'dog') {
      this.playTone(340, 520, 0.08, 'triangle', 0.14);
      setTimeout(() => this.playTone(380, 560, 0.09, 'triangle', 0.14), 100);
    } else if (species === 'cat') {
      this.playTone(620, 880, 0.14, 'sine', 0.12);
      setTimeout(() => this.playTone(880, 540, 0.18, 'sine', 0.12), 110);
    } else if (species === 'fox') {
      this.playTone(720, 1020, 0.1, 'triangle', 0.11);
    } else {
      this.playTone(820, 1150, 0.08, 'sine', 0.1);
    }
  }

  playTutorialComplete() {
    this.playTone(587.33, 880, 0.14, 'sine', 0.14);
    setTimeout(() => this.playTone(880, 1174.66, 0.22, 'sine', 0.14), 120);
  }

  playHurt() {
    this.playTone(190, 75, 0.18, 'sawtooth', 0.15);
  }

  playEat() {
    this.playNoise(0.08, 1200, 0.12);
    setTimeout(() => this.playNoise(0.08, 1000, 0.12), 90);
  }

  playRestChime() {
    // Soft, gentle wind-chime triad for eye-care / playtime reminders
    this.playTone(523.25, 523.25, 0.22, 'sine', 0.1);
    setTimeout(() => this.playTone(659.25, 659.25, 0.24, 'sine', 0.09), 150);
    setTimeout(() => this.playTone(783.99, 783.99, 0.32, 'sine', 0.08), 310);
  }
}

export const sound = new SoundEngine();
