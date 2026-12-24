import './style.css';
import { PinballAudio } from './game/audio';
import { buildLanes, buildPins, buildWalls } from './game/config';
import { PinballPhysics } from './game/physics';
import {
  evaluateRoundResult,
  MAX_BET_MARBLES,
  MULTIPLIER_TABLE,
  rollRandomRound,
  RoundConfig
} from './game/rules';
import { PinballScene } from './game/scene';
import { initPwaUpdater } from './pwa/updater';

// 0. 全面封鎖選取文字、長按右鍵選單、雙指縮放與雙擊縮放（相容桌機 + iOS Safari + Android Chrome）
document.addEventListener('selectstart', (e) => e.preventDefault());
document.addEventListener('dragstart', (e) => e.preventDefault());
document.addEventListener('contextmenu', (e) => e.preventDefault());

// iOS Safari 雙指手勢縮放封鎖
const preventGesture = (e: Event) => e.preventDefault();
document.addEventListener('gesturestart', preventGesture, { passive: false });
document.addEventListener('gesturechange', preventGesture, { passive: false });
document.addEventListener('gestureend', preventGesture, { passive: false });

// 行動裝置多指捏合縮放與雙擊放大封鎖
let lastTouchEndAt = 0;
document.addEventListener(
  'touchstart',
  (e) => {
    if (e.touches.length > 1) {
      e.preventDefault();
    }
  },
  { passive: false }
);
document.addEventListener(
  'touchmove',
  (e) => {
    if (e.touches.length > 1) {
      e.preventDefault();
    }
  },
  { passive: false }
);
document.addEventListener(
  'touchend',
  (e) => {
    const now = performance.now();
    const target = e.target as HTMLElement | null;
    const isButton = Boolean(target && target.closest('button'));
    if (!isButton && now - lastTouchEndAt <= 300) {
      e.preventDefault();
    }
    lastTouchEndAt = now;
  },
  { passive: false }
);

// 桌機 Ctrl / Cmd + 滾輪縮放封鎖
window.addEventListener(
  'wheel',
  (e) => {
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
    }
  },
  { passive: false }
);

// 1. 初始化經典 12 洞幾何、480Hz 物理、音效與 2.5D 場景
const lanes = buildLanes();
const pins = buildPins(lanes);
const walls = buildWalls(lanes);

const physics = new PinballPhysics(lanes, pins, walls);
const audio = new PinballAudio();

const canvasContainer = document.getElementById('canvas-container')!;
const pinballScene = new PinballScene(canvasContainer, lanes, pins);

// 2. 精簡 DOM 參考
const uiMarbles = document.getElementById('ui-marbles')!;
const uiBet = document.getElementById('ui-bet')!;
const uiMult = document.getElementById('ui-mult')!;
const uiTickets = document.getElementById('ui-tickets')!;
const powerBar = document.getElementById('power-bar')!;
const powerFill = document.getElementById('power-fill')!;

const dragMarbleGhost = document.getElementById('drag-marble-ghost')!;
const toastBanner = document.getElementById('toast-banner')!;

const btnRefill = document.getElementById('btn-refill') as HTMLButtonElement;
const btnSound = document.getElementById('btn-sound') as HTMLButtonElement;
const btnNudgeLeft = document.getElementById('btn-nudge-left') as HTMLButtonElement;
const btnNudgeRight = document.getElementById('btn-nudge-right') as HTMLButtonElement;

const updateBanner = document.getElementById('update-banner')!;
const btnApplyUpdate = document.getElementById('btn-apply-update') as HTMLButtonElement;

// 3. 遊戲狀態
let marbles = 1000;
let currentBet = 0;
let totalTickets = 0;
let collectedTickets = 0;
let hangingTickets = 0;

// 右上方黃色漏斗累積緩衝佇列（倒珠先堆在漏斗裡，再一顆顆慢慢吞進機台計數）
let funnelBufferCount = 0;
let funnelSwallowTimer = 0;

let marblePayoutQueue = 0;
let marblePayoutTimer = 0;
let marblePayoutCount = 0;

let ticketDispenseQueue = 0;
let ticketDispenseTimer = 0;
let ticketDispenseCount = 0;

