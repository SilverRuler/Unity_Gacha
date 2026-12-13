import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { GachaWinRecord } from '@/types/gacha';
import { BigDoll3D } from './BigDoll3D';

/**
 * 🧸 란기쿠 인형(대형) — 10.00초 맞추기 (2026-12-06)
 *  - 사람 키만 한 기계 안에 120cm 대형 인형. 가챠권 5장을 넣으면 아래 디지털 숫자가 5.00 → 15.00 → 5.00 으로 계속 오간다.
 *    (12-06 변경: 계기판 눈금은 0~20 그대로, 숫자는 플레이 편의를 위해 5~15 만 오감. 속도는 실제 시간의 2배: 5초에 5→15)
 *  - STOP 을 눌렀을 때 숫자가 9.95 ~ 10.05 면 (12-07 확대: 원래 10.00 만) 유리문이 열리고 인형(0.0008 SOL)을 가져간다.
 *  - 실전: /api/gacha/bigdoll 이 시작 시각을 정하고 누른 시각으로 판정 (화면과 같은 식 centsAt).
 *  - 연습실(sandbox): 브라우저에서만 (가챠권 영향 없음).
 */
const API = '/api/gacha/bigdoll';
export const BIGDOLL_COST = 1; // 12-06: 5장 → 1장
export const BIGDOLL_REWARD = 0.0008; // 12-07: 0.008 → 1/10 (서버 bigdoll/route.ts REWARD_SOL 과 같아야 한다)
const HALF_MS = 5_000; // 기본값 (기계별 halfMs 는 BIG_DOLLS)

/** 대형 피규어 기계 목록 (12-06: 란기쿠 → 레제 수영복 추가). halfMs = 5.00→15.00 까지 걸리는 시간. 서버 route 의 DOLLS 와 같아야 한다. */
export type BigDollKey = 'bigdoll' | 'bigreze';
export const BIG_DOLLS: Record<BigDollKey, { doll: 'rangiku' | 'reze'; name: string; short: string; base: string; halfMs: number; speed: string; channel: number }> = {
  bigdoll: { doll: 'rangiku', name: '란기쿠 인형(도어락)', short: '란기쿠', base: 'rangiku_bigdoll', halfMs: 6_250, speed: '실제 시간의 1.6배 빠르기 · 6.25초에 5→15', channel: 25 },
  bigreze: { doll: 'reze', name: '레제 수영복 인형(도어락)', short: '레제', base: 'reze_bigdoll', halfMs: 5_000, speed: '실제 시간의 2배 빠르기 · 5초에 5→15', channel: 26 },
};
const LO = 500, SPAN = 1000; // 표시 5.00 ~ 15.00 (0.01 단위)
const MAX_MS = 60_000;
const WIN_LO = 995, WIN_HI = 1005; // 12-07: 9.95 ~ 10.05 면 성공 (서버 bigdoll/route.ts 와 같아야 한다)

/** 시작 후 t(ms) 의 표시값(0.01 단위 정수) — 서버와 같은 식 */
export function centsAt(t: number, halfMs = HALF_MS): number {
  const u = (Math.max(0, t) / halfMs) % 2;
  const v = LO / 100 + (SPAN / 100) * (u <= 1 ? u : 2 - u);
  return Math.min(LO + SPAN, Math.floor(v * 100 + 1e-7));
}
const fmt = (c: number) => (c / 100).toFixed(2).padStart(5, '0');

function creds() {
  try {
    return {
      cid: localStorage.getItem('aial_client_id') || '',
      adminId: sessionStorage.getItem('aial_admin_id') || localStorage.getItem('aial_admin_id') || '',
      adminPw: sessionStorage.getItem('aial_admin_pw') || localStorage.getItem('aial_admin_pw') || '',
    };
  } catch {
    return { cid: '', adminId: '', adminPw: '' };
  }
}

interface Props {
  selectedMember: string;
  selectedMemberTickets: number;
  sandboxMode: boolean;
  suspended: boolean;
  playTone?: (freq: number, dur?: number, type?: OscillatorType, gain?: number) => void;
  onPlayed?: (r: { won: boolean; winRecord: GachaWinRecord | null; ticketsByMember: Record<string, any>; message: string }) => void;
  corner?: ReactNode;
  doll?: BigDollKey;
}

type Phase = 'idle' | 'running' | 'judging' | 'result';
type Recent = { member: string; at: number; cents: number | null; won: boolean };

