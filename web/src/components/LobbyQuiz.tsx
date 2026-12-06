import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { LobbyControl } from '../unity/unityLobbyEngine';

/**
 * ⭕❌ 로비 OX 퀴즈쇼 (2026-12-06)
 *  매일 12:30 · 21:00 자동 (관리자는 언제든 시작). 입구 광장 바닥의 ⭕/❌ 원으로 걸어가 답한다. 판정은 서버.
 */
type Zone = { x: number; z: number; r: number };
type QuizView = {
  phase: 'idle' | 'join' | 'question' | 'reveal' | 'done';
  id: string;
  left: number;
  n: number;
  total: number;
  question: string | null;
  answer: boolean | null;
  picks: Record<string, 'O' | 'X' | '-'>;
  players: string[];
  alive: string[];
  out: { member: string; n: number }[];
  winners: string[];
  prize: number;
  zones: { o: Zone; x: Zone };
};

export function useLobbyQuiz(ctrlRef: MutableRefObject<LobbyControl | null>, ready: boolean) {
  const [q, setQ] = useState<QuizView | null>(null);
  const [recv, setRecv] = useState(0);
  const prev = useRef<{ phase: string; n: number; id: string }>({ phase: 'idle', n: 0, id: '' });
  useEffect(() => {
    if (!ready) return;
    let stop = false;
    let t: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const d = await fetch(`/api/arcade/quiz?_t=${Date.now()}`, { cache: 'no-store' }).then((r) => r.json());
        if (stop || !d?.success) return;
        const v = d as QuizView;
        setQ(v);
        setRecv(Date.now());
        const p = prev.current;
        const active = v.phase !== 'idle';
        const changed = v.phase !== p.phase || v.n !== p.n || v.id !== p.id;
        if (changed) {
          ctrlRef.current?.quiz(active ? { on: true, o: v.zones.o, x: v.zones.x, reveal: v.phase === 'reveal' ? (v.answer ? 'O' : 'X') : '' } : { on: false });
          if (v.phase === 'reveal') {
            // 이번 문제에서 탈락한 사람은 😭, 맞힌 사람은 👍
            const thisOut = v.out.filter((o) => o.n === v.n - 1).map((o) => o.member);
            thisOut.forEach((m) => ctrlRef.current?.emote(m, 'sad'));
            v.alive.forEach((m) => ctrlRef.current?.emote(m, 'thumbs'));
          }
          if (v.phase === 'done' && p.phase !== 'done') v.winners.forEach((w) => ctrlRef.current?.celebrate(w, 2));
        }
        prev.current = { phase: v.phase, n: v.n, id: v.id };
      } catch {
        /* 다음에 */
      } finally {
        if (!stop) t = setTimeout(load, document.hidden ? 8000 : prev.current.phase === 'idle' ? 5000 : 1000);
      }
    };
    load();
    return () => {
      stop = true;
      clearTimeout(t);
    };
  }, [ready, ctrlRef]);
  return { q, recv };
}

