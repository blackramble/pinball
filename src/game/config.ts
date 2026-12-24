export interface Vec2 {
  x: number;
  y: number;
}

export interface PinDef {
  x: number;
  y: number;
  radius: number;
  kind: 'nail' | 'bumper' | 'divider_cap';
  restitution: number;
  color?: number;
}

export interface WallSegment {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  material: 'wood' | 'lane_divider' | 'rubber' | 'one_way';
  restitution: number;
  /** 若為 one_way，法向量指向允許穿過的反面（即阻擋方向） */
  blockNormal?: Vec2;
}

export interface LaneDef {
  index: number;
  label: string;
  xMin: number;
  xMax: number;
  xCenter: number;
}

// 經典 12 洞小時候彈珠堂局部 2D 座標規格
export const BOARD = {
  width: 13.4,
  height: 21.4,
  halfWidth: 6.7,
  halfHeight: 10.7,
  /** 檯面傾斜仰角（弧度） */
  tiltAngle: (15 * Math.PI) / 180,
  /** 鋼珠半徑（搭配 12 洞寬度，淨洞寬約為球徑 1.9 倍，入洞順暢不卡珠） */
  ballRadius: 0.245,
  /** 發射滑道內隔板 X */
  shooterWallX: 5.66,
  /** 發射滑道中心 X */
  shooterCenterX: 6.18,
  /** 發射滑道隔板頂端 Y */
  shooterWallTopY: 4.1,
  /** 頂部大圓弧圓心 Y 與半徑 */
  archCenterY: 4.0,
  archRadius: 6.7,
  /** 拉桿靜止時頂面 Y */
  plungerRestY: -7.9,
  /** 拉桿最大下拉行程 */
  plungerMaxPull: 2.15,
  /** 經典小時候彈珠堂 12 洞球道 */
  laneCount: 12,
  /** 球道隔板頂端 Y */
  laneTopY: -7.0,
  /** 球道底部緩衝板 Y */
  laneBottomY: -10.15,
  /** 判定進洞結算的 Y 閾值 */
  laneSettleY: -9.1,
  /** 機台上方右側實體投珠口位置（依原本順序：[倍率, 投入顆數, 投入洞口]） */
  topFeedX: 4.05,
  topFeedY: 11.48,
  /** 球從上方投珠導槽進入右側發射道的落點 */
  dropSpawnX: 6.18,
  dropSpawnY: 3.1
} as const;

export const PHYSICS = {
  gravity: 27.5,
  damping: 0.9986,
  subSteps: 8,
  maxSpeed: 46.0,
  plungerMaxLaunchSpeed: 41.2,
  plungerMinLaunchSpeed: 26.8
} as const;

/** 建立底部經典 12 條球道資訊 */
export function buildLanes(): LaneDef[] {
  const playLeft = -BOARD.halfWidth;
  const playRight = BOARD.shooterWallX;
  const laneWidth = (playRight - playLeft) / BOARD.laneCount;
  const lanes: LaneDef[] = [];

  for (let i = 0; i < BOARD.laneCount; i++) {
    const xMin = playLeft + i * laneWidth;
    const xMax = xMin + laneWidth;
    lanes.push({
      index: i,
      label: `${i + 1}`,
      xMin,
      xMax,
      xCenter: (xMin + xMax) * 0.5
    });
  }
  return lanes;
}

