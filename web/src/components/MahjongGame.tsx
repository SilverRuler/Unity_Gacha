import { useCallback, useEffect, useRef, useState } from 'react';
import AdminQuotaReset from './AdminQuotaReset';
import { sfx } from '../lib/sfx';

type Ctx = { member: string; clientId: string; getAdminCreds: () => { adminId: string; adminPw: string } };

const HAN_NUM = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
const Z_LABEL: Record<string, { char: string; sub: string; color: string }> = {
  '1z': { char: '東', sub: '동', color: '#1e3a8a' },
  '2z': { char: '南', sub: '남', color: '#1e3a8a' },
  '3z': { char: '西', sub: '서', color: '#1e3a8a' },
  '4z': { char: '北', sub: '북', color: '#1e3a8a' },
  '5z': { char: '白', sub: '백', color: '#475569' },
  '6z': { char: '發', sub: '발', color: '#15803d' },
  '7z': { char: '中', sub: '중', color: '#dc2626' },
};

function tileLabel(t: string): string {
  if (t.endsWith('z')) return Z_LABEL[t]?.sub || t;
  const n = t[0];
  if (t.endsWith('m')) return `${n}만`;
  if (t.endsWith('p')) return `${n}통`;
  if (t.endsWith('s')) return `${n}삭`;
  return t;
}

const PIN_POS: Record<number, Array<[number, number, string]>> = {
  1: [[20, 26, '#dc2626']],
  2: [[20, 15, '#1e3a8a'], [20, 37, '#15803d']],
  3: [[11, 13, '#1e3a8a'], [20, 26, '#dc2626'], [29, 39, '#15803d']],
  4: [[12, 15, '#1e3a8a'], [28, 15, '#15803d'], [12, 37, '#15803d'], [28, 37, '#1e3a8a']],
  5: [[11, 13, '#1e3a8a'], [29, 13, '#15803d'], [20, 26, '#dc2626'], [11, 39, '#15803d'], [29, 39, '#1e3a8a']],
  6: [[12, 12, '#15803d'], [28, 12, '#15803d'], [12, 26, '#dc2626'], [28, 26, '#dc2626'], [12, 40, '#dc2626'], [28, 40, '#dc2626']],
  7: [[10, 11, '#15803d'], [20, 14, '#15803d'], [30, 17, '#15803d'], [12, 28, '#dc2626'], [28, 28, '#dc2626'], [12, 40, '#dc2626'], [28, 40, '#dc2626']],
  8: [[12, 10, '#1e3a8a'], [28, 10, '#1e3a8a'], [12, 21, '#1e3a8a'], [28, 21, '#1e3a8a'], [12, 32, '#1e3a8a'], [28, 32, '#1e3a8a'], [12, 43, '#1e3a8a'], [28, 43, '#1e3a8a']],
  9: [[10, 11, '#15803d'], [20, 11, '#15803d'], [30, 11, '#15803d'], [10, 26, '#dc2626'], [20, 26, '#dc2626'], [30, 26, '#dc2626'], [10, 41, '#1e3a8a'], [20, 41, '#1e3a8a'], [30, 41, '#1e3a8a']],
};

const SOU_POS: Record<number, Array<[number, number, string]>> = {
  2: [[20, 15, '#15803d'], [20, 35, '#1e3a8a']],
  3: [[20, 14, '#15803d'], [12, 35, '#15803d'], [28, 35, '#15803d']],
  4: [[12, 15, '#1e3a8a'], [28, 15, '#15803d'], [12, 35, '#15803d'], [28, 35, '#1e3a8a']],
  5: [[11, 14, '#15803d'], [29, 14, '#1e3a8a'], [20, 25, '#dc2626'], [11, 36, '#1e3a8a'], [29, 36, '#15803d']],
  6: [[12, 15, '#15803d'], [20, 15, '#15803d'], [28, 15, '#15803d'], [12, 35, '#15803d'], [20, 35, '#15803d'], [28, 35, '#15803d']],
  7: [[20, 11, '#dc2626'], [11, 25, '#15803d'], [20, 25, '#15803d'], [29, 25, '#15803d'], [11, 39, '#1e3a8a'], [20, 39, '#1e3a8a'], [29, 39, '#1e3a8a']],
  8: [[10, 15, '#15803d'], [17, 15, '#15803d'], [23, 15, '#15803d'], [30, 15, '#15803d'], [10, 35, '#1e3a8a'], [17, 35, '#1e3a8a'], [23, 35, '#1e3a8a'], [30, 35, '#1e3a8a']],
  9: [[11, 11, '#dc2626'], [20, 11, '#1e3a8a'], [29, 11, '#15803d'], [11, 25, '#dc2626'], [20, 25, '#1e3a8a'], [29, 25, '#15803d'], [11, 39, '#dc2626'], [20, 39, '#1e3a8a'], [29, 39, '#15803d']],
};

