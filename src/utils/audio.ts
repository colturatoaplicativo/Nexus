import type { HeatTier } from '../types/game';

class SoundEngine {
  private ctx: AudioContext | null = null;
  private soundEnabled = true;
  private voiceEnabled = true;

  public configure(soundEnabled: boolean, voiceEnabled: boolean) {
    this.soundEnabled = soundEnabled;
    this.voiceEnabled = voiceEnabled;
  }

  private getContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  private playTone(
    freq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    delay = 0
  ) {
    if (!this.soundEnabled) return;
    const ctx = this.getContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (endFreq !== freq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, endFreq), now + duration);
    }

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(volume, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  /** Temperature feedback sounds */
  public playHeat(tier: HeatTier) {
    if (!this.soundEnabled) return;
    if (tier === 'cold') {
      // Grave muted thump
      this.playTone(155, 108, 0.22, 'triangle', 0.14);
    } else if (tier === 'warm') {
      // Warm mid marimba-like ping
      this.playTone(349.23, 392, 0.19, 'sine', 0.12);
      this.playTone(440, 440, 0.12, 'triangle', 0.06, 0.06);
    } else if (tier === 'hot') {
      // Crisp crystalline ascending chime
      this.playTone(587.33, 659.25, 0.16, 'sine', 0.12);
      this.playTone(880, 987.77, 0.26, 'sine', 0.11, 0.07);
    } else if (tier === 'win') {
      this.playVictory();
    }
  }

  public playVictory() {
    if (!this.soundEnabled) return;
    // Ascending C major fanfare
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, idx) => {
      this.playTone(n, n, 0.34, 'triangle', 0.15, idx * 0.09);
      this.playTone(n * 1.5, n * 1.5, 0.25, 'sine', 0.04, idx * 0.09 + 0.02);
    });
    this.playTone(1046.5, 1046.5, 0.65, 'sine', 0.13, 0.42);
  }

  public playHintOrGift() {
    if (!this.soundEnabled) return;
    // Sparkling chime
    this.playTone(698.46, 698.46, 0.15, 'sine', 0.1, 0);
    this.playTone(880, 880, 0.18, 'sine', 0.1, 0.07);
    this.playTone(1174.66, 1318.51, 0.32, 'sine', 0.1, 0.14);
  }

  public playDuplicate() {
    if (!this.soundEnabled) return;
    this.playTone(230, 210, 0.09, 'sine', 0.09, 0);
    this.playTone(200, 180, 0.11, 'sine', 0.09, 0.11);
  }

  /** Narrate in PT-BR via Web Speech API */
  public speakPTBR(text: string, force = false) {
    if (!this.voiceEnabled && !force) return;
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(text);
      utter.lang = 'pt-BR';
      utter.rate = 1.05;
      utter.pitch = 1.02;
      const voices = window.speechSynthesis.getVoices();
      const ptVoice =
        voices.find((v) => v.lang.toLowerCase().includes('pt-br')) ||
        voices.find((v) => v.lang.toLowerCase().startsWith('pt'));
      if (ptVoice) utter.voice = ptVoice;
      window.speechSynthesis.speak(utter);
    } catch {
      // Ignore speech synthesis errors on restricted browsers
    }
  }
}

export const soundEngine = new SoundEngine();
