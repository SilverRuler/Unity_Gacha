/**
 * 🎪 로비 부스 패널 (시즌2) — 데일리 룰렛 · 사다리타기 · 식사배틀 예측 · 명예의 전당 · 모의투자
 *  - 결과는 모두 서버(/api/arcade/*)가 정하고, 여기서는 받은 결과를 보여주기만 한다.
 *  - 모바일: 화면 위쪽 팝업, 데스크톱: 가운데 모달 (로비 화면 스크롤이 움직이지 않게 fixed)
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MEMBERS } from '../constants/members';
import type { LobbyBoothKind } from '../unity/unityLobbyEngine';
import AdminQuotaReset from './AdminQuotaReset';

export interface ArcadeApiCtx {
  member: string;
  clientId: string;
  getAdminCreds: () => { adminId: string; adminPw: string };
}

const MEMBER_NAMES = MEMBERS.map((m) => m.name);
const fmt = (n: number, d = 0) => (Number.isFinite(n) ? n.toLocaleString('ko-KR', { maximumFractionDigits: d }) : '-');
const pctCls = (v: number) => (v > 0 ? 'text-rose-300' : v < 0 ? 'text-sky-300' : 'text-slate-300');

function useArcadeApi(ctx: ArcadeApiCtx) {
  const ref = useRef(ctx);
  ref.current = ctx;
  const get = useCallback(async (path: string, withMember = true) => {
    const sep = path.includes('?') ? '&' : '?';
    const m = withMember && ref.current.member ? `${sep}member=${encodeURIComponent(ref.current.member)}&cid=${encodeURIComponent(ref.current.clientId)}` : '';
    // 12-05: 관리자로 로그인했으면 헤더로 같이 보냄 (예측 내역 전부 보기 등)
    const c = ref.current.getAdminCreds();
    const headers: Record<string, string> = c?.adminId ? { 'x-admin-id': c.adminId, 'x-admin-pw': c.adminPw } : {};
    const r = await fetch(`/api/arcade/${path}${m}${m || path.includes('?') ? '&' : '?'}_t=${Date.now()}`, { cache: 'no-store', headers });
    return r.json();
  }, []);
  const post = useCallback(async (path: string, body: Record<string, unknown>) => {
    const r = await fetch(`/api/arcade/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, member: ref.current.member, cid: ref.current.clientId, ...ref.current.getAdminCreds() }),
    });
    const d = await r.json().catch(() => ({}));
    return { ok: r.ok && d?.success !== false, data: d };
  }, []);
  return useMemo(() => ({ get, post }), [get, post]);
}

const TITLES: Record<LobbyBoothKind, string> = {
  roulette: '🎡 데일리 룰렛',
  ladder: '🪜 사다리타기',
  predict: '🎯 식사배틀 우승 예측',
  fame: '🏆 도감/업적',
  trade: '📈 모의투자',
  room: '🏠 마이룸',
  hockey: '🏒 에어하키',
  hoops: '🏀 농구 슈팅',
  pool: '🎱 당구',
};

export default function ArcadePanel({ kind, ctx, isDesktop, onClose, onTitleChanged, lobbyMembers }: {
  kind: LobbyBoothKind;
  ctx: ArcadeApiCtx;
  isDesktop: boolean;
  onClose: () => void;
  onTitleChanged?: () => void;
  lobbyMembers: string[];
}) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  return (
    <>
      <div className="fixed inset-0 z-[80] bg-black/60" onClick={onClose} />
      <div
        role="dialog"
        className={
          isDesktop
            ? 'fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[90] w-[min(640px,calc(100vw-2rem))] max-h-[min(86vh,760px)] flex flex-col rounded-2xl border border-amber-400/60 bg-slate-900 shadow-2xl overflow-hidden'
            : 'fixed inset-x-2 top-2 z-[90] max-h-[88vh] flex flex-col rounded-2xl border border-amber-400/60 bg-slate-900 shadow-2xl overflow-hidden'
        }
      >
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-800 bg-gradient-to-r from-slate-900 to-amber-950/40 shrink-0">
          <div className="text-base font-black text-white">{TITLES[kind]}</div>
          <button type="button" onClick={onClose} className="w-8 h-8 rounded-lg bg-slate-800 text-slate-300 font-black cursor-pointer" title="닫기 (Esc)">
            ✕
          </button>
        </div>
        <div className="overflow-y-auto p-4 text-slate-200 text-sm">
          {!ctx.member && kind !== 'fame' && (
            <div className="mb-3 rounded-xl border border-amber-400/40 bg-amber-500/10 px-3 py-2 text-xs font-bold text-amber-200">위에서 멤버를 먼저 선택하세요. (구경은 가능해요)</div>
          )}
          {kind === 'roulette' && <RoulettePanel ctx={ctx} />}
          {kind === 'ladder' && <LadderPanel ctx={ctx} lobbyMembers={lobbyMembers} />}
          {kind === 'predict' && <PredictPanel ctx={ctx} />}
          {kind === 'fame' && <FamePanel ctx={ctx} onTitleChanged={onTitleChanged} />}
          {kind === 'trade' && <TradePanel ctx={ctx} />}
        </div>
      </div>
    </>
  );
}

function Msg({ text, ok }: { text: string; ok?: boolean }) {
  if (!text) return null;
  return <div className={`mt-2 rounded-xl px-3 py-2 text-xs font-bold ${ok ? 'bg-emerald-500/15 text-emerald-200 border border-emerald-400/40' : 'bg-rose-500/15 text-rose-200 border border-rose-400/40'}`}>{text}</div>;
}

// ───────────────────────────── 🎡 데일리 룰렛 ─────────────────────────────
interface RouletteState {
  segments: { label: string; color: string; outcome: string }[];
  weights: Record<string, number>;
  today: { segmentIndex: number; label: string; outcome: string } | null;
  eligible: boolean;
  suspended: boolean;
  recent: { member: string; label: string; createdAt: number }[];
}

function RoulettePanel({ ctx }: { ctx: ArcadeApiCtx }) {
  const api = useArcadeApi(ctx);
  const [st, setSt] = useState<RouletteState | null>(null);
  const [rot, setRot] = useState(0);
  const [spinning, setSpinning] = useState(false);
  const [result, setResult] = useState<{ text: string; ok: boolean } | null>(null);
  const load = useCallback(async () => {
    const d = await api.get('roulette').catch(() => null);
    if (d?.success) {
      setSt(d);
      if (d.today && !spinning) setRot(-d.today.segmentIndex * 45);
    }
  }, [api, spinning]);
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ctx.member]);

  const spin = async () => {
    if (spinning) return;
    setResult(null);
    const { ok, data } = await api.post('roulette', {});
    if (!ok) {
      setResult({ text: data?.message || '돌리지 못했어요.', ok: false });
      return;
    }
    setSpinning(true);
    const jitter = (Math.random() - 0.5) * 30;
    // 지금 각도에서 시계 방향으로 6바퀴 이상 더 돌고 그 칸에 멈춤
    setRot((r) => {
      const base = Math.ceil(r / 360) * 360 + 360 * 6;
      return base - data.segmentIndex * 45 + jitter;
    });
    setTimeout(() => {
      setSpinning(false);
      const won = data.outcome !== 'none';
      setResult({
        text: data.outcome === 'jackpot' ? `🎉 잭팟! ${data.sol} SOL 당첨 (가챠 당첨 내역에 들어갔어요)` : won ? `🎉 ${data.label} 당첨!` : '😅 꽝! 내일 또 도전하세요',
        ok: won,
      });
      load();
    }, 5200);
  };

  const segs = st?.segments || [];
  const R = 120, C = 130;
  const pt = (deg: number, r: number) => [C + r * Math.sin((deg * Math.PI) / 180), C - r * Math.cos((deg * Math.PI) / 180)];
  return (
    <div>
      <div className="text-xs text-slate-400 mb-3">
        하루 1번 무료! 오늘 <b className="text-slate-200">출석</b>했거나 <b className="text-slate-200">식사를 1번</b> 올렸다면 돌릴 수 있어요. (KST 자정에 초기화)
      </div>
      <div className="relative mx-auto w-[260px] h-[260px]">
        <svg viewBox="0 0 260 260" className="w-full h-full drop-shadow-xl">
          <g style={{ transform: `rotate(${rot}deg)`, transformOrigin: '130px 130px', transition: spinning ? 'transform 5s cubic-bezier(0.12, 0.7, 0.12, 1)' : 'none' }}>
            {segs.map((s, i) => {
              const a0 = i * 45 - 22.5, a1 = i * 45 + 22.5;
              const [x0, y0] = pt(a0, R), [x1, y1] = pt(a1, R), [tx, ty] = pt(i * 45, R * 0.62);
              return (
                <g key={i}>
                  <path d={`M${C},${C} L${x0},${y0} A${R},${R} 0 0 1 ${x1},${y1} Z`} fill={s.color} stroke="#fde68a" strokeWidth="2" />
                  <text x={tx} y={ty} fill="#fff" fontSize={s.outcome === 'jackpot' ? 11 : 13} fontWeight="900" textAnchor="middle" dominantBaseline="middle" transform={`rotate(${i * 45} ${tx} ${ty})`}>
                    {s.outcome === 'jackpot' ? '잭팟' : s.label.replace('가챠권 ', '🎟️')}
                  </text>
                </g>
              );
            })}
            <circle cx={C} cy={C} r={R} fill="none" stroke="#f59e0b" strokeWidth="6" />
          </g>
          <circle cx={C} cy={C} r="18" fill="#fbbf24" stroke="#78350f" strokeWidth="3" />
          <path d={`M${C - 12},2 L${C + 12},2 L${C},28 Z`} fill="#ef4444" stroke="#fff" strokeWidth="2" />
        </svg>
      </div>
      <div className="mt-3 flex justify-center">
        <button
          type="button"
          onClick={spin}
          disabled={!ctx.member || spinning || !!st?.today || !st?.eligible || st?.suspended}
          className="px-8 py-3 rounded-2xl bg-gradient-to-r from-amber-500 to-orange-600 text-white font-black disabled:opacity-40 cursor-pointer active:scale-95"
        >
          {spinning ? '돌아가는 중...' : st?.today ? `오늘 결과: ${st.today.label}` : st?.suspended ? '점검 중' : '🎡 돌리기 (무료)'}
        </button>
      </div>
      {st && !st.today && !st.eligible && ctx.member && <Msg text="오늘 출석하거나 식사를 1번 올리면 돌릴 수 있어요!" />}
      {result && <Msg text={result.text} ok={result.ok} />}
      <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
        <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-2.5">
          <div className="font-black text-slate-300 mb-1">확률</div>
          <div>꽝 {st?.weights?.none ?? 55}% · 🎟️+1 {st?.weights?.t1 ?? 33}%</div>
          <div>🎟️+2 {st?.weights?.t2 ?? 9}% · 잭팟(0.0002 SOL) {st?.weights?.jackpot ?? 3}%</div>
        </div>
        <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-2.5">
          <div className="font-black text-slate-300 mb-1">최근 당첨</div>
          {(st?.recent || []).slice(0, 4).map((r, i) => (
            <div key={i} className="flex items-baseline justify-between gap-1.5">
              <span className="truncate">{r.member} · {r.label}</span>
              {/* 12-07: 당첨 날짜·시간 (KST) */}
              <span className="shrink-0 text-[10px] font-mono text-slate-500">{fmtKstMdHm((r as any).createdAt)}</span>
            </div>
          ))}
          {!st?.recent?.length && <div className="text-slate-500">아직 없어요</div>}
        </div>
      </div>
    </div>
  );
}

