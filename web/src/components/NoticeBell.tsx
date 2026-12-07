/**
 * 🔔 알림 (12-07) — 전체 인원이 알아야 할 가챠권 생성·획득·소멸 소식
 *  (모의투자 정산, 로비 선물상자 떨어짐·주움·사라짐, OX 퀴즈 상금, 우승 예측 정산, 관리자 지급, 에어하키 내기, 자동 환불 …)
 *  + 지금 기계에 떠 있는 레어(✨황금·🌈무지개) 상품 — 맨 위 고정, 새로 뜨면 숫자에도 포함
 *  새 알림 수 = 이 브라우저에서 마지막으로 열어본 뒤 새로 생긴 알림 (0이면 숫자 안 보임)
 *  개인 내역은 로그 보기 → 개인 상황 / 이 창 아래 [내 가챠권 내역]
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Bell, X } from 'lucide-react';
import TicketLedgerModal from './TicketLedgerModal';

type Notice = { id: string; message: string; createdAt: number; kind: string; cat?: string };
// 12-07 탭 (관리자 탭은 관리자 로그인한 사람에게만 — 서버도 관리자 알림을 관리자 요청에만 보냄)
const TABS: { key: string; label: string; adminOnly?: boolean }[] = [
  { key: 'all', label: '전체' },
  { key: 'rare', label: '✨ 레어 상품' },
  { key: 'treasure', label: '🎁 선물상자' },
  { key: 'trade', label: '📈 모의투자' },
  { key: 'predict', label: '🎯 우승 예측' },
  { key: 'etc', label: '🎲 기타' },
  { key: 'admin', label: '🛠️ 관리자', adminOnly: true },
];
const SEEN_KEY = 'aial_notice_seen';

function fmt(ts: number) {
  const k = new Date(ts + 9 * 3600 * 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(k.getUTCMonth() + 1)}/${p(k.getUTCDate())} ${p(k.getUTCHours())}:${p(k.getUTCMinutes())}`;
}
const readSeen = () => {
  try {
    const v = localStorage.getItem(SEEN_KEY);
    return v === null ? null : Number(v) || 0;
  } catch {
    return 0;
  }
};
const writeSeen = (t: number) => {
  try {
    localStorage.setItem(SEEN_KEY, String(t));
  } catch {
    /* 저장 불가 브라우저 */
  }
};

