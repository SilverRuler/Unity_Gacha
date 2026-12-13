import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import AvatarPreview3D from './AvatarPreview3D';

/**
 * 👗 치장실 (2026-12-05) — 로비 캐릭터 꾸미기
 *  머리부터 신발까지 + 손에 든 것 + 등 + 따라다니는 펫(도감에서 얻은 것).
 *  저장: POST /api/arcade/look (그 멤버로 인증된 화면 또는 관리자). 로비 3D 캐릭터에 바로 반영된다.
 *  미리보기는 로비와 같은 도형으로 그린 3D — 드래그로 360° 돌려 볼 수 있다.
 */
export type AvatarLook = Partial<Record<string, string>>;

type Opt = { v: string; t: string };
const O = (pairs: [string, string][]): Opt[] => pairs.map(([v, t]) => ({ v, t }));
export const LOOK_CHOICES = {
  hairStyle: O([['short', '단발'], ['long', '긴머리'], ['spiky', '삐죽'], ['bun', '똥머리'], ['ponytail', '포니테일'], ['twin', '양갈래'], ['mohawk', '모히칸'], ['afro', '아프로'], ['bald', '민머리']]),
  eyes: O([['dot', '기본'], ['happy', '웃는 눈'], ['wink', '윙크'], ['sleepy', '졸린 눈'], ['star', '반짝 별'], ['heart', '하트']]),
  eyewear: O([['none', '없음'], ['glasses', '안경'], ['sunglasses', '선글라스'], ['goggles', '고글'], ['monocle', '외알 안경'], ['vr', 'VR 고글'], ['heartglasses', '하트 안경']]),
  face: O([['none', '없음'], ['smile', '미소'], ['blush', '볼터치'], ['mustache', '콧수염'], ['mask', '마스크'], ['bandaid', '반창고']]),
  hat: O([['none', '없음'], ['cap', '야구모자'], ['beanie', '비니'], ['tophat', '실크햇'], ['party', '고깔'], ['crown', '왕관'], ['cat', '고양이 귀'], ['bunny', '토끼 귀'], ['horns', '뿔'], ['ribbon', '리본'], ['headphones', '헤드폰'], ['halo', '천사 링'], ['sprout', '새싹'], ['chef', '셰프 모자'], ['goldcrown', '황금 왕관'], ['santa', '산타 모자'], ['wizard', '마법사 모자'], ['viking', '바이킹 투구']]),
  topStyle: O([['tee', '티셔츠'], ['hoodie', '후드티'], ['stripe', '줄무늬'], ['suit', '정장'], ['overalls', '멜빵'], ['dress', '원피스']]),
  neck: O([['none', '없음'], ['scarf', '목도리'], ['tie', '넥타이'], ['bowtie', '나비넥타이'], ['necklace', '목걸이'], ['medal', '금메달'], ['silvermedal', '은메달']]),
  gloves: O([['none', '맨손'], ['gloves', '장갑'], ['mittens', '벙어리장갑'], ['boxing', '권투 글러브'], ['goldgloves', '황금 장갑']]),
  hand: O([['none', '없음'], ['balloon', '풍선'], ['icecream', '아이스크림'], ['lightstick', '응원봉'], ['flag', '깃발'], ['wand', '요술봉'], ['sword', '검'], ['umbrella', '우산'], ['microphone', '마이크'], ['net', '잠자리채'], ['coinbag', '동전 주머니'], ['crystal', '수정 구슬'], ['trophy', '우승 트로피']]),
  shoes: O([['basic', '기본'], ['sneakers', '운동화'], ['boots', '부츠'], ['heels', '구두'], ['slippers', '슬리퍼'], ['goldshoes', '황금 운동화'], ['rollerskates', '롤러스케이트']]),
  back: O([['none', '없음'], ['backpack', '배낭'], ['cape', '망토'], ['wings', '천사 날개'], ['devilwings', '악마 날개'], ['tail', '꼬리'], ['guitar', '기타'], ['pokeball', '캡슐볼'], ['jetpack', '제트팩'], ['rainbowwings', '무지개 날개'], ['dragonwings', '드래곤 날개']]),
  // 12-07 🪙 SOL 상점 전용 — 로비 이름표 (모두에게 보임)
  tag: O([['none', '기본'], ['gold', '황금'], ['neon', '네온'], ['fire', '불꽃'], ['ice', '얼음'], ['sakura', '벚꽃'], ['rainbow', '무지개']]),
} as const;
/** 이름표 미리보기 색 (unityLobbyEngine drawTag 와 같은 느낌) */
export const TAG_PREVIEW: Record<string, string> = {
  gold: 'linear-gradient(90deg,#fde047,#f59e0b,#fde047)',
  neon: 'linear-gradient(90deg,#22d3ee,#a855f7)',
  fire: 'linear-gradient(90deg,#f97316,#ef4444,#facc15)',
  ice: 'linear-gradient(90deg,#e0f2fe,#38bdf8,#e0f2fe)',
  sakura: 'linear-gradient(90deg,#fbcfe8,#f472b6,#fbcfe8)',
  rainbow: 'linear-gradient(90deg,#ef4444,#f97316,#facc15,#22c55e,#3b82f6,#a855f7)',
};

