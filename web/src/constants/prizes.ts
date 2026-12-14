export interface PlushColliderPart {
  pos: [number, number, number];
  half: [number, number, number];
  w: number;
}

export interface PrizeSpec {
  index: number;
  shortName: string;
  label: string;
  title: string;
  difficultyText: string;
  rewardSol: number;
  imgSrc: string;
  frontAccent: string;
  frontBg: string;
  sideAccent: string;
  sideBg: string;
  isSquare: boolean;
  isPlush: boolean;
  isPusher?: boolean;
  isCapsule?: boolean;
  plushGeoSrc?: string;
  plushParts?: PlushColliderPart[];
  strategyTip: string;
  w: number;
  h: number;
  d: number;
  mass: number;
  friction: number;
  /** 실제 피규어/인형/캡슐 내부 편심 무게중심 (로컬 X, Y, Z) */
  comOffset: [number, number, number];
}

export interface PhysicsTuning {
  /** 집게 닫힘 모터 최대 힘/토크 */
  closeTorque: number;
  /** 집게 들어올림 유지 토크 */
  liftTorque: number;
  /** 하강 시 집게 힌지 유연성 토크 */
  descendFlexTorque: number;
  /** 크레인 최대 하강 누르기 힘 (N) */
  downPressForce: number;
  /** 중앙 빨간 실리콘 링 마찰 계수 */
  barRingFriction: number;
  /** 집게 실리콘 끝단 마찰 계수 */
  clawTipFriction: number;
  /** 상품 무게 배율 */
  massScale: number;
  /** 무게중심 편심 적용 여부 */
  useComOffset: boolean;
  /** 시뮬레이션 속도 (1.0 = 실시간, 0.5 = 슬로우모션) */
  timeScale: number;
  /** 물리 콜라이더 와이어프레임 디버그 표시 */
  showColliders: boolean;
}

export const DEFAULT_PHYSICS_TUNING: PhysicsTuning = {
  closeTorque: 3.0,
  liftTorque: 3.0,
  descendFlexTorque: 4.2,
  downPressForce: 15,
  barRingFriction: 1.19,
  clawTipFriction: 0.62,
  massScale: 1.5,
  useComOffset: true,
  timeScale: 1.0,
  showColliders: false,
};

export const SANDBOX_DEFAULT_PHYSICS_TUNING: PhysicsTuning = {
  ...DEFAULT_PHYSICS_TUNING,
};

/**
 * 슬롯별(0~13) 개별 가챠판 물리/기구 프로필
 */
export interface MachineProfile {
  redBarHalfZ: number;
  outerBarHalfZ: number;
  outerBarY: number;
  headScale: number;
  armLengthScale: number;
  armSizeScale: number;
  closeTorque: number;
  liftTorque: number;
  clawTipFriction: number;
  /**
   * 피규어 기계 세팅 (2026-12-06, 2단계)
   *  - bridge(기본): 넓은 다리 — 상자를 옆으로 돌려 빼기
   *  - narrow: 좁은 다리 세로 끼우기 — 봉 간격이 상자 폭보다 좁아 한쪽 끝을 들어 세워야 빠짐
   *  - slope: 경사 밀기 — 앞으로 기운 판의 턱에 걸린 상자의 앞 끝을 들어 턱을 넘기기
   */
  setup?: 'bridge' | 'narrow' | 'slope';
  /** slope 세팅: 판 기울기(도) · 턱 높이 */
  slope?: { deg: number; stopH: number };
  /** 12-07 slope: 들어 올린 뒤 앞줄까지 운반하다가 놓을 때 운반 중 집게가 풀리는 정도 (rad) · 끝까지 꽉 쥐는 판 확률 */
  slopeCarryRelax?: number;
  slopeHold?: number;
  /** 12-07 인형 기계: 집게 발 수 (4 기본 · 3 삼발이 · 2 양갈래) */
  prongs?: 2 | 3 | 4;
  /** 12-07 인형 기계: 파워 집게(꽉 잡는 판) 확률 (기본 0.22) */
  strongChance?: number;
  /** 12-07 인형 기계: 보통 판에서 운반 중 집게가 풀리는 정도 (기본 0.48 rad) */
  plushLoose?: number;
  /** 12-07 인형 기계: 배출구 (안쪽 x · 뒤 z · 가드 높이) */
  chute?: { inX: number; backZ: number; wallH: number };
  /** 12-07 대형 뽑기 줄 끊기(CUT): 줄 흔들림 x/z 폭 · 주기(초) · 줄 z 위치 · 칼날 바 편도 시간(초) · PERFECT/GOOD 판정 거리 · 한 판 CUT 횟수 */
  cut?: { ax: number; az: number; period: number; rz: number; zf?: number; barSec: number; perfect: number; good: number; cuts: number };
}

