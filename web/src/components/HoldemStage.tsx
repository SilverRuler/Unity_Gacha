import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { LobbyBackButton } from '@/components/LobbyBackButton';
import type { GachaTicketBalance } from '@/types/gacha';
import {
  ANTE_CHOICES,
  BLIND_PAY,
  CHIPS_PER_TICKET,
  TRIPS_PAY,
  applyAction,
  boardCards,
  dealerCards,
  evaluate,
  initialStake,
  newDeck,
  playerCards,
  requiredChips,
  settle,
  visibleBoard,
  type Card,
  type HoldemAction,
  type HoldemRound,
  type Settlement,
  type Stage,
} from '@/lib/holdemEngine';

/**
 * 🃏 얼티밋 텍사스 홀덤 (딜러와 1:1) — 2026-12-05
 *  실전: /api/gacha/holdem 이 덱·판정·칩을 모두 쥐고 있고, 화면은 공개된 카드만 받는다.
 *  연습실(sandbox): 같은 규칙 엔진(lib/holdemEngine)으로 브라우저에서만 돌린다(가챠권·DB 영향 없음).
 */
const API = '/api/gacha/holdem';
const SANDBOX_START_CHIPS = 100;

interface ResultView extends Omit<Settlement, 'player' | 'dealer'> {
  player: { cat: number; name: string; best: Card[] };
  dealer: { cat: number; name: string; best: Card[] };
}
interface RoundView {
  handId: string;
  ante: number;
  trips: number;
  play: number;
  stage: Stage;
  folded: boolean;
  player: Card[];
  board: Card[];
  dealer: Card[] | null;
  result: ResultView | null;
  deckHash: string;
  reveal: { deck: Card[]; salt: string } | null;
}
interface Daily {
  hands: { used: number; limit: number };
  buyTickets: { used: number; limit: number };
}

interface Props {
  selectedMember: string;
  selectedMemberTickets: number;
  sandboxMode: boolean;
  suspended: boolean;
  playTone?: (freq: number, dur?: number, type?: OscillatorType, gain?: number) => void;
  onPlayed?: (r: { won: boolean; winRecord: null; ticketsByMember: Record<string, GachaTicketBalance>; message: string }) => void;
  onBackToLobby?: () => void;
  /** 테이블 위(조작 바 제외)에 얹을 응원 · 로비로 나가기 */
  corner?: ReactNode;
  /** 🎬 리플레이 (12-05): 저장된 덱(9장)·행동을 같은 규칙 엔진으로 다시 진행 (조작 불가) */
  replay?: { deck: Card[]; ante: number; trips: number; play: number; folded: boolean; nonce: number } | null;
}

const SUIT_SYM: Record<string, string> = { s: '♠', h: '♥', d: '♦', c: '♣' };
const rankTxt = (r: string) => (r === 'T' ? '10' : r);

function PlayingCard({ card, hidden, small, dim, glow }: { card?: Card | null; hidden?: boolean; small?: boolean; dim?: boolean; glow?: boolean }) {
  const size = small ? 'w-10 h-14 sm:w-12 sm:h-[68px] text-sm sm:text-base' : 'w-12 h-[68px] sm:w-16 sm:h-[90px] text-base sm:text-xl';
  if (!card)
    return <div className={`${size} rounded-lg border-2 border-dashed border-emerald-200/15 bg-emerald-950/20`} />;
  if (hidden)
    return (
      <div
        className={`${size} rounded-lg border-2 border-white/80 shadow-lg`}
        style={{ background: 'repeating-linear-gradient(45deg,#7f1d1d 0 6px,#b91c1c 6px 12px)' }}
      >
        <div className="w-full h-full rounded-md border border-amber-300/60 flex items-center justify-center text-amber-200 text-xs font-black">AIAL</div>
      </div>
    );
  const red = card[1] === 'h' || card[1] === 'd';
  return (
    <div
      className={`${size} relative rounded-lg bg-white border border-slate-300 shadow-lg font-black leading-none select-none transition-all duration-300 animate-[holdem-in_.35s_ease-out] ${
        red ? 'text-rose-600' : 'text-slate-900'
      } ${dim ? 'opacity-40' : ''} ${glow ? 'ring-2 ring-amber-300 -translate-y-1' : ''}`}
    >
      <span className="absolute top-1 left-1.5">{rankTxt(card[0])}</span>
      <span className="absolute inset-0 flex items-center justify-center text-2xl sm:text-3xl">{SUIT_SYM[card[1]]}</span>
      <span className="absolute bottom-1 right-1.5 rotate-180">{rankTxt(card[0])}</span>
    </div>
  );
}

