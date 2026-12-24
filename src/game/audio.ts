/**
 * Web Audio API 全程序化「小時候彈珠堂」擬真音效引擎
 */
export class PinballAudio {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private enabled = true;
  private lastHitTime = 0;

  isEnabled(): boolean {
    return this.enabled;
  }

  toggle(): boolean {
    this.enabled = !this.enabled;
    return this.enabled;
  }

  unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.noiseBuffer = this.createNoiseBuffer(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = ctx.sampleRate * 0.5;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  private ready(): AudioContext | null {
    if (!this.enabled) return null;
    if (!this.ctx) this.unlock();
    if (!this.ctx || this.ctx.state !== 'running') return null;
    return this.ctx;
  }

  playPinHit(intensity: number, xPos = 0): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now - this.lastHitTime < 0.018) return;
    this.lastHitTime = now;

    const vol = Math.max(0.04, Math.min(0.26, intensity * 0.25));
    const pitchShift = 1 + (xPos / 13) * 0.14 + (Math.random() - 0.5) * 0.09;

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();

    osc1.type = 'sine';
    osc2.type = 'triangle';
    osc1.frequency.setValueAtTime(2800 * pitchShift, now);
    osc2.frequency.setValueAtTime(4420 * pitchShift, now);

    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.065);

    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(ctx.destination);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 0.07);
    osc2.stop(now + 0.07);
  }

  playBumperHit(intensity: number): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    const vol = Math.max(0.1, Math.min(0.35, intensity * 0.34));

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(340, now);
    osc.frequency.exponentialRampToValueAtTime(115, now + 0.11);

    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.13);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  playWoodHit(intensity: number): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    if (now - this.lastHitTime < 0.025) return;
    this.lastHitTime = now;

    const vol = Math.max(0.05, Math.min(0.28, intensity * 0.25));
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(195 + Math.random() * 45, now);
    osc.frequency.exponentialRampToValueAtTime(82, now + 0.055);

    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.065);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.07);
  }

  /** 街機「START / 開始」大按鈕按下的清脆微動開關「喀嚓！」聲 */
  playStartButtonClick(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 機械彈片短促雙擊
    [0, 0.032].forEach((offset, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(idx === 0 ? 920 : 1480, now + offset);
      osc.frequency.exponentialRampToValueAtTime(idx === 0 ? 420 : 880, now + offset + 0.028);

      gain.gain.setValueAtTime(idx === 0 ? 0.14 : 0.11, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.035);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.04);
    });
  }

  /** 鋼珠倒入黃色漏斗槽的金屬清脆碰撞聲 */
  playFunnelPour(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    const base = 2100 + Math.random() * 550;
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 0.65, now + 0.04);

    gain.gain.setValueAtTime(0.1, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.048);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.052);
  }

  /** 鋼珠從上方投珠口投入，通過微動感應開關的「咚—喀噠！」聲 */
  playTopFeedDrop(isAddBet = false): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 1. 掉入漏斗撞擊金屬管
    const o1 = ctx.createOscillator();
    const g1 = ctx.createGain();
    o1.type = 'sine';
    o1.frequency.setValueAtTime(isAddBet ? 1680 : 1380, now);
    o1.frequency.exponentialRampToValueAtTime(760, now + 0.06);
    g1.gain.setValueAtTime(0.18, now);
    g1.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    o1.connect(g1);
    g1.connect(ctx.destination);
    o1.start(now);
    o1.stop(now + 0.075);

    // 2. 觸發進珠微動開關「喀噠」電子確認音
    const o2 = ctx.createOscillator();
    const g2 = ctx.createGain();
    o2.type = 'square';
    o2.frequency.setValueAtTime(isAddBet ? 1174 : 988, now + 0.075);
    g2.gain.setValueAtTime(0.07, now + 0.075);
    g2.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    o2.connect(g2);
    g2.connect(ctx.destination);
    o2.start(now + 0.075);
    o2.stop(now + 0.135);
  }

  playSpringTick(pullRatio: number): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    const baseFreq = 260 + pullRatio * 520;
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.linearRampToValueAtTime(baseFreq + 55, now + 0.025);

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1100 + pullRatio * 900;
    filter.Q.value = 4;

    gain.gain.setValueAtTime(0.045, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.032);

    osc.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.035);
  }

  playPlungerRelease(power: number): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    const vol = 0.14 + power * 0.24;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(240 + power * 180, now);
    osc.frequency.exponentialRampToValueAtTime(68, now + 0.11);
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.13);

    const springOsc = ctx.createOscillator();
    const springGain = ctx.createGain();
    springOsc.type = 'sawtooth';
    springOsc.frequency.setValueAtTime(520 + power * 260, now + 0.01);
    springOsc.frequency.exponentialRampToValueAtTime(190, now + 0.18);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 950;
    filter.Q.value = 3.5;

    springGain.gain.setValueAtTime(vol * 0.35, now + 0.01);
    springGain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
    springOsc.connect(filter);
    filter.connect(springGain);
    springGain.connect(ctx.destination);
    springOsc.start(now + 0.01);
    springOsc.stop(now + 0.2);
  }

  playRouletteTick(step: number): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'square';
    const notes = [660, 784, 880, 988, 1046];
    osc.frequency.setValueAtTime(notes[step % notes.length], now);

    gain.gain.setValueAtTime(0.06, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.05);
  }

  playWinFanfare(isHighRisk: boolean): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;

    const melody = isHighRisk
      ? [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5, 1318.5, 1567.98]
      : [523.25, 659.25, 783.99, 1046.5, 1318.5];

    melody.forEach((freq, idx) => {
      const start = now + idx * 0.075;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'square';
      osc.frequency.setValueAtTime(freq, start);

      gain.gain.setValueAtTime(0.11, start);
      gain.gain.exponentialRampToValueAtTime(
        0.001,
        start + (idx === melody.length - 1 ? 0.35 : 0.09)
      );

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + (idx === melody.length - 1 ? 0.38 : 0.1));
    });
  }

  playLoseTone(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;

    [340, 260].forEach((freq, idx) => {
      const start = now + idx * 0.14;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, start);
      osc.frequency.linearRampToValueAtTime(freq * 0.86, start + 0.13);

      gain.gain.setValueAtTime(0.12, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.16);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.17);
    });
  }

  /** 退珠槽「嘩啦啦！叮噹！」實體鋼珠滾入集珠盆的金屬撞擊音 */
  playMarblePayout(index: number): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    const jitter = 0.92 + ((index * 37) % 19) * 0.012;

    // 鋼珠撞擊集珠盆內其他鋼珠的雙高頻清脆碰撞
    [0, 0.032].forEach((offset, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime((i === 0 ? 3150 : 4620) * jitter, now + offset);
      osc.frequency.exponentialRampToValueAtTime((i === 0 ? 2200 : 3400) * jitter, now + offset + 0.045);

      gain.gain.setValueAtTime(i === 0 ? 0.14 : 0.09, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.055);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.06);
    });
  }

  /** 出票機馬達推進一張實體彩票：「喀滋！」 */
  playTicketDispense(index: number): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;

    const motor = ctx.createOscillator();
    const motorGain = ctx.createGain();
    motor.type = 'sawtooth';
    motor.frequency.setValueAtTime(115 + (index % 3) * 8, now);
    motor.frequency.linearRampToValueAtTime(92, now + 0.085);

    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 420;

    motorGain.gain.setValueAtTime(0.14, now);
    motorGain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);

    motor.connect(lowpass);
    lowpass.connect(motorGain);
    motorGain.connect(ctx.destination);
    motor.start(now);
    motor.stop(now + 0.1);

    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const bandpass = ctx.createBiquadFilter();
      bandpass.type = 'bandpass';
      bandpass.frequency.value = 3400;
      bandpass.Q.value = 1.8;

      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.085, now + 0.015);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);

      noise.connect(bandpass);
      bandpass.connect(nGain);
      nGain.connect(ctx.destination);
      noise.start(now + 0.015);
      noise.stop(now + 0.1);
    }
  }

  /** 折疊紙本彩票（每 10 張對折一次的清脆「啪刷！」壓折聲） */
  playTicketFold(stepIndex: number): void {
    const ctx = this.ready();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;

    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    const baseFreq = 1500 + (stepIndex % 4) * 260;
    filter.frequency.setValueAtTime(baseFreq, now);
    filter.frequency.exponentialRampToValueAtTime(baseFreq * 1.9, now + 0.09);
    filter.Q.value = 1.6;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.2, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 0.12);
  }

  playTicketTear(): void {
    const ctx = this.ready();
    if (!ctx || !this.noiseBuffer) return;
    const now = ctx.currentTime;

    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2200, now);
    filter.frequency.exponentialRampToValueAtTime(5200, now + 0.16);
    filter.Q.value = 1.2;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + 0.19);
  }

  /** 拍打實木機台側框的厚實共鳴聲：「砰咚！」 */
  playCabinetSlap(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;

    // 1. 木箱腔體低頻共振「咚！」
    const thump = ctx.createOscillator();
    const tGain = ctx.createGain();
    thump.type = 'triangle';
    thump.frequency.setValueAtTime(145, now);
    thump.frequency.exponentialRampToValueAtTime(48, now + 0.14);
    tGain.gain.setValueAtTime(0.38, now);
    tGain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    thump.connect(tGain);
    tGain.connect(ctx.destination);
    thump.start(now);
    thump.stop(now + 0.17);

    // 2. 手掌拍擊木頭的短促悶噪音「砰」
    if (this.noiseBuffer) {
      const noise = ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(850, now);
      lp.frequency.exponentialRampToValueAtTime(220, now + 0.08);
      const nGain = ctx.createGain();
      nGain.gain.setValueAtTime(0.28, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      noise.connect(lp);
      lp.connect(nGain);
      nGain.connect(ctx.destination);
      noise.start(now);
      noise.stop(now + 0.095);
    }
  }

  /** 拍太多次觸發老闆警告「嗶-嗶！」 */
  playTiltWarning(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;
    [0, 0.14].forEach((offset) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(320, now + offset);
      gain.gain.setValueAtTime(0.11, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.001, now + offset + 0.1);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + offset);
      osc.stop(now + offset + 0.11);
    });
  }

  playCoinInsert(): void {
    const ctx = this.ready();
    if (!ctx) return;
    const now = ctx.currentTime;

    [1950, 2680].forEach((freq, idx) => {
      const start = now + idx * 0.065;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.15, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.24);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.25);
    });
  }
}
