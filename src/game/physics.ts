import { BOARD, LaneDef, PHYSICS, PinDef, WallSegment } from './config';

export type BallPhase = 'idle' | 'feeding' | 'dropping' | 'ready' | 'launching' | 'playing' | 'settled';

export interface CollisionEvent {
  type: 'nail' | 'bumper' | 'wood' | 'rubber' | 'lane_divider' | 'plunger';
  intensity: number;
  x: number;
  y: number;
  pinIndex?: number;
}

export interface BallState {
  phase: BallPhase;
  x: number;
  y: number;
  /** 額外高度偏移（讓球從機台上方投珠漏斗落入滑槽時呈現 3D 高度差） */
  zOffset: number;
  vx: number;
  vy: number;
  dx: number;
  dy: number;
  settledLane: number | null;
}

export class PinballPhysics {
  readonly lanes: LaneDef[];
  readonly pins: PinDef[];
  readonly walls: WallSegment[];

  ball: BallState = {
    phase: 'idle',
    x: BOARD.topFeedX,
    y: BOARD.topFeedY,
    zOffset: 0,
    vx: 0,
    vy: 0,
    dx: 0,
    dy: 0,
    settledLane: null
  };

  plungerPull = 0;
  plungerVisualPull = 0;
  private plungerSpringVel = 0;
  private isPlungerHolding = false;

  private feedProgress = 0;
  private stallTimer = 0;
  private settleTimer = 0;

  constructor(lanes: LaneDef[], pins: PinDef[], walls: WallSegment[]) {
    this.lanes = lanes;
    this.pins = pins;
    this.walls = walls;
  }

  /** 從機台上方投珠口投入一顆新鋼珠，沿上方滑槽滾進發射滑道上膛 */
  feedNewBallFromTop(): boolean {
    if (this.ball.phase !== 'idle' && this.ball.phase !== 'settled') {
      return false;
    }
    this.feedProgress = 0;
    this.stallTimer = 0;
    this.settleTimer = 0;
    this.ball = {
      phase: 'feeding',
      x: BOARD.topFeedX,
      y: BOARD.topFeedY,
      zOffset: 1.05,
      vx: 0,
      vy: 0,
      dx: 0,
      dy: 0,
      settledLane: null
    };
    return true;
  }

  clearBall(): void {
    this.ball.phase = 'idle';
    this.ball.settledLane = null;
    this.ball.zOffset = 0;
    this.stallTimer = 0;
    this.settleTimer = 0;
  }

  setPlungerPull(pull: number): void {
    this.isPlungerHolding = true;
    this.plungerPull = Math.max(0, Math.min(1, pull));
    this.plungerVisualPull = this.plungerPull;
    this.plungerSpringVel = 0;
  }

  releasePlunger(): { launched: boolean; power: number } {
    const power = this.plungerPull;
    this.isPlungerHolding = false;
    this.plungerPull = 0;
    this.plungerSpringVel = -power * 26;

    if (power < 0.06) {
      return { launched: false, power };
    }

    const b = this.ball;
    const inShooter = b.x > BOARD.shooterWallX && b.y < BOARD.plungerRestY + 1.8;
    if ((b.phase === 'ready' || b.phase === 'dropping') && inShooter) {
      const curved = Math.pow(power, 1.16);
      const baseSpeed =
        PHYSICS.plungerMinLaunchSpeed +
        curved * (PHYSICS.plungerMaxLaunchSpeed - PHYSICS.plungerMinLaunchSpeed);
      const jitter = 1 + (Math.random() - 0.5) * 0.044;

      b.vy = baseSpeed * jitter;
      b.vx = (Math.random() - 0.5) * 0.24;
      b.phase = 'launching';
      this.stallTimer = 0;
      this.settleTimer = 0;
      return { launched: true, power };
    }

    return { launched: false, power };
  }

  /** 拍打機台（Nudge）：給予鋼珠真實震動脈衝（dirX: -1 拍右框往左震, +1 拍左框往右震, dirY: 往上震） */
  nudge(dirX: number, dirY = 0.65): boolean {
    const b = this.ball;
    if (b.phase !== 'playing' && b.phase !== 'launching') {
      return false;
    }
    b.vx += dirX * 4.4 + (Math.random() - 0.5) * 0.9;
    b.vy += dirY * 3.8 + 1.2;
    this.stallTimer = 0;
    return true;
  }

