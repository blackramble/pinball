import * as THREE from 'three';

export type FaceMood = 'idle' | 'watching' | 'tense' | 'excited' | 'jackpot' | 'sad' | 'shocked';

/**
 * 彈珠檯背景中央的復古線條手繪臉龐：
 * - 雙眼瞳孔即時平滑追蹤鋼珠（或拉桿蓄力位置）
 * - 依狀態展現自然眨眼、蓄力緊張、拍機台驚嚇、中獎興奮／爆擊星星眼、落空委屈難過等表情
 */
export class BoardFaceOverlay {
  readonly mesh: THREE.Mesh;

  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private texture: THREE.CanvasTexture;

  private mood: FaceMood = 'idle';
  private moodTimer = 0;

  // 平滑追蹤的眼神偏移 [-1, 1]
  private gazeX = 0;
  private gazeY = 0;
  private targetGazeX = 0;
  private targetGazeY = 0;

  // 自然眨眼計時
  private blinkCooldown = 2.6;
  private blinkProgress = 0; // 0 = 睜開, 1 = 閉上
  private elapsed = 0;
  private redrawAccum = 0;

  // 中央照片臉（載入完成後取代線條手繪臉；載入失敗則維持手繪臉）
  private photo = new Image();
  private photoReady = false;
  // 中獎／爆擊時暫時換上的雷射眼照片
  private laserPhoto = new Image();
  private laserReady = false;

  // 臉部在檯面 2D 座標系的中心位置
  readonly centerX: number;
  readonly centerY: number;

  constructor(centerX: number, centerY: number) {
    this.centerX = centerX;
    this.centerY = centerY;

    this.canvas = document.createElement('canvas');
    this.canvas.width = 512;
    this.canvas.height = 512;
    this.ctx = this.canvas.getContext('2d')!;

    this.texture = new THREE.CanvasTexture(this.canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.texture.anisotropy = 4;

    const mat = new THREE.MeshBasicMaterial({
      map: this.texture,
      transparent: true,
      depthWrite: false
    });

    // 貼於主檯面背板正上方 (z = 0.012)，位於所有鐵釘與鋼珠下方
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(7.6, 7.6), mat);
    this.mesh.position.set(centerX, centerY, 0.012);

    this.photo.onload = () => {
      this.photoReady = true;
      this.draw();
    };
    this.photo.src = './ball-face.jpg';
    this.laserPhoto.onload = () => {
      this.laserReady = true;
    };
    this.laserPhoto.src = './laser.jpg';

    this.draw();
  }

  /** 設定階段性表情（例如進洞中獎 excited / jackpot、落空 sad、拍打機台 shocked） */
  setMood(mood: FaceMood, duration = 0): void {
    this.mood = mood;
    this.moodTimer = duration;
    this.draw();
  }

  /** 每幀更新視線目標與表情動畫 */
  update(
    dt: number,
    opts: {
      lookTarget: { x: number; y: number } | null;
      isChargingPlunger: boolean;
      plungerPull: number;
      ballActive: boolean;
    }
  ): void {
    this.elapsed += dt;

    // 1. 限時表情倒數（例如中獎興奮、難過、被拍驚嚇）
    if (this.moodTimer > 0) {
      this.moodTimer = Math.max(0, this.moodTimer - dt);
      if (this.moodTimer === 0) {
        this.mood = opts.ballActive ? 'watching' : 'idle';
      }
    } else if (this.mood === 'idle' || this.mood === 'watching' || this.mood === 'tense') {
      if (opts.isChargingPlunger && opts.plungerPull > 0.12) {
        this.mood = 'tense';
      } else if (opts.ballActive) {
        this.mood = 'watching';
      } else {
        this.mood = 'idle';
      }
    }

    // 2. 計算眼神追蹤目標（依球座標相對臉中心歸一化）
    if (opts.lookTarget) {
      const dx = opts.lookTarget.x - this.centerX;
      const dy = opts.lookTarget.y - this.centerY;
      const dist = Math.hypot(dx, dy);
      const scale = Math.min(1, dist / 4.2);
      const angle = Math.atan2(dy, dx);
      this.targetGazeX = Math.cos(angle) * scale;
      // Canvas Y 向下為正，檯面 Y 向上為正，故取負號
      this.targetGazeY = -Math.sin(angle) * scale;
    } else {
      // 閒置時微微輕緩掃視
      this.targetGazeX = Math.sin(this.elapsed * 0.7) * 0.18;
      this.targetGazeY = Math.cos(this.elapsed * 0.5) * 0.12;
    }

    // 瞳孔平滑插值（反應靈敏不卡頓）
    const followSpeed = Math.min(1, dt * 16);
    this.gazeX += (this.targetGazeX - this.gazeX) * followSpeed;
    this.gazeY += (this.targetGazeY - this.gazeY) * followSpeed;

    // 3. 自然眨眼動畫（僅在 idle / watching 時眨眼）
    if (this.mood === 'idle' || this.mood === 'watching') {
      this.blinkCooldown -= dt;
      if (this.blinkCooldown <= 0) {
        this.blinkProgress += dt * 11;
        if (this.blinkProgress >= 2) {
          this.blinkProgress = 0;
          this.blinkCooldown = 2.4 + Math.random() * 2.8;
        }
      }
    } else {
      this.blinkProgress = 0;
    }

    // 限制 30fps 重繪即可維持超絲滑且零效能負擔
    // 照片臉持續旋轉，需每幀重繪才順暢
    this.redrawAccum += dt;
    if (this.photoReady || this.redrawAccum >= 1 / 30) {
      this.redrawAccum = 0;
      this.draw();
    }
  }