/** 계기판(반원) — 0~20, 10 위치에 빨간 목표 눈금 */
function Gauge({ needleRef }: { needleRef: React.RefObject<SVGGElement | null> }) {
  const ticks = [];
  for (let i = 0; i <= 40; i++) {
    const v = i / 2;
    const a = Math.PI * (1 - v / 20);
    const major = i % 4 === 0;
    const r1 = major ? 70 : 76, r2 = 84;
    ticks.push(
      <line
        key={i}
        x1={100 + r1 * Math.cos(a)}
        y1={100 - r1 * Math.sin(a)}
        x2={100 + r2 * Math.cos(a)}
        y2={100 - r2 * Math.sin(a)}
        stroke={v === 10 ? '#f43f5e' : major ? '#e2e8f0' : '#64748b'}
        strokeWidth={v === 10 ? 4 : major ? 2.4 : 1.2}
      />
    );
    if (major) {
      ticks.push(
        <text key={`t${i}`} x={100 + 58 * Math.cos(a)} y={104 - 58 * Math.sin(a)} fill={v === 10 ? '#fda4af' : '#cbd5e1'} fontSize="10" fontWeight="800" textAnchor="middle">
          {v}
        </text>
      );
    }
  }
  return (
    <svg viewBox="0 0 200 112" className="w-full h-auto">
      <defs>
        <linearGradient id="bdArc" x1="0" x2="1">
          <stop offset="0" stopColor="#22d3ee" />
          <stop offset="0.48" stopColor="#a3e635" />
          <stop offset="0.5" stopColor="#f43f5e" />
          <stop offset="0.52" stopColor="#a3e635" />
          <stop offset="1" stopColor="#f59e0b" />
        </linearGradient>
      </defs>
      <path d="M 12 100 A 88 88 0 0 1 188 100" fill="none" stroke="#0f172a" strokeWidth="14" />
      <path d="M 12 100 A 88 88 0 0 1 188 100" fill="none" stroke="url(#bdArc)" strokeWidth="5" opacity="0.85" />
      {ticks}
      <g ref={needleRef} style={{ transformOrigin: '100px 100px', transform: 'rotate(-90deg)' }}>
        <line x1="100" y1="100" x2="100" y2="22" stroke="#fb7185" strokeWidth="3" strokeLinecap="round" />
        <line x1="100" y1="100" x2="100" y2="22" stroke="#fecdd3" strokeWidth="1" strokeLinecap="round" />
      </g>
      <circle cx="100" cy="100" r="7" fill="#1e293b" stroke="#fb7185" strokeWidth="2" />
    </svg>
  );
}

