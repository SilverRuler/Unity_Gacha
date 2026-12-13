import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
  size = 'hand',
  highlight = false,
  sideways = false,
  back = false,
  onClick,
  disabled = false,
}: {
  tile?: string;
  size?: 'hand' | 'small' | 'tiny';
  highlight?: boolean;
  sideways?: boolean;
  back?: boolean;
  onClick?: () => void;
  disabled?: boolean;
}) {
  const sizeCls =
    size === 'tiny'
      ? 'w-[22px] h-[30px] sm:w-[30px] sm:h-[42px]'
      : size === 'small'
        ? 'w-[28px] h-[39px] sm:w-[40px] sm:h-[56px]'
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
      <rect x="1" y="1" width="38" height="50" rx="5" fill="#fffdf5" stroke={highlight ? '#f59e0b' : '#cbd5e1'} strokeWidth={highlight ? '2.8' : '1.2'} />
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

  const rotCls = sideways ? 'rotate-90 mx-1' : '';
  if (!onClick) {
    return (
      <div className={`${sizeCls} ${rotCls} shrink-0 select-none drop-shadow`}>
        {inner}
      </div>
    );
  }
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className={`${sizeCls} ${rotCls} shrink-0 select-none transition-transform cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
        highlight ? '-translate-y-1.5 ring-2 ring-amber-400 rounded-md' : 'hover:-translate-y-1'
      }`}
      title={`${tileLabel(tile)} 버리기`}
    >
      {inner}
    </button>
  );
}

function SeatBox({ seat, isCurrent, compact = false }: { seat: any; isCurrent: boolean; compact?: boolean }) {
  if (!seat || !seat.name) {
    return (
      <div className="rounded-xl border border-dashed border-slate-700 bg-slate-900/40 p-2 text-center text-xs text-slate-500">
        {seat?.wind || ''} 빈 자리
      </div>
    );
  }
  return (
    <div className={`rounded-xl border p-2 ${isCurrent ? 'border-amber-400 bg-amber-500/10' : 'border-slate-800 bg-slate-900/75'}`}>
      <div className="flex items-center justify-between gap-1 text-[11px] font-black mb-1">
        <span className="truncate">
          <span className="text-emerald-300 mr-1">{seat.wind}</span>
          <span className="text-white">{seat.name}</span>
          {seat.riichi && <span className="ml-1 px-1.5 py-0.5 rounded bg-rose-600 text-[9px] text-white">리치</span>}
        </span>
        <span className="font-mono text-amber-300 shrink-0">{Number(seat.score || 25000).toLocaleString()}</span>
      </div>
      {seat.melds?.length > 0 && (
        <div className="flex flex-wrap gap-1 mb-1">
          {seat.melds.map((m: any, i: number) => (
            <div key={i} className="flex gap-0.5 bg-slate-950/80 px-1 py-0.5 rounded border border-slate-700">
              {m.tiles.map((t: string, ti: number) => (
                <MahjongTile key={ti} tile={t} size="tiny" back={m.type === 'ankan' && (ti === 0 || ti === 3)} />
              ))}
            </div>
          ))}
        </div>
      )}
      <div className="flex flex-wrap gap-0.5 min-h-[30px]">
        {(seat.discards || []).map((t: string, i: number) => (
          <MahjongTile key={`${t}_${i}`} tile={t} size={compact ? 'tiny' : 'small'} sideways={seat.riichiDiscardIdx === i} />
        ))}
      </div>
    </div>
  );
}

