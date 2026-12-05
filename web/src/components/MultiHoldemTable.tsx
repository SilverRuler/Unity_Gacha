import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { evaluate, type Card } from '@/lib/holdemEngine';
import {
  BB,
  BUYIN_MAX,
  BUYIN_MIN,
  SB,
  SEATS,
  TURN_MS,
  act as tAct,
  legalFor,
  leave as tLeave,
  newTable,
  setSitOut,
  sit as tSit,
  tick,
  topUp as tTopUp,
  viewFor,
  visibleBoard,
  type TAction,
  type TableState,
  type TableView,
} from '@/lib/holdemTable';

/**
 * 👥 멀티 텍사스 홀덤 (노리밋 · 6인 테이블) — 2026-12-05
 *  실전: /api/gacha/holdem-table — 사람끼리만, 칩은 얼티밋 홀덤과 같은 칩 (1초 폴링)
 *  연습실: 같은 엔진(lib/holdemTable)을 브라우저에서 돌리고 빈자리는 봇이 채운다.
 */
const API = '/api/gacha/holdem-table';
const BOTS = ['봇 철수', '봇 영희', '봇 민수'];

const SUIT: Record<string, string> = { s: '♠', h: '♥', d: '♦', c: '♣' };
const rk = (r: string) => (r === 'T' ? '10' : r);

function MiniCard({ c, back, glow, size = 'md' }: { c?: Card | null; back?: boolean; glow?: boolean; size?: 'sm' | 'md' }) {
  const cls = size === 'sm' ? 'w-6 h-9 sm:w-8 sm:h-11 text-[10px] sm:text-xs' : 'w-9 h-[52px] sm:w-12 sm:h-[68px] text-xs sm:text-base';
  if (back) return <div className={`${cls} rounded-md border border-white/70 shadow`} style={{ background: 'repeating-linear-gradient(45deg,#7f1d1d 0 4px,#b91c1c 4px 8px)' }} />;
  if (!c) return <div className={`${cls} rounded-md border border-dashed border-emerald-200/15`} />;
  const red = c[1] === 'h' || c[1] === 'd';
  return (
    <div className={`${cls} rounded-md bg-white border border-slate-300 shadow font-black flex flex-col items-center justify-center leading-none ${red ? 'text-rose-600' : 'text-slate-900'} ${glow ? 'ring-2 ring-amber-300 -translate-y-0.5' : ''}`}>
      <span>{rk(c[0])}</span>
      <span>{SUIT[c[1]]}</span>
    </div>
  );
}

// 화면 자리 (내 자리가 항상 아래 가운데) — 시계방향(왼쪽으로) 진행
const POS = [
  { x: 50, y: 83 },
  { x: 12, y: 66 },
  { x: 12, y: 28 },
  { x: 50, y: 17 },
  { x: 88, y: 28 },
  { x: 88, y: 66 },
];

// ── 연습실 봇 ──
function botAction(s: TableState, seat: number): TAction {
  const L = legalFor(s, seat)!;
  const h = s.hand!;
  const hole = h.players[seat].hole;
  const board = visibleBoard(h);
  const v = (r: string) => '23456789TJQKA'.indexOf(r) + 2;
  let str: number;
  if (!board.length) {
    const [a, b] = hole.map((c) => v(c[0])).sort((x, y) => y - x);
    str = a === b ? 0.55 + a / 30 : (a + b) / 30 + (hole[0][1] === hole[1][1] ? 0.06 : 0) + (a - b === 1 ? 0.04 : 0);
  } else {
    const e = evaluate([...hole, ...board]);
    str = e.cat >= 3 ? 0.92 : e.cat === 2 ? 0.78 : e.cat === 1 ? 0.55 : 0.25;
  }
  str += (Math.random() - 0.5) * 0.15;
  const pot = Object.values(h.players).reduce((a, p) => a + p.total, 0);
  const stack = s.seats[seat]!.stack;
  if (str > 0.72 && L.canRaise && Math.random() < 0.55) {
    const to = Math.min(L.maxRaiseTo, Math.max(L.minRaiseTo, h.currentBet + Math.round(pot * (0.5 + Math.random() * 0.5))));
    return { kind: 'raise', to };
  }
  if (L.canCheck) {
    if (str > 0.5 && L.canRaise && Math.random() < 0.25) return { kind: 'raise', to: Math.min(L.maxRaiseTo, Math.max(L.minRaiseTo, Math.round(pot * 0.5))) };
    return { kind: 'check' };
  }
  if (str > 0.45 || L.callAmt <= Math.max(BB, stack * 0.06) || (str > 0.3 && L.callAmt <= stack * 0.15)) return { kind: 'call' };
  return { kind: 'fold' };
}

