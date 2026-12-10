import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { LobbyControl } from '../unity/unityLobbyEngine';
import AdminQuotaReset from './AdminQuotaReset';

/**
 * 🏒 로비 에어하키 (2026-12-05)
 *  - 🤖 AI 대전: 하루 5판, 3선승으로 이기면 가챠권 3장 (서버가 판 수·보상 관리)
 *  - ⚔️ 1:1 대전: /api/arcade/hockey 로 신청·수락 → Unity 가 15회/초 내 말렛·퍽 상태를 내보내면 서버에 sync 하고
 *    상대 말렛·퍽·점수를 Unity 로 돌려준다. 퍽은 퍽이 있는 진영의 주인이 계산 (치는 순간 지연 없음).
 *  3점 먼저 내면 승리. 사람끼리는 가챠권 1~5장을 같은 장수로 걸고, 이긴 사람이 판돈을 모두 가져간다.
 */
type MatchPub = { id: string; p1: string; p2: string; status: 'invite' | 'playing' | 'done'; score: [number, number]; winner: string | null; reason: string | null; stake?: number };
export type AiInfo = { used: number; limit: number; reward: number };
export type HockeyGame = {
  mode: 'ai' | 'pvp';
  id?: string;
  side: 1 | 2;
  opp: string;
  score: [number, number];
  status: 'playing' | 'done';
  winner?: string | null;
  reason?: string | null;
  /** 대전: 각자 건 가챠권 · AI: 받은 보상 */
  stake?: number;
  aiId?: string;
  reward?: number;
};