function BetSpot({ label, amount, ret, sub }: { label: string; amount: number; ret?: number | null; sub?: string }) {
  const settled = ret !== undefined && ret !== null;
  const tone = !settled ? 'border-amber-200/40' : ret! > amount ? 'border-emerald-300 bg-emerald-500/20' : ret === amount && amount > 0 ? 'border-slate-300/60' : amount > 0 ? 'border-rose-400/60 bg-rose-500/10' : 'border-amber-200/20';
  return (
    <div className={`flex flex-col items-center justify-center w-[68px] sm:w-20 h-[52px] sm:h-14 rounded-full border-2 ${tone} text-center`}>
      <div className="text-[9px] sm:text-[10px] font-black text-amber-100/80 tracking-wider">{label}</div>
      <div className="text-xs sm:text-sm font-black text-white">{amount > 0 ? amount : '—'}</div>
      {settled && amount > 0 ? (
        <div className={`text-[9px] font-black ${ret! > amount ? 'text-emerald-300' : ret === amount ? 'text-slate-300' : 'text-rose-300'}`}>
          {ret! > amount ? `+${ret! - amount}` : ret === amount ? '반환' : '몰수'}
        </div>
      ) : (
        sub && <div className="text-[9px] text-amber-100/50">{sub}</div>
      )}
    </div>
  );
}

// ── 연습실: 같은 엔진으로 로컬 진행 ──
function sandboxView(r: HoldemRound, handId: string, result: Settlement | null): RoundView {
  const done = r.stage === 'done';
  return {
    handId,
    ante: r.ante,
    trips: r.trips,
    play: r.play,
    stage: r.stage,
    folded: r.folded,
    player: playerCards(r),
    board: done ? boardCards(r) : boardCards(r).slice(0, visibleBoard(r)),
    dealer: done ? dealerCards(r) : null,
    result: result
      ? {
          ...result,
          player: { cat: result.player.cat, name: result.player.name, best: result.player.best },
          dealer: { cat: result.dealer.cat, name: result.dealer.name, best: result.dealer.best },
        }
      : null,
    deckHash: '연습실',
    reveal: null,
  };
}

