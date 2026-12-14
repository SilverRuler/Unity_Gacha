/**
 * Unity WebGL 크레인 엔진 브리지 (gacha2).
 *
 * RapierUfoMachine3D 의 Rapier/Three.js 엔진 자리에 꽂혀서, 같은 simControlRef 인터페이스를 제공한다.
 * - UI/단계(phase)/턴·락/가챠권/결과 전송은 기존 React 코드가 그대로 담당
 * - Unity 는 피규어(2집게 브릿지) · 인형(4집게 산더미) · 밀판(4집게 + 왕복 밀대) 3종을 원본 Rapier 수치 그대로 시뮬레이션
 * - 박스 정면/측면 그림·배출구 표지판은 원본과 똑같은 Canvas 코드로 그려 blob/data URL 로 Unity 에 넘긴다
 * - Unity 인스턴스는 페이지 전체에서 1개만 만들고, 가챠판을 바꿔도 다시 로드하지 않고 재구성(JsConfigure)만 한다
 * - 좌표는 서버(Rapier) 좌표계 그대로 주고받는다 (Unity 내부에서 z 반전 처리)
 */
import type { MutableRefObject } from 'react';
import type { GachaBoxItem } from '../types/gacha';
import { PRIZE_SPECS, getMachineProfile, type PhysicsTuning } from '../constants/prizes';
import {
  getBoxDimensions,
  getBoxRewardAmount,
  getCapsulePoolInfo,
  getPokemonCapsuleInfo,
  isBoxAtInitialPose,
  isCapsuleSlot,
  isPlushSlot,
  isPusherSlot,
  isTurntableSlot,
  isGimmickSlot,
  isSeesawSlot,
  isMagnetSlot,
  getItemDimensions,
  getTurntableSkinSlot,
  getGimmickSeat,
  GACHA_MACHINE_COUNT,
  TURNTABLE_CENTER_X,
  TURNTABLE_CENTER_Z,
  TURNTABLE_RADIUS,
  TURNTABLE_TOP_Y,
  TURNTABLE_SPEED,
} from '../constants/gacha';

/** RapierUfoMachine3D 내부의 GachaLiveFrame 과 호환되는 느슨한 타입 */
type GachaLiveFrame = { effect?: any } & Record<string, any>;

/** Unity 로 도는 가챠판: 시소(#20)·자석(#21)(Three.js+Rapier3D 전용)을 제외한 피규어·인형·밀판·캡슐토이·회전판·기믹 */
export const isUnityMachine = (idx: number) =>
  Number.isInteger(idx) &&
  idx >= 0 &&
  idx < GACHA_MACHINE_COUNT &&
  !isSeesawSlot(idx) &&
  !isMagnetSlot(idx);
/** gacha2 전용 빌드: 미니게임(777/가위바위보/파친코/룰렛) 버튼 숨김 */
export const GACHA2_MODE = false;

type CranePhaseLike = string;

export interface UnitySimControl {
  syncFromItems: (nextItems: GachaBoxItem[]) => void;
  resetClawToHome: () => void;
  prepareTurnStart: (nextItems: GachaBoxItem[]) => void;
  startDescending: () => void;
  /** 12-07 대형 뽑기 줄 끊기: CUT 버튼 */
  cut?: () => void;
  /** 12-07 서버 줄 체력 → Unity (줄 색) */
  setCutHp?: (hp: number) => void;
  playWinFx: (rarity: string) => void;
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
  stopDescending: () => void;
  applyLiveTuning: (t: PhysicsTuning) => void;
  rebuildPrizesForTuning: () => void;
  updateRedBarSpacing: (halfZ: number) => void;
  /** 하이라이트 리플레이: 당시 상품 배치로 교체 (이후 replayFrameRef 프레임을 관전처럼 재생) */
  loadReplayItems: (list: GachaBoxItem[]) => void;
}

export interface TurnFinishPayloadLike {
  wonItemIds: string[];
  updatedItems: {
    id: string;
    position: [number, number, number];
    quaternion: [number, number, number, number];
    isInitialState?: boolean;
  }[];
  actionSummary: string;
}

export interface UnityEngineOptions {
  container: HTMLDivElement;
  machineIndex: number;
  phaseRef: MutableRefObject<CranePhaseLike>;
  cameraViewRef: MutableRefObject<string>;
  frontTiptoeDegRef: MutableRefObject<number>;
  itemsRef: MutableRefObject<GachaBoxItem[]>;
  isMyTurnRef: MutableRefObject<boolean>;
  lockedByOtherRef: MutableRefObject<string | null>;
  spectateFrameRef: MutableRefObject<GachaLiveFrame | null>;
  /** 리플레이 재생 중이면 실시간 관전 프레임보다 우선 */
  replayFrameRef?: MutableRefObject<GachaLiveFrame | null>;
  sandboxModeRef: MutableRefObject<boolean | undefined>;
  turnKeyRef: MutableRefObject<string | null>;
  selectedMemberRef: MutableRefObject<string>;
  machineIndexRef: MutableRefObject<number>;
  liveEffectRef: MutableRefObject<{ effect: GachaLiveFrame['effect']; seq: number }>;
  freeMoveKeysRef: MutableRefObject<{ up: boolean; down: boolean; left: boolean; right: boolean }>;
  tuningRef: MutableRefObject<PhysicsTuning>;
  redBarHalfZRef: MutableRefObject<number>;
  onTurnFinish: (p: TurnFinishPayloadLike) => void;
  setCranePhase: (p: any) => void;
  setEngineReady: (v: boolean) => void;
  setEngineError: (v: string | null) => void;
  setDroppedThisTurn: (n: number) => void;
  triggerFinishWin: (rarity?: string) => void;
  triggerBalanceCatch: () => void;
  triggerExtremeDrr: () => void;
  triggerNearNear: () => void;
  triggerStrongGrip: () => void;
  playTone: (freq: number, duration?: number, type?: OscillatorType, gainVal?: number) => void;
  soundEnabledRef?: MutableRefObject<boolean>;
}