/** 12-07: 12/07 01:23 (KST) */
function fmtKstMdHm(ts?: number): string {
  if (!ts) return '';
  const k = new Date(ts + 9 * 3600 * 1000);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${p(k.getUTCMonth() + 1)}/${p(k.getUTCDate())} ${p(k.getUTCHours())}:${p(k.getUTCMinutes())}`;
}

// ───────────────────────────── 🪜 사다리타기 ─────────────────────────────
interface LadderGame {
  id: string;
  title: string;
  hostMember: string;
  participants: string[];
  prizes: string[];
  rows: number;
  rungs: { col: number; row: number }[];
  results: { member: string; prize: string }[];
  createdAt: number;
}
const LADDER_COLORS = ['#f472b6', '#22d3ee', '#facc15', '#a78bfa', '#34d399', '#fb923c', '#60a5fa', '#f87171', '#2dd4bf', '#e879f9', '#a3e635', '#fbbf24'];

function LadderPanel({ ctx, lobbyMembers }: { ctx: ArcadeApiCtx; lobbyMembers: string[] }) {
  const [tab, setTab] = useState<'bet' | 'real'>('bet');
  return (
    <div>
      <div className="mb-3 flex gap-1.5">
        {([['bet', '🎟️ 가챠권 사다리'], ['real', '🤝 현실 내기']] as const).map(([k, t]) => (
          <button key={k} type="button" onClick={() => setTab(k)} className={`flex-1 py-2 rounded-xl text-xs font-black border cursor-pointer ${tab === k ? 'bg-amber-500/25 border-amber-400 text-amber-100' : 'bg-slate-800 border-slate-700 text-slate-400'}`}>
            {t}
          </button>
        ))}
      </div>
      {tab === 'bet' ? <BetLadder ctx={ctx} /> : <RealLadderPanel ctx={ctx} lobbyMembers={lobbyMembers} />}
    </div>
  );
}

interface BetLadderGame {
  id: string;
  amount: number;
  pick: number;
  end: number;
  mult: number;
  payout: number;
  cols: number;
  prizes: string[];
  rows: number;
  rungs: { col: number; row: number }[];
}

/** 🎟️ 가챠권 사다리: 1~3장 걸고 출발점 1개 선택 → 도착 칸 배수만큼 돌려받기 (결과는 서버가 정함) */
function BetLadder({ ctx }: { ctx: ArcadeApiCtx }) {
  const api = useArcadeApi(ctx);
  const COLS = 8, ROWS_PREVIEW = 20;
  const [amount, setAmount] = useState(1);
  const [busy, setBusy] = useState(false);
  const [game, setGame] = useState<BetLadderGame | null>(null);
  const [done, setDone] = useState(false);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [info, setInfo] = useState<{ usedToday: number; dailyLimit: number; maxBet: number; bets: any[] } | null>(null);
  const load = useCallback(() => {
    api.get('ladder?mode=bet').then((d) => d?.success && setInfo(d)).catch(() => {});
  }, [api]);
  useEffect(() => {
    load();
  }, [load, ctx.member]);

  const colW = 40, rowH = 11, top = 26;
  const rows = game?.rows ?? ROWS_PREVIEW;
  const W = colW * COLS, H = top + rows * rowH + 34;
  const xs = (c: number) => colW / 2 + c * colW;
  const ys = (r: number) => top + (r + 0.5) * rowH;
  const path = useMemo(() => {
    if (!game) return null;
    let c = game.pick;
    const pts: [number, number][] = [[xs(c), top - 4]];
    for (let row = 0; row < game.rows; row++) {
      const right = game.rungs.some((r) => r.row === row && r.col === c);
      const left = game.rungs.some((r) => r.row === row && r.col === c - 1);
      if (right || left) {
        pts.push([xs(c), ys(row)]);
        c += right ? 1 : -1;
        pts.push([xs(c), ys(row)]);
      }
    }
    pts.push([xs(c), top + game.rows * rowH + 4]);
    let len = 0;
    for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    return { d: pts.map((p, i) => `${i ? 'L' : 'M'}${p[0]},${p[1]}`).join(' '), len };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game?.id]);

  const play = async (pick: number) => {
    if (busy || !ctx.member) return;
    setBusy(true);
    setMsg(null);
    setDone(false);
    const { ok, data } = await api.post('ladder', { mode: 'bet', amount, pick });
    setBusy(false);
    if (!ok) {
      setMsg({ text: data?.message || '실패했어요.', ok: false });
      return;
    }
    const g: BetLadderGame = data.game;
    setGame(g);
    setTimeout(() => {
      setDone(true);
      setMsg({
        text: g.mult === 0 ? `💥 꽝! ${g.amount}장을 잃었어요. (남은 가챠권 ${data.tickets}장)` : g.mult === 1 ? `😮‍💨 x1 본전! ${g.amount}장을 돌려받았어요. (가챠권 ${data.tickets}장)` : `🎉 x${g.mult} 당첨! 가챠권 +${g.payout}장! (가챠권 ${data.tickets}장)`,
        ok: g.mult > 0,
      });
      load();
    }, 1900);
  };

  const used = info?.usedToday ?? 0, limit = info?.dailyLimit ?? 10;
  return (
    <div>
      <div className="text-xs text-slate-400 mb-2">
        가챠권 <b className="text-slate-200">1~{info?.maxBet ?? 3}장</b>을 걸고 출발점을 고르세요. 도착 칸은 <b className="text-rose-300">꽝 4</b> · <b className="text-slate-200">x1 2</b> · <b className="text-amber-200">x2 1</b> · <b className="text-yellow-300">x3 1</b>이며 매번 서버가 섞어요.
        하루 {limit}회 (오늘 <b className="text-amber-200">{used}</b>/{limit}).
      </div>
      <div className="flex items-center gap-1.5 mb-2">
        <span className="text-xs font-black text-slate-300">걸 가챠권</span>
        {[1, 2, 3].slice(0, info?.maxBet ?? 3).map((a) => (
          <button key={a} type="button" onClick={() => setAmount(a)} className={`px-3 py-1.5 rounded-lg text-xs font-black border cursor-pointer ${amount === a ? 'bg-amber-500/30 border-amber-400 text-amber-100' : 'bg-slate-800 border-slate-700 text-slate-400'}`}>
            {a}장
          </button>
        ))}
        {game && done && (
          <button type="button" onClick={() => { setGame(null); setDone(false); setMsg(null); }} className="ml-auto px-3 py-1.5 rounded-lg text-xs font-black bg-slate-800 border border-slate-700 cursor-pointer">🔄 다시 하기</button>
        )}
      </div>
      <div className="overflow-x-auto">
        <svg viewBox={`0 0 ${W} ${H}`} className="block mx-auto w-full" style={{ maxWidth: 520, minWidth: 300 }}>
          {Array.from({ length: COLS }, (_, i) => {
            const mine = game?.pick === i;
            return (
              <g key={i} onClick={() => !game && play(i)} style={{ cursor: game || busy || !ctx.member ? 'default' : 'pointer' }}>
                <rect x={xs(i) - 15} y={2} width={30} height={20} rx={7} fill={mine ? '#f59e0b' : '#1e293b'} stroke={mine ? '#fde68a' : '#475569'} />
                <text x={xs(i)} y={16} fill="#fff" fontSize="11" fontWeight="900" textAnchor="middle">{i + 1}</text>
                <line x1={xs(i)} y1={top - 4} x2={xs(i)} y2={top + rows * rowH + 4} stroke="#475569" strokeWidth="3" />
              </g>
            );
          })}
          {game &&
            game.rungs.map((r, i) => <line key={i} x1={xs(r.col)} y1={ys(r.row)} x2={xs(r.col + 1)} y2={ys(r.row)} stroke="#475569" strokeWidth="3" />)}
          {!game && (
            <text x={W / 2} y={top + (rows * rowH) / 2} fill="#64748b" fontSize="11" fontWeight="800" textAnchor="middle">
              {ctx.member ? (busy ? '사다리를 만드는 중...' : '↑ 출발점 번호를 눌러 시작') : '멤버를 먼저 선택하세요'}
            </text>
          )}
          {game && path && <LadderPath key={game.id} d={path.d} len={path.len} color="#f59e0b" />}
          {Array.from({ length: COLS }, (_, i) => {
            const label = game && done ? game.prizes[i] : '?';
            const hit = game && done && game.end === i;
            const color = label === '꽝' ? '#f87171' : label === 'x1' ? '#cbd5e1' : label === '?' ? '#64748b' : '#fde047';
            return (
              <g key={`p${i}`}>
                <rect x={xs(i) - 16} y={H - 26} width={32} height={20} rx={6} fill={hit ? '#f59e0b33' : '#0f172a'} stroke={hit ? '#f59e0b' : '#334155'} strokeWidth={hit ? 2 : 1} />
                <text x={xs(i)} y={H - 12} fill={color} fontSize="11" fontWeight="900" textAnchor="middle">{label}</text>
              </g>
            );
          })}
        </svg>
      </div>
      {msg && <Msg text={msg.text} ok={msg.ok} />}
      {!!info?.bets?.length && (
        <div className="mt-3">
          <div className="text-xs font-black text-slate-300 mb-1">최근 도전</div>
          <div className="space-y-0.5 text-[11px]">
            {info.bets.map((b: any) => (
              <div key={b.id} className="flex items-center gap-2">
                <span className="font-bold text-slate-200 w-20 truncate">{b.hostMember}</span>
                <span className="text-slate-400">{b.amount}장 →</span>
                <b className={b.mult === 0 ? 'text-rose-300' : b.mult === 1 ? 'text-slate-300' : 'text-amber-200'}>{b.mult === 0 ? '꽝' : b.mult === 1 ? 'x1 본전' : `x${b.mult} (+${b.payout}장)`}</b>
                <span className="ml-auto text-slate-500">{new Date(b.createdAt).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit' })}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      {ctx.member && <div className="mt-3"><AdminQuotaReset game="ladder" member={ctx.member} /></div>}
    </div>
  );
}

function RealLadderPanel({ ctx, lobbyMembers }: { ctx: ArcadeApiCtx; lobbyMembers: string[] }) {
  const api = useArcadeApi(ctx);
  const [mode, setMode] = useState<'make' | 'play'>('make');
  const [title, setTitle] = useState('');
  const [picked, setPicked] = useState<string[]>(() => {
    const base = lobbyMembers.filter((m) => MEMBER_NAMES.includes(m));
    if (ctx.member && !base.includes(ctx.member)) base.unshift(ctx.member);
    return base.slice(0, 12);
  });
  const [prizes, setPrizes] = useState<string[]>(['당첨!']);
  const [announce, setAnnounce] = useState(true);
  const [err, setErr] = useState('');
  const [game, setGame] = useState<LadderGame | null>(null);
  const [recent, setRecent] = useState<LadderGame[]>([]);
  useEffect(() => {
    api.get('ladder', false).then((d) => d?.success && setRecent(d.games)).catch(() => {});
  }, [api, game?.id]);

  const toggle = (m: string) => setPicked((p) => (p.includes(m) ? p.filter((x) => x !== m) : p.length >= 12 ? p : [...p, m]));
  const make = async () => {
    setErr('');
    const full = picked.map((_, i) => (prizes[i] || '').trim() || '통과');
    const { ok, data } = await api.post('ladder', { title: title.trim(), participants: picked, prizes: full, announce });
    if (!ok) {
      setErr(data?.message || '만들지 못했어요.');
      return;
    }
    setGame(data.game);
    setMode('play');
  };
  const open = async (id: string) => {
    const d = await api.get(`ladder?id=${encodeURIComponent(id)}`, false).catch(() => null);
    if (d?.success) {
      setGame(d.game);
      setMode('play');
    }
  };

  if (mode === 'play' && game) return <LadderPlay game={game} onBack={() => setMode('make')} />;
  return (
    <div>
      <div className="text-xs text-slate-400 mb-3">가챠권은 걸지 않아요. 커피·청소 같은 현실 내기용! 결과는 서버가 정하고 저장해서 누가 열어봐도 같아요.</div>
      <input value={title} onChange={(e) => setTitle(e.target.value.slice(0, 30))} placeholder="제목 (예: 오늘 커피 쏘기)" className="w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-sm outline-none focus:border-amber-400" />
      <div className="mt-3 text-xs font-black text-slate-300">참가자 ({picked.length}명 · 2~12명) <span className="font-normal text-slate-500">로비에 있는 사람이 미리 골라져 있어요</span></div>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {MEMBER_NAMES.map((m) => (
          <button key={m} type="button" onClick={() => toggle(m)} className={`px-2.5 py-1 rounded-full text-xs font-bold border cursor-pointer ${picked.includes(m) ? 'bg-amber-500/25 border-amber-400 text-amber-100' : 'bg-slate-800 border-slate-700 text-slate-400'}`}>
            {m}
          </button>
        ))}
      </div>
      <div className="mt-3 text-xs font-black text-slate-300">결과 칸 <span className="font-normal text-slate-500">(빈 칸은 '통과')</span></div>
      <div className="mt-1.5 grid grid-cols-2 sm:grid-cols-3 gap-1.5">
        {picked.map((_, i) => (
          <input
            key={i}
            value={prizes[i] || ''}
            onChange={(e) => setPrizes((p) => {
              const n = [...p];
              n[i] = e.target.value.slice(0, 16);
              return n;
            })}
            placeholder={`${i + 1}번 칸: 통과`}
            className="rounded-lg bg-slate-950 border border-slate-700 px-2 py-1.5 text-xs outline-none focus:border-amber-400"
          />
        ))}
      </div>
      <label className="mt-3 flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
        <input type="checkbox" checked={announce} onChange={(e) => setAnnounce(e.target.checked)} /> 결과를 텔레그램·로비 채팅에 알리기
      </label>
      <button type="button" onClick={make} disabled={!ctx.member || picked.length < 2} className="mt-3 w-full py-3 rounded-2xl bg-gradient-to-r from-yellow-500 to-amber-600 text-white font-black disabled:opacity-40 cursor-pointer">
        🪜 사다리 만들고 타기
      </button>
      <Msg text={err} />
      {recent.length > 0 && (
        <div className="mt-4">
          <div className="text-xs font-black text-slate-300 mb-1.5">최근 사다리 (눌러서 다시 보기)</div>
          <div className="space-y-1">
            {recent.map((g) => (
              <button key={g.id} type="button" onClick={() => open(g.id)} className="w-full text-left rounded-lg bg-slate-950/60 border border-slate-800 px-2.5 py-1.5 text-xs hover:border-amber-400/60 cursor-pointer">
                <b className="text-slate-100">{g.title}</b> <span className="text-slate-500">· {g.hostMember} · {g.participants.length}명</span>
                <div className="text-slate-400 truncate">{g.results.filter((r) => r.prize !== '통과').map((r) => `${r.member}→${r.prize}`).join(', ')}</div>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function LadderPlay({ game, onBack }: { game: LadderGame; onBack: () => void }) {
  const n = game.participants.length;
  const colW = 64, rowH = 22, top = 34, W = colW * n, H = top + game.rows * rowH + 40;
  const xs = (c: number) => colW / 2 + c * colW;
  const ys = (r: number) => top + (r + 0.5) * rowH;
  const paths = useMemo(
    () =>
      game.participants.map((_, start) => {
        let c = start;
        const pts: [number, number][] = [[xs(c), top - 6]];
        for (let row = 0; row < game.rows; row++) {
          const right = game.rungs.some((r) => r.row === row && r.col === c);
          const left = game.rungs.some((r) => r.row === row && r.col === c - 1);
          if (right || left) {
            pts.push([xs(c), ys(row)]);
            c += right ? 1 : -1;
            pts.push([xs(c), ys(row)]);
          }
        }
        pts.push([xs(c), top + game.rows * rowH + 6]);
        let len = 0;
        for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
        return { d: pts.map((p, i) => `${i ? 'L' : 'M'}${p[0]},${p[1]}`).join(' '), len, end: c };
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [game.id]
  );
  const [shown, setShown] = useState(0);
  useEffect(() => {
    setShown(0);
    const t = setInterval(() => setShown((s) => (s >= n ? s : s + 1)), 900);
    return () => clearInterval(t);
  }, [game.id, n]);
  return (
    <div>
      <div className="flex items-center justify-between mb-2">
        <div className="font-black text-white">{game.title}</div>
        <button type="button" onClick={onBack} className="text-xs px-3 py-1.5 rounded-lg bg-slate-800 border border-slate-700 cursor-pointer">← 새 사다리</button>
      </div>
      <div className="overflow-x-auto">
        <svg viewBox={`0 0 ${W} ${H}`} className="block mx-auto" style={{ minWidth: Math.min(W, 640), width: '100%', maxWidth: Math.max(W * 1.4, 300) }}>
          {game.participants.map((m, i) => (
            <g key={m}>
              <text x={xs(i)} y={16} fill={LADDER_COLORS[i % 12]} fontSize="12" fontWeight="900" textAnchor="middle">{m}</text>
              <line x1={xs(i)} y1={top - 6} x2={xs(i)} y2={top + game.rows * rowH + 6} stroke="#475569" strokeWidth="3" />
              <text x={xs(i)} y={H - 12} fill={game.prizes[i] === '통과' ? '#94a3b8' : '#fde047'} fontSize="12" fontWeight="900" textAnchor="middle">{game.prizes[i]}</text>
            </g>
          ))}
          {game.rungs.map((r, i) => (
            <line key={i} x1={xs(r.col)} y1={ys(r.row)} x2={xs(r.col + 1)} y2={ys(r.row)} stroke="#475569" strokeWidth="3" />
          ))}
          {paths.slice(0, shown).map((p, i) => (
            <LadderPath key={`${game.id}_${i}`} d={p.d} len={p.len} color={LADDER_COLORS[i % 12]} />
          ))}
        </svg>
      </div>
      <div className="mt-3 grid grid-cols-2 sm:grid-cols-3 gap-1.5 text-xs">
        {game.results.map((r, i) => (
          <div key={r.member} className={`rounded-lg px-2 py-1.5 border transition-opacity ${i < shown ? 'opacity-100' : 'opacity-20'} ${r.prize !== '통과' ? 'border-amber-400/60 bg-amber-500/10' : 'border-slate-800 bg-slate-950/50'}`}>
            <span style={{ color: LADDER_COLORS[i % 12] }} className="font-black">{r.member}</span> → <b className={r.prize !== '통과' ? 'text-amber-200' : 'text-slate-400'}>{i < shown ? r.prize : '?'}</b>
          </div>
        ))}
      </div>
    </div>
  );
}

function LadderPath({ d, len, color }: { d: string; len: number; color: string }) {
  const [off, setOff] = useState(len);
  useEffect(() => {
    const t = requestAnimationFrame(() => requestAnimationFrame(() => setOff(0)));
    return () => cancelAnimationFrame(t);
  }, []);
  return <path d={d} fill="none" stroke={color} strokeWidth="4" strokeLinejoin="round" strokeLinecap="round" style={{ strokeDasharray: len, strokeDashoffset: off, transition: 'stroke-dashoffset 0.85s linear' }} />;
}

// ───────────────────────────── 🎯 식사배틀 예측 ─────────────────────────────
const PRED_COLORS = ['#ec4899', '#f59e0b', '#22d3ee', '#a78bfa', '#34d399', '#f87171', '#60a5fa', '#facc15', '#fb923c', '#c084fc', '#2dd4bf', '#e879f9'];

/** 예측 현황 그래프: 도넛(후보별 건 가챠권 비율) + 막대(장수 · 인원 · 비율) — 12-07: 배당은 고정 ×2 */
function PredictChart({ round, myChoice }: { round: PredRound; myChoice?: string }) {
  const entries = Object.entries(round.byChoice).sort((a, b) => b[1] - a[1]);
  const total = round.pool || 0;
  const R = 34, C = 2 * Math.PI * R;
  let acc = 0;
  return (
    <div className="mt-2 flex items-center gap-3">
      <svg viewBox="0 0 90 90" className="w-[84px] h-[84px] shrink-0">
        <circle cx="45" cy="45" r={R} fill="none" stroke="#1e293b" strokeWidth="14" />
        {total > 0 &&
          entries.map(([m, v], i) => {
            const len = (v / total) * C;
            const el = (
              <circle key={m} cx="45" cy="45" r={R} fill="none" stroke={PRED_COLORS[i % PRED_COLORS.length]} strokeWidth="14"
                strokeDasharray={`${Math.max(0, len - (entries.length > 1 ? 1.2 : 0))} ${C}`} strokeDashoffset={-acc} transform="rotate(-90 45 45)" />
            );
            acc += len;
            return el;
          })}
        <text x="45" y="43" textAnchor="middle" fill="#fff" fontSize="15" fontWeight="900">{total}</text>
        <text x="45" y="56" textAnchor="middle" fill="#94a3b8" fontSize="9" fontWeight="700">장 · {round.bettors}명</text>
      </svg>
      <div className="flex-1 min-w-0 space-y-1">
        {total === 0 && <div className="text-[11px] text-slate-500">아직 아무도 안 걸었어요. 첫 예측의 주인공이 되어보세요!</div>}
        {entries.map(([m, v], i) => {
          const cnt = round.byChoiceCount?.[m];
          const pct = Math.round((v / total) * 100);
          return (
            <div key={m} className="text-[11px]">
              <div className="flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-sm shrink-0" style={{ background: PRED_COLORS[i % PRED_COLORS.length] }} />
                <span className={`font-bold truncate ${m === myChoice ? 'text-emerald-300' : 'text-slate-100'}`}>{m}{m === myChoice ? ' (내 선택)' : ''}</span>
                <span className="ml-auto shrink-0 text-slate-400">{v}장{cnt ? ` · ${cnt}명` : ''} · {pct}%</span>
              </div>
              <div className="mt-0.5 h-1.5 rounded bg-slate-800 overflow-hidden">
                <div className="h-full rounded transition-all duration-500" style={{ width: `${pct}%`, background: PRED_COLORS[i % PRED_COLORS.length] }} />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

interface PredRound {
  id: string;
  date: string;
  slot: string;
  closesAt: number;
  pool: number;
  bettors: number;
  byChoice: Record<string, number>;
  byChoiceCount?: Record<string, number>;
  myBet: { choice: string; amount: number } | null;
  iBet?: boolean;
}

function PredictPanel({ ctx }: { ctx: ArcadeApiCtx }) {
  const api = useArcadeApi(ctx);
  const [d, setD] = useState<any>(null);
  const [offset, setOffset] = useState(0);
  const [, tick] = useState(0);
  const [sel, setSel] = useState<Record<string, { choice: string; amount: number }>>({});
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const load = useCallback(async () => {
    const r = await api.get('predictions').catch(() => null);
    if (r?.success) {
      setD(r);
      setOffset(r.serverNow - Date.now());
    }
  }, [api]);
  useEffect(() => {
    load();
    const t = setInterval(() => tick((x) => x + 1), 1000);
    const t2 = setInterval(load, 15000);
    return () => {
      clearInterval(t);
      clearInterval(t2);
    };
  }, [load, ctx.member]);
  const now = Date.now() + offset;
  const left = (ms: number) => {
    const s = Math.max(0, Math.floor(ms / 1000));
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    return h > 0 ? `${h}시간 ${m}분` : `${m}분 ${s % 60}초`;
  };
  const bet = async (r: PredRound) => {
    const s = sel[r.id];
    if (!s?.choice) {
      setMsg({ text: '우승 후보를 골라주세요.', ok: false });
      return;
    }
    const { ok, data } = await api.post('predictions', { date: r.date, slot: r.slot, choice: s.choice, amount: s.amount || 1 });
    setMsg({ text: ok ? `✅ ${r.date} ${r.slot} — ${s.choice}에게 ${s.amount || 1}장 걸었어요! (남은 가챠권 ${data.tickets}장)` : data?.message || '실패했어요.', ok });
    load();
  };
  return (
    <div>
      <div className="text-xs text-slate-400 mb-3">
        끼니 업로드가 <b className="text-slate-200">시작되기 전</b>까지만 걸 수 있어요 (아침 04:30 · 점심 10:30 · 저녁 16:30 마감). 한 라운드에 1명만, 가챠권 1~{d?.maxBet ?? 2}장.
        <b className="text-amber-200">맞히면 건 장수 ×2</b>를 받고, 틀리면 건 장수를 잃어요 (동점 공동 우승이면 그중 누구를 골랐든 적중). 식사가 없거나 우승자가 정해지지 않으면 전원 환불.
      </div>
      {ctx.member && <div className="mb-2 text-xs">🎟️ 내 가챠권: <b className="text-amber-200">{d?.tickets ?? '-'}장</b></div>}
      {d?.suspended && <Msg text="예측은 점검 중입니다." />}
      <div className="space-y-2.5">
        {(d?.rounds || []).map((r: PredRound) => {
          const s = sel[r.id] || { choice: '', amount: 1 };
          const total = r.pool || 0;
          return (
            <div key={r.id} className="rounded-xl border border-pink-400/30 bg-slate-950/60 p-3">
              <div className="flex items-center justify-between">
                <div className="font-black text-white">{r.date.slice(5)} {r.slot}</div>
                <div className="text-[11px] text-pink-200">마감까지 {left(r.closesAt - now)}</div>
              </div>
              <div className="text-[11px] text-slate-400 mt-0.5">풀 {total}장 · {r.bettors}명 참여</div>
              <PredictChart round={r} myChoice={r.myBet?.choice} />
              {r.myBet ? (
                <div className="mt-2 text-xs font-bold text-emerald-300">✅ 내 예측: {r.myBet.choice} · {r.myBet.amount}장</div>
              ) : r.iBet ? (
                <div className="mt-2 text-xs font-bold text-emerald-300">✅ 이 라운드에 이미 예측했어요</div>
              ) : (
                <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <select value={s.choice} onChange={(e) => setSel((p) => ({ ...p, [r.id]: { ...s, choice: e.target.value } }))} className="rounded-lg bg-slate-900 border border-slate-700 px-2 py-1.5 text-xs">
                    <option value="">우승 후보 선택</option>
                    {MEMBER_NAMES.map((m) => <option key={m} value={m}>{m}</option>)}
                  </select>
                  {[1, 2, 3].slice(0, d?.maxBet ?? 2).map((a) => (
                    <button key={a} type="button" onClick={() => setSel((p) => ({ ...p, [r.id]: { ...s, amount: a } }))} className={`px-2.5 py-1.5 rounded-lg text-xs font-black border cursor-pointer ${s.amount === a ? 'bg-pink-500/30 border-pink-400 text-pink-100' : 'bg-slate-800 border-slate-700 text-slate-400'}`}>
                      {a}장
                    </button>
                  ))}
                  <button type="button" onClick={() => bet(r)} disabled={!ctx.member || d?.suspended} className="ml-auto px-3 py-1.5 rounded-lg bg-pink-600 text-white text-xs font-black disabled:opacity-40 cursor-pointer">
                    🎯 걸기
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {msg && <Msg text={msg.text} ok={msg.ok} />}
      <PredictHistory ctx={ctx} refreshKey={d?.serverNow ? Math.floor(d.serverNow / 60000) : 0} />
    </div>
  );
}

/** 📜 지난 예측 기록 (2026-12-05) — 마감된 라운드 전체를 페이지로, 누르면 우승자·베팅 내역·배당까지 */
interface PredHistItem extends Omit<PredRound, 'myBet' | 'closesAt'> {
  status: 'settled' | 'refunded' | 'waiting';
  closesAt: number | null;
  winningChoice: string | null;
  reason: string;
  bets: { member: string; choice: string; amount: number; settled: boolean; payout: number; hit: boolean; refunded: boolean }[];
}
const HIST_SIZE = 3; // 12-05: 한 페이지 3개, 나머지는 1·2·3 페이지 번호로
/** 페이지 번호 목록: 1 … 4 5 [6] 7 8 … 20 */
function pageList(cur: number, total: number): (number | '…')[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i);
  const set = new Set([0, total - 1, cur - 1, cur, cur + 1].filter((x) => x >= 0 && x < total));
  if (cur <= 2) [1, 2, 3].forEach((x) => set.add(x));
  if (cur >= total - 3) [total - 4, total - 3, total - 2].forEach((x) => set.add(x));
  const arr = [...set].sort((a, b) => a - b);
  const out: (number | '…')[] = [];
  arr.forEach((x, i) => {
    if (i && x - arr[i - 1] > 1) out.push('…');
    out.push(x);
  });
  return out;
}
function PredictHistory({ ctx, refreshKey }: { ctx: ArcadeApiCtx; refreshKey: number }) {
  const api = useArcadeApi(ctx);
  const [mine, setMine] = useState(false);
  const [page, setPage] = useState(0);
  const [h, setH] = useState<{ total: number; pageSize: number; items: PredHistItem[]; admin?: boolean } | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  useEffect(() => {
    let stop = false;
    api
      .get(`predictions?history=1&size=${HIST_SIZE}&page=${page}${mine ? '&mine=1' : ''}`)
      .then((r) => !stop && r?.success && setH(r))
      .catch(() => {});
    return () => {
      stop = true;
    };
  }, [api, page, mine, refreshKey, ctx.member]);
  const pages = h ? Math.max(1, Math.ceil(h.total / h.pageSize)) : 1;
  const me = ctx.member;
  const tab = (v: boolean, label: string) => (
    <button type="button" onClick={() => { setMine(v); setPage(0); setOpen(null); }} disabled={v && !me}
      className={`px-2.5 py-1 rounded-lg text-[11px] font-black border cursor-pointer disabled:opacity-40 ${mine === v ? 'bg-pink-500/25 border-pink-400 text-pink-100' : 'bg-slate-900 border-slate-700 text-slate-400'}`}>{label}</button>
  );
  return (
    <div className="mt-4 rounded-xl bg-slate-950/60 border border-slate-800 p-2.5 text-xs">
      <div className="flex items-center gap-1.5 mb-2">
        <div className="font-black text-slate-200 mr-auto">📜 지난 예측 기록{h?.admin && <span className="ml-1.5 text-[10px] font-black text-amber-300">👑 관리자: 예측 전부 보기</span>}</div>
        {tab(false, '전체 라운드')}
        {tab(true, '내가 건 라운드')}
      </div>
      {!h && <div className="text-slate-500">불러오는 중…</div>}
      {h && !h.items.length && <div className="text-slate-500">{mine ? '아직 건 기록이 없어요.' : '아직 마감된 라운드가 없어요.'}</div>}
      <div className="space-y-1.5">
        {h?.items.map((r) => {
          const myBet = me ? r.bets.find((b) => b.member === me) : undefined;
          const isOpen = open === r.id;
          const result = r.status === 'waiting'
            ? <span className="text-slate-400">⏳ 결과 대기</span>
            : r.status === 'refunded'
              ? <span className="text-slate-300">↩️ 환불{r.reason ? ` (${r.reason})` : ''}</span>
              : <span className="text-amber-200">🏆 {r.winningChoice}</span>;
          const mineTag = myBet
            ? !myBet.settled ? <span className="text-slate-400">대기</span>
              : myBet.refunded ? <span className="text-slate-300">환불 {myBet.payout}장</span>
              : myBet.hit ? <span className="text-emerald-300">적중 +{myBet.payout}</span>
              : <span className="text-rose-300">실패 -{myBet.amount}</span>
            : null;
          return (
            <div key={r.id} className={`rounded-lg border ${isOpen ? 'border-pink-400/50 bg-slate-900/80' : 'border-slate-800 bg-slate-950/40'}`}>
              <button type="button" onClick={() => setOpen(isOpen ? null : r.id)} className="w-full flex items-center gap-2 px-2 py-1.5 text-left cursor-pointer">
                <span className="font-black text-white shrink-0">{r.date.slice(5)} {r.slot}</span>
                <span className="truncate">{result}</span>
                <span className="ml-auto shrink-0 text-slate-400">풀 {r.pool}장 · {r.bettors}명</span>
                {mineTag && <span className="shrink-0 font-bold">· 나 {mineTag}</span>}
                <span className="shrink-0 text-slate-500">{isOpen ? '▲' : '▼'}</span>
              </button>
              {isOpen && (
                <div className="px-2 pb-2">
                  {r.pool > 0 && <PredictChart round={{ ...r, closesAt: r.closesAt || 0, myBet: myBet ? { choice: myBet.choice, amount: myBet.amount } : null }} myChoice={myBet?.choice} />}
                  <table className="mt-2 w-full text-[11px]">
                    <thead>
                      <tr className="text-slate-500 text-left">
                        <th className="font-bold py-0.5">참가자</th>
                        <th className="font-bold">예측</th>
                        <th className="font-bold text-right">건 장수</th>
                        <th className="font-bold text-right">결과</th>
                      </tr>
                    </thead>
                    <tbody>
                      {r.bets.map((b) => (
                        <tr key={b.member} className={`border-t border-slate-800 ${b.member === me ? 'text-emerald-200' : 'text-slate-200'}`}>
                          <td className="py-0.5 font-bold">{b.member}</td>
                          <td>{b.choice === '??' ? <span className="text-slate-500 font-black" title="누구를 골랐는지는 비공개예요">??</span> : <>{b.choice}{r.winningChoice && r.status === 'settled' && b.hit ? ' 🎯' : ''}</>}</td>
                          <td className="text-right">{b.amount}장</td>
                          <td className="text-right">
                            {!b.settled ? <span className="text-slate-400">대기</span> : b.refunded ? <span className="text-slate-300">환불 {b.payout}</span> : b.hit ? <span className="text-emerald-300 font-bold">+{b.payout}</span> : <span className="text-rose-300">-{b.amount}</span>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  {r.status !== 'waiting' && r.winningChoice && r.status === 'refunded' && <div className="mt-1 text-[10px] text-slate-500">그 끼니 우승: {r.winningChoice}</div>}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {h && pages > 1 && (
        <div className="mt-2 flex flex-wrap items-center justify-center gap-1">
          <button type="button" onClick={() => { setPage((p) => Math.max(0, p - 1)); setOpen(null); }} disabled={page === 0} className="px-2 py-1 rounded-md bg-slate-800 text-slate-300 disabled:opacity-30 cursor-pointer" aria-label="이전 페이지">◀</button>
          {pageList(page, pages).map((x, i) =>
            x === '…' ? (
              <span key={`e${i}`} className="px-1 text-slate-500">…</span>
            ) : (
              <button
                key={x}
                type="button"
                onClick={() => { setPage(x); setOpen(null); }}
                aria-current={x === page ? 'page' : undefined}
                className={`min-w-[26px] px-1.5 py-1 rounded-md font-black cursor-pointer border ${x === page ? 'bg-pink-500/30 border-pink-400 text-pink-100' : 'bg-slate-800 border-slate-700 text-slate-300 hover:border-pink-400/60'}`}
              >
                {x + 1}
              </button>
            )
          )}
          <button type="button" onClick={() => { setPage((p) => Math.min(pages - 1, p + 1)); setOpen(null); }} disabled={page >= pages - 1} className="px-2 py-1 rounded-md bg-slate-800 text-slate-300 disabled:opacity-30 cursor-pointer" aria-label="다음 페이지">▶</button>
        </div>
      )}
    </div>
  );
}

// ───────────────────────────── 🏆 명예의 전당 ─────────────────────────────
function FamePanel({ ctx, onTitleChanged }: { ctx: ArcadeApiCtx; onTitleChanged?: () => void }) {
  const api = useArcadeApi(ctx);
  const [tab, setTab] = useState<'book' | 'ach' | 'rank'>('book');
  const [who, setWho] = useState(ctx.member || MEMBER_NAMES[0]);
  const [prof, setProf] = useState<any>(null);
  const [period, setPeriod] = useState<'week' | 'month' | 'all'>('month');
  const [board, setBoard] = useState<any>(null);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const loadProf = useCallback(async () => {
    setProf(null);
    const d = await api.get(`profile?member=${encodeURIComponent(who)}`, false).catch(() => null);
    if (d?.success) setProf(d);
  }, [api, who]);
  useEffect(() => {
    if (tab !== 'rank') loadProf();
  }, [tab, loadProf]);
  useEffect(() => {
    if (tab !== 'rank') return;
    setBoard(null);
    api.get(`leaderboard?period=${period}`, false).then((d) => d?.success && setBoard(d)).catch(() => {});
  }, [api, tab, period]);
  const equip = async (id: string | null) => {
    const { ok, data } = await api.post('profile', { action: 'equip', titleId: id });
    setMsg({ text: ok ? (id ? '칭호를 장착했어요! 로비 이름표에 표시돼요.' : '칭호를 뺐어요.') : data?.message || '실패했어요.', ok });
    if (ok) {
      loadProf();
      onTitleChanged?.();
    }
  };
  const mine = who === ctx.member;
  const got = prof ? prof.collection.filter((c: any) => c.count > 0).length : 0;
  return (
    <div>
      <div className="flex gap-1.5 mb-3">
        {[
          { k: 'book', t: '📖 도감' },
          { k: 'ach', t: '🎖️ 업적·칭호' },
          { k: 'rank', t: '🏆 랭킹' },
        ].map((b) => (
          <button key={b.k} type="button" onClick={() => setTab(b.k as any)} className={`flex-1 py-2 rounded-xl text-xs font-black border cursor-pointer ${tab === b.k ? 'bg-amber-500/25 border-amber-400 text-amber-100' : 'bg-slate-800 border-slate-700 text-slate-400'}`}>
            {b.t}
          </button>
        ))}
      </div>
      {tab !== 'rank' && (
        <div className="flex items-center gap-2 mb-3 text-xs">
          <span className="text-slate-400">누구의 기록?</span>
          <select value={who} onChange={(e) => setWho(e.target.value)} className="rounded-lg bg-slate-900 border border-slate-700 px-2 py-1.5">
            {MEMBER_NAMES.map((m) => <option key={m} value={m}>{m}{m === ctx.member ? ' (나)' : ''}</option>)}
          </select>
          {prof && tab === 'book' && <span className="ml-auto font-black text-amber-200">{got} / {prof.collection.length}칸</span>}
        </div>
      )}
      {tab !== 'rank' && !prof && <div className="py-10 text-center text-slate-500 text-xs">불러오는 중...</div>}
      {tab === 'book' && prof && (
        <div className="space-y-3">
          {Array.isArray(prof.collectionRanking) && prof.collectionRanking.length > 0 && (
            <div className="rounded-xl border border-amber-400/30 bg-slate-950/70 p-2.5">
              <div className="flex flex-wrap items-center justify-between gap-1 mb-1.5">
                <div className="text-[11px] font-black text-amber-200">🏆 전 멤버 피규어·인형 도감 수집 랭킹</div>
                <div className="text-[10px] text-slate-400">점수: 기본 1점 · 🥇황금 +1점 · 🌈무지개 +2점</div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1 text-[11px]">
                {prof.collectionRanking.slice(0, 12).map((r: any, idx: number) => {
                  const rank = Number(r.rank) || idx + 1;
                  const medal = rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : `${rank}.`;
                  const hasWeighted = typeof r.score === 'number';
                  return (
                    <div key={r.member} className={`flex items-center justify-between px-2 py-1 rounded-lg border ${r.member === who ? 'border-emerald-400/60 bg-emerald-500/10 font-black text-emerald-200' : 'border-slate-800 bg-slate-900/60 text-slate-300'}`}>
                      <span className="truncate">
                        {medal} {r.member}
                        {r.tied ? <span className="text-[9px] text-amber-300/80 ml-0.5">(공동)</span> : null}
                      </span>
                      <span className="font-mono text-[10px] text-amber-300 shrink-0 ml-1">
                        {hasWeighted ? `${r.score}점 · ` : ''}
                        {r.count}/{r.total} ({r.pct}%)
                        {Number(r.rainbowKinds) > 0 ? ` 🌈${r.rainbowKinds}` : ''}
                        {Number(r.goldKinds) > 0 ? ` 🥇${r.goldKinds}` : ''}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
          <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
            {prof.collection.map((c: any) => (
              <div key={c.key} className={`rounded-xl border p-2 text-center ${c.count ? (c.rainbow ? 'border-fuchsia-400 bg-fuchsia-500/10' : c.gold ? 'border-amber-400 bg-amber-500/10' : 'border-emerald-400/50 bg-emerald-500/5') : 'border-dashed border-slate-700 bg-slate-950/60'}`}>
                {/* 미획득도 무엇인지 보여 줘서 도감 수집 목표가 되게 (12-05) */}
                <div className={`text-xl ${c.count ? '' : 'grayscale opacity-60'}`}>{c.count ? (c.rainbow ? '🌈' : c.gold ? '🥇' : '✅') : '🎯'}</div>
                <div className={`text-[10px] font-bold leading-tight mt-0.5 line-clamp-2 min-h-[2.4em] ${c.count ? '' : 'text-slate-400'}`}>{c.label}</div>
                <div className={`text-[10px] mt-0.5 ${c.count ? 'text-slate-400' : 'text-slate-500 font-bold'}`}>{c.count ? `×${c.count}` : '🔒 미획득'}</div>
              </div>
            ))}
          </div>
        </div>
      )}
      {tab === 'ach' && prof && (
        <div className="space-y-1.5">
          {prof.achievements.map((a: any) => (
            <div key={a.id} className={`flex items-center gap-2 rounded-xl border px-3 py-2 ${a.unlocked ? 'border-amber-400/50 bg-amber-500/10' : 'border-slate-800 bg-slate-950/60'}`}>
              <div className="text-lg">{a.unlocked ? '🎖️' : '🔒'}</div>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-black text-white">「{a.label}」 <span className="font-normal text-slate-400">{a.desc}</span></div>
                <div className="mt-1 h-1.5 rounded bg-slate-800 overflow-hidden"><div className="h-full bg-amber-400" style={{ width: `${(a.progress / a.goal) * 100}%` }} /></div>
              </div>
              <div className="text-[10px] text-slate-400 w-12 text-right">{a.progress}/{a.goal}</div>
              {mine && a.unlocked && (
                prof.equippedTitleId === a.id ? (
                  <button type="button" onClick={() => equip(null)} className="px-2 py-1 rounded-lg bg-amber-500 text-slate-950 text-[10px] font-black cursor-pointer">장착 중</button>
                ) : (
                  <button type="button" onClick={() => equip(a.id)} className="px-2 py-1 rounded-lg bg-slate-800 border border-amber-400/50 text-amber-200 text-[10px] font-black cursor-pointer">장착</button>
                )
              )}
            </div>
          ))}
          {msg && <Msg text={msg.text} ok={msg.ok} />}
          <div className="text-[10px] text-slate-500 pt-1">업적은 기록·자랑용이에요 (보상 없음). 해금한 칭호 1개를 장착하면 로비 이름표에 보여요.</div>
        </div>
      )}
      {tab === 'rank' && (
        <div>
          <div className="flex gap-1.5 mb-3">
            {[
              { k: 'week', t: '이번 주' },
              { k: 'month', t: '이번 달' },
              { k: 'all', t: '전체' },
            ].map((b) => (
              <button key={b.k} type="button" onClick={() => setPeriod(b.k as any)} className={`px-3 py-1.5 rounded-lg text-xs font-black border cursor-pointer ${period === b.k ? 'bg-amber-500/25 border-amber-400 text-amber-100' : 'bg-slate-800 border-slate-700 text-slate-400'}`}>
                {b.t}
              </button>
            ))}
          </div>
          {!board && <div className="py-10 text-center text-slate-500 text-xs">불러오는 중...</div>}
          <div className="grid sm:grid-cols-2 gap-2">
            {(board?.boards || []).map((b: any) => (
              <div key={b.key} className="rounded-xl border border-slate-800 bg-slate-950/60 p-2.5">
                <div className="text-xs font-black text-amber-200 mb-1">{b.title}</div>
                {b.rows.slice(0, 5).map((r: any, i: number) => {
                  const rank = Number(r.rank) || i + 1;
                  const medal = rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : `${rank}.`;
                  return (
                    <div key={r.member} className={`flex justify-between text-xs ${r.member === ctx.member ? 'text-amber-100 font-black' : ''}`}>
                      <span>
                        {medal} {r.member}
                        {r.tied ? <span className="text-[10px] text-amber-300/80 ml-1">(공동)</span> : null}
                      </span>
                      <span className="text-slate-300">{r.text}</span>
                    </div>
                  );
                })}
                {!b.rows.length && <div className="text-[11px] text-slate-500">기록 없음</div>}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// ───────────────────────────── 📈 모의투자 ─────────────────────────────
const SYM_NAMES: Record<string, string> = {
  BTC: '비트코인',
  ETH: '이더리움',
  SOL: '솔라나',
  DOGE: '도지코인',
  XRP: '리플',
  SOXL: 'SOXL',
  TQQQ: 'TQQQ',
  ANT: 'ANT',
  CRWV: 'CRWV',
  AAPL: 'AAPL',
};
const USD_SYMS = new Set(['SOXL', 'TQQQ', 'ANT', 'CRWV', 'AAPL']);

/** 보유 종목 한 줄 (본인·관리자에게만 서버가 내려준다) */
function TradePositions({ list }: { list?: any[] }) {
  if (!list) return null;
  if (!list.length) return <div className="pl-5 text-[10px] text-slate-500">보유 종목 없음 (현금)</div>;
  return (
    <div className="pl-5 flex flex-wrap gap-x-2 text-[10px]">
      {list.map((h: any) => (
        <span key={`${h.side}${h.symbol}`} className={h.side === 'short' ? 'text-fuchsia-300' : 'text-rose-300'}>
          {h.side === 'short' ? '숏' : '롱'} {h.symbol} <span className={pctCls(h.value - h.cost)}>{h.cost ? `${h.value >= h.cost ? '+' : ''}${(((h.value / h.cost) - 1) * 100).toFixed(1)}%` : ''}</span>
        </span>
      ))}
    </div>
  );
}

function TradePanel({ ctx }: { ctx: ArcadeApiCtx }) {
  const api = useArcadeApi(ctx);
  const [d, setD] = useState<any>(null);
  const [sym, setSym] = useState('BTC');
  const [krw, setKrw] = useState('');
  const [exDir, setExDir] = useState<'AI_TO_AL' | 'AL_TO_AI' | 'SOL_TO_AI'>('AI_TO_AL');
  const [exAmt, setExAmt] = useState('');
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [busy, setBusy] = useState(false);
  const [mode, setMode] = useState<'long' | 'short'>('long');
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setTick((v) => v + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const load = useCallback(async () => {
    const r = await api.get('trade').catch(() => null);
    if (r?.success) setD(r);
  }, [api]);
  useEffect(() => {
    load();
    const t = setInterval(load, 5000);
    return () => clearInterval(t);
  }, [load, ctx.member]);
  const pf = d?.portfolio;
  const isUsd = USD_SYMS.has(sym);
  const unitLabel = isUsd ? 'AL' : 'AI';
  const price = d?.prices?.[sym]?.price || 0;
  const fxRate = Number(d?.fxRate || 1350);
  const hold = (mode === 'short' ? pf?.shorts : pf?.holdings)?.find((h: any) => h.symbol === sym);
  const cdLeft = hold ? Math.max(0, (d?.cooldownMs || 30000) - (Date.now() - hold.lastAt)) : 0;
  const serverSkew = d?.serverNow ? d.serverNow - Date.now() : 0;
  const nextLeft = d?.nextPriceAt ? Math.max(0, d.nextPriceAt - (Date.now() + serverSkew)) : 0;
  const hm = (t: number) => new Date(t).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Seoul' });
  useEffect(() => {
    // 5분 갱신 시각이 지나면 바로 새 시세를 받아 온다
    if (d?.nextPriceAt && nextLeft === 0) {
      const t = setTimeout(load, 1500);
      return () => clearTimeout(t);
    }
  }, [d?.nextPriceAt, nextLeft === 0, load]);
  const SIDE_TXT: Record<string, string> = { BUY: '🟥 매수', SELL: '🟦 매도', SHORT: '🟪 숏 진입', COVER: '🟩 숏 정리' };
  const order = async (side: 'BUY' | 'SELL' | 'SHORT' | 'COVER', amount: number, targetSym = sym) => {
    if (busy) return;
    setBusy(true);
    const targetUsd = USD_SYMS.has(targetSym);
    const { ok, data } = await api.post('trade', side === 'BUY' || side === 'SHORT' ? { side, symbol: targetSym, krw: targetUsd ? Math.floor(amount * 100) / 100 : Math.floor(amount) } : { side, symbol: targetSym, qty: amount });
    setBusy(false);
    const u = data?.currency || (targetUsd ? 'AL' : 'AI');
    const pxStr = u === 'AL' ? `$${fmt(data?.price, 2)}` : `${fmt(data?.price)} AI`;
    setMsg({
      text: ok
        ? `${SIDE_TXT[side]} 체결: ${targetSym} ${fmt(data.qty, 8)}개 @ ${pxStr} (수수료 ${fmt(data.fee, u === 'AL' ? 2 : 0)} ${u}${side === 'SELL' || side === 'COVER' ? ` · 받은 금액 ${fmt(data.total, u === 'AL' ? 2 : 0)} ${u}` : ''})`
        : data?.message || '주문 실패',
      ok,
    });
    if (ok && targetSym === sym) setKrw('');
    load();
  };
  const exchange = async () => {
    if (busy || !exAmt) return;
    setBusy(true);
    const { ok, data } = await api.post('trade', { side: 'EXCHANGE', direction: exDir, amount: Number(exAmt) });
    setBusy(false);
    setMsg({
      text: ok
        ? exDir === 'SOL_TO_AI'
          ? `💱 SOL 환전 완료: ${data.spent} SOL → ${fmt(data.gained)} AI`
          : exDir === 'AI_TO_AL'
            ? `💱 환전 완료: ${fmt(data.spent)} AI → ${fmt(data.gained, 2)} AL (환율 1 AL = ${fmt(data.fxRate, 2)} AI)`
            : `💱 환전 완료: ${fmt(data.spent, 2)} AL → ${fmt(data.gained)} AI (환율 1 AL = ${fmt(data.fxRate, 2)} AI)`
        : data?.message || '환전 실패',
      ok,
    });
    if (ok) setExAmt('');
    load();
  };
  const myRank = d?.ranking?.findIndex((r: any) => r.member === ctx.member) ?? -1;
  const krwList = d?.krwSymbols || ['BTC', 'ETH', 'SOL', 'DOGE', 'XRP'];
  const usdList = d?.usdSymbols || ['SOXL', 'TQQQ', 'ANT', 'CRWV', 'AAPL'];
  return (
    <div>
      <div className="text-xs text-slate-400 mb-3">
        가상 모의투자. 시세는 <b className="text-slate-200">5분마다</b> 갱신되고 그 가격으로 바로 체결돼요. 12/14(월) 00:00에 <b className="text-slate-200">500,000 AI (0 AL)</b>로 초기화되어 시작하며, 이후부터는 현금과 보유 포지션이 매주 이어집니다. (매주 일요일 24시 주간 수익률 정산)
        그 주에 1번 이상 거래한 사람 중 <b className="text-amber-200">1·2·3위에게 가챠권 10·5·3장</b>. 수수료 0.05%, 같은 종목은 30초에 1번.
        <b className="text-fuchsia-200"> 숏(공매도)</b>은 가격이 내려가면 이익, 올라가면 손해예요 (최대 손실 = 넣은 금액).
        <div className="mt-1.5 text-sm font-black text-cyan-200">AI(원화), AL(달러화) 개념을 도입했습니다.</div>
      </div>
      <div className="mb-2 flex items-center justify-between text-[11px] text-slate-400">
        <span>🕒 시세 기준 {d?.priceAt ? hm(d.priceAt) : '-'} · 환율 1 AL = {fmt(fxRate, 2)} AI</span>
        <span>다음 갱신 {d?.nextPriceAt ? `${hm(d.nextPriceAt)} (${Math.floor(nextLeft / 60000)}분 ${Math.floor((nextLeft % 60000) / 1000)}초 후)` : '-'}</span>
      </div>
      {d?.suspended && <Msg text="모의투자는 점검 중입니다." />}
      <div className="grid grid-cols-5 gap-1 mb-1.5">
        {krwList.map((s: string) => {
          const p = d?.prices?.[s];
          return (
            <button key={s} type="button" onClick={() => { setSym(s); setKrw(''); }} className={`rounded-xl border px-1 py-2 text-center cursor-pointer ${sym === s ? 'border-emerald-400 bg-emerald-500/10' : 'border-slate-800 bg-slate-950/60'}`}>
              <div className="text-xs font-black text-white">{s}</div>
              <div className="text-[10px] text-slate-300 truncate">{p ? fmt(p.price, p.price < 100 ? 2 : 0) : '-'}</div>
              <div className={`text-[10px] font-bold ${pctCls(p?.change || 0)}`}>{p ? `${p.change > 0 ? '+' : ''}${p.change.toFixed(2)}%` : ''}</div>
            </button>
          );
        })}
      </div>
      <div className="grid grid-cols-5 gap-1 mb-3">
        {usdList.map((s: string) => {
          const p = d?.prices?.[s];
          return (
            <button key={s} type="button" onClick={() => { setSym(s); setKrw(''); }} className={`rounded-xl border px-1 py-2 text-center cursor-pointer ${sym === s ? 'border-cyan-400 bg-cyan-500/10' : 'border-slate-800 bg-slate-950/60'}`}>
              <div className="text-xs font-black text-cyan-200">{s}</div>
              <div className="text-[10px] text-slate-300 truncate">{p ? `$${fmt(p.price, 2)}` : '-'}</div>
              <div className={`text-[10px] font-bold ${pctCls(p?.change || 0)}`}>{p ? `${p.change > 0 ? '+' : ''}${p.change.toFixed(2)}%` : ''}</div>
            </button>
          );
        })}
      </div>
      {d?.admin && <div className="mb-2 text-[11px] font-black text-amber-300">👑 관리자 — 모든 참가자의 보유 종목이 보입니다</div>}
      {ctx.member && d && !pf && (
        <div className="mb-3 rounded-xl border border-slate-700 bg-slate-950/60 p-2.5 text-[11px] text-slate-400">
          🔒 {ctx.member}님의 보유 종목은 이 멤버로 인증된 화면에서만 보여요. 다른 사람은 수익률(결과)만 볼 수 있어요.
        </div>
      )}
      {pf && (
        <div className="rounded-xl border border-emerald-400/30 bg-slate-950/60 p-3 mb-3">
          <div className="flex justify-between text-xs">
            <span>총 평가액 <b className="text-white text-sm">{fmt(pf.value)} AI</b></span>
            <span className={`font-black ${pctCls(pf.value - d.seed)}`}>{pf.value >= d.seed ? '+' : ''}{(((pf.value / d.seed) - 1) * 100).toFixed(2)}%</span>
          </div>
          <div className="text-[11px] text-slate-400">
            보유 <b className="text-slate-200">{fmt(pf.cash)} AI</b> · <b className="text-cyan-200">{fmt(pf.alCash ?? 0, 2)} AL</b> · 거래 {pf.tradeCount}회{myRank >= 0 ? ` · 현재 ${myRank + 1}위` : ''}
          </div>
          {pf.holdings.length > 0 && (
            <div className="mt-2 space-y-0.5">
              {pf.holdings.map((h: any) => {
                const u = h.currency || (USD_SYMS.has(h.symbol) ? 'AL' : 'AI');
                return (
                  <div key={h.symbol} className="flex justify-between text-[11px]">
                    <span>🟥 롱 {h.symbol} {fmt(h.qty, 8)}개</span>
                    <span className={pctCls(h.value - h.cost)}>{u === 'AL' ? `$${fmt(h.value, 2)}` : `${fmt(h.value)} AI`} ({h.cost ? `${h.value >= h.cost ? '+' : ''}${(((h.value / h.cost) - 1) * 100).toFixed(2)}%` : '-'})</span>
                  </div>
                );
              })}
            </div>
          )}
          {(pf.shorts || []).length > 0 && (
            <div className="mt-1 space-y-0.5">
              {pf.shorts.map((h: any) => {
                const u = h.currency || (USD_SYMS.has(h.symbol) ? 'AL' : 'AI');
                return (
                  <div key={h.symbol} className="flex justify-between text-[11px]">
                    <span>🟪 숏 {h.symbol} {fmt(h.qty, 8)}개</span>
                    <span className={pctCls(h.value - h.cost)}>{u === 'AL' ? `$${fmt(h.value, 2)}` : `${fmt(h.value)} AI`} ({h.cost ? `${h.value >= h.cost ? '+' : ''}${(((h.value / h.cost) - 1) * 100).toFixed(2)}%` : '-'})</span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
      {ctx.member && pf && (
        <div className="rounded-xl border border-cyan-500/30 bg-slate-950/60 p-3 mb-3">
          <div className="flex items-center justify-between gap-2 flex-wrap text-xs font-black text-cyan-200 mb-2">
            <span>💱 환전 (AI 원화 ↔ AL 달러)</span>
            <span className="px-2 py-0.5 rounded-lg bg-cyan-500/15 border border-cyan-400/40 text-[11px] font-bold text-cyan-100">
              실시간 원/달러 환율: 1 AL($1) = {fmt(fxRate, 2)} AI(원)
            </span>
          </div>
          <div className="flex gap-1 mb-2">
            {[
              { k: 'AI_TO_AL', t: 'AI → AL' },
              { k: 'AL_TO_AI', t: 'AL → AI' },
              { k: 'SOL_TO_AI', t: 'SOL → AI (0.001=10만)' },
            ].map((x) => (
              <button key={x.k} type="button" onClick={() => { setExDir(x.k as any); setExAmt(''); }} className={`flex-1 py-1.5 rounded-lg text-[11px] font-black border cursor-pointer ${exDir === x.k ? (x.k === 'SOL_TO_AI' ? 'bg-amber-600/30 border-amber-400 text-amber-100' : 'bg-cyan-600/30 border-cyan-400 text-cyan-100') : 'bg-slate-900 border-slate-700 text-slate-400'}`}>
                {x.t}
              </button>
            ))}
          </div>
          {exDir === 'SOL_TO_AI' && (
            <div className="text-[11px] text-amber-200 mb-1.5">
              보유 사용 가능 SOL: <b>{Number(d?.availableSol || 0).toFixed(4)} SOL</b> (최대 {Math.floor((Number(d?.availableSol || 0) + 1e-9) / 0.001)}단위 = {fmt(Math.floor((Number(d?.availableSol || 0) + 1e-9) / 0.001) * 100_000)} AI)
            </div>
          )}
          <div className="flex gap-1.5">
            <input
              value={exAmt}
              onChange={(e) => setExAmt((exDir === 'SOL_TO_AI' ? e.target.value.replace(/[^\d]/g, '') : e.target.value.replace(/[^\d.]/g, '')).slice(0, 12))}
              inputMode={exDir === 'SOL_TO_AI' ? 'numeric' : 'decimal'}
              placeholder={exDir === 'AI_TO_AL' ? '환전할 AI 금액' : exDir === 'AL_TO_AI' ? '환전할 AL 금액' : '0.001 SOL 단위 수 (예: 1 = 10만 AI)'}
              className="flex-1 min-w-0 rounded-lg bg-slate-900 border border-slate-700 px-2 py-1.5 text-xs outline-none focus:border-cyan-400"
            />
            <button type="button" disabled={busy || !exAmt || d?.suspended} onClick={exchange} className={`px-3 rounded-lg text-white text-xs font-black disabled:opacity-40 cursor-pointer ${exDir === 'SOL_TO_AI' ? 'bg-amber-600' : 'bg-cyan-600'}`}>
              환전
            </button>
          </div>
          {exDir === 'SOL_TO_AI' ? (
            <div className="mt-1.5 flex items-center justify-between gap-1">
              {[1, 5, 10].map((u) => (
                <button key={u} type="button" onClick={() => setExAmt(String(u))} className="flex-1 py-1 rounded-md bg-slate-800 text-[10px] font-bold text-amber-200 cursor-pointer">
                  {(u * 0.001).toFixed(3)} SOL ({u * 10}만)
                </button>
              ))}
              <button
                type="button"
                onClick={() => setExAmt(String(Math.max(0, Math.floor((Number(d?.availableSol || 0) + 1e-9) / 0.001))))}
                className="flex-1 py-1 rounded-md bg-slate-800 text-[10px] font-bold text-slate-300 cursor-pointer"
              >
                최대
              </button>
            </div>
          ) : (
            <div className="mt-1.5 flex items-center justify-between gap-1">
              {[10, 25, 50, 100].map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => {
                    const base = exDir === 'AI_TO_AL' ? pf.cash : (pf.alCash || 0);
                    setExAmt(String(exDir === 'AI_TO_AL' ? Math.floor((base * p) / 100) : Math.floor(((base * p) / 100) * 100) / 100));
                  }}
                  className="flex-1 py-1 rounded-md bg-slate-800 text-[10px] font-bold text-slate-300 cursor-pointer"
                >
                  {p}%
                </button>
              ))}
            </div>
          )}
          {Number(exAmt) > 0 && (
            <div className="mt-1.5 text-[11px] text-cyan-200">
              예상 수령:{' '}
              {exDir === 'SOL_TO_AI'
                ? `${fmt(Math.floor(Number(exAmt)) * 100_000)} AI (${(Math.floor(Number(exAmt)) * 0.001).toFixed(3)} SOL 사용)`
                : exDir === 'AI_TO_AL'
                  ? `${fmt(Math.floor((Number(exAmt) / fxRate) * 100) / 100, 2)} AL`
                  : `${fmt(Math.floor(Number(exAmt) * fxRate))} AI`}
            </div>
          )}
        </div>
      )}
      {ctx.member && pf && (
        <div className="rounded-xl border border-slate-800 bg-slate-950/60 p-3">
          <div className="text-xs font-black text-white mb-2">
            {sym} {SYM_NAMES[sym]} · {isUsd ? `$${fmt(price, 2)}` : `${fmt(price, price < 100 ? 2 : 0)} AI`}{' '}
            <span className="text-[11px] font-normal text-slate-400">({isUsd ? '달러 · AL 결제' : '원화 · AI 결제'})</span>
            {cdLeft > 0 && <span className="ml-2 text-amber-300 font-bold">⏱ {Math.ceil(cdLeft / 1000)}초 뒤 거래 가능</span>}
          </div>
          <div className="flex gap-1 mb-2">
            {[
              { k: 'long', t: '🟥 롱 (오르면 이익)' },
              { k: 'short', t: '🟪 숏 (내리면 이익)' },
            ].map((m) => (
              <button key={m.k} type="button" onClick={() => setMode(m.k as any)} className={`flex-1 py-1.5 rounded-lg text-[11px] font-black border cursor-pointer ${mode === m.k ? (m.k === 'long' ? 'bg-rose-600/30 border-rose-400 text-rose-100' : 'bg-fuchsia-600/30 border-fuchsia-400 text-fuchsia-100') : 'bg-slate-900 border-slate-700 text-slate-400'}`}>
                {m.t}
              </button>
            ))}
          </div>
          <div className="flex gap-1.5">
            <input
              value={krw}
              onChange={(e) => setKrw((isUsd ? e.target.value.replace(/[^\d.]/g, '') : e.target.value.replace(/[^\d]/g, '')).slice(0, 12))}
              inputMode={isUsd ? 'decimal' : 'numeric'}
              placeholder={mode === 'long' ? `매수 금액 (${unitLabel}, ${isUsd ? '10' : '5,000'} 이상)` : `숏 금액 = 증거금 (${unitLabel}, ${isUsd ? '10' : '5,000'} 이상)`}
              className="flex-1 min-w-0 rounded-lg bg-slate-900 border border-slate-700 px-2 py-1.5 text-xs outline-none focus:border-rose-400"
            />
            <button type="button" disabled={busy || !krw || d?.suspended} onClick={() => order(mode === 'long' ? 'BUY' : 'SHORT', Number(krw))} className={`px-3 rounded-lg text-white text-xs font-black disabled:opacity-40 cursor-pointer ${mode === 'long' ? 'bg-rose-600' : 'bg-fuchsia-600'}`}>{mode === 'long' ? '매수' : '숏 진입'}</button>
          </div>
          <div className="mt-1.5 flex gap-1">
            {[10, 25, 50, 100].map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => {
                  const cashBase = isUsd ? (pf.alCash || 0) : pf.cash;
                  setKrw(String(isUsd ? Math.floor(((cashBase * p) / 100) * 100) / 100 : Math.floor((cashBase * p) / 100)));
                }}
                className="flex-1 py-1 rounded-md bg-slate-800 text-[10px] font-bold text-slate-300 cursor-pointer"
              >
                현금 {p}%
              </button>
            ))}
          </div>
          <div className="mt-2 flex gap-1">
            {[25, 50, 100].map((p) => (
              <button key={p} type="button" disabled={busy || !hold || d?.suspended} onClick={() => order(mode === 'long' ? 'SELL' : 'COVER', p === 100 ? hold.qty : Math.floor(hold.qty * p * 1e6) / 1e8)} className={`flex-1 py-1.5 rounded-md text-[11px] font-black text-white disabled:opacity-30 cursor-pointer ${mode === 'long' ? 'bg-sky-700' : 'bg-emerald-700'}`}>
                {p}% {mode === 'long' ? '매도' : '숏 정리'}
              </button>
            ))}
          </div>
        </div>
      )}
      {ctx.member && pf && (
        <div className="mt-3 rounded-xl border border-slate-800 bg-slate-950/60 p-3">
          <div className="text-xs font-black text-emerald-200 mb-2">📊 {ctx.member}님의 보유 포지션 (원클릭 매도·정리)</div>
          {(pf.holdings || []).length === 0 && (pf.shorts || []).length === 0 ? (
            <div className="text-[11px] text-slate-500">현재 보유 중인 포지션이 없습니다.</div>
          ) : (
            <div className="space-y-1.5">
              {[
                ...(pf.holdings || []).map((h: any) => ({ ...h, posSide: 'long' as const })),
                ...(pf.shorts || []).map((h: any) => ({ ...h, posSide: 'short' as const })),
              ].map((h: any) => {
                const u = h.currency || (USD_SYMS.has(h.symbol) ? 'AL' : 'AI');
                const isLong = h.posSide === 'long';
                const cd = Math.max(0, (d?.cooldownMs || 30000) - (Date.now() - (h.lastAt || 0)));
                const pnlPct = h.cost ? ((h.value / h.cost) - 1) * 100 : 0;
                return (
                  <div key={`${h.posSide}_${h.symbol}`} className="rounded-lg border border-slate-800 bg-slate-900/70 px-2.5 py-2 flex items-center justify-between gap-2 flex-wrap text-[11px]">
                    <div className="min-w-0">
                      <div className="font-black text-white">
                        {isLong ? '🟥 롱' : '🟪 숏'} · {h.symbol} ({SYM_NAMES[h.symbol] || h.symbol})
                        <span className="ml-1.5 font-mono text-slate-300 font-normal">{fmt(h.qty, 8)}개</span>
                      </div>
                      <div className="text-[10px] text-slate-400">
                        평가 {u === 'AL' ? `$${fmt(h.value, 2)} (${fmt(Math.round(h.value * fxRate))} AI)` : `${fmt(h.value)} AI`} ·{' '}
                        <span className={`font-bold ${pctCls(h.value - h.cost)}`}>
                          {pnlPct >= 0 ? '+' : ''}{pnlPct.toFixed(2)}%
                        </span>
                        {cd > 0 && <span className="ml-1.5 text-amber-300">⏱ {Math.ceil(cd / 1000)}s</span>}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => { setSym(h.symbol); setMode(h.posSide); setKrw(''); }}
                        className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-bold cursor-pointer"
                      >
                        선택
                      </button>
                      <button
                        type="button"
                        disabled={busy || d?.suspended || cd > 0}
                        onClick={() => order(isLong ? 'SELL' : 'COVER', Math.floor(h.qty * 50 * 1e6) / 1e8, h.symbol)}
                        className={`px-2 py-1 rounded text-white text-[10px] font-black disabled:opacity-35 cursor-pointer ${isLong ? 'bg-sky-700 hover:bg-sky-600' : 'bg-emerald-700 hover:bg-emerald-600'}`}
                      >
                        50% {isLong ? '매도' : '정리'}
                      </button>
                      <button
                        type="button"
                        disabled={busy || d?.suspended || cd > 0}
                        onClick={() => order(isLong ? 'SELL' : 'COVER', h.qty, h.symbol)}
                        className={`px-2 py-1 rounded text-white text-[10px] font-black disabled:opacity-35 cursor-pointer ${isLong ? 'bg-sky-600 hover:bg-sky-500' : 'bg-emerald-600 hover:bg-emerald-500'}`}
                      >
                        전량 {isLong ? '매도' : '정리'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
      {msg && <Msg text={msg.text} ok={msg.ok} />}
      <div className="mt-3 grid sm:grid-cols-2 gap-3 text-xs">
        <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-2.5">
          <div className="font-black text-slate-300 mb-1">이번 주 순위 <span className="font-normal text-slate-500">{d?.seasonId}</span></div>
          {(d?.ranking || []).filter((r: any) => r.tradeCount > 0).slice(0, 8).map((r: any, i: number) => (
            <div key={r.member}>
              <div className={`flex justify-between ${r.member === ctx.member ? 'font-black text-emerald-200' : ''}`}>
                <span>{['🥇', '🥈', '🥉'][i] || `${i + 1}.`} {r.member}</span>
                <span className={pctCls(r.pct)}>{r.pct >= 0 ? '+' : ''}{r.pct.toFixed(2)}%</span>
              </div>
              <TradePositions list={r.positions} />
            </div>
          ))}
          {!d?.ranking?.some((r: any) => r.tradeCount > 0) && <div className="text-slate-500">아직 거래한 사람이 없어요</div>}
        </div>
        <div className="rounded-xl bg-slate-950/60 border border-slate-800 p-2.5">
          <div className="font-black text-slate-300 mb-1">지난 주 결과 {d?.lastSeason ? <span className="font-normal text-slate-500">{d.lastSeason.seasonId}</span> : null}</div>
          {(d?.lastSeason?.ranking || []).slice(0, d?.admin ? 20 : 5).map((r: any) => (
            <div key={r.member}>
              <div className={`flex justify-between ${r.member === ctx.member ? 'font-black text-emerald-200' : ''}`}>
                <span>{r.rank}. {r.member}{r.reward ? ` 🎟️+${r.reward}` : ''}</span>
                <span className={pctCls(r.pct)}>{r.pct >= 0 ? '+' : ''}{r.pct}%</span>
              </div>
              <TradePositions list={r.positions} />
            </div>
          ))}
          {!d?.lastSeason?.ranking?.length && <div className="text-slate-500">아직 없어요</div>}
        </div>
      </div>
      {(d?.trades || []).length > 0 && (
        <div className="mt-3 rounded-xl bg-slate-950/60 border border-slate-800 p-2.5 text-[11px]">
          <div className="font-black text-slate-300 mb-1 text-xs">내 거래 내역</div>
          {d.trades.slice(0, 8).map((t: any) => {
            const u = t.currency || (USD_SYMS.has(t.symbol) ? 'AL' : 'AI');
            return (
              <div key={t.id} className="flex justify-between">
                <span className={({ BUY: 'text-rose-300', SELL: 'text-sky-300', SHORT: 'text-fuchsia-300', COVER: 'text-emerald-300' } as Record<string, string>)[t.side] || 'text-slate-300'}>{({ BUY: '매수', SELL: '매도', SHORT: '숏 진입', COVER: '숏 정리' } as Record<string, string>)[t.side] || t.side} {t.symbol} {fmt(t.qty, 8)}</span>
                <span className="text-slate-400">@{u === 'AL' ? `$${fmt(t.price, 2)}` : fmt(t.price, t.price < 100 ? 2 : 0)} · {fmt(t.totalAmount, u === 'AL' ? 2 : 0)} {u}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