export const MACHINE_PROFILES: readonly MachineProfile[] = [
  // #1 페른(피규어)
  { redBarHalfZ: 0.406, outerBarHalfZ: 1.02, outerBarY: 1.06, headScale: 1.00, armLengthScale: 1.00, armSizeScale: 1.00, closeTorque: 3.0, liftTorque: 3.0, clawTipFriction: 0.62 }, // 12-06 순수 물리 · 봉 여유 0.04 (평균 10판 목표)
  // #2 마린(인형)
  { redBarHalfZ: 0.455, outerBarHalfZ: 1.02, outerBarY: 1.06, headScale: 1.08, armLengthScale: 1.04, armSizeScale: 1.05, closeTorque: 5.0, liftTorque: 5.0, clawTipFriction: 0.96 },
  // #3 렘(피규어)
  { redBarHalfZ: 0.436, outerBarHalfZ: 0.96, outerBarY: 1.04, headScale: 1.08, armLengthScale: 1.08, armSizeScale: 0.92, closeTorque: 2.8, liftTorque: 2.6, clawTipFriction: 0.55, setup: 'slope', slope: { deg: 12.5, stopH: 0.07 }, slopeHold: 0.3 }, // 12-06 2단계: 경사 밀기 (시뮬 약 10판)
  // #4 프리렌(피규어)
  { redBarHalfZ: 0.391, outerBarHalfZ: 1.05, outerBarY: 1.08, headScale: 0.96, armLengthScale: 0.96, armSizeScale: 1.04, closeTorque: 3.6, liftTorque: 3.5, clawTipFriction: 0.72, setup: 'narrow' }, // 12-15 빨간 Bar 간격 10→12(+20%) 확대 (0.341→0.391, 내경 0.502→0.602)
  // #5 타야마(인형)
  { redBarHalfZ: 0.455, outerBarHalfZ: 1.02, outerBarY: 1.06, headScale: 0.96, armLengthScale: 0.96, armSizeScale: 0.92, closeTorque: 5.0, liftTorque: 5.0, clawTipFriction: 0.85, prongs: 3, plushLoose: 0.6 }, // 12-07 삼발이 (시뮬 약 8판)
  // #6 바니카(피규어)
  { redBarHalfZ: 0.560, outerBarHalfZ: 1.08, outerBarY: 1.09, headScale: 1.10, armLengthScale: 1.06, armSizeScale: 1.06, closeTorque: 3.4, liftTorque: 3.0, clawTipFriction: 0.64 }, // 12-06 순수 물리 · 정사각형 상자라 옆으로 세워 빼기 (평균 10판 목표)
  // #7 루시(피규어)
  { redBarHalfZ: 0.437, outerBarHalfZ: 0.98, outerBarY: 1.05, headScale: 1.06, armLengthScale: 1.05, armSizeScale: 0.94, closeTorque: 2.9, liftTorque: 2.7, clawTipFriction: 0.58, setup: 'narrow' }, // 12-11 빨간 Bar 간격 15% 추가 확대 (0.380→0.437, 내경 0.694)
  // #8 미쿠(인형)
  { redBarHalfZ: 0.455, outerBarHalfZ: 1.02, outerBarY: 1.06, headScale: 1.06, armLengthScale: 1.02, armSizeScale: 0.98, closeTorque: 5.0, liftTorque: 5.0, clawTipFriction: 0.91, strongChance: 0.38, plushLoose: 0.6 }, // 12-07 확률기: 보통 판은 헐겁고 파워 판(38%)은 꽉 (시뮬 약 8판)
  // #9 네즈코(피규어)
  { redBarHalfZ: 0.416, outerBarHalfZ: 1.00, outerBarY: 1.05, headScale: 1.04, armLengthScale: 1.03, armSizeScale: 0.98, closeTorque: 3.1, liftTorque: 2.9, clawTipFriction: 0.60 }, // 12-06 순수 물리 · 봉 여유 0.04 (평균 10판 목표)
  // #10 레제(피규어)
  { redBarHalfZ: 0.446, outerBarHalfZ: 0.95, outerBarY: 1.03, headScale: 1.12, armLengthScale: 1.12, armSizeScale: 0.90, closeTorque: 2.7, liftTorque: 2.5, clawTipFriction: 0.52, setup: 'slope', slope: { deg: 10, stopH: 0.07 }, slopeHold: 0.3 }, // 12-06 2단계: 경사 밀기 (시뮬 약 11판)
  // #11 산드로네(인형)
  { redBarHalfZ: 0.455, outerBarHalfZ: 1.02, outerBarY: 1.06, headScale: 1.02, armLengthScale: 0.98, armSizeScale: 1.04, closeTorque: 5.0, liftTorque: 5.0, clawTipFriction: 1.01, chute: { inX: -0.92, backZ: 0.74, wallH: 1.95 } }, // 12-07 좁고 높은 배출구 (시뮬 약 9판)
  // #12 시노부(피규어)
  { redBarHalfZ: 0.396, outerBarHalfZ: 1.03, outerBarY: 1.07, headScale: 0.98, armLengthScale: 0.98, armSizeScale: 1.02, closeTorque: 3.3, liftTorque: 3.2, clawTipFriction: 0.68 }, // 12-06 순수 물리 · 봉 여유 0.04 (평균 10판 목표)
  // #13 마키마(인형)
  { redBarHalfZ: 0.455, outerBarHalfZ: 1.02, outerBarY: 1.06, headScale: 1.00, armLengthScale: 1.00, armSizeScale: 0.96, closeTorque: 5.0, liftTorque: 5.0, clawTipFriction: 0.88, prongs: 2, plushLoose: 0.15, strongChance: 0.3 }, // 12-07 양갈래 2발 집게 (시뮬 약 11판)
  // #14 포켓몬(밀판 · 소형 캡슐 전용 4방향 스틸 집게, 2026-11-30 집게 파워 하향 + 리프트 유지힘 20%→30% 추가 하향)
  { redBarHalfZ: 0.455, outerBarHalfZ: 1.02, outerBarY: 1.06, headScale: 0.86, armLengthScale: 0.88, armSizeScale: 0.88, closeTorque: 4.3, liftTorque: 2.296, clawTipFriction: 1.05 },
  // #15 캡슐토이(크레인 없음 · 자리 맞춤용으로 #14 값 유지)
  { redBarHalfZ: 0.455, outerBarHalfZ: 1.02, outerBarY: 1.06, headScale: 0.86, armLengthScale: 0.88, armSizeScale: 0.88, closeTorque: 4.3, liftTorque: 2.296, clawTipFriction: 1.05 },
  // #16 회전판 크레인 (인형용 4집게)
  { redBarHalfZ: 0.455, outerBarHalfZ: 1.02, outerBarY: 1.06, headScale: 1.04, armLengthScale: 1.02, armSizeScale: 1.0, closeTorque: 5.0, liftTorque: 5.0, clawTipFriction: 0.92 },
  // #17 기믹 크레인 (인형용 4집게 · 무거운/미끄러운 상품이 있어 기본 집게)
  { redBarHalfZ: 0.455, outerBarHalfZ: 1.02, outerBarY: 1.06, headScale: 1.0, armLengthScale: 1.0, armSizeScale: 1.0, closeTorque: 5.0, liftTorque: 5.0, clawTipFriction: 0.9 },
  // #18 보아 핸콕 · #19 알베도 — 12-07 줄 끊기: 매달린 대형 인형 1개의 줄을 천장 칼날 바로 끊기
  { redBarHalfZ: 0.455, outerBarHalfZ: 1.02, outerBarY: 1.06, headScale: 1.0, armLengthScale: 1.0, armSizeScale: 1.0, closeTorque: 5.0, liftTorque: 5.0, clawTipFriction: 1.0, cut: { ax: 0.6, az: 0.95, zf: 0.61, period: 4.0, rz: -0.2, barSec: 1.9, perfect: 0.07, good: 0.2, cuts: 1 } }, // 핸콕: 좌우로만
  { redBarHalfZ: 0.455, outerBarHalfZ: 1.02, outerBarY: 1.06, headScale: 1.0, armLengthScale: 1.0, armSizeScale: 1.0, closeTorque: 5.0, liftTorque: 5.0, clawTipFriction: 1.0, cut: { ax: 0.55, az: 0.9, zf: 1.37, period: 5.2, rz: -0.25, barSec: 1.7, perfect: 0.065, good: 0.19, cuts: 1 } }, // 알베도: 타원(앞뒤로도)
  // #20 텐조인 아스카(시소) — 쇳덩이 들어올려 시소 지렛대 타격
  { redBarHalfZ: 0.455, outerBarHalfZ: 1.02, outerBarY: 1.06, headScale: 1.0, armLengthScale: 1.0, armSizeScale: 1.02, closeTorque: 7.5, liftTorque: 7.5, clawTipFriction: 1.15 },
  // #21 이노우에 오리히메(자석) — 전자석 자력 흡착 크레인
  { redBarHalfZ: 0.455, outerBarHalfZ: 1.02, outerBarY: 1.06, headScale: 1.04, armLengthScale: 1.0, armSizeScale: 1.0, closeTorque: 5.0, liftTorque: 5.0, clawTipFriction: 0.92 },
] as const;

