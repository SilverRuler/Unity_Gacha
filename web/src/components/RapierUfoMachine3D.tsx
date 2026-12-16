import React, { useEffect, useRef, useState, useCallback } from 'react';
import * as THREE from 'three';
import RAPIER from '@dimforge/rapier3d-compat';
import {
  ArrowRight,
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  Volume2,
  VolumeX,
  Sparkles,
  ChevronUp,
  ChevronDown,
  ChevronRight,
  ChevronLeft,
  Camera,
  PackagePlus,
  RotateCcw,
  Loader2,
  Activity,
  Maximize2,
  Minimize2,
  LayoutGrid,
  Shuffle,
  Radio,
  X,
  Ticket,
} from 'lucide-react';
import { GachaBoxItem, GachaRarity } from '@/types/gacha';
import { GachaWinRecord } from '@/types/gacha';
import {
  CAPSULE_POOL_PRIZES,
  getCapsulePoolInfo,
  getCapsulePoolStats,
  GACHA_PHYSICS,
  GachaMachineCategory,
  getBoxDimensions,
  getBoxRewardAmount,
  scaleGachaSol,
  getMachineCategory,
  getPokemonCapsuleInfo,
  isBoxAtInitialPose,
  isCapsuleSlot,
  isPlushSlot,
  isPusherSlot,
  isGimmickSlot,
  isSeesawSlot,
  isMagnetSlot,
  PLUSH_CHUTE_HOME_X,
  PLUSH_CHUTE_HOME_Z,
  PLUSH_CHUTE_WALL_HEIGHT,
  PLUSH_FLOOR_Y,
  PLUSH_MOUND_SCALE,
  PUSHER_BARRICADE_H,
  PUSHER_BARRICADE_X,
  PUSHER_CAPSULE_HEIGHT,
  PUSHER_CAPSULE_RADIUS,
  PUSHER_CHUTE_CENTER_X,
  PUSHER_CHUTE_CENTER_Z,
  PUSHER_DECK_FRONT_Z,
  PUSHER_DECK_Y,
  PUSHER_DROP_HOME_X,
  PUSHER_DROP_HOME_Z,
  PUSHER_SLIDER_DEPTH,
  PUSHER_SLIDER_HEIGHT,
  PUSHER_SLIDER_SPEED,
  PUSHER_SLIDER_WIDTH,
  PUSHER_SLIDER_Z_BACK,
  PUSHER_SLIDER_Z_FRONT,
} from '@/constants/gacha';
import {
  DEFAULT_PHYSICS_TUNING,
  getMachineProfile,
  PhysicsTuning,
  PRIZE_SPECS,
  PrizeSpec,
} from '@/constants/prizes';
import { isPrizeSpanningRedAndBlueBar } from '@/lib/gachaEffects';
import { PachinkoBoard, PachinkoBoardHandle, type PachinkoFrame } from '@/components/PachinkoBoard';
import AdminQuotaReset from './AdminQuotaReset';
import { MedalPusherStage } from '@/components/MedalPusherStage';
/** 응원 채널: 기계 0~16 은 번호 그대로, 17~26 은 메달 푸셔·미니게임이 쓰고 있어 12-06 신규 크레인 #18·#19 는 27·28 */
const machineCheerChannel = (idx: number) => (idx >= 17 ? idx + 10 : idx);
import { BigDollStage, BigDollRules, BIG_DOLLS, type BigDollKey } from '@/components/BigDollStage';
import { HoldemRules } from '@/components/HoldemStage';
import { HoldemHub } from '@/components/HoldemHub';
import { DartsRules, DartsStage, type DartHit } from '@/components/DartsStage';
import { LobbyBackButton } from '@/components/LobbyBackButton';
import { CheerLayer } from '@/components/CheerLayer';
import { GACHA2_MODE, isUnityMachine, startUnityCraneEngine } from '@/unity/unityCraneEngine';
import { JankenCabinet, ROULETTE_SPIN_MS, RouletteCabinet, SlotCabinet } from './ArcadeMinigames';

type CameraView = 'front' | 'top' | 'right';

export type CranePhase =
  | 'idle'
  | 'free_move'
  | 'ready_right'
  | 'moving_right'
  | 'ready_up'
  | 'moving_up'
  | 'descending'
  | 'closing'
  | 'lifting'
  | 'carrying'
  | 'releasing'
  | 'settling';

export interface TurnFinishPayload {
  wonItemIds: string[];
  updatedItems: {
    id: string;
    position: [number, number, number];
    quaternion: [number, number, number, number];
    isInitialState?: boolean;
  }[];
  actionSummary: string;
  seesawUsedWeights?: number[];
  clearedMagnetBalls?: number[];
}

interface RapierUfoMachine3DProps {
  /** 🏛️ 로비에서 메달 푸셔를 골랐을 때 증가 → 메달 푸셔 탭을 연다 */
  openMedalNonce?: number;
  /** 🏛️ 위쪽 오락실 메뉴에서 보낸 화면 전환 요청 ('machine' | 'slot' | 'janken' | 'pachinko' | 'roulette' | 'medal' | 'spectate') */
  navRequest?: { kind: string; nonce: number };
  /** 위쪽 오락실 메뉴를 쓰는 경우 예전 카테고리 탭·선택 줄을 숨김 */
  hideMachineNav?: boolean;
  /** 💬 게임 화면 왼쪽 위에 얹을 알림 (로비에서 말 걸기 · 관리자 전체 공지) */
  stageOverlay?: React.ReactNode;
  /** 지금 보이는 화면 알림 ('machine' 또는 미니게임 키) */
  onViewChange?: (view: string) => void;
  /** 로비 모드: 점검 안내 화면에 [로비로 돌아가기] */
  onBackToLobby?: () => void;
  /** 12-07 관리자 [상품 리필] — 리필 + 원위치 정렬 */
  onAdminRestock?: (target: 'machine' | 'medal') => void;
  isRestocking?: boolean;
  items: GachaBoxItem[];
  isMyTurn: boolean;
  lockedByOther: string | null;
  turnKey: string | null;
  onTurnFinish: (payload: TurnFinishPayload) => void;
  onStartTurnRequest?: () => void;
  canStartTurn: boolean;
  selectedMember: string;
  selectedMemberTickets: number;
  isStarting: boolean;
  isFinishing?: boolean;
  seesawUsedWeights?: number[];
  clearedMagnetBalls?: number[];
  sessionProgress?: { current: number; total: number; bonusPlays: number } | null;
  otherSessionProgress?: { current: number; total: number } | null;
  machineIndex: number;
  machineCount: number;
  machineLabel: string;
  machineDifficulty: string;
  machineRewardSol: number;
  onPrevMachine: () => void;
  onNextMachine: () => void;
  onSelectMachine?: (idx: number) => void;
  machineSummaries?: Array<{
    index: number;
    shortName: string;
    hasStock: boolean;
    lockedBy: string | null;
    suspended?: boolean;
    queue?: string[];
    hold?: { member: string; until: number } | null;
  }>;
  /** 앞 사람이 끝나고 예약자(다른 사람)에게 시작권이 넘어간 상태면 그 예약자 이름 */
  reservedForOther?: string | null;
  /** 이 가챠판에서 내가 시작권을 가진 경우 그 만료 시각(서버 ms) */
  myReservationHold?: number | null;
  onReserve?: (action: 'join' | 'leave') => void;
  isReserving?: boolean;
  serverClockOffset?: number;
  isMachineSuspended?: boolean;
  isAdmin?: boolean;
  onAdminRefill?: () => void;
  onAdminReset?: () => void;
  isRefilling?: boolean;
  isResetting?: boolean;
  tuning?: PhysicsTuning;
  sandboxMode?: boolean;
  onCapsulePlayed?: (r: {
    won: boolean;
    winRecord: GachaWinRecord | null;
    winRecords?: GachaWinRecord[];
    refundedTickets?: number;
    ticketsByMember: Record<string, any>;
    message: string;
  }) => void;
  onSlotPlayed?: (r: {
    won: boolean;
    winRecord: GachaWinRecord | null;
    ticketsByMember: Record<string, any>;
    message: string;
  }) => void;
  onJankenPlayed?: (r: {
    won: boolean;
    winRecord: GachaWinRecord | null;
    ticketsByMember: Record<string, any>;
    message: string;
  }) => void;
  onPachinkoPlayed?: (r: {
    won: boolean;
    winRecord: GachaWinRecord | null;
    ticketsByMember: Record<string, any>;
    message: string;
  }) => void;
  onRoulettePlayed?: (r: {
    won: boolean;
    winRecord: GachaWinRecord | null;
    ticketsByMember: Record<string, any>;
    message: string;
  }) => void;
  /** 개별 운영 중단된 미니게임 키 목록 ('slot' | 'janken' | 'pachinko' | 'roulette') */
  suspendedMinigames?: string[];
  /** 파친코 기기를 현재 점유 중인 다른 멤버 이름 (없으면 null — 피규어/인형 크레인과 동일한 1인 독점 방식) */
  pachinkoLockedByOther?: string | null;
  /** 현재 선택된 멤버의 파친코 쇠구슬 보유량 — MongoDB(gacha_tickets.pachinkoBalls)에 영구 저장된 값 */
  pachinkoBallsFromServer?: number;
  /** pachinkoBallsFromServer 스냅샷이 찍힌 시각(gacha_tickets.updatedAt) — 응답 순서 역전으로 더 오래된 값이 최신 값을 덮어쓰는 것을 막는 데 사용 */
  pachinkoBallsUpdatedAtFromServer?: number;
  /** 선택된 멤버의 파친코 "하루 발사(이용) 한도" 현재 사용량(서버 기준) — 새로고침/재진입 시에도
   *  한도 초과 여부를 즉시 알아야, 매 재진입마다 1회씩 더 쏘는 것을 허용해버리는 틈을 막을 수 있다 */
  pachinkoDailyLaunchFromServer?: { used: number; limit: number } | null;
}

interface CapsuleVisual {
  key: string;
  label: string;
  img?: string;
  ring: string;
}

const CAPSULE_PRIZES: CapsuleVisual[] = CAPSULE_POOL_PRIZES.map((p) => ({
  key: p.key,
  label: p.name,
  img: p.imgSrc,
  ring: p.ring,
}));

const MISS_CAPSULE: CapsuleVisual = { key: 'miss', label: '꽝', ring: '#64748b' };

// 777 슬롯머신 전용 심볼 테이블 (서버의 /api/gacha/slot과 key가 1:1 대응)
interface SlotSymbol {
  key: string;
  label: string;
  reward: number;
}
const SLOT_SYMBOLS: SlotSymbol[] = [
  { key: 'cherry', label: '🍒', reward: scaleGachaSol(0.003) },
  { key: 'lemon', label: '🍋', reward: scaleGachaSol(0.003) },
  { key: 'bell', label: '🔔', reward: scaleGachaSol(0.005) },
  { key: 'star', label: '⭐', reward: scaleGachaSol(0.005) },
  { key: 'diamond', label: '💎', reward: scaleGachaSol(0.007) },
  { key: 'seven', label: '7⃣', reward: scaleGachaSol(0.01) },
];
const SLOT_SYMBOL_LABEL: Record<string, string> = Object.fromEntries(
  SLOT_SYMBOLS.map((s) => [s.key, s.label])
);
const SLOT_IDLE_REELS = ['cherry', 'bell', 'star'];

// 4300 연습실(sandboxMode)에서 가챠권/DB를 건드리지 않고 동일 확률만 재현하기 위한 테이블.
// 서버(/api/gacha/slot)의 가중치·당첨률과 동일하게 유지해야 함.
const SLOT_SIM_WIN_RATE = 0.12;
const SLOT_SIM_WEIGHTS: Record<string, number> = {
  cherry: 30,
  lemon: 25,
  bell: 20,
  star: 15,
  diamond: 7,
  seven: 3,
};
function simulateSlotLocally(): { won: boolean; reels: string[]; rewardAmount: number } {
  const keys = SLOT_SYMBOLS.map((s) => s.key);
  const won = Math.random() < SLOT_SIM_WIN_RATE;
  if (won) {
    const total = Object.values(SLOT_SIM_WEIGHTS).reduce((a, b) => a + b, 0);
    let roll = Math.random() * total;
    let picked = SLOT_SYMBOLS[0];
    for (const s of SLOT_SYMBOLS) {
      roll -= SLOT_SIM_WEIGHTS[s.key] ?? 0;
      if (roll <= 0) {
        picked = s;
        break;
      }
    }
    return { won: true, reels: [picked.key, picked.key, picked.key], rewardAmount: picked.reward };
  }
  const a = keys[Math.floor(Math.random() * keys.length)];
  const b = keys[Math.floor(Math.random() * keys.length)];
  let c = keys[Math.floor(Math.random() * keys.length)];
  if (a === b && b === c) c = keys.find((k) => k !== a) || keys[0];
  return { won: false, reels: [a, b, c], rewardAmount: 0 };
}

// 짱켄맨 — 원작 아케이드 메달게임 룰(화면에 번갈아 나오는 가위/바위/보를 보고 타이밍에 맞춰
// 버튼을 누르는 반응속도 게임). 서버가 사이클 타이밍을 발급/판정하므로 키는 서버와 동일해야 함.
type JankenHand = 'rock' | 'scissors' | 'paper';
const JANKEN_HAND_EMOJI: Record<JankenHand, string> = {
  rock: '✊',
  scissors: '✌️',
  paper: '🖐️',
};
const JANKEN_HAND_LABEL: Record<JankenHand, string> = {
  rock: '바위',
  scissors: '가위',
  paper: '보',
};
const JANKEN_CYCLE: JankenHand[] = ['rock', 'scissors', 'paper'];

// 짱켄맨 "피버 휠" — 서버 /api/gacha/janken의 FEVER_WHEEL과 반드시 동일해야 함 (12시 방향부터 시계방향 12칸)
const JANKEN_FEVER_WHEEL = [4, 1, 2, 7, 4, 2, 20, 1, 2, 4, 7, 2] as const;

// 연습실(샌드박스) 피버 휠 가중치 재현 — 서버 /api/gacha/janken의 FEVER_WHEEL_WEIGHTS와 동일
// (2026-12-01 2차 조정: 20=1% · 7=4% · 4=14% · 2=25% · 1=나머지 56%, 원판 숫자 배치 자체는 그대로)
const JANKEN_FEVER_WHEEL_WEIGHTS = [14 / 3, 56 / 2, 25 / 4, 4 / 2, 14 / 3, 25 / 4, 1, 56 / 2, 25 / 4, 14 / 3, 4 / 2, 25 / 4];
function rollSandboxFeverWheelIndex(): number {
  const total = JANKEN_FEVER_WHEEL_WEIGHTS.reduce((a, b) => a + b, 0);
  let roll = Math.random() * total;
  for (let i = 0; i < JANKEN_FEVER_WHEEL_WEIGHTS.length; i++) {
    roll -= JANKEN_FEVER_WHEEL_WEIGHTS[i];
    if (roll <= 0) return i;
  }
  return JANKEN_FEVER_WHEEL_WEIGHTS.length - 1;
}

// 시(hour, 12=0시 기준)를 12시 기준 시계방향 각도(도)로 변환
function jankenClockDeg(hour: number): number {
  return (((hour % 12) + 12) % 12) * 30;
}
// 중심(cx,cy)에서 반지름 r, 각도 deg(0=12시, 시계방향 증가)인 좌표
function jankenPolar(cx: number, cy: number, r: number, deg: number): { x: number; y: number } {
  const rad = ((deg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}

// 90년대 아케이드 도트 LED 감성의 가위/바위/보 비트맵 (9x9, 1=점등)
const JANKEN_LED_BITMAPS: Record<JankenHand, number[][]> = {
  rock: [
    [0, 0, 1, 1, 1, 1, 1, 0, 0],
    [0, 1, 1, 1, 1, 1, 1, 1, 0],
    [1, 1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1, 1, 1],
    [0, 1, 1, 1, 1, 1, 1, 1, 0],
    [0, 0, 1, 1, 1, 1, 1, 0, 0],
    [0, 0, 0, 1, 1, 1, 0, 0, 0],
  ],
  // 가위(✂️) — 위쪽 X로 교차하는 두 날, 아래쪽은 서로 떨어진 두 개의 둥근 손잡이(고리)로
  // 구성해 "두 개의 둥근 덩어리"로만 보이던 이전 디자인보다 가위라는 것이 한눈에 보이게 함
  scissors: [
    [1, 0, 0, 0, 0, 0, 0, 0, 1],
    [0, 1, 0, 0, 0, 0, 0, 1, 0],
    [0, 0, 1, 0, 0, 0, 1, 0, 0],
    [0, 0, 0, 1, 1, 1, 0, 0, 0],
    [0, 0, 1, 0, 0, 0, 1, 0, 0],
    [0, 1, 1, 0, 0, 0, 1, 1, 0],
    [1, 1, 1, 0, 0, 0, 1, 1, 1],
    [1, 1, 1, 0, 0, 0, 1, 1, 1],
    [0, 1, 0, 0, 0, 0, 0, 1, 0],
  ],
  // 보(✋) — 서류/종이 한 장을 떠올리게 하는 "모서리가 접힌 사각 시트" 모양으로, 주먹(원형)·
  // 가위(가운데가 뚫린 X+손잡이)와 확실히 구분되는 "속이 가득 찬 사각형"으로 단순화
  paper: [
    [1, 1, 1, 1, 1, 1, 1, 0, 0],
    [1, 1, 1, 1, 1, 1, 1, 1, 0],
    [1, 1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 1, 1, 1, 1, 1, 1, 1],
  ],
};

// 90년대 아케이드 감성의 도트 LED 가위/바위/보 디스플레이
function JankenLedHand({ hand }: { hand: JankenHand }) {
  const bitmap = JANKEN_LED_BITMAPS[hand];
  return (
    <div className="grid grid-cols-9 gap-[2px] sm:gap-[3px]">
      {bitmap.flatMap((row, ri) =>
        row.map((on, ci) => (
          <div
            key={`${ri}-${ci}`}
            className={`w-1.5 h-1.5 sm:w-2 sm:h-2 rounded-full ${
              on ? 'bg-amber-400 shadow-[0_0_6px_2px_rgba(251,191,36,0.85)]' : 'bg-slate-800/70'
            }`}
          />
        ))
      )}
    </div>
  );
}

// 파친코 역교환 환율 — 서버(/api/gacha/pachinko action:'exchange')의 BALLS_PER_TICKET_EXCHANGE와 반드시 일치시킬 것
const PACHINKO_EXCHANGE_RATE = 50;
// 하루 발사(이용) 가능 횟수 — 서버의 PACHINKO_DAILY_LAUNCH_LIMIT와 반드시 일치시킬 것 (UI 안내/선택 범위용)
const PACHINKO_DAILY_LAUNCH_LIMIT = 20;

// 연습실(샌드박스) 파친코 확률 재현 — 서버 /api/gacha/pachinko의 JACKPOT_SYMBOL_RATES와 동일
// (2026-12-01 2차 조정: 가장 희귀한 심볼부터 순서대로 독립 판정 → 처음 적중한 심볼로 확정)
const PACHINKO_SANDBOX_SYMBOL_RATES: [string, number][] = [
  ['7', 0.011],
  ['6', 0.033],
  ['5', 0.055],
  ['3', 0.088],
  ['2', 0.122],
  ['1', 0.691],
];
function rollSandboxPachinkoSymbol(): string | null {
  for (const [key, rate] of PACHINKO_SANDBOX_SYMBOL_RATES) {
    if (Math.random() < rate) return key;
  }
  return null;
}

// seed+slot으로 "그 순간의 손모양"을 결정하는 결정적 해시 — 서버(janken/route.ts)와
// 완전히 동일한 알고리즘을 써야 한다. 고정 순환(rock→scissors→paper)이 아니라
// 매 슬롯마다 완전히 랜덤한 순서로 나오게 해서 패턴을 외워서 이기는 것을 막는다.
function jankenSlotHashIndex(seed: number, slot: number): number {
  let x = (seed + slot * 0x9e3779b9) | 0;
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  x = Math.imul(x ^ (x >>> 16), 0x45d9f3b);
  x = x ^ (x >>> 16);
  return Math.abs(x) % JANKEN_CYCLE.length;
}
function jankenHandAtSlot(seed: number, slot: number): JankenHand {
  return JANKEN_CYCLE[jankenSlotHashIndex(seed, slot)];
}
function jankenRandomSeed(): number {
  return Math.floor(Math.random() * 0x7fffffff);
}
function jankenRandomIntervalMs(): number {
  return 90 + Math.floor(Math.random() * 60); // 90~150ms, 매우 빠른 전환
}

// 캡슐토이(#15) 대표 썸네일 — 포켓몬 밀판(#14) 대표 이미지와 동일하게 3개 캡슐을 겹쳐서 표시
function CapsuleTrioThumb({ className = '' }: { className?: string }) {
  return (
    <div className={`relative shrink-0 rounded-xl bg-slate-900 border border-slate-700/80 overflow-hidden ${className}`}>
      <div className="absolute left-0 top-0 w-[62%] aspect-square rounded-full overflow-hidden border-2 border-rose-400 bg-slate-950">
        <img src={CAPSULE_PRIZES[0].img} alt="" className="w-full h-full object-cover" />
      </div>
      <div className="absolute right-0 top-0 w-[62%] aspect-square rounded-full overflow-hidden border-2 border-amber-400 bg-slate-950">
        <img src={CAPSULE_PRIZES[1].img} alt="" className="w-full h-full object-cover" />
      </div>
      <div className="absolute left-[19%] bottom-0 w-[62%] aspect-square rounded-full overflow-hidden border-2 border-sky-400 bg-slate-950">
        <img src={CAPSULE_PRIZES[2].img} alt="" className="w-full h-full object-cover" />
      </div>
    </div>
  );
}

interface CapsuleFillDot {
  left: string;
  top: string;
  size: number;
  color: string;
  img?: string;
  delay: number;
}

function buildCapsuleFillDots(): CapsuleFillDot[] {
  const palette = ['#94a3b8', '#64748b', '#cbd5e1', '#fda4af', '#fcd34d', '#93c5fd', '#c4b5fd', '#86efac'];
  const prizeImgs = CAPSULE_PRIZES.map((p) => p.img);
  const dots: CapsuleFillDot[] = [];
  const rows = 5;
  let n = 0;
  for (let row = 0; row < rows; row++) {
    const cols = 5 + (row % 2);
    for (let col = 0; col < cols; col++) {
      const jitterX = ((n * 53) % 10) - 5;
      const jitterY = ((n * 37) % 10) - 5;
      const leftPct = Math.min(92, Math.max(8, ((col + 0.5) / cols) * 88 + 6 + jitterX * 0.3));
      const topPct = Math.min(92, Math.max(8, ((row + 0.5) / rows) * 88 + 6 + jitterY * 0.3));
      const isPrize = n % 6 === 0 && n < 24;
      dots.push({
        left: `${leftPct.toFixed(1)}%`,
        top: `${topPct.toFixed(1)}%`,
        size: 34 + (n % 4) * 4,
        color: palette[n % palette.length],
        img: isPrize ? prizeImgs[Math.floor(n / 6) % prizeImgs.length] : undefined,
        delay: (n % 10) * 0.07,
      });
      n++;
    }
  }
  return dots;
}

const CAPSULE_FILL_DOTS = buildCapsuleFillDots();

// 밀판(#14) 포켓몬 캡슐과 동일한 "투톤(상단 흰색/하단 색상) + 적도 밴드 + 광택" 입체 캡슐 룩을 CSS로 재현
function CapsuleBall({
  color,
  img,
  size,
  glow = false,
}: {
  color: string;
  img?: string;
  size: number | string;
  glow?: boolean;
}) {
  const sizeStyle = typeof size === 'number' ? `${size}px` : size;
  return (
    <div
      className={`relative rounded-full overflow-hidden transition-shadow ${glow ? 'ring-2 ring-white/80' : ''}`}
      style={{
        width: sizeStyle,
        height: sizeStyle,
        background: `linear-gradient(180deg, #f8fafc 0%, #f8fafc 44%, #1e293b 44%, #1e293b 50%, ${color} 50%, ${color} 100%)`,
        boxShadow:
          'inset -3px -3px 6px rgba(0,0,0,0.35), inset 3px 3px 5px rgba(255,255,255,0.55), 0 2px 5px rgba(0,0,0,0.45)',
      }}
    >
      {img && (
        <div
          className="absolute left-1/2 top-1/2 rounded-full overflow-hidden border border-white/40 shadow-sm"
          style={{ width: '58%', height: '58%', transform: 'translate(-50%, -50%)' }}
        >
          <img src={img} alt="" className="w-full h-full object-cover" />
        </div>
      )}
      <div
        className="absolute rounded-full pointer-events-none"
        style={{
          left: '14%',
          top: '9%',
          width: '34%',
          height: '20%',
          background: 'radial-gradient(ellipse at center, rgba(255,255,255,0.85), rgba(255,255,255,0) 70%)',
        }}
      />
    </div>
  );
}

interface PlushGeoJson {
  w: number;
  h: number;
  d: number;
  positions: number[];
  uvs: number[];
  indices: number[];
}

interface GachaLiveFrame {
  machineIndex: number;
  turnKey: string;
  member: string;
  phase: string;
  gantryX: number;
  gantryZ: number;
  headPos: [number, number, number];
  headQuat: [number, number, number, number];
  leftArmPos: [number, number, number];
  leftArmQuat: [number, number, number, number];
  rightArmPos: [number, number, number];
  rightArmQuat: [number, number, number, number];
  backArmPos?: [number, number, number];
  backArmQuat?: [number, number, number, number];
  frontArmPos?: [number, number, number];
  frontArmQuat?: [number, number, number, number];
  items: Array<{
    id: string;
    position: [number, number, number];
    quaternion: [number, number, number, number];
  }>;
  effect?: 'start' | 'balance_catch' | 'extreme_drr' | 'near_near' | 'finish_win' | 'finish_win_gold' | 'finish_win_rainbow' | 'strong_grip' | null;
  effectSeq?: number;
  ts: number;
}

const LIVE_PHASE_LABELS: Record<string, string> = {
  free_move: '4방향 위치 조준 중',
  ready_right: '우(→) 이동 대기',
  moving_right: '우(→) 이동 중',
  ready_up: '위(↑) 이동 대기',
  moving_up: '위(↑) 이동 중',
  descending: '집게 하강 중',
  closing: '상품 잡는 중',
  lifting: '들어올리는 중',
  carrying: '배출구로 운반 중',
  releasing: '드랍 중',
  settling: '안정화 중',
};

let rapierInitPromise: Promise<typeof RAPIER> | null = null;
function getRapier(): Promise<typeof RAPIER> {
  if (!rapierInitPromise) {
    rapierInitPromise = RAPIER.init().then(() => RAPIER);
  }
  return rapierInitPromise;
}

const cachedPlushGeoMap = new Map<string, PlushGeoJson>();
const plushGeoPromiseMap = new Map<string, Promise<PlushGeoJson | null>>();

function loadPlushGeoData(geoSrc: string): Promise<PlushGeoJson | null> {
  const hit = cachedPlushGeoMap.get(geoSrc);
  if (hit) return Promise.resolve(hit);
  let prom = plushGeoPromiseMap.get(geoSrc);
  if (!prom) {
    prom = fetch(geoSrc)
      .then((res) => (res.ok ? res.json() : null))
      .then((data: PlushGeoJson | null) => {
        if (data && Array.isArray(data.positions) && Array.isArray(data.indices)) {
          cachedPlushGeoMap.set(geoSrc, data);
          return data;
        }
        return null;
      })
      .catch(() => null);
    plushGeoPromiseMap.set(geoSrc, prom);
  }
  return prom;
}

function buildBufferGeometryFromPlushData(data: PlushGeoJson): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(data.positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(data.uvs, 2));
  geo.setIndex(data.indices);
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return geo;
}

function getSpecForSlot(slotIndex: number): PrizeSpec {
  const safeIdx = ((slotIndex % PRIZE_SPECS.length) + PRIZE_SPECS.length) % PRIZE_SPECS.length;
  return PRIZE_SPECS[safeIdx];
}

function createSidePanelTexture(title: string, accent: string, bg: string, rewardSol: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 256, 128);
    grad.addColorStop(0, bg);
    grad.addColorStop(1, '#090d16');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 256, 128);

    ctx.strokeStyle = accent;
    ctx.lineWidth = 8;
    ctx.strokeRect(6, 6, 244, 116);

    ctx.fillStyle = accent;
    ctx.font = '900 26px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(title, 128, 52);

    ctx.fillStyle = '#e2e8f0';
    ctx.font = 'bold 16px monospace';
    ctx.fillText(`AIAL PRIZE · ${rewardSol} SOL`, 128, 88);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFigureFrontTexture(slotIndex: number, label: string): THREE.CanvasTexture {
  const spec = getSpecForSlot(slotIndex);
  const cw = spec.isSquare ? 384 : 256;
  const ch = spec.isSquare ? 440 : 512;
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;

  const drawArtwork = (loadedImg?: HTMLImageElement) => {
    if (!ctx) return;
    ctx.fillStyle = spec.frontBg;
    ctx.fillRect(0, 0, cw, ch);

    if (loadedImg && loadedImg.width > 0 && loadedImg.height > 0) {
      const drawW = cw - 16;
      const drawH = spec.isSquare ? ch - 84 : ch - 16;
      const targetAspect = drawW / drawH;
      const srcAspect = loadedImg.width / loadedImg.height;
      let sx = 0;
      let sy = 0;
      let sw = loadedImg.width;
      let sh = loadedImg.height;
      if (srcAspect > targetAspect) {
        sw = loadedImg.height * targetAspect;
        sx = (loadedImg.width - sw) / 2;
      } else {
        sh = loadedImg.width / targetAspect;
        sy = (loadedImg.height - sh) * 0.2;
      }
      ctx.drawImage(loadedImg, sx, sy, sw, sh, 8, 8, drawW, drawH);
    }

    const bannerH = 70;
    const bannerY = ch - bannerH - 8;
    ctx.fillStyle = 'rgba(7, 11, 24, 0.84)';
    ctx.fillRect(8, bannerY, cw - 16, bannerH);

    ctx.fillStyle = spec.frontAccent;
    ctx.font = `900 ${spec.isSquare ? 28 : 24}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(spec.title, cw / 2, bannerY + 24);

    ctx.fillStyle = '#fde047';
    ctx.font = `bold ${spec.isSquare ? 17 : 15}px monospace`;
    ctx.fillText(`${label} · ${getBoxRewardAmount(slotIndex)} SOL`, cw / 2, bannerY + 52);

    ctx.strokeStyle = spec.frontAccent;
    ctx.lineWidth = 10;
    ctx.strokeRect(5, 5, cw - 10, ch - 10);

    tex.needsUpdate = true;
  };

  drawArtwork();

  const img = new window.Image();
  img.crossOrigin = 'anonymous';
  img.onload = () => drawArtwork(img);
  img.src = spec.imgSrc;

  return tex;
}

const rarityBadgeTexCache = new Map<'gold' | 'rainbow', THREE.CanvasTexture>();
function getRarityBadgeTexture(rarity: 'gold' | 'rainbow'): THREE.CanvasTexture {
  const hit = rarityBadgeTexCache.get(rarity);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 96;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.clearRect(0, 0, 256, 96);
    if (rarity === 'rainbow') {
      const grad = ctx.createLinearGradient(0, 0, 256, 96);
      grad.addColorStop(0, '#ec4899');
      grad.addColorStop(0.35, '#eab308');
      grad.addColorStop(0.7, '#22d3ee');
      grad.addColorStop(1, '#a855f7');
      ctx.fillStyle = grad;
    } else {
      const grad = ctx.createLinearGradient(0, 0, 256, 96);
      grad.addColorStop(0, '#fef08a');
      grad.addColorStop(0.5, '#facc15');
      grad.addColorStop(1, '#f59e0b');
      ctx.fillStyle = grad;
    }
    ctx.beginPath();
    ctx.roundRect(8, 12, 240, 72, 24);
    ctx.fill();
    ctx.lineWidth = 6;
    ctx.strokeStyle = rarity === 'rainbow' ? '#ffffff' : '#78350f';
    ctx.stroke();
    ctx.fillStyle = rarity === 'rainbow' ? '#ffffff' : '#451a03';
    ctx.font = '900 34px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (rarity === 'rainbow') {
      ctx.shadowColor = 'rgba(0,0,0,0.7)';
      ctx.shadowBlur = 6;
    }
    ctx.fillText(rarity === 'rainbow' ? '🌈 무지개 ×5' : '✨ 황금 ×2', 128, 49);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  rarityBadgeTexCache.set(rarity, tex);
  return tex;
}

function attachRarityVisual(
  parent: THREE.Object3D,
  rarity: GachaRarity | undefined,
  dims: { w: number; h: number; d: number }
) {
  if (rarity !== 'gold' && rarity !== 'rainbow') return;
  const isRainbow = rarity === 'rainbow';
  const baseColor = isRainbow ? '#e879f9' : '#facc15';
  const shellGeo = new THREE.BoxGeometry(dims.w * 1.12, dims.h * 1.14, dims.d * 1.12);
  const shellMat = new THREE.MeshBasicMaterial({
    color: baseColor,
    transparent: true,
    opacity: 0.30,
    depthWrite: false,
  });
  const shellMesh = new THREE.Mesh(shellGeo, shellMat);
  shellMesh.userData.rarityAura = rarity;
  parent.add(shellMesh);

  const edgeGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(dims.w * 1.13, dims.h * 1.15, dims.d * 1.13));
  const edgeMat = new THREE.LineBasicMaterial({ color: isRainbow ? '#f0abfc' : '#fef08a' });
  const edgeLines = new THREE.LineSegments(edgeGeo, edgeMat);
  edgeLines.userData.rarityEdge = rarity;
  parent.add(edgeLines);

  const badgeMat = new THREE.SpriteMaterial({
    map: getRarityBadgeTexture(rarity),
    transparent: true,
    depthTest: false,
  });
  const badgeSprite = new THREE.Sprite(badgeMat);
  badgeSprite.position.set(0, Math.max(0.24, dims.h / 2 + 0.18), 0);
  badgeSprite.scale.set(0.46, 0.17, 1);
  badgeSprite.renderOrder = 20;
  badgeSprite.raycast = () => {};
  parent.add(badgeSprite);
}

function createFigureBoxMaterials(slotIndex: number, label: string, rarity?: GachaRarity): THREE.MeshStandardMaterial[] {
  const spec = getSpecForSlot(slotIndex);
  const rewardSol = getBoxRewardAmount(slotIndex);
  const frontTex = createFigureFrontTexture(slotIndex, label);
  const sideTex = createSidePanelTexture(spec.title, spec.sideAccent, spec.sideBg, rewardSol);
  const emissive = rarity === 'rainbow' ? '#a21caf' : rarity === 'gold' ? '#ca8a04' : '#000000';
  const emissiveIntensity = rarity ? 0.32 : 0;
  const frontMat = new THREE.MeshStandardMaterial({
    map: frontTex,
    roughness: rarity ? 0.16 : 0.24,
    metalness: rarity ? 0.42 : 0.14,
    emissive,
    emissiveIntensity,
  });
  const sideMat = new THREE.MeshStandardMaterial({
    map: sideTex,
    roughness: rarity ? 0.18 : 0.30,
    metalness: rarity ? 0.48 : 0.22,
    emissive,
    emissiveIntensity,
  });
  if (isSeesawSlot(slotIndex)) {
    return [sideMat, sideMat, frontMat, frontMat, frontMat, sideMat];
  }
  return [sideMat, sideMat, frontMat, frontMat, sideMat, sideMat];
}

function createPlushMaterial(imgSrc: string): THREE.MeshStandardMaterial {
  const loader = new THREE.TextureLoader();
  const tex = loader.load(imgSrc);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return new THREE.MeshStandardMaterial({
    map: tex,
    roughness: 0.72,
    metalness: 0.04,
    alphaTest: 0.08,
  });
}

// 포켓몬 밀판 캡슐 공유 지오메트리 및 텍스처 캐시 (28개 캡슐 경량 렌더링)
const pokemonTexCache = new Map<string, THREE.Texture>();
const pokemonCapMatCache = new Map<string, {
  bottom: THREE.MeshStandardMaterial;
  top: THREE.MeshStandardMaterial;
  band: THREE.MeshStandardMaterial;
  art: THREE.MeshStandardMaterial;
}>();
let sharedCapGeos: {
  bottom: THREE.CylinderGeometry;
  top: THREE.CylinderGeometry;
  band: THREE.CylinderGeometry;
  button: THREE.CylinderGeometry;
  topArt: THREE.CircleGeometry;
  sideArt: THREE.CircleGeometry;
} | null = null;

function getPokemonCapsuleAssets(poke: ReturnType<typeof getPokemonCapsuleInfo>) {
  if (!sharedCapGeos) {
    const r = PUSHER_CAPSULE_RADIUS;
    const h = PUSHER_CAPSULE_HEIGHT;
    sharedCapGeos = {
      bottom: new THREE.CylinderGeometry(r, r * 0.88, h * 0.46, 22),
      top: new THREE.CylinderGeometry(r * 0.90, r, h * 0.44, 22),
      band: new THREE.CylinderGeometry(r * 1.025, r * 1.025, h * 0.11, 22),
      button: new THREE.CylinderGeometry(r * 0.21, r * 0.21, 0.016, 14),
      topArt: new THREE.CircleGeometry(r * 0.84, 22),
      sideArt: new THREE.CircleGeometry(r * 0.56, 18),
    };
  }
  let mats = pokemonCapMatCache.get(poke.key);
  if (!mats) {
    let tex = pokemonTexCache.get(poke.imgSrc);
    if (!tex) {
      tex = new THREE.TextureLoader().load(poke.imgSrc);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = 4;
      pokemonTexCache.set(poke.imgSrc, tex);
    }
    mats = {
      bottom: new THREE.MeshStandardMaterial({
        color: poke.color,
        emissive: poke.color,
        emissiveIntensity: 0.12,
        roughness: 0.26,
        metalness: 0.12,
      }),
      top: new THREE.MeshStandardMaterial({
        color: '#f8fafc',
        roughness: 0.22,
        metalness: 0.08,
      }),
      band: new THREE.MeshStandardMaterial({
        color: '#1e293b',
        roughness: 0.35,
        metalness: 0.3,
      }),
      art: new THREE.MeshStandardMaterial({
        map: tex,
        roughness: 0.35,
        metalness: 0.05,
      }),
    };
    pokemonCapMatCache.set(poke.key, mats);
  }
  return { geos: sharedCapGeos, mats };
}

function createPokemonCapsuleGroup(seatIndex: number, label?: string): THREE.Group {
  const poke = getPokemonCapsuleInfo(seatIndex, label);
  const { geos, mats } = getPokemonCapsuleAssets(poke);
  const h = PUSHER_CAPSULE_HEIGHT;
  const r = PUSHER_CAPSULE_RADIUS;
  const g = new THREE.Group();

  const bottomMesh = new THREE.Mesh(geos.bottom, mats.bottom);
  bottomMesh.position.y = -h * 0.25;
  bottomMesh.castShadow = true;
  bottomMesh.receiveShadow = true;
  g.add(bottomMesh);

  const topMesh = new THREE.Mesh(geos.top, mats.top);
  topMesh.position.y = h * 0.24;
  topMesh.castShadow = true;
  topMesh.receiveShadow = true;
  g.add(topMesh);

  const bandMesh = new THREE.Mesh(geos.band, mats.band);
  bandMesh.position.y = 0;
  g.add(bandMesh);

  const btn = new THREE.Mesh(geos.button, mats.top);
  btn.rotation.x = Math.PI / 2;
  btn.position.set(0, 0, r * 1.01);
  g.add(btn);

  // 상단 포켓몬 얼굴 엠블럼 (항공뷰/정면 까치발뷰 시인성)
  const topArt = new THREE.Mesh(geos.topArt, mats.art);
  topArt.rotation.x = -Math.PI / 2;
  topArt.position.y = h * 0.468;
  g.add(topArt);

  // 전면/후면 포켓몬 스티커 (정면뷰 시인성)
  const frontArt = new THREE.Mesh(geos.sideArt, mats.art);
  frontArt.position.set(0, h * 0.16, r * 0.99);
  g.add(frontArt);

  const backArt = new THREE.Mesh(geos.sideArt, mats.art);
  backArt.rotation.y = Math.PI;
  backArt.position.set(0, h * 0.16, -r * 0.99);
  g.add(backArt);

  return g;
}

const MAGNET_BLOCK_W = 0.28;
const MAGNET_BLOCK_H = 0.16;
const MAGNET_BLOCK_D = 0.50;

let sharedMagnetBlockAssets: {
  geos: {
    core: THREE.BoxGeometry;
    poleCap: THREE.BoxGeometry;
    band: THREE.BoxGeometry;
    topArt: THREE.PlaneGeometry;
    frontArt: THREE.PlaneGeometry;
  };
  mats: {
    core: THREE.MeshStandardMaterial;
    poleNorth: THREE.MeshStandardMaterial;
    poleSouth: THREE.MeshStandardMaterial;
    band: THREE.MeshStandardMaterial;
    art: THREE.MeshStandardMaterial;
  };
} | null = null;

function getMagnetBlockAssets() {
  if (!sharedMagnetBlockAssets) {
    const w = MAGNET_BLOCK_W;
    const h = MAGNET_BLOCK_H;
    const d = MAGNET_BLOCK_D;
    const artCanvas = document.createElement('canvas');
    artCanvas.width = 280;
    artCanvas.height = 500;
    const artTex = new THREE.CanvasTexture(artCanvas);
    artTex.colorSpace = THREE.SRGBColorSpace;
    const drawMagnetCard = (img?: HTMLImageElement) => {
      const ctx = artCanvas.getContext('2d');
      if (!ctx) return;
      ctx.fillStyle = '#431407';
      ctx.fillRect(0, 0, 280, 500);
      if (img && img.width > 0 && img.height > 0) {
        const drawW = 264;
        const drawH = 420;
        const targetAspect = drawW / drawH;
        const srcAspect = img.width / img.height;
        let sx = 0, sy = 0, sw = img.width, sh = img.height;
        if (srcAspect > targetAspect) {
          sw = img.height * targetAspect;
          sx = (img.width - sw) / 2;
        } else {
          sh = img.width / targetAspect;
          sy = (img.height - sh) * 0.15;
        }
        ctx.drawImage(img, sx, sy, sw, sh, 8, 8, drawW, drawH);
      }
      ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
      ctx.fillRect(8, 428, 264, 64);
      ctx.fillStyle = '#fdba74';
      ctx.font = '900 24px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('ORIHIME 🧲', 140, 452);
      ctx.fillStyle = '#fde047';
      ctx.font = 'bold 15px monospace';
      ctx.fillText('MAGNET BLOCK', 140, 477);
      ctx.strokeStyle = '#fbbf24';
      ctx.lineWidth = 10;
      ctx.strokeRect(5, 5, 270, 490);
      artTex.needsUpdate = true;
    };
    drawMagnetCard();
    const img = new window.Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => drawMagnetCard(img);
    img.src = '/assets/orihime.png';

    sharedMagnetBlockAssets = {
      geos: {
        core: new THREE.BoxGeometry(w, h * 0.86, d * 0.78),
        poleCap: new THREE.BoxGeometry(w * 1.02, h * 0.94, d * 0.12),
        band: new THREE.BoxGeometry(w * 1.04, h * 0.24, d * 0.80),
        topArt: new THREE.PlaneGeometry(w * 0.92, d * 0.74),
        frontArt: new THREE.PlaneGeometry(w * 0.76, h * 0.72),
      },
      mats: {
        core: new THREE.MeshStandardMaterial({
          color: '#334155',
          roughness: 0.24,
          metalness: 0.88,
        }),
        poleNorth: new THREE.MeshStandardMaterial({
          color: '#dc2626',
          emissive: '#991b1b',
          emissiveIntensity: 0.25,
          roughness: 0.25,
          metalness: 0.65,
        }),
        poleSouth: new THREE.MeshStandardMaterial({
          color: '#e2e8f0',
          roughness: 0.18,
          metalness: 0.92,
        }),
        band: new THREE.MeshStandardMaterial({
          color: '#fbbf24',
          emissive: '#d97706',
          emissiveIntensity: 0.42,
          roughness: 0.22,
          metalness: 0.85,
        }),
        art: new THREE.MeshStandardMaterial({
          map: artTex,
          roughness: 0.26,
          metalness: 0.12,
        }),
      },
    };
  }
  return sharedMagnetBlockAssets;
}

function createMagnetBlockGroup(rarity?: GachaRarity): THREE.Group {
  const { geos, mats } = getMagnetBlockAssets();
  const h = MAGNET_BLOCK_H;
  const d = MAGNET_BLOCK_D;
  const g = new THREE.Group();

  const coreMat =
    rarity === 'gold'
      ? new THREE.MeshStandardMaterial({
          color: '#facc15',
          emissive: '#ca8a04',
          emissiveIntensity: 0.48,
          roughness: 0.16,
          metalness: 0.92,
        })
      : rarity === 'rainbow'
      ? new THREE.MeshStandardMaterial({
          color: '#e879f9',
          emissive: '#a855f7',
          emissiveIntensity: 0.50,
          roughness: 0.15,
          metalness: 0.92,
        })
      : mats.core;

  const coreMesh = new THREE.Mesh(geos.core, coreMat);
  coreMesh.castShadow = true;
  coreMesh.receiveShadow = true;
  g.add(coreMesh);

  const northCap = new THREE.Mesh(geos.poleCap, mats.poleNorth);
  northCap.position.set(0, 0, d * 0.44);
  northCap.castShadow = true;
  g.add(northCap);

  const southCap = new THREE.Mesh(geos.poleCap, mats.poleSouth);
  southCap.position.set(0, 0, -d * 0.44);
  southCap.castShadow = true;
  g.add(southCap);

  const bandMat =
    rarity === 'gold'
      ? new THREE.MeshStandardMaterial({
          color: '#fef08a',
          emissive: '#eab308',
          emissiveIntensity: 0.75,
          roughness: 0.14,
          metalness: 0.95,
        })
      : rarity === 'rainbow'
      ? new THREE.MeshStandardMaterial({
          color: '#67e8f9',
          emissive: '#ec4899',
          emissiveIntensity: 0.72,
          roughness: 0.14,
          metalness: 0.95,
        })
      : mats.band;

  const bandMesh = new THREE.Mesh(geos.band, bandMat);
  bandMesh.position.set(0, 0, 0);
  g.add(bandMesh);

  const topArt = new THREE.Mesh(geos.topArt, mats.art);
  topArt.rotation.x = -Math.PI / 2;
  topArt.position.set(0, h * 0.44, 0);
  g.add(topArt);

  const frontArt = new THREE.Mesh(geos.frontArt, mats.art);
  frontArt.position.set(0, 0, d * 0.502);
  g.add(frontArt);

  if (rarity === 'gold' || rarity === 'rainbow') {
    attachRarityVisual(g, rarity, { w: MAGNET_BLOCK_W, h: MAGNET_BLOCK_H, d: MAGNET_BLOCK_D });
  }

  return g;
}

function createSeesawPlankTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    // 좌측: 노란/검정 해저드 DROP 존
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 0, 512, 256);

    ctx.fillStyle = '#facc15';
    ctx.fillRect(10, 14, 224, 228);
    ctx.fillStyle = '#0f172a';
    for (let x = -40; x < 240; x += 36) {
      ctx.beginPath();
      ctx.moveTo(x, 14);
      ctx.lineTo(x + 18, 14);
      ctx.lineTo(x - 10, 40);
      ctx.lineTo(x - 28, 40);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(x, 216);
      ctx.lineTo(x + 18, 216);
      ctx.lineTo(x - 10, 242);
      ctx.lineTo(x - 28, 242);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = '#111827';
    ctx.fillRect(22, 46, 200, 164);
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(122, 128, 52, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = '#fde047';
    ctx.font = '900 28px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('⬇️ DROP', 122, 114);
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText('쇳덩이 투하!', 122, 148);

    // 중앙 피벗
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(248, 8, 16, 240);

    // 우측: 빨간/골드 LAUNCH 존
    ctx.fillStyle = '#991b1b';
    ctx.fillRect(278, 14, 224, 228);
    ctx.strokeStyle = '#fca5a5';
    ctx.lineWidth = 5;
    ctx.strokeRect(284, 20, 212, 216);
    ctx.fillStyle = '#fef08a';
    ctx.font = '900 30px sans-serif';
    ctx.fillText('🚀 LAUNCH', 390, 112);
    ctx.fillStyle = '#fee2e2';
    ctx.font = 'bold 20px sans-serif';
    ctx.fillText('⬅️ WIN 발사!', 390, 148);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// 롱 <> 다이아몬드 갈고리 형상 (+36% 연장 · 높이 0.44~0.64m 전 상품 하단까지 깊게 감싸며 닫힘 시 끝단이 중앙 x≈0에서 맞닿음)
const ARM_SEGMENTS = [
  { pos: [0.12, -0.23, 0] as const, rotZ: 0.48, half: [0.028, 0.26, 0.045] as const, mass: 0.12, isTip: false },
  { pos: [0.11, -0.68, 0] as const, rotZ: -0.53, half: [0.026, 0.256, 0.052] as const, mass: 0.12, isTip: false },
  { pos: [-0.105, -0.91, 0] as const, rotZ: 0.03, half: [0.082, 0.025, 0.072] as const, mass: 0.09, isTip: true },
];

const CLAW_OPEN_ANGLE = 0.72;
const CLAW_RELEASE_ANGLE = 0.94;
const CLAW_CLOSE_TARGET = -0.05;

const G_ENV = 1 << 0;
const G_BAR = 1 << 1;
const G_PRIZE = 1 << 2;
const G_HEAD = 1 << 3;
const G_ARM = 1 << 4;
/** 피규어 ↑ 이동이 안쪽 끝에 닿은 뒤 손을 떼지 않을 때 자동 하강까지의 대기(초) — Unity 와 동일 */
const UP_LIMIT_AUTO_DROP_SEC = 3;

/** 레어 상품 보상 배수 (서버 GACHA_RARITY_TABLE 과 동일) */
export const RARITY_MULTIPLIER = { gold: 2, rainbow: 5 } as const;

const makeGroup = (membership: number, filter: number) =>
  ((membership & 0xffff) << 16) | (filter & 0xffff);

export const RapierUfoMachine3D: React.FC<RapierUfoMachine3DProps> = ({
  openMedalNonce = 0,
  navRequest,
  hideMachineNav = false,
  stageOverlay,
  onViewChange,
  onBackToLobby,
  onAdminRestock,
  isRestocking = false,
  items,
  isMyTurn,
  lockedByOther,
  turnKey,
  onTurnFinish,
  onStartTurnRequest,
  canStartTurn,
  selectedMember,
  selectedMemberTickets,
  isStarting,
  isFinishing = false,
  seesawUsedWeights,
  clearedMagnetBalls,
  reservedForOther = null,
  myReservationHold = null,
  onReserve,
  isReserving = false,
  serverClockOffset = 0,
  sessionProgress = null,
  otherSessionProgress = null,
  machineIndex,
  machineCount,
  machineLabel,
  machineDifficulty,
  machineRewardSol,
  onPrevMachine,
  onNextMachine,
  onSelectMachine,
  machineSummaries = [],
  isMachineSuspended = false,
  isAdmin = false,
  onAdminRefill,
  onAdminReset,
  isRefilling = false,
  isResetting = false,
  tuning = DEFAULT_PHYSICS_TUNING,
  sandboxMode = false,
  onCapsulePlayed,
  onSlotPlayed,
  onJankenPlayed,
  onPachinkoPlayed,
  onRoulettePlayed,
  suspendedMinigames = [],
  pachinkoLockedByOther = null,
  pachinkoBallsFromServer = 0,
  pachinkoBallsUpdatedAtFromServer = 0,
  pachinkoDailyLaunchFromServer = null,
}) => {
  const mountRef = useRef<HTMLDivElement>(null);
  const [engineReady, setEngineReady] = useState(false);
  const [engineError, setEngineError] = useState<string | null>(null);
  const [phase, setPhase] = useState<CranePhase>('idle');
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [droppedThisTurn, setDroppedThisTurn] = useState(0);
  const [cameraView, setCameraView] = useState<CameraView>('front');
  const [freeMovedInTurn, setFreeMovedInTurn] = useState(false);
  const [frontTiptoeDeg, setFrontTiptoeDeg] = useState(0);
  const [showExtremeDrr, setShowExtremeDrr] = useState(false);
  const [showBalanceCatch, setShowBalanceCatch] = useState(false);
  const [showStartPopup, setShowStartPopup] = useState(false);
  const [showNearNear, setShowNearNear] = useState(false);
  const [showFinishWin, setShowFinishWin] = useState(false);
  const [finishRarity, setFinishRarity] = useState<'' | 'gold' | 'rainbow'>('');
  const [showStrongGrip, setShowStrongGrip] = useState(false);
  const [showMagnetOverload, setShowMagnetOverload] = useState(false);
  const [spectateLiveActive, setSpectateLiveActive] = useState(false);
  const [spectatePhase, setSpectatePhase] = useState<string>('');

  // 캡슐토이(#15) 전용 상태 — 크레인 물리와 무관한 별도 플레이 흐름
  const [capsuleTicketsUsed, setCapsuleTicketsUsed] = useState<1 | 2 | 3>(1);
  const [capsuleSpinning, setCapsuleSpinning] = useState(false);
  const [capsuleReadyToPull, setCapsuleReadyToPull] = useState(false);
  const [capsuleResult, setCapsuleResult] = useState<{
    won: boolean;
    capsule: CapsuleVisual;
    rewardAmount: number;
    rarity?: string | null;
    draws?: Array<{ key: string; label: string; rarity?: string | null; won: boolean; rewardAmount: number }>;
    refundedTickets?: number;
  } | null>(null);
  const [capsuleError, setCapsuleError] = useState('');
  const capsuleStats = isCapsuleSlot(machineIndex) ? getCapsulePoolStats(items) : null;

  // 🎬 미니게임 리플레이 (12-05): 서버에 저장된 결과로 같은 화면·같은 연출을 다시 재생 (입력은 막음)
  const [miniReplay, setMiniReplay] = useState<{ game: string; member: string; boxLabel: string; createdAt: number; done: boolean } | null>(null);
  const miniReplayRef = useRef<typeof miniReplay>(null);
  miniReplayRef.current = miniReplay;
  const miniReplayTokenRef = useRef(0);
  const [holdemReplay, setHoldemReplay] = useState<any>(null);
  const [holdemReplayFrames, setHoldemReplayFrames] = useState<any[] | null>(null);
  const [pachinkoReplayFrames, setPachinkoReplayFrames] = useState<PachinkoFrame[] | null>(null);
  const [medalReplay, setMedalReplay] = useState<any>(null);
  const medalReplayDoneRef = useRef<(() => void) | null>(null);
  const handleCapsuleStart = useCallback(() => {
    if (miniReplayRef.current) return; // 🎬 리플레이 재생 중
    if (!sandboxMode && capsuleStats && capsuleStats.prizeCount <= 0) {
      setCapsuleError('당첨 상품이 모두 소진되었습니다! 리필을 기다려 주세요.');
      return;
    }
    setCapsuleError('');
    setCapsuleResult(null);
    setCapsuleReadyToPull(true);
  }, [sandboxMode, capsuleStats]);

  const handleCapsulePull = useCallback(async () => {
    if (!capsuleReadyToPull || capsuleSpinning) return;
    if (miniReplayRef.current) return; // 🎬 리플레이 재생 중

    if (!sandboxMode && (!selectedMember || selectedMemberTickets < capsuleTicketsUsed)) return;
    setCapsuleError('');
    setCapsuleSpinning(true);
    if (soundEnabledRef.current) {
      try {
        if (leverAudioRef.current) {
          leverAudioRef.current.currentTime = 0;
          leverAudioRef.current.play().catch(() => {});
        }
        if (boggleAudioRef.current) {
          boggleAudioRef.current.currentTime = 0;
          boggleAudioRef.current.play().catch(() => {});
        }
      } catch {}
    }
    try {
      type SpinDrawItem = {
        pickedId: string;
        key: string;
        label: string;
        img?: string;
        ring: string;
        rarity?: string | null;
        won: boolean;
        rewardAmount: number;
      };
      let serverDraws: SpinDrawItem[] = [];
      let won = false;
      let rewardAmount = 0;
      let refundedTickets = 0;
      let winRecord: GachaWinRecord | null = null;
      let winRecords: GachaWinRecord[] = [];
      let ticketsByMember: Record<string, any> = {};

      if (sandboxMode) {
        const pool = [...itemsRef.current];
        const pullN = Math.min(capsuleTicketsUsed, Math.max(1, pool.length));
        for (let s = 0; s < pullN; s++) {
          if (pool.length > 0) {
            const idx = Math.floor(Math.random() * pool.length);
            const picked = pool.splice(idx, 1)[0];
            const info = getCapsulePoolInfo(picked);
            const cap = info.isMiss ? MISS_CAPSULE : CAPSULE_PRIZES.find((c) => c.key === info.key) || MISS_CAPSULE;
            const r = !info.isMiss ? (picked.rarity || null) : null;
            const amt = !info.isMiss
              ? Number((scaleGachaSol(0.005) * (r === 'rainbow' ? 5 : r === 'gold' ? 2 : 1)).toFixed(6))
              : 0;
            serverDraws.push({
              pickedId: picked.id,
              key: cap.key,
              label: cap.label,
              img: cap.img ? new URL(cap.img, window.location.origin).toString() : undefined,
              ring: cap.ring,
              rarity: r,
              won: !info.isMiss,
              rewardAmount: amt,
            });
          } else {
            const w = Math.random() < 0.17;
            const cap = w ? CAPSULE_PRIZES[Math.floor(Math.random() * CAPSULE_PRIZES.length)] : MISS_CAPSULE;
            serverDraws.push({
              pickedId: '',
              key: cap.key,
              label: cap.label,
              img: cap.img ? new URL(cap.img, window.location.origin).toString() : undefined,
              ring: cap.ring,
              rarity: null,
              won: w,
              rewardAmount: w ? scaleGachaSol(0.005) : 0,
            });
          }
        }
        won = serverDraws.some((d) => d.won);
        rewardAmount = Number(serverDraws.reduce((acc, d) => acc + d.rewardAmount, 0).toFixed(6));
      } else {
        const resp = await fetch('/api/gacha/capsule', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ member: selectedMember, machineIndex, ticketsUsed: capsuleTicketsUsed }),
        });
        const data = await resp.json();
        if (!resp.ok || !data.success) {
          setCapsuleError(data.message || '캡슐 가챠 실패');
          return;
        }
        won = !!data.won;
        rewardAmount = Number(data.rewardAmount) || 0;
        refundedTickets = Number(data.refundedTickets) || 0;
        winRecord = data.winRecord || null;
        winRecords = Array.isArray(data.winRecords) ? data.winRecords : winRecord ? [winRecord] : [];
        ticketsByMember = data.ticketsByMember || {};
        const rawDraws = Array.isArray(data.draws) && data.draws.length > 0 ? data.draws : [{ pickedId: data.capsule?.id || '', key: data.capsule?.key || 'miss', name: data.capsule?.name || '꽝', rarity: data.capsule?.rarity || null, won, rewardAmount }];
        serverDraws = rawDraws.map((d: any) => {
          const cap = d.key === 'miss' || !d.won ? MISS_CAPSULE : CAPSULE_PRIZES.find((c) => c.key === d.key) || MISS_CAPSULE;
          return {
            pickedId: String(d.pickedId || ''),
            key: cap.key,
            label: cap.label,
            img: cap.img ? new URL(cap.img, window.location.origin).toString() : undefined,
            ring: cap.ring,
            rarity: d.rarity || null,
            won: !!d.won,
            rewardAmount: Number(d.rewardAmount) || 0,
          };
        });
      }

      const primaryDraw = serverDraws.find((d) => d.won) || serverDraws[serverDraws.length - 1];
      const primaryCapsule = primaryDraw.won
        ? CAPSULE_PRIZES.find((c) => c.key === primaryDraw.key) || MISS_CAPSULE
        : MISS_CAPSULE;

      // Unity 3D 캡슐 머신 회전 + 1/2/3개 연속 배출 및 레어도 개봉 연출 대기
      const waitMs = 2400 + Math.max(0, serverDraws.length - 1) * 1100;
      await new Promise<void>((resolve) => {
        let settled = false;
        const finish = () => {
          if (settled) return;
          settled = true;
          window.removeEventListener('aial-capsule-done', onDone);
          resolve();
        };
        const onDone = () => finish();
        window.addEventListener('aial-capsule-done', onDone);
        setTimeout(finish, waitMs);
        simControlRef.current?.spinCapsule?.({
          draws: serverDraws.map((d) => ({
            pickedId: d.pickedId,
            key: d.key,
            label: d.label,
            img: d.img,
            ring: d.ring,
            rarity: d.rarity,
            won: d.won,
          })),
        });
      });

      setCapsuleResult({
        won,
        capsule: primaryCapsule,
        rewardAmount,
        rarity: primaryDraw.rarity || null,
        draws: serverDraws.map((d) => ({
          key: d.key,
          label: d.label,
          rarity: d.rarity,
          won: d.won,
          rewardAmount: d.rewardAmount,
        })),
        refundedTickets,
      });
      if (won && soundEnabledRef.current) {
        const pick = Math.random() < 0.5 ? finishAudioRef.current : finish2AudioRef.current;
        try {
          if (pick) {
            pick.currentTime = 0;
            pick.play().catch(() => {});
          }
        } catch {}
      }
      if (!sandboxMode) {
        const wonTxt = serverDraws
          .filter((d) => d.won)
          .map((d) => `${d.rarity === 'rainbow' ? '🌈무지개 ' : d.rarity === 'gold' ? '✨황금 ' : ''}${d.label}`)
          .join(', ');
        const refundMsg = refundedTickets > 0 ? ` (소진 환불 ${refundedTickets}장)` : '';
        onCapsulePlayed?.({
          won,
          winRecord,
          winRecords,
          refundedTickets,
          ticketsByMember,
          message: won
            ? `🎁 [${serverDraws.length}회] ${wonTxt} 당첨! 총 +${rewardAmount} SOL${refundMsg}`
            : `💨 [${serverDraws.length}회] 모두 꽝... 남은 캡슐이 소진되었습니다!${refundMsg}`,
        });
      }
    } catch (e: any) {
      setCapsuleError(e?.message || '네트워크 오류');
    } finally {
      setCapsuleSpinning(false);
      setCapsuleReadyToPull(false);
    }
  }, [capsuleReadyToPull, capsuleSpinning, selectedMember, selectedMemberTickets, capsuleTicketsUsed, machineIndex, onCapsulePlayed, sandboxMode]);

  // 777 슬롯머신 전용 상태 — 크레인/캡슐과 무관한 별도 플레이 흐름 (현재 4600 전용 프로토타입)
  const [showSlotMachine, setShowSlotMachine] = useState(false);
  const [slotSpinning, setSlotSpinning] = useState(false);
  const [slotReels, setSlotReels] = useState<string[]>(SLOT_IDLE_REELS);
  const [slotResult, setSlotResult] = useState<{ won: boolean; rewardAmount: number } | null>(null);
  const [slotError, setSlotError] = useState('');
  const slotSpinTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const handleSlotPull = useCallback(async () => {
    if (slotSpinning) return;
    if (miniReplayRef.current) return; // 🎬 리플레이 재생 중

    if (!selectedMember) {
      setSlotError('유저를 먼저 선택하세요');
      return;
    }
    // 연습실(4300)은 가챠권 보유량과 무관하게 무한 플레이
    if (!sandboxMode && selectedMemberTickets < 1) {
      setSlotError('가챠권이 부족합니다');
      return;
    }
    setSlotError('');
    setSlotResult(null);
    setSlotSpinning(true);
    if (soundEnabledRef.current && leverAudioRef.current) {
      try {
        leverAudioRef.current.currentTime = 0;
        leverAudioRef.current.play().catch(() => {});
      } catch {}
    }

    // 결과 도착 전까지 심볼을 빠르게 랜덤 순환시켜 "스핀" 느낌을 줌
    const symbolKeys = SLOT_SYMBOLS.map((s) => s.key);
    if (slotSpinTimerRef.current) clearInterval(slotSpinTimerRef.current);
    slotSpinTimerRef.current = setInterval(() => {
      setSlotReels([0, 1, 2].map(() => symbolKeys[Math.floor(Math.random() * symbolKeys.length)]));
    }, 80);

    try {
      // 연습실: 실제 DB/가챠권에 영향 없이 동일한 확률만 로컬에서 재현
      if (sandboxMode) {
        await new Promise((r) => setTimeout(r, 900));
        if (slotSpinTimerRef.current) {
          clearInterval(slotSpinTimerRef.current);
          slotSpinTimerRef.current = null;
        }
        const sim = simulateSlotLocally();
        setSlotReels(sim.reels);
        setSlotResult({ won: sim.won, rewardAmount: sim.rewardAmount });
        setSlotSpinning(false);
        if (sim.won && soundEnabledRef.current) {
          const pick = Math.random() < 0.5 ? finishAudioRef.current : finish2AudioRef.current;
          try {
            if (pick) {
              pick.currentTime = 0;
              pick.play().catch(() => {});
            }
          } catch {}
        }
        return;
      }

      const resp = await fetch('/api/gacha/slot', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ member: selectedMember }),
      });
      const data = await resp.json();

      // 최소 스핀 시간 보장 (너무 빨리 끝나면 어색함)
      await new Promise((r) => setTimeout(r, 900));
      if (slotSpinTimerRef.current) {
        clearInterval(slotSpinTimerRef.current);
        slotSpinTimerRef.current = null;
      }

      if (!resp.ok || !data.success) {
        setSlotError(data.message || '슬롯머신 처리 실패');
        setSlotSpinning(false);
        return;
      }

      setSlotReels(data.reels);
      setSlotResult({ won: !!data.won, rewardAmount: data.rewardAmount || 0 });
      setSlotSpinning(false);

      if (data.won && soundEnabledRef.current) {
        const pick = Math.random() < 0.5 ? finishAudioRef.current : finish2AudioRef.current;
        try {
          if (pick) {
            pick.currentTime = 0;
            pick.play().catch(() => {});
          }
        } catch {}
      }

      onSlotPlayed?.({
        won: !!data.won,
        winRecord: data.winRecord || null,
        ticketsByMember: data.ticketsByMember || {},
        message: data.won
          ? `🎰 777 슬롯머신 잭팟! +${data.rewardAmount} SOL`
          : '🎰 777 슬롯머신 도전 - 꽝',
      });
    } catch (e: any) {
      if (slotSpinTimerRef.current) {
        clearInterval(slotSpinTimerRef.current);
        slotSpinTimerRef.current = null;
      }
      setSlotError(e?.message || '네트워크 오류');
      setSlotSpinning(false);
    }
  }, [slotSpinning, selectedMember, selectedMemberTickets, onSlotPlayed, sandboxMode]);

  // 룰렛 전용 상태 — 12칸 원판에 가챠권 1장을 걸고 스핀, 득/실이 섞인 하이리스크 결과
  // (2026-12-02 재설계: 꽝60% · -3/+3 각10% · -6/+6 각5% · -10/+10 각4% · 전액차감1% · 전액2배1%)
  const [showRoulette, setShowRoulette] = useState(false);
  const [rouletteSpinning, setRouletteSpinning] = useState(false);
  const [rouletteLitIndex, setRouletteLitIndex] = useState(0);
  const [rouletteResult, setRouletteResult] = useState<{ resultType: string; delta: number } | null>(null);
  const [rouletteError, setRouletteError] = useState('');
  const rouletteAnimRef = useRef<number | null>(null);

  // 서버 /api/gacha/roulette의 ROULETTE_WHEEL과 반드시 동일해야 함 (12시 방향부터 시계방향 12칸)
  const ROULETTE_WHEEL: { type: 'blank' | 'add' | 'sub' | 'subAll' | 'double'; amount: number }[] = [
    { type: 'blank', amount: 0 },
    { type: 'sub', amount: 3 },
    { type: 'blank', amount: 0 },
    { type: 'add', amount: 3 },
    { type: 'blank', amount: 0 },
    { type: 'sub', amount: 6 },
    { type: 'add', amount: 6 },
    { type: 'blank', amount: 0 },
    { type: 'sub', amount: 10 },
    { type: 'add', amount: 10 },
    { type: 'subAll', amount: 0 },
    { type: 'double', amount: 0 },
  ];
  // 연습실(샌드박스) 전용 로컬 가중치 재현 — 서버 ROULETTE_WHEEL_WEIGHTS와 동일
  const ROULETTE_WHEEL_WEIGHTS = [15, 10, 15, 10, 15, 5, 5, 15, 4, 4, 1, 1];
  const rollSandboxRouletteIndex = useCallback((): number => {
    const total = ROULETTE_WHEEL_WEIGHTS.reduce((a, b) => a + b, 0);
    let roll = Math.random() * total;
    for (let i = 0; i < ROULETTE_WHEEL_WEIGHTS.length; i++) {
      roll -= ROULETTE_WHEEL_WEIGHTS[i];
      if (roll <= 0) return i;
    }
    return ROULETTE_WHEEL_WEIGHTS.length - 1;
  }, []);

  // 서버가 정한 targetIndex로 휠·공을 한 타임라인에서 굴린다 (RouletteCabinet).
  // 공이 실제로 떨어진 칸 = 결과 칸이 되도록, 결과 처리는 애니메이션 종료 콜백에서만 한다.
  const [rouletteSpinReq, setRouletteSpinReq] = useState<{ target: number; id: number } | null>(null);
  const rouletteDoneRef = useRef<{ id: number; fn: () => void } | null>(null);
  const finishRouletteSpin = useCallback((id: number) => {
    const d = rouletteDoneRef.current;
    if (!d || d.id !== id) return;
    rouletteDoneRef.current = null;
    if (rouletteAnimRef.current) clearTimeout(rouletteAnimRef.current);
    rouletteAnimRef.current = null;
    d.fn();
  }, []);
  const runRouletteSpin = useCallback((targetIndex: number, onDone: () => void) => {
    if (rouletteAnimRef.current) clearTimeout(rouletteAnimRef.current);
    const id = Date.now();
    rouletteDoneRef.current = {
      id,
      fn: () => {
        setRouletteLitIndex(targetIndex);
        onDone();
      },
    };
    setRouletteSpinReq({ target: targetIndex, id });
    // 탭 전환 등으로 휠이 화면에서 사라져도 결과 처리는 반드시 진행되도록 안전 타이머
    rouletteAnimRef.current = window.setTimeout(() => finishRouletteSpin(id), ROULETTE_SPIN_MS + 2500);
  }, [finishRouletteSpin]);

  useEffect(() => {
    return () => {
      if (rouletteAnimRef.current) clearTimeout(rouletteAnimRef.current);
    };
  }, []);

  const handleRouletteSpin = useCallback(async () => {
    if (rouletteSpinning) return;
    if (miniReplayRef.current) return; // 🎬 리플레이 재생 중

    if (!selectedMember) {
      setRouletteError('유저를 먼저 선택하세요');
      return;
    }
    if (!sandboxMode && selectedMemberTickets < 1) {
      setRouletteError('가챠권이 부족합니다');
      return;
    }
    setRouletteError('');
    setRouletteResult(null);
    setRouletteSpinning(true);
    if (soundEnabledRef.current && leverAudioRef.current) {
      try {
        leverAudioRef.current.currentTime = 0;
        leverAudioRef.current.play().catch(() => {});
      } catch {}
    }

    if (sandboxMode) {
      const idx = rollSandboxRouletteIndex();
      runRouletteSpin(idx, () => {
        const seg = ROULETTE_WHEEL[idx];
        // 연습실은 실제 보유량과 무관하게 동작하므로, 현재 표시 중인 수량을 "입장료 낸 후"로 가정해 미리보기만 계산
        const base = Math.max(0, selectedMemberTickets - 1);
        let delta = 0;
        if (seg.type === 'add') delta = seg.amount;
        else if (seg.type === 'sub') delta = -Math.min(seg.amount, base);
        else if (seg.type === 'subAll') delta = -base;
        else if (seg.type === 'double') delta = base;
        setRouletteResult({ resultType: seg.type, delta });
        setRouletteSpinning(false);
      });
      return;
    }

    try {
      const resp = await fetch('/api/gacha/roulette', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ member: selectedMember }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.success) {
        setRouletteError(data.message || '룰렛 처리 실패');
        setRouletteSpinning(false);
        return;
      }
      runRouletteSpin(data.wheelIndex, () => {
        const delta = Number(data.delta) || 0;
        setRouletteResult({ resultType: data.resultType || 'blank', delta });
        setRouletteSpinning(false);
        onRoulettePlayed?.({
          won: delta > 0,
          winRecord: null,
          ticketsByMember: data.ticketsByMember || {},
          message: data.message || (delta > 0 ? `🎡 룰렛 +${delta}장` : delta < 0 ? `🎡 룰렛 ${delta}장` : '🎡 룰렛 꽝'),
        });
      });
    } catch (e: any) {
      setRouletteError(e?.message || '네트워크 오류');
      setRouletteSpinning(false);
    }
  }, [rouletteSpinning, selectedMember, selectedMemberTickets, onRoulettePlayed, sandboxMode, rollSandboxRouletteIndex, runRouletteSpin]);

  const rouletteSegmentLabel = useCallback((seg: { type: string; amount: number }): string => {
    if (seg.type === 'blank') return '꽝';
    if (seg.type === 'subAll') return '전액차감';
    if (seg.type === 'double') return 'X2';
    if (seg.type === 'add') return `+${seg.amount}`;
    return `-${seg.amount}`;
  }, []);

  // 짱켄맨 전용 상태 — 크레인/캡슐/슬롯과 무관한 별도 플레이 흐름 (현재 4600 전용 프로토타입)
  const [showJanken, setShowJanken] = useState(false);
  const [jankenPhase, setJankenPhase] = useState<'idle' | 'cycling' | 'fever' | 'result'>('idle');
  const [jankenHandIndex, setJankenHandIndex] = useState(0);
  const [jankenResult, setJankenResult] = useState<{
    outcome: 'win' | 'lose';
    serverHand: JankenHand;
    message: string;
    ticketsAwarded?: number;
  } | null>(null);
  const [jankenWinFlash, setJankenWinFlash] = useState(false);
  const [jankenLoseFlash, setJankenLoseFlash] = useState(false);
  // 피버 휠(원판 2번째 링)이 현재 가리키고 있는 칸 인덱스 — 스핀 애니메이션 동안 빠르게 바뀌다가 서버가 정한 칸에 멈춤
  const [jankenWheelLitIndex, setJankenWheelLitIndex] = useState(0);
  const jankenWheelAnimRef = useRef<number | null>(null);
  const [jankenError, setJankenError] = useState('');
  const jankenRoundIdRef = useRef<string | null>(null);
  const jankenCycleStartRef = useRef<number>(0);
  const jankenIntervalRef = useRef<number>(300);
  const jankenPhaseOffsetRef = useRef<number>(0);
  const jankenSeedRef = useRef<number>(0);
  const jankenTickTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopJankenTicker = useCallback(() => {
    if (jankenTickTimerRef.current) {
      clearInterval(jankenTickTimerRef.current);
      jankenTickTimerRef.current = null;
    }
  }, []);

  const startJankenTicker = useCallback(() => {
    stopJankenTicker();
    // 매우 빠르게(인터벌보다 짧은 틱으로) 화면을 갱신해 완전 랜덤 순서를 체감하게 함
    jankenTickTimerRef.current = setInterval(() => {
      const elapsed = Date.now() - jankenCycleStartRef.current + jankenPhaseOffsetRef.current;
      const slot = Math.floor(elapsed / jankenIntervalRef.current);
      setJankenHandIndex(jankenSlotHashIndex(jankenSeedRef.current, slot));
    }, 25);
  }, [stopJankenTicker]);

  // 승리 시 피버 휠(2번째 링)을 빠르게 돌리다가 서버가 정한 targetIndex 칸에 점점 느려지며 멈추는 연출
  const runJankenWheelSpin = useCallback((targetIndex: number, onDone: () => void) => {
    if (jankenWheelAnimRef.current) cancelAnimationFrame(jankenWheelAnimRef.current);
    const total = JANKEN_FEVER_WHEEL.length;
    const loops = 3 + Math.floor(Math.random() * 3); // 3~5바퀴 돌고 멈춤
    const totalSteps = loops * total + targetIndex;
    const duration = 3200;
    const start = performance.now();
    const tick = (now: number) => {
      const elapsed = now - start;
      const t = Math.min(1, elapsed / duration);
      const eased = 1 - Math.pow(1 - t, 3); // ease-out cubic — 처음엔 빠르게, 끝에 갈수록 느려짐
      const stepFloat = eased * totalSteps;
      const idx = Math.floor(stepFloat) % total;
      setJankenWheelLitIndex(idx);
      if (t < 1) {
        jankenWheelAnimRef.current = requestAnimationFrame(tick);
      } else {
        setJankenWheelLitIndex(targetIndex);
        jankenWheelAnimRef.current = null;
        onDone();
      }
    };
    jankenWheelAnimRef.current = requestAnimationFrame(tick);
  }, []);

  useEffect(() => {
    return () => {
      if (jankenWheelAnimRef.current) cancelAnimationFrame(jankenWheelAnimRef.current);
    };
  }, []);

  const handleJankenStart = useCallback(async () => {
    if (jankenPhase === 'cycling' || jankenPhase === 'fever') return;
    if (miniReplayRef.current) return; // 🎬 리플레이 재생 중

    if (!selectedMember) {
      setJankenError('유저를 먼저 선택하세요');
      return;
    }
    // 연습실(4300)은 가챠권 보유량과 무관하게 무한 플레이
    if (!sandboxMode && selectedMemberTickets < 1) {
      setJankenError('가챠권이 부족합니다');
      return;
    }
    setJankenError('');
    setJankenResult(null);
    setJankenWinFlash(false);
    setJankenLoseFlash(false);
    setJankenWheelLitIndex(0);

    // 연습실: 서버 라운드 발급 없이 로컬 타이밍만으로 사이클을 돌림
    if (sandboxMode) {
      jankenRoundIdRef.current = 'sandbox';
      jankenIntervalRef.current = jankenRandomIntervalMs();
      jankenPhaseOffsetRef.current = Math.floor(Math.random() * jankenIntervalRef.current);
      jankenSeedRef.current = jankenRandomSeed();
      jankenCycleStartRef.current = Date.now();
      setJankenPhase('cycling');
      startJankenTicker();
      return;
    }

    try {
      const resp = await fetch('/api/gacha/janken', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'start', member: selectedMember }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.success) {
        setJankenError(data.message || '짱켄맨 시작 실패');
        return;
      }
      jankenRoundIdRef.current = data.roundId;
      jankenIntervalRef.current = data.intervalMs;
      jankenPhaseOffsetRef.current = data.phaseOffsetMs;
      jankenSeedRef.current = data.seed;
      jankenCycleStartRef.current = Date.now();
      setJankenPhase('cycling');
      startJankenTicker();
      onJankenPlayed?.({
        won: false,
        winRecord: null,
        ticketsByMember: data.ticketsByMember || {},
        message: '🎮 짱켄맨 시작! (가챠권 1장 소모)',
      });
    } catch (e: any) {
      setJankenError(e?.message || '네트워크 오류');
    }
  }, [jankenPhase, selectedMember, selectedMemberTickets, onJankenPlayed, startJankenTicker, sandboxMode]);

  const handleJankenPick = useCallback(
    async (hand: JankenHand) => {
      if (miniReplayRef.current) return; // 🎬 리플레이 재생 중
      if (jankenPhase !== 'cycling' || !jankenRoundIdRef.current) return;
      stopJankenTicker();

      // 연습실: 서버와 동일한 사이클 계산식으로 그 순간의 손모양을 로컬 판정
      if (sandboxMode) {
        const elapsed = Date.now() - jankenCycleStartRef.current + jankenPhaseOffsetRef.current;
        const slot = Math.floor(elapsed / jankenIntervalRef.current);
        const serverHand = jankenHandAtSlot(jankenSeedRef.current, slot);

        // 2026-12-01: 비김은 더 이상 재대결이 아니라 패배로 처리한다.
        const isTie = hand === serverHand;
        const beats =
          !isTie &&
          ((hand === 'rock' && serverHand === 'scissors') ||
            (hand === 'scissors' && serverHand === 'paper') ||
            (hand === 'paper' && serverHand === 'rock'));

        jankenRoundIdRef.current = null;

        if (beats) {
          const simWheelIndex = rollSandboxFeverWheelIndex();
          setJankenPhase('fever');
          setJankenWinFlash(true);
          runJankenWheelSpin(simWheelIndex, () => {
            const tickets = JANKEN_FEVER_WHEEL[simWheelIndex];
            setJankenWinFlash(false);
            setJankenPhase('result');
            setJankenResult({
              outcome: 'win',
              serverHand,
              message: `🎉 피버 휠 ${tickets}칸 적중! (연습실에서는 가챠권이 지급되지 않습니다)`,
              ticketsAwarded: tickets,
            });
          });
        } else {
          setJankenPhase('result');
          setJankenLoseFlash(true);
          setTimeout(() => setJankenLoseFlash(false), 1600);
          setJankenResult({
            outcome: 'lose',
            serverHand,
            message: isTie ? '😢 비겼습니다! 비김은 패배로 처리됩니다... 다음 기회에!' : '😢 패배... 다음 기회에!',
          });
        }
        return;
      }

      try {
        const resp = await fetch('/api/gacha/janken', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'resolve', member: selectedMember, roundId: jankenRoundIdRef.current, clickedHand: hand }),
        });
        const data = await resp.json();
        if (!resp.ok || !data.success) {
          setJankenError(data.message || '짱켄맨 판정 실패');
          setJankenPhase('idle');
          jankenRoundIdRef.current = null;
          return;
        }

        // 2026-12-01: 비김은 더 이상 재대결이 아니라 서버가 바로 'lose'로 응답한다 (아래 lose 분기에서 처리됨).
        jankenRoundIdRef.current = null;

        if (data.outcome === 'win') {
          const wheelIndex = typeof data.wheelIndex === 'number' ? data.wheelIndex : 0;
          setJankenPhase('fever');
          setJankenWinFlash(true);
          runJankenWheelSpin(wheelIndex, () => {
            setJankenWinFlash(false);
            setJankenPhase('result');
            setJankenResult({
              outcome: 'win',
              serverHand: data.serverHand,
              message: data.message,
              ticketsAwarded: data.ticketsAwarded,
            });
            onJankenPlayed?.({
              won: false,
              winRecord: null,
              ticketsByMember: data.ticketsByMember || {},
              message: data.message,
            });
          });
        } else {
          setJankenPhase('result');
          setJankenLoseFlash(true);
          setTimeout(() => setJankenLoseFlash(false), 1600);
          setJankenResult({ outcome: data.outcome, serverHand: data.serverHand, message: data.message });
        }
      } catch (e: any) {
        setJankenError(e?.message || '네트워크 오류');
        setJankenPhase('idle');
        jankenRoundIdRef.current = null;
      }
    },
    [jankenPhase, selectedMember, onJankenPlayed, stopJankenTicker, startJankenTicker, sandboxMode, runJankenWheelSpin]
  );

  useEffect(() => {
    return () => stopJankenTicker();
  }, [stopJankenTicker]);

  // 파친코 전용 상태 — 가챠권 1장 = 쇠구슬 10개, 스타트 챠카 진입 시 서버가 릴/당첨 판정
  const [showPachinko, setShowPachinko] = useState(false);
  const [showMedal, setShowMedal] = useState(false);
  // 다른 미니게임이 켜지면 메달 푸셔는 닫힌다
  useEffect(() => {
    if (showSlotMachine || showJanken || showPachinko || showRoulette) setShowMedal(false);
  }, [showSlotMachine, showJanken, showPachinko, showRoulette]);
  // 🃏 얼티밋 홀덤 (12-05): 다른 미니게임/메달이 켜지면 닫힌다
  const [showHoldem, setShowHoldem] = useState(false);
  useEffect(() => {
    if (showSlotMachine || showJanken || showPachinko || showRoulette || showMedal) setShowHoldem(false);
  }, [showSlotMachine, showJanken, showPachinko, showRoulette, showMedal]);
  useEffect(() => {
    if (!showHoldem) return;
    setShowSlotMachine(false);
    setShowJanken(false);
    setShowPachinko(false);
    setShowRoulette(false);
    setShowMedal(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showHoldem]);
  // 🎯 다트 (12-06): 다른 미니게임이 켜지면 닫히고, 켜지면 나머지를 닫는다
  const [showDarts, setShowDarts] = useState(false);
  const [dartsReplay, setDartsReplay] = useState<{ throws: DartHit[]; nonce: number } | null>(null);
  useEffect(() => {
    if (showSlotMachine || showJanken || showPachinko || showRoulette || showMedal || showHoldem) setShowDarts(false);
  }, [showSlotMachine, showJanken, showPachinko, showRoulette, showMedal, showHoldem]);
  useEffect(() => {
    if (!showDarts) return;
    setShowSlotMachine(false);
    setShowJanken(false);
    setShowPachinko(false);
    setShowRoulette(false);
    setShowMedal(false);
    setShowHoldem(false);
    setShowBigDoll(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showDarts]);
  // 🧸 란기쿠 인형(대형) (12-06): 인형 뽑기 섹션의 10.00초 맞추기 기계
  const [showBigDoll, setShowBigDoll] = useState(false);
  const [bigDollKey, setBigDollKey] = useState<BigDollKey>('bigdoll'); // 12-06: 란기쿠(bigdoll) / 레제 수영복(bigreze)
  useEffect(() => {
    if (showSlotMachine || showJanken || showPachinko || showRoulette || showMedal || showHoldem) setShowBigDoll(false);
  }, [showSlotMachine, showJanken, showPachinko, showRoulette, showMedal, showHoldem]);
  useEffect(() => {
    if (!showBigDoll) return;
    setShowSlotMachine(false);
    setShowJanken(false);
    setShowPachinko(false);
    setShowRoulette(false);
    setShowMedal(false);
    setShowHoldem(false);
    setShowDarts(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showBigDoll]);

  // 쇠구슬 보유량은 MongoDB(gacha_tickets.pachinkoBalls)에 영구 저장되는 값이 기준(authoritative).
  // 로컬 state는 즉각적인 UI 반응을 위한 캐시일 뿐이며, 서버 응답/폴링(pachinkoBallsFromServer)이
  // 올 때마다 그 값으로 덮어써 동기화한다 — 재접속/재배포에도 보유량이 사라지지 않음.
  const [pachinkoBalls, setPachinkoBalls] = useState(0);
  const [pachinkoReels, setPachinkoReels] = useState<string[]>(['-', '-', '-']);
  const [pachinkoSpinning, setPachinkoSpinning] = useState(false);
  const [pachinkoFever, setPachinkoFever] = useState(false);
  const [pachinkoMsg, setPachinkoMsg] = useState('');
  // 대당첨(win)과 꽝(lose, "리치"로 두 자리만 맞은 경우 포함)을 시각적으로 명확히 구분하기 위한 톤
  // — 과거엔 둘 다 같은 초록색으로 표시되어 "두 자리만 맞은 꽝"을 승리로 오해하는 문제가 있었음
  const [pachinkoMsgTone, setPachinkoMsgTone] = useState<'info' | 'win' | 'lose'>('info');
  const [pachinkoError, setPachinkoError] = useState('');
  const [pachinkoBuying, setPachinkoBuying] = useState(false);
  // 역교환 시 몇 장을 바꿀지 직접 선택 — Infinity로 두면 항상 "현재 보유량에서 가능한 최대치"를 따라가고,
  // −/+ 버튼으로 줄이면 그 숫자가 보유량이 바뀌어도(최대치보다 작은 한) 그대로 유지된다.
  const [pachinkoExchangeCount, setPachinkoExchangeCount] = useState(Infinity);
  const [isPachinkoExchangeModalOpen, setIsPachinkoExchangeModalOpen] = useState(false);
  // 파친코 공유 턴 락을 현재 내가 보유 중인지 — true인 동안만 하트비트로 TTL을 연장한다
  const pachinkoLockHeldRef = useRef(false);
  // pachinkoBalls를 갱신하는 경로가 여러 개(직접 액션 응답 + 2초 폴링)라서, 둘 중
  // 더 오래된 스냅샷이 나중에 도착해 최신 값을 덮어쓰는 경쟁을 막기 위한 타임스탬프 기준선.
  // (서버의 gacha_tickets.updatedAt을 그대로 사용 — 값이 작으면 무조건 "더 오래된 정보"로 간주해 버린다)
  const pachinkoBallsUpdatedAtRef = useRef(0);
  const pachinkoReelTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const pachinkoFeverTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // "가챠 시작" 자동발사가 PachinkoBoard에 구슬 발사를 명령하기 위한 핸들
  const pachinkoBoardRef = useRef<PachinkoBoardHandle>(null);
  // 자동발사 타이머 루프 안에서는 state(pachinkoBalls)가 아니라 최신값을 바로 읽어야 해서 ref로 미러링
  const pachinkoBallsRef = useRef(0);
  useEffect(() => {
    pachinkoBallsRef.current = pachinkoBalls;
  }, [pachinkoBalls]);
  // 서버가 "오늘 이용 횟수 초과" 등으로 발사 실패를 알려오면, 진행 중인 자동발사를 즉시 멈추기 위한 신호
  const pachinkoAutoFireStopRef = useRef(false);
  const [pachinkoAutoFiring, setPachinkoAutoFiring] = useState(false);
  const [pachinkoAutoFireCount, setPachinkoAutoFireCount] = useState(10);
  // "가챠 시작" 클릭 시 드롭박스 대신, 다른 뽑기들처럼 모달을 띄워 몇 번 할지 선택하게 한다
  const [isPachinkoAutoFireModalOpen, setIsPachinkoAutoFireModalOpen] = useState(false);
  // 하루 발사(이용) 횟수 초과 응답을 한 번이라도 받으면 true — 서버가 거부해도 실패한 발사는
  // 즉시 롤백되어 보유 구슬 수가 줄지 않으므로, 이 플래그 없이는 발사 버튼을 계속 누를 수 있었음
  // (실제로는 매번 서버에서 거부되지만, 화면상으로는 구슬이 계속 발사되는 것처럼 보이는 문제가 있었음)
  const [pachinkoLaunchBlocked, setPachinkoLaunchBlocked] = useState(false);

  const applyPachinkoBalls = useCallback((value: unknown, updatedAt: unknown) => {
    if (typeof value !== 'number' || !Number.isFinite(value)) return;
    if (typeof updatedAt === 'number' && updatedAt < pachinkoBallsUpdatedAtRef.current) {
      // 이미 더 최신 값을 알고 있는데 그보다 과거 시점의 스냅샷이 늦게 도착한 경우 — 무시
      return;
    }
    if (typeof updatedAt === 'number') pachinkoBallsUpdatedAtRef.current = updatedAt;
    setPachinkoBalls(Math.max(0, Math.floor(value)));
  }, []);

  const pachinkoBallsMemberRef = useRef(selectedMember);
  useEffect(() => {
    if (sandboxMode) return; // 연습실은 가챠권 경제와 무관한 로컬 전용 수치라 서버값으로 덮어쓰지 않음
    if (pachinkoBallsMemberRef.current !== selectedMember) {
      // 선택된 멤버가 바뀌면 이전 멤버의 타임스탬프 기준선을 버려야, 새 멤버의 값이
      // "더 오래된 스냅샷"으로 오인되어 거부되는 일이 없다.
      pachinkoBallsMemberRef.current = selectedMember;
      pachinkoBallsUpdatedAtRef.current = 0;
    }
    applyPachinkoBalls(pachinkoBallsFromServer, pachinkoBallsUpdatedAtFromServer);
  }, [pachinkoBallsFromServer, pachinkoBallsUpdatedAtFromServer, sandboxMode, selectedMember, applyPachinkoBalls]);

  // 서버가 내려주는 "오늘 사용량/한도"를 그대로 반영 — 새로고침하거나 다른 게임판에 갔다가
  // 돌아와도(컴포넌트가 다시 마운트되어 로컬 상태가 초기화돼도) 폴링 응답이 도착하는 즉시 한도 초과
  // 여부가 재확인되므로, "한 번은 더 쏠 수 있는" 틈이 생기지 않는다. 멤버를 바꾸면 그 멤버 기준으로
  // 다시 판정된다(한도는 멤버별로 독립적).
  useEffect(() => {
    const onReset = (e: Event) => {
      const d = (e as CustomEvent).detail || {};
      if (d.game === 'pachinko' && d.member === selectedMember) setPachinkoLaunchBlocked(false);
    };
    window.addEventListener('aial-quota-reset', onReset);
    return () => window.removeEventListener('aial-quota-reset', onReset);
  }, [selectedMember]);
  useEffect(() => {
    if (sandboxMode) return;
    if (!pachinkoDailyLaunchFromServer) return;
    const { used, limit } = pachinkoDailyLaunchFromServer;
    setPachinkoLaunchBlocked(used >= limit);
  }, [pachinkoDailyLaunchFromServer, sandboxMode]);

  const handlePachinkoBuy = useCallback(async () => {
    if (pachinkoBuying) return;
    if (!selectedMember) {
      setPachinkoError('유저를 먼저 선택하세요');
      return;
    }
    // 연습실(4300)은 가챠권 보유량과 무관하게 무한 플레이
    if (!sandboxMode && selectedMemberTickets < 1) {
      setPachinkoError('가챠권이 부족합니다');
      return;
    }
    // 피규어/인형 크레인과 동일하게 파친코도 1인 독점 — 다른 멤버가 성공할 때까지 대기
    if (!sandboxMode && pachinkoLockedByOther) {
      setPachinkoError(`현재 ${pachinkoLockedByOther}님이 파친코를 이용 중입니다. 잠시만 기다려주세요!`);
      return;
    }
    setPachinkoError('');

    // 연습실: 가챠권 소모 없이 구슬만 무료 지급 (로컬 전용, 서버 미반영)
    if (sandboxMode) {
      setPachinkoBalls((prev) => prev + 10);
      setPachinkoMsg('🪙 (연습실) 쇠구슬 10개 지급 · 가챠권은 소모되지 않습니다');
      setPachinkoMsgTone('info');
      return;
    }

    setPachinkoBuying(true);
    try {
      const resp = await fetch('/api/gacha/pachinko', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'buy', member: selectedMember }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.success) {
        setPachinkoError(data.message || '구슬 구입 실패');
        return;
      }
      pachinkoLockHeldRef.current = true;
      applyPachinkoBalls(data.pachinkoBalls, data.pachinkoBallsUpdatedAt);
      setPachinkoMsg(`🪙 쇠구슬 ${data.balls}개 구입 완료! 핸들을 당겨 발사하세요`);
      setPachinkoMsgTone('info');
      onPachinkoPlayed?.({
        won: false,
        winRecord: null,
        ticketsByMember: data.ticketsByMember || {},
        message: `🪙 파친코 쇠구슬 ${data.balls}개 구입 (가챠권 1장)`,
      });
    } catch (e: any) {
      setPachinkoError(e?.message || '네트워크 오류');
    } finally {
      setPachinkoBuying(false);
    }
  }, [pachinkoBuying, selectedMember, selectedMemberTickets, pachinkoLockedByOther, onPachinkoPlayed, sandboxMode, applyPachinkoBalls]);

  // 파친코 공유 턴 락 유지용 하트비트 (8초 간격 — 크레인 턴 락과 동일한 주기)
  useEffect(() => {
    const timer = setInterval(() => {
      if (sandboxMode || !pachinkoLockHeldRef.current) return;
      fetch('/api/gacha/pachinko', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'heartbeat', member: selectedMember }),
      })
        .then((r) => r.json())
        .then((data) => {
          if (!data?.success) pachinkoLockHeldRef.current = false;
        })
        .catch(() => {});
    }, 8000);
    return () => clearInterval(timer);
  }, [selectedMember, sandboxMode]);

  // 구슬이 스타트 챠카에 진입 → 릴 회전 후 서버 판정 결과 반영
  // 스핀 중 추가로 챠카에 들어온 구슬을 유실시키지 않고 순서대로 처리하기 위한 대기열
  // (동시에 여러 구슬이 날아다닐 수 있어, 스핀 애니메이션 중 들어온 진입을 그냥 버리면
  //  "성공했는데 쇠구슬이 안 채워진다"는 현상이 발생함 — 반드시 ref로 즉시 판정해야 함)
  const pachinkoSpinningRef = useRef(false);
  const pachinkoChuckerQueueRef = useRef(0);

  const runPachinkoSpin = useCallback(async () => {
    pachinkoSpinningRef.current = true;
    setPachinkoSpinning(true);
    setPachinkoMsg('');
    if (pachinkoReelTimerRef.current) clearInterval(pachinkoReelTimerRef.current);
    pachinkoReelTimerRef.current = setInterval(() => {
      setPachinkoReels([0, 1, 2].map(() => String(Math.floor(Math.random() * 9) + 1)));
    }, 80);

    try {
      // 연습실: 서버 판정 없이 동일 확률(심볼별 순차 독립 판정)만 로컬에서 재현
      if (sandboxMode) {
        await new Promise((r) => setTimeout(r, 700));
        if (pachinkoReelTimerRef.current) {
          clearInterval(pachinkoReelTimerRef.current);
          pachinkoReelTimerRef.current = null;
        }
        const digits = ['1', '2', '3', '5', '6', '7'];
        const simSym = rollSandboxPachinkoSymbol();
        let simReels: string[];
        if (simSym) {
          simReels = [simSym, simSym, simSym];
        } else {
          const a = digits[Math.floor(Math.random() * digits.length)];
          const b = digits[Math.floor(Math.random() * digits.length)];
          let c = digits[Math.floor(Math.random() * digits.length)];
          if (a === b && b === c) c = digits.find((x) => x !== a) || digits[0];
          simReels = [a, b, c];
        }
        setPachinkoReels([simReels[0], '?', '?']);
        await new Promise((r) => setTimeout(r, 260));
        setPachinkoReels([simReels[0], simReels[1], '?']);
        await new Promise((r) => setTimeout(r, 420));
        setPachinkoReels(simReels);
        if (simSym) {
          const simBonusBalls = Number(`${simSym}${simSym}${simSym}`);
          setPachinkoFever(true);
          setPachinkoBalls((prev) => prev + simBonusBalls);
          setPachinkoMsg(`🎊 (연습실) 대당첨! 보너스 구슬 ${simBonusBalls}개 획득!`);
          setPachinkoMsgTone('win');
          if (pachinkoFeverTimerRef.current) clearTimeout(pachinkoFeverTimerRef.current);
          pachinkoFeverTimerRef.current = setTimeout(() => setPachinkoFever(false), 6000);
        } else {
          const simNearMiss = simReels[0] === simReels[1] || simReels[1] === simReels[2] || simReels[0] === simReels[2];
          setPachinkoMsg(simNearMiss ? '😅 아깝다! 두 자리만 맞았어요 (꽝) · 다음 구슬로!' : '아쉽습니다... 다음 구슬로! (꽝)');
          setPachinkoMsgTone('lose');
        }
        return;
      }

      const resp = await fetch('/api/gacha/pachinko', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // 🎬 리플레이용: 챠카에 들어가기 직전 8초의 구슬 위치 (화면 연출용, 판정과 무관)
        body: JSON.stringify({ action: 'spin', member: selectedMember, frames: pachinkoBoardRef.current?.getRecentFrames?.() || [] }),
      });
      const data = await resp.json();

      // 릴 정지 연출: 좌 → 중 → 우 순서로 하나씩 멈춤 (실기의 리치 연출)
      await new Promise((r) => setTimeout(r, 700));
      if (pachinkoReelTimerRef.current) {
        clearInterval(pachinkoReelTimerRef.current);
        pachinkoReelTimerRef.current = null;
      }

      if (!resp.ok || !data.success) {
        setPachinkoError(data.message || '릴 판정 실패');
        applyPachinkoBalls(data.pachinkoBalls, data.pachinkoBallsUpdatedAt);
        return;
      }

      const finalReels: string[] = data.reels || ['-', '-', '-'];
      setPachinkoReels([finalReels[0], '?', '?']);
      await new Promise((r) => setTimeout(r, 260));
      setPachinkoReels([finalReels[0], finalReels[1], '?']);
      await new Promise((r) => setTimeout(r, 420));
      setPachinkoReels(finalReels);

      // 서버가 반환한 최신 보유량을 그대로 반영 — 낙관적 가감 연산(prev +/- N) 대신 절대값으로
      // 덮어써서, 중간에 놓친 발사/판정이 있어도 항상 실제 보유량과 일치하도록 자가 교정한다.
      applyPachinkoBalls(data.pachinkoBalls, data.pachinkoBallsUpdatedAt);

      if (data.won) {
        // 대당첨 = 성공(릴 3칸이 전부 같은 숫자) → 서버가 기기 점유를 이미 초기화했으므로 내 하트비트도 멈춰 다른 멤버에게 넘긴다
        pachinkoLockHeldRef.current = false;
        setPachinkoFever(true);
        setPachinkoMsg(data.message || '🎊 대당첨!');
        setPachinkoMsgTone('win');
        if (pachinkoFeverTimerRef.current) clearTimeout(pachinkoFeverTimerRef.current);
        pachinkoFeverTimerRef.current = setTimeout(() => setPachinkoFever(false), 6000);

        onPachinkoPlayed?.({
          won: true,
          winRecord: data.winRecord || null,
          ticketsByMember: {},
          message: data.message || '🎊 파친코 대당첨!',
        });
      } else {
        // "리치"(두 자리만 일치)도 결과적으로는 꽝 — 승리와 혼동되지 않도록 항상 명확히 구분해 표시
        // (서버 메시지는 "아쉽습니다..." 고정 문구라 리치 여부를 담지 않으므로 여기서 직접 판단한다)
        const nearMiss = finalReels[0] === finalReels[1] || finalReels[1] === finalReels[2] || finalReels[0] === finalReels[2];
        setPachinkoMsg(nearMiss ? '😅 아깝다! 두 자리만 맞았어요 (꽝) · 다음 구슬로!' : '아쉽습니다... 다음 구슬로! (꽝)');
        setPachinkoMsgTone('lose');
      }
    } catch (e: any) {
      if (pachinkoReelTimerRef.current) {
        clearInterval(pachinkoReelTimerRef.current);
        pachinkoReelTimerRef.current = null;
      }
      setPachinkoError(e?.message || '네트워크 오류');
    } finally {
      setPachinkoSpinning(false);
      pachinkoSpinningRef.current = false;
      // 스핀 중 챠카에 들어와 대기 중이던 구슬이 있으면 순서대로 이어서 판정
      if (pachinkoChuckerQueueRef.current > 0) {
        pachinkoChuckerQueueRef.current -= 1;
        setTimeout(() => runPachinkoSpin(), 220);
      }
    }
  }, [selectedMember, onPachinkoPlayed, sandboxMode, applyPachinkoBalls]);

  const handlePachinkoChucker = useCallback(() => {
    if (pachinkoSpinningRef.current) {
      // 이미 스핀이 진행 중일 때 들어온 추가 진입은 버리지 않고 대기열에 적립
      pachinkoChuckerQueueRef.current += 1;
      return;
    }
    runPachinkoSpin();
  }, [runPachinkoSpin]);

  const handlePachinkoBallLaunched = useCallback(() => {
    // 즉각적인 화면 반응을 위해 먼저 로컬에서 낙관적으로 차감하고,
    // 실제 보유량은 서버(MongoDB)에 바로 영구 반영한다(발사 즉시 소모 — 재접속해도 유지됨).
    setPachinkoBalls((prev) => Math.max(0, prev - 1));
    if (sandboxMode) return;
    fetch('/api/gacha/pachinko', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'launch', member: selectedMember }),
    })
      .then((r) => r.json())
      .then((data) => {
        if (!data?.success) {
          // 서버가 발사를 거부(예: 하루 이용 횟수 초과)했으므로 낙관적 차감을 되돌리고
          // 진행 중인 자동발사가 있다면 즉시 멈춘다. 보유 구슬 수가 줄지 않아 발사 버튼을
          // 계속 누를 수 있으므로, 이 플래그로 발사 자체를 막아 "거부되는데 계속 쏴지는 것처럼
          // 보이는" 문제를 방지한다(하루 이용 한도 초과는 다음 날까지 복구되지 않으므로 영구 차단).
          setPachinkoBalls((prev) => prev + 1);
          pachinkoAutoFireStopRef.current = true;
          setPachinkoLaunchBlocked(true);
          if (data?.message) {
            setPachinkoError(data.message);
          }
          return;
        }
        // 연타로 여러 발을 쏘면 응답이 순서 뒤바뀌어 돌아올 수 있는데, applyPachinkoBalls의
        // 타임스탬프 비교가 더 오래된 스냅샷을 자동으로 걸러내 역전되는 것을 막아준다.
        applyPachinkoBalls(data?.pachinkoBalls, data?.pachinkoBallsUpdatedAt);
        // 마지막(한도 20회째) 발사가 성공한 그 순간 바로 버튼을 막아, 다음 폴링까지 기다리지 않고
        // 즉시 비활성화되도록 한다(폴링 주기 동안의 틈을 노려 한 발 더 쏘는 것을 방지).
        const q = data?.dailyLaunchQuota;
        if (q && typeof q.used === 'number' && typeof q.limit === 'number' && q.used >= q.limit) {
          setPachinkoLaunchBlocked(true);
        }
      })
      .catch(() => {});
  }, [selectedMember, sandboxMode, applyPachinkoBalls]);

  // 자동발사(가챠 시작) 가능한 최대 개수 — 보유 구슬 수와 하루 이용 한도 중 더 작은 값
  const pachinkoMaxAutoFireCount = Math.max(1, Math.min(PACHINKO_DAILY_LAUNCH_LIMIT, Math.max(1, pachinkoBalls)));
  const pachinkoAutoFireCountClamped = Math.max(1, Math.min(pachinkoAutoFireCount, pachinkoMaxAutoFireCount));

  // "가챠 시작": 지정한 개수만큼 PachinkoBoard에 구슬 발사를 순차적으로 명령(=수동 발사와 동일 경로).
  // 서버 호출을 따로 하지 않고 기존 fireOne → onBallLaunched(handlePachinkoBallLaunched) 경로를
  // 그대로 재사용하므로, 일일 이용 한도/차감 로직이 중복되지 않는다.
  const handlePachinkoAutoFireStart = useCallback(async () => {
    if (pachinkoAutoFiring || pachinkoSpinning || pachinkoLaunchBlocked) return;
    if (!selectedMember) {
      setPachinkoError('유저를 먼저 선택하세요');
      return;
    }
    const total = Math.max(1, Math.min(PACHINKO_DAILY_LAUNCH_LIMIT, Math.floor(pachinkoAutoFireCountClamped) || 1));
    pachinkoAutoFireStopRef.current = false;
    setPachinkoAutoFiring(true);
    setPachinkoError('');
    try {
      for (let i = 0; i < total; i++) {
        if (pachinkoAutoFireStopRef.current) break;
        if (pachinkoBallsRef.current < 1) {
          setPachinkoError('보유 쇠구슬이 없습니다.');
          break;
        }
        const power = 0.35 + Math.random() * 1.25;
        pachinkoBoardRef.current?.fireOne(power);
        // 한 발씩 터지는 느낌을 주면서, 직전 발사의 서버 응답(실패 시 중단 신호)이 반영될 시간을 준다.
        await new Promise((resolve) => setTimeout(resolve, 650));
      }
    } finally {
      setPachinkoAutoFiring(false);
    }
  }, [pachinkoAutoFiring, pachinkoSpinning, selectedMember, pachinkoAutoFireCountClamped, pachinkoLaunchBlocked]);

  // 교환 가능한 최대 장수 및 현재 선택된 장수(최대치를 넘지 않게 보정)
  const pachinkoMaxExchangeCount = Math.floor(pachinkoBalls / PACHINKO_EXCHANGE_RATE);
  const pachinkoExchangeCountClamped = Math.max(1, Math.min(pachinkoExchangeCount, Math.max(1, pachinkoMaxExchangeCount)));

  // 역교환: 보유 쇠구슬 → 가챠권 (50개 단위, 직접 선택한 장수만큼 교환, 구입의 역방향)
  const handlePachinkoExchange = useCallback(async () => {
    if (pachinkoBuying || pachinkoSpinning) return;
    if (!selectedMember) {
      setPachinkoError('유저를 먼저 선택하세요');
      return;
    }
    if (pachinkoBalls < PACHINKO_EXCHANGE_RATE) {
      setPachinkoError(`쇠구슬이 ${PACHINKO_EXCHANGE_RATE}개 이상 있어야 가챠권으로 교환할 수 있습니다`);
      return;
    }
    setPachinkoError('');
    const count = pachinkoExchangeCountClamped;

    // 연습실: 가챠권이 실존하지 않으므로 구슬만 소모(지급 없음) — 선택한 장수만큼 소모
    if (sandboxMode) {
      const ballsUsed = count * PACHINKO_EXCHANGE_RATE;
      setPachinkoBalls((prev) => Math.max(0, prev - ballsUsed));
      setPachinkoMsg(`🔄 (연습실) 쇠구슬 ${ballsUsed}개 소모 · 연습실에서는 가챠권이 지급되지 않습니다`);
      setPachinkoMsgTone('info');
      return;
    }

    setPachinkoBuying(true);
    try {
      const resp = await fetch('/api/gacha/pachinko', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'exchange', member: selectedMember, count }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.success) {
        setPachinkoError(data.message || '교환 실패');
        applyPachinkoBalls(data.pachinkoBalls, data.pachinkoBallsUpdatedAt);
        return;
      }
      applyPachinkoBalls(data.pachinkoBalls, data.pachinkoBallsUpdatedAt);
      setPachinkoMsg(
        data.message || `🔄 쇠구슬 ${data.exchangedBalls}개를 가챠권 ${data.ticketsGranted}장으로 교환했습니다!`
      );
      setPachinkoMsgTone('info');
      onPachinkoPlayed?.({
        won: false,
        winRecord: null,
        ticketsByMember: data.ticketsByMember || {},
        message: `🔄 ${selectedMember}님이 파친코 쇠구슬 ${data.exchangedBalls}개를 가챠권 ${data.ticketsGranted}장으로 교환`,
      });
    } catch (e: any) {
      setPachinkoError(e?.message || '네트워크 오류');
    } finally {
      setPachinkoBuying(false);
    }
  }, [
    pachinkoBuying,
    pachinkoSpinning,
    pachinkoBalls,
    pachinkoExchangeCountClamped,
    selectedMember,
    sandboxMode,
    onPachinkoPlayed,
    applyPachinkoBalls,
  ]);

  useEffect(() => {
    return () => {
      if (pachinkoReelTimerRef.current) clearInterval(pachinkoReelTimerRef.current);
      if (pachinkoFeverTimerRef.current) clearTimeout(pachinkoFeverTimerRef.current);
    };
  }, []);

  const [isMachinePickerOpen, setIsMachinePickerOpen] = useState(false);
  const [pickerCategory, setPickerCategory] = useState<'all' | GachaMachineCategory>('all');
  const [activeCategory, setActiveCategory] = useState<GachaMachineCategory | 'all'>(() => getMachineCategory(machineIndex));
  const [isSpectatePickerOpen, setIsSpectatePickerOpen] = useState(false);
  // 관전(대기): 진행 중인 가챠가 없으면 가운데 화면에 대기 안내 → 누군가 시작하면 자동 관전
  const [spectateWaiting, setSpectateWaiting] = useState(false);
  const [spectateToast, setSpectateToast] = useState<string>('');
  const machineTabsRef = useRef<HTMLDivElement>(null);
  const spectateToastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setActiveCategory(getMachineCategory(machineIndex));
  }, [machineIndex]);

  const showSpectateToast = useCallback((msg: string) => {
    setSpectateToast(msg);
    if (spectateToastTimerRef.current) clearTimeout(spectateToastTimerRef.current);
    spectateToastTimerRef.current = setTimeout(() => setSpectateToast(''), 2600);
  }, []);

  useEffect(() => {
    if (!isMachinePickerOpen && !isSpectatePickerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setIsMachinePickerOpen(false);
        setIsSpectatePickerOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isMachinePickerOpen, isSpectatePickerOpen]);

  useEffect(() => {
    const el = machineTabsRef.current;
    if (!el) return;
    const activeBtn = el.querySelector<HTMLButtonElement>(`button[data-machine-idx="${machineIndex}"]`);
    if (activeBtn) {
      activeBtn.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' });
    }
  }, [machineIndex]);

  const phaseRef = useRef<CranePhase>('idle');
  const soundEnabledRef = useRef(true);
  const cameraViewRef = useRef<CameraView>('front');
  const frontTiptoeDegRef = useRef(0);
  const tuningRef = useRef<PhysicsTuning>(tuning);
  const targetRedBarHalfZ = getMachineProfile(machineIndex).redBarHalfZ;
  const redBarHalfZRef = useRef<number>(targetRedBarHalfZ);
  const itemsRef = useRef<GachaBoxItem[]>(items);
  const onTurnFinishRef = useRef(onTurnFinish);
  const sessionProgressRef = useRef(sessionProgress);
  sessionProgressRef.current = sessionProgress;
  const isMyTurnRef = useRef(isMyTurn);
  const lockedByOtherRef = useRef<string | null>(lockedByOther);
  const machineIndexRef = useRef(machineIndex);
  const selectedMemberRef = useRef(selectedMember);
  const turnKeyRef = useRef<string | null>(turnKey);
  const sandboxModeRef = useRef(sandboxMode);
  const spectateFrameRef = useRef<GachaLiveFrame | null>(null);
  const lastLivePostTimeRef = useRef(0);
  const livePostInFlightRef = useRef(false);
  const liveEffectRef = useRef<{ effect: GachaLiveFrame['effect']; seq: number }>({ effect: null, seq: 0 });
  const lastSpectateEffectSeqRef = useRef(0);
  // 하이라이트 리플레이 재생 프레임 (Unity 엔진이 관전 프레임보다 우선 적용)
  const replayFrameRef = useRef<GachaLiveFrame | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const drrAudioRef = useRef<HTMLAudioElement | null>(null);
  const bcAudioRef = useRef<HTMLAudioElement | null>(null);
  const startAudioRef = useRef<HTMLAudioElement | null>(null);
  const nearAudio1Ref = useRef<HTMLAudioElement | null>(null);
  const nearAudio2Ref = useRef<HTMLAudioElement | null>(null);
  const finishAudioRef = useRef<HTMLAudioElement | null>(null);
  const finish2AudioRef = useRef<HTMLAudioElement | null>(null);
  const leverAudioRef = useRef<HTMLAudioElement | null>(null);
  const boggleAudioRef = useRef<HTMLAudioElement | null>(null);
  const powerupAudioRef = useRef<HTMLAudioElement | null>(null);
  const drrTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const bcTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nearTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const finishTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const strongGripTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const magnetOverloadTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seesawUsedWeightsRef = useRef<number[]>(seesawUsedWeights ?? []);
  const clearedMagnetBallsRef = useRef<number[]>(clearedMagnetBalls ?? []);

  itemsRef.current = items;
  tuningRef.current = tuning;
  redBarHalfZRef.current = targetRedBarHalfZ;
  isMyTurnRef.current = isMyTurn;
  lockedByOtherRef.current = lockedByOther;
  machineIndexRef.current = machineIndex;
  selectedMemberRef.current = selectedMember;
  turnKeyRef.current = turnKey;
  sandboxModeRef.current = sandboxMode;
  seesawUsedWeightsRef.current = seesawUsedWeights ?? [];
  clearedMagnetBallsRef.current = clearedMagnetBalls ?? [];

  useEffect(() => {
    soundEnabledRef.current = soundEnabled;
  }, [soundEnabled]);
  useEffect(() => {
    cameraViewRef.current = cameraView;
  }, [cameraView]);
  useEffect(() => {
    frontTiptoeDegRef.current = frontTiptoeDeg;
  }, [frontTiptoeDeg]);
  useEffect(() => {
    onTurnFinishRef.current = onTurnFinish;
  }, [onTurnFinish]);

  useEffect(() => {
    const mkAudio = (src: string, vol = 0.88) => {
      const a = new Audio(src);
      a.preload = 'auto';
      a.volume = vol;
      return a;
    };
    drrAudioRef.current = mkAudio('/assets/drr.mp3', 0.85);
    bcAudioRef.current = mkAudio('/assets/bc.mp3', 0.9);
    startAudioRef.current = mkAudio('/assets/start.mp3', 0.88);
    nearAudio1Ref.current = mkAudio('/assets/nearnear.mp3', 0.9);
    nearAudio2Ref.current = mkAudio('/assets/nearnear2.mp3', 0.9);
    finishAudioRef.current = mkAudio('/assets/finish1.mp3', 0.92);
    finish2AudioRef.current = mkAudio('/assets/finish2.mp3', 0.92);
    leverAudioRef.current = mkAudio('/assets/lever.mp3', 0.9);
    boggleAudioRef.current = mkAudio('/assets/boggle.mp3', 0.85);
    powerupAudioRef.current = mkAudio('/assets/powerup.wav', 0.92);

    return () => {
      if (drrTimeoutRef.current) clearTimeout(drrTimeoutRef.current);
      if (bcTimeoutRef.current) clearTimeout(bcTimeoutRef.current);
      if (startTimeoutRef.current) clearTimeout(startTimeoutRef.current);
      if (nearTimeoutRef.current) clearTimeout(nearTimeoutRef.current);
      if (finishTimeoutRef.current) clearTimeout(finishTimeoutRef.current);
      if (strongGripTimeoutRef.current) clearTimeout(strongGripTimeoutRef.current);
      if (magnetOverloadTimeoutRef.current) clearTimeout(magnetOverloadTimeoutRef.current);
    };
  }, []);

  const triggerMagnetOverload = useCallback(() => {
    setShowMagnetOverload(true);
    if (magnetOverloadTimeoutRef.current) clearTimeout(magnetOverloadTimeoutRef.current);
    magnetOverloadTimeoutRef.current = setTimeout(() => setShowMagnetOverload(false), 1800);
  }, []);

  const setCranePhase = useCallback((next: CranePhase) => {
    phaseRef.current = next;
    setPhase(next);
  }, []);

  const playTone = useCallback((freq: number, duration = 0.08, type: OscillatorType = 'triangle', gainVal = 0.08) => {
    if (!soundEnabledRef.current) return;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current) audioCtxRef.current = new AudioCtx();
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, ctx.currentTime);
      gain.gain.setValueAtTime(gainVal, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + duration);
    } catch {}
  }, []);

  const triggerExtremeDrr = useCallback(() => {
    setShowExtremeDrr(true);
    if (isMyTurnRef.current) {
      liveEffectRef.current = { effect: 'extreme_drr', seq: liveEffectRef.current.seq + 1 };
    }
    if (drrTimeoutRef.current) clearTimeout(drrTimeoutRef.current);
    drrTimeoutRef.current = setTimeout(() => setShowExtremeDrr(false), 1000);
    if (soundEnabledRef.current && drrAudioRef.current) {
      try {
        drrAudioRef.current.currentTime = 0;
        drrAudioRef.current.play().catch(() => {});
      } catch {}
    }
  }, []);

  const triggerBalanceCatch = useCallback(() => {
    setShowBalanceCatch(true);
    if (isMyTurnRef.current) {
      liveEffectRef.current = { effect: 'balance_catch', seq: liveEffectRef.current.seq + 1 };
    }
    if (bcTimeoutRef.current) clearTimeout(bcTimeoutRef.current);
    bcTimeoutRef.current = setTimeout(() => setShowBalanceCatch(false), 1500);
    if (soundEnabledRef.current && bcAudioRef.current) {
      try {
        bcAudioRef.current.currentTime = 0;
        bcAudioRef.current.play().catch(() => {});
      } catch {}
    }
  }, []);

  const triggerStartPopup = useCallback((playStartAudio: boolean) => {
    setShowStartPopup(true);
    if (isMyTurnRef.current) {
      liveEffectRef.current = { effect: 'start', seq: liveEffectRef.current.seq + 1 };
    }
    if (startTimeoutRef.current) clearTimeout(startTimeoutRef.current);
    startTimeoutRef.current = setTimeout(() => setShowStartPopup(false), 1200);
    if (playStartAudio && soundEnabledRef.current && startAudioRef.current) {
      try {
        startAudioRef.current.currentTime = 0;
        startAudioRef.current.play().catch(() => {});
      } catch {}
    }
  }, []);

  const triggerNearNear = useCallback(() => {
    setShowNearNear(true);
    if (isMyTurnRef.current) {
      liveEffectRef.current = { effect: 'near_near', seq: liveEffectRef.current.seq + 1 };
    }
    if (nearTimeoutRef.current) clearTimeout(nearTimeoutRef.current);
    nearTimeoutRef.current = setTimeout(() => setShowNearNear(false), 1600);
    if (soundEnabledRef.current) {
      const pick = Math.random() < 0.5 ? nearAudio1Ref.current : nearAudio2Ref.current;
      if (pick) {
        try {
          pick.currentTime = 0;
          pick.play().catch(() => {});
        } catch {}
      }
    }
  }, []);

  const triggerFinishWin = useCallback((rarity?: string) => {
    const r = rarity === 'gold' || rarity === 'rainbow' ? rarity : '';
    setFinishRarity(r);
    setShowFinishWin(true);
    if (isMyTurnRef.current) {
      liveEffectRef.current = {
        effect: r === 'gold' ? 'finish_win_gold' : r === 'rainbow' ? 'finish_win_rainbow' : 'finish_win',
        seq: liveEffectRef.current.seq + 1,
      };
    }
    if (finishTimeoutRef.current) clearTimeout(finishTimeoutRef.current);
    finishTimeoutRef.current = setTimeout(() => setShowFinishWin(false), r === 'rainbow' ? 3600 : r === 'gold' ? 3000 : 2000);
    if (soundEnabledRef.current) {
      const pick = Math.random() < 0.5 ? finishAudioRef.current : finish2AudioRef.current;
      try {
        if (pick) {
          pick.currentTime = 0;
          pick.play().catch(() => {});
        }
      } catch {}
    }
  }, []);

  const triggerStrongGrip = useCallback(() => {
    setShowStrongGrip(true);
    if (isMyTurnRef.current) {
      liveEffectRef.current = { effect: 'strong_grip', seq: liveEffectRef.current.seq + 1 };
    }
    if (strongGripTimeoutRef.current) clearTimeout(strongGripTimeoutRef.current);
    strongGripTimeoutRef.current = setTimeout(() => setShowStrongGrip(false), 1600);
    if (soundEnabledRef.current && powerupAudioRef.current) {
      try {
        powerupAudioRef.current.currentTime = 0;
        powerupAudioRef.current.play().catch(() => {});
      } catch {}
    }
  }, []);

  // 실시간 관전 SSE 구독 (다른 플레이어가 진행 중일 때만 연결)
  useEffect(() => {
    if (sandboxMode || !lockedByOther || isMyTurn) {
      spectateFrameRef.current = null;
      lastSpectateEffectSeqRef.current = 0;
      setSpectateLiveActive(false);
      setSpectatePhase('');
      return;
    }

    const es = new EventSource(`/api/gacha/live?machineIndex=${machineIndex}`);
    es.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg?.type === 'clear') {
          spectateFrameRef.current = null;
          setSpectateLiveActive(false);
          setSpectatePhase('');
          return;
        }
        if (msg?.type === 'frame' && msg.frame) {
          const frame = msg.frame as GachaLiveFrame;
          spectateFrameRef.current = frame;
          setSpectateLiveActive(true);
          setSpectatePhase(frame.phase || '');
          if (frame.effect && typeof frame.effectSeq === 'number' && frame.effectSeq !== lastSpectateEffectSeqRef.current) {
            lastSpectateEffectSeqRef.current = frame.effectSeq;
            const plushSpec = isPlushSlot(machineIndex) || isPusherSlot(machineIndex);
            if (frame.effect === 'start') triggerStartPopup(false);
            else if (!plushSpec && frame.effect === 'balance_catch') triggerBalanceCatch();
            else if (!plushSpec && frame.effect === 'extreme_drr') triggerExtremeDrr();
            else if (!plushSpec && frame.effect === 'near_near') triggerNearNear();
            else if (frame.effect === 'strong_grip') triggerStrongGrip();
            else if (frame.effect === 'finish_win' || frame.effect === 'finish_win_gold' || frame.effect === 'finish_win_rainbow') {
              // 관전 화면: Unity 는 프레임만 따라가므로 당첨 연출(색종이·빛기둥·줌인)을 직접 재생
              const r = frame.effect === 'finish_win_gold' ? 'gold' : frame.effect === 'finish_win_rainbow' ? 'rainbow' : '';
              triggerFinishWin(r);
              simControlRef.current?.playWinFx?.(r);
            }
          }
        }
      } catch {}
    };
    es.onerror = () => {
      // EventSource automatically reconnects
    };

    return () => {
      es.close();
      spectateFrameRef.current = null;
      setSpectateLiveActive(false);
      setSpectatePhase('');
    };
  }, [
    sandboxMode,
    lockedByOther,
    isMyTurn,
    machineIndex,
    triggerStartPopup,
    triggerBalanceCatch,
    triggerExtremeDrr,
    triggerNearNear,
    triggerFinishWin,
    triggerStrongGrip,
  ]);

  const freeMoveKeysRef = useRef<{ up: boolean; down: boolean; left: boolean; right: boolean }>({
    up: false,
    down: false,
    left: false,
    right: false,
  });
  const [freeDirState, setFreeDirState] = useState<{
    up: boolean;
    down: boolean;
    left: boolean;
    right: boolean;
  }>({ up: false, down: false, left: false, right: false });

  const clearFreeMove = useCallback(() => {
    freeMoveKeysRef.current = { up: false, down: false, left: false, right: false };
    setFreeDirState((prev) =>
      prev.up || prev.down || prev.left || prev.right
        ? { up: false, down: false, left: false, right: false }
        : prev
    );
  }, []);

  const setFreeDir = useCallback((dir: 'up' | 'down' | 'left' | 'right', active: boolean) => {
    if (active && phaseRef.current !== 'free_move') return;
    if (active) setFreeMovedInTurn(true);
    if (active && cameraViewRef.current !== 'front') {
      setCameraView('front');
      cameraViewRef.current = 'front';
    }
    if (freeMoveKeysRef.current[dir] === active) return;
    freeMoveKeysRef.current[dir] = active;
    setFreeDirState((prev) => (prev[dir] === active ? prev : { ...prev, [dir]: active }));
  }, []);

  const simControlRef = useRef<{
    syncFromItems: (nextItems: GachaBoxItem[]) => void;
    resetClawToHome: () => void;
    prepareTurnStart: (nextItems: GachaBoxItem[]) => void;
    startDescending: () => void;
    dropToLaunch?: () => void;
    cut?: () => void;
    setCutHp?: (hp: number) => void;
    stopDescending?: () => void;
    playWinFx?: (rarity: string) => void;
    spinCapsule?: (payload: {
      draws: Array<{
        pickedId: string;
        key: string;
        label: string;
        img?: string;
        ring: string;
        rarity?: string | null;
        won: boolean;
      }>;
    }) => void;
    loadReplayItems?: (list: GachaBoxItem[]) => void;
    applyLiveTuning: (t: PhysicsTuning) => void;
    rebuildPrizesForTuning: () => void;
    updateRedBarSpacing: (halfZ: number) => void;
  } | null>(null);

  const [seesawHoldingPrize, setSeesawHoldingPrize] = useState(false);
  const [seesawLaunchQueued, setSeesawLaunchQueued] = useState(false);
  const seesawHoldingPrizeRef = useRef(false);
  seesawHoldingPrizeRef.current = seesawHoldingPrize;
  const seesawLaunchQueuedRef = useRef(false);
  seesawLaunchQueuedRef.current = seesawLaunchQueued;
  const handleSeesawDropToLaunch = useCallback(() => {
    simControlRef.current?.dropToLaunch?.();
  }, []);

  // 🔪 12-07 대형 뽑기 줄 끊기: CUT 버튼 하나로 조작 (천장 칼날 바가 자동 왕복)
  const isCutMachine = Boolean(getMachineProfile(machineIndex).cut);
  const isCutMachineRef = useRef(isCutMachine);
  isCutMachineRef.current = isCutMachine;
  const [cutInfo, setCutInfo] = useState<{ hp: number; max: number; stage: number; left: number; total: number; grade: string; snapped: boolean; inZone: boolean; seq: number } | null>(null);
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent).detail || {};
      setCutInfo((cur) => ({
        hp: Number(d.hp) || 0,
        max: Number(d.max) || 6,
        stage: Number(d.stage) || 0,
        left: Number(d.left) || 0,
        total: Number(d.total) || 6,
        grade: String(d.grade || ''),
        snapped: Boolean(d.snapped),
        inZone: Boolean(d.inZone),
        seq: (cur?.seq || 0) + 1,
      }));
    };
    window.addEventListener('aial-crane-cut', on);
    return () => window.removeEventListener('aial-crane-cut', on);
  }, []);
  useEffect(() => setCutInfo(null), [turnKey, machineIndex]);
  // 🧵 서버 줄 체력 (판이 바뀌어도 이어짐 · 1시간마다 1단계 회복) — 구경 중에도 항상 기계 위에 표시
  const [rope, setRope] = useState<{ hp: number; stage: number; nextHealAt: number | null } | null>(null);
  useEffect(() => {
    setRope(null);
    if (!isCutMachine) return;
    let alive = true;
    const load = () =>
      fetch('/api/gacha/cutrope', { cache: 'no-store' })
        .then((r) => r.json())
        .then((d) => {
          const v = d?.ropes?.[machineIndex];
          if (alive && v) setRope({ hp: Number(v.hp) || 0, stage: Number(v.stage) || 0, nextHealAt: v.nextHealAt ?? null });
        })
        .catch(() => {});
    load();
    const t = setInterval(load, 10_000);
    const onCut = (e: Event) => {
      if ((e as CustomEvent).detail?.grade) setTimeout(load, 1500);
    };
    window.addEventListener('aial-crane-cut', onCut);
    return () => {
      alive = false;
      clearInterval(t);
      window.removeEventListener('aial-crane-cut', onCut);
    };
  }, [isCutMachine, machineIndex]);
  useEffect(() => {
    if (!engineReady || !isCutMachine || sandboxMode || !rope) return;
    simControlRef.current?.setCutHp?.(rope.hp);
  }, [engineReady, isCutMachine, sandboxMode, rope]);
  const handleCut = useCallback(() => {
    if (phaseRef.current !== 'free_move' || !isCutMachineRef.current) return;
    simControlRef.current?.cut?.();
  }, []);

  const handlePlushGrab = useCallback(() => {
    if (phaseRef.current !== 'free_move') return;
    clearFreeMove();
    simControlRef.current?.startDescending();
  }, [clearFreeMove]);

  // STOP: 하강 도중 누르면 그 자리에서 바로 집게를 닫고 들어올림 (피규어·인형 / Unity 기기)
  const canStopDescend = isUnityMachine(machineIndex) && !isPusherSlot(machineIndex);
  const canStopDescendRef = useRef(canStopDescend);
  canStopDescendRef.current = canStopDescend;
  const handleStopDescend = useCallback(() => {
    if (phaseRef.current !== 'descending' || !canStopDescendRef.current) return;
    simControlRef.current?.stopDescending?.();
  }, []);

  useEffect(() => {
    if (isMyTurn && turnKey && engineReady) {
      setCameraView('front');
      cameraViewRef.current = 'front';
      setFreeMovedInTurn(false);
      setDroppedThisTurn(0);
      clearFreeMove();
      const curItems = itemsRef.current;
      const isInitialPoseOnly =
        curItems.length > 0 && curItems.every((it) => isBoxAtInitialPose(it));
      simControlRef.current?.prepareTurnStart(curItems);
      const isFreeMode = isPlushSlot(machineIndex) || isPusherSlot(machineIndex);
      setCranePhase(isFreeMode ? 'free_move' : 'ready_right');
      // 연속 가챠는 첫 판(current === 1)에만 start.mp3 재생
      const isSessionContinue = (sessionProgressRef.current?.current ?? 1) > 1;
      triggerStartPopup((isInitialPoseOnly || isFreeMode) && !isSessionContinue);
    } else if (!isMyTurn && phaseRef.current !== 'idle') {
      clearFreeMove();
      setCranePhase('idle');
    }
  }, [isMyTurn, turnKey, engineReady, machineIndex, clearFreeMove, setCranePhase, triggerStartPopup]);

  useEffect(() => {
    if (engineReady && !isMyTurn && !isFinishing && phaseRef.current === 'idle') {
      simControlRef.current?.syncFromItems(items);
    }
  }, [items, seesawUsedWeights, clearedMagnetBalls, engineReady, isMyTurn, isFinishing]);

  useEffect(() => {
    if (engineReady) {
      simControlRef.current?.updateRedBarSpacing(targetRedBarHalfZ);
    }
    if (engineReady && !isMyTurn && !isFinishing && phaseRef.current === 'idle') {
      setDroppedThisTurn(0);
      simControlRef.current?.resetClawToHome();
      simControlRef.current?.syncFromItems(itemsRef.current);
    }
  }, [machineIndex, targetRedBarHalfZ, engineReady, isMyTurn, isFinishing]);

  useEffect(() => {
    if (engineReady) {
      simControlRef.current?.applyLiveTuning(tuning);
    }
  }, [
    engineReady,
    tuning.downPressForce,
    tuning.clawTipFriction,
    tuning.barRingFriction,
    tuning.showColliders,
    tuning,
  ]);

  useEffect(() => {
    if (engineReady && phaseRef.current === 'idle') {
      simControlRef.current?.rebuildPrizesForTuning();
    }
  }, [engineReady, tuning.massScale, tuning.useComOffset]);

  // 미니게임(777/짱켄맨/파친코) 활성 여부. 아래 Three.js 셋업 useEffect의 의존성에 반드시 포함되어야 한다.
  // 미니게임으로 전환되면 크레인 스테이지(mountRef)가 언마운트되므로 렌더러를 정리(cleanup)해야 하고,
  // 다시 크레인으로 돌아오면 새로 생성된 div에 캔버스를 다시 붙이기 위해 effect가 재실행되어야 한다.
  // ── 하이라이트 리플레이 ──
  // App(최근 당첨 현황)의 [▶ 리플레이] → window 이벤트 → 해당 기계로 전환 → 저장된 프레임을 관전처럼 재생
  const [replayInfo, setReplayInfo] = useState<{ member: string; boxLabel: string; rarity?: string; progress: number } | null>(null);
  const [replayNotice, setReplayNotice] = useState('');
  const [replayNonce, setReplayNonce] = useState(0);
  const pendingReplayRef = useRef<any>(null);
  const replayRafRef = useRef(0);
  const stopReplay = useCallback(() => {
    cancelAnimationFrame(replayRafRef.current);
    replayFrameRef.current = null;
    pendingReplayRef.current = null;
    setReplayInfo(null);
  }, []);
  const stopMiniReplay = useCallback(() => {
    miniReplayTokenRef.current += 1;
    if (slotSpinTimerRef.current) clearInterval(slotSpinTimerRef.current);
    slotSpinTimerRef.current = null;
    stopJankenTicker();
    if (jankenWheelAnimRef.current) cancelAnimationFrame(jankenWheelAnimRef.current);
    jankenWheelAnimRef.current = null;
    setSlotSpinning(false);
    setRouletteSpinning(false);
    setCapsuleSpinning(false);
    setJankenPhase('idle');
    setJankenResult(null);
    setJankenWinFlash(false);
    setJankenLoseFlash(false);
    setHoldemReplay(null);
    setHoldemReplayFrames(null);
    setPachinkoReplayFrames(null);
    setMedalReplay(null);
    medalReplayDoneRef.current = null;
    if (pachinkoReelTimerRef.current) clearInterval(pachinkoReelTimerRef.current);
    pachinkoReelTimerRef.current = null;
    setMiniReplay(null);
  }, [stopJankenTicker]);
  const runMiniReplay = useCallback(
    async (rp: any) => {
      const token = ++miniReplayTokenRef.current;
      const alive = () => miniReplayTokenRef.current === token;
      const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
      const d = rp.data || {};
      const game = String(rp.game);
      const done = () => alive() && setMiniReplay((m) => (m ? { ...m, done: true } : m));
      setMiniReplay({ game, member: rp.member, boxLabel: rp.boxLabel, createdAt: rp.createdAt, done: false });
      setShowSlotMachine(game === 'slot');
      setShowJanken(game === 'janken');
      setShowRoulette(game === 'roulette');
      setShowPachinko(game === 'pachinko');
      setPachinkoReplayFrames(null);
      setShowMedal(game === 'medal');
      setMedalReplay(null);
      medalReplayDoneRef.current = null;
      const isHoldem = game === 'holdem' || game === 'holdem_table';
      setShowHoldem(isHoldem);
      setShowDarts(game === 'darts');
      setShowBigDoll(false);
      setDartsReplay(null);
      setHoldemReplay(null);
      setHoldemReplayFrames(null);
      if (game === 'capsule' && typeof rp.machineIndex === 'number' && rp.machineIndex !== machineIndexRef.current) onSelectMachine?.(rp.machineIndex);
      await wait(450); // 화면 전환 후
      if (!alive()) return;
      const sound = (ok: boolean) => {
        if (!ok || !soundEnabledRef.current) return;
        const pick = Math.random() < 0.5 ? finishAudioRef.current : finish2AudioRef.current;
        try {
          if (pick) {
            pick.currentTime = 0;
            pick.play().catch(() => {});
          }
        } catch {}
      };
      if (game === 'slot') {
        setSlotError('');
        setSlotResult(null);
        setSlotSpinning(true);
        const keys = SLOT_SYMBOLS.map((x) => x.key);
        if (slotSpinTimerRef.current) clearInterval(slotSpinTimerRef.current);
        slotSpinTimerRef.current = setInterval(() => setSlotReels([0, 1, 2].map(() => keys[Math.floor(Math.random() * keys.length)])), 80);
        await wait(1500);
        if (slotSpinTimerRef.current) clearInterval(slotSpinTimerRef.current);
        slotSpinTimerRef.current = null;
        if (!alive()) return;
        setSlotReels(Array.isArray(d.reels) ? d.reels : SLOT_IDLE_REELS);
        setSlotResult({ won: !!rp.won, rewardAmount: Number(d.rewardAmount) || 0 });
        setSlotSpinning(false);
        sound(!!rp.won);
        done();
      } else if (game === 'roulette') {
        setRouletteError('');
        setRouletteResult(null);
        setRouletteSpinning(true);
        runRouletteSpin(Number(d.wheelIndex) || 0, () => {
          if (!alive()) return;
          setRouletteResult({ resultType: String(d.resultType || 'blank'), delta: Number(d.actualDelta) || 0 });
          setRouletteSpinning(false);
          sound(Number(d.actualDelta) > 0);
          done();
        });
      } else if (game === 'janken') {
        setJankenError('');
        setJankenResult(null);
        setJankenWinFlash(false);
        setJankenLoseFlash(false);
        setJankenWheelLitIndex(0);
        // 서버와 같은 seed·간격·위상으로 손모양을 돌리다가, 실제로 누른 시점(elapsedMs)에 멈춘다
        jankenIntervalRef.current = Number(d.intervalMs) || 120;
        jankenPhaseOffsetRef.current = Number(d.phaseOffsetMs) || 0;
        jankenSeedRef.current = Number(d.seed) || 0;
        jankenCycleStartRef.current = Date.now();
        setJankenPhase('cycling');
        startJankenTicker();
        await wait(Math.min(10_000, Math.max(300, Number(d.elapsedMs) || 1200)));
        stopJankenTicker();
        if (!alive()) return;
        const serverHand = d.serverHand as JankenHand;
        const clicked = ({ rock: '✊ 바위', scissors: '✌️ 가위', paper: '✋ 보' } as Record<string, string>)[String(d.clickedHand)] || String(d.clickedHand);
        if (d.outcome === 'win') {
          setJankenPhase('fever');
          setJankenWinFlash(true);
          runJankenWheelSpin(Number(d.wheelIndex) || 0, () => {
            if (!alive()) return;
            setJankenWinFlash(false);
            setJankenPhase('result');
            setJankenResult({ outcome: 'win', serverHand, message: `🎉 ${rp.member}: ${clicked} 승리! 가챠권 +${d.ticketsAwarded}장`, ticketsAwarded: Number(d.ticketsAwarded) || 0 });
            sound(true);
            done();
          });
        } else {
          setJankenPhase('result');
          setJankenLoseFlash(true);
          setTimeout(() => alive() && setJankenLoseFlash(false), 1600);
          setJankenResult({ outcome: 'lose', serverHand, message: d.wasTie ? `😢 ${rp.member}: ${clicked} — 비김(패배 처리)` : `😢 ${rp.member}: ${clicked} — 패배` });
          done();
        }
      } else if (game === 'capsule') {
        setCapsuleError('');
        setCapsuleResult(null);
        setCapsuleTicketsUsed((Math.min(3, Math.max(1, Number(d.ticketsUsed) || 1)) as 1 | 2 | 3));
        setCapsuleSpinning(true);
        const rawDraws = Array.isArray(d.draws) && d.draws.length > 0 ? d.draws : [{ pickedId: d.pickedId, key: d.prizeKey, rarity: d.rarity, won: d.won, rewardAmount: d.rewardAmount }];
        const spinDraws = rawDraws.map((item: any) => {
          const cap = item.key === 'miss' || !item.won ? MISS_CAPSULE : CAPSULE_PRIZES.find((c) => c.key === item.key) || MISS_CAPSULE;
          return {
            pickedId: String(item.pickedId || ''),
            key: cap.key,
            label: cap.label,
            img: cap.img ? new URL(cap.img, window.location.origin).toString() : undefined,
            ring: cap.ring,
            rarity: item.rarity || null,
            won: !!item.won,
          };
        });
        simControlRef.current?.spinCapsule?.({ draws: spinDraws });
        await wait(2400 + Math.max(0, spinDraws.length - 1) * 1100);
        if (!alive()) return;
        setCapsuleSpinning(false);
        const capsule = d.prizeKey === 'miss' || !d.won ? MISS_CAPSULE : CAPSULE_PRIZES.find((c) => c.key === d.prizeKey) || MISS_CAPSULE;
        setCapsuleResult({ won: !!d.won, capsule, rewardAmount: Number(d.rewardAmount) || 0, rarity: d.rarity || null });
        sound(!!d.won);
        done();
      } else if (game === 'pachinko') {
        const frames: PachinkoFrame[] = Array.isArray(rp.frames) ? rp.frames : [];
        setPachinkoMsg('');
        setPachinkoReplayFrames(frames.slice());
        const enterAt = frames.find((f) => f.c)?.t ?? frames[frames.length - 1]?.t ?? 0;
        await wait(enterAt);
        if (!alive()) return;
        // 챠카 진입 → 릴 회전 → 좌·중·우 순서로 정지 (실제 플레이와 같은 타이밍)
        const reels: string[] = Array.isArray(d.reels) ? d.reels : ['-', '-', '-'];
        if (pachinkoReelTimerRef.current) clearInterval(pachinkoReelTimerRef.current);
        pachinkoReelTimerRef.current = setInterval(() => setPachinkoReels([0, 1, 2].map(() => String(Math.floor(Math.random() * 9) + 1))), 80);
        await wait(900);
        if (pachinkoReelTimerRef.current) clearInterval(pachinkoReelTimerRef.current);
        pachinkoReelTimerRef.current = null;
        if (!alive()) return;
        setPachinkoReels([reels[0], '?', '?']);
        await wait(260);
        setPachinkoReels([reels[0], reels[1], '?']);
        await wait(420);
        if (!alive()) return;
        setPachinkoReels(reels);
        if (rp.won) {
          setPachinkoMsg(`🎊 ${rp.member} 대당첨! ${reels.join('')} · 보너스 구슬 ${Number(d.bonusBalls) || 0}개`);
          setPachinkoMsgTone('win');
        } else {
          setPachinkoMsg(`${rp.member} · ${reels.join('')} 꽝`);
          setPachinkoMsgTone('lose');
        }
        sound(!!rp.won);
        done();
      } else if (game === 'medal') {
        // Unity 녹화본(최근 12초)을 키네마틱으로 재생 — 끝나면 Unity 가 medal_replay_end 를 보낸다
        medalReplayDoneRef.current = () => {
          if (alive()) {
            sound(true);
            done();
          }
        };
        setMedalReplay({ ...(d || {}), frames: Array.isArray(rp.frames) ? rp.frames : [], nonce: Date.now() });
      } else if (game === 'holdem') {
        const mult = Number(d.ante) > 0 ? Math.round(Number(d.play) / Number(d.ante)) : 0;
        const steps = d.folded ? 3 : mult >= 3 ? 1 : mult === 2 ? 2 : 3;
        setHoldemReplay({ deck: d.deck, ante: Number(d.ante), trips: Number(d.trips) || 0, play: Number(d.play) || 0, folded: !!d.folded, nonce: Date.now() });
        await wait(1600 * steps + 300);
        if (!alive()) return;
        sound(Number(d.net) > 0);
        done();
      } else if (game === 'darts') {
        const th = Array.isArray(d.throws) ? d.throws : [];
        setDartsReplay({ throws: th, nonce: Date.now() });
        await wait(700 + th.length * 1300 + 900);
        if (!alive()) return;
        sound(Number(d.reward) > 0);
        done();
      } else if (game === 'holdem_table') {
        const frames = Array.isArray(rp.frames) ? rp.frames : [];
        setHoldemReplayFrames(frames.slice());
        let total = 0;
        for (let i = 1; i < frames.length; i++) total += Math.min(2500, Math.max(250, frames[i].t - frames[i - 1].t));
        await wait(total + 400);
        if (!alive()) return;
        done();
      } else {
        done();
      }
    },
    [onSelectMachine, runRouletteSpin, runJankenWheelSpin, startJankenTicker, stopJankenTicker]
  );
  // 리플레이 중에 다른 게임판으로 옮기면 리플레이를 끝낸다 (처음 화면이 맞춰진 뒤부터 감시)
  const miniReplayMatchedRef = useRef(false);
  const miniCurGame = showDarts ? 'darts' : showHoldem ? 'holdem' : showSlotMachine ? 'slot' : showJanken ? 'janken' : showRoulette ? 'roulette' : showPachinko ? 'pachinko' : showMedal ? 'medal' : isCapsuleSlot(machineIndex) ? 'capsule' : 'crane';
  useEffect(() => {
    if (!miniReplay) {
      miniReplayMatchedRef.current = false;
      return;
    }
    const want = miniReplay.game === 'holdem_table' ? 'holdem' : miniReplay.game;
    if (miniCurGame === want) miniReplayMatchedRef.current = true;
    else if (miniReplayMatchedRef.current) stopMiniReplay();
  }, [miniReplay, miniCurGame, stopMiniReplay]);
  const runMiniReplayRef = useRef(runMiniReplay);
  runMiniReplayRef.current = runMiniReplay;
  const lastMiniReplayRef = useRef<any>(null);

  useEffect(() => {
    const onReq = async (ev: Event) => {
      const id = (ev as CustomEvent).detail?.replayId;
      if (!id) return;
      if (isMyTurnRef.current) {
        setReplayNotice('플레이 중에는 리플레이를 볼 수 없습니다.');
        setTimeout(() => setReplayNotice(''), 2500);
        return;
      }
      try {
        setReplayNotice('🎬 리플레이 불러오는 중...');
        const r = await fetch(`/api/gacha/replay?id=${encodeURIComponent(id)}`);
        const d = await r.json();
        if (d?.success && d.replay?.game && d.replay.game !== 'crane') {
          setReplayNotice('');
          stopReplay();
          lastMiniReplayRef.current = d.replay;
          runMiniReplayRef.current(d.replay);
          return;
        }
        if (!d?.success || !d.replay?.frames?.length) throw new Error(d?.message || '리플레이가 없습니다.');
        setReplayNotice('');
        if (miniReplayRef.current) stopMiniReplay();
        stopReplay();
        setShowSlotMachine(false);
        setShowJanken(false);
        setShowPachinko(false);
        setShowRoulette(false);
        setShowMedal(false); setShowHoldem(false); setShowDarts(false); setShowBigDoll(false);
        pendingReplayRef.current = d.replay;
        if (d.replay.machineIndex !== machineIndexRef.current) onSelectMachine?.(d.replay.machineIndex);
        setReplayNonce((n) => n + 1);
      } catch (e: any) {
        setReplayNotice(e?.message || '리플레이를 불러오지 못했습니다.');
        setTimeout(() => setReplayNotice(''), 2500);
      }
    };
    window.addEventListener('aial-play-replay', onReq);
    // 로비에서 리플레이를 누른 경우: 이 화면이 뜬 직후 대기 중인 리플레이 재생
    const pending = (window as any).__aialPendingReplay;
    if (pending) {
      (window as any).__aialPendingReplay = null;
      onReq(new CustomEvent('aial-play-replay', { detail: { replayId: pending } }));
    }
    return () => window.removeEventListener('aial-play-replay', onReq);
  }, [onSelectMachine, stopReplay, stopMiniReplay]);

  // 🎰 미니게임 화면(777·짱켄맨·파친코·룰렛)에도 크레인과 같은 응원 · 로비로 나가기 (12-05)
  //   응원 채널: 18=777, 19=짱켄맨, 20=파친코, 21=룰렛. bottomPx = 게임 조작 버튼을 가리지 않게 띄울 높이
  //   모바일은 화면이 좁아 [로비로 나가기]를 왼쪽 아래로 (오른쪽 위로 쌓으면 SPIN·LED 를 가림)
  const renderMiniCorner = (channel: number, suspended: boolean, bottomPx: number) => (
    <div className="absolute inset-x-0 top-0 pointer-events-none z-30 [&_button]:pointer-events-auto" style={{ bottom: bottomPx }}>
      {!suspended && <CheerLayer machineIndex={channel} member={selectedMember} sandbox={sandboxMode} />}
      {onBackToLobby && (
        <button
          type="button"
          onClick={onBackToLobby}
          className="absolute bottom-2.5 left-2.5 sm:left-auto sm:bottom-[52px] sm:right-2.5 z-30 inline-flex items-center gap-1 h-9 px-2.5 rounded-2xl bg-violet-600/90 hover:bg-violet-500 border border-violet-300/60 text-white text-[11px] font-black shadow-lg cursor-pointer"
          title="3D 오락실 로비로"
        >
          🏛️ 로비로 나가기
        </button>
      )}
    </div>
  );

  // 🏛️ 로비에서 메달 푸셔를 골라 들어온 경우
  useEffect(() => {
    if (!openMedalNonce) return;
    setShowSlotMachine(false);
    setShowJanken(false);
    setShowPachinko(false);
    setShowRoulette(false);
    setShowMedal(true);
  }, [openMedalNonce]);
  const startReplayPlayback = useCallback(() => {
    const rep = pendingReplayRef.current;
    if (!rep || machineIndexRef.current !== rep.machineIndex || !simControlRef.current?.loadReplayItems) return;
    pendingReplayRef.current = null;
    cancelAnimationFrame(replayRafRef.current);
    const frames: any[] = rep.frames;
    simControlRef.current.loadReplayItems(rep.items || []);
    setReplayInfo({ member: rep.member, boxLabel: rep.boxLabel, rarity: rep.rarity, progress: 0 });
    const t0 = performance.now() + 400;
    const total = frames[frames.length - 1].t;
    let idx = -1;
    let lastSeq: number | undefined;
    let lastProg = -1;
    const step = () => {
      const el = performance.now() - t0;
      if (el >= 0) {
        let i = Math.max(0, idx);
        while (i + 1 < frames.length && frames[i + 1].t <= el) i++;
        if (i !== idx) {
          idx = i;
          const f = frames[i];
          replayFrameRef.current = { ...f, machineIndex: rep.machineIndex, turnKey: 'replay', member: rep.member, ts: Date.now() } as GachaLiveFrame;
          if (f.effect && f.effectSeq !== lastSeq) {
            lastSeq = f.effectSeq;
            if (f.effect === 'finish_win' || f.effect === 'finish_win_gold' || f.effect === 'finish_win_rainbow') {
              const r = f.effect === 'finish_win_gold' ? 'gold' : f.effect === 'finish_win_rainbow' ? 'rainbow' : '';
              triggerFinishWin(r);
              simControlRef.current?.playWinFx?.(r);
            }
          }
        }
        const prog = Math.min(1, el / Math.max(1, total));
        if (Math.abs(prog - lastProg) > 0.02) {
          lastProg = prog;
          setReplayInfo((cur) => (cur ? { ...cur, progress: prog } : cur));
        }
        if (el > total + 2600) {
          stopReplay();
          return;
        }
      }
      replayRafRef.current = requestAnimationFrame(step);
    };
    replayRafRef.current = requestAnimationFrame(step);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stopReplay, triggerFinishWin]);
  // 기계 전환 직후에는 이전 엔진이 정리되고 새 엔진이 준비될 때까지 기다렸다가 시작
  useEffect(() => {
    const rep = pendingReplayRef.current;
    if (!rep || !engineReady || machineIndex !== rep.machineIndex) return;
    const timer = setTimeout(startReplayPlayback, 700);
    return () => clearTimeout(timer);
  }, [replayNonce, engineReady, machineIndex, startReplayPlayback]);
  // 내 턴이 시작되거나 기계를 떠나면 리플레이 중단
  useEffect(() => {
    if (isMyTurn && replayFrameRef.current) stopReplay();
  }, [isMyTurn, stopReplay]);
  useEffect(() => () => cancelAnimationFrame(replayRafRef.current), []);

  const isMiniGameActive = showSlotMachine || showJanken || showPachinko || showRoulette || showMedal || showHoldem || showDarts || showBigDoll;
  // 개별 미니게임 운영 중단(점검중) 여부 — 기존 피규어/인형/밀판 중단과 동일한 방식으로,
  // 탭 자체는 그대로 눌리고(disabled 아님) 게임 화면 안에 점검중 오버레이가 뜬다.
  // 전 기기 운영 중단과 동일하게 관리자 포함 누구에게나 즉시 화면이 가려져야, 중단 여부를
  // "가챠 시작을 눌러봐야 아는" 게 아니라 한눈에 바로 인식할 수 있다 — 관리자 예외를 두지 않음.
  const isSlotSuspended = suspendedMinigames.includes('slot');
  const isJankenSuspended = suspendedMinigames.includes('janken');
  // 피버 휠에서 이겼다/졌다 라벨 점등 여부 — 승리는 스핀 중 깜빡이다 최종 결과 화면에서도 계속 켜져있고,
  // 패배는 짧게 깜빡인 뒤 꺼진다
  const jankenWinLabelsLit = jankenWinFlash || (jankenPhase === 'result' && jankenResult?.outcome === 'win');
  const jankenLoseLabelsLit = jankenLoseFlash;
  const isPachinkoSuspended = suspendedMinigames.includes('pachinko');
  // 파친코는 피규어/인형 크레인과 동일하게 성공(대당첨)할 때까지 1인 독점 — 운영 중단 중에는 점검중 배너가 우선
  const isPachinkoLocked = Boolean(pachinkoLockedByOther) && !isPachinkoSuspended;
  const isRouletteSuspended = suspendedMinigames.includes('roulette');

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    // [gacha2] Unity WebGL 엔진을 쓰는 가챠판은 Rapier/Three.js 대신 Unity 브리지를 같은 simControlRef 자리에 연결
    if (!isMiniGameActive && isUnityMachine(machineIndex)) {
      const unityEngine = startUnityCraneEngine({
        container,
        machineIndex,
        phaseRef,
        cameraViewRef,
        frontTiptoeDegRef,
        itemsRef,
        isMyTurnRef,
        lockedByOtherRef,
        spectateFrameRef,
        replayFrameRef,
        sandboxModeRef,
        turnKeyRef,
        selectedMemberRef,
        machineIndexRef,
        liveEffectRef,
        freeMoveKeysRef,
        tuningRef,
        redBarHalfZRef,
        onTurnFinish: (p) => onTurnFinishRef.current(p),
        setCranePhase,
        setEngineReady,
        setEngineError,
        setDroppedThisTurn,
        triggerFinishWin,
        triggerBalanceCatch,
        triggerExtremeDrr,
        triggerNearNear,
        triggerStrongGrip,
        playTone,
        soundEnabledRef,
      });
      simControlRef.current = unityEngine.control;
      return () => {
        unityEngine.dispose();
        simControlRef.current = null;
        setEngineReady(false);
      };
    }

    let disposed = false;
    let animId = 0;
    let renderer: THREE.WebGLRenderer | null = null;
    let worldRef: RAPIER.World | null = null;
    let handleResize: (() => void) | null = null;

    getRapier()
      .then((Rapier) => {
        if (disposed || !container) return;

        const width = container.clientWidth || 720;
        const height = container.clientHeight || 460;

        const scene = new THREE.Scene();
        scene.background = new THREE.Color('#040c14');
        scene.fog = new THREE.FogExp2('#040c14', 0.042);

        const camera = new THREE.PerspectiveCamera(42, width / height, 0.1, 100);
        let viewportW = width;
        let viewportH = height;

        const getCameraPose = (view: CameraView, w: number, h: number, tiptoeDeg = 0) => {
          const aspect = Math.max(0.55, w / Math.max(1, h));
          const scale = aspect < 1.48 ? Math.min(1.95, 1.52 / aspect) : 1.0;
          const fov = aspect < 1.15 ? 48 : 42;
          if (view === 'top') {
            return {
              fov,
              pos: new THREE.Vector3(0, 7.45 * Math.max(1, scale * 0.88), 0.62),
              look: new THREE.Vector3(0, 0.78, 0.08),
            };
          }
          if (view === 'right') {
            return {
              fov,
              pos: new THREE.Vector3(5.35 * Math.max(1, scale * 0.85), 2.48 * (1 + (scale - 1) * 0.3), 0),
              look: new THREE.Vector3(0, 1.05, 0),
            };
          }
          const lookY = 0.98;
          const baseY = 3.55 * (1 + (scale - 1) * 0.62);
          const baseZ = 5.25 * scale;
          const clampedTiptoe = Math.max(0, Math.min(45, tiptoeDeg));
          if (clampedTiptoe <= 0) {
            return {
              fov,
              pos: new THREE.Vector3(0, baseY, baseZ),
              look: new THREE.Vector3(0, lookY, 0),
            };
          }
          const dy = baseY - lookY;
          const radius = Math.hypot(dy, baseZ);
          const baseElevRad = Math.atan2(dy, baseZ);
          const maxElevRad = (56.2 * Math.PI) / 180;
          const elevRad = baseElevRad + (clampedTiptoe / 45) * (maxElevRad - baseElevRad);
          return {
            fov,
            pos: new THREE.Vector3(0, lookY + radius * Math.sin(elevRad), radius * Math.cos(elevRad)),
            look: new THREE.Vector3(0, lookY, 0),
          };
        };

        const currentLookAt = new THREE.Vector3(0, 0.78, 0);
        const applyResponsiveCamera = (w: number, h: number, snap = false) => {
          viewportW = w;
          viewportH = h;
          const pose = getCameraPose(cameraViewRef.current, w, h, frontTiptoeDegRef.current);
          camera.aspect = Math.max(0.55, w / Math.max(1, h));
          camera.fov = pose.fov;
          if (snap) {
            camera.position.copy(pose.pos);
            currentLookAt.copy(pose.look);
            camera.lookAt(currentLookAt);
          }
          camera.updateProjectionMatrix();
        };
        applyResponsiveCamera(width, height, true);

        renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
        renderer.setSize(width, height);
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.shadowMap.enabled = true;
        renderer.shadowMap.type = THREE.PCFSoftShadowMap;
        container.innerHTML = '';
        container.appendChild(renderer.domElement);

        scene.add(new THREE.AmbientLight('#cbd5e1', 0.9));
        const mainSpot = new THREE.SpotLight('#fffbeb', 45, 22, Math.PI / 3.1, 0.45, 1.2);
        mainSpot.position.set(0, 6.5, 2.2);
        mainSpot.castShadow = true;
        mainSpot.shadow.mapSize.set(1024, 1024);
        scene.add(mainSpot);

        const emeraldLight = new THREE.PointLight('#10b981', 12, 12);
        emeraldLight.position.set(-2.1, 2.5, 1.2);
        scene.add(emeraldLight);

        const amberLight = new THREE.PointLight('#f59e0b', 11, 12);
        amberLight.position.set(2.1, 2.5, 1.2);
        scene.add(amberLight);

        const chuteLight = new THREE.PointLight('#14b8a6', 9, 9);
        chuteLight.position.set(0, -0.7, 0);
        scene.add(chuteLight);

        const cabinetGroup = new THREE.Group();
        scene.add(cabinetGroup);

        const chuteFloor = new THREE.Mesh(
          new THREE.BoxGeometry(4.0, 0.15, 4.16),
          new THREE.MeshStandardMaterial({
            color: '#064e3b',
            emissive: '#059669',
            emissiveIntensity: 0.35,
            roughness: 0.3,
            metalness: 0.4,
          })
        );
        chuteFloor.position.set(0, -1.55, 0);
        chuteFloor.receiveShadow = true;
        cabinetGroup.add(chuteFloor);

        const gridHelper = new THREE.GridHelper(4.0, 10, '#10b981', '#065f46');
        gridHelper.position.set(0, -1.46, 0);
        cabinetGroup.add(gridHelper);

        const pillarGeo = new THREE.CylinderGeometry(0.07, 0.07, 5.5, 16);
        const pillarMat = new THREE.MeshStandardMaterial({
          color: '#1e293b',
          emissive: '#10b981',
          emissiveIntensity: 0.35,
          metalness: 0.7,
          roughness: 0.2,
        });
        const pillarX = GACHA_PHYSICS.CABINET_HALF_X + 0.1;
        [
          [-pillarX, 1.2, -1.98],
          [pillarX, 1.2, -1.98],
          [-pillarX, 1.2, 1.98],
          [pillarX, 1.2, 1.98],
        ].forEach(([px, py, pz]) => {
          const p = new THREE.Mesh(pillarGeo, pillarMat);
          p.position.set(px, py, pz);
          cabinetGroup.add(p);
        });

        const frameBarMat = new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.8, roughness: 0.25 });
        const railSideGeo = new THREE.BoxGeometry(0.12, 0.12, 4.12);
        [-pillarX, pillarX].forEach((rx) => {
          const r = new THREE.Mesh(railSideGeo, frameBarMat);
          r.position.set(rx, 3.82, 0);
          cabinetGroup.add(r);
        });

        const gantryBeam = new THREE.Mesh(
          new THREE.BoxGeometry(GACHA_PHYSICS.BAR_LENGTH + 0.2, 0.1, 0.14),
          new THREE.MeshStandardMaterial({ color: '#64748b', metalness: 0.85, roughness: 0.2 })
        );
        gantryBeam.position.set(0, 3.82, GACHA_PHYSICS.CLAW_HOME_Z);
        scene.add(gantryBeam);

        const trolleyMesh = new THREE.Mesh(
          new THREE.BoxGeometry(0.28, 0.16, 0.24),
          new THREE.MeshStandardMaterial({ color: '#10b981', metalness: 0.75, roughness: 0.2 })
        );
        trolleyMesh.position.set(GACHA_PHYSICS.CLAW_HOME_X, 3.82, GACHA_PHYSICS.CLAW_HOME_Z);
        scene.add(trolleyMesh);

        const acrylicMat = new THREE.MeshPhysicalMaterial({
          color: '#94a3b8',
          transparent: true,
          opacity: 0.11,
          roughness: 0.1,
          metalness: 0.1,
          side: THREE.DoubleSide,
        });
        const backGlass = new THREE.Mesh(new THREE.PlaneGeometry(GACHA_PHYSICS.BAR_LENGTH + 0.16, 4.0), acrylicMat);
        backGlass.position.set(0, 1.1, -1.96);
        cabinetGroup.add(backGlass);

        [-(GACHA_PHYSICS.CABINET_HALF_X + 0.06), GACHA_PHYSICS.CABINET_HALF_X + 0.06].forEach((sx) => {
          const sideGlass = new THREE.Mesh(new THREE.PlaneGeometry(3.96, 4.0), acrylicMat);
          sideGlass.rotation.y = Math.PI / 2;
          sideGlass.position.set(sx, 1.1, 0);
          cabinetGroup.add(sideGlass);
        });

        const activeProfile = getMachineProfile(machineIndex);
        const isPlushMachine = isPlushSlot(machineIndex);
        const isPusherMachine = isPusherSlot(machineIndex);
        const isSeesawMachine = isSeesawSlot(machineIndex);
        const isMagnetMachine = isMagnetSlot(machineIndex);
        const isFourProngMachine = isPlushMachine || isPusherMachine;
        const headScale = activeProfile.headScale;
        const armPivotX = (isFourProngMachine ? 0.20 : 0.22) * headScale;
        // 인형/밀판 전용: 컴팩트 스틸 4방향 집게
        const PLUSH_ARM_BASE = [
          { pos: [0.036, -0.112, 0] as const, rotZ: 0.31, half: [0.011, 0.118, 0.019] as const, mass: 0.08, isTip: false },
          { pos: [0.032, -0.333, 0] as const, rotZ: -0.35, half: [0.010, 0.116, 0.021] as const, mass: 0.08, isTip: false },
          { pos: [-0.040, -0.445, 0] as const, rotZ: 0.03, half: [0.048, 0.017, 0.042] as const, mass: 0.06, isTip: true },
        ];
        const scaledArmSegments = isFourProngMachine
          ? PLUSH_ARM_BASE.map((seg) => ({
              ...seg,
              pos: [
                seg.pos[0] * activeProfile.armSizeScale,
                seg.pos[1] * activeProfile.armLengthScale,
                seg.pos[2],
              ] as const,
              half: [
                seg.half[0] * activeProfile.armSizeScale,
                seg.half[1] * activeProfile.armLengthScale,
                seg.half[2] * activeProfile.armSizeScale,
              ] as const,
            }))
          : ARM_SEGMENTS.map((seg) => ({
              ...seg,
              pos: [seg.pos[0] * activeProfile.armSizeScale, seg.pos[1] * activeProfile.armLengthScale, seg.pos[2]] as const,
              half: [
                seg.half[0] * activeProfile.armSizeScale,
                seg.half[1] * activeProfile.armLengthScale,
                seg.half[2] * activeProfile.armSizeScale,
              ] as const,
            }));
        const armBottomReach = (isFourProngMachine ? 0.462 : 0.935) * activeProfile.armLengthScale;
        const effectiveDropY = isMagnetMachine
          ? Number((PLUSH_FLOOR_Y + 0.56).toFixed(3))
          : isFourProngMachine
          ? Number((PLUSH_FLOOR_Y + armBottomReach + (isPusherMachine ? 0.03 : 0.045)).toFixed(3))
          : Number((GACHA_PHYSICS.CLAW_DROP_Y + (activeProfile.armLengthScale - 1.0) * 0.86).toFixed(3));
        const effectiveLiftY = isFourProngMachine ? 3.36 : GACHA_PHYSICS.CLAW_LIFT_Y;

        if (!isFourProngMachine) {
          const rampVisualGeo = new THREE.BoxGeometry(GACHA_PHYSICS.BAR_LENGTH, 0.05, 0.84);
          const rampVisualMat = new THREE.MeshPhysicalMaterial({
            color: '#10b981',
            transparent: true,
            opacity: 0.16,
            roughness: 0.2,
          });
          const frontRampMesh = new THREE.Mesh(rampVisualGeo, rampVisualMat);
          frontRampMesh.position.set(0, 1.24, 1.86);
          frontRampMesh.rotation.x = -0.72;
          cabinetGroup.add(frontRampMesh);

          const backRampMesh = new THREE.Mesh(rampVisualGeo, rampVisualMat);
          backRampMesh.position.set(0, 1.24, -1.86);
          backRampMesh.rotation.x = 0.72;
          cabinetGroup.add(backRampMesh);
        }

        const barGeo = new THREE.CylinderGeometry(
          GACHA_PHYSICS.BAR_RADIUS,
          GACHA_PHYSICS.BAR_RADIUS,
          GACHA_PHYSICS.BAR_LENGTH,
          24
        );
        barGeo.rotateZ(Math.PI / 2);
        const barMatVisual = new THREE.MeshStandardMaterial({
          color: '#e2e8f0',
          metalness: 0.92,
          roughness: 0.14,
        });
        const ringGeo = new THREE.TorusGeometry(GACHA_PHYSICS.BAR_RADIUS + 0.009, 0.016, 10, 24);
        ringGeo.rotateY(Math.PI / 2);
        const redRingMat = new THREE.MeshStandardMaterial({
          color: '#f43f5e',
          emissive: '#e11d48',
          emissiveIntensity: 0.4,
          roughness: 0.55,
        });
        const blueRingMat = new THREE.MeshStandardMaterial({
          color: '#38bdf8',
          emissive: '#0284c7',
          emissiveIntensity: 0.35,
          roughness: 0.55,
        });

        const initRedHalfZ = activeProfile.redBarHalfZ;
        const initOuterHalfZ = activeProfile.outerBarHalfZ;
        const initOuterBarY = activeProfile.outerBarY;
        const allBarSpecs = isFourProngMachine
          ? []
          : [
              { y: GACHA_PHYSICS.BAR_Y, z: -initRedHalfZ, isOuter: false, sign: -1 as const },
              { y: GACHA_PHYSICS.BAR_Y, z: initRedHalfZ, isOuter: false, sign: 1 as const },
              { y: initOuterBarY, z: -initOuterHalfZ, isOuter: true, sign: -1 as const },
              { y: initOuterBarY, z: initOuterHalfZ, isOuter: true, sign: 1 as const },
            ];
        const ringXPositions = [-1.5, -1.0, -0.5, 0.0, 0.5, 1.0, 1.5];
        const redBarMeshes: Array<{ mesh: THREE.Mesh; sign: -1 | 1 }> = [];
        const redRingMeshes: Array<{ mesh: THREE.Mesh; sign: -1 | 1 }> = [];

        allBarSpecs.forEach(({ y: by, z: bz, isOuter, sign }) => {
          const barMesh = new THREE.Mesh(barGeo, barMatVisual);
          barMesh.position.set(0, by, bz);
          barMesh.castShadow = true;
          barMesh.receiveShadow = true;
          cabinetGroup.add(barMesh);
          if (!isOuter) redBarMeshes.push({ mesh: barMesh, sign });

          for (const rx of ringXPositions) {
            const ring = new THREE.Mesh(ringGeo, isOuter ? blueRingMat : redRingMat);
            ring.position.set(rx, by, bz);
            cabinetGroup.add(ring);
            if (!isOuter) redRingMeshes.push({ mesh: ring, sign });
          }
        });

        // 3D 인형가챠 전용: 클래식 산더미 바닥판 + 좌전방 배출구 구멍(WIN) + 아크릴 칸막이 (투입구 ㄱ자 가로·세로 +10% 확대)
        const plushFloorSlabs = isPlushMachine
          ? [
              { cx: 0.671, cy: PLUSH_FLOOR_Y - 0.06, cz: 0, w: 2.218, h: 0.12, d: 3.76 },
              { cx: -1.109, cy: PLUSH_FLOOR_Y - 0.06, cz: -0.814, w: 1.342, h: 0.12, d: 2.132 },
            ]
          : [];
        const plushChuteGuards = isPlushMachine
          ? isSeesawMachine
            ? [
                // #20 시소: 오른쪽 발사대에서 날아온 피규어가 쉽게 넘어가도록 우측 칸막이를 낮은 턱(0.28)으로 설계
                { cx: -0.438, cy: PLUSH_FLOOR_Y + 0.14, cz: 1.066, w: 0.06, h: 0.28, d: 1.628 },
                { cx: -1.109, cy: PLUSH_FLOOR_Y + 0.36, cz: 0.252, w: 1.342, h: 0.72, d: 0.06 },
              ]
            : [
                { cx: -0.438, cy: PLUSH_FLOOR_Y + PLUSH_CHUTE_WALL_HEIGHT / 2, cz: 1.066, w: 0.06, h: PLUSH_CHUTE_WALL_HEIGHT, d: 1.628 },
                { cx: -1.109, cy: PLUSH_FLOOR_Y + PLUSH_CHUTE_WALL_HEIGHT / 2, cz: 0.252, w: 1.342, h: PLUSH_CHUTE_WALL_HEIGHT, d: 0.06 },
              ]
          : [];
        if (isPlushMachine) {
          const plushDeckMat = new THREE.MeshStandardMaterial({
            color: isSeesawMachine ? '#172033' : isMagnetMachine ? '#0f172a' : '#1e293b',
            roughness: isMagnetMachine ? 0.35 : 0.55,
            metalness: isMagnetMachine ? 0.62 : 0.25,
          });
          for (const s of plushFloorSlabs) {
            const m = new THREE.Mesh(new THREE.BoxGeometry(s.w, s.h, s.d), plushDeckMat);
            m.position.set(s.cx, s.cy, s.cz);
            m.receiveShadow = true;
            cabinetGroup.add(m);
          }
          if (isMagnetMachine) {
            // 자석 아레나 바닥: 사이버/전자석 그리드 라인으로 일반 인형뽑기와 시각적 차별화
            const magGridMat = new THREE.MeshBasicMaterial({ color: '#0284c7', transparent: true, opacity: 0.28 });
            for (let gx = -0.2; gx <= 1.6; gx += 0.45) {
              const line = new THREE.Mesh(new THREE.PlaneGeometry(0.02, 3.6), magGridMat);
              line.rotation.x = -Math.PI / 2;
              line.position.set(gx, PLUSH_FLOOR_Y + 0.003, 0);
              cabinetGroup.add(line);
            }
            for (let gz = -1.6; gz <= 1.6; gz += 0.55) {
              const line = new THREE.Mesh(new THREE.PlaneGeometry(2.1, 0.02), magGridMat);
              line.rotation.x = -Math.PI / 2;
              line.position.set(0.67, PLUSH_FLOOR_Y + 0.003, gz);
              cabinetGroup.add(line);
            }
          }
          const guardGlassMat = new THREE.MeshPhysicalMaterial({
            color: isSeesawMachine ? '#34d399' : '#67e8f9',
            transparent: true,
            opacity: isSeesawMachine ? 0.22 : 0.32,
            roughness: 0.12,
            metalness: 0.1,
          });
          const guardRimMat = new THREE.MeshStandardMaterial({
            color: isSeesawMachine ? '#facc15' : '#34d399',
            emissive: isSeesawMachine ? '#eab308' : '#10b981',
            emissiveIntensity: 0.85,
          });
          for (const g of plushChuteGuards) {
            const gm = new THREE.Mesh(new THREE.BoxGeometry(g.w, g.h, g.d), guardGlassMat);
            gm.position.set(g.cx, g.cy, g.cz);
            cabinetGroup.add(gm);
            const rim = new THREE.Mesh(new THREE.BoxGeometry(g.w + 0.015, 0.03, g.d + 0.015), guardRimMat);
            rim.position.set(g.cx, g.cy + g.h / 2 + 0.005, g.cz);
            cabinetGroup.add(rim);
          }
          if (isSeesawMachine) {
            // 시소 WIN 골대 아치 프레임 (우측에서 날아오는 목표 지점 강조, 상단바는 충분히 높게 배치)
            const goalFrameMat = new THREE.MeshStandardMaterial({ color: '#22c55e', emissive: '#16a34a', emissiveIntensity: 0.7 });
            const postGeo = new THREE.CylinderGeometry(0.025, 0.025, 2.15, 12);
            const post1 = new THREE.Mesh(postGeo, goalFrameMat);
            post1.position.set(-0.438, PLUSH_FLOOR_Y + 1.075, 0.32);
            cabinetGroup.add(post1);
            const post2 = new THREE.Mesh(postGeo, goalFrameMat);
            post2.position.set(-0.438, PLUSH_FLOOR_Y + 1.075, 1.72);
            cabinetGroup.add(post2);
            const topBar = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 1.44, 12), goalFrameMat);
            topBar.rotation.x = Math.PI / 2;
            topBar.position.set(-0.438, PLUSH_FLOOR_Y + 2.15, 1.02);
            cabinetGroup.add(topBar);
          }
          // 배출구 WIN 표지판
          const chuteSignCanvas = document.createElement('canvas');
          chuteSignCanvas.width = 256;
          chuteSignCanvas.height = 128;
          const sctx = chuteSignCanvas.getContext('2d');
          if (sctx) {
            sctx.fillStyle = '#064e3b';
            sctx.fillRect(0, 0, 256, 128);
            sctx.strokeStyle = '#34d399';
            sctx.lineWidth = 8;
            sctx.strokeRect(6, 6, 244, 116);
            sctx.fillStyle = '#fef08a';
            sctx.font = 'bold 36px sans-serif';
            sctx.textAlign = 'center';
            sctx.fillText('🎁 WIN', 128, 58);
            sctx.fillStyle = '#a7f3d0';
            sctx.font = 'bold 26px sans-serif';
            sctx.fillText('배출구 (DROP)', 128, 98);
          }
          const chuteSignTex = new THREE.CanvasTexture(chuteSignCanvas);
          chuteSignTex.colorSpace = THREE.SRGBColorSpace;
          const chuteSign = new THREE.Mesh(
            new THREE.PlaneGeometry(1.06, 0.54),
            new THREE.MeshBasicMaterial({ map: chuteSignTex })
          );
          chuteSign.rotation.x = -Math.PI / 2;
          chuteSign.position.set(PLUSH_CHUTE_HOME_X, -1.42, PLUSH_CHUTE_HOME_Z);
          cabinetGroup.add(chuteSign);
        }

        // #14 포켓몬(밀판) 전용: 좌전방 WIN 배출구 + 좌후방 하단 밀판 선반 + 왕복 밀대 + 중앙 ㅣ 바리케이트 + 우측 캡슐 바닥
        const pusherFloorSlabs = isPusherMachine
          ? [
              // 우측 캡슐 보관 구역 바닥 (X ∈ [-0.39, +1.77])
              { cx: 0.69, cy: PLUSH_FLOOR_Y - 0.06, cz: 0, w: 2.16, h: 0.12, d: 3.76, friction: 0.55 },
              // 좌후방 밀판 하단 고정 선반 (X ∈ [-1.76, -0.44], Z ∈ [-1.88, +0.50], 앞쪽은 WIN 배출구로 개방!)
              { cx: -1.10, cy: PUSHER_DECK_Y - 0.06, cz: -0.6805, w: 1.32, h: 0.12, d: 2.399, friction: 0.22 }, // 12-06 밑판 -20% (뒤 끝 -1.88, 앞 끝 0.405)
            ]
          : [];
        const pusherBarricadeGuards = isPusherMachine
          ? [
              // 좌측(밀판·투입구)과 우측(캡슐 20개)을 구분하는 ㅣ 바리케이트
              { cx: PUSHER_BARRICADE_X, cy: PLUSH_FLOOR_Y + PUSHER_BARRICADE_H / 2, cz: 0, w: 0.06, h: PUSHER_BARRICADE_H, d: 3.76 },
            ]
          : [];
        const pusherSliderCenterY = PUSHER_DECK_Y + PUSHER_SLIDER_HEIGHT / 2 + 0.005;
        let pusherVisualGroup: THREE.Group | null = null;

        if (isPusherMachine) {
          const pitDeckMat = new THREE.MeshStandardMaterial({
            color: '#1e293b',
            roughness: 0.58,
            metalness: 0.22,
          });
          const pusherDeckMat = new THREE.MeshStandardMaterial({
            color: '#0f172a',
            emissive: '#0c4a6e',
            emissiveIntensity: 0.18,
            roughness: 0.24,
            metalness: 0.45,
          });
          pusherFloorSlabs.forEach((s, idx) => {
            const m = new THREE.Mesh(new THREE.BoxGeometry(s.w, s.h, s.d), idx === 1 ? pusherDeckMat : pitDeckMat);
            m.position.set(s.cx, s.cy, s.cz);
            m.receiveShadow = true;
            cabinetGroup.add(m);
          });

          // 밀판 앞 낙하 절벽 네온 라인 (Z = +0.50)
          const cliffRim = new THREE.Mesh(
            new THREE.BoxGeometry(1.32, 0.032, 0.035),
            new THREE.MeshStandardMaterial({
              color: '#facc15',
              emissive: '#f59e0b',
              emissiveIntensity: 0.95,
            })
          );
          cliffRim.position.set(-1.10, PUSHER_DECK_Y - 0.01, PUSHER_DECK_FRONT_Z);
          cabinetGroup.add(cliffRim);

          // 중앙 ㅣ 바리케이트 아크릴 + 골드 네온 림
          const barGlassMat = new THREE.MeshPhysicalMaterial({
            color: '#fde68a',
            transparent: true,
            opacity: 0.30,
            roughness: 0.12,
            metalness: 0.1,
          });
          const barRimMat = new THREE.MeshStandardMaterial({
            color: '#facc15',
            emissive: '#eab308',
            emissiveIntensity: 0.85,
          });
          for (const g of pusherBarricadeGuards) {
            const gm = new THREE.Mesh(new THREE.BoxGeometry(g.w, g.h, g.d), barGlassMat);
            gm.position.set(g.cx, g.cy, g.cz);
            cabinetGroup.add(gm);
            const rim = new THREE.Mesh(new THREE.BoxGeometry(g.w + 0.018, 0.035, g.d + 0.015), barRimMat);
            rim.position.set(g.cx, PLUSH_FLOOR_Y + PUSHER_BARRICADE_H + 0.005, g.cz);
            cabinetGroup.add(rim);
          }

          // 지속적으로 왕복하는 상단 밀판(밀대) 비주얼 그룹
          pusherVisualGroup = new THREE.Group();
          pusherVisualGroup.position.set(-1.10, pusherSliderCenterY, PUSHER_SLIDER_Z_BACK);
          const sliderBodyMesh = new THREE.Mesh(
            new THREE.BoxGeometry(PUSHER_SLIDER_WIDTH, PUSHER_SLIDER_HEIGHT, PUSHER_SLIDER_DEPTH),
            new THREE.MeshStandardMaterial({
              color: '#cbd5e1',
              metalness: 0.72,
              roughness: 0.24,
            })
          );
          sliderBodyMesh.castShadow = true;
          sliderBodyMesh.receiveShadow = true;
          pusherVisualGroup.add(sliderBodyMesh);

          // 밀대 전면 빨간 포켓볼 스타일 밀어내기 범퍼
          const frontBumper = new THREE.Mesh(
            new THREE.BoxGeometry(PUSHER_SLIDER_WIDTH + 0.01, PUSHER_SLIDER_HEIGHT * 0.72, 0.05),
            new THREE.MeshStandardMaterial({
              color: '#ef4444',
              emissive: '#dc2626',
              emissiveIntensity: 0.45,
              roughness: 0.3,
              metalness: 0.25,
            })
          );
          frontBumper.position.set(0, -0.01, PUSHER_SLIDER_DEPTH / 2 + 0.01);
          pusherVisualGroup.add(frontBumper);

          // 밀대 상면 "▼ PUSH 밀판 ▼" 그래픽 패널
          const pushCanvas = document.createElement('canvas');
          pushCanvas.width = 256;
          pushCanvas.height = 192;
          const pctx = pushCanvas.getContext('2d');
          if (pctx) {
            pctx.fillStyle = '#0f172a';
            pctx.fillRect(0, 0, 256, 192);
            pctx.strokeStyle = '#facc15';
            pctx.lineWidth = 8;
            pctx.strokeRect(6, 6, 244, 180);
            pctx.fillStyle = '#facc15';
            pctx.font = 'bold 34px sans-serif';
            pctx.textAlign = 'center';
            pctx.fillText('⚡ 밀판 ⚡', 128, 76);
            pctx.fillStyle = '#f87171';
            pctx.font = 'bold 32px sans-serif';
            pctx.fillText('▼ PUSH ▼', 128, 136);
          }
          const pushTex = new THREE.CanvasTexture(pushCanvas);
          pushTex.colorSpace = THREE.SRGBColorSpace;
          const pushTopPanel = new THREE.Mesh(
            new THREE.PlaneGeometry(PUSHER_SLIDER_WIDTH - 0.10, PUSHER_SLIDER_DEPTH - 0.10),
            new THREE.MeshBasicMaterial({ map: pushTex })
          );
          pushTopPanel.rotation.x = -Math.PI / 2;
          pushTopPanel.position.set(0, PUSHER_SLIDER_HEIGHT / 2 + 0.004, 0);
          pusherVisualGroup.add(pushTopPanel);
          scene.add(pusherVisualGroup);

          // 좌전방 WIN 배출구 표지판
          const chuteSignCanvas = document.createElement('canvas');
          chuteSignCanvas.width = 256;
          chuteSignCanvas.height = 128;
          const sctx = chuteSignCanvas.getContext('2d');
          if (sctx) {
            sctx.fillStyle = '#451a03';
            sctx.fillRect(0, 0, 256, 128);
            sctx.strokeStyle = '#facc15';
            sctx.lineWidth = 8;
            sctx.strokeRect(6, 6, 244, 116);
            sctx.fillStyle = '#fef08a';
            sctx.font = 'bold 36px sans-serif';
            sctx.textAlign = 'center';
            sctx.fillText('🎁 WIN', 128, 58);
            sctx.fillStyle = '#fde68a';
            sctx.font = 'bold 26px sans-serif';
            sctx.fillText('투입구 (DROP)', 128, 98);
          }
          const chuteSignTex = new THREE.CanvasTexture(chuteSignCanvas);
          chuteSignTex.colorSpace = THREE.SRGBColorSpace;
          const chuteSign = new THREE.Mesh(
            new THREE.PlaneGeometry(1.06, 0.54),
            new THREE.MeshBasicMaterial({ map: chuteSignTex })
          );
          chuteSign.rotation.x = -Math.PI / 2;
          chuteSign.position.set(PUSHER_CHUTE_CENTER_X, -1.42, PUSHER_CHUTE_CENTER_Z);
          cabinetGroup.add(chuteSign);
        }

        const ufoHeadGroup = new THREE.Group();
        ufoHeadGroup.scale.setScalar(headScale);
        scene.add(ufoHeadGroup);

        let magnetCoilMat: THREE.MeshStandardMaterial | null = null;
        let magnetBeaconMat: THREE.MeshStandardMaterial | null = null;
        const magnetFieldRings: Array<{ mesh: THREE.Mesh; mat: THREE.MeshBasicMaterial; phaseOffset: number }> = [];
        let magnetSparkGroup: THREE.Group | null = null;

        if (isMagnetMachine) {
          // #21 이노우에 오리히메(자석): 일반 4집게 헤드 대신 빨강+은색 산업용 전자석 헤드 장착
          const magBody = new THREE.Mesh(
            new THREE.CylinderGeometry(0.28, 0.36, 0.24, 24),
            new THREE.MeshStandardMaterial({ color: '#dc2626', emissive: '#7f1d1d', emissiveIntensity: 0.25, metalness: 0.65, roughness: 0.26 })
          );
          magBody.position.set(0, 0.06, 0);
          magBody.castShadow = true;
          ufoHeadGroup.add(magBody);

          const magTopCap = new THREE.Mesh(
            new THREE.CylinderGeometry(0.14, 0.22, 0.14, 20),
            new THREE.MeshStandardMaterial({ color: '#cbd5e1', metalness: 0.92, roughness: 0.18 })
          );
          magTopCap.position.set(0, 0.25, 0);
          ufoHeadGroup.add(magTopCap);

          magnetBeaconMat = new THREE.MeshStandardMaterial({
            color: '#38bdf8',
            emissive: '#0ea5e9',
            emissiveIntensity: 0.4,
            roughness: 0.2,
          });
          const magBeacon = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), magnetBeaconMat);
          magBeacon.position.set(0, 0.36, 0);
          ufoHeadGroup.add(magBeacon);

          // 대형 U자형 말굽 전자석 요크 + 은색 자극판
          const yokeTop = new THREE.Mesh(
            new THREE.BoxGeometry(0.68, 0.12, 0.24),
            new THREE.MeshStandardMaterial({ color: '#ef4444', metalness: 0.6, roughness: 0.28 })
          );
          yokeTop.position.set(0, -0.08, 0);
          ufoHeadGroup.add(yokeTop);
          [-0.28, 0.28].forEach((px) => {
            const arm = new THREE.Mesh(
              new THREE.BoxGeometry(0.14, 0.22, 0.24),
              new THREE.MeshStandardMaterial({ color: '#dc2626', metalness: 0.6, roughness: 0.28 })
            );
            arm.position.set(px, -0.20, 0);
            ufoHeadGroup.add(arm);
            const poleTip = new THREE.Mesh(
              new THREE.BoxGeometry(0.15, 0.08, 0.25),
              new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.95, roughness: 0.14 })
            );
            poleTip.position.set(px, -0.32, 0);
            ufoHeadGroup.add(poleTip);
          });

          const magCorePlate = new THREE.Mesh(
            new THREE.CylinderGeometry(0.36, 0.38, 0.11, 28),
            new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.92, roughness: 0.16 })
          );
          magCorePlate.position.set(0, -0.22, 0);
          magCorePlate.castShadow = true;
          ufoHeadGroup.add(magCorePlate);

          magnetCoilMat = new THREE.MeshStandardMaterial({
            color: '#f97316',
            emissive: '#ea580c',
            emissiveIntensity: 0.35,
            metalness: 0.55,
            roughness: 0.28,
          });
          const magCoil = new THREE.Mesh(new THREE.TorusGeometry(0.32, 0.052, 14, 28), magnetCoilMat);
          magCoil.rotation.x = Math.PI / 2;
          magCoil.position.set(0, -0.28, 0);
          ufoHeadGroup.add(magCoil);

          for (let ri = 0; ri < 3; ri++) {
            const rMat = new THREE.MeshBasicMaterial({
              color: '#38bdf8',
              transparent: true,
              opacity: 0,
              side: THREE.DoubleSide,
            });
            const rMesh = new THREE.Mesh(new THREE.RingGeometry(0.22, 0.27, 28), rMat);
            rMesh.rotation.x = Math.PI / 2;
            rMesh.position.set(0, -0.34, 0);
            rMesh.visible = false;
            ufoHeadGroup.add(rMesh);
            magnetFieldRings.push({ mesh: rMesh, mat: rMat, phaseOffset: ri / 3 });
          }

          magnetSparkGroup = new THREE.Group();
          const sparkMat = new THREE.MeshBasicMaterial({ color: '#fef08a' });
          for (let si = 0; si < 4; si++) {
            const ang = (si * Math.PI) / 2;
            const bolt = new THREE.Mesh(new THREE.OctahedronGeometry(0.055, 0), sparkMat);
            bolt.position.set(Math.cos(ang) * 0.34, -0.30, Math.sin(ang) * 0.34);
            magnetSparkGroup.add(bolt);
          }
          magnetSparkGroup.visible = false;
          ufoHeadGroup.add(magnetSparkGroup);
        } else if (isFourProngMachine) {
          // 3D 인형가챠 전용: 얇은 스틸 4집게와 어울리는 브러시드 메탈 타원형 구 헤드
          const ovalHead = new THREE.Mesh(
            new THREE.SphereGeometry(0.37, 32, 24),
            new THREE.MeshStandardMaterial({
              color: '#cbd5e1',
              emissive: '#0f172a',
              emissiveIntensity: 0.2,
              metalness: 0.92,
              roughness: 0.16,
            })
          );
          ovalHead.scale.set(1.06, 0.66, 1.06);
          ovalHead.position.set(0, 0.11, 0);
          ovalHead.castShadow = true;
          ufoHeadGroup.add(ovalHead);

          const topCollar = new THREE.Mesh(
            new THREE.CylinderGeometry(0.11, 0.15, 0.12, 20),
            new THREE.MeshStandardMaterial({
              color: '#94a3b8',
              metalness: 0.94,
              roughness: 0.18,
            })
          );
          topCollar.position.set(0, 0.34, 0);
          ufoHeadGroup.add(topCollar);

          const equatorRing = new THREE.Mesh(
            new THREE.TorusGeometry(0.39, 0.018, 12, 32),
            new THREE.MeshStandardMaterial({
              color: isSeesawMachine ? '#f97316' : '#34d399',
              emissive: isSeesawMachine ? '#ea580c' : '#10b981',
              emissiveIntensity: 0.85,
              metalness: 0.6,
              roughness: 0.2,
            })
          );
          equatorRing.rotation.x = Math.PI / 2;
          equatorRing.position.set(0, 0.10, 0);
          ufoHeadGroup.add(equatorRing);

          const bottomHub = new THREE.Mesh(
            new THREE.CylinderGeometry(0.24, 0.19, 0.07, 20),
            new THREE.MeshStandardMaterial({
              color: '#475569',
              metalness: 0.9,
              roughness: 0.22,
            })
          );
          bottomHub.position.set(0, -0.05, 0);
          ufoHeadGroup.add(bottomHub);
        } else {
          const ufoTop = new THREE.Mesh(
            new THREE.CylinderGeometry(0.30, 0.469, 0.25, 24),
            new THREE.MeshStandardMaterial({
              color: '#10b981',
              emissive: '#059669',
              emissiveIntensity: 0.5,
              metalness: 0.65,
              roughness: 0.22,
            })
          );
          ufoTop.position.set(0, 0.10, 0);
          ufoTop.castShadow = true;
          ufoHeadGroup.add(ufoTop);

          const ufoRing = new THREE.Mesh(
            new THREE.TorusGeometry(0.438, 0.048, 12, 24),
            new THREE.MeshStandardMaterial({
              color: '#fbbf24',
              emissive: '#f59e0b',
              emissiveIntensity: 0.65,
            })
          );
          ufoRing.rotation.x = Math.PI / 2;
          ufoRing.position.set(0, -0.015, 0);
          ufoHeadGroup.add(ufoRing);
        }

        const debugLinesGeo = new THREE.BufferGeometry();
        const debugLinesMat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.8 });
        const debugLinesMesh = new THREE.LineSegments(debugLinesGeo, debugLinesMat);
        debugLinesMesh.visible = tuningRef.current.showColliders;
        scene.add(debugLinesMesh);

        const armMetalMat = isFourProngMachine
          ? new THREE.MeshStandardMaterial({ color: '#f1f5f9', metalness: 0.96, roughness: 0.12 })
          : new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.88, roughness: 0.18 });
        const armTipMat = new THREE.MeshStandardMaterial({ color: '#f97316', emissive: '#ea580c', emissiveIntensity: 0.3, roughness: 0.65 });
        const hingePinMat = new THREE.MeshStandardMaterial({ color: '#fbbf24', metalness: 0.9, roughness: 0.2 });

        const armAngles = isSeesawMachine
          ? {
              left: (3 * Math.PI) / 4, // 11시
              right: Math.PI / 4, // 1시
              back: (-3 * Math.PI) / 4, // 7시
              front: -Math.PI / 4, // 5시
            }
          : {
              left: Math.PI,
              right: 0,
              back: Math.PI / 2,
              front: -Math.PI / 2,
            };

        const buildArmVisual = (angleRad: number) => {
          const group = new THREE.Group();
          const inner = new THREE.Group();
          inner.rotation.y = angleRad;
          group.add(inner);

          const pin = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.12, 12), hingePinMat);
          pin.rotation.x = Math.PI / 2;
          inner.add(pin);

          for (const seg of scaledArmSegments) {
            const geo = new THREE.BoxGeometry(seg.half[0] * 2, seg.half[1] * 2, seg.half[2] * 2);
            const mesh = new THREE.Mesh(geo, seg.isTip ? armTipMat : armMetalMat);
            mesh.position.set(seg.pos[0], seg.pos[1], seg.pos[2]);
            mesh.rotation.z = seg.rotZ;
            mesh.castShadow = true;
            inner.add(mesh);
          }
          scene.add(group);
          return group;
        };

        const leftArmVisual = buildArmVisual(armAngles.left);
        const rightArmVisual = buildArmVisual(armAngles.right);
        const backArmVisual = isFourProngMachine ? buildArmVisual(armAngles.back) : null;
        const frontArmVisual = isFourProngMachine ? buildArmVisual(armAngles.front) : null;

        if (isMagnetMachine) {
          leftArmVisual.visible = false;
          rightArmVisual.visible = false;
          if (backArmVisual) backArmVisual.visible = false;
          if (frontArmVisual) frontArmVisual.visible = false;
        }

        const cableMesh = new THREE.Mesh(
          new THREE.CylinderGeometry(0.02, 0.02, 1, 8),
          new THREE.MeshStandardMaterial({ color: '#94a3b8', metalness: 0.85 })
        );
        scene.add(cableMesh);

        const aimRingMat = new THREE.MeshBasicMaterial({
          color: '#34d399',
          transparent: true,
          opacity: 0.85,
          side: THREE.DoubleSide,
        });
        const aimRing = new THREE.Mesh(new THREE.RingGeometry(0.14, 0.21, 24), aimRingMat);
        aimRing.rotation.x = -Math.PI / 2;
        aimRing.renderOrder = 5;
        scene.add(aimRing);

        const aimBeamMat = new THREE.MeshBasicMaterial({
          color: '#34d399',
          transparent: true,
          opacity: 0.32,
        });
        const aimBeam = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.01, 1.7, 8), aimBeamMat);
        scene.add(aimBeam);

        const aimRaycaster = new THREE.Raycaster();
        aimRaycaster.camera = camera;
        const aimRayOrigin = new THREE.Vector3();
        const aimRayDown = new THREE.Vector3(0, -1, 0);
        const plushRaycastMeshes: THREE.Object3D[] = [];
        const seesawAimMeshes: THREE.Object3D[] = [];
        const magnetBallAimMeshes: THREE.Object3D[] = [];
        const updateAimLaser = (ax: number, headY: number, az: number) => {
          let aimBaseY = GACHA_PHYSICS.BAR_Y + 0.12;
          let hitPlush = false;
          let hitTrapBall = false;
          if (isFourProngMachine) {
            plushRaycastMeshes.length = 0;
            for (const ent of prizeEntities.values()) {
              ent.mesh.updateMatrixWorld(true);
              plushRaycastMeshes.push(ent.mesh);
            }
            if (isSeesawMachine) {
              for (const m of seesawAimMeshes) {
                m.updateMatrixWorld(true);
                plushRaycastMeshes.push(m);
              }
            }
            aimRayOrigin.set(ax, headY, az);
            aimRaycaster.set(aimRayOrigin, aimRayDown);
            const hits = aimRaycaster.intersectObjects(plushRaycastMeshes, true);
            if (hits.length > 0) {
              aimBaseY = hits[0].point.y + 0.015;
              hitPlush = true;
            } else if (isMagnetMachine && magnetBallAimMeshes.length > 0) {
              for (const bm of magnetBallAimMeshes) bm.updateMatrixWorld(true);
              const ballHits = aimRaycaster.intersectObjects(magnetBallAimMeshes, true);
              if (ballHits.length > 0) {
                aimBaseY = ballHits[0].point.y + 0.015;
                hitTrapBall = true;
              }
            }
            if (!hitPlush && !hitTrapBall) {
              if (isPusherMachine) {
                if (ax < PUSHER_BARRICADE_X && az > PUSHER_DECK_FRONT_Z) {
                  aimBaseY = -1.38;
                } else if (ax < PUSHER_BARRICADE_X) {
                  aimBaseY = PUSHER_DECK_Y + 0.025;
                } else {
                  aimBaseY = PLUSH_FLOOR_Y + 0.025;
                }
              } else if (ax < -0.438 && az > 0.252) {
                aimBaseY = -1.38;
              } else {
                aimBaseY = PLUSH_FLOOR_Y + 0.025;
              }
            }
          }
          const laserHex = hitTrapBall ? '#fb7185' : hitPlush ? '#facc15' : '#34d399';
          aimRingMat.color.set(laserHex);
          aimBeamMat.color.set(laserHex);
          aimRing.position.set(ax, aimBaseY, az);
          const beamH = Math.max(0.05, headY - aimBaseY);
          aimBeam.scale.y = beamH / 1.7;
          aimBeam.position.set(ax, aimBaseY + beamH / 2, az);
        };

        // Rapier3D World (120Hz)
        const world = new Rapier.World({ x: 0, y: -9.81, z: 0 });
        world.timestep = 1 / 120;
        world.numSolverIterations = 12;
        worldRef = world;

        const envBody = world.createRigidBody(Rapier.RigidBodyDesc.fixed());
        const barBody = world.createRigidBody(Rapier.RigidBodyDesc.fixed());
        const redBarColliderEntries: Array<{ col: RAPIER.Collider; sign: -1 | 1 }> = [];
        const redRingColliders: RAPIER.Collider[] = [];
        const redRingColliderEntries: Array<{ col: RAPIER.Collider; x: number; sign: -1 | 1 }> = [];

        const qBar = { x: 0, y: 0, z: Math.SQRT1_2, w: Math.SQRT1_2 };
        allBarSpecs.forEach(({ y: by, z: bz, isOuter, sign }) => {
          const barCol = world.createCollider(
            Rapier.ColliderDesc.cylinder(GACHA_PHYSICS.BAR_LENGTH / 2, GACHA_PHYSICS.BAR_RADIUS)
              .setTranslation(0, by, bz)
              .setRotation(qBar)
              .setFriction(isOuter ? 0.34 : 0.28)
              .setRestitution(0)
              .setCollisionGroups(makeGroup(G_BAR, G_PRIZE)),
            barBody
          );
          if (!isOuter) redBarColliderEntries.push({ col: barCol, sign });

          for (const rx of ringXPositions) {
            const col = world.createCollider(
              Rapier.ColliderDesc.cylinder(0.022, GACHA_PHYSICS.BAR_RADIUS + 0.006)
                .setTranslation(rx, by, bz)
                .setRotation(qBar)
                .setFriction(isOuter ? 0.55 : tuningRef.current.barRingFriction)
                .setRestitution(0)
                .setCollisionGroups(makeGroup(G_BAR, G_PRIZE)),
              barBody
            );
            if (!isOuter) {
              redRingColliders.push(col);
              redRingColliderEntries.push({ col, x: rx, sign });
            }
          }
        });

        if (isPlushMachine) {
          // 3D 인형가챠 바닥판과 ㄱ자 외벽은 상품뿐 아니라 크레인 집게/헤드와도 충돌시켜 바닥 관통 원천 차단
          const plushStageGroup = makeGroup(G_BAR, G_PRIZE | G_ARM | G_HEAD);
          for (const s of plushFloorSlabs) {
            world.createCollider(
              Rapier.ColliderDesc.cuboid(s.w / 2, s.h / 2, s.d / 2)
                .setTranslation(s.cx, s.cy, s.cz)
                .setFriction(0.55)
                .setRestitution(0)
                .setCollisionGroups(plushStageGroup),
              barBody
            );
          }
          for (const g of plushChuteGuards) {
            world.createCollider(
              Rapier.ColliderDesc.cuboid(g.w / 2, g.h / 2, g.d / 2)
                .setTranslation(g.cx, g.cy, g.cz)
                .setFriction(0.22)
                .setRestitution(0)
                .setCollisionGroups(plushStageGroup),
              barBody
            );
          }
        }

        // #20 아스카(시소): 시소 지렛대 + 뒤쪽 쇳덩이 선반 + 고리 달린 쇳덩이 5개
        const SEESAW_PIVOT_X = 0.66;
        const SEESAW_PIVOT_Z = 0.36;
        const SEESAW_PIVOT_Y = PLUSH_FLOOR_Y + 0.36;
        const SEESAW_REST_ANGLE = -0.14;
        const SEESAW_SHELF_Y = PLUSH_FLOOR_Y + 0.56;
        const SEESAW_DROP_X = 0.00;
        const SEESAW_DROP_Z = SEESAW_PIVOT_Z;
        let seesawPlankBody: RAPIER.RigidBody | null = null;
        let seesawPlankMesh: THREE.Group | null = null;
        const seesawWeights: Array<{ body: RAPIER.RigidBody; mesh: THREE.Group; home: [number, number, number]; colliders: RAPIER.Collider[]; consumed: boolean }> = [];
        let hookedSeesawWeight: RAPIER.RigidBody | null = null;
        let hookedSeesawPrize: PrizeEntity | null = null;
        let seesawDropToLaunch = false;
        let seesawCarryGoal: [number, number] = [0, 0];
        let seesawPlacingOnLaunch = false;
        let seesawLaunchCooldown = 0;
        const seesawDropHitWeights = new Set<number>();

        const isWeightInDropZone = (wp: { x: number; y: number; z: number }) =>
          wp.x >= SEESAW_PIVOT_X - 1.12 &&
          wp.x <= SEESAW_PIVOT_X - 0.10 &&
          Math.abs(wp.z - SEESAW_PIVOT_Z) < 0.60 &&
          wp.y > PLUSH_FLOOR_Y + 0.10 &&
          wp.y < PLUSH_FLOOR_Y + 0.95;

        const syncSeesawWeightsState = (usedIndices?: number[], resetAllNonConsumed = true) => {
          const usedSet = new Set(usedIndices ?? seesawUsedWeightsRef.current ?? []);
          const wColGroup = makeGroup(G_PRIZE, G_PRIZE | G_BAR | G_ARM | G_HEAD);
          for (let wi = 0; wi < seesawWeights.length; wi++) {
            const w = seesawWeights[wi];
            const wasConsumed = w.consumed;
            w.consumed = usedSet.has(wi);
            if (w.consumed) {
              w.mesh.visible = false;
              w.colliders.forEach((c) => c.setCollisionGroups(0));
              w.body.setTranslation({ x: 0, y: -12 - wi * 2, z: 0 }, true);
              w.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
              w.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
            } else {
              w.mesh.visible = true;
              w.colliders.forEach((c) => c.setCollisionGroups(wColGroup));
              if (resetAllNonConsumed || wasConsumed) {
                w.body.setTranslation({ x: w.home[0], y: w.home[1], z: w.home[2] }, true);
                w.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
                w.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
                w.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
                w.mesh.position.set(w.home[0], w.home[1], w.home[2]);
                w.mesh.quaternion.set(0, 0, 0, 1);
              }
            }
          }
        };

        const resetSeesawState = (syncFromProp = true) => {
          hookedSeesawWeight = null;
          hookedSeesawPrize = null;
          seesawDropToLaunch = false;
          seesawPlacingOnLaunch = false;
          seesawDropHitWeights.clear();
          setSeesawHoldingPrize(false);
          setSeesawLaunchQueued(false);
          if (seesawPlankBody) {
            const halfAng = SEESAW_REST_ANGLE / 2;
            seesawPlankBody.setTranslation({ x: SEESAW_PIVOT_X, y: SEESAW_PIVOT_Y, z: SEESAW_PIVOT_Z }, true);
            seesawPlankBody.setRotation({ x: 0, y: 0, z: Math.sin(halfAng), w: Math.cos(halfAng) }, true);
            seesawPlankBody.setLinvel({ x: 0, y: 0, z: 0 }, true);
            seesawPlankBody.setAngvel({ x: 0, y: 0, z: 0 }, true);
          }
          const activeUsed = syncFromProp
            ? seesawUsedWeightsRef.current
            : seesawWeights.map((w, i) => (w.consumed ? i : -1)).filter((i) => i >= 0);
          syncSeesawWeightsState(activeUsed, true);
        };

        if (isSeesawMachine) {
          const propGroup = makeGroup(G_BAR, G_PRIZE | G_ARM | G_HEAD);
          const pivotX = SEESAW_PIVOT_X;
          const pivotZ = SEESAW_PIVOT_Z;
          const fulcrumH = 0.32;
          const fulcrumY = PLUSH_FLOOR_Y + fulcrumH / 2;
          world.createCollider(
            Rapier.ColliderDesc.cuboid(0.10, fulcrumH / 2, 0.44)
              .setTranslation(pivotX, fulcrumY, pivotZ)
              .setFriction(0.4)
              .setCollisionGroups(propGroup),
            barBody
          );
          // 삼각 프리즘 받침대 + 은색 축 + 바닥 베이스플레이트
          const fulcrumGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.96, 3);
          fulcrumGeo.rotateX(Math.PI / 2);
          const fulcrumMesh = new THREE.Mesh(
            fulcrumGeo,
            new THREE.MeshStandardMaterial({ color: '#dc2626', emissive: '#7f1d1d', emissiveIntensity: 0.22, metalness: 0.48, roughness: 0.34 })
          );
          fulcrumMesh.position.set(pivotX, PLUSH_FLOOR_Y + 0.16, pivotZ);
          fulcrumMesh.scale.set(0.75, 1.08, 1);
          fulcrumMesh.castShadow = true;
          cabinetGroup.add(fulcrumMesh);

          const axleMesh = new THREE.Mesh(
            new THREE.CylinderGeometry(0.045, 0.045, 1.02, 16),
            new THREE.MeshStandardMaterial({ color: '#e2e8f0', metalness: 0.92, roughness: 0.18 })
          );
          axleMesh.rotation.x = Math.PI / 2;
          axleMesh.position.set(pivotX, SEESAW_PIVOT_Y - 0.04, pivotZ);
          cabinetGroup.add(axleMesh);

          // 오른쪽 발사대 아래 고무 받침대 (기본 자세를 오른쪽 아래로 유지 -> 왼쪽 DROP 존이 위로 들려 있음)
          world.createCollider(
            Rapier.ColliderDesc.cuboid(0.14, 0.07, 0.42)
              .setTranslation(1.42, PLUSH_FLOOR_Y + 0.07, pivotZ)
              .setFriction(0.6)
              .setRestitution(0.05)
              .setCollisionGroups(propGroup),
            barBody
          );
          const bumperMesh = new THREE.Mesh(
            new THREE.BoxGeometry(0.28, 0.14, 0.84),
            new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.35, roughness: 0.7 })
          );
          bumperMesh.position.set(1.42, PLUSH_FLOOR_Y + 0.07, pivotZ);
          cabinetGroup.add(bumperMesh);

          const halfRest = SEESAW_REST_ANGLE / 2;
          seesawPlankBody = world.createRigidBody(
            Rapier.RigidBodyDesc.dynamic()
              .setTranslation(pivotX, SEESAW_PIVOT_Y, pivotZ)
              .setRotation({ x: 0, y: 0, z: Math.sin(halfRest), w: Math.cos(halfRest) })
              .setLinearDamping(0.35)
              .setAngularDamping(0.55)
              .setCanSleep(false)
          );
          const plankGroup = makeGroup(G_PRIZE, G_PRIZE | G_BAR | G_ARM | G_HEAD);
          world.createCollider(
            Rapier.ColliderDesc.cuboid(0.98, 0.04, 0.48)
              .setMass(1.6)
              .setFriction(0.50)
              .setRestitution(0.15)
              .setCollisionGroups(plankGroup),
            seesawPlankBody
          );
          // 시소 오른쪽 끝 얕은 거치 턱(stopper) + 앞/뒤 낮은 가이드 레일 (아스카 피규어 미끄러짐 방지)
          world.createCollider(
            Rapier.ColliderDesc.cuboid(0.025, 0.055, 0.47)
              .setTranslation(0.955, 0.085, 0)
              .setMass(0.1)
              .setFriction(0.5)
              .setCollisionGroups(plankGroup),
            seesawPlankBody
          );
          [-0.455, 0.455].forEach((rz) => {
            world.createCollider(
              Rapier.ColliderDesc.cuboid(0.46, 0.035, 0.022)
                .setTranslation(0.49, 0.065, rz)
                .setMass(0.05)
                .setFriction(0.35)
                .setCollisionGroups(plankGroup),
              seesawPlankBody!
            );
          });

          const plankJointData = Rapier.JointData.revolute(
            { x: pivotX, y: SEESAW_PIVOT_Y - 0.04, z: pivotZ },
            { x: 0, y: -0.04, z: 0 },
            { x: 0, y: 0, z: 1 }
          );
          plankJointData.limitsEnabled = true;
          plankJointData.limits = [-0.16, 0.48];
          world.createImpulseJoint(plankJointData, barBody, seesawPlankBody, true);

          seesawPlankMesh = new THREE.Group();
          seesawPlankMesh.position.set(pivotX, SEESAW_PIVOT_Y, pivotZ);
          seesawPlankMesh.rotation.z = SEESAW_REST_ANGLE;
          const plankTopTex = createSeesawPlankTexture();
          const plankSideMat = new THREE.MeshStandardMaterial({ color: '#f97316', emissive: '#7c2d12', emissiveIntensity: 0.2, metalness: 0.45, roughness: 0.35 });
          const plankTopMat = new THREE.MeshStandardMaterial({ map: plankTopTex, roughness: 0.32, metalness: 0.18 });
          const plankBoard = new THREE.Mesh(
            new THREE.BoxGeometry(1.96, 0.08, 0.96),
            [plankSideMat, plankSideMat, plankTopMat, plankSideMat, plankSideMat, plankSideMat]
          );
          plankBoard.castShadow = true;
          plankBoard.receiveShadow = true;
          seesawPlankMesh.add(plankBoard);

          const stopperMat = new THREE.MeshStandardMaterial({ color: '#ef4444', emissive: '#991b1b', emissiveIntensity: 0.3, metalness: 0.5, roughness: 0.35 });
          const stopperMesh = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.11, 0.94), stopperMat);
          stopperMesh.position.set(0.955, 0.085, 0);
          seesawPlankMesh.add(stopperMesh);
          [-0.455, 0.455].forEach((rz) => {
            const rail = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.07, 0.044), stopperMat);
            rail.position.set(0.49, 0.065, rz);
            seesawPlankMesh!.add(rail);
          });
          scene.add(seesawPlankMesh);

          // 뒤쪽 선반 (높이 상향: PLUSH_FLOOR_Y + 0.56) + 철제 기둥 + 안내 라벨
          const shelfY = SEESAW_SHELF_Y;
          world.createCollider(
            Rapier.ColliderDesc.cuboid(1.05, 0.04, 0.34)
              .setTranslation(0.45, shelfY, -1.12)
              .setFriction(0.55)
              .setCollisionGroups(propGroup),
            barBody
          );
          const shelfMesh = new THREE.Mesh(
            new THREE.BoxGeometry(2.10, 0.08, 0.68),
            new THREE.MeshStandardMaterial({ color: '#475569', metalness: 0.6, roughness: 0.35 })
          );
          shelfMesh.position.set(0.45, shelfY, -1.12);
          shelfMesh.receiveShadow = true;
          cabinetGroup.add(shelfMesh);

          const shelfTrim = new THREE.Mesh(
            new THREE.BoxGeometry(2.12, 0.045, 0.04),
            new THREE.MeshStandardMaterial({ color: '#facc15', emissive: '#ca8a04', emissiveIntensity: 0.45 })
          );
          shelfTrim.position.set(0.45, shelfY + 0.025, -0.78);
          cabinetGroup.add(shelfTrim);

          [-0.45, 1.35].forEach((lx) => {
            const leg = new THREE.Mesh(
              new THREE.BoxGeometry(0.09, shelfY - PLUSH_FLOOR_Y, 0.56),
              new THREE.MeshStandardMaterial({ color: '#334155', metalness: 0.7, roughness: 0.35 })
            );
            leg.position.set(lx, PLUSH_FLOOR_Y + (shelfY - PLUSH_FLOOR_Y) / 2, -1.12);
            cabinetGroup.add(leg);
          });

          const weightMat = new THREE.MeshStandardMaterial({ color: '#1e293b', metalness: 0.88, roughness: 0.24 });
          const ringHandleMat = new THREE.MeshStandardMaterial({ color: '#facc15', emissive: '#ca8a04', emissiveIntensity: 0.38, metalness: 0.75, roughness: 0.22 });
          const weightBodyGeo = new THREE.CylinderGeometry(0.17, 0.19, 0.24, 18);
          const weightCollarGeo = new THREE.CylinderGeometry(0.195, 0.195, 0.06, 18);
          const weightRingGeo = new THREE.TorusGeometry(0.105, 0.028, 10, 20);
          // 집게가 옆 쇳덩이에 걸리지 않도록 충분한 간격(0.80)으로 3개 배치
          for (let wi = 0; wi < 3; wi++) {
            const wx = -0.35 + wi * 0.80;
            const wy = shelfY + 0.17;
            const wz = -1.12;
            const wb = world.createRigidBody(
              Rapier.RigidBodyDesc.dynamic()
                .setTranslation(wx, wy, wz)
                .setLinearDamping(0.4)
                .setAngularDamping(0.8)
                .setCanSleep(false)
            );
            const wColGroup = makeGroup(G_PRIZE, G_PRIZE | G_BAR | G_ARM | G_HEAD);
            const c1 = world.createCollider(
              Rapier.ColliderDesc.cylinder(0.14, 0.165)
                .setMass(2.6)
                .setFriction(0.75)
                .setRestitution(0.06)
                .setCollisionGroups(wColGroup),
              wb
            );
            // 상단 플랜지 칼라(집게가 걸리기 쉬운 턱)
            const c2 = world.createCollider(
              Rapier.ColliderDesc.cylinder(0.035, 0.20)
                .setTranslation(0, 0.11, 0)
                .setMass(0.25)
                .setFriction(0.85)
                .setCollisionGroups(wColGroup),
              wb
            );
            const wg = new THREE.Group();
            wg.position.set(wx, wy, wz);
            const wBase = new THREE.Mesh(weightBodyGeo, weightMat);
            wBase.castShadow = true;
            wg.add(wBase);
            const wCollar = new THREE.Mesh(weightCollarGeo, ringHandleMat);
            wCollar.position.y = 0.09;
            wg.add(wCollar);
            const wRing = new THREE.Mesh(weightRingGeo, ringHandleMat);
            wRing.position.y = 0.20;
            wg.add(wRing);
            scene.add(wg);
            seesawWeights.push({ body: wb, mesh: wg, home: [wx, wy, wz], colliders: [c1, c2], consumed: false });
            seesawAimMeshes.push(wg);
          }
          syncSeesawWeightsState(seesawUsedWeightsRef.current, true);
        }

        // #21 오리히메(자석): 바닥 쇠구슬 함정 10개 (5개 오리히메 자석 주변에 각각 2개씩 밀착 배치)
        const magnetBalls: Array<{ body: RAPIER.RigidBody; mesh: THREE.Mesh; mass: number; home: [number, number, number]; collider: RAPIER.Collider; cleared: boolean }> = [];
        let magnetOverloadTimer = 0;
        let magnetOverloadDropped = false;
        const magnetBallColGroup = makeGroup(G_PRIZE, G_PRIZE | G_BAR | G_ARM | G_HEAD);

        const isBallInChute = (p: { x: number; y: number; z: number }) =>
          (p.y < -0.10 && p.x < -0.32 && p.z > 0.15) || p.y < -0.30;

        const computeMagnetBallCoords = (currentBoxes: GachaBoxItem[]): Array<[number, number]> => {
          const by = PLUSH_FLOOR_Y + 0.14;
          void by;
          const result: Array<[number, number]> = [];
          const blockCenters = currentBoxes
            .filter((it) => it && Array.isArray(it.position))
            .map((it) => [Number(it.position[0]) || 0, Number(it.position[2]) || 0] as [number, number]);

          const isValidBallPos = (bx: number, bz: number) => {
            if (bx < -1.42 || bx > 1.42 || bz < -1.30 || bz > 1.32) return false;
            if (bx < -0.22 && bz > 0.04) return false; // DROP 슈트 회피
            for (const [ox, oz] of blockCenters) {
              if (Math.hypot(bx - ox, bz - oz) < 0.40) return false;
            }
            for (const [ex, ez] of result) {
              if (Math.hypot(bx - ex, bz - ez) < 0.30) return false;
            }
            return true;
          };

          // 각 오리히메 자석 블록 주변에 쇠구슬 2개씩 배치
          blockCenters.forEach(([ox, oz], idx) => {
            const baseSeed = Math.abs(Math.round(ox * 1000) * 31 + Math.round(oz * 1000) * 17 + idx * 13);
            let placedForBlock = 0;
            for (let step = 0; step < 32 && placedForBlock < 2; step++) {
              const ang = ((baseSeed % 360) * Math.PI) / 180 + placedForBlock * Math.PI * 0.85 + step * 0.42;
              const rad = 0.43 + (step % 3) * 0.06;
              const candX = Number((ox + Math.cos(ang) * rad).toFixed(3));
              const candZ = Number((oz + Math.sin(ang) * rad).toFixed(3));
              if (isValidBallPos(candX, candZ)) {
                result.push([candX, candZ]);
                placedForBlock++;
              }
            }
          });

          // 부족분은 랜덤 빈 바닥 공간에 보충 (총 10개 유지)
          let fallbackTries = 0;
          while (result.length < 10 && fallbackTries < 200) {
            fallbackTries++;
            const hash = Math.sin(fallbackTries * 12.9898 + (blockCenters[0]?.[0] ?? 0.5) * 78.233) * 43758.5453;
            const u = hash - Math.floor(hash);
            const hash2 = Math.sin(fallbackTries * 93.989 + (blockCenters[0]?.[1] ?? 0.5) * 41.123) * 29381.123;
            const v = hash2 - Math.floor(hash2);
            const candX = Number((-1.32 + u * 2.64).toFixed(3));
            const candZ = Number((-1.22 + v * 2.48).toFixed(3));
            if (isValidBallPos(candX, candZ)) {
              result.push([candX, candZ]);
            }
          }
          return result;
        };

        const syncMagnetBallsState = (clearedIndices?: number[], resetUnCleared = false) => {
          const prevClearedCount = magnetBalls.filter((b) => b.cleared).length;
          const nextSet = new Set(clearedIndices ?? clearedMagnetBallsRef.current ?? []);
          const isRefillReset = resetUnCleared || (prevClearedCount > 0 && nextSet.size === 0);
          if (isRefillReset && magnetBalls.length > 0 && itemsRef.current.length > 0) {
            const refreshedCoords = computeMagnetBallCoords(itemsRef.current);
            for (let bi = 0; bi < magnetBalls.length && bi < refreshedCoords.length; bi++) {
              magnetBalls[bi].home = [refreshedCoords[bi][0], PLUSH_FLOOR_Y + 0.14, refreshedCoords[bi][1]];
            }
          }
          for (let bi = 0; bi < magnetBalls.length; bi++) {
            const b = magnetBalls[bi];
            const wasCleared = b.cleared;
            if (clearedIndices !== undefined) {
              b.cleared = nextSet.has(bi);
            }
            if (b.cleared) {
              b.mesh.visible = false;
              b.collider.setCollisionGroups(0);
              b.body.setTranslation({ x: 0, y: -14 - bi * 2, z: 0 }, true);
              b.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
              b.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
            } else {
              b.mesh.visible = true;
              b.collider.setCollisionGroups(magnetBallColGroup);
              const p = b.body.translation();
              if (isRefillReset || wasCleared || p.y < -0.5) {
                b.body.setTranslation({ x: b.home[0], y: b.home[1], z: b.home[2] }, true);
                b.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
                b.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
                b.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
                b.mesh.position.set(b.home[0], b.home[1], b.home[2]);
                b.mesh.quaternion.set(0, 0, 0, 1);
              }
            }
          }
        };

        if (isMagnetMachine) {
          const ballGeo = new THREE.SphereGeometry(0.135, 20, 16);
          const ballMat = new THREE.MeshStandardMaterial({ color: '#475569', metalness: 0.96, roughness: 0.12 });
          const ballCoords = computeMagnetBallCoords(itemsRef.current);
          for (const [bx, bz] of ballCoords) {
            const by = PLUSH_FLOOR_Y + 0.14;
            const bb = world.createRigidBody(
              Rapier.RigidBodyDesc.dynamic()
                .setTranslation(bx, by, bz)
                .setLinearDamping(0.45)
                .setAngularDamping(0.5)
                .setCanSleep(false)
            );
            const bCol = world.createCollider(
              Rapier.ColliderDesc.ball(0.135)
                .setMass(0.38)
                .setFriction(0.4)
                .setRestitution(0.15)
                .setCollisionGroups(magnetBallColGroup),
              bb
            );
            const bm = new THREE.Mesh(ballGeo, ballMat);
            bm.position.set(bx, by, bz);
            bm.castShadow = true;
            scene.add(bm);
            magnetBalls.push({ body: bb, mesh: bm, mass: 0.38, home: [bx, by, bz], collider: bCol, cleared: false });
            magnetBallAimMeshes.push(bm);
          }
          syncMagnetBallsState(clearedMagnetBallsRef.current, true);
        }

        let pusherBody: RAPIER.RigidBody | null = null;
        if (isPusherMachine) {
          const pusherStageGroup = makeGroup(G_BAR, G_PRIZE | G_ARM | G_HEAD);
          for (const s of pusherFloorSlabs) {
            world.createCollider(
              Rapier.ColliderDesc.cuboid(s.w / 2, s.h / 2, s.d / 2)
                .setTranslation(s.cx, s.cy, s.cz)
                .setFriction(s.friction)
                .setRestitution(0)
                .setCollisionGroups(pusherStageGroup),
              barBody
            );
          }
          for (const g of pusherBarricadeGuards) {
            world.createCollider(
              Rapier.ColliderDesc.cuboid(g.w / 2, g.h / 2, g.d / 2)
                .setTranslation(g.cx, g.cy, g.cz)
                .setFriction(0.20)
                .setRestitution(0)
                .setCollisionGroups(pusherStageGroup),
              barBody
            );
          }
          pusherBody = world.createRigidBody(
            Rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(-1.10, pusherSliderCenterY, PUSHER_SLIDER_Z_BACK)
          );
          world.createCollider(
            Rapier.ColliderDesc.cuboid(PUSHER_SLIDER_WIDTH / 2, PUSHER_SLIDER_HEIGHT / 2, PUSHER_SLIDER_DEPTH / 2)
              .setFriction(0.32)
              .setRestitution(0.02)
              .setCollisionGroups(pusherStageGroup),
            pusherBody
          );
        }

        [-GACHA_PHYSICS.CABINET_HALF_X - 0.1, GACHA_PHYSICS.CABINET_HALF_X + 0.1].forEach((wx) => {
          world.createCollider(
            Rapier.ColliderDesc.cuboid(0.1, 2.5, 2.3)
              .setTranslation(wx, 1.2, 0)
              .setFriction(0.25)
              .setRestitution(0)
              .setCollisionGroups(makeGroup(G_ENV, G_PRIZE)),
            envBody
          );
        });

        if (isFourProngMachine) {
          [-1.92, 1.92].forEach((wz) => {
            world.createCollider(
              Rapier.ColliderDesc.cuboid(GACHA_PHYSICS.CABINET_HALF_X + 0.12, 1.55, 0.08)
                .setTranslation(0, 1.35, wz)
                .setFriction(0.22)
                .setRestitution(0)
                .setCollisionGroups(makeGroup(G_ENV, G_PRIZE)),
              envBody
            );
          });
        } else {
          const qFront = new THREE.Quaternion().setFromEuler(new THREE.Euler(-0.72, 0, 0));
          world.createCollider(
            Rapier.ColliderDesc.cuboid(GACHA_PHYSICS.BAR_LENGTH / 2, 0.03, 0.42)
              .setTranslation(0, 1.24, 1.86)
              .setRotation({ x: qFront.x, y: qFront.y, z: qFront.z, w: qFront.w })
              .setFriction(0.22)
              .setRestitution(0)
              .setCollisionGroups(makeGroup(G_ENV, G_PRIZE)),
            envBody
          );

          const qBack = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.72, 0, 0));
          world.createCollider(
            Rapier.ColliderDesc.cuboid(GACHA_PHYSICS.BAR_LENGTH / 2, 0.03, 0.42)
              .setTranslation(0, 1.24, -1.86)
              .setRotation({ x: qBack.x, y: qBack.y, z: qBack.z, w: qBack.w })
              .setFriction(0.22)
              .setRestitution(0)
              .setCollisionGroups(makeGroup(G_ENV, G_PRIZE)),
            envBody
          );
        }

        world.createCollider(
          Rapier.ColliderDesc.cuboid(2.2, 0.1, 2.3)
            .setTranslation(0, -1.55, 0)
            .setFriction(0.55)
            .setRestitution(0.05)
            .setCollisionGroups(makeGroup(G_ENV, G_PRIZE)),
          envBody
        );

        // Articulated Crane Chain (Prismatic Y -> Gimbal X/Z -> 2× or 4× Revolute Claw Arms)
        const homeX = isPusherMachine
          ? PUSHER_DROP_HOME_X
          : isPlushMachine
          ? PLUSH_CHUTE_HOME_X
          : GACHA_PHYSICS.CLAW_HOME_X;
        const homeY = isFourProngMachine ? effectiveLiftY : GACHA_PHYSICS.CLAW_HOME_Y;
        const homeZ = isPusherMachine
          ? PUSHER_DROP_HOME_Z
          : isPlushMachine
          ? PLUSH_CHUTE_HOME_Z
          : GACHA_PHYSICS.CLAW_HOME_Z;

        const gantryBody = world.createRigidBody(
          Rapier.RigidBodyDesc.kinematicPositionBased().setTranslation(homeX, homeY, homeZ)
        );
        const carrierBody = world.createRigidBody(
          Rapier.RigidBodyDesc.dynamic()
            .setTranslation(homeX, homeY + 0.18, homeZ)
            .setLinearDamping(0.8)
            .setAngularDamping(2.5)
            .setCanSleep(false)
        );
        world.createCollider(
          Rapier.ColliderDesc.cuboid(0.05, 0.04, 0.05).setMass(0.35).setCollisionGroups(makeGroup(G_HEAD, 0)),
          carrierBody
        );

        const gimbalBody = world.createRigidBody(
          Rapier.RigidBodyDesc.dynamic()
            .setTranslation(homeX, homeY + 0.18, homeZ)
            .setLinearDamping(0.5)
            .setAngularDamping(1.2)
            .setCanSleep(false)
        );
        world.createCollider(
          Rapier.ColliderDesc.cuboid(0.04, 0.04, 0.04).setMass(0.25).setCollisionGroups(makeGroup(G_HEAD, 0)),
          gimbalBody
        );

        const headBody = world.createRigidBody(
          Rapier.RigidBodyDesc.dynamic()
            .setTranslation(homeX, homeY, homeZ)
            .setLinearDamping(0.5)
            .setAngularDamping(1.2)
            .setCcdEnabled(true)
            .setCanSleep(false)
        );
        world.createCollider(
          Rapier.ColliderDesc.cylinder(0.125 * headScale, 0.36 * headScale)
            .setMass(1.25)
            .setFriction(0.55)
            .setRestitution(0)
            .setCollisionGroups(makeGroup(G_HEAD, isFourProngMachine ? G_PRIZE | G_BAR : G_PRIZE)),
          headBody
        );

        const winchData = Rapier.JointData.prismatic({ x: 0, y: 0.18, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 0, y: 1, z: 0 });
        winchData.limitsEnabled = true;
        winchData.limits = isFourProngMachine ? [-3.05, 0.22] : [-2.55, 0.18];
        const winchJoint = world.createImpulseJoint(winchData, gantryBody, carrierBody, true) as RAPIER.PrismaticImpulseJoint;
        winchJoint.configureMotorModel(Rapier.MotorModel.ForceBased);
        winchJoint.configureMotorPosition(0, 320, 48);

        const swayXData = Rapier.JointData.revolute({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 });
        swayXData.limitsEnabled = true;
        swayXData.limits = [-0.26, 0.26];
        const swayXJoint = world.createImpulseJoint(swayXData, carrierBody, gimbalBody, true) as RAPIER.RevoluteImpulseJoint;
        swayXJoint.configureMotorModel(Rapier.MotorModel.ForceBased);
        swayXJoint.configureMotorPosition(0, 26, 7);

        const swayZData = Rapier.JointData.revolute({ x: 0, y: 0, z: 0 }, { x: 0, y: 0.18, z: 0 }, { x: 0, y: 0, z: 1 });
        swayZData.limitsEnabled = true;
        swayZData.limits = [-0.34, 0.34];
        const swayZJoint = world.createImpulseJoint(swayZData, gimbalBody, headBody, true) as RAPIER.RevoluteImpulseJoint;
        swayZJoint.configureMotorModel(Rapier.MotorModel.ForceBased);
        swayZJoint.configureMotorPosition(0, 24, 6.5);

        const armColliders: RAPIER.Collider[] = [];
        const qArmYawHelper = new THREE.Quaternion();
        const qSegRotHelper = new THREE.Quaternion();
        const yAxisHelper = new THREE.Vector3(0, 1, 0);
        const zAxisHelper = new THREE.Vector3(0, 0, 1);

        const createClawArm = (angleRad: number) => {
          const cosA = Math.cos(angleRad);
          const sinA = Math.sin(angleRad);
          const pivOffX = armPivotX * cosA;
          const pivOffZ = -armPivotX * sinA;
          const px = homeX + pivOffX;
          const pz = homeZ + pivOffZ;
          const armBody = world.createRigidBody(
            Rapier.RigidBodyDesc.dynamic()
              .setTranslation(px, homeY - 0.02, pz)
              .setLinearDamping(0.25)
              .setAngularDamping(0.45)
              .setCcdEnabled(true)
              .setCanSleep(false)
          );
          qArmYawHelper.setFromAxisAngle(yAxisHelper, angleRad);
          for (const seg of scaledArmSegments) {
            const sx = seg.pos[0] * cosA + seg.pos[2] * sinA;
            const sz = -seg.pos[0] * sinA + seg.pos[2] * cosA;
            qSegRotHelper.setFromAxisAngle(zAxisHelper, seg.rotZ);
            const qCol = qArmYawHelper.clone().multiply(qSegRotHelper);
            const desc = Rapier.ColliderDesc.cuboid(seg.half[0], seg.half[1], seg.half[2])
              .setTranslation(sx, seg.pos[1], sz)
              .setRotation({ x: qCol.x, y: qCol.y, z: qCol.z, w: qCol.w });
            const col = world.createCollider(
              desc
                .setMass(seg.mass)
                .setFriction(tuningRef.current.clawTipFriction)
                .setRestitution(0)
                .setCollisionGroups(isMagnetMachine ? 0 : makeGroup(G_ARM, isFourProngMachine ? G_PRIZE | G_BAR : G_PRIZE)),
              armBody
            );
            armColliders.push(col);
          }

          const anchor1 = { x: pivOffX, y: -0.02, z: pivOffZ };
          const hingeAxis = { x: sinA, y: 0, z: cosA };
          const openSign = 1;
          const jData = Rapier.JointData.revolute(anchor1, { x: 0, y: 0, z: 0 }, hingeAxis);
          jData.limitsEnabled = true;
          jData.limits = [-0.10, 1.18];
          const joint = world.createImpulseJoint(jData, headBody, armBody, true) as RAPIER.RevoluteImpulseJoint;
          joint.configureMotorModel(Rapier.MotorModel.ForceBased);
          joint.configureMotorPosition(openSign * CLAW_OPEN_ANGLE, 150, 22);
          return { body: armBody, joint, openSign, pivotOffset: [pivOffX, -0.02, pivOffZ] as [number, number, number] };
        };

        const leftArm = createClawArm(armAngles.left);
        const rightArm = createClawArm(armAngles.right);
        const backArm = isFourProngMachine ? createClawArm(armAngles.back) : null;
        const frontArm = isFourProngMachine ? createClawArm(armAngles.front) : null;
        const allArms = [leftArm, rightArm, ...(backArm ? [backArm] : []), ...(frontArm ? [frontArm] : [])];

        // Dynamic Prize Entities Map (synced to MongoDB GachaBoxItem[])
        interface PrizeEntity {
          data: GachaBoxItem;
          mesh: THREE.Object3D;
          body: RAPIER.RigidBody;
          sharedVisual?: boolean;
        }
        const prizeEntities = new Map<string, PrizeEntity>();
        const sharedPlushMatBySrc = new Map<string, THREE.MeshStandardMaterial>();
        const sharedPlushGeoBySrc = new Map<string, THREE.BufferGeometry>();
        const sharedPlushLoadingSrc = new Set<string>();

        const syncFromItems = (nextItems: GachaBoxItem[], forceRecreate = false) => {
          const nextMap = new Map(nextItems.map((it) => [it.id, it]));

          for (const [id, ent] of prizeEntities.entries()) {
            const nextIt = nextMap.get(id);
            const rarityChanged = Boolean(nextIt && (ent.data.rarity || undefined) !== (nextIt.rarity || undefined));
            if (forceRecreate || !nextIt || rarityChanged) {
              world.removeRigidBody(ent.body);
              scene.remove(ent.mesh);
              if (!ent.sharedVisual && ent.mesh instanceof THREE.Mesh) {
                ent.mesh.geometry.dispose();
                if (Array.isArray(ent.mesh.material)) {
                  ent.mesh.material.forEach((m) => m.dispose());
                } else {
                  ent.mesh.material.dispose();
                }
              }
              prizeEntities.delete(id);
            }
          }

          const liveTuning = tuningRef.current;

          for (const it of nextItems) {
            let ent = prizeEntities.get(it.id);
            const existedBefore = Boolean(ent);
            if (!ent) {
              const dims = getBoxDimensions(it.slotIndex);
              const spec = getSpecForSlot(it.slotIndex);
              const seesawItem = isSeesawSlot(it.slotIndex);
              const magnetItem = isMagnetSlot(it.slotIndex);
              const plushItem = isPlushSlot(it.slotIndex) && !seesawItem && !magnetItem;
              const pusherItem = isPusherSlot(it.slotIndex);
              const totalMass = Math.max(0.4, spec.mass * liveTuning.massScale);

              const body = world.createRigidBody(
                Rapier.RigidBodyDesc.dynamic()
                  .setTranslation(it.position[0], it.position[1], it.position[2])
                  .setRotation({
                    x: it.quaternion[0],
                    y: it.quaternion[1],
                    z: it.quaternion[2],
                    w: it.quaternion[3],
                  })
                  .setLinearDamping(pusherItem ? 0.48 : magnetItem ? 0.38 : plushItem ? 0.28 : 0.20)
                  .setAngularDamping(pusherItem ? 0.68 : magnetItem ? 0.55 : plushItem ? 0.40 : 0.30)
                  .setCcdEnabled(!plushItem)
              );

              const prizeGroup = makeGroup(G_PRIZE, G_ENV | G_BAR | G_PRIZE | G_HEAD | G_ARM);
              let mesh: THREE.Object3D;

              if (pusherItem) {
                mesh = createPokemonCapsuleGroup(it.seatIndex ?? 0, it.label);
                scene.add(mesh);

                world.createCollider(
                  Rapier.ColliderDesc.cylinder(PUSHER_CAPSULE_HEIGHT / 2, PUSHER_CAPSULE_RADIUS)
                    .setMass(0.42)
                    .setFriction(0.34)
                    .setRestitution(0.02)
                    .setCollisionGroups(prizeGroup),
                  body
                );
              } else if (magnetItem) {
                mesh = createMagnetBlockGroup(it.rarity);
                scene.add(mesh);

                world.createCollider(
                  Rapier.ColliderDesc.cuboid(MAGNET_BLOCK_W / 2, MAGNET_BLOCK_H / 2, MAGNET_BLOCK_D / 2)
                    .setMass(0.55)
                    .setFriction(0.45)
                    .setRestitution(0.05)
                    .setCollisionGroups(prizeGroup),
                  body
                );
              } else if (plushItem) {
                let plushMat = sharedPlushMatBySrc.get(spec.imgSrc);
                if (!plushMat) {
                  plushMat = createPlushMaterial(spec.imgSrc);
                  sharedPlushMatBySrc.set(spec.imgSrc, plushMat);
                }
                const geoSrc = spec.plushGeoSrc || '/assets/sandrone_plush_geo.json';
                let sharedGeo = sharedPlushGeoBySrc.get(geoSrc);
                if (!sharedGeo) {
                  const cachedGeo = cachedPlushGeoMap.get(geoSrc);
                  sharedGeo = cachedGeo
                    ? buildBufferGeometryFromPlushData(cachedGeo)
                    : new THREE.BoxGeometry(dims.w * 0.7, dims.h, dims.d * 0.85);
                  sharedPlushGeoBySrc.set(geoSrc, sharedGeo);
                }
                mesh = new THREE.Mesh(sharedGeo, plushMat);
                mesh.scale.setScalar(PLUSH_MOUND_SCALE);
                mesh.castShadow = true;
                mesh.receiveShadow = true;
                scene.add(mesh);

                if (!cachedPlushGeoMap.get(geoSrc) && !sharedPlushLoadingSrc.has(geoSrc)) {
                  sharedPlushLoadingSrc.add(geoSrc);
                  loadPlushGeoData(geoSrc).then((geoData) => {
                    if (!geoData || disposed) return;
                    const nextGeo = buildBufferGeometryFromPlushData(geoData);
                    const oldGeo = sharedPlushGeoBySrc.get(geoSrc);
                    sharedPlushGeoBySrc.set(geoSrc, nextGeo);
                    for (const liveEnt of prizeEntities.values()) {
                      if (isPlushSlot(liveEnt.data.slotIndex)) {
                        const s = getSpecForSlot(liveEnt.data.slotIndex);
                        if ((s.plushGeoSrc || '/assets/sandrone_plush_geo.json') === geoSrc && liveEnt.mesh instanceof THREE.Mesh) {
                          liveEnt.mesh.geometry = nextGeo;
                          liveEnt.mesh.scale.setScalar(PLUSH_MOUND_SCALE);
                        }
                      }
                    }
                    if (oldGeo && oldGeo !== nextGeo) oldGeo.dispose();
                  });
                }

                const plushMass = Math.max(0.28, totalMass * 0.32);
                const parts =
                  spec.plushParts && spec.plushParts.length > 0
                    ? spec.plushParts
                    : [
                        { half: [0.28, 0.21, 0.50] as [number, number, number], pos: [0.05, 0, 0.02] as [number, number, number], w: 0.45 },
                        { half: [0.19, 0.18, 0.20] as [number, number, number], pos: [0.04, 0, -0.44] as [number, number, number], w: 0.20 },
                        { half: [0.15, 0.16, 0.30] as [number, number, number], pos: [-0.30, 0, 0.24] as [number, number, number], w: 0.18 },
                        { half: [0.14, 0.17, 0.28] as [number, number, number], pos: [0.30, 0, 0.22] as [number, number, number], w: 0.17 },
                      ];
                for (const p of parts) {
                  world.createCollider(
                    Rapier.ColliderDesc.cuboid(
                      p.half[0] * PLUSH_MOUND_SCALE,
                      p.half[1] * PLUSH_MOUND_SCALE,
                      p.half[2] * PLUSH_MOUND_SCALE
                    )
                      .setTranslation(
                        p.pos[0] * PLUSH_MOUND_SCALE,
                        p.pos[1] * PLUSH_MOUND_SCALE,
                        p.pos[2] * PLUSH_MOUND_SCALE
                      )
                      .setMass(plushMass * (liveTuning.useComOffset ? 0.85 : 1.0) * p.w)
                      .setFriction(spec.friction)
                      .setRestitution(0)
                      .setCollisionGroups(prizeGroup),
                    body
                  );
                }
              } else {
                const mats = createFigureBoxMaterials(it.slotIndex, it.label, it.rarity);
                mesh = new THREE.Mesh(new THREE.BoxGeometry(dims.w, dims.h, dims.d), mats);
                mesh.castShadow = true;
                mesh.receiveShadow = true;
                attachRarityVisual(mesh, it.rarity, dims);
                scene.add(mesh);

                world.createCollider(
                  Rapier.ColliderDesc.cuboid(dims.w / 2, dims.h / 2, dims.d / 2)
                    .setMass(totalMass * (liveTuning.useComOffset ? 0.82 : 1.0))
                    .setFriction(spec.friction)
                    .setRestitution(0)
                    .setCollisionGroups(prizeGroup),
                  body
                );
              }

              if (liveTuning.useComOffset && !pusherItem && !magnetItem) {
                const comScale = plushItem ? PLUSH_MOUND_SCALE : 1;
                const ballastMass = plushItem ? Math.max(0.28, totalMass * 0.32) * 0.15 : totalMass * 0.18;
                world.createCollider(
                  Rapier.ColliderDesc.ball(0.05 * comScale)
                    .setTranslation(
                      spec.comOffset[0] * 3.0 * comScale,
                      spec.comOffset[1] * 3.0 * comScale,
                      spec.comOffset[2] * 3.0 * comScale
                    )
                    .setMass(ballastMass)
                    .setCollisionGroups(0),
                  body
                );
              }

              if (pusherItem || plushItem) {
                attachRarityVisual(mesh, it.rarity, dims);
              }
              ent = { data: { ...it }, mesh, body, sharedVisual: plushItem || pusherItem || magnetItem };
              prizeEntities.set(it.id, ent);
            }

            // 밀판 캡슐은 대기(idle) 중에도 밀대에 밀려 계속 물리 시뮬레이션이 진행되므로,
            // 이미 존재하는 캡슐을 폴링마다(items prop 갱신 시) 서버가 기록한 최초 위치로
            // 되돌리면 밀려난 효과가 수시로 리셋되어 "밀어도 그 자리"처럼 보이는 문제가 생긴다.
            // 신규 생성 캡슐(새 상품/리필)만 초기 위치를 쓰고, 기존 캡슐은 현재 물리 위치를 유지한다.
            const skipPositionReset = existedBefore && isPusherSlot(it.slotIndex);
            if (skipPositionReset) {
              // data.position/quaternion도 서버의 초기값이 아니라 "현재 물리 위치"로 갱신해둬야
              // 턴 시작 시 캡처되는 turnStartPositions가 밀려난 상태를 정확히 반영한다.
              const livePos = ent.body.translation();
              const liveQuat = ent.body.rotation();
              ent.data = {
                ...it,
                position: [livePos.x, livePos.y, livePos.z],
                quaternion: [liveQuat.x, liveQuat.y, liveQuat.z, liveQuat.w],
              };
            } else {
              ent.data = { ...it };
              ent.body.setTranslation({ x: it.position[0], y: it.position[1], z: it.position[2] }, false);
              ent.body.setRotation(
                { x: it.quaternion[0], y: it.quaternion[1], z: it.quaternion[2], w: it.quaternion[3] },
                false
              );
              ent.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
              ent.body.setAngvel({ x: 0, y: 0, z: 0 }, false);

              ent.mesh.position.set(it.position[0], it.position[1], it.position[2]);
              ent.mesh.quaternion.set(it.quaternion[0], it.quaternion[1], it.quaternion[2], it.quaternion[3]);
            }
          }
          if (isSeesawMachine && phaseRef.current === 'idle') {
            syncSeesawWeightsState(seesawUsedWeightsRef.current, (seesawUsedWeightsRef.current?.length ?? 0) === 0);
          }
          if (isMagnetMachine && phaseRef.current === 'idle') {
            syncMagnetBallsState(clearedMagnetBallsRef.current, false);
          }
        };

        const tmpThreePosA = new THREE.Vector3();
        const tmpThreePosB = new THREE.Vector3();
        const tmpThreeDir = new THREE.Vector3();
        const tmpThreeUp = new THREE.Vector3(0, 1, 0);
        const tmpThreeQuat = new THREE.Quaternion();

        const sim = {
          gantryX: homeX,
          gantryZ: homeZ,
          targetHeadY: homeY,
          phaseTimer: 0,
          settleQuietTime: 0,
          wonSet: new Set<string>(),
          turnStartPositions: new Map<string, [number, number, number]>(),
          turnStartQuats: new Map<string, [number, number, number, number]>(),
          liftStartY: new Map<string, number>(),
          effectTriggeredThisTurn: false,
          balanceCatchTurn: false,
          extremeDrrTurn: false,
          nearNearTriggeredThisTurn: false,
          lastHeadYForStall: homeY,
          descendStallTimer: 0,
          liftTopHoldTimer: 0,
          carryStopHoldTimer: 0,
          releaseClearTimer: 0,
          plushStrongGripTurn: false,
          liftTopBumpApplied: false,
          carryTraveled: 0,
          carryAxisStage: 'x' as 'x' | 'pause' | 'z' | 'done',
          carryAxisPauseTimer: 0,
          pusherPhase: 0,
          stepAccum: 0,
        };

        const setArmTorques = (maxTorque: number) => {
          for (const a of allArms) a.joint.configureMotorModel(Rapier.MotorModel.ForceBased);
        };

        const setArmTargets = (openRad: number) => {
          for (const a of allArms) a.joint.configureMotorPosition(a.openSign * openRad, 150, 22);
        };

        const resetClawToHome = () => {
          sim.gantryX = homeX;
          sim.gantryZ = homeZ;
          sim.targetHeadY = homeY;
          sim.phaseTimer = 0;
          sim.settleQuietTime = 0;
          sim.wonSet.clear();
          sim.effectTriggeredThisTurn = false;
          sim.nearNearTriggeredThisTurn = false;
          sim.descendStallTimer = 0;
          sim.liftTopHoldTimer = 0;
          sim.carryStopHoldTimer = 0;
          sim.releaseClearTimer = 0;
          sim.plushStrongGripTurn = false;
          sim.liftTopBumpApplied = false;
          sim.carryTraveled = 0;
          sim.carryAxisStage = 'x';
          sim.carryAxisPauseTimer = 0;

          const idQ = { x: 0, y: 0, z: 0, w: 1 };
          const zero = { x: 0, y: 0, z: 0 };
          gantryBody.setTranslation({ x: homeX, y: homeY, z: homeZ }, true);
          gantryBody.setNextKinematicTranslation({ x: homeX, y: homeY, z: homeZ });

          carrierBody.setTranslation({ x: homeX, y: homeY + 0.18, z: homeZ }, true);
          carrierBody.setRotation(idQ, true);
          carrierBody.setLinvel(zero, true);
          carrierBody.setAngvel(zero, true);

          gimbalBody.setTranslation({ x: homeX, y: homeY + 0.18, z: homeZ }, true);
          gimbalBody.setRotation(idQ, true);
          gimbalBody.setLinvel(zero, true);
          gimbalBody.setAngvel(zero, true);

          headBody.setTranslation({ x: homeX, y: homeY, z: homeZ }, true);
          headBody.setRotation(idQ, true);
          headBody.setLinvel(zero, true);
          headBody.setAngvel(zero, true);

          for (const arm of allArms) {
            arm.body.setTranslation(
              { x: homeX + arm.pivotOffset[0], y: homeY + arm.pivotOffset[1], z: homeZ + arm.pivotOffset[2] },
              true
            );
            arm.body.setRotation(idQ, true);
            arm.body.setLinvel(zero, true);
            arm.body.setAngvel(zero, true);
          }

          // force controlled by configureMotorPosition args
          winchJoint.configureMotorPosition(0, isSeesawMachine ? 460 : 320, isSeesawMachine ? 55 : 48);
          setArmTorques(tuningRef.current.closeTorque);
          setArmTargets(CLAW_OPEN_ANGLE);
          if (isSeesawMachine) {
            seesawLaunchCooldown = 0;
            resetSeesawState(true);
          }
          if (isMagnetMachine) {
            magnetOverloadTimer = 0;
            magnetOverloadDropped = false;
            setShowMagnetOverload(false);
            syncMagnetBallsState(clearedMagnetBallsRef.current, false);
          }
        };

        const prepareTurnStart = (nextItems: GachaBoxItem[]) => {
          resetClawToHome();
          syncFromItems(nextItems, false);
          sim.turnStartPositions.clear();
          sim.turnStartQuats.clear();
          for (const ent of prizeEntities.values()) {
            sim.turnStartPositions.set(ent.data.id, [...ent.data.position] as [number, number, number]);
            sim.turnStartQuats.set(ent.data.id, [...ent.data.quaternion] as [number, number, number, number]);
          }
        };

        let upLimitTimer = 0;
        const startDescending = () => {
          clearFreeMove();
          if (isMagnetMachine) {
            magnetOverloadTimer = 0;
            magnetOverloadDropped = false;
            setShowMagnetOverload(false);
          }
          sim.phaseTimer = 0;
          sim.descendStallTimer = 0;
          sim.lastHeadYForStall = headBody.translation().y;
          sim.plushStrongGripTurn = isPlushMachine && (isSeesawMachine || isMagnetMachine || Math.random() < 0.22);
          sim.liftTopBumpApplied = false;
          sim.carryTraveled = 0;
          sim.carryAxisStage = 'x';
          sim.carryAxisPauseTimer = 0;
          if (sim.plushStrongGripTurn && !isSeesawMachine && !isMagnetMachine) {
            triggerStrongGrip();
          }
          for (const ent of prizeEntities.values()) {
            if (isPlushMachine) {
              const p = ent.body.translation();
              if (Math.hypot(p.x - sim.gantryX, p.z - sim.gantryZ) <= 1.35) {
                ent.body.wakeUp();
              }
            } else if (isPusherMachine) {
              const p = ent.body.translation();
              if (p.x < PUSHER_BARRICADE_X + 0.18 || Math.hypot(p.x - sim.gantryX, p.z - sim.gantryZ) <= 1.35) {
                ent.body.wakeUp();
              }
            } else {
              ent.body.wakeUp();
            }
          }
          setArmTorques(tuningRef.current.descendFlexTorque);
          setArmTargets(CLAW_OPEN_ANGLE);
          // force tuned by configureMotorPosition
          setCranePhase('descending');
          playTone(640, 0.12);
        };

        const applyLiveTuning = (t: PhysicsTuning) => {
          for (const col of armColliders) col.setFriction(t.clawTipFriction);
          for (const col of redRingColliders) col.setFriction(t.barRingFriction);
          debugLinesMesh.visible = t.showColliders;
        };

        const rebuildPrizesForTuning = () => {
          if (prizeEntities.size === 0) return;
          const liveItems: GachaBoxItem[] = Array.from(prizeEntities.values()).map((ent) => {
            const p = ent.body.translation();
            const q = ent.body.rotation();
            return {
              ...ent.data,
              position: [p.x, p.y, p.z],
              quaternion: [q.x, q.y, q.z, q.w],
            };
          });
          syncFromItems(liveItems, true);
        };

        const finishTurn = () => {
          const wonItemIds = Array.from(sim.wonSet);
          const updatedItems = Array.from(prizeEntities.values()).map((ent) => {
            const bp = ent.body.translation();
            const bq = ent.body.rotation();
            const startPos = sim.turnStartPositions.get(ent.data.id) || ent.data.position;
            const startQuat = sim.turnStartQuats.get(ent.data.id) || ent.data.quaternion;
            const wasInitial = isBoxAtInitialPose(ent.data);
            const movedSlightly =
              Math.hypot(bp.x - startPos[0], bp.z - startPos[2]) > 0.008 ||
              Math.abs(bp.y - startPos[1]) > 0.015;
            const quatDot = Math.abs(
              bq.x * startQuat[0] + bq.y * startQuat[1] + bq.z * startQuat[2] + bq.w * startQuat[3]
            );
            const nextIsInitial = wasInitial && !movedSlightly && quatDot >= 0.9998;
            ent.data.isInitialState = nextIsInitial;

            return {
              id: ent.data.id,
              position: [bp.x, bp.y, bp.z] as [number, number, number],
              quaternion: [bq.x, bq.y, bq.z, bq.w] as [number, number, number, number],
              isInitialState: nextIsInitial,
            };
          });

          let seesawUsedWeights: number[] | undefined;
          if (isSeesawMachine) {
            for (let wi = 0; wi < seesawWeights.length; wi++) {
              const w = seesawWeights[wi];
              if (w.consumed) continue;
              const wp = w.body.translation();
              if (seesawDropHitWeights.has(wi) || isWeightInDropZone(wp)) {
                w.consumed = true;
              }
            }
            seesawUsedWeights = seesawWeights.map((w, i) => (w.consumed ? i : -1)).filter((i) => i >= 0);
            resetSeesawState(false);
          }

          let clearedMagnetBalls: number[] | undefined;
          if (isMagnetMachine) {
            for (const b of magnetBalls) {
              if (b.cleared) continue;
              if (isBallInChute(b.body.translation())) {
                b.cleared = true;
              }
            }
            syncMagnetBallsState(
              magnetBalls.map((b, i) => (b.cleared ? i : -1)).filter((i) => i >= 0),
              false
            );
            clearedMagnetBalls = magnetBalls.map((b, i) => (b.cleared ? i : -1)).filter((i) => i >= 0);
          }

          setCranePhase('idle');
          if (!sandboxModeRef.current) {
            fetch('/api/gacha/live', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ clear: true, machineIndex: machineIndexRef.current }),
            }).catch(() => {});
          }
          onTurnFinishRef.current({
            wonItemIds,
            updatedItems,
            actionSummary: wonItemIds.length > 0 ? `${wonItemIds.length}개 획득` : '위치 이동',
            ...(seesawUsedWeights !== undefined ? { seesawUsedWeights } : {}),
            ...(clearedMagnetBalls !== undefined ? { clearedMagnetBalls } : {}),
          });
        };

        const updateRedBarSpacing = (halfZ: number) => {
          redBarHalfZRef.current = halfZ;
          for (const item of redBarMeshes) {
            item.mesh.position.z = item.sign * halfZ;
          }
          for (const item of redRingMeshes) {
            item.mesh.position.z = item.sign * halfZ;
          }
          for (const entry of redBarColliderEntries) {
            entry.col.setTranslationWrtParent({ x: 0, y: GACHA_PHYSICS.BAR_Y, z: entry.sign * halfZ });
          }
          for (const entry of redRingColliderEntries) {
            entry.col.setTranslationWrtParent({ x: entry.x, y: GACHA_PHYSICS.BAR_Y, z: entry.sign * halfZ });
          }
        };

        simControlRef.current = {
          syncFromItems: (nextItems) => {
            if (disposed) return;
            syncFromItems(nextItems, false);
          },
          resetClawToHome: () => {
            if (disposed) return;
            resetClawToHome();
          },
          prepareTurnStart: (nextItems) => {
            if (disposed) return;
            prepareTurnStart(nextItems);
          },
          startDescending: () => {
            if (disposed) return;
            startDescending();
          },
          dropToLaunch: () => {
            if (disposed || !isSeesawMachine || !hookedSeesawPrize || seesawDropToLaunch) return;
            const cur = phaseRef.current;
            if (cur !== 'lifting' && cur !== 'carrying') return;
            seesawDropToLaunch = true;
            setSeesawLaunchQueued(true);
            // LAUNCH 라인(0.85, 1.15, 1.45) 중 비어 있는 자리 선택
            const launchSlots = [1.15, 0.85, 1.45];
            let chosenX = 1.15;
            let bestClear = -1;
            for (const lx of launchSlots) {
              let minD = Infinity;
              for (const ent of prizeEntities.values()) {
                if (ent === hookedSeesawPrize || sim.wonSet.has(ent.data.id)) continue;
                const p = ent.body.translation();
                if (Math.abs(p.z - SEESAW_PIVOT_Z) < 0.45) {
                  minD = Math.min(minD, Math.abs(p.x - lx));
                }
              }
              if (minD > bestClear) {
                bestClear = minD;
                chosenX = lx;
              }
            }
            seesawCarryGoal = [chosenX, SEESAW_PIVOT_Z];
            if (cur === 'carrying') {
              sim.carryAxisStage = Math.abs(chosenX - sim.gantryX) > 0.03 ? 'x' : 'z';
              sim.carryAxisPauseTimer = 0;
              sim.carryStopHoldTimer = 0;
            }
            playTone(740, 0.08);
          },
          applyLiveTuning: (t) => {
            if (disposed) return;
            applyLiveTuning(t);
          },
          rebuildPrizesForTuning: () => {
            if (disposed) return;
            rebuildPrizesForTuning();
          },
          updateRedBarSpacing: (halfZ) => {
            if (disposed) return;
            updateRedBarSpacing(halfZ);
          },
        };

        syncFromItems(itemsRef.current, false);
        resetClawToHome();
        setEngineReady(true);

        let lastTime = performance.now();
        const tmpSpecPos = new THREE.Vector3();
        const tmpSpecQuat = new THREE.Quaternion();

        const animate = (now: number) => {
          if (disposed) return;
          animId = requestAnimationFrame(animate);
          const rawDt = Math.min((now - lastTime) / 1000, 0.04);
          lastTime = now;
          const dt = rawDt * Math.max(0.25, Math.min(1.5, tuningRef.current.timeScale));

          let currentPusherZ = PUSHER_SLIDER_Z_BACK;
          if (isPusherMachine) {
            sim.pusherPhase += rawDt * PUSHER_SLIDER_SPEED;
            const tPusher = (1 - Math.cos(sim.pusherPhase)) * 0.5;
            currentPusherZ = PUSHER_SLIDER_Z_BACK + (PUSHER_SLIDER_Z_FRONT - PUSHER_SLIDER_Z_BACK) * tPusher;
            if (pusherVisualGroup) {
              pusherVisualGroup.position.set(-1.10, pusherSliderCenterY, currentPusherZ);
            }
            if (pusherBody && phaseRef.current === 'idle') {
              // 대기 중에도 밀대는 계속 움직이므로 캡슐이 밀려 떨어지도록 커네마틱 이동으로 반영
              // (예전엔 setTranslation으로 순간이동만 시켜서 물리 스텝 없이는 캡슐을 전혀 밀지 못했음)
              pusherBody.setNextKinematicTranslation({ x: -1.10, y: pusherSliderCenterY, z: currentPusherZ });
            }
          }

          // 실시간 관전 모드: 다른 플레이어로부터 수신한 라이브 좌표를 부드럽게 보간 렌더링
          if (!sandboxModeRef.current && Boolean(lockedByOtherRef.current) && !isMyTurnRef.current && spectateFrameRef.current) {
            const sf = spectateFrameRef.current;
            const sAlpha = Math.min(1, rawDt * 18);

            tmpSpecPos.set(sf.headPos[0], sf.headPos[1], sf.headPos[2]);
            tmpSpecQuat.set(sf.headQuat[0], sf.headQuat[1], sf.headQuat[2], sf.headQuat[3]);
            ufoHeadGroup.position.lerp(tmpSpecPos, sAlpha);
            ufoHeadGroup.quaternion.slerp(tmpSpecQuat, sAlpha);

            tmpSpecPos.set(sf.leftArmPos[0], sf.leftArmPos[1], sf.leftArmPos[2]);
            tmpSpecQuat.set(sf.leftArmQuat[0], sf.leftArmQuat[1], sf.leftArmQuat[2], sf.leftArmQuat[3]);
            leftArmVisual.position.lerp(tmpSpecPos, sAlpha);
            leftArmVisual.quaternion.slerp(tmpSpecQuat, sAlpha);

            tmpSpecPos.set(sf.rightArmPos[0], sf.rightArmPos[1], sf.rightArmPos[2]);
            tmpSpecQuat.set(sf.rightArmQuat[0], sf.rightArmQuat[1], sf.rightArmQuat[2], sf.rightArmQuat[3]);
            rightArmVisual.position.lerp(tmpSpecPos, sAlpha);
            rightArmVisual.quaternion.slerp(tmpSpecQuat, sAlpha);

            if (backArmVisual && sf.backArmPos && sf.backArmQuat) {
              tmpSpecPos.set(sf.backArmPos[0], sf.backArmPos[1], sf.backArmPos[2]);
              tmpSpecQuat.set(sf.backArmQuat[0], sf.backArmQuat[1], sf.backArmQuat[2], sf.backArmQuat[3]);
              backArmVisual.position.lerp(tmpSpecPos, sAlpha);
              backArmVisual.quaternion.slerp(tmpSpecQuat, sAlpha);
            }
            if (frontArmVisual && sf.frontArmPos && sf.frontArmQuat) {
              tmpSpecPos.set(sf.frontArmPos[0], sf.frontArmPos[1], sf.frontArmPos[2]);
              tmpSpecQuat.set(sf.frontArmQuat[0], sf.frontArmQuat[1], sf.frontArmQuat[2], sf.frontArmQuat[3]);
              frontArmVisual.position.lerp(tmpSpecPos, sAlpha);
              frontArmVisual.quaternion.slerp(tmpSpecQuat, sAlpha);
            }

            gantryBeam.position.z = THREE.MathUtils.lerp(gantryBeam.position.z, sf.gantryZ, sAlpha);
            trolleyMesh.position.set(
              THREE.MathUtils.lerp(trolleyMesh.position.x, sf.gantryX, sAlpha),
              3.82,
              gantryBeam.position.z
            );

            tmpThreePosA.set(trolleyMesh.position.x, 3.79, trolleyMesh.position.z);
            tmpThreePosB.set(ufoHeadGroup.position.x, ufoHeadGroup.position.y + 0.22, ufoHeadGroup.position.z);
            tmpThreeDir.subVectors(tmpThreePosB, tmpThreePosA);
            const cableLenSpec = Math.max(0.08, tmpThreeDir.length());
            cableMesh.scale.set(1, cableLenSpec, 1);
            cableMesh.position.lerpVectors(tmpThreePosA, tmpThreePosB, 0.5);
            tmpThreeDir.normalize();
            tmpThreeQuat.setFromUnitVectors(tmpThreeUp, tmpThreeDir);
            cableMesh.quaternion.copy(tmpThreeQuat);

            const specShowAim =
              sf.phase === 'free_move' ||
              sf.phase === 'ready_right' ||
              sf.phase === 'moving_right' ||
              sf.phase === 'ready_up' ||
              sf.phase === 'moving_up';
            aimRing.visible = specShowAim;
            aimBeam.visible = specShowAim;
            if (specShowAim) {
              updateAimLaser(ufoHeadGroup.position.x, ufoHeadGroup.position.y, ufoHeadGroup.position.z);
            }

            for (const it of sf.items) {
              const ent = prizeEntities.get(it.id);
              if (ent) {
                tmpSpecPos.set(it.position[0], it.position[1], it.position[2]);
                tmpSpecQuat.set(it.quaternion[0], it.quaternion[1], it.quaternion[2], it.quaternion[3]);
                ent.mesh.position.lerp(tmpSpecPos, sAlpha);
                ent.mesh.quaternion.slerp(tmpSpecQuat, sAlpha);
              }
            }

            const desiredPose = getCameraPose(
              cameraViewRef.current,
              viewportW,
              viewportH,
              frontTiptoeDegRef.current
            );
            const lerpAlpha = Math.min(1, rawDt * 8.5);
            camera.position.lerp(desiredPose.pos, lerpAlpha);
            currentLookAt.lerp(desiredPose.look, lerpAlpha);
            camera.lookAt(currentLookAt);
            renderer!.render(scene, camera);
            return;
          }

          const curPhase = phaseRef.current;

          if (curPhase === 'free_move') {
            const { up, down, left, right } = freeMoveKeysRef.current;
            const dx = (right ? 1 : 0) - (left ? 1 : 0);
            const dz = (down ? 1 : 0) - (up ? 1 : 0);
            if (dx !== 0) {
              sim.gantryX = Math.max(
                GACHA_PHYSICS.CLAW_MIN_X,
                Math.min(GACHA_PHYSICS.CLAW_MAX_X, sim.gantryX + dx * GACHA_PHYSICS.MOVE_SPEED_X * dt)
              );
            }
            if (dz !== 0) {
              sim.gantryZ = Math.max(
                GACHA_PHYSICS.CLAW_MIN_Z,
                Math.min(GACHA_PHYSICS.CLAW_MAX_Z, sim.gantryZ + dz * GACHA_PHYSICS.MOVE_SPEED_Z * dt)
              );
            }
          } else if (curPhase === 'moving_right') {
            sim.gantryX = Math.min(GACHA_PHYSICS.CLAW_MAX_X, sim.gantryX + GACHA_PHYSICS.MOVE_SPEED_X * dt);
            if (sim.gantryX >= GACHA_PHYSICS.CLAW_MAX_X) {
              setCranePhase('ready_up');
              playTone(620, 0.08);
            }
          } else if (curPhase === 'moving_up') {
            sim.gantryZ = Math.max(GACHA_PHYSICS.CLAW_MIN_Z, sim.gantryZ - GACHA_PHYSICS.MOVE_SPEED_Z * dt);
            // 안쪽 끝 도달: 바로 하강하지 않고 손을 뗄 때까지 대기 (안전장치로 3초 후 자동 하강)
            if (sim.gantryZ <= GACHA_PHYSICS.CLAW_MIN_Z) {
              if (upLimitTimer === 0) {
                playTone(620, 0.08);
                window.dispatchEvent(new Event('aial-crane-limit-up'));
              }
              upLimitTimer += dt;
              if (upLimitTimer >= UP_LIMIT_AUTO_DROP_SEC) {
                upLimitTimer = 0;
                startDescending();
              }
            } else {
              upLimitTimer = 0;
            }
          } else if (curPhase === 'descending') {
            sim.phaseTimer += dt;
            const localDropY =
              isPusherMachine && sim.gantryX < PUSHER_BARRICADE_X + 0.08 && sim.gantryZ <= PUSHER_DECK_FRONT_Z
                ? Number((PUSHER_DECK_Y + armBottomReach + 0.045).toFixed(3))
                : isSeesawMachine && sim.gantryZ < -0.58 && sim.gantryX > -0.62
                ? Number((SEESAW_SHELF_Y + armBottomReach + 0.04).toFixed(3))
                : effectiveDropY;
            sim.targetHeadY = Math.max(localDropY, sim.targetHeadY - 0.64 * dt);
            // force tuned by configureMotorPosition

            const actualHeadY = headBody.translation().y;
            if (actualHeadY - sim.targetHeadY > 0.14 && Math.abs(actualHeadY - sim.lastHeadYForStall) < 0.015) {
              sim.descendStallTimer += dt;
            } else {
              sim.descendStallTimer = 0;
              sim.lastHeadYForStall = actualHeadY;
            }

            if (sim.targetHeadY <= localDropY || sim.descendStallTimer >= 0.45) {
              sim.phaseTimer = 0;
              // 실제 기계처럼 매 플레이마다 집게 체결력이 완전히 동일하지 않도록 ±6% 오차를 둠
              setArmTorques(tuningRef.current.closeTorque * (0.94 + Math.random() * 0.12));
              setCranePhase('closing');
              playTone(330, 0.1, 'square', 0.05);
            }
          } else if (curPhase === 'closing') {
            sim.phaseTimer += dt;
            const prog = Math.min(1, sim.phaseTimer / 0.52);
            const activeCloseTarget = isFourProngMachine ? -0.02 : CLAW_CLOSE_TARGET;
            const targetAng = CLAW_OPEN_ANGLE * (1 - prog) + activeCloseTarget * prog;
            setArmTargets(targetAng);

            if (sim.phaseTimer >= 0.62) {
              sim.phaseTimer = 0;
              sim.liftTopHoldTimer = 0;
              sim.releaseClearTimer = 0;
              sim.effectTriggeredThisTurn = false;
              sim.balanceCatchTurn = false;
              sim.extremeDrrTurn = false;
              sim.liftStartY.clear();
              for (const ent of prizeEntities.values()) {
                sim.liftStartY.set(ent.data.id, ent.body.translation().y);
              }
              // force tuned by configureMotorPosition
              setArmTorques(tuningRef.current.liftTorque);
              setArmTargets(activeCloseTarget);
              if (isSeesawMachine) {
                const hpGrab = headBody.translation();
                let bestW: RAPIER.RigidBody | null = null;
                let bestDist = 0.38;
                for (const w of seesawWeights) {
                  if (w.consumed) continue;
                  const wp = w.body.translation();
                  const hd = Math.hypot(hpGrab.x - wp.x, hpGrab.z - wp.z);
                  const vd = Math.abs((hpGrab.y - 0.36) - wp.y);
                  if (hd < bestDist && vd < 0.42) {
                    bestDist = hd;
                    bestW = w.body;
                  }
                }
                hookedSeesawWeight = bestW;
                hookedSeesawPrize = null;
                seesawDropToLaunch = false;
                seesawPlacingOnLaunch = false;
                if (!bestW) {
                  let bestEnt: PrizeEntity | null = null;
                  let bestPDist = 0.36;
                  for (const ent of prizeEntities.values()) {
                    if (sim.wonSet.has(ent.data.id)) continue;
                    const pp = ent.body.translation();
                    const hd = Math.hypot(hpGrab.x - pp.x, hpGrab.z - pp.z);
                    const vd = Math.abs((hpGrab.y - 0.36) - pp.y);
                    if (hd < bestPDist && vd < 0.42) {
                      bestPDist = hd;
                      bestEnt = ent;
                    }
                  }
                  hookedSeesawPrize = bestEnt;
                }
                setSeesawHoldingPrize(Boolean(hookedSeesawPrize));
                setSeesawLaunchQueued(false);
              }
              setCranePhase('lifting');
              playTone(587.33, 0.12);
            }
          } else if (curPhase === 'lifting') {
            sim.phaseTimer += dt;
            const prevTargetY = sim.targetHeadY;
            sim.targetHeadY = Math.min(effectiveLiftY, sim.targetHeadY + 0.58 * dt);
            // force tuned by configureMotorPosition

            if (!isFourProngMachine && !sim.effectTriggeredThisTurn && sim.phaseTimer >= 0.12) {
              const hp = headBody.translation();
              for (const ent of prizeEntities.values()) {
                if (sim.wonSet.has(ent.data.id)) continue;
                const startY = sim.liftStartY.get(ent.data.id) ?? ent.data.position[1];
                const curY = ent.body.translation().y;
                const velY = ent.body.linvel().y;
                if (curY - startY >= 0.065 && velY > 0.05) {
                  const isInit = isBoxAtInitialPose(ent.data);
                  const dims = getBoxDimensions(ent.data.slotIndex);
                  if (isInit) {
                    const startPos = sim.turnStartPositions.get(ent.data.id) || ent.data.position;
                    const centerDx = Math.abs(hp.x - startPos[0]);
                    const centerDz = Math.abs(hp.z - startPos[2]);
                    const maxCenterDx = Math.max(0.20, dims.w * 0.30);
                    const maxCenterDz = Math.min(0.24, Math.max(0.20, dims.d * 0.16));
                    if (centerDx <= maxCenterDx && centerDz <= maxCenterDz) {
                      sim.effectTriggeredThisTurn = true;
                      sim.balanceCatchTurn = true;
                      triggerBalanceCatch();
                      // 들어올린 뒤 의도적으로 힘을 살짝 빼서, 원위치 복귀 대신 다른 낙하로 이어지게 함
                      setArmTorques(tuningRef.current.liftTorque * 0.62);
                      setArmTargets(0.10);
                      break;
                    }
                  } else {
                    const activeRedHalfZ = redBarHalfZRef.current;
                    const nearCentralRedBar =
                      Math.abs(hp.z - activeRedHalfZ) <= 0.28 ||
                      Math.abs(hp.z + activeRedHalfZ) <= 0.28;
                    if (nearCentralRedBar) {
                      sim.effectTriggeredThisTurn = true;
                      sim.extremeDrrTurn = true;
                      triggerExtremeDrr();
                      // 완전히 들어올리기보다는 집게 힘을 크게 빼서 살짝 들었다가 바로 놓아
                      // 물체를 "이동"시키는 데에만 의미를 둠 (끝까지 운반하지 않음)
                      setArmTorques(tuningRef.current.liftTorque * 0.3);
                      setArmTargets(0.16);
                      break;
                    }
                  }
                }
              }
            }

            const reachedTop = prevTargetY >= effectiveLiftY - 0.005;
            if (!isFourProngMachine && sim.balanceCatchTurn) {
              const liftProg = Math.max(0, Math.min(1, (sim.targetHeadY - effectiveDropY) / Math.max(0.5, effectiveLiftY - effectiveDropY)));
              const softT = Math.max(0, Math.min(1, (liftProg - 0.35) / 0.65));
              setArmTorques(tuningRef.current.liftTorque * (0.72 - 0.34 * softT));
              setArmTargets(0.08 + softT * 0.16);
            } else if (isPlushMachine && !sim.plushStrongGripTurn) {
              const liftProg = Math.max(0, Math.min(1, (sim.targetHeadY - effectiveDropY) / Math.max(0.5, effectiveLiftY - effectiveDropY)));
              if (liftProg > 0.45) {
                const softT = (liftProg - 0.45) / 0.55;
                setArmTorques(tuningRef.current.liftTorque * (1.0 - 0.48 * softT));
                setArmTargets(-0.02 + softT * 0.06);
              }
            }
            if (reachedTop) {
              if (!isFourProngMachine && sim.balanceCatchTurn && !sim.liftTopBumpApplied) {
                sim.liftTopBumpApplied = true;
                headBody.applyImpulse({ x: (Math.random() - 0.5) * 2.2, y: -2.0, z: (Math.random() - 0.5) * 2.2 }, true);
              } else if (isPlushMachine && !isSeesawMachine && !isMagnetMachine && !sim.liftTopBumpApplied) {
                sim.liftTopBumpApplied = true;
                const bumpScale = sim.plushStrongGripTurn ? 0.35 : 1.0;
                const jx = (Math.random() - 0.5) * 4.8 * bumpScale;
                const jz = (Math.random() - 0.5) * 4.8 * bumpScale;
                headBody.applyImpulse({ x: jx, y: -4.8 * bumpScale, z: jz }, true);
                playTone(260, 0.05, 'triangle', 0.05);
              }
              sim.liftTopHoldTimer += dt;
            } else {
              sim.liftTopHoldTimer = 0;
            }

            // 최고점 도달 후 상승 관성이 잠잠해질 때까지(0.22s) 잠깐 정지한 뒤:
            // - 인형 / 밀판 모드: 집게를 문 상태 그대로 드롭 지점(인형: 배출구 / 밀판: 밀판 위 / 시소: 왼쪽 DROP존)까지 운반(carrying)
            // - 피규어(박스) 모드: 제자리에서 집게 벌림(releasing)
            if ((reachedTop && sim.liftTopHoldTimer >= 0.22) || sim.phaseTimer >= 4.4) {
              sim.phaseTimer = 0;
              if (isFourProngMachine) {
                const carryGoalX = isSeesawMachine
                  ? seesawDropToLaunch
                    ? seesawCarryGoal[0]
                    : hookedSeesawPrize
                    ? homeX
                    : SEESAW_DROP_X
                  : homeX;
                sim.carryStopHoldTimer = 0;
                sim.carryTraveled = 0;
                sim.carryAxisStage = Math.abs(carryGoalX - sim.gantryX) > 0.03 ? 'x' : 'z';
                sim.carryAxisPauseTimer = 0;
                if (isPusherMachine || isSeesawMachine || isMagnetMachine) {
                  setArmTorques(tuningRef.current.liftTorque * 0.98);
                  setArmTargets(-0.02);
                } else {
                  setArmTorques(
                    sim.plushStrongGripTurn
                      ? tuningRef.current.liftTorque * 0.94
                      : tuningRef.current.liftTorque * 0.42
                  );
                  setArmTargets(sim.plushStrongGripTurn ? -0.02 : 0.04);
                }
                setCranePhase('carrying');
                playTone(493.88, 0.1);
              } else {
                sim.releaseClearTimer = 0;
                // 밸런스 캐치(아슬아슬하게 중앙을 벗어나 집힌 경우)나 극한 드르륵(이동 전용)은
                // release 전환 시 토크를 다시 꽉 올리지 않고 느슨하게 유지해서, 들어올린 뒤
                // 그대로 원위치처럼 안착하는 대신 흔들림에 따라 실제로 떨어질 수 있게 함
                setArmTorques(
                  sim.balanceCatchTurn || sim.extremeDrrTurn
                    ? Math.max(8, tuningRef.current.liftTorque * 1.1)
                    : Math.max(12, tuningRef.current.liftTorque * 2.2)
                );
                setCranePhase('releasing');
                playTone(392, 0.1);
              }
            }
          } else if (curPhase === 'carrying') {
            // 인형 가챠: 거리 비례 토크 감쇠 + 진동 / 밀판·시소·자석: 목표 지점까지 안정 운반
            sim.phaseTimer += dt;
            const carryTargetX = isSeesawMachine
              ? seesawDropToLaunch
                ? seesawCarryGoal[0]
                : hookedSeesawPrize
                ? homeX
                : SEESAW_DROP_X
              : homeX;
            const carryTargetZ = isSeesawMachine
              ? seesawDropToLaunch
                ? seesawCarryGoal[1]
                : hookedSeesawPrize
                ? homeZ
                : SEESAW_DROP_Z
              : homeZ;
            const steadyCarry = isPusherMachine || isSeesawMachine || isMagnetMachine;
            const dRatio = Math.min(1, sim.carryTraveled / 1.05);
            const baseLift = tuningRef.current.liftTorque;
            const carryTorque = steadyCarry
              ? baseLift * 0.98
              : sim.plushStrongGripTurn
              ? baseLift * (0.94 - 0.36 * dRatio)
              : baseLift * (0.42 - 0.39 * dRatio);
            const relaxedTargetAng = steadyCarry
              ? -0.02
              : sim.plushStrongGripTurn
              ? -0.02 + dRatio * 0.04
              : 0.04 + dRatio * 0.48;

            const isMovingStage = sim.carryAxisStage === 'x' || sim.carryAxisStage === 'z';
            const railRipple = isMovingStage
              ? Math.sin(sim.phaseTimer * 28) * (steadyCarry ? 0.004 : sim.plushStrongGripTurn ? 0.008 : 0.052)
              : 0;
            if (!seesawPlacingOnLaunch) {
              sim.targetHeadY = effectiveLiftY + railRipple;
            }
            // force tuned by configureMotorPosition
            setArmTorques(Math.max(0.10, carryTorque));
            setArmTargets(relaxedTargetAng);

            // 시소에서 흩뿌려진 아스카 박스를 들고 LAUNCH 투하 버튼을 누르지 않은 채 배출구 경계(x < 0.15)로 넘어가려 하면
            // 시소 기믹 우회(공짜 직행)를 막기 위해 집게 힘이 풀려 중간에 떨어지도록 처리
            if (isSeesawMachine && hookedSeesawPrize && !seesawDropToLaunch && sim.gantryX < 0.15) {
              hookedSeesawPrize = null;
              setSeesawHoldingPrize(false);
              setArmTargets(0.45);
            }

            const carrySpeed = 1.24;
            if (sim.carryAxisStage === 'x') {
              const dx = carryTargetX - sim.gantryX;
              if (Math.abs(dx) > 0.025) {
                const step = Math.min(Math.abs(dx), carrySpeed * dt);
                sim.gantryX += Math.sign(dx) * step;
                sim.carryTraveled += step;
              } else {
                sim.gantryX = carryTargetX;
                sim.carryAxisPauseTimer = 0;
                if (Math.abs(carryTargetZ - sim.gantryZ) > 0.03) {
                  if (!steadyCarry) {
                    const jScale = sim.plushStrongGripTurn ? 0.35 : 1.0;
                    headBody.applyImpulse(
                      { x: -Math.sign(dx || 1) * 2.2 * jScale, y: -2.1 * jScale, z: 0 },
                      true
                    );
                  }
                  sim.carryAxisStage = 'pause';
                } else {
                  sim.carryAxisStage = 'done';
                }
              }
              sim.carryStopHoldTimer = 0;
            } else if (sim.carryAxisStage === 'pause') {
              sim.carryAxisPauseTimer += dt;
              if (sim.carryAxisPauseTimer >= 0.15) {
                sim.carryAxisStage = 'z';
              }
              sim.carryStopHoldTimer = 0;
            } else if (sim.carryAxisStage === 'z') {
              const dz = carryTargetZ - sim.gantryZ;
              if (Math.abs(dz) > 0.025) {
                const step = Math.min(Math.abs(dz), carrySpeed * dt);
                sim.gantryZ += Math.sign(dz) * step;
                sim.carryTraveled += step;
              } else {
                sim.gantryZ = carryTargetZ;
                sim.carryAxisStage = 'done';
              }
              sim.carryStopHoldTimer = 0;
            } else {
              sim.gantryX = carryTargetX;
              sim.gantryZ = carryTargetZ;
              if (isSeesawMachine && seesawDropToLaunch) {
                seesawPlacingOnLaunch = true;
                sim.targetHeadY = Math.max(1.06, sim.targetHeadY - 1.15 * dt);
                if (sim.targetHeadY <= 1.08) {
                  sim.carryStopHoldTimer += dt;
                }
              } else {
                sim.carryStopHoldTimer += dt;
              }
            }

            if (sim.carryStopHoldTimer >= (isSeesawMachine && hookedSeesawWeight && !seesawDropToLaunch ? 2.0 : 0.22) || sim.phaseTimer >= (isSeesawMachine && hookedSeesawWeight && !seesawDropToLaunch ? 11.5 : 7.5)) {
              sim.phaseTimer = 0;
              sim.releaseClearTimer = 0;
              seesawPlacingOnLaunch = false;
              hookedSeesawPrize = null;
              setSeesawHoldingPrize(false);
              setSeesawLaunchQueued(false);
              setArmTorques(Math.max(12, tuningRef.current.liftTorque * 2.2));
              setCranePhase('releasing');
              playTone(392, 0.1);
            }
          } else if (curPhase === 'releasing') {
            // 크레인 X/Z 제자리 완전 고정 상태에서 집게를 끝까지 넓게 벌려 상품이 완전히 낙하·이탈한 뒤에만 원위치 복귀
            sim.phaseTimer += dt;
            const openProg = Math.min(1, sim.phaseTimer / 0.62);
            const eased = openProg * openProg * (3 - 2 * openProg);
            const openAngle = CLAW_CLOSE_TARGET * (1 - eased) + CLAW_RELEASE_ANGLE * eased;
            setArmTargets(openAngle);

            // 집게가 충분히 벌어진 뒤에는 제자리에서 헤드만 수직으로 살짝 더 올려 여유 공간 확보
            if (sim.phaseTimer >= 0.68) {
              sim.targetHeadY = Math.min(homeY, sim.targetHeadY + 0.65 * dt);
            }

            const hpNow = headBody.translation();
            let allPrizesClearedClaw = true;
            for (const ent of prizeEntities.values()) {
              if (sim.wonSet.has(ent.data.id)) continue;
              const pp = ent.body.translation();
              const pv = ent.body.linvel();
              const horizDist = Math.hypot(pp.x - hpNow.x, pp.z - hpNow.z);
              const stillNearClaw = pp.y > hpNow.y - 1.25;
              const stillFallingMidAir = pp.y > (isFourProngMachine ? 0.68 : 1.32) && Math.abs(pv.y) > 0.2;
              if (horizDist < 1.25 && (stillNearClaw || stillFallingMidAir)) {
                allPrizesClearedClaw = false;
                break;
              }
            }

            if (sim.phaseTimer >= 0.72 && allPrizesClearedClaw) {
              sim.releaseClearTimer += dt;
            } else {
              sim.releaseClearTimer = 0;
            }

            if ((sim.phaseTimer >= 1.25 && sim.releaseClearTimer >= 0.35) || sim.phaseTimer >= 3.0) {
              sim.phaseTimer = 0;
              sim.settleQuietTime = 0;
              setArmTorques(Math.max(10, tuningRef.current.closeTorque));
              setArmTargets(CLAW_OPEN_ANGLE);
              setCranePhase('settling');
            }
          } else if (curPhase === 'settling') {
            sim.phaseTimer += dt;
            sim.gantryX += (homeX - sim.gantryX) * Math.min(1, 2.2 * dt);
            sim.gantryZ += (homeZ - sim.gantryZ) * Math.min(1, 2.2 * dt);
            sim.targetHeadY += (homeY - sim.targetHeadY) * Math.min(1, 4.0 * dt);

            let allQuiet = true;
            for (const ent of prizeEntities.values()) {
              if (sim.wonSet.has(ent.data.id)) continue;
              if (isPusherMachine && ent.body.translation().x < PUSHER_BARRICADE_X + 0.18) {
                ent.body.wakeUp();
              }
              const v = ent.body.linvel();
              const av = ent.body.angvel();
              if (Math.hypot(v.x, v.y, v.z) > 0.05 || Math.hypot(av.x, av.y, av.z) > 0.08) {
                allQuiet = false;
                if (!isPusherMachine) break;
              }
            }
            if (allQuiet) sim.settleQuietTime += dt;
            else sim.settleQuietTime = 0;

            if (isPusherMachine) {
              if ((sim.phaseTimer >= 2.8 && sim.settleQuietTime >= 0.55) || sim.phaseTimer >= 5.4) {
                finishTurn();
              }
            } else if (sim.settleQuietTime >= 0.55 || sim.phaseTimer >= 4.2) {
              finishTurn();
            }
          }

          if (curPhase !== 'idle') {
            gantryBody.setNextKinematicTranslation({ x: sim.gantryX, y: homeY, z: sim.gantryZ });
            winchJoint.configureMotorPosition(
              sim.targetHeadY - homeY,
              isSeesawMachine ? 460 : 320,
              isSeesawMachine ? 55 : 48
            );
            if (isPusherMachine && pusherBody) {
              pusherBody.setNextKinematicTranslation({ x: -1.10, y: pusherSliderCenterY, z: currentPusherZ });
            }

            const isAimingPhase =
              curPhase === 'free_move' ||
              curPhase === 'ready_right' ||
              curPhase === 'moving_right' ||
              curPhase === 'ready_up' ||
              curPhase === 'moving_up';
            if (isAimingPhase) {
              for (const ent of prizeEntities.values()) {
                const sp = sim.turnStartPositions.get(ent.data.id) || ent.data.position;
                const sq = sim.turnStartQuats.get(ent.data.id) || ent.data.quaternion;
                ent.body.setTranslation({ x: sp[0], y: sp[1], z: sp[2] }, false);
                ent.body.setRotation({ x: sq[0], y: sq[1], z: sq[2], w: sq[3] }, false);
                ent.body.setLinvel({ x: 0, y: 0, z: 0 }, false);
                ent.body.setAngvel({ x: 0, y: 0, z: 0 }, false);
              }
            }

            sim.stepAccum += dt;
            const fixedStep = 1 / 120;
            let steps = 0;
            while (sim.stepAccum >= fixedStep && steps < 6) {
              if (isSeesawMachine && !isAimingPhase) {
                const livePhase = phaseRef.current;
                // 집게가 쇳덩이 고리/박스를 물고 들어올려 운반하는 동안 안정적으로 중심 유지 (releasing 시 즉시 놓음)
                if ((livePhase === 'lifting' || livePhase === 'carrying') && hookedSeesawWeight) {
                  const hpHook = headBody.translation();
                  const settlingOverDrop = livePhase === 'carrying' && sim.carryAxisStage === 'done';
                  if (settlingOverDrop) {
                    const hv = headBody.linvel();
                    headBody.setLinvel({ x: hv.x * 0.86, y: hv.y, z: hv.z * 0.86 }, true);
                    const ha = headBody.angvel();
                    headBody.setAngvel({ x: ha.x * 0.82, y: ha.y * 0.82, z: ha.z * 0.82 }, true);
                  }
                  const hookTarget = {
                    x: settlingOverDrop ? SEESAW_DROP_X : hpHook.x,
                    y: hpHook.y - 0.40,
                    z: settlingOverDrop ? SEESAW_DROP_Z : hpHook.z,
                  };
                  const wp = hookedSeesawWeight.translation();
                  const dx = hookTarget.x - wp.x;
                  const dy = hookTarget.y - wp.y;
                  const dz = hookTarget.z - wp.z;
                  const wm = hookedSeesawWeight.mass();
                  hookedSeesawWeight.wakeUp();
                  hookedSeesawWeight.applyImpulse(
                    {
                      x: dx * 45 * wm * fixedStep,
                      y: (dy * 45 + 9.81) * wm * fixedStep,
                      z: dz * 45 * wm * fixedStep,
                    },
                    true
                  );
                  const wvNow = hookedSeesawWeight.linvel();
                  hookedSeesawWeight.setLinvel(
                    {
                      x: wvNow.x * (settlingOverDrop ? 0.65 : 0.80),
                      y: wvNow.y * 0.80,
                      z: wvNow.z * (settlingOverDrop ? 0.65 : 0.80),
                    },
                    true
                  );
                } else if ((livePhase === 'lifting' || livePhase === 'carrying') && hookedSeesawPrize) {
                  const hpHook = headBody.translation();
                  const hookTarget = { x: hpHook.x, y: hpHook.y - 0.36, z: hpHook.z };
                  const pb = hookedSeesawPrize.body;
                  const pp = pb.translation();
                  const dx = hookTarget.x - pp.x;
                  const dy = hookTarget.y - pp.y;
                  const dz = hookTarget.z - pp.z;
                  const pm = pb.mass();
                  pb.wakeUp();
                  pb.applyImpulse(
                    {
                      x: dx * 45 * pm * fixedStep,
                      y: (dy * 45 + 9.81) * pm * fixedStep,
                      z: dz * 45 * pm * fixedStep,
                    },
                    true
                  );
                  const pvNow = pb.linvel();
                  pb.setLinvel({ x: pvNow.x * 0.80, y: pvNow.y * 0.80, z: pvNow.z * 0.80 }, true);
                } else if (livePhase !== 'lifting' && livePhase !== 'carrying') {
                  hookedSeesawWeight = null;
                  hookedSeesawPrize = null;
                }
                if (seesawLaunchCooldown > 0) seesawLaunchCooldown = Math.max(0, seesawLaunchCooldown - fixedStep);
                for (let wi = 0; wi < seesawWeights.length; wi++) {
                  const w = seesawWeights[wi];
                  if (w.consumed) continue;
                  const wp = w.body.translation();
                  const wv = w.body.linvel();
                  const hitLeftPlank =
                    wp.x < SEESAW_PIVOT_X - 0.14 &&
                    wp.x > SEESAW_PIVOT_X - 1.12 &&
                    Math.abs(wp.z - SEESAW_PIVOT_Z) < 0.56 &&
                    wp.y > PLUSH_FLOOR_Y + 0.18 &&
                    wp.y < PLUSH_FLOOR_Y + 0.85 &&
                    wv.y < -1.1;
                  if (hitLeftPlank) {
                    seesawDropHitWeights.add(wi);
                  }
                  if (hitLeftPlank && seesawLaunchCooldown <= 0) {
                    seesawLaunchCooldown = 1.0;
                    const lever = Math.max(0.55, Math.min(1.25, (SEESAW_PIVOT_X - wp.x) / 0.66));
                    if (seesawPlankBody) {
                      seesawPlankBody.wakeUp();
                      seesawPlankBody.setAngvel({ x: 0, y: 0, z: 4.8 * lever }, true);
                    }
                    let launchedAny = false;
                    for (const ent of prizeEntities.values()) {
                      if (sim.wonSet.has(ent.data.id)) continue;
                      const pp = ent.body.translation();
                      // LAUNCH 발사대(시소 판자 오른쪽 위) 위에 올라가 있는 상품만 발사
                      if (
                        pp.x >= SEESAW_PIVOT_X - 0.05 &&
                        pp.x <= SEESAW_PIVOT_X + 1.08 &&
                        Math.abs(pp.z - SEESAW_PIVOT_Z) <= 0.50 &&
                        pp.y >= PLUSH_FLOOR_Y + 0.22 &&
                        pp.y < PLUSH_FLOOR_Y + 1.05
                      ) {
                        const boxLever = Math.max(0.45, Math.min(1.25, (pp.x - SEESAW_PIVOT_X) / 0.55));
                        const zAlign = Math.max(0.82, 1.06 - Math.abs(pp.z - wp.z) * 0.35);
                        const mul = lever * (0.76 + 0.28 * boxLever) * zAlign;
                        const vx = -(2.75 + 0.85 * mul);
                        const vy = 4.15 + 0.85 * mul;
                        const vz = (1.02 - pp.z) * 1.1 + (Math.random() - 0.5) * 0.25;
                        ent.body.wakeUp();
                        ent.body.setLinvel({ x: vx, y: vy, z: vz }, true);
                        ent.body.setAngvel(
                          { x: (Math.random() - 0.5) * 2.5, y: (Math.random() - 0.5) * 2.5, z: 5.2 },
                          true
                        );
                        launchedAny = true;
                      }
                    }
                    if (launchedAny) {
                      playTone(520, 0.16, 'triangle', 0.08);
                    }
                    break;
                  }
                }
              }
              if (isMagnetMachine) {
                const livePhase = phaseRef.current;
                const magActive = livePhase === 'closing' || livePhase === 'lifting' || livePhase === 'carrying';
                const hpMag = headBody.translation();
                const mp = { x: hpMag.x, y: hpMag.y - 0.34, z: hpMag.z };
                if (magActive) {
                  const attachedBodies: RAPIER.RigidBody[] = [];
                  for (const ent of prizeEntities.values()) {
                    if (sim.wonSet.has(ent.data.id)) continue;
                    const p = ent.body.translation();
                    const d = Math.hypot(mp.x - p.x, mp.y - p.y, mp.z - p.z);
                    if (d < 0.44) attachedBodies.push(ent.body);
                  }
                  for (const b of magnetBalls) {
                    if (b.cleared) continue;
                    const p = b.body.translation();
                    const d = Math.hypot(mp.x - p.x, mp.y - p.y, mp.z - p.z);
                    if (d < 0.44) attachedBodies.push(b.body);
                  }

                  // 오리히메 단독(1개) 또는 검은 쇠구슬 단독(1개)만 자력 유지 · 2개 이상 함께 붙으면 도중 과부하 낙하
                  if (!magnetOverloadDropped && (livePhase === 'lifting' || livePhase === 'carrying') && attachedBodies.length >= 2) {
                    magnetOverloadTimer = 0.65;
                    const liftHeight = sim.targetHeadY - effectiveDropY;
                    if (liftHeight >= 0.50 || livePhase === 'carrying') {
                      magnetOverloadDropped = true;
                      magnetOverloadTimer = 1.6;
                      for (const body of attachedBodies) {
                        body.wakeUp();
                        body.applyImpulse({ x: (Math.random() - 0.5) * 0.25, y: -0.35, z: (Math.random() - 0.5) * 0.25 }, true);
                      }
                      playTone(210, 0.18, 'sawtooth', 0.08);
                      triggerMagnetOverload();
                    }
                  }
                  if (magnetOverloadTimer > 0) magnetOverloadTimer = Math.max(0, magnetOverloadTimer - fixedStep);
                  const forceMul = magnetOverloadDropped ? 0 : magnetOverloadTimer > 0 ? 0.78 : 1.0;

                  const pullBody = (body: RAPIER.RigidBody, mass: number, maxRange: number, maxHoriz?: number) => {
                    if (forceMul <= 0) return;
                    const p = body.translation();
                    const targetY = mp.y - 0.12;
                    const dx = mp.x - p.x;
                    const dy = targetY - p.y;
                    const dz = mp.z - p.z;
                    const horiz = Math.hypot(dx, dz);
                    if (maxHoriz !== undefined && horiz > maxHoriz) return;
                    const dist = Math.hypot(dx, dy, dz);
                    if (dist < maxRange && dist > 0.001) {
                      const pull = (1 - dist / maxRange) * 44 * mass * forceMul;
                      body.wakeUp();
                      body.applyImpulse(
                        {
                          x: (dx / dist) * pull * fixedStep,
                          y: ((dy / dist) * pull + 9.81 * mass * forceMul) * fixedStep,
                          z: (dz / dist) * pull * fixedStep,
                        },
                        true
                      );
                      if (dist < 0.28 && magnetOverloadTimer <= 0) {
                        const v = body.linvel();
                        body.setLinvel({ x: v.x * 0.76, y: v.y * 0.76, z: v.z * 0.76 }, true);
                        const av = body.angvel();
                        body.setAngvel({ x: av.x * 0.75, y: av.y * 0.75, z: av.z * 0.75 }, true);
                      }
                    }
                  };
                  for (const ent of prizeEntities.values()) {
                    if (!sim.wonSet.has(ent.data.id)) pullBody(ent.body, ent.body.mass(), 0.52, 0.34);
                  }
                  for (const b of magnetBalls) {
                    if (!b.cleared) pullBody(b.body, b.mass, 0.46, 0.46);
                  }
                }
              }
              world.step();
              sim.stepAccum -= fixedStep;
              steps++;
            }

            if (isMagnetMachine) {
              const magActive = curPhase === 'closing' || curPhase === 'lifting' || curPhase === 'carrying';
              const overloaded = magnetOverloadTimer > 0;
              if (magnetCoilMat) {
                magnetCoilMat.emissive.set(overloaded ? '#ef4444' : magActive ? '#38bdf8' : '#ea580c');
                magnetCoilMat.emissiveIntensity = overloaded ? 1.8 : magActive ? 1.35 : 0.3;
              }
              if (magnetBeaconMat) {
                const blink = overloaded && Math.floor(now / 90) % 2 === 0;
                magnetBeaconMat.color.set(overloaded ? '#ef4444' : magActive ? '#38bdf8' : '#f97316');
                magnetBeaconMat.emissive.set(overloaded ? '#dc2626' : magActive ? '#0ea5e9' : '#c2410c');
                magnetBeaconMat.emissiveIntensity = overloaded ? (blink ? 2.2 : 0.4) : magActive ? 1.5 : 0.35;
              }
              for (const ring of magnetFieldRings) {
                if (magActive) {
                  ring.mesh.visible = true;
                  const tWave = ((now / 750) + ring.phaseOffset) % 1;
                  ring.mesh.position.y = -0.34 - tWave * 0.36;
                  const s = 0.85 + tWave * 0.75;
                  ring.mesh.scale.set(s, s, 1);
                  ring.mat.color.set(overloaded ? '#ef4444' : '#38bdf8');
                  ring.mat.opacity = (1 - tWave) * (overloaded ? 0.9 : 0.75);
                } else {
                  ring.mesh.visible = false;
                }
              }
              if (magnetSparkGroup) {
                magnetSparkGroup.visible = magActive && overloaded;
                if (magnetSparkGroup.visible) {
                  magnetSparkGroup.rotation.y = (now / 40) % (Math.PI * 2);
                }
              }
            }
            if (seesawPlankBody && seesawPlankMesh) {
              const sp = seesawPlankBody.translation();
              const sq = seesawPlankBody.rotation();
              seesawPlankMesh.position.set(sp.x, sp.y, sp.z);
              seesawPlankMesh.quaternion.set(sq.x, sq.y, sq.z, sq.w);
            }
            for (const w of seesawWeights) {
              const wp = w.body.translation();
              const wq = w.body.rotation();
              w.mesh.position.set(wp.x, wp.y, wp.z);
              w.mesh.quaternion.set(wq.x, wq.y, wq.z, wq.w);
            }
            for (const b of magnetBalls) {
              const bp = b.body.translation();
              const bq = b.body.rotation();
              b.mesh.position.set(bp.x, bp.y, bp.z);
              b.mesh.quaternion.set(bq.x, bq.y, bq.z, bq.w);
            }

            if (!isAimingPhase) {
              for (const ent of prizeEntities.values()) {
                const pp = ent.body.translation();
                const pq = ent.body.rotation();
                ent.mesh.position.set(pp.x, pp.y, pp.z);
                ent.mesh.quaternion.set(pq.x, pq.y, pq.z, pq.w);

                if (!sim.wonSet.has(ent.data.id) && pp.y < GACHA_PHYSICS.DROP_Y_THRESHOLD) {
                  sim.wonSet.add(ent.data.id);
                  setDroppedThisTurn(sim.wonSet.size);
                  triggerFinishWin(ent.data.rarity);
                } else if (
                  !isFourProngMachine &&
                  !sim.wonSet.has(ent.data.id) &&
                  !sim.nearNearTriggeredThisTurn &&
                  (curPhase === 'releasing' || curPhase === 'settling') &&
                  sim.phaseTimer >= 0.22
                ) {
                  const dims = getBoxDimensions(ent.data.slotIndex);
                  if (isPrizeSpanningRedAndBlueBar(pp, pq, dims, GACHA_PHYSICS.DROP_Y_THRESHOLD, redBarHalfZRef.current)) {
                    sim.nearNearTriggeredThisTurn = true;
                    triggerNearNear();
                  }
                }
              }
            }
          } else if ((isPusherMachine && pusherBody) || isSeesawMachine || isMagnetMachine) {
            // 대기(idle) 중에도 밀대는 계속 왕복하므로, 밀판 위 캡슐이 실제로 밀려서 떨어지도록
            // 물리 스텝과 메쉬 동기화를 계속 돌려준다 (단, 턴이 시작된 게 아니므로 당첨 판정은 하지 않음)
            sim.stepAccum += dt;
            const fixedStep = 1 / 120;
            let steps = 0;
            while (sim.stepAccum >= fixedStep && steps < 6) {
              world.step();
              sim.stepAccum -= fixedStep;
              steps++;
            }

            if (isMagnetMachine) {
              if (magnetCoilMat) {
                magnetCoilMat.emissive.set('#ea580c');
                magnetCoilMat.emissiveIntensity = 0.25;
              }
              if (magnetBeaconMat) {
                magnetBeaconMat.color.set('#f97316');
                magnetBeaconMat.emissive.set('#c2410c');
                magnetBeaconMat.emissiveIntensity = 0.35;
              }
              for (const ring of magnetFieldRings) ring.mesh.visible = false;
              if (magnetSparkGroup) magnetSparkGroup.visible = false;
            }
            if (seesawPlankBody && seesawPlankMesh) {
              const sp = seesawPlankBody.translation();
              const sq = seesawPlankBody.rotation();
              seesawPlankMesh.position.set(sp.x, sp.y, sp.z);
              seesawPlankMesh.quaternion.set(sq.x, sq.y, sq.z, sq.w);
            }
            for (const w of seesawWeights) {
              const wp = w.body.translation();
              const wq = w.body.rotation();
              w.mesh.position.set(wp.x, wp.y, wp.z);
              w.mesh.quaternion.set(wq.x, wq.y, wq.z, wq.w);
            }
            for (const b of magnetBalls) {
              const bp = b.body.translation();
              const bq = b.body.rotation();
              b.mesh.position.set(bp.x, bp.y, bp.z);
              b.mesh.quaternion.set(bq.x, bq.y, bq.z, bq.w);
            }
            for (const ent of prizeEntities.values()) {
              const pp = ent.body.translation();
              const pq = ent.body.rotation();
              ent.mesh.position.set(pp.x, pp.y, pp.z);
              ent.mesh.quaternion.set(pq.x, pq.y, pq.z, pq.w);
            }
          }

          if (tuningRef.current.showColliders) {
            const { vertices, colors } = world.debugRender();
            debugLinesGeo.setAttribute('position', new THREE.BufferAttribute(vertices, 3));
            debugLinesGeo.setAttribute('color', new THREE.BufferAttribute(colors, 4));
            debugLinesMesh.visible = true;
          } else {
            debugLinesMesh.visible = false;
          }

          const hp = headBody.translation();
          const hq = headBody.rotation();
          ufoHeadGroup.position.set(hp.x, hp.y, hp.z);
          ufoHeadGroup.quaternion.set(hq.x, hq.y, hq.z, hq.w);

          const lp = leftArm.body.translation();
          const lq = leftArm.body.rotation();
          leftArmVisual.position.set(lp.x, lp.y, lp.z);
          leftArmVisual.quaternion.set(lq.x, lq.y, lq.z, lq.w);

          const rp = rightArm.body.translation();
          const rq = rightArm.body.rotation();
          rightArmVisual.position.set(rp.x, rp.y, rp.z);
          rightArmVisual.quaternion.set(rq.x, rq.y, rq.z, rq.w);

          let bpArm: { x: number; y: number; z: number } | null = null;
          let bqArm: { x: number; y: number; z: number; w: number } | null = null;
          if (backArm && backArmVisual) {
            bpArm = backArm.body.translation();
            bqArm = backArm.body.rotation();
            backArmVisual.position.set(bpArm.x, bpArm.y, bpArm.z);
            backArmVisual.quaternion.set(bqArm.x, bqArm.y, bqArm.z, bqArm.w);
          }
          let fpArm: { x: number; y: number; z: number } | null = null;
          let fqArm: { x: number; y: number; z: number; w: number } | null = null;
          if (frontArm && frontArmVisual) {
            fpArm = frontArm.body.translation();
            fqArm = frontArm.body.rotation();
            frontArmVisual.position.set(fpArm.x, fpArm.y, fpArm.z);
            frontArmVisual.quaternion.set(fqArm.x, fqArm.y, fqArm.z, fqArm.w);
          }

          gantryBeam.position.z = sim.gantryZ;
          trolleyMesh.position.set(sim.gantryX, 3.82, sim.gantryZ);

          tmpThreePosA.set(sim.gantryX, 3.79, sim.gantryZ);
          tmpThreePosB.set(hp.x, hp.y + 0.22, hp.z);
          tmpThreeDir.subVectors(tmpThreePosB, tmpThreePosA);
          const cableLen = Math.max(0.08, tmpThreeDir.length());
          cableMesh.scale.set(1, cableLen, 1);
          cableMesh.position.lerpVectors(tmpThreePosA, tmpThreePosB, 0.5);
          tmpThreeDir.normalize();
          tmpThreeQuat.setFromUnitVectors(tmpThreeUp, tmpThreeDir);
          cableMesh.quaternion.copy(tmpThreeQuat);

          const showAim =
            curPhase === 'free_move' ||
            curPhase === 'ready_right' ||
            curPhase === 'moving_right' ||
            curPhase === 'ready_up' ||
            curPhase === 'moving_up';
          aimRing.visible = showAim;
          aimBeam.visible = showAim;
          if (showAim) {
            updateAimLaser(hp.x, hp.y, hp.z);
          }

          const desiredPose = getCameraPose(
            cameraViewRef.current,
            viewportW,
            viewportH,
            frontTiptoeDegRef.current
          );
          const lerpAlpha = Math.min(1, rawDt * 8.5);
          camera.position.lerp(desiredPose.pos, lerpAlpha);
          currentLookAt.lerp(desiredPose.look, lerpAlpha);
          camera.lookAt(currentLookAt);

          for (const ent of prizeEntities.values()) {
            const rarity = ent.data.rarity;
            if (rarity !== 'gold' && rarity !== 'rainbow') continue;
            for (const ch of ent.mesh.children) {
              if (ch.userData.rarityAura && ch instanceof THREE.Mesh && ch.material instanceof THREE.MeshBasicMaterial) {
                ch.material.opacity = 0.20 + 0.16 * (0.5 + 0.5 * Math.sin(now / 160));
                if (rarity === 'rainbow') {
                  ch.material.color.setHSL(((now / 1500) % 1), 0.92, 0.62);
                }
              } else if (ch.userData.rarityEdge === 'rainbow' && ch instanceof THREE.LineSegments && ch.material instanceof THREE.LineBasicMaterial) {
                ch.material.color.setHSL((((now / 1500) + 0.5) % 1), 0.95, 0.72);
              }
            }
          }

          // 실시간 관전 브로드캐스트 (~13fps, 비동기 non-blocking)
          if (
            !sandboxModeRef.current &&
            isMyTurnRef.current &&
            curPhase !== 'idle' &&
            !livePostInFlightRef.current &&
            now - lastLivePostTimeRef.current >= 75
          ) {
            lastLivePostTimeRef.current = now;
            livePostInFlightRef.current = true;
            const liveItems = Array.from(prizeEntities.values()).map((ent) => {
              const ep = ent.body.translation();
              const eq = ent.body.rotation();
              return {
                id: ent.data.id,
                position: [
                  Number(ep.x.toFixed(3)),
                  Number(ep.y.toFixed(3)),
                  Number(ep.z.toFixed(3)),
                ],
                quaternion: [
                  Number(eq.x.toFixed(4)),
                  Number(eq.y.toFixed(4)),
                  Number(eq.z.toFixed(4)),
                  Number(eq.w.toFixed(4)),
                ],
              };
            });
            fetch('/api/gacha/live', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                machineIndex: machineIndexRef.current,
                turnKey: turnKeyRef.current || '',
                member: selectedMemberRef.current,
                phase: curPhase,
                gantryX: Number(sim.gantryX.toFixed(3)),
                gantryZ: Number(sim.gantryZ.toFixed(3)),
                headPos: [Number(hp.x.toFixed(3)), Number(hp.y.toFixed(3)), Number(hp.z.toFixed(3))],
                headQuat: [Number(hq.x.toFixed(4)), Number(hq.y.toFixed(4)), Number(hq.z.toFixed(4)), Number(hq.w.toFixed(4))],
                leftArmPos: [Number(lp.x.toFixed(3)), Number(lp.y.toFixed(3)), Number(lp.z.toFixed(3))],
                leftArmQuat: [Number(lq.x.toFixed(4)), Number(lq.y.toFixed(4)), Number(lq.z.toFixed(4)), Number(lq.w.toFixed(4))],
                rightArmPos: [Number(rp.x.toFixed(3)), Number(rp.y.toFixed(3)), Number(rp.z.toFixed(3))],
                rightArmQuat: [Number(rq.x.toFixed(4)), Number(rq.y.toFixed(4)), Number(rq.z.toFixed(4)), Number(rq.w.toFixed(4))],
                ...(bpArm && bqArm
                  ? {
                      backArmPos: [Number(bpArm.x.toFixed(3)), Number(bpArm.y.toFixed(3)), Number(bpArm.z.toFixed(3))],
                      backArmQuat: [Number(bqArm.x.toFixed(4)), Number(bqArm.y.toFixed(4)), Number(bqArm.z.toFixed(4)), Number(bqArm.w.toFixed(4))],
                    }
                  : {}),
                ...(fpArm && fqArm
                  ? {
                      frontArmPos: [Number(fpArm.x.toFixed(3)), Number(fpArm.y.toFixed(3)), Number(fpArm.z.toFixed(3))],
                      frontArmQuat: [Number(fqArm.x.toFixed(4)), Number(fqArm.y.toFixed(4)), Number(fqArm.z.toFixed(4)), Number(fqArm.w.toFixed(4))],
                    }
                  : {}),
                items: liveItems,
                effect: liveEffectRef.current.effect,
                effectSeq: liveEffectRef.current.seq,
              }),
            })
              .catch(() => {})
              .finally(() => {
                livePostInFlightRef.current = false;
              });
          }

          renderer!.render(scene, camera);
        };

        animId = requestAnimationFrame(animate);

        handleResize = () => {
          if (!container || !renderer) return;
          const w = container.clientWidth || 720;
          const h = container.clientHeight || 460;
          applyResponsiveCamera(w, h, false);
          renderer.setSize(w, h);
        };
        window.addEventListener('resize', handleResize);
        const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(() => handleResize?.()) : null;
        if (ro && container) ro.observe(container);
        const origHandleResize = handleResize;
        handleResize = () => {
          origHandleResize?.();
        };
        (container as any).__rapierRo = ro;
      })
      .catch((err) => {
        console.error('Rapier3D init failed:', err);
        if (!disposed) setEngineError(String(err?.message || err));
      });

    return () => {
      disposed = true;
      simControlRef.current = null;
      cancelAnimationFrame(animId);
      if (handleResize) window.removeEventListener('resize', handleResize);
      try {
        (container as any).__rapierRo?.disconnect();
      } catch {}
      if (renderer) {
        renderer.dispose();
        if (renderer.domElement.parentNode === container) {
          container.removeChild(renderer.domElement);
        }
      }
      if (worldRef) {
        try {
          worldRef.free();
        } catch {}
      }
      setEngineReady(false);
    };
  }, [machineIndex, isMiniGameActive, playTone, setCranePhase, triggerExtremeDrr, triggerBalanceCatch, triggerNearNear, triggerFinishWin, triggerStrongGrip]);

  const isCraneLockedToFront = isMyTurn || isFinishing || phase !== 'idle';
  const canPreviewBeforeMove =
    isMyTurn &&
    !isFinishing &&
    (sessionProgress?.current ?? 1) > 1 &&
    (phase === 'ready_right' || (phase === 'free_move' && !freeMovedInTurn));
  const showCameraButtons = !isCraneLockedToFront || canPreviewBeforeMove;
  // 🏛️ 위쪽 오락실 메뉴의 화면 전환 요청
  useEffect(() => {
    if (!navRequest?.nonce) return;
    const k = navRequest.kind;
    if (k === 'spectate') {
      const live = machineSummaries.filter((m) => Boolean(m.lockedBy) && !m.suspended);
      setShowSlotMachine(false);
      setShowJanken(false);
      setShowPachinko(false);
      setShowRoulette(false);
      setShowMedal(false); setShowHoldem(false); setShowDarts(false); setShowBigDoll(false);
      if (live.length === 0) setSpectateWaiting((v) => !v);
      else if (live.length === 1) onSelectMachine?.(live[0].index);
      else setIsSpectatePickerOpen(true);
      return;
    }
    setShowSlotMachine(k === 'slot');
    setShowJanken(k === 'janken');
    setShowPachinko(k === 'pachinko');
    setShowRoulette(k === 'roulette');
    setShowMedal(k === 'medal');
    setShowHoldem(k === 'holdem');
    setShowDarts(k === 'darts');
    setShowBigDoll(k === 'bigdoll' || k === 'bigreze');
    if (k === 'bigdoll' || k === 'bigreze') setBigDollKey(k);
    if (k !== 'machine') setSpectateWaiting(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navRequest?.nonce]);
  useEffect(() => {
    onViewChange?.(showBigDoll ? bigDollKey : showDarts ? 'darts' : showHoldem ? 'holdem' : showSlotMachine ? 'slot' : showJanken ? 'janken' : showPachinko ? 'pachinko' : showRoulette ? 'roulette' : showMedal ? 'medal' : 'machine');
  }, [showSlotMachine, showJanken, showPachinko, showRoulette, showMedal, showHoldem, showDarts, showBigDoll, bigDollKey, onViewChange]);

  // 다음 순번 예약 현황 (현재 가챠판)
  const curReservation = machineSummaries.find((m) => m.index === machineIndex);
  const reservationQueue = curReservation?.queue || [];
  const myQueuePos = reservationQueue.indexOf(selectedMember) + 1;
  const holdUntil = myReservationHold ?? (reservedForOther ? curReservation?.hold?.until ?? null : null);
  const [holdNow, setHoldNow] = useState(() => Date.now());
  useEffect(() => {
    if (!holdUntil) return;
    setHoldNow(Date.now());
    const t = setInterval(() => setHoldNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [holdUntil]);
  const holdRemainSec = holdUntil ? Math.max(0, Math.ceil((holdUntil - (holdNow + serverClockOffset)) / 1000)) : 0;
  // 내 예약 차례가 오면 미니게임·관전 화면을 닫고 가챠판으로 복귀
  useEffect(() => {
    if (!myReservationHold) return;
    setShowSlotMachine(false);
    setShowJanken(false);
    setShowPachinko(false);
                  setShowMedal(false); setShowHoldem(false); setShowDarts(false); setShowBigDoll(false);
    setShowRoulette(false);
    setSpectateWaiting(false);
    setIsSpectatePickerOpen(false);
    playTone(880, 0.12);
    setTimeout(() => playTone(1175, 0.16), 140);
  }, [myReservationHold, playTone]);

  // 관전(대기) 자동 전환: 대기 중 누군가 플레이를 시작하면 바로 그 기기로 이동해 관전
  const liveMachineKey = machineSummaries
    .filter((m) => Boolean(m.lockedBy) && !m.suspended)
    .map((m) => m.index)
    .join(',');
  useEffect(() => {
    if (!spectateWaiting) return;
    if (isCraneLockedToFront) {
      setSpectateWaiting(false);
      return;
    }
    const live = liveMachineKey ? liveMachineKey.split(',').map(Number) : [];
    if (live.length === 0) return;
    setSpectateWaiting(false);
    setShowSlotMachine(false);
    setShowJanken(false);
    setShowPachinko(false);
                  setShowMedal(false); setShowHoldem(false); setShowDarts(false); setShowBigDoll(false);
    setShowRoulette(false);
    if (live.length === 1) onSelectMachine?.(live[0]);
    else setIsSpectatePickerOpen(true);
  }, [spectateWaiting, liveMachineKey, isCraneLockedToFront, onSelectMachine]);
  // 다른 기기/미니게임을 직접 고르면 대기 해제
  useEffect(() => {
    setSpectateWaiting(false);
  }, [machineIndex]);
  useEffect(() => {
    if (showSlotMachine || showJanken || showPachinko || showRoulette || showMedal || showHoldem || showDarts || showBigDoll) setSpectateWaiting(false);
  }, [showSlotMachine, showJanken, showPachinko, showRoulette, showMedal, showHoldem, showDarts, showBigDoll]);

  // 피규어 → / ↑ 버튼: "누르고 있는 동안만" 이동.
  // - 포인터 캡처로 손가락/커서가 버튼 밖으로 살짝 벗어나도(버튼이 눌림 효과로 줄어드는 경우 포함) 떼기로 보지 않는다.
  // - 실제로 손을 뗀 그 포인터의 pointerup 에서만 정지/하강한다 (mouseleave·touchcancel 로는 하강하지 않음).
  // - 브라우저가 터치를 취소해 떼기 신호를 못 받으면, 끝까지 이동 후 끝에서 잠시 기다렸다가 하강한다.
  const holdPointerRef = useRef<{ id: number; dir: 'right' | 'up' } | null>(null);
  const [upAtLimit, setUpAtLimit] = useState(false);

  const beginFigureHold = (dir: 'right' | 'up', e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (holdPointerRef.current) return; // 다른 손가락이 이미 누르고 있음
    if (cameraViewRef.current !== 'front') {
      setCameraView('front');
      cameraViewRef.current = 'front';
      return;
    }
    const ready = dir === 'right' ? 'ready_right' : 'ready_up';
    if (phaseRef.current !== ready) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    holdPointerRef.current = { id: e.pointerId, dir };
    if (dir === 'right') {
      setCranePhase('moving_right');
      playTone(350, 0.06);
    } else {
      setCranePhase('moving_up');
      playTone(420, 0.06);
    }
  };

  const endFigureHold = (dir: 'right' | 'up') => {
    const h = holdPointerRef.current;
    if (!h || h.dir !== dir) return;
    holdPointerRef.current = null;
    if (dir === 'right' && phaseRef.current === 'moving_right') {
      setCranePhase('ready_up');
      playTone(520, 0.08);
    } else if (dir === 'up' && phaseRef.current === 'moving_up') {
      simControlRef.current?.startDescending();
    }
  };
  const endFigureHoldRef = useRef(endFigureHold);
  endFigureHoldRef.current = endFigureHold;

  const releaseFigurePointer = (e: React.PointerEvent<HTMLButtonElement>) => {
    const h = holdPointerRef.current;
    if (h && h.id === e.pointerId) endFigureHoldRef.current(h.dir);
  };

  // 버튼이 아닌 곳에서 손을 떼는 경우까지 확실히 잡기 위한 전역 백업
  useEffect(() => {
    const onUp = (e: PointerEvent) => {
      const h = holdPointerRef.current;
      if (h && h.id === e.pointerId) endFigureHoldRef.current(h.dir);
    };
    window.addEventListener('pointerup', onUp, true);
    return () => window.removeEventListener('pointerup', onUp, true);
  }, []);

  // 이동 단계가 끝나면(끝 도달·하강 시작 등) 남은 누름 상태 정리
  useEffect(() => {
    if (phase !== 'moving_right' && phase !== 'moving_up') holdPointerRef.current = null;
    if (phase !== 'moving_up') setUpAtLimit(false);
  }, [phase]);

  // Unity: 안쪽 끝에 도달 → "손 떼면 하강" 안내
  useEffect(() => {
    const onLimit = () => {
      if (phaseRef.current === 'moving_up') setUpAtLimit(true);
    };
    window.addEventListener('aial-crane-limit-up', onLimit);
    return () => window.removeEventListener('aial-crane-limit-up', onLimit);
  }, []);

  const [isFocusedMode, setIsFocusedMode] = useState(false);
  const isFocusedModeRef = useRef(false);
  const isMyTurnKeyLockRef = useRef(false);
  useEffect(() => {
    isFocusedModeRef.current = isFocusedMode;
  }, [isFocusedMode]);
  useEffect(() => {
    isMyTurnKeyLockRef.current = isMyTurn || isFinishing;
    if (typeof window !== 'undefined' && window.innerWidth >= 768) {
      if (isMyTurn) {
        setIsFocusedMode(true);
      } else if (!isFinishing) {
        setIsFocusedMode(false);
      }
    }
  }, [isMyTurn, isFinishing]);

  useEffect(() => {
    if (!isFocusedMode || typeof document === 'undefined') return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isFocusedMode]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isTyping = Boolean(
        target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)
      );

      // 데스크톱 플레이 중 또는 집중 확대 모드에서는 방향키/스페이스로 브라우저가 스크롤되지 않도록 완전 차단 (key repeat 포함!)
      if (
        !isTyping &&
        (isMyTurnKeyLockRef.current || isFocusedModeRef.current) &&
        (e.key === 'ArrowUp' ||
          e.key === 'ArrowDown' ||
          e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight' ||
          e.key === ' ' ||
          (e.key === 'Enter' && (phaseRef.current === 'free_move' || phaseRef.current === 'descending')))
      ) {
        e.preventDefault();
      }

      if (e.key === 'Escape' && isFocusedModeRef.current && !isMyTurnKeyLockRef.current) {
        e.preventDefault();
        setIsFocusedMode(false);
        return;
      }

      if (e.repeat || isTyping) return;
      if (
        (phaseRef.current === 'lifting' || phaseRef.current === 'carrying') &&
        isSeesawSlot(machineIndexRef.current) &&
        seesawHoldingPrizeRef.current &&
        !seesawLaunchQueuedRef.current &&
        (e.key === ' ' || e.key === 'Enter')
      ) {
        e.preventDefault();
        handleSeesawDropToLaunch();
        return;
      }
      if (phaseRef.current === 'descending' && (e.key === ' ' || e.key === 'Enter')) {
        e.preventDefault();
        handleStopDescend();
        return;
      }
      if (phaseRef.current === 'free_move' && isCutMachineRef.current) {
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          handleCut();
        }
        return;
      }
      if (phaseRef.current === 'free_move') {
        if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
          e.preventDefault();
          setFreeDir('up', true);
          playTone(420, 0.04);
          return;
        }
        if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
          e.preventDefault();
          setFreeDir('down', true);
          playTone(380, 0.04);
          return;
        }
        if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
          e.preventDefault();
          setFreeDir('left', true);
          playTone(340, 0.04);
          return;
        }
        if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
          e.preventDefault();
          setFreeDir('right', true);
          playTone(360, 0.04);
          return;
        }
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          handlePlushGrab();
          return;
        }
      }
      if ((e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') && phaseRef.current === 'ready_right') {
        e.preventDefault();
        if (cameraViewRef.current !== 'front') {
          setCameraView('front');
          cameraViewRef.current = 'front';
          return;
        }
        setCranePhase('moving_right');
        playTone(350, 0.06);
      } else if ((e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') && phaseRef.current === 'ready_up') {
        e.preventDefault();
        if (cameraViewRef.current !== 'front') {
          setCameraView('front');
          cameraViewRef.current = 'front';
          return;
        }
        setCranePhase('moving_up');
        playTone(420, 0.06);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') {
        setFreeDir('up', false);
      } else if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') {
        setFreeDir('down', false);
      } else if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') {
        setFreeDir('left', false);
      } else if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') {
        setFreeDir('right', false);
      }
      if ((e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') && phaseRef.current === 'moving_right') {
        e.preventDefault();
        setCranePhase('ready_up');
        playTone(520, 0.08);
      } else if ((e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') && phaseRef.current === 'moving_up') {
        e.preventDefault();
        simControlRef.current?.startDescending();
      }
    };

    window.addEventListener('keydown', onKeyDown, { passive: false });
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', clearFreeMove);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearFreeMove);
    };
  }, [playTone, setCranePhase, setFreeDir, clearFreeMove, handlePlushGrab, handleStopDescend, handleCut]);

  const phaseBannerText = (() => {
    if (engineError) return `❌ ${isUnityMachine(machineIndex) ? 'Unity' : 'Rapier3D'} 초기화 오류: ${engineError}`;
    if (!engineReady) return isUnityMachine(machineIndex) ? '⚙️ Unity WebGL 크레인 엔진 로딩 중...' : '⚙️ Rapier3D Rust WASM 물리 엔진 로딩 중...';
    if (lockedByOther) return `🔒 현재 ${lockedByOther}님이 크레인을 조작 중입니다...`;
    const isPusherCur = isPusherSlot(machineIndex);
    const isPlushCur = isPlushSlot(machineIndex);
    switch (phase) {
      case 'idle':
        if (isCutMachine) return '하단 [가챠 시작]을 누르면 천장 칼날 바가 좌우로 움직여요. 줄을 지나갈 때 CUT!';
        return isPusherCur
          ? '하단 [가챠 시작]을 눌러 포켓몬 캡슐을 집어 밀판 위로 올리세요!'
          : `하단 [가챠 시작]을 눌러 ${isUnityMachine(machineIndex) ? 'Unity' : 'Rapier3D'} UFO 브릿지 크레인을 조작하세요!`;
      case 'free_move':
        if (isCutMachine) return '🔪 칼날 바가 줄을 지나가는 순간 [CUT] (또는 Space)! 줄이 빨강이 된 뒤 한 번 더 맞히면 끊어져요!';
        return isPusherCur
          ? '🕹️ 상하좌우(↑↓←→)로 우측 캡슐을 조준한 뒤 [가챠] 버튼(또는 Space)으로 밀판 위에 올리세요!'
          : '🕹️ 상하좌우(↑↓←→)로 원하는 인형 위를 조준한 뒤 [가챠] 버튼(또는 Space)을 누르세요!';
      case 'ready_right':
        return '1단계: [➡ 우측 이동] 버튼을 꾹 눌렀다가 원하는 X 위치에서 떼세요!';
      case 'moving_right':
        return '➡ 오른쪽으로 이동 중... 손을 떼면 X 좌표가 고정됩니다!';
      case 'ready_up':
        return '2단계: [⬆ 안쪽(위) 이동] 버튼을 꾹 눌렀다가 원하는 Z 위치에서 떼세요!';
      case 'moving_up':
        return '⬆ 안쪽으로 이동 중... 손을 떼면 즉시 하강하여 집게가 작동합니다!';
      case 'descending':
        return '⬇ Prismatic 윈치 크레인이 하강하고 있습니다...';
      case 'closing':
        return isPusherCur
          ? '🤏 4방향 스틸 집게로 포켓몬 캡슐을 잡는 중...'
          : isPlushCur
          ? '🤏 4방향 스틸 집게로 인형을 집는 중...'
          : '🤏 실제 Revolute 모터 집게로 상자를 잡는 중...';
      case 'lifting':
        return isPusherCur
          ? '⬆ 포켓몬 캡슐을 들어올려 밀판 위로 이동 준비 중...'
          : isPlushCur
          ? '⬆ 인형을 집어 들어올리는 중...'
          : '⬆ 물리 마찰과 토크로 상자를 들어올리고 있습니다!';
      case 'carrying':
        return isPusherCur
          ? '⚡ 바리케이트를 넘어 밀판 위로 캡슐을 운반하는 중...'
          : '🎁 인형을 문 채 배출구(구멍) 위로 운반하는 중...';
      case 'releasing':
      case 'settling':
        return droppedThisTurn > 0
          ? isPusherCur
            ? '🎉 밀판에서 포켓몬 캡슐이 투입구로 떨어졌습니다!! 결과 저장 중...'
            : isPlushCur
            ? '🎉 배출구로 인형이 떨어졌습니다!! 결과 저장 중...'
            : '🎉 Bar 사이로 상자가 떨어졌습니다!! 결과 저장 중...'
          : isPusherCur
          ? '⚡ 밀판이 캡슐을 앞으로 밀어내는 중...'
          : isPlushCur
          ? '⚖️ 인형이 자리를 잡는 중...'
          : '⚖️ 상자가 Bar 위에서 흔들리며 자리를 잡는 중...';
    }
  })();

  return (
    <div
      id="aial-machine-stage"
      className={
        isFocusedMode
          ? 'fixed inset-0 z-[60] bg-slate-950/95 backdrop-blur-md p-3 sm:p-5 flex items-center justify-center'
          : 'w-full'
      }
    >
    <div
      className={
        isFocusedMode
          ? 'w-full max-w-5xl h-full max-h-[94vh] rounded-3xl overflow-hidden border-2 border-emerald-400/60 bg-slate-950 shadow-2xl shadow-emerald-950/50 flex flex-col'
          : 'w-full rounded-3xl overflow-hidden border border-emerald-500/35 bg-slate-950 shadow-2xl shadow-emerald-950/30'
      }
    >
      <div className="px-4 py-2.5 bg-slate-900/95 border-b border-slate-800 space-y-2 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {showBigDoll ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-fuchsia-500/15 border border-fuchsia-400/50 text-fuchsia-100 text-[11px] font-black shrink-0">
                🧸 {BIG_DOLLS[bigDollKey].name} <span className="text-slate-300 font-bold hidden sm:inline">· 10.00±0.05초에 STOP</span>
              </span>
            ) : showDarts ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/50 text-amber-100 text-[11px] font-black shrink-0">
                🎯 다트 <span className="text-slate-300 font-bold hidden sm:inline">· 카운트업 3발</span>
              </span>
            ) : showHoldem ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/50 text-amber-100 text-[11px] font-black shrink-0">
                🃏 텍사스 홀덤 <span className="text-slate-300 font-bold hidden sm:inline">· 딜러 1:1 얼티밋 · 👥 멀티 테이블</span>
              </span>
            ) : showSlotMachine ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-red-500/15 border border-red-400/50 text-amber-300 text-[11px] font-black shrink-0">
                🎰 777 슬롯머신
              </span>
            ) : showJanken ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-blue-500/15 border border-blue-400/50 text-yellow-200 text-[11px] font-black shrink-0">
                ✊ 짱켄맨
              </span>
            ) : showPachinko ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/50 text-emerald-100 text-[11px] font-black shrink-0">
                🪙 파친코 {pachinkoBalls > 0 && <span className="text-amber-300">· 구슬 {pachinkoBalls}개</span>}
              </span>
            ) : showRoulette ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-rose-500/15 border border-rose-400/50 text-rose-100 text-[11px] font-black shrink-0">
                🎡 룰렛
              </span>
            ) : showMedal ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/50 text-amber-100 text-[11px] font-black shrink-0">
                🪙 메달 푸셔 <span className="text-slate-300 font-bold hidden sm:inline">· 메달로 캡슐을 밀어 떨어뜨리세요!</span>
              </span>
            ) : (
              <>
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/40 text-emerald-300 text-[11px] font-black shrink-0">
                  <Sparkles className="w-3 h-3" />
                  {machineIndex + 1}/{machineCount}번 판
                </span>
                <span className="text-xs font-black text-amber-300 shrink-0 hidden sm:inline">
                  {machineLabel}
                </span>
                <span className="text-xs font-bold text-slate-200 truncate">{phaseBannerText}</span>
              </>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setIsFocusedMode((v) => !v)}
              className={`hidden sm:inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border text-[11px] font-black transition-colors cursor-pointer ${
                isFocusedMode
                  ? 'bg-emerald-500/20 border-emerald-400/60 text-emerald-200 hover:bg-emerald-500/30'
                  : 'bg-slate-800 border-slate-700 text-slate-300 hover:text-white hover:bg-slate-700'
              }`}
              title={isFocusedMode ? '집중 확대 모드 종료' : '데스크톱 집중 확대 모드 (스크롤 잠금)'}
            >
              {isFocusedMode ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
              <span>{isFocusedMode ? '축소' : '확대'}</span>
            </button>
            <button
              type="button"
              onClick={() => setSoundEnabled((v) => !v)}
              className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 transition-colors cursor-pointer shrink-0"
              title={soundEnabled ? '효과음 끄기' : '효과음 켜기'}
            >
              {soundEnabled ? <Volume2 className="w-4 h-4 text-emerald-400" /> : <VolumeX className="w-4 h-4 text-slate-500" />}
            </button>
          </div>
        </div>

        {!hideMachineNav && machineSummaries.length > 0 && (() => {
          const liveMachines = machineSummaries.filter((m) => Boolean(m.lockedBy) && !m.suspended);
          const categorySummaries = machineSummaries.filter((m) => activeCategory === 'all' || getMachineCategory(m.index) === activeCategory);
          const availableRandomPool = categorySummaries.filter((m) => m.hasStock && !m.suspended);
          const allCount = machineSummaries.length;
          const figureCount = machineSummaries.filter((m) => getMachineCategory(m.index) === 'figure').length;
          const plushCount = machineSummaries.filter((m) => getMachineCategory(m.index) === 'plush').length;
          const pusherCount = machineSummaries.filter((m) => getMachineCategory(m.index) === 'pusher').length;
          const capsuleCount = machineSummaries.filter((m) => getMachineCategory(m.index) === 'capsule').length;
          const specialCount = machineSummaries.filter((m) => getMachineCategory(m.index) === 'special').length;
          const handleSelectCategory = (cat: GachaMachineCategory | 'all') => {
            setShowSlotMachine(false);
            setShowJanken(false);
            setShowPachinko(false);
                  setShowMedal(false); setShowHoldem(false); setShowDarts(false); setShowBigDoll(false);
            setShowRoulette(false);
            setActiveCategory(cat);
            if (cat !== 'all' && getMachineCategory(machineIndex) !== cat) {
              const catList = machineSummaries.filter((m) => getMachineCategory(m.index) === cat);
              const firstGood = catList.find((m) => m.hasStock && !m.suspended) || catList[0];
              if (firstGood) onSelectMachine?.(firstGood.index);
            }
          };
          const scrollTabsBy = (delta: number) => {
            machineTabsRef.current?.scrollBy({ left: delta, behavior: 'smooth' });
          };
          return (
          <div className="space-y-1.5 w-full min-w-0">
            <div className="flex items-center gap-1.5 flex-wrap">
              {(
                [
                  { key: 'all' as const, label: '전체', icon: '🎛️', count: allCount, activeCls: 'bg-emerald-500/25 border-emerald-400 text-emerald-100 shadow-sm shadow-emerald-500/20' },
                  { key: 'figure' as const, label: '피규어', icon: '📦', count: figureCount, activeCls: 'bg-cyan-500/25 border-cyan-400 text-cyan-100 shadow-sm shadow-cyan-500/20' },
                  { key: 'plush' as const, label: '인형', icon: '🧸', count: plushCount, activeCls: 'bg-fuchsia-500/25 border-fuchsia-400 text-fuchsia-100 shadow-sm shadow-fuchsia-500/20' },
                  { key: 'pusher' as const, label: '밀판', icon: '⚡', count: pusherCount, activeCls: 'bg-amber-500/25 border-amber-400 text-amber-100 shadow-sm shadow-amber-500/20' },
                  { key: 'capsule' as const, label: '캡슐', icon: '🎲', count: capsuleCount, activeCls: 'bg-rose-500/25 border-rose-400 text-rose-100 shadow-sm shadow-rose-500/20' },
                  { key: 'special' as const, label: '회전판·기믹 NEW', icon: '🌀', count: specialCount, activeCls: 'bg-violet-500/25 border-violet-400 text-violet-100 shadow-sm shadow-violet-500/20' },
                ] as const
              ).map((tab) => {
                const isCatActive =
                  !showSlotMachine && !showJanken && !showPachinko && !showMedal && !showHoldem && !showDarts && !showBigDoll && !showRoulette && activeCategory === tab.key;
                return (
                  <button
                    key={tab.key}
                    type="button"
                    disabled={isCraneLockedToFront}
                    onClick={() => handleSelectCategory(tab.key)}
                    className={`inline-flex items-center gap-1 px-3 py-1 rounded-xl border text-[11px] font-black transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                      isCatActive
                        ? tab.activeCls
                        : 'bg-slate-950/85 hover:bg-slate-800 border-slate-700/80 text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    <span>{tab.icon}</span>
                    <span>{tab.label}</span>
                    <span className="text-[10px] opacity-75">({tab.count})</span>
                  </button>
                );
              })}
              {/* [gacha2] 미니게임은 기존 gacha 사이트에만 유지 */}
              {!GACHA2_MODE && (<>
              {/* 777 슬롯머신 (캡슐 탭 우측 · 가챠판 머신 목록과 무관한 별도 미니게임, 현재 4600 프로토타입) */}
              <button
                type="button"
                disabled={isCraneLockedToFront}
                onClick={() => {
                  setShowJanken(false);
                  setShowPachinko(false);
                  setShowMedal(false); setShowHoldem(false); setShowDarts(false); setShowBigDoll(false);
                  setShowRoulette(false);
                  setShowSlotMachine((v) => !v);
                }}
                className={`inline-flex items-center gap-1 px-3 py-1 rounded-xl border text-[11px] font-black transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                  showSlotMachine
                    ? 'bg-red-600/30 border-red-400 text-amber-200 shadow-sm shadow-red-600/30'
                    : 'bg-slate-950/85 hover:bg-slate-800 border-slate-700/80 text-slate-400 hover:text-slate-100'
                }`}
                title="777 슬롯머신 (레버 1회 = 가챠권 1장)"
              >
                <span>🎰</span>
                <span>777</span>
                <span className="text-[10px] opacity-75">(1)</span>
              </button>
              {/* 짱켄맨 (777 탭 우측 · 반응속도 가위바위보 미니게임, 현재 4600 프로토타입) */}
              <button
                type="button"
                disabled={isCraneLockedToFront}
                onClick={() => {
                  setShowSlotMachine(false);
                  setShowPachinko(false);
                  setShowMedal(false); setShowHoldem(false); setShowDarts(false); setShowBigDoll(false);
                  setShowRoulette(false);
                  setShowJanken((v) => !v);
                }}
                className={`inline-flex items-center gap-1 px-3 py-1 rounded-xl border text-[11px] font-black transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                  showJanken
                    ? 'bg-blue-600/30 border-blue-400 text-yellow-200 shadow-sm shadow-blue-600/30'
                    : 'bg-slate-950/85 hover:bg-slate-800 border-slate-700/80 text-slate-400 hover:text-slate-100'
                }`}
                title="짱켄맨 (가위바위보 반응속도 게임, 1회 = 가챠권 1장)"
              >
                <span>✊</span>
                <span>짱켄맨</span>
                <span className="text-[10px] opacity-75">(1)</span>
              </button>
              {/* 파친코 (짱켄맨 탭 우측 · 쇠구슬 물리 + 디지털 릴 미니게임, 현재 4600 프로토타입) */}
              <button
                type="button"
                disabled={isCraneLockedToFront}
                onClick={() => {
                  setShowSlotMachine(false);
                  setShowJanken(false);
                  setShowRoulette(false);
                  setShowPachinko((v) => !v);
                }}
                className={`inline-flex items-center gap-1 px-3 py-1 rounded-xl border text-[11px] font-black transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                  showPachinko
                    ? 'bg-emerald-600/30 border-emerald-400 text-emerald-100 shadow-sm shadow-emerald-600/30'
                    : 'bg-slate-950/85 hover:bg-slate-800 border-slate-700/80 text-slate-400 hover:text-slate-100'
                }`}
                title="파친코 (가챠권 1장 = 쇠구슬 10개)"
              >
                <span>🪙</span>
                <span>파친코</span>
                <span className="text-[10px] opacity-75">(1)</span>
              </button>
              {/* 룰렛 (파친코 탭 우측 · 12칸 원판 미니게임) */}
              <button
                type="button"
                disabled={isCraneLockedToFront}
                onClick={() => {
                  setShowSlotMachine(false);
                  setShowJanken(false);
                  setShowPachinko(false);
                  setShowMedal(false); setShowHoldem(false); setShowDarts(false); setShowBigDoll(false);
                  setShowRoulette((v) => !v);
                }}
                className={`inline-flex items-center gap-1 px-3 py-1 rounded-xl border text-[11px] font-black transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                  showRoulette
                    ? 'bg-rose-600/30 border-rose-400 text-rose-100 shadow-sm shadow-rose-600/30'
                    : 'bg-slate-950/85 hover:bg-slate-800 border-slate-700/80 text-slate-400 hover:text-slate-100'
                }`}
                title="룰렛 (가챠권 1장 = 1회 스핀)"
              >
                <span>🎡</span>
                <span>룰렛</span>
                <span className="text-[10px] opacity-75">(1)</span>
              </button>
              {/* 메달 푸셔 (룰렛 탭 우측 · Unity 물리 메달 게임) */}
              <button
                type="button"
                disabled={isCraneLockedToFront}
                onClick={() => {
                  setShowSlotMachine(false);
                  setShowJanken(false);
                  setShowPachinko(false);
                  setShowRoulette(false);
                  setShowMedal((v) => !v);
                }}
                className={`inline-flex items-center gap-1 px-3 py-1 rounded-xl border text-[11px] font-black transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                  showMedal
                    ? 'bg-amber-500/30 border-amber-300 text-amber-100 shadow-sm shadow-amber-500/30'
                    : 'bg-slate-950/85 hover:bg-slate-800 border-slate-700/80 text-slate-400 hover:text-slate-100'
                }`}
                title="메달 푸셔 (가챠권 1장 = 메달 30개)"
              >
                <span>🪙</span>
                <span>메달 푸셔</span>
              </button>
              {/* 🃏 얼티밋 홀덤 (12-05) */}
              <button
                type="button"
                disabled={isCraneLockedToFront}
                onClick={() => setShowHoldem((v) => !v)}
                className={`inline-flex items-center gap-1 px-3 py-1 rounded-xl border text-[11px] font-black transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                  showHoldem
                    ? 'bg-emerald-500/30 border-emerald-300 text-emerald-100 shadow-sm shadow-emerald-500/30'
                    : 'bg-slate-950/85 hover:bg-slate-800 border-slate-700/80 text-slate-400 hover:text-slate-100'
                }`}
                title="얼티밋 홀덤 (딜러와 1:1 · 가챠권 1장 = 칩 10개)"
              >
                <span>🃏</span>
                <span>얼티밋 홀덤</span>
              </button>
              {/* 🎯 다트 (12-06) */}
              <button
                type="button"
                disabled={isCraneLockedToFront}
                onClick={() => setShowDarts((v) => !v)}
                className={`inline-flex items-center gap-1 px-3 py-1 rounded-xl border text-[11px] font-black transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                  showDarts
                    ? 'bg-amber-500/30 border-amber-300 text-amber-100 shadow-sm shadow-amber-500/30'
                    : 'bg-slate-950/85 hover:bg-slate-800 border-slate-700/80 text-slate-400 hover:text-slate-100'
                }`}
                title="다트 카운트업 (가챠권 1장 = 3발)"
              >
                <span>🎯</span>
                <span>다트</span>
                <span className="text-[10px] font-black text-amber-300">NEW</span>
              </button>
              </>)}
            </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 w-full min-w-0">
            <div className="flex items-center gap-1.5 min-w-0 w-full flex-1">
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  disabled={isCraneLockedToFront}
                  onClick={() => {
                    setPickerCategory(activeCategory);
                    setIsMachinePickerOpen(true);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-gradient-to-r from-emerald-500/25 to-cyan-500/25 hover:from-emerald-500/35 hover:to-cyan-500/35 border border-emerald-400/60 text-emerald-200 text-[11px] font-black shrink-0 shadow-sm cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed transition-all"
                  title="가챠판 한눈에 보고 선택하기"
                >
                  <LayoutGrid className="w-3.5 h-3.5" />
                  <span>선택</span>
                </button>
                <button
                  type="button"
                  disabled={isCraneLockedToFront || availableRandomPool.length === 0}
                  onClick={() => {
                    if (availableRandomPool.length === 0) return;
                    const pool =
                      availableRandomPool.length > 1
                        ? availableRandomPool.filter((m) => m.index !== machineIndex)
                        : availableRandomPool;
                    const picked = pool[Math.floor(Math.random() * pool.length)];
                    if (picked) onSelectMachine?.(picked.index);
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-gradient-to-r from-fuchsia-500/25 to-amber-500/25 hover:from-fuchsia-500/35 hover:to-amber-500/35 border border-fuchsia-400/60 text-fuchsia-200 text-[11px] font-black shrink-0 shadow-sm cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-all"
                  title="현재 카테고리의 재고 남은 가챠판 중 랜덤 선택"
                >
                  <Shuffle className="w-3.5 h-3.5" />
                  <span>랜덤</span>
                </button>
                <button
                  type="button"
                  disabled={isCraneLockedToFront}
                  onClick={() => {
                    if (liveMachines.length === 0) {
                      // 대기 모드 토글: 가운데 화면에 안내 → 누군가 시작하면 자동 관전
                      if (spectateWaiting) {
                        setSpectateWaiting(false);
                        return;
                      }
                      setShowSlotMachine(false);
                      setShowJanken(false);
                      setShowPachinko(false);
                  setShowMedal(false); setShowHoldem(false); setShowDarts(false); setShowBigDoll(false);
                      setShowRoulette(false);
                      setSpectateWaiting(true);
                      return;
                    }
                    if (liveMachines.length === 1) {
                      // 777/짱켄맨/파친코 탭을 보고 있는 상태에서 관전을 누르면, 미니게임 탭이
                      // 켜진 채로 남아 크레인 화면으로 전환되지 않는 문제가 있었음 — 반드시 먼저 끈다.
                      setShowSlotMachine(false);
                      setShowJanken(false);
                      setShowPachinko(false);
                  setShowMedal(false); setShowHoldem(false); setShowDarts(false); setShowBigDoll(false);
                      setShowRoulette(false);
                      onSelectMachine?.(liveMachines[0].index);
                      return;
                    }
                    setIsSpectatePickerOpen(true);
                  }}
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-xl border text-[11px] font-black shrink-0 shadow-sm cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed transition-all ${
                    liveMachines.length > 0 || spectateWaiting
                      ? 'bg-gradient-to-r from-rose-500/30 to-amber-500/30 hover:from-rose-500/40 hover:to-amber-500/40 border-rose-400/70 text-rose-100'
                      : 'bg-slate-900/90 hover:bg-slate-800 border-slate-700 text-slate-300'
                  }`}
                  title="진행 중인 가챠 실시간 관전 · 없으면 대기 후 자동 관전"
                >
                  <Radio className={`w-3.5 h-3.5 ${liveMachines.length > 0 || spectateWaiting ? 'text-rose-300 animate-pulse' : 'text-slate-400'}`} />
                  <span>관전(대기){liveMachines.length > 0 ? ` (${liveMachines.length})` : ''}</span>
                </button>
              </div>

              <div className="flex items-center gap-1 min-w-0 flex-1">
                <button
                  type="button"
                  onClick={() => scrollTabsBy(-240)}
                  className="p-1 rounded-lg bg-slate-900/90 hover:bg-slate-800 border border-slate-700/80 text-slate-300 hover:text-white shrink-0 cursor-pointer transition-colors"
                  aria-label="가챠판 목록 왼쪽으로 스크롤"
                  title="왼쪽으로 스크롤"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <div
                  ref={machineTabsRef}
                  onWheel={(e) => {
                    const el = machineTabsRef.current;
                    if (!el) return;
                    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
                      e.preventDefault();
                      el.scrollLeft += e.deltaY;
                    }
                  }}
                  className="flex items-center gap-1.5 overflow-x-auto touch-pan-x pb-0.5 min-w-0 flex-1"
                  style={{ scrollbarWidth: 'thin' }}
                >
                  {categorySummaries.map((ms) => {
                    // 777/짱켄맨/파친코 미니게임이 활성화된 동안에는 직전에 고르던 가챠판이
                    // 여전히 선택된 것처럼 보이면 안 되므로, 미니게임 표시 중엔 전부 비활성 처리
                    const isActive =
                      !showSlotMachine && !showJanken && !showPachinko && !showMedal && !showHoldem && !showDarts && !showBigDoll && ms.index === machineIndex;
                    return (
                      <button
                        key={ms.index}
                        data-machine-idx={ms.index}
                        type="button"
                        disabled={isCraneLockedToFront}
                        onClick={() => onSelectMachine?.(ms.index)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl border text-[11px] font-bold shrink-0 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                          isActive
                            ? 'bg-emerald-500/20 border-emerald-400 text-emerald-200 shadow-sm'
                            : ms.suspended
                            ? 'bg-amber-950/35 hover:bg-amber-950/55 border-amber-500/40 text-amber-300/80'
                            : 'bg-slate-950/80 hover:bg-slate-800 border-slate-800 text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        <span
                          className={`w-1.5 h-1.5 rounded-full ${
                            ms.suspended
                              ? 'bg-amber-400'
                              : ms.lockedBy
                              ? 'bg-rose-400 animate-pulse'
                              : ms.hasStock
                              ? 'bg-emerald-400'
                              : 'bg-slate-600'
                          }`}
                        />
                        <span>{ms.shortName}</span>
                        {ms.suspended ? (
                          <span className="text-[9px] text-amber-300 font-black">점검</span>
                        ) : !ms.hasStock ? (
                          <span className="text-[9px] text-rose-400 font-black">품절</span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={() => scrollTabsBy(240)}
                  className="p-1 rounded-lg bg-slate-900/90 hover:bg-slate-800 border border-slate-700/80 text-slate-300 hover:text-white shrink-0 cursor-pointer transition-colors"
                  aria-label="가챠판 목록 오른쪽으로 스크롤"
                  title="오른쪽으로 스크롤"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {isAdmin && (
              <div className="flex items-center gap-1.5 shrink-0 sm:ml-auto">
                <button
                  type="button"
                  onClick={onAdminRefill}
                  disabled={isRefilling || isResetting || isCraneLockedToFront}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-500/50 text-emerald-300 text-[11px] font-black cursor-pointer disabled:opacity-45 transition-colors"
                >
                  {isRefilling ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <PackagePlus className="w-3.5 h-3.5" />}
                  <span>가챠판 리필</span>
                </button>

                <button
                  type="button"
                  onClick={onAdminReset}
                  disabled={isResetting || isRefilling || isCraneLockedToFront}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/50 text-amber-300 text-[11px] font-black cursor-pointer disabled:opacity-45 transition-colors"
                >
                  {isResetting ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RotateCcw className="w-3.5 h-3.5" />}
                  <span>가챠판 재정렬</span>
                </button>
              </div>
            )}
          </div>
          </div>
          );
        })()}
        {spectateToast && (
          <div className="px-3 py-1.5 rounded-xl bg-slate-800/95 border border-slate-600/80 text-amber-200 text-[11px] font-bold flex items-center justify-between gap-2">
            <span>📡 {spectateToast}</span>
            <button type="button" onClick={() => setSpectateToast('')} className="text-slate-400 hover:text-white cursor-pointer">
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>

      {isAdmin && !sandboxMode && (showSlotMachine || showJanken || showPachinko || showMedal || showHoldem || showDarts) && (
        <div className="px-3 py-1.5 bg-amber-950/30 border-b border-amber-500/30">
          <AdminQuotaReset
            game={showDarts ? 'darts' : showHoldem ? 'holdem' : showSlotMachine ? 'slot' : showJanken ? 'janken' : showPachinko ? 'pachinko' : 'medal'}
            member={selectedMember}
          />
        </div>
      )}
      <div className={`relative w-full bg-[#040c14] select-none overflow-hidden ${isFocusedMode ? 'flex-1 min-h-[360px]' : showBigDoll ? 'h-[560px] sm:h-[620px]' : showDarts ? 'h-[300px] sm:h-[450px]' : showHoldem ? 'h-[640px] sm:h-[660px]' : showSlotMachine ? 'h-[560px] sm:h-[600px]' : showJanken ? 'h-[540px] sm:h-[600px]' : showMedal ? 'h-[520px] sm:h-[560px]' : showPachinko ? 'h-[540px] sm:h-[560px]' : showRoulette ? 'h-[460px] sm:h-[500px]' : isCapsuleSlot(machineIndex) ? 'h-[560px] sm:h-[580px]' : 'h-[300px] sm:h-[450px]'}`}>
      {stageOverlay}
      {miniReplay && (
        <div className="absolute top-2 left-1/2 -translate-x-1/2 z-[46] flex items-center gap-2 max-w-[94%] px-3 py-1.5 rounded-full bg-fuchsia-950/90 border border-fuchsia-400/60 text-white text-[11px] sm:text-xs font-black shadow-xl">
          <span className="shrink-0">🎬 리플레이</span>
          <span className="truncate text-fuchsia-100">
            {miniReplay.member} · {miniReplay.boxLabel} · {new Date(miniReplay.createdAt + 9 * 3600_000).toISOString().slice(5, 16).replace('T', ' ')}
          </span>
          {miniReplay.done && lastMiniReplayRef.current && (
            <button type="button" onClick={() => runMiniReplay(lastMiniReplayRef.current)} className="shrink-0 px-2 py-0.5 rounded-full bg-fuchsia-600 hover:bg-fuchsia-500 cursor-pointer">
              ↻ 다시
            </button>
          )}
          <button type="button" onClick={stopMiniReplay} className="shrink-0 px-2 py-0.5 rounded-full bg-slate-700 hover:bg-slate-600 cursor-pointer" aria-label="리플레이 닫기">
            ✕
          </button>
        </div>
      )}
      {showBigDoll ? (
        <div key={`stage-${bigDollKey}`} className="relative w-full h-full">
          <BigDollStage
            doll={bigDollKey}
            selectedMember={selectedMember}
            selectedMemberTickets={selectedMemberTickets}
            sandboxMode={sandboxMode}
            suspended={suspendedMinigames.includes(bigDollKey as any)}
            playTone={playTone}
            onPlayed={onSlotPlayed}
            corner={renderMiniCorner(BIG_DOLLS[bigDollKey].channel, suspendedMinigames.includes(bigDollKey as any), 0)}
          />
        </div>
      ) : showDarts ? (
        <div key="stage-darts" className="relative w-full h-full">
          <DartsStage
            selectedMember={selectedMember}
            selectedMemberTickets={selectedMemberTickets}
            sandboxMode={sandboxMode}
            suspended={suspendedMinigames.includes('darts' as any)}
            playTone={playTone}
            onPlayed={onPachinkoPlayed}
            corner={renderMiniCorner(24, suspendedMinigames.includes('darts' as any), 0)}
            replay={miniReplay ? dartsReplay : null}
          />
        </div>
      ) : showHoldem ? (
        <div key="stage-holdem" className="relative w-full h-full">
          <HoldemHub
            selectedMember={selectedMember}
            selectedMemberTickets={selectedMemberTickets}
            sandboxMode={sandboxMode}
            suspended={suspendedMinigames.includes('holdem' as any)}
            playTone={playTone}
            onPlayed={onPachinkoPlayed}
            onBackToLobby={onBackToLobby}
            corner={renderMiniCorner(22, suspendedMinigames.includes('holdem' as any), 0)}
            replay={miniReplay ? holdemReplay : null}
            replayFrames={miniReplay ? holdemReplayFrames : null}
          />
        </div>
      ) : showMedal ? (
        <div key="stage-medal" className="relative w-full h-full">
          <MedalPusherStage
            key={miniReplay && medalReplay ? `medal-replay-${medalReplay.nonce}` : 'medal-live'}
            replay={miniReplay ? medalReplay : null}
            onReplayEnd={() => medalReplayDoneRef.current?.()}
            selectedMember={selectedMember}
            selectedMemberTickets={selectedMemberTickets}
            sandboxMode={sandboxMode}
            suspended={suspendedMinigames.includes('medal' as any)}
            playTone={playTone}
            onPlayed={onPachinkoPlayed}
            onBackToLobby={onBackToLobby}
          />
          {/* 2026-12-04: 메달 푸셔에도 응원 · 로비로 나가기 — 아래쪽 [메달 구매] 버튼을 가리지 않게 그 위로 */}
          <div className="absolute inset-x-0 top-0 bottom-[66px] pointer-events-none z-30 [&_button]:pointer-events-auto">
        {onAdminRestock && !sandboxMode && (
            <button
              type="button"
              disabled={isRestocking}
              onClick={() => onAdminRestock('medal')}
              className="absolute bottom-[96px] right-2.5 z-30 inline-flex items-center gap-1 h-9 px-2.5 rounded-2xl bg-emerald-600/90 hover:bg-emerald-500 border border-emerald-300/60 text-white text-[11px] font-black shadow-lg cursor-pointer disabled:opacity-50"
              title="관리자: 모자라면 리필, 가득 차 있으면 원위치 정렬"
            >
              📦 상품 리필
            </button>
          )}
                    {!suspendedMinigames.includes('medal' as any) && <CheerLayer machineIndex={17} member={selectedMember} sandbox={sandboxMode} />}
          {onBackToLobby && (
            <button
              type="button"
              onClick={onBackToLobby}
              className="absolute bottom-[52px] right-2.5 z-30 inline-flex items-center gap-1 h-9 px-2.5 rounded-2xl bg-violet-600/90 hover:bg-violet-500 border border-violet-300/60 text-white text-[11px] font-black shadow-lg cursor-pointer"
              title="3D 오락실 로비로"
            >
              🏛️ 로비로 나가기
            </button>
          )}
          </div>
        </div>
      ) : showPachinko ? (
        <div key="stage-pachinko" className="relative w-full h-full flex items-center justify-center p-2 sm:p-4 bg-gradient-to-b from-[#0a1410] via-[#071008] to-[#030806] overflow-hidden">
          {isPachinkoSuspended && (
            <div className="absolute inset-0 z-40 bg-slate-950 flex flex-col items-center justify-center p-5 text-center space-y-3">
              <LobbyBackButton onClick={onBackToLobby} />
              <div className="w-12 h-12 rounded-2xl bg-amber-500/20 border border-amber-400/50 flex items-center justify-center text-2xl">
                🛠️
              </div>
              <div className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/40 text-amber-300 text-[11px] font-black">
                파친코 운영 중단 · 점검중
              </div>
              <h3 className="text-base sm:text-lg font-black text-white">파친코 점검중입니다</h3>
              <p className="text-xs text-slate-300 max-w-sm leading-relaxed">
                관리자에 의해 파친코만 일시 운영 중단 상태입니다. 상단 탭에서 다른 가챠를 이용해주세요!
              </p>
            </div>
          )}
          {isPachinkoLocked && (
            <div className="absolute inset-0 z-30 bg-slate-950/80 backdrop-blur-md flex flex-col items-center justify-center p-5 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-rose-500/20 border border-rose-400/50 flex items-center justify-center text-2xl">
                🔒
              </div>
              <div className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-rose-500/15 border border-rose-400/40 text-rose-300 text-[11px] font-black">
                다른 멤버 이용 중
              </div>
              <h3 className="text-base sm:text-lg font-black text-white">
                🔒 <span className="text-rose-300">{pachinkoLockedByOther}</span>님이 파친코 진행 중
              </h3>
              <p className="text-xs text-slate-300 max-w-sm leading-relaxed">
                파친코는 한 번에 한 명만 이용할 수 있습니다. {pachinkoLockedByOther}님이 대당첨할 때까지 잠시만 기다려주세요!
              </p>
            </div>
          )}
          <style>{`
            @keyframes pachinko-reel {
              0%, 100% { filter: blur(0px); transform: translateY(0); }
              50% { filter: blur(1.6px); transform: translateY(-1.5px); }
            }
            @keyframes pachinko-fever {
              0%, 100% { transform: scale(1) rotate(-1deg); }
              50% { transform: scale(1.07) rotate(1deg); }
            }
          `}</style>
          <PachinkoBoard
            ref={pachinkoBoardRef}
            // 하루 이용(발사) 한도 초과 시, 보유 구슬이 남아있어도(실패한 발사는 즉시 롤백되므로)
            // 0으로 넘겨 발사 버튼 자체를 비활성화한다 — PachinkoBoard 내부 canLaunch/launchBall
            // 가드가 그대로 재사용되어 추가 발사가 아예 일어나지 않는다.
            ballsRemaining={pachinkoLaunchBlocked ? 0 : pachinkoBalls}
            isFever={pachinkoFever}
            reels={pachinkoReels}
            isSpinning={pachinkoSpinning}
            onChuckerEnter={handlePachinkoChucker}
            onBallLaunched={handlePachinkoBallLaunched}
            soundEnabled={soundEnabled}
            replayFrames={miniReplay ? pachinkoReplayFrames : null}
          />
          {renderMiniCorner(20, isPachinkoSuspended, 0)}
        </div>
      ) : showJanken ? (
        <div key="stage-janken" className="relative w-full h-full">
          <JankenCabinet
            phase={jankenPhase}
            displayHand={jankenPhase === 'cycling' ? JANKEN_CYCLE[jankenHandIndex] : jankenResult ? jankenResult.serverHand : null}
            ledHand={
              jankenPhase === 'cycling' ? (
                <JankenLedHand hand={JANKEN_CYCLE[jankenHandIndex]} />
              ) : jankenResult ? (
                <JankenLedHand hand={jankenResult.serverHand} />
              ) : null
            }
            wheel={JANKEN_FEVER_WHEEL}
            wheelLitIndex={jankenWheelLitIndex}
            winLit={jankenWinLabelsLit}
            loseLit={jankenLoseLabelsLit}
            winFlash={jankenWinFlash}
            loseFlash={jankenLoseFlash}
            result={jankenResult}
            error={jankenError}
            onPick={(h) => handleJankenPick(h)}
            overlay={<>
          {isJankenSuspended && (
            <div className="absolute inset-0 z-40 bg-slate-950 flex flex-col items-center justify-center p-5 text-center space-y-3">
              <LobbyBackButton onClick={onBackToLobby} />
              <div className="w-12 h-12 rounded-2xl bg-amber-500/20 border border-amber-400/50 flex items-center justify-center text-2xl">
                🛠️
              </div>
              <div className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/40 text-amber-300 text-[11px] font-black">
                짱켄맨 운영 중단 · 점검중
              </div>
              <h3 className="text-base sm:text-lg font-black text-white">짱켄맨 점검중입니다</h3>
              <p className="text-xs text-slate-300 max-w-sm leading-relaxed">
                관리자에 의해 짱켄맨만 일시 운영 중단 상태입니다. 상단 탭에서 다른 가챠를 이용해주세요!
              </p>
            </div>
          )}
            </>}
          />
          {renderMiniCorner(19, isJankenSuspended, 0)}
        </div>
      ) : showSlotMachine ? (
        <div key="stage-slot" className="relative w-full h-full">
          <SlotCabinet
            symbols={SLOT_SYMBOLS}
            reels={slotReels}
            spinning={slotSpinning}
            result={slotResult}
            error={slotError}
            canPull={!!selectedMember && (sandboxMode || selectedMemberTickets >= 1)}
            onPull={handleSlotPull}
            overlay={<>
          {isSlotSuspended && (
            <div className="absolute inset-0 z-40 bg-slate-950 flex flex-col items-center justify-center p-5 text-center space-y-3">
              <LobbyBackButton onClick={onBackToLobby} />
              <div className="w-12 h-12 rounded-2xl bg-amber-500/20 border border-amber-400/50 flex items-center justify-center text-2xl">
                🛠️
              </div>
              <div className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/40 text-amber-300 text-[11px] font-black">
                777 슬롯머신 운영 중단 · 점검중
              </div>
              <h3 className="text-base sm:text-lg font-black text-white">777 슬롯머신 점검중입니다</h3>
              <p className="text-xs text-slate-300 max-w-sm leading-relaxed">
                관리자에 의해 777 슬롯머신만 일시 운영 중단 상태입니다. 상단 탭에서 다른 가챠를 이용해주세요!
              </p>
            </div>
          )}
            </>}
          />
          {renderMiniCorner(18, isSlotSuspended, 0)}
        </div>
      ) : showRoulette ? (
        <div key="stage-roulette" className="relative w-full h-full">
          <RouletteCabinet
            wheel={ROULETTE_WHEEL}
            litIndex={rouletteLitIndex}
            spinning={rouletteSpinning}
            spinReq={rouletteSpinReq}
            onSpinEnd={finishRouletteSpin}
            result={rouletteResult}
            error={rouletteError}
            labelOf={rouletteSegmentLabel}
            overlay={<>
          {isRouletteSuspended && (
            <div className="absolute inset-0 z-40 bg-slate-950 flex flex-col items-center justify-center p-5 text-center space-y-3">
              <LobbyBackButton onClick={onBackToLobby} />
              <div className="w-12 h-12 rounded-2xl bg-amber-500/20 border border-amber-400/50 flex items-center justify-center text-2xl">
                🛠️
              </div>
              <div className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/40 text-amber-300 text-[11px] font-black">
                룰렛 운영 중단 · 점검중
              </div>
              <h3 className="text-base sm:text-lg font-black text-white">룰렛 점검중입니다</h3>
              <p className="text-xs text-slate-300 max-w-sm leading-relaxed">
                관리자에 의해 룰렛만 일시 운영 중단 상태입니다. 상단 탭에서 다른 가챠를 이용해주세요!
              </p>
            </div>
          )}

            </>}
          />
          {renderMiniCorner(21, isRouletteSuspended, 0)}
        </div>
      ) : (
        <React.Fragment key="stage-crane">
        <div ref={mountRef} className="w-full h-full" />

        {isCapsuleSlot(machineIndex) && capsuleStats && (
          <>
            {/* 캡슐통 남은 수량 / 레어(황금·무지개) 현황 HUD */}
            <div className="pointer-events-none absolute left-2.5 top-12 z-20 flex flex-col gap-1.5 max-w-[260px]">
              <div className="rounded-2xl bg-slate-950/88 border border-pink-400/50 px-3 py-2 shadow-xl backdrop-blur-sm text-[11px] space-y-1">
                <div className="flex items-center justify-between gap-3 font-black">
                  <span className="text-pink-200">🎲 투명 캡슐통 현황</span>
                  <span className="text-slate-300 tabular-nums">
                    {capsuleStats.total}개 · 1회 {capsuleStats.prizeCount <= 0 ? 0 : Math.round((capsuleStats.prizeCount / Math.max(1, capsuleStats.total)) * 100)}%
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className={`px-2 py-0.5 rounded-full font-black tabular-nums ${capsuleStats.prizeCount > 0 ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/40' : 'bg-rose-500/20 text-rose-200 border border-rose-400/40'}`}>
                    🎁 당첨 상품 {capsuleStats.prizeCount}개
                  </span>
                  <span className="px-2 py-0.5 rounded-full font-black tabular-nums bg-slate-800/90 text-slate-300 border border-slate-600/60">
                    💨 꽝 {capsuleStats.missCount}개
                  </span>
                </div>
                {(capsuleStats.goldCount > 0 || capsuleStats.rainbowCount > 0) && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {capsuleStats.rainbowCount > 0 && (
                      <span className="px-2 py-0.5 rounded-full font-black text-[10px] bg-gradient-to-r from-pink-500/30 via-amber-400/30 to-cyan-400/30 text-white border border-fuchsia-300/60 animate-pulse">
                        🌈 무지개 ×5배 ({capsuleStats.rainbowCount}개)
                      </span>
                    )}
                    {capsuleStats.goldCount > 0 && (
                      <span className="px-2 py-0.5 rounded-full font-black text-[10px] bg-amber-500/25 text-amber-200 border border-amber-300/60">
                        ✨ 황금 ×2배 ({capsuleStats.goldCount}개)
                      </span>
                    )}
                  </div>
                )}
                <div className="flex flex-wrap gap-1 pt-0.5">
                  {items
                    .filter((it) => !getCapsulePoolInfo(it).isMiss)
                    .map((it) => {
                      const ci = getCapsulePoolInfo(it);
                      return (
                        <span
                          key={it.id}
                          className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-bold border ${
                            it.rarity === 'rainbow'
                              ? 'bg-fuchsia-500/25 border-fuchsia-300 text-white'
                              : it.rarity === 'gold'
                              ? 'bg-amber-500/25 border-amber-300 text-amber-100'
                              : 'bg-slate-900/80 border-slate-600 text-slate-200'
                          }`}
                        >
                          {it.rarity === 'rainbow' ? '🌈' : it.rarity === 'gold' ? '✨' : '💊'} {ci.name}
                        </span>
                      );
                    })}
                </div>
              </div>
              {capsuleStats.prizeCount === 0 && (
                <div className="rounded-xl bg-rose-950/90 border-2 border-rose-400/70 px-3 py-1.5 text-xs font-black text-rose-100 shadow-lg">
                  🚫 당첨 상품 모두 소진 — 리필 대기 중
                </div>
              )}
            </div>

            {capsuleReadyToPull && !capsuleSpinning && (
              <div className="absolute inset-x-0 bottom-4 z-25 flex justify-center pointer-events-none">
                <button
                  type="button"
                  onClick={handleCapsulePull}
                  className="pointer-events-auto px-6 py-3 rounded-2xl bg-gradient-to-r from-yellow-300 via-amber-400 to-rose-400 text-slate-950 font-black text-sm shadow-2xl border-2 border-white animate-bounce cursor-pointer"
                >
                  🕹️ 핸들 돌리기! ({capsuleTicketsUsed}회 연속 · {capsuleTicketsUsed}장)
                </button>
              </div>
            )}

            {capsuleResult && !capsuleSpinning && !capsuleReadyToPull && (
              <div className="pointer-events-none absolute inset-x-0 bottom-4 z-25 flex justify-center px-3">
                <div
                  className={`px-4 py-2 rounded-2xl border-2 font-black text-xs sm:text-sm shadow-2xl text-center ${
                    capsuleResult.won
                      ? capsuleResult.rarity === 'rainbow'
                        ? 'bg-fuchsia-950/95 border-fuchsia-300 text-white'
                        : capsuleResult.rarity === 'gold'
                        ? 'bg-amber-950/95 border-amber-300 text-amber-100'
                        : 'bg-emerald-950/95 border-emerald-300 text-emerald-100'
                      : 'bg-slate-900/95 border-slate-500 text-slate-200'
                  }`}
                >
                  {capsuleResult.draws && capsuleResult.draws.length > 1 ? (
                    <div className="flex flex-wrap items-center justify-center gap-1.5">
                      {capsuleResult.draws.map((d, idx) => (
                        <span
                          key={idx}
                          className={`px-2 py-0.5 rounded-lg text-[11px] ${
                            d.won ? 'bg-amber-400/25 text-amber-100 border border-amber-300/60' : 'bg-slate-800/80 text-slate-300'
                          }`}
                        >
                          {idx + 1}회: {d.won ? `${d.rarity === 'rainbow' ? '🌈' : d.rarity === 'gold' ? '✨' : '🎁'}${d.label}` : '💨꽝'}
                        </span>
                      ))}
                      {capsuleResult.won && <span className="text-amber-300 ml-1">총 +{capsuleResult.rewardAmount} SOL!</span>}
                    </div>
                  ) : capsuleResult.won ? (
                    `🎉 ${capsuleResult.rarity === 'rainbow' ? '🌈 무지개 ' : capsuleResult.rarity === 'gold' ? '✨ 황금 ' : ''}${capsuleResult.capsule.label} 당첨! +${capsuleResult.rewardAmount} SOL`
                  ) : (
                    `💨 꽝... 남은 당첨 ${capsuleStats.prizeCount} · 남은 꽝 ${capsuleStats.missCount}`
                  )}
                </div>
              </div>
            )}
          </>
        )}

        {isUnityMachine(machineIndex) && !isMachineSuspended && (
          <CheerLayer machineIndex={machineCheerChannel(machineIndex)} member={selectedMember} sandbox={sandboxMode} />
        )}
        {onAdminRestock && !sandboxMode && (
          <button
            type="button"
            disabled={isRestocking}
            onClick={() => onAdminRestock('machine')}
            className="absolute bottom-[96px] right-2.5 z-30 inline-flex items-center gap-1 h-9 px-2.5 rounded-2xl bg-emerald-600/90 hover:bg-emerald-500 border border-emerald-300/60 text-white text-[11px] font-black shadow-lg cursor-pointer disabled:opacity-50"
            title="관리자: 모자라면 리필, 가득 차 있으면 원위치 정렬"
          >
            📦 상품 리필
          </button>
        )}
        {/* 로비로 나가기 — 응원 버튼 바로 위 (2026-12-04). 플레이 중에는 onBackToLobby 가 없어 숨김 */}
        {onBackToLobby && (
          <button
            type="button"
            onClick={onBackToLobby}
            className="absolute bottom-[52px] right-2.5 z-30 inline-flex items-center gap-1 h-9 px-2.5 rounded-2xl bg-violet-600/90 hover:bg-violet-500 border border-violet-300/60 text-white text-[11px] font-black shadow-lg cursor-pointer"
            title="3D 오락실 로비로"
          >
            🏛️ 로비로 나가기
          </button>
        )}
        {replayInfo && (
          <div className="absolute top-11 left-1/2 -translate-x-1/2 z-30 w-[min(92%,420px)] px-3 py-2 rounded-2xl bg-slate-950/90 border border-fuchsia-400/60 shadow-xl">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] sm:text-xs font-black text-white truncate">
                🎬 리플레이 · <span className="text-fuchsia-300">{replayInfo.member}</span>님 ·{' '}
                {replayInfo.rarity === 'rainbow' ? '🌈 ' : replayInfo.rarity === 'gold' ? '✨ ' : ''}
                {replayInfo.boxLabel}
              </span>
              <button type="button" onClick={stopReplay} className="shrink-0 px-2 py-0.5 rounded-lg bg-slate-800 text-slate-200 text-[10px] font-black cursor-pointer hover:bg-slate-700">
                닫기
              </button>
            </div>
            <div className="mt-1.5 h-1 rounded-full bg-slate-800 overflow-hidden">
              <div className="h-full bg-gradient-to-r from-fuchsia-500 to-amber-300" style={{ width: `${Math.round(replayInfo.progress * 100)}%` }} />
            </div>
          </div>
        )}
        {replayNotice && (
          <div className="absolute top-11 left-1/2 -translate-x-1/2 z-30 px-3 py-1.5 rounded-xl bg-slate-950/90 border border-slate-600 text-[11px] font-black text-slate-100">
            {replayNotice}
          </div>
        )}

        {/* 전 기기 운영 중단과 동일하게, 특정 기기 하나만 중단되어도 관리자 예외 없이 즉시 화면을
            가려 "가챠 시작을 눌러봐야 아는" 게 아니라 한눈에 바로 인식할 수 있게 함 */}
        {isMachineSuspended && (
          <div className="absolute inset-0 z-40 bg-slate-950 flex flex-col items-center justify-center p-5 text-center space-y-3">
              <LobbyBackButton onClick={onBackToLobby} />
            <div className="w-12 h-12 rounded-2xl bg-amber-500/20 border border-amber-400/50 flex items-center justify-center text-2xl">
              🛠️
            </div>
            <div className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/40 text-amber-300 text-[11px] font-black">
              {machineIndex + 1}번 기기 운영 중단 · 점검중
            </div>
            <h3 className="text-base sm:text-lg font-black text-white">
              [{machineIndex + 1}번] {machineLabel} 점검중입니다
            </h3>
            <p className="text-xs text-slate-300 max-w-sm leading-relaxed">
              관리자에 의해 이 가챠판만 일시 운영 중단 상태입니다. 상단 탭이나 <strong>[선택]</strong> 버튼으로 다른 정상 가챠판을 이용해주세요!
            </p>
          </div>
        )}

        <button
          type="button"
          onClick={() => {
            setCameraView('front');
            setFrontTiptoeDeg(0);
          }}
          className={`absolute top-2.5 left-2.5 z-20 inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[10px] sm:text-[11px] font-bold backdrop-blur-sm transition-all cursor-pointer ${
            cameraView === 'front' && frontTiptoeDeg === 0
              ? 'bg-slate-900/75 border-slate-700/80 text-slate-300'
              : 'bg-emerald-950/85 border-emerald-400/60 text-emerald-200 hover:bg-emerald-900/85'
          }`}
        >
          <Camera className="w-3 h-3 text-emerald-400" />
          <span>
            {cameraView === 'front'
              ? frontTiptoeDeg > 0
                ? `까치발 +${frontTiptoeDeg}°`
                : isCraneLockedToFront
                ? '정면뷰 (조작 고정)'
                : '정면뷰'
              : cameraView === 'top'
              ? '항공뷰 · 정면복귀'
              : '우측뷰 · 정면복귀'}
          </span>
        </button>
        {isCutMachine && (() => {
          // 🧵 줄 체력 게이지 (기계 위, 항상 표시) — 내 판 중엔 방금 친 결과를 바로 반영
          const ROPE = ['#ffffff', '#9ca3af', '#92400e', '#f97316', '#ef4444'];
          const NAME = ['흰색', '회색', '갈색', '주황', '빨강'];
          const hp = cutInfo && cutInfo.grade ? (cutInfo.snapped ? 6 : cutInfo.hp) : rope?.hp ?? 0;
          const stage = Math.max(0, Math.min(4, Math.floor(hp / 1.2)));
          const mins = rope?.nextHealAt && !(cutInfo && cutInfo.grade) ? Math.max(1, Math.ceil((rope.nextHealAt - Date.now()) / 60_000)) : null;
          return (
            <div className="absolute top-11 left-2.5 z-20 w-[min(260px,60%)] rounded-xl bg-slate-950/80 border border-slate-600/80 px-2.5 py-1.5 backdrop-blur-sm pointer-events-none">
              <div className="flex items-center justify-between text-[10px] sm:text-[11px] font-black">
                <span className="text-slate-200">🧵 줄 상태</span>
                <span style={{ color: ROPE[stage] }}>{hp >= 6 ? '끊김!' : NAME[stage]}{stage === 4 && hp < 6 ? ' · 한 번만 더!' : ''}</span>
              </div>
              <div className="mt-1 grid grid-cols-5 gap-0.5">
                {ROPE.map((c, i) => (
                  <div key={i} className="h-2 rounded-sm border border-slate-700" style={{ background: i <= stage ? c : '#1e293b' }} />
                ))}
              </div>
              {mins !== null && <div className="mt-0.5 text-[9px] sm:text-[10px] text-slate-400">⏳ {mins}분 뒤 1단계 회복</div>}
            </div>
          );
        })()}

        <div className="absolute top-2 left-1/2 -translate-x-1/2 z-20 flex items-center gap-1.5">
          {showCameraButtons && (
            <button
              type="button"
              onClick={() => setCameraView((prev) => (prev === 'top' ? 'front' : 'top'))}
              className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full border text-[10px] sm:text-xs font-black backdrop-blur-sm shadow-md transition-all active:scale-95 cursor-pointer ${
                cameraView === 'top'
                  ? 'bg-emerald-500/90 border-emerald-300 text-slate-950'
                  : 'bg-slate-900/80 hover:bg-slate-800/90 border-slate-600/80 text-slate-200 hover:text-emerald-300'
              }`}
            >
              {cameraView === 'top' ? (
                <>
                  <ChevronDown className="w-3.5 h-3.5" />
                  <span>정면뷰</span>
                </>
              ) : (
                <>
                  <ChevronUp className="w-3.5 h-3.5" />
                  <span>항공뷰</span>
                </>
              )}
            </button>
          )}

          {cameraView === 'front' && (
            <div className="inline-flex items-center rounded-full border border-emerald-500/50 bg-slate-900/85 backdrop-blur-sm shadow-md overflow-hidden">
              <button
                type="button"
                disabled={frontTiptoeDeg >= 45}
                onClick={() => setFrontTiptoeDeg((d) => Math.min(45, d + 15))}
                className="inline-flex items-center gap-0.5 px-2 py-1 text-[10px] sm:text-xs font-black text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-35 cursor-pointer"
              >
                <ChevronUp className="w-3.5 h-3.5" />
                <span>업</span>
              </button>
              <span className="px-1.5 text-[10px] sm:text-[11px] font-mono font-black text-white border-x border-slate-700/80">
                {frontTiptoeDeg}°
              </span>
              <button
                type="button"
                disabled={frontTiptoeDeg <= 0}
                onClick={() => setFrontTiptoeDeg((d) => Math.max(0, d - 15))}
                className="inline-flex items-center gap-0.5 px-2 py-1 text-[10px] sm:text-xs font-black text-amber-300 hover:bg-amber-500/20 disabled:opacity-35 cursor-pointer"
              >
                <span>다운</span>
                <ChevronDown className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        {!(isMyTurn && sessionProgress && sessionProgress.total > 1) && (
          <div className="absolute top-2.5 right-2.5 z-20 hidden sm:inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-950/80 border border-emerald-500/35 text-[10px] font-mono font-bold text-emerald-300 backdrop-blur-sm pointer-events-none">
            <Activity className="w-3 h-3" />
            <span>{isUnityMachine(machineIndex) ? 'Unity PhysX · 120Hz' : 'Rapier3D Rust · 120Hz'}</span>
          </div>
        )}

        {showCameraButtons && (
          <button
            type="button"
            onClick={() => setCameraView((prev) => (prev === 'right' ? 'front' : 'right'))}
            className={`absolute right-2 top-1/2 -translate-y-1/2 z-20 inline-flex flex-col items-center justify-center px-1.5 py-2 rounded-2xl border text-[10px] font-black backdrop-blur-sm shadow-md transition-all active:scale-95 cursor-pointer gap-0.5 ${
              cameraView === 'right'
                ? 'bg-amber-500/90 border-amber-300 text-slate-950'
                : 'bg-slate-900/80 hover:bg-slate-800/90 border-slate-600/80 text-slate-200 hover:text-amber-300'
            }`}
          >
            {cameraView === 'right' ? (
              <>
                <ChevronLeft className="w-4 h-4" />
                <span className="leading-none">정면</span>
              </>
            ) : (
              <>
                <ChevronRight className="w-4 h-4" />
                <span className="leading-none">우측</span>
              </>
            )}
          </button>
        )}

        <div className="absolute bottom-2.5 left-2.5 pointer-events-none px-2.5 py-1 rounded-lg bg-emerald-950/85 border border-emerald-500/40 text-[10px] sm:text-xs font-bold text-emerald-300 backdrop-blur-sm">
          🎯 <strong className="text-white">{machineLabel}</strong> ({machineDifficulty}) · 통과 시{' '}
          <span className="text-amber-300 font-mono">{machineRewardSol} SOL</span> 당첨!
        </div>

        {droppedThisTurn > 0 && (
          <div className="absolute top-11 left-1/2 -translate-x-1/2 z-30 pointer-events-none px-4 py-1.5 rounded-full bg-amber-500 text-slate-950 font-black text-xs sm:text-sm shadow-lg animate-bounce">
            {isPusherSlot(machineIndex)
              ? `🎊 밀어내기 성공!! 캡슐 ${droppedThisTurn}개 획득!`
              : isSeesawSlot(machineIndex)
              ? `🎊 시소 발사 성공!! 아스카 피규어 ${droppedThisTurn}개 획득!`
              : isMagnetSlot(machineIndex)
              ? `🎊 전자석 흡착 성공!! 자석 캡슐 ${droppedThisTurn}개 획득!`
              : isGimmickSlot(machineIndex)
              ? `🎊 배출구 통과!! 기믹 상품 ${droppedThisTurn}개 획득!`
              : isPlushSlot(machineIndex)
              ? `🎊 배출구 통과!! 인형 ${droppedThisTurn}개 획득!`
              : '🎊 통과 성공!! 피규어 획득!'}
          </div>
        )}

        {showStartPopup && (
          <div className="absolute inset-0 z-30 flex items-center justify-center pointer-events-none">
            <div className="px-6 py-3 rounded-2xl bg-gradient-to-r from-emerald-500 via-teal-500 to-cyan-500 border-2 border-emerald-100 text-white font-black text-xl sm:text-3xl tracking-tight shadow-[0_0_40px_rgba(16,185,129,0.85)] animate-bounce">
              🕹️ 가챠 시작!
            </div>
          </div>
        )}

        {showExtremeDrr && (
          <div className="absolute inset-0 z-30 flex items-center justify-center pointer-events-none">
            <div className="px-6 py-3 rounded-2xl bg-gradient-to-r from-amber-500 via-orange-500 to-rose-600 border-2 border-yellow-200 text-white font-black text-xl sm:text-3xl tracking-tight shadow-[0_0_40px_rgba(249,115,22,0.85)] animate-bounce">
              ⚡ 극한 드르륵! ⚡
            </div>
          </div>
        )}

        {showStrongGrip && (
          <div className="absolute inset-0 z-30 flex items-center justify-center pointer-events-none">
            <div className="px-6 py-3 rounded-2xl bg-gradient-to-r from-violet-600 via-fuchsia-500 to-amber-400 border-2 border-yellow-200 text-white font-black text-xl sm:text-3xl tracking-tight shadow-[0_0_45px_rgba(217,70,239,0.9)] animate-bounce">
              💪 강력 그립! ⚡
            </div>
          </div>
        )}

        {showMagnetOverload && (
          <div className="absolute inset-0 z-30 flex items-center justify-center pointer-events-none">
            <div className="px-5 py-2.5 rounded-2xl bg-gradient-to-r from-rose-600 via-red-500 to-orange-500 border-2 border-amber-200 text-white font-black text-base sm:text-xl tracking-tight shadow-[0_0_35px_rgba(239,68,68,0.9)] animate-bounce text-center">
              ⚡ 자석 힘 부족! (쇠구슬을 먼저 투입구로 치우세요!)
            </div>
          </div>
        )}

        {showBalanceCatch && (
          <div className="absolute inset-0 z-30 flex items-center justify-center pointer-events-none">
            <div className="px-6 py-3 rounded-2xl bg-gradient-to-r from-cyan-500 via-emerald-500 to-teal-500 border-2 border-cyan-100 text-white font-black text-xl sm:text-3xl tracking-tight shadow-[0_0_40px_rgba(16,185,129,0.85)] animate-bounce">
              ⚖️ Balance Catch!
            </div>
          </div>
        )}

        {showNearNear && (
          <div className="absolute inset-0 z-30 flex items-center justify-center pointer-events-none">
            <div className="px-6 py-3 rounded-2xl bg-gradient-to-r from-fuchsia-600 via-pink-500 to-rose-500 border-2 border-pink-100 text-white font-black text-xl sm:text-3xl tracking-tight shadow-[0_0_40px_rgba(236,72,153,0.85)] animate-bounce">
              😱 아슬 아슬!
            </div>
          </div>
        )}

        {showFinishWin && (
          <div className="absolute inset-0 z-30 flex items-center justify-center pointer-events-none">
            {finishRarity === 'rainbow' ? (
              <div className="flex flex-col items-center gap-1 animate-bounce">
                <div className="px-7 py-3.5 rounded-2xl rl-rainbow-bg border-2 border-white text-white font-black text-2xl sm:text-4xl tracking-tight shadow-[0_0_60px_rgba(236,72,153,0.95)] [text-shadow:0_2px_6px_rgba(0,0,0,0.55)]">
                  🌈 무지개 당첨!!
                </div>
                <div className="px-3 py-1 rounded-xl bg-slate-950/85 border border-fuchsia-300/70 text-fuchsia-100 font-black text-sm sm:text-base">
                  리워드 ×{RARITY_MULTIPLIER.rainbow} 레어 상품
                </div>
              </div>
            ) : finishRarity === 'gold' ? (
              <div className="flex flex-col items-center gap-1 animate-bounce">
                <div className="px-7 py-3.5 rounded-2xl bg-gradient-to-r from-yellow-300 via-amber-400 to-yellow-500 border-2 border-yellow-50 text-slate-950 font-black text-2xl sm:text-4xl tracking-tight shadow-[0_0_70px_rgba(250,204,21,1)]">
                  ✨ 황금 당첨!
                </div>
                <div className="px-3 py-1 rounded-xl bg-slate-950/85 border border-amber-300/70 text-amber-200 font-black text-sm sm:text-base">
                  리워드 ×{RARITY_MULTIPLIER.gold} 레어 상품
                </div>
              </div>
            ) : (
              <div className="px-7 py-3.5 rounded-2xl bg-gradient-to-r from-yellow-400 via-amber-500 to-orange-500 border-2 border-yellow-100 text-slate-950 font-black text-2xl sm:text-4xl tracking-tight shadow-[0_0_50px_rgba(251,191,36,0.95)] animate-bounce">
                🎉 당첨!
              </div>
            )}
          </div>
        )}

        {isMyTurn && sessionProgress && sessionProgress.total > 1 && (
          <div className="absolute top-2.5 right-2.5 z-20 pointer-events-none px-3 py-1 rounded-xl bg-indigo-950/90 border border-emerald-400/50 text-xs font-black text-emerald-200 shadow-lg backdrop-blur-sm flex items-center gap-1.5">
            <span>
              🔥 연속 가챠 {sessionProgress.current} / {sessionProgress.total}회
            </span>
            {sessionProgress.bonusPlays > 0 &&
              sessionProgress.current > sessionProgress.total - sessionProgress.bonusPlays && (
                <span className="px-1.5 py-0.5 rounded-md bg-amber-500 text-slate-950 text-[10px] font-black">
                  🎁 무료 보너스!
                </span>
              )}
          </div>
        )}

        {lockedByOther && !isMyTurn && (
          <div className="absolute inset-0 z-10 bg-slate-950/25 backdrop-blur-[0.6px] pointer-events-none flex items-start justify-center pt-11 sm:pt-12 px-3">
            <div className="px-4 py-2 rounded-2xl bg-slate-900/85 border border-rose-500/60 shadow-2xl text-center backdrop-blur-sm max-w-sm">
              <div className="inline-flex items-center gap-1.5 text-rose-300 text-[11px] font-black flex-wrap justify-center">
                <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping" />
                <span className="px-1.5 py-0.5 rounded bg-rose-500/20 border border-rose-400/40 text-rose-200 text-[10px]">
                  {spectateLiveActive ? 'LIVE 실시간 관전' : '관전 대기 중'}
                </span>
                <span className="text-white">
                  🔒 <span className="text-amber-300">{lockedByOther}</span>님 진행 중
                  {otherSessionProgress && otherSessionProgress.total > 1
                    ? ` (${otherSessionProgress.current}/${otherSessionProgress.total}회)`
                    : ''}
                </span>
              </div>
              <p className="text-[10px] text-slate-300 mt-0.5">
                {spectateLiveActive && spectatePhase && LIVE_PHASE_LABELS[spectatePhase]
                  ? `현재 동작: ${LIVE_PHASE_LABELS[spectatePhase]} · 카메라 시점 전환 가능`
                  : '실시간 조작 화면을 관전할 수 있으며, 종료 후 바로 참여 가능합니다.'}
                {reservationQueue.length > 0 && ` · 예약 대기 ${reservationQueue.length}명`}
              </p>
            </div>
          </div>
        )}
        </React.Fragment>
      )}
        {spectateWaiting && (
          <div className="absolute inset-0 z-40 flex items-center justify-center bg-slate-950/95 backdrop-blur-sm">
            <div className="flex flex-col items-center gap-3 px-6 text-center">
              <div className="relative flex items-center justify-center w-16 h-16">
                <span className="absolute inset-0 rounded-full border-2 border-rose-400/40 animate-ping" />
                <Radio className="w-8 h-8 text-rose-300 animate-pulse" />
              </div>
              <p className="text-white text-lg sm:text-2xl font-black tracking-tight">현재 진행중인 가챠가 없습니다.</p>
              <p className="text-slate-400 text-xs sm:text-sm font-bold">
                관전 대기 중 · 누군가 가챠를 시작하면 자동으로 관전 화면으로 전환됩니다
              </p>
              <button
                type="button"
                onClick={() => setSpectateWaiting(false)}
                className="mt-1 px-4 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 text-xs font-black cursor-pointer transition-colors"
              >
                대기 취소
              </button>
            </div>
          </div>
        )}
      </div>

      <div className="p-4 bg-gradient-to-b from-slate-900 to-slate-950 border-t border-slate-800">
        {showBigDoll ? (
          <BigDollRules doll={bigDollKey} />
        ) : showDarts ? (
          <DartsRules />
        ) : showHoldem ? (
          <HoldemRules />
        ) : showMedal ? (
          <div className="text-[11px] sm:text-xs text-slate-300 leading-relaxed space-y-1">
            <p><strong className="text-amber-300">🪙 메달 푸셔 규칙</strong> · 가챠권 1장 = 메달 30개 (하루 3장까지) · 메달은 환전되지 않고 이 기기에서만 사용됩니다.</p>
            <p>좌우로 움직이는 투입기에서 <strong className="text-white">[투입]</strong>(또는 스페이스바)으로 메달을 떨어뜨리면 밀판이 더미를 밀어냅니다. 앞으로 떨어진 메달은 다시 내 메달, 옆 홈으로 빠지면 사라집니다.</p>
            <p><strong className="text-yellow-200">포켓몬 캡슐</strong>을 앞으로 떨어뜨리면 <strong className="text-amber-300">{scaleGachaSol(0.001)} SOL</strong> 당첨! (✨ 황금 ×2 · 🌈 무지개 ×5 · 상품마다 메달 8개 이상 투입 · 하루 8회) 당첨된 캡슐은 매일 <strong className="text-white">10:30 · 14:00 · 23:00</strong>에 다시 채워집니다. 1명씩 이용하며, 메달 더미는 다음 사람에게 그대로 이어집니다.</p>
          </div>
        ) : showPachinko ? (
          <div className="flex flex-col gap-2">
            <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
              <div className="flex items-center gap-2 flex-wrap justify-center">
                <div className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs font-bold text-slate-200 flex items-center gap-1.5 shrink-0">
                  <Ticket className="w-3.5 h-3.5 text-amber-300" /> 가챠권 {selectedMemberTickets}장
                </div>
                <div className="px-3 py-1.5 rounded-xl bg-emerald-500/15 border border-emerald-400/40 text-xs font-black text-emerald-200 shrink-0">
                  🪙 쇠구슬 {pachinkoBalls}개
                </div>
                <span className="text-[11px] text-slate-400">
                  가챠권 1장 = 구슬 10개 · 하루 구매 30개 제한 · 하루 이용(발사) {PACHINKO_DAILY_LAUNCH_LIMIT}회 제한
                </span>
                <span className="text-[11px] text-amber-300 font-bold">
                  💡 릴 3칸이 전부 같은 숫자여야 대당첨! (두 자리만 같으면 꽝)
                </span>
              </div>
              <button
                type="button"
                disabled={
                  pachinkoBuying ||
                  !selectedMember ||
                  isPachinkoLocked ||
                  (!sandboxMode && selectedMemberTickets < 1)
                }
                onClick={handlePachinkoBuy}
                className="flex-1 sm:flex-none px-6 sm:px-8 py-3 rounded-2xl bg-gradient-to-r from-emerald-500 via-teal-400 to-emerald-500 hover:from-emerald-400 hover:to-emerald-400 text-slate-950 font-black text-sm shadow-lg transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
              >
                {pachinkoBuying
                  ? '🪙 구입 중...'
                  : !selectedMember
                  ? '유저를 먼저 선택하세요'
                  : isPachinkoLocked
                  ? `🔒 ${pachinkoLockedByOther}님 이용 중`
                  : !sandboxMode && selectedMemberTickets < 1
                  ? '가챠권 부족'
                  : sandboxMode
                  ? '🪙 쇠구슬 10개 받기 (연습)'
                  : '🪙 쇠구슬 10개 구입'}
              </button>
              <button
                type="button"
                disabled={
                  pachinkoAutoFiring ||
                  pachinkoSpinning ||
                  !selectedMember ||
                  pachinkoBalls < 1 ||
                  pachinkoLaunchBlocked
                }
                onClick={() => {
                  setPachinkoAutoFireCount(Math.min(10, pachinkoMaxAutoFireCount)); // 모달 열 때마다 기본값으로 초기화
                  setIsPachinkoAutoFireModalOpen(true);
                }}
                title={
                  pachinkoLaunchBlocked
                    ? '오늘 쇠구슬 이용 횟수를 모두 사용했습니다'
                    : '눌러서 몇 개의 쇠구슬로 자동 발사할지 선택합니다'
                }
                className="flex-1 sm:flex-none px-4 sm:px-5 py-3 rounded-2xl bg-gradient-to-r from-sky-500 via-indigo-400 to-sky-500 hover:from-sky-400 hover:to-sky-400 text-slate-950 font-black text-xs sm:text-sm shadow-lg transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
              >
                {pachinkoAutoFiring
                  ? '🎯 발사 중...'
                  : pachinkoLaunchBlocked
                  ? '🚫 오늘 이용 횟수 초과'
                  : '🎯 가챠 시작'}
              </button>
              <button
                type="button"
                disabled={
                  pachinkoBuying || pachinkoSpinning || !selectedMember || pachinkoBalls < PACHINKO_EXCHANGE_RATE
                }
                onClick={() => {
                  setPachinkoExchangeCount(Infinity); // 모달 열 때마다 기본값(최대치)로 초기화
                  setIsPachinkoExchangeModalOpen(true);
                }}
                title="눌러서 교환할 장수를 선택합니다"
                className="flex-1 sm:flex-none px-4 sm:px-5 py-3 rounded-2xl bg-slate-800 border border-slate-600 hover:border-amber-400/60 hover:bg-slate-700 text-amber-200 font-black text-xs sm:text-sm shadow-lg transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
              >
                🔄 구슬 {PACHINKO_EXCHANGE_RATE}개 → 가챠권 1장 교환
              </button>
            </div>

            {isPachinkoExchangeModalOpen && (
              <div
                className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
                onClick={() => setIsPachinkoExchangeModalOpen(false)}
              >
                <div
                  className="w-full max-w-xs rounded-2xl bg-slate-900 border border-amber-500/40 shadow-2xl p-4 space-y-3.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="text-sm font-black text-amber-200 text-center">🔄 쇠구슬 → 가챠권 교환</div>
                  <div className="text-[11px] text-slate-400 text-center">
                    보유 쇠구슬 {pachinkoBalls}개 · {PACHINKO_EXCHANGE_RATE}개 단위로 최대 {pachinkoMaxExchangeCount}장까지 교환 가능
                  </div>
                  <div className="flex items-center justify-center gap-3">
                    <button
                      type="button"
                      disabled={pachinkoExchangeCountClamped <= 1}
                      onClick={() => setPachinkoExchangeCount(Math.max(1, pachinkoExchangeCountClamped - 1))}
                      className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 text-base font-black flex items-center justify-center cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                    >
                      −
                    </button>
                    <div className="text-center min-w-[90px]">
                      <div className="text-xl font-black text-amber-300 font-mono">{pachinkoExchangeCountClamped}장</div>
                      <div className="text-[10px] text-slate-500">
                        구슬 {pachinkoExchangeCountClamped * PACHINKO_EXCHANGE_RATE}개 소모
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={pachinkoExchangeCountClamped >= pachinkoMaxExchangeCount}
                      onClick={() =>
                        setPachinkoExchangeCount(Math.min(pachinkoMaxExchangeCount, pachinkoExchangeCountClamped + 1))
                      }
                      className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 text-base font-black flex items-center justify-center cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                    >
                      +
                    </button>
                  </div>
                  {pachinkoExchangeCountClamped < pachinkoMaxExchangeCount && (
                    <button
                      type="button"
                      onClick={() => setPachinkoExchangeCount(Infinity)}
                      className="w-full py-1 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 border border-amber-400/30 text-amber-300 text-[10px] font-black cursor-pointer"
                    >
                      최대치({pachinkoMaxExchangeCount}장)로 선택
                    </button>
                  )}
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setIsPachinkoExchangeModalOpen(false)}
                      className="flex-1 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-300 text-xs font-black cursor-pointer"
                    >
                      취소
                    </button>
                    <button
                      type="button"
                      disabled={pachinkoBuying}
                      onClick={async () => {
                        await handlePachinkoExchange();
                        setIsPachinkoExchangeModalOpen(false);
                      }}
                      className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-amber-400 to-amber-600 hover:from-amber-300 hover:to-amber-500 text-slate-950 text-xs font-black cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {pachinkoBuying ? '교환 중...' : '교환하기'}
                    </button>
                  </div>
                </div>
              </div>
            )}

            {isPachinkoAutoFireModalOpen && (
              <div
                className="fixed inset-0 z-[80] flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
                onClick={() => setIsPachinkoAutoFireModalOpen(false)}
              >
                <div
                  className="w-full max-w-xs rounded-2xl bg-slate-900 border border-sky-500/40 shadow-2xl p-4 space-y-3.5"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="text-sm font-black text-sky-200 text-center">🎯 가챠 시작 — 몇 번 할까요?</div>
                  <div className="text-[11px] text-slate-400 text-center">
                    보유 쇠구슬 {pachinkoBalls}개 · 하루 이용 한도 {PACHINKO_DAILY_LAUNCH_LIMIT}회 중 최대{' '}
                    {pachinkoMaxAutoFireCount}회까지 선택 가능
                  </div>
                  <div className="flex items-center justify-center gap-3">
                    <button
                      type="button"
                      disabled={pachinkoAutoFireCountClamped <= 1}
                      onClick={() => setPachinkoAutoFireCount(Math.max(1, pachinkoAutoFireCountClamped - 1))}
                      className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 text-base font-black flex items-center justify-center cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                    >
                      −
                    </button>
                    <div className="text-center min-w-[90px]">
                      <div className="text-xl font-black text-sky-300 font-mono">{pachinkoAutoFireCountClamped}회</div>
                      <div className="text-[10px] text-slate-500">쇠구슬 {pachinkoAutoFireCountClamped}개 소모</div>
                    </div>
                    <button
                      type="button"
                      disabled={pachinkoAutoFireCountClamped >= pachinkoMaxAutoFireCount}
                      onClick={() =>
                        setPachinkoAutoFireCount(Math.min(pachinkoMaxAutoFireCount, pachinkoAutoFireCountClamped + 1))
                      }
                      className="w-9 h-9 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-200 text-base font-black flex items-center justify-center cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                    >
                      +
                    </button>
                  </div>
                  <div className="flex items-center justify-center gap-1.5 flex-wrap">
                    {[1, 5, 10, 20].map((n) => (
                      <button
                        key={n}
                        type="button"
                        disabled={n > pachinkoMaxAutoFireCount}
                        onClick={() => setPachinkoAutoFireCount(Math.min(n, pachinkoMaxAutoFireCount))}
                        className="px-2.5 py-1 rounded-lg bg-sky-500/10 hover:bg-sky-500/20 border border-sky-400/30 text-sky-300 text-[10px] font-black cursor-pointer disabled:opacity-30 disabled:cursor-not-allowed"
                      >
                        {n}회
                      </button>
                    ))}
                    {pachinkoAutoFireCountClamped < pachinkoMaxAutoFireCount && (
                      <button
                        type="button"
                        onClick={() => setPachinkoAutoFireCount(pachinkoMaxAutoFireCount)}
                        className="px-2.5 py-1 rounded-lg bg-sky-500/10 hover:bg-sky-500/20 border border-sky-400/30 text-sky-300 text-[10px] font-black cursor-pointer"
                      >
                        최대({pachinkoMaxAutoFireCount}회)
                      </button>
                    )}
                  </div>
                  <div className="flex items-center gap-2 pt-1">
                    <button
                      type="button"
                      onClick={() => setIsPachinkoAutoFireModalOpen(false)}
                      className="flex-1 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-600 text-slate-300 text-xs font-black cursor-pointer"
                    >
                      취소
                    </button>
                    <button
                      type="button"
                      disabled={pachinkoAutoFiring || pachinkoLaunchBlocked}
                      onClick={async () => {
                        setIsPachinkoAutoFireModalOpen(false);
                        await handlePachinkoAutoFireStart();
                      }}
                      className="flex-1 py-2.5 rounded-xl bg-gradient-to-r from-sky-400 to-indigo-500 hover:from-sky-300 hover:to-indigo-400 text-slate-950 text-xs font-black cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      시작하기
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* 메시지가 뜰 때만 영역이 생기면 그만큼 전체 높이가 늘어나 데스크톱 집중 모드(스크롤 잠금)에서
                하단이 화면 밖으로 밀려 잘려 보이는 문제가 있었음 — 항상 같은 높이를 미리 확보해 둠 */}
            <div className="w-full min-h-[18px] text-center">
              {pachinkoError ? (
                <span className="text-[11px] text-rose-300 font-bold">{pachinkoError}</span>
              ) : pachinkoMsg ? (
                <span
                  className={`text-[11px] font-bold ${
                    pachinkoMsgTone === 'win'
                      ? 'text-emerald-300'
                      : pachinkoMsgTone === 'lose'
                      ? 'text-slate-400'
                      : 'text-cyan-300'
                  }`}
                >
                  {pachinkoMsg}
                </span>
              ) : null}
            </div>
          </div>
        ) : showJanken ? (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <div className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs font-bold text-slate-200 flex items-center gap-1.5 shrink-0">
                <Ticket className="w-3.5 h-3.5 text-amber-300" /> 보유 {selectedMemberTickets}장
              </div>
              <span className="text-[11px] text-slate-400">1회 = 가챠권 1장 · 승리 시 피버 휠이 돌아 가챠권 1~20장 획득 · 하루 5회 제한</span>
            </div>
            {jankenPhase === 'cycling' ? (
              <div className="px-4 py-2 rounded-xl bg-blue-500/15 border border-blue-400/40 text-blue-200 text-xs font-black">
                🕹️ 타이밍을 맞춰 손을 누르세요!
              </div>
            ) : jankenPhase === 'fever' ? (
              <div className="px-4 py-2 rounded-xl bg-amber-500/15 border border-amber-400/40 text-amber-200 text-xs font-black">
                🎡 피버 휠이 돌아가는 중...
              </div>
            ) : (
              <button
                type="button"
                disabled={!selectedMember || (!sandboxMode && selectedMemberTickets < 1)}
                onClick={handleJankenStart}
                className="flex-1 sm:flex-none px-6 sm:px-8 py-3 rounded-2xl bg-gradient-to-r from-blue-500 via-sky-400 to-blue-500 hover:from-blue-400 hover:to-blue-400 text-slate-950 font-black text-sm shadow-lg transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
              >
                {!selectedMember
                  ? '유저를 먼저 선택하세요'
                  : !sandboxMode && selectedMemberTickets < 1
                  ? '가챠권 부족'
                  : jankenPhase === 'result'
                  ? '✊ 다시 시작'
                  : '✊ 짱켄맨 시작'}
              </button>
            )}
          </div>
        ) : showSlotMachine ? (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <div className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs font-bold text-slate-200 flex items-center gap-1.5 shrink-0">
                <Ticket className="w-3.5 h-3.5 text-amber-300" /> 보유 {selectedMemberTickets}장
              </div>
              <span className="text-[11px] text-slate-400">레버 1회 = 가챠권 1장</span>
            </div>
            <button
              type="button"
              disabled={slotSpinning || !selectedMember || (!sandboxMode && selectedMemberTickets < 1)}
              onClick={handleSlotPull}
              className="flex-1 sm:flex-none px-6 sm:px-8 py-3 rounded-2xl bg-gradient-to-r from-red-500 via-amber-400 to-red-500 hover:from-red-400 hover:to-red-400 text-slate-950 font-black text-sm shadow-lg transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
            >
              {slotSpinning
                ? '🌀 돌아가는 중...'
                : !selectedMember
                ? '유저를 먼저 선택하세요'
                : !sandboxMode && selectedMemberTickets < 1
                ? '가챠권 부족'
                : '🕹️ 레버 당기기'}
            </button>
          </div>
        ) : showRoulette ? (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <div className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs font-bold text-slate-200 flex items-center gap-1.5 shrink-0">
                <Ticket className="w-3.5 h-3.5 text-amber-300" /> 보유 {selectedMemberTickets}장
              </div>
              <span className="text-[11px] text-slate-400">1회 스핀 = 가챠권 1장 · 꽝 60% · ±3~10장 10% · 전액차감/2배 각 1% (하이리스크)</span>
            </div>
            <button
              type="button"
              disabled={rouletteSpinning || !selectedMember || (!sandboxMode && selectedMemberTickets < 1)}
              onClick={handleRouletteSpin}
              className="flex-1 sm:flex-none px-6 sm:px-8 py-3 rounded-2xl bg-gradient-to-r from-rose-500 via-pink-400 to-rose-500 hover:from-rose-400 hover:to-rose-400 text-slate-950 font-black text-sm shadow-lg transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
            >
              {rouletteSpinning
                ? '🎡 돌아가는 중...'
                : !selectedMember
                ? '유저를 먼저 선택하세요'
                : !sandboxMode && selectedMemberTickets < 1
                ? '가챠권 부족'
                : '🎡 룰렛 돌리기'}
            </button>
          </div>
        ) : isCapsuleSlot(machineIndex) ? (
          <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="flex items-center gap-2 w-full sm:w-auto justify-center">
              <button
                type="button"
                disabled={capsuleSpinning}
                onClick={onPrevMachine}
                className="inline-flex items-center justify-center gap-1 px-3 py-3 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-slate-600/80 hover:border-rose-400/60 text-slate-200 hover:text-rose-200 font-black text-xs sm:text-sm transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shrink-0"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>이전 가챠</span>
              </button>
              <div className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs font-bold text-slate-200 flex items-center gap-1.5 shrink-0">
                <Ticket className="w-3.5 h-3.5 text-amber-300" /> 보유 {selectedMemberTickets}장
              </div>
              <button
                type="button"
                disabled={capsuleSpinning}
                onClick={onNextMachine}
                className="inline-flex items-center justify-center gap-1 px-3 py-3 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-slate-600/80 hover:border-rose-400/60 text-slate-200 hover:text-rose-200 font-black text-xs sm:text-sm transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shrink-0"
              >
                <span>다음 가챠</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-2 w-full sm:w-auto">
              <div className="grid grid-cols-3 gap-1.5 shrink-0">
                {([1, 2, 3] as const).map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setCapsuleTicketsUsed(n)}
                    disabled={capsuleSpinning || capsuleReadyToPull}
                    className={`px-2.5 py-2 rounded-xl border text-[11px] font-black cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
                      capsuleTicketsUsed === n
                        ? 'bg-rose-500/20 border-rose-400 text-rose-200'
                        : 'bg-slate-950 border-slate-700 text-slate-300 hover:border-slate-500'
                    }`}
                  >
                    {n}회 뽑기
                    <div className="text-[9px] opacity-80">({n}장)</div>
                  </button>
                ))}
              </div>
              <button
                type="button"
                disabled={
                  capsuleSpinning ||
                  (!sandboxMode && (!selectedMember || selectedMemberTickets < capsuleTicketsUsed || (capsuleStats ? capsuleStats.prizeCount <= 0 : false)))
                }
                onClick={capsuleReadyToPull ? handleCapsulePull : handleCapsuleStart}
                className="flex-1 sm:flex-none px-5 sm:px-6 py-3 rounded-2xl bg-gradient-to-r from-rose-400 via-fuchsia-400 to-amber-400 hover:from-rose-300 hover:to-amber-300 text-slate-950 font-black text-xs sm:text-sm shadow-lg transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
              >
                {capsuleSpinning
                  ? '🌀 연속 뽑기 중...'
                  : capsuleReadyToPull
                  ? `🕹️ 핸들 돌리기 (${capsuleTicketsUsed}회)`
                  : !sandboxMode && capsuleStats && capsuleStats.prizeCount <= 0
                  ? '🚫 상품 소진 (리필 대기)'
                  : !sandboxMode && !selectedMember
                  ? '유저를 먼저 선택하세요'
                  : !sandboxMode && selectedMemberTickets < capsuleTicketsUsed
                  ? '가챠권 부족'
                  : `🎲 ${capsuleTicketsUsed}회 연속 시작 (${capsuleTicketsUsed}장)`}
              </button>
            </div>
            {capsuleError && <div className="w-full text-center text-[11px] text-rose-300 font-bold">{capsuleError}</div>}
          </div>
        ) : phase === 'idle' ? (
          <div className="space-y-2">
          {isSeesawSlot(machineIndex) && (
            <div className="px-3 py-1.5 rounded-xl bg-amber-500/10 border border-amber-400/35 text-[11px] leading-snug text-amber-100 text-center md:text-left">
              <div>⚖️ <strong className="text-amber-300">시소 공략 ①</strong> 뒤 선반의 자석 추를 집으면 DROP 위에서 2초 정지 후 낙하해 LAUNCH 박스를 날립니다! (DROP 적중 시 추 소진 · 빗나가면 원위치 · 정기 리필)</div>
              <div>🚀 <strong className="text-amber-300">시소 공략 ②</strong> 바닥의 박스를 들어 올릴 때 <strong>가챠/Space</strong>를 한 번 더 누르면 LAUNCH 위로 옮겨 다음 판에 발사할 수 있어요!</div>
            </div>
          )}
          {isMagnetSlot(machineIndex) && (
            <div className="px-3 py-1.5 rounded-xl bg-orange-500/10 border border-orange-400/35 text-[11px] leading-snug text-orange-100 text-center md:text-left">
              <div>🧲 <strong className="text-orange-300">자석 공략 ①</strong> 전자석 힘이 약해 오리히메와 검은 쇠구슬을 같이 잡으면 도중에 떨어집니다!</div>
              <div>🧹 <strong className="text-orange-300">자석 공략 ②</strong> 먼저 검은 쇠구슬을 하나씩 투입구로 옮겨 주변을 치운 뒤, 오리히메만 단독으로 집어 획득하세요!</div>
            </div>
          )}
          <div className="flex flex-col md:flex-row items-center justify-between gap-3">
            <div className="text-xs text-slate-300 text-center md:text-left space-y-0.5">
              <div>
                {sandboxMode ? (
                  <>
                    모드: <strong className="text-emerald-300">Rapier3D 무료 무한 연습실 (Port 4300)</strong>
                  </>
                ) : (
                  <>
                    선택된 플레이어: <strong className="text-amber-400">{selectedMember || "(멤버를 선택하세요)"}</strong>{' '}
                    <span className="text-slate-400">(보유 가챠권 {selectedMemberTickets}장)</span>
                  </>
                )}
              </div>
              <div className="text-[11px] text-emerald-300 font-bold">
                현재 가챠판 [{machineIndex + 1}/{machineCount}]:{' '}
                <span className="text-white">{machineLabel}</span> · {machineDifficulty} ·{' '}
                <span className="text-amber-300 font-mono">{machineRewardSol} SOL</span>
              </div>
            </div>

            <div className="flex items-center gap-2 w-full md:w-auto justify-center">
              <button
                type="button"
                disabled={isCraneLockedToFront || isStarting}
                onClick={onPrevMachine}
                className="inline-flex items-center justify-center gap-1 px-3.5 py-3 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-slate-600/80 hover:border-emerald-400/60 text-slate-200 hover:text-emerald-200 font-black text-xs sm:text-sm transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shrink-0"
              >
                <ChevronLeft className="w-4 h-4" />
                <span>이전 가챠</span>
              </button>

              <button
                type="button"
                disabled={!engineReady || !canStartTurn || isStarting || isFinishing || !!lockedByOther || items.length === 0 || (isSeesawSlot(machineIndex) && (seesawUsedWeights?.length ?? 0) >= 3)}
                onClick={() => {
                  if (cameraViewRef.current !== 'front') {
                    setCameraView('front');
                    cameraViewRef.current = 'front';
                  }
                  onStartTurnRequest?.();
                }}
                className="flex-1 md:flex-none px-5 sm:px-6 py-3 rounded-2xl bg-gradient-to-r from-emerald-400 via-teal-400 to-cyan-400 hover:from-emerald-300 hover:to-cyan-300 text-slate-950 font-black text-xs sm:text-sm shadow-lg shadow-emerald-500/25 transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
              >
                {!engineReady
                  ? '⚙️ 물리 엔진 준비 중...'
                  : isFinishing
                  ? '💾 위치 저장 중...'
                  : isStarting
                  ? '크레인 준비 중...'
                  : lockedByOther
                  ? `🔒 ${lockedByOther}님 진행 중...`
                  : reservedForOther
                  ? `⏳ 예약자 ${reservedForOther}님 차례 (${holdRemainSec}초)`
                  : items.length === 0
                  ? '📦 품절 (리필 대기)'
                  : isSeesawSlot(machineIndex) && (seesawUsedWeights?.length ?? 0) >= 3
                  ? '⚖️ 추 소진 (리필 대기)'
                  : selectedMemberTickets < 1
                  ? '가챠권 부족'
                  : myReservationHold
                  ? `🎉 내 차례! 가챠 시작 (${holdRemainSec}초)`
                  : '🕹️ 가챠 시작!'}
              </button>

              <button
                type="button"
                disabled={isCraneLockedToFront || isStarting}
                onClick={onNextMachine}
                className="inline-flex items-center justify-center gap-1 px-3.5 py-3 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-slate-600/80 hover:border-emerald-400/60 text-slate-200 hover:text-emerald-200 font-black text-xs sm:text-sm transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer shrink-0"
              >
                <span>다음 가챠</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
          {!sandboxMode && onReserve && (lockedByOther || reservedForOther || myReservationHold || reservationQueue.length > 0) && (
            <div className="flex flex-col sm:flex-row flex-wrap items-center justify-center gap-2 rounded-2xl border border-violet-500/40 bg-violet-950/30 px-3 py-2 text-center">
              {myReservationHold ? (
                <span className="text-emerald-300 font-black text-xs sm:text-sm animate-pulse">
                  🎉 예약하신 내 차례입니다! {holdRemainSec}초 안에 가챠 시작을 눌러주세요
                </span>
              ) : reservedForOther ? (
                <span className="text-amber-200 font-bold text-xs">
                  ⏳ 예약자 <strong className="text-amber-300">{reservedForOther}</strong>님 입장 대기 중 ({holdRemainSec}초)
                </span>
              ) : null}
              {reservationQueue.length > 0 && (
                <span className="text-[11px] text-slate-300">
                  📋 예약 대기열:{' '}
                  {reservationQueue.map((m, i) => (
                    <span key={m} className={m === selectedMember ? 'text-violet-200 font-black' : ''}>
                      {i > 0 ? ' → ' : ''}
                      {i + 1}. {m}
                    </span>
                  ))}
                </span>
              )}
              {(lockedByOther || reservedForOther) && !myReservationHold && (
                myQueuePos > 0 ? (
                  <button
                    type="button"
                    disabled={isReserving}
                    onClick={() => onReserve('leave')}
                    className="px-4 py-2 rounded-xl bg-violet-600/30 hover:bg-violet-600/45 border border-violet-300/60 text-violet-100 font-black text-xs transition-all active:scale-95 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    ✅ {myQueuePos}번째 예약됨 · 예약 취소
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isReserving || selectedMemberTickets < 1}
                    onClick={() => onReserve('join')}
                    className="px-4 py-2 rounded-xl bg-gradient-to-r from-violet-500 to-fuchsia-500 hover:brightness-110 text-white font-black text-xs shadow-lg shadow-violet-500/25 transition-all active:scale-95 disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap"
                  >
                    {selectedMemberTickets < 1 ? '📋 예약하려면 가챠권 필요' : '📋 다음 순번 예약하기'}
                  </button>
                )
              )}
            </div>
          )}
          </div>
        ) : isCutMachine ? (
          <div className="flex flex-col items-center justify-center gap-2 max-w-xl mx-auto select-none">
            {/* 줄 체력: 흰 → 회색 → 갈색 → 주황 → 빨강 */}
            {(() => {
              const ROPE = ['#ffffff', '#9ca3af', '#92400e', '#f97316', '#ef4444'];
              const ROPE_NAME = ['흰색', '회색', '갈색', '주황', '빨강'];
              const ci = cutInfo;
              const stage = ci ? ci.stage : 0;
              const ratio = ci ? Math.min(1, ci.hp / (ci.max || 6)) : 0;
              const grade = ci?.grade;
              return (
                <div className="w-full max-w-sm">
                  <div className="flex items-center justify-between text-[11px] font-black mb-1">
                    <span className="text-slate-300">
                      🧵 줄 상태 <span style={{ color: ROPE[stage] }}>● {ci?.snapped ? '끊김!' : ROPE_NAME[stage]}</span>
                    </span>
                    <span className="text-amber-300">🔪 남은 CUT {ci ? ci.left : '-'} / {ci ? ci.total : '-'}</span>
                  </div>
                  <div className="h-3 rounded-full bg-slate-800 border border-slate-600 overflow-hidden">
                    <div className="h-full transition-all duration-200" style={{ width: `${ratio * 100}%`, background: ROPE[stage] }} />
                  </div>
                  <div key={ci?.seq || 0} className="h-6 mt-1 text-center text-sm font-black animate-[pulse_0.6s_ease-out_1]">
                    {ci?.snapped ? (
                      ci.inZone ? (
                        <span className="text-emerald-300">✂️ 줄이 끊어졌다! WIN 구역으로 떨어진다!</span>
                      ) : (
                        <span className="text-rose-300">✂️ 끊었지만 WIN 구역 밖… 새 줄로 다시 매달려요</span>
                      )
                    ) : grade === 'perfect' ? (
                      <span className="text-yellow-300">✨ PERFECT!</span>
                    ) : grade === 'good' ? (
                      <span className="text-emerald-300">👍 GOOD</span>
                    ) : grade === 'miss' ? (
                      <span className="text-slate-400">💨 MISS</span>
                    ) : null}
                  </div>
                </div>
              );
            })()}
            <button
              type="button"
              data-testid="cut-btn"
              onPointerDown={(e) => {
                e.preventDefault();
                handleCut();
              }}
              onContextMenu={(e) => e.preventDefault()}
              disabled={phase !== 'free_move' || (cutInfo ? cutInfo.left <= 0 || cutInfo.snapped : false)}
              style={{ touchAction: 'none' }}
              className={`w-[252px] h-20 rounded-2xl font-black text-2xl flex items-center justify-center gap-2 border-2 transition-all ${
                phase === 'free_move' && !(cutInfo && (cutInfo.left <= 0 || cutInfo.snapped))
                  ? 'bg-gradient-to-b from-rose-500 via-red-600 to-red-700 text-white border-rose-200 shadow-xl shadow-red-500/40 hover:brightness-110 active:scale-95 cursor-pointer'
                  : 'bg-slate-900 text-slate-500 border-slate-800 cursor-not-allowed'
              }`}
              title="칼날 바가 줄을 지나가는 순간 CUT (Space)"
            >
              🔪 CUT
            </button>
            <div className="text-[11px] font-bold text-slate-400">
              {phase === 'free_move' ? '노란 표식이 줄에 닿는 순간 CUT! (Space) · 한 판에 1번 · 마지막 컷은 레이저가 초록(WIN 구역)일 때!' : '대기 중...'}
            </div>
          </div>
        ) : isPlushSlot(machineIndex) || isPusherSlot(machineIndex) ? (
          <div className="flex flex-col items-center justify-center gap-1.5 max-w-xl mx-auto">
            <div className="grid grid-cols-3 gap-1.5 w-[252px] shrink-0 select-none">
              <div />
              <button
                type="button"
                aria-label="위(안쪽) 이동"
                onPointerDown={(e) => {
                  e.preventDefault();
                  setFreeDir('up', true);
                  playTone(420, 0.04);
                }}
                onPointerUp={() => setFreeDir('up', false)}
                onPointerLeave={() => setFreeDir('up', false)}
                onPointerCancel={() => setFreeDir('up', false)}
                onContextMenu={(e) => e.preventDefault()}
                disabled={phase !== 'free_move'}
                style={{ touchAction: 'none' }}
                className={`h-16 rounded-2xl border-2 font-black flex flex-col items-center justify-center gap-0.5 transition-all select-none ${
                  freeDirState.up
                    ? 'bg-emerald-400 text-slate-950 border-white scale-95 shadow-lg shadow-emerald-500/40'
                    : phase === 'free_move'
                    ? 'bg-slate-800 hover:bg-slate-700 text-emerald-200 border-emerald-400/60 shadow cursor-pointer'
                    : 'bg-slate-900 text-slate-600 border-slate-800 cursor-not-allowed'
                }`}
              >
                <ArrowUp className="w-5 h-5 stroke-[3]" />
                <span className="text-[10px] leading-none">상</span>
              </button>
              <div />

              <button
                type="button"
                aria-label="좌측 이동"
                onPointerDown={(e) => {
                  e.preventDefault();
                  setFreeDir('left', true);
                  playTone(340, 0.04);
                }}
                onPointerUp={() => setFreeDir('left', false)}
                onPointerLeave={() => setFreeDir('left', false)}
                onPointerCancel={() => setFreeDir('left', false)}
                onContextMenu={(e) => e.preventDefault()}
                disabled={phase !== 'free_move'}
                style={{ touchAction: 'none' }}
                className={`h-16 rounded-2xl border-2 font-black flex flex-col items-center justify-center gap-0.5 transition-all select-none ${
                  freeDirState.left
                    ? 'bg-emerald-400 text-slate-950 border-white scale-95 shadow-lg shadow-emerald-500/40'
                    : phase === 'free_move'
                    ? 'bg-slate-800 hover:bg-slate-700 text-emerald-200 border-emerald-400/60 shadow cursor-pointer'
                    : 'bg-slate-900 text-slate-600 border-slate-800 cursor-not-allowed'
                }`}
              >
                <ArrowLeft className="w-5 h-5 stroke-[3]" />
                <span className="text-[10px] leading-none">좌</span>
              </button>
              {/* 가챠/STOP/LAUNCH투하 버튼을 4방향 가운데에 (모바일에서 한 손 조작 · 12-05) */}
              {(() => {
                const canDropToLaunchNow =
                  isSeesawSlot(machineIndex) &&
                  seesawHoldingPrize &&
                  !seesawLaunchQueued &&
                  (phase === 'lifting' || phase === 'carrying');
                return (
              <button
                type="button"
                data-testid="plush-grab-btn"
                onClick={() =>
                  canDropToLaunchNow
                    ? handleSeesawDropToLaunch()
                    : phase === 'descending'
                    ? handleStopDescend()
                    : handlePlushGrab()
                }
                disabled={!(phase === 'free_move' || (phase === 'descending' && canStopDescend) || canDropToLaunchNow)}
                className={`h-16 rounded-2xl font-black text-sm flex flex-col items-center justify-center gap-0.5 border-2 select-none transition-all ${
                  canDropToLaunchNow
                    ? 'bg-gradient-to-b from-fuchsia-500 via-rose-500 to-amber-500 text-white border-yellow-200 shadow-xl shadow-rose-500/50 hover:brightness-110 active:scale-95 cursor-pointer animate-pulse'
                    : phase === 'descending' && canStopDescend
                    ? 'bg-gradient-to-b from-red-500 via-rose-600 to-red-700 text-white border-red-200 shadow-xl shadow-red-500/50 hover:brightness-110 active:scale-95 cursor-pointer animate-pulse'
                    : phase === 'free_move'
                    ? 'bg-gradient-to-b from-amber-400 via-orange-500 to-rose-500 text-slate-950 border-yellow-200 shadow-xl shadow-orange-500/35 hover:brightness-110 active:scale-95 cursor-pointer animate-pulse'
                    : 'bg-slate-900 text-slate-500 border-slate-800 cursor-not-allowed'
                }`}
                title={
                  canDropToLaunchNow
                    ? 'LAUNCH 발사대 위에 내려놓기 (Space)'
                    : phase === 'descending' && canStopDescend
                    ? '지금 위치에서 바로 집기 (Space)'
                    : '하강·집기 실행 (Space)'
                }
              >
                <span className="text-lg leading-none">
                  {canDropToLaunchNow ? '🚀' : phase === 'descending' && canStopDescend ? '🛑' : '🕹️'}
                </span>
                <span className="leading-none text-xs">
                  {canDropToLaunchNow ? 'LAUNCH' : phase === 'descending' && canStopDescend ? 'STOP' : '가챠'}
                </span>
              </button>
                );
              })()}
              <button
                type="button"
                aria-label="우측 이동"
                onPointerDown={(e) => {
                  e.preventDefault();
                  setFreeDir('right', true);
                  playTone(360, 0.04);
                }}
                onPointerUp={() => setFreeDir('right', false)}
                onPointerLeave={() => setFreeDir('right', false)}
                onPointerCancel={() => setFreeDir('right', false)}
                onContextMenu={(e) => e.preventDefault()}
                disabled={phase !== 'free_move'}
                style={{ touchAction: 'none' }}
                className={`h-16 rounded-2xl border-2 font-black flex flex-col items-center justify-center gap-0.5 transition-all select-none ${
                  freeDirState.right
                    ? 'bg-emerald-400 text-slate-950 border-white scale-95 shadow-lg shadow-emerald-500/40'
                    : phase === 'free_move'
                    ? 'bg-slate-800 hover:bg-slate-700 text-emerald-200 border-emerald-400/60 shadow cursor-pointer'
                    : 'bg-slate-900 text-slate-600 border-slate-800 cursor-not-allowed'
                }`}
              >
                <ArrowRight className="w-5 h-5 stroke-[3]" />
                <span className="text-[10px] leading-none">우</span>
              </button>

              <div />
              <button
                type="button"
                aria-label="아래(앞쪽) 이동"
                onPointerDown={(e) => {
                  e.preventDefault();
                  setFreeDir('down', true);
                  playTone(380, 0.04);
                }}
                onPointerUp={() => setFreeDir('down', false)}
                onPointerLeave={() => setFreeDir('down', false)}
                onPointerCancel={() => setFreeDir('down', false)}
                onContextMenu={(e) => e.preventDefault()}
                disabled={phase !== 'free_move'}
                style={{ touchAction: 'none' }}
                className={`h-16 rounded-2xl border-2 font-black flex flex-col items-center justify-center gap-0.5 transition-all select-none ${
                  freeDirState.down
                    ? 'bg-emerald-400 text-slate-950 border-white scale-95 shadow-lg shadow-emerald-500/40'
                    : phase === 'free_move'
                    ? 'bg-slate-800 hover:bg-slate-700 text-emerald-200 border-emerald-400/60 shadow cursor-pointer'
                    : 'bg-slate-900 text-slate-600 border-slate-800 cursor-not-allowed'
                }`}
              >
                <ArrowDown className="w-5 h-5 stroke-[3]" />
                <span className="text-[10px] leading-none">하</span>
              </button>
              <div />
            </div>
            <div className="text-[11px] font-bold text-slate-400">
              {isSeesawSlot(machineIndex) && seesawHoldingPrize && !seesawLaunchQueued && (phase === 'lifting' || phase === 'carrying')
                ? '🚀 LAUNCH 버튼 또는 Space를 누르면 시소 발사대 위로 옮겨놓습니다!'
                : isSeesawSlot(machineIndex) && seesawLaunchQueued
                ? '🚀 시소 LAUNCH 발사대 위로 이동·투하 중...'
                : phase === 'descending' && canStopDescend
                ? '🛑 STOP: 지금 위치에서 바로 집기 (Space)'
                : phase === 'free_move'
                ? '상·하·좌·우로 옮기고 가운데 가챠 (Space)'
                : '크레인 작동 중...'}
            </div>
          </div>
        ) : (
          <div className={`grid ${canStopDescend ? 'grid-cols-3' : 'grid-cols-2'} gap-2 sm:gap-3 max-w-lg mx-auto`}>
            <button
              type="button"
              onPointerDown={(e) => beginFigureHold('right', e)}
              onPointerUp={releaseFigurePointer}
              onContextMenu={(e) => e.preventDefault()}
              disabled={phase !== 'ready_right' && phase !== 'moving_right'}
              style={{ touchAction: 'none', WebkitTouchCallout: 'none', WebkitUserSelect: 'none', userSelect: 'none' }}
              className={`py-4 px-2 sm:px-4 rounded-2xl font-black text-xs sm:text-base flex flex-col items-center justify-center gap-1 border-2 select-none transition-all ${
                phase === 'moving_right'
                  ? 'bg-emerald-400 text-slate-950 border-white scale-95 shadow-lg shadow-emerald-500/40 cursor-pointer'
                  : phase === 'ready_right'
                  ? 'bg-gradient-to-b from-emerald-500 to-teal-600 text-white border-emerald-300 shadow-lg shadow-emerald-500/25 hover:brightness-110 cursor-pointer animate-pulse'
                  : 'bg-slate-900 text-slate-600 border-slate-800 cursor-not-allowed'
              }`}
            >
              <ArrowRight className="w-6 h-6 stroke-[3]" />
              <span>1. 우(→) 이동</span>
              <span className="text-[10px] font-medium opacity-85">
                {phase === 'moving_right' ? '손 떼면 정지!' : phase === 'ready_right' ? '꾹 누르고 있기 (→)' : '완료'}
              </span>
            </button>

            <button
              type="button"
              onPointerDown={(e) => beginFigureHold('up', e)}
              onPointerUp={releaseFigurePointer}
              onContextMenu={(e) => e.preventDefault()}
              disabled={phase !== 'ready_up' && phase !== 'moving_up'}
              style={{ touchAction: 'none', WebkitTouchCallout: 'none', WebkitUserSelect: 'none', userSelect: 'none' }}
              className={`py-4 px-2 sm:px-4 rounded-2xl font-black text-xs sm:text-base flex flex-col items-center justify-center gap-1 border-2 select-none transition-all ${
                phase === 'moving_up'
                  ? 'bg-amber-400 text-slate-950 border-white scale-95 shadow-lg shadow-amber-500/40 cursor-pointer'
                  : phase === 'ready_up'
                  ? 'bg-gradient-to-b from-amber-500 to-orange-600 text-slate-950 border-amber-300 shadow-lg shadow-amber-500/25 hover:brightness-110 cursor-pointer animate-pulse'
                  : 'bg-slate-900 text-slate-600 border-slate-800 cursor-not-allowed'
              }`}
            >
              <ArrowUp className="w-6 h-6 stroke-[3]" />
              <span>2. 안쪽(↑) 이동</span>
              <span className="text-[10px] font-medium opacity-85">
                {phase === 'moving_up'
                  ? upAtLimit
                    ? '끝까지 도달! 손 떼면 하강 (3초 후 자동)'
                    : '손 떼면 하강!'
                  : phase === 'ready_up'
                  ? '꾹 누르고 있기 (↑)'
                  : phase === 'ready_right' || phase === 'moving_right'
                  ? '1단계 먼저'
                  : '작동 중'}
              </span>
            </button>
            {canStopDescend && (
              <button
                type="button"
                onClick={handleStopDescend}
                disabled={phase !== 'descending'}
                className={`py-4 px-2 rounded-2xl font-black text-sm sm:text-base flex flex-col items-center justify-center gap-1 border-2 select-none transition-all ${
                  phase === 'descending'
                    ? 'bg-gradient-to-b from-red-500 to-red-700 text-white border-red-200 shadow-lg shadow-red-500/45 hover:brightness-110 active:scale-95 cursor-pointer animate-pulse'
                    : 'bg-slate-900 text-slate-600 border-slate-800 cursor-not-allowed'
                }`}
              >
                <span className="text-xl leading-none">🛑</span>
                <span>STOP</span>
                <span className="text-[10px] font-medium opacity-85">
                  {phase === 'descending' ? '바로 집기 (Space)' : '하강 중에만'}
                </span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>

      {isMachinePickerOpen && (() => {
        const pickerItems =
          pickerCategory === 'all'
            ? machineSummaries
            : machineSummaries.filter((m) => getMachineCategory(m.index) === pickerCategory);
        return (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm"
          onClick={() => setIsMachinePickerOpen(false)}
        >
          <div
            className="bg-slate-900 border border-emerald-500/40 w-full max-w-2xl rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="px-4 py-3.5 bg-slate-950/90 border-b border-slate-800 space-y-2.5 shrink-0">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <LayoutGrid className="w-4 h-4 text-emerald-400" />
                  <h3 className="text-sm sm:text-base font-black text-white">가챠판 상품 선택 ({pickerItems.length}종)</h3>
                </div>
                <button
                  type="button"
                  onClick={() => setIsMachinePickerOpen(false)}
                  className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                  aria-label="닫기"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                {(
                  [
                    { key: 'all' as const, label: '전체' },
                    { key: 'figure' as const, label: '📦 피규어' },
                    { key: 'plush' as const, label: '🧸 인형' },
                    { key: 'pusher' as const, label: '⚡ 밀판' },
                    { key: 'capsule' as const, label: '🎲 캡슐' },
                    { key: 'special' as const, label: '🌀 회전판·기믹' },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setPickerCategory(t.key)}
                    className={`px-2.5 py-1 rounded-xl border text-[11px] font-black transition-all cursor-pointer ${
                      pickerCategory === t.key
                        ? 'bg-emerald-500/25 border-emerald-400 text-emerald-100'
                        : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-slate-400 hover:text-white'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>
            <div className="p-3 sm:p-4 overflow-y-auto grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              {pickerItems.map((ms) => {
                const spec = PRIZE_SPECS[ms.index];
                const isActive =
                  !showSlotMachine && !showJanken && !showPachinko && !showMedal && !showHoldem && !showDarts && !showBigDoll && ms.index === machineIndex;
                const rewardSol = getBoxRewardAmount(ms.index);
                return (
                  <button
                    key={ms.index}
                    type="button"
                    onClick={() => {
                      onSelectMachine?.(ms.index);
                      setIsMachinePickerOpen(false);
                    }}
                    className={`p-2.5 rounded-2xl border text-left transition-all cursor-pointer flex items-center gap-2.5 ${
                      isActive
                        ? 'bg-emerald-500/20 border-emerald-400 ring-1 ring-emerald-400/50 shadow-md'
                        : ms.hasStock
                        ? 'bg-slate-950/85 hover:bg-slate-800/90 border-slate-800 hover:border-slate-600'
                        : 'bg-slate-950/50 hover:bg-slate-900/70 border-slate-800/70 opacity-65'
                    }`}
                  >
                    {spec?.isCapsule ? (
                      <CapsuleTrioThumb className="w-11 h-11" />
                    ) : (
                      spec?.imgSrc && (
                        <img
                          src={spec.imgSrc}
                          alt={ms.shortName}
                          className="w-11 h-11 rounded-xl object-cover bg-slate-900 border border-slate-700/80 shrink-0"
                        />
                      )
                    )}
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-center gap-1">
                        <span className={`text-xs font-black truncate ${isActive ? 'text-emerald-200' : 'text-white'}`}>
                          {ms.shortName}
                        </span>
                      </div>
                      <div className="text-[10px] text-amber-300 font-mono font-bold">
                        🪙 {rewardSol} SOL
                      </div>
                      <div className="flex items-center gap-1 flex-wrap">
                        {ms.suspended ? (
                          <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[9px] font-bold">
                            🛠️ 점검중
                          </span>
                        ) : ms.lockedBy ? (
                          <span className="px-1.5 py-0.5 rounded bg-rose-500/20 text-rose-300 text-[9px] font-bold">
                            🔥 {ms.lockedBy}
                          </span>
                        ) : ms.hasStock ? (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[9px] font-bold">
                            ● 플레이 가능
                          </span>
                        ) : (
                          <span className="px-1.5 py-0.5 rounded bg-slate-800 text-rose-400 text-[9px] font-bold">
                            품절
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })}
              {pickerCategory === 'all' && (
                <>
                  {([
                    {
                      key: 'slot' as const,
                      icon: '🎰',
                      label: '777 슬롯머신',
                      hint: '레버 1회 = 가챠권 1장',
                      active: showSlotMachine,
                      suspended: suspendedMinigames.includes('slot'),
                      onClick: () => {
                        setShowJanken(false);
                        setShowPachinko(false);
                  setShowMedal(false); setShowHoldem(false); setShowDarts(false); setShowBigDoll(false);
                        setShowRoulette(false);
                        setShowSlotMachine(true);
                      },
                    },
                    {
                      key: 'janken' as const,
                      icon: '✊',
                      label: '짱켄맨',
                      hint: '가위바위보 1회 = 가챠권 1장',
                      active: showJanken,
                      suspended: suspendedMinigames.includes('janken'),
                      onClick: () => {
                        setShowSlotMachine(false);
                        setShowPachinko(false);
                  setShowMedal(false); setShowHoldem(false); setShowDarts(false); setShowBigDoll(false);
                        setShowRoulette(false);
                        setShowJanken(true);
                      },
                    },
                    {
                      key: 'pachinko' as const,
                      icon: '🪙',
                      label: '파친코',
                      hint: '가챠권 1장 = 쇠구슬 10개',
                      active: showPachinko,
                      suspended: suspendedMinigames.includes('pachinko'),
                      onClick: () => {
                        setShowSlotMachine(false);
                        setShowJanken(false);
                        setShowRoulette(false);
                        setShowPachinko(true);
                      },
                    },
                    {
                      key: 'medal' as const,
                      icon: '🪙',
                      label: '메달 푸셔',
                      hint: '가챠권 1장 = 메달 30개',
                      active: showMedal,
                      suspended: suspendedMinigames.includes('medal' as any),
                      onClick: () => {
                        setShowSlotMachine(false);
                        setShowJanken(false);
                        setShowPachinko(false);
                        setShowRoulette(false);
                        setShowMedal(true);
                      },
                    },
                    {
                      key: 'roulette' as const,
                      icon: '🎡',
                      label: '룰렛',
                      hint: '가챠권 1장 = 1회 스핀',
                      active: showRoulette,
                      suspended: suspendedMinigames.includes('roulette'),
                      onClick: () => {
                        setShowSlotMachine(false);
                        setShowJanken(false);
                        setShowPachinko(false);
                  setShowMedal(false); setShowHoldem(false); setShowDarts(false); setShowBigDoll(false);
                        setShowRoulette(true);
                      },
                    },
                    {
                      key: 'holdem' as const,
                      icon: '🃏',
                      label: '얼티밋 홀덤',
                      hint: '가챠권 1장 = 칩 10개',
                      active: showHoldem,
                      suspended: suspendedMinigames.includes('holdem' as any),
                      onClick: () => setShowHoldem(true),
                    },
                    {
                      key: 'darts' as const,
                      icon: '🎯',
                      label: '다트',
                      hint: '가챠권 1장 = 3발',
                      active: showDarts,
                      suspended: suspendedMinigames.includes('darts' as any),
                      onClick: () => setShowDarts(true),
                    },
                  ]).map((mg) => (
                    <button
                      key={mg.key}
                      type="button"
                      onClick={() => {
                        mg.onClick();
                        setIsMachinePickerOpen(false);
                      }}
                      className={`p-2.5 rounded-2xl border text-left transition-all cursor-pointer flex items-center gap-2.5 ${
                        mg.active
                          ? 'bg-emerald-500/20 border-emerald-400 ring-1 ring-emerald-400/50 shadow-md'
                          : 'bg-slate-950/85 hover:bg-slate-800/90 border-slate-800 hover:border-slate-600'
                      }`}
                    >
                      <div className="w-11 h-11 rounded-xl bg-slate-900 border border-slate-700/80 shrink-0 flex items-center justify-center text-xl">
                        {mg.icon}
                      </div>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <span className={`text-xs font-black truncate block ${mg.active ? 'text-emerald-200' : 'text-white'}`}>
                          {mg.label}
                        </span>
                        <div className="text-[10px] text-amber-300 font-mono font-bold truncate">{mg.hint}</div>
                        <div className="flex items-center gap-1 flex-wrap">
                          {mg.suspended ? (
                            <span className="px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300 text-[9px] font-bold">
                              🛠️ 점검중
                            </span>
                          ) : (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 text-[9px] font-bold">
                              ● 플레이 가능
                            </span>
                          )}
                        </div>
                      </div>
                    </button>
                  ))}
                </>
              )}
            </div>
          </div>
        </div>
        );
      })()}

      {isSpectatePickerOpen && (() => {
        const liveList = machineSummaries.filter((m) => Boolean(m.lockedBy) && !m.suspended);
        return (
          <div
            className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm"
            onClick={() => setIsSpectatePickerOpen(false)}
          >
            <div
              className="bg-slate-900 border border-rose-500/45 w-full max-w-md rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[80vh]"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-4 py-3.5 bg-slate-950/90 border-b border-slate-800 flex items-center justify-between gap-2 shrink-0">
                <div className="flex items-center gap-2">
                  <Radio className="w-4 h-4 text-rose-400 animate-pulse" />
                  <h3 className="text-sm sm:text-base font-black text-white">
                    실시간 관전 선택 ({liveList.length}개 진행 중)
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setIsSpectatePickerOpen(false)}
                  className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer"
                  aria-label="닫기"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="p-3 sm:p-4 overflow-y-auto space-y-2">
                {liveList.length === 0 ? (
                  <p className="py-6 text-center text-xs text-slate-400">
                    현재 진행 중인 가챠가 없습니다.
                  </p>
                ) : (
                  liveList.map((ms) => {
                    const spec = PRIZE_SPECS[ms.index];
                    return (
                      <button
                        key={ms.index}
                        type="button"
                        onClick={() => {
                          setShowSlotMachine(false);
                          setShowJanken(false);
                          setShowPachinko(false);
                  setShowMedal(false); setShowHoldem(false); setShowDarts(false); setShowBigDoll(false);
                          setShowRoulette(false);
                          onSelectMachine?.(ms.index);
                          setIsSpectatePickerOpen(false);
                        }}
                        className="w-full p-3 rounded-2xl bg-slate-950/90 hover:bg-slate-800/90 border border-rose-500/35 hover:border-rose-400 text-left flex items-center gap-3 cursor-pointer transition-all"
                      >
                        {spec?.isCapsule ? (
                          <CapsuleTrioThumb className="w-11 h-11" />
                        ) : (
                          spec?.imgSrc && (
                            <img
                              src={spec.imgSrc}
                              alt={ms.shortName}
                              className="w-11 h-11 rounded-xl object-cover bg-slate-900 border border-slate-700 shrink-0"
                            />
                          )
                        )}
                        <div className="min-w-0 flex-1">
                          <div className="text-xs sm:text-sm font-black text-white truncate">
                            {ms.shortName}
                          </div>
                          <div className="text-[11px] text-rose-300 font-bold flex items-center gap-1 mt-0.5">
                            <span className="w-2 h-2 rounded-full bg-rose-400 animate-pulse" />
                            <span>{ms.lockedBy}님 가챠 진행 중 · 클릭하여 관전</span>
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
};