  private draw(): void {
    const ctx = this.ctx;
    const w = this.canvas.width;
    const h = this.canvas.height;
    ctx.clearRect(0, 0, w, h);

    if (this.photoReady) {
      this.drawPhotoFace(ctx, w * 0.5, h * 0.5);
      this.texture.needsUpdate = true;
      return;
    }

    const cx = w * 0.5;
    const cy = h * 0.5;
    const ink = 'rgba(92, 42, 20, 0.72)';
    const inkStrong = 'rgba(78, 32, 14, 0.86)';
    const blushColor = 'rgba(230, 57, 70, 0.24)';

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    // 1. 簡約手繪圓臉輪廓（融入復古木板彩繪的細膩線條風）
    ctx.strokeStyle = 'rgba(116, 56, 26, 0.34)';
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.arc(cx, cy, 202, 0, Math.PI * 2);
    ctx.stroke();

    // 左右復古小耳朵弧線
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(cx - 204, cy + 4, 24, Math.PI * 0.58, Math.PI * 1.42);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx + 204, cy + 4, 24, -Math.PI * 0.42, Math.PI * 0.42);
    ctx.stroke();

    // 2. 腮紅（興奮／爆擊時更明顯）
    const blushAlpha = this.mood === 'excited' || this.mood === 'jackpot' ? 0.36 : 0.16;
    ctx.fillStyle = `rgba(230, 57, 70, ${blushAlpha})`;
    ctx.beginPath();
    ctx.ellipse(cx - 108, cy + 40, 28, 16, -0.08, 0, Math.PI * 2);
    ctx.ellipse(cx + 108, cy + 40, 28, 16, 0.08, 0, Math.PI * 2);
    ctx.fill();

    const eyeLX = cx - 74;
    const eyeRX = cx + 74;
    const eyeY = cy - 26;
    const eyeR = 38;