let currentRound: RoundConfig = {
  spec: null,
  litLanes: new Set()
};

let rollingStepsLeft = 0;
let rollingTimer = 0;
let rollingScanIdx = 0;
let pendingRolledRound: RoundConfig | null = null;

let toastTimeout: number | null = null;

// 長按連續投珠狀態
let isHoldingTopFeed = false;
let holdFeedElapsed = 0;
let holdFeedCooldown = 0;

// 拉桿與拖曳鋼珠狀態
let isPointerDraggingPlunger = false;
let pointerStartY = 0;
let lastSpringTickPull = 0;
let isDraggingMarble = false;
let isSpaceCharging = false;
let spacePull = 0;

// 拍打機台（Nudge）
const MAX_NUDGES_PER_ROUND = 4;
let nudgesUsedThisRound = 0;
let nudgeCooldown = 0;

function showToast(
  text: string,
  variant: 'info' | 'win' | 'jackpot' | 'lose' = 'info',
  duration = 1400
): void {
  toastBanner.textContent = text;
  toastBanner.className = `toast-banner ${variant}`;
  if (toastTimeout !== null) {
    window.clearTimeout(toastTimeout);
  }
  toastTimeout = window.setTimeout(() => {
    toastBanner.classList.add('hidden');
  }, duration);
}

function setPowerVisual(pull: number): void {
  powerFill.style.height = `${Math.round(pull * 100)}%`;
  powerBar.classList.toggle('active', pull > 0.01);
}

function syncHud(): void {
  uiMarbles.textContent = String(marbles);
  uiBet.textContent = String(currentBet);
  uiTickets.textContent = String(totalTickets);
  pinballScene.setTrayMarbleCount(marbles);

  const activeSpec = currentRound.spec;
  const isRolling = rollingStepsLeft > 0;
  const ballInFlight = physics.ball.phase === 'launching' || physics.ball.phase === 'playing';
  const totalCommitted = currentBet + funnelBufferCount;

  if (isRolling) {
    uiMult.textContent = '...';
    uiMult.className = 'mult-tag active';
  } else if (activeSpec) {
    uiMult.textContent = `×${activeSpec.multiplier}`;
    uiMult.className = activeSpec.isHighRisk ? 'mult-tag high-risk' : 'mult-tag active';
  } else {
    uiMult.textContent = '--';
    uiMult.className = 'mult-tag';
  }

  if (!isRolling) {
    pinballScene.updateLedDisplay(activeSpec?.multiplier ?? null, currentBet, false);
  }

  // 第一步：本局尚未按左下「START / 開始」抽倍率時，讓左下街機大紅鈕閃爍呼吸提示！
  const hasMultiplierReady = activeSpec !== null;
  const startBtnReady = !hasMultiplierReady && !isRolling && !ballInFlight;
  pinballScene.setStartButtonReady(startBtnReady);

  // 第二步：按完 START 抽定倍率後、尚未投入任何彈珠前，才點亮右上方黃色漏斗 Highlight 與鮮紅燕尾箭頭！
  pinballScene.setFeedPromptActive(hasMultiplierReady && totalCommitted === 0 && !ballInFlight);

  // 滾球中顯示兩側極簡圓形拍框鈕
  const canNudgeNow = ballInFlight && nudgesUsedThisRound < MAX_NUDGES_PER_ROUND;
  btnNudgeLeft.classList.toggle('hidden', !ballInFlight);
  btnNudgeRight.classList.toggle('hidden', !ballInFlight);
  btnNudgeLeft.disabled = !canNudgeNow;
  btnNudgeRight.disabled = !canNudgeNow;
}

function startRandomMultiplierRoll(): void {
  pendingRolledRound = rollRandomRound();
  rollingStepsLeft = 14;
  rollingTimer = 0;
}