export function QuizOverlay({ q, recv, me, isAdmin, onStart, onCancel }: { q: QuizView | null; recv: number; me: string; isAdmin: boolean; onStart: () => void; onCancel?: () => void }) {
  const [, tick] = useState(0);
  const [confirm, setConfirm] = useState<'start' | 'cancel' | null>(null);
  useEffect(() => {
    if (q && q.phase !== 'idle' && confirm === 'start') setConfirm(null);
    if (q && q.phase !== 'join' && confirm === 'cancel') setConfirm(null);
  }, [q, confirm]);
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 250);
    return () => clearInterval(t);
  }, []);
  if (!q) return null;
  // 12-06: 시작/취소 전에 한 번 더 묻기
  const confirmBox = confirm && (
    <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/45 px-4" onClick={() => setConfirm(null)}>
      <div className="w-full max-w-[300px] rounded-2xl bg-slate-950/95 border-2 border-emerald-400/70 p-4 text-center shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="text-sm font-black text-white">{confirm === 'start' ? '⭕❌ OX 퀴즈를 시작하시겠습니까?' : '⭕❌ OX 퀴즈 개최를 취소하시겠습니까?'}</div>
        <div className="mt-1 text-[11px] text-slate-400">{confirm === 'start' ? '누르면 바로 참가 모집이 시작되고 로비 전체에 알려져요.' : '모집 중인 퀴즈가 취소되고 아무도 상금을 받지 않아요.'}</div>
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            onClick={() => {
              const c = confirm;
              setConfirm(null);
              if (c === 'start') onStart();
              else onCancel?.();
            }}
            className={`flex-1 py-2 rounded-xl text-sm font-black text-white cursor-pointer ${confirm === 'start' ? 'bg-emerald-600 hover:bg-emerald-500' : 'bg-rose-600 hover:bg-rose-500'}`}
          >
            YES
          </button>
          <button type="button" onClick={() => setConfirm(null)} className="flex-1 py-2 rounded-xl bg-slate-700 hover:bg-slate-600 text-sm font-black text-slate-100 cursor-pointer">
            NO
          </button>
        </div>
      </div>
    </div>
  );
  if (q.phase === 'idle')
    return isAdmin ? (
      <>
        <div className="absolute left-2 top-2 z-20">
          <button type="button" onClick={() => setConfirm('start')} className="px-2.5 py-1.5 rounded-xl bg-slate-900/90 border border-emerald-400/60 text-[11px] font-black text-emerald-200 cursor-pointer hover:bg-slate-800">
            ⭕❌ OX 퀴즈 시작 (관리자)
          </button>
        </div>
        {confirmBox}
      </>
    ) : null;
  const left = Math.max(0, Math.ceil((q.left - (Date.now() - recv)) / 1000));
  const inGame = q.players.includes(me);
  const alive = q.alive.includes(me);
  const myPick = q.picks[me];
  return (
    <>
    {confirmBox}
    <div className="absolute inset-x-0 top-2 z-30 flex justify-center pointer-events-none px-2">
      <div className="max-w-[560px] w-full rounded-2xl bg-slate-950/92 border-2 border-emerald-400/70 px-3 py-2 shadow-2xl text-center">
        <div className="flex items-center justify-between text-[11px] font-black">
          <span className="text-emerald-300">⭕❌ OX 퀴즈쇼</span>
          {q.phase === 'question' || q.phase === 'reveal' ? <span className="text-slate-300">Q{q.n}/{q.total} · 생존 {q.alive.length}/{q.players.length}명</span> : <span className="text-slate-400">입구 광장 ⭕/❌ 원</span>}
          {(q.phase === 'join' || q.phase === 'question') && <span className={`tabular-nums ${left <= 3 ? 'text-rose-300' : 'text-amber-200'}`}>⏱ {left}초</span>}
        </div>
        {q.phase === 'join' && (
          <div className="mt-1 text-sm font-black text-white">
            {left}초 뒤 시작! 지금 로비에 있으면 자동 참가 🎉
            <div className="text-[11px] text-slate-300 font-bold">문제가 나오면 입구 광장의 ⭕ 또는 ❌ 원 안으로 걸어가세요 · 우승 상금 가챠권</div>
            {isAdmin && onCancel && (
              <button
                type="button"
                onClick={() => setConfirm('cancel')}
                className="pointer-events-auto mt-1.5 px-3 py-1 rounded-lg bg-rose-600/90 hover:bg-rose-500 border border-rose-300/60 text-[11px] font-black text-white cursor-pointer"
              >
                ✖ 개최 취소 (관리자)
              </button>
            )}
          </div>
        )}
        {(q.phase === 'question' || q.phase === 'reveal') && (
          <>
            <div className="mt-1 text-[15px] sm:text-base font-black text-white leading-snug">{q.question}</div>
            {q.phase === 'question' ? (
              <div className="text-[11px] font-bold mt-0.5 text-slate-300">{!inGame ? '👀 관전 중' : alive ? '맞으면 ⭕ 원, 틀리면 ❌ 원 안으로!' : '😵 탈락 — 관전 중'}</div>
            ) : (
              <div className="mt-0.5 text-sm font-black">
                정답 <span className={q.answer ? 'text-emerald-300' : 'text-rose-300'}>{q.answer ? '⭕' : '❌'}</span>
                {inGame && myPick !== undefined && <span className="ml-2 text-[12px]">{alive ? '🎉 통과!' : myPick === '-' ? '😵 원 밖이라 탈락' : '😵 탈락'}</span>}
              </div>
            )}
          </>
        )}
        {q.phase === 'done' && (
          <div className="mt-1 text-sm font-black text-white">
            {q.winners.length ? (
              <>
                🏆 {q.winners.join(', ')} 우승! <span className="text-amber-300">가챠권 +{q.prize}장씩</span>
              </>
            ) : (
              'OX 퀴즈가 끝났어요 (참가자 부족)'
            )}
          </div>
        )}
      </div>
    </div>
    </>
  );
}