export function useHockey({
  ctrlRef,
  me,
  clientId,
  getAdminCreds,
  colorOf,
  notify,
}: {
  ctrlRef: MutableRefObject<LobbyControl | null>;
  me: string;
  clientId: string;
  getAdminCreds: () => { adminId: string; adminPw: string };
  colorOf: (name: string) => string;
  notify: (t: string) => void;
}) {
  const [game, setGame] = useState<HockeyGame | null>(null);
  const gameRef = useRef(game);
  gameRef.current = game;
  const [invites, setInvites] = useState<MatchPub[]>([]);
  const [pending, setPending] = useState<MatchPub | null>(null);
  const [ai, setAi] = useState<AiInfo | null>(null);
  const startedIds = useRef(new Set<string>());
  const meRef = useRef(me);
  meRef.current = me;
  const credsRef = useRef(getAdminCreds);
  credsRef.current = getAdminCreds;

  const post = useCallback(
    async (body: Record<string, unknown>) => {
      const r = await fetch('/api/arcade/hockey', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...body, member: meRef.current, cid: clientId, ...credsRef.current() }),
      });
      return { ok: r.ok, data: await r.json().catch(() => ({})) };
    },
    [clientId]
  );

  const startPvp = useCallback(
    (m: MatchPub) => {
      const side: 1 | 2 = m.p1 === meRef.current ? 1 : 2;
      const opp = side === 1 ? m.p2 : m.p1;
      startedIds.current.add(m.id);
      setPending(null);
      setGame({ mode: 'pvp', id: m.id, side, opp, score: [0, 0], status: 'playing', stake: m.stake || 0 });
      ctrlRef.current?.hockeyStart({ mode: 'pvp', side, meColor: colorOf(meRef.current), oppColor: colorOf(opp) });
    },
    [ctrlRef, colorOf]
  );

  // 신청 · 내 경기 확인 (2초)
  useEffect(() => {
    if (!me) {
      setInvites([]);
      setPending(null);
      return;
    }
    let stop = false;
    let t: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const r = await fetch(`/api/arcade/hockey?member=${encodeURIComponent(me)}&ai=1&_t=${Date.now()}`, { cache: 'no-store' });
        const d = await r.json();
        if (stop || !d?.success) return;
        if (d.ai) setAi(d.ai);
        setInvites((d.invites || []).filter((m: MatchPub) => !startedIds.current.has(m.id)));
        const mine: MatchPub | null = d.mine;
        if (mine?.status === 'invite' && mine.p1 === me) setPending(mine);
        else setPending(null);
        if (mine?.status === 'playing' && !gameRef.current && !startedIds.current.has(mine.id)) startPvp(mine);
      } catch {
        /* 다음에 */
      } finally {
        if (!stop) t = setTimeout(load, document.hidden ? 6000 : 2000);
      }
    };
    load();
    return () => {
      stop = true;
      clearTimeout(t);
    };
  }, [me, startPvp]);

  // ── 대전 동기화: Unity 가 상태를 낼 때마다 (응답이 오면 다음 것) ──
  const latest = useRef<any>(null);
  const inflight = useRef(false);
  const pump = useCallback(async () => {
    const g = gameRef.current;
    if (inflight.current || !latest.current || !g || g.mode !== 'pvp' || g.status !== 'playing') return;
    const payload = latest.current;
    latest.current = null;
    inflight.current = true;
    const t0 = performance.now();
    try {
      const { ok, data: d } = await post({ action: 'sync', id: g.id, p: payload.p, puck: payload.puck, goal: payload.goal });
      const rtt = performance.now() - t0;
      if (ok && d?.success) {
        ctrlRef.current?.hockeyRemote({ opp: d.opp, puck: d.puck, score: d.score, lag: (rtt / 2 + (d.puck?.age || 0)) / 1000 });
        if (payload.goal) ctrlRef.current?.hockeyGoalAck(payload.goal);
        setGame((cur) => (cur && cur.id === g.id ? { ...cur, score: d.score, status: d.status === 'done' ? 'done' : 'playing', winner: d.winner, reason: d.reason } : cur));
      } else if (d?.message) {
        setGame((cur) => (cur && cur.id === g.id ? { ...cur, status: 'done', winner: null, reason: 'gone' } : cur));
      }
    } catch {
      /* 다음 상태에서 다시 */
    } finally {
      inflight.current = false;
      if (latest.current) pump();
    }
  }, [post, ctrlRef]);

  const onHockeyEvent = useCallback(
    (type: string, data: any) => {
      const g = gameRef.current;
      if (!g) return;
      if (type === 'hockey_state' && g.mode === 'pvp') {
        // 실점 보고가 담긴 건 덮어쓰지 않게
        if (latest.current?.goal && !data?.goal) data = { ...data, goal: latest.current.goal };
        latest.current = data;
        pump();
      } else if (type === 'hockey_score' && g.mode === 'ai') {
        setGame((cur) => (cur ? { ...cur, score: data.score } : cur));
      } else if (type === 'hockey_over' && g.mode === 'ai') {
        const sc = data.score as [number, number];
        setGame((cur) => (cur ? { ...cur, score: sc, status: 'done', winner: sc[0] > sc[1] ? meRef.current : 'AI', reason: 'score' } : cur));
        // 서버에 결과 보고 → 이기면 가챠권 3장
        post({ action: 'ai_finish', aiId: g.aiId, score: sc })
          .then(({ data: d }) => {
            if (d?.success) {
              setGame((cur) => (cur && cur.aiId === g.aiId ? { ...cur, reward: d.reward || 0 } : cur));
              if (d.reward) notify(`🏒 AI를 이겼어요! 가챠권 +${d.reward}장`);
            } else if (sc[0] > sc[1]) {
              // 12-07: 결과 보고 실패를 조용히 넘기지 않는다 (보상 누락 신고 근거)
              notify(`⚠️ 결과 저장에 실패했어요${d?.message ? ` (${d.message})` : ''}. 관리자에게 알려주세요.`);
            }
          })
          .catch(() => sc[0] > sc[1] && notify('⚠️ 결과 저장에 실패했어요 (연결 오류). 관리자에게 알려주세요.'));
      }
    },
    [pump, post, notify]
  );

  const startAi = useCallback(async () => {
    if (!meRef.current) return notify('위에서 멤버를 먼저 선택해 주세요.');
    const { ok, data } = await post({ action: 'ai_start' });
    if (!ok || !data?.success) return notify(data?.message || 'AI 대전을 시작하지 못했어요.');
    if (data.ai) setAi(data.ai);
    setGame({ mode: 'ai', side: 1, opp: '🤖 AI', score: [0, 0], status: 'playing', aiId: data.aiId });
    ctrlRef.current?.hockeyStart({ mode: 'ai', side: 1, meColor: colorOf(meRef.current || ''), oppColor: '#94a3b8' });
  }, [ctrlRef, colorOf, post, notify]);

  const challenge = useCallback(
    async (to: string, stake: number) => {
      const { ok, data } = await post({ action: 'challenge', to, stake });
      if (!ok || !data?.success) notify(data?.message || '신청하지 못했어요.');
      else {
        setPending(data.match);
        notify(`🏒 ${to}님에게 가챠권 ${stake}장을 걸고 대결을 신청했어요. 수락을 기다리는 중…`);
      }
    },
    [post, notify]
  );
  const cancel = useCallback(async () => {
    if (pending) await post({ action: 'cancel', id: pending.id }).catch(() => {});
    setPending(null);
  }, [pending, post]);
  const accept = useCallback(
    async (m: MatchPub) => {
      const { ok, data } = await post({ action: 'accept', id: m.id });
      if (!ok || !data?.success) {
        notify(data?.message || '수락하지 못했어요.');
        setInvites((l) => l.filter((x) => x.id !== m.id));
        return;
      }
      setInvites([]);
      startPvp(data.match);
    },
    [post, notify, startPvp]
  );
  const decline = useCallback(
    async (m: MatchPub) => {
      setInvites((l) => l.filter((x) => x.id !== m.id));
      startedIds.current.add(m.id);
      await post({ action: 'decline', id: m.id }).catch(() => {});
    },
    [post]
  );
  /** 경기 중 나가기 (대전이면 기권) · 결과 화면 닫기 */
  const leave = useCallback(async () => {
    const g = gameRef.current;
    if (g?.mode === 'pvp' && g.status === 'playing' && g.id) await post({ action: 'leave', id: g.id }).catch(() => {});
    ctrlRef.current?.hockeyExit();
    latest.current = null;
    setGame(null);
  }, [post, ctrlRef]);

  return { game, invites, pending, ai, onHockeyEvent, startAi, challenge, cancel, accept, decline, leave };
}

