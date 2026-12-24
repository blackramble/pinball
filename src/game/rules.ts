import { BOARD } from './config';

export interface MultiplierSpec {
  multiplier: number;
  litCount: number;
  weight: number;
  label: string;
  isHighRisk: boolean;
}

/**
 * 「小時候彈珠堂」經典 12 洞隨機倍數表：
 * 高倍數 = 少亮燈（高風險高報酬），低倍數 = 多亮燈（穩健賺珠）
 * 投入第一顆彈珠後隨機抽出並鎖定本局倍數與亮燈洞位，接著可繼續投珠加碼！
 */
export const MULTIPLIER_TABLE: MultiplierSpec[] = [
  { multiplier: 2, litCount: 6, weight: 32, label: '2倍', isHighRisk: false },
  { multiplier: 4, litCount: 4, weight: 28, label: '4倍', isHighRisk: false },
  { multiplier: 6, litCount: 3, weight: 20, label: '6倍', isHighRisk: true },
  { multiplier: 8, litCount: 2, weight: 12, label: '8倍', isHighRisk: true },
  { multiplier: 10, litCount: 1, weight: 8, label: '10倍 特獎', isHighRisk: true }
];

export const MAX_BET_MARBLES = 99;

export interface RoundConfig {
  /** 本局隨機抽中並鎖定的倍數規格（尚未投珠前為 null） */
  spec: MultiplierSpec | null;
  /** 本局亮燈洞位索引 (0 ~ 11) */
  litLanes: Set<number>;
}

/** 依加權機率隨機抽出本局倍數，並依該倍數對應洞數隨機點亮 12 洞中的洞位 */
export function rollRandomRound(): RoundConfig {
  const totalWeight = MULTIPLIER_TABLE.reduce((sum, s) => sum + s.weight, 0);
  let r = Math.random() * totalWeight;
  let chosen = MULTIPLIER_TABLE[0];
  for (const spec of MULTIPLIER_TABLE) {
    r -= spec.weight;
    if (r <= 0) {
      chosen = spec;
      break;
    }
  }

  const indices = Array.from({ length: BOARD.laneCount }, (_, i) => i);
  for (let i = indices.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [indices[i], indices[j]] = [indices[j], indices[i]];
  }

  // 為了讓低倍數/多亮燈洞位分佈更有夜市感（避免全部擠在一邊），1 個洞時任意挑，多個洞隨機均佈
  const selected = indices.slice(0, chosen.litCount);

  return {
    spec: chosen,
    litLanes: new Set(selected)
  };
}

export interface SettleResult {
  won: boolean;
  isHighRiskWin: boolean;
  laneIndex: number;
  multiplier: number;
  betCount: number;
  /** 同時退出的彈珠數與直接吐出的彩票張數 */
  rewardCount: number;
}

export function evaluateRoundResult(
  laneIndex: number,
  betCount: number,
  round: RoundConfig
): SettleResult {
  if (!round.spec || betCount <= 0 || !round.litLanes.has(laneIndex)) {
    return {
      won: false,
      isHighRiskWin: false,
      laneIndex,
      multiplier: round.spec?.multiplier ?? 0,
      betCount,
      rewardCount: 0
    };
  }

  const rewardCount = betCount * round.spec.multiplier;
  return {
    won: true,
    isHighRiskWin: round.spec.isHighRisk,
    laneIndex,
    multiplier: round.spec.multiplier,
    betCount,
    rewardCount
  };
}