export function MahjongTile({
  tile,
  small = false,
  highlight = false,
  back = false,
  onClick,
  disabled = false,
}: {
  tile?: string;
  small?: boolean;
  highlight?: boolean;
  back?: boolean;
  onClick?: () => void;
  disabled?: boolean;
}) {
  const sizeCls = small
    ? 'w-[28px] h-[39px] sm:w-[42px] sm:h-[58px]'
    : 'w-[40px] h-[56px] sm:w-[60px] sm:h-[84px]';
  if (back || !tile) {
    return (
      <div
        className={`${sizeCls} rounded-md bg-gradient-to-b from-emerald-600 to-emerald-800 border border-emerald-300/60 shadow-sm shrink-0`}
      />
    );
  }
  const suit = tile[tile.length - 1];
  const num = Number(tile.slice(0, -1));
  const inner = (
    <svg viewBox="0 0 40 52" className="w-full h-full">
      <rect x="1" y="1" width="38" height="50" rx="5" fill="#fffdf5" stroke={highlight ? '#f59e0b' : '#cbd5e1'} strokeWidth={highlight ? '2.5' : '1.2'} />
      {suit === 'm' && (
        <>
          <text x="20" y="21" textAnchor="middle" fontSize="16" fontWeight="900" fill="#1e293b" fontFamily="serif">
            {HAN_NUM[num]}
          </text>
          <text x="20" y="40" textAnchor="middle" fontSize="15" fontWeight="900" fill="#dc2626" fontFamily="serif">
            萬
          </text>
        </>
      )}
      {suit === 'p' &&
        (PIN_POS[num] || []).map(([cx, cy, col], i) => {
          const r = num === 1 ? 10.5 : num <= 3 ? 5.2 : num <= 5 ? 4.4 : 3.7;
          return (
            <g key={i}>
              <circle cx={cx} cy={cy} r={r} fill={col} />
              <circle cx={cx} cy={cy} r={r * 0.45} fill="#fffdf5" />
              <circle cx={cx} cy={cy} r={r * 0.2} fill={col} />
            </g>
          );
        })}
      {suit === 's' &&
        (num === 1 ? (
          <g>
            <circle cx="20" cy="24" r="9" fill="#15803d" opacity="0.18" />
            <text x="20" y="30" textAnchor="middle" fontSize="18" fontWeight="900" fill="#15803d">
              鳥
            </text>
          </g>
        ) : (
          (SOU_POS[num] || []).map(([cx, cy, col], i) => (
            <g key={i}>
              <rect x={cx - 1.8} y={cy - 6.5} width="3.6" height="13" rx="1.6" fill={col} />
              <line x1={cx - 1.8} y1={cy} x2={cx + 1.8} y2={cy} stroke="#fffdf5" strokeWidth="1" />
            </g>
          ))
        ))}
      {suit === 'z' &&
        (tile === '5z' ? (
          <rect x="9" y="10" width="22" height="32" rx="3" fill="none" stroke="#1e3a8a" strokeWidth="2.6" />
        ) : (
          <text x="20" y="33" textAnchor="middle" fontSize="22" fontWeight="900" fill={Z_LABEL[tile]?.color || '#1e293b'} fontFamily="serif">
            {Z_LABEL[tile]?.char || '?'}
          </text>
        ))}
      <text x="34" y="49" textAnchor="end" fontSize="7" fontWeight="700" fill="#64748b">
        {tileLabel(tile)}
      </text>
    </svg>
  );

  if (!onClick) {
    return (
      <div className={`${sizeCls} shrink-0 select-none drop-shadow`}>
        {inner}
      </div>
    );
  }
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`${sizeCls} shrink-0 select-none transition-transform cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed ${
        highlight ? '-translate-y-1.5 ring-2 ring-amber-400 rounded-md' : 'hover:-translate-y-1'
      }`}
      title={`${tileLabel(tile)} 버리기`}
    >
      {inner}
    </button>
  );
}

