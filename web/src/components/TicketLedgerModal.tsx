/**
 * 🔔 가챠권 내역 (12-07) — 닉네임별로 가챠권이 어디서 들어오고 어디서 쓰였는지.
 *  서버: /api/gacha/ticket-ledger?member=&page= (가챠권이 바뀔 때마다 서버가 출처와 함께 자동 기록)
 */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight, Loader2, X } from 'lucide-react';
import { MEMBERS } from '@/constants/members';

type Item = { delta: number; after: number; source: string; at: number };
type Sum = { source: string; in: number; out: number };

function fmt(ts: number) {
  const k = new Date(ts + 9 * 3600 * 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(k.getUTCMonth() + 1)}/${p(k.getUTCDate())} ${p(k.getUTCHours())}:${p(k.getUTCMinutes())}`;
}

export function TicketLedgerButton({ member }: { member: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="shrink-0 px-3 py-1.5 rounded-full border text-[11px] font-black cursor-pointer hover:brightness-125"
        style={{ borderColor: '#38bdf899', background: '#38bdf81a', color: '#fff' }}
        title="가챠권이 어디서 들어오고 어디서 쓰였는지"
      >
        🔔 알림
      </button>
      {open && <TicketLedgerModal initialMember={member} onClose={() => setOpen(false)} />}
    </>
  );
}

export default function TicketLedgerModal({ initialMember, onClose }: { initialMember: string; onClose: () => void }) {
  const [member, setMember] = useState(initialMember || '');
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ balance: number; total: number; totalPages: number; items: Item[]; summary7d: Sum[] } | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => setPage(1), [member]);
  useEffect(() => {
    if (!member) return;
    let alive = true;
    setLoading(true);
    fetch(`/api/gacha/ticket-ledger?member=${encodeURIComponent(member)}&page=${page}&limit=20&_t=${Date.now()}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => alive && d?.success && setData(d))
      .catch(() => {})
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [member, page]);

  if (typeof document === 'undefined') return null;
  // 12-07: body 로 포털 + 흐림 없음 (3D 화면 위에서 스크롤 시 깜빡임 방지), 알림 창(z-200) 위에 뜨도록
  return createPortal(
    <div className="fixed inset-0 z-[210] flex items-center justify-center p-3 bg-black/85" onClick={onClose}>
      <div className="w-full max-w-lg h-[min(88vh,640px)] flex flex-col rounded-3xl bg-slate-900 border border-sky-500/40 shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
        <div className="shrink-0 px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2">
          <div>
            <div className="text-base font-black text-white">🔔 가챠권 내역</div>
            <div className="text-[11px] text-slate-400">가챠권이 어디서 들어오고 어디서 쓰였는지 (12/07 부터 기록)</div>
          </div>
          <button type="button" onClick={onClose} className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer" aria-label="닫기">
            <X className="w-5 h-5" />
          </button>
        </div>
        <div className="shrink-0 px-4 py-2 border-b border-slate-800 flex gap-1.5 overflow-x-auto">
          {MEMBERS.map((m) => (
            <button
              key={m.name}
              type="button"
              onClick={() => setMember(m.name)}
              className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-black border cursor-pointer ${
                member === m.name ? 'bg-sky-400 text-slate-950 border-sky-200' : 'bg-slate-950 text-slate-300 border-slate-700 hover:border-slate-500'
              }`}
            >
              {m.name}
            </button>
          ))}
        </div>
        <div className="flex-1 min-h-0 p-4 overflow-y-auto overscroll-contain space-y-3 text-xs">
          {!member ? (
            <p className="text-center text-slate-500 py-6">위에서 닉네임을 고르세요.</p>
          ) : loading && !data ? (
            <div className="py-8 flex justify-center text-slate-400"><Loader2 className="w-5 h-5 animate-spin" /></div>
          ) : data ? (
            <>
              <div className="flex items-center justify-between">
                <span className="font-black text-white">{member}</span>
                <span className="text-slate-300">보유 <b className="text-amber-300 text-sm">{data.balance}</b>장</span>
              </div>
              {data.summary7d.length > 0 && (
                <div className="rounded-xl bg-slate-950/70 border border-slate-800 p-2.5">
                  <div className="text-[11px] font-black text-slate-300 mb-1.5">최근 7일 출처별</div>
                  <div className="space-y-1">
                    {data.summary7d.map((s) => (
                      <div key={s.source} className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="text-slate-200 truncate">{s.source}</span>
                        <span className="shrink-0 font-mono">
                          {s.in > 0 && <b className="text-emerald-300">+{s.in}</b>}
                          {s.in > 0 && s.out > 0 && <span className="text-slate-600"> / </span>}
                          {s.out > 0 && <b className="text-rose-300">-{s.out}</b>}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {data.items.length === 0 ? (
                <p className="text-center text-slate-500 py-4">아직 기록이 없어요.</p>
              ) : (
                <div className="divide-y divide-slate-800/80 rounded-xl bg-slate-950/70 border border-slate-800">
                  {data.items.map((it, i) => (
                    <div key={i} className="px-3 py-2 flex items-center gap-2">
                      <span className={`w-12 shrink-0 font-mono font-black text-right ${it.delta > 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                        {it.delta > 0 ? `+${it.delta}` : it.delta}
                      </span>
                      <span className="flex-1 min-w-0 truncate text-slate-200">{it.source}</span>
                      <span className="shrink-0 text-[10px] text-slate-500 font-mono">→ {it.after}장</span>
                      <span className="shrink-0 text-[10px] text-slate-400 font-mono">{fmt(it.at)}</span>
                    </div>
                  ))}
                </div>
              )}
              {data.totalPages > 1 && (
                <div className="flex items-center justify-center gap-2">
                  <button type="button" disabled={page <= 1 || loading} onClick={() => setPage(page - 1)} className="w-7 h-7 inline-flex items-center justify-center rounded-lg bg-slate-800 border border-slate-700 disabled:opacity-35 cursor-pointer">
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <span className="text-[11px] text-slate-400 font-mono">{page} / {data.totalPages} · 총 {data.total}건</span>
                  <button type="button" disabled={page >= data.totalPages || loading} onClick={() => setPage(page + 1)} className="w-7 h-7 inline-flex items-center justify-center rounded-lg bg-slate-800 border border-slate-700 disabled:opacity-35 cursor-pointer">
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </>
          ) : null}
        </div>
      </div>
    </div>,
    document.body
  );
}
