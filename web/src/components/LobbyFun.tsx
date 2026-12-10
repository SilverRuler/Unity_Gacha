import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { EMOTES, type BoardPage, type LobbyControl, type RoomSpec } from '../unity/unityLobbyEngine';
import { lookForUnity, petVisual, type AvatarLook } from './AvatarDresser';

/**
 * 🎉 로비 즐길거리 (2026-12-05)
 *  - useLobbyBoard: 📺 뒷벽 전광판 (실시간 당첨 · 오늘의 SOL 순위 · 소식) + 새 당첨이 나오면 🎉 축하 연출
 *  - EmoteBar: 👋 💃 🎉 👍 ❤️ 😭 감정표현 버튼
 *  - buildRoomSpec / RoomOverlay: 🏠 마이룸 (도감 피규어 전시실)
 */

type BoardWin = { id: string; member: string; label: string; amount: number; rarity?: string; jackpot?: boolean; at: number };
type BoardData = {
  wins: BoardWin[];
  today: { member: string; sol: number; n: number }[];
  meal: { member: string; date: string; slot: string; score?: number } | null;
  trade: { member: string; pct: number; seasonId: string } | null;
};
const SLOT_KO: Record<string, string> = { breakfast: '아침', lunch: '점심', dinner: '저녁', snack: '간식', morning: '아침', night: '야식' };
const sol = (n: number) => `${Number(n.toFixed(4))} SOL`;
const ago = (t: number) => {
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  return s < 60 ? '방금' : s < 3600 ? `${Math.floor(s / 60)}분 전` : s < 86400 ? `${Math.floor(s / 3600)}시간 전` : `${Math.floor(s / 86400)}일 전`;
};
const isBig = (w: BoardWin) => Boolean(w.rarity || (w.jackpot && w.label.includes('잭팟')) || /메달 푸셔/.test(w.label));

