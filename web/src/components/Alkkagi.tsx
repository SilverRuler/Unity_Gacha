import { useCallback, useEffect, useRef, useState } from 'react';
import { sfx } from '../lib/sfx';

/**
 * ⚫ 장기 알까기 — 1:1 컴퓨터 대전 (2026-12-08)
 *  내 말(楚, 초록)을 뒤로 당겼다 놓아 튕겨서 컴퓨터 말(漢, 빨강)을 판 밖으로 떨어뜨린다.
 *  가챠권 1장 = 한 판 (하루 5판) · 이기면 2장(내 말 5개 이상 남기면 3장) · 비기면 1장 돌려받기
 *  물리는 브라우저에서 돌고, 결과를 /api/arcade/alkkagi 로 보고한다.
 */
type Ctx = { member: string; clientId: string; getAdminCreds: () => { adminId: string; adminPw: string } };
type P = { id: number; side: 0 | 1; ch: string; r: number; x: number; y: number; vx: number; vy: number; out: boolean; fall: number };

const W = 360, H = 400;
const FRICTION = 300; // 감속 (단위/s²)
const MAXV = 980;
const PULL = 130;
const MAX_TURNS = 20; // 각자 20번까지 — 넘으면 남은 말 수로

function initial(): P[] {
  const row = (side: 0 | 1) => {
    const y1 = side === 0 ? H - 42 : 42, y2 = side === 0 ? H - 100 : 100;
    const han = side === 1;
    return [
      { ch: han ? '俥' : '車', r: 19, x: 40, y: y1 },
      { ch: han ? '傌' : '馬', r: 18, x: 110, y: y1 },
      { ch: han ? '漢' : '楚', r: 23, x: 180, y: y1 },
      { ch: han ? '傌' : '馬', r: 18, x: 250, y: y1 },
      { ch: han ? '俥' : '車', r: 19, x: 320, y: y1 },
      { ch: '包', r: 18, x: 80, y: y2 },
      { ch: han ? '兵' : '卒', r: 15, x: 180, y: y2 },
      { ch: '包', r: 18, x: 280, y: y2 },
    ].map((p) => ({ ...p, side }));
  };
  return [...row(0), ...row(1)].map((p, i) => ({ ...p, id: i, vx: 0, vy: 0, out: false, fall: 0 })) as P[];
}

/** 한 스텝 (제자리에서 바꿈) · 판 밖으로 나간 말은 out */
function step(ps: P[], dt: number, onHit?: (v: number) => void, onFall?: () => void) {
  for (const p of ps) {
    if (p.out) continue;
    const sp = Math.hypot(p.vx, p.vy);
    if (sp > 0) {
      const ns = Math.max(0, sp - FRICTION * dt);
      p.vx *= ns / sp;
      p.vy *= ns / sp;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
  }
  for (let i = 0; i < ps.length; i++) {
    const a = ps[i];
    if (a.out) continue;
    for (let j = i + 1; j < ps.length; j++) {
      const b = ps[j];
      if (b.out) continue;
      const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy), md = a.r + b.r;
      if (d >= md || d < 1e-6) continue;
      const nx = dx / d, ny = dy / d;
      const ma = a.r * a.r, mb = b.r * b.r;
      const ov = md - d;
      a.x -= nx * ov * (mb / (ma + mb));
      a.y -= ny * ov * (mb / (ma + mb));
      b.x += nx * ov * (ma / (ma + mb));
      b.y += ny * ov * (ma / (ma + mb));
      const rv = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
      if (rv > 0) continue;
      if (onHit && rv < -40) onHit(Math.min(1, -rv / 700));
      const jimp = (-(1 + 0.88) * rv) / (1 / ma + 1 / mb);
      a.vx -= (jimp / ma) * nx;
      a.vy -= (jimp / ma) * ny;
      b.vx += (jimp / mb) * nx;
      b.vy += (jimp / mb) * ny;
    }
  }
  for (const p of ps) if (!p.out && (p.x < 0 || p.x > W || p.y < 0 || p.y > H)) (p.out = true), (p.fall = 1), onFall?.();
}
const moving = (ps: P[]) => ps.some((p) => !p.out && Math.hypot(p.vx, p.vy) > 3);
const alive = (ps: P[], side: 0 | 1) => ps.filter((p) => !p.out && p.side === side).length;