interface UnityInstance {
  SendMessage: (obj: string, method: string, arg?: string | number) => void;
  Quit: () => Promise<void>;
}

declare global {
  interface Window {
    __aialUnityBridge?: { emit: (type: string, payload: string) => void };
    createUnityInstance?: (canvas: HTMLCanvasElement, config: Record<string, unknown>, onProgress?: (p: number) => void) => Promise<UnityInstance>;
  }
}

const UNITY_BASE = '/unity';
const abs = (src: string) => new URL(src, window.location.origin).toString();

// ======================================================================
// 원본과 동일한 Canvas 텍스처 (createFigureFrontTexture / createSidePanelTexture / 배출구 표지판)
// ======================================================================
function getSpec(slot: number) {
  const n = PRIZE_SPECS.length;
  return PRIZE_SPECS[((slot % n) + n) % n];
}

function canvasToBlobUrl(canvas: HTMLCanvasElement): Promise<string> {
  return new Promise((resolve) => {
    canvas.toBlob((b) => resolve(b ? URL.createObjectURL(b) : canvas.toDataURL('image/png')), 'image/png');
  });
}

function drawSidePanel(title: string, accent: string, bg: string, rewardSol: number): HTMLCanvasElement {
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
  return canvas;
}

function drawFigureFront(slot: number, label: string, img?: HTMLImageElement): HTMLCanvasElement {
  const spec = getSpec(slot);
  const cw = spec.isSquare ? 384 : 256;
  const ch = spec.isSquare ? 440 : 512;
  const canvas = document.createElement('canvas');
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;
  ctx.fillStyle = spec.frontBg;
  ctx.fillRect(0, 0, cw, ch);
  if (img && img.width > 0 && img.height > 0) {
    const drawW = cw - 16;
    const drawH = spec.isSquare ? ch - 84 : ch - 16;
    const targetAspect = drawW / drawH;
    const srcAspect = img.width / img.height;
    let sx = 0, sy = 0, sw = img.width, sh = img.height;
    if (srcAspect > targetAspect) {
      sw = img.height * targetAspect;
      sx = (img.width - sw) / 2;
    } else {
      sh = img.width / targetAspect;
      sy = (img.height - sh) * 0.2;
    }
    ctx.drawImage(img, sx, sy, sw, sh, 8, 8, drawW, drawH);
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
  ctx.fillText(`${label} · ${getBoxRewardAmount(slot)} SOL`, cw / 2, bannerY + 52);
  ctx.strokeStyle = spec.frontAccent;
  ctx.lineWidth = 10;
  ctx.strokeRect(5, 5, cw - 10, ch - 10);
  return canvas;
}

const figureTexReady = new Map<string, { front: string; side: string }>();
const figureTexLoading = new Map<string, Promise<{ front: string; side: string }>>();

function ensureFigureTex(slot: number, label: string): Promise<{ front: string; side: string }> {
  const key = `${slot}|${label}`;
  const hit = figureTexLoading.get(key);
  if (hit) return hit;
  const spec = getSpec(slot);
  const p = new Promise<HTMLImageElement | undefined>((resolve) => {
    const img = new window.Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(undefined);
    img.src = spec.imgSrc;
  }).then(async (img) => {
    const [front, side] = await Promise.all([
      canvasToBlobUrl(drawFigureFront(slot, label, img)),
      canvasToBlobUrl(drawSidePanel(spec.title, spec.sideAccent, spec.sideBg, getBoxRewardAmount(slot))),
    ]);
    const r = { front, side };
    figureTexReady.set(key, r);
    return r;
  });
  figureTexLoading.set(key, p);
  return p;
}

function drawSign(bg: string, border: string, sub: string, subColor: string): string {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 256, 128);
    ctx.strokeStyle = border;
    ctx.lineWidth = 8;
    ctx.strokeRect(6, 6, 244, 116);
    ctx.fillStyle = '#fef08a';
    ctx.font = 'bold 36px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('🎁 WIN', 128, 58);
    ctx.fillStyle = subColor;
    ctx.font = 'bold 26px sans-serif';
    ctx.fillText(sub, 128, 98);
  }
  return c.toDataURL('image/png');
}