export function getMachineProfile(machineIndex: number): MachineProfile {
  const safe = Math.max(0, Math.min(MACHINE_PROFILES.length - 1, Math.floor(machineIndex || 0)));
  return MACHINE_PROFILES[safe];
}

export function getDefaultTuningForMachine(machineIndex: number): PhysicsTuning {
  const p = getMachineProfile(machineIndex);
  return {
    ...DEFAULT_PHYSICS_TUNING,
    closeTorque: p.closeTorque,
    liftTorque: p.liftTorque,
    clawTipFriction: p.clawTipFriction,
  };
}

export const STAGE_PHYSICS = {
  BAR_Y: 0.72,
  BAR_RADIUS: 0.09,
  BAR_HALF_Z: 0.455,
  OUTER_BAR_Y: 1.06,
  OUTER_BAR_HALF_Z: 1.02,
  BAR_LENGTH: 3.6,

  DROP_Y_THRESHOLD: -0.28,
  CABINET_HALF_X: 1.78,
  CABINET_HALF_Z: 1.52,

  CLAW_HOME_X: -1.36,
  CLAW_HOME_Z: 1.42,
  CLAW_HOME_Y: 3.24,
  CLAW_MIN_X: -1.36,
  CLAW_MAX_X: 1.36,
  CLAW_MIN_Z: -1.18,
  CLAW_MAX_Z: 1.42,
  CLAW_DROP_Y: 1.44,
  CLAW_LIFT_Y: 3.04,
  MOVE_SPEED_X: 0.825,
  MOVE_SPEED_Z: 0.625,
  CLAW_DESCEND_SPEED: 0.475,
  CLAW_LIFT_SPEED: 0.58,
};