// ───────────── 화면 ─────────────
export function HockeyOverlay({ game, me, onLeave }: { game: HockeyGame; me: string; onLeave: () => void }) {
  const mine = game.side === 1 ? game.score[0] : game.score[1];
  const theirs = game.side === 1 ? game.score[1] : game.score[0];
  const won = game.winner && game.winner === me;
  return (
    <>
      <div className="absolute top-2 inset-x-0 z-20 flex justify-center pointer-events-none px-2">
        <div className="pointer-events-auto flex items-center gap-2 rounded-2xl bg-slate-950/90 border border-cyan-400/60 px-3 py-1.5 shadow-lg">
          <span className="text-xs font-black text-white truncate max-w-[80px]">{me || '나'}</span>
          <span className="text-2xl font-black text-cyan-300 tabular-nums">{mine}</span>
          <span className="text-slate-500 font-black">:</span>
          <span className="text-2xl font-black text-rose-300 tabular-nums">{theirs}</span>
          <span className="text-xs font-black text-white truncate max-w-[80px]">{game.opp}</span>
          <span className="text-[10px] text-slate-400 font-bold">3점 승{game.mode === 'pvp' && game.stake ? ` · 🎟️${game.stake * 2}` : ''}</span>
          <button type="button" onClick={onLeave} className="ml-1 px-2 py-1 rounded-lg bg-slate-700 text-white text-[11px] font-black cursor-pointer">
            {game.status === 'done' ? '로비로' : game.mode === 'pvp' ? '기권' : '그만하기'}
          </button>
        </div>
      </div>
      {game.status === 'playing' && (
        <div className="absolute bottom-2 inset-x-0 z-20 flex justify-center pointer-events-none">
          <div className="px-3 py-1 rounded-full bg-slate-950/80 text-[11px] text-slate-300 font-bold">🖐 마우스를 움직이거나 손가락으로 끌어서 말렛을 움직여요</div>
        </div>
      )}
      {game.status === 'done' && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/50">
          <div className="rounded-2xl bg-slate-900 border border-cyan-400/70 px-6 py-5 text-center shadow-2xl">
            <div className="text-3xl mb-1">{won ? '🏆' : '😵'}</div>
            <div className="text-lg font-black text-white">{won ? '승리!' : game.reason === 'gone' ? '경기가 끝났어요' : '패배…'}</div>
            <div className="text-sm text-slate-300 font-bold mt-1">
              {mine} : {theirs} {game.reason === 'leave' ? '(연결 끊김)' : game.reason === 'forfeit' ? (won ? '(상대 기권)' : '(기권)') : ''}
            </div>
            {game.mode === 'pvp' && !!game.stake && (
              <div className={`text-sm font-black mt-1 ${won ? 'text-amber-300' : 'text-rose-300'}`}>{won ? `🎟️ 판돈 가챠권 +${game.stake * 2}장 획득!` : `🎟️ 건 가챠권 ${game.stake}장을 잃었어요`}</div>
            )}
            {game.mode === 'ai' && (
              <div className={`text-sm font-black mt-1 ${won ? 'text-amber-300' : 'text-slate-400'}`}>{won ? (game.reward ? `🎟️ 가챠권 +${game.reward}장!` : '보상 확인 중…') : '이기면 가챠권 3장!'}</div>
            )}
            <button type="button" onClick={onLeave} className="mt-3 px-4 py-2 rounded-xl bg-cyan-500 text-slate-950 text-sm font-black cursor-pointer">
              로비로 돌아가기
            </button>
          </div>
        </div>
      )}
    </>
  );
}