/** 將 1 顆鋼珠倒入右上方黃色漏斗槽（必須先按左下 START 抽出倍率後才可投珠） */
function pourOneMarbleIntoFunnel(): boolean {
  audio.unlock();

  const ballInFlight = physics.ball.phase === 'launching' || physics.ball.phase === 'playing';
  if (ballInFlight) return false;

  // 尚未按 START 抽定倍率前不允許投珠
  if (currentRound.spec === null) {
    stopHoldTopFeed();
    if (rollingStepsLeft === 0) {
      showToast('請先按左下「START」開始', 'info', 1300);
    }
    return false;
  }

  if (marbles <= 0) {
    stopHoldTopFeed();
    showToast('彈珠不足', 'lose', 1200);
    return false;
  }

  if (currentBet + funnelBufferCount >= MAX_BET_MARBLES) {
    stopHoldTopFeed();
    return false;
  }

  if (physics.ball.phase === 'settled') {
    physics.clearBall();
  }

  marbles -= 1;
  funnelBufferCount += 1;

  // 若漏斗原本是空的，稍微延遲 0.14s 後吞進第 1 顆，讓玩家清楚看到珠子掉進黃色漏斗並開始被吸進洞！
  if (funnelBufferCount === 1) {
    funnelSwallowTimer = 0.14;
  }

  pinballScene.setFunnelMarbleCount(funnelBufferCount, false);
  pinballScene.spawnTopBonusFeedAnimation();
  audio.playFunnelPour();

  syncHud();
  return true;
}

/** 漏斗底端吞進 1 顆鋼珠進入機台感應計數（第 1 顆會同時沿透明斜槽滾入右側發射道上膛） */
function swallowOneFromFunnel(): void {
  if (funnelBufferCount <= 0) return;

  const isFirstOfRound = currentBet === 0;
  funnelBufferCount -= 1;
  currentBet += 1;

  pinballScene.setFunnelMarbleCount(funnelBufferCount, true);
  pinballScene.flashTopFeed();

  if (isFirstOfRound) {
    physics.feedNewBallFromTop();
    audio.playTopFeedDrop(false);
  } else {
    audio.playTopFeedDrop(true);
  }

  syncHud();
}

/** 第一步：按下左下方 3D 實體「START / 開始」街機大按鈕 → 隨機抽出本局倍率與 12 洞亮燈，解鎖上方投珠！ */
function handlePressStartButton(): void {
  audio.unlock();
  pinballScene.triggerStartButtonPress();
  audio.playStartButtonClick();

  const ballInFlight = physics.ball.phase === 'launching' || physics.ball.phase === 'playing';
  if (ballInFlight) return;

  // 本局已經抽出倍率或正在跑燈時，不重複重抽（鎖定本局倍率）
  if (currentRound.spec !== null || rollingStepsLeft > 0) {
    return;
  }

  if (physics.ball.phase === 'settled') {
    physics.clearBall();
  }

  startRandomMultiplierRoll();
  syncHud();
}

function startHoldTopFeed(): void {
  audio.unlock();
  if (!pourOneMarbleIntoFunnel()) return;
  isHoldingTopFeed = true;
  holdFeedElapsed = 0;
  holdFeedCooldown = 0.22;
}

function stopHoldTopFeed(): void {
  isHoldingTopFeed = false;
}

function handleRoundSettled(laneIndex: number): void {
  if (pendingRolledRound) {
    currentRound = pendingRolledRound;
    pendingRolledRound = null;
    rollingStepsLeft = 0;
  }
  if (funnelBufferCount > 0) {
    currentBet += funnelBufferCount;
    funnelBufferCount = 0;
    pinballScene.setFunnelMarbleCount(0, false);
  }
  stopHoldTopFeed();

  const result = evaluateRoundResult(laneIndex, currentBet, currentRound);

  if (result.won) {
    pinballScene.triggerLaneCelebration(laneIndex);
    pinballScene.setFaceMood(result.isHighRiskWin ? 'jackpot' : 'excited', 3.4);
    audio.playWinFanfare(result.isHighRiskWin);

    marblePayoutQueue += result.rewardCount;
    ticketDispenseQueue += result.rewardCount;

    showToast(
      `🎉 ${result.multiplier}倍 中獎 +${result.rewardCount}`,
      result.isHighRiskWin ? 'jackpot' : 'win',
      2200
    );
  } else {
    pinballScene.setFaceMood('sad', 2.8);
    audio.playLoseTone();
  }

  currentBet = 0;
  nudgesUsedThisRound = 0;
  currentRound = { spec: null, litLanes: new Set() };
  syncHud();
}

