import { useCallback, useEffect, useRef, useState, type MutableRefObject } from 'react';
import type { LobbyControl } from '../unity/unityLobbyEngine';
import { sfx } from '../lib/sfx';
import { SfxToggle } from './CardGames';
import AdminQuotaReset from './AdminQuotaReset';

/**
 * 🎱 로비 당구(포켓볼) 챌린지 (2026-12-08)
 *  가챠권 1장 = 한 판 (하루 5판). 공 15개를 큐 10번 안에 몇 개 넣나.
 *  조작: 화면을 누른 채 수구 뒤쪽으로 당기기 → 조준선·세기, 떼면 샷.
 *  9↑ 4장 · 7↑ 3장 · 5↑ 2장 · 3↑ 1장
 */
export type PoolGame = { id: string; pocketed: number; shots: number; left: number; moving: boolean; aiming: boolean; power: number; scratches: number; over: boolean; reward: number | null; potAt: number; potN: number };
type Info = { used: number; limit: number; tiers: [number, number][]; shots: number };

export function usePool({ ctrlRef, me, clientId, getAdminCreds, notify }: { ctrlRef: MutableRefObject<LobbyControl | null>; me: string; clientId: string; getAdminCreds: () => { adminId: string; adminPw: string }; notify: (m: string) => void }) {
  const [game, setGame] = useState<PoolGame | null>(null);
  const [info, setInfo] = useState<Info | null>(null);
  const gameRef = useRef<PoolGame | null>(null);
  gameRef.current = game;
  const meRef = useRef(me);
  meRef.current = me;
  const credsRef = useRef(getAdminCreds);
  credsRef.current = getAdminCreds;
  const post = useCallback(
    async (body: Record<string, unknown>) => {
      const r = await fetch('/api/arcade/pool', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, member: meRef.current, cid: clientId, ...credsRef.current() }) });
      return { ok: r.ok, data: await r.json().catch(() => ({})) };
    },
    [clientId]
  );
  const loadInfo = useCallback(async () => {
    if (!meRef.current) return;
    const d = await fetch(`/api/arcade/pool?member=${encodeURIComponent(meRef.current)}&_t=${Date.now()}`, { cache: 'no-store' }).then((r) => r.json()).catch(() => null);
    if (d?.success) setInfo({ used: d.used, limit: d.limit, tiers: d.tiers, shots: d.shots });
  }, []);
  useEffect(() => {
    loadInfo();
  }, [me, loadInfo]);
  useEffect(() => {
    const h = () => loadInfo();
    window.addEventListener('aial-quota-reset', h);
    return () => window.removeEventListener('aial-quota-reset', h);
  }, [loadInfo]);

  const start = useCallback(async () => {
    if (!meRef.current) return notify('위에서 멤버를 먼저 선택해 주세요.');
    const { ok, data } = await post({ action: 'start' });
    if (!ok || !data?.success) return notify(data?.message || '당구를 시작하지 못했어요.');
    setInfo((i) => (i ? { ...i, used: data.used } : i));
    sfx.chip();
    setGame({ id: data.id, pocketed: 0, shots: 0, left: data.shots || 10, moving: false, aiming: false, power: 0, scratches: 0, over: false, reward: null, potAt: 0, potN: 0 });
    ctrlRef.current?.poolStart();
  }, [post, notify, ctrlRef]);

  const onEvent = useCallback(
    async (type: string, d: any) => {
      const g = gameRef.current;
      if (!g) return;
      if (type === 'pool_state') {
        // 🔊 샷(큐 수 증가) · 흰 공 빠짐
        if (d.shots > g.shots) {
          const v = Math.max(0.25, Math.min(1, (g.power || 50) / 100));
          sfx.cue(v);
          const n = v > 0.4 ? 2 + Math.floor(Math.random() * 3) : 1;
          for (let i = 0; i < n; i++) sfx.ball(v * (1 - i * 0.15), 0.12 + i * (0.08 + Math.random() * 0.12));
        }
        if ((Number(d.scratches) || 0) > g.scratches) sfx.buzz();
      }
      if (type === 'pool_state') setGame((x) => (x ? { ...x, pocketed: d.pocketed, shots: d.shots, left: d.left, moving: !!d.moving, aiming: !!d.aiming, power: Number(d.power) || 0, scratches: Number(d.scratches) || 0 } : x));
      else if (type === 'pool_pot') sfx.pocket();
      if (type === 'pool_pot') setGame((x) => (x ? { ...x, pocketed: d.pocketed, potAt: Date.now(), potN: Number(d.n) || 0 } : x));
      else if (type === 'pool_over' && !g.over) {
        setGame((x) => (x ? { ...x, over: true, pocketed: d.pocketed, shots: d.shots } : x));
        const { data } = await post({ action: 'finish', id: g.id, pocketed: d.pocketed, shots: d.shots, scratches: d.scratches });
        setGame((x) => (x ? { ...x, reward: data?.success ? data.reward : 0, pocketed: data?.success ? data.pocketed : x.pocketed } : x));
        const rw = data?.success ? Number(data.reward) || 0 : 0;
        (rw >= 3 ? sfx.bigwin : rw > 0 ? sfx.win : sfx.lose)();
        if (rw > 0) setTimeout(() => sfx.coin(), 600);
        if (!data?.success && data?.message) notify(data.message);
      }
    },
    [post, notify]
  );
  const leave = useCallback(() => {
    const g = gameRef.current;
    // 끝나기 전에 나가면 지금까지 넣은 공으로 정산
    if (g && !g.over) post({ action: 'finish', id: g.id, pocketed: g.pocketed, shots: g.shots, scratches: g.scratches }).catch(() => {});
    ctrlRef.current?.poolExit();
    setGame(null);
    setTimeout(loadInfo, 400);
  }, [ctrlRef, loadInfo, post]);
  return { game, info, start, onEvent, leave, loadInfo };
}