/** 컴퓨터: 후보 샷을 미리 굴려 보고 가장 좋은 걸 고른다 (조준 오차를 넣어 이길 수 있게) */
function aiShot(ps: P[]): { id: number; vx: number; vy: number } | null {
  const mine = ps.filter((p) => !p.out && p.side === 1);
  const opp = ps.filter((p) => !p.out && p.side === 0);
  if (!mine.length || !opp.length) return null;
  let best: { id: number; vx: number; vy: number } | null = null, bestS = -Infinity;
  for (const m of mine)
    for (const o of opp) {
      const base = Math.atan2(o.y - m.y, o.x - m.x);
      for (const da of [-0.05, 0, 0.05])
        for (const pw of [0.6, 0.8, 1]) {
          const a = base + da;
          const vx = Math.cos(a) * MAXV * pw, vy = Math.sin(a) * MAXV * pw;
          const sim = ps.map((p) => ({ ...p }));
          const sm = sim.find((p) => p.id === m.id)!;
          sm.vx = vx;
          sm.vy = vy;
          for (let k = 0; k < 500 && moving(sim); k++) step(sim, 1 / 90);
          const s = (opp.length - alive(sim, 0)) * 10 - (mine.length - alive(sim, 1)) * 12 + Math.random() * 1.5;
          if (s > bestS) (bestS = s), (best = { id: m.id, vx, vy });
        }
    }
  if (!best) return null;
  const err = (Math.random() + Math.random() - 1) * 0.1; // 조준 오차 (약 ±6°)
  const c = Math.cos(err), s = Math.sin(err);
  return { id: best.id, vx: best.vx * c - best.vy * s, vy: best.vx * s + best.vy * c };
}

function drawBoard(g: CanvasRenderingContext2D) {
  g.fillStyle = '#e8c27e';
  g.fillRect(0, 0, W, H);
  g.strokeStyle = '#7c4a1e';
  g.lineWidth = 1.2;
  const x0 = 20, y0 = 20, cw = (W - 40) / 8, ch = (H - 40) / 9;
  for (let i = 0; i <= 8; i++) {
    g.beginPath();
    g.moveTo(x0 + i * cw, y0);
    g.lineTo(x0 + i * cw, H - y0);
    g.stroke();
  }
  for (let j = 0; j <= 9; j++) {
    g.beginPath();
    g.moveTo(x0, y0 + j * ch);
    g.lineTo(W - x0, y0 + j * ch);
    g.stroke();
  }
  // 궁성 X
  for (const top of [0, 7]) {
    g.beginPath();
    g.moveTo(x0 + 3 * cw, y0 + top * ch);
    g.lineTo(x0 + 5 * cw, y0 + (top + 2) * ch);
    g.moveTo(x0 + 5 * cw, y0 + top * ch);
    g.lineTo(x0 + 3 * cw, y0 + (top + 2) * ch);
    g.stroke();
  }
  g.strokeStyle = '#5b3412';
  g.lineWidth = 4;
  g.strokeRect(2, 2, W - 4, H - 4);
}