/** 建立所有鐵釘、橡皮彈力圈與 12 洞球道隔板頂帽 */
export function buildPins(lanes: LaneDef[]): PinDef[] {
  const pins: PinDef[] = [];
  const playLeft = -BOARD.halfWidth;
  const playRight = BOARD.shooterWallX;
  const playCenter = (playLeft + playRight) * 0.5;

  // 1. 頂部圓弧分流釘：
  // - 右上 (42°, r=6.05) 在發射道出口上方先撥開貼右滑落的球，避免直衝第 12 洞
  // - 左上 (118° / 150°, r=6.18) 攔截滿力貼頂弧飛來的球，撥向中左主釘陣，避免順軌道滑進第 1 洞
  const topArcDefs: Array<{ angleDeg: number; r: number }> = [
    { angleDeg: 42, r: 6.05 },
    { angleDeg: 64, r: 5.75 },
    { angleDeg: 90, r: 5.82 },
    { angleDeg: 118, r: 6.18 },
    { angleDeg: 135, r: 5.65 },
    { angleDeg: 152, r: 6.18 }
  ];
  for (const d of topArcDefs) {
    const rad = (d.angleDeg * Math.PI) / 180;
    pins.push({
      x: Math.cos(rad) * d.r,
      y: BOARD.archCenterY + Math.sin(rad) * d.r,
      radius: 0.12,
      kind: 'nail',
      restitution: 0.68
    });
  }

  // 2. 經典 3 顆復古橡皮彈力圈（左右對稱平衡分流）
  const bumpers: Array<{ x: number; y: number; color: number }> = [
    { x: playCenter - 0.1, y: 5.05, color: 0xe63946 },
    { x: playCenter - 3.35, y: 2.75, color: 0xffb703 },
    { x: playCenter + 3.25, y: 2.75, color: 0xffb703 }
  ];
  for (const b of bumpers) {
    pins.push({
      x: b.x,
      y: b.y,
      radius: 0.43,
      kind: 'bumper',
      restitution: 0.88,
      color: b.color
    });
  }

  // 3. 12 洞均衡菱形主釘陣（最外釘距牆中心距 0.71、淨隙 0.60 > 球徑 0.49，不卡珠且不會讓左右邊形成直通快車道）
  const rows: Array<{ y: number; count: number; span: number; offsetX?: number }> = [
    { y: 6.45, count: 7, span: 8.6 },
    { y: 4.1, count: 8, span: 10.4 },
    { y: 2.55, count: 7, span: 9.8 },
    { y: 1.15, count: 9, span: 10.92 },
    { y: -0.15, count: 8, span: 9.8 },
    { y: -1.45, count: 9, span: 10.92 },
    { y: -2.75, count: 8, span: 9.8 },
    { y: -4.05, count: 9, span: 10.92 },
    { y: -5.35, count: 8, span: 9.8 },
    { y: -6.15, count: 9, span: 10.8 }
  ];

  for (const row of rows) {
    const startX = playCenter + (row.offsetX ?? 0) - row.span * 0.5;
    const step = row.count > 1 ? row.span / (row.count - 1) : 0;
    for (let i = 0; i < row.count; i++) {
      const x = startX + i * step;
      const nearBumper = bumpers.some((b) => Math.hypot(x - b.x, row.y - b.y) < 1.12);
      if (nearBumper) continue;
      if (row.y > BOARD.archCenterY) {
        const distArch = Math.hypot(x, row.y - BOARD.archCenterY);
        if (distArch > BOARD.archRadius - 0.82) continue;
      }
      pins.push({
        x,
        y: row.y,
        radius: 0.11,
        kind: 'nail',
        restitution: 0.6
      });
    }
  }

  // 4. 底部 12 球道隔板頂帽
  for (let i = 1; i < lanes.length; i++) {
    pins.push({
      x: lanes[i].xMin,
      y: BOARD.laneTopY,
      radius: 0.085,
      kind: 'divider_cap',
      restitution: 0.52
    });
  }

  // 發射道內隔板頂帽
  pins.push({
    x: BOARD.shooterWallX,
    y: BOARD.shooterWallTopY,
    radius: 0.11,
    kind: 'divider_cap',
    restitution: 0.55
  });

  return pins;
}

/** 建立檯面所有牆壁線段（含頂部大圓弧、12 洞球道隔板、單向防回流檔片） */
export function buildWalls(lanes: LaneDef[]): WallSegment[] {
  const walls: WallSegment[] = [];

  walls.push({
    ax: -BOARD.halfWidth,
    ay: -BOARD.halfHeight,
    bx: -BOARD.halfWidth,
    by: BOARD.archCenterY,
    material: 'wood',
    restitution: 0.52
  });

  walls.push({
    ax: BOARD.halfWidth,
    ay: -BOARD.halfHeight,
    bx: BOARD.halfWidth,
    by: BOARD.archCenterY,
    material: 'wood',
    restitution: 0.48
  });

  walls.push({
    ax: -BOARD.halfWidth,
    ay: -BOARD.halfHeight,
    bx: BOARD.halfWidth,
    by: -BOARD.halfHeight,
    material: 'wood',
    restitution: 0.3
  });

  walls.push({
    ax: -BOARD.halfWidth,
    ay: BOARD.laneBottomY,
    bx: BOARD.shooterWallX,
    by: BOARD.laneBottomY,
    material: 'rubber',
    restitution: 0.24
  });

  walls.push({
    ax: BOARD.shooterWallX,
    ay: -BOARD.halfHeight,
    bx: BOARD.shooterWallX,
    by: BOARD.shooterWallTopY,
    material: 'wood',
    restitution: 0.48
  });

  // 頂部半圓弧導軌（52 段超順滑）
  const arcSegments = 52;
  for (let i = 0; i < arcSegments; i++) {
    const a0 = (i / arcSegments) * Math.PI;
    const a1 = ((i + 1) / arcSegments) * Math.PI;
    walls.push({
      ax: Math.cos(a0) * BOARD.archRadius,
      ay: BOARD.archCenterY + Math.sin(a0) * BOARD.archRadius,
      bx: Math.cos(a1) * BOARD.archRadius,
      by: BOARD.archCenterY + Math.sin(a1) * BOARD.archRadius,
      material: 'wood',
      restitution: 0.42
    });
  }

  // 發射道出口單向防回流檔片
  const gateAx = BOARD.shooterWallX;
  const gateAy = BOARD.shooterWallTopY + 0.1;
  const gateBx = 6.12;
  const gateBy = 6.72;
  const gx = gateBx - gateAx;
  const gy = gateBy - gateAy;
  const glen = Math.hypot(gx, gy);
  walls.push({
    ax: gateAx,
    ay: gateAy,
    bx: gateBx,
    by: gateBy,
    material: 'one_way',
    restitution: 0.55,
    blockNormal: { x: -gy / glen, y: gx / glen }
  });

  // 底部 12 球道的 11 根隔板
  for (let i = 1; i < lanes.length; i++) {
    const x = lanes[i].xMin;
    walls.push({
      ax: x,
      ay: BOARD.laneBottomY,
      bx: x,
      by: BOARD.laneTopY,
      material: 'lane_divider',
      restitution: 0.44
    });
  }

  return walls;
}