export function MahjongGame({ ctx, onClose }: { ctx: Ctx; onClose: () => void }) {
  const ctxRef = useRef(ctx);
  ctxRef.current = ctx;
  const [tab, setTab] = useState<'ai4' | 'multi'>('ai4');
  const [showRules, setShowRules] = useState(false);

  // 1 vs 3 AI 상태
  const [info, setInfo] = useState<{ used: number; limit: number } | null>(null);
  const [g, setG] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [riichiMode, setRiichiMode] = useState(false);

  // 4인 멀티 테이블 상태
  const [table, setTable] = useState<any>(null);
  const [mBusy, setMBusy] = useState(false);
  const [mMsg, setMMsg] = useState('');
  const [mRiichiMode, setMRiichiMode] = useState(false);
  const [tickNow, setTickNow] = useState(() => Date.now());

  useEffect(() => {
    const t = setInterval(() => setTickNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);

  const loadAi = useCallback(async () => {
    if (!ctxRef.current.member) return;
    const d = await fetch(`/api/arcade/mahjong?member=${encodeURIComponent(ctxRef.current.member)}&_t=${Date.now()}`, { cache: 'no-store' })
      .then((r) => r.json())
      .catch(() => null);
    if (d?.success) {
      setInfo({ used: d.usedToday || 0, limit: d.dailyLimit || 15 });
      if (d.game) setG(d.game);
    }
  }, []);

  const loadMulti = useCallback(async () => {
    const d = await fetch(`/api/arcade/mahjong-table?member=${encodeURIComponent(ctxRef.current.member || '')}&_t=${Date.now()}`, { cache: 'no-store' })
      .then((r) => r.json())
      .catch(() => null);
    if (d?.success && d.table) setTable(d.table);
  }, []);

  useEffect(() => {
    loadAi();
    window.addEventListener('aial-quota-reset', loadAi);
    return () => window.removeEventListener('aial-quota-reset', loadAi);
  }, [loadAi]);

  useEffect(() => {
    if (tab !== 'multi') return;
    loadMulti();
    const iv = setInterval(loadMulti, 1000);
    return () => clearInterval(iv);
  }, [tab, loadMulti]);

  const actAi = async (body: Record<string, unknown>) => {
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
    setRiichiMode(false);
    if (!r || !r.ok) {
      setMsg(data?.message || '요청 실패');
      return;
    }
    if (data.game) {
      setG(data.game);
      if (data.game.done) {
        if (data.game.winnerSeat === data.game.playerSeat) sfx.win();
        else if (data.game.winnerSeat === null) sfx.draw();
        else sfx.lose();
      } else {
        sfx.slap();
      }
    }
    loadAi();
  };

  const actMulti = async (body: Record<string, unknown>) => {
    if (mBusy) return;
    setMBusy(true);
    setMMsg('');
    const c = ctxRef.current;
    const r = await fetch('/api/arcade/mahjong-table', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, member: c.member, cid: c.clientId, ...c.getAdminCreds() }),
    }).catch(() => null);
    const data = r ? await r.json().catch(() => ({})) : { message: '네트워크 오류' };
    setMBusy(false);
    setMRiichiMode(false);
    if (!r || !r.ok) {
      setMMsg(data?.message || '요청 실패');
      return;
    }
    if (data.table) {
      setTable(data.table);
      if (data.table.phase === 'done') {
        if (data.table.winnerSeat === data.table.mySeat) sfx.win();
        else if (data.table.winnerSeat === null) sfx.draw();
        else sfx.lose();
      } else {
        sfx.slap();
      }
    }
  };

  const orderedAiSeats = useMemo(() => {
    if (!g?.seats) return null;
    const p = g.playerSeat ?? 0;
    return {
      me: g.seats[p],
      right: g.seats[(p + 1) % 4],
      top: g.seats[(p + 2) % 4],
      left: g.seats[(p + 3) % 4],
    };
  }, [g]);

  const orderedMultiSeats = useMemo(() => {
    if (!table?.seats) return null;
    const p = table.mySeat >= 0 ? table.mySeat : 0;
    return {
      me: table.seats[p],
      right: table.seats[(p + 1) % 4],
      top: table.seats[(p + 2) % 4],
      left: table.seats[(p + 3) % 4],
    };
  }, [table]);

  const multiSecLeft = table?.deadline ? Math.max(0, Math.ceil((table.deadline - tickNow) / 1000)) : 0;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-2 sm:p-4" onClick={onClose}>
      <div className="w-full max-w-2xl sm:max-w-5xl max-h-[93vh] overflow-y-auto rounded-2xl border border-emerald-500/40 bg-slate-950 p-3 sm:p-5 text-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-2 mb-3 flex-wrap">
          <div>
            <h3 className="text-base sm:text-lg font-black text-emerald-300">🀄 정식 리치마작 (4인 테이블)</h3>
            <div className="text-[11px] text-slate-400">
              1역 이상 필수 · 리치(일발·우라도라) · 도라 · 후리텐 · 상가 치/전원 펑 적용
            </div>
          </div>
          <div className="flex items-center gap-2">
            <AdminQuotaReset game="mahjong" member={ctx.member} />
            <button type="button" onClick={onClose} className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold cursor-pointer">
              닫기
            </button>
          </div>
        </div>

        {/* 마작 룰 보기 (대전 선택 위) */}
        <div className="mb-2.5">
          <button
            type="button"
            onClick={() => setShowRules((v) => !v)}
            className="w-full py-2 px-3 rounded-xl border border-amber-400/40 bg-amber-500/10 hover:bg-amber-500/20 text-xs font-black text-amber-200 flex items-center justify-between cursor-pointer transition-colors"
          >
            <span>📖 마작 룰 & 족보 보기 (처음 하시는 분 필독!)</span>
            <span>{showRules ? '▲ 접기' : '▼ 펼치기'}</span>
          </button>
          {showRules && (
            <div className="mt-2 rounded-xl border border-slate-700 bg-slate-900/90 p-3.5 text-xs text-slate-200 space-y-2.5 leading-relaxed">
              <div>
                <div className="font-black text-emerald-300 mb-1">1. 기본 목표 — 14장으로 [4몸통 + 1머리] 만들기</div>
                <ul className="list-disc pl-4 space-y-0.5 text-slate-300">
                  <li><b>몸통 (3장)</b>: 같은 패 3장(예: 5만·5만·5만) 또는 연속 숫자 3장(예: 3통·4통·5통)</li>
                  <li><b>머리 (2장)</b>: 같은 패 2장(예: 동·동) · <i>예외: 2장씩 7쌍(치또이츠)도 가능!</i></li>
                  <li>매 턴 1장 뽑고 필요 없는 패 1장을 버립니다. 화료까지 1장 남으면 <b>텐파이(대기패)</b>가 표시됩니다.</li>
                </ul>
              </div>
              <div>
                <div className="font-black text-cyan-300 mb-1">2. 주요 버튼 설명 (울기 & 리치)</div>
                <ul className="list-disc pl-4 space-y-0.5 text-slate-300">
                  <li><b>🔥 리치 선언</b>: 남의 패를 먹지 않고(치/펑 X) 1장만 남았을 때 선언! 이후 자동으로 진행되며 보너스(우라도라)가 붙습니다.</li>
                  <li><b>치</b>: 바로 왼쪽 사람(상가)이 버린 패로 연속 3장 만들기 / <b>펑</b>: 누가 버린 패든 같은 패 3장 만들기</li>
                  <li><b>쯔모</b>: 내가 직접 뽑아서 완성 / <b>론</b>: 상대가 버린 패로 완성 (단, 내가 버린 적 있는 패로는 론 불가 = <b>후리텐</b>)</li>
                </ul>
              </div>
              <div>
                <div className="font-black text-amber-300 mb-1">3. 핵심 족보 (최소 1개는 있어야 승리 가능!)</div>
                <div className="grid sm:grid-cols-2 gap-1.5 text-[11px] text-slate-300">
                  <div className="rounded-lg bg-slate-950/70 p-2 border border-slate-800">
                    <b className="text-white">[1판 — 제일 쉬움]</b>
                    <div>• <b>리치</b>: 치/펑 없이 텐파이 선언</div>
                    <div>• <b>멘젠쯔모</b>: 치/펑 없이 직접 뽑아 화료</div>
                    <div>• <b>탕야오</b>: 1·9·한자패 없이 2~8 숫자만 사용</div>
                    <div>• <b>역패</b>: 백·발·중·동·내 바람 패 3장 모으기</div>
                    <div>• <b>핑후</b>: 치/펑 없이 전부 연속 3장 + 양면 대기</div>
                  </div>
                  <div className="rounded-lg bg-slate-950/70 p-2 border border-slate-800">
                    <b className="text-amber-200">[2판 이상 — 고득점]</b>
                    <div>• <b>치또이츠(2판)</b>: 서로 다른 패 2장씩 7쌍</div>
                    <div>• <b>또이또이(2판)</b>: 4몸통 전부 같은 패 3장씩</div>
                    <div>• <b>혼일색(3판) / 청일색(6판)</b>: 한 무늬(+한자)만</div>
                    <div>• <b>도라(보너스)</b>: 상단 도라 표시패의 다음 패 보유 시 +1판</div>
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* 모드 탭 */}
        <div className="grid grid-cols-2 gap-1.5 mb-3">
          <button
            type="button"
            onClick={() => setTab('ai4')}
            className={`py-2 rounded-xl text-xs font-black border cursor-pointer ${tab === 'ai4' ? 'bg-emerald-600/30 border-emerald-400 text-emerald-100' : 'bg-slate-900 border-slate-700 text-slate-400'}`}
          >
            🤖 1 vs 3 AI (단판 · 1장{info ? ` · ${info.used}/${info.limit}` : ''})
          </button>
          <button
            type="button"
            onClick={() => setTab('multi')}
            className={`py-2 rounded-xl text-xs font-black border cursor-pointer ${tab === 'multi' ? 'bg-cyan-600/30 border-cyan-400 text-cyan-100' : 'bg-slate-900 border-slate-700 text-slate-400'}`}
          >
            👥 4인 멀티 테이블 ({table?.seats?.filter((s: any) => s?.name).length || 0}/4명)
          </button>
        </div>

        {/* ───────── TAB 1: 1 vs 3 AI ───────── */}
        {tab === 'ai4' && (
          <>
            {!g ? (
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 text-center space-y-3">
                <p className="text-xs text-slate-300 leading-relaxed">
                  혼자서 바로 <b>정식 4인 리치마작(1 vs 3 AI)</b>을 플레이합니다! (입장료 1장 · 하루 {info?.limit || 15}판)
                  <br />
                  화료 보상: 기본 <b>+2장</b> · 만관(5판) <b>+3장</b> · 하네만(6~7판) <b>+4장</b> · 배만↑(8판↑) <b>+5장</b> · 유국 텐파이 1장 반환
                </p>
                {msg && <div className="text-xs text-rose-400 font-bold">{msg}</div>}
                <button
                  type="button"
                  disabled={busy || !ctx.member}
                  onClick={() => actAi({ action: 'start' })}
                  className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 font-black text-sm disabled:opacity-50 cursor-pointer"
                >
                  {busy ? '배패 중...' : '🀄 가챠권 1장 걸고 4인 마작 시작'}
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                {/* 중앙 정보 바: 도라 & 패산 */}
                <div className="flex items-center justify-between gap-2 flex-wrap bg-slate-900/80 px-3 py-2 rounded-xl border border-slate-800 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="text-slate-400 font-bold">도라 표시:</span>
                    <div className="flex gap-1">
                      {(g.doraIndicators || []).map((t: string, i: number) => (
                        <MahjongTile key={i} tile={t} size="tiny" highlight />
                      ))}
                    </div>
                    {(g.uraIndicators || []).length > 0 && (
                      <>
                        <span className="text-rose-300 font-bold ml-2">우라도라:</span>
                        <div className="flex gap-1">
                          {g.uraIndicators.map((t: string, i: number) => (
                            <MahjongTile key={i} tile={t} size="tiny" highlight />
                          ))}
                        </div>
                      </>
                    )}
                  </div>
                  <div className="font-mono text-emerald-300 font-bold">남은 패산: {g.wallLeft}장</div>
                </div>

                {/* 3명의 AI 좌석 (상가·대가·하가) */}
                {orderedAiSeats && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <SeatBox seat={orderedAiSeats.left} isCurrent={g.currentSeat === orderedAiSeats.left.seat} compact />
                    <SeatBox seat={orderedAiSeats.top} isCurrent={g.currentSeat === orderedAiSeats.top.seat} compact />
                    <SeatBox seat={orderedAiSeats.right} isCurrent={g.currentSeat === orderedAiSeats.right.seat} compact />
                  </div>
                )}

                {/* 내 버림패 */}
                {orderedAiSeats && <SeatBox seat={orderedAiSeats.me} isCurrent={g.currentSeat === orderedAiSeats.me.seat} />}

                {/* 울기 / 론 선택 */}
                {g.turn === 'player_claim' && !g.done && g.pendingDiscard && (
                  <div className="rounded-xl border border-amber-400/50 bg-amber-500/10 p-3 space-y-2">
                    <div className="text-xs font-black text-amber-200 flex items-center gap-2">
                      <span>{g.seats[g.pendingDiscard.fromSeat]?.name} 버림패:</span>
                      <MahjongTile tile={g.pendingDiscard.tile} size="small" highlight />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {g.canRon && (
                        <button type="button" disabled={busy} onClick={() => actAi({ action: 'ron', id: g.id })} className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-black cursor-pointer">
                          ⚡ 론 (화료!)
                        </button>
                      )}
                      {g.canPon && (
                        <button type="button" disabled={busy} onClick={() => actAi({ action: 'pon', id: g.id })} className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-xs font-black cursor-pointer">
                          펑
                        </button>
                      )}
                      {(g.chiOptions || []).map((pair: string[], idx: number) => (
                        <button key={idx} type="button" disabled={busy} onClick={() => actAi({ action: 'chi', id: g.id, pair })} className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-xs font-black cursor-pointer">
                          치 ({tileLabel(pair[0])}·{tileLabel(pair[1])})
                        </button>
                      ))}
                      <button type="button" disabled={busy} onClick={() => actAi({ action: 'pass', id: g.id })} className="px-3 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-xs font-bold cursor-pointer">
                        패스
                      </button>
                    </div>
                  </div>
                )}

                {/* 내 손패 */}
                <div className="rounded-xl bg-emerald-950/40 border border-emerald-500/40 p-3">
                  <div className="flex items-center justify-between gap-2 mb-2 flex-wrap">
                    <span className="text-xs font-black text-emerald-200">
                      내 손패 ({orderedAiSeats?.me?.wind})
                      {g.turn === 'player_discard' && !g.done ? (riichiMode ? ' — 🔥 리치 선언할 패를 선택하세요!' : ' — 버릴 패를 클릭하세요') : ''}
                    </span>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {g.canTsumo && !g.done && (
                        <button type="button" disabled={busy} onClick={() => actAi({ action: 'tsumo', id: g.id })} className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-black animate-bounce cursor-pointer">
                          🎉 쯔모 (화료!)
                        </button>
                      )}
                      {(g.riichiCandidates || []).length > 0 && !g.done && (
                        <button
                          type="button"
                          onClick={() => setRiichiMode((v) => !v)}
                          className={`px-3 py-1.5 rounded-lg text-xs font-black cursor-pointer ${riichiMode ? 'bg-amber-400 text-slate-950' : 'bg-rose-700 hover:bg-rose-600 text-white'}`}
                        >
                          {riichiMode ? '리치 취소' : '🔥 리치 선언'}
                        </button>
                      )}
                      {(g.ankanOptions || []).map((t: string) => (
                        <button key={t} type="button" disabled={busy} onClick={() => actAi({ action: 'ankan', id: g.id, tile: t })} className="px-2.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-black cursor-pointer">
                          안깡 ({tileLabel(t)})
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap gap-1.5">
                    {(orderedAiSeats?.me?.hand || []).map((t: string, i: number) => {
                      const isDrawn = g.drawn === t && i === (orderedAiSeats?.me?.hand || []).lastIndexOf(t);
                      const isRiichiCand = (g.riichiCandidates || []).includes(t);
                      const dis =
                        busy ||
                        g.done ||
                        g.turn !== 'player_discard' ||
                        (Boolean(orderedAiSeats?.me?.riichi) && g.drawn && !isDrawn) ||
                        (riichiMode && !isRiichiCand);
                      return (
                        <MahjongTile
                          key={`${t}_${i}`}
                          tile={t}
                          size="hand"
                          highlight={riichiMode ? isRiichiCand : isDrawn}
                          disabled={dis}
                          onClick={() => actAi({ action: riichiMode ? 'riichi' : 'discard', id: g.id, tile: t })}
                        />
                      );
                    })}
                  </div>

                  {!g.done && Array.isArray(g.waits) && g.waits.length > 0 && (
                    <div className="mt-2.5 text-[11px] font-bold flex items-center gap-2 flex-wrap">
                      <span className="text-amber-300">🔥 텐파이 대기패: {g.waits.map(tileLabel).join(', ')}</span>
                      {g.furiten && <span className="px-2 py-0.5 rounded bg-rose-600/80 text-white">⚠️ 후리텐 (론 불가 · 쯔모만 가능)</span>}
                    </div>
                  )}
                </div>

                {msg && <div className="text-xs text-rose-400 font-bold">{msg}</div>}

                {g.done && (
                  <div className={`rounded-xl p-3 text-center border ${g.winnerSeat === g.playerSeat ? 'bg-emerald-500/20 border-emerald-400' : g.winnerSeat === null ? 'bg-amber-500/15 border-amber-400/60' : 'bg-rose-500/15 border-rose-400/60'}`}>
                    <div className="text-base font-black mb-1">
                      {g.winnerSeat === g.playerSeat
                        ? `🎉 승리! ${g.winType} · +${g.payout}장`
                        : g.winnerSeat === null
                          ? `🤝 ${g.winType}${g.payout > 0 ? ` (+${g.payout}장)` : ''}`
                          : `😢 패배 (${g.winType})`}
                    </div>
                    {g.yaku && (
                      <div className="text-xs text-amber-200 mb-2">
                        <b>{g.yaku.tier} ({g.yaku.han}판 · {g.yaku.points.toLocaleString()}점)</b> — {g.yaku.yakus.map((y: any) => `${y.name}(${y.han})`).join(' · ')}
                      </div>
                    )}
                    <button type="button" disabled={busy} onClick={() => actAi({ action: 'start' })} className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-black cursor-pointer">
                      🀄 다시 한 판 (가챠권 1장)
                    </button>
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {/* ───────── TAB 2: 4인 멀티 테이블 ───────── */}
        {tab === 'multi' && (
          <div className="space-y-3">
            {!table || table.phase === 'waiting' ? (
              <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4 space-y-3">
                <div className="text-center">
                  <div className="text-sm font-black text-cyan-200">👥 멤버 4명이 모이면 자동으로 정식 리치마작이 시작됩니다!</div>
                  <div className="text-[11px] text-slate-400 mt-1">참가비 각 1장 (총 4장 풀) → 화료자가 4장 독식 · 대기 중 퇴장 시 1장 즉시 환불</div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {(table?.seats || [{ seat: 0, wind: '동(東)' }, { seat: 1, wind: '남(南)' }, { seat: 2, wind: '서(西)' }, { seat: 3, wind: '북(北)' }]).map((s: any, idx: number) => (
                    <div key={idx} className={`rounded-xl border p-3 text-center ${s.name ? 'border-emerald-400/60 bg-emerald-500/10' : 'border-slate-700 bg-slate-950/60'}`}>
                      <div className="text-xs font-black text-emerald-300 mb-1">{s.wind}</div>
                      {s.name ? (
                        <div className="text-sm font-black text-white">{s.name}</div>
                      ) : (
                        <button
                          type="button"
                          disabled={mBusy || !ctx.member || (table?.mySeat ?? -1) >= 0}
                          onClick={() => actMulti({ action: 'sit', seat: idx })}
                          className="mt-1 px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-xs font-black disabled:opacity-40 cursor-pointer"
                        >
                          앉기 (1장)
                        </button>
                      )}
                    </div>
                  ))}
                </div>
                {table?.mySeat >= 0 && (
                  <div className="text-center">
                    <button type="button" disabled={mBusy} onClick={() => actMulti({ action: 'leave' })} className="px-4 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-xs font-bold cursor-pointer">
                      자리 비우기 (1장 환불)
                    </button>
                  </div>
                )}
                {mMsg && <div className="text-xs text-center text-rose-400 font-bold">{mMsg}</div>}
              </div>
            ) : (
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 flex-wrap bg-slate-900/80 px-3 py-2 rounded-xl border border-slate-800 text-xs">
                  <div className="flex items-center gap-2">
                    <span className="text-slate-400 font-bold">도라:</span>
                    {(table.doraIndicators || []).map((t: string, i: number) => (
                      <MahjongTile key={i} tile={t} size="tiny" highlight />
                    ))}
                  </div>
                  <div className="flex items-center gap-3 font-mono">
                    <span className="text-amber-300 font-black">⏱ {multiSecLeft}s</span>
                    <span className="text-emerald-300 font-bold">패산 {table.wallLeft}장</span>
                  </div>
                </div>

                {orderedMultiSeats && (
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    <SeatBox seat={orderedMultiSeats.left} isCurrent={table.currentSeat === orderedMultiSeats.left?.seat} compact />
                    <SeatBox seat={orderedMultiSeats.top} isCurrent={table.currentSeat === orderedMultiSeats.top?.seat} compact />
                    <SeatBox seat={orderedMultiSeats.right} isCurrent={table.currentSeat === orderedMultiSeats.right?.seat} compact />
                  </div>
                )}

                {orderedMultiSeats?.me && <SeatBox seat={orderedMultiSeats.me} isCurrent={table.currentSeat === orderedMultiSeats.me.seat} />}

                {/* 멀티 울기/론 */}
                {table.phase === 'claiming' && table.myClaim && table.pendingDiscard && (
                  <div className="rounded-xl border border-amber-400/50 bg-amber-500/10 p-3 space-y-2">
                    <div className="text-xs font-black text-amber-200 flex items-center gap-2">
                      <span>{table.seats[table.pendingDiscard.fromSeat]?.name} 버림패:</span>
                      <MahjongTile tile={table.pendingDiscard.tile} size="small" highlight />
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {table.myClaim.canRon && (
                        <button type="button" disabled={mBusy} onClick={() => actMulti({ action: 'ron' })} className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-black cursor-pointer">
                          ⚡ 론 (화료!)
                        </button>
                      )}
                      {table.myClaim.canPon && (
                        <button type="button" disabled={mBusy} onClick={() => actMulti({ action: 'pon' })} className="px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-xs font-black cursor-pointer">
                          펑
                        </button>
                      )}
                      {(table.myClaim.chiOptions || []).map((pair: string[], idx: number) => (
                        <button key={idx} type="button" disabled={mBusy} onClick={() => actMulti({ action: 'chi', pair })} className="px-3 py-1.5 rounded-lg bg-cyan-600 hover:bg-cyan-500 text-xs font-black cursor-pointer">
                          치 ({tileLabel(pair[0])}·{tileLabel(pair[1])})
                        </button>
                      ))}
                      <button type="button" disabled={mBusy} onClick={() => actMulti({ action: 'pass' })} className="px-3 py-1.5 rounded-lg bg-slate-700 hover:bg-slate-600 text-xs font-bold cursor-pointer">
                        패스
                      </button>
                    </div>
                  </div>
                )}

                {/* 내 손패 (착석자일 때) */}
                {table.mySeat >= 0 && orderedMultiSeats?.me?.hand && (
                  <div className="rounded-xl bg-emerald-950/40 border border-emerald-500/40 p-3">
                    <div className="flex items-center justify-between gap-2 mb-2 flex-wrap">
                      <span className="text-xs font-black text-emerald-200">
                        내 손패 ({orderedMultiSeats.me.wind})
                        {table.phase === 'playing' && table.currentSeat === table.mySeat ? ' — 내 차례!' : ` — ${table.seats[table.currentSeat]?.name || ''} 차례`}
                      </span>
                      <div className="flex items-center gap-1.5 flex-wrap">
                        {table.canTsumo && (
                          <button type="button" disabled={mBusy} onClick={() => actMulti({ action: 'tsumo' })} className="px-3.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-xs font-black animate-bounce cursor-pointer">
                            🎉 쯔모 (화료!)
                          </button>
                        )}
                        {(table.riichiCandidates || []).length > 0 && (
                          <button type="button" onClick={() => setMRiichiMode((v) => !v)} className={`px-3 py-1.5 rounded-lg text-xs font-black cursor-pointer ${mRiichiMode ? 'bg-amber-400 text-slate-950' : 'bg-rose-700 hover:bg-rose-600 text-white'}`}>
                            {mRiichiMode ? '리치 취소' : '🔥 리치 선언'}
                          </button>
                        )}
                        {(table.ankanOptions || []).map((t: string) => (
                          <button key={t} type="button" disabled={mBusy} onClick={() => actMulti({ action: 'ankan', tile: t })} className="px-2.5 py-1.5 rounded-lg bg-violet-600 hover:bg-violet-500 text-xs font-black cursor-pointer">
                            안깡 ({tileLabel(t)})
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {orderedMultiSeats.me.hand.map((t: string, i: number) => {
                        const isMyTurn = table.phase === 'playing' && table.currentSeat === table.mySeat;
                        const isDrawn = table.drawn === t && i === orderedMultiSeats.me.hand.lastIndexOf(t);
                        const isRiichiCand = (table.riichiCandidates || []).includes(t);
                        const dis =
                          mBusy ||
                          !isMyTurn ||
                          (orderedMultiSeats.me.riichi && table.drawn && !isDrawn) ||
                          (mRiichiMode && !isRiichiCand);
                        return (
                          <MahjongTile
                            key={`${t}_${i}`}
                            tile={t}
                            size="hand"
                            highlight={mRiichiMode ? isRiichiCand : isDrawn}
                            disabled={dis}
                            onClick={() => actMulti({ action: mRiichiMode ? 'riichi' : 'discard', tile: t })}
                          />
                        );
                      })}
                    </div>

                    {table.phase !== 'done' && Array.isArray(table.waits) && table.waits.length > 0 && (
                      <div className="mt-2.5 text-[11px] font-bold flex items-center gap-2 flex-wrap">
                        <span className="text-amber-300">🔥 텐파이 대기패: {table.waits.map(tileLabel).join(', ')}</span>
                        {table.furiten && <span className="px-2 py-0.5 rounded bg-rose-600/80 text-white">⚠️ 후리텐 (론 불가)</span>}
                      </div>
                    )}
                  </div>
                )}

                {mMsg && <div className="text-xs text-rose-400 font-bold">{mMsg}</div>}

                {table.phase === 'done' && (
                  <div className="rounded-xl p-3 text-center border border-emerald-400/60 bg-emerald-500/15">
                    <div className="text-base font-black mb-1">
                      {table.winnerSeat !== null ? `🎉 ${table.winType} · +${table.payouts[table.winnerSeat]}장` : `🤝 ${table.winType}`}
                    </div>
                    {table.yaku && (
                      <div className="text-xs text-amber-200 mb-1">
                        <b>{table.yaku.tier} ({table.yaku.han}판 · {table.yaku.points.toLocaleString()}점)</b> — {table.yaku.yakus.map((y: any) => `${y.name}(${y.han})`).join(' · ')}
                      </div>
                    )}
                    <div className="text-[11px] text-slate-300">잠시 후 새 테이블이 자동으로 열립니다...</div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
