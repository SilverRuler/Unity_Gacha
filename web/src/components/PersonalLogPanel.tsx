/**
 * 👤 개인 상황 (12-07) — 선택한 닉네임의 로그만 모아 보기. 개수 제한 없음 (3일 지난 보관 로그까지 이어서).
 *  서버: /api/gacha/logs?member=이름&page=N&limit=10
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp, ChevronsLeft, ChevronsRight, Loader2 } from 'lucide-react';

type Log = { id: string; message: string; createdAt: number };
const PAGE = 10;

function fmt(ts?: number | null): string {
  if (!ts) return '';
  const k = new Date(ts + 9 * 3600 * 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${String(k.getUTCFullYear()).slice(2)}/${p(k.getUTCMonth() + 1)}/${p(k.getUTCDate())} ${p(k.getUTCHours())}:${p(k.getUTCMinutes())}`;
}

export default function PersonalLogPanel({ member }: { member: string }) {
  const [expanded, setExpanded] = useState(false);
  const [page, setPage] = useState(1);
  const [logs, setLogs] = useState<Log[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const seq = useRef(0);

  const load = useCallback(
    async (pg: number, quiet = false) => {
      if (!member) return;
      const my = ++seq.current;
      if (!quiet) setLoading(true);
      try {
        const r = await fetch(`/api/gacha/logs?member=${encodeURIComponent(member)}&page=${pg}&limit=${PAGE}&_t=${Date.now()}`, { cache: 'no-store' });
        const d = await r.json();
        if (my !== seq.current) return;
        if (d?.success && Array.isArray(d.logs)) {
          setLogs(d.logs);
          setTotal(Number(d.totalCount) || 0);
        }
      } catch {
        /* 다음 갱신 때 다시 */
      } finally {
        if (my === seq.current) setLoading(false);
      }
    },
    [member]
  );

  useEffect(() => {
    setExpanded(false);
    setPage(1);
    setLogs([]);
    setTotal(0);
  }, [member]);

  useEffect(() => {
    if (!member) return;
    load(expanded ? page : 1, !expanded);
    // 접힌 상태 · 첫 페이지일 때만 15초마다 최신으로
    if (expanded && page !== 1) return;
    const t = setInterval(() => load(1, true), 15_000);
    return () => clearInterval(t);
  }, [member, expanded, page, load]);

  const pages = Math.max(1, Math.ceil(total / PAGE));
  const safePage = Math.min(page, pages);
  const latest = logs[0];

  return (
    <div className="rounded-xl bg-slate-900/90 border border-slate-800 text-xs text-slate-300 overflow-hidden">
      {!member ? (
        <div className="px-3 sm:px-4 py-2.5 leading-relaxed">
          👤 <strong className="text-violet-300 whitespace-nowrap">개인 상황:</strong> <span className="text-slate-500">위에서 닉네임을 선택하면 내 로그만 모아서 볼 수 있어요.</span>
        </div>
      ) : !expanded ? (
        <div className="px-3 sm:px-4 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 sm:gap-3">
          <div className="min-w-0 w-full sm:flex-1 leading-relaxed break-words">
            👤 <strong className="text-violet-300 whitespace-nowrap">개인 상황 ({member}):</strong>{' '}
            <span>{latest ? latest.message : loading ? '불러오는 중...' : '아직 기록이 없어요.'}</span>
          </div>
          <div className="flex items-center justify-end gap-2 shrink-0">
            {latest && <span className="text-[10px] text-slate-400 font-mono whitespace-nowrap">{fmt(latest.createdAt)}</span>}
            {total > 1 && (
              <button
                type="button"
                onClick={() => {
                  setPage(1);
                  setExpanded(true);
                }}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-violet-300 hover:text-violet-200 text-[10px] font-bold cursor-pointer transition-colors whitespace-nowrap"
              >
                <span>펼치기 ({total})</span>
                <ChevronDown className="w-3 h-3" />
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="p-3 sm:p-3.5 space-y-2.5">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2">
              <span className="font-black text-violet-300">👤 개인 상황 로그 ({member})</span>
              <span className="px-2 py-0.5 rounded-full bg-violet-500/15 border border-violet-500/30 text-violet-200 text-[10px] font-mono font-bold">총 {total}건</span>
            </div>
            <button
              type="button"
              onClick={() => {
                setExpanded(false);
                setPage(1);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white text-[11px] font-bold cursor-pointer transition-colors"
            >
              <ChevronUp className="w-3.5 h-3.5" />
              <span>접기</span>
            </button>
          </div>
          {loading ? (
            <div className="py-6 flex items-center justify-center gap-2 text-slate-400">
              <Loader2 className="w-4 h-4 animate-spin text-violet-400" />
              <span>로그를 불러오는 중...</span>
            </div>
          ) : logs.length === 0 ? (
            <p className="py-3 text-center text-slate-500">기록된 로그가 없습니다.</p>
          ) : (
            <div className="divide-y divide-slate-800/80 rounded-lg bg-slate-950/70 border border-slate-800/80">
              {logs.map((l, i) => (
                <div key={l.id || i} className="px-3 py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 sm:gap-3">
                  <span className="min-w-0 w-full sm:flex-1 text-slate-200 leading-snug break-words">{l.message}</span>
                  <span className="text-[10px] text-slate-400 font-mono whitespace-nowrap shrink-0 self-end sm:self-center">{fmt(l.createdAt)}</span>
                </div>
              ))}
            </div>
          )}
          <div className="pt-1 flex flex-col sm:flex-row items-center justify-between gap-2">
            <span className="text-[10px] text-slate-400 font-mono">
              {total > 0 ? `${(safePage - 1) * PAGE + 1}–${Math.min(safePage * PAGE, total)} / 총 ${total}건 (${safePage}/${pages} 페이지)` : '0건'}
            </span>
            {pages > 1 && (
              <div className="flex items-center gap-1">
                {[
                  { icon: <ChevronsLeft className="w-3.5 h-3.5" />, to: 1, dis: safePage <= 1 },
                  { icon: <ChevronLeft className="w-3.5 h-3.5" />, to: safePage - 1, dis: safePage <= 1 },
                  { icon: <ChevronRight className="w-3.5 h-3.5" />, to: safePage + 1, dis: safePage >= pages },
                  { icon: <ChevronsRight className="w-3.5 h-3.5" />, to: pages, dis: safePage >= pages },
                ].map((b, i) => (
                  <button
                    key={i}
                    type="button"
                    disabled={b.dis || loading}
                    onClick={() => setPage(b.to)}
                    className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white disabled:opacity-35 cursor-pointer"
                  >
                    {b.icon}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