function handleNudgeCabinet(dirX: number, dirY = 0.65): void {
  audio.unlock();
  const ballInFlight = physics.ball.phase === 'launching' || physics.ball.phase === 'playing';
  if (!ballInFlight || nudgeCooldown > 0) return;

  if (nudgesUsedThisRound >= MAX_NUDGES_PER_ROUND) {
    audio.playTiltWarning();
    pinballScene.triggerCabinetShake(dirX * 0.25, 0.2);
    showToast('🚨 老闆在看！', 'lose', 1500);
    return;
  }

  if (!physics.nudge(dirX, dirY)) return;

  nudgesUsedThisRound++;
  nudgeCooldown = 0.34;
  audio.playCabinetSlap();
  pinballScene.triggerCabinetShake(dirX, dirY);
  pinballScene.setFaceMood('shocked', 0.45);
  syncHud();
}

/** 點擊 3D 彩票本身直接執行每 10 張對折一次的收票動畫（無多餘提示文字） */
function handleCollectTickets(): void {
  if (hangingTickets <= 0 || ticketDispenseQueue > 0 || pinballScene.isFoldingTickets()) return;
  audio.unlock();

  const countToCollect = hangingTickets;
  const newCollectedTotal = collectedTickets + countToCollect;

  pinballScene.startFoldAndCollectTickets(
    countToCollect,
    newCollectedTotal,
    (foldIdx) => {
      audio.playTicketFold(foldIdx);
    },
    () => {
      audio.playTicketTear();
      collectedTickets = newCollectedTotal;
      hangingTickets = 0;
      syncHud();
    }
  );
  syncHud();
}

// 4. 綁定精簡按鈕事件
btnRefill.addEventListener('click', () => {
  audio.unlock();
  audio.playCoinInsert();
  marbles += 500;
  showToast('🪙 +500', 'info', 1000);
  syncHud();
});

btnSound.addEventListener('click', () => {
  audio.unlock();
  const on = audio.toggle();
  btnSound.textContent = on ? '🔊' : '🔇';
});

btnNudgeLeft.addEventListener('click', () => handleNudgeCabinet(1, 0.7));
btnNudgeRight.addEventListener('click', () => handleNudgeCabinet(-1, 0.7));

// 5. 3D Canvas 指標與觸控互動
const domCanvas = pinballScene.renderer.domElement;

domCanvas.addEventListener('pointerdown', (e) => {
  audio.unlock();

  // A. 點擊／長按機台右上方黃色漏斗槽（倒入彈珠累積，慢慢進入機台）
  if (pinballScene.hitTestTopFeed(e.clientX, e.clientY)) {
    startHoldTopFeed();
    return;
  }

  // A2. 點擊左下方 3D 實體「START / 開始」街機大紅按鈕 → 抽取隨機倍率！
  if (pinballScene.hitTestStartButton(e.clientX, e.clientY)) {
    handlePressStartButton();
    return;
  }

  // B. 直接點擊左前 3D 紙本彩票 → 每 10 張對折收好
  if (pinballScene.hitTestTickets(e.clientX, e.clientY)) {
    handleCollectTickets();
    return;
  }

  // C. 滾球中直接拍打機台左／右實木框
  const ballInFlightNow = physics.ball.phase === 'launching' || physics.ball.phase === 'playing';
  if (ballInFlightNow) {
    const hitSide = pinballScene.hitTestSideFrame(e.clientX, e.clientY);
    if (hitSide === 'left') {
      handleNudgeCabinet(1, 0.7);
      return;
    }
    if (hitSide === 'right') {
      handleNudgeCabinet(-1, 0.7);
      return;
    }
  }

  // D. 從中央加大彈珠盒拖曳鋼珠到上方投珠口（須先按 START 抽定倍率）
  if (pinballScene.hitTestMarbleTray(e.clientX, e.clientY)) {
    if (currentRound.spec === null && rollingStepsLeft === 0 && !ballInFlightNow) {
      showToast('請先按左下「START」開始', 'info', 1300);
      return;
    }
    if (!ballInFlightNow && currentRound.spec !== null && marbles > 0 && currentBet + funnelBufferCount < MAX_BET_MARBLES) {
      isDraggingMarble = true;
      dragMarbleGhost.classList.remove('hidden');
      dragMarbleGhost.style.left = `${e.clientX}px`;
      dragMarbleGhost.style.top = `${e.clientY}px`;
    }
    return;
  }

  // E. 拖曳右下大紅球拉桿蓄力
  if (!pinballScene.hitTestPlunger(e.clientX, e.clientY)) return;

  if (currentRound.spec === null && rollingStepsLeft === 0) {
    showToast('請先按左下「START」開始', 'info', 1300);
    return;
  }

  // 放入黃色漏斗的所有彈珠全部進入機台且主珠落定位之前，不可發射！
  if (funnelBufferCount > 0 || physics.ball.phase === 'feeding' || physics.ball.phase === 'dropping') {
    pinballScene.flashTopFeed();
    showToast('彈珠進入中，請稍候...', 'info', 1000);
    return;
  }

  if (physics.ball.phase !== 'ready') {
    pinballScene.flashTopFeed();
    return;
  }

  isPointerDraggingPlunger = true;
  pointerStartY = e.clientY;
  lastSpringTickPull = 0;
  try {
    domCanvas.setPointerCapture(e.pointerId);
  } catch {
    // 合成事件 fallback
  }
  pinballScene.setInteractionStates({
    plungerHover: true,
    plungerDragging: true,
    topFeedHover: false,
    startBtnHover: false,
    trayHover: false,
    ticketsHover: false,
    draggingMarble: false
  });
});

