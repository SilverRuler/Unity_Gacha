import { useCallback, useEffect, useRef, useState } from 'react';
import AdminQuotaReset from './AdminQuotaReset';
import { sfx, sfxOn, setSfxOn, onSfxChange } from '../lib/sfx';
import { AlkkagiGame } from './Alkkagi';
import { MahjongGame } from './MahjongGame';

/**
 * 🃏 블랙잭 · 🎴 맞고 — 1:1 컴퓨터 대전 (2026-12-08)
 *  카드는 서버(/api/arcade/blackjack · /api/arcade/matgo)가 섞고 쥔다. 화면은 공개된 카드만 받는다.
 *  🎰 미니게임 메뉴에서 열리는 모달 (로비 · 게임 화면 어디서나)
 */
export type CardGameKind = 'blackjack' | 'matgo' | 'alkkagi' | 'seotda' | 'mahjong';
type Ctx = { member: string; clientId: string; getAdminCreds: () => { adminId: string; adminPw: string } };

function useApi(path: string, ctx: Ctx) {
  const ref = useRef(ctx);
  ref.current = ctx;
  const post = useCallback(
    async (body: Record<string, unknown>) => {
      const c = ref.current;
      const r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, member: c.member, cid: c.clientId, ...c.getAdminCreds() }) }).catch(() => null);
      if (!r) return { ok: false, data: { message: '네트워크 오류' } as any };
      return { ok: r.ok, data: (await r.json().catch(() => ({}))) as any };
    },
    [path]
  );
  const [info, setInfo] = useState<{ used: number; limit: number; active?: boolean } | null>(null);
  const load = useCallback(async () => {
    if (!ref.current.member) return;
    const d = await fetch(`${path}?member=${encodeURIComponent(ref.current.member)}&_t=${Date.now()}`, { cache: 'no-store' })
      .then((r) => r.json())
      .catch(() => null);
    if (d?.success) setInfo({ used: d.used, limit: d.limit, active: d.active });
  }, [path]);
  useEffect(() => {
    load();
    const h = () => load();
    window.addEventListener('aial-quota-reset', h);
    return () => window.removeEventListener('aial-quota-reset', h);
  }, [load, ctx.member]);
  return { post, info, setInfo, load };
}

export function SfxToggle({ className = '' }: { className?: string }) {
  const [on, setOn] = useState(sfxOn());
  useEffect(() => {
    const u = onSfxChange(setOn);
    return () => {
      u();
    };
  }, []);
  return (
    <button
      type="button"
      title={on ? '효과음 끄기' : '효과음 켜기'}
      onClick={() => {
        setSfxOn(!on);
        if (!on) setTimeout(() => sfx.click(), 0);
      }}
      className={`rounded-lg bg-slate-900/80 border border-slate-600 px-2 py-1 text-[12px] cursor-pointer ${className}`}
    >
      {on ? '🔊' : '🔇'}
    </button>
  );
}

function Shell({ title, accent, onClose, children }: { title: string; accent: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <>
      <div className="fixed inset-0 z-[90] bg-black/70" onClick={onClose} />
      <div
        className="fixed left-1/2 top-1/2 z-[91] w-[min(96vw,620px)] max-h-[94vh] overflow-y-auto -translate-x-1/2 -translate-y-1/2 rounded-2xl border-2 bg-[#0b2a1c] p-3 text-white shadow-2xl"
        style={{ borderColor: accent }}
      >
        <div className="flex items-center justify-between mb-2">
          <div className="text-lg font-black">{title}</div>
          <SfxToggle className="ml-auto mr-1.5" />
          <button type="button" onClick={onClose} className="rounded-lg bg-slate-900/80 border border-slate-600 px-2.5 py-1 text-[12px] font-bold text-slate-300 cursor-pointer">
            닫기 ✕
          </button>
        </div>
        <style>{`@keyframes cg-in { from { transform: translateY(-16px) rotateY(70deg); opacity: 0 } to { transform: none; opacity: 1 } }`}</style>
        {children}
      </div>
    </>
  );
}

/* ───────────────────────── 🃏 블랙잭 ───────────────────────── */
type BjCard = { r: string; s: string } | null;
type BjHand = { id: string; player: BjCard[]; dealer: BjCard[]; playerTotal: number; dealerTotal: number; bet: number; done: boolean; result: string; payout: number; canDouble: boolean };
const BJ_RESULT: Record<string, string> = {
  blackjack: '🎉 블랙잭!',
  win: '🎉 승리!',
  dealer_bust: '🎉 딜러 버스트!',
  push: '🤝 무승부',
  lose: '😢 패배',
  bust: '💥 버스트',
  dealer_bj: '😢 딜러 블랙잭',
};

function PlayingCard({ c, i }: { c: BjCard; i: number }) {
  const red = c && (c.s === '♥' || c.s === '♦');
  return (
    <div
      className="relative w-[52px] h-[74px] sm:w-[62px] sm:h-[88px] rounded-lg shadow-lg border border-slate-300 select-none animate-[cg-in_.3s_ease-out]"
      style={{ marginLeft: i ? -14 : 0, background: c ? '#fff' : 'repeating-linear-gradient(45deg,#1e3a8a 0 6px,#1d4ed8 6px 12px)' }}
    >
      {c && (
        <>
          <div className={`absolute left-1 top-0.5 text-[13px] sm:text-[15px] font-black leading-none ${red ? 'text-rose-600' : 'text-slate-900'}`}>
            {c.r}
            <div className="text-[12px]">{c.s}</div>
          </div>
          <div className={`absolute inset-0 flex items-center justify-center text-2xl sm:text-3xl ${red ? 'text-rose-600' : 'text-slate-900'}`}>{c.s}</div>
        </>
      )}
    </div>
  );
}