    // 3. 繪製眼睛與眉毛（依情緒切換！）
    if (this.mood === 'jackpot') {
      // 超級爆擊：閃爍金色大星星眼 + 興奮上揚眉 + 周圍小火花！
      const spin = Math.sin(this.elapsed * 12) * 0.16;
      const pop = 1 + Math.sin(this.elapsed * 14) * 0.08;
      this.drawStarEye(ctx, eyeLX, eyeY, 36 * pop, spin, inkStrong);
      this.drawStarEye(ctx, eyeRX, eyeY, 36 * pop, -spin, inkStrong);

      // 上揚開心眉
      ctx.strokeStyle = inkStrong;
      ctx.lineWidth = 7;
      ctx.beginPath();
      ctx.arc(eyeLX, eyeY - 34, 34, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(eyeRX, eyeY - 34, 34, Math.PI * 1.15, Math.PI * 1.85);
      ctx.stroke();

      // 周圍放射慶祝短線
      this.drawSparkles(ctx, cx, cy, this.elapsed);
    } else if (this.mood === 'excited') {
      // 一般中獎興奮：開心彎月笑眼 ^ ^
      ctx.strokeStyle = inkStrong;
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.arc(eyeLX, eyeY + 12, 32, Math.PI * 1.12, Math.PI * 1.88);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(eyeRX, eyeY + 12, 32, Math.PI * 1.12, Math.PI * 1.88);
      ctx.stroke();

      // 開心小眉毛
      ctx.lineWidth = 6.5;
      ctx.beginPath();
      ctx.arc(eyeLX, eyeY - 30, 30, Math.PI * 1.2, Math.PI * 1.8);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(eyeRX, eyeY - 30, 30, Math.PI * 1.2, Math.PI * 1.8);
      ctx.stroke();
    } else if (this.mood === 'shocked') {
      // 拍打機台嚇到：> < 緊閉雙眼！
      ctx.strokeStyle = inkStrong;
      ctx.lineWidth = 9;
      ctx.beginPath();
      ctx.moveTo(eyeLX - 24, eyeY - 18);
      ctx.lineTo(eyeLX + 20, eyeY);
      ctx.lineTo(eyeLX - 24, eyeY + 18);
      ctx.stroke();

      ctx.beginPath();
      ctx.moveTo(eyeRX + 24, eyeY - 18);
      ctx.lineTo(eyeRX - 20, eyeY);
      ctx.lineTo(eyeRX + 24, eyeY + 18);
      ctx.stroke();
    } else if (this.mood === 'sad') {
      // 沒進洞難過：八字垂眉 + 委屈淚眼 + 往下滑的小淚珠
      this.drawTrackingEye(ctx, eyeLX, eyeY, eyeR * 0.92, 0, 0.45, 0, ink, inkStrong);
      this.drawTrackingEye(ctx, eyeRX, eyeY, eyeR * 0.92, 0, 0.45, 0, ink, inkStrong);

      // 委屈八字眉
      ctx.strokeStyle = inkStrong;
      ctx.lineWidth = 7.5;
      ctx.beginPath();
      ctx.moveTo(eyeLX - 34, eyeY - 38);
      ctx.lineTo(eyeLX + 24, eyeY - 56);
      ctx.moveTo(eyeRX + 34, eyeY - 38);
      ctx.lineTo(eyeRX - 24, eyeY - 56);
      ctx.stroke();

      // 晃動的小淚滴
      const tearDrop = (this.elapsed * 32) % 28;
      ctx.fillStyle = 'rgba(56, 189, 248, 0.72)';
      ctx.strokeStyle = 'rgba(30, 96, 145, 0.65)';
      ctx.lineWidth = 3;
      this.drawTeardrop(ctx, eyeLX - 22, eyeY + 34 + tearDrop, 9);
      this.drawTeardrop(ctx, eyeRX + 22, eyeY + 34 + ((tearDrop + 14) % 28), 9);
    } else {
      // idle / watching / tense：眼球即時跟著彈珠轉動！
      const blinkAmt =
        this.blinkProgress <= 1 ? this.blinkProgress : 2 - this.blinkProgress;
      const pupilScale = this.mood === 'tense' ? 0.85 : 1.0;

      this.drawTrackingEye(
        ctx,
        eyeLX,
        eyeY,
        eyeR,
        this.gazeX,
        this.gazeY,
        blinkAmt,
        ink,
        inkStrong,
        pupilScale
      );
      this.drawTrackingEye(
        ctx,
        eyeRX,
        eyeY,
        eyeR,
        this.gazeX,
        this.gazeY,
        blinkAmt,
        ink,
        inkStrong,
        pupilScale
      );

      // 眉毛（蓄力緊張時微微皺起專注，平時柔和弧形）
      ctx.strokeStyle = ink;
      ctx.lineWidth = 6.5;
      if (this.mood === 'tense') {
        ctx.beginPath();
        ctx.moveTo(eyeLX - 30, eyeY - 54);
        ctx.lineTo(eyeLX + 26, eyeY - 42);
        ctx.moveTo(eyeRX + 30, eyeY - 54);
        ctx.lineTo(eyeRX - 26, eyeY - 42);
        ctx.stroke();

        // 右上緊張小汗滴
        ctx.fillStyle = 'rgba(56, 189, 248, 0.68)';
        ctx.strokeStyle = 'rgba(30, 96, 145, 0.55)';
        ctx.lineWidth = 3;
        this.drawTeardrop(ctx, cx + 146, cy - 72 + Math.sin(this.elapsed * 8) * 4, 10);
      } else {
        ctx.beginPath();
        ctx.arc(eyeLX, eyeY - 26, 36, Math.PI * 1.24, Math.PI * 1.76);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(eyeRX, eyeY - 26, 36, Math.PI * 1.24, Math.PI * 1.76);
        ctx.stroke();
      }
    }

    // 4. 繪製小鼻子
    ctx.strokeStyle = 'rgba(92, 42, 20, 0.45)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.arc(cx, cy + 16, 7, 0.1 * Math.PI, 0.9 * Math.PI);
    ctx.stroke();

    // 5. 繪製嘴巴（依情緒動態變化）
    const mouthY = cy + 68;
    ctx.strokeStyle = inkStrong;
    ctx.lineWidth = 8;

    if (this.mood === 'jackpot' || this.mood === 'excited') {
      // 大笑張開的半圓嘴巴＋小舌頭粉紅
      const openH = this.mood === 'jackpot' ? 56 : 42;
      ctx.fillStyle = blushColor;
      ctx.beginPath();
      ctx.moveTo(cx - 56, mouthY - 8);
      ctx.lineTo(cx + 56, mouthY - 8);
      ctx.quadraticCurveTo(cx, mouthY + openH * 1.65, cx - 56, mouthY - 8);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (this.mood === 'sad') {
      // 委屈向下大哭弧線
      ctx.beginPath();
      ctx.arc(cx, mouthY + 46, 46, Math.PI * 1.2, Math.PI * 1.8);
      ctx.stroke();
    } else if (this.mood === 'shocked') {
      // 驚訝小 O 嘴
      ctx.beginPath();
      ctx.ellipse(cx, mouthY + 8, 18, 24, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else if (this.mood === 'tense') {
      // 蓄力抿嘴波浪線（緊張感！）
      ctx.beginPath();
      ctx.moveTo(cx - 32, mouthY + 8);
      ctx.quadraticCurveTo(cx - 16, mouthY - 2, cx, mouthY + 8);
      ctx.quadraticCurveTo(cx + 16, mouthY + 18, cx + 32, mouthY + 8);
      ctx.stroke();
    } else if (this.mood === 'watching') {
      // 跟著看球：微微期待張開的小圓嘴
      ctx.beginPath();
      ctx.ellipse(cx, mouthY + 10, 14, 17, 0, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      // 閒置微笑
      ctx.beginPath();
      ctx.arc(cx, mouthY - 12, 38, Math.PI * 0.18, Math.PI * 0.82);
      ctx.stroke();
    }

    ctx.restore();
    this.texture.needsUpdate = true;
  }

  /** 圓形照片臉：照片本身不變形，情緒改用整體動態表現（彈跳、抖動、變藍、汗滴、火花） */
  private drawPhotoFace(ctx: CanvasRenderingContext2D, cx: number, cy: number): void {
    const radius = 202;
    const t = this.elapsed;
    const happy = this.mood === 'excited' || this.mood === 'jackpot';

    let scale = 1;
    let shakeX = 0;
    let shakeY = 0;
    if (happy) {
      scale = 1 + Math.sin(t * 13) * (this.mood === 'jackpot' ? 0.035 : 0.02);
    } else if (this.mood === 'shocked') {
      shakeX = Math.sin(t * 70) * 7;
      shakeY = Math.cos(t * 55) * 4;
    }

    ctx.save();
    // 中獎時換成雷射眼照片並停止旋轉（正面朝上才看得清楚），結束後恢復原照片繼續轉
    const useLaser = happy && this.laserReady;
    const img = useLaser ? this.laserPhoto : this.photo;

    ctx.translate(cx + shakeX, cy + shakeY);
    if (!useLaser) {
      // 照片持續順時針旋轉（約 8 秒一圈）
      ctx.rotate(t * 0.8);
    }
    ctx.scale(scale, scale);

    // 圓形裁切後以 cover 方式鋪滿照片
    ctx.save();
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.clip();
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    const sx = (img.naturalWidth - side) * 0.5;
    const sy = (img.naturalHeight - side) * 0.5;
    ctx.globalAlpha = useLaser ? 1 : 0.92;
    ctx.drawImage(img, sx, sy, side, side, -radius, -radius, radius * 2, radius * 2);
    ctx.globalAlpha = 1;
    if (this.mood === 'sad') {
      ctx.fillStyle = 'rgba(38, 62, 120, 0.34)';
      ctx.fillRect(-radius, -radius, radius * 2, radius * 2);
    } else if (happy && !useLaser) {
      ctx.fillStyle = 'rgba(255, 214, 102, 0.14)';
      ctx.fillRect(-radius, -radius, radius * 2, radius * 2);
    }
    ctx.restore();

    // 木色外框
    ctx.strokeStyle = 'rgba(116, 56, 26, 0.7)';
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.arc(0, 0, radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    if (this.mood === 'tense') {
      ctx.fillStyle = 'rgba(56, 189, 248, 0.78)';
      ctx.strokeStyle = 'rgba(30, 96, 145, 0.65)';
      ctx.lineWidth = 3;
      this.drawTeardrop(ctx, cx + 150, cy - 96 + Math.sin(t * 8) * 4, 13);
    } else if (this.mood === 'jackpot') {
      this.drawSparkles(ctx, cx, cy, t);
    }
  }

  private drawTrackingEye(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    r: number,
    gx: number,
    gy: number,
    blinkAmt: number,
    strokeColor: string,
    pupilColor: string,
    pupilScale = 1
  ): void {
    // 閉眼線
    if (blinkAmt > 0.72) {
      ctx.strokeStyle = pupilColor;
      ctx.lineWidth = 7.5;
      ctx.beginPath();
      ctx.moveTo(x - r * 0.85, y + 2);
      ctx.quadraticCurveTo(x, y + 10, x + r * 0.85, y + 2);
      ctx.stroke();
      return;
    }

    const openRatio = Math.max(0.18, 1 - blinkAmt * 0.85);

    ctx.save();
    // 淡米白眼白底
    ctx.fillStyle = 'rgba(255, 250, 236, 0.78)';
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 6.5;
    ctx.beginPath();
    ctx.ellipse(x, y, r, r * openRatio, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    // 裁切在眼眶內部繪製會跟著鋼珠轉動的黑眼珠
    ctx.clip();

    const maxOffset = r * 0.44;
    const px = x + gx * maxOffset;
    const py = y + gy * maxOffset * openRatio;
    const pr = r * 0.45 * pupilScale;

    ctx.fillStyle = pupilColor;
    ctx.beginPath();
    ctx.arc(px, py, pr, 0, Math.PI * 2);
    ctx.fill();

    // 靈動小白反光點
    ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
    ctx.beginPath();
    ctx.arc(px - pr * 0.32, py - pr * 0.32, pr * 0.3, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawStarEye(
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    outerR: number,
    rot: number,
    strokeColor: string
  ): void {
    const spikes = 5;
    const innerR = outerR * 0.46;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rot - Math.PI / 2);
    ctx.beginPath();
    for (let i = 0; i < spikes * 2; i++) {
      const r = i % 2 === 0 ? outerR : innerR;
      const a = (i * Math.PI) / spikes;
      if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fillStyle = 'rgba(255, 196, 20, 0.85)';
    ctx.strokeStyle = strokeColor;
    ctx.lineWidth = 5;
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  private drawTeardrop(ctx: CanvasRenderingContext2D, x: number, y: number, r: number): void {
    ctx.beginPath();
    ctx.moveTo(x, y - r * 1.4);
    ctx.quadraticCurveTo(x + r, y, x, y + r);
    ctx.quadraticCurveTo(x - r, y, x, y - r * 1.4);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  private drawSparkles(ctx: CanvasRenderingContext2D, cx: number, cy: number, t: number): void {
    ctx.save();
    ctx.strokeStyle = 'rgba(230, 57, 70, 0.72)';
    ctx.lineWidth = 5;
    const count = 8;
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + t * 0.8;
      const r0 = 216 + Math.sin(t * 10 + i) * 6;
      const r1 = r0 + 18;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
      ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      ctx.stroke();
    }
    ctx.restore();
  }
}
