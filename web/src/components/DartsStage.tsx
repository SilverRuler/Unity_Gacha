import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';

/**
 * 🎯 다트 카운트업 (2026-12-06)
 *  - 가챠권 1장 = 3발, 하루 5판. 3발 합계로 가챠권 보상.
 *  - 12-07: 손떨림 없음. 다트판은 제자리에 고정되고 판의 내용만 시계방향으로 돈다(초당 22.5~37.5°). 누른(탭한) 자리에 그대로 꽂힌다.
 *  - 실전: /api/gacha/darts 가 판 움직임을 정하고, 던진 시각의 판 위치로 점수를 계산한다.
 *  - 연습실(sandbox): 같은 규칙을 브라우저에서만 (가챠권 영향 없음).
 * 좌표: 보드 반지름(더블 바깥 170mm) = 1, x 오른쪽 · y 위쪽.
 */
const API = '/api/gacha/darts';
const SEG = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
const TIERS: [number, number][] = [
  [100, 10],
  [70, 7],
  [60, 5],
  [50, 3],
  [40, 2],
  [30, 1],
];
/** 판 움직임 — 서버(api/gacha/darts)와 같은 식. t = 판 시작 후 ms */
export type Spin = { th0: number; w: number; ph: number };
export type Wind = { wx: number; wy: number };
// 12-10: 판 중심은 제자리에 고정(어지러운 꿀렁임 제거), 시계방향 회전(22.5~37.5°/s) + 매 발 바람 시스템
export function boardAt(sp: Spin, t: number) {
  const cx = 0;
  const cy = 0;
  const th = ((sp.th0 + (sp.w * t) / 1000) * Math.PI) / 180;
  return { cx, cy, th };
}
function randWind(): Wind {
  const ang = Math.random() * Math.PI * 2;
  const mag = 0.06 + Math.random() * 0.1;
  return { wx: Math.cos(ang) * mag, wy: Math.sin(ang) * mag };
}
function toLocal(sp: Spin, t: number, x: number, y: number) {
  const b = boardAt(sp, t);
  const dx = x - b.cx, dy = y - b.cy, c = Math.cos(b.th), s = Math.sin(b.th);
  return { lx: dx * c - dy * s, ly: dx * s + dy * c };
}
function toWorld(sp: Spin, t: number, lx: number, ly: number) {
  const b = boardAt(sp, t);
  const c = Math.cos(b.th), s = Math.sin(b.th);
  return { x: b.cx + lx * c + ly * s, y: b.cy - lx * s + ly * c };
}
const randSpin = (): Spin => ({ th0: Math.random() * 360, w: 22.5 + Math.random() * 15, ph: 0 });
const rewardOf = (t: number) => TIERS.find(([th]) => t >= th)?.[1] || 0;

export type DartHit = { x: number; y: number; lx: number; ly: number; t: number; score: number; label: string };

function scoreAt(x: number, y: number): { score: number; label: string } {
  const r = Math.hypot(x, y) * 170;
  if (r <= 6.35) return { score: 50, label: 'BULL' };
  if (r <= 15.9) return { score: 25, label: '25' };
  if (r > 170) return { score: 0, label: 'MISS' };
  const deg = ((Math.atan2(x, y) * 180) / Math.PI + 360) % 360;
  const s = SEG[Math.floor(((deg + 9) % 360) / 18)];
  if (r >= 99 && r <= 107) return { score: 3 * s, label: `T${s}` };
  if (r >= 162) return { score: 2 * s, label: `D${s}` };
  return { score: s, label: String(s) };
}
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
  onPlayed?: (r: { won: boolean; winRecord: null; ticketsByMember: Record<string, any>; message: string }) => void;
  corner?: ReactNode;
  /** 🎬 리플레이: 저장된 3발을 같은 화면으로 다시 던짐 (조작 불가) */
  replay?: { throws: DartHit[]; spin?: Spin; nonce: number } | null;
}

type Flight = { hit: DartHit; t0: number };