export function BlackjackGame({ ctx, onClose }: { ctx: Ctx; onClose: () => void }) {
  const { post, info, setInfo, load } = useApi('/api/arcade/blackjack', ctx);
  const [hand, setHand] = useState<BjHand | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const act = async (action: string) => {
    if (busy) return;
    if (!ctx.member) return setMsg('위에서 멤버를 먼저 선택해 주세요.');
    setBusy(true);
    setMsg('');
    if (action === 'double') sfx.chip();
    const { ok, data } = await post(action === 'start' ? { action } : { action, id: hand?.id });
    setBusy(false);
    if (data?.hand) {
      const h = data.hand as BjHand;
      let t = 0;
      if (action === 'start') {
        sfx.shuffle();
        sfx.deal(0.25);
        sfx.deal(0.45);
        t = 0.5;
      } else if (action === 'hit' || action === 'double') {
        sfx.deal(0.05);
        t = 0.2;
      }
      if (h.done && action !== 'start') {
        sfx.flip(t + 0.1); // 딜러 숨긴 카드 공개
        const extra = Math.max(0, h.dealer.length - 2);
        for (let i = 0; i < extra; i++) sfx.deal(t + 0.35 + i * 0.3);
        t += 0.45 + extra * 0.3;
      }
      if (h.done) {
        setTimeout(() => {
          if (h.result === 'blackjack') sfx.bigwin();
          else if (h.result === 'win' || h.result === 'dealer_bust') sfx.win();
          else if (h.result === 'push') sfx.draw();
          else if (h.result === 'bust') (sfx.buzz(), setTimeout(sfx.lose, 300));
          else sfx.lose();
          if (h.payout > h.bet) setTimeout(() => sfx.coin(), 550);
        }, t * 1000 + 150);
      }
      setHand(h);
    }
    if (data?.used !== undefined) setInfo((i) => ({ ...(i || { limit: 15 }), used: data.used, limit: data.limit ?? i?.limit ?? 15 }));
    if (!ok || !data?.success) setMsg(data?.message || '잠시 후 다시 해 주세요.');
    if (data?.hand?.done) setTimeout(load, 300);
  };
  // 진행 중인 판이 있으면 이어서
  useEffect(() => {
    if (info?.active && !hand) act('start');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info?.active]);
  const left = info ? Math.max(0, info.limit - info.used) : 0;
  const won = hand?.done && hand.payout > hand.bet;
  return (
    <Shell title="🃏 블랙잭 · 1:1 딜러 대전" accent="#16a34a" onClose={onClose}>
      <style>{`@keyframes cg-in { from { transform: translateY(-12px) rotateY(70deg); opacity: 0 } to { transform: none; opacity: 1 } }`}</style>
      <div className="rounded-xl bg-[#0f5132] border border-emerald-700/60 p-3 lg:p-6 min-h-[260px] lg:min-h-[420px] flex flex-col justify-between">
        <div>
          <div className="text-[11px] font-black text-emerald-200 mb-1">🤖 딜러 {hand ? `· ${hand.dealerTotal}${hand.done ? '' : ' + ?'}` : ''}</div>
          <div className="flex h-[88px]">{hand ? hand.dealer.map((c, i) => <PlayingCard key={i + (c ? c.r + c.s : 'x')} c={c} i={i} />) : <div className="flex items-center gap-2"><PlayingCard c={null} i={0} /><span className="text-[12px] text-emerald-200/80 font-bold">딜러는 17 이상이면 멈춰요</span></div>}</div>
        </div>
        <div className="text-center py-2 min-h-[44px]">
          {hand?.done ? (
            <div>
              <div className={`text-2xl font-black ${won ? 'text-amber-300' : hand.result === 'push' ? 'text-sky-200' : 'text-slate-300'}`}>{BJ_RESULT[hand.result] || hand.result}</div>
              <div className="text-[12px] font-bold text-emerald-100">{hand.payout > 0 ? `가챠권 +${hand.payout}장 (건 것 ${hand.bet}장 포함)` : `건 가챠권 ${hand.bet}장을 잃었어요`}</div>
            </div>
          ) : hand ? (
            <div className="text-[12px] font-bold text-emerald-100">건 가챠권 {hand.bet}장 · 한 장씩 더 받거나 멈추세요</div>
          ) : (
            <div className="text-[12px] font-bold text-emerald-100/90">
              {!ctx.member ? '위에서 멤버를 먼저 선택해 주세요.' : info && left <= 0 ? `오늘 블랙잭(${info.limit}/${info.limit})을 모두 플레이했어요.` : '시작 버튼을 누르면 한 장씩 받아서 플레이해요!'}
            </div>
          )}
        </div>
        <div>
          <div className="text-[11px] font-black text-amber-200 mb-1">🙋 {ctx.member || '나'} {hand ? `· ${hand.playerTotal}` : ''}</div>
          <div className="flex h-[88px]">{hand ? hand.player.map((c, i) => <PlayingCard key={i + (c ? c.r + c.s : 'x')} c={c} i={i} />) : <PlayingCard c={null} i={0} />}</div>
        </div>
      </div>
      {msg && <div className="mt-2 text-[12px] font-bold text-rose-300">{msg}</div>}
      <div className="mt-2 flex gap-2">
        {hand && !hand.done ? (
          <>
            <button type="button" disabled={busy} onClick={() => act('hit')} className="flex-1 rounded-xl bg-sky-600 py-2.5 font-black cursor-pointer hover:bg-sky-500 disabled:opacity-50">
              히트 (한 장 더)
            </button>
            <button type="button" disabled={busy} onClick={() => act('stand')} className="flex-1 rounded-xl bg-amber-600 py-2.5 font-black cursor-pointer hover:bg-amber-500 disabled:opacity-50">
              스탠드 (멈춤)
            </button>
            {hand.canDouble && (
              <button type="button" disabled={busy} onClick={() => act('double')} className="rounded-xl bg-violet-600 px-3 py-2.5 font-black cursor-pointer hover:bg-violet-500 disabled:opacity-50 text-[13px]">
                더블
                <div className="text-[9px] font-bold opacity-80">+1장 · 1장만</div>
              </button>
            )}
          </>
        ) : (
          <button type="button" disabled={busy || (!!info && left <= 0)} onClick={() => act('start')} className="flex-1 rounded-xl bg-emerald-600 py-2.5 font-black cursor-pointer hover:bg-emerald-500 disabled:opacity-40 disabled:cursor-not-allowed">
            {!!info && left <= 0 ? `🚫 오늘 판수 소진 (0/${info.limit})` : `${hand ? '🃏 한 판 더' : '🃏 시작'} (가챠권 1장)`}
          </button>
        )}
      </div>
      <div className="mt-2 text-[11px] text-slate-300 font-bold leading-relaxed">
        21에 가깝게! 넘으면 버스트. 이기면 <b className="text-amber-300">2장</b> · 블랙잭(처음 2장 21) <b className="text-amber-300">3장</b> · 비기면 1장 돌려받기
        <br />
        <span className="text-slate-400">오늘 남은 판 {left}/{info?.limit ?? 15} · 스플릿·보험 없음</span>
      </div>
      <AdminBox kind="blackjack" ctx={ctx} />
    </Shell>
  );
}