interface Props {
  selectedMember: string;
  sandboxMode: boolean;
  suspended: boolean;
  playTone?: (freq: number, dur?: number, type?: OscillatorType, gain?: number) => void;
  corner?: ReactNode;
  /** 🎬 리플레이 (12-05): 서버가 기록한 관전자 화면 프레임을 시간 순서대로 재생 (조작 불가) */
  replayFrames?: { t: number; table: TableView }[] | null;
}

export function MultiHoldemTable({ selectedMember, sandboxMode, suspended: suspendedProp, playTone, corner, replayFrames }: Props) {
  const suspended = suspendedProp || !!replayFrames;
  const me = sandboxMode ? selectedMember || '테스터' : selectedMember;
  const [view, setView] = useState<TableView | null>(null);
  const [chips, setChips] = useState(0);
  const [offset, setOffset] = useState(0); // serverNow - Date.now()
  const [buyIn, setBuyIn] = useState(100);
  const [raiseTo, setRaiseTo] = useState(0);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [, force] = useState(0);
  const sb = useRef<{ s: TableState; botAt: number; chips: number } | null>(null);
  const tone = useCallback((f: number) => playTone?.(f, 0.07, 'triangle', 0.05), [playTone]);

  // ── 🎬 리플레이 ──
  useEffect(() => {
    if (!replayFrames?.length) return;
    const timers: number[] = [];
    let at = 0;
    replayFrames.forEach((f, i) => {
      // 생각하는 시간이 길었던 구간은 최대 2.5초로 줄여 보여준다
      if (i > 0) at += Math.min(2500, Math.max(250, f.t - replayFrames[i - 1].t));
      timers.push(window.setTimeout(() => setView(f.table), at));
    });
    return () => timers.forEach((t) => clearTimeout(t));
  }, [replayFrames]);

  // ── 연습실: 로컬 테이블 + 봇 ──
  useEffect(() => {
    if (replayFrames) return;
    if (!sandboxMode) return;
    const now = Date.now();
    const s = newTable('sandbox');
    BOTS.forEach((b, k) => tSit(s, b, [2, 3, 4][k], 100, now, true));
    sb.current = { s, botAt: 0, chips: 500 };
    setChips(500);
    setView(viewFor(s, me));
    const t = setInterval(() => {
      const box = sb.current!;
      const n = Date.now();
      for (const st of box.s.seats) if (st) st.lastSeen = n;
      const r = tick(box.s, n);
      box.chips += r.credits.filter((c) => c.member === me).reduce((a, c) => a + c.amount, 0);
      // 봇이 빈털터리로 나가면 잠시 뒤 다시 앉음
      BOTS.forEach((b, k) => {
        if (box.s.seats.some((x) => x?.member === b)) return;
        const free = [2, 3, 4, 1, 5, 0].find((i) => !box.s.seats[i]);
        if (free !== undefined && Math.random() < 0.05) tSit(box.s, b, free, 100, n, true);
        void k;
      });
      const h = box.s.hand;
      if (h && !h.ended && h.toAct >= 0 && box.s.seats[h.toAct]?.bot) {
        if (!box.botAt) box.botAt = n + 700 + Math.random() * 900;
        if (n >= box.botAt) {
          box.botAt = 0;
          const r2 = tAct(box.s, h.toAct, botAction(box.s, h.toAct), n);
          box.chips += r2.credits.filter((c) => c.member === me).reduce((a, c) => a + c.amount, 0);
        }
      } else box.botAt = 0;
      setChips(box.chips);
      setView(viewFor(box.s, me));
    }, 300);
    return () => clearInterval(t);
  }, [sandboxMode, me, replayFrames]);

  // ── 실전: 1초 폴링 ──
  const load = useCallback(async () => {
    try {
      const r = await fetch(`${API}?member=${encodeURIComponent(me || '')}&_t=${Date.now()}`, { cache: 'no-store' });
      const d = await r.json();
      if (d?.success) {
        setView(d.table);
        setChips(d.chips || 0);
        setOffset(d.serverNow - Date.now());
      }
    } catch {
      /* 다음에 */
    }
  }, [me]);
  useEffect(() => {
    if (replayFrames) return;
    if (sandboxMode) return;
    let stop = false;
    let t: ReturnType<typeof setTimeout>;
    const loop = async () => {
      await load();
      if (!stop) t = setTimeout(loop, document.hidden ? 4000 : 1000);
    };
    loop();
    return () => {
      stop = true;
      clearTimeout(t);
    };
  }, [sandboxMode, load, replayFrames]);

  // 남은 시간 표시용
  useEffect(() => {
    const t = setInterval(() => force((x) => x + 1), 250);
    return () => clearInterval(t);
  }, []);

  const send = useCallback(
    async (body: Record<string, unknown>) => {
      setMsg('');
      if (sandboxMode) {
        const box = sb.current!;
        const n = Date.now();
        const s = box.s;
        let err: string | null | undefined = null;
        if (body.action === 'sit') {
          const b = Number(body.buyIn);
          if (box.chips < b) err = '칩이 부족합니다.';
          else {
            err = tSit(s, me, Number(body.seat), b, n);
            if (!err) box.chips -= b;
          }
        } else if (body.action === 'leave') {
          const r = tLeave(s, me, n);
          err = r.error;
          box.chips += r.credits.filter((c) => c.member === me).reduce((a, c) => a + c.amount, 0);
        } else if (body.action === 'act') {
          const k = String(body.kind);
          const r = tAct(s, s.seats.findIndex((x) => x?.member === me), (k === 'raise' ? { kind: 'raise', to: Number(body.to) } : { kind: k }) as TAction, n);
          err = r.error;
          box.chips += r.credits.filter((c) => c.member === me).reduce((a, c) => a + c.amount, 0);
        } else if (body.action === 'sitout' || body.action === 'back') err = setSitOut(s, me, body.action === 'sitout', n);
        else if (body.action === 'topup') {
          const a = Number(body.amount);
          if (box.chips < a) err = '칩이 부족합니다.';
          else {
            err = tTopUp(s, me, a, n);
            if (!err) box.chips -= a;
          }
        }
        if (err) setMsg(err);
        setChips(box.chips);
        setView(viewFor(s, me));
        return;
      }
      if (!me) {
        setMsg('위에서 멤버를 먼저 선택하세요.');
        return;
      }
      setBusy(true);
      try {
        const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ member: me, ...body }) });
        const d = await r.json().catch(() => ({}));
        if (d?.table) setView(d.table);
        if (typeof d?.chips === 'number') setChips(d.chips);
        if (!d?.success) setMsg(d?.message || '요청에 실패했습니다.');
      } catch {
        setMsg('네트워크 오류입니다.');
      } finally {
        setBusy(false);
      }
    },
    [sandboxMode, me]
  );

  const v = view;
  const h = v?.hand || null;
  const mySeat = v?.mySeat ?? -1;
  const meSeat = mySeat >= 0 ? v!.seats[mySeat] : null;
  const myTurn = !!h && !h.ended && h.toAct === mySeat && mySeat >= 0;
  const L = myTurn ? v!.legal : null;
  const now = Date.now() + (sandboxMode ? 0 : offset);

  // 내 차례가 되면 레이즈 기본값 = 최소 레이즈 + 알림음
  const turnKey = myTurn ? `${h!.id}_${h!.street}_${h!.currentBet}` : '';
  useEffect(() => {
    if (!turnKey || !L) return;
    setRaiseTo(L.minRaiseTo);
    tone(880);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turnKey]);

  const res = h?.ended ? h.result : null;
  const winSeats = new Set(res?.winners.map((w) => w.seat) || []);
  const bestCards = useMemo(() => {
    const set = new Set<string>();
    if (res) for (const w of res.winners) for (const c of res.best[w.seat] || []) set.add(c);
    return set;
  }, [res]);
  const myHandName = useMemo(() => {
    const cs = meSeat?.cards;
    if (!cs || !h || meSeat?.folded) return '';
    if (h.board.length < 3) return cs[0][0] === cs[1][0] ? '포켓 페어' : '';
    return evaluate([...cs, ...h.board]).name;
  }, [meSeat?.cards, meSeat?.folded, h]);

  const disp = (seat: number) => (seat - (mySeat >= 0 ? mySeat : 0) + SEATS) % SEATS;
  const potTotal = h?.pot || 0;
  const presets = L
    ? [
        { k: '최소', to: L.minRaiseTo },
        { k: '½팟', to: (h!.currentBet || 0) + Math.round(potTotal / 2) },
        { k: '팟', to: (h!.currentBet || 0) + potTotal },
        { k: '올인', to: L.maxRaiseTo },
      ].map((p) => ({ ...p, to: Math.min(L.maxRaiseTo, Math.max(L.minRaiseTo, p.to)) }))
    : [];
  const canAct = !busy && !suspended;

  return (
    <div className="relative w-full h-full flex flex-col">
      {/* ── 테이블 ── */}
      <div className="relative flex-1 min-h-0 overflow-hidden" style={{ background: 'radial-gradient(ellipse at 50% 45%, #166534 0%, #14532d 50%, #052e16 100%)' }}>
        <div className="absolute inset-x-[7%] inset-y-[14%] rounded-[50%] border-[6px] border-amber-900/70 shadow-[inset_0_0_40px_rgba(0,0,0,.45)]" />
        {/* 가운데: 보드 · 팟 · 결과 */}
        <div className="absolute left-1/2 top-[49%] -translate-x-1/2 -translate-y-1/2 flex flex-col items-center gap-1.5">
          <div className="flex gap-1">
            {[0, 1, 2, 3, 4].map((i) => (
              <MiniCard key={i + (h?.board[i] || '')} c={h?.board[i] || null} glow={!!h?.board[i] && bestCards.has(h.board[i])} />
            ))}
          </div>
          {h ? (
            res ? (
              <div className="px-2.5 py-0.5 rounded-full bg-amber-400/90 text-slate-950 text-[11px] sm:text-xs font-black text-center">
                🏆 {res.winners.map((w) => `${w.member} +${w.amount}${w.hand ? ` (${w.hand})` : ''}`).join(' · ')}
              </div>
            ) : (
              <div className="px-2.5 py-0.5 rounded-full bg-black/40 text-amber-100 text-[11px] sm:text-xs font-black">팟 {potTotal}</div>
            )
          ) : (
            <div className="px-2.5 py-1 rounded-full bg-black/40 text-emerald-100 text-[11px] font-bold text-center">
              {(v?.seats.filter(Boolean).length || 0) < 2 ? '2명 이상 앉으면 시작해요' : '곧 다음 판이 시작돼요'}
            </div>
          )}
          {h && (
            <div className="text-[9px] text-emerald-100/60 font-mono">
              #{h.no} · 블라인드 {SB}/{BB}
            </div>
          )}
        </div>

        {/* 자리 */}
        {Array.from({ length: SEATS }, (_, seat) => {
          const st = v?.seats[seat] || null;
          const pos = POS[disp(seat)];
          const isTurn = !!h && !h.ended && h.toAct === seat;
          const left = isTurn ? Math.max(0, h!.deadline - now) : 0;
          const badge = h && !h.ended ? (h.button === seat ? 'D' : h.sbSeat === seat ? 'SB' : h.bbSeat === seat ? 'BB' : '') : h?.button === seat ? 'D' : '';
          return (
            <div key={seat} className="absolute -translate-x-1/2 -translate-y-1/2 z-10" style={{ left: `${pos.x}%`, top: `${pos.y}%` }}>
              {!st ? (
                mySeat < 0 ? (
                  <button
                    type="button"
                    disabled={!canAct || (!sandboxMode && !me)}
                    onClick={() => send({ action: 'sit', seat, buyIn })}
                    className="w-[74px] sm:w-24 h-12 rounded-xl border-2 border-dashed border-emerald-200/40 text-emerald-100/80 text-[11px] font-black hover:bg-emerald-400/10 disabled:opacity-40 cursor-pointer"
                  >
                    ＋ 앉기
                  </button>
                ) : (
                  <div className="w-[74px] sm:w-24 h-12 rounded-xl border border-dashed border-emerald-200/15" />
                )
              ) : (
                <div className={`relative w-[86px] sm:w-[118px] rounded-xl px-1.5 py-1 text-center border-2 transition-all ${isTurn ? 'border-amber-300 bg-slate-900/95 shadow-[0_0_16px_rgba(252,211,77,.5)]' : winSeats.has(seat) ? 'border-emerald-300 bg-emerald-950/90' : 'border-slate-600/70 bg-slate-950/85'} ${st.folded || st.sitOut ? 'opacity-55' : ''}`}>
                  {badge && <span className={`absolute -top-2 -right-2 w-5 h-5 rounded-full text-[9px] font-black flex items-center justify-center ${badge === 'D' ? 'bg-white text-slate-900' : 'bg-sky-500 text-white'}`}>{badge}</span>}
                  <div className="flex justify-center gap-0.5 -mt-4 mb-0.5 h-9 sm:h-11">
                    {st.inHand && !st.folded ? (st.cards ? st.cards.map((c) => <MiniCard key={c} c={c} size="sm" glow={bestCards.has(c)} />) : [0, 1].map((k) => <MiniCard key={k} back size="sm" />)) : null}
                  </div>
                  <div className={`text-[10px] sm:text-[11px] font-black truncate ${seat === mySeat ? 'text-amber-200' : 'text-white'}`}>
                    {st.bot ? '🤖 ' : ''}
                    {st.member}
                  </div>
                  <div className="text-[10px] sm:text-[11px] font-black text-emerald-300">🪙 {st.stack}</div>
                  <div className="text-[9px] sm:text-[10px] font-bold text-slate-300 h-3.5 truncate">
                    {st.sitOut ? '자리 비움' : st.leave ? '나가는 중' : res?.shown[seat] && res.handNames[seat] ? res.handNames[seat] : st.last || (st.inHand ? '' : '대기')}
                  </div>
                  {isTurn && <div className="absolute left-1 right-1 bottom-0.5 h-1 rounded-full bg-slate-700 overflow-hidden"><div className="h-full bg-amber-300" style={{ width: `${(left / TURN_MS) * 100}%` }} /></div>}
                  {st.bet > 0 && !res && (
                    <span className="absolute left-1/2 -translate-x-1/2 px-1.5 rounded-full bg-amber-400 text-slate-950 text-[10px] font-black" style={pos.y > 50 ? { top: '-1.9rem' } : { bottom: '-1.3rem' }}>
                      {st.bet}
                    </span>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {corner}
      </div>

      {/* ── 조작 바 ── */}
      <div className="shrink-0 px-3 py-2 bg-slate-950/95 border-t border-emerald-900/60 space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/40 text-amber-200 font-black">🪙 보유 칩 {chips}</span>
            {meSeat && <span className="px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-400/40 text-emerald-200 font-black">테이블 {meSeat.stack}</span>}
            {myHandName && <span className="text-amber-200 font-black">내 패: {myHandName}</span>}
          </div>
          {meSeat && !myTurn && (
            <div className="flex items-center gap-1">
              <button type="button" disabled={!canAct} onClick={() => send({ action: meSeat.sitOut ? 'back' : 'sitout' })} className="h-7 px-2 rounded-lg bg-slate-800 border border-slate-600 text-slate-200 font-black disabled:opacity-40 cursor-pointer">
                {meSeat.sitOut ? '복귀' : '자리 비움'}
              </button>
              {meSeat.stack < BUYIN_MAX && (!h || h.ended || !meSeat.inHand) && (
                <button type="button" disabled={!canAct || chips < 1} onClick={() => send({ action: 'topup', amount: Math.min(chips, BUYIN_MAX - meSeat.stack) })} className="h-7 px-2 rounded-lg bg-amber-500/20 border border-amber-400/50 text-amber-100 font-black disabled:opacity-40 cursor-pointer">
                  칩 채우기
                </button>
              )}
              <button type="button" disabled={!canAct} onClick={() => send({ action: 'leave' })} className="h-7 px-2 rounded-lg bg-rose-900/60 border border-rose-500/50 text-rose-100 font-black disabled:opacity-40 cursor-pointer">
                일어나기
              </button>
            </div>
          )}
        </div>

        {mySeat < 0 ? (
          <div className="flex flex-wrap items-center gap-2 text-[11px]">
            <span className="text-slate-400 font-bold">바이인</span>
            {[BUYIN_MIN, 100, BUYIN_MAX].map((b) => (
              <button key={b} type="button" onClick={() => setBuyIn(b)} className={`h-8 px-2.5 rounded-lg border font-black cursor-pointer ${buyIn === b ? 'bg-amber-400 text-slate-950 border-amber-200' : 'bg-slate-900 text-slate-300 border-slate-700'}`}>
                {b}
              </button>
            ))}
            <span className="text-slate-400">{!sandboxMode && !me ? '위에서 멤버를 선택하세요' : chips < buyIn ? `칩이 부족해요 (얼티밋 홀덤 탭에서 가챠권 → 칩)` : '빈 자리의 [＋ 앉기]를 누르세요'}</span>
          </div>
        ) : myTurn && L ? (
          <div className="space-y-1.5">
            <div className="flex gap-1.5">
              <ActBtn cls="bg-rose-700 border-rose-400" disabled={!canAct} onClick={() => send({ action: 'act', handId: h!.id, kind: 'fold' })}>폴드</ActBtn>
              <ActBtn cls="bg-slate-700 border-slate-400" disabled={!canAct} onClick={() => send({ action: 'act', handId: h!.id, kind: L.canCheck ? 'check' : 'call' })}>
                {L.canCheck ? '체크' : L.callAmt >= (meSeat?.stack || 0) ? `올인 콜 ${L.callAmt}` : `콜 ${L.callAmt}`}
              </ActBtn>
              {L.canRaise && (
                <ActBtn cls="bg-emerald-600 border-emerald-300" disabled={!canAct} onClick={() => send({ action: 'act', handId: h!.id, kind: 'raise', to: raiseTo })}>
                  {raiseTo >= L.maxRaiseTo ? '올인' : h!.currentBet > 0 ? '레이즈' : '벳'} {raiseTo}
                </ActBtn>
              )}
            </div>
            {L.canRaise && (
              <div className="flex items-center gap-1.5">
                <input type="range" min={L.minRaiseTo} max={L.maxRaiseTo} value={Math.min(L.maxRaiseTo, Math.max(L.minRaiseTo, raiseTo))} onChange={(e) => setRaiseTo(Number(e.target.value))} className="flex-1 accent-emerald-400" />
                {presets.map((p) => (
                  <button key={p.k} type="button" onClick={() => setRaiseTo(p.to)} className="h-6 px-1.5 rounded-md bg-slate-800 border border-slate-600 text-slate-200 text-[10px] font-black cursor-pointer">
                    {p.k}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="h-11 flex items-center justify-center text-[11px] text-slate-400 font-bold">
            {meSeat?.sitOut ? '자리 비움 중 — [복귀]를 누르면 다음 판부터 참여해요' : h && !h.ended ? (meSeat?.inHand ? `${v!.seats[h.toAct]?.member || ''}님 차례…` : '이번 판이 끝나면 참여해요') : '다음 판을 기다리는 중…'}
          </div>
        )}
        <div className="flex items-center justify-between gap-2 text-[10px]">
          <span className={`font-bold truncate ${msg ? 'text-amber-200' : 'text-slate-500'}`}>{msg || v?.log.slice(-1)[0]?.text || ''}</span>
        </div>
      </div>
    </div>
  );
}

function ActBtn({ children, onClick, disabled, cls }: { children: ReactNode; onClick: () => void; disabled?: boolean; cls: string }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} className={`flex-1 h-10 px-2 rounded-xl border text-white text-xs sm:text-sm font-black shadow-lg disabled:opacity-40 active:scale-95 transition-transform cursor-pointer ${cls}`}>
      {children}
    </button>
  );
}
