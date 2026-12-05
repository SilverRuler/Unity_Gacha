import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useRef, useState } from 'react';

/**
 * 파친코 게임판 — 실제 디지파치 기종 구조를 2D 캔버스 물리로 재현.
 *
 *  · 우측 레일을 타고 쇠구슬이 올라간 뒤, 발사 세기만큼 좌측으로 튕겨 핀 필드로 진입
 *  · 핀(쿠기)에 부딪히며 떨어지고, 중앙 하단 스타트 챠카에 들어가면 디지털 릴 회전
 *  · 릴 3자리가 전부 일치하면 대당첨(페버) — 판정은 전부 서버가 수행
 *
 * 물리/렌더링은 순수 클라이언트 연출이며, 구슬 소모와 당첨 판정은 상위 컴포넌트가
 * 서버 API로 처리한다. (이 컴포넌트는 "챠카에 들어갔다"는 이벤트만 올려보냄)
 */

const BOARD_W = 320;
const BOARD_H = 430;

const BALL_R = 5.2;
const PIN_R = 3.4;
const GRAVITY = 0.26;
const RESTITUTION = 0.46;
const MAX_SPEED = 9.5;

// 우측 발사 레일
const RAIL_X = BOARD_W - 19;
const RAIL_HALF_W = 9;
const RAIL_TOP_Y = 52;

// 스타트 챠카 (중앙 하단 입상구)
const CHUCKER_X = BOARD_W / 2;
const CHUCKER_Y = BOARD_H - 74;
const CHUCKER_HALF_W = 17;

interface Pin {
  x: number;
  y: number;
  /** 구슬이 부딪힌 순간 반짝이는 잔상 타이머 */
  flash: number;
}

interface Ball {
  x: number;
  y: number;
  vx: number;
  vy: number;
  inRail: boolean;
  /** 궤적 잔상 */
  trail: Array<{ x: number; y: number }>;
  dead: boolean;
  /** 핀 사이에 끼어 속도가 거의 0인 채로 유지된 연속 프레임 수 — 오래 지속되면 강제로 밀어내 "낌"을 방지 */
  stuckFrames: number;
  /** 발사 당시 최종 발사력(게이지+차지 보너스) — 레일을 완전히 빠져나가는 시점에 좌측 킥 세기로 사용 */
  launchPower: number;
  /** 같은 구슬이 끼임 탈출을 몇 번째 시도 중인지 — 반복되면 ghost 모드로 전환해 확실히 흘려보냄 */
  escapeCount: number;
  /** true가 되면 핀 충돌 판정을 건너뛰고 중력으로만 떨어짐(끼임 반복 시의 최종 안전장치) */
  ghost: boolean;
  /** 마지막으로 "충분히 아래로 내려갔다"고 인정된 시점의 y좌표 — 속도는 있어도 제자리에서 왔다갔다만
   *  하는 경우(특히 우측 벽+핀 사이에 낀 경우)를 감지하기 위한 보조 지표 */
  lastProgressY: number;
  /** lastProgressY 갱신 없이 지난 연속 프레임 수 */
  progressStallFrames: number;
}

// 길게 누를수록(차지) 더 강하게 발사되는 보너스 — 0.9초 이상 누르면 최대치
const HOLD_MS_FOR_FULL_CHARGE = 900;
const MAX_HOLD_BONUS = 0.6;
// 핀 사이에 끼어 거의 멈춘 것처럼 보이는 상태를 감지하는 기준 — 기존보다 훨씬 빨리(짧게) 반응하도록 축소
const STUCK_SPEED_THRESHOLD = 0.4;
const STUCK_FRAMES_LIMIT = 22;
// 속도는 있어도 아래로 못 내려가고 제자리에서만 튀는 경우(우측 벽 근처에서 자주 발생)를 잡는 기준
const PROGRESS_STALL_FRAMES_LIMIT = 45;
// 같은 구슬이 이만큼 반복해서 끼이면, 더 기다리지 않고 핀 충돌을 끄고 그냥 흘려보낸다
const GHOST_AFTER_ESCAPES = 2;

function buildPins(): Pin[] {
  const pins: Pin[] = [];
  const push = (x: number, y: number) => pins.push({ x, y, flash: 0 });

  // 메인 핀 필드 — 엇갈린 배열(지그재그)로 실제 파친코판처럼 구성
  const fieldTop = 96;
  const rowGap = 26;
  const colGap = 30;
  for (let row = 0; row < 10; row++) {
    const y = fieldTop + row * rowGap;
    const offset = row % 2 === 0 ? 0 : colGap / 2;
    for (let col = 0; col < 9; col++) {
      const x = 26 + offset + col * colGap;
      if (x < 18 || x > BOARD_W - 34) continue;
      // 스타트 챠카 바로 위는 구슬이 들어갈 길을 열어둠
      if (y > CHUCKER_Y - 58 && Math.abs(x - CHUCKER_X) < 15) continue;
      push(x, y);
    }
  }

  // 챠카를 감싸는 가이드 핀 (양쪽에서 구슬을 모아주는 역할)
  push(CHUCKER_X - 34, CHUCKER_Y - 30);
  push(CHUCKER_X + 34, CHUCKER_Y - 30);
  push(CHUCKER_X - 26, CHUCKER_Y - 10);
  push(CHUCKER_X + 26, CHUCKER_Y - 10);

  return pins;
}