/* ───────────────────────── 🎴 맞고 ───────────────────────── */
type Kind = 'gwang' | 'yeol' | 'tti' | 'pi' | 'ssangpi';
const KINDS: Kind[][] = [
  ['gwang', 'tti', 'pi', 'pi'],
  ['yeol', 'tti', 'pi', 'pi'],
  ['gwang', 'tti', 'pi', 'pi'],
  ['yeol', 'tti', 'pi', 'pi'],
  ['yeol', 'tti', 'pi', 'pi'],
  ['yeol', 'tti', 'pi', 'pi'],
  ['yeol', 'tti', 'pi', 'pi'],
  ['gwang', 'yeol', 'pi', 'pi'],
  ['yeol', 'tti', 'pi', 'pi'],
  ['yeol', 'tti', 'pi', 'pi'],
  ['gwang', 'ssangpi', 'pi', 'pi'],
  ['gwang', 'yeol', 'tti', 'ssangpi'],
];
const monthOf = (id: number) => Math.floor(id / 4) + 1;
const kindOf = (id: number) => KINDS[monthOf(id) - 1][id % 4];
const MONTH = [
  { name: '송학', plant: '🌲', bg: '#14532d', gw: '🕊️', yl: '' },
  { name: '매조', plant: '🌸', bg: '#9d174d', gw: '', yl: '🐦' },
  { name: '벚꽃', plant: '🌸', bg: '#db2777', gw: '🏮', yl: '' },
  { name: '흑싸리', plant: '🌿', bg: '#3f3f46', gw: '', yl: '🐦' },
  { name: '난초', plant: '🪻', bg: '#6d28d9', gw: '', yl: '🌉' },
  { name: '모란', plant: '🌺', bg: '#b91c1c', gw: '', yl: '🦋' },
  { name: '홍싸리', plant: '🍂', bg: '#9f1239', gw: '', yl: '🐗' },
  { name: '공산', plant: '⛰️', bg: '#1e293b', gw: '🌕', yl: '🪿' },
  { name: '국진', plant: '🌼', bg: '#a16207', gw: '', yl: '🍶' },
  { name: '단풍', plant: '🍁', bg: '#c2410c', gw: '', yl: '🦌' },
  { name: '오동', plant: '🍃', bg: '#3f6212', gw: '🦚', yl: '' },
  { name: '비', plant: '🌧️', bg: '#1e3a8a', gw: '☂️', yl: '🐦' },
];
const BAND: Record<number, { label: string; color: string }> = {
  1: { label: '홍단', color: '#dc2626' },
  2: { label: '홍단', color: '#dc2626' },
  3: { label: '홍단', color: '#dc2626' },
  4: { label: '초단', color: '#b91c1c' },
  5: { label: '초단', color: '#b91c1c' },
  7: { label: '초단', color: '#b91c1c' },
  6: { label: '청단', color: '#2563eb' },
  9: { label: '청단', color: '#2563eb' },
  10: { label: '청단', color: '#2563eb' },
  12: { label: '', color: '#991b1b' },
};
const cardName = (id: number) => {
  const m = monthOf(id), k = kindOf(id);
  return `${m}월 ${k === 'gwang' ? '광' : k === 'yeol' ? '열끗' : k === 'tti' ? (BAND[m]?.label || '띠') : k === 'ssangpi' ? '쌍피' : '피'}`;
};

const HWATU_SHEET = '/assets/hwatu.webp?v=1';
function Hwatu({ id, size = 'md', onClick, glow, dim, back }: { id: number; size?: 'sm' | 'md' | 'lg'; onClick?: () => void; glow?: boolean; dim?: boolean; back?: boolean }) {
  const dims = size === 'sm' ? 'w-[22px] h-[34px] lg:w-[30px] lg:h-[46px]' : size === 'lg' ? 'w-[44px] h-[68px] sm:w-[52px] sm:h-[81px] lg:w-[74px] lg:h-[115px]' : 'w-[34px] h-[53px] sm:w-[40px] sm:h-[62px] lg:w-[56px] lg:h-[87px]';
  if (back) return <div className={`${dims} rounded-[4px] border border-red-950 shadow`} style={{ background: 'radial-gradient(circle,#dc2626 30%,#7f1d1d)' }} />;
  const k = kindOf(id), col = id % 8, row = Math.floor(id / 8);
  return (
    <button
      type="button"
      disabled={!onClick}
      onClick={onClick}
      title={cardName(id)}
      className={`${dims} relative shrink-0 rounded-[4px] overflow-hidden shadow-md select-none leading-none ${onClick ? 'cursor-pointer hover:-translate-y-1 transition-transform' : 'cursor-default'} ${glow ? 'ring-2 ring-amber-300 -translate-y-0.5' : ''} ${dim ? 'opacity-45' : ''}`}
      style={{ backgroundImage: `url(${HWATU_SHEET})`, backgroundSize: '800% 600%', backgroundPosition: `${(col / 7) * 100}% ${(row / 5) * 100}%`, backgroundColor: '#fff' }}
    >
      {k === 'ssangpi' && size !== 'sm' && <span className="absolute inset-x-0 bottom-0 bg-black/55 text-center text-[8px] lg:text-[10px] font-black text-amber-200">쌍피</span>}
    </button>
  );
}

type Score = { total: number; gwang: number; yeol: number; tti: number; pi: number; nGwang: number; nYeol: number; nTti: number; nPi: number; godori: boolean; hong: boolean; cheong: boolean; cho: boolean };
type Ev = { who: 0 | 1; kind: string; cards?: number[]; n?: number };
type MgView = {
  id: string;
  hand: number[];
  oppCount: number;
  floor: number[];
  pile: number;
  caps: [number[], number[]];
  score: [Score, Score];
  go: [number, number];
  turn: 0 | 1;
  phase: 'play' | 'gostop' | 'over';
  result: { winner: 0 | 1 | null; points: number; base: number; mult: string[]; goBy: number } | null;
  events: Ev[];
  reward: number | null;
  bet: number;
  betDone: boolean;
  died: boolean;
  canShake: boolean;
  shake: [boolean, boolean];
  bomb: [number, number];
  passTokens: [number, number];
  bombMonths: number[];
};