/** ✨ 특별 아이템 (12-05) — 업적 해금(🏆) 또는 가챠권 구매(🎟️). 조건은 서버(/api/arcade/look)가 내려준다 */
export type SpecialItem = { item: string; price?: number; sol?: number; ach?: string; achLabel?: string; achDesc?: string };
const SLOT_LABEL: Record<string, string> = { hat: '모자', eyewear: '안경', neck: '목', gloves: '장갑', hand: '손', shoes: '신발', back: '등', tag: '이름표' };
const itemLabel = (item: string) => {
  const [k, v] = item.split(':');
  return ((LOOK_CHOICES as any)[k] as Opt[] | undefined)?.find((o) => o.v === v)?.t || v;
};

const SKINS = ['#fde3c4', '#f8d5b0', '#eac093', '#d6a274', '#b07a50', '#8d5a3b', '#5c3a24', '#ffe4e6'];
const PALETTE = ['#0f172a', '#f8fafc', '#94a3b8', '#ef4444', '#f97316', '#facc15', '#84cc16', '#22c55e', '#14b8a6', '#06b6d4', '#3b82f6', '#6366f1', '#8b5cf6', '#d946ef', '#ec4899', '#78350f', '#a16207', '#fda4af'];

/** 도감 칸 → 펫 모양 */
const FIG_IMG: Record<string, string> = {
  m0: 'fern.png', m1: 'kitagawa_marine_plush.png', m2: 'rem.png', m3: 'frieren.png', m4: 'tayama_plush.png', m5: 'vanica.png', m6: 'lucy.png',
  m7: 'miku_plush.png', m8: 'nezuko.png', m9: 'reze.png', m10: 'sandrone_plush.png', m11: 'sinobu.png', m12: 'makima_plush.png',
  m17: 'hancock_plush.png', m18: 'albedo_plush.png', // 12-06 대형 인형 크레인
  m19: 'asuka.png', m20: 'orihime.png', // 12-13 시소 · 자석 크레인
};
export function petVisual(key?: string): { kind: 'stand' | 'capsule' | 'jackpot' | 'bigdoll'; img?: string; color?: string } | null {
  if (!key) return null;
  const base = typeof window !== 'undefined' ? window.location.origin : '';
  // 🧸 12-06 란기쿠 인형(대형): 펫은 키 큰 인형, 마이룸은 바닥에 실물 크기 유리 진열장
  if (key === 'bigdoll') return { kind: 'bigdoll', img: `${base}/assets/rangiku_bigdoll.png` };
  if (key === 'bigreze') return { kind: 'bigdoll', img: `${base}/assets/reze_bigdoll.png` }; // 12-06 레제 수영복 피규어(대형)
  if (FIG_IMG[key]) return { kind: 'stand', img: `${base}/assets/${FIG_IMG[key]}` };
  if (key === 'slot777') return { kind: 'jackpot' };
  const poke: Record<string, [string, string]> = { medal_see: ['pokemon_see.png', '#10b981'], medal_ggobu: ['pokemon_ggobu.png', '#0ea5e9'], medal_fire: ['pokemon_fire.png', '#f97316'], m13: ['pokemon_see.png', '#10b981'] };
  if (poke[key]) return { kind: 'capsule', img: `${base}/assets/${poke[key][0]}`, color: poke[key][1] };
  if (key === 'm14') return { kind: 'capsule', img: `${base}/assets/capsule_nami.png`, color: '#ec4899' };
  return { kind: 'capsule', color: key === 'm15' ? '#a855f7' : '#f59e0b' };
}
/** Unity 로 보낼 모양 (pet 키 → 그림 주소) */
export function lookForUnity(look?: AvatarLook): Record<string, string> | undefined {
  if (!look || !Object.keys(look).length) return undefined;
  const { pet, tag: _tag, ...rest } = look as Record<string, string>;
  const pv = petVisual(pet);
  return { ...rest, ...(pv ? { petKind: pv.kind, ...(pv.img ? { petImg: pv.img } : {}), ...(pv.color ? { petColor: pv.color } : {}) } : {}) };
}