export function MahjongGame({ ctx, onClose }: { ctx: Ctx; onClose: () => void }) {
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;
  const [info, setInfo] = useState<{ used: number; limit: number } | null>(null);
  const [g, setG] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    if (!ctxRef.current.member) return;
    const d = await fetch(`/api/arcade/mahjong?member=${encodeURIComponent(ctxRef.current.member)}&_t=${Date.now()}`, { cache: 'no-store' })
      .then((r) => r.json())
      .catch(() => null);
    if (d?.success) {
      setInfo({ used: d.usedToday || 0, limit: d.dailyLimit || 15 });
      if (d.game) setG(d.game);
    }
  }, []);

  useEffect(() => {
    load();
    window.addEventListener('aial-quota-reset', load);
    return () => window.removeEventListener('aial-quota-reset', load);
  }, [load]);

  const act = async (body: Record<string, unknown>) => {
    if (busy) return;
    setBusy(true);
    setMsg('');
    const c = ctxRef.current;
    const r = await fetch('/api/arcade/mahjong', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, member: c.member, cid: c.clientId, ...c.getAdminCreds() }),
    }).catch(() => null);
    const data = r ? await r.json().catch(() => ({})) : { message: '네트워크 오류' };
    setBusy(false);
    if (!r || !r.ok) {
      setMsg(data?.message || '요청 실패');
      return;
    }
    if (data.game) {
      setG(data.game);
      if (data.game.done) {
        if (data.game.result === 'player') sfx.win();
        else if (data.game.result === 'ai') sfx.lose();
        else sfx.draw();
      } else {
        sfx.slap();
      }
    }
    load();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-2 sm:p-4" onClick={onClose}>
      <div className="w-full max-w-2xl sm:max-w-4xl lg:max-w-5xl max-h-[92vh] overflow-y-auto rounded-2xl border border-emerald-500/40 bg-slate-950 p-3 sm:p-5 text-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2 mb-3">
          <div>
            <h3 className="text-base sm:text-lg font-black text-emerald-300">🀄 미니 마작 (1:1 컴퓨터)</h3>
            <div className="text-[11px] text-slate-400">
              1판 = 가챠권 1장 · 승리 시 2장 · 유국(무승부) 1장 반환{info ? ` · 오늘 ${info.used}/${info.limit}판` : ''}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <AdminQuotaReset game="mahjong" member={ctx.member} />
            <button type="button" onClick={onClose} className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold cursor-pointer">
              닫기
            </button>
          </div>
        </div>

        {!g ? (
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 text-center space-y-3">
            <p className="text-xs text-slate-300 leading-relaxed">
              4몸통(같은 패 3장 또는 연속 숫자 3장) + 1머리(같은 패 2장), 혹은 7쌍(치또이)을 먼저 완성하면 승리합니다!
              <br />
              내 손패에서 버릴 패를 클릭하거나, <b>쯔모 / 론 / 펑 / 치</b> 버튼으로 대결하세요.
            </p>
            {msg && <div className="text-xs text-rose-400 font-bold">{msg}</div>}
            <button
              type="button"
              disabled={busy || !ctx.member}
              onClick={() => act({ action: 'start' })}
              className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 font-black text-sm disabled:opacity-50 cursor-pointer"
            >
              {busy ? '배패 중...' : '🀄 가챠권 1장 걸고 시작'}
            </button>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs text-slate-300 bg-slate-900/80 px-3 py-1.5 rounded-lg border border-slate-800">
              <span>컴퓨터 손패: {g.aiCount}장</span>
              <span className="font-mono text-emerald-300">남은 패산: {g.wallLeft}장</span>
            </div>

            {/* 컴퓨터 손패 (종료 시 공개) */}
            <div className="rounded-xl bg-emerald-950/30 border border-emerald-800/40 p-2.5">
              <div className="text-[10px] text-slate-400 mb-1">컴퓨터 패</div>
              <div className="flex flex-wrap gap-1">
                {g.done && Array.isArray(g.aiHand)
                  ? g.aiHand.map((t: string, i: number) => <MahjongTile key={`${t}_${i}`} tile={t} small />)
                  : Array.from({ length: g.aiCount || 13 }).map((_, i) => <MahjongTile key={i} back small />)}
              </div>
              <div className="text-[10px] text-slate-400 mt-2 mb-1">컴퓨터 버림패</div>
              <div className="flex flex-wrap gap-1 min-h-[40px]">
                {(g.aiDiscards || []).map((t: string, i: number) => (
                  <MahjongTile key={`${t}_${i}`} tile={t} small highlight={g.turn === 'player_claim' && i === g.aiDiscards.length - 1} />
                ))}
              </div>
            </div>

            {/* 내 버림패 */}
            <div className="rounded-xl bg-slate-900/70 border border-slate-800 p-2.5">
              <div className="text-[10px] text-slate-400 mb-1">내 버림패</div>
              <div className="flex flex-wrap gap-1 min-h-[40px]">
                {(g.playerDiscards || []).map((t: string, i: number) => (
                  <MahjongTile key={`${t}_${i}`} tile={t} small />
                ))}
              </div>
            </div>

            {/* 론 / 펑 / 치 선택 */}
            {g.turn === 'player_claim' && !g.done && (
              <div className="rounded-xl border border-amber-400/50 bg-amber-500/10 p-3 space-y-2">
                <div className="text-xs font-black text-amber-200 flex items-center gap-2">
                  <span>컴퓨터가 버린 패:</span>
                  <MahjongTile tile={g.pendingDiscard} small highlight />
                </div>
                <div className="flex flex-wrap gap-2">
                  {g.canRon && (
                    <button type="button" disabled={busy} onClick={() => act({ action: 'ron', id: g.id })} className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-black cursor-pointer">
                      ⚡ 론 (화료!)
                    </button>
                  )}
                  {g.canPon && (
                    <button type="button" disabled={busy} onClick={() => act({ action: 'pon', id: g.id })} className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-xs font-black cursor-pointer">
                      펑 (3장 모으기)
                    </button>
                  )}
                  {(g.chiOptions || []).map((pair: string[], idx: number) => (
                    <button
                      key={idx}
                      type="button"
                      disabled={busy}
                      onClick={() => act({ action: 'chi', id: g.id, pair })}
                      className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-xs font-black cursor-pointer"
                    >
                      치 ({tileLabel(pair[0])}·{tileLabel(pair[1])})
                    </button>
                  ))}
                  <button type="button" disabled={busy} onClick={() => act({ action: 'pass', id: g.id })} className="px-3 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-xs font-bold cursor-pointer">
                    패스 (내 패 뽑기)
                  </button>
                </div>
              </div>
            )}

            {/* 내 손패 & 부로 */}
            <div className="rounded-xl bg-emerald-950/40 border border-emerald-500/40 p-3">
              <div className="flex items-center justify-between gap-2 mb-2 flex-wrap">
                <span className="text-xs font-black text-emerald-200">
                  내 손패 {g.turn === 'player_discard' && !g.done ? '— 버릴 패를 클릭하세요' : ''}
                </span>
                {g.canTsumo && !g.done && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => act({ action: 'tsumo', id: g.id })}
                    className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-black animate-bounce cursor-pointer"
                  >
                    🎉 쯔모 (화료!)
                  </button>
                )}
              </div>

              {(g.playerMelds || []).length > 0 && (
                <div className="flex flex-wrap gap-2 mb-2 pb-2 border-b border-emerald-800/40">
                  {g.playerMelds.map((m: any, idx: number) => (
                    <div key={idx} className="flex gap-0.5 bg-slate-900/70 p-1 rounded-lg border border-slate-700">
                      {m.tiles.map((t: string, ti: number) => (
                        <MahjongTile key={ti} tile={t} small />
                      ))}
                    </div>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap gap-1.5">
                {(g.player || []).map((t: string, i: number) => (
                  <MahjongTile
                    key={`${t}_${i}`}
                    tile={t}
                    highlight={g.drawn === t && i === g.player.lastIndexOf(t)}
                    disabled={busy || g.done || g.turn !== 'player_discard'}
                    onClick={() => act({ action: 'discard', id: g.id, tile: t })}
                  />
                ))}
              </div>

              {!g.done && Array.isArray(g.waits) && g.waits.length > 0 && (
                <div className="mt-2.5 text-[11px] text-amber-300 font-bold">
                  🔥 텐파이! 대기패: {g.waits.map(tileLabel).join(', ')}
                </div>
              )}
            </div>

            {msg && <div className="text-xs text-rose-400 font-bold">{msg}</div>}

            {g.done && (
              <div className={`rounded-xl p-3 text-center border ${g.result === 'player' ? 'bg-emerald-500/20 border-emerald-400' : g.result === 'draw' ? 'bg-amber-500/15 border-amber-400/60' : 'bg-rose-500/15 border-rose-400/60'}`}>
                <div className="text-base font-black mb-1">
                  {g.result === 'player' ? `🎉 승리! (${g.winType}) · +${g.payout}장` : g.result === 'draw' ? `🤝 ${g.winType} · 1장 반환` : `😢 패배 (${g.winType})`}
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => act({ action: 'start' })}
                  className="mt-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-black cursor-pointer"
                >
                  🀄 다시 한 판 (가챠권 1장)
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