export function HockeyInviteBar({ invites, pending, onAccept, onDecline, onCancel }: { invites: MatchPub[]; pending: MatchPub | null; onAccept: (m: MatchPub) => void; onDecline: (m: MatchPub) => void; onCancel: () => void }) {
  if (!invites.length && !pending) return null;
  return (
    <div className="absolute inset-x-0 top-24 z-30 flex flex-col items-center gap-1.5 pointer-events-none px-3">
      {invites.slice(0, 2).map((m) => (
        <div key={m.id} className="pointer-events-auto flex items-center gap-2 rounded-xl bg-slate-950/95 border border-cyan-400/70 px-3 py-2 shadow-xl">
          <span className="text-xs font-black text-white">🏒 {m.p1}님이 가챠권 {m.stake || 0}장을 걸고 에어하키 대결 신청! <span className="text-amber-300">(수락하면 나도 {m.stake || 0}장)</span></span>
          <button type="button" onClick={() => onAccept(m)} className="px-2 py-1 rounded-lg bg-cyan-500 text-slate-950 text-[11px] font-black cursor-pointer">수락</button>
          <button type="button" onClick={() => onDecline(m)} className="px-2 py-1 rounded-lg bg-slate-700 text-white text-[11px] font-black cursor-pointer">거절</button>
        </div>
      ))}
      {pending && (
        <div className="pointer-events-auto flex items-center gap-2 rounded-xl bg-slate-950/95 border border-slate-600 px-3 py-2">
          <span className="text-xs font-bold text-slate-200">🏒 {pending.p2}님의 수락을 기다리는 중… (가챠권 {pending.stake || 0}장씩)</span>
          <button type="button" onClick={onCancel} className="px-2 py-1 rounded-lg bg-slate-700 text-white text-[11px] font-black cursor-pointer">취소</button>
        </div>
      )}
    </div>
  );
}