// ───────────── 화면 ─────────────
const TABS: { k: string; t: string }[] = [
  { k: 'shop', t: '✨ 특별·상점' }, // 12-07: 맨 왼쪽 (바로 보이게)
  { k: 'head', t: '💇 머리' },
  { k: 'face', t: '😊 얼굴' },
  { k: 'hat', t: '🎩 모자' },
  { k: 'top', t: '👕 상의' },
  { k: 'hand', t: '🧤 손' },
  { k: 'bottom', t: '👖 하의·신발' },
  { k: 'back', t: '🎒 등' },
  { k: 'pet', t: '🐾 펫' },
];

export default function AvatarDresser({
  member,
  clientId,
  getAdminCreds,
  baseColor,
  current,
  isDesktop,
  onClose,
  onSaved,
}: {
  member: string;
  clientId: string;
  getAdminCreds: () => { adminId: string; adminPw: string };
  baseColor: string;
  current?: AvatarLook;
  isDesktop: boolean;
  onClose: () => void;
  onSaved: (look: AvatarLook) => void;
}) {
  const [look, setLook] = useState<AvatarLook>(() => ({ ...(current || {}) }));
  const [tab, setTab] = useState('shop'); // 12-07: 치장실 열면 특별·상점 탭부터
  const [view, setView] = useState<{ dir: 'front' | 'back' | 'side'; n: number }>({ dir: 'front', n: 0 });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ t: string; ok: boolean } | null>(null);
  const [owned, setOwned] = useState<{ key: string; label: string; count: number }[] | null>(null);
  const [shop, setShop] = useState<{ special: SpecialItem[]; owned: string[]; unlocked: string[]; sol: number }>({ special: [], owned: [], unlocked: [], sol: 0 });
  const [buying, setBuying] = useState('');
  const specialOf = (k: string, v?: string) => (v ? shop.special.find((x) => x.item === `${k}:${v}`) : undefined);
  const available = (sp?: SpecialItem) => !sp || (sp.ach ? shop.unlocked.includes(sp.ach) : shop.owned.includes(sp.item));
  const lockedSel = useMemo(
    () => shop.special.filter((sp) => { const [k, v] = sp.item.split(':'); return look[k] === v && !available(sp); }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [look, shop]
  );
  // 12-07: "입어보기만 돼요" 안내는 방금 입어본 1개만, 1.5초 뒤 사라짐 (여러 줄 쌓여 아래 버튼을 가리던 문제)
  const [tryNotice, setTryNotice] = useState<SpecialItem | null>(null);
  const prevLockedRef = useRef<string[]>([]);
  useEffect(() => {
    const ids = lockedSel.map((sp) => sp.item);
    const added = lockedSel.find((sp) => !prevLockedRef.current.includes(sp.item));
    prevLockedRef.current = ids;
    if (!added) {
      if (tryNotice && !ids.includes(tryNotice.item)) setTryNotice(null);
      return;
    }
    setTryNotice(added);
    const t = setTimeout(() => setTryNotice((cur) => (cur?.item === added.item ? null : cur)), 1500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lockedSel]);
  const set = (k: string, v: string | undefined) => setLook((l) => ({ ...l, [k]: v }));
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', on);
    return () => window.removeEventListener('keydown', on);
  }, [onClose]);
  useEffect(() => {
    if (!member) return;
    fetch(`/api/arcade/look?member=${encodeURIComponent(member)}&_t=${Date.now()}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => d?.success && setShop({ special: d.special || [], owned: d.owned || [], unlocked: d.unlocked || [], sol: Number(d.sol) || 0 }))
      .catch(() => {});
  }, [member]);
  const buy = async (sp: SpecialItem, pay: 'ticket' | 'sol' = 'ticket') => {
    if (buying || (pay === 'sol' ? !sp.sol : !sp.price)) return;
    const what = pay === 'sol' ? `${sp.sol} SOL (신청 가능 SOL 에서 빠져요 · 지금 ${shop.sol} SOL)` : `가챠권 ${sp.price}장`;
    if (!window.confirm(`「${itemLabel(sp.item)}」을(를) ${what}으로 살까요?\n(한 번 사면 계속 쓸 수 있어요)`)) return;
    setBuying(sp.item);
    setMsg(null);
    try {
      const r = await fetch('/api/arcade/look', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ member, cid: clientId, action: 'buy', item: sp.item, pay, ...getAdminCreds() }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d?.success) throw new Error(d?.message || '구매하지 못했어요.');
      setShop((s0) => ({ ...s0, owned: d.owned || [...s0.owned, sp.item], sol: typeof d.sol === 'number' ? d.sol : s0.sol }));
      setMsg({ t: `🛒 「${itemLabel(sp.item)}」 구매 완료!${typeof d.tickets === 'number' ? ` (남은 가챠권 ${d.tickets}장)` : ''}${typeof d.sol === 'number' ? ` (남은 신청 가능 ${d.sol} SOL)` : ''} 저장하면 로비에 반영돼요.`, ok: true });
    } catch (e: any) {
      setMsg({ t: e?.message || '구매하지 못했어요.', ok: false });
    } finally {
      setBuying('');
    }
  };
  useEffect(() => {
    if (!member) return;
    fetch(`/api/arcade/profile?member=${encodeURIComponent(member)}&_t=${Date.now()}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => d?.success && setOwned((d.collection || []).filter((c: any) => c.count > 0)))
      .catch(() => setOwned([]));
  }, [member]);
  const dirty = useMemo(() => JSON.stringify(look) !== JSON.stringify(current || {}), [look, current]);

  const save = async () => {
    if (!member || busy) return;
    if (lockedSel.length) {
      setMsg({ t: '🔒 아직 쓸 수 없는 특별 아이템이 있어요. 해금하거나 구매한 뒤 저장해 주세요.', ok: false });
      return;
    }
    setBusy(true);
    setMsg(null);
    try {
      const clean = Object.fromEntries(Object.entries(look).filter(([, v]) => v));
      const r = await fetch('/api/arcade/look', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ member, cid: clientId, look: clean, ...getAdminCreds() }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d?.success) throw new Error(d?.message || '저장하지 못했어요.');
      onSaved(d.look || clean);
      setMsg({ t: '✨ 저장했어요! 로비 캐릭터에 바로 반영돼요.', ok: true });
    } catch (e: any) {
      setMsg({ t: e?.message || '저장하지 못했어요.', ok: false });
    } finally {
      setBusy(false);
    }
  };
  const randomize = () => {
    const pick = <T,>(a: readonly T[]) => a[Math.floor(Math.random() * a.length)];
    const col = () => pick(PALETTE);
    const next: AvatarLook = { skin: pick(SKINS) };
    for (const [k, opts] of Object.entries(LOOK_CHOICES)) next[k] = pick((opts as readonly Opt[]).filter((o) => available(specialOf(k, o.v)))).v;
    for (const k of ['hair', 'hatColor', 'top', 'neckColor', 'glovesColor', 'pants', 'shoesColor', 'backColor']) next[k] = col();
    if (owned?.length && Math.random() < 0.6) next.pet = pick(owned).key;
    setLook(next);
  };

  const Chips = ({ k, opts, def }: { k: string; opts: readonly Opt[]; def: string }) => (
    <div className="flex flex-wrap gap-1">
      {opts.map((o) => {
        const on = (look[k] || def) === o.v;
        const sp = specialOf(k, o.v);
        const ok = available(sp);
        return (
          <button
            key={o.v}
            type="button"
            onClick={() => set(k, o.v)}
            title={sp ? (sp.ach ? `🏆 업적 「${sp.achLabel}」 (${sp.achDesc}) 달성 보상` : [sp.price ? `🎟️ 가챠권 ${sp.price}장` : '', sp.sol ? `🪙 ${sp.sol} SOL` : ''].filter(Boolean).join(' 또는 ')) : undefined}
            className={`px-2.5 py-1 rounded-full border text-[11px] font-bold cursor-pointer ${on ? 'bg-fuchsia-500/30 border-fuchsia-300 text-white' : sp ? 'bg-amber-500/10 border-amber-500/60 text-amber-100 hover:text-white' : 'bg-slate-900 border-slate-700 text-slate-300 hover:text-white'}`}
          >
            {o.t}
            {sp && <span className="ml-1 text-[10px]">{sp.ach ? (ok ? '🏆' : '🔒') : ok ? '✔' : sp.price ? `🎟️${sp.price}` : `🪙${sp.sol}`}</span>}
          </button>
        );
      })}
    </div>
  );
  const Colors = ({ k, def, list = PALETTE }: { k: string; def: string; list?: string[] }) => {
    const cur = look[k] || def;
    return (
      <div className="flex flex-wrap items-center gap-1">
        {list.map((c) => (
          <button key={c} type="button" onClick={() => set(k, c)} title={c} className={`w-6 h-6 rounded-full border-2 cursor-pointer ${cur.toLowerCase() === c ? 'border-white scale-110' : 'border-slate-700'}`} style={{ background: c }} />
        ))}
        <label className="relative w-6 h-6 rounded-full border-2 border-dashed border-slate-500 cursor-pointer overflow-hidden" title="직접 고르기" style={{ background: 'conic-gradient(red,yellow,lime,cyan,blue,magenta,red)' }}>
          <input type="color" value={cur} onChange={(e) => set(k, e.target.value)} className="absolute inset-0 opacity-0 cursor-pointer" />
        </label>
        {look[k] && (
          <button type="button" onClick={() => set(k, undefined)} className="text-[10px] text-slate-400 underline cursor-pointer ml-1">기본색</button>
        )}
      </div>
    );
  };
  const Row = ({ label, children }: { label: string; children: ReactNode }) => (
    <div className="mb-3">
      <div className="text-[11px] font-black text-slate-400 mb-1">{label}</div>
      {children}
    </div>
  );

  return (
    <>
      <div className="fixed inset-0 z-[80] bg-black/60" onClick={onClose} />
      <div
        role="dialog"
        className={
          isDesktop
            ? 'fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[90] w-[min(760px,calc(100vw-2rem))] max-h-[min(88vh,780px)] flex flex-col rounded-2xl border border-fuchsia-400/60 bg-slate-900 shadow-2xl overflow-hidden'
            : 'fixed inset-x-2 top-2 z-[90] max-h-[92vh] flex flex-col rounded-2xl border border-fuchsia-400/60 bg-slate-900 shadow-2xl overflow-hidden'
        }
      >
        <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-800 bg-gradient-to-r from-slate-900 to-fuchsia-950/50 shrink-0">
          <div className="text-base font-black text-white">👗 치장실 {member && <span className="text-xs font-bold text-fuchsia-200">· {member}</span>}</div>
          <button type="button" onClick={onClose} className="w-8 h-8 rounded-lg bg-slate-800 text-slate-300 font-black cursor-pointer" title="닫기 (Esc)">✕</button>
        </div>
        {!member ? (
          <div className="p-5 text-sm text-amber-200 font-bold">위에서 멤버를 먼저 선택하세요.</div>
        ) : (
          <div className="flex flex-col sm:flex-row min-h-0 flex-1">
            <div className="shrink-0 sm:w-[260px] p-3 flex flex-col items-center gap-2 border-b sm:border-b-0 sm:border-r border-slate-800 bg-gradient-to-b from-fuchsia-950/30 to-slate-950">
              <div className="relative w-full h-[189px] sm:h-[300px] rounded-xl bg-slate-950/60 border border-fuchsia-900/50 overflow-hidden">
                <AvatarPreview3D look={look} base={baseColor} view={view} />
                <div className="absolute bottom-1.5 inset-x-1.5 flex gap-1 justify-center pointer-events-none">
                  {([['front', '정면'], ['side', '옆'], ['back', '뒤']] as const).map(([d, t]) => (
                    <button key={d} type="button" onClick={() => setView((v) => ({ dir: d, n: v.n + 1 }))} className="pointer-events-auto px-2 py-0.5 rounded-full bg-slate-900/85 border border-slate-600 text-[10px] font-black text-slate-200 cursor-pointer">
                      {t}
                    </button>
                  ))}
                </div>
                <div className="absolute top-1.5 inset-x-0 text-center text-[10px] text-slate-400 pointer-events-none">🖐 드래그로 360° 돌려 보기</div>
              </div>
              <div className="flex gap-1.5 w-full">
                <button type="button" onClick={randomize} className="flex-1 py-1.5 rounded-lg bg-slate-800 border border-slate-600 text-[11px] font-black text-slate-200 cursor-pointer">🎲 랜덤</button>
                <button type="button" onClick={() => setLook({})} className="flex-1 py-1.5 rounded-lg bg-slate-800 border border-slate-600 text-[11px] font-black text-slate-200 cursor-pointer">↺ 기본</button>
                <button type="button" onClick={() => setLook({ ...(current || {}) })} disabled={!dirty} className="flex-1 py-1.5 rounded-lg bg-slate-800 border border-slate-600 text-[11px] font-black text-slate-200 cursor-pointer disabled:opacity-40">되돌리기</button>
              </div>
              {(tryNotice ? [tryNotice] : []).map((sp) => (
                <div key={sp.item} className="w-full rounded-lg px-2 py-1.5 text-[11px] font-bold bg-amber-500/15 text-amber-100 border border-amber-500/40">
                  {sp.ach ? (
                    <>🔒 「{itemLabel(sp.item)}」은 업적 「{sp.achLabel}」({sp.achDesc}) 달성 시 사용 가능 — 지금은 입어보기만 돼요</>
                  ) : (
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="flex-1">🛒 「{itemLabel(sp.item)}」</span>
                      {sp.price ? (
                        <button type="button" onClick={() => buy(sp, 'ticket')} disabled={!!buying} className="px-2 py-1 rounded-md bg-amber-500 text-slate-950 font-black cursor-pointer disabled:opacity-50">
                          {buying === sp.item ? '…' : `🎟️ ${sp.price}장`}
                        </button>
                      ) : null}
                      {sp.sol ? (
                        <button type="button" onClick={() => buy(sp, 'sol')} disabled={!!buying} className="px-2 py-1 rounded-md bg-violet-400 text-slate-950 font-black cursor-pointer disabled:opacity-50">
                          {buying === sp.item ? '…' : `🪙 ${sp.sol} SOL`}
                        </button>
                      ) : null}
                    </div>
                  )}
                </div>
              ))}
              <button type="button" onClick={save} disabled={busy || !dirty} className="w-full py-2 rounded-xl bg-gradient-to-r from-fuchsia-500 to-violet-500 border border-fuchsia-200 text-white text-sm font-black cursor-pointer disabled:opacity-40">
                {busy ? '저장 중…' : dirty ? '💾 저장하기' : '저장됨'}
              </button>
              {msg && <div className={`w-full rounded-lg px-2 py-1.5 text-[11px] font-bold ${msg.ok ? 'bg-emerald-500/15 text-emerald-200' : 'bg-rose-500/15 text-rose-200'}`}>{msg.t}</div>}
              <div className="text-[10px] text-slate-500 text-center leading-snug">휠·두 손가락으로 확대/축소. 기본 꾸미기는 무료, 금색 테두리는 업적 보상(🏆)·상점(🎟️ 가챠권 / 🪙 SOL) 아이템이에요.</div>
            </div>
            <div className="flex-1 min-h-0 flex flex-col">
              <div className="shrink-0 flex gap-1 px-2 py-2 overflow-x-auto border-b border-slate-800">
                {TABS.map((t) => (
                  <button key={t.k} type="button" onClick={() => setTab(t.k)} className={`shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-black border cursor-pointer ${tab === t.k ? 'bg-fuchsia-500/25 border-fuchsia-300 text-white' : 'bg-slate-900 border-slate-700 text-slate-400'}`}>
                    {t.t}
                  </button>
                ))}
              </div>
              <div className="overflow-y-auto p-3 text-slate-200">
                {tab === 'head' && (
                  <>
                    <Row label="피부색"><Colors k="skin" def="#fde3c4" list={SKINS} /></Row>
                    <Row label="머리 모양"><Chips k="hairStyle" opts={LOOK_CHOICES.hairStyle} def="short" /></Row>
                    <Row label="머리 색"><Colors k="hair" def={baseColor} /></Row>
                  </>
                )}
                {tab === 'face' && (
                  <>
                    <Row label="눈"><Chips k="eyes" opts={LOOK_CHOICES.eyes} def="dot" /></Row>
                    <Row label="안경"><Chips k="eyewear" opts={LOOK_CHOICES.eyewear} def="none" /></Row>
                    <Row label="얼굴 장식"><Chips k="face" opts={LOOK_CHOICES.face} def="none" /></Row>
                  </>
                )}
                {tab === 'hat' && (
                  <>
                    <Row label="모자 · 머리 장식"><Chips k="hat" opts={LOOK_CHOICES.hat} def="none" /></Row>
                    <Row label="모자 색 (깃발·응원봉·우산도 이 색)"><Colors k="hatColor" def="#ef4444" /></Row>
                  </>
                )}
                {tab === 'top' && (
                  <>
                    <Row label="상의"><Chips k="topStyle" opts={LOOK_CHOICES.topStyle} def="tee" /></Row>
                    <Row label="상의 색"><Colors k="top" def={baseColor} /></Row>
                    <Row label="목"><Chips k="neck" opts={LOOK_CHOICES.neck} def="none" /></Row>
                    <Row label="목 장식 색"><Colors k="neckColor" def="#dc2626" /></Row>
                  </>
                )}
                {tab === 'hand' && (
                  <>
                    <Row label="장갑"><Chips k="gloves" opts={LOOK_CHOICES.gloves} def="none" /></Row>
                    <Row label="장갑 색"><Colors k="glovesColor" def="#f8fafc" /></Row>
                    <Row label="손에 들기"><Chips k="hand" opts={LOOK_CHOICES.hand} def="none" /></Row>
                  </>
                )}
                {tab === 'bottom' && (
                  <>
                    <Row label="바지 색 (멜빵도 이 색)"><Colors k="pants" def="#1e293b" /></Row>
                    <Row label="신발"><Chips k="shoes" opts={LOOK_CHOICES.shoes} def="basic" /></Row>
                    <Row label="신발 색"><Colors k="shoesColor" def="#f8fafc" /></Row>
                  </>
                )}
                {tab === 'back' && (
                  <>
                    <Row label="등"><Chips k="back" opts={LOOK_CHOICES.back} def="none" /></Row>
                    <Row label="등 장식 색"><Colors k="backColor" def="#7c3aed" /></Row>
                  </>
                )}
                {tab === 'shop' && (
                  <>
                    <div className="rounded-xl border border-violet-400/50 bg-violet-500/10 px-3 py-2 text-[11px] text-violet-100">
                      🪙 <b>꾸미기 상점은 SOL 로도 살 수 있어요.</b> 이번 시즌 신청 가능 SOL: <b className="text-white">{shop.sol} SOL</b>
                      <div className="text-[10px] text-violet-200/70 mt-0.5">산 만큼 리워드 신청 가능 SOL 에서 빠져요.</div>
                    </div>
                    <Row label="🏷️ 로비 이름표 (🪙 SOL 전용 · 모두에게 보여요)">
                      <div className="flex flex-wrap gap-1.5">
                        {LOOK_CHOICES.tag.map((o) => {
                          const sp = specialOf('tag', o.v);
                          const ok = available(sp);
                          const on = (look.tag || 'none') === o.v;
                          return (
                            <button
                              key={o.v}
                              type="button"
                              onClick={() => set('tag', o.v === 'none' ? undefined : o.v)}
                              className={`px-3 py-1 rounded-full text-[11px] font-black border-2 cursor-pointer ${on ? 'border-white text-white' : 'border-transparent text-slate-950'}`}
                              style={{ background: TAG_PREVIEW[o.v] || '#334155', color: o.v === 'none' ? '#e2e8f0' : '#0f172a' }}
                              title={sp ? (ok ? '보유 중' : `🪙 ${sp.sol} SOL`) : '무료'}
                            >
                              {o.t}
                              {sp && <span className="ml-1 text-[10px]">{ok ? '✔' : `🪙${sp.sol}`}</span>}
                            </button>
                          );
                        })}
                      </div>
                    </Row>
                    {(['ach', 'price'] as const).map((grp) => (
                      <Row key={grp} label={grp === 'ach' ? '🏆 업적 보상 — 도감/업적에서 달성하면 열려요' : '🛒 상점 — 🎟️ 가챠권 또는 🪙 SOL · 한 번 사면 계속 사용'}>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                          {shop.special.filter((sp) => (grp === 'ach' ? sp.ach : (sp.price || sp.sol) && !sp.item.startsWith('tag:'))).map((sp) => {
                            const [k, v] = sp.item.split(':');
                            const ok = available(sp);
                            const wearing = look[k] === v;
                            return (
                              <div key={sp.item} className={`flex items-center gap-2 rounded-xl border px-2 py-1.5 ${ok ? 'border-amber-400/60 bg-amber-500/10' : 'border-slate-700 bg-slate-900'}`}>
                                <div className="flex-1 min-w-0">
                                  <div className="text-[12px] font-black text-white truncate">
                                    {itemLabel(sp.item)} <span className="text-[10px] text-slate-400">· {SLOT_LABEL[k] || k}</span>
                                  </div>
                                  <div className="text-[10px] text-slate-400 truncate">
                                    {sp.ach ? `${ok ? '✅' : '🔒'} 「${sp.achLabel}」 ${sp.achDesc}` : ok ? '✔ 보유 중' : [sp.price ? `🎟️ ${sp.price}장` : '', sp.sol ? `🪙 ${sp.sol} SOL` : ''].filter(Boolean).join(' · ')}
                                  </div>
                                </div>
                                <button type="button" onClick={() => set(k, wearing ? undefined : v)} className={`px-2 py-1 rounded-md text-[10px] font-black border cursor-pointer ${wearing ? 'bg-fuchsia-500/30 border-fuchsia-300 text-white' : 'bg-slate-800 border-slate-600 text-slate-200'}`}>
                                  {wearing ? '벗기' : ok ? '입기' : '입어보기'}
                                </button>
                                {sp.price && !ok ? (
                                  <button type="button" onClick={() => buy(sp, 'ticket')} disabled={!!buying} className="px-2 py-1 rounded-md bg-amber-500 text-slate-950 text-[10px] font-black cursor-pointer disabled:opacity-50" title="가챠권으로 구매">
                                    {buying === sp.item ? '…' : '🎟️'}
                                  </button>
                                ) : null}
                                {sp.sol && !ok ? (
                                  <button type="button" onClick={() => buy(sp, 'sol')} disabled={!!buying} className="px-2 py-1 rounded-md bg-violet-400 text-slate-950 text-[10px] font-black cursor-pointer disabled:opacity-50" title="SOL 로 구매">
                                    {buying === sp.item ? '…' : '🪙'}
                                  </button>
                                ) : null}
                              </div>
                            );
                          })}
                        </div>
                      </Row>
                    ))}
                    {!shop.special.length && <div className="text-xs text-slate-500">불러오는 중…</div>}
                  </>
                )}
                {tab === 'pet' && (
                  <Row label="🐾 따라다니는 펫 — 도감에서 1번 이상 얻은 것만">
                    {owned === null ? (
                      <div className="text-xs text-slate-500">불러오는 중…</div>
                    ) : (
                      <div className="grid grid-cols-3 sm:grid-cols-4 gap-1.5">
                        <button type="button" onClick={() => set('pet', undefined)} className={`rounded-xl border p-2 text-[11px] font-bold cursor-pointer ${!look.pet ? 'border-fuchsia-300 bg-fuchsia-500/20 text-white' : 'border-slate-700 bg-slate-900 text-slate-400'}`}>
                          없음
                        </button>
                        {owned.map((c) => {
                          const pv = petVisual(c.key);
                          return (
                            <button key={c.key} type="button" onClick={() => set('pet', c.key)} className={`rounded-xl border p-1.5 text-[10px] font-bold cursor-pointer flex flex-col items-center gap-1 ${look.pet === c.key ? 'border-fuchsia-300 bg-fuchsia-500/20 text-white' : 'border-slate-700 bg-slate-900 text-slate-300'}`}>
                              <span className="w-10 h-10 rounded-lg flex items-center justify-center overflow-hidden" style={{ background: pv?.kind === 'stand' || pv?.kind === 'bigdoll' ? '#1e293b' : pv?.color || '#334155' }}>
                                {pv?.img ? <img src={pv.img} alt="" className="max-w-full max-h-full object-contain" /> : pv?.kind === 'jackpot' ? '777' : '🎁'}
                              </span>
                              <span className="truncate w-full text-center">{c.label}</span>
                            </button>
                          );
                        })}
                        {owned.length === 0 && <div className="col-span-3 text-xs text-slate-500">아직 도감에 얻은 게 없어요. 가챠에서 뽑으면 여기서 고를 수 있어요!</div>}
                      </div>
                    )}
                  </Row>
                )}
              </div>
            </div>
          </div>
        )}
      </div>
    </>
  );
}