export function PoolPanel({ info, me, onStart, onClose }: { info: Info | null; me?: string; onStart: () => void; onClose: () => void }) {
  const left = info ? Math.max(0, info.limit - info.used) : 0;
  return (
    <>
      <div className="fixed inset-0 z-[80] bg-black/60" onClick={onClose} />
      <div className="fixed left-1/2 top-1/2 z-[81] w-[min(92vw,360px)] -translate-x-1/2 -translate-y-1/2 rounded-2xl border-2 border-emerald-400/70 bg-slate-950 p-4 text-white shadow-2xl">
        <div className="text-lg font-black">🎱 당구 (포켓볼)</div>
        <div className="mt-1 text-[12px] text-slate-300 font-bold leading-relaxed">
          공 15개를 <b className="text-emerald-300">큐 {info?.shots ?? 10}번</b> 안에 최대한 많이 넣으세요!
          <br />화면을 누른 채 <b className="text-amber-300">흰 공 뒤로 당기면</b> 조준선이 나오고, 많이 당길수록 세게 쳐요. 손을 떼면 샷!
          <br />
          <span className="text-slate-400">흰 공이 빠지면 제자리로 돌아와요 (큐 1번은 쓴 것으로).</span>
        </div>
        <div className="mt-2 grid grid-cols-4 gap-1 text-center text-[11px] font-black">
          {(info?.tiers || [[9, 4], [7, 3], [5, 2], [3, 1]]).map(([s, r]) => (
            <div key={s} className="rounded-lg bg-emerald-500/15 border border-emerald-400/40 py-1">
              {s}개↑<div className="text-amber-300">+{r}장</div>
            </div>
          ))}
        </div>
        <div className="mt-2 text-[11px] text-slate-400 font-bold">가챠권 1장 · 오늘 남은 판 {left}/{info?.limit ?? 5}</div>
        <div className="mt-3 flex gap-2">
          <button type="button" disabled={left <= 0} onClick={onStart} className="flex-1 rounded-xl bg-emerald-600 py-2 font-black text-white disabled:opacity-40 cursor-pointer hover:bg-emerald-500">
            🎱 시작 (가챠권 1장)
          </button>
          <button type="button" onClick={onClose} className="rounded-xl bg-slate-800 px-3 py-2 font-bold text-slate-300 cursor-pointer">
            닫기
          </button>
        </div>
        {me && <div className="mt-2"><AdminQuotaReset game="pool" member={me} /></div>}
      </div>
    </>
  );
}