export function HoldemStage({ selectedMember, selectedMemberTickets, sandboxMode, suspended, playTone, onPlayed, onBackToLobby, corner, replay }: Props) {
  const [chips, setChips] = useState(sandboxMode ? SANDBOX_START_CHIPS : 0);
  const [round, setRound] = useState<RoundView | null>(null);
  const [daily, setDaily] = useState<Daily | null>(null);
  const [ante, setAnte] = useState<number>(ANTE_CHOICES[0]);
  const [trips, setTrips] = useState(false);
  const [buyN, setBuyN] = useState(1);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const sbRound = useRef<HoldemRound | null>(null);
  const onPlayedRef = useRef(onPlayed);
  onPlayedRef.current = onPlayed;
  const tone = useCallback((f: number, d = 0.08) => playTone?.(f, d, 'triangle', 0.05), [playTone]);

  const apply = useCallback((d: any) => {
    if (typeof d?.chips === 'number') setChips(d.chips);
    if ('round' in (d || {})) setRound(d.round);
    if (d?.daily) setDaily(d.daily);
    if (d?.round?.ante) setAnte(d.round.ante);
  }, []);

  // 🎬 리플레이: 프리플랍 → (체크면) 플랍 → 리버 → 결과 순서로 같은 화면을 다시 보여준다
  useEffect(() => {
    if (!replay) return;
    const timers: number[] = [];
    const mult = replay.ante > 0 ? Math.round(replay.play / replay.ante) : 0;
    const acts: HoldemAction[] = replay.folded
      ? [{ kind: 'check' }, { kind: 'check' }, { kind: 'fold' }]
      : mult >= 3
      ? [{ kind: 'raise', mult }]
      : mult === 2
      ? [{ kind: 'check' }, { kind: 'raise', mult: 2 }]
      : [{ kind: 'check' }, { kind: 'check' }, { kind: 'raise', mult: 1 }];
    let r: HoldemRound = { deck: replay.deck, ante: replay.ante, trips: replay.trips, play: 0, stage: 'preflop', folded: false };
    const id = `replay_${replay.nonce}`;
    setMsg('');
    setRound(sandboxView(r, id, null));
    acts.forEach((a, i) => {
      timers.push(
        window.setTimeout(() => {
          const o = applyAction(r, a);
          if ('error' in o) return;
          r = o.next;
          const res = r.stage === 'done' ? settle(r) : null;
          setRound(sandboxView(r, id, res));
          const label = a.kind === 'check' ? '체크' : a.kind === 'fold' ? '폴드' : `${a.mult}배 레이즈`;
          setMsg(`🎬 ${label}`);
          tone(res ? (res.net > 0 ? 990 : 330) : 520);
        }, 1600 * (i + 1))
      );
    });
    return () => timers.forEach((t) => clearTimeout(t));
  }, [replay, tone]);

  // 실전: 멤버가 바뀌면 상태 다시 불러오기 (진행 중인 판도 이어서)
  useEffect(() => {
    if (replay) return;
    if (sandboxMode) return;
    setRound(null);
    setMsg('');
    if (!selectedMember) return;
    let alive = true;
    fetch(`${API}?member=${encodeURIComponent(selectedMember)}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => alive && d?.success && apply(d))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [selectedMember, sandboxMode, apply, replay]);

  const call = useCallback(
    async (body: Record<string, unknown>) => {
      if (busy) return null;
      setBusy(true);
      setMsg('');
      try {
        const r = await fetch(API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ member: selectedMember, ...body }) });
        const d = await r.json().catch(() => ({}));
        if (!d?.success) {
          setMsg(d?.message || '요청에 실패했습니다.');
          return null;
        }
        apply(d);
        if (d.ticketsByMember) onPlayedRef.current?.({ won: false, winRecord: null, ticketsByMember: d.ticketsByMember, message: d.message || '' });
        if (d.message) setMsg(d.message);
        return d;
      } catch {
        setMsg('네트워크 오류입니다. 다시 시도해주세요.');
        return null;
      } finally {
        setBusy(false);
      }
    },
    [busy, selectedMember, apply]
  );

  const inHand = !!round && round.stage !== 'done';
  const canAct = !!selectedMember && !suspended && !busy && !replay;

  const deal = async () => {
    if (sandboxMode) {
      const need = requiredChips(ante, trips);
      if (chips < need) return setMsg(`칩 ${need}개가 필요합니다.`);
      const r: HoldemRound = { deck: newDeck(), ante, trips: trips ? ante : 0, play: 0, stage: 'preflop', folded: false };
      sbRound.current = r;
      setChips((c) => c - initialStake(ante, trips));
      setRound(sandboxView(r, `sbx_${Date.now()}`, null));
      setMsg('');
      tone(660);
      return;
    }
    const d = await call({ action: 'deal', ante, trips });
    if (d) tone(660);
  };

  const act = async (kind: 'check' | 'raise' | 'fold', mult?: number) => {
    if (!round) return;
    if (sandboxMode) {
      const r = sbRound.current;
      if (!r) return;
      const o = applyAction(r, kind === 'raise' ? { kind, mult: mult! } : { kind } as any);
      if ('error' in o) return setMsg(o.error);
      sbRound.current = o.next;
      let res: Settlement | null = null;
      let delta = -o.extraStake;
      if (o.next.stage === 'done') {
        res = settle(o.next);
        delta += res.totalReturn;
      }
      setChips((c) => c + delta);
      setRound(sandboxView(o.next, round.handId, res));
      tone(res ? (res.net > 0 ? 990 : 330) : 520);
      return;
    }
    const d = await call({ action: 'act', handId: round.handId, kind, mult });
    if (d?.round?.result) tone(d.round.result.net > 0 ? 990 : 330);
    else if (d) tone(520);
  };

  const buy = async () => {
    if (sandboxMode) {
      setChips((c) => c + buyN * CHIPS_PER_TICKET);
      return;
    }
    await call({ action: 'buy', tickets: buyN });
  };
  const cashout = async () => {
    if (sandboxMode) {
      setMsg('연습실 칩은 가챠권으로 바꿀 수 없어요.');
      return;
    }
    if (!confirm(`칩 ${Math.floor(chips / CHIPS_PER_TICKET) * CHIPS_PER_TICKET}개를 가챠권 ${Math.floor(chips / CHIPS_PER_TICKET)}장으로 바꿀까요?`)) return;
    await call({ action: 'cashout' });
  };

  // 지금 내 족보 (공개된 보드 기준)
  const liveHand = useMemo(() => {
    if (!round) return '';
    const cs = [...round.player, ...round.board];
    if (cs.length < 5) return round.player[0]?.[0] === round.player[1]?.[0] ? '포켓 페어' : '';
    return evaluate(cs).name;
  }, [round]);

  const res = round?.result || null;
  const bestSet = new Set(res && res.outcome !== 'fold' ? res.player.best : []);
  const dealerBest = new Set(res ? res.dealer.best : []);
  const needChips = requiredChips(ante, trips);
  const stageLabel = !round ? '' : round.stage === 'preflop' ? '프리플랍 — 체크 또는 3·4배 레이즈' : round.stage === 'flop' ? '플랍 — 체크 또는 2배 레이즈' : round.stage === 'river' ? '리버 — 1배 레이즈 또는 폴드' : '';
  const outcomeTxt = res ? (res.outcome === 'win' ? '🎉 승리!' : res.outcome === 'lose' ? '😢 패배' : res.outcome === 'push' ? '🤝 무승부' : '🏳️ 폴드') : '';

  return (
    <div className="relative w-full h-full flex flex-col">
      <style>{`@keyframes holdem-in { from { transform: translateY(-14px) rotateY(80deg); opacity: 0 } to { transform: none; opacity: 1 } }`}</style>
      {suspended && (
        <div className="absolute inset-0 z-40 bg-slate-950 flex flex-col items-center justify-center p-5 text-center space-y-3">
          <LobbyBackButton onClick={onBackToLobby} />
          <div className="w-12 h-12 rounded-2xl bg-amber-500/20 border border-amber-400/50 flex items-center justify-center text-2xl">🛠️</div>
          <div className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/40 text-amber-300 text-[11px] font-black">얼티밋 홀덤 운영 중단 · 점검중</div>
          <h3 className="text-base sm:text-lg font-black text-white">얼티밋 홀덤 점검중입니다</h3>
        </div>
      )}

      {/* ── 테이블 ── */}
      <div
        className="relative flex-1 min-h-0 flex flex-col items-center justify-between py-3 px-2 overflow-hidden"
        style={{ background: 'radial-gradient(ellipse at 50% 40%, #166534 0%, #14532d 45%, #052e16 100%)' }}
      >
        <div className="absolute inset-x-3 sm:inset-x-10 top-2 bottom-2 rounded-[48%] border-[6px] border-amber-900/70 shadow-[inset_0_0_40px_rgba(0,0,0,.45)] pointer-events-none" />
        {/* 딜러 */}
        <div className="relative flex flex-col items-center gap-1">
          <div className="text-[10px] sm:text-[11px] font-black text-emerald-100/80">
            딜러 {res ? <span className={res.dealerQualifies ? 'text-amber-200' : 'text-slate-300'}>· {res.dealer.name}{res.dealerQualifies ? '' : ' (자격 미달)'}</span> : <span className="text-emerald-200/50">· 원페어 이상이면 자격</span>}
          </div>
          <div className="flex gap-1.5">
            {(round?.dealer || [null, null]).map((c, i) => (
              <PlayingCard key={`d${i}${c || ''}`} card={round ? c || 'Xx' : null} hidden={!!round && !c} glow={!!c && dealerBest.has(c) && res?.outcome !== 'fold'} />
            ))}
          </div>
        </div>

        {/* 보드 */}
        <div className="relative flex flex-col items-center gap-1">
          <div className="flex gap-1 sm:gap-1.5">
            {[0, 1, 2, 3, 4].map((i) => {
              const c = round?.board[i];
              return <PlayingCard key={`b${i}${c || ''}`} card={c || null} small glow={!!c && bestSet.has(c)} />;
            })}
          </div>
          {res ? (
            <div className={`px-3 py-1 rounded-full text-xs sm:text-sm font-black border ${res.net > 0 ? 'bg-emerald-500/25 border-emerald-300 text-emerald-100' : res.net < 0 ? 'bg-rose-500/20 border-rose-300/70 text-rose-100' : 'bg-slate-800/70 border-slate-400 text-slate-100'}`}>
              {outcomeTxt} 칩 {res.net > 0 ? '+' : ''}
              {res.net}
            </div>
          ) : (
            <div className="text-[10px] sm:text-[11px] font-bold text-amber-100/80 h-5">{stageLabel}</div>
          )}
        </div>

        {/* 베팅 자리 */}
        <div className="relative flex gap-1.5 sm:gap-3">
          <BetSpot label="TRIPS" amount={round?.trips || 0} ret={res ? res.tripsReturn : null} sub="선택" />
          <BetSpot label="ANTE" amount={round?.ante || 0} ret={res ? res.anteReturn : null} />
          <BetSpot label="BLIND" amount={round?.ante || 0} ret={res ? res.blindReturn : null} />
          <BetSpot label="PLAY" amount={round?.play || 0} ret={res ? res.playReturn : null} sub="레이즈" />
        </div>

        {/* 플레이어 */}
        <div className="relative flex flex-col items-center gap-1">
          <div className="flex gap-1.5">
            {(round?.player || [null, null]).map((c, i) => (
              <PlayingCard key={`p${i}${c || ''}`} card={c} glow={!!c && bestSet.has(c)} dim={res?.outcome === 'fold'} />
            ))}
          </div>
          <div className="text-[10px] sm:text-[11px] font-black text-white/90 h-4">
            {selectedMember || '멤버를 선택하세요'}
            {liveHand && <span className="text-amber-200"> · {res ? res.player.name : liveHand}</span>}
          </div>
        </div>
        {corner}
      </div>

      {/* ── 조작 바 ── */}
      <div className="shrink-0 px-3 py-2.5 bg-slate-950/95 border-t border-emerald-900/60 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/40 text-amber-200 font-black">🪙 칩 {chips}</span>
            <span className="px-2 py-0.5 rounded-full bg-slate-800 border border-slate-700 text-slate-300 font-bold">🎫 {sandboxMode ? '연습실' : `가챠권 ${selectedMemberTickets}장`}</span>
            {daily && !sandboxMode && (
              <span className="text-slate-500 font-mono">
                오늘 {daily.hands.used}/{daily.hands.limit}판 · 칩 구매 {daily.buyTickets.used}/{daily.buyTickets.limit}장
              </span>
            )}
          </div>
          {!inHand && (
            <div className="flex items-center gap-1">
              <select value={buyN} onChange={(e) => setBuyN(Number(e.target.value))} className="h-7 rounded-lg bg-slate-900 border border-slate-700 text-slate-200 text-[11px] px-1">
                {[1, 2, 3, 4, 5].map((n) => (
                  <option key={n} value={n}>
                    가챠권 {n}장
                  </option>
                ))}
              </select>
              <button type="button" disabled={!canAct} onClick={buy} className="h-7 px-2 rounded-lg bg-amber-500/20 border border-amber-400/50 text-amber-100 font-black disabled:opacity-40 cursor-pointer">
                → 칩 {buyN * CHIPS_PER_TICKET}개
              </button>
              <button type="button" disabled={!canAct || chips < CHIPS_PER_TICKET} onClick={cashout} className="h-7 px-2 rounded-lg bg-slate-800 border border-slate-600 text-slate-200 font-black disabled:opacity-40 cursor-pointer">
                환전
              </button>
            </div>
          )}
        </div>

        {inHand ? (
          <div className="flex gap-2">
            {round!.stage === 'preflop' && (
              <>
                <ActBtn onClick={() => act('check')} disabled={!canAct} cls="bg-slate-700 border-slate-500">체크</ActBtn>
                <ActBtn onClick={() => act('raise', 3)} disabled={!canAct} cls="bg-emerald-600 border-emerald-300">3배 레이즈 <small>({round!.ante * 3})</small></ActBtn>
                <ActBtn onClick={() => act('raise', 4)} disabled={!canAct} cls="bg-emerald-500 border-emerald-200">4배 레이즈 <small>({round!.ante * 4})</small></ActBtn>
              </>
            )}
            {round!.stage === 'flop' && (
              <>
                <ActBtn onClick={() => act('check')} disabled={!canAct} cls="bg-slate-700 border-slate-500">체크</ActBtn>
                <ActBtn onClick={() => act('raise', 2)} disabled={!canAct} cls="bg-emerald-600 border-emerald-300">2배 레이즈 <small>({round!.ante * 2})</small></ActBtn>
              </>
            )}
            {round!.stage === 'river' && (
              <>
                <ActBtn onClick={() => act('fold')} disabled={!canAct} cls="bg-rose-700 border-rose-400">폴드</ActBtn>
                <ActBtn onClick={() => act('raise', 1)} disabled={!canAct} cls="bg-emerald-600 border-emerald-300">1배 레이즈 <small>({round!.ante})</small></ActBtn>
              </>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1">
              <span className="text-[11px] text-slate-400 font-bold">앤티</span>
              {ANTE_CHOICES.map((a) => (
                <button
                  key={a}
                  type="button"
                  onClick={() => setAnte(a)}
                  className={`h-8 w-9 rounded-lg border text-xs font-black cursor-pointer ${ante === a ? 'bg-amber-400 text-slate-950 border-amber-200' : 'bg-slate-900 text-slate-300 border-slate-700'}`}
                >
                  {a}
                </button>
              ))}
            </div>
            <label className="flex items-center gap-1 text-[11px] text-slate-300 font-bold cursor-pointer select-none">
              <input type="checkbox" checked={trips} onChange={(e) => setTrips(e.target.checked)} className="accent-amber-400" />
              트립스(+{ante})
            </label>
            <ActBtn onClick={deal} disabled={!canAct || chips < needChips} cls="bg-gradient-to-r from-amber-500 to-orange-500 border-amber-200 text-slate-950" grow>
              {!selectedMember ? '유저를 먼저 선택하세요' : chips < needChips ? `칩 ${needChips}개 필요` : round ? `다음 판 (칩 ${initialStake(ante, trips)})` : `딜 (칩 ${initialStake(ante, trips)})`}
            </ActBtn>
          </div>
        )}

        {(msg || round) && (
          <div className="flex items-center justify-between gap-2 text-[10px]">
            <span className={`font-bold ${msg ? 'text-amber-200' : 'text-slate-500'}`}>{msg || (inHand ? '레이즈는 한 판에 한 번 — 일찍 올릴수록 크게!' : '')}</span>
          </div>
        )}
      </div>
    </div>
  );
}

function ActBtn({ children, onClick, disabled, cls, grow }: { children: ReactNode; onClick: () => void; disabled?: boolean; cls: string; grow?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className={`${grow ? 'flex-1 min-w-[150px]' : 'flex-1'} h-11 px-2 rounded-xl border text-white text-xs sm:text-sm font-black shadow-lg disabled:opacity-40 active:scale-95 transition-transform cursor-pointer ${cls}`}
    >
      {children}
    </button>
  );
}

/** 아래 안내 패널용 규칙 요약 */
export function HoldemRules() {
  const names = ['하이카드', '원페어', '투페어', '트리플', '스트레이트', '플러시', '풀하우스', '포카드', '스트레이트 플러시', '로열 플러시'];
  const fmt = (m: Record<number, number>) =>
    Object.keys(m)
      .map(Number)
      .sort((a, b) => b - a)
      .map((k) => `${names[k]} ${m[k] === 1.5 ? '3:2' : `${m[k]}:1`}`)
      .join(' · ');
  return (
    <div className="text-[11px] sm:text-xs text-slate-300 leading-relaxed space-y-1">
      <p>
        <strong className="text-amber-300">🃏 얼티밋 홀덤 규칙</strong> · 딜러와 1:1 · 가챠권 1장 = 칩 {CHIPS_PER_TICKET}개 (구매 하루 5장 · 칩 {CHIPS_PER_TICKET}개 → 가챠권 1장 환전은 언제든) · 하루 20판
      </p>
      <p>
        앤티와 같은 액수의 <strong className="text-white">블라인드</strong>를 함께 겁니다. 레이즈는 한 판에 <strong className="text-white">한 번</strong>: 프리플랍 3·4배 → 플랍 2배 → 리버 1배(아니면 폴드). 일찍 올릴수록 크게 걸 수 있어요.
      </p>
      <p>
        딜러는 <strong className="text-white">원페어 이상</strong>이어야 자격 — 자격 미달이면 앤티만 반환. 이기면 앤티·플레이 1:1, 블라인드는 스트레이트 이상일 때만 배당({fmt(BLIND_PAY)}), 그 아래는 반환.
      </p>
      <p>
        <strong className="text-white">트립스</strong>(선택)는 딜러와 상관없이 내 족보로 판정 (폴드해도 판정): {fmt(TRIPS_PAY)}.
      </p>
      <p>
        <strong className="text-emerald-300">👥 멀티 테이블</strong> · 사람끼리 하는 노리밋 텍사스 홀덤 (최대 6명 · 2명부터 시작 · 블라인드 1/2 · 바이인 칩 40~200 · 수수료 없음). 같은 칩을 쓰고, 일어나면 테이블 칩이 그대로 돌아옵니다. 내 차례 25초가 지나면 자동 체크/폴드, 두 번 연속이면 자리 비움.
      </p>
    </div>
  );
}