// ───────────── 전체 꾸미기 공유 (로비·내비 바 공용, 30초마다 + 저장 즉시) ─────────────
let looksCache: Record<string, AvatarLook> = {};
const LOOKS_EVENT = 'aial-looks-changed';
let looksLoading: Promise<void> | null = null;
function loadLooks() {
  if (looksLoading) return looksLoading;
  looksLoading = fetch(`/api/arcade/look?_t=${Date.now()}`, { cache: 'no-store' })
    .then((r) => r.json())
    .then((d) => {
      if (d?.success && d.looks) {
        looksCache = d.looks;
        window.dispatchEvent(new Event(LOOKS_EVENT));
      }
    })
    .catch(() => {})
    .finally(() => {
      looksLoading = null;
    });
  return looksLoading;
}
export function setLocalLook(member: string, look: AvatarLook) {
  looksCache = { ...looksCache, [member]: look };
  window.dispatchEvent(new Event(LOOKS_EVENT));
}
export function useLobbyLooks(): Record<string, AvatarLook> {
  const [v, setV] = useState(looksCache);
  useEffect(() => {
    const on = () => setV(looksCache);
    window.addEventListener(LOOKS_EVENT, on);
    loadLooks();
    const t = setInterval(loadLooks, 30_000);
    return () => {
      window.removeEventListener(LOOKS_EVENT, on);
      clearInterval(t);
    };
  }, []);
  return v;
}