interface PachinkoBoardProps {
  ballsRemaining: number;
  isFever: boolean;
  /** 릴 표시값 (3자리). 회전 중에는 상위에서 랜덤값을 계속 갱신 */
  reels: string[];
  isSpinning: boolean;
  /** 구슬이 스타트 챠카에 진입 */
  onChuckerEnter: () => void;
  /** 구슬 1개 소모 (발사 성공) */
  onBallLaunched: () => void;
  soundEnabled?: boolean;
  /** 🎬 리플레이 (12-05): 녹화된 구슬 위치 프레임을 물리 대신 그대로 재생 */
  replayFrames?: PachinkoFrame[] | null;
}

/** 🎬 구슬 위치 프레임 — t(ms), b = [x0,y0,x1,y1,...], c = 이 프레임에 챠카 진입 */
export interface PachinkoFrame {
  t: number;
  b: number[];
  c?: 1;
}
const REC_KEEP_MS = 8000;

export interface PachinkoBoardHandle {
  /** "가챠 시작(자동 발사)" 등 상위 UI에서 임의의 파워로 구슬 1개를 즉시 발사시키기 위한 명령형 API */
  fireOne: (power: number) => void;
  /** 최근 8초 구슬 위치 녹화본 (챠카 진입 → 릴 판정 요청 때 함께 보낸다) */
  getRecentFrames: () => PachinkoFrame[];
}