window.addEventListener('pointermove', (e) => {
  if (isDraggingMarble) {
    dragMarbleGhost.style.left = `${e.clientX}px`;
    dragMarbleGhost.style.top = `${e.clientY}px`;
    const overFeed = pinballScene.hitTestTopFeed(e.clientX, e.clientY);
    pinballScene.setInteractionStates({
      plungerHover: false,
      plungerDragging: false,
      topFeedHover: overFeed,
      startBtnHover: false,
      trayHover: false,
      ticketsHover: false,
      draggingMarble: true
    });
    return;
  }

  if (isPointerDraggingPlunger) {
    const dy = Math.max(0, e.clientY - pointerStartY);
    const maxDragPx = Math.max(95, Math.min(145, window.innerHeight * 0.22));
    const pull = Math.min(1, dy / maxDragPx);
    physics.setPlungerPull(pull);
    setPowerVisual(pull);

    if (Math.abs(pull - lastSpringTickPull) >= 0.085) {
      audio.playSpringTick(pull);
      lastSpringTickPull = pull;
    }
    return;
  }

  const plungerHover = pinballScene.hitTestPlunger(e.clientX, e.clientY);
  const topFeedHover = !plungerHover && pinballScene.hitTestTopFeed(e.clientX, e.clientY);
  const startBtnHover =
    !plungerHover && !topFeedHover && pinballScene.hitTestStartButton(e.clientX, e.clientY);
  const ticketsHover =
    !plungerHover &&
    !topFeedHover &&
    !startBtnHover &&
    pinballScene.hitTestTickets(e.clientX, e.clientY);
  const trayHover =
    !plungerHover &&
    !topFeedHover &&
    !startBtnHover &&
    !ticketsHover &&
    pinballScene.hitTestMarbleTray(e.clientX, e.clientY);

  pinballScene.setInteractionStates({
    plungerHover,
    plungerDragging: false,
    topFeedHover,
    startBtnHover,
    trayHover,
    ticketsHover,
    draggingMarble: false
  });
});

function finishPointerInteraction(clientX: number, clientY: number): void {
  stopHoldTopFeed();

  if (isDraggingMarble) {
    isDraggingMarble = false;
    dragMarbleGhost.classList.add('hidden');

    if (pinballScene.hitTestTopFeed(clientX, clientY)) {
      pourOneMarbleIntoFunnel();
    }

    pinballScene.setInteractionStates({
      plungerHover: false,
      plungerDragging: false,
      topFeedHover: false,
      startBtnHover: false,
      trayHover: false,
      ticketsHover: false,
      draggingMarble: false
    });
    return;
  }

  if (isPointerDraggingPlunger) {
    isPointerDraggingPlunger = false;
    pinballScene.setInteractionStates({
      plungerHover: false,
      plungerDragging: false,
      topFeedHover: false,
      startBtnHover: false,
      trayHover: false,
      ticketsHover: false,
      draggingMarble: false
    });

    const { launched, power } = physics.releasePlunger();
    setPowerVisual(0);
    if (launched) {
      audio.playPlungerRelease(power);
      syncHud();
    }
  }
}