export function PoolOverlay({ game, onLeave }: { game: PoolGame; onLeave: () => void }) {
  const pot = Date.now() - game.potAt < 1000;
  return (
    <>
      <div className="absolute inset-x-0 top-2 z-30 flex justify-center pointer-events-none">
        <div className="rounded-2xl bg-slate-950/90 border-2 border-emerald-400/70 px-4 py-1.5 flex items-center gap-4 text-white font-black shadow-xl">
          <span className="text-2xl tabular-nums">{game.pocketed}<span className="text-xs text-slate-400 ml-0.5">/15개</span></span>
          <span className={`text-lg tabular-nums ${game.left <= 2 ? 'text-rose-300' : 'text-sky-200'}`}>🎱 남은 큐 {game.left}</span>
        </div>
      </div>
      {game.aiming && !game.over && (
        <div className="absolute left-1/2 bottom-24 z-30 -translate-x-1/2 w-52 pointer-events-none">
          <div className="text-center text-[11px] font-black text-white drop-shadow">세기 {game.power}%</div>
          <div className="h-2.5 rounded-full bg-slate-800 border border-slate-500 overflow-hidden">
            <div className="h-full bg-gradient-to-r from-emerald-400 via-amber-300 to-rose-500" style={{ width: `${game.power}%` }} />
          </div>
        </div>
      )}
      {pot && !game.over && (
        <div className="absolute inset-x-0 top-1/4 z-30 flex justify-center pointer-events-none">
          <div className="text-3xl font-black text-emerald-300 drop-shadow-[0_4px_12px_rgba(0,0,0,0.8)]">🎱 {game.potN}번 공 IN!</div>
        </div>
      )}
      {game.shots === 0 && !game.aiming && !game.over && (
        <div className="absolute inset-x-0 bottom-24 z-30 flex justify-center pointer-events-none">
          <div className="rounded-xl bg-black/70 px-3 py-1.5 text-sm font-black text-white">👆 누른 채 흰 공 뒤로 당겼다가 놓기</div>
        </div>
      )}
      <div className="absolute left-2 top-2 z-40">
        <SfxToggle />
      </div>
      {!game.over && (
        <button type="button" onClick={onLeave} className="absolute right-2 top-2 z-40 rounded-lg bg-slate-900/90 border border-slate-600 px-2 py-1 text-[11px] font-bold text-slate-300 cursor-pointer">
          그만하기
        </button>
      )}
      {game.over && (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/55">
          <div className="rounded-2xl border-2 border-emerald-400/70 bg-slate-950 px-6 py-4 text-center text-white shadow-2xl">
            <div className="text-sm font-bold text-slate-300">경기 끝!</div>
            <div className="text-4xl font-black mt-1">{game.pocketed}개</div>
            <div className="text-[12px] text-slate-400 font-bold">큐 {game.shots}번{game.scratches ? ` · 흰 공 ${game.scratches}번 빠짐` : ''}</div>
            <div className="mt-2 text-lg font-black">{game.reward === null ? '정산 중…' : game.reward > 0 ? <span className="text-amber-300">🎉 가챠권 +{game.reward}장</span> : <span className="text-slate-400">아쉽지만 보상 없음</span>}</div>
            <button type="button" onClick={onLeave} className="mt-3 rounded-xl bg-emerald-600 px-5 py-2 font-black cursor-pointer hover:bg-emerald-500">
              로비로
            </button>
          </div>
        </div>
      )}
    </>
  );
}
