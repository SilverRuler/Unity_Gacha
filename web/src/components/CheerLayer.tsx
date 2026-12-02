import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * 응원 이모지: 같은 기계를 보고 있는 모든 사람(플레이어 포함) 화면에 떠오른다.
 * 공정성과 무관한 꾸미기 기능 — 서버는 최근 12초 분량만 메모리에 들고 있고, 1.5초마다 폴링한다.
 */
const EMOJIS = ['👏', '🔥', '😱', '🍀', '💪', '😂', '❤️', '🎉'];
const POLL_MS = 1500;

interface Bubble {
  id: string;
  emoji: string;
  member: string;
  x: number;
  born: number;
  mine: boolean;
}

export function CheerLayer({ machineIndex, member, sandbox }: { machineIndex: number; member: string; sandbox: boolean }) {
  const [bubbles, setBubbles] = useState<Bubble[]>([]);
  const [open, setOpen] = useState(false);
  const seen = useRef<Set<string>>(new Set());
  const sinceRef = useRef(0);
  const lastSend = useRef(0);

  const push = useCallback((id: string, emoji: string, who: string, mine: boolean) => {
    if (seen.current.has(id)) return;
    seen.current.add(id);
    if (seen.current.size > 400) seen.current = new Set([...seen.current].slice(-200));
    const b: Bubble = { id, emoji, member: who, x: 8 + Math.random() * 74, born: Date.now(), mine };
    setBubbles((prev) => [...prev.slice(-24), b]);
    setTimeout(() => setBubbles((prev) => prev.filter((p) => p.id !== id)), 2900);
  }, []);

  // 기계를 바꾸면 이전 기계 응원은 버린다
  useEffect(() => {
    sinceRef.current = Date.now() - 3000;
    setBubbles([]);
  }, [machineIndex]);

  useEffect(() => {
    if (sandbox) return;
    let stop = false;
    const poll = async () => {
      if (document.hidden) return;
      try {
        const r = await fetch(`/api/gacha/cheer?machineIndex=${machineIndex}&since=${sinceRef.current}`, { cache: 'no-store' });
        const d = await r.json();
        if (stop || !d?.success) return;
        for (const c of d.cheers || []) {
          sinceRef.current = Math.max(sinceRef.current, c.ts);
          push(c.id, c.emoji, c.member, false);
        }
      } catch {}
    };
    void poll();
    const t = setInterval(poll, POLL_MS);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [machineIndex, sandbox, push]);

  const send = async (emoji: string) => {
    const now = Date.now();
    if (now - lastSend.current < 650) return;
    lastSend.current = now;
    const localId = `local_${now}`;
    push(localId, emoji, member || '나', true);
    if (sandbox) return;
    try {
      const r = await fetch('/api/gacha/cheer', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ machineIndex, member, emoji }),
      });
      const d = await r.json();
      // 내 응원은 이미 띄웠으니 폴링으로 다시 오면 무시
      if (d?.cheer?.id) seen.current.add(d.cheer.id);
    } catch {}
  };

  return (
    <>
      <style>{`
        @keyframes aial-cheer-rise {
          0% { transform: translateY(0) scale(0.6); opacity: 0; }
          12% { transform: translateY(-18px) scale(1.15); opacity: 1; }
          75% { opacity: 1; }
          100% { transform: translateY(-170px) scale(1); opacity: 0; }
        }
      `}</style>
      <div className="absolute inset-0 z-[25] pointer-events-none overflow-hidden">
        {bubbles.map((b) => (
          <div
            key={b.id}
            className="absolute bottom-12 flex flex-col items-center"
            style={{ left: `${b.x}%`, animation: 'aial-cheer-rise 2.8s ease-out forwards' }}
          >
            <span className="text-3xl sm:text-4xl drop-shadow-[0_2px_6px_rgba(0,0,0,0.6)]">{b.emoji}</span>
            <span
              className={`mt-0.5 px-1.5 py-px rounded-md text-[9px] sm:text-[10px] font-black whitespace-nowrap ${
                b.mine ? 'bg-emerald-500/85 text-slate-950' : 'bg-slate-950/75 text-slate-100'
              }`}
            >
              {b.member}
            </span>
          </div>
        ))}
      </div>
      <div className="absolute bottom-2.5 right-2.5 z-30 flex items-center gap-1">
        {open && (
          <div className="flex items-center gap-0.5 px-1.5 py-1 rounded-2xl bg-slate-950/85 border border-slate-700 backdrop-blur-sm shadow-lg">
            {EMOJIS.map((e) => (
              <button
                key={e}
                type="button"
                onClick={() => send(e)}
                className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl text-lg sm:text-xl hover:bg-slate-800 active:scale-90 transition-transform cursor-pointer"
                aria-label={`응원 ${e}`}
              >
                {e}
              </button>
            ))}
          </div>
        )}
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          className={`h-9 px-2.5 rounded-2xl border text-[11px] font-black shadow-lg cursor-pointer transition-colors ${
            open ? 'bg-pink-500 border-pink-200 text-white' : 'bg-slate-950/85 border-pink-400/60 text-pink-200 hover:bg-slate-900'
          }`}
          title="응원 이모지 보내기 (보고 있는 모두에게 표시)"
        >
          {open ? '✕' : '📣 응원'}
        </button>
      </div>
    </>
  );
}