function drawPushTop(): string {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 192;
  const ctx = c.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#0f172a';
    ctx.fillRect(0, 0, 256, 192);
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 8;
    ctx.strokeRect(6, 6, 244, 180);
    ctx.fillStyle = '#facc15';
    ctx.font = 'bold 34px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('⚡ 밀판 ⚡', 128, 76);
    ctx.fillStyle = '#f87171';
    ctx.font = 'bold 32px sans-serif';
    ctx.fillText('▼ PUSH ▼', 128, 136);
  }
  return c.toDataURL('image/png');
}

// ======================================================================
// 실제 오락실 크레인 연출용 아트 (백라이트 백보드 / 바닥 매트) — 절차적으로 그림
// ======================================================================
type CabinetKind = 'figure' | 'plush' | 'pusher';
const cabinetArt = new Map<string, Promise<[string, string]>>();
function drawBackboard(kind: CabinetKind, title: string, accent: string, words?: [string, string]): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 640;
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  const pal = kind === 'plush'
    ? ['#4a044e', '#be185d', '#f9a8d4', '#fdf2f8']
    : kind === 'pusher'
    ? ['#431407', '#c2410c', '#fde047', '#fffbeb']
    : ['#0c1445', '#1d4ed8', '#67e8f9', '#ecfeff'];
  const g = ctx.createRadialGradient(256, 250, 30, 256, 320, 480);
  g.addColorStop(0, pal[1]);
  g.addColorStop(1, pal[0]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 640);
  // 방사형 선버스트
  ctx.save();
  ctx.translate(256, 250);
  for (let i = 0; i < 24; i++) {
    ctx.rotate((Math.PI * 2) / 24);
    ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.06)';
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.lineTo(700, -90);
    ctx.lineTo(700, 90);
    ctx.fill();
  }
  ctx.restore();
  // 하프톤 점
  for (let y = 0; y < 640; y += 16)
    for (let x = (y / 16) % 2 ? 8 : 0; x < 512; x += 16) {
      const r = 1 + 2.2 * (y / 640);
      ctx.fillStyle = 'rgba(255,255,255,0.07)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
  // 별
  const rnd = (n: number) => { const v = Math.sin(n * 91.7 + title.length * 13.1) * 43758.5453; return v - Math.floor(v); };
  for (let i = 0; i < 26; i++) {
    const x = rnd(i) * 512, y = rnd(i + 50) * 620, s = 4 + rnd(i + 99) * 10;
    ctx.fillStyle = i % 3 ? pal[2] : '#ffffff';
    ctx.globalAlpha = 0.55 + rnd(i + 7) * 0.45;
    ctx.beginPath();
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4, rr = k % 2 ? s * 0.35 : s;
      ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    ctx.fill();
  }
  ctx.globalAlpha = 1;
  // 네온 타이틀
  const neon = (text: string, y: number, size: number, color: string) => {
    ctx.font = `900 ${size}px sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    ctx.shadowColor = color;
    ctx.shadowBlur = 26;
    ctx.lineWidth = 10;
    ctx.strokeStyle = color;
    ctx.strokeText(text, 256, y);
    ctx.shadowBlur = 8;
    ctx.fillStyle = pal[3];
    ctx.fillText(text, 256, y);
    ctx.shadowBlur = 0;
  };
  neon(words?.[0] || (kind === 'plush' ? 'PLUSH' : kind === 'pusher' ? 'PUSHER' : 'PRIZE'), 120, 92, pal[2]);
  neon(words?.[1] || (kind === 'plush' ? 'PARADISE' : kind === 'pusher' ? 'CHANCE!' : 'CATCHER'), 215, 74, accent || pal[2]);
  ctx.font = '900 30px sans-serif';
  ctx.fillStyle = '#ffffff';
  ctx.fillText(`★ ${title} ★`, 256, 300);
  // 하단 안내판
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillRect(40, 520, 432, 84);
  ctx.strokeStyle = pal[2];
  ctx.lineWidth = 4;
  ctx.strokeRect(40, 520, 432, 84);
  ctx.fillStyle = pal[3];
  ctx.font = 'bold 26px sans-serif';
  ctx.fillText(kind === 'figure' ? '→ 한 번 · ↑ 한 번 · 떨어뜨리면 GET!' : kind === 'pusher' ? '캡슐을 밀판 위로 올려라!' : '배출구에 넣으면 GET!', 256, 548);
  ctx.font = 'bold 20px monospace';
  ctx.fillStyle = pal[2];
  ctx.fillText('AIAL AMUSEMENT · 1 PLAY = 1 TICKET', 256, 582);
  return c;
}

function drawFloorMat(kind: CabinetKind): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  if (!ctx) return c;
  if (kind === 'figure') {
    // 다이아몬드 체크 고무 매트
    ctx.fillStyle = '#18181b';
    ctx.fillRect(0, 0, 512, 512);
    for (let y = 0; y < 512; y += 32)
      for (let x = 0; x < 512; x += 32) {
        ctx.save();
        ctx.translate(x + 16, y + 16);
        ctx.rotate(((x + y) / 32) % 2 ? Math.PI / 4 : -Math.PI / 4);
        ctx.fillStyle = '#3f3f46';
        ctx.fillRect(-11, -2.5, 22, 5);
        ctx.restore();
      }
    ctx.strokeStyle = '#facc15';
    ctx.lineWidth = 14;
    ctx.setLineDash([28, 22]);
    ctx.strokeRect(14, 14, 484, 484);
  } else {
    const [a, b, d] = kind === 'plush' ? ['#fbcfe8', '#f9a8d4', '#db2777'] : ['#1c1917', '#292524', '#facc15'];
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 8; x++) {
        ctx.fillStyle = (x + y) % 2 ? a : b;
        ctx.fillRect(x * 64, y * 64, 64, 64);
      }
    ctx.fillStyle = d;
    ctx.globalAlpha = 0.5;
    ctx.font = '900 30px sans-serif';
    ctx.textAlign = 'center';
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 8; x++) if ((x + y) % 2 === 0) ctx.fillText(kind === 'plush' ? '♥' : '★', x * 64 + 32, y * 64 + 43);
    ctx.globalAlpha = 1;
  }
  return c;
}

// ======================================================================
// 모터 소리 (갠트리 스텝모터 / 윈치) — WebAudio 로 합성, 소리 끄기 설정을 따름
// ======================================================================
class MotorSound {
  private ctx: AudioContext | null = null;
  private osc: OscillatorNode | null = null;
  private sub: OscillatorNode | null = null;
  private lfo: OscillatorNode | null = null;
  private gain: GainNode | null = null;
  private filt: BiquadFilterNode | null = null;
  private mode = '';
  set(mode: '' | 'gantry' | 'winch_down' | 'winch_up', enabled: boolean) {
    if (!enabled) mode = '';
    if (mode === this.mode) return;
    this.mode = mode;
    if (!this.ctx) {
      if (!mode) return;
      try {
        const AC = window.AudioContext || (window as any).webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        const ctx = this.ctx;
        this.osc = ctx.createOscillator();
        this.osc.type = 'sawtooth';
        this.sub = ctx.createOscillator();
        this.sub.type = 'square';
        this.lfo = ctx.createOscillator();
        this.lfo.frequency.value = 23;
        const lfoGain = ctx.createGain();
        lfoGain.gain.value = 6;
        this.lfo.connect(lfoGain);
        lfoGain.connect(this.osc.frequency);
        this.filt = ctx.createBiquadFilter();
        this.filt.type = 'lowpass';
        this.filt.Q.value = 2.5;
        const subGain = ctx.createGain();
        subGain.gain.value = 0.5;
        this.gain = ctx.createGain();
        this.gain.gain.value = 0;
        this.osc.connect(this.filt);
        this.sub.connect(subGain);
        subGain.connect(this.filt);
        this.filt.connect(this.gain);
        this.gain.connect(ctx.destination);
        this.osc.start();
        this.sub.start();
        this.lfo.start();
      } catch {
        this.ctx = null;
        return;
      }
    }
    const ctx = this.ctx!;
    if (ctx.state === 'suspended') ctx.resume().catch(() => {});
    const t = ctx.currentTime;
    const [f, cut, vol] = mode === 'gantry' ? [118, 620, 0.035] : mode === 'winch_down' ? [86, 420, 0.04] : mode === 'winch_up' ? [104, 520, 0.045] : [60, 300, 0];
    this.osc!.frequency.setTargetAtTime(f, t, 0.08);
    this.sub!.frequency.setTargetAtTime(f / 2, t, 0.08);
    this.filt!.frequency.setTargetAtTime(cut, t, 0.05);
    this.gain!.gain.setTargetAtTime(vol, t, mode ? 0.05 : 0.09);
  }
  stop() { this.set('', false); }
}
const motor = new MotorSound();

/** 서버 아이템 + 슬롯 스펙을 Unity 로 보낼 형태로 직렬화 */
export function serializeItems(items: GachaBoxItem[], onFigureTex: (key: string, t: { front: string; side: string }) => void): string {
  return JSON.stringify(
    items.map((it) => {
      const slot = it.slotIndex;
      const seat = it.seatIndex ?? 0;
      // 회전판: 자리별 인형 스킨(기존 인형 기계의 모델/이미지) · 기믹: 자리별 기믹 규격
      const spec = getSpec(isTurntableSlot(slot) ? getTurntableSkinSlot(seat) : slot);
      const dims = getItemDimensions(slot, seat);
      const kind = isCapsuleSlot(slot) ? 'capsule' : isPusherSlot(slot) ? 'pusher' : isPlushSlot(slot) ? 'plush' : 'figure';
      const base: Record<string, unknown> = {
        id: it.id,
        kind,
        slot,
        position: it.position,
        quaternion: it.quaternion,
        w: dims.w,
        h: dims.h,
        d: dims.d,
        mass: spec.mass,
        friction: spec.friction,
        com: spec.comOffset,
        isInitial: isBoxAtInitialPose(it),
        rarity: it.rarity || null,
      };
      if (kind === 'capsule') {
        const capInfo = getCapsulePoolInfo(it);
        base.isMiss = capInfo.isMiss;
        base.key = capInfo.key;
        base.ring = capInfo.ring;
        if (capInfo.imgSrc) base.img = abs(capInfo.imgSrc);
      } else if (kind === 'figure') {
        const key = `${slot}|${it.label}`;
        const ready = figureTexReady.get(key);
        base.texKey = key;
        base.frontBg = spec.frontBg;
        base.sideBg = spec.sideBg;
        if (ready) {
          base.frontTex = ready.front;
          base.sideTex = ready.side;
        } else {
          ensureFigureTex(slot, it.label).then((t) => onFigureTex(key, t));
        }
      } else if (kind === 'plush' && isGimmickSlot(slot)) {
        base.gimmick = getGimmickSeat(seat).gimmick;
        base.seat = seat;
      } else if (kind === 'plush') {
        base.img = abs(spec.imgSrc);
        base.geo = abs(spec.plushGeoSrc || '/assets/sandrone_plush_geo.json');
        base.parts = spec.plushParts || null;
      } else {
        const poke = getPokemonCapsuleInfo(it.seatIndex ?? 0, it.label);
        base.pokeColor = poke.color;
        base.pokeImg = abs(poke.imgSrc);
      }
      return base;
    })
  );
}

// ======================================================================
// 페이지 전체에서 공유하는 Unity 인스턴스 1개
// ======================================================================
export const shared: {
  instance: UnityInstance | null;
  wrap: HTMLDivElement | null;
  loading: HTMLDivElement | null;
  ready: boolean;
  started: boolean;
  error: string | null;
  handler: ((type: string, payload: string) => void) | null;
  onLoadError: ((msg: string) => void) | null;
} = { instance: null, wrap: null, loading: null, ready: false, started: false, error: null, handler: null, onLoadError: null };

/** 지갑 등 브라우저 확장 프로그램이 낸 오류인지 (예: MetaMask "Failed to connect") */
const EXT_ERR_RE = /-extension:\/\/|MetaMask|ethereum|phantom/i;
function isExtensionError(e: Event): boolean {
  const ev = e as ErrorEvent & PromiseRejectionEvent;
  const err = (ev.reason ?? ev.error) as { stack?: string; message?: string } | string | undefined;
  const text = [ev.message, ev.filename, typeof err === 'string' ? err : err?.message, typeof err === 'object' ? err?.stack : ''].join(' ');
  return EXT_ERR_RE.test(text);
}
let extGuardInstalled = false;
/** Unity 로더는 window 의 모든 error/unhandledrejection 을 잡아 alert 를 띄우거나 (로딩 중이면) 시작을 실패시킨다.
 *  로더보다 먼저 리스너를 달아 확장 프로그램 오류는 Unity 까지 가지 않게 막는다. */
function installExtensionErrorGuard() {
  if (extGuardInstalled) return;
  extGuardInstalled = true;
  const guard = (e: Event) => {
    if (!isExtensionError(e)) return;
    e.stopImmediatePropagation();
    console.warn('[Unity] 확장 프로그램 오류 무시', (e as PromiseRejectionEvent).reason ?? (e as ErrorEvent).message);
  };
  window.addEventListener('error', guard);
  window.addEventListener('unhandledrejection', guard);
}

let loaderPromise: Promise<void> | null = null;
function loadUnityLoader(src: string): Promise<void> {
  if (window.createUnityInstance) return Promise.resolve();
  if (loaderPromise) return loaderPromise;
  installExtensionErrorGuard();
  loaderPromise = new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      loaderPromise = null;
      reject(new Error('Unity loader 로드 실패'));
    };
    document.head.appendChild(s);
  });
  return loaderPromise;
}

export function ensureShared(): HTMLDivElement {
  if (shared.wrap) return shared.wrap;
  const wrap = document.createElement('div');
  wrap.style.cssText = 'position:absolute;inset:0;';
  const canvas = document.createElement('canvas');
  canvas.id = 'aial-unity-canvas';
  // 입력은 React 버튼이 담당 → 캔버스는 터치/스크롤을 가로채지 않게
  canvas.style.cssText = 'width:100%;height:100%;display:block;pointer-events:none;background:#040c14;';
  const loading = document.createElement('div');
  loading.style.cssText =
    'position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:10px;color:#6ee7b7;font:700 13px system-ui,sans-serif;pointer-events:none;';
  loading.innerHTML =
    '<div>⚙️ Unity 크레인 엔진 로딩 중...</div><div style="width:min(60%,260px);height:8px;border-radius:4px;background:#ffffff1f;overflow:hidden"><div data-bar style="width:0%;height:100%;background:linear-gradient(90deg,#10b981,#facc15)"></div></div><div style="font-weight:500;color:#94a3b8;font-size:11px">처음 한 번만 받고, 다음부터는 캐시에서 바로 열립니다</div>';
  wrap.appendChild(canvas);
  wrap.appendChild(loading);
  shared.wrap = wrap;
  shared.loading = loading;

  window.__aialUnityBridge = {
    emit: (type, payload) => {
      if (type === 'ready') {
        shared.ready = true;
        shared.loading?.remove();
      }
      shared.handler?.(type, payload);
    },
  };

  shared.started = true;
  (async () => {
    try {
      const manifest = await (await fetch(`${UNITY_BASE}/build.json`, { cache: 'no-cache' })).json();
      await loadUnityLoader(`${UNITY_BASE}/Build/${manifest.loader}`);
      if (!window.createUnityInstance) throw new Error('createUnityInstance 없음');
      const bar = loading.querySelector('[data-bar]') as HTMLDivElement | null;
      shared.instance = await window.createUnityInstance(
        canvas,
        {
          dataUrl: `${UNITY_BASE}/Build/${manifest.data}`,
          frameworkUrl: `${UNITY_BASE}/Build/${manifest.framework}`,
          codeUrl: `${UNITY_BASE}/Build/${manifest.code}`,
          streamingAssetsUrl: `${UNITY_BASE}/StreamingAssets`,
          companyName: 'AIAL',
          productName: 'AIAL Gacha',
          productVersion: manifest.version || '1',
          devicePixelRatio: Math.min(window.devicePixelRatio || 1, 2),
          matchWebGLToCanvasSize: true,
          autoSyncPersistentDataPath: true,
          // Unity 로더는 페이지의 모든 오류(지갑 확장 프로그램 포함)를 잡아 alert 로 띄운다.
          // 확장 프로그램(MetaMask 등)에서 난 오류는 Unity 와 무관하므로 무시한다 (true = 처리함 → 기본 alert 안 띄움).
          errorHandler: (message: unknown, filename: unknown) => {
            const text = `${String(message ?? '')} ${String(filename ?? '')}`;
            if (EXT_ERR_RE.test(text)) {
              console.warn('[Unity] 확장 프로그램 오류 무시:', text.slice(0, 200));
              return true;
            }
            return false;
          },
        },
        (p) => {
          if (bar) bar.style.width = `${Math.round(p * 100)}%`;
        }
      );
    } catch (err: any) {
      console.error('Unity init failed:', err);
      shared.error = String(err?.message || err);
      shared.onLoadError?.(shared.error);
    }
  })();
  return wrap;
}

export function startUnityCraneEngine(o: UnityEngineOptions): { control: UnitySimControl; dispose: () => void } {
  let disposed = false;
  let rafId = 0;
  let configured = false;
  let lastSentPhase = '';
  let lastCam = '';
  let lastFree = '';
  let lastTuning: PhysicsTuning | null = null;
  let lastRedBar = NaN;
  let lastSpectateFrame: GachaLiveFrame | null = null;
  let spectating = false;
  let livePostInFlight = false;
  let unityPhase = 'idle';
  const turnStartItems = new Map<string, GachaBoxItem>();

  const send = (method: string, arg?: string) => {
    if (!shared.instance || !shared.ready || disposed) return;
    try {
      shared.instance.SendMessage('Game', method, arg ?? '');
    } catch (e) {
      console.error('[UnityCrane] SendMessage 실패', method, e);
    }
  };
  // 연습실(sandbox)에서만: 연출 확인용 디버그 훅 (예: __aialSandboxSend('JsWinFx', 'rainbow'))
  if (o.sandboxModeRef.current) (window as any).__aialSandboxSend = send;
  const onFigureTex = (key: string, t: { front: string; side: string }) => send('JsSetTexture', JSON.stringify({ key, ...t }));
  const items = (list: GachaBoxItem[]) => serializeItems(list, onFigureTex);

  const wrap = ensureShared();
  o.container.innerHTML = '';
  if (getComputedStyle(o.container).position === 'static') o.container.style.position = 'relative';
  o.container.appendChild(wrap);
  if (shared.error) o.setEngineError(shared.error);
  shared.onLoadError = (msg) => { if (!disposed) o.setEngineError(msg); };

  const tuningPayload = (t: PhysicsTuning) => ({
    clawTipFriction: t.clawTipFriction,
    barRingFriction: t.barRingFriction,
    massScale: t.massScale,
    useComOffset: t.useComOffset,
    timeScale: t.timeScale,
  });

  const configure = () => {
    if (configured || disposed) return;
    configured = true;
    const idx = o.machineIndex;
    const kind = isCapsuleSlot(idx) ? 'capsule' : isPusherSlot(idx) ? 'pusher' : isPlushSlot(idx) ? 'plush' : 'figure';
    const t = o.tuningRef.current;
    lastTuning = t;
    lastRedBar = o.redBarHalfZRef.current;
    send('JsConfigure', JSON.stringify({
      ...getMachineProfile(idx),
      redBarHalfZ: o.redBarHalfZRef.current,
      ...tuningPayload(t),
      kind,
      machineIndex: idx,
      turntable: isTurntableSlot(idx)
        ? { cx: TURNTABLE_CENTER_X, cz: TURNTABLE_CENTER_Z, r: TURNTABLE_RADIUS, top: TURNTABLE_TOP_Y, speed: TURNTABLE_SPEED }
        : null,
      winSign: kind === 'plush'
        ? drawSign('#064e3b', '#34d399', '배출구 (DROP)', '#a7f3d0')
        : kind === 'pusher'
        ? drawSign('#451a03', '#facc15', '투입구 (DROP)', '#fde68a')
        : undefined,
      pushTop: kind === 'pusher' ? drawPushTop() : undefined,
    }));
    // 큰 이미지는 blob URL 로 (Unity System.Uri 는 긴 data URL 을 거부)
    if (kind !== 'capsule') {
      const artKey = `${kind}|${idx}`;
      const art = cabinetArt.get(artKey) || Promise.all([
        canvasToBlobUrl(drawBackboard(kind, getSpec(idx).title || 'AIAL', getSpec(idx).frontAccent || '#22d3ee',
          isTurntableSlot(idx) ? ['SPIN &', 'CATCH!'] : isGimmickSlot(idx) ? ['GIMMICK', 'CHALLENGE'] : undefined)),
        canvasToBlobUrl(drawFloorMat(kind)),
      ]);
      cabinetArt.set(artKey, art);
      art.then(([backboard, floorMat]) => send('JsSetCabinetArt', JSON.stringify({ backboard, floorMat })));
    }
    send('JsSetItems', items(o.itemsRef.current));
    lastCam = '';
    lastSentPhase = '';
    o.setEngineReady(true);
  };

  const PHASE_TONES: Record<string, [number, number, OscillatorType?, number?]> = {
    descending: [640, 0.12],
    closing: [330, 0.1, 'square', 0.05],
    lifting: [587.33, 0.12],
    carrying: [493.88, 0.1],
    releasing: [392, 0.1],
  };

  // ---- Unity → React ----
  shared.handler = (type, payload) => {
    if (disposed) return;
    let data: any = null;
    try { data = payload ? JSON.parse(payload) : null; } catch { data = payload; }
    switch (type) {
      case 'ready':
        configure();
        break;
      case 'phase': {
        const p = typeof data === 'string' ? data : payload;
        lastSentPhase = p;
        unityPhase = p;
        o.setCranePhase(p);
        const tone = PHASE_TONES[p];
        if (tone) o.playTone(tone[0], tone[1], tone[2], tone[3]);
        break;
      }
      case 'tone': {
        const [f, d, ty, g] = String(payload).split('|');
        o.playTone(Number(f), Number(d), (ty || 'sine') as OscillatorType, Number(g) || undefined);
        break;
      }
      case 'effect': {
        const name = typeof data === 'string' ? data : payload;
        if (name === 'balance_catch') o.triggerBalanceCatch();
        else if (name === 'extreme_drr') o.triggerExtremeDrr();
        else if (name === 'near_near') o.triggerNearNear();
        else if (name === 'strong_grip') o.triggerStrongGrip();
        else if (name === 'limit_up') window.dispatchEvent(new Event('aial-crane-limit-up'));
        break;
      }
      case 'cut':
        // 12-07 줄 끊기: 판정·줄 체력 → 화면 HUD (CUT 버튼 위)
        window.dispatchEvent(new CustomEvent('aial-crane-cut', { detail: data }));
        break;
      case 'capsule_done':
        window.dispatchEvent(new CustomEvent('aial-capsule-done', { detail: data }));
        break;
      case 'dropped':
        o.setDroppedThisTurn(Number(data?.count) || 1);
        o.triggerFinishWin(typeof data?.rarity === 'string' ? data.rarity : '');
        break;
      case 'live': {
        if (o.sandboxModeRef.current || livePostInFlight || !o.isMyTurnRef.current) return;
        livePostInFlight = true;
        fetch('/api/gacha/live', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...data,
            machineIndex: o.machineIndexRef.current,
            turnKey: o.turnKeyRef.current || '',
            member: o.selectedMemberRef.current,
            effect: o.liveEffectRef.current.effect,
            effectSeq: o.liveEffectRef.current.seq,
          }),
        })
          .catch(() => {})
          .finally(() => { livePostInFlight = false; });
        break;
      }
      case 'finish': {
        const wonItemIds: string[] = Array.isArray(data?.wonItemIds) ? data.wonItemIds : [];
        const updatedItems = (Array.isArray(data?.items) ? data.items : []).map((u: any) => {
          const orig = turnStartItems.get(u.id);
          const sp = orig?.position || u.position;
          const sq = orig?.quaternion || u.quaternion;
          const moved =
            Math.hypot(u.position[0] - sp[0], u.position[2] - sp[2]) > 0.008 ||
            Math.abs(u.position[1] - sp[1]) > 0.015;
          const dot = Math.abs(u.quaternion[0] * sq[0] + u.quaternion[1] * sq[1] + u.quaternion[2] * sq[2] + u.quaternion[3] * sq[3]);
          const wasInitial = orig ? isBoxAtInitialPose(orig) : false;
          return {
            id: u.id,
            position: u.position as [number, number, number],
            quaternion: u.quaternion as [number, number, number, number],
            isInitialState: wasInitial && !moved && dot >= 0.9998,
          };
        });
        lastSentPhase = 'idle';
        o.setCranePhase('idle');
        if (!o.sandboxModeRef.current) {
          fetch('/api/gacha/live', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ clear: true, machineIndex: o.machineIndexRef.current }),
          }).catch(() => {});
        }
        o.onTurnFinish({
          wonItemIds,
          updatedItems,
          actionSummary: wonItemIds.length > 0 ? `${wonItemIds.length}개 획득` : '위치 이동',
        });
        break;
      }
    }
  };
  if (shared.ready) queueMicrotask(configure);

  // ---- React 상태 → Unity (매 프레임 변경분만 전송) ----
  const tick = () => {
    if (disposed) return;
    rafId = requestAnimationFrame(tick);
    if (!shared.ready || !configured) return;

    const p = o.phaseRef.current;
    // React 가 주도하는 단계만 전달 (하강 이후 단계는 Unity 가 주도하고 React 로 알림)
    if (p !== lastSentPhase && (p === 'idle' || p === 'free_move' || p.startsWith('ready_') || p.startsWith('moving_'))) {
      lastSentPhase = p;
      send('JsSetPhase', p);
    }

    const k = o.freeMoveKeysRef.current;
    const free = `${k.up ? 1 : 0},${k.down ? 1 : 0},${k.left ? 1 : 0},${k.right ? 1 : 0}`;

    // 모터 소리: 조작 중 이동 = 갠트리 스텝모터, 하강/상승 = 윈치
    const ph = p === 'idle' || p === 'free_move' || p.startsWith('ready_') || p.startsWith('moving_') ? p : unityPhase;
    const moving = ph.startsWith('moving_') || (ph === 'free_move' && (k.up || k.down || k.left || k.right)) || ph === 'carrying';
    motor.set(
      ph === 'descending' ? 'winch_down' : ph === 'lifting' ? 'winch_up' : moving ? 'gantry' : '',
      o.soundEnabledRef ? o.soundEnabledRef.current : true,
    );
    if (free !== lastFree) {
      lastFree = free;
      send('JsFreeMove', free);
    }

    const cam = `${o.cameraViewRef.current}|${o.frontTiptoeDegRef.current || 0}`;
    if (cam !== lastCam) {
      lastCam = cam;
      send('JsSetCamera', cam);
    }

    if (o.tuningRef.current !== lastTuning) {
      lastTuning = o.tuningRef.current;
      send('JsTuning', JSON.stringify(tuningPayload(lastTuning)));
    }
    if (o.redBarHalfZRef.current !== lastRedBar) {
      lastRedBar = o.redBarHalfZRef.current;
      send('JsRedBar', String(lastRedBar));
    }

    const replayFrame = o.replayFrameRef?.current || null;
    const watching = replayFrame ? true : !o.sandboxModeRef.current && Boolean(o.lockedByOtherRef.current) && !o.isMyTurnRef.current;
    const frame = replayFrame || o.spectateFrameRef.current;
    if (watching && frame && frame !== lastSpectateFrame) {
      lastSpectateFrame = frame;
      spectating = true;
      send('JsSpectate', JSON.stringify(frame));
    } else if (spectating && (!watching || !frame)) {
      spectating = false;
      lastSpectateFrame = null;
      send('JsSpectateEnd');
      send('JsSetItems', items(o.itemsRef.current));
    }
  };
  rafId = requestAnimationFrame(tick);

  const control: UnitySimControl = {
    syncFromItems: (nextItems) => send('JsSetItems', items(nextItems)),
    resetClawToHome: () => send('JsResetClaw'),
    prepareTurnStart: (nextItems) => {
      turnStartItems.clear();
      for (const it of nextItems) turnStartItems.set(it.id, { ...it });
      lastSentPhase = '';
      send('JsPrepareTurn', items(nextItems));
    },
    startDescending: () => send('JsStartDescending'),
    cut: () => send('JsCut', ''),
    setCutHp: (hp: number) => send('JsCutHp', String(hp)),
    playWinFx: (rarity: string) => send('JsWinFx', rarity || ''),
    spinCapsule: (payload) => send('JsCapsuleSpin', JSON.stringify(payload)),
    loadReplayItems: (list) => {
      lastSpectateFrame = null;
      send('JsSetItems', items(list));
    },
    stopDescending: () => send('JsStopDescend'),
    applyLiveTuning: (t) => {
      lastTuning = t;
      send('JsTuning', JSON.stringify(tuningPayload(t)));
    },
    rebuildPrizesForTuning: () => {
      send('JsTuning', JSON.stringify(tuningPayload(o.tuningRef.current)));
      send('JsRebuildPrizes');
    },
    updateRedBarSpacing: (halfZ) => {
      lastRedBar = halfZ;
      send('JsRedBar', String(halfZ));
    },
  };

  const dispose = () => {
    send('JsSpectateEnd');
    send('JsSetPhase', 'idle');
    disposed = true;
    motor.stop();
    cancelAnimationFrame(rafId);
    if (shared.handler) shared.handler = null;
    shared.onLoadError = null;
    // Unity 인스턴스는 유지 (다른 판으로 바꿀 때 재로드 없이 재구성)
    if (wrap.parentNode === o.container) o.container.removeChild(wrap);
  };

  return { control, dispose };
}