window.addEventListener('pointerup', (e) => finishPointerInteraction(e.clientX, e.clientY));
window.addEventListener('pointercancel', (e) => finishPointerInteraction(e.clientX, e.clientY));
window.addEventListener('blur', () => stopHoldTopFeed());

// 6. 鍵盤快捷（Space 拉桿 / B 長按連倒進漏斗 / Enter 或 S 按左下 START 抽倍率 / T 收彩票 / 方向鍵或 WASD 拍機台）
window.addEventListener('keydown', (e) => {
  if (e.repeat) return;
  if (e.code === 'Space') {
    e.preventDefault();
    audio.unlock();
    if (currentRound.spec === null && rollingStepsLeft === 0) {
      showToast('請先按左下「START」開始', 'info', 1300);
      return;
    }
    if (funnelBufferCount > 0 || physics.ball.phase === 'feeding' || physics.ball.phase === 'dropping') {
      pinballScene.flashTopFeed();
      showToast('彈珠進入中，請稍候...', 'info', 1000);
      return;
    }
    if (physics.ball.phase !== 'ready') {
      pinballScene.flashTopFeed();
      return;
    }
    isSpaceCharging = true;
    spacePull = 0;
    lastSpringTickPull = 0;
  } else if (e.key === 'b' || e.key === 'B') {
    startHoldTopFeed();
  } else if (e.key === 'Enter' || e.key === 's' || e.key === 'S') {
    handlePressStartButton();
  } else if (e.key === 't' || e.key === 'T') {
    handleCollectTickets();
  } else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
    e.preventDefault();
    handleNudgeCabinet(1, 0.7);
  } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
    e.preventDefault();
    handleNudgeCabinet(-1, 0.7);
  } else if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
    e.preventDefault();
    handleNudgeCabinet(0, 1.0);
  }
});

window.addEventListener('keyup', (e) => {
  if (e.code === 'Space' && isSpaceCharging) {
    isSpaceCharging = false;
    const { launched, power } = physics.releasePlunger();
    spacePull = 0;
    setPowerVisual(0);
    if (launched) {
      audio.playPlungerRelease(power);
      syncHud();
    }
  } else if (e.key === 'b' || e.key === 'B') {
    stopHoldTopFeed();
  }
});

window.addEventListener('resize', () => pinballScene.resize());

// 7. 主迴圈
let lastTime = performance.now();

