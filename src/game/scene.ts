import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { BoardFaceOverlay, FaceMood } from './boardFace';
import { BOARD, LaneDef, PinDef } from './config';
import { BallState } from './physics';
import { RoundConfig } from './rules';
import {
  createPlayfieldTexture,
  createSingleLedPanel,
  createStartPlateTexture,
  createTicketTexture,
  createWoodTexture,
  drawSingleLedPanel,
  SingleLedPanel
} from './textures';

interface BumperVisual {
  group: THREE.Group;
  ringMat: THREE.MeshStandardMaterial;
  hitAnim: number;
}

interface LaneVisual {
  plateMat: THREE.MeshStandardMaterial;
  bulbMat: THREE.MeshStandardMaterial;
}

/**
 * 主彈珠的顯示放大倍率：只放大畫面上的球，碰撞半徑（BOARD.ballRadius）不變，
 * 因為釘子與牆的最小淨隙只有 0.60，真的把球變大會卡珠。
 */
const BALL_VISUAL_SCALE = 2;
const BALL_VISUAL_RADIUS = BOARD.ballRadius * BALL_VISUAL_SCALE;

interface FlyingBall {
  mesh: THREE.Mesh;
  progress: number;
  kind: 'top_bonus' | 'payout';
  targetX: number;
  targetY: number;
  targetZ: number;
}