export function useLobbyBoard(ctrlRef: MutableRefObject<LobbyControl | null>, ready: boolean, lobbyCount: number) {
  const [data, setData] = useState<BoardData | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const seen = useRef<Set<string> | null>(null);
  const celebRef = useRef<{ page: BoardPage; until: number } | null>(null);
  const idx = useRef(0);
  const countRef = useRef(lobbyCount);
  countRef.current = lobbyCount;

  useEffect(() => {
    let stop = false;
    let t: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const r = await fetch(`/api/arcade/board?_t=${Date.now()}`, { cache: 'no-store' });
        const d = await r.json();
        if (stop || !d?.success) return;
        setData(d);
        const wins: BoardWin[] = d.wins || [];
        if (!seen.current) seen.current = new Set(wins.map((w) => w.id));
        else {
          const fresh = wins.filter((w) => !seen.current!.has(w.id)).reverse();
          fresh.forEach((w) => seen.current!.add(w.id));
          const w = fresh[fresh.length - 1];
          if (w) {
            const big = fresh.some(isBig);
            fresh.forEach((x) => ctrlRef.current?.celebrate(x.member, isBig(x) ? 2 : 1));
            celebRef.current = {
              until: Date.now() + 9000,
              page: { title: big ? '🎊 대박 당첨!' : '🎉 축하합니다!', accent: big ? '#facc15' : '#f472b6', big: `${w.member}님 · ${w.label}`, rows: [{ left: `+${sol(w.amount)}`, right: fresh.length > 1 ? `외 ${fresh.length - 1}건` : '방금', hi: true }] },
            };
            ctrlRef.current?.board(celebRef.current.page);
            setToast(`🎉 ${w.member}님 ${w.label} 당첨! (+${sol(w.amount)})`);
            setTimeout(() => setToast(null), 6000);
          }
        }
      } catch {
        /* 다음에 */
      } finally {
        if (!stop) t = setTimeout(load, document.hidden ? 30_000 : 10_000);
      }
    };
    load();
    return () => {
      stop = true;
      clearTimeout(t);
    };
  }, [ctrlRef]);

  // 화면 넘기기 (7초)
  const dataRef = useRef(data);
  dataRef.current = data;
  useEffect(() => {
    if (!ready) return;
    const pages = (): BoardPage[] => {
      const d = dataRef.current;
      const welcome: BoardPage = { title: '👋 AIAL ARCADE', accent: '#f472b6', big: 'WELCOME! 오락실에 오신 걸 환영합니다', rows: [{ left: `지금 로비에 ${countRef.current}명`, right: '1~6: 감정표현' }] };
      if (!d) return [welcome];
      const out: BoardPage[] = [welcome];
      out.push({
        title: '🔥 실시간 당첨',
        accent: '#22d3ee',
        rows: d.wins.length ? d.wins.slice(0, 5).map((w) => ({ left: `${isBig(w) ? '⭐ ' : ''}${w.member} · ${w.label}`, right: `${ago(w.at)}`, hi: isBig(w) })) : [{ left: '아직 당첨 소식이 없어요' }],
      });
      out.push({
        title: '🏆 오늘의 SOL 순위',
        accent: '#facc15',
        rows: d.today.length ? d.today.map((t, i) => ({ left: `${['🥇', '🥈', '🥉'][i] || `${i + 1}위`} ${t.member}`, right: `${sol(t.sol)} · ${t.n}회`, hi: i === 0 })) : [{ left: '오늘은 아직 당첨이 없어요 — 첫 주인공이 되어보세요!' }],
      });
      const news: BoardPage['rows'] = [];
      if (d.meal) news.push({ left: `🍚 식사배틀 최근 우승: ${d.meal.member}`, right: `${String(d.meal.date).slice(5)} ${SLOT_KO[d.meal.slot] || d.meal.slot}`, hi: true });
      if (d.trade) news.push({ left: `📈 모의투자 지난주 1위: ${d.trade.member}`, right: `${d.trade.pct >= 0 ? '+' : ''}${d.trade.pct}%` });
      news.push({ left: `👥 지금 로비에 ${countRef.current}명`, right: '🏠 마이룸에 놀러 가보세요' });
      out.push({ title: '📣 오락실 소식', accent: '#a855f7', rows: news });
      return out;
    };
    const tick = () => {
      const c = celebRef.current;
      if (c && Date.now() < c.until) return;
      celebRef.current = null;
      const ps = pages();
      idx.current = (idx.current + 1) % ps.length;
      ctrlRef.current?.board(ps[idx.current]);
    };
    const first = setTimeout(tick, 1500);
    const t = setInterval(tick, 7000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [ready, ctrlRef]);

  return { toast };
}

export function EmoteBar({ onEmote, dim }: { onEmote: (k: string) => void; dim: boolean }) {
  return (
    <div className="flex items-center justify-center gap-1 px-2 py-1.5 border-t border-slate-800 bg-slate-950/80">
      {EMOTES.map((e, i) => (
        <button
          key={e.k}
          type="button"
          onPointerDown={(ev) => {
            ev.preventDefault(); // 방향키를 누른 채로도 바로 (모바일 멀티터치)
            onEmote(e.k);
          }}
          title={`${e.t} (키보드 ${i + 1})`}
          className={`touch-none select-none flex items-center gap-0.5 px-2 py-1 rounded-full bg-slate-800 border border-slate-600 text-[11px] font-black text-slate-100 active:scale-95 active:bg-fuchsia-600 cursor-pointer ${dim ? 'opacity-50' : ''}`}
        >
          <span className="text-base leading-none">{e.icon}</span>
          <span className="hidden sm:inline">{e.t}</span>
        </button>
      ))}
    </div>
  );
}

// ───────────── 🏠 마이룸 ─────────────
export type RoomCollection = { key: string; label: string; count: number; firstAt: number | null; gold: number; rainbow: number }[];
export async function buildRoomSpec(owner: string, color: string, look: AvatarLook | undefined, title?: string) {
  const r = await fetch(`/api/arcade/profile?member=${encodeURIComponent(owner)}&_t=${Date.now()}`, { cache: 'no-store' });
  const d = await r.json();
  if (!d?.success) throw new Error(d?.message || '방을 불러오지 못했어요.');
  const collection: RoomCollection = d.collection || [];
  const trophies = (d.achievements || []).filter((a: any) => a.unlocked).length;
  const spec: RoomSpec = {
    owner,
    color,
    title,
    look: lookForUnity(look),
    trophies,
    items: collection.map((c) => {
      if (!c.count) return { key: c.key, kind: 'empty' as const };
      const pv = petVisual(c.key);
      return { key: c.key, kind: (pv?.kind || 'capsule') as 'stand' | 'capsule' | 'jackpot' | 'bigdoll', img: pv?.img, color: pv?.color, rarity: c.rainbow ? 'rainbow' : c.gold ? 'gold' : '' };
    }),
  };
  return { spec, collection, trophies, achievements: (d.achievements || []) as { id: string; label: string; unlocked: boolean }[] };
}

export function RoomOverlay({
  owner,
  me,
  collection,
  trophies,
  pick,
  info,
  members,
  onLike,
  onVisit,
  onExit,
}: {
  owner: string;
  me: string;
  collection: RoomCollection;
  trophies: number;
  pick: string;
  info: { visitors: { member: string; at: number }[]; likes: number; liked: boolean } | null;
  members: string[];
  onLike: () => void;
  onVisit: (m: string) => void;
  onExit: () => void;
}) {
  const have = collection.filter((c) => c.count > 0).length;
  const p = pick ? collection.find((c) => c.key === pick) : undefined;
  return (
    <>
      <div className="absolute top-2 left-2 right-2 z-20 flex flex-wrap items-start gap-1.5 pointer-events-none">
        <div className="pointer-events-auto rounded-xl bg-slate-950/90 border border-orange-400/60 px-3 py-2 shadow-lg max-w-[min(100%,420px)]">
          <div className="text-sm font-black text-white">🏠 {owner}의 방</div>
          <div className="text-[11px] text-slate-300 font-bold mt-0.5">
            🧸 피규어 {have}/{collection.length}종 · 🏆 업적 {trophies}개 · ❤️ {info?.likes ?? 0}
          </div>
          {info && info.visitors.length > 0 && (
            <div className="text-[10px] text-slate-400 mt-0.5 truncate">👣 최근 방문: {info.visitors.slice(0, 6).map((v) => v.member).join(', ')}</div>
          )}
          <div className="flex flex-wrap gap-1 mt-1.5">
            {me && me !== owner && (
              <button type="button" onClick={onLike} disabled={info?.liked} className="px-2 py-1 rounded-lg bg-rose-500/80 text-white text-[11px] font-black cursor-pointer disabled:opacity-50">
                {info?.liked ? '❤️ 오늘 좋아요 완료' : '❤️ 좋아요'}
              </button>
            )}
            <select
              value=""
              onChange={(e) => e.target.value && onVisit(e.target.value)}
              className="px-2 py-1 rounded-lg bg-slate-800 border border-slate-600 text-[11px] font-black text-slate-100 cursor-pointer"
            >
              <option value="">🚪 다른 방 놀러 가기</option>
              {members.filter((m) => m !== owner).map((m) => (
                <option key={m} value={m}>
                  {m === me ? `${m} (내 방)` : `${m}의 방`}
                </option>
              ))}
            </select>
            <button type="button" onClick={onExit} className="px-2 py-1 rounded-lg bg-slate-700 text-white text-[11px] font-black cursor-pointer">
              ↩ 로비로
            </button>
          </div>
        </div>
      </div>
      <div className="absolute bottom-2 inset-x-0 z-20 flex justify-center pointer-events-none px-3">
        <div className="px-3 py-1.5 rounded-full bg-slate-950/90 border border-amber-400/60 text-amber-100 text-[11px] font-black text-center">
          {p
            ? p.count
              ? `${p.label} · ${p.count}개${p.rainbow ? ' · 🌈 무지개' : p.gold ? ' · ✨ 황금' : ''}${p.firstAt ? ` · 첫 획득 ${new Date(p.firstAt).toLocaleDateString('ko-KR')}` : ''}`
              : `${p.label} · 아직 못 얻었어요`
            : '🖐 드래그로 둘러보기 · 진열장의 피규어를 눌러보세요'}
        </div>
      </div>
    </>
  );
}


// ───────────── 🎁 로비 선물상자 (12-06) ─────────────
type Gift = { id: string; x: number; z: number; expiresAt: number };
/**
 * 4초마다 선물상자 상태를 받아 Unity 에 그리고, 내 캐릭터가 0.9m 안에 들어오면 줍기 요청.
 * 누가 주우면 그 사람 위에 축하 연출 + 알림.
 */
export function useLobbyTreasure(
  ctrlRef: MutableRefObject<LobbyControl | null>,
  ready: boolean,
  post: (body: Record<string, unknown>, url?: string) => Promise<{ ok: boolean; data: any }>,
  me: string
) {
  const [toast, setToast] = useState<string | null>(null);
  const gift = useRef<Gift | null>(null);
  const lastAt = useRef<number | null>(null);
  const shownId = useRef('');
  const tryAt = useRef(0);
  const meRef = useRef(me);
  meRef.current = me;
  const say = (t: string, ms = 5000) => {
    setToast(t);
    setTimeout(() => setToast((c) => (c === t ? null : c)), ms);
  };
  useEffect(() => {
    if (!ready) return;
    let stop = false;
    let t: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const d = await fetch(`/api/arcade/treasure?_t=${Date.now()}`, { cache: 'no-store' }).then((r) => r.json());
        if (stop || !d?.success) return;
        const g: Gift | null = d.gift;
        if ((g?.id || '') !== (gift.current?.id || '')) {
          ctrlRef.current?.treasure(g ? { id: g.id, x: g.x, z: g.z } : null);
          if (g && shownId.current !== g.id) {
            shownId.current = g.id;
            say('🎁 로비 어딘가에 선물상자가 나타났어요! 빛기둥을 찾아 먼저 주우세요!', 7000);
          }
        }
        gift.current = g;
        const la = d.last?.at || 0;
        if (lastAt.current !== null && la > lastAt.current && d.last) {
          ctrlRef.current?.celebrate(d.last.member, 2);
          say(`🎁 ${d.last.member}님이 선물상자를 주워 가챠권 +${d.last.reward}장! 🎉`, 6000);
        }
        lastAt.current = la;
      } catch {
        /* 다음에 */
      } finally {
        if (!stop) t = setTimeout(load, document.hidden ? 15_000 : 4000);
      }
    };
    load();
    return () => {
      stop = true;
      clearTimeout(t);
    };
  }, [ready, ctrlRef]);

  /** 내 위치가 바뀔 때마다 부르기 */
  const onMyPos = (p: { x: number; z: number }) => {
    const g = gift.current;
    if (!g || !meRef.current) return;
    if (Math.hypot(p.x - g.x, p.z - g.z) > 0.9) return;
    const now = Date.now();
    if (now - tryAt.current < 800) return;
    tryAt.current = now;
    // 서버가 내 최신 위치를 받도록 살짝 기다렸다가 줍기
    setTimeout(async () => {
      if (gift.current?.id !== g.id) return;
      const { ok, data } = await post({ action: 'pickup', id: g.id }, '/api/arcade/treasure').catch(() => ({ ok: false, data: null as any }));
      if (ok && data?.success) {
        gift.current = null;
        ctrlRef.current?.treasure(null);
        ctrlRef.current?.celebrate(meRef.current, 2);
        lastAt.current = data.last?.at ?? lastAt.current;
        say(`🎉 선물상자 획득! 가챠권 +${data.reward}장`, 6000);
      } else if (data && !data.far && data.message) {
        gift.current = null;
        ctrlRef.current?.treasure(null);
        say(data.message, 3000);
      }
    }, 350);
  };
  const relocateGift = async () => {
    const { ok, data } = await post({ action: 'relocate' }, '/api/arcade/treasure').catch(() => ({ ok: false, data: null as any }));
    if (ok && data?.success && data.gift) {
      const g: Gift = data.gift;
      gift.current = g;
      shownId.current = g.id;
      ctrlRef.current?.treasure({ id: g.id, x: g.x, z: g.z });
      say(`🎁 선물상자를 새 위치로 옮겼어요! (${g.x}, ${g.z})`, 5000);
      return true;
    }
    say(data?.message || '선물상자 재위치에 실패했어요.', 4000);
    return false;
  };
  return { toast, onMyPos, relocateGift };
}
