/**
 * gacha2 전용 "진짜 오락실 기계" 스킨 — 777 슬롯머신 / 짱켄맨 메달게임 캐비닛.
 * 게임 로직(서버 판정·가챠권 처리·타이밍)은 RapierUfoMachine3D 에 그대로 있고,
 * 여기서는 상태를 받아 기계 외형·릴 회전·램프·버튼 연출만 담당한다.
 */
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';

// ======================================================================
// 공용: 체이스 전구 테두리
// ======================================================================
function BulbFrame({ count, color, speed = 1, mode = 'chase', className = '' }: { count: number; color: string; speed?: number; mode?: 'chase' | 'flash' | 'idle'; className?: string }) {
  // 상하좌우 테두리를 따라 전구를 배치 (퍼센트 좌표)
  const bulbs = useMemo(() => {
    const pts: { x: number; y: number }[] = [];
    const per = Math.max(2, Math.floor(count / 4));
    for (let i = 0; i < per; i++) pts.push({ x: (i / per) * 100, y: 0 });
    for (let i = 0; i < per; i++) pts.push({ x: 100, y: (i / per) * 100 });
    for (let i = 0; i < per; i++) pts.push({ x: 100 - (i / per) * 100, y: 100 });
    for (let i = 0; i < per; i++) pts.push({ x: 0, y: 100 - (i / per) * 100 });
    return pts;
  }, [count]);
  const dur = mode === 'flash' ? 0.25 / speed : 1.2 / speed;
  return (
    <div className={`absolute pointer-events-none ${className}`}>
      {bulbs.map((p, i) => (
        <span
          key={i}
          className="absolute w-[7px] h-[7px] -ml-[3.5px] -mt-[3.5px] rounded-full"
          style={{
            left: `${p.x}%`,
            top: `${p.y}%`,
            background: color,
            boxShadow: `0 0 6px 2px ${color}`,
            animation: `arc-bulb ${dur}s steps(1) ${mode === 'flash' ? 0 : -((i % 3) * dur) / 3}s infinite`,
            opacity: mode === 'idle' ? 0.55 : undefined,
          }}
        />
      ))}
    </div>
  );
}

const SHARED_KEYFRAMES = `
@keyframes arc-bulb { 0%,32% { opacity: 1; filter: brightness(1.4); } 33%,100% { opacity: .22; filter: none; } }
@keyframes arc-coin { 0% { transform: translate(0,-30px) rotateY(0); opacity: 0; } 10% { opacity: 1; } 100% { transform: translate(var(--dx), 380px) rotateY(1080deg); opacity: 0; } }
@keyframes arc-pulse { 0%,100% { transform: scale(1); } 50% { transform: scale(1.06); } }
@keyframes arc-shine { 0% { transform: translateX(-120%) skewX(-20deg); } 100% { transform: translateX(220%) skewX(-20deg); } }
@keyframes arc-shake { 0%,100% { transform: translate(0,0); } 25% { transform: translate(-2px,1px); } 50% { transform: translate(2px,-1px); } 75% { transform: translate(-1px,-1px); } }
@keyframes arc-reel { from { transform: translateY(0); } to { transform: translateY(-50%); } }
@keyframes arc-bounce-stop { 0% { transform: translateY(-18%); } 60% { transform: translateY(4%); } 100% { transform: translateY(0); } }
@keyframes arc-blink { 0%,49% { opacity: 1; } 50%,100% { opacity: .12; } }
`;