export function HockeyPanel({ me, online, ai, onAi, onChallenge, onClose }: { me: string; online: string[]; ai: AiInfo | null; onAi: () => void; onChallenge: (to: string, stake: number) => void; onClose: () => void }) {
  const [target, setTarget] = useState('');
  const [rank, setRank] = useState<{ ranking: { member: string; w: number; l: number }[]; recent: any[] } | null>(null);
  useEffect(() => {
    fetch(`/api/arcade/hockey?ranking=1&_t=${Date.now()}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => d?.success && setRank(d))
      .catch(() => {});
  }, []);
  const others = online.filter((n) => n !== me);
  return (
    <>
      <div className="fixed inset-0 z-[80] bg-black/60" onClick={onClose} />
      <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[90] w-[min(440px,calc(100vw-2rem))] max-h-[88vh] overflow-y-auto rounded-2xl border border-cyan-400/60 bg-slate-900 p-4 shadow-2xl">
        <div className="flex items-center justify-between mb-2">
          <div className="text-base font-black text-white">🏒 에어하키</div>
          <button type="button" onClick={onClose} className="w-8 h-8 rounded-lg bg-slate-800 text-slate-300 font-black cursor-pointer">✕</button>
        </div>
        <div className="text-[11px] text-slate-400 mb-3">3점 먼저 내면 승리! 마우스·손가락으로 말렛을 움직여 퍽을 쳐요.</div>
        <button
          type="button"
          onClick={onAi}
          disabled={!me || (!!ai && ai.used >= ai.limit)}
          className="w-full py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-sky-500 text-slate-950 text-sm font-black cursor-pointer mb-1 disabled:opacity-40 disabled:cursor-not-allowed"
        >
          🤖 AI와 대전하기 · 이기면 가챠권 {ai?.reward ?? 3}장
        </button>
        <div className="text-[10px] text-slate-400 text-center mb-3">{ai ? `오늘 ${ai.used}/${ai.limit}판 (하루 ${ai.limit}판)` : '하루 5판'}</div>
        <div className="text-xs font-black text-slate-300 mb-1.5">⚔️ 로비에 있는 사람에게 대결 신청</div>
        {!me ? (
          <div className="text-[11px] text-amber-200 mb-3">위에서 멤버를 선택하면 대결을 신청할 수 있어요.</div>
        ) : others.length ? (
          <>
            <div className="grid grid-cols-3 gap-1.5 mb-3">
              {others.map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setTarget(target === n ? '' : n)}
                  className={`px-2 py-2 rounded-xl border text-xs font-black text-white cursor-pointer hover:border-cyan-300 ${target === n ? 'bg-cyan-700/50 border-cyan-300' : 'bg-slate-800 border-slate-600'}`}
                >
                  {n}
                </button>
              ))}
            </div>
            {target && others.includes(target) && (
              <div className="rounded-xl border border-amber-400/50 bg-amber-950/30 p-2.5 mb-3">
                <div className="text-xs font-black text-amber-100 mb-1.5">
                  🎟️ 가챠권 몇 장을 걸겠습니까? <span className="text-[10px] text-amber-200/70">({target}님도 같은 장수를 걸어요 · 이긴 사람이 모두 가져감)</span>
                </div>
                <div className="grid grid-cols-5 gap-1.5">
                  {[1, 2, 3, 4, 5].map((k) => (
                    <button key={k} type="button" onClick={() => onChallenge(target, k)} className="py-2 rounded-lg bg-amber-400 text-slate-950 text-sm font-black cursor-pointer hover:brightness-110">
                      {k}장
                    </button>
                  ))}
                </div>
              </div>
            )}
          </>
        ) : (
          <div className="text-[11px] text-slate-500 mb-3">지금 로비에 다른 사람이 없어요. AI와 대전해 보세요!</div>
        )}
        <div className="text-xs font-black text-slate-300 mb-1.5">🏆 최근 30일 전적</div>
        {rank?.ranking?.length ? (
          <div className="space-y-1">
            {rank.ranking.map((r, i) => (
              <div key={r.member} className="flex items-center justify-between rounded-lg bg-slate-950/60 px-2.5 py-1.5 text-xs">
                <span className="font-black text-white">{['🥇', '🥈', '🥉'][i] || `${i + 1}.`} {r.member}</span>
                <span className="text-slate-300 font-bold">{r.w}승 {r.l}패</span>
              </div>
            ))}
          </div>
        ) : (
          <div className="text-[11px] text-slate-500">아직 대전 기록이 없어요.</div>
        )}
        {me && <div className="mt-3"><AdminQuotaReset game="hockey" member={me} /></div>}
      </div>
    </>
  );
}
