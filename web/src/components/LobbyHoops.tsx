import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { LobbyControl } from '../unity/unityLobbyEngine';
import AdminQuotaReset from './AdminQuotaReset';

/**
 * 🏀 로비 농구 슈팅 머신 (2026-12-06)
 *  가챠권 1장 = 30초 (하루 5판). 화면을 위로 튕기면(플릭) 슛. 공은 Unity 물리.
 *  골 2점 · 마지막 10초 3점. 30↑ 4장 · 20↑ 3장 · 10↑ 2장 · 6↑ 1장
 */
export type HoopsGame = { id: string; score: number; made: number; shots: number; left: number; count: number; bonus: boolean; over: boolean; reward: number | null; goalAt: number };
type Info = { used: number; limit: number; tiers: [number, number][] };

export function useHoops({ ctrlRef, me, clientId, getAdminCreds, notify }: { ctrlRef: MutableRefObject<LobbyControl | null>; me: string; clientId: string; getAdminCreds: () => { adminId: string; adminPw: string }; notify: (m: string) => void }) {
  const [game, setGame] = useState<HoopsGame | null>(null);
  const [info, setInfo] = useState<Info | null>(null);
  const gameRef = useRef<HoopsGame | null>(null);
  gameRef.current = game;
  const meRef = useRef(me);
  meRef.current = me;
  const credsRef = useRef(getAdminCreds);
  credsRef.current = getAdminCreds;
  const post = useCallback(
    async (body: Record<string, unknown>) => {
      const r = await fetch('/api/arcade/hoops', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, member: meRef.current, cid: clientId, ...credsRef.current() }) });
      return { ok: r.ok, data: await r.json().catch(() => ({})) };
    },
    [clientId]
  );
  const loadInfo = useCallback(async () => {
    if (!meRef.current) return;
    const d = await fetch(`/api/arcade/hoops?member=${encodeURIComponent(meRef.current)}&_t=${Date.now()}`, { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
    if (d?.success) setInfo({ used: d.used, limit: d.limit, tiers: d.tiers });
  }, []);
  useEffect(() => {
    loadInfo();
  }, [me, loadInfo]);

  const start = useCallback(async () => {
    if (!meRef.current) return notify('위에서 멤버를 먼저 선택해 주세요.');
    const { ok, data } = await post({ action: 'start' });
    if (!ok || !data?.success) return notify(data?.message || '농구를 시작하지 못했어요.');
    setInfo((i) => (i ? { ...i, used: data.used } : i));
    setGame({ id: data.id, score: 0, made: 0, shots: 0, left: 15, count: 3, bonus: false, over: false, reward: null, goalAt: 0 });
    ctrlRef.current?.hoopsStart();
  }, [post, notify, ctrlRef]);

  const onEvent = useCallback(
    async (type: string, d: any) => {
      const g = gameRef.current;
      if (!g) return;
      if (type === 'hoops_state') setGame((x) => (x ? { ...x, score: d.score, made: d.made, shots: d.shots, left: d.left, count: d.count, bonus: !!d.bonus } : x));
      else if (type === 'hoops_goal') setGame((x) => (x ? { ...x, score: d.score, goalAt: Date.now() } : x));
      else if (type === 'hoops_over' && !g.over) {
        setGame((x) => (x ? { ...x, over: true, score: d.score, made: d.made, shots: d.shots } : x));
        const { data } = await post({ action: 'finish', id: g.id, score: d.score, made: d.made, shots: d.shots });
        setGame((x) => (x ? { ...x, reward: data?.success ? data.reward : 0, score: data?.success ? data.score : x.score } : x));
        if (!data?.success && data?.message) notify(data.message);
      }
    },
    [post, notify]
  );
  const shoot = useCallback((dx: number, dy: number) => ctrlRef.current?.hoopsShoot(dx, dy), [ctrlRef]);
  const leave = useCallback(() => {
    ctrlRef.current?.hoopsExit();
    setGame(null);
    loadInfo();
  }, [ctrlRef, loadInfo]);
  return { game, info, start, onEvent, shoot, leave, loadInfo };
}

export function HoopsPanel({ info, me, onStart, onClose }: { info: Info | null; me?: string; onStart: () => void; onClose: () => void }) {
  const left = info ? Math.max(0, info.limit - info.used) : 0;
  return (
    <>
      <div className="fixed inset-0 z-[80] bg-black/60" onClick={onClose} />
      <div className="fixed left-1/2 top-1/2 z-[81] w-[min(92vw,360px)] -translate-x-1/2 -translate-y-1/2 rounded-2xl border-2 border-orange-400/70 bg-slate-950 p-4 text-white shadow-2xl">
        <div className="text-lg font-black">🏀 농구 슈팅 머신</div>
        <div className="mt-1 text-[12px] text-slate-300 font-bold leading-relaxed">
          15초 동안 화면을 <b className="text-orange-300">위로 튕겨서</b> 슛! 똑바로, 알맞은 세기로 튕길수록 잘 들어가요.
          <br />골 2점 · <b className="text-amber-300">마지막 5초는 3점</b>
        </div>
        <div className="mt-2 grid grid-cols-4 gap-1 text-center text-[11px] font-black">
          {(info?.tiers || [[16, 4], [10, 3], [6, 2], [4, 1]]).map(([s, r]) => (
            <div key={s} className="rounded-lg bg-orange-500/15 border border-orange-400/40 py-1">
              {s}점↑<div className="text-amber-300">+{r}장</div>
            </div>
          ))}
        </div>
        <div className="mt-2 text-[11px] text-slate-400 font-bold">가챠권 1장 · 오늘 남은 판 {left}/{info?.limit ?? 5}</div>
        <div className="mt-3 flex gap-2">
          <button type="button" disabled={left <= 0} onClick={onStart} className="flex-1 rounded-xl bg-orange-500 py-2 font-black text-white disabled:opacity-40 cursor-pointer hover:bg-orange-400">
            🏀 시작 (가챠권 1장)
          </button>
          <button type="button" onClick={onClose} className="rounded-xl bg-slate-800 px-3 py-2 font-bold text-slate-300 cursor-pointer">
            닫기
          </button>
        </div>
        {me && <div className="mt-2"><AdminQuotaReset game="hoops" member={me} /></div>}
      </div>
    </>
  );
}

export function HoopsOverlay({ game, onLeave }: { game: HoopsGame; onLeave: () => void }) {
  const goal = Date.now() - game.goalAt < 900;
  return (
    <>
      <div className="absolute inset-x-0 top-11 sm:top-2 z-30 flex justify-center pointer-events-none">
        <div className="rounded-2xl bg-slate-950/90 border-2 border-orange-400/70 px-3 sm:px-4 py-1 sm:py-1.5 flex items-center gap-3 sm:gap-4 text-white font-black shadow-xl">
          <span className="text-xl sm:text-2xl tabular-nums">{game.score}<span className="text-xs text-slate-400 ml-0.5">점</span></span>
          <span className="text-[11px] text-slate-300">{game.made}/{game.shots}골</span>
          <span className={`text-lg sm:text-xl tabular-nums ${game.bonus ? 'text-amber-300' : 'text-sky-200'}`}>⏱ {Math.ceil(game.left)}</span>
          {game.bonus && !game.over && <span className="text-[11px] text-amber-300 animate-pulse">3점 타임!</span>}
        </div>
      </div>
      {game.count > 0 && !game.over && (
        <div className="absolute inset-0 z-30 flex items-center justify-center pointer-events-none">
          <div className="text-7xl font-black text-white drop-shadow-[0_4px_12px_rgba(0,0,0,0.8)]">{game.count}</div>
        </div>
      )}
      {goal && !game.over && (
        <div className="absolute inset-x-0 top-1/3 z-30 flex justify-center pointer-events-none">
          <div className="text-4xl font-black text-amber-300 drop-shadow-[0_4px_12px_rgba(0,0,0,0.8)]">🏀 골!</div>
        </div>
      )}
      {game.shots === 0 && game.count === 0 && !game.over && (
        <div className="absolute inset-x-0 bottom-24 z-30 flex justify-center pointer-events-none">
          <div className="rounded-xl bg-black/70 px-3 py-1.5 text-sm font-black text-white">👆 화면을 위로 휙! 튕겨서 슛</div>
        </div>
      )}
      {!game.over && (
        <button type="button" onClick={onLeave} className="absolute right-[104px] top-2 z-40 rounded-xl bg-slate-900/95 hover:bg-slate-800 border border-slate-500 px-2.5 py-1 text-[11px] font-black text-slate-200 shadow-lg cursor-pointer">
          그만하기
        </button>
      )}
      {game.over && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/55">
          <div className="rounded-2xl border-2 border-orange-400/70 bg-slate-950 px-6 py-4 text-center text-white shadow-2xl">
            <div className="text-sm font-bold text-slate-300">경기 끝!</div>
            <div className="text-4xl font-black mt-1">{game.score}점</div>
            <div className="text-[12px] text-slate-400 font-bold">{game.made}/{game.shots}골</div>
            <div className="mt-2 text-lg font-black">{game.reward === null ? '정산 중…' : game.reward > 0 ? <span className="text-amber-300">🎉 가챠권 +{game.reward}장</span> : <span className="text-slate-400">아쉽지만 보상 없음</span>}</div>
            <button type="button" onClick={onLeave} className="mt-3 rounded-xl bg-orange-500 px-5 py-2 font-black cursor-pointer hover:bg-orange-400">
              로비로
            </button>
          </div>
        </div>
      )}
    </>
  );
}