function CoinShower({ active, count = 26 }: { active: boolean; count?: number }) {
  const coins = useMemo(
    () => Array.from({ length: count }, (_, i) => ({ left: 8 + Math.random() * 84, dx: `${(Math.random() - 0.5) * 120}px`, delay: Math.random() * 1.2, dur: 1.4 + Math.random() * 0.9, i })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [active, count],
  );
  if (!active) return null;
  return (
    <div className="absolute inset-0 pointer-events-none overflow-hidden z-30">
      {coins.map((c) => (
        <span
          key={c.i}
          className="absolute top-0 w-5 h-5 rounded-full border-2 border-amber-200 flex items-center justify-center text-[9px] font-black text-amber-900"
          style={{
            left: `${c.left}%`,
            background: 'radial-gradient(circle at 35% 30%, #fff7cc, #fbbf24 45%, #b45309)',
            ['--dx' as string]: c.dx,
            animation: `arc-coin ${c.dur}s cubic-bezier(.3,.1,.6,1) ${c.delay}s infinite`,
          } as CSSProperties}
        >
          ¢
        </span>
      ))}
    </div>
  );
}

// ======================================================================
// 777 슬롯머신
// ======================================================================
export interface SlotSymbolDef { key: string; label: string; reward: number }

function SlotGlyph({ k, label, size }: { k: string; label: string; size: number }) {
  if (k === 'seven')
    return (
      <span
        className="font-black italic leading-none select-none"
        style={{
          fontSize: size * 1.05,
          background: 'linear-gradient(180deg,#fff1f2 0%,#fb7185 30%,#e11d48 55%,#7f1d1d 100%)',
          WebkitBackgroundClip: 'text',
          color: 'transparent',
          WebkitTextStroke: '2px #fbbf24',
          filter: 'drop-shadow(0 2px 0 #7c2d12) drop-shadow(0 0 6px rgba(251,191,36,.6))',
          fontFamily: 'Impact, "Arial Black", sans-serif',
        }}
      >
        7
      </span>
    );
  return (
    <span className="leading-none select-none" style={{ fontSize: size * 0.82, filter: 'drop-shadow(0 3px 2px rgba(0,0,0,.35))' }}>
      {label}
    </span>
  );
}

function Reel({ symbols, final, spinning, stopDelay, cell }: { symbols: SlotSymbolDef[]; final: string; spinning: boolean; stopDelay: number; cell: number }) {
  // 회전 중: 긴 스트립을 무한 스크롤. 서버 결과 도착 후: 릴마다 순차적으로 멈추며 살짝 튕김.
  const [rolling, setRolling] = useState(spinning);
  const [stopKey, setStopKey] = useState(0);
  useEffect(() => {
    if (spinning) { setRolling(true); return; }
    const t = setTimeout(() => { setRolling(false); setStopKey((k) => k + 1); }, stopDelay);
    return () => clearTimeout(t);
  }, [spinning, stopDelay]);
  const idx = Math.max(0, symbols.findIndex((s) => s.key === final));
  const at = (o: number) => symbols[(idx + o + symbols.length * 4) % symbols.length];
  const strip = useMemo(() => [...symbols, ...symbols].reverse(), [symbols]);
  return (
    <div className="relative overflow-hidden rounded-[6px]" style={{ width: cell, height: cell * 2.3, background: 'linear-gradient(90deg,#9ca3af 0%,#f8fafc 18%,#ffffff 50%,#f1f5f9 82%,#94a3b8 100%)' }}>
      {rolling ? (
        <div className="absolute inset-x-0 top-0" style={{ animation: 'arc-reel .28s linear infinite', filter: 'blur(1.6px)' }}>
          {[...strip, ...strip].map((s, i) => (
            <div key={i} className="flex items-center justify-center" style={{ height: cell * 0.82 }}>
              <SlotGlyph k={s.key} label={s.label} size={cell * 0.62} />
            </div>
          ))}
        </div>
      ) : (
        <div key={stopKey} className="absolute inset-x-0" style={{ top: cell * 2.3 / 2 - cell * 0.82 * 1.5, animation: stopKey ? 'arc-bounce-stop .32s ease-out' : undefined }}>
          {[-1, 0, 1].map((o) => (
            <div key={o} className="flex items-center justify-center" style={{ height: cell * 0.82, opacity: o === 0 ? 1 : 0.55 }}>
              <SlotGlyph k={at(o).key} label={at(o).label} size={cell * (o === 0 ? 0.7 : 0.56)} />
            </div>
          ))}
        </div>
      )}
      {/* 원통 음영 */}
      <div className="absolute inset-0 pointer-events-none" style={{ background: 'linear-gradient(180deg,rgba(0,0,0,.55) 0%,rgba(0,0,0,0) 28%,rgba(0,0,0,0) 72%,rgba(0,0,0,.55) 100%)' }} />
    </div>
  );
}

export function SlotCabinet({
  symbols,
  reels,
  spinning,
  result,
  error,
  canPull,
  onPull,
  overlay,
}: {
  symbols: SlotSymbolDef[];
  reels: string[];
  spinning: boolean;
  result: { won: boolean; rewardAmount: number } | null;
  error: string;
  canPull: boolean;
  onPull: () => void;
  overlay?: ReactNode;
}) {
  const [leverDown, setLeverDown] = useState(false);
  const [settled, setSettled] = useState(true);
  useEffect(() => {
    if (spinning) { setSettled(false); return; }
    const t = setTimeout(() => setSettled(true), 1000);
    return () => clearTimeout(t);
  }, [spinning]);
  const won = !!result?.won && settled && !spinning;
  const pull = () => {
    if (!canPull || spinning) return;
    setLeverDown(true);
    setTimeout(() => setLeverDown(false), 380);
    onPull();
  };
  const cell = 76;
  return (
    <div className="relative w-full h-full flex items-center justify-center p-2 sm:p-4 overflow-hidden" style={{ background: 'radial-gradient(ellipse at 50% 30%, #3b0712 0%, #12030a 60%, #050105 100%)' }}>
      <style>{SHARED_KEYFRAMES}</style>
      {overlay}
      {/* 바닥 반사광 */}
      <div className="absolute bottom-0 inset-x-0 h-24 pointer-events-none" style={{ background: 'radial-gradient(ellipse at 50% 100%, rgba(251,191,36,.18), transparent 70%)' }} />
      <CoinShower active={won} />

      <div className="relative flex items-end gap-1 sm:gap-2" style={won ? { animation: 'arc-shake .18s linear 6' } : undefined}>
        {/* 캐비닛 본체 */}
        <div
          className="relative w-[300px] sm:w-[340px] rounded-t-[42px] rounded-b-[14px] px-4 pt-3 pb-4 flex flex-col items-center gap-2.5"
          style={{
            background: 'linear-gradient(90deg,#4c0519 0%,#9f1239 14%,#be123c 50%,#9f1239 86%,#4c0519 100%)',
            boxShadow: '0 30px 60px rgba(0,0,0,.7), inset 0 2px 0 rgba(255,255,255,.25), inset 0 -8px 20px rgba(0,0,0,.5)',
            border: '3px solid #fbbf24',
          }}
        >
          {/* 상단 마퀴 */}
          <div className="relative w-full h-[64px] rounded-t-[34px] rounded-b-lg overflow-hidden flex flex-col items-center justify-center" style={{ background: 'linear-gradient(180deg,#fde68a,#f59e0b 55%,#b45309)', boxShadow: 'inset 0 0 0 3px #78350f, inset 0 4px 12px rgba(255,255,255,.6)' }}>
            <BulbFrame count={28} color={won ? '#fff' : '#fff7ed'} mode={won ? 'flash' : spinning ? 'chase' : 'idle'} speed={spinning ? 2 : 1} className="inset-[5px]" />
            <div className="relative font-black italic tracking-[0.12em] text-[30px] leading-none" style={{ color: '#7f1d1d', textShadow: '0 2px 0 #fff7ed, 0 0 14px rgba(255,255,255,.7)', fontFamily: 'Impact, "Arial Black", sans-serif' }}>
              LUCKY 777
            </div>
            <div className="relative text-[9px] font-black tracking-[0.35em] text-red-950/80">AIAL CASINO · JACKPOT</div>
            <div className="absolute inset-y-0 w-10 bg-white/40" style={{ animation: 'arc-shine 2.8s ease-in-out infinite' }} />
          </div>

          {/* JACKPOT 램프 */}
          <div className="flex items-center gap-2">
            {['WIN', 'JACKPOT', 'BONUS'].map((t, i) => (
              <span
                key={t}
                className="px-2 py-0.5 rounded text-[9px] font-black tracking-widest border"
                style={{
                  background: won ? (i === 1 ? '#fde047' : '#fb7185') : '#1f0a10',
                  color: won ? '#450a0a' : '#6b2131',
                  borderColor: won ? '#fff' : '#3f1420',
                  boxShadow: won ? '0 0 12px rgba(253,224,71,.9)' : 'none',
                  animation: won ? `arc-blink .35s steps(1) ${i * 0.12}s infinite` : undefined,
                }}
              >
                {t}
              </span>
            ))}
          </div>

          {/* 릴 창 */}
          <div className="relative p-2 rounded-xl" style={{ background: 'linear-gradient(180deg,#111827,#030712)', boxShadow: 'inset 0 6px 18px rgba(0,0,0,.9), 0 0 0 3px #d4af37, 0 0 0 5px #78350f' }}>
            <div className="flex gap-1.5">
              {[0, 1, 2].map((i) => (
                <Reel key={i} symbols={symbols} final={reels[i] || symbols[0].key} spinning={spinning} stopDelay={i * 330} cell={cell} />
              ))}
            </div>
            {/* 페이라인 */}
            <div className="absolute left-0 right-0 top-1/2 -translate-y-1/2 h-[3px] pointer-events-none" style={{ background: won ? '#fde047' : 'rgba(239,68,68,.85)', boxShadow: won ? '0 0 12px #fde047' : '0 0 6px rgba(239,68,68,.8)' }} />
            <div className="absolute -left-2 top-1/2 -translate-y-1/2 w-0 h-0 border-y-[7px] border-y-transparent border-l-[9px] border-l-amber-300" />
            <div className="absolute -right-2 top-1/2 -translate-y-1/2 w-0 h-0 border-y-[7px] border-y-transparent border-r-[9px] border-r-amber-300" />
            {/* 유리 반사 */}
            <div className="absolute inset-2 rounded-md pointer-events-none" style={{ background: 'linear-gradient(160deg,rgba(255,255,255,.28) 0%,rgba(255,255,255,0) 35%)' }} />
          </div>

          {/* 페이 테이블 */}
          <div className="w-full grid grid-cols-3 gap-x-2 gap-y-0.5 px-2 py-1.5 rounded-lg" style={{ background: 'rgba(0,0,0,.45)', boxShadow: 'inset 0 0 0 1px rgba(251,191,36,.35)' }}>
            {[...symbols].reverse().map((s) => (
              <div key={s.key} className={`flex items-center justify-between text-[10px] font-black ${won && reels[0] === s.key ? 'text-yellow-200' : 'text-amber-100/70'}`}>
                <span className="flex items-center gap-0.5">
                  <SlotGlyph k={s.key} label={s.label} size={13} />×3
                </span>
                <span className="font-mono">{s.reward}</span>
              </div>
            ))}
          </div>

          {/* 결과 LED 디스플레이 */}
          <div className="w-full h-[30px] rounded-md flex items-center justify-center font-mono font-black text-[13px] tracking-wider overflow-hidden" style={{ background: '#0a0303', boxShadow: 'inset 0 0 0 2px #3f0d16', color: error ? '#fb7185' : won ? '#fde047' : '#f97316', textShadow: '0 0 8px currentColor' }}>
            {error ? error : spinning || !settled ? '◆ ◆ ◆  GOOD LUCK  ◆ ◆ ◆' : result ? (result.won ? `JACKPOT!  +${result.rewardAmount} SOL` : 'MISS · TRY AGAIN') : 'INSERT TICKET · PULL LEVER'}
          </div>

          {/* 동전 투입구 + 스핀 버튼 */}
          <div className="w-full flex items-center justify-between px-1">
            <div className="flex items-center gap-1.5">
              <div className="w-3 h-7 rounded-full bg-black/80" style={{ boxShadow: 'inset 0 0 0 2px #d4af37' }} />
              <span className="text-[8px] font-black text-amber-200/70 leading-tight">TICKET<br />IN</span>
            </div>
            <button
              type="button"
              onClick={pull}
              disabled={!canPull || spinning}
              className="relative w-[92px] h-[34px] rounded-full font-black text-[12px] tracking-widest text-red-950 transition-transform active:translate-y-[2px] disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
              style={{ background: 'radial-gradient(ellipse at 50% 25%, #fff7ed, #fbbf24 45%, #b45309)', boxShadow: '0 4px 0 #78350f, 0 0 14px rgba(251,191,36,.6)' }}
            >
              SPIN
            </button>
          </div>

          {/* 코인 트레이 */}
          <div className="w-[86%] h-[22px] -mb-1 rounded-b-2xl rounded-t-md" style={{ background: 'linear-gradient(180deg,#0f172a,#334155 40%,#94a3b8)', boxShadow: 'inset 0 6px 10px rgba(0,0,0,.8)' }} />
        </div>

        {/* 레버 */}
        <button
          type="button"
          onClick={pull}
          disabled={!canPull || spinning}
          className="relative w-[44px] h-[230px] mb-[70px] cursor-pointer disabled:cursor-not-allowed group"
          title="레버를 당겨 슬롯을 돌립니다"
        >
          <div className="absolute bottom-0 left-0 w-[30px] h-[46px] rounded-r-xl" style={{ background: 'linear-gradient(90deg,#64748b,#e2e8f0 45%,#475569)', boxShadow: '0 4px 10px rgba(0,0,0,.6)' }} />
          <div
            className="absolute left-[9px] bottom-[30px] w-[12px] origin-bottom transition-transform"
            style={{ height: 180, transform: `scaleY(${leverDown ? -0.35 : 1})`, transitionDuration: leverDown ? '120ms' : '420ms', transitionTimingFunction: leverDown ? 'ease-in' : 'cubic-bezier(.3,1.6,.5,1)' }}
          >
            <div className="absolute inset-x-[2px] top-[22px] bottom-0 rounded-full" style={{ background: 'linear-gradient(90deg,#475569,#f8fafc 45%,#64748b)' }} />
            <div
              className="absolute -left-[10px] top-0 w-[32px] h-[32px] rounded-full"
              style={{
                background: 'radial-gradient(circle at 35% 30%, #fecdd3, #ef4444 40%, #7f1d1d)',
                boxShadow: canPull && !spinning ? '0 0 16px rgba(239,68,68,.9), inset 0 -3px 6px rgba(0,0,0,.4)' : 'inset 0 -3px 6px rgba(0,0,0,.4)',
                animation: canPull && !spinning ? 'arc-pulse 1.4s ease-in-out infinite' : undefined,
              }}
            />
          </div>
        </button>
      </div>
    </div>
  );
}

// ======================================================================
// 짱켄맨 메달게임 캐비닛
// ======================================================================
export type JankenHandKey = 'rock' | 'scissors' | 'paper';

function polar(cx: number, cy: number, r: number, deg: number) {
  const rad = ((deg - 90) * Math.PI) / 180;
  return { x: cx + r * Math.cos(rad), y: cy + r * Math.sin(rad) };
}
function arcPath(cx: number, cy: number, r0: number, r1: number, a0: number, a1: number) {
  const p0 = polar(cx, cy, r1, a0), p1 = polar(cx, cy, r1, a1), p2 = polar(cx, cy, r0, a1), p3 = polar(cx, cy, r0, a0);
  const large = a1 - a0 > 180 ? 1 : 0;
  return `M${p0.x},${p0.y} A${r1},${r1} 0 ${large} 1 ${p1.x},${p1.y} L${p2.x},${p2.y} A${r0},${r0} 0 ${large} 0 ${p3.x},${p3.y} Z`;
}

const HAND_ICON: Record<JankenHandKey, string> = { rock: '✊', scissors: '✌️', paper: '🖐️' };
const HAND_NAME: Record<JankenHandKey, string> = { rock: '바위', scissors: '가위', paper: '보' };
const HAND_BTN: Record<JankenHandKey, [string, string, string]> = {
  scissors: ['#fecaca', '#ef4444', '#7f1d1d'],
  rock: ['#bfdbfe', '#3b82f6', '#1e3a8a'],
  paper: ['#fef08a', '#eab308', '#713f12'],
};

export function JankenCabinet({
  phase,
  displayHand,
  ledHand,
  wheel,
  wheelLitIndex,
  winLit,
  loseLit,
  winFlash,
  loseFlash,
  result,
  error,
  onPick,
  overlay,
}: {
  phase: 'idle' | 'cycling' | 'fever' | 'result';
  displayHand: JankenHandKey | null;
  ledHand: ReactNode;
  wheel: readonly number[];
  wheelLitIndex: number;
  winLit: boolean;
  loseLit: boolean;
  winFlash: boolean;
  loseFlash: boolean;
  result: { outcome: 'win' | 'lose'; ticketsAwarded?: number } | null;
  error: string;
  onPick: (h: JankenHandKey) => void;
  overlay?: ReactNode;
}) {
  const [pressed, setPressed] = useState<JankenHandKey | null>(null);
  const tick = useRef(0);
  const [, force] = useState(0);
  // 대기 중 원판 램프가 천천히 돌도록
  useEffect(() => {
    if (phase !== 'idle' && phase !== 'result') return;
    const id = setInterval(() => { tick.current = (tick.current + 1) % 12; force((v) => v + 1); }, 260);
    return () => clearInterval(id);
  }, [phase]);
  const C = 160;
  const fever = phase === 'fever';
  const bigWin = phase === 'result' && result?.outcome === 'win';
  const litIdx = fever || bigWin ? wheelLitIndex : phase === 'cycling' ? -1 : tick.current;
  return (
    <div className="relative w-full h-full flex flex-col items-center justify-center gap-2 sm:gap-3 p-2 sm:p-4 overflow-hidden" style={{ background: 'radial-gradient(ellipse at 50% 35%, #0c2a4a 0%, #061426 55%, #02060d 100%)' }}>
      <style>{SHARED_KEYFRAMES}</style>
      {overlay}
      <CoinShower active={bigWin} count={30} />

      {/* 캐비닛 */}
      <div className="relative flex flex-col items-center" style={bigWin ? { animation: 'arc-shake .18s linear 5' } : undefined}>
        {/* 상단 간판 */}
        <div className="relative -mb-3 z-10 px-6 py-1.5 rounded-2xl" style={{ background: 'linear-gradient(180deg,#38bdf8,#0369a1)', boxShadow: '0 0 0 3px #e0f2fe, 0 0 22px rgba(56,189,248,.7), inset 0 3px 8px rgba(255,255,255,.5)' }}>
          <div className="font-black text-[20px] sm:text-[22px] tracking-[0.2em] text-white" style={{ textShadow: '0 2px 0 #075985, 0 0 12px rgba(255,255,255,.8)' }}>
            짱켄맨
          </div>
          <div className="absolute inset-y-0 left-0 w-8 bg-white/40 rounded-2xl" style={{ animation: 'arc-shine 3s ease-in-out infinite' }} />
        </div>

        {/* 원형 돔 */}
        <div className="relative w-[270px] h-[270px] sm:w-[320px] sm:h-[320px] rounded-full p-[10px]" style={{ background: 'conic-gradient(from 0deg,#94a3b8,#f8fafc,#64748b,#e2e8f0,#94a3b8)', boxShadow: '0 20px 50px rgba(0,0,0,.7), 0 0 30px rgba(56,189,248,.25)' }}>
          <svg viewBox={`0 0 ${C * 2} ${C * 2}`} className="w-full h-full rounded-full" style={{ background: '#020617' }}>
            <defs>
              <radialGradient id="jk-glass" cx="35%" cy="25%" r="80%">
                <stop offset="0%" stopColor="rgba(255,255,255,.22)" />
                <stop offset="40%" stopColor="rgba(255,255,255,0)" />
              </radialGradient>
            </defs>
            {/* 바깥 승/패 램프 링 */}
            {[
              { a0: 300, a1: 360, win: true },
              { a0: 0, a1: 60, win: true },
              { a0: 120, a1: 180, win: false },
              { a0: 180, a1: 240, win: false },
            ].map((s, i) => {
              const on = s.win ? winLit : loseLit;
              const blink = s.win ? winFlash : loseFlash;
              const mid = polar(C, C, 136, (s.a0 + s.a1) / 2);
              return (
                <g key={i} style={on && blink ? { animation: 'arc-blink .3s steps(1) infinite' } : undefined}>
                  <path d={arcPath(C, C, 124, 150, s.a0 + 1.5, s.a1 - 1.5)} fill={on ? (s.win ? '#f59e0b' : '#e11d48') : '#111827'} stroke={on ? '#fff' : '#1f2937'} strokeWidth={1.2} style={on ? { filter: `drop-shadow(0 0 8px ${s.win ? '#fbbf24' : '#fb7185'})` } : undefined} />
                  <text x={mid.x} y={mid.y} textAnchor="middle" dominantBaseline="middle" fontSize="13" fontWeight={900} fill={on ? '#fff' : '#374151'}>
                    {s.win ? '이겼다' : '졌다'}
                  </text>
                </g>
              );
            })}
            {/* 비김(좌우) 장식 칸 */}
            {[[60, 120], [240, 300]].map(([a0, a1], i) => (
              <path key={i} d={arcPath(C, C, 124, 150, a0 + 1.5, a1 - 1.5)} fill="#0b1220" stroke="#1f2937" strokeWidth={1.2} />
            ))}
            {/* 피버 휠 12칸 */}
            {wheel.map((v, i) => {
              const a0 = i * 30 - 15, a1 = i * 30 + 15;
              const on = litIdx === i;
              const big = v >= 7;
              const mid = polar(C, C, 98, i * 30);
              return (
                <g key={i}>
                  <path d={arcPath(C, C, 74, 120, a0 + 1, a1 - 1)} fill={on ? (fever || bigWin ? '#fde047' : '#38bdf8') : big ? '#3b0764' : '#0f172a'} stroke={on ? '#fff' : '#1e293b'} strokeWidth={1} style={on ? { filter: `drop-shadow(0 0 10px ${fever || bigWin ? '#fde047' : '#38bdf8'})` } : undefined} />
                  <text x={mid.x} y={mid.y} textAnchor="middle" dominantBaseline="middle" fontSize={big ? 19 : 16} fontWeight={900} fontFamily="Impact, 'Arial Black', monospace" fill={on ? '#0f172a' : big ? '#e9d5ff' : '#64748b'}>
                    {v}
                  </text>
                </g>
              );
            })}
            {/* 중앙 LED 패널 */}
            <circle cx={C} cy={C} r={70} fill="#030712" stroke={fever ? '#fde047' : '#38bdf8'} strokeWidth={4} style={{ filter: `drop-shadow(0 0 8px ${fever ? '#fde047' : '#38bdf8'})` }} />
            {/* 유리 돔 반사 */}
            <circle cx={C} cy={C} r={C - 2} fill="url(#jk-glass)" pointerEvents="none" />
          </svg>
          {/* 중앙 LED 손 / 상태 */}
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
            {fever ? (
              <div className="font-black text-[26px] text-yellow-300 tracking-wider" style={{ textShadow: '0 0 14px #fde047', animation: 'arc-pulse .45s ease-in-out infinite' }}>FEVER!</div>
            ) : phase === 'cycling' || (phase === 'result' && displayHand) ? (
              ledHand
            ) : (
              <div className="font-mono font-black text-[12px] tracking-[0.3em] text-sky-400/70" style={{ animation: 'arc-blink 1.2s steps(1) infinite' }}>READY</div>
            )}
          </div>
        </div>

        {/* 조작 패널 */}
        <div className="relative -mt-4 w-[300px] sm:w-[340px] rounded-b-[26px] rounded-t-[12px] pt-6 pb-3 px-4 flex flex-col items-center gap-2" style={{ background: 'linear-gradient(180deg,#1e3a5f,#0f2440 60%,#081527)', boxShadow: '0 16px 30px rgba(0,0,0,.6), inset 0 2px 0 rgba(255,255,255,.15)', border: '2px solid #334155' }}>
          <div className="flex items-end gap-4 sm:gap-5">
            {(['scissors', 'rock', 'paper'] as JankenHandKey[]).map((h) => {
              const [hi, mid, lo] = HAND_BTN[h];
              const active = phase === 'cycling';
              const isDown = pressed === h;
              return (
                <button
                  key={h}
                  type="button"
                  disabled={!active}
                  onPointerDown={() => active && setPressed(h)}
                  onPointerUp={() => setPressed(null)}
                  onPointerLeave={() => setPressed(null)}
                  onClick={() => active && onPick(h)}
                  className="flex flex-col items-center gap-1 cursor-pointer disabled:cursor-not-allowed"
                  title={HAND_NAME[h]}
                >
                  <span className="relative block w-[62px] h-[62px] sm:w-[70px] sm:h-[70px] rounded-full" style={{ background: '#0b1220', boxShadow: 'inset 0 4px 8px rgba(0,0,0,.9), 0 1px 0 rgba(255,255,255,.15)' }}>
                    <span
                      className="absolute inset-[5px] rounded-full flex items-center justify-center text-[28px] sm:text-[32px] transition-transform duration-75"
                      style={{
                        background: `radial-gradient(circle at 40% 30%, ${hi}, ${mid} 50%, ${lo})`,
                        boxShadow: active ? `0 ${isDown ? 1 : 5}px 0 ${lo}, 0 0 18px ${mid}` : `0 5px 0 ${lo}`,
                        transform: `translateY(${isDown ? 4 : 0}px)`,
                        filter: active ? 'none' : 'saturate(.35) brightness(.6)',
                        animation: active && !isDown ? 'arc-pulse 0.9s ease-in-out infinite' : undefined,
                      }}
                    >
                      {HAND_ICON[h]}
                    </span>
                  </span>
                  <span className={`text-[10px] font-black ${active ? 'text-white' : 'text-slate-500'}`}>{HAND_NAME[h]}</span>
                </button>
              );
            })}
          </div>
          <div className="w-full h-[26px] rounded-md flex items-center justify-center font-mono font-black text-[12px] tracking-wider" style={{ background: '#020617', boxShadow: 'inset 0 0 0 2px #1e293b', color: error ? '#fb7185' : bigWin ? '#fde047' : phase === 'result' ? '#94a3b8' : '#38bdf8', textShadow: '0 0 8px currentColor' }}>
            {error
              ? error
              : phase === 'cycling'
              ? '이길 수 있는 손을 눌러라!'
              : fever
              ? 'FEVER WHEEL SPINNING...'
              : phase === 'result' && result
              ? result.outcome === 'win'
                ? `WIN!  가챠권 +${result.ticketsAwarded ?? 0}`
                : 'LOSE... 다음 기회에'
              : '가위·바위·보 타이밍 게임'}
          </div>
          {/* 메달 배출구 */}
          <div className="w-[60%] h-[16px] rounded-b-xl rounded-t-sm" style={{ background: 'linear-gradient(180deg,#000,#1f2937 50%,#64748b)', boxShadow: 'inset 0 4px 8px rgba(0,0,0,.9)' }} />
        </div>
      </div>
    </div>
  );
}

// ======================================================================
// 카지노 룰렛 휠 — 바퀴 자체가 실제로 회전하고, 상단 고정 포인터(클래퍼)가 칸을 넘을 때마다 튕긴다
// ======================================================================
export interface RouletteSegDef { type: 'blank' | 'add' | 'sub' | 'subAll' | 'double'; amount: number }

export const ROULETTE_SPIN_MS = 5600;

export function RouletteCabinet({
  wheel,
  litIndex,
  spinning,
  spinReq,
  onSpinEnd,
  result,
  error,
  labelOf,
  overlay,
}: {
  wheel: RouletteSegDef[];
  litIndex: number;
  spinning: boolean;
  /** 서버가 정한 칸(target)으로 휠·공을 한 타임라인으로 굴린다. 공이 실제로 안착한 칸 = 결과 칸 */
  spinReq: { target: number; id: number } | null;
  onSpinEnd: (id: number) => void;
  result: { resultType: string; delta: number } | null;
  error: string;
  labelOf: (s: RouletteSegDef) => string;
  overlay?: ReactNode;
}) {
  const n = wheel.length;
  const seg = 360 / n;
  // 공 궤도 반지름 (휠 컨테이너 기준 %) — 바깥 트랙에서 돌다가 감속하며 결과 칸 포켓으로 떨어진다
  const OUTER_R = 54, POCKET_R = 44.5;
  const [angle, setAngle] = useState(-litIndex * seg);
  const [ball, setBall] = useState<{ a: number; r: number; hop: number }>({ a: 0, r: POCKET_R, hop: 0 });
  const [clap, setClap] = useState(0);
  const wRef = useRef(-litIndex * seg);
  const bRef = useRef(0);
  const endRef = useRef(onSpinEnd);
  endRef.current = onSpinEnd;
  useEffect(() => {
    if (!spinReq) return;
    const { target, id } = spinReq;
    const T = ROULETTE_SPIN_MS, T1 = ROULETTE_SPIN_MS - 1500;
    const mod = (x: number) => ((x % 360) + 360) % 360;
    const w0 = wRef.current, b0 = bRef.current;
    // 휠: 반시계 감속 회전, 최종적으로 target 칸이 상단 포인터 아래에 오도록 총 회전량 결정
    const Wtot = 360 * 3 + mod(w0 + target * seg);
    const ew = (x: number) => 1 - Math.pow(1 - x, 3);
    const wAt = (ms: number) => w0 - Wtot * ew(Math.min(1, ms / T));
    // 공: 시계 방향 감속 → T1 시점에 target 포켓 위치와 정확히 만나도록 총 회전량 결정
    const Btot = 360 * 4 + mod(wAt(T1) + target * seg - b0);
    const eb = (x: number) => 1 - Math.pow(1 - x, 2);
    const start = performance.now();
    let lastSeg = Math.round(-w0 / seg);
    let raf = 0;
    const tick = (now: number) => {
      const ms = now - start;
      const w = wAt(ms);
      let a: number, r: number, hop = 0;
      if (ms < T1) {
        a = b0 + Btot * eb(ms / T1);
        const fall = Math.max(0, (ms - (T1 - 900)) / 900);
        r = OUTER_R - (OUTER_R - POCKET_R) * 0.55 * fall * fall;
        hop = fall > 0 ? Math.abs(Math.sin(fall * Math.PI * 3)) * (1 - fall) * 1.4 : 0;
      } else {
        // 포켓에 걸린 뒤에는 휠과 함께 돈다 (통통 튀며 안착)
        a = w + target * seg;
        const k = Math.min(1, (ms - T1) / 500);
        r = OUTER_R - (OUTER_R - POCKET_R) * (0.55 + 0.45 * k);
        hop = Math.abs(Math.sin(k * Math.PI * 2)) * (1 - k) * 1.1;
      }
      wRef.current = w;
      bRef.current = a;
      setAngle(w);
      setBall({ a, r, hop });
      const sIdx = Math.round(-w / seg);
      if (sIdx !== lastSeg) {
        lastSeg = sIdx;
        setClap((c) => c + 1);
      }
      if (ms < T) {
        raf = requestAnimationFrame(tick);
      } else {
        const wf = w0 - Wtot;
        wRef.current = wf;
        bRef.current = wf + target * seg;
        setAngle(wf);
        setBall({ a: wf + target * seg, r: POCKET_R, hop: 0 });
        raf = 0;
        endRef.current(id);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => {
      if (raf) cancelAnimationFrame(raf);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spinReq?.id]);
  const ballRad = (ball.a * Math.PI) / 180;
  const done = !spinning && !!result;
  const good = done && result!.delta > 0;
  const bad = done && result!.delta < 0;
  const colorOf = (s: RouletteSegDef, i: number) =>
    s.type === 'double' ? '#16a34a' : s.type === 'subAll' ? '#111827' : s.type === 'add' ? '#b91c1c' : s.type === 'sub' ? '#1f2937' : i % 2 ? '#7f1d1d' : '#292524';
  const R0 = 150;
  return (
    <div className="relative w-full h-full flex flex-col items-center justify-center gap-3 p-3 overflow-hidden" style={{ background: 'radial-gradient(ellipse at 50% 40%, #14532d 0%, #052e16 45%, #020a05 100%)' }}>
      <style>{SHARED_KEYFRAMES + `
        @keyframes rl-clap { 0% { transform: rotate(0); } 30% { transform: rotate(-18deg); } 100% { transform: rotate(0); } }
      `}</style>
      {overlay}
      {/* 펠트 테이블 무늬 */}
      <div className="absolute inset-0 pointer-events-none opacity-[0.15]" style={{ backgroundImage: 'radial-gradient(rgba(255,255,255,.5) 1px, transparent 1px)', backgroundSize: '6px 6px' }} />
      <CoinShower active={good} />

      <div className="relative flex items-center gap-2">
        <div className="px-4 py-1 rounded-full font-black text-[13px] tracking-[0.3em]" style={{ background: 'linear-gradient(180deg,#fde68a,#b45309)', color: '#3f1d04', boxShadow: '0 0 14px rgba(251,191,36,.5)' }}>
          AIAL ROULETTE
        </div>
      </div>

      {/* 휠 */}
      <div className="relative w-[280px] h-[280px] sm:w-[320px] sm:h-[320px]" style={good ? { animation: 'arc-shake .18s linear 5' } : undefined}>
        {/* 마호가니 + 금테 외곽 */}
        <div className="absolute inset-0 rounded-full" style={{ background: 'radial-gradient(circle, #451a03 60%, #78350f 66%, #fbbf24 68%, #92400e 71%, #451a03 76%, #1c0a02 100%)', boxShadow: '0 25px 50px rgba(0,0,0,.75)' }} />
        {Array.from({ length: 24 }).map((_, i) => {
          const p = polar(50, 50, 48.2, i * 15);
          return (
            <span key={i} className="absolute w-[7px] h-[7px] -ml-[3.5px] -mt-[3.5px] rounded-full" style={{ left: `${p.x}%`, top: `${p.y}%`, background: good ? '#fde047' : '#fff7ed', boxShadow: `0 0 6px 2px ${good ? '#fde047' : 'rgba(255,237,213,.8)'}`, animation: `arc-bulb ${spinning ? 0.35 : good ? 0.2 : 1.4}s steps(1) ${-(i % 3) * (spinning ? 0.12 : 0.47)}s infinite` }} />
          );
        })}
        {/* 회전하는 휠 */}
        <div className="absolute inset-[11%] rounded-full" style={{ transform: `rotate(${angle}deg)` }}>
          <svg viewBox={`0 0 ${R0 * 2} ${R0 * 2}`} className="w-full h-full">
            <defs>
              <radialGradient id="rl-cone" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#fde68a" />
                <stop offset="55%" stopColor="#b45309" />
                <stop offset="100%" stopColor="#451a03" />
              </radialGradient>
            </defs>
            {wheel.map((s, i) => {
              const a0 = i * seg - seg / 2, a1 = i * seg + seg / 2;
              const on = done && i === litIndex;
              const label = labelOf(s);
              const chars = Array.from(label);
              // 칸 폭에 가로로 안 들어가는 긴 문구(예: 전액차감)는 세로(반지름 방향)로 쓴다
              const vertical = chars.length >= 4;
              const fill = s.type === 'double' ? '#dcfce7' : '#fff7ed';
              const font = 'Impact, "Arial Black", "Malgun Gothic", "Apple SD Gothic Neo", sans-serif';
              const mid = polar(R0, R0, 106, i * seg);
              return (
                <g key={i}>
                  <path d={arcPath(R0, R0, 72, 148, a0, a1)} fill={colorOf(s, i)} stroke="#d4af37" strokeWidth={2} style={on ? { filter: 'brightness(1.6) drop-shadow(0 0 8px #fde047)' } : undefined} />
                  {vertical ? (
                    chars.map((ch, k) => {
                      const step = 16.5;
                      const rr = 106 + ((chars.length - 1) / 2 - k) * step;
                      const pt = polar(R0, R0, rr, i * seg);
                      return (
                        <text key={k} x={pt.x} y={pt.y} textAnchor="middle" dominantBaseline="central" fontSize={16} fontWeight={900} fill={fill} stroke="rgba(0,0,0,.55)" strokeWidth={0.8} paintOrder="stroke" transform={`rotate(${i * seg} ${pt.x} ${pt.y})`} style={{ fontFamily: font }}>
                          {ch}
                        </text>
                      );
                    })
                  ) : (
                    <text x={mid.x} y={mid.y} textAnchor="middle" dominantBaseline="central" fontSize={chars.length >= 3 ? 25 : 29} fontWeight={900} fill={fill} stroke="rgba(0,0,0,.55)" strokeWidth={1} paintOrder="stroke" transform={`rotate(${i * seg} ${mid.x} ${mid.y})`} style={{ fontFamily: font }}>
                      {label}
                    </text>
                  )}
                </g>
              );
            })}
            {/* 공 홈 링 */}
            <circle cx={R0} cy={R0} r={72} fill="#1c0a02" stroke="#d4af37" strokeWidth={3} />
            {/* 금색 콘 + 터렛 */}
            <circle cx={R0} cy={R0} r={56} fill="url(#rl-cone)" />
            {Array.from({ length: 4 }).map((_, k) => (
              <rect key={k} x={R0 - 4} y={R0 - 50} width={8} height={100} rx={4} fill="#fde68a" stroke="#78350f" strokeWidth={1.5} transform={`rotate(${k * 45} ${R0} ${R0})`} />
            ))}
            <circle cx={R0} cy={R0} r={14} fill="#fef3c7" stroke="#78350f" strokeWidth={2} />
          </svg>
        </div>
        {/* 공: 휠과 같은 타임라인으로 계산 — 감속하며 실제로 결과 칸 포켓에 떨어져 휠과 함께 멈춘다 */}
        <div className="absolute inset-[11%] pointer-events-none z-[5]">
          <span
            className="absolute w-[14px] h-[14px] rounded-full"
            style={{
              left: `${50 + ball.r * Math.sin(ballRad)}%`,
              top: `${50 - ball.r * Math.cos(ballRad)}%`,
              transform: `translate(-50%,-50%) scale(${1 + ball.hop * 0.22})`,
              background: 'radial-gradient(circle at 35% 30%,#fff,#e2e8f0 50%,#64748b)',
              boxShadow: `0 ${2 + ball.hop * 4}px ${4 + ball.hop * 5}px rgba(0,0,0,.65)`,
            }}
          />
        </div>
        {/* 상단 클래퍼 */}
        <div key={clap} className="absolute left-1/2 top-[3%] -translate-x-1/2 origin-top" style={{ animation: 'rl-clap .12s ease-out' }}>
          <div className="w-0 h-0 border-x-[11px] border-x-transparent border-t-[24px]" style={{ borderTopColor: '#fbbf24', filter: 'drop-shadow(0 2px 3px rgba(0,0,0,.6))' }} />
        </div>
        {/* 유리 반사 */}
        <div className="absolute inset-[11%] rounded-full pointer-events-none" style={{ background: 'radial-gradient(circle at 35% 25%, rgba(255,255,255,.22), rgba(255,255,255,0) 45%)' }} />
      </div>

      {/* 결과 LED */}
      <div className="w-[280px] h-[30px] rounded-md flex items-center justify-center font-mono font-black text-[13px] tracking-wider" style={{ background: '#020a05', boxShadow: 'inset 0 0 0 2px #14532d', color: error ? '#fb7185' : good ? '#fde047' : bad ? '#f87171' : '#4ade80', textShadow: '0 0 8px currentColor' }}>
        {error
          ? error
          : spinning
          ? 'NO MORE BETS · SPINNING...'
          : result
          ? result.resultType === 'blank'
            ? '꽝 · TRY AGAIN'
            : result.delta > 0
            ? `WIN!  가챠권 +${result.delta}`
            : result.delta < 0
            ? `LOSE  가챠권 ${result.delta}`
            : 'NO CHANGE'
          : 'PLACE YOUR BET'}
      </div>
    </div>
  );
}

// ======================================================================
// 가샤폰(캡슐토이) 기계 — 투명 돔 + 회전 핸들 + 배출구, 뽑힌 캡슐이 열리며 경품 공개
// ======================================================================
export interface CapsuleDotDef { left: string; top: string; size: number; color: string; img?: string; delay: number }
export interface CapsuleVisualDef { key: string; label: string; img?: string; ring: string }

export function CapsuleMachine({
  dots,
  selectedIndex,
  travel,
  spinning,
  ready,
  result,
  ticketsUsed,
  onPull,
  renderBall,
  caption,
  overlay,
}: {
  dots: CapsuleDotDef[];
  selectedIndex: number | null;
  travel: { capsule: CapsuleVisualDef; phase: 'start' | 'end'; startLeft: string; startTop: string } | null;
  spinning: boolean;
  ready: boolean;
  result: { won: boolean; capsule: CapsuleVisualDef } | null;
  ticketsUsed: number;
  onPull: () => void;
  renderBall: (color: string, img: string | undefined, glow?: boolean) => ReactNode;
  caption: string;
  overlay?: ReactNode;
}) {
  const [opened, setOpened] = useState(false);
  useEffect(() => {
    setOpened(false);
    if (!result || spinning) return;
    const t = setTimeout(() => setOpened(true), 650);
    return () => clearTimeout(t);
  }, [result, spinning]);
  const canTurn = ready && !spinning && !result;
  // 돔 안의 캡슐 더미: 원본 점 좌표를 돔 하단부로 눌러 담아 "쌓여있는" 느낌
  const pile = (d: CapsuleDotDef) => ({ left: `calc(${d.left} * 0.84 + 8%)`, top: `calc(${d.top} * 0.62 + 34%)` });
  const won = !!result?.won && opened;
  return (
    <div className="relative w-full h-full flex items-center justify-center p-2 overflow-hidden" style={{ background: 'radial-gradient(ellipse at 50% 30%, #3b1d4a 0%, #1a0b24 55%, #07030b 100%)' }}>
      <style>{SHARED_KEYFRAMES + `
        @keyframes cp-churn { 0%,100% { transform: translate(-50%,-50%) rotate(0deg); } 25% { transform: translate(-58%,-62%) rotate(-25deg); } 50% { transform: translate(-42%,-38%) rotate(20deg); } 75% { transform: translate(-55%,-45%) rotate(-12deg); } }
        @keyframes cp-pop { 0% { transform: scale(.4) translateY(30px); opacity: 0; } 60% { transform: scale(1.15) translateY(-6px); opacity: 1; } 100% { transform: scale(1) translateY(0); } }
      `}</style>
      {overlay}
      <CoinShower active={won} />
      <div className="relative flex flex-col items-center" style={spinning ? { animation: 'arc-shake .12s linear infinite' } : undefined}>
        {/* 상단 간판 */}
        <div className="relative z-10 -mb-2 px-5 py-1 rounded-t-2xl rounded-b-md font-black text-[13px] tracking-[0.3em] text-white" style={{ background: 'linear-gradient(180deg,#f472b6,#be185d)', boxShadow: '0 0 0 2px #fce7f3, 0 0 16px rgba(244,114,182,.7)' }}>
          CAPSULE TOY
        </div>
        {/* 투명 돔 */}
        <div className="relative w-[250px] h-[230px] sm:w-[280px] sm:h-[250px] rounded-t-[50%] rounded-b-[14px] overflow-hidden" style={{ background: 'radial-gradient(ellipse at 50% 35%, rgba(186,230,253,.16), rgba(15,23,42,.55) 70%)', boxShadow: 'inset 0 0 0 4px rgba(226,232,240,.55), inset 0 -20px 30px rgba(0,0,0,.4), 0 0 0 4px #be185d' }}>
          {dots.map((d, i) =>
            i === selectedIndex && travel ? null : (
              <div key={i} className="absolute" style={{ ...pile(d), width: d.size, height: d.size, transform: 'translate(-50%,-50%)', animation: spinning ? `cp-churn ${0.5 + (i % 3) * 0.09}s ease-in-out ${d.delay}s infinite` : undefined }}>
                {renderBall(d.color, d.img, i === selectedIndex)}
              </div>
            ),
          )}
          {travel && (
            <div
              className="absolute z-20"
              style={{
                ...(travel.phase === 'start' ? pile({ left: travel.startLeft, top: travel.startTop } as CapsuleDotDef) : { left: '50%', top: '104%' }),
                width: 40,
                height: 40,
                transform: `translate(-50%,-50%) rotate(${travel.phase === 'start' ? 0 : 400}deg) scale(${travel.phase === 'start' ? 1 : 0.7})`,
                transition: 'left 760ms cubic-bezier(.6,0,.85,.35), top 760ms cubic-bezier(.6,0,.85,.35), transform 760ms ease-in',
              }}
            >
              {renderBall(travel.capsule.ring, travel.capsule.img, true)}
            </div>
          )}
          {/* 돔 반사 하이라이트 */}
          <div className="absolute left-[12%] top-[8%] w-[28%] h-[45%] rounded-full pointer-events-none" style={{ background: 'linear-gradient(160deg, rgba(255,255,255,.45), rgba(255,255,255,0) 70%)', transform: 'rotate(-18deg)' }} />
          <div className="absolute right-[10%] top-[18%] w-[6%] h-[30%] rounded-full pointer-events-none bg-white/20" />
          <div className="absolute left-2 bottom-1.5 text-[8.5px] font-bold text-white/60 bg-black/40 px-1.5 py-0.5 rounded">{caption}</div>
        </div>

        {/* 본체 */}
        <div className="relative w-[270px] sm:w-[300px] h-[190px] rounded-b-[20px] rounded-t-[8px] -mt-1" style={{ background: 'linear-gradient(90deg,#831843,#db2777 18%,#ec4899 50%,#db2777 82%,#831843)', boxShadow: '0 25px 45px rgba(0,0,0,.7), inset 0 3px 0 rgba(255,255,255,.3)' }}>
          {/* 가격판 */}
          <div className="absolute left-3 top-3 w-[92px] rounded-lg px-2 py-1.5 text-center" style={{ background: '#fff7ed', boxShadow: 'inset 0 0 0 2px #9d174d, 0 2px 0 rgba(0,0,0,.25)' }}>
            <div className="text-[8px] font-black text-pink-800 tracking-widest">1 PLAY</div>
            <div className="font-black text-[22px] leading-none text-pink-700" style={{ fontFamily: 'Impact, "Arial Black", sans-serif' }}>{ticketsUsed}</div>
            <div className="text-[8px] font-black text-pink-800">TICKET</div>
          </div>
          {/* 코인 투입구 */}
          <div className="absolute left-[110px] top-5 w-[10px] h-[30px] rounded-full bg-black/80" style={{ boxShadow: 'inset 0 0 0 2px #e5e7eb' }} />
          {/* 회전 핸들 */}
          <button
            type="button"
            onClick={onPull}
            disabled={!canTurn}
            aria-label="핸들 돌리기"
            className="absolute right-4 top-3 w-[96px] h-[96px] rounded-full cursor-pointer disabled:cursor-not-allowed"
            style={{ background: 'radial-gradient(circle at 40% 35%, #f8fafc, #cbd5e1 45%, #64748b)', boxShadow: canTurn ? '0 0 0 3px #fde047, 0 0 22px rgba(253,224,71,.8), 0 4px 10px rgba(0,0,0,.5)' : '0 4px 10px rgba(0,0,0,.5)' }}
          >
            <span className="absolute inset-0" style={{ transform: `rotate(${spinning ? 720 : 0}deg)`, transition: spinning ? 'transform 1.5s cubic-bezier(.4,0,.2,1)' : 'none' }}>
              <span className="absolute left-1/2 top-1/2 w-[80px] h-[22px] -ml-[40px] -mt-[11px] rounded-full" style={{ background: 'linear-gradient(180deg,#fda4af,#e11d48 60%,#881337)', boxShadow: 'inset 0 2px 0 rgba(255,255,255,.5), 0 2px 4px rgba(0,0,0,.5)' }} />
            </span>
            <span className="absolute left-1/2 top-1/2 w-6 h-6 -ml-3 -mt-3 rounded-full" style={{ background: 'radial-gradient(circle at 35% 30%,#fff,#94a3b8 60%,#334155)' }} />
            {canTurn && <span className="absolute -bottom-5 left-1/2 -translate-x-1/2 text-[10px] font-black text-yellow-200 whitespace-nowrap" style={{ animation: 'arc-blink .8s steps(1) infinite' }}>↻ TURN!</span>}
          </button>
          {/* 배출구 */}
          <div className="absolute left-1/2 -translate-x-1/2 bottom-3 w-[120px] h-[64px] rounded-[18px] flex items-end justify-center pb-1.5 overflow-visible" style={{ background: 'linear-gradient(180deg,#000,#1f2937 70%,#374151)', boxShadow: 'inset 0 8px 14px rgba(0,0,0,.95), 0 0 0 3px #fbcfe8' }}>
            {/* 플랩 */}
            <div className="absolute inset-x-2 top-1 h-[22px] rounded-md origin-top" style={{ background: 'rgba(255,255,255,.18)', transform: travel?.phase === 'end' ? 'rotateX(60deg)' : 'none', transition: 'transform .25s' }} />
            {result && !spinning && (
              <div className="relative w-[46px] h-[46px]" style={{ animation: 'cp-pop .5s ease-out' }}>
                {!opened ? (
                  renderBall(result.capsule.ring, undefined)
                ) : (
                  <>
                    {/* 열린 캡슐: 위/아래 반쪽이 벌어지며 경품 공개 */}
                    <span className="absolute left-0 right-0 top-0 h-1/2 rounded-t-full" style={{ background: '#f8fafc', transform: 'translateY(-18px) rotate(-25deg)', transition: 'transform .4s', boxShadow: 'inset 0 -2px 3px rgba(0,0,0,.2)' }} />
                    <span className="absolute left-0 right-0 bottom-0 h-1/2 rounded-b-full" style={{ background: result.capsule.ring, transform: 'translateY(10px)', boxShadow: 'inset 0 2px 3px rgba(0,0,0,.25)' }} />
                    {result.capsule.img ? (
                      <img src={result.capsule.img} alt="" className="absolute left-1/2 top-1/2 w-[64px] h-[64px] -ml-[32px] -mt-[40px] rounded-full object-cover border-2 border-yellow-200" style={{ animation: 'cp-pop .5s ease-out', boxShadow: '0 0 20px rgba(253,224,71,.9)' }} />
                    ) : (
                      <span className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-[60%] text-[11px] font-black text-slate-200 bg-slate-800 px-1.5 rounded">꽝</span>
                    )}
                  </>
                )}
              </div>
            )}
          </div>
        </div>
        {/* 결과 LED */}
        <div className="mt-2 w-[270px] h-[28px] rounded-md flex items-center justify-center font-mono font-black text-[12px] tracking-wider" style={{ background: '#0a0310', boxShadow: 'inset 0 0 0 2px #4a044e', color: won ? '#fde047' : result && opened ? '#94a3b8' : '#f9a8d4', textShadow: '0 0 8px currentColor' }}>
          {spinning ? 'GACHA GACHA...' : result ? (opened ? (result.won ? `${result.capsule.label} 당첨!` : '꽝... 다음 기회에') : 'OPENING...') : ready ? '핸들을 돌려주세요!' : '가챠 시작을 눌러주세요'}
        </div>
      </div>
    </div>
  );
}
