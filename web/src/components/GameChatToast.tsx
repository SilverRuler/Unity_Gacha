import { useEffect, useRef, useState } from 'react';

/**
 * 💬 게임·로비 화면 왼쪽 위 채팅 알림 (2026-12-05)
 *  - 게임 화면(mode='game'): 로비에서 나에게 말 건 채팅(to === 나) + 관리자 전체 공지(broadcast)
 *  - 로비(mode='lobby'): 관리자 전체 공지만 (일반 채팅은 로비 말풍선·채팅창에 이미 보임)
 *  feed 를 넘기면 그 목록을 쓰고(로비는 이미 1초마다 채팅을 받고 있음), 없으면 직접 2초마다 가져온다.
 */
export interface ChatFeedMsg {
  id: string;
  member: string;
  text: string;
  ts: number;
  to?: string;
  broadcast?: boolean;
}
interface Toast extends ChatFeedMsg {
  until: number;
}

const DM_MS = 9000;
const BC_MS = 14000;
const MAX = 4;

export function GameChatToast({ member, mode, feed }: { member: string; mode: 'game' | 'lobby'; feed?: ChatFeedMsg[] }) {
  const [own, setOwn] = useState<ChatFeedMsg[]>([]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const seen = useRef<Set<string> | null>(null);
  const sinceRef = useRef(0);

  // 직접 가져오기 (게임 화면)
  useEffect(() => {
    if (feed) return;
    let stop = false;
    let t: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const r = await fetch(`/api/gacha/lobby?lite=1&since=${sinceRef.current}&_t=${Date.now()}`, { cache: 'no-store' });
        const d = await r.json();
        if (!stop && d?.success && Array.isArray(d.chat) && d.chat.length) {
          sinceRef.current = Math.max(sinceRef.current, ...d.chat.map((c: ChatFeedMsg) => c.ts));
          setOwn(d.chat);
        }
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
  }, [feed]);

  const list = feed || own;
  useEffect(() => {
    // 처음 받은 목록은 "이미 지난 대화" — 알림 없이 본 것으로만 표시 (단, 방금 20초 안의 공지·나에게 온 말은 보여줌)
    if (!list.length) return;
    const now = Date.now();
    const first = seen.current === null;
    if (first) seen.current = new Set();
    const s = seen.current!;
    const fresh: Toast[] = [];
    for (const c of list) {
      if (s.has(c.id)) continue;
      s.add(c.id);
      const mine = mode === 'game' && !!member && c.to === member;
      if (!c.broadcast && !mine) continue;
      if (first && now - c.ts > 20_000) continue;
      fresh.push({ ...c, until: now + (c.broadcast ? BC_MS : DM_MS) });
    }
    if (fresh.length) setToasts((prev) => [...prev, ...fresh].slice(-MAX));
  }, [list, member, mode]);

  // 만료 정리
  useEffect(() => {
    if (!toasts.length) return;
    const next = Math.min(...toasts.map((t) => t.until)) - Date.now();
    const t = setTimeout(() => setToasts((prev) => prev.filter((x) => x.until > Date.now())), Math.max(200, next));
    return () => clearTimeout(t);
  }, [toasts]);

  if (!toasts.length) return null;
  return (
    <div className="absolute top-2 left-2 z-[45] flex flex-col gap-1.5 max-w-[78%] sm:max-w-[60%] pointer-events-none">
      <style>{`@keyframes gct-in { from { transform: translateX(-12px); opacity: 0 } to { transform: none; opacity: 1 } }`}</style>
      {toasts.map((t) => (
        <div
          key={t.id}
          className={`pointer-events-auto rounded-xl px-3 py-1.5 shadow-xl backdrop-blur-sm border text-[12px] sm:text-[13px] leading-snug animate-[gct-in_.25s_ease-out] cursor-pointer ${
            t.broadcast ? 'bg-amber-500/90 border-amber-200 text-slate-950' : 'bg-slate-950/85 border-violet-400/70 text-white'
          }`}
          onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
          title="눌러서 닫기"
        >
          <div className={`text-[10px] font-black ${t.broadcast ? 'text-red-800' : 'text-violet-300'}`}>
            {t.broadcast ? `📢 전체 공지 · ${t.member}` : `💬 ${t.member} (로비에서 말 걸기)`}
          </div>
          <div className="font-bold break-words">{t.text}</div>
        </div>
      ))}
    </div>
  );
}