export function BigDollStage({ selectedMember, selectedMemberTickets, sandboxMode, suspended, playTone, onPlayed, corner, doll = 'bigdoll' }: Props) {
  const D = BIG_DOLLS[doll];
  const [phase, setPhase] = useState<Phase>('idle');
  const [roundId, setRoundId] = useState<string | null>(null);
  const [result, setResult] = useState<{ cents: number; won: boolean } | null>(null);
  const [msg, setMsg] = useState('');
  const [doorOpen, setDoorOpen] = useState(false);
  const [recent, setRecent] = useState<Recent[]>([]);
  const [soldOut, setSoldOut] = useState(false);
  const [wonBy, setWonBy] = useState<string | null>(null);
  const [refillBusy, setRefillBusy] = useState(false);
  const digitsRef = useRef<HTMLDivElement | null>(null);
  const needleRef = useRef<SVGGElement>(null);
  const barRef = useRef<HTMLDivElement | null>(null);
  const clockBase = useRef(performance.now());
  const halfMs = useRef(D.halfMs);
  const phaseRef = useRef<Phase>('idle');
  phaseRef.current = phase;
  const roundRef = useRef<string | null>(null);
  roundRef.current = roundId;
  const frozen = useRef<number | null>(null);
  const lastTick = useRef(-1);
  const playToneRef = useRef(playTone);
  playToneRef.current = playTone;
  const onPlayedRef = useRef(onPlayed);
  onPlayedRef.current = onPlayed;
  const tone = (f: number, d = 0.06, type: OscillatorType = 'square', g = 0.035) => playToneRef.current?.(f, d, type, g);
  const elapsed = () => performance.now() - clockBase.current;

  const loadRecent = useCallback(() => {
    if (sandboxMode) return;
    fetch(`${API}?doll=${D.doll}&_t=${Date.now()}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        if (!d?.success) return;
        if (Array.isArray(d.recent)) setRecent(d.recent);
        const so = Boolean(d.soldOut);
        setSoldOut(so);
        setWonBy(d.wonBy || null);
        if (so) setDoorOpen(true);
        else if (phaseRef.current === 'idle') setDoorOpen(false);
      })
      .catch(() => {});
  }, [sandboxMode, D.doll]);
  useEffect(() => {
    loadRecent();
    const t = setInterval(loadRecent, 15000);
    return () => clearInterval(t);
  }, [loadRecent]);

  // 표시 갱신 (React 렌더 없이 직접 DOM 갱신 — 60fps)
  useEffect(() => {
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      let c: number;
      if (frozen.current !== null) c = frozen.current;
      else if (phaseRef.current === 'running') {
        const t = elapsed();
        c = centsAt(t, halfMs.current);
        if (t > MAX_MS && roundRef.current) {
          // 시간 초과 — 자동 STOP
          stopRef.current?.();
        }
        // 정수 초를 지날 때마다 짧은 틱 소리
        const sec = Math.floor(c / 100);
        if (sec !== lastTick.current) {
          lastTick.current = sec;
          if (sec === 10) tone(1320, 0.05, 'square', 0.04);
          else tone(660 + sec * 18, 0.025, 'square', 0.02);
        }
      } else {
        // 대기 중 데모: 천천히 오가는 숫자
        c = centsAt(performance.now() * 0.35, D.halfMs);
      }
      if (digitsRef.current) digitsRef.current.textContent = fmt(c);
      if (needleRef.current) needleRef.current.style.transform = `rotate(${-90 + (c / 2000) * 180}deg)`;
      if (barRef.current) barRef.current.style.width = `${(c / 2000) * 100}%`;
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const start = async () => {
    if (phase === 'running' || phase === 'judging' || suspended) return;
    setMsg('');
    setResult(null);
    setDoorOpen(false);
    frozen.current = null;
    lastTick.current = -1;
    if (sandboxMode) {
      halfMs.current = D.halfMs;
      clockBase.current = performance.now();
      setRoundId('sandbox');
      setPhase('running');
      tone(880, 0.12, 'triangle', 0.05);
      return;
    }
    if (!selectedMember) return setMsg('위에서 멤버를 먼저 선택해 주세요.');
    if (selectedMemberTickets < BIGDOLL_COST) return setMsg(`가챠권이 부족해요. (1판 ${BIGDOLL_COST}장)`);
    setPhase('judging');
    try {
      const p0 = performance.now();
      const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'start', doll: D.doll, member: selectedMember, ...creds() }) });
      const d = await r.json().catch(() => ({}));
      if (!d?.success) {
        setPhase('idle');
        return setMsg(d?.message || '시작하지 못했어요.');
      }
      const p1 = performance.now();
      halfMs.current = Number(d.halfMs) || D.halfMs;
      // 서버 시계에 맞춤: 응답 도착 시점 경과 ≈ (서버 now - t0) + 왕복/2
      clockBase.current = p1 - ((Number(d.now) || d.t0) - d.t0 + (p1 - p0) / 2);
      setRoundId(d.roundId);
      setPhase('running');
      tone(880, 0.12, 'triangle', 0.05);
      if (d.ticketsByMember)
        onPlayedRef.current?.({ won: false, winRecord: null, ticketsByMember: d.ticketsByMember, message: d.resumed ? '🧸 진행 중이던 판을 이어서 합니다.' : `🧸 ${D.name} 시작! (가챠권 ${BIGDOLL_COST}장) 10.00 ± 0.05 에서 STOP!` });
    } catch {
      setPhase('idle');
      setMsg('네트워크 오류');
    }
  };

  const finish = (cents: number, won: boolean) => {
    frozen.current = cents;
    setResult({ cents, won });
    setPhase('result');
    setRoundId(null);
    if (won) {
      setTimeout(() => setDoorOpen(true), 900);
      try {
        const a = new Audio('/assets/finish.mp3');
        a.volume = 0.7;
        a.play().catch(() => {});
      } catch {
        /* 소리 없음 */
      }
      [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => tone(f, 0.18, 'triangle', 0.06), i * 140));
    } else {
      tone(220, 0.25, 'sawtooth', 0.04);
    }
  };

  const stop = async () => {
    if (phaseRef.current !== 'running' || !roundRef.current) return;
    const t = elapsed();
    phaseRef.current = 'judging'; // 같은 프레임에 두 번 눌리지 않게
    const local = t > MAX_MS ? -1 : centsAt(t, halfMs.current);
    frozen.current = Math.max(0, local);
    tone(1000, 0.05, 'square', 0.05);
    if (sandboxMode) {
      finish(Math.max(0, local), local >= WIN_LO && local <= WIN_HI);
      return;
    }
    const id = roundRef.current;
    setPhase('judging');
    try {
      const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'stop', doll: D.doll, roundId: id, t: Math.round(t), member: selectedMember, ...creds() }) });
      const d = await r.json().catch(() => ({}));
      if (!d?.success) {
        frozen.current = null;
        setPhase('idle');
        setRoundId(null);
        return setMsg(d?.message || '판정하지 못했어요.');
      }
      const cents = Number(d.cents);
      if (d.won) {
        setSoldOut(true);
        setWonBy(selectedMember || null);
      }
      finish(cents >= 0 ? cents : 0, !!d.won);
      const shown = cents >= 0 ? fmt(cents) : '시간 초과';
      onPlayedRef.current?.({
        won: !!d.won,
        winRecord: d.winRecord || null,
        ticketsByMember: d.ticketsByMember || {},
        message: d.won ? `🧸 ${shown}초 성공! 문이 열렸어요 (+${d.rewardAmount} SOL)` : `🧸 ${shown}초 — ${cents >= 0 ? `10.00 까지 ${(Math.abs(cents - 1000) / 100).toFixed(2)}초 차이` : '60초 안에 STOP 을 눌러야 해요'}`,
      });
      loadRecent();
    } catch {
      setPhase('idle');
      setRoundId(null);
      frozen.current = null;
      setMsg('네트워크 오류 — 판정 결과는 기록 탭에서 확인해 주세요.');
    }
  };
  const stopRef = useRef<(() => void) | null>(null);
  stopRef.current = stop;

  const adminRefill = async () => {
    if (refillBusy) return;
    setRefillBusy(true);
    setMsg('');
    try {
      const r = await fetch(API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'admin_refill', doll: D.doll, ...creds() }),
      });
      const d = await r.json().catch(() => ({}));
      if (!d?.success) return setMsg(d?.message || '리필 실패');
      setSoldOut(false);
      setWonBy(null);
      setDoorOpen(false);
      frozen.current = null;
      setResult(null);
      setPhase('idle');
      setMsg('📦 상품을 리필했어요!');
    } catch {
      setMsg('네트워크 오류');
    } finally {
      setRefillBusy(false);
    }
  };
  const isAdmin = !sandboxMode && Boolean(creds().adminId && creds().adminPw);

  // 스페이스 / 엔터 = STOP (실행 중일 때만)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== 'Space' && e.code !== 'Enter') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (phaseRef.current !== 'running') return;
      e.preventDefault();
      stopRef.current?.();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const running = phase === 'running';
  const won = !!result?.won;
  const diff = result ? Math.abs(result.cents - 1000) / 100 : 0;

  return (
    <div className="relative w-full h-full overflow-hidden bg-[radial-gradient(ellipse_at_top,#3b0a3a_0%,#12061f_55%,#05030b_100%)] select-none">
      <style>{`
        @keyframes bdBulb { 0%,100% { opacity: .35 } 50% { opacity: 1 } }
        @keyframes bdSway { 0%,100% { transform: rotate(-0.8deg) translateY(0) } 50% { transform: rotate(0.8deg) translateY(-3px) } }
        @keyframes bdWinFlash { 0%,100% { color: #fef08a; text-shadow: 0 0 18px #facc15, 0 0 4px #fff } 50% { color: #fff; text-shadow: 0 0 30px #fde047 } }
        @keyframes bdDollOut { from { transform: translateY(0) scale(1) } to { transform: translateY(6px) scale(1.06) } }
        @keyframes bdShine { 0% { transform: translateX(-120%) skewX(-18deg) } 100% { transform: translateX(260%) skewX(-18deg) } }
      `}</style>
      {corner}
      <div className="absolute inset-0 flex items-stretch justify-center gap-4 px-2 pt-10 pb-2 sm:pt-12">
        {/* ── 기계 본체 ── */}
        <div className="relative h-full aspect-[0.56] max-w-[62%] flex flex-col rounded-t-[28px] rounded-b-xl border-[5px] border-fuchsia-400/80 bg-gradient-to-b from-fuchsia-950 via-[#1a0b2e] to-[#0b0614] shadow-[0_0_40px_rgba(232,121,249,0.35),inset_0_0_30px_rgba(0,0,0,0.6)]">
          {/* 위 간판 */}
          <div className="relative mx-2 mt-2 rounded-2xl bg-gradient-to-b from-pink-500 to-fuchsia-700 border-2 border-pink-200/70 py-1 sm:py-1.5 text-center overflow-hidden">
            <div className="absolute inset-0 flex justify-between px-1.5 items-center pointer-events-none">
              {Array.from({ length: 12 }).map((_, i) => (
                <span key={i} className="w-1.5 h-1.5 rounded-full bg-yellow-200" style={{ animation: `bdBulb 0.9s ${i % 2 ? 0.45 : 0}s infinite` }} />
              ))}
            </div>
            <div className="relative text-[11px] sm:text-sm font-black text-white tracking-wider drop-shadow">🧸 BIG DOLL · {D.short}</div>
            <div className="relative text-[9px] sm:text-[10px] font-bold text-pink-100">10.00 ± 0.05 에서 멈추면 문이 열려요!</div>
          </div>
          {/* 유리 진열장 */}
          <div className="relative flex-1 mx-3 mt-2 rounded-lg overflow-hidden border-[3px] border-slate-300/60 bg-gradient-to-b from-[#2a1440] to-[#3d0f2e]" style={{ perspective: '900px' }}>
            {/* 뒷벽 커튼 무늬 + 바닥 */}
            <div className="absolute inset-0 opacity-40 bg-[repeating-linear-gradient(90deg,rgba(255,255,255,0.05)_0_10px,transparent_10px_22px)]" />
            <div className="absolute inset-x-0 bottom-0 h-[14%] bg-gradient-to-b from-rose-900 to-rose-950 border-t border-rose-400/40" />
            <div className="absolute left-1/2 bottom-[9%] w-[62%] h-[5%] -translate-x-1/2 rounded-[50%] bg-black/45 blur-[3px]" />
            {/* 인형 (품절 시 내부 비어있음) */}
            {!(soldOut && !sandboxMode && !won) ? (
              <>
                {/* 3D 인형 — 좌우로 끌어서 360° 회전 */}
                <div className="absolute inset-x-0 bottom-[6%] top-[3%]" style={{ animation: won && doorOpen ? 'bdDollOut 0.8s ease-out forwards' : undefined, transformOrigin: '50% 100%' }}>
                  <BigDoll3D key={D.base} base={D.base} className="absolute inset-0" />
                </div>
                <div className="absolute left-1/2 bottom-1 -translate-x-1/2 px-2 py-0.5 rounded-full bg-black/45 text-[9px] sm:text-[10px] font-bold text-pink-100 pointer-events-none whitespace-nowrap">↔ 좌우로 끌어서 돌려 보기</div>
              </>
            ) : (
              <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                <div className="px-3 py-1 rounded-full bg-black/55 border border-amber-400/40 text-[11px] sm:text-xs font-black text-amber-200/90 tracking-wide">
                  EMPTY · 품절
                </div>
              </div>
            )}
            {/* 위 조명 */}
            <div className="absolute inset-x-0 top-0 h-[28%] bg-gradient-to-b from-pink-200/25 to-transparent pointer-events-none" />
            {/* 유리문 2짝 (당첨 시 열림) */}
            {[0, 1].map((side) => (
              <div
                key={side}
                className="absolute top-0 bottom-0 w-1/2 pointer-events-none border border-slate-200/40 bg-gradient-to-br from-white/[0.13] via-white/[0.03] to-white/[0.08] overflow-hidden"
                style={{
                  left: side === 0 ? 0 : '50%',
                  transformOrigin: side === 0 ? '0% 50%' : '100% 50%',
                  transform: doorOpen ? `rotateY(${side === 0 ? -100 : 100}deg)` : 'rotateY(0deg)',
                  transition: 'transform 1.6s cubic-bezier(.2,.8,.2,1)',
                  backfaceVisibility: 'hidden',
                }}
              >
                <div className="absolute top-0 bottom-0 w-[30%] bg-gradient-to-r from-transparent via-white/20 to-transparent" style={{ animation: 'bdShine 5s linear infinite', animationDelay: side ? '2.5s' : '0s' }} />
                <div className={`absolute top-1/2 ${side === 0 ? 'right-1' : 'left-1'} w-1.5 h-10 -translate-y-1/2 rounded-full bg-slate-300/80`} />
                {side === 0 && <div className="absolute right-0 top-0 bottom-0 w-[3px] bg-slate-300/50" />}
              </div>
            ))}
            {/* 자물쇠 */}
            {!doorOpen && (
              <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 pointer-events-none w-7 h-7 rounded-md bg-amber-400/90 border-2 border-amber-200 grid place-items-center text-[13px] shadow-lg">🔒</div>
            )}
            {won && doorOpen && (
              <div className="absolute inset-x-0 top-[8%] pointer-events-none text-center text-xl sm:text-3xl font-black" style={{ animation: 'bdWinFlash 0.7s infinite' }}>
                🎉 OPEN! 🎉
              </div>
            )}
          </div>
          {/* 아래 패널: 디지털 숫자 + 계기판 */}
          <div className="mx-2 mt-2 mb-2 rounded-xl bg-[#0a0a12] border-2 border-slate-600/70 p-1.5 sm:p-2 shadow-inner">
            <div className="grid grid-cols-[1fr_auto] items-center gap-2">
              <div className="w-[min(100%,170px)] justify-self-center">
                <Gauge needleRef={needleRef} />
              </div>
              <div className="text-center pr-1">
                <div className="text-[9px] font-black text-rose-300 tracking-widest">TARGET</div>
                <div className="font-mono text-[13px] sm:text-base font-black text-rose-400 [text-shadow:0_0_8px_#f43f5e]">10.00</div>
              </div>
            </div>
            <div className="relative mt-1 rounded-lg bg-black border border-red-900/70 px-2 py-1 text-center">
              <div
                ref={digitsRef}
                className="font-mono text-4xl sm:text-5xl font-black tracking-[0.08em] tabular-nums"
                style={
                  result
                    ? won
                      ? { animation: 'bdWinFlash 0.5s infinite' }
                      : { color: '#f87171', textShadow: '0 0 14px #ef4444' }
                    : { color: '#ff3b3b', textShadow: '0 0 12px #ff1f1f, 0 0 2px #fff' }
                }
              >
                00.00
              </div>
              <div className="absolute right-2 bottom-1 text-[10px] font-black text-red-400/80">SEC</div>
            </div>
            <div className="mt-1 h-2 rounded-full bg-slate-800 overflow-hidden relative">
              <div ref={barRef} className="h-full bg-gradient-to-r from-cyan-400 via-lime-300 to-amber-400" style={{ width: '0%' }} />
              <div className="absolute top-0 bottom-0 left-1/2 w-[2px] bg-rose-500" />
            </div>
          </div>
        </div>

        {/* ── 조작 / 안내 ── */}
        <div className="flex flex-col justify-center gap-2 w-[38%] max-w-[260px] min-w-[130px]">
          <div className="rounded-xl bg-slate-900/85 border border-fuchsia-500/40 p-2 text-[10px] sm:text-[11px] text-slate-200 leading-snug">
            <div className="font-black text-fuchsia-200 text-[11px] sm:text-xs mb-0.5">🧸 {D.name}</div>
            가챠권 <b className="text-amber-300">{BIGDOLL_COST}장</b> · <b className="text-rose-300">9.95 ~ 10.05</b> 면 <b className="text-emerald-300">{BIGDOLL_REWARD} SOL</b>
            {!sandboxMode && <div className="text-slate-400 mt-0.5">내 가챠권 {selectedMemberTickets}장</div>}
            {sandboxMode && <div className="text-cyan-300 mt-0.5">연습실 (가챠권 사용 안 함)</div>}
          </div>

          {running ? (
            <button
              type="button"
              onPointerDown={(e) => {
                e.preventDefault();
                stop();
              }}
              className="mx-auto w-24 h-24 sm:w-28 sm:h-28 rounded-full bg-gradient-to-b from-red-500 to-red-700 border-[6px] border-red-300 shadow-[0_6px_0_#7f1d1d,0_0_26px_rgba(239,68,68,0.7)] active:translate-y-1 active:shadow-[0_2px_0_#7f1d1d] text-white text-xl sm:text-2xl font-black cursor-pointer touch-none"
            >
              STOP
            </button>
          ) : soldOut && !sandboxMode ? (
            <div className="mx-auto w-full rounded-2xl bg-slate-800/90 border border-amber-400/50 px-3 py-2.5 text-center text-xs font-black text-amber-200">
              🔒 품절됨{wonBy ? ` (${wonBy}님이 뽑아감)` : ''} · 정기 리필(10:30·14:00·23:00) 또는 관리자 리필 대기
            </div>
          ) : (
            <button
              type="button"
              disabled={phase === 'judging' || suspended || (!sandboxMode && (!selectedMember || selectedMemberTickets < BIGDOLL_COST))}
              onClick={start}
              className="mx-auto w-full py-3 rounded-2xl bg-gradient-to-b from-fuchsia-500 to-pink-600 border-2 border-pink-200 text-white text-sm sm:text-base font-black shadow-[0_4px_0_#831843] active:translate-y-0.5 cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
            >
              {phase === 'judging' ? '판정 중…' : suspended ? '점검 중' : sandboxMode ? '연습 시작' : `🎟️ ${BIGDOLL_COST}장 넣고 시작`}
            </button>
          )}
          {isAdmin && soldOut && (
            <button
              type="button"
              disabled={refillBusy}
              onClick={adminRefill}
              className="mx-auto w-full py-2 rounded-xl bg-amber-600 border border-amber-200 text-white text-xs font-black cursor-pointer hover:bg-amber-500 disabled:opacity-50"
            >
              {refillBusy ? '리필 중…' : '📦 관리자 상품 리필'}
            </button>
          )}
          {running && <div className="text-center text-[10px] text-slate-400">스페이스바로도 STOP</div>}

          {result && (
            <div className={`rounded-xl border p-2 text-center ${won ? 'bg-amber-400/15 border-amber-300 text-amber-100' : 'bg-slate-900/85 border-slate-600 text-slate-200'}`}>
              {won ? (
                <>
                  <div className="text-sm sm:text-base font-black">🎉 {fmt(result.cents)}초 성공!</div>
                  <div className="text-[11px]">문이 열렸어요 · +{BIGDOLL_REWARD} SOL</div>
                </>
              ) : (
                <>
                  <div className="text-sm font-black font-mono">{fmt(result.cents)}초</div>
                  <div className="text-[11px] text-slate-400">10.00 까지 {diff.toFixed(2)}초 차이{diff <= 0.05 ? ' · 진짜 아깝다!' : ''}</div>
                </>
              )}
            </div>
          )}
          {msg && <div className="rounded-lg bg-rose-500/15 border border-rose-400/40 px-2 py-1 text-[11px] text-rose-200">{msg}</div>}

          {!sandboxMode && recent.length > 0 && (
            <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-1.5 max-h-[34%] overflow-y-auto">
              <div className="text-[10px] font-black text-slate-400 mb-0.5">최근 도전</div>
              {recent.slice(0, 8).map((r, i) => (
                <div key={i} className="flex justify-between gap-1 text-[10px] leading-4">
                  <span className="truncate text-slate-300">{r.member}</span>
                  <span className={`font-mono shrink-0 ${r.won ? 'text-amber-300 font-black' : 'text-slate-500'}`}>{r.won ? `🎉${r.cents !== null && r.cents >= 0 ? fmt(r.cents) : '10.00'}` : r.cents === null || r.cents < 0 ? '시간초과' : fmt(r.cents)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export function BigDollRules({ doll = 'bigdoll' }: { doll?: BigDollKey }) {
  const D = BIG_DOLLS[doll];
  return (
    <div className="text-[11px] sm:text-xs text-slate-300 leading-relaxed space-y-1">
      <p>
        <strong className="text-fuchsia-300">🧸 {D.name} 규칙</strong> · 사람 키만 한 기계 안의 120cm 대형 인형! 가챠권 <strong className="text-amber-300">{BIGDOLL_COST}장</strong>을 넣으면 아래 디지털 숫자가 <strong className="text-white">5.00 → 15.00 → 5.00</strong> 으로 계속 오갑니다 ({D.speed}).
      </p>
      <p>
        <strong className="text-white">[STOP]</strong>(또는 스페이스바)을 눌렀을 때 숫자가 <strong className="text-rose-300">9.95 ~ 10.05</strong> 사이면 유리문이 열리고 인형을 가져갑니다 → <strong className="text-emerald-300">{BIGDOLL_REWARD} SOL</strong>. 9.94 나 10.06 은 실패예요. 60초 안에 눌러야 합니다.
      </p>
    </div>
  );
}