export class PinballScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;

  private container: HTMLElement;
  private boardGroup: THREE.Group;

  // 檯面背景中央會跟著彈珠轉眼的復古線條臉龐
  private boardFace: BoardFaceOverlay;

  // 主鋼珠與貼地陰影
  private ballMesh: THREE.Mesh;
  private ballShadow: THREE.Mesh;
  private ballGeo: THREE.SphereGeometry;
  private ballMat: THREE.MeshStandardMaterial;
  private ballQuat = new THREE.Quaternion();
  private lastBallPhase: BallState['phase'] = 'idle';

  // 單向防回流檔片
  private oneWayGateMesh: THREE.Mesh;
  private gateSwing = 0;

  // 機台上方（還原原本順序）：[左] 倍率 LED、[中] 投入顆數 LED、[右] 黃色漏斗投珠槽 + 累積彈珠 + Highlight 光環 + 鮮紅燕尾箭頭
  private multLedPanel: SingleLedPanel;
  private betLedPanel: SingleLedPanel;
  private topFeedHitbox: THREE.Mesh;
  private topFeedRingMat: THREE.MeshStandardMaterial;
  private topFeedPulseRing: THREE.Mesh;
  private topFeedPulseRingMat: THREE.MeshBasicMaterial;
  private topFeedArrowMesh: THREE.Mesh;
  private topFeedLampMat: THREE.MeshStandardMaterial;
  private topFeedWorldAnchor: THREE.Object3D;
  private funnelMarbles: THREE.Mesh[] = [];
  private funnelMarbleCount = 0;
  private funnelSwallowAnim = 0;
  private topFeedFlash = 0;
  private isTopFeedHovered = false;
  private isFeedPromptActive = true;

  // 左下方 3D 實體「START / 開始」街機按鈕（觸發隨機倍率抽取）
  private startBtnCapMesh!: THREE.Mesh;
  private startBtnCapMat!: THREE.MeshStandardMaterial;
  private startBtnRingMat!: THREE.MeshBasicMaterial;
  private startBtnRingMesh!: THREE.Mesh;
  private startBtnHitbox!: THREE.Mesh;
  private isStartBtnHovered = false;
  private isStartBtnReady = false;
  private startBtnPressAnim = 0;

  // 拉桿與實體壓縮彈簧
  private plungerRodGroup: THREE.Group;
  private plungerSpringMesh: THREE.Mesh;
  private plungerKnobMat: THREE.MeshStandardMaterial;
  private plungerHitbox: THREE.Mesh;
  private isPlungerHovered = false;

  // 橡皮彈力圈與 12 條球道跑燈
  private bumperVisuals = new Map<number, BumperVisual>();
  private laneVisuals: LaneVisual[] = [];
  private celebrationLane: number | null = null;
  private celebrationTimer = 0;

  // 前方左區：實體退珠口 + 集珠盆（裡面看得到實體鋼珠越積越滿，還能從盆裡抓珠往上拖！）
  private trayGroup: THREE.Group;
  private trayHitbox: THREE.Mesh;
  private trayMarbles: THREE.Mesh[] = [];
  private trayLampMat: THREE.MeshStandardMaterial;
  private trayFlash = 0;
  private isTrayHovered = false;

  // 動態飛落鋼珠（加碼投入漏斗珠 / 中洞嘩啦啦退珠）
  private flyingBalls: FlyingBall[] = [];

  // 前方左區：實體出票機 & 動態向下吐出紙本彩票 & 每10張對折動畫 & 已收票疊
  private ticketStripMesh: THREE.Mesh;
  private ticketStripGeo: THREE.PlaneGeometry;
  private ticketStripMat: THREE.MeshStandardMaterial;
  private ticketHitbox: THREE.Mesh;
  private ticketAnchor: THREE.Object3D;
  private ticketTex: THREE.CanvasTexture;
  private ticketDispenserLedMat: THREE.MeshStandardMaterial;
  private ticketStackMesh: THREE.Mesh;
  private ticketBasePositions: Float32Array;

  private displayedTickets = 0;
  private targetPendingTickets = 0;
  private ticketDispensePulse = 0;
  private isTicketsHovered = false;

  // 每 10 張對折一次的實體折疊動畫狀態
  private foldState: {
    active: boolean;
    totalFolds: number;
    currentFold: number;
    foldProgress: number; // 0~1 單折翻轉進度
    flyProgress: number; // 0~1 全部折完後飛進票疊
    startVisualUnits: number;
    collectedTotal: number;
    onFoldStep?: (foldIdx: number) => void;
    onDone?: () => void;
  } = {
    active: false,
    totalFolds: 1,
    currentFold: 0,
    foldProgress: 0,
    flyProgress: 0,
    startVisualUnits: 1,
    collectedTotal: 0
  };

  private leftFrameMesh!: THREE.Mesh;
  private rightFrameMesh!: THREE.Mesh;

  // 拍打機台（Nudge）的 3D 整機阻尼震動狀態
  private shakeX = 0;
  private shakeZ = 0;
  private shakeVelX = 0;
  private shakeVelZ = 0;
  private baseBoardPos = new THREE.Vector3(0, 0.15, -0.2);

  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2();
  private elapsed = 0;

  constructor(container: HTMLElement, lanes: LaneDef[], pins: PinDef[]) {
    this.container = container;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance'
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x160d09);
    this.scene.fog = new THREE.FogExp2(0x160d09, 0.013);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = envTex;
    this.scene.environmentIntensity = 0.72;
    pmrem.dispose();

    const aspect = container.clientWidth / Math.max(1, container.clientHeight);
    this.camera = new THREE.PerspectiveCamera(40, aspect, 0.5, 130);
    this.updateCameraForAspect(aspect);

    // 溫暖懷舊燈光
    const ambient = new THREE.AmbientLight(0xffe6c7, 0.56);
    this.scene.add(ambient);

    const keyLight = new THREE.DirectionalLight(0xfff1d6, 2.2);
    keyLight.position.set(5, 25, 14);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(2048, 2048);
    keyLight.shadow.camera.near = 2;
    keyLight.shadow.camera.far = 52;
    keyLight.shadow.camera.left = -14;
    keyLight.shadow.camera.right = 14;
    keyLight.shadow.camera.top = 18;
    keyLight.shadow.camera.bottom = -18;
    keyLight.shadow.bias = -0.0005;
    this.scene.add(keyLight);

    const warmRim = new THREE.PointLight(0xff7b29, 24, 36, 1.5);
    warmRim.position.set(-11, 10, -7);
    this.scene.add(warmRim);

    const neonAccent = new THREE.PointLight(0xff3b5c, 16, 32, 1.6);
    neonAccent.position.set(12, 9, 6);
    this.scene.add(neonAccent);

    // 夜市木桌底座
    const table = new THREE.Mesh(
      new THREE.PlaneGeometry(80, 80),
      new THREE.MeshStandardMaterial({ color: 0x26160f, roughness: 0.88, metalness: 0.05 })
    );
    table.rotation.x = -Math.PI / 2;
    table.position.y = -4.5;
    table.receiveShadow = true;
    this.scene.add(table);

    // 主彈珠檯群組
    this.boardGroup = new THREE.Group();
    this.boardGroup.rotation.x = -Math.PI / 2 + BOARD.tiltAngle;
    this.boardGroup.position.set(0, 0.15, -0.2);
    this.scene.add(this.boardGroup);

    const woodTex = createWoodTexture();
    const playfieldTex = createPlayfieldTexture(lanes);
    this.ticketTex = createTicketTexture();
    this.multLedPanel = createSingleLedPanel();
    this.betLedPanel = createSingleLedPanel();
    this.updateLedDisplay(null, 0, false);

    // 共用彈珠幾何與照片貼圖材質（照片橫向重複兩次：正反兩面各一張臉，滾動時總有一面朝上）
    this.ballGeo = new THREE.SphereGeometry(BOARD.ballRadius, 28, 28);
    const ballFaceTex = new THREE.TextureLoader().load('./ball-marble.jpg');
    ballFaceTex.colorSpace = THREE.SRGBColorSpace;
    ballFaceTex.wrapS = THREE.RepeatWrapping;
    ballFaceTex.repeat.set(2, 1);
    ballFaceTex.anisotropy = 8;
    this.ballMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      map: ballFaceTex,
      // 照片偏暗，讓貼圖自帶一點亮度，在檯面上才看得清楚
      emissive: 0xffffff,
      emissiveMap: ballFaceTex,
      emissiveIntensity: 0.45,
      metalness: 0.12,
      roughness: 0.24
    });

    this.buildCabinet(woodTex, playfieldTex, lanes);

    // 主遊戲區中央線條臉龐（位於鐵釘與鋼珠下方，眼球即時追蹤彈珠）
    const playCenterX = (-BOARD.halfWidth + BOARD.shooterWallX) * 0.5;
    this.boardFace = new BoardFaceOverlay(playCenterX, -0.55);
    this.boardGroup.add(this.boardFace.mesh);

    this.buildPinsAndBumpers(pins);
    this.oneWayGateMesh = this.buildOneWayGate();

    const topBuilt = this.buildTopHeaderAndFeeder(woodTex);
    this.topFeedHitbox = topBuilt.hitbox;
    this.topFeedRingMat = topBuilt.ringMat;
    this.topFeedPulseRing = topBuilt.pulseRing;
    this.topFeedPulseRingMat = topBuilt.pulseRingMat;
    this.topFeedArrowMesh = topBuilt.arrowMesh;
    this.topFeedLampMat = topBuilt.lampMat;
    this.topFeedWorldAnchor = topBuilt.anchor;

    this.buildStartArcadeButton();

    const plungerBuilt = this.buildPlunger();
    this.plungerRodGroup = plungerBuilt.rodGroup;
    this.plungerSpringMesh = plungerBuilt.springMesh;
    this.plungerKnobMat = plungerBuilt.knobMat;
    this.plungerHitbox = plungerBuilt.hitbox;

    this.buildGlassCover();

    const trayBuilt = this.buildMarblePayoutTray();
    this.trayGroup = trayBuilt.group;
    this.trayHitbox = trayBuilt.hitbox;
    this.trayLampMat = trayBuilt.lampMat;

    const dispenser = this.buildTicketDispenser();
    this.ticketStripMesh = dispenser.stripMesh;
    this.ticketStripGeo = dispenser.stripGeo;
    this.ticketStripMat = dispenser.stripMat;
    this.ticketHitbox = dispenser.hitbox;
    this.ticketAnchor = dispenser.anchor;
    this.ticketBasePositions = dispenser.basePositions;
    this.ticketDispenserLedMat = dispenser.ledMat;
    this.ticketStackMesh = dispenser.stackMesh;

    // 主鋼珠 + 貼地陰影
    this.ballMesh = new THREE.Mesh(this.ballGeo, this.ballMat);
    this.ballMesh.scale.setScalar(BALL_VISUAL_SCALE);
    this.ballMesh.castShadow = true;
    this.ballMesh.visible = false;
    this.boardGroup.add(this.ballMesh);

    const shadowGeo = new THREE.CircleGeometry(BALL_VISUAL_RADIUS * 1.15, 22);
    const shadowMat = new THREE.MeshBasicMaterial({
      color: 0x1a0903,
      transparent: true,
      opacity: 0.36,
      depthWrite: false
    });
    this.ballShadow = new THREE.Mesh(shadowGeo, shadowMat);
    this.ballShadow.position.z = 0.015;
    this.ballShadow.visible = false;
    this.boardGroup.add(this.ballShadow);
  }

  /** 預編譯所有 WebGL Shader 並先渲染一幀，確保 Loading 淡出時畫面 100% 就緒無卡頓閃屏 */
  warmup(): void {
    this.renderer.compile(this.scene, this.camera);
    this.renderer.render(this.scene, this.camera);
  }

  private updateCameraForAspect(aspect: number): void {
    // 依 FOV 精準計算桌機橫屏與行動裝置直立螢幕皆能完整框住整台機台（含頂部狀態列安全留白）
    const vFovRad = (this.camera.fov * Math.PI) / 180;
    const tanHalfV = Math.tan(vFovRad * 0.5);

    // 完整包覆範圍：寬含左票疊到右大紅球 (~19.2)，高含頂部狀態列＋跑馬燈留白到前方大彈珠盒 (~32.8)
    const needW = 19.2;
    const needH = 32.8;
    const distForH = needH / 2 / tanHalfV;
    const distForW = needW / 2 / (tanHalfV * Math.max(0.38, aspect));
    const dist = Math.max(42.2, distForH, distForW);

    // 2.5D 俯視角方向向量（手機直立稍微拉平一點讓機台在垂直螢幕中更飽滿好點）
    const isPortrait = aspect < 0.85;
    const dirY = isPortrait ? 0.8 : 0.765;
    const dirZ = isPortrait ? 0.6 : 0.644;
    const targetX = -0.35; // 微微偏左補償最左側已折疊彩票疊
    const targetY = -1.55;
    const targetZ = isPortrait ? 0.1 : 0.35;

    this.camera.position.set(targetX, targetY + dist * dirY, targetZ + dist * dirZ);
    this.camera.lookAt(targetX, targetY, targetZ);
    this.camera.aspect = aspect;
    this.camera.updateProjectionMatrix();
  }

  resize(): void {
    const w = this.container.clientWidth;
    const h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h);
    this.updateCameraForAspect(w / h);
  }

  private buildCabinet(
    woodTex: THREE.CanvasTexture,
    playfieldTex: THREE.CanvasTexture,
    lanes: LaneDef[]
  ): void {
    const woodMat = new THREE.MeshStandardMaterial({
      map: woodTex,
      roughness: 0.56,
      metalness: 0.06
    });
    const darkWoodMat = new THREE.MeshStandardMaterial({
      map: woodTex,
      color: 0x7c4829,
      roughness: 0.64,
      metalness: 0.04
    });

    const playfieldMat = new THREE.MeshStandardMaterial({
      map: playfieldTex,
      roughness: 0.36,
      metalness: 0.04
    });
    const boardMesh = new THREE.Mesh(
      new THREE.BoxGeometry(BOARD.width, BOARD.height, 0.7),
      playfieldMat
    );
    boardMesh.position.set(0, 0, -0.35);
    boardMesh.receiveShadow = true;
    this.boardGroup.add(boardMesh);

    const wallT = 0.76;
    const wallH = 1.48;
    const wallZ = wallH * 0.5 - 0.55;

    const leftWall = new THREE.Mesh(
      new THREE.BoxGeometry(wallT, BOARD.height + wallT * 2, wallH),
      woodMat
    );
    leftWall.position.set(-BOARD.halfWidth - wallT * 0.5, 0, wallZ);
    leftWall.castShadow = true;
    leftWall.receiveShadow = true;
    this.boardGroup.add(leftWall);
    this.leftFrameMesh = leftWall;

    const rightWall = new THREE.Mesh(
      new THREE.BoxGeometry(wallT, BOARD.height + wallT * 2, wallH),
      woodMat
    );
    rightWall.position.set(BOARD.halfWidth + wallT * 0.5, 0, wallZ);
    rightWall.castShadow = true;
    rightWall.receiveShadow = true;
    this.boardGroup.add(rightWall);
    this.rightFrameMesh = rightWall;

    const topWall = new THREE.Mesh(new THREE.BoxGeometry(BOARD.width, wallT, wallH), woodMat);
    topWall.position.set(0, BOARD.halfHeight + wallT * 0.5, wallZ);
    topWall.castShadow = true;
    topWall.receiveShadow = true;
    this.boardGroup.add(topWall);

    const bottomWall = new THREE.Mesh(
      new THREE.BoxGeometry(BOARD.width + wallT * 2, 1.38, wallH + 0.65),
      darkWoodMat
    );
    bottomWall.position.set(0, -BOARD.halfHeight - 0.68, wallZ - 0.25);
    bottomWall.castShadow = true;
    bottomWall.receiveShadow = true;
    this.boardGroup.add(bottomWall);

    const underBody = new THREE.Mesh(
      new THREE.BoxGeometry(BOARD.width + wallT * 1.6, BOARD.height + wallT * 1.4, 2.3),
      darkWoodMat
    );
    underBody.position.set(0, -0.1, -1.75);
    underBody.castShadow = true;
    underBody.receiveShadow = true;
    this.boardGroup.add(underBody);

    // 頂部彎木弧形內導軌
    const archWallH = 0.72;
    const archSegs = 44;
    const brassRailMat = new THREE.MeshStandardMaterial({
      color: 0xc98a4b,
      roughness: 0.4,
      metalness: 0.28
    });
    for (let i = 0; i < archSegs; i++) {
      const a0 = (i / archSegs) * Math.PI;
      const a1 = ((i + 1) / archSegs) * Math.PI;
      const x0 = Math.cos(a0) * BOARD.archRadius;
      const y0 = BOARD.archCenterY + Math.sin(a0) * BOARD.archRadius;
      const x1 = Math.cos(a1) * BOARD.archRadius;
      const y1 = BOARD.archCenterY + Math.sin(a1) * BOARD.archRadius;
      const len = Math.hypot(x1 - x0, y1 - y0) + 0.04;
      const angle = Math.atan2(y1 - y0, x1 - x0);

      const seg = new THREE.Mesh(new THREE.BoxGeometry(len, 0.22, archWallH), brassRailMat);
      seg.position.set((x0 + x1) * 0.5, (y0 + y1) * 0.5, archWallH * 0.5);
      seg.rotation.z = angle;
      seg.castShadow = true;
      this.boardGroup.add(seg);
    }

    // 發射滑道內隔板
    const shooterLen = BOARD.shooterWallTopY - -BOARD.halfHeight;
    const shooterWall = new THREE.Mesh(
      new THREE.BoxGeometry(0.2, shooterLen, 0.72),
      woodMat
    );
    shooterWall.position.set(
      BOARD.shooterWallX,
      (-BOARD.halfHeight + BOARD.shooterWallTopY) * 0.5,
      0.36
    );
    shooterWall.castShadow = true;
    shooterWall.receiveShadow = true;
    this.boardGroup.add(shooterWall);

    // 球道底部橡膠緩衝條
    const cushionLen = BOARD.shooterWallX - -BOARD.halfWidth;
    const cushion = new THREE.Mesh(
      new THREE.BoxGeometry(cushionLen, 0.32, 0.5),
      new THREE.MeshStandardMaterial({ color: 0x7c1818, roughness: 0.85 })
    );
    cushion.position.set(
      (-BOARD.halfWidth + BOARD.shooterWallX) * 0.5,
      BOARD.laneBottomY - 0.16,
      0.25
    );
    this.boardGroup.add(cushion);

    // 經典 12 球道隔板與發光跑燈模組
    const dividerMat = new THREE.MeshStandardMaterial({
      color: 0xdcb46a,
      roughness: 0.3,
      metalness: 0.65
    });
    const divHeight = BOARD.laneTopY - BOARD.laneBottomY;
    for (let i = 1; i < lanes.length; i++) {
      const div = new THREE.Mesh(new THREE.BoxGeometry(0.11, divHeight, 0.62), dividerMat);
      div.position.set(lanes[i].xMin, (BOARD.laneBottomY + BOARD.laneTopY) * 0.5, 0.31);
      div.castShadow = true;
      this.boardGroup.add(div);
    }

    lanes.forEach((lane) => {
      const w = lane.xMax - lane.xMin - 0.16;
      const plateMat = new THREE.MeshStandardMaterial({
        color: 0x1a0c08,
        emissive: 0x000000,
        emissiveIntensity: 0,
        roughness: 0.22,
        metalness: 0.08
      });
      const plate = new THREE.Mesh(new THREE.BoxGeometry(w, 1.9, 0.08), plateMat);
      plate.position.set(lane.xCenter, BOARD.laneBottomY + 1.05, 0.045);
      this.boardGroup.add(plate);

      const bulbMat = new THREE.MeshStandardMaterial({
        color: 0x2a1410,
        emissive: 0x000000,
        emissiveIntensity: 0,
        roughness: 0.14,
        metalness: 0.05
      });
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.22, 16, 16), bulbMat);
      bulb.position.set(lane.xCenter, BOARD.laneTopY - 0.36, 0.18);
      this.boardGroup.add(bulb);

      this.laneVisuals.push({ plateMat, bulbMat });
    });
  }

  /** 建立機台最上方：還原原本順序 [倍率, 投入顆數, 投入洞口]，並附未投珠高亮環與鮮紅燕尾箭頭 */
  private buildTopHeaderAndFeeder(woodTex: THREE.CanvasTexture): {
    hitbox: THREE.Mesh;
    ringMat: THREE.MeshStandardMaterial;
    pulseRing: THREE.Mesh;
    pulseRingMat: THREE.MeshBasicMaterial;
    arrowMesh: THREE.Mesh;
    lampMat: THREE.MeshStandardMaterial;
    anchor: THREE.Object3D;
  } {
    const headerWoodMat = new THREE.MeshStandardMaterial({
      map: woodTex,
      color: 0x6e3518,
      roughness: 0.52,
      metalness: 0.08
    });

    // 1. 機台正上方復古木頭看板箱體
    const marqueeBox = new THREE.Mesh(
      new THREE.BoxGeometry(BOARD.width + 1.5, 2.35, 1.6),
      headerWoodMat
    );
    marqueeBox.position.set(0, BOARD.halfHeight + 1.5, 0.58);
    marqueeBox.castShadow = true;
    marqueeBox.receiveShadow = true;
    this.boardGroup.add(marqueeBox);

    // 2. [左] 倍率 LED 數位框
    const multLedMat = new THREE.MeshStandardMaterial({
      map: this.multLedPanel.texture,
      emissiveMap: this.multLedPanel.texture,
      emissive: 0xffffff,
      emissiveIntensity: 0.92,
      roughness: 0.25
    });
    const multLedPlane = new THREE.Mesh(new THREE.PlaneGeometry(4.15, 1.95), multLedMat);
    multLedPlane.position.set(-4.55, BOARD.halfHeight + 1.52, 1.4);
    this.boardGroup.add(multLedPlane);

    // 3. [中] 投入顆數 LED 數位框（緊接倍率右側，還原原本順序）
    const betLedMat = new THREE.MeshStandardMaterial({
      map: this.betLedPanel.texture,
      emissiveMap: this.betLedPanel.texture,
      emissive: 0xffffff,
      emissiveIntensity: 0.92,
      roughness: 0.25
    });
    const betLedPlane = new THREE.Mesh(new THREE.PlaneGeometry(4.15, 1.95), betLedMat);
    betLedPlane.position.set(-0.05, BOARD.halfHeight + 1.52, 1.4);
    this.boardGroup.add(betLedPlane);

    // 4. [右] 實機同款「復古黃色漏斗投珠槽」（寬大敞口集珠漏斗＋底端入珠洞＋累積彈珠顯示）
    const feedGroup = new THREE.Group();
    feedGroup.position.set(BOARD.topFeedX, BOARD.topFeedY, 1.38);
    this.boardGroup.add(feedGroup);

    const yellowHopperMat = new THREE.MeshStandardMaterial({
      color: 0xf4b626,
      roughness: 0.36,
      metalness: 0.08
    });
    const yellowInnerMat = new THREE.MeshStandardMaterial({
      color: 0xd99614,
      roughness: 0.44,
      metalness: 0.06
    });

    // 漏斗長方形底座背板
    const backPlate = new THREE.Mesh(new THREE.BoxGeometry(2.35, 2.55, 0.2), yellowHopperMat);
    backPlate.position.set(0, 0.12, 0.04);
    backPlate.castShadow = true;
    backPlate.receiveShadow = true;
    feedGroup.add(backPlate);

    // 漏斗左／右／上三側加高圍牆，形成敞口漏斗槽
    const leftSide = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.25, 0.72), yellowHopperMat);
    leftSide.position.set(-1.08, 0.25, 0.4);
    leftSide.castShadow = true;
    feedGroup.add(leftSide);

    const rightSide = new THREE.Mesh(new THREE.BoxGeometry(0.18, 2.25, 0.72), yellowHopperMat);
    rightSide.position.set(1.08, 0.25, 0.4);
    rightSide.castShadow = true;
    feedGroup.add(rightSide);

    const topLip = new THREE.Mesh(new THREE.BoxGeometry(2.34, 0.18, 0.72), yellowHopperMat);
    topLip.position.set(0, 1.32, 0.4);
    topLip.castShadow = true;
    feedGroup.add(topLip);

    // 漏斗內左右兩塊 V 形導流斜板，把累積在上方漏斗槽的彈珠自然導向底端圓洞！
    const leftSlope = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.16, 0.62), yellowInnerMat);
    leftSlope.position.set(-0.62, -0.36, 0.38);
    leftSlope.rotation.z = -0.52;
    feedGroup.add(leftSlope);

    const rightSlope = new THREE.Mesh(new THREE.BoxGeometry(1.02, 0.16, 0.62), yellowInnerMat);
    rightSlope.position.set(0.62, -0.36, 0.38);
    rightSlope.rotation.z = 0.52;
    feedGroup.add(rightSlope);

    // 漏斗前上方的經典橫向半罩擋板（仿照片黃色漏斗上半部造型，防止整把倒珠彈飛）
    const frontHood = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.52, 0.14), yellowHopperMat);
    frontHood.position.set(0, 0.96, 0.74);
    frontHood.rotation.x = 0.28;
    frontHood.castShadow = true;
    feedGroup.add(frontHood);

    // 底端收口圓形入珠黑洞（位於漏斗最下方中央 y = -0.66）
    const holeY = -0.66;
    const holeCollar = new THREE.Mesh(
      new THREE.CylinderGeometry(0.58, 0.5, 0.36, 24),
      yellowHopperMat
    );
    holeCollar.rotation.x = Math.PI / 2;
    holeCollar.position.set(0, holeY, 0.2);
    feedGroup.add(holeCollar);

    const hole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 0.36, 0.42, 22),
      new THREE.MeshBasicMaterial({ color: 0x050303 })
    );
    hole.rotation.x = Math.PI / 2;
    hole.position.set(0, holeY, 0.22);
    feedGroup.add(hole);

    // 漏斗內累積鋼珠預置槽位（由底端洞口往上方寬槽逐層堆疊，最多同時視覺顯示 28 顆！）
    const funnelSlots: Array<[number, number, number]> = [
      // 最底層靠近入珠洞口（最先被吞進洞裡）
      [0.0, -0.42, 0.36],
      [-0.38, -0.05, 0.36],
      [0.05, -0.02, 0.36],
      [0.44, -0.04, 0.36],
      // 中下層
      [-0.68, 0.32, 0.36],
      [-0.24, 0.34, 0.36],
      [0.22, 0.35, 0.36],
      [0.66, 0.32, 0.36],
      // 中上層
      [-0.72, 0.7, 0.36],
      [-0.28, 0.72, 0.36],
      [0.18, 0.72, 0.36],
      [0.64, 0.7, 0.36],
      // 最上層靠頂緣
      [-0.62, 1.02, 0.36],
      [-0.18, 1.04, 0.36],
      [0.26, 1.03, 0.36],
      [0.68, 1.0, 0.36],
      // 第二層疊高（整把倒珠滿出來時的立體堆積感！）
      [-0.18, 0.14, 0.62],
      [0.22, 0.16, 0.62],
      [-0.5, 0.48, 0.62],
      [-0.04, 0.5, 0.62],
      [0.42, 0.48, 0.62],
      [-0.48, 0.84, 0.62],
      [0.0, 0.86, 0.62],
      [0.46, 0.84, 0.62],
      // 第三層頂堆
      [-0.22, 0.36, 0.84],
      [0.2, 0.38, 0.84],
      [-0.18, 0.7, 0.84],
      [0.22, 0.7, 0.84]
    ];
    for (const [sx, sy, sz] of funnelSlots) {
      const m = new THREE.Mesh(this.ballGeo, this.ballMat);
      m.position.set(sx, sy, sz);
      m.userData.baseX = sx;
      m.userData.baseY = sy;
      m.userData.baseZ = sz;
      m.castShadow = true;
      m.visible = false;
      feedGroup.add(m);
      this.funnelMarbles.push(m);
    }

    // 漏斗口高光提示外框光環
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xfacc15,
      emissiveIntensity: 1.2,
      roughness: 0.18
    });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.62, 0.08, 14, 32), ringMat);
    ring.position.set(0, holeY, 0.44);
    feedGroup.add(ring);

    // 未投珠時持續外擴淡出的 Highlight 光暈波紋環（圍繞漏斗中央）
    const pulseRingMat = new THREE.MeshBasicMaterial({
      color: 0xffd166,
      transparent: true,
      opacity: 0.75,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const pulseRing = new THREE.Mesh(new THREE.RingGeometry(1.15, 1.42, 36), pulseRingMat);
    pulseRing.position.set(0, 0.12, 0.48);
    feedGroup.add(pulseRing);

    // 鮮紅色內凹燕尾三角形箭頭（仿附圖 1 造型），懸浮於黃色漏斗右側並朝左動態指向！
    const arrowShape = new THREE.Shape();
    arrowShape.moveTo(0, 0.72);
    arrowShape.lineTo(0.56, -0.58);
    arrowShape.lineTo(0, -0.18);
    arrowShape.lineTo(-0.56, -0.58);
    arrowShape.closePath();

    const arrowGeo = new THREE.ExtrudeGeometry(arrowShape, {
      depth: 0.1,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.025,
      bevelSegments: 2
    });
    arrowGeo.center();
    const arrowMat = new THREE.MeshStandardMaterial({
      color: 0xff1b24,
      emissive: 0xff141c,
      emissiveIntensity: 0.85,
      roughness: 0.22,
      metalness: 0.08
    });
    const arrowMesh = new THREE.Mesh(arrowGeo, arrowMat);
    arrowMesh.rotation.z = Math.PI / 2;
    arrowMesh.position.set(2.15, 0.12, 0.62);
    arrowMesh.castShadow = true;
    feedGroup.add(arrowMesh);

    const lampMat = new THREE.MeshStandardMaterial({
      color: 0xfacc15,
      emissive: 0xfacc15,
      emissiveIntensity: 0.5,
      roughness: 0.2
    });
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 16), lampMat);
    lamp.position.set(-1.35, 0.75, 0.24);
    feedGroup.add(lamp);

    // 加寬透明點擊／長按／拖放感應熱區（涵蓋整個黃色漏斗槽與箭頭區）
    const hitbox = new THREE.Mesh(
      new THREE.BoxGeometry(4.6, 3.4, 2.6),
      new THREE.MeshBasicMaterial({
        transparent: true,
        opacity: 0,
        depthWrite: false
      })
    );
    hitbox.position.set(0.4, 0.15, 0.45);
    feedGroup.add(hitbox);

    const anchor = new THREE.Object3D();
    anchor.position.set(0, 1.05, 0.65);
    feedGroup.add(anchor);

    // 5. 透明斜向入珠滑槽（從黃色漏斗底部圓洞導入右側發射滑道入口）
    const dx = BOARD.dropSpawnX - BOARD.topFeedX;
    const dy = BOARD.dropSpawnY - (BOARD.topFeedY + holeY);
    const chuteLen = Math.hypot(dx, dy);
    const chuteAngle = Math.atan2(dy, dx);
    const chuteMat = new THREE.MeshPhysicalMaterial({
      color: 0xfff3d6,
      transparent: true,
      opacity: 0.22,
      roughness: 0.12,
      metalness: 0.1
    });
    const chuteTube = new THREE.Mesh(
      new THREE.CylinderGeometry(0.3, 0.3, chuteLen, 16, 1, true),
      chuteMat
    );
    chuteTube.position.set(
      (BOARD.topFeedX + BOARD.dropSpawnX) * 0.5,
      (BOARD.topFeedY + holeY + BOARD.dropSpawnY) * 0.5,
      0.76
    );
    chuteTube.rotation.z = chuteAngle - Math.PI / 2;
    this.boardGroup.add(chuteTube);

    return { hitbox, ringMat, pulseRing, pulseRingMat, arrowMesh, lampMat, anchor };
  }

  /** 建立左下方 3D 實體「START / 開始」街機紅橘圓按鈕（參考實機照片左下方） */
  private buildStartArcadeButton(): void {
    const btnGroup = new THREE.Group();
    // 鑲嵌在機台左前下緣實木寬飾板頂面之上（z = 1.04 完整顯露 START / 開始 銘牌與立體大紅鈕）
    btnGroup.position.set(-4.35, -BOARD.halfHeight - 0.62, 1.04);
    this.boardGroup.add(btnGroup);

    // 復古暖米黃「START / 開始」銘牌底板
    const plateTex = createStartPlateTexture();
    const plate = new THREE.Mesh(
      new THREE.BoxGeometry(3.45, 1.32, 0.08),
      new THREE.MeshStandardMaterial({ map: plateTex, roughness: 0.42, metalness: 0.05 })
    );
    plate.position.set(0.32, 0, 0.04);
    plate.receiveShadow = true;
    btnGroup.add(plate);

    // 街機按鈕圓形外框底座（位於銘牌左側）
    const bezel = new THREE.Mesh(
      new THREE.CylinderGeometry(0.62, 0.68, 0.22, 28),
      new THREE.MeshStandardMaterial({ color: 0x2a1812, roughness: 0.35, metalness: 0.35 })
    );
    bezel.rotation.x = Math.PI / 2;
    bezel.position.set(-0.62, 0, 0.14);
    bezel.castShadow = true;
    btnGroup.add(bezel);

    // 亮面紅橘色圓形街機壓扣（會隨點擊真實下陷回彈！）
    this.startBtnCapMat = new THREE.MeshStandardMaterial({
      color: 0xe83316,
      emissive: 0xc21e0a,
      emissiveIntensity: 0.25,
      roughness: 0.16,
      metalness: 0.1
    });
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.49, 0.53, 0.28, 28), this.startBtnCapMat);
    cap.rotation.x = Math.PI / 2;
    cap.position.set(-0.62, 0, 0.28);
    cap.userData.restZ = 0.28;
    cap.castShadow = true;
    btnGroup.add(cap);
    this.startBtnCapMesh = cap;

    // 按鈕頂面貼上照片（掛在壓扣底下，按下時會跟著一起下陷回彈）
    const btnPhotoTex = new THREE.TextureLoader().load('./ball-marble.jpg');
    btnPhotoTex.colorSpace = THREE.SRGBColorSpace;
    btnPhotoTex.anisotropy = 8;
    const btnPhoto = new THREE.Mesh(
      new THREE.CircleGeometry(0.47, 32),
      new THREE.MeshBasicMaterial({ map: btnPhotoTex })
    );
    btnPhoto.rotation.x = -Math.PI / 2;
    btnPhoto.position.y = 0.142;
    cap.add(btnPhoto);

    // 投完珠等待按「開始」抽倍率時的外圍脈衝高亮光圈
    this.startBtnRingMat = new THREE.MeshBasicMaterial({
      color: 0xffe066,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false
    });
    const pulseRing = new THREE.Mesh(new THREE.RingGeometry(0.66, 0.86, 32), this.startBtnRingMat);
    pulseRing.position.set(-0.62, 0, 0.24);
    pulseRing.visible = false;
    btnGroup.add(pulseRing);
    this.startBtnRingMesh = pulseRing;

    // 加寬透明點擊熱區（覆蓋整個 START / 開始銘牌與大紅鈕，手機手指一按就中！）
    const hitbox = new THREE.Mesh(
      new THREE.BoxGeometry(3.9, 1.85, 1.4),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
    );
    hitbox.position.set(0.32, 0, 0.35);
    btnGroup.add(hitbox);
    this.startBtnHitbox = hitbox;
  }

  private buildPinsAndBumpers(pins: PinDef[]): void {
    const nailMat = new THREE.MeshStandardMaterial({
      color: 0xe6edf5,
      metalness: 0.92,
      roughness: 0.16
    });
    const washerMat = new THREE.MeshStandardMaterial({
      color: 0xb92b27,
      roughness: 0.6
    });
    const brassCapMat = new THREE.MeshStandardMaterial({
      color: 0xffcf5c,
      metalness: 0.82,
      roughness: 0.22
    });

    pins.forEach((pin, index) => {
      if (pin.kind === 'bumper') {
        const group = new THREE.Group();
        group.position.set(pin.x, pin.y, 0);

        const ringMat = new THREE.MeshStandardMaterial({
          color: pin.color ?? 0xe63946,
          emissive: pin.color ?? 0xe63946,
          emissiveIntensity: 0.12,
          roughness: 0.42,
          metalness: 0.08
        });
        const ring = new THREE.Mesh(
          new THREE.CylinderGeometry(pin.radius, pin.radius * 1.04, 0.54, 24),
          ringMat
        );
        ring.rotation.x = Math.PI / 2;
        ring.position.z = 0.27;
        ring.castShadow = true;
        group.add(ring);

        const band = new THREE.Mesh(
          new THREE.CylinderGeometry(pin.radius * 1.02, pin.radius * 1.02, 0.14, 24),
          new THREE.MeshStandardMaterial({ color: 0xfff8e7, roughness: 0.5 })
        );
        band.rotation.x = Math.PI / 2;
        band.position.z = 0.29;
        group.add(band);

        const cap = new THREE.Mesh(
          new THREE.CylinderGeometry(pin.radius * 0.58, pin.radius * 0.65, 0.12, 20),
          brassCapMat
        );
        cap.rotation.x = Math.PI / 2;
        cap.position.z = 0.59;
        group.add(cap);

        this.boardGroup.add(group);
        this.bumperVisuals.set(index, { group, ringMat, hitAnim: 0 });
        return;
      }

      const g = new THREE.Group();
      g.position.set(pin.x, pin.y, 0);

      const postH = pin.kind === 'divider_cap' ? 0.64 : 0.6;
      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(pin.radius * 0.78, pin.radius * 0.85, postH, 12),
        pin.kind === 'divider_cap' ? brassCapMat : nailMat
      );
      post.rotation.x = Math.PI / 2;
      post.position.z = postH * 0.5;
      post.castShadow = true;
      g.add(post);

      const head = new THREE.Mesh(
        new THREE.SphereGeometry(pin.radius * 1.05, 12, 10),
        pin.kind === 'divider_cap' ? brassCapMat : nailMat
      );
      head.scale.set(1, 1, 0.55);
      head.position.z = postH;
      g.add(head);

      if (pin.kind === 'nail') {
        const washer = new THREE.Mesh(
          new THREE.CylinderGeometry(pin.radius * 1.35, pin.radius * 1.35, 0.06, 12),
          washerMat
        );
        washer.rotation.x = Math.PI / 2;
        washer.position.z = 0.03;
        g.add(washer);
      }

      this.boardGroup.add(g);
    });
  }

  private buildOneWayGate(): THREE.Mesh {
    const gateAx = BOARD.shooterWallX;
    const gateAy = BOARD.shooterWallTopY + 0.1;
    const gateBx = 6.12;
    const gateBy = 6.72;
    const len = Math.hypot(gateBx - gateAx, gateBy - gateAy);
    const angle = Math.atan2(gateBy - gateAy, gateBx - gateAx);

    const geo = new THREE.BoxGeometry(len, 0.08, 0.56);
    geo.translate(len * 0.5, 0, 0);

    const mat = new THREE.MeshStandardMaterial({
      color: 0xffd166,
      metalness: 0.85,
      roughness: 0.2,
      transparent: true,
      opacity: 0.78
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(gateAx, gateAy, 0.34);
    mesh.rotation.z = angle;
    mesh.userData.baseAngle = angle;
    this.boardGroup.add(mesh);
    return mesh;
  }

  private buildPlunger(): {
    rodGroup: THREE.Group;
    springMesh: THREE.Mesh;
    knobMat: THREE.MeshStandardMaterial;
    hitbox: THREE.Mesh;
  } {
    const group = new THREE.Group();
    group.position.set(BOARD.shooterCenterX, 0, 0.32);
    this.boardGroup.add(group);

    const metalMat = new THREE.MeshStandardMaterial({
      color: 0xdbe3ec,
      metalness: 0.94,
      roughness: 0.16
    });

    const bushing = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.34, 0.9, 20), metalMat);
    bushing.position.set(0, -BOARD.halfHeight - 0.58, 0);
    group.add(bushing);

    const springAnchorY = -BOARD.halfHeight + 0.08;
    const springRestLen = BOARD.plungerRestY - springAnchorY - 0.18;
    const helixPoints: THREE.Vector3[] = [];
    const turns = 9;
    const segs = 120;
    const radius = 0.23;
    for (let i = 0; i <= segs; i++) {
      const t = i / segs;
      const angle = t * turns * Math.PI * 2;
      helixPoints.push(
        new THREE.Vector3(Math.cos(angle) * radius, t * springRestLen, Math.sin(angle) * radius)
      );
    }
    const springGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(helixPoints), 140, 0.045, 8, false);
    const springMesh = new THREE.Mesh(
      springGeo,
      new THREE.MeshStandardMaterial({ color: 0xc2cbd6, metalness: 0.9, roughness: 0.24 })
    );
    springMesh.position.set(0, springAnchorY, 0);
    springMesh.userData.restLen = springRestLen;
    group.add(springMesh);

    const rodGroup = new THREE.Group();
    group.add(rodGroup);

    const rodLen = 4.9;
    const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, rodLen, 16), metalMat);
    rod.position.set(0, BOARD.plungerRestY - rodLen * 0.5 - 0.1, 0);
    rod.castShadow = true;
    rodGroup.add(rod);

    const tip = new THREE.Mesh(
      new THREE.CylinderGeometry(0.3, 0.26, 0.24, 18),
      new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.78 })
    );
    tip.position.set(0, BOARD.plungerRestY - 0.12, 0);
    rodGroup.add(tip);

    // 拉桿大紅球貼上雷射眼照片（橫向重複兩次，正反兩面各一張）
    const knobTex = new THREE.TextureLoader().load('./laser.jpg');
    knobTex.colorSpace = THREE.SRGBColorSpace;
    knobTex.wrapS = THREE.RepeatWrapping;
    knobTex.repeat.set(2, 1);
    knobTex.anisotropy = 8;
    const knobMat = new THREE.MeshStandardMaterial({
      color: 0xc8c8c8,
      map: knobTex,
      emissive: 0x595959,
      emissiveMap: knobTex,
      emissiveIntensity: 0.35,
      roughness: 0.18,
      metalness: 0.15
    });
    const knobY = BOARD.plungerRestY - rodLen - 0.1;
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.75, 24, 24), knobMat);
    knob.position.set(0, knobY, 0);
    knob.castShadow = true;
    rodGroup.add(knob);

    const collar = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.26, 16), metalMat);
    collar.position.set(0, knobY + 0.64, 0);
    rodGroup.add(collar);

    const hitbox = new THREE.Mesh(
      new THREE.BoxGeometry(3.4, 8.6, 3.0),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
    );
    hitbox.position.set(0, -11.4, 0.2);
    group.add(hitbox);

    return { rodGroup, springMesh, knobMat, hitbox };
  }

  private buildGlassCover(): void {
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.1,
      roughness: 0.08,
      metalness: 0.05,
      reflectivity: 0.9,
      depthWrite: false
    });
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(BOARD.width, BOARD.height), glassMat);
    glass.position.set(0, 0, 0.88);
    this.boardGroup.add(glass);
  }

  /** 前方中區：金屬退珠滑槽口 ＋ 加大版實木彈珠盒（可容納大量退珠，亦可抓珠往上投） */
  private buildMarblePayoutTray(): {
    group: THREE.Group;
    hitbox: THREE.Mesh;
    lampMat: THREE.MeshStandardMaterial;
  } {
    const group = new THREE.Group();
    // 移至機台正中前方，搭配寬大實木集珠盒！
    group.position.set(0.65, -BOARD.halfHeight - 2.65, -0.42);
    this.boardGroup.add(group);

    // 機台前下緣的金屬退珠出口（出珠口）
    const spoutMat = new THREE.MeshStandardMaterial({
      color: 0x3b424d,
      metalness: 0.85,
      roughness: 0.28
    });
    const spout = new THREE.Mesh(new THREE.BoxGeometry(2.3, 0.7, 1.15), spoutMat);
    spout.position.set(0, 1.28, 0.45);
    spout.castShadow = true;
    group.add(spout);

    const spoutHole = new THREE.Mesh(
      new THREE.BoxGeometry(1.55, 0.74, 0.56),
      new THREE.MeshBasicMaterial({ color: 0x050505 })
    );
    spoutHole.position.set(0, 1.24, 0.32);
    group.add(spoutHole);

    const lampMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x38bdf8,
      emissiveIntensity: 0.45,
      roughness: 0.2
    });
    const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.14, 12, 12), lampMat);
    lamp.position.set(0.88, 1.1, 0.78);
    group.add(lamp);

    // 加大版實木集珠盒（5.4 x 2.85，圍邊更厚實大氣）
    const boxW = 5.4;
    const boxH = 2.85;
    const trayWoodMat = new THREE.MeshStandardMaterial({
      color: 0x4b2412,
      roughness: 0.65
    });
    const base = new THREE.Mesh(new THREE.BoxGeometry(boxW, boxH, 0.18), trayWoodMat);
    base.receiveShadow = true;
    group.add(base);

    const rimMat = new THREE.MeshStandardMaterial({ color: 0x6b3519, roughness: 0.52 });
    const rimH = 0.68;
    const frontRim = new THREE.Mesh(new THREE.BoxGeometry(boxW, 0.22, rimH), rimMat);
    frontRim.position.set(0, -boxH * 0.5 + 0.11, rimH * 0.5 - 0.04);
    frontRim.castShadow = true;
    group.add(frontRim);
    const leftRim = new THREE.Mesh(new THREE.BoxGeometry(0.22, boxH, rimH), rimMat);
    leftRim.position.set(-boxW * 0.5 + 0.11, 0, rimH * 0.5 - 0.04);
    leftRim.castShadow = true;
    group.add(leftRim);
    const rightRim = new THREE.Mesh(new THREE.BoxGeometry(0.22, boxH, rimH), rimMat);
    rightRim.position.set(boxW * 0.5 - 0.11, 0, rimH * 0.5 - 0.04);
    rightRim.castShadow = true;
    group.add(rightRim);

    // 預先擺好 96 顆集珠盒鋼珠槽位（10 x 4 層疊，大獎退珠超滿超壯觀！）
    const cols = 10;
    const rows = 4;
    for (let i = 0; i < 96; i++) {
      const layer = Math.floor(i / (cols * rows));
      const idxInLayer = i % (cols * rows);
      const r = Math.floor(idxInLayer / cols);
      const c = idxInLayer % cols;
      const jitterX = (((i * 19) % 11) - 5) * 0.015;
      const jitterY = (((i * 23) % 11) - 5) * 0.015;

      const m = new THREE.Mesh(this.ballGeo, this.ballMat);
      m.position.set(
        -2.16 + c * 0.48 + (layer % 2) * 0.14 + jitterX,
        -0.96 + r * 0.52 + (layer % 2) * 0.12 + jitterY,
        0.33 + layer * 0.33
      );
      m.castShadow = true;
      m.visible = false;
      group.add(m);
      this.trayMarbles.push(m);
    }

    // 集珠盒抓珠熱區
    const hitbox = new THREE.Mesh(
      new THREE.BoxGeometry(boxW + 0.4, boxH + 0.5, 2.0),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
    );
    hitbox.position.set(0, 0, 0.5);
    group.add(hitbox);

    return { group, hitbox, lampMat };
  }

  /** 前方左區：實體紙本出票機（彩票出口移至左邊、由上往下吐出、點擊可每10張對折收進票疊） */
  private buildTicketDispenser(): {
    group: THREE.Group;
    stripMesh: THREE.Mesh;
    stripGeo: THREE.PlaneGeometry;
    stripMat: THREE.MeshStandardMaterial;
    hitbox: THREE.Mesh;
    anchor: THREE.Object3D;
    basePositions: Float32Array;
    ledMat: THREE.MeshStandardMaterial;
    stackMesh: THREE.Mesh;
  } {
    const dispenserGroup = new THREE.Group();
    // 移至機台前下緣左側！
    dispenserGroup.position.set(-4.45, -BOARD.halfHeight - 1.42, 0.05);
    this.boardGroup.add(dispenserGroup);

    const steelMat = new THREE.MeshStandardMaterial({
      color: 0x2c323a,
      metalness: 0.84,
      roughness: 0.3
    });
    const bezel = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.48, 1.55), steelMat);
    bezel.castShadow = true;
    dispenserGroup.add(bezel);

    // 向下導引的復古金色出票口外唇
    const goldTrim = new THREE.Mesh(
      new THREE.BoxGeometry(2.35, 0.52, 0.44),
      new THREE.MeshStandardMaterial({ color: 0xd4a038, metalness: 0.85, roughness: 0.25 })
    );
    goldTrim.position.set(0, -0.05, 0.08);
    dispenserGroup.add(goldTrim);

    // 黑色窄長出票狹縫
    const slot = new THREE.Mesh(
      new THREE.BoxGeometry(1.98, 0.56, 0.16),
      new THREE.MeshBasicMaterial({ color: 0x050505 })
    );
    slot.position.set(0, -0.06, 0.08);
    dispenserGroup.add(slot);

    const ledMat = new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      emissive: 0x22c55e,
      emissiveIntensity: 0.45,
      roughness: 0.2
    });
    const led = new THREE.Mesh(new THREE.SphereGeometry(0.14, 14, 14), ledMat);
    led.position.set(1.42, -0.18, 0.38);
    dispenserGroup.add(led);

    // 高細分動態連續紙本彩票條（支援每 10 張 Z 字手風琴折疊！）
    const segsY = 48;
    const stripGeo = new THREE.PlaneGeometry(1.86, 1.0, 4, segsY);
    stripGeo.translate(0, -0.5, 0);
    const basePositions = new Float32Array(stripGeo.attributes.position.array);

    const stripMat = new THREE.MeshStandardMaterial({
      map: this.ticketTex,
      emissive: 0x3b2a0a,
      emissiveIntensity: 0,
      roughness: 0.72,
      metalness: 0.02,
      side: THREE.DoubleSide
    });
    const stripMesh = new THREE.Mesh(stripGeo, stripMat);
    stripMesh.position.set(0, -0.24, 0.1);
    stripMesh.castShadow = true;
    stripMesh.visible = false;
    dispenserGroup.add(stripMesh);

    // 加寬透明點擊熱區（覆蓋垂落的整段紙本彩票，點彩票直接啟動對折收票！）
    const hitbox = new THREE.Mesh(
      new THREE.BoxGeometry(2.6, 5.2, 2.2),
      new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false })
    );
    hitbox.position.set(0, -2.5, -0.35);
    dispenserGroup.add(hitbox);

    // 浮動提示錨點
    const anchor = new THREE.Object3D();
    anchor.position.set(0, -2.15, 0.2);
    dispenserGroup.add(anchor);

    // 出票機左側已折疊收好的實體彩票疊（越收越高！）
    const stackGroup = new THREE.Group();
    stackGroup.position.set(-7.35, -BOARD.halfHeight - 2.65, -0.55);
    this.boardGroup.add(stackGroup);

    const stackSidesMat = new THREE.MeshStandardMaterial({ color: 0xf2d179, roughness: 0.8 });
    const stackTopMat = new THREE.MeshStandardMaterial({ map: this.ticketTex, roughness: 0.72 });
    const stackMesh = new THREE.Mesh(new THREE.BoxGeometry(1.85, 1.32, 1.0), [
      stackSidesMat,
      stackSidesMat,
      stackSidesMat,
      stackSidesMat,
      stackTopMat,
      stackSidesMat
    ]);
    stackMesh.position.set(0, 0, 0.05);
    stackMesh.scale.set(1, 1, 0.01);
    stackMesh.visible = false;
    stackMesh.castShadow = true;
    stackGroup.add(stackMesh);

    return {
      group: dispenserGroup,
      stripMesh,
      stripGeo,
      stripMat,
      hitbox,
      anchor,
      basePositions,
      ledMat,
      stackMesh
    };
  }

  /** 更新頂部左右兩格紅光 LED 數位看板：[左] 倍率、[右] 投入顆數 */
  updateLedDisplay(multiplier: number | null, betCount: number, isRolling: boolean): void {
    const multStr = multiplier !== null ? `${String(multiplier).padStart(2, '0')}X` : '--';
    const betStr = String(betCount).padStart(2, '0');
    drawSingleLedPanel(
      this.multLedPanel,
      '倍 率',
      multStr,
      isRolling ? '#ff9f1c' : '#ff1e2d',
      isRolling ? '#ffe066' : '#ff3b4e'
    );
    drawSingleLedPanel(this.betLedPanel, '投入顆數', betStr, '#ff9f1c', '#ffd166');
  }

  /** 同步集珠盆內顯示的實體鋼珠數量 */
  setTrayMarbleCount(count: number): void {
    const show = Math.min(this.trayMarbles.length, Math.max(0, count));
    for (let i = 0; i < this.trayMarbles.length; i++) {
      this.trayMarbles[i].visible = i < show;
    }
  }

  /** 同步黃色漏斗槽內目前累積等待進入洞口的鋼珠數（隨倒珠堆高、隨進洞慢慢變少） */
  setFunnelMarbleCount(count: number, swallowedOne = false): void {
    this.funnelMarbleCount = Math.max(0, count);
    if (swallowedOne) {
      this.funnelSwallowAnim = 1.0;
    }
    const visibleCount = Math.min(this.funnelMarbles.length, this.funnelMarbleCount);
    for (let i = 0; i < this.funnelMarbles.length; i++) {
      this.funnelMarbles[i].visible = i < visibleCount;
    }
  }

  /** 控制左下方「START / 開始」按鈕是否進入待按呼吸發亮狀態 */
  setStartButtonReady(ready: boolean): void {
    this.isStartBtnReady = ready;
  }

  /** 觸發左下「START / 開始」大紅鈕真實下壓回彈動畫 */
  triggerStartButtonPress(): void {
    this.startBtnPressAnim = 1.0;
  }

  /** 加碼／倒珠動畫：一顆銀亮鋼珠落入黃色漏斗槽（或被漏斗底洞吞入） */
  spawnTopBonusFeedAnimation(): void {
    this.topFeedFlash = 1.0;
    const mesh = new THREE.Mesh(this.ballGeo, this.ballMat);
    mesh.castShadow = true;
    const jitterX = (Math.random() - 0.5) * 1.1;
    const jitterY = 0.1 + Math.random() * 0.7;
    mesh.position.set(BOARD.topFeedX + jitterX, BOARD.topFeedY + jitterY, 2.7);
    this.boardGroup.add(mesh);
    this.flyingBalls.push({
      mesh,
      progress: 0,
      kind: 'top_bonus',
      targetX: BOARD.topFeedX + jitterX * 0.65,
      targetY: BOARD.topFeedY + jitterY * 0.7,
      targetZ: 1.75
    });
  }

  /** 中洞退珠動畫：從前方中央金屬退珠口「嘩啦啦」噴出一顆實體鋼珠落進超大集珠盒 */
  spawnPayoutMarbleAnimation(): void {
    this.trayFlash = 1.0;
    const mesh = new THREE.Mesh(this.ballGeo, this.ballMat);
    mesh.castShadow = true;
    mesh.position.set(0, 1.2, 0.38);
    this.trayGroup.add(mesh);

    this.flyingBalls.push({
      mesh,
      progress: 0,
      kind: 'payout',
      targetX: (Math.random() - 0.5) * 4.1,
      targetY: -0.95 + Math.random() * 1.75,
      targetZ: 0.48
    });
  }

  flashTopFeed(): void {
    this.topFeedFlash = 1.0;
  }

  /** 控制「尚未投入彈珠」時的投珠口 Highlight 光環與鮮紅燕尾箭頭動態指向 */
  setFeedPromptActive(active: boolean): void {
    this.isFeedPromptActive = active;
  }

  /** 切換彈珠檯背景臉龐的情緒反應（興奮／爆擊／難過／拍打驚嚇等） */
  setFaceMood(mood: FaceMood, duration = 0): void {
    this.boardFace.setMood(mood, duration);
  }

  triggerBumperHit(pinIndex: number): void {
    const vis = this.bumperVisuals.get(pinIndex);
    if (vis) vis.hitAnim = 1.0;
  }

  triggerLaneCelebration(laneIndex: number): void {
    this.celebrationLane = laneIndex;
    this.celebrationTimer = 2.4;
  }

  setPendingTickets(count: number, pulse = false): void {
    this.targetPendingTickets = count;
    if (pulse) this.ticketDispensePulse = 1.0;
  }

  isFoldingTickets(): boolean {
    return this.foldState.active;
  }

  /** 點擊彩票後啟動「每 10 張對折一次」的 Z 字手風琴折疊並收入左側票疊 */
  startFoldAndCollectTickets(
    hangingCount: number,
    collectedTotal: number,
    onFoldStep: (foldIdx: number) => void,
    onDone: () => void
  ): void {
    if (this.foldState.active || hangingCount <= 0) return;
    // 每 10 張對折 1 次（至少 1 折，視覺上限 7 折避免等過久）
    const totalFolds = Math.min(7, Math.max(1, Math.ceil(hangingCount / 10)));
    this.foldState = {
      active: true,
      totalFolds,
      currentFold: 0,
      foldProgress: 0,
      flyProgress: 0,
      startVisualUnits: Math.min(3.5, Math.max(0.8, this.displayedTickets * 0.82)),
      collectedTotal,
      onFoldStep,
      onDone
    };
    onFoldStep(0);
  }

  /** 取得機台上方投珠口在瀏覽器畫面上的 2D 座標 */
  getTopFeedScreenPos(): { x: number; y: number } {
    const v = new THREE.Vector3();
    this.topFeedWorldAnchor.getWorldPosition(v);
    v.project(this.camera);
    const rect = this.renderer.domElement.getBoundingClientRect();
    return {
      x: rect.left + (v.x * 0.5 + 0.5) * rect.width,
      y: rect.top + (-v.y * 0.5 + 0.5) * rect.height
    };
  }

  /** 取得左前出票口紙本彩票的螢幕 2D 座標（給「點擊收彩票」精簡浮動提示用） */
  getTicketScreenPos(): { x: number; y: number } {
    const v = new THREE.Vector3();
    this.ticketAnchor.getWorldPosition(v);
    v.project(this.camera);
    const rect = this.renderer.domElement.getBoundingClientRect();
    return {
      x: rect.left + (v.x * 0.5 + 0.5) * rect.width,
      y: rect.top + (-v.y * 0.5 + 0.5) * rect.height
    };
  }

  /** 更新經典 12 洞亮燈（高倍亮 1 洞用耀眼金紅閃爍，中低倍多洞用濃紅霓虹燈） */
  updateLights(round: RoundConfig, shuffleScanIndex: number | null = null): void {
    const pulse = 0.5 + 0.5 * Math.sin(this.elapsed * 9.0);
    const fastBlink = 0.5 + 0.5 * Math.sin(this.elapsed * 18.0);
    const isHighRisk = round.spec?.isHighRisk ?? false;

    this.laneVisuals.forEach((vis, idx) => {
      if (shuffleScanIndex !== null) {
        const isScan =
          idx === shuffleScanIndex || idx === (shuffleScanIndex + 4) % this.laneVisuals.length;
        vis.plateMat.color.setHex(isScan ? 0xffb703 : 0x1a0c08);
        vis.plateMat.emissive.setHex(isScan ? 0xff9e00 : 0x000000);
        vis.plateMat.emissiveIntensity = isScan ? 1.15 : 0;
        vis.bulbMat.color.setHex(isScan ? 0xffe169 : 0x2a1410);
        vis.bulbMat.emissive.setHex(isScan ? 0xffb703 : 0x000000);
        vis.bulbMat.emissiveIntensity = isScan ? 1.5 : 0;
        return;
      }

      if (this.celebrationTimer > 0 && this.celebrationLane === idx) {
        const strobe = Math.sin(this.elapsed * 32) > 0;
        vis.plateMat.color.setHex(strobe ? 0xffd166 : 0xd90429);
        vis.plateMat.emissive.setHex(strobe ? 0xffb703 : 0xd90429);
        vis.plateMat.emissiveIntensity = strobe ? 1.4 : 0.9;
        vis.bulbMat.color.setHex(0xffffff);
        vis.bulbMat.emissive.setHex(strobe ? 0xffe066 : 0xff2a44);
        vis.bulbMat.emissiveIntensity = 1.8;
        return;
      }

      const isLit = round.litLanes.has(idx);
      if (isLit) {
        if (isHighRisk) {
          // 6/8/10 倍高風險亮燈洞：耀眼暖金黃急閃
          vis.plateMat.color.setHex(0xffc300);
          vis.plateMat.emissive.setHex(0xff9e00);
          vis.plateMat.emissiveIntensity = 0.85 + fastBlink * 0.65;
          vis.bulbMat.color.setHex(0xffe169);
          vis.bulbMat.emissive.setHex(0xffb703);
          vis.bulbMat.emissiveIntensity = 1.2 + fastBlink * 0.9;
        } else {
          // 2/4 倍穩健亮燈洞：濃郁復古正紅霓虹
          vis.plateMat.color.setHex(0xd90429);
          vis.plateMat.emissive.setHex(0xb8001f);
          vis.plateMat.emissiveIntensity = 0.65 + pulse * 0.3;
          vis.bulbMat.color.setHex(0xff2a44);
          vis.bulbMat.emissive.setHex(0xd90429);
          vis.bulbMat.emissiveIntensity = 0.95 + pulse * 0.45;
        }
      } else {
        vis.plateMat.color.setHex(0x1a0c08);
        vis.plateMat.emissive.setHex(0x000000);
        vis.plateMat.emissiveIntensity = 0;
        vis.bulbMat.color.setHex(0x2a1410);
        vis.bulbMat.emissive.setHex(0x000000);
        vis.bulbMat.emissiveIntensity = 0;
      }
    });
  }

  private setRayFromClient(clientX: number, clientY: number): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
  }

  hitTestPlunger(clientX: number, clientY: number): boolean {
    this.setRayFromClient(clientX, clientY);
    return (
      this.raycaster.intersectObjects(
        [this.plungerHitbox, this.plungerRodGroup, this.plungerSpringMesh],
        true
      ).length > 0
    );
  }

  hitTestTopFeed(clientX: number, clientY: number): boolean {
    this.setRayFromClient(clientX, clientY);
    if (this.raycaster.intersectObject(this.topFeedHitbox, false).length > 0) {
      return true;
    }
    // 加上 2D 寬容半徑（方便拖曳鋼珠到上方投珠口放手）
    const p = this.getTopFeedScreenPos();
    return Math.hypot(clientX - p.x, clientY - p.y) < 68;
  }

  hitTestMarbleTray(clientX: number, clientY: number): boolean {
    this.setRayFromClient(clientX, clientY);
    return this.raycaster.intersectObject(this.trayHitbox, false).length > 0;
  }

  /** 觸發整座 3D 彈珠檯拍打震動動畫（dirX: +1 往右晃, -1 往左晃） */
  triggerCabinetShake(dirX: number, dirY = 0.5): void {
    this.shakeVelX += dirX * 9.5;
    this.shakeVelZ -= dirY * 6.0;
  }

  /** 偵測是否點擊到機台左木框或右木框（直接點木框就能親手拍打機台！） */
  hitTestSideFrame(clientX: number, clientY: number): 'left' | 'right' | null {
    this.setRayFromClient(clientX, clientY);
    if (this.raycaster.intersectObject(this.leftFrameMesh, false).length > 0) return 'left';
    if (this.raycaster.intersectObject(this.rightFrameMesh, false).length > 0) return 'right';
    return null;
  }

  hitTestTickets(clientX: number, clientY: number): boolean {
    if (!this.ticketStripMesh.visible || this.foldState.active) return false;
    this.setRayFromClient(clientX, clientY);
    return (
      this.raycaster.intersectObjects([this.ticketHitbox, this.ticketStripMesh], false).length > 0
    );
  }

  /** 偵測是否點擊左下方 3D 實體「START / 開始」街機按鈕 */
  hitTestStartButton(clientX: number, clientY: number): boolean {
    this.setRayFromClient(clientX, clientY);
    return (
      this.raycaster.intersectObjects([this.startBtnHitbox, this.startBtnCapMesh], false).length > 0
    );
  }

  setInteractionStates(opts: {
    plungerHover: boolean;
    plungerDragging: boolean;
    topFeedHover: boolean;
    startBtnHover: boolean;
    trayHover: boolean;
    ticketsHover: boolean;
    draggingMarble: boolean;
  }): void {
    this.isPlungerHovered = opts.plungerHover || opts.plungerDragging;
    this.isTopFeedHovered = opts.topFeedHover;
    this.isStartBtnHovered = opts.startBtnHover;
    this.isTrayHovered = opts.trayHover;
    this.isTicketsHovered = opts.ticketsHover;

    if (opts.plungerDragging || opts.draggingMarble) {
      this.renderer.domElement.style.cursor = 'grabbing';
    } else if (opts.plungerHover || opts.trayHover) {
      this.renderer.domElement.style.cursor = 'grab';
    } else if (opts.topFeedHover || opts.ticketsHover || opts.startBtnHover) {
      this.renderer.domElement.style.cursor = 'pointer';
    } else {
      this.renderer.domElement.style.cursor = 'default';
    }
  }

  update(dt: number, ball: BallState, plungerVisualPull: number): void {
    this.elapsed += dt;

    // 1. 主鋼珠更新
    if (ball.phase === 'idle') {
      this.ballMesh.visible = false;
      this.ballShadow.visible = false;
    } else {
      // 每顆新彈珠投入時把臉轉正（正面朝上、頭頂朝檯面上方）
      if (ball.phase === 'feeding' && this.lastBallPhase !== 'feeding') {
        this.ballQuat.identity();
        this.ballMesh.quaternion.identity();
      }
      this.ballMesh.visible = true;
      this.ballShadow.visible = ball.phase !== 'feeding';
      this.ballMesh.position.set(ball.x, ball.y, BALL_VISUAL_RADIUS + 0.01 + ball.zOffset);
      this.ballShadow.position.set(ball.x + 0.06, ball.y - 0.08, 0.015);

      const moveDist = Math.hypot(ball.dx, ball.dy);
      if (moveDist > 1e-5) {
        const axis = new THREE.Vector3(-ball.dy / moveDist, ball.dx / moveDist, 0);
        const dq = new THREE.Quaternion().setFromAxisAngle(axis, moveDist / BALL_VISUAL_RADIUS);
        this.ballQuat.premultiply(dq);
        this.ballMesh.quaternion.copy(this.ballQuat);
      }

      if (
        ball.phase === 'launching' &&
        ball.y > BOARD.shooterWallTopY &&
        ball.x > BOARD.shooterWallX - 0.2
      ) {
        this.gateSwing = Math.max(this.gateSwing, 0.9);
      }
    }

    this.lastBallPhase = ball.phase;

    // 1b. 更新檯面背景線條臉龐（眼球即時跟著鋼珠／漏斗累積珠／蓄力拉桿轉動！）
    const ballActive = ball.phase !== 'idle' && ball.phase !== 'settled';
    let lookTarget: { x: number; y: number } | null = null;
    if (ballActive) {
      lookTarget = { x: ball.x, y: ball.y };
    } else if (this.funnelMarbleCount > 0) {
      lookTarget = { x: BOARD.topFeedX, y: BOARD.topFeedY };
    } else if (ball.phase === 'settled') {
      lookTarget = { x: ball.x, y: ball.y };
    }
    this.boardFace.update(dt, {
      lookTarget,
      isChargingPlunger: plungerVisualPull > 0.12 && ball.phase === 'ready',
      plungerPull: plungerVisualPull,
      ballActive
    });

    // 2. 拉桿與 3D 螺旋彈簧壓縮
    const offset = plungerVisualPull * BOARD.plungerMaxPull;
    this.plungerRodGroup.position.y = -offset;
    const restLen = this.plungerSpringMesh.userData.restLen as number;
    this.plungerSpringMesh.scale.y = Math.max(0.28, restLen - offset) / restLen;

    const targetEmissive = this.isPlungerHovered ? 0.85 : 0.3 + plungerVisualPull * 0.65;
    this.plungerKnobMat.emissiveIntensity +=
      (targetEmissive - this.plungerKnobMat.emissiveIntensity) * Math.min(1, dt * 12);

    // 3. 上方投珠口 Highlight 光環、外擴波紋與鮮紅色燕尾箭頭移動指向動畫
    if (this.topFeedFlash > 0) {
      this.topFeedFlash = Math.max(0, this.topFeedFlash - dt * 3.2);
    }
    const feedPulse = 0.5 + 0.5 * Math.sin(this.elapsed * 6.0);

    if (this.isFeedPromptActive) {
      // 尚未投入彈珠：強烈暖金 Highlight + 外擴光環波紋 + 鮮紅燕尾箭頭左右推進指向洞口
      this.topFeedRingMat.color.setHex(this.isTopFeedHovered ? 0xfff3b0 : 0xffd166);
      this.topFeedRingMat.emissive.setHex(0xffb703);
      this.topFeedRingMat.emissiveIntensity =
        (this.isTopFeedHovered ? 2.2 : 1.15 + feedPulse * 0.95) + this.topFeedFlash * 1.4;

      this.topFeedPulseRing.visible = true;
      const waveT = (this.elapsed * 1.15) % 1;
      const waveScale = 1.0 + waveT * 0.72;
      this.topFeedPulseRing.scale.set(waveScale, waveScale, 1);
      this.topFeedPulseRingMat.opacity = (1 - waveT) * 0.85;

      this.topFeedArrowMesh.visible = true;
      // 箭頭沿 X 軸左右來回推進指向黃色漏斗
      const slide = Math.sin(this.elapsed * 6.8) * 0.34;
      const pop = 1 + Math.sin(this.elapsed * 6.8) * 0.07;
      this.topFeedArrowMesh.position.set(2.15 + slide, 0.12, 0.62);
      this.topFeedArrowMesh.scale.set(pop, pop, 1);
    } else {
      // 已投珠或滾球中：收起箭頭與外擴波紋，保持低調綠環（hover 時微亮提示仍可加碼）
      this.topFeedPulseRing.visible = false;
      this.topFeedArrowMesh.visible = false;
      this.topFeedRingMat.color.setHex(this.isTopFeedHovered ? 0xfacc15 : 0x22c55e);
      this.topFeedRingMat.emissive.setHex(this.isTopFeedHovered ? 0xfacc15 : 0x16a34a);
      this.topFeedRingMat.emissiveIntensity =
        (this.isTopFeedHovered ? 1.5 : 0.45) + this.topFeedFlash * 1.5;
    }

    // 3b. 黃色漏斗內累積鋼珠的微幅滾動下沉補位動畫（每次吞進 1 顆時整堆珠往下微微抖動一下！）
    if (this.funnelSwallowAnim > 0) {
      this.funnelSwallowAnim = Math.max(0, this.funnelSwallowAnim - dt * 7.5);
    }
    if (this.funnelMarbleCount > 0) {
      const visibleCount = Math.min(this.funnelMarbles.length, this.funnelMarbleCount);
      const dropJiggle = Math.sin(this.funnelSwallowAnim * Math.PI) * 0.11;
      for (let i = 0; i < visibleCount; i++) {
        const m = this.funnelMarbles[i];
        const bx = m.userData.baseX as number;
        const by = m.userData.baseY as number;
        const bz = m.userData.baseZ as number;
        const microRoll = Math.sin(this.elapsed * 9 + i * 1.7) * 0.015 * (0.3 + this.funnelSwallowAnim);
        m.position.set(bx + microRoll, by - dropJiggle, bz);
      }
    }

    // 3c. 左下方「START / 開始」街機紅橘大按鈕：待按發光脈衝＋真實下壓彈回！
    if (this.startBtnPressAnim > 0) {
      this.startBtnPressAnim = Math.max(0, this.startBtnPressAnim - dt * 6.5);
    }
    const restZ = this.startBtnCapMesh.userData.restZ as number;
    const pressDepth = Math.sin(this.startBtnPressAnim * Math.PI) * 0.15;
    this.startBtnCapMesh.position.z = restZ - pressDepth;

    if (this.isStartBtnReady) {
      const startPulse = 0.5 + 0.5 * Math.sin(this.elapsed * 7.5);
      this.startBtnCapMat.emissive.setHex(0xff3b14);
      this.startBtnCapMat.emissiveIntensity =
        (this.isStartBtnHovered ? 1.65 : 0.85 + startPulse * 0.75);
      this.startBtnRingMesh.visible = true;
      const sWave = (this.elapsed * 1.25) % 1;
      const sScale = 1 + sWave * 0.65;
      this.startBtnRingMesh.scale.set(sScale, sScale, 1);
      this.startBtnRingMat.opacity = (1 - sWave) * 0.85;
    } else {
      this.startBtnRingMesh.visible = false;
      this.startBtnCapMat.emissive.setHex(0x8c1608);
      this.startBtnCapMat.emissiveIntensity = this.isStartBtnHovered ? 0.65 : 0.22;
    }

    this.topFeedLampMat.emissiveIntensity = 0.4 + this.topFeedFlash * 2.4;

    // 4. 退珠口指示燈
    if (this.trayFlash > 0) {
      this.trayFlash = Math.max(0, this.trayFlash - dt * 3.5);
    }
    this.trayLampMat.emissiveIntensity =
      (this.isTrayHovered ? 1.4 : 0.4) + this.trayFlash * 2.2;

    // 5. 更新動態飛落鋼珠（加碼進上方漏斗 / 中洞嘩啦啦退珠掉進集珠盆）
    for (let i = this.flyingBalls.length - 1; i >= 0; i--) {
      const fb = this.flyingBalls[i];
      fb.progress += dt * (fb.kind === 'top_bonus' ? 3.8 : 2.9);

      if (fb.kind === 'top_bonus') {
        const u = Math.min(1, fb.progress);
        fb.mesh.position.set(fb.targetX, fb.targetY, 2.55 - u * u * 1.35);
      } else {
        // 退珠拋物線＋掉進集珠盆小彈跳一下
        const u = Math.min(1, fb.progress);
        const bounce = u < 0.7 ? Math.sin((u / 0.7) * Math.PI) * 0.75 : Math.sin(((u - 0.7) / 0.3) * Math.PI) * 0.22;
        fb.mesh.position.set(
          fb.targetX * u,
          0.92 + (fb.targetY - 0.92) * u,
          0.35 + bounce + (fb.targetZ - 0.35) * u
        );
      }

      if (fb.progress >= 1) {
        fb.mesh.parent?.remove(fb.mesh);
        this.flyingBalls.splice(i, 1);
      }
    }

    // 6. 單向檔片與橡皮圈動畫
    if (this.gateSwing > 0.001) {
      this.gateSwing = Math.max(0, this.gateSwing - dt * 5.2);
      const baseAngle = this.oneWayGateMesh.userData.baseAngle as number;
      this.oneWayGateMesh.rotation.z = baseAngle + Math.sin(this.gateSwing * Math.PI) * 0.55;
    }

    this.bumperVisuals.forEach((vis) => {
      if (vis.hitAnim > 0) {
        vis.hitAnim = Math.max(0, vis.hitAnim - dt * 6.5);
        const s = 1 + Math.sin(vis.hitAnim * Math.PI) * 0.22;
        vis.group.scale.set(s, s, 1);
        vis.ringMat.emissiveIntensity = 0.12 + vis.hitAnim * 1.4;
      }
    });

    if (this.celebrationTimer > 0) {
      this.celebrationTimer = Math.max(0, this.celebrationTimer - dt);
    }

    // 7. 拍打機台整機彈簧震動阻尼回彈
    if (
      Math.abs(this.shakeX) > 0.001 ||
      Math.abs(this.shakeZ) > 0.001 ||
      Math.abs(this.shakeVelX) > 0.01 ||
      Math.abs(this.shakeVelZ) > 0.01
    ) {
      const k = 420;
      const c = 22;
      this.shakeVelX += (-k * this.shakeX - c * this.shakeVelX) * dt;
      this.shakeVelZ += (-k * this.shakeZ - c * this.shakeVelZ) * dt;
      this.shakeX += this.shakeVelX * dt;
      this.shakeZ += this.shakeVelZ * dt;
      this.boardGroup.position.set(
        this.baseBoardPos.x + this.shakeX,
        this.baseBoardPos.y,
        this.baseBoardPos.z + this.shakeZ
      );
      this.boardGroup.rotation.z = -this.shakeX * 0.038;
    } else {
      this.boardGroup.position.copy(this.baseBoardPos);
      this.boardGroup.rotation.z = 0;
    }

    // 8. 實體紙本彩票動畫
    this.updateTicketVisuals(dt);

    this.renderer.render(this.scene, this.camera);
  }

  private updateTicketVisuals(dt: number): void {
    const pos = this.ticketStripGeo.attributes.position as THREE.BufferAttribute;

    // 1. 每 10 張對折一次的 Z 字手風琴實體折疊動畫！
    if (this.foldState.active) {
      const fs = this.foldState;
      this.ticketStripMesh.visible = true;
      this.ticketStripMat.emissiveIntensity = 0.25;

      // 仍在逐段對折階段
      if (fs.currentFold < fs.totalFolds) {
        fs.foldProgress += dt * 3.85; // 每折約 0.26 秒，節奏明快清脆！
        if (fs.foldProgress >= 1) {
          fs.foldProgress = 0;
          fs.currentFold++;
          if (fs.currentFold < fs.totalFolds) {
            fs.onFoldStep?.(fs.currentFold);
          }
        }

        const totalLen = Math.max(0.95, fs.startVisualUnits * 1.35);
        const segCount = Math.max(2, fs.totalFolds + 1);
        const segLen = totalLen / segCount;
        // 計算目前已收折的進度（從底端往上一段一段翻折 180° 疊成一疊厚紙磚！）
        const activeFoldFromBottom = Math.min(fs.totalFolds - 1, fs.currentFold);
        const completedBottomFolds = fs.currentFold;
        const angleRad = Math.min(1, fs.foldProgress) * Math.PI;

        for (let i = 0; i < pos.count; i++) {
          const bx = this.ticketBasePositions[i * 3];
          const by = this.ticketBasePositions[i * 3 + 1]; // [0, -1]
          const u = -by; // 0 = 出票口, 1 = 尾端
          const segPos = u * segCount;
          const segIdxFromTop = Math.min(segCount - 1, Math.floor(segPos));
          const localU = segPos - segIdxFromTop; // 0~1 in this segment
          const idxFromBottom = segCount - 1 - segIdxFromTop;

          if (idxFromBottom < completedBottomFolds) {
            // 已經對折好的區段：整齊疊在目前最下緣折線處，每一折略增厚度 (+z)
            const hingeY = -(segCount - 1 - completedBottomFolds) * segLen;
            const flipDir = idxFromBottom % 2 === 0 ? 1 : -1;
            const foldedY = hingeY - (flipDir > 0 ? (1 - localU) : localU) * segLen;
            const stackZ = 0.08 + (completedBottomFolds - idxFromBottom) * 0.075;
            pos.setXYZ(i, bx, foldedY, stackZ);
          } else if (idxFromBottom === activeFoldFromBottom && fs.currentFold < fs.totalFolds) {
            // 正在執行 180° 對折翻轉的這 10 張區段！
            const hingeY = -(segCount - 1 - activeFoldFromBottom) * segLen;
            const distFromHinge = localU * segLen;
            const outY = hingeY - Math.cos(angleRad) * distFromHinge;
            const liftZ = Math.sin(angleRad) * distFromHinge * 0.85 + 0.06;
            pos.setXYZ(i, bx, outY, liftZ);
          } else {
            // 上方尚未折到的區段：自然朝下垂掛
            const outY = -u * totalLen;
            const dropZ = -0.18 * u;
            pos.setXYZ(i, bx, outY, dropZ);
          }
        }
        pos.needsUpdate = true;
        this.ticketStripGeo.computeVertexNormals();
        return;
      }

      // 全部對折完成 → 俐落飛入左側實體彩票堆！
      fs.flyProgress += dt * 3.4;
      const t = Math.min(1, fs.flyProgress);
      const ease = t * t * (3 - 2 * t);
      this.ticketStripMesh.position.set(-ease * 2.9, -0.24 - ease * 1.15, 0.1 + Math.sin(t * Math.PI) * 0.85);
      this.ticketStripMesh.rotation.z = ease * 0.35;
      this.ticketStripMat.opacity = Math.max(0, 1 - t * 1.1);
      this.ticketStripMat.transparent = true;

      if (fs.flyProgress >= 1) {
        const doneCb = fs.onDone;
        const collected = fs.collectedTotal;
        fs.active = false;
        this.displayedTickets = 0;
        this.targetPendingTickets = 0;
        this.ticketStripMesh.visible = false;
        this.ticketStripMesh.position.set(0, -0.24, 0.1);
        this.ticketStripMesh.rotation.z = 0;
        this.ticketStripMat.opacity = 1;
        this.ticketStripMat.transparent = false;
        this.ticketStripMat.emissiveIntensity = 0;

        // 更新左側實體彩票疊厚度！
        if (collected > 0) {
          this.ticketStackMesh.visible = true;
          const height = Math.min(2.6, 0.14 + collected * 0.022);
          this.ticketStackMesh.scale.set(1, 1, height);
          this.ticketStackMesh.position.z = 0.05 + height * 0.5;
        }
        doneCb?.();
      }
      return;
    }

    // 2. 平滑推進「由上往下」吐票長度
    const diff = this.targetPendingTickets - this.displayedTickets;
    if (Math.abs(diff) > 0.005) {
      this.displayedTickets += diff * Math.min(1, dt * 11);
      this.ticketDispenserLedMat.emissive.setHex(0xfacc15);
      this.ticketDispenserLedMat.emissiveIntensity = 1.6 + Math.sin(this.elapsed * 26) * 0.8;
    } else {
      this.displayedTickets = this.targetPendingTickets;
      this.ticketDispenserLedMat.emissive.setHex(this.displayedTickets > 0 ? 0x22c55e : 0x166534);
      this.ticketDispenserLedMat.emissiveIntensity = this.displayedTickets > 0 ? 1.4 : 0.25;
    }

    if (this.ticketDispensePulse > 0) {
      this.ticketDispensePulse = Math.max(0, this.ticketDispensePulse - dt * 6);
    }

    if (this.displayedTickets <= 0.02) {
      this.ticketStripMesh.visible = false;
      return;
    }

    this.ticketStripMesh.visible = true;
    // 待收票時給紙本彩票柔和呼吸微光（無須文字說明，玩家一眼就知道可以直接點彩票收好！）
    const readyGlow =
      Math.abs(diff) <= 0.005 ? 0.14 + (0.5 + 0.5 * Math.sin(this.elapsed * 4.5)) * 0.16 : 0;
    const hoverGlow = this.isTicketsHovered ? 0.45 : readyGlow;
    this.ticketStripMat.emissiveIntensity +=
      (hoverGlow - this.ticketStripMat.emissiveIntensity) * Math.min(1, dt * 12);

    const visualUnits = Math.min(3.4, this.displayedTickets * 0.82);
    const totalLen = Math.max(0.5, visualUnits * 1.32);

    // 修正貼圖捲動方向：正號 (+offset.y) 讓印字從上方出票縫由上往下吐出來！
    this.ticketTex.repeat.set(1, Math.max(0.35, visualUnits));
    this.ticketTex.offset.set(0, this.displayedTickets % 1);

    const sway = Math.sin(this.elapsed * 3.4) * 0.05 + this.ticketDispensePulse * 0.07;

    for (let i = 0; i < pos.count; i++) {
      const bx = this.ticketBasePositions[i * 3];
      const by = this.ticketBasePositions[i * 3 + 1]; // [0, -1]
      const u = -by; // 0 = 出票口, 1 = 紙帶最底端
      const s = u * totalLen;

      // 明確朝機台正下方 (-Y) 伸出，隨重力自然垂向桌面 (-Z) 並帶細微出票波浪
      const outY = -s * 0.96;
      const dropZ =
        -Math.pow(u, 1.35) * 0.95 + Math.sin(u * 6.0 - this.elapsed * 4.5) * 0.045 * u;
      const waveX = bx + Math.sin(u * 3.8 - this.elapsed * 3.2) * sway * u;

      pos.setXYZ(i, waveX, outY, dropZ);
    }
    pos.needsUpdate = true;
    this.ticketStripGeo.computeVertexNormals();
  }
}