function Captured({ ids, s, label, go }: { ids: number[]; s: Score; label: string; go: number }) {
  const groups: [string, Kind[]][] = [
    ['광', ['gwang']],
    ['열끗', ['yeol']],
    ['띠', ['tti']],
    ['피', ['pi', 'ssangpi']],
  ];
  return (
    <div className="rounded-lg bg-black/25 px-1.5 py-1">
      <div className="flex items-center justify-between text-[11px] font-black">
        <span>{label}</span>
        <span>
          <span className="text-amber-300 text-[14px]">{s.total}점</span>
          {go > 0 && <span className="ml-1 rounded bg-rose-600 px-1 text-[10px]">{go}고</span>}
        </span>
      </div>
      <div className="flex flex-wrap gap-x-2 gap-y-0.5 mt-0.5">
        {groups.map(([g, ks]) => {
          const cs = ids.filter((c) => ks.includes(kindOf(c)));
          if (!cs.length) return null;
          return (
            <div key={g} className="flex items-center gap-0.5">
              <span className="text-[9px] text-slate-300 font-bold">{g}{g === '피' ? s.nPi : cs.length}</span>
              <div className="flex">{cs.map((c, i) => <div key={c} style={{ marginLeft: i ? -12 : 0 }}><Hwatu id={c} size="sm" /></div>)}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

const EV_TEXT: Record<string, string> = { shake: '🫨 흔들기!', bomb: '💣 폭탄!', pass: '🃏 폭탄 패스', jjok: '쪽!', ppuk: '뻑!', ddadak: '따닥!', sweep: '싹쓸이!', eatppuk: '뻑 먹기!' };
function describe(evs: Ev[], who: 0 | 1, name: string) {
  const mine = evs.filter((e) => e.who === who);
  if (!mine.length) return '';
  const play = mine.find((e) => e.kind === 'play')?.cards?.[0];
  const flip = mine.find((e) => e.kind === 'flip')?.cards?.[0];
  const take = mine.filter((e) => e.kind === 'take').reduce((n, e) => n + (e.cards?.length || 0), 0);
  const sp = mine.filter((e) => EV_TEXT[e.kind]).map((e) => EV_TEXT[e.kind]);
  const steal = mine.filter((e) => e.kind === 'steal').length;
  const go = mine.find((e) => e.kind === 'go');
  const stop = mine.find((e) => e.kind === 'stop');
  const parts: string[] = [];
  if (play !== undefined) parts.push(`${cardName(play)} 냄`);
  if (flip !== undefined) parts.push(`뒤집기 ${cardName(flip)}`);
  if (take) parts.push(`${take}장 먹음`);
  parts.push(...sp);
  if (steal) parts.push(`피 ${steal}장 뺏음`);
  if (go) parts.push(`🔥 ${go.n}고!`);
  if (stop) parts.push('✋ 스톱!');
  return `${name}: ${parts.join(' · ')}`;
}

const MG_SPECIAL = new Set(['bomb', 'jjok', 'ppuk', 'ddadak', 'sweep', 'eatppuk']);
function mgSound(v: MgView, action: string) {
  if (action === 'start') return sfx.shuffle(); // 패 돌리는 소리는 한 장씩 (MatgoGame 의 deal)
  if (action === 'bet') {
    if (v.bet > 1) sfx.chip();
    if (v.events.some((e) => e.kind === 'shake')) sfx.special(0.2);
    if (v.died) setTimeout(sfx.buzz, 150);
    return;
  }
  let t = 0;
  for (const who of [0, 1] as const) {
    const evs = v.events.filter((e) => e.who === who);
    if (!evs.length) continue;
    if (who === 1) t += 0.75;
    for (const e of evs) {
      if (e.kind === 'play') sfx.slap(t, 1);
      else if (e.kind === 'flip') sfx.flip(t + 0.22);
      else if (e.kind === 'take') sfx.slap(t + 0.34, 0.6);
      else if (MG_SPECIAL.has(e.kind)) sfx.special(t + 0.45);
      else if (e.kind === 'steal') sfx.chip(t + 0.55);
      else if (e.kind === 'go') setTimeout(sfx.go, (t + 0.1) * 1000);
      else if (e.kind === 'stop') setTimeout(sfx.stop, (t + 0.1) * 1000);
    }
  }
  if (v.phase === 'gostop' && v.turn === 0) setTimeout(sfx.turn, (t + 0.6) * 1000);
  if (v.result) {
    const r = v.result;
    setTimeout(() => {
      if (r.winner === 0) (r.points >= 10 || r.goBy >= 3 ? sfx.bigwin : sfx.win)();
      else if (r.winner === null) sfx.draw();
      else sfx.lose();
    }, (t + 0.9) * 1000);
  }
}

export function MatgoGame({ ctx, onClose }: { ctx: Ctx; onClose: () => void }) {
  const { post, info, setInfo, load } = useApi('/api/arcade/matgo', ctx);
  const [g, setG] = useState<MgView | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [log, setLog] = useState<string[]>([]);
  const [choose, setChoose] = useState<{ card: number; opts: number[] } | null>(null);
  const [lastTake, setLastTake] = useState<number[]>([]);
  // 🃏 패 돌리기 연출: 나 · 컴퓨터 · 바닥 순서로 한 장씩
  const [deal, setDeal] = useState<{ me: number; cpu: number; floor: number } | null>(null);
  const [shakeOn, setShakeOn] = useState(true);
  const startDeal = () => {
    const seq: ('me' | 'cpu' | 'floor')[] = [];
    for (let k = 0; k < 10; k++) {
      seq.push('me', 'cpu');
      if (k < 8) seq.push('floor');
    }
    let i = 0;
    setDeal({ me: 0, cpu: 0, floor: 0 });
    const tick = () => {
      if (i >= seq.length) return setDeal(null);
      const w = seq[i++];
      setDeal((d) => (d ? { ...d, [w]: d[w] + 1 } : d));
      sfx.deal();
      setTimeout(tick, 85);
    };
    setTimeout(tick, 450);
  };
  const send = async (body: Record<string, unknown>) => {
    if (busy) return;
    if (!ctx.member) return setMsg('위에서 멤버를 먼저 선택해 주세요.');
    setBusy(true);
    setMsg('');
    const { ok, data } = await post(body);
    setBusy(false);
    if (data?.used !== undefined) setInfo((i) => ({ ...(i || { limit: 5 }), used: data.used, limit: data.limit ?? i?.limit ?? 5 }));
    if (data?.game) {
      const v = data.game as MgView;
      mgSound(v, String(body.action));
      setG(v);
      if (body.action === 'start' && !data.resumed) startDeal();
      if (body.action === 'start') setLog(data.resumed ? ['이어서 하는 판이에요.'] : ['패를 보고 판돈을 정해 주세요.']);
      else if (body.action === 'bet') setLog(v.died ? ['다이 했어요.'] : [describe(v.events, 1, '🤖 컴퓨터'), describe(v.events, 0, '나'), `판돈 ${v.bet}장 · 내가 먼저 둬요.`].filter(Boolean));
      else {
        const lines = [describe(v.events, 0, '나'), describe(v.events, 1, '🤖 컴퓨터')].filter(Boolean);
        setLog((l) => [...lines.reverse(), ...l].slice(0, 6));
      }
      setLastTake(v.events.filter((e) => e.kind === 'take' && e.who === 1).flatMap((e) => e.cards || []));
      if (v.phase === 'over') setTimeout(load, 300);
      if (v.reward && v.reward > 0) setTimeout(() => sfx.coin(), 2200);
    }
    if (!ok || !data?.success) setMsg(data?.message || '잠시 후 다시 해 주세요.');
  };
  useEffect(() => {
    if (info?.active && !g) send({ action: 'start' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info?.active]);
  const onCard = (c: number) => {
    if (!g || g.phase !== 'play' || g.turn !== 0) return;
    const m = g.floor.filter((x) => monthOf(x) === monthOf(c));
    if (m.length === 2 && kindOf(m[0]) !== kindOf(m[1])) return (sfx.click(), setChoose({ card: c, opts: m }));
    send({ action: 'play', id: g.id, card: c });
  };
  const left = info ? Math.max(0, info.limit - info.used) : 0;
  const floorByMonth = g ? Array.from(new Set(g.floor.map(monthOf))).map((m) => g.floor.filter((x) => monthOf(x) === m)) : [];
  const myTurn = g && g.betDone && !deal && g.phase === 'play' && g.turn === 0;
  const res = g?.result;
  return (
    <Shell title="🎴 맞고 · 1:1 컴퓨터 대전" accent="#dc2626" onClose={onClose}>
      {!g ? (
        <div className="rounded-xl bg-[#0f3d2a] border border-emerald-800 p-4 text-center">
          <div className="flex justify-center gap-1 mb-3">{[0, 9, 28, 32, 44].map((c) => <Hwatu key={c} id={c} size="lg" />)}</div>
          <div className="text-[12px] text-slate-200 font-bold leading-relaxed">
            컴퓨터와 1:1 고스톱! 손패 10장 · 바닥 8장, <b className="text-amber-300">7점</b>부터 고/스톱
            <br />
            이기면 점수만큼: <b className="text-amber-300">7점↑ 2장 · 10점↑ 3장 · 15점↑ 4장 · 30점↑ 5장</b> · 나가리 1장 돌려받기
            <br />
            패를 받고 나서 <b className="text-amber-300">다이 · 그대로 · 따블(판돈 2장, 보상 2배)</b> · 같은 달 3장이면 흔들기(점수 ×2)
            <br />
            <span className="text-slate-400">쪽·뻑·따닥·싹쓸이 · 피박/광박/멍박 · 💣폭탄(3장+바닥1장 → 피1·×2·패스2) · 보너스패 없음</span>
          </div>
        </div>
      ) : (
        <div className="rounded-xl bg-[#0f3d2a] border border-emerald-800 p-2 space-y-1.5">
          {/* 컴퓨터 */}
          <div className="flex items-start gap-2">
            <div className="flex shrink-0 pt-1">{Array.from({ length: deal ? deal.cpu : g.oppCount }).map((_, i) => <div key={i} style={{ marginLeft: i ? -26 : 0 }}><Hwatu id={0} back /></div>)}</div>
            <div className="flex-1 min-w-0"><Captured ids={g.caps[1]} s={g.score[1]} label={`🤖 컴퓨터 (${deal ? deal.cpu : g.oppCount}장)${g.shake?.[1] ? ' · 🫨흔듦' : ''}${g.bomb?.[1] ? ` · 💣폭탄×${2 ** g.bomb[1]}` : ''}`} go={g.go[1]} /></div>
          </div>
          {/* 바닥 */}
          <div className="rounded-lg bg-[#14532d] border border-emerald-700/60 p-2 min-h-[86px] flex items-center gap-2">
            <div className="shrink-0 text-center">
              <div className="relative"><Hwatu id={0} back /><span className="absolute inset-0 flex items-center justify-center text-[12px] font-black">{deal ? 48 - deal.me - deal.cpu - deal.floor : g.pile}</span></div>
              <div className="text-[9px] text-emerald-200 mt-0.5">더미</div>
            </div>
            <div className="flex flex-wrap gap-1.5 flex-1">
              {(deal ? g.floor.slice(0, deal.floor).map((c) => [c]) : floorByMonth).map((grp) => (
                <div key={deal ? grp[0] : monthOf(grp[0])} className={`flex ${deal ? 'animate-[cg-in_.3s_ease-out]' : ''}`}>
                  {grp.map((c, i) => (
                    <div key={c} style={{ marginLeft: i ? -18 : 0 }}>
                      <Hwatu id={c} glow={!!choose?.opts.includes(c)} onClick={choose?.opts.includes(c) ? () => (send({ action: 'play', id: g.id, card: choose!.card, pick: c }), setChoose(null)) : undefined} />
                    </div>
                  ))}
                </div>
              ))}
            </div>
          </div>
          {lastTake.length > 0 && (
            <div className="flex items-center gap-1 text-[10px] text-slate-300 font-bold">
              🤖 방금 먹은 패 <div className="flex gap-0.5">{lastTake.map((c) => <Hwatu key={c} id={c} size="sm" />)}</div>
            </div>
          )}
          <div className="text-[11px] font-bold text-emerald-100 min-h-[30px] leading-snug">
            {log.slice(0, 2).map((l, i) => (
              <div key={i} className={i ? 'text-emerald-200/60' : ''}>{l}</div>
            ))}
          </div>
          {/* 나 */}
          <Captured ids={g.caps[0]} s={g.score[0]} label={`🙋 ${ctx.member || '나'}${g.betDone ? ` · 판돈 ${g.bet}장` : ''}${g.shake?.[0] ? ' · 🫨흔듦' : ''}${g.bomb?.[0] ? ` · 💣폭탄×${2 ** g.bomb[0]}` : ''}`} go={g.go[0]} />
          {myTurn && ((g.bombMonths?.length ?? 0) > 0 || (g.passTokens?.[0] ?? 0) > 0) && (
            <div className="flex flex-wrap justify-center gap-1.5 pt-0.5">
              {(g.bombMonths || []).map((m) => {
                const c = g.hand.find((id) => monthOf(id) === m);
                if (c === undefined) return null;
                return (
                  <button
                    key={m}
                    type="button"
                    disabled={busy}
                    onClick={() => send({ action: 'play', id: g.id, card: c, bomb: true })}
                    className="rounded-xl bg-gradient-to-r from-red-600 to-orange-500 border border-amber-300 px-3 py-1 text-[12px] font-black text-white shadow cursor-pointer hover:brightness-110 disabled:opacity-50"
                  >
                    💣 폭탄! ({m}월 3장 · 피1뺏기·×2)
                  </button>
                );
              })}
              {(g.passTokens?.[0] ?? 0) > 0 && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => send({ action: 'pass', id: g.id })}
                  className="rounded-xl bg-amber-600 border border-amber-200 px-3 py-1 text-[12px] font-black text-white shadow cursor-pointer hover:bg-amber-500 disabled:opacity-50"
                >
                  🃏 폭탄 패스 ({g.passTokens[0]}장 남음)
                </button>
              )}
            </div>
          )}
          {choose && <div className="text-center text-[12px] font-black text-amber-300">바닥에서 가져갈 패를 골라 주세요 (빛나는 패)</div>}
          <div className="flex flex-wrap justify-center gap-1 pt-1">
            {(deal ? g.hand.slice(0, deal.me) : g.hand).map((c) => {
              const match = g.floor.some((x) => monthOf(x) === monthOf(c));
              return (
                <div key={c} className={deal ? 'animate-[cg-in_.3s_ease-out]' : ''}>
                  <Hwatu id={c} size="lg" glow={myTurn ? match : false} dim={!myTurn && g.betDone} onClick={myTurn && !busy ? () => onCard(c) : undefined} />
                </div>
              );
            })}
          </div>
          {!g.betDone && !deal && g.phase !== 'over' && (
            <div className="rounded-xl bg-black/40 border border-amber-400/50 p-2 space-y-1.5 animate-[cg-in_.3s_ease-out]">
              <div className="text-center text-[12px] font-black text-amber-200">패를 봤어요! 판돈을 정해 주세요</div>
              {g.canShake && (
                <label className="flex items-center justify-center gap-1.5 text-[12px] font-black text-rose-200 cursor-pointer">
                  <input type="checkbox" checked={shakeOn} onChange={(e) => setShakeOn(e.target.checked)} />
                  🫨 흔들기 (같은 달 3장 공개 · 이기면 점수 ×2)
                </label>
              )}
              <div className="flex gap-2">
                <button type="button" disabled={busy} onClick={() => send({ action: 'bet', id: g.id, choice: 'die' })} className="rounded-xl bg-slate-700 px-3 py-2 font-black cursor-pointer hover:bg-slate-600 disabled:opacity-50">
                  다이
                  <div className="text-[9px] font-bold opacity-80">1장 잃음</div>
                </button>
                <button type="button" disabled={busy} onClick={() => send({ action: 'bet', id: g.id, choice: 'base', shake: g.canShake && shakeOn })} className="flex-1 rounded-xl bg-sky-600 py-2 font-black cursor-pointer hover:bg-sky-500 disabled:opacity-50">
                  그대로
                  <div className="text-[9px] font-bold opacity-80">판돈 1장</div>
                </button>
                <button type="button" disabled={busy} onClick={() => send({ action: 'bet', id: g.id, choice: 'double', shake: g.canShake && shakeOn })} className="flex-1 rounded-xl bg-rose-600 py-2 font-black cursor-pointer hover:bg-rose-500 disabled:opacity-50">
                  따블!
                  <div className="text-[9px] font-bold opacity-80">+1장 · 보상 2배</div>
                </button>
              </div>
            </div>
          )}
          {g.phase === 'gostop' && g.turn === 0 && (
            <div className="flex gap-2 pt-1">
              <button type="button" disabled={busy} onClick={() => send({ action: 'go', id: g.id })} className="flex-1 rounded-xl bg-rose-600 py-2.5 text-lg font-black cursor-pointer hover:bg-rose-500">
                🔥 고! ({g.go[0] + 1}고)
              </button>
              <button type="button" disabled={busy} onClick={() => send({ action: 'stop', id: g.id })} className="flex-1 rounded-xl bg-sky-600 py-2.5 text-lg font-black cursor-pointer hover:bg-sky-500">
                ✋ 스톱 ({g.score[0].total}점)
              </button>
            </div>
          )}
          {res && (
            <div className="rounded-xl bg-black/50 border border-amber-400/60 p-3 text-center">
              <div className={`text-2xl font-black ${res.winner === 0 ? 'text-amber-300' : res.winner === null ? 'text-sky-200' : 'text-slate-300'}`}>
                {g.died ? '🏳️ 다이' : res.winner === 0 ? `🎉 승리! ${res.points}점` : res.winner === null ? '🤝 나가리' : `😢 패배 (컴퓨터 ${res.points}점)`}
              </div>
              {!g.died && res.mult.length > 0 && res.winner !== null && <div className="text-[12px] font-bold text-rose-200">{res.mult.join(' · ')}</div>}
              <div className="text-[13px] font-black mt-1">{g.reward === null ? '정산 중…' : g.reward > 0 ? <span className="text-amber-300">가챠권 +{g.reward}장{g.bet > 1 ? ' (따블)' : ''}</span> : <span className="text-slate-400">보상 없음</span>}</div>
            </div>
          )}
        </div>
      )}
      {msg && <div className="mt-2 text-[12px] font-bold text-rose-300">{msg}</div>}
      {(!g || g.phase === 'over') && (
        <button type="button" disabled={busy || (!!info && left <= 0)} onClick={() => send({ action: 'start' })} className="mt-2 w-full rounded-xl bg-rose-600 py-2.5 font-black cursor-pointer hover:bg-rose-500 disabled:opacity-40">
          🎴 {g ? '한 판 더' : '시작'} (가챠권 1장) · 오늘 남은 판 {left}/{info?.limit ?? 5}
        </button>
      )}
      {g && g.phase !== 'over' && <div className="mt-1 text-[10px] text-slate-400 text-center">창을 닫아도 판은 이어져요 · 빛나는 패 = 바닥에 같은 달이 있는 패</div>}
      <AdminBox kind="matgo" ctx={ctx} />
    </Shell>
  );
}


/* ───────────────────────── 🎴 섯다 ───────────────────────── */
type SdStage = 'r1' | 'r1_resp' | 'r2' | 'r2_resp';
type SdView = { id: string; me: number[]; myHand: string; cpuCount: number; cpu: number[] | null; cpuHand: string | null; stage: SdStage; bet: number; canRaise: boolean; cpuSay: string; done: boolean; result: string; payout: number };
/** 섯다 카드 id(0~19) → 화투 그림 id: 짝수 = 그 달의 광/열끗, 홀수 = 피 */
const sdHwatu = (id: number) => Math.floor(id / 2) * 4 + (id % 2 === 0 ? 0 : 2);
const SD_RESULT: Record<string, string> = { win: '🎉 승리!', cpu_die: '🎉 컴퓨터 다이!', draw: '🤝 무승부', lose: '😢 패배', die: '🏳️ 다이' };
const SD_SAY: Record<string, string> = { 따당: '🔥 따당! (1장 더)', 콜: '👌 콜!', 체크: '🤔 체크', 다이: '🏳️ 다이…' };

/** 새로 받은 카드는 위에서 날아오듯 (delay 초) */
function Dealt({ delay, children }: { delay: number; children: React.ReactNode }) {
  return (
    <div className="animate-[cg-in_.35s_ease-out_backwards]" style={{ animationDelay: `${delay}s` }}>
      {children}
    </div>
  );
}

export function SeotdaGame({ ctx, onClose }: { ctx: Ctx; onClose: () => void }) {
  const { post, info, setInfo, load } = useApi('/api/arcade/seotda', ctx);
  const [g, setG] = useState<SdView | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [say, setSay] = useState('');
  const [delays, setDelays] = useState<{ me: number; cpu: number }>({ me: 0, cpu: 0 });
  const act = async (action: string) => {
    if (busy) return;
    if (!ctx.member) return setMsg('위에서 멤버를 먼저 선택해 주세요.');
    setBusy(true);
    setMsg('');
    if (action === 'raise' || action === 'call') sfx.chip();
    const prev = g;
    const { ok, data } = await post(action === 'start' ? { action } : { action, id: g?.id });
    if (data?.game) {
      const v = data.game as SdView;
      let t = 0;
      if (action === 'start') {
        sfx.shuffle();
        sfx.deal(0.4);
        sfx.deal(0.65);
        setDelays({ me: 0.4, cpu: 0.65 });
        t = 0.8;
      } else {
        if (v.cpuSay) {
          setSay(SD_SAY[v.cpuSay] || v.cpuSay);
          if (v.cpuSay === '따당') setTimeout(() => sfx.chip(), 150);
          t = 0.5;
        } else setSay('');
        // 둘째 장을 받음
        if (prev && v.me.length > prev.me.length) {
          sfx.deal(t + 0.1);
          sfx.deal(t + 0.35);
          setDelays({ me: t + 0.1, cpu: t + 0.35 });
          t += 0.5;
        }
      }
      if (v.done) {
        if (v.cpu) (sfx.slap(t + 0.15), sfx.slap(t + 0.35));
        setTimeout(() => {
          if (v.result === 'win' || v.result === 'cpu_die') (/광땡|장땡/.test(v.myHand) ? sfx.bigwin : sfx.win)();
          else if (v.result === 'draw') sfx.draw();
          else if (v.result === 'die') sfx.buzz();
          else sfx.lose();
          if (v.payout > v.bet) setTimeout(() => sfx.coin(), 550);
        }, (t + (v.cpu ? 0.6 : 0.1)) * 1000);
      } else if (v.stage === 'r1_resp' || v.stage === 'r2_resp') setTimeout(sfx.turn, (t + 0.2) * 1000);
      // 카드 날아오는 동안은 버튼 잠금
      setTimeout(() => setBusy(false), Math.min(900, t * 1000));
      setG(v);
    } else setBusy(false);
    if (data?.used !== undefined) setInfo((i) => ({ ...(i || { limit: 15 }), used: data.used, limit: data.limit ?? i?.limit ?? 15 }));
    if (!ok || !data?.success) setMsg(data?.message || '잠시 후 다시 해 주세요.');
    if (data?.game?.done) setTimeout(load, 300);
  };
  useEffect(() => {
    if (info?.active && !g) act('start');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [info?.active]);
  const left = info ? Math.max(0, info.limit - info.used) : 0;
  const won = g?.done && g.payout > g.bet;
  const resp = g?.stage === 'r1_resp' || g?.stage === 'r2_resp';
  const round = g ? (g.me.length === 1 ? '첫째 장' : '둘째 장') : '';
  return (
    <Shell title="🎴 섯다 · 1:1 컴퓨터 대전" accent="#9333ea" onClose={onClose}>
      <div className="rounded-xl bg-[#0f3d2a] border border-emerald-800 p-3 min-h-[260px] flex flex-col justify-between">
        <div>
          <div className="text-[11px] font-black text-rose-200 mb-1">🤖 컴퓨터 {g?.cpuHand ? `· ${g.cpuHand}` : ''}</div>
          <div className="flex gap-1.5 min-h-[68px] sm:min-h-[81px] lg:min-h-[115px]">
            {g ? (
              g.cpu ? (
                g.cpu.map((c) => <Dealt key={c} delay={0}><Hwatu id={sdHwatu(c)} size="lg" /></Dealt>)
              ) : (
                Array.from({ length: g.cpuCount }).map((_, i) => (
                  <Dealt key={`${g.id}-${i}`} delay={i === g.cpuCount - 1 ? delays.cpu : 0}>
                    <Hwatu id={0} size="lg" back />
                  </Dealt>
                ))
              )
            ) : (
              <div className="text-[12px] text-emerald-200/60">화투 1~10월 20장 · 한 장씩 받고 그때마다 베팅</div>
            )}
          </div>
        </div>
        <div className="text-center py-2 min-h-[56px]">
          {g?.done ? (
            <div>
              <div className={`text-2xl font-black ${won ? 'text-amber-300' : g.result === 'draw' ? 'text-sky-200' : 'text-slate-300'}`}>{SD_RESULT[g.result] || g.result}</div>
              <div className="text-[12px] font-bold text-emerald-100">{g.payout > 0 ? `가챠권 +${g.payout}장 (판돈 ${g.bet}장)` : `판돈 ${g.bet}장을 잃었어요`}</div>
            </div>
          ) : g ? (
            <div>
              {say && <div className="text-lg font-black text-rose-300 animate-[cg-in_.3s_ease-out]">🤖 {say}</div>}
              <div className="text-[12px] font-bold text-emerald-100">
                판돈 가챠권 <b className="text-amber-300">{g.bet}장</b> · {resp ? '컴퓨터가 따당! 받을까요?' : `${round}을 봤어요. 어떻게 할까요?`}
              </div>
            </div>
          ) : null}
        </div>
        <div>
          <div className="text-[11px] font-black text-amber-200 mb-1">🙋 {ctx.member || '나'} {g ? `· ${g.myHand}` : ''}</div>
          <div className="flex gap-1.5 min-h-[68px] sm:min-h-[81px] lg:min-h-[115px]">
            {g?.me.map((c, i) => (
              <Dealt key={c} delay={i === g.me.length - 1 ? delays.me : 0}>
                <Hwatu id={sdHwatu(c)} size="lg" />
              </Dealt>
            ))}
          </div>
        </div>
      </div>
      {msg && <div className="mt-2 text-[12px] font-bold text-rose-300">{msg}</div>}
      <div className="mt-2 flex gap-2">
        {g && !g.done ? (
          resp ? (
            <>
              <button type="button" disabled={busy} onClick={() => act('die')} className="rounded-xl bg-slate-700 px-4 py-2.5 font-black cursor-pointer hover:bg-slate-600 disabled:opacity-50">
                다이
                <div className="text-[9px] font-bold opacity-80">{g.bet}장 잃음</div>
              </button>
              <button type="button" disabled={busy} onClick={() => act('call')} className="flex-1 rounded-xl bg-rose-600 py-2.5 font-black cursor-pointer hover:bg-rose-500 disabled:opacity-50">
                콜 (받기)
                <div className="text-[9px] font-bold opacity-80">가챠권 1장 더</div>
              </button>
            </>
          ) : (
            <>
              <button type="button" disabled={busy} onClick={() => act('die')} className="rounded-xl bg-slate-700 px-3 py-2.5 font-black cursor-pointer hover:bg-slate-600 disabled:opacity-50">
                다이
                <div className="text-[9px] font-bold opacity-80">{g.bet}장 잃음</div>
              </button>
              <button type="button" disabled={busy} onClick={() => act('check')} className="flex-1 rounded-xl bg-sky-600 py-2.5 font-black cursor-pointer hover:bg-sky-500 disabled:opacity-50">
                체크
                <div className="text-[9px] font-bold opacity-80">{g.me.length === 1 ? '그대로 다음 장' : '그대로 승부'}</div>
              </button>
              <button type="button" disabled={busy || !g.canRaise} onClick={() => act('raise')} className="flex-1 rounded-xl bg-rose-600 py-2.5 font-black cursor-pointer hover:bg-rose-500 disabled:opacity-40">
                따당!
                <div className="text-[9px] font-bold opacity-80">+1장 · 컴퓨터가 죽을 수도</div>
              </button>
            </>
          )
        ) : (
          <button type="button" disabled={busy || (!!info && left <= 0)} onClick={() => act('start')} className="flex-1 rounded-xl bg-violet-600 py-2.5 font-black cursor-pointer hover:bg-violet-500 disabled:opacity-40">
            🎴 {g ? '한 판 더' : '시작'} (가챠권 1장)
          </button>
        )}
      </div>
      <div className="mt-2 text-[11px] text-slate-300 font-bold leading-relaxed">
        한 장씩 받을 때마다 <b className="text-amber-300">다이 · 체크 · 따당</b> (판돈 최대 5장) · 이기면 판돈 2배
        <br />
        족보: 38광땡 › 광땡 › 장땡~1땡 › 알리 › 독사 › 구삥 › 장삥 › 장사 › 세륙 › 갑오~망통
        <br />
        <span className="text-slate-400">암행어사(4·7)는 13·18광땡을, 땡잡이(3·7)는 1~9땡을 잡아요 · 구사(4·9)는 상대가 알리 이하면 무승부 · 오늘 남은 판 {left}/{info?.limit ?? 15}</span>
      </div>
      <AdminBox kind="seotda" ctx={ctx} />
    </Shell>
  );
}

function AdminBox({ kind, ctx }: { kind: CardGameKind; ctx: Ctx }) {
  if (!ctx.getAdminCreds().adminId) return null;
  return (
    <div className="mt-2 rounded-lg border border-slate-700 bg-slate-950/70 p-2">
      <AdminQuotaReset game={kind} member={ctx.member} />
    </div>
  );
}

export function CardGameModal({ kind, ctx, onClose }: { kind: CardGameKind; ctx: Ctx; onClose: () => void }) {
  if (kind === 'mahjong') return <MahjongGame ctx={ctx} onClose={onClose} />;
  if (kind === 'seotda') return <SeotdaGame ctx={ctx} onClose={onClose} />;
  if (kind === 'alkkagi') return <AlkkagiGame ctx={ctx} onClose={onClose} Shell={Shell} AdminBox={AdminBox} />;
  return kind === 'blackjack' ? <BlackjackGame ctx={ctx} onClose={onClose} /> : <MatgoGame ctx={ctx} onClose={onClose} />;
}