function animate(now: number): void {
  requestAnimationFrame(animate);
  const dt = Math.min(0.05, (now - lastTime) / 1000);
  lastTime = now;

  if (nudgeCooldown > 0) {
    nudgeCooldown = Math.max(0, nudgeCooldown - dt);
  }

  // 長按連續把鋼珠倒進右上方黃色漏斗槽（堆滿漏斗！）
  if (isHoldingTopFeed) {
    holdFeedElapsed += dt;
    holdFeedCooldown -= dt;
    if (holdFeedCooldown <= 0) {
      holdFeedCooldown = holdFeedElapsed > 0.7 ? 0.055 : 0.095;
      if (!pourOneMarbleIntoFunnel()) {
        stopHoldTopFeed();
      }
    }
  }

  // 黃色漏斗底端以真實機械節奏一顆一顆慢慢吞進機台，漏斗內鋼珠逐漸變少！
  if (funnelBufferCount > 0) {
    funnelSwallowTimer -= dt;
    if (funnelSwallowTimer <= 0) {
      funnelSwallowTimer = funnelBufferCount > 15 ? 0.11 : 0.175;
      swallowOneFromFunnel();
    }
  }

  // 空白鍵蓄力拉桿
  if (isSpaceCharging) {
    spacePull = Math.min(1, spacePull + dt * 0.92);
    physics.setPlungerPull(spacePull);
    setPowerVisual(spacePull);
    if (spacePull - lastSpringTickPull >= 0.085) {
      audio.playSpringTick(spacePull);
      lastSpringTickPull = spacePull;
    }
  }

  // 隨機抽倍率跑馬燈
  let shuffleHighlight: number | null = null;
  if (rollingStepsLeft > 0) {
    rollingTimer -= dt;
    if (rollingTimer <= 0) {
      rollingTimer = 0.062;
      rollingStepsLeft--;
      rollingScanIdx = (rollingScanIdx + 1) % lanes.length;
      audio.playRouletteTick(rollingScanIdx);

      const previewMult = MULTIPLIER_TABLE[rollingScanIdx % MULTIPLIER_TABLE.length].multiplier;
      pinballScene.updateLedDisplay(previewMult, currentBet, true);

      if (rollingStepsLeft === 0 && pendingRolledRound) {
        currentRound = pendingRolledRound;
        pendingRolledRound = null;
        const spec = currentRound.spec!;
        pinballScene.updateLedDisplay(spec.multiplier, currentBet, false);
        syncHud();
      }
    }
    shuffleHighlight = rollingStepsLeft > 0 ? rollingScanIdx : null;
  }

  // 中洞退珠
  if (marblePayoutQueue > 0) {
    marblePayoutTimer -= dt;
    if (marblePayoutTimer <= 0) {
      marblePayoutTimer = marblePayoutQueue > 25 ? 0.045 : 0.085;
      marblePayoutQueue--;
      marbles++;
      marblePayoutCount++;
      audio.playMarblePayout(marblePayoutCount);
      pinballScene.spawnPayoutMarbleAnimation();
      syncHud();
    }
  }

  // 中洞吐票
  if (ticketDispenseQueue > 0) {
    ticketDispenseTimer -= dt;
    if (ticketDispenseTimer <= 0) {
      ticketDispenseTimer = ticketDispenseQueue > 25 ? 0.065 : 0.125;
      ticketDispenseQueue--;
      hangingTickets++;
      totalTickets++;
      ticketDispenseCount++;
      audio.playTicketDispense(ticketDispenseCount);
      pinballScene.setPendingTickets(hangingTickets, true);
      syncHud();
    }
  }

  // 480Hz 物理更新
  const prevPhase = physics.ball.phase;
  const { events, justSettledLane } = physics.step(dt);
  if (prevPhase !== physics.ball.phase) {
    syncHud();
  }

  for (const ev of events) {
    if (ev.type === 'nail') {
      audio.playPinHit(ev.intensity, ev.x);
    } else if (ev.type === 'bumper') {
      audio.playBumperHit(ev.intensity);
      if (ev.pinIndex !== undefined) {
        pinballScene.triggerBumperHit(ev.pinIndex);
      }
    } else if (ev.type === 'plunger') {
      audio.playPinHit(ev.intensity * 0.65, ev.x);
    } else {
      audio.playWoodHit(ev.intensity);
    }
  }

  if (justSettledLane !== null) {
    handleRoundSettled(justSettledLane);
  }

  pinballScene.updateLights(currentRound, shuffleHighlight);
  pinballScene.update(dt, physics.ball, physics.plungerVisualPull);
}

// 8. 註冊 PWA Service Worker 與新版本自動偵測（不中斷進行中的局，點「立即更新」無縫套用）
let pendingApplyUpdate: (() => void) | null = null;

btnApplyUpdate.addEventListener('click', () => {
  if (!pendingApplyUpdate) return;
  btnApplyUpdate.disabled = true;
  btnApplyUpdate.textContent = '更新中...';
  pendingApplyUpdate();
});

initPwaUpdater({
  onUpdateAvailable: (applyUpdate) => {
    pendingApplyUpdate = applyUpdate;
    btnApplyUpdate.disabled = false;
    btnApplyUpdate.textContent = '立即更新';
    updateBanner.classList.remove('hidden');
  }
});

syncHud();
// 先預編譯 Shader 並完成首幀渲染，再優雅淡出 Loading 過場畫面
pinballScene.warmup();

const loadingScreen = document.getElementById('loading-screen');
requestAnimationFrame(() => {
  requestAnimationFrame(() => {
    if (loadingScreen) {
      loadingScreen.classList.add('is-loaded');
      window.setTimeout(() => loadingScreen.remove(), 420);
    }
  });
});

requestAnimationFrame(animate);