export function DartsStage({ selectedMember, selectedMemberTickets, sandboxMode, suspended, playTone, onPlayed, corner, replay }: Props) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [roundId, setRoundId] = useState<string | null>(null);
  const [hits, setHits] = useState<DartHit[]>([]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ total: number; reward: number } | null>(null);
  const [msg, setMsg] = useState('');
  const [daily, setDaily] = useState<{ used: number; limit: number } | null>(null);
  const [wind, setWind] = useState<Wind | null>(null);
  const windRef = useRef<Wind | null>(null);
  windRef.current = wind;
  const hitsRef = useRef<DartHit[]>([]);
  hitsRef.current = hits;
  const flights = useRef<Flight[]>([]);
  const popups = useRef<{ text: string; x: number; y: number; t0: number; color: string }[]>([]);
  const aim = useRef({ x: 0, y: 0.3 });
  const pointerIn = useRef(false);
  // 판 움직임 · 시계 (elapsed() = 판 시작 후 ms, 실전은 서버 시계 기준)
  const spin = useRef<Spin>(randSpin());
  const clockBase = useRef(performance.now());
  const elapsed = () => performance.now() - clockBase.current;
  const geo = useRef({ cx: 0, cy: 0, R: 100, w: 0, h: 0, dpr: 1 });
  const playToneRef = useRef(playTone);
  playToneRef.current = playTone;
  const onPlayedRef = useRef(onPlayed);
  onPlayedRef.current = onPlayed;
  const isReplay = !!replay;
  const playing = !isReplay && (sandboxMode ? roundId !== null : !!roundId) && hits.length < 3;

  const tone = (f: number, d = 0.08, type: OscillatorType = 'triangle', g = 0.05) => playToneRef.current?.(f, d, type, g);

  const loadDaily = useCallback(() => {
    if (sandboxMode || !selectedMember) return;
    fetch(`${API}?member=${encodeURIComponent(selectedMember)}&_t=${Date.now()}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => d?.success && setDaily({ used: d.used, limit: d.limit }))
      .catch(() => {});
  }, [selectedMember, sandboxMode]);
  useEffect(loadDaily, [loadDaily]);

  // 멤버·모드가 바뀌면 판 초기화
  useEffect(() => {
    setRoundId(null);
    setHits([]);
    setResult(null);
    setMsg('');
    flights.current = [];
  }, [selectedMember, sandboxMode]);

  // ── 그리기 루프 ──
  useEffect(() => {
    const cv = canvasRef.current, wrap = wrapRef.current;
    if (!cv || !wrap) return;
    const ctx = cv.getContext('2d');
    if (!ctx) return;
    let raf = 0;
    const resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = wrap.clientWidth, h = wrap.clientHeight;
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      cv.style.width = `${w}px`;
      cv.style.height = `${h}px`;
      // 크레인 화면과 같은 높이(모바일 300px)에서도 판이 다 보이게
      const R = Math.min(w * 0.3, h * 0.29);
      geo.current = { cx: w / 2, cy: h * 0.53, R, w, h, dpr };
    };
    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);
    const t0 = performance.now();
    const frame = () => {
      const now = performance.now();
      const t = (now - t0) / 1000;
      const { cx, cy, R, w, h, dpr } = geo.current;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawRoom(ctx, w, h, cx, cy, R);
      const el = elapsed();
      const bs = boardAt(spin.current, el);
      drawBoard(ctx, cx + bs.cx * R, cy - bs.cy * R, R, bs.th);
      // 바람 줄기 애니메이션 (바람 방향·세기를 화면 위에서 직관적으로 표시)
      const curWind = windRef.current;
      if (playingRef.current && curWind) {
        const mag = Math.hypot(curWind.wx, curWind.wy);
        if (mag > 0.001) {
          const ux = curWind.wx / mag;
          const uy = -curWind.wy / mag; // canvas y is downward
          const px = -uy, py = ux;
          const spd = 80 + mag * 1400;
          ctx.save();
          ctx.strokeStyle = mag >= 0.13 ? 'rgba(251,113,133,0.42)' : mag >= 0.095 ? 'rgba(251,191,36,0.38)' : 'rgba(103,232,249,0.36)';
          ctx.lineWidth = 2;
          ctx.lineCap = 'round';
          for (let i = 0; i < 14; i++) {
            const lane = ((i + 0.5) / 14 - 0.5) * Math.max(w, h) * 0.9;
            const travel = ((t * spd + i * 137) % (Math.max(w, h) * 1.1)) - Math.max(w, h) * 0.55;
            const bx = w * 0.5 + px * lane + ux * travel;
            const by = h * 0.5 + py * lane + uy * travel;
            const len = 18 + mag * 180;
            ctx.beginPath();
            ctx.moveTo(bx, by);
            ctx.lineTo(bx + ux * len, by + uy * len);
            ctx.stroke();
          }
          ctx.restore();
        }
      }
      // 꽂힌 다트 (판과 함께 돈다)
      const P = (x: number, y: number) => [cx + x * R, cy - y * R] as const;
      for (const f of flights.current) {
        const k = Math.min(1, (now - f.t0) / 380);
        const wp = k < 1 ? { x: f.hit.x, y: f.hit.y } : toWorld(spin.current, el, f.hit.lx ?? f.hit.x, f.hit.ly ?? f.hit.y);
        const [hx, hy] = P(wp.x, wp.y);
        if (k < 1) {
          // 아래에서 날아와 작아지며 꽂힘
          const sx = cx + (hx - cx) * 0.35, sy = h + 40;
          const e = 1 - Math.pow(1 - k, 2);
          const x = sx + (hx - sx) * e, y = sy + (hy - sy) * e - Math.sin(k * Math.PI) * R * 0.25;
          drawDart(ctx, x, y, R, 2.2 - 1.2 * e, 0);
        } else drawDart(ctx, hx, hy, R, 1, Math.sin((now - f.t0) / 60) * Math.max(0, 1 - (now - f.t0 - 380) / 400) * 0.12);
      }
      // 점수 팝업
      popups.current = popups.current.filter((p) => now - p.t0 < 1400);
      for (const p of popups.current) {
        const k = (now - p.t0) / 1400;
        const [px, py] = P(p.x, p.y);
        ctx.globalAlpha = 1 - k * k;
        ctx.font = `900 ${Math.round(R * 0.16)}px system-ui, sans-serif`;
        ctx.textAlign = 'center';
        ctx.lineWidth = 5;
        ctx.strokeStyle = '#020617';
        ctx.strokeText(p.text, px, py - R * 0.12 - k * R * 0.25);
        ctx.fillStyle = p.color;
        ctx.fillText(p.text, px, py - R * 0.12 - k * R * 0.25);
        ctx.globalAlpha = 1;
      }
      // 조준점 (마우스가 있는 곳 그대로)
      if (playingRef.current && pointerIn.current && !busyRef.current) {
        const [px, py] = P(aim.current.x, aim.current.y);
        ctx.strokeStyle = 'rgba(250,250,250,0.95)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(px, py, R * 0.07, 0, Math.PI * 2);
        ctx.moveTo(px - R * 0.12, py);
        ctx.lineTo(px - R * 0.03, py);
        ctx.moveTo(px + R * 0.03, py);
        ctx.lineTo(px + R * 0.12, py);
        ctx.moveTo(px, py - R * 0.12);
        ctx.lineTo(px, py - R * 0.03);
        ctx.moveTo(px, py + R * 0.03);
        ctx.lineTo(px, py + R * 0.12);
        ctx.stroke();
        ctx.fillStyle = '#ef4444';
        ctx.beginPath();
        ctx.arc(px, py, 2.5, 0, Math.PI * 2);
        ctx.fill();
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, []);
  const playingRef = useRef(playing);
  playingRef.current = playing;
  const busyRef = useRef(busy);
  busyRef.current = busy;

  const land = useCallback((hit: DartHit) => {
    flights.current.push({ hit, t0: performance.now() });
    tone(520, 0.05, 'sine', 0.03);
    setTimeout(() => {
      const big = hit.score >= 50 || hit.label.startsWith('T');
      tone(hit.score === 0 ? 140 : big ? 880 : 300, big ? 0.18 : 0.07, hit.score === 0 ? 'sawtooth' : 'square', 0.05);
      popups.current.push({
        text: hit.label === 'MISS' ? 'MISS' : hit.label === 'BULL' ? 'BULL! 50' : hit.label === '25' ? '25' : `${hit.label} · ${hit.score}`,
        x: hit.x,
        y: hit.y,
        t0: performance.now(),
        color: hit.score === 0 ? '#94a3b8' : big ? '#fde047' : '#f8fafc',
      });
    }, 380);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const finish = useCallback(
    (all: DartHit[], reward: number, ticketsByMember?: Record<string, any>) => {
      const total = all.reduce((a, b) => a + b.score, 0);
      setTimeout(() => {
        setResult({ total, reward });
        if (reward > 0) [523, 659, 784, 1047].forEach((f, i) => setTimeout(() => tone(f, 0.15, 'triangle', 0.06), i * 110));
        if (!sandboxMode && ticketsByMember)
          onPlayedRef.current?.({
            won: reward > 0,
            winRecord: null,
            ticketsByMember,
            message: reward > 0 ? `🎯 다트 ${total}점! 가챠권 +${reward}장` : `🎯 다트 ${total}점`,
          });
        loadDaily();
      }, 700);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sandboxMode, loadDaily]
  );

  const start = async () => {
    if (busy || suspended) return;
    setMsg('');
    setResult(null);
    setHits([]);
    flights.current = [];
    if (sandboxMode) {
      spin.current = randSpin();
      clockBase.current = performance.now();
      setWind(randWind());
      setRoundId('sandbox');
      return;
    }
    if (!selectedMember) return setMsg('위에서 멤버를 먼저 선택해 주세요.');
    setBusy(true);
    try {
      const p0 = performance.now();
      const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'start', member: selectedMember, ...creds() }) });
      const d = await r.json().catch(() => ({}));
      if (!d?.success) return setMsg(d?.message || '시작하지 못했어요.');
      // 서버 시계에 맞춤: 응답 도착 시점의 판 경과 ≈ (서버 now - t0) + 왕복/2
      const p1 = performance.now();
      if (d.spin && typeof d.t0 === 'number') {
        spin.current = d.spin;
        clockBase.current = p1 - ((Number(d.now) || d.t0) - d.t0 + (p1 - p0) / 2);
      }
      setWind(d.wind || null);
      setRoundId(d.roundId);
      const prev: DartHit[] = d.throws || [];
      setHits(prev);
      flights.current = prev.map((h) => ({ hit: h, t0: 0 }));
      if (d.dailyQuota) setDaily(d.dailyQuota);
      if (d.ticketsByMember) onPlayedRef.current?.({ won: false, winRecord: null, ticketsByMember: d.ticketsByMember, message: '🎯 다트 시작! 3발을 던져 보세요.' });
    } catch {
      setMsg('네트워크 오류');
    } finally {
      setBusy(false);
    }
  };

  const throwDart = async () => {
    if (!playingRef.current || busyRef.current) return;
    const a = { ...aim.current };
    const t = elapsed();
    if (sandboxMode) {
      const lx0 = a.x + (wind?.wx || 0);
      const ly0 = a.y + (wind?.wy || 0);
      const { lx, ly } = toLocal(spin.current, t, lx0, ly0);
      const hit: DartHit = { x: lx0, y: ly0, lx, ly, t, ...scoreAt(lx, ly) };
      const all = [...hitsRef.current, hit];
      setHits(all);
      land(hit);
      if (all.length === 3) {
        setWind(null);
        finish(all, rewardOf(all.reduce((s, h) => s + h.score, 0)));
      } else {
        setWind(randWind());
      }
      return;
    }
    setBusy(true);
    busyRef.current = true;
    try {
      const r = await fetch(API, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'throw', member: selectedMember, roundId, x: a.x, y: a.y, t: Math.round(t), ...creds() }),
      });
      const d = await r.json().catch(() => ({}));
      if (!d?.success) {
        setMsg(d?.message || '던지지 못했어요.');
        if (/만료/.test(d?.message || '')) setRoundId(null);
        return;
      }
      const all = [...hitsRef.current, d.hit as DartHit];
      setHits(all);
      land(d.hit);
      if (d.done) {
        setWind(null);
        finish(all, d.reward || 0, d.ticketsByMember);
      } else if (d.wind) {
        setWind(d.wind);
      }
    } catch {
      setMsg('네트워크 오류 — 다시 던져 주세요.');
    } finally {
      setBusy(false);
    }
  };

  // 🎬 리플레이
  useEffect(() => {
    if (!replay) return;
    setResult(null);
    setHits([]);
    flights.current = [];
    const timers: ReturnType<typeof setTimeout>[] = [];
    if (replay.spin) spin.current = replay.spin;
    replay.throws.forEach((h, i) => {
      // 던지기 0.9초 전 판 모습부터 보여 준 뒤 그 순간에 꽂힘
      timers.push(setTimeout(() => (clockBase.current = performance.now() - Math.max(0, (h.t || 0) - 900)), 700 + i * 1300 - 900));
      timers.push(
        setTimeout(() => {
          setHits((l) => [...l, h]);
          land(h);
        }, 700 + i * 1300)
      );
    });
    const total = replay.throws.reduce((a, b) => a + b.score, 0);
    timers.push(setTimeout(() => setResult({ total, reward: rewardOf(total) }), 700 + replay.throws.length * 1300 + 300));
    return () => timers.forEach(clearTimeout);
  }, [replay, land]);

  // ── 입력 ──
  const toBoard = (e: React.PointerEvent) => {
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const { cx, cy, R } = geo.current;
    return { x: (e.clientX - rect.left - cx) / R, y: (cy - (e.clientY - rect.top)) / R };
  };
  const onMove = (e: React.PointerEvent) => {
    if (isReplay) return;
    pointerIn.current = e.pointerType === 'mouse';
    aim.current = toBoard(e);
  };
  // 누른(탭한) 자리에 바로 던진다
  const onDown = (e: React.PointerEvent) => {
    if (isReplay || !playingRef.current) return;
    aim.current = toBoard(e);
    throwDart();
  };

  const total = hits.reduce((a, b) => a + b.score, 0);
  const left = daily ? Math.max(0, daily.limit - daily.used) : null;
  const canStart = !playing && !busy && !suspended && !isReplay && (sandboxMode || (selectedMember && selectedMemberTickets >= 1 && left !== 0));

  return (
    <div ref={wrapRef} className="relative w-full h-full overflow-hidden select-none touch-none">
      <canvas
        ref={canvasRef}
        className={`absolute inset-0 ${playing ? 'cursor-none' : ''}`}
        onPointerMove={onMove}
        onPointerDown={onDown}
        onPointerLeave={() => (pointerIn.current = false)}
      />
      {corner}
      {/* 위: 3발 · 합계 */}
      <div className="absolute top-1.5 inset-x-0 flex justify-center pointer-events-none z-20 px-2">
        <div className="flex items-center gap-1 rounded-2xl bg-slate-950/85 border border-amber-400/50 px-2 py-1 shadow-lg">
          <span className="hidden sm:inline text-[11px] font-black text-amber-200 mr-1">🎯 카운트업</span>
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className={`min-w-[38px] text-center px-1.5 py-0.5 rounded-lg text-[12px] font-black tabular-nums ${hits[i] ? (hits[i].score >= 50 || hits[i].label.startsWith('T') ? 'bg-amber-400 text-slate-950' : hits[i].score === 0 ? 'bg-slate-700 text-slate-400' : 'bg-slate-700 text-white') : 'bg-slate-800/80 text-slate-500'}`}
            >
              {hits[i] ? hits[i].label : `${i + 1}발`}
            </span>
          ))}
          <span className="ml-1 text-lg font-black text-white tabular-nums">{total}</span>
          <span className="text-[10px] text-slate-400 font-bold">점</span>
        </div>
      </div>
      {/* 상단 중앙: 바람 방향·세기 HUD (항상 시야에 보이도록) */}
      {playing && wind && (() => {
        const mag = Math.hypot(wind.wx, wind.wy);
        const deg = (Math.atan2(wind.wx, wind.wy) * 180) / Math.PI;
        const speed = (mag * 10).toFixed(1);
        const dirs = ['북풍 ↑', '북동풍 ↗', '동풍 →', '남동풍 ↘', '남풍 ↓', '남서풍 ↙', '서풍 ←', '북서풍 ↖'];
        const dirLabel = dirs[Math.round((((deg % 360) + 360) % 360) / 45) % 8];
        const lvl = mag >= 0.13 ? { text: '강풍', cls: 'text-rose-200 border-rose-400/60 bg-rose-950/80' } : mag >= 0.095 ? { text: '보통', cls: 'text-amber-200 border-amber-400/60 bg-amber-950/80' } : { text: '약풍', cls: 'text-cyan-200 border-cyan-400/60 bg-slate-950/90' };
        return (
          <div className="absolute top-12 inset-x-0 flex justify-center z-30 pointer-events-none px-2">
            <div className={`rounded-full border px-3 py-1 shadow-lg flex items-center gap-2 backdrop-blur-md ${lvl.cls}`}>
              <div className="w-6 h-6 rounded-full bg-slate-900/90 border border-white/20 flex items-center justify-center shrink-0">
                <svg viewBox="0 0 24 24" className="w-4 h-4 text-current" style={{ transform: `rotate(${deg}deg)` }} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M12 19V5" />
                  <path d="M5 12l7-7 7 7" />
                </svg>
              </div>
              <span className="text-[11px] font-black">🌬️ {dirLabel} · {lvl.text}</span>
              <span className="text-[11px] font-mono font-bold text-white">풍속 {speed}</span>
            </div>
          </div>
        );
      })()}
      {/* 오른쪽: 보상표 */}
      <div className="hidden sm:block absolute top-14 right-2 z-20 pointer-events-none rounded-xl bg-slate-950/80 border border-slate-700 px-2 py-1.5 text-[10px] font-bold text-slate-300 space-y-0.5">
        <div className="text-amber-200 font-black">🎁 3발 합계 보상</div>
        {TIERS.map(([th, rw]) => (
          <div key={th} className={`flex justify-between gap-3 ${result && result.total >= th && rewardOf(result.total) === rw ? 'text-amber-300' : ''}`}>
            <span>{th}점↑</span>
            <span>🎟️ {rw}장</span>
          </div>
        ))}
        {!sandboxMode && daily && <div className="pt-0.5 text-slate-400">오늘 {daily.used}/{daily.limit}판</div>}
      </div>
      {/* 아래: 시작 · 안내 */}
      <div className="absolute bottom-2 inset-x-0 flex flex-col items-center gap-1.5 z-20 pointer-events-none px-3">
        {msg && <div className="px-3 py-1 rounded-lg bg-rose-950/90 border border-rose-500/60 text-rose-100 text-[11px] font-bold">{msg}</div>}
        {playing ? (
          <div className="px-3 py-1 rounded-full bg-slate-950/80 text-[11px] text-slate-200 font-bold">
            {busy ? '🎯 …' : `돌아가는 판을 노려 클릭(탭)하면 그 자리로 던져요 · ${3 - hits.length}발 남음`}
          </div>
        ) : !isReplay && !result ? (
          <button
            type="button"
            disabled={!canStart}
            onClick={start}
            className="pointer-events-auto px-4 py-2 rounded-2xl bg-gradient-to-r from-amber-400 to-orange-500 text-slate-950 text-sm font-black shadow-lg cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {suspended ? '점검 중' : sandboxMode ? '🎯 연습 시작 (무료)' : left === 0 ? '오늘 5판을 모두 했어요' : `🎯 시작 · 가챠권 1장 (3발)`}
          </button>
        ) : null}
      </div>
      {result && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/40 pointer-events-none">
          <div className="pointer-events-auto rounded-2xl bg-slate-900/95 border border-amber-400/70 px-6 py-4 text-center shadow-2xl">
            <div className="text-3xl">{result.reward >= 5 ? '🏆' : result.reward > 0 ? '🎉' : '🎯'}</div>
            <div className="text-2xl font-black text-white tabular-nums">{result.total}점</div>
            <div className={`text-sm font-black mt-0.5 ${result.reward > 0 ? 'text-amber-300' : 'text-slate-400'}`}>
              {result.reward > 0 ? `가챠권 +${result.reward}장${sandboxMode ? ' (연습)' : ''}` : '70점부터 보상! 다음엔 가운데를 노려봐요'}
            </div>
            {!isReplay && (
              <button
                type="button"
                onClick={() => {
                  setResult(null);
                  setHits([]);
                  setRoundId(null);
                  flights.current = [];
                }}
                className="mt-3 px-4 py-1.5 rounded-xl bg-amber-400 text-slate-950 text-xs font-black cursor-pointer"
              >
                확인
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function DartsRules() {
  return (
    <div className="text-[11px] sm:text-xs text-slate-300 leading-relaxed space-y-1">
      <p>
        <strong className="text-amber-300">🎯 다트 카운트업 규칙</strong> · 가챠권 1장 = 다트 3발 (하루 5판). 3발 점수를 더해 <strong className="text-white">30점↑ 1장 · 40점↑ 2장 · 50점↑ 3장 · 60점↑ 5장 · 70점↑ 7장 · 100점↑ 10장</strong>의 가챠권을 받아요.
      </p>
      <p>
        다트판은 제자리에서 시계방향으로 돌고, 매 발마다 <strong className="text-cyan-300">바람(방향·세기)</strong>이 불어요! 다트가 바람 방향으로 밀려 꽂히므로 바람 반대쪽으로 살짝 보정해서 던지세요. 안쪽 좁은 링은 <strong className="text-white">트리플(×3)</strong>, 바깥 링은 <strong className="text-white">더블(×2)</strong>, 가운데 빨간 불은 <strong className="text-white">50점</strong>, 초록 링은 25점.
      </p>
    </div>
  );
}

// ───────── 그리기 ─────────
function drawRoom(ctx: CanvasRenderingContext2D, w: number, h: number, cx: number, cy: number, R: number) {
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#1c1917');
  bg.addColorStop(1, '#0c0a09');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  // 나무 벽 판자
  ctx.globalAlpha = 0.18;
  for (let x = 0; x < w; x += 46) {
    ctx.fillStyle = (x / 46) % 2 ? '#78350f' : '#92400e';
    ctx.fillRect(x, 0, 44, h * 0.82);
  }
  ctx.globalAlpha = 1;
  // 바닥 + 오키(던지는 선)
  ctx.fillStyle = '#1f1310';
  ctx.fillRect(0, h * 0.82, w, h * 0.18);
  ctx.fillStyle = '#facc15';
  ctx.fillRect(w * 0.2, h * 0.93, w * 0.6, 4);
  // 스포트라이트
  const sp = ctx.createRadialGradient(cx, cy, R * 0.2, cx, cy, R * 2.1);
  sp.addColorStop(0, 'rgba(255,237,213,0.30)');
  sp.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = sp;
  ctx.fillRect(0, 0, w, h);
  // 서라운드(보드 뒤 고무판)
  ctx.fillStyle = '#111827';
  ctx.beginPath();
  ctx.arc(cx, cy, R * 1.42, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#374151';
  ctx.lineWidth = 3;
  ctx.stroke();
}

function drawBoard(ctx: CanvasRenderingContext2D, bx: number, by: number, R: number, th: number) {
  ctx.save();
  ctx.translate(bx, by);
  ctx.rotate(th);
  const cx = 0, cy = 0;
  const ring = (r0: number, r1: number, i: number, colA: string, colB: string) => {
    const a0 = ((-90 - 9 + i * 18) * Math.PI) / 180, a1 = a0 + (18 * Math.PI) / 180;
    ctx.beginPath();
    ctx.arc(cx, cy, r1 * R, a0, a1);
    ctx.arc(cx, cy, r0 * R, a1, a0, true);
    ctx.closePath();
    ctx.fillStyle = i % 2 === 0 ? colA : colB;
    ctx.fill();
  };
  // 숫자 링 바탕
  ctx.fillStyle = '#0a0a0a';
  ctx.beginPath();
  ctx.arc(cx, cy, R * 1.28, 0, Math.PI * 2);
  ctx.fill();
  const k = (mm: number) => mm / 170;
  for (let i = 0; i < 20; i++) {
    ring(k(15.9), k(99), i, '#1c1917', '#f5e9c8');
    ring(k(99), k(107), i, '#dc2626', '#16a34a');
    ring(k(107), k(162), i, '#1c1917', '#f5e9c8');
    ring(k(162), 1, i, '#dc2626', '#16a34a');
  }
  // 와이어
  ctx.strokeStyle = 'rgba(203,213,225,0.55)';
  ctx.lineWidth = 1;
  for (const mm of [15.9, 99, 107, 162, 170]) {
    ctx.beginPath();
    ctx.arc(cx, cy, k(mm) * R, 0, Math.PI * 2);
    ctx.stroke();
  }
  for (let i = 0; i < 20; i++) {
    const a = ((-90 - 9 + i * 18) * Math.PI) / 180;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * k(15.9) * R, cy + Math.sin(a) * k(15.9) * R);
    ctx.lineTo(cx + Math.cos(a) * R, cy + Math.sin(a) * R);
    ctx.stroke();
  }
  // 불
  ctx.fillStyle = '#16a34a';
  ctx.beginPath();
  ctx.arc(cx, cy, k(15.9) * R, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#dc2626';
  ctx.beginPath();
  ctx.arc(cx, cy, k(6.35) * R, 0, Math.PI * 2);
  ctx.fill();
  // 숫자
  ctx.fillStyle = '#f8fafc';
  ctx.font = `900 ${Math.max(10, Math.round(R * 0.13))}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let i = 0; i < 20; i++) {
    const a = ((-90 + i * 18) * Math.PI) / 180;
    ctx.fillText(String(SEG[i]), cx + Math.cos(a) * R * 1.14, cy + Math.sin(a) * R * 1.14);
  }
  ctx.textBaseline = 'alphabetic';
  ctx.restore();
}

function drawDart(ctx: CanvasRenderingContext2D, x: number, y: number, R: number, scale: number, wobble: number) {
  const s = R * 0.0045 * scale;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(0.5 + wobble);
  // 그림자
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(6 * s, 4 * s, 4 * s, 2 * s, 0, 0, Math.PI * 2);
  ctx.fill();
  // 팁 → 배럴 → 샤프트 → 플라이트 (꽂힌 점에서 오른쪽 아래로 뻗음)
  ctx.strokeStyle = '#e5e7eb';
  ctx.lineWidth = 1.4 * s;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(8 * s, 0);
  ctx.stroke();
  ctx.fillStyle = '#94a3b8';
  ctx.fillRect(8 * s, -2.2 * s, 14 * s, 4.4 * s);
  ctx.fillStyle = '#475569';
  for (let i = 0; i < 4; i++) ctx.fillRect((10 + i * 3) * s, -2.2 * s, 1 * s, 4.4 * s);
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(22 * s, -1 * s, 10 * s, 2 * s);
  ctx.fillStyle = '#f43f5e';
  ctx.beginPath();
  ctx.moveTo(28 * s, 0);
  ctx.lineTo(40 * s, -7 * s);
  ctx.lineTo(42 * s, 0);
  ctx.lineTo(40 * s, 7 * s);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}
