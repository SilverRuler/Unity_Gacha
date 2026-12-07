/**
 * 🏆 시즌 랭킹 (12-07) — 이번 시즌 상품 획득 수 순위 (SOL 금액이 아니라 개수)
 *  서버: /api/arcade/season
 */
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Trophy, X } from 'lucide-react';

export type SeasonRow = { member: string; rank: number | null; prizes: number; rainbow: number; gold: number; lastAt: number };
export type SeasonData = { season: number; startAt: number; ranking: SeasonRow[] };

const MEDAL = ['👑', '🥈', '🥉'];
export const rankIcon = (rank: number | null) => (rank && rank <= 3 ? MEDAL[rank - 1] : '');

function fmtDate(ts: number) {
  if (!ts) return '';
  const k = new Date(ts + 9 * 3600 * 1000);
  return `${k.getUTCMonth() + 1}/${k.getUTCDate()}`;
}

export function SeasonRankButton({ data, me }: { data: SeasonData | null; me: string }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);
  const mine = data?.ranking.find((r) => r.member === me);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="shrink-0 px-3 py-1.5 rounded-full border text-[11px] font-black cursor-pointer hover:brightness-125 inline-flex items-center gap-1"
        style={{ borderColor: '#facc1599', background: '#facc151a', color: '#fff' }}
        title="이번 시즌 상품 획득 수 순위"
      >
        <Trophy className="w-3.5 h-3.5 text-amber-300" />
        랭킹{mine?.rank ? <span className="text-amber-200">· {rankIcon(mine.rank) || `${mine.rank}위`}</span> : null}
      </button>
      {open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div className="fixed inset-0 z-[200] flex items-center justify-center p-3 bg-black/85" onClick={() => setOpen(false)}>
            <div className="w-full max-w-md h-[min(88vh,640px)] flex flex-col rounded-3xl bg-slate-900 border border-amber-400/40 shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
              <div className="shrink-0 px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2">
                <div>
                  <div className="text-base font-black text-white flex items-center gap-1.5">
                    <Trophy className="w-4 h-4 text-amber-300" /> 시즌 {data?.season ?? ''} 랭킹
                  </div>
                  <div className="text-[11px] text-slate-400">
                    상품을 많이 뽑을수록 1위 · {data?.startAt ? `${fmtDate(data.startAt)}부터` : ''} (777 잭팟·운영자 지급 제외)
                  </div>
                </div>
                <button type="button" onClick={() => setOpen(false)} className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer" aria-label="닫기">
                  <X className="w-5 h-5" />
                </button>
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3 space-y-1.5 text-xs">
                {!data ? (
                  <p className="text-center text-slate-500 py-8">불러오는 중…</p>
                ) : (
                  data.ranking.map((r) => (
                    <div
                      key={r.member}
                      className={`flex items-center gap-2 rounded-xl border px-3 py-2 ${
                        r.member === me ? 'border-fuchsia-400/70 bg-fuchsia-500/10' : r.rank && r.rank <= 3 ? 'border-amber-400/50 bg-amber-500/10' : 'border-slate-800 bg-slate-950/60'
                      }`}
                    >
                      <span className="w-8 text-center text-base font-black text-amber-200">{r.rank ? rankIcon(r.rank) || r.rank : '-'}</span>
                      <span className="flex-1 min-w-0 truncate font-black text-white">
                        {r.member}
                        {r.member === me && <span className="ml-1 text-[10px] text-fuchsia-300">(나)</span>}
                      </span>
                      {(r.rainbow > 0 || r.gold > 0) && (
                        <span className="shrink-0 text-[10px] text-slate-300">
                          {r.rainbow > 0 && `🌈${r.rainbow} `}
                          {r.gold > 0 && `✨${r.gold}`}
                        </span>
                      )}
                      <span className="shrink-0 font-mono font-black text-amber-300">{r.prizes}개</span>
                    </div>
                  ))
                )}
              </div>
              <div className="shrink-0 px-4 py-2.5 border-t border-slate-800 text-[10px] text-slate-400 leading-snug">
                👑🥈🥉 1~3위는 로비 이름표에 메달이 붙어요. 같은 개수면 같은 순위 (표시 순서: 무지개 → 황금 → 먼저 달성).
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
}