export const PRIZE_SPECS: PrizeSpec[] = [
  {
    index: 0,
    shortName: '1.페른(피규어)',
    label: '페른 피규어 #1',
    title: 'FERN',
    difficultyText: '난이도 5.5 (피규어)',
    rewardSol: 0.0015,
    imgSrc: '/assets/fern.png',
    frontAccent: '#e9d5ff',
    frontBg: '#6b21a8',
    sideAccent: '#c084fc',
    sideBg: '#3b0764',
    isSquare: false,
    isPlush: false,
    strategyTip: '균형 잡힌 중경량 피규어 박스. 프리렌보다 살짝 묵직하지만 회전 반경이 안정적이라 정석 브릿지 공략에 적합합니다.',
    w: 0.58,
    h: 0.54,
    d: 1.38,
    mass: 1.40,
    friction: 0.49,
    comOffset: [0.01, -0.03, 0.03],
  },
  {
    index: 1,
    shortName: '2.마린(인형)',
    label: '키타가와 마린 인형 #2',
    title: 'MARIN',
    difficultyText: '난이도 7 (인형)',
    rewardSol: 0.001,
    imgSrc: '/assets/kitagawa_marine_plush.png',
    frontAccent: '#fbcfe8',
    frontBg: '#be185d',
    sideAccent: '#f472b6',
    sideBg: '#500724',
    isSquare: false,
    isPlush: true,
    plushGeoSrc: '/assets/kitagawa_marine_plush_geo.json',
    plushParts: [
      { pos: [0.0, 0, -0.387], half: [0.139, 0.202, 0.14], w: 0.20 },
      { pos: [0.008, 0, -0.008], half: [0.467, 0.202, 0.21], w: 0.45 },
      { pos: [0.0, 0, 0.38], half: [0.488, 0.202, 0.147], w: 0.35 },
    ],
    strategyTip: '클래식 인형 가챠(5개 산개 배치 · 컴팩트 스틸 4방향 집게 · 4방향 조준)! 인형의 몸통·머리 중심을 집게로 정확히 물고 좌측 하단 WIN 구멍 위로 운반해 떨어뜨리세요.',
    w: 1.06,
    h: 0.46,
    d: 1.08,
    mass: 1.46,
    friction: 0.60,
    comOffset: [0, -0.03, 0.05],
  },
  {
    index: 2,
    shortName: '3.렘(피규어)',
    label: '렘 피규어 #3',
    title: 'REM',
    difficultyText: '난이도 7.5 (피규어)',
    rewardSol: 0.0025,
    imgSrc: '/assets/rem.png',
    frontAccent: '#bfdbfe',
    frontBg: '#1d4ed8',
    sideAccent: '#60a5fa',
    sideBg: '#172554',
    isSquare: false,
    isPlush: false,
    strategyTip: '【경사 당기기】 앞으로 기운 판 위 상자가 빨간 턱에 걸려 있어요. 이 기계는 집게가 상자를 집으면 그 자리에서 놓지 않고, 집은 채로 처음 출발한 앞줄까지 당겨 온 다음 놓습니다. 상자 앞쪽을 잘 물면 턱을 넘어 앞으로 끌려 나와요. 가끔 당기는 도중에 집게가 풀리기도 해요.',
    w: 0.64,
    h: 0.58,
    d: 1.52,
    mass: 1.64,
    friction: 0.53,
    comOffset: [-0.02, -0.04, 0.06],
  },
  {
    index: 3,
    shortName: '4.프리렌(피규어)',
    label: '프리렌 피규어 #4',
    title: 'FRIEREN',
    difficultyText: '난이도 5 (피규어)',
    rewardSol: 0.001,
    imgSrc: '/assets/frieren.png',
    frontAccent: '#bae6fd',
    frontBg: '#0369a1',
    sideAccent: '#7dd3fc',
    sideBg: '#0c4a6e',
    isSquare: false,
    isPlush: false,
    strategyTip: '【좁은 다리 · 세로 끼우기】 봉 간격이 상자 폭보다 좁아 돌려서는 안 빠집니다. 한쪽 끝을 들어 올려 상자를 세로로 세우면 얇은 면으로 봉 사이에 끼워져 빠집니다.',
    w: 0.54,
    h: 0.46, // 12-06 좁은 다리 세팅용 얇은 상자 (0.52→0.46)
    d: 1.32,
    mass: 1.25,
    friction: 0.48,
    comOffset: [0, -0.03, 0.04],
  },
  {
    index: 4,
    shortName: '5.타야마(인형)',
    label: '타야마 인형 #5',
    title: 'TAYAMA',
    difficultyText: '난이도 8 (인형)',
    rewardSol: 0.001,
    imgSrc: '/assets/tayama_plush.png',
    frontAccent: '#fecdd3',
    frontBg: '#881337',
    sideAccent: '#fb7185',
    sideBg: '#3b0712',
    isSquare: false,
    isPlush: true,
    plushGeoSrc: '/assets/tayama_plush_geo.json',
    plushParts: [
      { pos: [-0.022, 0, -0.56], half: [0.215, 0.194, 0.202], w: 0.30 },
      { pos: [0.033, 0, -0.011], half: [0.205, 0.194, 0.303], w: 0.44 },
      { pos: [-0.011, 0, 0.549], half: [0.143, 0.194, 0.212], w: 0.26 },
    ],
    strategyTip: '【삼발이 집게】 이 기계는 집게 발이 3개예요. 세 발이 인형을 감싸듯 잡아서 잘 들리지만 운반 중에 조금씩 풀려요. 고난도 클래식 인형 가챠(5개 산개 배치 · 컴팩트 스틸 4방향 집게 · 4방향 조준)! 롱 실루엣 때문에 중심을 살짝만 벗어나도 운반 중 미끄러질 수 있어 정밀 조준이 핵심입니다.',
    w: 0.52,
    h: 0.44,
    d: 1.56,
    mass: 1.60,
    friction: 0.62,
    comOffset: [0.01, -0.03, -0.04],
  },
  {
    index: 5,
    shortName: '6.바니카(피규어)',
    label: '바니카 피규어 #6',
    title: 'VANICA',
    difficultyText: '난이도 6.5 (피규어)',
    rewardSol: 0.002,
    imgSrc: '/assets/vanica.png',
    frontAccent: '#fda4af',
    frontBg: '#9f1239',
    sideAccent: '#fb7185',
    sideBg: '#4c0519',
    isSquare: true,
    isPlush: false,
    strategyTip: '와이드 정사각 피규어 박스. 평면 회전으로는 통과하지 않으므로 옆으로 세우거나 한쪽 모서리를 눌러 떨어뜨려야 합니다.',
    w: 0.90,
    h: 0.58,
    d: 1.08,
    mass: 1.58,
    friction: 0.50,
    comOffset: [0, -0.04, 0.04],
  },
  {
    index: 6,
    shortName: '7.루시(피규어)',
    label: '루시 피규어 #7',
    title: 'LUCY',
    difficultyText: '난이도 7 (피규어)',
    rewardSol: 0.0025,
    imgSrc: '/assets/lucy.png',
    frontAccent: '#a7f3d0',
    frontBg: '#065f46',
    sideAccent: '#34d399',
    sideBg: '#022c22',
    isSquare: false,
    isPlush: false,
    strategyTip: '【좁은 다리 · 세로 끼우기】 얇고 긴 상자라 봉 간격이 폭보다 좁습니다. 한쪽 끝을 들어 올려 세로로 세운 뒤 봉 사이로 미끄러뜨리세요.',
    w: 0.62,
    h: 0.42, // 12-06 좁은 다리 세팅용 얇은 상자 (0.58→0.42)
    d: 1.48,
    mass: 1.56,
    friction: 0.52,
    comOffset: [0.02, -0.03, 0.05],
  },
  {
    index: 7,
    shortName: '8.미쿠(인형)',
    label: '하쿠네 미쿠 인형 #8',
    title: 'MIKU',
    difficultyText: '난이도 7.5 (인형)',
    rewardSol: 0.001,
    imgSrc: '/assets/miku_plush.png',
    frontAccent: '#99f6e4',
    frontBg: '#0f766e',
    sideAccent: '#2dd4bf',
    sideBg: '#042f2e',
    isSquare: false,
    isPlush: true,
    plushGeoSrc: '/assets/miku_plush_geo.json',
    plushParts: [
      { pos: [0.041, 0, -0.517], half: [0.245, 0.194, 0.187], w: 0.24 },
      { pos: [0.0, 0, -0.01], half: [0.433, 0.194, 0.28], w: 0.44 },
      { pos: [-0.01, 0, 0.507], half: [0.423, 0.194, 0.196], w: 0.32 },
    ],
    strategyTip: '【확률기】 보통 판은 집게가 헐거워 금방 놓치지만, 가끔 "파워 집게" 판(꽉 잡는 판)이 걸리면 끝까지 꽉 쥐고 갑니다. 클래식 인형 가챠(5개 산개 배치 · 컴팩트 스틸 4방향 집게 · 4방향 조준)! 양갈래 트윈테일이 넓게 펼쳐져 있어 상단 몸통 중앙을 감싸듯 집어 좌측 WIN 구멍으로 운반하세요.',
    w: 0.94,
    h: 0.44,
    d: 1.44,
    mass: 1.52,
    friction: 0.61,
    comOffset: [0, -0.03, 0.04],
  },
  {
    index: 8,
    shortName: '9.네즈코(피규어)',
    label: '네즈코 피규어 #9',
    title: 'NEZUKO',
    difficultyText: '난이도 6 (피규어)',
    rewardSol: 0.002,
    imgSrc: '/assets/nezuko.png',
    frontAccent: '#fbcfe8',
    frontBg: '#be123c',
    sideAccent: '#f9a8d4',
    sideBg: '#881337',
    isSquare: false,
    isPlush: false,
    strategyTip: '표준 아케이드 규격 피규어 박스. 뒤쪽(-Z)에 무게중심이 살짝 실려 있어 앞모서리를 들어 돌리면 효과적입니다.',
    w: 0.60,
    h: 0.56,
    d: 1.44,
    mass: 1.48,
    friction: 0.50,
    comOffset: [0, -0.03, -0.05],
  },
  {
    index: 9,
    shortName: '10.레제(피규어)',
    label: '레제 피규어 #10',
    title: 'REZE',
    difficultyText: '난이도 8 (피규어)',
    rewardSol: 0.003,
    imgSrc: '/assets/reze.png',
    frontAccent: '#f5d0fe',
    frontBg: '#7e22ce',
    sideAccent: '#e879f9',
    sideBg: '#581c87',
    isSquare: false,
    isPlush: false,
    strategyTip: '【경사 당기기】 최고 중량 상자가 기운 판의 빨간 턱에 걸려 있어요. 집게가 상자를 집으면 집은 채로 처음 출발한 앞줄까지 당겨 온 다음 놓습니다. 앞쪽 끝을 물어 턱 너머로 끌어내 보세요. 무거워서 당기는 도중에 놓치기도 해요.',
    w: 0.66,
    h: 0.64,
    d: 1.58,
    mass: 1.76,
    friction: 0.54,
    comOffset: [-0.02, -0.04, 0.07],
  },
  {
    index: 10,
    shortName: '11.산드로네(인형)',
    label: '산드로네 인형 #11',
    title: 'SANDRONE',
    difficultyText: '난이도 6.5 (인형)',
    rewardSol: 0.001,
    imgSrc: '/assets/sandrone_plush.png',
    frontAccent: '#fde68a',
    frontBg: '#7f1d1d',
    sideAccent: '#f59e0b',
    sideBg: '#450a0a',
    isSquare: false,
    isPlush: true,
    plushGeoSrc: '/assets/sandrone_plush_geo.json',
    plushParts: [
      { pos: [0.05, 0, 0.02], half: [0.28, 0.21, 0.50], w: 0.45 },
      { pos: [0.04, 0, -0.44], half: [0.19, 0.18, 0.20], w: 0.20 },
      { pos: [-0.30, 0, 0.24], half: [0.15, 0.16, 0.30], w: 0.18 },
      { pos: [0.30, 0, 0.22], half: [0.14, 0.17, 0.28], w: 0.17 },
    ],
    strategyTip: '【좁은 굴뚝】 배출구가 작고 가드 벽이 아주 높아요. 인형을 높이 들어 정확히 구멍 위에서 떨어뜨려야 해요. 입문용 클래식 인형 가챠(5개 산개 배치 · 컴팩트 스틸 4방향 집게 · 4방향 조준)! 잡는 힘과 팁 마찰이 넉넉해 인형을 안정적으로 들어 올려 좌측 WIN 구멍으로 옮기기 좋습니다.',
    w: 0.96,
    h: 0.44,
    d: 1.36,
    mass: 1.32,
    friction: 0.62,
    comOffset: [0, -0.02, 0.03],
  },
  {
    index: 11,
    shortName: '12.시노부(피규어)',
    label: '시노부 피규어 #12',
    title: 'SHINOBU',
    difficultyText: '난이도 5.5 (피규어)',
    rewardSol: 0.0015,
    imgSrc: '/assets/sinobu.png',
    frontAccent: '#ddd6fe',
    frontBg: '#5b21b6',
    sideAccent: '#a78bfa',
    sideBg: '#2e1065',
    isSquare: false,
    isPlush: false,
    strategyTip: '가볍고 민첩하게 움직이는 중경량 피규어 박스. 집게 한쪽 걸치기로도 각도 조절이 잘 되어 입문·연습에 좋습니다.',
    w: 0.56,
    h: 0.54,
    d: 1.36,
    mass: 1.34,
    friction: 0.48,
    comOffset: [0.01, -0.02, -0.03],
  },
  {
    index: 12,
    shortName: '13.마키마(인형)',
    label: '마키마 인형 #13',
    title: 'MAKIMA',
    difficultyText: '난이도 7.5 (인형)',
    rewardSol: 0.001,
    imgSrc: '/assets/makima_plush.png',
    frontAccent: '#fecaca',
    frontBg: '#991b1b',
    sideAccent: '#f87171',
    sideBg: '#450a0a',
    isSquare: false,
    isPlush: true,
    plushGeoSrc: '/assets/makima_plush_geo.json',
    plushParts: [
      { pos: [0.0, 0, -0.553], half: [0.242, 0.194, 0.200], w: 0.34 },
      { pos: [0.011, 0, -0.011], half: [0.131, 0.194, 0.299], w: 0.40 },
      { pos: [-0.055, 0, 0.542], half: [0.091, 0.194, 0.210], w: 0.26 },
    ],
    strategyTip: '【양갈래 집게】 집게 발이 좌우 2개뿐이라 인형의 몸통을 옆에서 끼우듯 잡아야 해요. 앞뒤로 길게 누운 인형을 노리세요. 클래식 인형 가챠(5개 산개 배치 · 컴팩트 스틸 4방향 집게 · 4방향 조준)! 상체 쪽에 무게가 실린 롱 인형이므로 가슴~어깨 중심을 정확히 노려 좌측 WIN 구멍 위로 운반하세요.',
    w: 0.53,
    h: 0.44,
    d: 1.54,
    mass: 1.58,
    friction: 0.62,
    comOffset: [0, -0.03, -0.05],
  },
  {
    index: 13,
    shortName: '14.포켓몬(밀판)',
    label: '포켓몬 밀판 #14',
    title: 'POKEMON',
    difficultyText: '난이도 6.5 (밀판)',
    rewardSol: 0.001,
    imgSrc: '/assets/pokemon_pusher.png',
    frontAccent: '#fef08a',
    frontBg: '#b45309',
    sideAccent: '#fbbf24',
    sideBg: '#451a03',
    isSquare: false,
    isPlush: false,
    isPusher: true,
    strategyTip: '포켓몬 캡슐 밀어내기(밀판 8개 + 우측 20개 · 이상해씨/꼬부기/파이리)! 4방향 조준으로 우측 바리케이트 너머의 캡슐을 집어 좌측 왕복 밀판 위에 떨어뜨리면, 밀대가 캡슐들을 앞으로 밀어 좌측 하단 WIN 투입구로 떨어뜨립니다!',
    w: 0.33,
    h: 0.28,
    d: 0.33,
    mass: 0.42,
    friction: 0.34,
    comOffset: [0, -0.04, 0],
  },
  {
    index: 14,
    shortName: '15.캡슐토이(캡슐)',
    label: '캡슐토이 가챠 #15',
    title: 'CAPSULE TOY',
    difficultyText: '확률형 (캡슐토이)',
    rewardSol: 0.005,
    imgSrc: '/assets/capsule_zerotwo.png',
    frontAccent: '#fda4af',
    frontBg: '#4c0519',
    sideAccent: '#fb7185',
    sideBg: '#1f0a12',
    isSquare: true,
    isPlush: false,
    isPusher: false,
    isCapsule: true,
    strategyTip: '투명 유리 드럼 속 실제 캡슐(총 36개: 당첨 6 + 꽝 30)을 1회·2회 연속·3회 연속으로 뽑는 유한 가챠! 당첨 시 제로투·나미·요르 포져 중 1종(✨ 황금 ×2 · 🌈 무지개 ×5)이 배출되며, 뽑을 때마다 통 안 캡슐이 실시간 소진됩니다.',
    w: 0.34,
    h: 0.34,
    d: 0.34,
    mass: 0.30,
    friction: 0.4,
    comOffset: [0, 0, 0],
  },
  {
    index: 15,
    shortName: '16.회전판(신규)',
    label: '회전판 크레인 #16',
    title: 'TURNTABLE',
    difficultyText: '난이도 7 (회전판)',
    rewardSol: 0.002,
    imgSrc: '/assets/turntable_thumb.svg',
    frontAccent: '#a78bfa',
    frontBg: '#4c1d95',
    sideAccent: '#c4b5fd',
    sideBg: '#2e1065',
    isSquare: false,
    isPlush: true,
    strategyTip: '바닥 원판이 천천히 돌아갑니다! 인형이 집게 아래로 돌아오는 타이밍을 노려 내리고, 좌측 앞 배출구에 떨어뜨리세요. 원판 밖 구석에도 인형이 있어요.',
    w: 0.96,
    h: 0.44,
    d: 1.36,
    mass: 1.4,
    friction: 0.6,
    comOffset: [0, -0.03, 0.04],
  },
  {
    index: 16,
    shortName: '17.기믹(신규)',
    label: '기믹 크레인 #17',
    title: 'GIMMICK',
    difficultyText: '난이도 8.5 (기믹)',
    rewardSol: 0.002,
    imgSrc: '/assets/gimmick_thumb.svg',
    frontAccent: '#fbbf24',
    frontBg: '#78350f',
    sideAccent: '#fcd34d',
    sideBg: '#451a03',
    isSquare: true,
    isPlush: true,
    strategyTip: '무거운 강철 상자(잘 안 들림) · 납작한 얼음판(집게에서 미끄러짐) · 통통 튀는 공 · 집게 사이로 빠지는 꼬마 주사위 · 놓치면 다시 일어서는 오뚝이! 상품마다 공략법이 다릅니다. 좌측 앞 배출구에 넣으면 GET!',
    w: 0.52,
    h: 0.40,
    d: 0.52,
    mass: 1.2,
    friction: 0.5,
    comOffset: [0, 0, 0],
  },
  {
    index: 17,
    shortName: '18.보아 핸콕(크레인)',
    label: '보아 핸콕(크레인) #18',
    title: 'BOA HANCOCK',
    difficultyText: '난이도 8 (줄 끊기 CUT)',
    rewardSol: 0.0008,
    imgSrc: '/assets/hancock_plush.png?v=1207',
    frontAccent: '#fecdd3',
    frontBg: '#9f1239',
    sideAccent: '#fb7185',
    sideBg: '#4c0519',
    isSquare: false,
    isPlush: true,
    plushGeoSrc: '/assets/hancock_plush_geo.json?v=1207',
    plushParts: [
      { pos: [0.374, 0, -1.755], half: [0.598, 0.402, 0.47], w: 0.2 },
      { pos: [0.065, 0, -0.63], half: [0.71, 0.489, 0.599], w: 0.32 },
      { pos: [-0.214, 0, 0.562], half: [0.913, 0.489, 0.534], w: 0.28 },
      { pos: [0.009, 0, 1.688], half: [1.292, 0.402, 0.534], w: 0.2 },
    ],
    strategyTip: '🔪 줄 끊기 CUT! 천장에 줄로 매달린 아주 큰 인형 1개가 좌우로 흔들려요. 가챠를 시작하면 천장의 칼날 바가 좌↔우 끝까지 계속 왕복합니다. 바가 줄을 지나가는 순간 [CUT]! 칼날 바의 노란 표식이 줄에 닿는 순간 누르세요. 정확히 맞히면 PERFECT(줄 2단계), 조금 빗나가면 GOOD(1단계). 한 판에 CUT 1번이고, 줄 상태는 다음 판(다른 사람)에게 그대로 이어져요. 줄 색이 흰색 → 회색 → 갈색 → 주황 → 빨강으로 변하고, 빨강에서 한 번 더 맞히면 줄이 끊어져요. 인형은 레이저가 가리키는 곳으로 똑바로 떨어지니, 레이저가 뒤쪽 초록 WIN 구역(투입구)에 있을 때 끊어야 GET! 구역 밖에서 끊으면 앞 바닥에 떨어지고 새 줄로 다시 매달려요. 단, 1시간 동안 아무도 못 맞히면 줄이 1단계씩 회복돼요.',
    w: 2.997,
    h: 1.15,
    d: 4.5,
    mass: 3.0,
    friction: 0.62,
    comOffset: [0, -0.03, 0.04],
  },
  {
    index: 18,
    shortName: '19.알베도(크레인)',
    label: '알베도(크레인) #19',
    title: 'ALBEDO',
    difficultyText: '난이도 8 (줄 끊기 CUT)',
    rewardSol: 0.0008,
    imgSrc: '/assets/albedo_plush.png?v=1207',
    frontAccent: '#e9d5ff',
    frontBg: '#3b0764',
    sideAccent: '#a78bfa',
    sideBg: '#1e1b4b',
    isSquare: false,
    isPlush: true,
    plushGeoSrc: '/assets/albedo_plush_geo.json?v=1207',
    plushParts: [
      { pos: [-0.054, 0, -1.755], half: [0.296, 0.402, 0.47], w: 0.2 },
      { pos: [0.081, 0, -0.63], half: [1.099, 0.489, 0.599], w: 0.32 },
      { pos: [0.016, 0, 0.562], half: [1.329, 0.489, 0.534], w: 0.28 },
      { pos: [-0.074, 0, 1.688], half: [0.74, 0.402, 0.534], w: 0.2 },
    ],
    strategyTip: '🔪 줄 끊기 CUT! 천장에 줄로 매달린 아주 큰 인형 1개가 좌우로 흔들려요. 가챠를 시작하면 천장의 칼날 바가 좌↔우 끝까지 계속 왕복합니다. 바가 줄을 지나가는 순간 [CUT]! 칼날 바의 노란 표식이 줄에 닿는 순간 누르세요. 정확히 맞히면 PERFECT(줄 2단계), 조금 빗나가면 GOOD(1단계). 한 판에 CUT 1번이고, 줄 상태는 다음 판(다른 사람)에게 그대로 이어져요. 줄 색이 흰색 → 회색 → 갈색 → 주황 → 빨강으로 변하고, 빨강에서 한 번 더 맞히면 줄이 끊어져요. 인형은 레이저가 가리키는 곳으로 똑바로 떨어지니, 레이저가 뒤쪽 초록 WIN 구역(투입구)에 있을 때 끊어야 GET! 구역 밖에서 끊으면 앞 바닥에 떨어지고 새 줄로 다시 매달려요. 단, 1시간 동안 아무도 못 맞히면 줄이 1단계씩 회복돼요.',
    w: 3.119,
    h: 1.15,
    d: 4.5,
    mass: 3.0,
    friction: 0.62,
    comOffset: [0, -0.03, 0.04],
  },
  {
    index: 19,
    label: '텐조인 아스카(시소) #20',
    shortName: '텐조인 아스카(시소)',
    title: 'ASUKA',
    difficultyText: '난이도 7 (시소 ⚖️)',
    rewardSol: 0.0025,
    imgSrc: '/assets/asuka.png',
    frontAccent: '#fca5a5',
    frontBg: '#450a0a',
    sideAccent: '#ef4444',
    sideBg: '#2b0606',
    isSquare: false,
    isPlush: false,
    strategyTip: '⚖️ 시소 지렛대 크레인! ① 뒤쪽 선반의 자석 추를 집으면 DROP 존 위에서 2초 멈춘 뒤 떨어져 LAUNCH 박스를 날립니다(DROP 적중한 추는 소진, 빗나간 추는 원위치 · 정기 리필 시 상품과 함께 리필). ② 바닥 박스를 들어 올릴 때 가챠/Space를 한 번 더 누르면 LAUNCH 위로 옮길 수 있어요!',
    w: 0.27,
    h: 0.19,
    d: 0.45,
    mass: 0.85,
    friction: 0.55,
    comOffset: [0, -0.02, 0],
  },
  {
    index: 20,
    label: '이노우에 오리히메(자석) #21',
    shortName: '이노우에 오리히메(자석)',
    title: 'ORIHIME',
    difficultyText: '난이도 6 (자석 🧲)',
    rewardSol: 0.0025,
    imgSrc: '/assets/orihime.png',
    frontAccent: '#fdba74',
    frontBg: '#431407',
    sideAccent: '#f97316',
    sideBg: '#270b03',
    isSquare: false,
    isPlush: false,
    strategyTip: '🧲 약전자석 크레인! 전자석 힘이 약해 오리히메와 검은 쇠구슬을 같이 잡으면 힘이 부족해 도중에 떨어집니다. 먼저 쇠구슬을 하나씩 투입구로 옮겨 치워 주변을 깨끗이 한 뒤, 오리히메만 단독으로 집어 획득하세요!',
    w: 0.28,
    h: 0.16,
    d: 0.50,
    mass: 0.55,
    friction: 0.45,
    comOffset: [0, -0.01, 0],
  },
];

export function getRestingPosition(spec: PrizeSpec): [number, number, number] {
  const y = STAGE_PHYSICS.BAR_Y + STAGE_PHYSICS.BAR_RADIUS + spec.h / 2 + 0.015;
  return [0, y, 0];
}