export const PachinkoBoard = forwardRef<PachinkoBoardHandle, PachinkoBoardProps>(({
  ballsRemaining,
  isFever,
  reels,
  isSpinning,
  onChuckerEnter,
  onBallLaunched,
  soundEnabled = true,
  replayFrames = null,
}, ref) => {
  const recRef = useRef<PachinkoFrame[]>([]);
  const recTickRef = useRef(0);
  const recChuckerRef = useRef(false);
  const replayRef = useRef<{ frames: PachinkoFrame[]; start: number; i: number } | null>(null);
  useEffect(() => {
    replayRef.current = replayFrames && replayFrames.length ? { frames: replayFrames, start: performance.now(), i: 0 } : null;
    ballsRef.current = [];
  }, [replayFrames]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pinsRef = useRef<Pin[]>(buildPins());
  const ballsRef = useRef<Ball[]>([]);
  const animRef = useRef<number>(0);
  const chuckerFlashRef = useRef(0);
  const audioCtxRef = useRef<AudioContext | null>(null);

  // 발사 세기(기본 게이지, 0.35 ~ 1.0) — 자동으로 왕복하며, 누르는 순간의 값으로 고정됨.
  // 여기에 "얼마나 길게 눌렀다 뗐는지"에 따른 차지 보너스(최대 +0.6)를 더해 최종 발사력이 결정된다 —
  // 같은 게이지 값(예: 90)이라도 살짝 눌렀다 떼면 약하게(우측 위주), 길게 눌렀다 떼면 강하게(좌측까지) 날아간다.
  const [power, setPower] = useState(0.68);
  const powerRef = useRef(0.68);
  const powerDirRef = useRef(1);
  const [isHolding, setIsHolding] = useState(false);
  const isHoldingRef = useRef(false);
  const [holdCharge, setHoldCharge] = useState(0);
  // 누르고 있는 시간에 따라 좌→우→좌로 왕복하는 게이지(세로 세기 게이지와는 별개, 세기 게이지 아래에 표시)
  const [holdBounce, setHoldBounce] = useState(0);
  const holdStartRef = useRef(0);
  const holdChargeTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const ballsRemainingRef = useRef(ballsRemaining);
  useEffect(() => {
    ballsRemainingRef.current = ballsRemaining;
  }, [ballsRemaining]);

  const onChuckerEnterRef = useRef(onChuckerEnter);
  const onBallLaunchedRef = useRef(onBallLaunched);
  useEffect(() => {
    onChuckerEnterRef.current = onChuckerEnter;
    onBallLaunchedRef.current = onBallLaunched;
  }, [onChuckerEnter, onBallLaunched]);

  const soundRef = useRef(soundEnabled);
  useEffect(() => {
    soundRef.current = soundEnabled;
  }, [soundEnabled]);

  // 핀 충돌음 — 짧은 금속성 틱 사운드를 WebAudio로 즉석 생성 (에셋 불필요)
  const playTick = useCallback((freq: number) => {
    if (!soundRef.current) return;
    try {
      if (!audioCtxRef.current) {
        const Ctor = window.AudioContext || (window as any).webkitAudioContext;
        if (!Ctor) return;
        audioCtxRef.current = new Ctor();
      }
      const ctx = audioCtxRef.current;
      if (!ctx || ctx.state === 'closed') return;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.055, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.055);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.06);
    } catch {}
  }, []);

  const launchBall = useCallback((launchPower: number) => {
    if (ballsRemainingRef.current <= 0 || replayRef.current) return;
    ballsRef.current.push({
      x: RAIL_X,
      y: BOARD_H - 26,
      vx: 0,
      // 발사력(게이지+차지 보너스, 최대 1.6)이 곧 레일을 타고 올라가는 초기 속도.
      // 레일 길이(BOARD_H-26 → RAIL_TOP_Y ≈ 352px)를 중력(GRAVITY=0.26/프레임) 하에서
      // 넘으려면 h_max=v0²/(2·GRAVITY) > 352 이어야 함. v0 범위를 -(6~20)로 잡아
      // 최대 발사력에서 여유있게 클리어하고, 약하게 당기면 확실히 못 넘어가는 스킬 구간을 만듦.
      vy: -(6 + launchPower * 9),
      inRail: true,
      trail: [],
      dead: false,
      stuckFrames: 0,
      launchPower,
      escapeCount: 0,
      ghost: false,
      lastProgressY: BOARD_H - 26,
      progressStallFrames: 0,
    });
    onBallLaunchedRef.current();
    playTick(880);
  }, [playTick]);

  // "가챠 시작"(자동 발사) 등 상위 UI에서 레버 조작 없이 구슬을 쏠 수 있게 하는 명령형 API
  useImperativeHandle(
    ref,
    () => ({
      fireOne: launchBall,
      getRecentFrames: () => {
        const fr = recRef.current;
        if (!fr.length) return [];
        const t0 = fr[0].t;
        return fr.map((f) => ({ ...f, t: Math.round(f.t - t0) }));
      },
    }),
    [launchBall]
  );

  // 발사 세기 자동 왕복 (버튼을 누르고 있는 동안에는 멈춰서 조준 가능)
  useEffect(() => {
    const id = setInterval(() => {
      if (isHoldingRef.current) return;
      let next = powerRef.current + powerDirRef.current * 0.022;
      if (next >= 1) {
        next = 1;
        powerDirRef.current = -1;
      } else if (next <= 0.35) {
        next = 0.35;
        powerDirRef.current = 1;
      }
      powerRef.current = next;
      setPower(next);
    }, 40);
    return () => clearInterval(id);
  }, []);

  // 물리 + 렌더 루프
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = BOARD_W * dpr;
    canvas.height = BOARD_H * dpr;
    ctx.scale(dpr, dpr);

    const step = () => {
      const pins = pinsRef.current;
      // 🎬 리플레이: 물리 대신 녹화된 위치로 구슬을 놓는다 (잔상은 직전 프레임들의 같은 순번 구슬)
      const rp = replayRef.current;
      if (rp) {
        const el = performance.now() - rp.start;
        while (rp.i + 1 < rp.frames.length && rp.frames[rp.i + 1].t <= el) {
          rp.i += 1;
          if (rp.frames[rp.i].c) {
            chuckerFlashRef.current = 1;
            playTick(2200);
          }
        }
        const f = rp.frames[rp.i];
        const synth: Ball[] = [];
        for (let k = 0; k + 1 < f.b.length; k += 2) {
          const trail: Array<{ x: number; y: number }> = [];
          for (let j = Math.max(0, rp.i - 4); j < rp.i; j++) {
            const pb = rp.frames[j].b;
            if (k + 1 < pb.length) trail.push({ x: pb[k], y: pb[k + 1] });
          }
          synth.push({ x: f.b[k], y: f.b[k + 1], vx: 0, vy: 0, inRail: false, trail, dead: false, stuckFrames: 0, launchPower: 0, escapeCount: 0, ghost: true, lastProgressY: 0, progressStallFrames: 0 });
        }
        ballsRef.current = synth;
      }
      const balls = ballsRef.current;

      // ── 물리 업데이트 ──
      for (const b of balls) {
        if (b.dead || rp) continue;

        b.vy += GRAVITY;

        if (b.inRail) {
          // 레일 구간: x를 레일 중앙에 고정하고 수직으로만 이동
          b.x = RAIL_X;
          b.y += b.vy;
          if (b.y <= RAIL_TOP_Y) {
            // 레일 정점 통과 → 발사력만큼 좌측으로 튕겨 필드 진입
            // (예전엔 이 킥이 너무 약해서, 바로 아래 "필드 우측 경계" 벽에 부딪혀 감쇠되면
            //  파워를 아무리 줘도 늘 우측에만 떨어지는 버그가 있었음 — 킥 자체를 훨씬 세게 키움)
            b.inRail = false;
            b.vx = -(2.5 + b.launchPower * 7);
            b.vy = 0.5;
            playTick(1180);
          } else if (b.vy > 0 && b.y > BOARD_H - 24) {
            // 세기가 부족해 정점을 못 넘김 → 레일 아래로 떨어져 소멸 (구슬 손실)
            b.dead = true;
          }
          continue;
        }

        b.x += b.vx;
        b.y += b.vy;

        // 속도 상한
        const sp = Math.hypot(b.vx, b.vy);
        if (sp > MAX_SPEED) {
          b.vx = (b.vx / sp) * MAX_SPEED;
          b.vy = (b.vy / sp) * MAX_SPEED;
        }

        // 좌우 벽
        if (b.x < BALL_R + 6) {
          b.x = BALL_R + 6;
          b.vx = Math.abs(b.vx) * RESTITUTION;
          playTick(560);
        }
        // 필드 우측 경계 (레일 안쪽 벽) — 레일을 막 빠져나와 좌측으로 이동 중(vx<0)일 때는
        // 감쇠하지 않고 그대로 통과시킨다. 우측에서 되돌아와 벽에 "부딪히는"(vx>0) 경우에만 감쇠해
        // 발사력을 줘도 전부 우측에서 죽어버리던 문제를 근본적으로 없앤다.
        const fieldRight = RAIL_X - RAIL_HALF_W - BALL_R;
        if (b.x > fieldRight) {
          b.x = fieldRight;
          if (b.vx > 0) {
            b.vx = -b.vx * RESTITUTION;
            playTick(560);
          }
        }

        // 핀 충돌 — ghost 상태(반복 끼임으로 탈출 실패한 구슬)에서는 판정을 건너뛰고 중력으로만 흘려보냄
        let hitPinThisFrame = false;
        if (!b.ghost) {
          for (const pin of pins) {
            const dx = b.x - pin.x;
            const dy = b.y - pin.y;
            const distSq = dx * dx + dy * dy;
            const minDist = BALL_R + PIN_R;
            if (distSq < minDist * minDist && distSq > 0.0001) {
              const dist = Math.sqrt(distSq);
              const nx = dx / dist;
              const ny = dy / dist;
              // 겹침 해소
              b.x = pin.x + nx * minDist;
              b.y = pin.y + ny * minDist;
              // 법선 반사 + 미세한 좌우 흔들림(실기의 불규칙한 튐 재현)
              const dot = b.vx * nx + b.vy * ny;
              b.vx = (b.vx - 2 * dot * nx) * RESTITUTION + (Math.random() - 0.5) * 0.55;
              b.vy = (b.vy - 2 * dot * ny) * RESTITUTION;
              pin.flash = 1;
              playTick(1500 + Math.random() * 600);
              hitPinThisFrame = true;
            }
          }
        }

        // 핀 사이에 끼어 거의 멈춘 채 오래 머무는 "낌" 현상 방지 — 저속 상태가 일정 시간 이상
        // 지속되면 살짝 흔들어 다시 흐르게 만든다 (중력만으로는 회복이 느려 멈춰 보이는 문제 해결).
        // 속도만으로는 "벽+핀 사이에서 왔다갔다만 하며 거의 안 내려가는" 경우(우측에서 자주 발생)를
        // 못 잡을 수 있어, y좌표가 실제로 전진하고 있는지도 함께 추적한다.
        if (b.y - b.lastProgressY > 3) {
          b.lastProgressY = b.y;
          b.progressStallFrames = 0;
        } else {
          b.progressStallFrames += 1;
        }

        const speedNow = Math.hypot(b.vx, b.vy);
        const isStuck = (speedNow < STUCK_SPEED_THRESHOLD && !hitPinThisFrame) || b.progressStallFrames > PROGRESS_STALL_FRAMES_LIMIT;
        if (isStuck && !b.ghost) {
          b.stuckFrames += 1;
          if (b.stuckFrames > STUCK_FRAMES_LIMIT) {
            b.escapeCount += 1;
            // 필드 우측 벽 근처에서 끼인 경우가 압도적으로 많으므로, 그 경우엔 랜덤이 아니라
            // 확실하게 좌측(필드 안쪽)으로 밀어내는 방향을 강제한다.
            const nearRightWall = b.x > fieldRight - 40;
            b.vx += nearRightWall ? -(1.8 + Math.random() * 1.4) : (Math.random() - 0.5) * 2.8;
            b.vy += 2.4;
            b.stuckFrames = 0;
            b.progressStallFrames = 0;
            b.lastProgressY = b.y;
            if (b.escapeCount >= GHOST_AFTER_ESCAPES) {
              // 같은 구슬이 반복해서 끼이면, 화면이 멈춰 보이는 것을 막기 위해 핀 충돌을 끄고
              // 그대로 흘러 떨어지게 만든다(스타트 챠카 진입 자체는 여전히 가능 — 아래 판정은 그대로 둠).
              b.ghost = true;
              b.vy = Math.max(b.vy, 3.4);
            }
          }
        } else if (!isStuck) {
          b.stuckFrames = 0;
        }

        // 스타트 챠카 진입 판정
        if (
          b.y > CHUCKER_Y - 6 &&
          b.y < CHUCKER_Y + 16 &&
          Math.abs(b.x - CHUCKER_X) < CHUCKER_HALF_W
        ) {
          b.dead = true;
          chuckerFlashRef.current = 1;
          recChuckerRef.current = true;
          playTick(2200);
          onChuckerEnterRef.current();
          continue;
        }

        // 바닥 아웃
        if (b.y > BOARD_H + 12) {
          b.dead = true;
        }
      }

      // 🎬 녹화 (3프레임마다 ≈ 20fps, 최근 8초) — 리플레이 재생 중에는 녹화하지 않는다
      if (!rp) {
        recTickRef.current += 1;
        if (recTickRef.current % 3 === 0 || recChuckerRef.current) {
          const now = performance.now();
          const b2: number[] = [];
          for (const b of balls) if (!b.dead) b2.push(Math.round(b.x * 10) / 10, Math.round(b.y * 10) / 10);
          const fr = recRef.current;
          if (b2.length || recChuckerRef.current || (fr.length && fr[fr.length - 1].b.length)) {
            fr.push(recChuckerRef.current ? { t: now, b: b2, c: 1 } : { t: now, b: b2 });
          }
          recChuckerRef.current = false;
          while (fr.length && now - fr[0].t > REC_KEEP_MS) fr.shift();
        }
      }

      // 잔상 기록 및 죽은 구슬 정리
      for (const b of balls) {
        if (b.dead || rp) continue;
        b.trail.push({ x: b.x, y: b.y });
        if (b.trail.length > 6) b.trail.shift();
      }
      ballsRef.current = balls.filter((b) => !b.dead);

      for (const pin of pins) {
        if (pin.flash > 0) pin.flash = Math.max(0, pin.flash - 0.08);
      }
      if (chuckerFlashRef.current > 0) {
        chuckerFlashRef.current = Math.max(0, chuckerFlashRef.current - 0.03);
      }

      // ── 렌더링 ──
      ctx.clearRect(0, 0, BOARD_W, BOARD_H);

      // 배경 (페버 시 붉게 달아오름)
      const bg = ctx.createLinearGradient(0, 0, 0, BOARD_H);
      if (isFever) {
        bg.addColorStop(0, '#3b0a12');
        bg.addColorStop(0.5, '#1f0a18');
        bg.addColorStop(1, '#0a0510');
      } else {
        bg.addColorStop(0, '#071428');
        bg.addColorStop(0.5, '#05101f');
        bg.addColorStop(1, '#030a14');
      }
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, BOARD_W, BOARD_H);

      // ── 실제 파친코판 장식: 셀 패널 아트 + 중앙 액정 글로우 + 측면 LED 체이스 ──
      const now = performance.now() / 1000;
      ctx.save();
      // 방사형 선버스트 (판 인쇄)
      ctx.translate(BOARD_W / 2, 150);
      for (let i = 0; i < 18; i++) {
        ctx.rotate((Math.PI * 2) / 18);
        ctx.fillStyle = i % 2 ? (isFever ? 'rgba(251,191,36,0.06)' : 'rgba(56,189,248,0.05)') : 'rgba(0,0,0,0.05)';
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(420, -70);
        ctx.lineTo(420, 70);
        ctx.fill();
      }
      ctx.restore();
      const glow = ctx.createRadialGradient(BOARD_W / 2, 150, 10, BOARD_W / 2, 150, 150);
      glow.addColorStop(0, isFever ? 'rgba(251,113,133,0.35)' : 'rgba(56,189,248,0.22)');
      glow.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, BOARD_W, BOARD_H);
      // 상단 아치 장식 (금속 테두리)
      ctx.strokeStyle = isFever ? 'rgba(253,224,71,0.8)' : 'rgba(212,175,55,0.7)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(BOARD_W / 2 - 10, 330, 300, Math.PI * 1.17, Math.PI * 1.83);
      ctx.stroke();
      // 측면 LED (체이스)
      for (let i = 0; i < 22; i++) {
        const y = 40 + i * 17;
        const on = Math.floor(now * (isFever ? 16 : 6) - i) % 4 === 0;
        const hue = isFever ? (i * 30 + now * 400) % 360 : 195;
        ctx.fillStyle = on ? `hsla(${hue},95%,65%,1)` : 'rgba(148,163,184,0.15)';
        ctx.beginPath();
        ctx.arc(4, y, 2.2, 0, Math.PI * 2);
        ctx.fill();
        if (on) {
          ctx.fillStyle = `hsla(${hue},95%,65%,0.25)`;
          ctx.beginPath();
          ctx.arc(4, y, 6, 0, Math.PI * 2);
          ctx.fill();
        }
      }
      // 회전 풍차 장식 (비물리, 좌하단/우하단)
      for (const [wx, wy, dir] of [[40, BOARD_H - 46, 1], [BOARD_W - 70, BOARD_H - 46, -1]] as const) {
        ctx.save();
        ctx.translate(wx, wy);
        ctx.rotate(now * 2.4 * dir);
        for (let k = 0; k < 4; k++) {
          ctx.rotate(Math.PI / 2);
          ctx.fillStyle = k % 2 ? (isFever ? '#fb7185' : '#38bdf8') : '#fde047';
          ctx.globalAlpha = 0.75;
          ctx.beginPath();
          ctx.moveTo(0, 0);
          ctx.lineTo(10, -3);
          ctx.lineTo(12, 3);
          ctx.closePath();
          ctx.fill();
        }
        ctx.globalAlpha = 1;
        ctx.fillStyle = '#e2e8f0';
        ctx.beginPath();
        ctx.arc(0, 0, 2.5, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // 우측 발사 레일
      ctx.strokeStyle = isFever ? 'rgba(251,191,36,0.55)' : 'rgba(148,163,184,0.45)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(RAIL_X - RAIL_HALF_W, BOARD_H);
      ctx.lineTo(RAIL_X - RAIL_HALF_W, RAIL_TOP_Y + 6);
      ctx.quadraticCurveTo(RAIL_X - RAIL_HALF_W, RAIL_TOP_Y - 14, RAIL_X - RAIL_HALF_W - 26, RAIL_TOP_Y - 16);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(RAIL_X + RAIL_HALF_W, BOARD_H);
      ctx.lineTo(RAIL_X + RAIL_HALF_W, RAIL_TOP_Y - 4);
      ctx.stroke();

      // 핀
      for (const pin of pins) {
        if (pin.flash > 0) {
          ctx.beginPath();
          ctx.arc(pin.x, pin.y, PIN_R + 4.5 * pin.flash, 0, Math.PI * 2);
          ctx.fillStyle = `rgba(253,224,71,${0.5 * pin.flash})`;
          ctx.fill();
        }
        const pg = ctx.createRadialGradient(pin.x - 1.2, pin.y - 1.2, 0.4, pin.x, pin.y, PIN_R);
        pg.addColorStop(0, '#fffbeb');
        pg.addColorStop(0.5, '#e5b93a');
        pg.addColorStop(1, '#7c5a0a');
        ctx.beginPath();
        ctx.arc(pin.x, pin.y, PIN_R, 0, Math.PI * 2);
        ctx.fillStyle = pg;
        ctx.fill();
      }

      // 스타트 챠카
      const cf = chuckerFlashRef.current;
      ctx.save();
      ctx.beginPath();
      // roundRect는 비교적 최신 API라 미지원 브라우저에서 예외가 나면 렌더 루프 전체가 죽으므로 폴백 유지
      if (typeof (ctx as any).roundRect === 'function') {
        (ctx as any).roundRect(CHUCKER_X - CHUCKER_HALF_W, CHUCKER_Y - 4, CHUCKER_HALF_W * 2, 20, 4);
      } else {
        ctx.rect(CHUCKER_X - CHUCKER_HALF_W, CHUCKER_Y - 4, CHUCKER_HALF_W * 2, 20);
      }
      const cg = ctx.createLinearGradient(0, CHUCKER_Y - 4, 0, CHUCKER_Y + 16);
      cg.addColorStop(0, cf > 0 ? '#fde047' : '#1d4ed8');
      cg.addColorStop(1, cf > 0 ? '#f59e0b' : '#1e3a8a');
      ctx.fillStyle = cg;
      ctx.fill();
      ctx.strokeStyle = cf > 0 ? '#fef08a' : '#60a5fa';
      ctx.lineWidth = 2;
      ctx.stroke();
      if (cf > 0) {
        ctx.shadowColor = 'rgba(253,224,71,0.9)';
        ctx.shadowBlur = 18 * cf;
        ctx.stroke();
      }
      ctx.restore();
      // 튤립(입상구) 꽃잎
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.translate(CHUCKER_X + side * (CHUCKER_HALF_W + 2), CHUCKER_Y + 2);
        ctx.rotate(side * (cf > 0 ? 0.9 : 0.35));
        const pgr = ctx.createLinearGradient(0, -16, 0, 4);
        pgr.addColorStop(0, cf > 0 ? '#fde047' : '#fb7185');
        pgr.addColorStop(1, cf > 0 ? '#f59e0b' : '#9f1239');
        ctx.fillStyle = pgr;
        ctx.beginPath();
        ctx.ellipse(0, -6, 5, 11, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
      ctx.fillStyle = cf > 0 ? '#7c2d12' : '#bfdbfe';
      ctx.font = 'bold 9px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('챠카', CHUCKER_X, CHUCKER_Y + 10);

      // 구슬 (잔상 → 본체 순서로 그려 모션 블러 느낌)
      for (const b of balls) {
        for (let i = 0; i < b.trail.length; i++) {
          const t = b.trail[i];
          const a = ((i + 1) / b.trail.length) * 0.26;
          ctx.beginPath();
          ctx.arc(t.x, t.y, BALL_R * (0.5 + 0.5 * ((i + 1) / b.trail.length)), 0, Math.PI * 2);
          ctx.fillStyle = `rgba(226,232,240,${a})`;
          ctx.fill();
        }
        const grad = ctx.createRadialGradient(b.x - 2, b.y - 2.4, 0.5, b.x, b.y, BALL_R);
        grad.addColorStop(0, '#ffffff');
        grad.addColorStop(0.4, '#e2e8f0');
        grad.addColorStop(0.8, '#94a3b8');
        grad.addColorStop(1, '#475569');
        ctx.beginPath();
        ctx.arc(b.x, b.y, BALL_R, 0, Math.PI * 2);
        ctx.fillStyle = grad;
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,255,255,0.5)';
        ctx.lineWidth = 0.6;
        ctx.stroke();
      }

      animRef.current = requestAnimationFrame(step);
    };

    animRef.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(animRef.current);
  }, [isFever, playTick]);

  useEffect(() => {
    return () => {
      try {
        audioCtxRef.current?.close();
      } catch {}
      audioCtxRef.current = null;
      if (holdChargeTimerRef.current) clearInterval(holdChargeTimerRef.current);
    };
  }, []);

  const canLaunch = ballsRemaining > 0 && !replayFrames;

  return (
    <div className="relative w-full h-full flex items-center justify-center gap-2 sm:gap-3">
      {/* 게임판 캐비닛 */}
      <div
        className="relative rounded-[30px] px-2.5 pt-8 pb-9 shadow-2xl"
        style={{
          background: isFever
            ? 'linear-gradient(90deg,#78350f,#fbbf24 15%,#fde68a 50%,#fbbf24 85%,#78350f)'
            : 'linear-gradient(90deg,#334155,#cbd5e1 15%,#f8fafc 50%,#cbd5e1 85%,#334155)',
          boxShadow: `0 24px 50px rgba(0,0,0,.7), inset 0 2px 0 rgba(255,255,255,.6)${isFever ? ', 0 0 40px rgba(251,191,36,.45)' : ''}`,
        }}
      >
        {/* 상단 타이틀 간판 */}
        <div className="absolute top-1.5 left-1/2 -translate-x-1/2 px-4 py-0.5 rounded-full font-black text-[11px] tracking-[0.3em] whitespace-nowrap"
          style={{ background: isFever ? '#be123c' : '#0f172a', color: isFever ? '#fde047' : '#7dd3fc', boxShadow: `inset 0 0 0 1.5px ${isFever ? '#fde047' : '#38bdf8'}, 0 0 10px ${isFever ? 'rgba(253,224,71,.6)' : 'rgba(56,189,248,.4)'}` }}>
          {isFever ? '★ FEVER TIME ★' : 'AIAL PACHINKO'}
        </div>
        {/* 하단 구슬 받침(上皿) */}
        <div className="absolute bottom-1.5 left-1/2 -translate-x-1/2 w-[78%] h-6 rounded-b-2xl rounded-t-md flex items-center justify-center gap-1 overflow-hidden"
          style={{ background: 'linear-gradient(180deg,#0f172a,#334155 50%,#94a3b8)', boxShadow: 'inset 0 5px 8px rgba(0,0,0,.85)' }}>
          {Array.from({ length: Math.min(14, ballsRemaining) }).map((_, i) => (
            <span key={i} className="w-2.5 h-2.5 rounded-full" style={{ background: 'radial-gradient(circle at 35% 30%,#fff,#cbd5e1 45%,#475569)' }} />
          ))}
          <span className="ml-1 text-[9px] font-mono font-black text-slate-200">{ballsRemaining}</span>
        </div>
        <div className="relative rounded-[22px] overflow-hidden" style={{ boxShadow: 'inset 0 0 0 3px #0f172a, 0 0 0 2px rgba(255,255,255,.35)' }}>
          <canvas
            ref={canvasRef}
            style={{ width: BOARD_W, height: BOARD_H, display: 'block', maxWidth: '100%' }}
          />
          {/* 유리판 반사 */}
          <div className="absolute inset-0 pointer-events-none" style={{ background: 'linear-gradient(155deg,rgba(255,255,255,.16) 0%,rgba(255,255,255,0) 30%,rgba(255,255,255,0) 70%,rgba(255,255,255,.06) 100%)' }} />

          {/* 디지털 릴 (판 상단 중앙) */}
          <div className="absolute top-2 left-1/2 -translate-x-1/2 flex items-center gap-1">
            {[0, 1, 2].map((i) => (
              <div
                key={i}
                className={`w-9 h-11 sm:w-10 sm:h-12 rounded-md border-2 flex items-center justify-center font-black text-2xl sm:text-3xl transition-colors ${
                  isFever
                    ? 'bg-gradient-to-b from-amber-200 to-amber-400 border-amber-100 text-rose-900'
                    : 'bg-gradient-to-b from-slate-100 to-slate-300 border-slate-400 text-slate-900'
                }`}
                style={isSpinning ? { animation: 'pachinko-reel 0.09s linear infinite' } : undefined}
              >
                {reels[i] ?? '-'}
              </div>
            ))}
          </div>

          {/* 페버 오버레이 */}
          {isFever && (
            <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
              <div
                className="px-5 py-2 rounded-xl bg-gradient-to-r from-amber-300 via-yellow-200 to-amber-300 text-rose-900 font-black text-xl sm:text-2xl tracking-widest shadow-[0_0_30px_rgba(253,224,71,0.9)]"
                style={{ animation: 'pachinko-fever 0.6s ease-in-out infinite' }}
              >
                ⚡ FEVER ⚡
              </div>
            </div>
          )}
        </div>
      </div>

      {/* 우측 조작부: 발사 세기 게이지 + 발사 핸들 */}
      <div className="flex flex-col items-center gap-2 shrink-0">
        <div className="text-[10px] text-slate-400 font-bold">세기</div>
        <div className="relative w-4 h-28 sm:h-36 rounded-full bg-slate-900 border border-slate-700 overflow-hidden">
          <div
            className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-emerald-500 via-amber-400 to-rose-500 transition-[height] duration-75"
            style={{ height: `${power * 100}%` }}
          />
        </div>
        <div className="text-[10px] font-mono text-amber-300 font-bold">{Math.round(power * 100)}</div>

        {/* 길게 누를수록(차지) 좌→우→좌로 왕복하는 게이지 — 세로 세기 게이지는 그대로 두고, 그 아래에 별도 표시 */}
        <div className="relative w-16 h-2 rounded-full bg-slate-900 border border-slate-700 overflow-hidden">
          <div
            className={`absolute top-0 h-full w-2.5 rounded-full transition-[left] duration-75 ${
              isHolding ? 'bg-gradient-to-b from-amber-200 to-rose-500' : 'bg-slate-700'
            }`}
            style={{ left: `${(isHolding ? holdBounce : 0) * 100}%`, transform: 'translateX(-50%)' }}
          />
        </div>

        {/* 발사 핸들 — 누르고 있으면 세기 고정(조준), 길게 누를수록 차지(보너스)가 쌓이고, 떼면 그만큼 강하게 발사 */}
        <button
          type="button"
          disabled={!canLaunch}
          onPointerDown={() => {
            if (!canLaunch) return;
            isHoldingRef.current = true;
            setIsHolding(true);
            holdStartRef.current = Date.now();
            setHoldCharge(0);
            setHoldBounce(0);
            if (holdChargeTimerRef.current) clearInterval(holdChargeTimerRef.current);
            holdChargeTimerRef.current = setInterval(() => {
              const elapsed = Date.now() - holdStartRef.current;
              setHoldCharge(Math.min(1, elapsed / HOLD_MS_FOR_FULL_CHARGE));
              // 좌→우(0~900ms)→좌(900~1800ms)로 왕복하는 삼각파 — 길게 누를수록 계속 왕복한다
              const period = HOLD_MS_FOR_FULL_CHARGE * 2;
              const mod = elapsed % period;
              setHoldBounce(mod < HOLD_MS_FOR_FULL_CHARGE ? mod / HOLD_MS_FOR_FULL_CHARGE : 2 - mod / HOLD_MS_FOR_FULL_CHARGE);
            }, 40);
          }}
          onPointerUp={() => {
            if (!isHoldingRef.current) return;
            isHoldingRef.current = false;
            setIsHolding(false);
            if (holdChargeTimerRef.current) {
              clearInterval(holdChargeTimerRef.current);
              holdChargeTimerRef.current = null;
            }
            const holdMs = Date.now() - holdStartRef.current;
            const bonus = Math.min(1, holdMs / HOLD_MS_FOR_FULL_CHARGE) * MAX_HOLD_BONUS;
            setHoldCharge(0);
            setHoldBounce(0);
            launchBall(powerRef.current + bonus);
          }}
          onPointerLeave={() => {
            if (!isHoldingRef.current) return;
            isHoldingRef.current = false;
            setIsHolding(false);
            if (holdChargeTimerRef.current) {
              clearInterval(holdChargeTimerRef.current);
              holdChargeTimerRef.current = null;
            }
            const holdMs = Date.now() - holdStartRef.current;
            const bonus = Math.min(1, holdMs / HOLD_MS_FOR_FULL_CHARGE) * MAX_HOLD_BONUS;
            setHoldCharge(0);
            setHoldBounce(0);
            launchBall(powerRef.current + bonus);
          }}
          className={`relative w-14 h-14 sm:w-16 sm:h-16 rounded-full border-4 flex items-center justify-center transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
            isHolding
              ? 'bg-gradient-to-br from-rose-300 via-rose-500 to-rose-800 border-rose-200 scale-95'
              : 'bg-gradient-to-br from-emerald-300 via-emerald-500 to-emerald-800 border-emerald-200 hover:scale-105'
          }`}
          title="누른 채로 세기를 맞추고, 길게 누를수록 더 강하게 발사됩니다"
        >
          {isHolding && holdCharge > 0 && (
            <span
              className="absolute inset-[-4px] rounded-full border-2 border-amber-300 pointer-events-none"
              style={{ opacity: 0.4 + holdCharge * 0.6, transform: `scale(${1 + holdCharge * 0.25})` }}
            />
          )}
          {/* 실제 파친코 회전 핸들: 세기에 따라 손잡이가 돌아감 */}
          <span className="absolute inset-[3px] rounded-full" style={{ transform: `rotate(${-120 + power * 240}deg)`, transition: 'transform 80ms linear' }}>
            <span className="absolute left-1/2 top-[3px] -translate-x-1/2 w-[5px] h-[14px] rounded-full bg-white/90 shadow" />
          </span>
          <span className="relative w-5 h-5 rounded-full" style={{ background: 'radial-gradient(circle at 35% 30%,#fff,#94a3b8 50%,#1e293b)' }} />
        </button>
        <div className="text-[9px] text-slate-500 text-center leading-tight w-16">
          {isHolding ? `차지 +${Math.round(holdCharge * MAX_HOLD_BONUS * 100)}` : '길게 누를수록 강하게 발사'}
        </div>
      </div>
    </div>
  );
});
