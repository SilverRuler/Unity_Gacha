/**
 * 🏛️ 3D 오락실 로비 (4100 개발판)
 *  - 가챠판 17대 + 메달 푸셔가 늘어선 Unity 오락실. 누가 어느 기계를 하는지 아바타로, 예약 대기는 줄 선 모습으로 보여준다.
 *  - 기계를 누르면 정보 카드 → [들어가기] 를 누르면 카메라가 기계 앞으로 날아가고 그 기계 화면으로 전환된다.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { startUnityLobbyEngine, type LobbyCabinetSpec, type LobbyControl, type LobbyAvatarState } from '../unity/unityLobbyEngine';
import {
  GACHA_MACHINE_COUNT,
  GACHA_SLOT_LABELS,
  getBoxRewardAmount,
  getMachineCategory,
  isGimmickSlot,
  isTurntableSlot,
} from '../constants/gacha';
import { PRIZE_SPECS } from '../constants/prizes';
import { MEMBERS } from '../constants/members';
import type { GachaReservationView } from '../types/gacha';

export interface LobbyViewer {
  member: string;
  machineIndex: number | null;
  playing: boolean;
  lobby: boolean;
}

interface MachineLite {
  lock?: { active?: boolean; member?: string | null; expiresAt?: number | null } | null;
  items?: unknown[];
}

interface Props {
  machines: (MachineLite | undefined)[];
  reservations: Record<number, GachaReservationView>;
  viewers: LobbyViewer[];
  suspendedMachines: number[];
  allSuspended: boolean;
  serverClockOffset: number;
  selectedMember: string;
  onEnter: (key: string) => void;
}

const MEMBER_COLORS = ['#34d399', '#fbbf24', '#fb7185', '#60a5fa', '#c084fc', '#2dd4bf', '#fb923c', '#22d3ee', '#818cf8', '#38bdf8', '#e879f9', '#a3e635'];
const memberColor = (name: string) => {
  const i = MEMBERS.findIndex((m) => m.name === name);
  if (i >= 0) return MEMBER_COLORS[i % MEMBER_COLORS.length];
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return MEMBER_COLORS[h % MEMBER_COLORS.length];
};

const KIND_ACCENT: Record<LobbyCabinetSpec['kind'], string> = {
  figure: '#0891b2',
  plush: '#db2777',
  pusher: '#d97706',
  capsule: '#e11d48',
  turntable: '#7c3aed',
  gimmick: '#ca8a04',
  medal: '#eab308',
};

function buildCabinets(): LobbyCabinetSpec[] {
  const list: LobbyCabinetSpec[] = [];
  for (let idx = 0; idx < GACHA_MACHINE_COUNT; idx++) {
    const cat = getMachineCategory(idx);
    const kind: LobbyCabinetSpec['kind'] = isTurntableSlot(idx)
      ? 'turntable'
      : isGimmickSlot(idx)
      ? 'gimmick'
      : cat === 'special'
      ? 'plush'
      : (cat as LobbyCabinetSpec['kind']);
    const spec = PRIZE_SPECS[idx];
    const label = GACHA_SLOT_LABELS[idx] || `${idx + 1}번`;
    list.push({
      key: String(idx),
      kind,
      row: idx < 9 ? 0 : 1,
      slot: idx < 9 ? idx : idx - 9,
      accent: KIND_ACCENT[kind],
      number: `#${idx + 1}`,
      title: label.replace(/\s*#\d+$/, ''),
      sub: kind === 'capsule' ? '확률형 캡슐토이' : `통과 시 ${getBoxRewardAmount(idx)} SOL`,
      img: spec?.imgSrc,
    });
  }
  list.push({
    key: 'medal',
    kind: 'medal',
    row: 1,
    slot: 8,
    accent: KIND_ACCENT.medal,
    number: '🪙',
    title: '메달 푸셔',
    sub: '캡슐을 떨어뜨리면 SOL!',
    img: '/assets/pokemon_pusher.png',
  });
  return list;
}

export default function ArcadeLobby({ machines, reservations, viewers, suspendedMachines, allSuspended, serverClockOffset, selectedMember, onEnter }: Props) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const ctrlRef = useRef<LobbyControl | null>(null);
  const cabinets = useMemo(buildCabinets, []);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [hoverKey, setHoverKey] = useState('');
  const [pickKey, setPickKey] = useState('');
  const [flying, setFlying] = useState('');
  const [medalLock, setMedalLock] = useState<string | null>(null);
  const enteredRef = useRef(false);
  const fallbackRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onEnterRef = useRef((key: string) => {
    if (enteredRef.current) return;
    enteredRef.current = true;
    onEnter(key);
  });
  const onEnterPropRef = useRef(onEnter);
  onEnterPropRef.current = onEnter;
  onEnterRef.current = (key: string) => {
    if (enteredRef.current) return;
    enteredRef.current = true;
    onEnterPropRef.current(key);
  };
  useEffect(() => () => { if (fallbackRef.current) clearTimeout(fallbackRef.current); }, []);

  // ── 엔진 ──
  useEffect(() => {
    if (!mountRef.current) return;
    const { control, dispose } = startUnityLobbyEngine({
      container: mountRef.current,
      cabinets,
      onReady: () => setReady(true),
      onHover: (k) => setHoverKey(k),
      onPick: (k) => setPickKey(k),
      onArrive: (k) => onEnterRef.current(k),
      onError: (m) => setError(m),
    });
    ctrlRef.current = control;
    (window as any).__aialLobby = control; // 베타 디버그용 (콘솔에서 상태 주입)
    return () => {
      ctrlRef.current = null;
      dispose();
    };
  }, [cabinets]);

  // ── 메달 푸셔 이용자 (가챠 state 에 없음 → 따로 조회) ──
  useEffect(() => {
    let stop = false;
    const load = async () => {
      try {
        const r = await fetch('/api/gacha/medal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'state' }) });
        const d = await r.json();
        if (!stop) setMedalLock(d?.lock?.active ? d.lock.member || null : null);
      } catch {
        /* 다음에 */
      }
    };
    load();
    const t = setInterval(load, 6000);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, []);

  // ── 기계 상태 / 아바타 배치 계산 ──
  const now = Date.now() + serverClockOffset;
  const info = useMemo(() => {
    const susp = new Set(suspendedMachines);
    const byKey: Record<string, { status: 'free' | 'busy' | 'off' | 'empty'; player: string | null; queue: string[]; watchers: string[] }> = {};
    for (let idx = 0; idx < GACHA_MACHINE_COUNT; idx++) {
      const m = machines[idx];
      const off = allSuspended || susp.has(idx);
      const player = !off && m?.lock?.active && (!m.lock.expiresAt || m.lock.expiresAt >= now) ? m.lock.member || null : null;
      const resv = reservations[idx];
      const queue = [...(resv?.hold && resv.hold.until > now ? [resv.hold.member] : []), ...(resv?.queue || [])].filter((n, i, a) => n && a.indexOf(n) === i && n !== player);
      const empty = m ? (m.items?.length ?? 0) === 0 : false;
      byKey[String(idx)] = { status: off ? 'off' : player ? 'busy' : empty ? 'empty' : 'free', player, queue, watchers: [] };
    }
    byKey.medal = { status: allSuspended ? 'off' : medalLock ? 'busy' : 'free', player: medalLock, queue: [], watchers: [] };

    const placed = new Map<string, LobbyAvatarState>();
    for (const [key, v] of Object.entries(byKey)) {
      if (v.player && !placed.has(v.player)) placed.set(v.player, { name: v.player, color: memberColor(v.player), spot: 'play', key });
    }
    for (const [key, v] of Object.entries(byKey)) {
      v.queue.forEach((name, n) => {
        if (!placed.has(name)) placed.set(name, { name, color: memberColor(name), spot: 'queue', key, n });
      });
    }
    for (const vw of viewers) {
      if (!vw.member || placed.has(vw.member)) continue;
      if (vw.lobby || vw.machineIndex === null || vw.machineIndex < 0 || vw.machineIndex >= GACHA_MACHINE_COUNT) {
        placed.set(vw.member, { name: vw.member, color: memberColor(vw.member), spot: 'plaza' });
      } else {
        const key = String(vw.machineIndex);
        const v = byKey[key];
        placed.set(vw.member, { name: vw.member, color: memberColor(vw.member), spot: 'watch', key, n: v.watchers.length });
        v.watchers.push(vw.member);
      }
    }
    // 나는 로비에 있으니 항상 보이게
    if (selectedMember && !placed.has(selectedMember)) placed.set(selectedMember, { name: selectedMember, color: memberColor(selectedMember), spot: 'plaza' });
    return { byKey, avatars: [...placed.values()] };
  }, [machines, reservations, viewers, suspendedMachines, allSuspended, medalLock, selectedMember, Math.floor(now / 3000)]);

  useEffect(() => {
    if (!ready || (window as any).__aialLobbyFreeze) return; // 테스트에서 가짜 상태를 넣을 때 실제 상태로 덮어쓰지 않게
    ctrlRef.current?.setState({
      cabinets: Object.entries(info.byKey).map(([key, v]) => ({ key, status: v.status })),
      avatars: info.avatars,
    });
  }, [info, ready]);

  // ── 입력 (드래그 회전 · 휠/핀치 줌 · 우클릭/두 손가락 이동 · 탭 선택) ──
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const dragInfo = useRef({ moved: 0, startX: 0, startY: 0, pan: false, pinch: 0 });
  const lastHover = useRef(0);
  const norm = (e: { clientX: number; clientY: number }) => {
    const r = mountRef.current!.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height] as const;
  };
  const onPointerDown = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    dragInfo.current = { moved: 0, startX: e.clientX, startY: e.clientY, pan: e.button === 2 || e.shiftKey, pinch: 0 };
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      dragInfo.current.pinch = Math.hypot(a.x - b.x, a.y - b.y);
    }
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const p = pointers.current.get(e.pointerId);
    if (!p) {
      if (e.pointerType === 'mouse' && Date.now() - lastHover.current > 70) {
        lastHover.current = Date.now();
        const [nx, ny] = norm(e);
        ctrlRef.current?.point(nx, ny, false);
      }
      return;
    }
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    dragInfo.current.moved += Math.abs(dx) + Math.abs(dy);
    if (pointers.current.size >= 2) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (dragInfo.current.pinch > 0 && d > 0) ctrlRef.current?.cam(0, 0, dragInfo.current.pinch / d, dx * 0.5, dy * 0.5);
      dragInfo.current.pinch = d;
      return;
    }
    if (dragInfo.current.pan) ctrlRef.current?.cam(0, 0, 0, dx, dy);
    else ctrlRef.current?.cam(dx * 0.28, dy * 0.18, 0, 0, 0);
  };
  const onPointerUp = (e: React.PointerEvent) => {
    const was = pointers.current.size;
    pointers.current.delete(e.pointerId);
    if (was === 1 && dragInfo.current.moved < 8) {
      const [nx, ny] = norm(e);
      ctrlRef.current?.point(nx, ny, true);
    }
  };
  useEffect(() => {
    const el = mountRef.current?.parentElement;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      ctrlRef.current?.cam(0, 0, e.deltaY > 0 ? 1.1 : 0.9, 0, 0);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const enter = useCallback((key: string) => {
    if (!key) return;
    setFlying(key);
    setPickKey('');
    if (ctrlRef.current) ctrlRef.current.focus(key);
    // 혹시 도착 이벤트가 안 오면 바로 전환
    fallbackRef.current = setTimeout(() => onEnterRef.current(key), 1800);
  }, []);

  const cabName = (key: string) => cabinets.find((c) => c.key === key);
  const card = pickKey || hoverKey;
  const cardSpec = card ? cabName(card) : undefined;
  const cardInfo = card ? info.byKey[card] : undefined;
  const statusText = (s?: string) => (s === 'busy' ? '플레이 중' : s === 'off' ? '점검 중' : s === 'empty' ? '상품 없음' : '비어 있음');
  const statusCls = (s?: string) =>
    s === 'busy' ? 'text-orange-300 border-orange-400/50' : s === 'off' || s === 'empty' ? 'text-slate-400 border-slate-600' : 'text-emerald-300 border-emerald-400/50';

  const onlineCount = info.avatars.length;

  return (
    <div className="w-full rounded-3xl border border-violet-500/40 bg-slate-950 overflow-hidden shadow-2xl shadow-violet-900/30">
      <div className="flex items-center justify-between gap-2 px-4 py-3 bg-gradient-to-r from-violet-950 via-slate-950 to-fuchsia-950 border-b border-violet-500/30">
        <div className="min-w-0">
          <div className="text-sm sm:text-base font-black text-white flex items-center gap-2">
            🏛️ AIAL 오락실 로비
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-violet-500/25 border border-violet-400/50 text-violet-200">BETA · 4100</span>
          </div>
          <div className="text-[11px] text-slate-400 truncate">기계를 눌러 들어가세요 · 드래그 회전 · 휠/핀치 확대 · 우클릭(두 손가락) 이동</div>
        </div>
        <div className="shrink-0 text-[11px] font-black text-emerald-300 px-2.5 py-1 rounded-xl bg-emerald-500/10 border border-emerald-400/40">👥 {onlineCount}명</div>
      </div>

      <div
        className="relative w-full h-[430px] sm:h-[560px] select-none touch-none"
        onContextMenu={(e) => e.preventDefault()}
      >
        <div ref={mountRef} className="absolute inset-0" />
        {/* 입력 오버레이 */}
        <div
          className={`absolute inset-0 z-10 ${hoverKey ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'}`}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={onPointerUp}
          onPointerCancel={(e) => pointers.current.delete(e.pointerId)}
          onPointerLeave={() => setHoverKey((k) => (pickKey ? k : ''))}
        />
        {!ready && !error && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center bg-slate-950/80 text-violet-200 text-sm font-black gap-2 pointer-events-none">
            <div className="w-8 h-8 border-4 border-violet-400 border-t-transparent rounded-full animate-spin" />
            오락실 문을 여는 중...
          </div>
        )}
        {error && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-slate-950/90 text-rose-200 text-sm font-bold p-6 text-center">{error}</div>
        )}

        {/* 카메라 버튼 */}
        <div className="absolute right-2 top-2 z-20 flex flex-col gap-1.5">
          {[
            { t: '＋', f: () => ctrlRef.current?.cam(0, 0, 0.8, 0, 0) },
            { t: '－', f: () => ctrlRef.current?.cam(0, 0, 1.25, 0, 0) },
            { t: '⟲', f: () => ctrlRef.current?.resetCam() },
          ].map((b) => (
            <button key={b.t} type="button" onClick={b.f} className="w-9 h-9 rounded-xl bg-slate-950/85 border border-slate-700 text-slate-200 font-black hover:border-violet-400 cursor-pointer">
              {b.t}
            </button>
          ))}
        </div>

        {/* 기계 정보 카드 */}
        {cardSpec && cardInfo && !flying && (
          <div className="absolute left-2 right-2 bottom-2 sm:left-auto sm:right-14 sm:w-80 z-20 rounded-2xl bg-slate-950/92 border border-violet-400/50 p-3 shadow-xl">
            <div className="flex items-start gap-2.5">
              {cardSpec.img && <img src={cardSpec.img} alt="" className="w-12 h-12 rounded-xl object-cover bg-slate-900 border border-slate-700 shrink-0" />}
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-black text-amber-300">{cardSpec.number}</div>
                <div className="text-sm font-black text-white truncate">{cardSpec.title}</div>
                <div className="text-[11px] text-slate-400">{cardSpec.sub}</div>
              </div>
              <span className={`shrink-0 text-[10px] font-black px-2 py-0.5 rounded-full border ${statusCls(cardInfo.status)}`}>{statusText(cardInfo.status)}</span>
            </div>
            <div className="mt-2 text-[11px] text-slate-300 space-y-0.5">
              {cardInfo.player && <div>🕹️ 플레이 중: <b className="text-white">{cardInfo.player}</b></div>}
              {cardInfo.queue.length > 0 && <div>⏳ 대기: {cardInfo.queue.join(' → ')}</div>}
              {cardInfo.watchers.length > 0 && <div>👀 구경: {cardInfo.watchers.join(', ')}</div>}
              {!cardInfo.player && cardInfo.queue.length === 0 && cardInfo.watchers.length === 0 && <div className="text-slate-500">아무도 없어요. 지금 바로 할 수 있어요!</div>}
            </div>
            {pickKey && (
              <div className="mt-2.5 flex gap-2">
                <button type="button" onClick={() => enter(pickKey)} className="flex-1 py-2 rounded-xl bg-gradient-to-r from-violet-600 to-fuchsia-600 text-white text-xs font-black cursor-pointer hover:brightness-110">
                  ▶ 들어가기
                </button>
                <button type="button" onClick={() => setPickKey('')} className="px-3 py-2 rounded-xl bg-slate-800 border border-slate-700 text-slate-300 text-xs font-black cursor-pointer">
                  닫기
                </button>
              </div>
            )}
          </div>
        )}
        {flying && (
          <div className="absolute inset-x-0 bottom-6 z-20 flex justify-center pointer-events-none">
            <div className="px-4 py-2 rounded-full bg-violet-600/90 text-white text-xs font-black animate-pulse">🚶 {cabName(flying)?.title} 앞으로 이동 중...</div>
          </div>
        )}
      </div>

      {/* 기계 목록 (작은 화면 · 빠른 이동용) */}
      <div className="p-3 border-t border-slate-800 grid grid-cols-3 sm:grid-cols-6 gap-1.5">
        {cabinets.map((c) => {
          const v = info.byKey[c.key];
          return (
            <button
              key={c.key}
              type="button"
              onClick={() => setPickKey(c.key)}
              onMouseEnter={() => setHoverKey(c.key)}
              className={`text-left px-2 py-1.5 rounded-xl border bg-slate-900/80 hover:bg-slate-800 cursor-pointer ${pickKey === c.key ? 'border-violet-400' : 'border-slate-700/80'}`}
            >
              <div className="text-[10px] font-black text-amber-300 flex items-center justify-between gap-1">
                <span>{c.number}</span>
                <span className={`w-2 h-2 rounded-full ${v?.status === 'busy' ? 'bg-orange-400 animate-pulse' : v?.status === 'free' ? 'bg-emerald-400' : 'bg-slate-600'}`} />
              </div>
              <div className="text-[11px] font-bold text-slate-200 truncate">{c.title}</div>
              <div className="text-[10px] text-slate-500 truncate">{v?.player ? `🕹️ ${v.player}` : v?.queue.length ? `⏳ ${v.queue.length}명` : ' '}</div>
            </button>
          );
        })}
      </div>
    </div>
  );
}
