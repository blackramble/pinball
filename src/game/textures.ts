import * as THREE from 'three';
import { BOARD, LaneDef } from './config';

/** 產生溫暖復古實木紋理 */
export function createWoodTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d')!;

  const grad = ctx.createLinearGradient(0, 0, 512, 0);
  grad.addColorStop(0, '#6b3619');
  grad.addColorStop(0.35, '#824421');
  grad.addColorStop(0.7, '#633015');
  grad.addColorStop(1, '#7a3d1c');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 512);

  for (let i = 0; i < 240; i++) {
    const x = Math.random() * 512;
    const width = 1 + Math.random() * 3.5;
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(38, 16, 5, 0.16)' : 'rgba(180, 110, 55, 0.12)';
    ctx.beginPath();
    ctx.moveTo(x, 0);
    const wave = (Math.random() - 0.5) * 26;
    ctx.bezierCurveTo(x + wave, 170, x - wave, 340, x + wave * 0.4, 512);
    ctx.lineTo(x + width, 512);
    ctx.lineTo(x + width, 0);
    ctx.closePath();
    ctx.fill();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 產生高解析「小時候彈珠堂」經典 12 洞彩繪背板貼圖 */
export function createPlayfieldTexture(lanes: LaneDef[]): THREE.CanvasTexture {
  const w = 1340;
  const h = 2140;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const toCanvasX = (bx: number) => ((bx + BOARD.halfWidth) / BOARD.width) * w;
  const toCanvasY = (by: number) => ((BOARD.halfHeight - by) / BOARD.height) * h;

  // 1. 復古暖米黃塗漆木板底
  const bg = ctx.createRadialGradient(w * 0.45, h * 0.35, 60, w * 0.45, h * 0.4, h * 0.72);
  bg.addColorStop(0, '#fff3d1');
  bg.addColorStop(0.55, '#f2d398');
  bg.addColorStop(1, '#d8a45c');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // 2. 傳統復古放射光芒
  const cx = toCanvasX(-0.52);
  const cy = toCanvasY(2.2);
  ctx.save();
  ctx.translate(cx, cy);
  const rays = 24;
  for (let i = 0; i < rays; i++) {
    const a0 = (i / rays) * Math.PI * 2;
    const a1 = ((i + 0.5) / rays) * Math.PI * 2;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(204, 48, 36, 0.13)' : 'rgba(255, 198, 66, 0.14)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, 1600, a0, a1);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  // 3. 淡淡的復古圓形底紋（保留空間給中央線條臉龐互動插畫）
  ctx.save();
  ctx.strokeStyle = 'rgba(182, 34, 24, 0.14)';
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.arc(cx, cy, 410, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(212, 138, 22, 0.18)';
  ctx.lineWidth = 3;
  ctx.setLineDash([16, 12]);
  ctx.beginPath();
  ctx.arc(cx, cy, 438, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // 4. 頂部「彈珠任務」彩繪標題
  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const titleX = toCanvasX(-0.5);
  const titleY = toCanvasY(7.35);
  ctx.font = '900 72px "Microsoft JhengHei", "Noto Sans TC", sans-serif';
  ctx.lineWidth = 12;
  ctx.strokeStyle = '#6c120d';
  ctx.strokeText('★ 彈珠任務 ★', titleX, titleY);
  const titleGrad = ctx.createLinearGradient(0, titleY - 40, 0, titleY + 40);
  titleGrad.addColorStop(0, '#ffe47a');
  titleGrad.addColorStop(0.5, '#ff9f1c');
  titleGrad.addColorStop(1, '#e63946');
  ctx.fillStyle = titleGrad;
  ctx.fillText('★ 彈珠任務 ★', titleX, titleY);
  ctx.restore();

  // 5. 右側發射滑道塗裝與實體力道標尺
  const shooterLeftPx = toCanvasX(BOARD.shooterWallX);
  ctx.fillStyle = '#2d1c14';
  ctx.fillRect(shooterLeftPx, toCanvasY(BOARD.shooterWallTopY), w - shooterLeftPx, h);

  const restY = BOARD.plungerRestY;
  const maxPull = BOARD.plungerMaxPull;
  const marks = [
    { frac: 0.25, label: '輕', color: '#8ecae6' },
    { frac: 0.5, label: '中', color: '#ffd166' },
    { frac: 0.75, label: '強', color: '#f77f00' },
    { frac: 1.0, label: '滿', color: '#ef233c' }
  ];
  ctx.save();
  for (const m of marks) {
    const py = toCanvasY(restY - m.frac * maxPull);
    ctx.strokeStyle = m.color;
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(shooterLeftPx + 10, py);
    ctx.lineTo(w - 14, py);
    ctx.stroke();

    ctx.fillStyle = m.color;
    ctx.font = 'bold 24px "Microsoft JhengHei", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(m.label, (shooterLeftPx + w) * 0.5, py - 10);
  }

  ctx.fillStyle = 'rgba(255, 214, 102, 0.32)';
  ctx.font = 'bold 34px sans-serif';
  ctx.textAlign = 'center';
  for (let y = -5.2; y <= 2.4; y += 2.4) {
    ctx.fillText('▲', (shooterLeftPx + w) * 0.5, toCanvasY(y));
  }
  ctx.restore();

  // 6. 底部經典 12 條球道編號（1 ~ 12）
  const laneTopPx = toCanvasY(BOARD.laneTopY);
  const laneBotPx = toCanvasY(BOARD.laneBottomY);

  lanes.forEach((lane, idx) => {
    const x0 = toCanvasX(lane.xMin);
    const x1 = toCanvasX(lane.xMax);
    const lw = x1 - x0;

    ctx.fillStyle = idx % 2 === 0 ? 'rgba(138, 28, 20, 0.85)' : 'rgba(42, 24, 18, 0.86)';
    ctx.fillRect(x0 + 2, laneTopPx, lw - 4, laneBotPx - laneTopPx);

    ctx.strokeStyle = 'rgba(255, 208, 102, 0.45)';
    ctx.lineWidth = 2.5;
    ctx.strokeRect(x0 + 5, laneTopPx + 5, lw - 10, laneBotPx - laneTopPx - 10);

    ctx.fillStyle = '#ffe599';
    ctx.font = '900 36px "Arial Black", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(lane.label, (x0 + x1) * 0.5, laneTopPx + 58);
  });

  for (let i = 0; i < 160; i++) {
    ctx.fillStyle = 'rgba(92, 48, 18, 0.035)';
    ctx.fillRect(Math.random() * w, 0, 2 + Math.random() * 5, h);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** 建立左下前飾板「START / 開始」復古銘牌貼圖 */
export function createStartPlateTexture(): THREE.CanvasTexture {
  const w = 360;
  const h = 150;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#f5e4bc';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = '#7c3214';
  ctx.lineWidth = 6;
  ctx.strokeRect(5, 5, w - 10, h - 10);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#2b1912';
  ctx.font = '900 40px "Arial Black", sans-serif';
  ctx.fillText('START', 165, 50);

  ctx.fillStyle = '#b91c1c';
  ctx.font = '900 42px "Microsoft JhengHei", sans-serif';
  ctx.fillText('開 始', 168, 104);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 建立單格復古 LED 數位看板（供機台上方左側「倍率」與右側「投入顆數」獨立顯示） */
export interface SingleLedPanel {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
}

export function createSingleLedPanel(): SingleLedPanel {
  const canvas = document.createElement('canvas');
  canvas.width = 420;
  canvas.height = 192;
  const ctx = canvas.getContext('2d')!;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return { canvas, ctx, texture };
}

export function drawSingleLedPanel(
  panel: SingleLedPanel,
  title: string,
  valueText: string,
  glowColor: string,
  textColor: string
): void {
  const { ctx, canvas } = panel;
  const w = canvas.width;
  const h = canvas.height;

  ctx.fillStyle = '#120806';
  ctx.fillRect(0, 0, w, h);

  ctx.strokeStyle = '#d4a038';
  ctx.lineWidth = 8;
  ctx.strokeRect(6, 6, w - 12, h - 12);

  ctx.fillStyle = '#1e0b09';
  ctx.fillRect(18, 18, w - 36, h - 36);
  ctx.strokeStyle = 'rgba(255, 196, 86, 0.35)';
  ctx.lineWidth = 2;
  ctx.strokeRect(18, 18, w - 36, h - 36);

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '800 30px "Microsoft JhengHei", sans-serif';
  ctx.fillStyle = '#ffd166';
  ctx.fillText(title, w / 2, 48);

  ctx.save();
  ctx.font = '900 88px "Consolas", "Courier New", monospace';
  ctx.shadowColor = glowColor;
  ctx.shadowBlur = 22;
  ctx.fillStyle = textColor;
  ctx.fillText(valueText, w / 2, 126);
  ctx.restore();

  panel.texture.needsUpdate = true;
}

/** 產生單張復古台灣夜市紙本彩票貼圖 */
export function createTicketTexture(): THREE.CanvasTexture {
  const w = 360;
  const h = 540;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#fde49c';
  ctx.fillRect(0, 0, w, h);

  for (let i = 0; i < 600; i++) {
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(160, 110, 40, 0.08)' : 'rgba(255, 255, 255, 0.14)';
    ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2);
  }

  ctx.strokeStyle = '#c8231a';
  ctx.lineWidth = 10;
  ctx.strokeRect(20, 24, w - 40, h - 48);

  ctx.strokeStyle = '#d96b1f';
  ctx.lineWidth = 3;
  ctx.strokeRect(32, 36, w - 64, h - 72);

  ctx.save();
  ctx.strokeStyle = '#9c5a20';
  ctx.lineWidth = 3;
  ctx.setLineDash([10, 8]);
  ctx.beginPath();
  ctx.moveTo(0, 6);
  ctx.lineTo(w, 6);
  ctx.moveTo(0, h - 6);
  ctx.lineTo(w, h - 6);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = '#1c120d';
  for (const ny of [0, h]) {
    ctx.beginPath();
    ctx.arc(0, ny, 16, 0, Math.PI * 2);
    ctx.arc(w, ny, 16, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.fillStyle = '#c8231a';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 30px "Microsoft JhengHei", sans-serif';
  ctx.fillText('★ 彈珠任務 ★', w / 2, 92);

  ctx.fillStyle = '#c8231a';
  ctx.fillRect(54, 134, w - 108, 128);
  ctx.fillStyle = '#fff5cf';
  ctx.font = '900 56px "Microsoft JhengHei", sans-serif';
  ctx.fillText('彩 票', w / 2, 186);
  ctx.font = '700 22px sans-serif';
  ctx.fillText('LUCKY TICKET', w / 2, 236);

  ctx.fillStyle = '#7a1c14';
  ctx.font = '700 24px "Microsoft JhengHei", sans-serif';
  ctx.fillText('憑本券兌換精美禮品', w / 2, 315);

  ctx.fillStyle = '#b51717';
  ctx.font = 'bold 26px "Courier New", monospace';
  ctx.fillText('NO. 880429', w / 2, 368);

  ctx.fillStyle = '#3b2416';
  let bx = 66;
  const barWidths = [4, 2, 6, 3, 2, 7, 3, 5, 2, 4, 6, 2, 3, 5, 4, 2, 6, 3, 2, 5, 4, 3, 6, 2, 4, 3];
  for (let i = 0; i < barWidths.length && bx < w - 66; i++) {
    const bw = barWidths[i];
    if (i % 2 === 0) {
      ctx.fillRect(bx, 405, bw, 56);
    }
    bx += bw + 3;
  }

  ctx.fillStyle = '#7a3b14';
  ctx.font = 'bold 16px sans-serif';
  ctx.fillText('PINBALL QUEST • 1 PT', w / 2, 486);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}
