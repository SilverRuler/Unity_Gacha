// 🎬 최근 UFO 가챠 모든 플레이 현황 (12-05)
//  - 당첨·꽝 구분 없이 모든 크레인 플레이의 리플레이 목록 (/api/gacha/plays). 꽝 리플레이는 30일 보관.
import { useCallback, useEffect, useState } from 'react';
import { getMachineLabel } from '@/constants/gacha';

// 12-05: 크레인 외 게임판 리플레이 라벨
const GAME_LABEL: Record<string, string> = {
  slot: '777 슬롯머신',
  janken: '짱켄맨',
  roulette: '룰렛',
  capsule: '캡슐토이 #15',
  pachinko: '파친코',
  medal: '메달 푸셔',
  holdem: '텍사스 홀덤',
  holdem_table: '멀티 홀덤',
  darts: '다트',
};
interface PlayRow {
  id: string;
  machineIndex: number;
  game?: string;
  member: string;
  won: boolean;
  boxLabel: string;
  rarity?: string;
  createdAt: number;
}

const PAGE = 10;
const GAME_TABS: { key: string; label: string }[] = [
  { key: 'all', label: '전체' },
  { key: 'crane', label: '크레인' },
  { key: 'slot', label: '777' },
  { key: 'janken', label: '짱켄맨' },
  { key: 'roulette', label: '룰렛' },
  { key: 'capsule', label: '캡슐토이' },
  { key: 'pachinko', label: '파친코' },
  { key: 'medal', label: '메달 푸셔' },
  { key: 'holdem', label: '홀덤' },
  { key: 'darts', label: '다트' },
];
const fmtTime = (t: number) =>
  new Date(t + 9 * 3600_000).toISOString().replace('T', ' ').slice(0, 16);

export default function AllPlaysFeed({ onReplay }: { onReplay: (replayId: string) => void }) {
  const [gameFilter, setGameFilter] = useState<string>('all');
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState<PlayRow[] | null>(null);
  const [total, setTotal] = useState(0);
  const load = useCallback(async () => {
    try {
      const gq = gameFilter !== 'all' ? `&game=${encodeURIComponent(gameFilter)}` : '';
      const r = await fetch(`/api/gacha/plays?offset=${(page - 1) * PAGE}&limit=${PAGE}${gq}`, { cache: 'no-store' });
      const d = await r.json();
      if (d?.success) {
        setRows(d.plays || []);
        setTotal(Number(d.total) || 0);
      }
    } catch {
      /* 다음 갱신 때 다시 */
    }
  }, [page, gameFilter]);
  useEffect(() => {
    load();
    // 첫 페이지는 새 플레이가 계속 올라오므로 주기적으로 갱신
    if (page !== 1) return;
    const t = setInterval(load, 20_000);
    return () => clearInterval(t);
  }, [load, page]);
  const pages = Math.max(1, Math.ceil(total / PAGE));

  const tabBar = (
    <div className="flex flex-wrap gap-1 mb-2.5">
      {GAME_TABS.map((t) => (
        <button
          key={t.key}
          type="button"
          onClick={() => {
            setGameFilter(t.key);
            setPage(1);
          }}
          className={`px-2.5 py-1 rounded-lg border text-[11px] font-black cursor-pointer transition-colors ${
            gameFilter === t.key
              ? 'bg-fuchsia-500/25 border-fuchsia-400 text-fuchsia-100'
              : 'bg-slate-900/90 border-slate-700 text-slate-400 hover:text-white'
          }`}
        >
          {t.label}
        </button>
      ))}
    </div>
  );

  if (!rows) return <>{tabBar}<p className="text-xs text-slate-500 py-4 text-center">불러오는 중...</p></>;
  if (rows.length === 0)
    return <>{tabBar}<p className="text-xs text-slate-500 py-4 text-center">이 게임에 아직 기록된 플레이가 없어요.</p></>;
  return (
    <>
      {tabBar}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        {rows.map((p) => (
          <div
            key={p.id}
            className={`p-3 rounded-xl bg-slate-950/80 border flex items-center justify-between gap-2 text-xs ${p.won ? 'border-amber-500/40' : 'border-slate-800'}`}
          >
            <div className="space-y-0.5 min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="font-black text-white">{p.member}</span>
                <span className="text-slate-400 truncate">· {GAME_LABEL[p.game || ''] || getMachineLabel(p.machineIndex)}</span>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
                {p.won ? (
                  <span className="px-1.5 py-0.5 rounded-md bg-amber-500/15 border border-amber-400/40 text-amber-200 font-bold">
                    {p.rarity === 'rainbow' ? '🌈 ' : p.rarity === 'gold' ? '✨ ' : '🎉 '}당첨 · {p.boxLabel}
                  </span>
                ) : (
                  <span className="px-1.5 py-0.5 rounded-md bg-slate-800 border border-slate-700 text-slate-300 font-bold">💨 꽝</span>
                )}
                <span className="text-slate-500 font-mono">{fmtTime(p.createdAt)}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onReplay(p.id)}
              className="px-2.5 py-1 rounded-lg bg-fuchsia-500/15 hover:bg-fuchsia-500/25 border border-fuchsia-500/40 text-fuchsia-200 font-bold text-[10px] shrink-0 cursor-pointer transition-colors"
              title="플레이 장면 다시 보기"
            >
              ▶ 리플레이
            </button>
          </div>
        ))}
      </div>
      <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between gap-2 text-[11px]">
        <span className="text-slate-400 font-mono">
          총 {total}판 · {page}/{pages} 페이지 <span className="text-slate-500">(꽝 리플레이는 30일 보관)</span>
        </span>
        <div className="flex gap-1">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((v) => Math.max(1, v - 1))}
            className="px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700 text-slate-300 font-bold disabled:opacity-40 cursor-pointer"
          >
            ◀ 이전
          </button>
          <button
            type="button"
            disabled={page >= pages}
            onClick={() => setPage((v) => Math.min(pages, v + 1))}
            className="px-2.5 py-1 rounded-lg bg-slate-800 border border-slate-700 text-slate-300 font-bold disabled:opacity-40 cursor-pointer"
          >
            다음 ▶
          </button>
        </div>
      </div>
    </>
  );
}
