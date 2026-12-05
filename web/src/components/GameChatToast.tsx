import { useEffect, useRef, useState } from 'react';

/**
 * 💬 게임·로비 화면 왼쪽 위 채팅 알림 (2026-12-05)
 *  - 게임 화면(mode='game'): 로비에서 나에게 말 건 채팅(to === 나) + 관리자 전체 공지(broadcast)
 *  - 로비(mode='lobby'): 관리자 전체 공지 + 나에게 온 말(답장)
 *  - 12-05: 나에게 온 말에 "↩ 답장" — 그 자리에서 입력해 보낸 사람에게 바로 답한다 (게임 중에도)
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
  sent?: boolean;
}

const DM_MS = 9000;
const BC_MS = 14000;
const MAX = 4;

export function GameChatToast({ member, mode, feed, clientId, getAdminCreds }: {
  member: string;
  mode: 'game' | 'lobby';
  feed?: ChatFeedMsg[];
  clientId?: string;
  getAdminCreds?: () => Record<string, unknown>;
}) {
  const [own, setOwn] = useState<ChatFeedMsg[]>([]);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [replyId, setReplyId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [replyErr, setReplyErr] = useState('');
  const [sending, setSending] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const replyTo = toasts.find((t) => t.id === replyId);
  const openReply = (id: string) => {
    setReplyId(id);
    setReplyText('');
    setReplyErr('');
    setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 30);
  };
  const sendReply = async () => {
    const text = replyText.trim();
    if (!replyTo || !text || sending) return;
    setSending(true);
    setReplyErr('');
    try {
      const r = await fetch('/api/gacha/lobby', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'chat', member, cid: clientId, text, to: replyTo.member, ...(getAdminCreds?.() || {}) }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d?.success) {
        setReplyErr(d?.message || '전송에 실패했어요.');
        return;
      }
      const m = d.message as ChatFeedMsg;
      seen.current?.add(m.id);
      setReplyId(null);
      setReplyText('');
      // 보낸 사람 알림은 닫고, 내가 보낸 답장을 잠깐 보여줌
      setToasts((prev) => [...prev.filter((x) => x.id !== replyTo.id), { ...m, until: Date.now() + 5000, sent: true }].slice(-MAX));
    } catch {
      setReplyErr('전송에 실패했어요.');
    } finally {
      setSending(false);
    }
  };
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
      const mine = !!member && c.to === member && c.member !== member;
      if (!c.broadcast && !mine) continue;
      if (first && now - c.ts > 20_000) continue;
      fresh.push({ ...c, until: now + (c.broadcast ? BC_MS : DM_MS) });
    }
    if (fresh.length) setToasts((prev) => [...prev, ...fresh].slice(-MAX));
  }, [list, member, mode]);

  // 만료 정리
  useEffect(() => {
    const live = toasts.filter((t) => t.id !== replyId); // 답장 쓰는 중인 알림은 안 사라짐
    if (!live.length) return;
    const next = Math.min(...live.map((t) => t.until)) - Date.now();
    const t = setTimeout(() => setToasts((prev) => prev.filter((x) => x.id === replyId || x.until > Date.now())), Math.max(200, next));
    return () => clearTimeout(t);
  }, [toasts, replyId]);

  if (!toasts.length) return null;
  return (
    <div className="absolute top-2 left-2 z-[45] flex flex-col gap-1.5 max-w-[78%] sm:max-w-[60%] pointer-events-none">
      <style>{`@keyframes gct-in { from { transform: translateX(-12px); opacity: 0 } to { transform: none; opacity: 1 } }`}</style>
      {toasts.map((t) => {
        const canReply = !t.broadcast && !t.sent && !!member && t.to === member;
        const replying = replyId === t.id;
        return (
          <div
            key={t.id}
            className={`pointer-events-auto rounded-xl px-3 py-1.5 shadow-xl backdrop-blur-sm border text-[12px] sm:text-[13px] leading-snug animate-[gct-in_.25s_ease-out] ${
              t.broadcast ? 'bg-amber-500/90 border-amber-200 text-slate-950' : t.sent ? 'bg-emerald-950/85 border-emerald-400/70 text-white' : 'bg-slate-950/85 border-violet-400/70 text-white'
            }`}
          >
            <div className="flex items-start gap-2">
              <div className="min-w-0 flex-1 cursor-pointer" onClick={() => !replying && setToasts((prev) => prev.filter((x) => x.id !== t.id))} title={replying ? undefined : '눌러서 닫기'}>
                <div className={`text-[10px] font-black ${t.broadcast ? 'text-red-800' : t.sent ? 'text-emerald-300' : 'text-violet-300'}`}>
                  {t.broadcast ? `📢 전체 공지 · ${t.member}` : t.sent ? `↩ 나 → ${t.to}` : `💬 ${t.member}${mode === 'game' ? ' (로비에서 말 걸기)' : ' → 나'}`}
                </div>
                <div className="font-bold break-words">{t.text}</div>
              </div>
              {canReply && !replying && (
                <button type="button" onClick={() => openReply(t.id)} className="shrink-0 mt-0.5 px-2 py-1 rounded-lg bg-violet-600 hover:bg-violet-500 text-[11px] font-black text-white cursor-pointer">
                  ↩ 답장
                </button>
              )}
            </div>
            {replying && (
              <form
                className="mt-1.5 flex items-center gap-1"
                onSubmit={(e) => {
                  e.preventDefault();
                  sendReply();
                }}
              >
                <input
                  ref={inputRef}
                  value={replyText}
                  maxLength={120}
                  onChange={(e) => setReplyText(e.target.value)}
                  // 게임 조작키(스페이스·방향키 등)로 새지 않게
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Escape') setReplyId(null);
                  }}
                  onKeyUp={(e) => e.stopPropagation()}
                  placeholder={`${t.member}에게 답장…`}
                  className="min-w-0 flex-1 rounded-lg bg-slate-900 border border-slate-600 px-2 py-1 text-[12px] text-white placeholder-slate-500 focus:outline-none focus:border-violet-400"
                />
                <button type="submit" disabled={!replyText.trim() || sending} className="shrink-0 px-2 py-1 rounded-lg bg-violet-600 text-[11px] font-black text-white disabled:opacity-40 cursor-pointer">
                  보내기
                </button>
                <button type="button" onClick={() => setReplyId(null)} className="shrink-0 px-1.5 py-1 rounded-lg bg-slate-700 text-[11px] font-black text-slate-200 cursor-pointer" aria-label="닫기">
                  ✕
                </button>
              </form>
            )}
            {replying && replyErr && <div className="mt-1 text-[11px] font-bold text-rose-300">{replyErr}</div>}
          </div>
        );
      })}
    </div>
  );
}