  step(dt: number): { events: CollisionEvent[]; justSettledLane: number | null } {
    const clampedDt = Math.min(dt, 1 / 30);
    const events: CollisionEvent[] = [];
    let justSettledLane: number | null = null;

    // 1. 拉桿彈簧阻尼回彈動畫
    if (!this.isPlungerHolding) {
      const k = 320;
      const c = 18;
      const acc = -k * this.plungerVisualPull - c * this.plungerSpringVel;
      this.plungerSpringVel += acc * clampedDt;
      this.plungerVisualPull += this.plungerSpringVel * clampedDt;
      if (this.plungerVisualPull < -0.14) {
        this.plungerVisualPull = -0.14;
        this.plungerSpringVel *= -0.3;
      }
      if (Math.abs(this.plungerVisualPull) < 0.002 && Math.abs(this.plungerSpringVel) < 0.02) {
        this.plungerVisualPull = 0;
        this.plungerSpringVel = 0;
      }
    }

    const b = this.ball;
    if (b.phase === 'idle' || b.phase === 'settled') {
      b.dx = 0;
      b.dy = 0;
      return { events, justSettledLane };
    }

    // 2. 上方投珠漏斗 → 斜向透明導槽 → 落入發射道過場動畫
    if (b.phase === 'feeding') {
      const prevX = b.x;
      const prevY = b.y;
      this.feedProgress += clampedDt * 2.55;

      if (this.feedProgress < 0.25) {
        // 第一段：垂直落進機台上方漏斗口
        const u = this.feedProgress / 0.25;
        b.x = BOARD.topFeedX;
        b.y = BOARD.topFeedY;
        b.zOffset = 1.05 * (1 - u * u) + 0.38;
      } else if (this.feedProgress < 1.0) {
        // 第二段：沿上方斜槽平滑滾向右側發射滑道入口
        const u = (this.feedProgress - 0.25) / 0.75;
        const ease = u * u * (3 - 2 * u);
        b.x = BOARD.topFeedX + (BOARD.dropSpawnX - BOARD.topFeedX) * ease;
        b.y = BOARD.topFeedY + (BOARD.dropSpawnY - BOARD.topFeedY) * (u * u);
        b.zOffset = 0.38 * (1 - u);
      } else {
        // 進入右側發射滑道自由落體到拉桿上
        b.phase = 'dropping';
        b.x = BOARD.dropSpawnX + (Math.random() - 0.5) * 0.06;
        b.y = BOARD.dropSpawnY;
        b.zOffset = 0;
        b.vx = (Math.random() - 0.5) * 0.35;
        b.vy = -5.5;
      }

      b.dx = b.x - prevX;
      b.dy = b.y - prevY;
      return { events, justSettledLane };
    }

    const startX = b.x;
    const startY = b.y;
    const subDt = clampedDt / PHYSICS.subSteps;
    const r = BOARD.ballRadius;

    for (let s = 0; s < PHYSICS.subSteps; s++) {
      b.vy -= PHYSICS.gravity * subDt;

      const damp = Math.pow(PHYSICS.damping, subDt * 60);
      b.vx *= damp;
      b.vy *= damp;

      const spd = Math.hypot(b.vx, b.vy);
      if (spd > PHYSICS.maxSpeed) {
        const scale = PHYSICS.maxSpeed / spd;
        b.vx *= scale;
        b.vy *= scale;
      }

      b.x += b.vx * subDt;
      b.y += b.vy * subDt;

      // 發射道內的動態拉桿頂面
      if (b.x > BOARD.shooterWallX) {
        const plungerTop = BOARD.plungerRestY - this.plungerPull * BOARD.plungerMaxPull;
        if (b.y - r < plungerTop && b.y > plungerTop - 1.3) {
          b.y = plungerTop + r;
          if (b.vy < 0) {
            const impact = -b.vy;
            if (impact > 1.2) {
              events.push({
                type: 'plunger',
                intensity: Math.min(1, impact / 12),
                x: b.x,
                y: b.y
              });
            }
            b.vy = impact > 1.0 ? -b.vy * 0.32 : 0;
            b.vx *= 0.7;
          }
          if ((b.phase === 'dropping' || b.phase === 'launching') && Math.abs(b.vy) < 0.35) {
            b.phase = 'ready';
            b.vy = 0;
          }
        }
      }

      // 球與釘子 / 橡皮彈力圈 / 隔板頂帽碰撞
      for (let i = 0; i < this.pins.length; i++) {
        const pin = this.pins[i];
        const dx = b.x - pin.x;
        const dy = b.y - pin.y;
        const minDist = r + pin.radius;
        const distSq = dx * dx + dy * dy;

        if (distSq < minDist * minDist && distSq > 1e-9) {
          const dist = Math.sqrt(distSq);
          const nx = dx / dist;
          const ny = dy / dist;

          const overlap = minDist - dist;
          b.x += nx * overlap;
          b.y += ny * overlap;

          const vn = b.vx * nx + b.vy * ny;
          if (vn < 0) {
            const impulse = -(1 + pin.restitution) * vn;
            b.vx += impulse * nx;
            b.vy += impulse * ny;

            if (pin.kind === 'bumper' && -vn > 1.5) {
              b.vx += nx * 1.45;
              b.vy += ny * 1.45;
            }

            if (Math.abs(nx) < 0.04 && Math.abs(b.vx) < 0.25) {
              b.vx += (Math.random() < 0.5 ? -1 : 1) * 0.45;
            }

            const impactSpeed = -vn;
            if (impactSpeed > 0.85) {
              events.push({
                type: pin.kind === 'bumper' ? 'bumper' : 'nail',
                intensity: Math.min(1, impactSpeed / 14),
                x: pin.x,
                y: pin.y,
                pinIndex: i
              });
            }
          }
        }
      }

      // 球與牆壁線段碰撞
      for (let i = 0; i < this.walls.length; i++) {
        const w = this.walls[i];
        const abx = w.bx - w.ax;
        const aby = w.by - w.ay;
        const abLenSq = abx * abx + aby * aby;
        if (abLenSq < 1e-9) continue;

        let t = ((b.x - w.ax) * abx + (b.y - w.ay) * aby) / abLenSq;
        t = Math.max(0, Math.min(1, t));

        const cx = w.ax + abx * t;
        const cy = w.ay + aby * t;
        const dx = b.x - cx;
        const dy = b.y - cy;
        const distSq = dx * dx + dy * dy;

        if (distSq < r * r && distSq > 1e-9) {
          const dist = Math.sqrt(distSq);
          const nx = dx / dist;
          const ny = dy / dist;

          if (w.material === 'one_way' && w.blockNormal) {
            const sideDot = nx * w.blockNormal.x + ny * w.blockNormal.y;
            const velDot = b.vx * w.blockNormal.x + b.vy * w.blockNormal.y;
            if (sideDot < 0.1 || velDot >= 0) {
              continue;
            }
          }

          const overlap = r - dist;
          b.x += nx * overlap;
          b.y += ny * overlap;

          const vn = b.vx * nx + b.vy * ny;
          if (vn < 0) {
            b.vx -= (1 + w.restitution) * vn * nx;
            b.vy -= (1 + w.restitution) * vn * ny;

            const tx = -ny;
            const ty = nx;
            const vt = b.vx * tx + b.vy * ty;
            b.vx -= vt * 0.008 * tx;
            b.vy -= vt * 0.008 * ty;

            const impactSpeed = -vn;
            if (impactSpeed > 1.25) {
              events.push({
                type:
                  w.material === 'rubber'
                    ? 'rubber'
                    : w.material === 'lane_divider'
                      ? 'lane_divider'
                      : 'wood',
                intensity: Math.min(1, impactSpeed / 15),
                x: cx,
                y: cy
              });
            }
          }
        }
      }

      if (b.phase === 'launching' && (b.x < BOARD.shooterWallX - 0.05 || b.y > BOARD.archCenterY + 3.2)) {
        b.phase = 'playing';
      }
    }

    b.dx = b.x - startX;
    b.dy = b.y - startY;

    // 防卡死微調與進洞結算偵測（靠邊時自動往場內中央推，絕不往牆壁死角推）
    if (b.phase === 'playing') {
      const speed = Math.hypot(b.vx, b.vy);
      if (b.y > BOARD.laneSettleY) {
        if (speed < 0.28) {
          this.stallTimer += clampedDt;
          if (this.stallTimer > 0.42) {
            const centerPlayX = (-BOARD.halfWidth + BOARD.shooterWallX) * 0.5;
            const inwardDir = b.x < centerPlayX ? 1 : -1;
            b.vx += inwardDir * 2.4;
            b.vy += 1.6;
            this.stallTimer = 0;
          }
        } else {
          this.stallTimer = 0;
        }
      } else if (b.x < BOARD.shooterWallX) {
        if (speed < 0.85 || b.y < BOARD.laneBottomY + BOARD.ballRadius + 0.25) {
          this.settleTimer += clampedDt;
          if (this.settleTimer > 0.24) {
            const lane = this.findLaneIndex(b.x);
            b.phase = 'settled';
            b.vx = 0;
            b.vy = 0;
            b.settledLane = lane;
            justSettledLane = lane;
          }
        }
      }
    }

    return { events, justSettledLane };
  }

  private findLaneIndex(x: number): number {
    for (const lane of this.lanes) {
      if (x >= lane.xMin && x <= lane.xMax) {
        return lane.index;
      }
    }
    return x < this.lanes[0].xMin ? 0 : this.lanes.length - 1;
  }
}