function drawPiece(g: CanvasRenderingContext2D, p: P, sel: boolean) {
  const s = p.out ? Math.max(0, p.fall) : 1;
  if (s <= 0) return;
  g.save();
  g.translate(p.x, p.y);
  g.scale(s, s);
  g.globalAlpha = s;
  const r = p.r;
  g.beginPath();
  for (let i = 0; i < 8; i++) {
    const a = Math.PI / 8 + (i * Math.PI) / 4;
    g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  g.closePath();
  g.shadowColor = 'rgba(0,0,0,0.45)';
  g.shadowBlur = 5;
  g.shadowOffsetY = 2;
  g.fillStyle = '#fbf3df';
  g.fill();
  g.shadowColor = 'transparent';
  g.lineWidth = sel ? 3.5 : 2;
  g.strokeStyle = sel ? '#f59e0b' : p.side === 0 ? '#15803d' : '#b91c1c';
  g.stroke();
  g.fillStyle = p.side === 0 ? '#15803d' : '#b91c1c';
  g.font = `900 ${Math.round(r * 1.05)}px serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(p.ch, 0, 1);
  g.restore();
}

export function AlkkagiGame({ ctx, onClose, Shell, AdminBox }: { ctx: Ctx; onClose: () => void; Shell: any; AdminBox: any }) {
  const cvRef = useRef<HTMLCanvasElement | null>(null);
  const psRef = useRef<P[]>(initial());
  const [turn, setTurn] = useState<0 | 1>(0);
  const turnRef = useRef<0 | 1>(0);
  const [phase, setPhase] = useState<'idle' | 'play' | 'over'>('idle');
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const [counts, setCounts] = useState<[number, number]>([8, 8]);
  const [shots, setShots] = useState<[number, number]>([0, 0]);
  const shotsRef = useRef<[number, number]>([0, 0]);
  const [result, setResult] = useState<{ r: 'win' | 'lose' | 'draw'; reward: number | null } | null>(null);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState<{ used: number; limit: number } | null>(null);
  const runId = useRef<string>('');
  const drag = useRef<{ id: number; x: number; y: number } | null>(null);
  const flying = useRef(false);
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;

  const post = useCallback(async (body: Record<string, unknown>) => {
    const c = ctxRef.current;
    const r = await fetch('/api/arcade/alkkagi', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, member: c.member, cid: c.clientId, ...c.getAdminCreds() }) }).catch(() => null);
    if (!r) return { ok: false, data: { message: '네트워크 오류' } as any };
    return { ok: r.ok, data: (await r.json().catch(() => ({}))) as any };
  }, []);
  const load = useCallback(async () => {
    if (!ctxRef.current.member) return;
    const d = await fetch(`/api/arcade/alkkagi?member=${encodeURIComponent(ctxRef.current.member)}&_t=${Date.now()}`, { cache: 'no-store' })
      .then((r) => r.json())
      .catch(() => null);
    if (d?.success) setInfo({ used: d.used, limit: d.limit });
  }, []);
  useEffect(() => {
    load();
    const h = () => load();
    window.addEventListener('aial-quota-reset', h);
    return () => window.removeEventListener('aial-quota-reset', h);
  }, [load, ctx.member]);

  const finish = useCallback(
    async (r: 'win' | 'lose' | 'draw') => {
      setPhase('over');
      setResult({ r, reward: null });
      setTimeout(() => (r === 'win' ? (alive(psRef.current, 0) >= 5 ? sfx.bigwin : sfx.win)() : r === 'draw' ? sfx.draw() : sfx.lose()), 300);
      const ps = psRef.current;
      const { data } = await post({ action: 'finish', id: runId.current, result: r, myLeft: alive(ps, 0), oppLeft: alive(ps, 1), shots: shotsRef.current[0] });
      setResult({ r: data?.success ? data.result : r, reward: data?.success ? data.reward : 0 });
      if (data?.success && data.reward > 0) setTimeout(() => sfx.coin(), 700);
      if (!data?.success && data?.message) setMsg(data.message);
      setTimeout(load, 300);
    },
    [post, load]
  );

  // 렌더 + 물리 루프
  useEffect(() => {
    let raf = 0, last = performance.now(), acc = 0;
    const loop = (t: number) => {
      raf = requestAnimationFrame(loop);
      const cv = cvRef.current;
      if (!cv) return;
      const dt = Math.min(0.05, (t - last) / 1000);
      last = t;
      const ps = psRef.current;
      if (flying.current) {
        acc += dt;
        while (acc > 1 / 120) {
          step(ps, 1 / 120, sfx.clack, sfx.fall);
          acc -= 1 / 120;
        }
        for (const p of ps) if (p.out && p.fall > 0) p.fall = Math.max(0, p.fall - dt * 3);
        if (!moving(ps)) {
          flying.current = false;
          acc = 0;
          for (const p of ps) (p.vx = 0), (p.vy = 0);
          const c: [number, number] = [alive(ps, 0), alive(ps, 1)];
          setCounts(c);
          const who = turnRef.current;
          if (c[0] === 0 && c[1] === 0) finish(who === 0 ? 'lose' : 'win'); // 둘 다 떨어지면 친 쪽이 진다
          else if (c[0] === 0) finish('lose');
          else if (c[1] === 0) finish('win');
          else if (shotsRef.current[0] >= MAX_TURNS && shotsRef.current[1] >= MAX_TURNS) finish(c[0] > c[1] ? 'win' : c[0] < c[1] ? 'lose' : 'draw');
          else {
            const nt = (1 - who) as 0 | 1;
            turnRef.current = nt;
            setTurn(nt);
            if (nt === 0) sfx.turn();
            if (nt === 1)
              setTimeout(() => {
                if (phaseRef.current !== 'play') return;
                const s = aiShot(psRef.current);
                if (!s) return;
                const p = psRef.current.find((x) => x.id === s.id)!;
                p.vx = s.vx;
                p.vy = s.vy;
                sfx.flick(Math.min(1, Math.hypot(s.vx, s.vy) / MAXV));
                shotsRef.current = [shotsRef.current[0], shotsRef.current[1] + 1];
                setShots(shotsRef.current);
                flying.current = true;
              }, 700);
          }
        }
      } else for (const p of ps) if (p.out && p.fall > 0) p.fall = Math.max(0, p.fall - dt * 3);
      const g = cv.getContext('2d')!;
      const k = cv.width / W;
      g.setTransform(k, 0, 0, k, 0, 0);
      drawBoard(g);
      const d = drag.current;
      for (const p of ps) drawPiece(g, p, !!d && d.id === p.id);
      if (d) {
        const p = ps.find((x) => x.id === d.id)!;
        const dx = p.x - d.x, dy = p.y - d.y, len = Math.min(PULL, Math.hypot(dx, dy));
        if (len > 4) {
          const ux = dx / Math.hypot(dx, dy), uy = dy / Math.hypot(dx, dy);
          g.strokeStyle = 'rgba(245,158,11,0.9)';
          g.lineWidth = 3;
          g.setLineDash([8, 6]);
          g.beginPath();
          g.moveTo(p.x, p.y);
          g.lineTo(p.x + ux * len * 2.2, p.y + uy * len * 2.2);
          g.stroke();
          g.setLineDash([]);
          g.strokeStyle = 'rgba(15,23,42,0.6)';
          g.beginPath();
          g.moveTo(p.x, p.y);
          g.lineTo(p.x - ux * len, p.y - uy * len);
          g.stroke();
        }
      }
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [finish]);

  // 캔버스 크기
  useEffect(() => {
    const cv = cvRef.current;
    if (!cv) return;
    const fit = () => {
      const w = Math.min(cv.parentElement!.clientWidth, 420);
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      cv.style.width = `${w}px`;
      cv.style.height = `${(w * H) / W}px`;
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(((w * H) / W) * dpr);
    };
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);

  const toBoard = (e: React.PointerEvent) => {
    const r = cvRef.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  };
  const onDown = (e: React.PointerEvent) => {
    if (phase !== 'play' || turnRef.current !== 0 || flying.current) return;
    const q = toBoard(e);
    let best: P | null = null, bd = Infinity;
    for (const p of psRef.current) {
      if (p.out || p.side !== 0) continue;
      const d = Math.hypot(p.x - q.x, p.y - q.y);
      if (d < p.r + 14 && d < bd) (bd = d), (best = p);
    }
    if (!best) return;
    try {
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    } catch {}
    drag.current = { id: best.id, x: q.x, y: q.y };
  };
  const onMove = (e: React.PointerEvent) => {
    if (!drag.current) return;
    const q = toBoard(e);
    drag.current = { ...drag.current, x: q.x, y: q.y };
  };
  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    const p = psRef.current.find((x) => x.id === d.id)!;
    const dx = p.x - d.x, dy = p.y - d.y, dist = Math.hypot(dx, dy);
    if (dist < 12) return;
    const pw = Math.min(PULL, dist) / PULL;
    p.vx = (dx / dist) * MAXV * pw;
    p.vy = (dy / dist) * MAXV * pw;
    sfx.flick(pw);
    shotsRef.current = [shotsRef.current[0] + 1, shotsRef.current[1]];
    setShots(shotsRef.current);
    flying.current = true;
  };

  const start = async () => {
    if (busy) return;
    if (!ctx.member) return setMsg('위에서 멤버를 먼저 선택해 주세요.');
    setBusy(true);
    setMsg('');
    const { ok, data } = await post({ action: 'start' });
    setBusy(false);
    if (!ok || !data?.success) return setMsg(data?.message || '시작하지 못했어요.');
    setInfo((i) => ({ used: data.used, limit: data.limit ?? i?.limit ?? 5 }));
    runId.current = data.id;
    psRef.current = initial();
    shotsRef.current = [0, 0];
    setShots([0, 0]);
    setCounts([8, 8]);
    turnRef.current = 0;
    setTurn(0);
    setResult(null);
    setPhase('play');
    sfx.chip();
    [0.15, 0.25, 0.35, 0.45].forEach((a, i) => setTimeout(() => sfx.clack(0.35), (a + i * 0.02) * 1000));
  };
  const quit = () => {
    if (phase === 'play') {
      if (!confirm('지금 나가면 진 것으로 처리돼요. 나갈까요?')) return;
      finish('lose');
    }
    onClose();
  };
  const left = info ? Math.max(0, info.limit - info.used) : 0;

  return (
    <Shell title="⚫ 장기 알까기 · 1:1 컴퓨터 대전" accent="#b45309" onClose={quit}>
      <div className="flex items-center justify-between text-[12px] font-black mb-1.5 px-1">
        <span className="text-emerald-300">🙋 楚 {counts[0]}개</span>
        <span className={turn === 0 ? 'text-amber-300' : 'text-rose-300'}>
          {phase === 'play' ? (turn === 0 ? '👆 내 차례' : '🤖 컴퓨터 차례…') : phase === 'over' ? '경기 끝' : ''}
          {phase === 'play' && <span className="text-slate-400 font-bold"> · {Math.max(0, MAX_TURNS - shots[0])}번 남음</span>}
        </span>
        <span className="text-rose-300">🤖 漢 {counts[1]}개</span>
      </div>
      <div className="relative flex justify-center">
        <canvas ref={cvRef} className="rounded-lg touch-none select-none" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={() => (drag.current = null)} />
        {phase === 'idle' && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/45 rounded-lg">
            <div className="rounded-xl bg-slate-950/90 border border-amber-500/60 p-3 mx-3 text-center text-[12px] font-bold leading-relaxed">
              내 말(<b className="text-emerald-300">楚</b>)을 누른 채 <b className="text-amber-300">뒤로 당겼다 놓으면</b> 튕겨 나가요.
              <br />
              컴퓨터 말(<b className="text-rose-300">漢</b>)을 모두 판 밖으로 떨어뜨리면 승리!
              <br />
              이기면 <b className="text-amber-300">2장</b> (내 말 5개↑ 남기면 <b className="text-amber-300">3장</b>) · 비기면 1장 돌려받기
              <br />
              <span className="text-slate-400">각자 {MAX_TURNS}번까지 · 넘으면 남은 말 수로 · 둘 다 떨어지면 친 쪽이 패</span>
            </div>
          </div>
        )}
        {result && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/55 rounded-lg">
            <div className="rounded-2xl border-2 border-amber-400/70 bg-slate-950 px-6 py-4 text-center shadow-2xl">
              <div className={`text-3xl font-black ${result.r === 'win' ? 'text-amber-300' : result.r === 'draw' ? 'text-sky-200' : 'text-slate-300'}`}>
                {result.r === 'win' ? '🎉 승리!' : result.r === 'draw' ? '🤝 무승부' : '😢 패배'}
              </div>
              <div className="text-[12px] text-slate-400 font-bold mt-1">
                내 말 {counts[0]}개 · 컴퓨터 말 {counts[1]}개
              </div>
              <div className="mt-1 text-lg font-black">{result.reward === null ? '정산 중…' : result.reward > 0 ? <span className="text-amber-300">가챠권 +{result.reward}장</span> : <span className="text-slate-400">보상 없음</span>}</div>
            </div>
          </div>
        )}
      </div>
      {msg && <div className="mt-2 text-[12px] font-bold text-rose-300">{msg}</div>}
      {phase !== 'play' && (
        <button type="button" disabled={busy || (!!info && left <= 0)} onClick={start} className="mt-2 w-full rounded-xl bg-amber-600 py-2.5 font-black cursor-pointer hover:bg-amber-500 disabled:opacity-40">
          ⚫ {phase === 'over' ? '한 판 더' : '시작'} (가챠권 1장) · 오늘 남은 판 {left}/{info?.limit ?? 5}
        </button>
      )}
      <AdminBox kind="alkkagi" ctx={ctx} />
    </Shell>
  );
}