export function NoticeBell({ member, getAdminCreds }: { member: string; getAdminCreds?: () => { adminId: string; adminPw: string } }) {
  const [tab, setTab] = useState('all');
  const [page, setPage] = useState(1);
  const PAGE = 10;
  const [isAdmin, setIsAdmin] = useState(false);
  const credsRef = useRef(getAdminCreds);
  credsRef.current = getAdminCreds;
  const [items, setItems] = useState<Notice[]>([]);
  const [rares, setRares] = useState<Notice[]>([]);
  const [seen, setSeen] = useState<number>(() => (typeof window === 'undefined' ? 0 : readSeen() ?? -1));
  const [open, setOpen] = useState(false);
  const [ledger, setLedger] = useState(false);

  const load = useCallback(async () => {
    try {
      const cr = credsRef.current?.();
      const headers: Record<string, string> = cr?.adminId && cr?.adminPw ? { 'x-admin-id': cr.adminId, 'x-admin-pw': cr.adminPw } : {};
      const d = await (await fetch(`/api/gacha/notices?limit=30&_t=${Date.now()}`, { cache: 'no-store', headers })).json();
      if (!d?.success) return;
      setItems(d.items || []);
      setRares(d.rares || []);
      setIsAdmin(!!d.admin);
      // 처음 쓰는 브라우저는 지금까지 것을 다 읽은 걸로 (숫자 40 이 뜨지 않게)
      setSeen((cur) => {
        if (cur >= 0) return cur;
        writeSeen(d.latestAt || Date.now());
        return d.latestAt || Date.now();
      });
    } catch {
      /* 다음 주기 */
    }
  }, []);
  useEffect(() => {
    load();
    const t = setInterval(load, 30_000);
    const onStorage = (e: StorageEvent) => e.key === SEEN_KEY && setSeen(Number(e.newValue) || 0);
    window.addEventListener('storage', onStorage);
    return () => {
      clearInterval(t);
      window.removeEventListener('storage', onStorage);
    };
  }, [load]);

  // 열려 있는 동안 뒤 페이지가 같이 스크롤되지 않게 (뒤의 3D 화면이 다시 그려지며 깜빡이던 문제)
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);
  useEffect(() => setPage(1), [tab]);
  const unread = seen < 0 ? 0 : items.filter((n) => n.createdAt > seen).length;
  const shownAll = items.filter((n) => !n.id.startsWith('rare_') && (tab === 'all' || n.cat === tab));
  const pages = Math.max(1, Math.ceil(shownAll.length / PAGE));
  const curPage = Math.min(page, pages);
  const shown = shownAll.slice((curPage - 1) * PAGE, curPage * PAGE);
  // 12-07: 열기만 해서는 읽음 처리하지 않는다 — 새 알림엔 NEW 표시, [모두 읽음]을 눌러야 숫자가 사라짐
  const openIt = () => {
    setOpen(true);
    load();
  };
  const markAllRead = () => {
    const latest = Math.max(Date.now(), ...items.map((n) => n.createdAt || 0));
    writeSeen(latest);
    setSeen(latest);
  };

  return (
    <>
      <button
        type="button"
        onClick={openIt}
        className="relative shrink-0 w-8 h-8 inline-flex items-center justify-center rounded-full border cursor-pointer hover:brightness-125"
        style={{ borderColor: '#38bdf899', background: '#38bdf81a', color: '#fff' }}
        title="알림 — 가챠권 소식"
        aria-label={`알림${unread ? ` ${unread}개` : ''}`}
      >
        <Bell className="w-4 h-4" />
        {unread > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[16px] h-4 px-1 rounded-full bg-rose-500 text-white text-[10px] font-black leading-4 text-center shadow">
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>
      {open && typeof document !== 'undefined' && createPortal(
        // 12-07: body 로 포털 + 흐림(backdrop-blur) 없음 — 3D(WebGL) 화면 위 흐림 효과가 스크롤 때 검게/하얗게 깜빡였다
        <div className="fixed inset-0 z-[200] flex items-center justify-center p-3 bg-black/85" onClick={() => setOpen(false)}>
          <div className="w-full max-w-lg h-[min(88vh,640px)] flex flex-col rounded-3xl bg-slate-900 border border-sky-500/40 shadow-2xl overflow-hidden" onClick={(e) => e.stopPropagation()}>
            <div className="shrink-0 px-4 py-3 border-b border-slate-800 flex items-center justify-between gap-2">
              <div>
                <div className="text-base font-black text-white flex items-center gap-1.5"><Bell className="w-4 h-4 text-sky-300" /> 알림</div>
                <div className="text-[11px] text-slate-400">모두가 알아야 할 가챠권 소식 — 생기고, 받고, 사라진 것</div>
              </div>
              <button type="button" onClick={() => setOpen(false)} className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer" aria-label="닫기">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="shrink-0 px-3 pt-2.5 pb-2 border-b border-slate-800 flex gap-1.5 overflow-x-auto">
              {TABS.filter((t) => !t.adminOnly || isAdmin).map((t) => {
                const n = t.key === 'all' ? 0 : t.key === 'rare' ? rares.length : items.filter((x) => x.cat === t.key).length;
                return (
                  <button
                    key={t.key}
                    type="button"
                    onClick={() => setTab(t.key)}
                    className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-black border cursor-pointer ${
                      tab === t.key ? 'bg-sky-400 text-slate-950 border-sky-200' : 'bg-slate-950 text-slate-300 border-slate-700 hover:border-slate-500'
                    }`}
                  >
                    {t.label}
                    {n > 0 ? <span className="ml-1 opacity-70">{n}</span> : null}
                  </button>
                );
              })}
            </div>
            <div className="flex-1 min-h-0 p-3 overflow-y-auto overscroll-contain text-xs space-y-3">
              {(tab === 'all' || tab === 'rare') && rares.length > 0 && (
                <div className="rounded-xl border border-amber-400/50 bg-amber-400/10 p-2.5">
                  <div className="text-[11px] font-black text-amber-200 mb-1">✨ 지금 떠 있는 레어 상품</div>
                  <div className="space-y-1">
                    {rares.map((n) => (
                      <div key={n.id} className="flex items-start justify-between gap-2">
                        <span className="text-slate-100 leading-snug">{n.message}</span>
                        <span className="shrink-0 text-[10px] text-slate-400 font-mono">{fmt(n.createdAt)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {tab === 'rare' ? (
                rares.length === 0 && <p className="text-center text-slate-500 py-8">지금 떠 있는 레어 상품이 없어요.</p>
              ) : shown.length === 0 ? (
                <p className="text-center text-slate-500 py-8">아직 알림이 없어요.</p>
              ) : (
                <div className="divide-y divide-slate-800/80 rounded-xl bg-slate-950/70 border border-slate-800">
                  {shown.map((n) => (
                    <div key={n.id} className={`px-3 py-2.5 ${seen >= 0 && n.createdAt > seen ? 'bg-sky-500/10' : ''}`}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-black text-sky-300">
                          {n.kind}
                          {seen >= 0 && n.createdAt > seen && <span className="ml-1.5 px-1 rounded bg-rose-500 text-white text-[9px]">NEW</span>}
                        </span>
                        <span className="text-[10px] text-slate-500 font-mono">{fmt(n.createdAt)}</span>
                      </div>
                      <div className="mt-0.5 text-slate-200 leading-snug break-words">{n.message}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
            <div className="shrink-0 px-4 py-2.5 border-t border-slate-800 flex items-center justify-between gap-2">
              {tab !== 'rare' && pages > 1 ? (
                <div className="flex items-center gap-1 flex-wrap">
                  <button type="button" disabled={curPage <= 1} onClick={() => setPage(curPage - 1)} className="w-7 h-7 inline-flex items-center justify-center rounded-lg bg-slate-800 border border-slate-700 text-slate-300 disabled:opacity-35 cursor-pointer" aria-label="이전 페이지">
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  {Array.from({ length: pages }, (_, i) => i + 1).map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setPage(n)}
                      className={`min-w-7 h-7 px-1.5 rounded-lg text-[11px] font-black border cursor-pointer ${n === curPage ? 'bg-sky-400 text-slate-950 border-sky-200' : 'bg-slate-800 text-slate-300 border-slate-700'}`}
                    >
                      {n}
                    </button>
                  ))}
                  <button type="button" disabled={curPage >= pages} onClick={() => setPage(curPage + 1)} className="w-7 h-7 inline-flex items-center justify-center rounded-lg bg-slate-800 border border-slate-700 text-slate-300 disabled:opacity-35 cursor-pointer" aria-label="다음 페이지">
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <span />
              )}
              <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={markAllRead}
                disabled={unread === 0}
                className="px-3 py-1.5 rounded-xl bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/50 text-[11px] font-bold text-sky-100 cursor-pointer disabled:opacity-40 disabled:cursor-default"
              >
                ✓ 모두 읽음{unread > 0 ? ` (${unread})` : ''}
              </button>
              <button type="button" onClick={() => setLedger(true)} className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-[11px] font-bold text-slate-200 cursor-pointer">
                🎟️ 닉네임별 가챠권 내역
              </button>
              </div>
            </div>
          </div>
        </div>,
        document.body
      )}
      {ledger && <TicketLedgerModal initialMember={member} onClose={() => setLedger(false)} />}
    </>
  );
}
