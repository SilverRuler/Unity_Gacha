/**
 * 🏛️ 3D 오락실 로비
 *  - 가챠판 17대 + 메달 푸셔가 늘어선 Unity 오락실. 누가 어느 기계를 하는지 아바타로, 예약 대기는 줄 선 모습으로 보여준다.
 *  - 기계를 누르면 정보 카드 → [들어가기] 를 누르면 카메라가 기계 앞으로 날아가고 그 기계 화면으로 전환된다.
 *  - 12-03: 방향키(터치·키보드)로 내 캐릭터 이동, 다른 사람 위치 실시간 표시, 로비 채팅(말풍선).
 *  - 12-03 시즌2: 시스템 부스 5개(룰렛·사다리·예측·명예의 전당·모의투자). 가까이 가서 스페이스/상호작용 → 패널.
 *    기계 앞에서 스페이스 → 정보 카드, 한 번 더 → 들어가기.
 */
import { GameChatToast } from '@/components/GameChatToast';
import { NoticeBell } from './NoticeBell';
import { DailyQuestButton } from './DailyQuestModal';
import { rankIcon, type SeasonData } from './SeasonRankButton';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import AvatarDresser, { lookForUnity, setLocalLook, useLobbyLooks } from './AvatarDresser';
import { HockeyInviteBar, HockeyOverlay, HockeyPanel, useHockey } from './LobbyHockey';
import { QuizOverlay, useLobbyQuiz } from './LobbyQuiz';
import { HoopsOverlay, HoopsPanel, useHoops } from './LobbyHoops';
import { PoolOverlay, PoolPanel, usePool } from './LobbyPool';
import { CardGameModal, type CardGameKind } from './CardGames';
import { useLobbyTreasure, EmoteBar, RoomOverlay, buildRoomSpec, useLobbyBoard, type RoomCollection } from './LobbyFun';
import { startUnityLobbyEngine, LOBBY_BOOTHS, EMOTES, isBoothKey, type LobbyBoothKind, type LobbyCabinetSpec, type LobbyControl, type LobbyAvatarState } from '../unity/unityLobbyEngine';
import ArcadePanel from './ArcadePanels';
import {
  GACHA_MACHINE_COUNT,
  GACHA_SLOT_LABELS,
  getBoxRewardAmount,
  getMachineCategory,
  isGimmickSlot,
  isBigCraneSlot,
  isTurntableSlot,
  isSeesawSlot,
  isMagnetSlot,
} from '../constants/gacha';
import { PRIZE_SPECS } from '../constants/prizes';
import { MEMBERS } from '../constants/members';
import type { GachaReservationView } from '../types/gacha';

export interface LobbyViewer {
  member: string;
  machineIndex: number | null;
  playing: boolean;
  lobby: boolean;
  /** 12-07 지금 보고 있는 게임 화면 ('machine' | 'bigdoll' | 'slot' | 'medal' …) */
  view?: string | null;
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
  /** 메달 푸셔만 점검 중 (미니게임 운영 중단) */
  medalSuspended?: boolean;
  serverClockOffset: number;
  selectedMember: string;
  clientId: string;
  getAdminCreds: () => { adminId: string; adminPw: string };
  onEnter: (key: string) => void;
  /** 12-07 게임 화면 윗줄에서 마이룸·에어하키·농구슈팅을 눌러 로비로 돌아온 경우: 들어오자마자 그 부스를 연다 */
  initialBooth?: string | null;
  onInitialBoothDone?: () => void;
}

interface LobbyPos { member: string; x: number; z: number; yaw: number; at: number }
interface LobbyChatMsg { id: string; member: string; text: string; ts: number; to?: string; broadcast?: boolean }
const SAY_MS = 7000;
const kstTime = (ts: number) => {
  const d = new Date(ts + 9 * 3600_000);
  return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`;
};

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
  slot: '#ef4444',
  janken: '#3b82f6',
  pachinko: '#10b981',
  roulette: '#f43f5e',
  holdem: '#16a34a',
  darts: '#f59e0b',
  bigdoll: '#e879f9',
};

function buildCabinets(): LobbyCabinetSpec[] {
  const list: LobbyCabinetSpec[] = [];
  for (let idx = 0; idx < GACHA_MACHINE_COUNT; idx++) {
    const cat = getMachineCategory(idx);
    const kind: LobbyCabinetSpec['kind'] = isTurntableSlot(idx)
      ? 'turntable'
      : isGimmickSlot(idx) || isSeesawSlot(idx) || isMagnetSlot(idx)
      ? 'gimmick'
      : cat === 'special'
      ? 'plush'
      : (cat as LobbyCabinetSpec['kind']);
    const spec = PRIZE_SPECS[idx];
    const label = GACHA_SLOT_LABELS[idx] || `${idx + 1}번`;
    const big = isBigCraneSlot(idx); // 12-06 #18 보아 핸콕 · #19 알베도 (대형 뽑기 섹션)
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
      isNew: isSeesawSlot(idx) || isMagnetSlot(idx),
    });
  }
  // 🎰 미니게임 코너 (12-05): 통로 끝(뒷벽 쪽)을 넓혀 777·짱켄맨·파친코·메달 푸셔, B열 끝 자리에 룰렛
  //   x = LB_X0 + slot × 1.7 → slot 10 = 10.2, 11 = 11.9 (Unity CraneLobby.cs 가 홀을 그만큼 늘림)
  list.push({
    key: 'roulette',
    kind: 'roulette',
    row: 1,
    slot: 8,
    accent: KIND_ACCENT.roulette,
    number: 'MINI',
    title: '룰렛',
    sub: '가챠권 걸고 한 판!',
  });
  list.push({
    key: 'slot',
    kind: 'slot',
    row: 0,
    slot: 10,
    accent: KIND_ACCENT.slot,
    number: 'MINI',
    title: '777 슬롯머신',
    sub: '777 잭팟이면 SOL!',
  });
  list.push({
    key: 'janken',
    kind: 'janken',
    row: 0,
    slot: 11,
    accent: KIND_ACCENT.janken,
    number: 'MINI',
    title: '짱켄맨',
    sub: '가위바위보로 가챠권!',
  });
  list.push({
    key: 'pachinko',
    kind: 'pachinko',
    row: 1,
    slot: 10,
    accent: KIND_ACCENT.pachinko,
    number: 'MINI',
    title: '파친코',
    sub: '구슬로 대당첨!',
  });
  list.push({
    key: 'holdem',
    kind: 'holdem',
    row: 0,
    slot: 12,
    accent: KIND_ACCENT.holdem,
    number: 'MINI',
    title: '얼티밋 홀덤',
    sub: '딜러와 1:1 포커!',
  });
  list.push({
    key: 'darts',
    kind: 'darts',
    row: 0,
    slot: 13,
    accent: KIND_ACCENT.darts,
    number: 'MINI',
    title: '다트',
    sub: '3발 합계로 가챠권!',
  });
  // 🧸 12-06 란기쿠 인형(대형) — 인형 뽑기 섹션 (10.00초 맞추기)
  list.push({
    key: 'bigdoll',
    kind: 'bigdoll',
    row: 1,
    slot: 9,
    accent: KIND_ACCENT.bigdoll,
    number: 'BIG',
    title: '란기쿠 인형(도어락)',
    sub: '9.95~10.05초면 0.0008 SOL',
    img: '/assets/rangiku_bigdoll.png',
  });
  // 🩱 12-06 레제 수영복 피규어(대형) — 란기쿠 옆 (같은 10.00초 기계, 숫자 속도는 란기쿠보다 빠름)
  list.push({
    key: 'bigreze',
    kind: 'bigdoll',
    row: 1,
    slot: 10,
    accent: '#818cf8',
    number: 'BIG',
    title: '레제 수영복 인형(도어락)',
    sub: '9.95~10.05초면 0.0008 SOL',
    img: '/assets/reze_bigdoll.png',
  });
  list.push({
    key: 'medal',
    kind: 'medal',
    row: 1,
    slot: 11,
    accent: KIND_ACCENT.medal,
    number: '#18',
    title: '메달 푸셔',
    sub: '캡슐을 떨어뜨리면 SOL!',
    img: '/assets/pokemon_pusher.png',
  });
  return list;
}

/** 🏆 12-07 시즌 랭킹 (상품 획득 수) — 1분마다 */
function useSeasonRanking(): SeasonData | null {
  const [d, setD] = useState<SeasonData | null>(null);
  useEffect(() => {
    let alive = true;
    const load = () =>
      fetch(`/api/arcade/season?_t=${Date.now()}`, { cache: 'no-store' })
        .then((r) => r.json())
        .then((j) => alive && j?.success && setD({ season: j.season, startAt: j.startAt, ranking: j.ranking || [] }))
        .catch(() => {});
    load();
    const t = setInterval(load, 60_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, []);
  return d;
}

/** 🆕 신규 기계 표시 */
const MY_POS_KEY = (m: string) => `aial_lobby_pos:${m}`;
function loadMyLobbyPos(member: string): { member: string; x: number; z: number; yaw: number } | null {
  if (!member) return null;
  try {
    const v = JSON.parse(localStorage.getItem(MY_POS_KEY(member)) || 'null');
    if (v && Number.isFinite(v.x) && Number.isFinite(v.z)) return { member, x: v.x, z: v.z, yaw: Number(v.yaw) || 0 };
  } catch {
    /* 없음 */
  }
  return null;
}
let posSaveTimer: ReturnType<typeof setTimeout> | null = null;
let posSavePending: { member: string; x: number; z: number; yaw: number } | null = null;
function writeMyLobbyPos() {
  posSaveTimer = null;
  const v = posSavePending;
  posSavePending = null;
  if (!v) return;
  try {
    localStorage.setItem(MY_POS_KEY(v.member), JSON.stringify({ x: Math.round(v.x * 100) / 100, z: Math.round(v.z * 100) / 100, yaw: Math.round(v.yaw) }));
  } catch {
    /* 저장 불가 */
  }
}
/** 0.3초에 한 번 · 마지막 값은 반드시 저장 (멈춘 자리) */
function saveMyLobbyPos(member: string, p: { x: number; z: number; yaw: number }) {
  posSavePending = { member, x: p.x, z: p.z, yaw: p.yaw };
  if (!posSaveTimer) posSaveTimer = setTimeout(writeMyLobbyPos, 300);
}
if (typeof window !== 'undefined') window.addEventListener('pagehide', writeMyLobbyPos);

function NewBadge() {
  return <span className="ml-1 inline-block align-middle px-1 rounded bg-rose-500 text-white text-[8px] font-black leading-[13px] animate-pulse">NEW</span>;
}

// 🗂️ 게임판 카테고리 (12-05): 18칸을 한 번에 늘어놓지 않고 종류 6개 → 누르면 그 종류의 기계 목록
const BIG_CRANE_KEYS = ['17', '18']; // 12-06 #18 보아 핸콕 · #19 알베도
const CAB_GROUPS: { key: string; icon: string; title: string; kinds: LobbyCabinetSpec['kind'][]; keys?: string[]; exclude?: string[] }[] = [
  { key: 'figure', icon: '🗿', title: '피규어 뽑기', kinds: ['figure'] },
  { key: 'plush', icon: '🧸', title: '인형 뽑기', kinds: ['plush'], exclude: BIG_CRANE_KEYS },
  // 12-06: 대형 뽑기 = 도어락 2대(란기쿠 · 레제) + 대형 인형 크레인 2대(#18 보아 핸콕 · #19 알베도)
  { key: 'big', icon: '🎁', title: '대형 뽑기', kinds: ['bigdoll'], keys: BIG_CRANE_KEYS },
  { key: 'pusher', icon: '🪝', title: '밀판 뽑기', kinds: ['pusher'] },
  { key: 'capsule', icon: '💊', title: '캡슐토이 가챠', kinds: ['capsule'] },
  { key: 'special', icon: '🌀', title: '특수 크레인', kinds: ['turntable', 'gimmick'] },
  // 12-06: 메달 푸셔는 🎰 미니게임 안으로 (NAV_MINIGAMES)
];
const inGroup = (g: (typeof CAB_GROUPS)[number], c: LobbyCabinetSpec) => (g.kinds.includes(c.kind) || !!g.keys?.includes(c.key)) && !g.exclude?.includes(c.key);

function CabinetGroupPicker({
  cabinets,
  activeKey,
  statusOf,
  onSingle,
  renderCabinet,
  onMinigame,
  minigameLocked = false,
}: {
  cabinets: LobbyCabinetSpec[];
  activeKey?: string;
  statusOf: (key: string) => string | undefined;
  /** 기계가 하나뿐인 종류(캡슐토이·메달 푸셔)는 누르면 바로 선택 */
  onSingle: (key: string) => void;
  renderCabinet: (c: LobbyCabinetSpec) => ReactNode;
  /** 🎰 미니게임 종류(777·짱켄맨·파친코·룰렛) 선택 (12-05) */
  onMinigame: (key: string) => void;
  minigameLocked?: boolean;
}) {
  const [open, setOpen] = useState<string | null>(null);
  const miniOpen = open === 'minigame';
  const miniActive = !!activeKey && NAV_MINIGAMES.some((g) => g.key === activeKey);
  const groups = CAB_GROUPS.map((g) => ({ ...g, items: cabinets.filter((c) => inGroup(g, c)) })).filter((g) => g.items.length);
  const cur = groups.find((g) => g.key === open);
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-3 sm:grid-cols-7 gap-1.5">
        {groups.map((g) => {
          const busy = g.items.filter((c) => statusOf(c.key) === 'busy').length;
          const hasActive = !!activeKey && g.items.some((c) => c.key === activeKey);
          const isOpen = open === g.key;
          return (
            <button
              key={g.key}
              type="button"
              onClick={() => (g.items.length === 1 ? (setOpen(null), onSingle(g.items[0].key)) : setOpen(isOpen ? null : g.key))}
              className={`px-2 py-2 rounded-xl border text-left cursor-pointer transition-colors ${
                isOpen ? 'border-violet-400 bg-violet-600/25 ring-1 ring-violet-400/60' : hasActive ? 'border-violet-400/60 bg-slate-900/80' : 'border-slate-700/80 bg-slate-900/80 hover:bg-slate-800'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[12px] font-black text-white truncate">{g.icon} {g.title}</span>
                {busy > 0 && <span className="w-2 h-2 rounded-full bg-orange-400 animate-pulse shrink-0" />}
              </div>
              {/* 12-06: NEW 는 제목 대신 'N대' 오른쪽에 (모바일에서 제목이 잘려 안 보이던 문제) */}
              <div className="flex items-center gap-0.5 text-[10px] text-slate-400 min-w-0">
                <span className="truncate">
                  {g.items.length > 1 ? `${g.items.length}대 ${isOpen ? '▲' : '▼'}` : '바로 입장'}
                  {busy > 0 ? ` · 🕹️ ${busy}명 플레이 중` : ''}
                </span>
                {g.items.some((c) => c.isNew) && (
                  <span className="shrink-0">
                    <NewBadge />
                  </span>
                )}
              </div>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setOpen(miniOpen ? null : 'minigame')}
          className={`px-2 py-2 rounded-xl border text-left cursor-pointer transition-colors ${
            miniOpen ? 'border-violet-400 bg-violet-600/25 ring-1 ring-violet-400/60' : miniActive ? 'border-violet-400/60 bg-slate-900/80' : 'border-slate-700/80 bg-slate-900/80 hover:bg-slate-800'
          }`}
        >
          <div className="text-[12px] font-black text-white truncate">🎰 미니게임</div>
          <div className="flex items-center gap-0.5 text-[10px] text-slate-400 min-w-0">
            <span className="truncate">{NAV_MINIGAMES.length}종 {miniOpen ? '▲' : '▼'}</span>
            {NAV_MINIGAMES.some((g) => g.isNew) && (
              <span className="shrink-0">
                <NewBadge />
              </span>
            )}
          </div>
        </button>
      </div>
      {miniOpen && (
        <div className="rounded-xl border border-violet-500/30 bg-slate-950/60 p-2">
          <div className="text-[11px] font-black text-violet-200 mb-1.5">🎰 미니게임 · 게임을 골라 주세요</div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            {NAV_MINIGAMES.map((g) => {
              const active = activeKey === g.key;
              return (
                <button
                  key={g.key}
                  type="button"
                  disabled={minigameLocked && !active}
                  onClick={() => onMinigame(g.key)}
                  className={`px-2 py-2 rounded-xl border text-left text-[12px] font-black text-white cursor-pointer hover:brightness-125 disabled:opacity-40 disabled:cursor-not-allowed ${active ? 'ring-2 ring-amber-300' : ''}`}
                  style={{ borderColor: `${g.accent}99`, background: `${g.accent}${active ? '44' : '1a'}` }}
                >
                  {g.icon} {g.title}
                  {g.isNew && <NewBadge />}
                </button>
              );
            })}
          </div>
        </div>
      )}
      {cur && (
        <div className="rounded-xl border border-violet-500/30 bg-slate-950/60 p-2">
          <div className="text-[11px] font-black text-violet-200 mb-1.5">{cur.icon} {cur.title} · 기계를 골라 주세요</div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">{cur.items.map((c) => renderCabinet(c))}</div>
        </div>
      )}
    </div>
  );
}

// 모바일 게임판 목록 접힘 상태 — 로비와 게임 화면 위 메뉴가 함께 쓴다.
// 사용자가 직접 펼치기 전까지는 접힌 채로 두고, 새로고침(새 접속)하면 다시 접힘.
let mobileGridOpenShared = false;

export default function ArcadeLobby({ machines, reservations, viewers, suspendedMachines, allSuspended, medalSuspended = false, serverClockOffset, selectedMember, clientId, getAdminCreds, onEnter, initialBooth = null, onInitialBoothDone }: Props) {
  const [showOnline, setShowOnline] = useState(false);
  const mountRef = useRef<HTMLDivElement | null>(null);
  const ctrlRef = useRef<LobbyControl | null>(null);
  const cabinets = useMemo(buildCabinets, []);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [hoverKey, setHoverKey] = useState('');
  const [pickKey, setPickKey] = useState('');
  const [gridOpen, setGridOpenRaw] = useState(() => mobileGridOpenShared);
  const setGridOpen = (f: (v: boolean) => boolean) =>
    setGridOpenRaw((v) => {
      const n = f(v);
      mobileGridOpenShared = n;
      return n;
    });
  const [flying, setFlying] = useState('');
  const [medalLock, setMedalLock] = useState<string | null>(null);
  // 실시간 위치 · 채팅
  const [positions, setPositions] = useState<LobbyPos[]>([]);
  const [chat, setChat] = useState<LobbyChatMsg[]>([]);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatText, setChatText] = useState('');
  const [chatErr, setChatErr] = useState('');
  const [unread, setUnread] = useState(0);
  const [notice, setNotice] = useState('');
  // 💬 12-05: 게임 중인 사람 앞에서 스페이스 → 그 사람에게 말 걸기 (그 사람 게임 화면 왼쪽 위에 뜸)
  const [talkTo, setTalkTo] = useState('');
  const chatSinceRef = useRef(0);
  const emoteSeenRef = useRef<Set<string> | null>(null);
  const chatIdsRef = useRef(new Set<string>());
  const chatOpenRef = useRef(false);
  chatOpenRef.current = chatOpen;
  const chatListRef = useRef<HTMLDivElement | null>(null);
  const chatInputRef = useRef<HTMLInputElement | null>(null);
  const histListRef = useRef<HTMLDivElement | null>(null);
  const [isDesktop, setIsDesktop] = useState(() => typeof window !== 'undefined' && window.matchMedia('(min-width: 640px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 640px)');
    const on = () => setIsDesktop(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  /** 입력칸 포커스 — 화면이 입력칸 쪽으로 스크롤되지 않게 */
  const focusChat = () => chatInputRef.current?.focus({ preventScroll: true });
  // ── 부스 패널 · 근처 대상 · 칭호 ──
  const [panel, setPanel] = useState<LobbyBoothKind | null>(null);
  const [cardGame, setCardGame] = useState<CardGameKind | null>(null);
  const panelRef = useRef(panel);
  panelRef.current = panel;
  const [nearKey, setNearKey] = useState('');
  const nearRef = useRef(nearKey);
  nearRef.current = nearKey;
  const pickRef = useRef('');
  const [titles, setTitles] = useState<Record<string, string>>({});
  const looks = useLobbyLooks();
  const [dressOpen, setDressOpen] = useState(false);
  // 🏠 12-05 마이룸
  // 12-06: 이 기기에 저장된 내 로비 위치 (처음 스폰할 때 한 번만 사용 — 서버 위치는 30초면 사라지고, 로비를 다시 열 때 늦게 도착함)
  const savedMyPos = useRef<{ member: string; x: number; z: number; yaw: number } | null>(null);
  if (savedMyPos.current?.member !== selectedMember) savedMyPos.current = loadMyLobbyPos(selectedMember);
  const [room, setRoom] = useState<{ owner: string; collection: RoomCollection; trophies: number } | null>(null);
  const roomRef = useRef(room);
  roomRef.current = room;
  const [roomInfo, setRoomInfo] = useState<{ visitors: { member: string; at: number }[]; likes: number; liked: boolean } | null>(null);
  const [roomPick, setRoomPick] = useState('');
  const [roomPicker, setRoomPicker] = useState(false);
  const [hockeyPanel, setHockeyPanel] = useState(false);
  const [hoopsPanel, setHoopsPanel] = useState(false);
  const [poolPanel, setPoolPanel] = useState(false);
  const poolEvtRef = useRef<(t: string, d: any) => void>(() => {});
  const poolActiveRef = useRef(false);
  const hoopsEvtRef = useRef<(t: string, d: any) => void>(() => {});
  const hoopsActiveRef = useRef(false);
  const flickRef = useRef<{ x: number; y: number; t: number } | null>(null);
  const hockeyActiveRef = useRef(false);
  const loadTitles = useCallback(async () => {
    try {
      const r = await fetch(`/api/arcade/profile?titles=1&_t=${Date.now()}`, { cache: 'no-store' });
      const d = await r.json();
      if (d?.success && d.titles) setTitles(d.titles);
    } catch {
      /* 다음에 */
    }
  }, []);
  useEffect(() => {
    loadTitles();
    const t = setInterval(loadTitles, 60_000);
    return () => clearInterval(t);
  }, [loadTitles]);
  const openRoomRef = useRef<(owner: string) => void>(() => {});
  const hockeyEvtRef = useRef<(t: string, d: any) => void>(() => {});
  const openBooth = useCallback((key: string) => {
    const b = LOBBY_BOOTHS.find((x) => x.key === key);
    if (!b) return;
    held.current.clear();
    ctrlRef.current?.move(0, 0);
    setPickKey('');
    if (b.kind === 'hockey') {
      setHockeyPanel(true);
      return;
    }
    if (b.kind === 'hoops') {
      setHoopsPanel(true);
      return;
    }
    if (b.kind === 'pool') {
      setPoolPanel(true);
      return;
    }
    if (b.kind === 'room') {
      if (meRef.current) openRoomRef.current(meRef.current);
      else setRoomPicker(true);
      return;
    }
    setPanel(b.kind);
  }, []);
  // 12-07: 게임 화면에서 마이룸·에어하키·농구슈팅 버튼으로 돌아온 경우 — 로비(Unity)가 준비되면 바로 연다
  const initialBoothDoneRef = useRef(onInitialBoothDone);
  initialBoothDoneRef.current = onInitialBoothDone;
  useEffect(() => {
    if (!initialBooth) return;
    let tries = 0;
    const t = setInterval(() => {
      tries += 1;
      if (!ctrlRef.current && tries < 40) return;
      clearInterval(t);
      openBooth(initialBooth);
      initialBoothDoneRef.current?.();
    }, 150);
    return () => clearInterval(t);
  }, [initialBooth, openBooth]);
  const interact = useCallback(() => {
    const k = nearRef.current;
    if (roomRef.current || hockeyActiveRef.current || hoopsActiveRef.current) return;
    if (!meRef.current) {
      setNotice('위에서 멤버를 선택하면 내 캐릭터로 상호작용할 수 있어요.');
      return;
    }
    if (!k) {
      setNotice('기계나 부스 앞으로 가까이 가서 스페이스를 눌러보세요!');
      return;
    }
    ctrlRef.current?.faceNear();
    if (isBoothKey(k)) {
      openBooth(k);
      return;
    }
    // 기계: 첫 번째 = 정보 카드, 카드가 떠 있으면 = 들어가기
    if (pickRef.current === k) enterRef.current(k);
    else {
      setPickKey(k);
      // 다른 사람이 게임 중인 기계 앞이면 → 그 사람에게 말 걸기 (채팅창이 열리고, 보내면 그 사람 게임 화면에 뜬다)
      const pl = infoRef.current.byKey[k]?.player;
      if (pl && pl !== meRef.current) {
        held.current.clear();
        ctrlRef.current?.move(0, 0);
        setTalkTo(pl);
        setChatOpen(true);
        setTimeout(() => chatInputRef.current?.focus({ preventScroll: true }), 40);
      }
    }
  }, [openBooth]);
  const interactRef = useRef(interact);
  interactRef.current = interact;
  const meRef = useRef(selectedMember);
  meRef.current = selectedMember;
  const credsRef = useRef(getAdminCreds);
  credsRef.current = getAdminCreds;
  const postLobby = useCallback(async (body: Record<string, unknown>, url = '/api/gacha/lobby') => {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...body, member: meRef.current, cid: clientId, ...credsRef.current() }),
    });
    return { ok: r.ok, data: await r.json().catch(() => ({})) };
  }, [clientId]);
  // 내 위치 전송 (최대 4회/초, 마지막 값만)
  const movePending = useRef<{ x: number; z: number; yaw: number } | null>(null);
  const moveBusy = useRef(false);
  const flushMove = useCallback(async () => {
    if (moveBusy.current || !movePending.current || !meRef.current) return;
    const p = movePending.current;
    movePending.current = null;
    moveBusy.current = true;
    try {
      await postLobby({ action: 'move', ...p });
    } catch {
      /* 다음에 */
    }
    setTimeout(() => {
      moveBusy.current = false;
      flushMove();
    }, 250);
  }, [postLobby]);
  const onMeRef = useRef((p: { x: number; z: number; yaw: number }) => {
    movePending.current = p;
    flushMove();
  });
  const treasureRef = useRef<(p: { x: number; z: number }) => void>(() => {});
  onMeRef.current = (p) => {
    movePending.current = p;
    flushMove();
    treasureRef.current(p);
    // 12-06: 내 마지막 로비 위치를 이 기기에 저장 — 게임에서 [로비로 나가기]·다시 접속했을 때 그 자리에서 시작
    //  (마이룸·하키·농구 중엔 다른 공간이라 저장하지 않음)
    if (meRef.current && !inOtherSpaceRef.current) saveMyLobbyPos(meRef.current, p);
  };
  const inOtherSpaceRef = useRef(false);
  const enterRef = useRef<(key: string) => void>(() => {});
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
      onHover: (k) => {
        if (k.startsWith('room|')) setRoomPick(k.slice(5));
        else setHoverKey(roomRef.current ? '' : k);
      },
      onPick: (k) => (k.startsWith('room|') ? setRoomPick(k.slice(5)) : roomRef.current ? undefined : isBoothKey(k) ? openBooth(k) : setPickKey(k)),
      onNear: (k) => setNearKey(k),
      onArrive: (k) => onEnterRef.current(k),
      onError: (m) => setError(m),
      onMe: (p) => onMeRef.current(p),
      onHockey: (t, d) => hockeyEvtRef.current(t, d),
      onHoops: (t, d) => hoopsEvtRef.current(t, d),
      onPool: (t, d) => poolEvtRef.current(t, d),
    });
    control.setMe(meRef.current);
    ctrlRef.current = control;
    (window as any).__aialLobby = control; // 베타 디버그용 (콘솔에서 상태 주입)
    return () => {
      ctrlRef.current = null;
      dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cabinets]);

  useEffect(() => {
    ctrlRef.current?.setMe(selectedMember);
    movePending.current = null;
  }, [selectedMember]);

  // ── 로비 위치 · 채팅 폴링 (1초) ──
  useEffect(() => {
    let stop = false;
    let t: ReturnType<typeof setTimeout>;
    const load = async () => {
      try {
        const r = await fetch(`/api/gacha/lobby?since=${chatSinceRef.current}&_t=${Date.now()}`, { cache: 'no-store' });
        const d = await r.json();
        if (stop || !d?.success) return;
        setPositions(Array.isArray(d.positions) ? d.positions : []);
        // 12-05 감정표현: 다른 사람 것만 (내 것은 누를 때 바로 재생)
        const ems: { id: string; member: string; emote: string }[] = Array.isArray(d.emotes) ? d.emotes : [];
        const firstEm = !emoteSeenRef.current;
        if (!emoteSeenRef.current) emoteSeenRef.current = new Set();
        for (const e of ems) {
          if (emoteSeenRef.current.has(e.id)) continue;
          emoteSeenRef.current.add(e.id);
          if (!firstEm && e.member !== meRef.current) ctrlRef.current?.emote(e.member, e.emote);
        }
        if (emoteSeenRef.current.size > 300) emoteSeenRef.current = new Set(ems.map((e) => e.id));
        const fresh: LobbyChatMsg[] = Array.isArray(d.chat) ? d.chat : [];
        if (fresh.length) {
          const first = chatSinceRef.current === 0;
          chatSinceRef.current = Math.max(chatSinceRef.current, ...fresh.map((c) => c.ts));
          const known = chatIdsRef.current;
          const added = fresh.filter((c) => !known.has(c.id));
          added.forEach((c) => known.add(c.id));
          if (added.length) setChat((prev) => [...prev, ...added].slice(-80));
          if (!first && !chatOpenRef.current) setUnread((u) => u + added.filter((c) => c.member !== meRef.current).length);
        }
      } catch {
        /* 다음에 */
      } finally {
        if (!stop) t = setTimeout(load, document.hidden ? 4000 : 1000);
      }
    };
    load();
    return () => {
      stop = true;
      clearTimeout(t);
    };
  }, []);

  useEffect(() => {
    for (const el of [chatListRef.current, histListRef.current]) if (el) el.scrollTop = el.scrollHeight;
    if (chatOpen) setUnread(0);
  }, [chatOpen, chat.length, isDesktop]);
  // 채팅을 열면 입력칸에 바로 포커스 (모바일은 키보드가 바로 올라옴)
  useEffect(() => {
    if (!chatOpen || !meRef.current) return;
    const t = setTimeout(() => chatInputRef.current?.focus({ preventScroll: true }), 30);
    return () => clearTimeout(t);
  }, [chatOpen]);

  // ── 12-05 감정표현 ──
  const doEmote = useCallback((k: string) => {
    const me = meRef.current;
    if (!me) {
      setNotice('위에서 멤버를 선택하면 감정표현을 할 수 있어요.');
      return;
    }
    if (roomRef.current && roomRef.current.owner !== me) {
      setNotice('감정표현은 로비나 내 방에서 할 수 있어요.');
      return;
    }
    ctrlRef.current?.emote(me, k);
    postLobby({ action: 'emote', emote: k })
      .then(({ data }) => data?.emote?.id && emoteSeenRef.current?.add(data.emote.id))
      .catch(() => {});
  }, [postLobby]);
  const emoteRef = useRef(doEmote);
  emoteRef.current = doEmote;

  // ── 12-05 🏠 마이룸 ──
  const loadRoomInfo = useCallback(async (owner: string) => {
    try {
      const r = await fetch(`/api/arcade/room?owner=${encodeURIComponent(owner)}&viewer=${encodeURIComponent(meRef.current || '')}&_t=${Date.now()}`, { cache: 'no-store' });
      const d = await r.json();
      if (d?.success) setRoomInfo({ visitors: d.visitors || [], likes: d.likes || 0, liked: Boolean(d.liked) });
    } catch {
      /* 다음에 */
    }
  }, []);
  const looksRef = useRef(looks);
  looksRef.current = looks;
  const titlesRef = useRef(titles);
  titlesRef.current = titles;
  const openRoom = useCallback(async (owner: string) => {
    setRoomPicker(false);
    held.current.clear();
    ctrlRef.current?.move(0, 0);
    setPickKey('');
    setNotice(`🏠 ${owner}의 방으로 가는 중…`);
    try {
      const { spec, collection, trophies } = await buildRoomSpec(owner, memberColor(owner), looksRef.current[owner], titlesRef.current[owner]);
      ctrlRef.current?.enterRoom(spec);
      setRoom({ owner, collection, trophies });
      setRoomPick('');
      setRoomInfo(null);
      setNotice('');
      if (meRef.current && meRef.current !== owner) postLobby({ action: 'visit', owner }, '/api/arcade/room').then(() => loadRoomInfo(owner)).catch(() => {});
      else loadRoomInfo(owner);
    } catch (e: any) {
      setNotice(e?.message || '방을 불러오지 못했어요.');
    }
  }, [loadRoomInfo, postLobby]);
  openRoomRef.current = openRoom;
  const exitRoom = useCallback(() => {
    ctrlRef.current?.exitRoom();
    setRoom(null);
    setRoomPick('');
  }, []);
  const likeRoom = useCallback(async () => {
    const r = roomRef.current;
    if (!r) return;
    const { data } = await postLobby({ action: 'like', owner: r.owner }, '/api/arcade/room');
    if (data?.success) setRoomInfo((i) => ({ visitors: i?.visitors || [], likes: data.likes ?? (i?.likes || 0), liked: true }));
    else setNotice(data?.message || '좋아요를 누르지 못했어요.');
  }, [postLobby]);

  const sendChat = async () => {
    const text = chatText.trim();
    if (!text) return;
    if (!selectedMember) {
      setChatErr('위에서 멤버를 먼저 선택하세요.');
      return;
    }
    setChatErr('');
    try {
      const { ok, data } = await postLobby({ action: 'chat', text, ...(talkTo && !text.startsWith('/전체') ? { to: talkTo } : {}) });
      if (!ok || !data?.success) {
        setChatErr(data?.message || '전송에 실패했어요.');
        return;
      }
      setChatText('');
      const m = data.message as LobbyChatMsg;
      chatSinceRef.current = Math.max(chatSinceRef.current, m.ts);
      if (!chatIdsRef.current.has(m.id)) {
        chatIdsRef.current.add(m.id);
        setChat((prev) => [...prev, m].slice(-80));
      }
    } catch {
      setChatErr('전송에 실패했어요.');
    }
  };

  // ── 방향키 (터치 버튼 + 키보드 방향키/WASD) ──
  const held = useRef(new Set<string>());
  // 12-05 달리기: Shift 누르는 동안 / 달리기 버튼(켜기·끄기)
  const shiftRef = useRef(false);
  const [runOn, setRunOn] = useState(false);
  const runOnRef = useRef(runOn);
  runOnRef.current = runOn;
  const runPressRef = useRef<{ t: number; was: boolean } | null>(null);
  const [shiftHeld, setShiftHeld] = useState(false);
  // 🕹️ 12-07 모바일 아날로그 스틱: 기울인 방향·세기(0~1)를 그대로 보낸다 (조금만 밀면 천천히 걷기)
  const stickRef = useRef<{ x: number; y: number } | null>(null);
  const [stickKnob, setStickKnob] = useState<{ x: number; y: number } | null>(null);
  const [isTouch] = useState(() => typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches);
  // 12-07: 스틱 조작 중에는 페이지 스크롤 막기 (아래로 끌면 화면이 내려가던 문제)
  const stickActive = !!stickKnob;
  useEffect(() => {
    if (!stickActive) return;
    const block = (ev: TouchEvent) => ev.preventDefault();
    document.addEventListener('touchmove', block, { passive: false });
    const html = document.documentElement, body = document.body;
    const prev = [html.style.overscrollBehavior, body.style.overscrollBehavior, body.style.overflow];
    html.style.overscrollBehavior = 'none';
    body.style.overscrollBehavior = 'none';
    body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('touchmove', block);
      [html.style.overscrollBehavior, body.style.overscrollBehavior, body.style.overflow] = prev;
    };
  }, [stickActive]);
  const pushMove = useCallback(() => {
    const st = stickRef.current;
    if (st) {
      ctrlRef.current?.move(st.x, st.y, shiftRef.current || runOnRef.current);
      return;
    }
    const h = held.current;
    const x = (h.has('right') ? 1 : 0) - (h.has('left') ? 1 : 0);
    const y = (h.has('up') ? 1 : 0) - (h.has('down') ? 1 : 0);
    const n = Math.hypot(x, y) || 1;
    ctrlRef.current?.move(x / n, y / n, shiftRef.current || runOnRef.current);
  }, []);
  useEffect(() => {
    pushMove();
  }, [runOn, pushMove]);
  const press = useCallback((dir: string, on: boolean) => {
    if (on && (roomRef.current || hockeyActiveRef.current || hoopsActiveRef.current)) return;
    if (on && !meRef.current) {
      setNotice('위에서 멤버를 선택하면 내 캐릭터를 움직일 수 있어요.');
      return;
    }
    if (on) held.current.add(dir);
    else held.current.delete(dir);
    pushMove();
  }, [pushMove]);
  useEffect(() => {
    const KEY: Record<string, string> = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right', w: 'up', s: 'down', a: 'left', d: 'right', W: 'up', S: 'down', A: 'left', D: 'right' };
    const typing = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable);
    };
    const down = (e: KeyboardEvent) => {
      if (e.key === 'Shift') {
        if (!shiftRef.current && !typing(e)) {
          shiftRef.current = true;
          setShiftHeld(true);
          pushMove();
        }
        return;
      }
      // 🦘 12-08: Ctrl = 점프
      if (e.key === 'Control') {
        if (!e.repeat && !typing(e) && !panelRef.current && meRef.current) {
          e.preventDefault();
          ctrlRef.current?.jump();
        }
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (panelRef.current) return; // 부스 패널이 열려 있으면 로비 조작 안 함 (Esc 는 패널이 처리)
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (!typing(e) && tag !== 'BUTTON' && tag !== 'SELECT' && tag !== 'A') {
        // 엔터 = 채팅 열고 바로 입력, 스페이스 = 상호작용
        if (e.key === 'Enter') {
          e.preventDefault();
          if (!chatOpenRef.current) setChatOpen(true);
          else chatInputRef.current?.focus({ preventScroll: true });
          return;
        }
        if (e.key === ' ' && !e.repeat) {
          e.preventDefault();
          interactRef.current();
          return;
        }
        // 1~6 = 감정표현
        if (/^[1-6]$/.test(e.key) && !e.repeat) {
          e.preventDefault();
          emoteRef.current(EMOTES[Number(e.key) - 1].k);
          return;
        }
        // - 축소 · = 확대 (오른쪽 위 －/＋ 버튼과 같음, 누르고 있으면 계속)
        if (e.key === '-' || e.key === '_' || e.code === 'NumpadSubtract') {
          e.preventDefault();
          ctrlRef.current?.cam(0, 0, 1.25, 0, 0);
          return;
        }
        if (e.key === '=' || e.key === '+' || e.code === 'NumpadAdd') {
          e.preventDefault();
          ctrlRef.current?.cam(0, 0, 0.8, 0, 0);
          return;
        }
      }
      if (e.key === ' ' && !typing(e) && tag !== 'BUTTON') e.preventDefault();
      const dir = KEY[e.key];
      if (!dir || typing(e)) return;
      if (!meRef.current) return;
      e.preventDefault();
      if (!held.current.has(dir)) press(dir, true);
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === 'Shift' && shiftRef.current) {
        shiftRef.current = false;
        setShiftHeld(false);
        pushMove();
        return;
      }
      const dir = KEY[e.key];
      if (dir && held.current.has(dir)) press(dir, false);
    };
    const blur = () => {
      held.current.clear();
      shiftRef.current = false;
      setShiftHeld(false);
      pushMove();
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
      held.current.clear();
    };
  }, [press, pushMove]);
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(''), 2600);
    return () => clearTimeout(t);
  }, [notice]);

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
  const season = useSeasonRanking();
  const lastPlayRef = useRef(new Map<string, { key: string; at: number }>());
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
    byKey.medal = { status: allSuspended || medalSuspended ? 'off' : medalLock ? 'busy' : 'free', player: medalLock, queue: [], watchers: [] };
    for (const k of ['slot', 'janken', 'pachinko', 'roulette', 'holdem', 'darts', 'bigdoll', 'bigreze']) byKey[k] = { status: allSuspended ? 'off' : 'free', player: null, queue: [], watchers: [] };

    const placed = new Map<string, LobbyAvatarState>();
    for (const [key, v] of Object.entries(byKey)) {
      if (v.player && !placed.has(v.player)) placed.set(v.player, { name: v.player, color: memberColor(v.player), spot: 'play', key });
    }
    // 12-07: 미니게임(란기쿠·777·메달 등)을 하고 있는 사람은 그 게임 앞에 가만히 서 있게 (예전엔 마지막에 고른 기계의 관전 자리를 오갔다)
    const sortedViewers = [...viewers].filter((v) => v.member).sort((a, b) => a.member.localeCompare(b.member, 'ko'));
    for (const vw of sortedViewers) {
      // 12-07: 내 캐릭터는 제외 — 로비로 막 돌아온 몇 초 동안 접속 정보가 아직 '게임 중'이라 입구로 튀던 문제 (내 자리는 저장된 위치)
      if (vw.member === selectedMember || vw.lobby || placed.has(vw.member) || !vw.view || vw.view === 'machine') continue;
      const v = byKey[vw.view];
      if (!v) continue;
      if (!v.player) v.player = vw.member;
      placed.set(vw.member, { name: vw.member, color: memberColor(vw.member), spot: v.player === vw.member ? 'play' : 'watch', key: vw.view, n: v.player === vw.member ? undefined : v.watchers.push(vw.member) - 1 });
    }
    // 연속 가챠 사이 잠깐 잠금이 풀리는 순간에도 기계 앞 자리를 유지 (10초)
    for (const [name, st] of lastPlayRef.current) {
      if (now - st.at > 10_000) { lastPlayRef.current.delete(name); continue; }
      const vw = sortedViewers.find((x) => x.member === name);
      if (name === selectedMember || placed.has(name) || !vw || vw.lobby || String(vw.machineIndex) !== st.key) continue;
      const v = byKey[st.key];
      if (!v || (v.player && v.player !== name)) continue;
      placed.set(name, { name, color: memberColor(name), spot: 'play', key: st.key });
    }
    for (const a of placed.values()) if (a.spot === 'play' && a.key && /^\d+$/.test(a.key)) lastPlayRef.current.set(a.name, { key: a.key, at: now });
    for (const [key, v] of Object.entries(byKey)) {
      v.queue.forEach((name, n) => {
        if (!placed.has(name)) placed.set(name, { name, color: memberColor(name), spot: 'queue', key, n });
      });
    }
    // 방향키로 돌아다니는 사람 (로비에 있는 사람만)
    const posBy = new Map(positions.map((p) => [p.member, p]));
    const inMachine = new Set(viewers.filter((v) => !v.lobby && v.machineIndex !== null && v.machineIndex >= 0).map((v) => v.member));
    if (selectedMember && !placed.has(selectedMember)) {
      const p = savedMyPos.current?.member === selectedMember ? savedMyPos.current : posBy.get(selectedMember);
      placed.set(selectedMember, { name: selectedMember, color: memberColor(selectedMember), spot: 'me', x: p?.x, z: p?.z, yaw: p?.yaw });
    }
    for (const p of positions) {
      if (placed.has(p.member) || inMachine.has(p.member)) continue;
      placed.set(p.member, { name: p.member, color: memberColor(p.member), spot: 'free', x: p.x, z: p.z, yaw: p.yaw });
    }
    for (const vw of sortedViewers) {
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
    // 말풍선: 최근 7초 안에 한 마지막 말
    const sayBy = new Map<string, LobbyChatMsg>();
    for (const c of chat) if (now - c.ts < SAY_MS) sayBy.set(c.member, c);
    for (const a of placed.values()) {
      if (titles[a.name]) a.title = titles[a.name];
      const tg = (looks[a.name] as any)?.tag;
      if (typeof tg === 'string' && tg !== 'none') a.tagStyle = tg; // 12-07 🪙 SOL 상점 이름표
      const rk = season?.ranking.find((x) => x.member === a.name);
      const ri = rk ? rankIcon(rk.rank) : '';
      if (ri) a.rankIcon = ri; // 12-07 🏆 시즌 1~3위 메달
      const lk = lookForUnity(looks[a.name]);
      if (lk) a.look = lk;
      const c = sayBy.get(a.name);
      if (c) {
        a.say = c.text;
        a.sayId = c.id;
      }
    }
    return { byKey, avatars: [...placed.values()] };
  }, [machines, reservations, viewers, suspendedMachines, allSuspended, medalSuspended, medalLock, selectedMember, positions, chat, titles, looks, season, Math.floor(now / 3000)]);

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
    if (poolActiveRef.current) {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      const [nx, ny] = norm(e);
      ctrlRef.current?.poolPointer(nx, ny, 0);
      return;
    }
    if (hoopsActiveRef.current) {
      flickRef.current = { x: e.clientX, y: e.clientY, t: Date.now() };
      return;
    }
    if (hockeyActiveRef.current) {
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
      const [nx, ny] = norm(e);
      ctrlRef.current?.hockeyInput(nx, ny);
      return;
    }
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    dragInfo.current = { moved: 0, startX: e.clientX, startY: e.clientY, pan: e.button === 2 || e.shiftKey, pinch: 0 };
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      dragInfo.current.pinch = Math.hypot(a.x - b.x, a.y - b.y);
    }
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (poolActiveRef.current) {
      if (e.buttons || e.pointerType !== 'mouse') { const [nx, ny] = norm(e); ctrlRef.current?.poolPointer(nx, ny, 1); }
      return;
    }
    if (hoopsActiveRef.current) {
      const f0 = flickRef.current;
      const h = mountRef.current?.getBoundingClientRect().height || 600;
      // 충분히 위로 튕기면 손을 떼기 전에 바로 슛 (모바일 반응성)
      if (f0 && (f0.y - e.clientY) / h > 0.16 && Date.now() - f0.t > 60) {
        ctrlRef.current?.hoopsShoot((e.clientX - f0.x) / h, (f0.y - e.clientY) / h);
        flickRef.current = null;
      }
      return;
    }
    if (hockeyActiveRef.current) {
      const [nx, ny] = norm(e);
      ctrlRef.current?.hockeyInput(nx, ny);
      return;
    }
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
      if (hoopsActiveRef.current) return;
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
    if (poolActiveRef.current) {
      const [nx, ny] = norm(e);
      ctrlRef.current?.poolPointer(nx, ny, 2);
      return;
    }
    if (hoopsActiveRef.current) {
      const f0 = flickRef.current;
      flickRef.current = null;
      const h = mountRef.current?.getBoundingClientRect().height || 600;
      if (f0 && (f0.y - e.clientY) / h > 0.04) ctrlRef.current?.hoopsShoot((e.clientX - f0.x) / h, (f0.y - e.clientY) / h);
      return;
    }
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
      if (hoopsActiveRef.current) return; // 12-08 농구 중엔 확대/축소 안 함
      ctrlRef.current?.cam(0, 0, e.deltaY > 0 ? 1.1 : 0.9, 0, 0);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  const infoRef = useRef(info);
  infoRef.current = info;
  // 말 걸던 사람에게서 멀어지거나 그 사람이 게임을 끝내면 대상 해제
  useEffect(() => {
    if (!talkTo) return;
    if (info.byKey[nearKey]?.player !== talkTo) setTalkTo('');
  }, [nearKey, info, talkTo]);
  const isAdminNow = (() => {
    const c = getAdminCreds();
    return !!(c.adminId && c.adminPw);
  })();

  const enter = useCallback((key: string) => {
    if (!key) return;
    const st = info.byKey[key]?.status;
    if (st === 'off') {
      setNotice('🛠️ 이 기기는 점검 중입니다. 다른 기기를 이용해주세요!');
      return;
    }
    setFlying(key);
    setPickKey('');
    if (ctrlRef.current) ctrlRef.current.focus(key);
    // 혹시 도착 이벤트가 안 오면 바로 전환
    fallbackRef.current = setTimeout(() => onEnterRef.current(key), 1800);
  }, [info]);
  enterRef.current = enter;
  pickRef.current = pickKey;

  const cabName = (key: string) => cabinets.find((c) => c.key === key);
  const card = pickKey || hoverKey;
  const cardSpec = card ? cabName(card) : undefined;
  const cardInfo = card ? info.byKey[card] : undefined;
  const statusText = (s?: string) => (s === 'busy' ? '플레이 중' : s === 'off' ? '점검 중' : s === 'empty' ? '상품 없음' : '비어 있음');
  const statusCls = (s?: string) =>
    s === 'busy' ? 'text-orange-300 border-orange-400/50' : s === 'off' || s === 'empty' ? 'text-slate-400 border-slate-600' : 'text-emerald-300 border-emerald-400/50';

  const onlineCount = info.avatars.length;
  const hockey = useHockey({ ctrlRef, me: selectedMember, clientId, getAdminCreds, colorOf: memberColor, notify: setNotice });
  hockeyEvtRef.current = hockey.onHockeyEvent;
  hockeyActiveRef.current = Boolean(hockey.game);
  const hoops = useHoops({ ctrlRef, me: selectedMember, clientId, getAdminCreds, notify: setNotice });
  const pool = usePool({ ctrlRef, me: selectedMember, clientId, getAdminCreds, notify: setNotice });
  inOtherSpaceRef.current = !!room || !!hockey.game || !!hoops.game || !!pool.game;
  hoopsEvtRef.current = hoops.onEvent;
  hoopsActiveRef.current = Boolean(hoops.game) || Boolean(pool.game);
  poolEvtRef.current = pool.onEvent;
  poolActiveRef.current = Boolean(pool.game);
  // 대전 수락으로 경기가 시작되면 마이룸은 닫힌다 (Unity 가 방을 치움)
  useEffect(() => {
    if (hockey.game && roomRef.current) {
      setRoom(null);
      setRoomPick('');
    }
  }, [hockey.game]);
  const { toast: boardToast } = useLobbyBoard(ctrlRef, ready, onlineCount);
  const treasure = useLobbyTreasure(ctrlRef, ready, postLobby, selectedMember);
  treasureRef.current = treasure.onMyPos;
  const quiz = useLobbyQuiz(ctrlRef, ready);
  const isAdminLobby = (() => {
    const c = getAdminCreds();
    return Boolean(c.adminId && c.adminPw);
  })();
  const startQuiz = async () => {
    const r = await fetch('/api/arcade/quiz', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'start', ...getAdminCreds() }) }).then((x) => x.json()).catch(() => null);
    if (!r?.success) setNotice(r?.message || '퀴즈를 시작하지 못했어요.');
  };
  const cancelQuiz = async () => {
    const r = await fetch('/api/arcade/quiz', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'stop', ...getAdminCreds() }) }).then((x) => x.json()).catch(() => null);
    setNotice(r?.success ? 'OX 퀴즈 개최를 취소했어요.' : '퀴즈를 취소하지 못했어요.');
  };
  const spotRank = (sp: string) => (sp === 'play' ? 0 : sp === 'queue' ? 1 : sp === 'watch' ? 2 : 3);

  const renderMessages = () => (
    <>
      {chat.length === 0 && <div className="text-center text-xs text-slate-500 py-8">아직 대화가 없어요. 먼저 인사해 보세요! 👋</div>}
      {chat.map((c) => c.broadcast ? (
        <div key={c.id} className="flex justify-center">
          <div className="max-w-[92%] rounded-xl px-3 py-1 text-[12px] font-black bg-amber-500/90 border border-amber-200 text-slate-950 text-center">
            📢 전체 공지 · {c.member}: {c.text} <span className="ml-1 text-[9px] opacity-60">{kstTime(c.ts)}</span>
          </div>
        </div>
      ) : c.member === 'SYSTEM' ? (
        <div key={c.id} className="flex justify-center">
          <div className="max-w-[92%] rounded-xl px-3 py-1 text-[12px] font-bold bg-amber-500/15 border border-amber-400/40 text-amber-100 text-center">
            📢 {c.text} <span className="ml-1 text-[9px] opacity-60">{kstTime(c.ts)}</span>
          </div>
        </div>
      ) : (
        <div key={c.id} className={`flex ${c.member === selectedMember ? 'justify-end' : 'justify-start'}`}>
          <div className={`max-w-[85%] rounded-2xl px-3 py-1.5 text-sm ${c.member === selectedMember ? 'bg-violet-600 text-white' : 'bg-slate-800 text-slate-100'}`}>
            {c.member !== selectedMember && (
              <div className="text-[10px] font-black" style={{ color: memberColor(c.member) }}>
                {titles[c.member] && <span className="mr-1 text-amber-300">「{titles[c.member]}」</span>}
                {c.member}
              </div>
            )}
            {c.to && <span className="mr-1 text-[10px] font-black text-amber-200">→ {c.to}</span>}
            <span className="break-words">{c.text}</span>
            <span className="ml-1.5 text-[9px] opacity-60">{kstTime(c.ts)}</span>
          </div>
        </div>
      ))}
    </>
  );

  return (
    <div className="w-full rounded-3xl border border-violet-500/40 bg-slate-950 overflow-hidden shadow-2xl shadow-violet-900/30">
      <div className="flex items-center justify-between gap-2 px-4 py-3 bg-gradient-to-r from-violet-950 via-slate-950 to-fuchsia-950 border-b border-violet-500/30">
        <div className="min-w-0">
          <div className="text-sm sm:text-base font-black text-white flex items-center gap-2">
            🏛️ AIAL 오락실 로비
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-violet-500/25 border border-violet-400/50 text-violet-200">BETA</span>
          </div>
          <div className="text-[11px] text-slate-400 truncate">방향키 이동 · Shift 달리기 · Ctrl 점프 · 스페이스 상호작용 · 엔터 채팅 · -/= 축소·확대 · 기계/부스를 눌러 열기 · 드래그 회전</div>
        </div>
        {/* 모바일: 게임판 목록 접기/펼치기 (기본 접힘, 매 접속마다 초기화) */}
        <button
          type="button"
          onClick={() => setGridOpen((v) => !v)}
          className="sm:hidden shrink-0 px-2.5 py-1 rounded-xl bg-violet-500/20 border border-violet-400/50 text-violet-100 text-[11px] font-black cursor-pointer"
        >
          {gridOpen ? '▲ 접기' : '▼ 게임판 펼치기'}
        </button>
      </div>

      {/* 기계 목록 — 종류 6개 → 누르면 그 종류의 기계 목록 (12-05) · 모바일은 기본 접힘 */}
      <div className={`p-3 border-b border-slate-800 ${gridOpen ? 'block' : 'hidden sm:block'}`}>
        <CabinetGroupPicker
          cabinets={cabinets}
          statusOf={(k) => info.byKey[k]?.status}
          onSingle={(k) => setPickKey(k)}
          onMinigame={(k) => {
            const g = NAV_MINIGAMES.find((x) => x.key === k);
            if (g?.card) setCardGame(g.card);
            else if (g?.booth) openBooth(g.booth);
            else onEnter(k);
          }}
          renderCabinet={(c) => {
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
                  <span>{c.number}{c.isNew && <NewBadge />}</span>
                  <span className={`w-2 h-2 rounded-full ${v?.status === 'busy' ? 'bg-orange-400 animate-pulse' : v?.status === 'free' ? 'bg-emerald-400' : 'bg-slate-600'}`} />
                </div>
                <div className="text-[11px] font-bold text-slate-200 truncate">{c.title}</div>
                <div className="text-[10px] text-slate-500 truncate">{v?.player ? `🕹️ ${v.player}` : v?.queue.length ? `⏳ ${v.queue.length}명` : ' '}</div>
              </button>
            );
          }}
        />
      </div>
      {/* 시스템 부스 바로가기 — 게임 화면 윗줄과 같은 구성 (관전(대기) · 부스 5개 · 미니게임) */}
      <div className="px-3 py-2 border-b border-slate-800 flex gap-1.5 overflow-x-auto items-center">
        {/* 🔔 12-07 알림: 전체 가챠권 소식 (관전(대기) 왼쪽) */}
        <NoticeBell member={selectedMember} getAdminCreds={getAdminCreds} />
        {(() => {
          const now = Date.now() + serverClockOffset;
          const susp = new Set(suspendedMachines);
          const liveCount = allSuspended
            ? 0
            : machines.filter((m, i) => !susp.has(i) && m?.lock?.active && (!m.lock.expiresAt || m.lock.expiresAt >= now)).length;
          return (
            <button
              type="button"
              onClick={() => onEnter('spectate')}
              className="shrink-0 px-3 py-1.5 rounded-full border text-[11px] font-black cursor-pointer hover:brightness-125"
              style={{ borderColor: '#f59e0b99', background: '#f59e0b1a', color: '#fff' }}
            >
              <span>📡 </span>
              <span className="hidden sm:inline">관전(대기)</span>
              <span className="sm:hidden">관전</span>
              {liveCount > 0 ? ` (${liveCount})` : ''}
            </button>
          );
        })()}
        <DailyQuestButton member={selectedMember} clientId={clientId} getAdminCreds={getAdminCreds} />
        <DressButton onClick={() => setDressOpen(true)} />
        {/* 12-05: 🏠 마이룸은 치장실 바로 오른쪽 */}
        {[...LOBBY_BOOTHS.filter((b) => b.kind === 'room'), ...LOBBY_BOOTHS.filter((b) => b.kind !== 'room' && !MINI_BOOTHS.has(b.key))].map((b) => (
          <button
            key={b.key}
            type="button"
            onClick={() => openBooth(b.key)}
            className={`shrink-0 px-3 py-1.5 rounded-full border text-[11px] font-black cursor-pointer hover:brightness-125 ${nearKey === b.key ? 'ring-2 ring-amber-300' : ''}`}
            style={{ borderColor: `${b.accent}99`, background: `${b.accent}22`, color: '#fff' }}
          >
            {b.icon} {b.title}
          </button>
        ))}
      </div>
      <div
        className="relative w-full h-[300px] sm:h-[450px] select-none touch-none"
        onContextMenu={(e) => e.preventDefault()}
      >
        <div ref={mountRef} className="absolute inset-0" />
        <GameChatToast member={selectedMember} mode="lobby" feed={chat} clientId={clientId} getAdminCreds={getAdminCreds} />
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

        {/* 접속자 현황 (오른쪽 위) — 눌러서 목록 열기 */}
        <div className="absolute right-2 top-2 z-30 flex flex-col items-end gap-1">
          <div className="flex items-center gap-1.5">
            {isAdminLobby && !room && !hockey.game && !hoops.game && !pool.game && (
              <button
                type="button"
                onClick={() => treasure.relocateGift()}
                className="rounded-xl bg-amber-600/90 hover:bg-amber-500 border border-amber-200 px-2.5 py-1 text-[11px] font-black text-white shadow-lg cursor-pointer"
              >
                🎁 상자 재위치
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowOnline((v) => !v)}
              className="text-[11px] font-black text-emerald-200 px-2.5 py-1 rounded-xl bg-slate-950/85 border border-emerald-400/50 shadow-lg cursor-pointer hover:bg-slate-900"
              title="접속자 목록 (이름을 누르면 그 사람 옆으로 순간이동)"
            >
              👥 {onlineCount}명 {showOnline ? '▲' : '▼'}
            </button>
          </div>
          {showOnline && (
            <div className="w-48 max-h-[220px] sm:max-h-[360px] overflow-y-auto rounded-xl bg-slate-950/92 border border-emerald-400/40 p-2 shadow-xl">
              {info.avatars.length === 0 && <div className="text-[11px] text-slate-500 px-1">접속자가 없어요</div>}
              {[...info.avatars]
                .sort((a, b) => spotRank(a.spot) - spotRank(b.spot) || a.name.localeCompare(b.name, 'ko'))
                .map((a) => {
                  const where =
                    a.spot === 'play' ? `🕹️ ${cabName(a.key || '')?.title ?? ''} 플레이 중`
                      : a.spot === 'queue' ? `⏳ ${cabName(a.key || '')?.title ?? ''} 대기`
                      : a.spot === 'watch' ? `👀 ${cabName(a.key || '')?.title ?? ''} 관전`
                      : '🏛️ 로비';
                  const isMe = a.name === selectedMember;
                  return (
                    <button
                      type="button"
                      key={a.name}
                      disabled={isMe}
                      onClick={() => {
                        // 12-05: 이름 누르기 → 그 사람 옆으로 순간이동
                        if (!meRef.current) {
                          setNotice('위에서 멤버를 선택하면 내 캐릭터로 이동할 수 있어요.');
                          return;
                        }
                        held.current.clear();
                        pushMove();
                        ctrlRef.current?.goTo(a.name);
                        setShowOnline(false);
                        setNotice(`✨ ${a.name}님 옆으로 순간이동!`);
                      }}
                      title={isMe ? '나' : `${a.name}님 옆으로 순간이동`}
                      className={`w-full flex items-center gap-1.5 px-1 py-0.5 text-[11px] rounded-md text-left ${isMe ? 'cursor-default' : 'cursor-pointer hover:bg-emerald-500/15'}`}
                    >
                      <span className="w-2 h-2 rounded-full shrink-0" style={{ background: a.color }} />
                      <span className={`font-black truncate ${isMe ? 'text-amber-200' : 'text-slate-100'}`}>{a.name}</span>
                      <span className="ml-auto text-[10px] text-slate-400 truncate max-w-[96px]">{where}</span>
                    </button>
                  );
                })}
            </div>
          )}
        </div>

        {/* 카메라 버튼 */}
        <div className="absolute right-2 top-1/2 -translate-y-1/2 z-20 flex flex-col gap-1.5">
          {[
            { t: '＋', k: '확대 (=)', f: () => ctrlRef.current?.cam(0, 0, 0.8, 0, 0) },
            { t: '－', k: '축소 (-)', f: () => ctrlRef.current?.cam(0, 0, 1.25, 0, 0) },
            { t: '⟲', k: '시점 초기화', f: () => ctrlRef.current?.resetCam() },
          ].map((b) => (
            <button key={b.t} type="button" title={b.k} onClick={b.f} className="w-9 h-9 rounded-xl bg-slate-950/85 border border-slate-700 text-slate-200 font-black hover:border-violet-400 cursor-pointer">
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
                <div className="text-[11px] font-black text-amber-300">{cardSpec.number}{cardSpec.isNew && <NewBadge />}</div>
                <div className="text-sm font-black text-white truncate">{cardSpec.title}</div>
                <div className="text-[11px] text-slate-400">{cardSpec.sub}</div>
              </div>
              <span className={`shrink-0 text-[10px] font-black px-2 py-0.5 rounded-full border ${statusCls(cardInfo.status)}`}>{statusText(cardInfo.status)}</span>
            </div>
            <div className="mt-2 text-[11px] text-slate-300 space-y-0.5">
              {cardInfo.player && <div>🕹️ 플레이 중: <b className="text-white">{cardInfo.player}</b></div>}
              {cardInfo.queue.length > 0 && <div>⏳ 대기: {cardInfo.queue.join(' → ')}</div>}
              {cardInfo.watchers.length > 0 && <div>👀 구경: {cardInfo.watchers.join(', ')}</div>}
              {cardInfo.status === 'off' ? (
                <div className="font-black text-amber-300">🛠️ 이 기기는 점검 중입니다. 다른 기기를 이용해주세요!</div>
              ) : cardInfo.status === 'empty' ? (
                <div className="font-black text-slate-400">📦 상품이 모두 소진됐어요. 다음 보충을 기다려주세요!</div>
              ) : (
                !cardInfo.player && cardInfo.queue.length === 0 && cardInfo.watchers.length === 0 && <div className="text-slate-500">아무도 없어요. 지금 바로 할 수 있어요!</div>
              )}
            </div>
            {pickKey && (
              <div className="mt-2.5 flex gap-2">
                {pickKey === nearKey && isDesktop && <span className="self-center text-[10px] text-slate-400">스페이스=들어가기</span>}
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
        {hoops.game && <HoopsOverlay game={hoops.game} onLeave={hoops.leave} />}
        {pool.game && <PoolOverlay game={pool.game} onLeave={pool.leave} />}
        {hockey.game && <HockeyOverlay game={hockey.game} me={selectedMember} onLeave={hockey.leave} />}
        {!hockey.game && <HockeyInviteBar invites={hockey.invites} pending={hockey.pending} onAccept={(m) => { if (room) exitRoom(); hockey.accept(m); }} onDecline={hockey.decline} onCancel={hockey.cancel} />}
        {room && (
          <RoomOverlay
            owner={room.owner}
            me={selectedMember}
            collection={room.collection}
            trophies={room.trophies}
            pick={roomPick}
            info={roomInfo}
            members={MEMBERS.map((m) => m.name)}
            onLike={likeRoom}
            onVisit={(m) => openRoom(m)}
            onExit={exitRoom}
          />
        )}
        {!room && !hockey.game && !hoops.game && <QuizOverlay q={quiz.q as any} recv={quiz.recv} me={selectedMember} isAdmin={isAdminLobby} onStart={startQuiz} onCancel={cancelQuiz} />}
        {treasure.toast && (
          <div className="absolute inset-x-0 top-24 z-30 flex justify-center pointer-events-none px-3">
            <div className="px-4 py-2 rounded-full bg-gradient-to-r from-red-500/95 to-amber-500/95 text-white text-xs font-black shadow-lg animate-bounce text-center">{treasure.toast}</div>
          </div>
        )}
        {boardToast && (
          <div className="absolute inset-x-0 top-14 z-30 flex justify-center pointer-events-none px-3">
            <div className="px-4 py-2 rounded-full bg-gradient-to-r from-amber-500/95 to-pink-500/95 text-white text-xs font-black shadow-lg animate-bounce">{boardToast}</div>
          </div>
        )}
        {nearKey && !room && !hockey.game && !hoops.game && !flying && !(cardSpec && cardInfo) && (
          <div className="absolute inset-x-0 bottom-3 z-20 flex justify-center pointer-events-none px-3">
            <div className="px-4 py-2 rounded-full bg-slate-950/90 border border-amber-400/70 text-amber-100 text-xs font-black shadow-lg">
              {isDesktop ? '⎵ 스페이스' : '🟠 상호작용'} : {isBoothKey(nearKey) ? `${LOBBY_BOOTHS.find((b) => b.key === nearKey)?.icon} ${LOBBY_BOOTHS.find((b) => b.key === nearKey)?.title} 열기` : `${cabName(nearKey)?.number} ${cabName(nearKey)?.title} 살펴보기`}
            </div>
          </div>
        )}
        {flying && (
          <div className="absolute inset-x-0 bottom-6 z-20 flex justify-center pointer-events-none">
            <div className="px-4 py-2 rounded-full bg-violet-600/90 text-white text-xs font-black animate-pulse">🚶 {cabName(flying)?.title} 앞으로 이동 중...</div>
          </div>
        )}
        {notice && (
          <div className="absolute inset-x-0 top-3 z-30 flex justify-center pointer-events-none px-3">
            <div className="px-4 py-2 rounded-full bg-slate-900/95 border border-amber-400/60 text-amber-200 text-xs font-black text-center">{notice}</div>
          </div>
        )}
      </div>

      <EmoteBar onEmote={doEmote} dim={!selectedMember} />
      {/* 조작 바: 방향키 · 상호작용 · 채팅 */}
      <div className="px-3 py-3 border-t border-slate-800 bg-slate-950 flex items-center justify-center gap-1.5 sm:gap-8 select-none">
        {isTouch ? (
          // 🕹️ 12-07 모바일: 아날로그 스틱 (손가락을 댄 곳에서 끌면 그 방향·세기로 이동)
          <div
            className={`relative w-[124px] h-[124px] shrink-0 rounded-full touch-none bg-slate-900 border-2 border-slate-600 shadow-inner ${selectedMember ? '' : 'opacity-50'}`}
            onContextMenu={(e) => e.preventDefault()}
            onPointerDown={(e) => {
              e.preventDefault();
              if (!meRef.current) {
                setNotice('위에서 멤버를 선택하면 내 캐릭터를 움직일 수 있어요.');
                return;
              }
              if (roomRef.current || hockeyActiveRef.current || hoopsActiveRef.current) return;
              (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
              const el = e.currentTarget as HTMLElement;
              const upd = (cx: number, cy: number) => {
                const rc = el.getBoundingClientRect();
                const R = rc.width / 2 - 14;
                let dx = cx - (rc.left + rc.width / 2), dy = cy - (rc.top + rc.height / 2);
                const d = Math.hypot(dx, dy);
                if (d > R) { dx = (dx / d) * R; dy = (dy / d) * R; }
                setStickKnob({ x: dx, y: dy });
                const mag = Math.min(1, d / R);
                const dead = 0.12;
                if (mag < dead) stickRef.current = { x: 0, y: 0 };
                else {
                  const k = ((mag - dead) / (1 - dead)) / (mag || 1);
                  stickRef.current = { x: (dx / R) * k, y: (-dy / R) * k };
                }
                pushMove();
              };
              upd(e.clientX, e.clientY);
              (el as any).__stickUpd = upd;
            }}
            onPointerMove={(e) => {
              const upd = (e.currentTarget as any).__stickUpd;
              if (upd && stickRef.current) upd(e.clientX, e.clientY);
            }}
            onPointerUp={() => {
              stickRef.current = null;
              setStickKnob(null);
              pushMove();
            }}
            onPointerCancel={() => {
              stickRef.current = null;
              setStickKnob(null);
              pushMove();
            }}
            onLostPointerCapture={() => {
              stickRef.current = null;
              setStickKnob(null);
              pushMove();
            }}
          >
            {['top-1 left-1/2 -translate-x-1/2', 'bottom-1 left-1/2 -translate-x-1/2', 'left-1.5 top-1/2 -translate-y-1/2', 'right-1.5 top-1/2 -translate-y-1/2'].map((c, i) => (
              <span key={i} className={`absolute ${c} text-[9px] text-slate-600 pointer-events-none`}>{['▲', '▼', '◀', '▶'][i]}</span>
            ))}
            <div
              className={`absolute left-1/2 top-1/2 w-12 h-12 -ml-6 -mt-6 rounded-full border-2 flex items-center justify-center text-[11px] font-black pointer-events-none ${
                stickKnob ? 'bg-violet-500 border-violet-200 shadow-lg shadow-violet-500/50' : 'bg-slate-700 border-slate-500'
              }`}
              style={{ transform: `translate(${stickKnob?.x ?? 0}px, ${stickKnob?.y ?? 0}px)`, transition: stickKnob ? 'none' : 'transform 0.12s ease-out' }}
            >
              {selectedMember ? '⭐' : '🔒'}
            </div>
          </div>
        ) : (
        <div className="grid grid-cols-3 grid-rows-3 gap-1 w-[120px] h-[120px] sm:w-[138px] sm:h-[138px] shrink-0 touch-none" onContextMenu={(e) => e.preventDefault()}>
          {[
            { d: 'up', t: '▲', c: 'col-start-2 row-start-1' },
            { d: 'left', t: '◀', c: 'col-start-1 row-start-2' },
            { d: 'right', t: '▶', c: 'col-start-3 row-start-2' },
            { d: 'down', t: '▼', c: 'col-start-2 row-start-3' },
          ].map((b) => (
            <button
              key={b.d}
              type="button"
              aria-label={b.d}
              className={`${b.c} rounded-xl bg-slate-800 border border-slate-600 text-slate-100 text-lg font-black active:bg-violet-600 active:border-violet-300 touch-none ${selectedMember ? '' : 'opacity-50'}`}
              onPointerDown={(e) => {
                e.preventDefault();
                (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                press(b.d, true);
              }}
              onPointerUp={() => press(b.d, false)}
              onPointerCancel={() => press(b.d, false)}
              onLostPointerCapture={() => press(b.d, false)}
            >
              {b.t}
            </button>
          ))}
          <div className="col-start-2 row-start-2 rounded-full bg-slate-900 border border-slate-700 flex items-center justify-center text-[10px] text-slate-500 font-black">
            {selectedMember ? '⭐' : '🔒'}
          </div>
        </div>
        )}
        {/* 🦘 12-08: 점프 버튼은 달리기 바로 위 (달리기는 조금 아래로) */}
        <div className="shrink-0 flex flex-col items-center gap-1 self-end translate-y-1.5">
        <button
          type="button"
          onPointerDown={(e) => {
            e.preventDefault();
            if (!meRef.current) {
              setNotice('위에서 멤버를 선택하면 내 캐릭터를 움직일 수 있어요.');
              return;
            }
            ctrlRef.current?.jump();
          }}
          onContextMenu={(e) => e.preventDefault()}
          title="점프 (PC: Ctrl)"
          className={`shrink-0 touch-none select-none w-[46px] h-[46px] sm:w-[54px] sm:h-[54px] rounded-full border-4 border-sky-200/70 bg-gradient-to-b from-sky-400 to-blue-700 text-white font-black text-[10px] leading-tight shadow-lg active:scale-90 ${selectedMember ? '' : 'opacity-50'}`}
        >
          🦘
          <br />
          점프
        </button>
        <button
          type="button"
          // 12-05: click 대신 pointerdown — 다른 손가락으로 방향키를 누르고 있어도 바로 먹힌다 (모바일 멀티터치는 click 이 안 옴)
          //  짧게 톡 = 켜기/끄기 고정, 꾹 누르고 있으면 누르는 동안만 달리기 (PC 의 Shift 처럼)
          onPointerDown={(e) => {
            e.preventDefault();
            if (!meRef.current) {
              setNotice('위에서 멤버를 선택하면 내 캐릭터를 움직일 수 있어요.');
              return;
            }
            try {
              (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            } catch {}
            const was = runOnRef.current;
            runPressRef.current = { t: performance.now(), was };
            runOnRef.current = !was;
            setRunOn(!was);
          }}
          onPointerUp={() => {
            const p = runPressRef.current;
            runPressRef.current = null;
            if (p && !p.was && performance.now() - p.t > 350) {
              runOnRef.current = false;
              setRunOn(false);
            }
          }}
          onPointerCancel={() => {
            runPressRef.current = null;
          }}
          onContextMenu={(e) => e.preventDefault()}
          title="달리기: 톡 = 켜기/끄기 · 꾹 = 누르는 동안 (PC: Shift)"
          aria-pressed={runOn || shiftHeld}
          className={`shrink-0 touch-none select-none w-[52px] h-[52px] sm:w-[64px] sm:h-[64px] rounded-full border-4 text-white font-black text-[11px] leading-tight shadow-lg active:scale-95 ${runOn || shiftHeld ? 'bg-gradient-to-b from-lime-300 to-emerald-600 border-white shadow-emerald-900/50' : 'bg-gradient-to-b from-slate-600 to-slate-800 border-slate-400/60 opacity-90'} ${selectedMember ? '' : 'opacity-50'}`}
        >
          🏃
          <br />
          {runOn || shiftHeld ? '달리기 ON' : '달리기'}
        </button>
        </div>
        <button
          type="button"
          onClick={interact}
          title="상호작용 (스페이스 바)"
          className={`shrink-0 w-[64px] h-[64px] sm:w-[76px] sm:h-[76px] rounded-full bg-gradient-to-b from-amber-400 to-orange-600 border-4 text-white font-black text-xs shadow-lg shadow-orange-900/40 active:scale-95 ${nearKey ? 'border-white animate-pulse' : 'border-amber-200/60 opacity-80'}`}
        >
          {nearKey ? (isBoothKey(nearKey) ? LOBBY_BOOTHS.find((b) => b.key === nearKey)?.icon : pickKey === nearKey ? '▶' : '🔍') : '✋'}
          <br />
          {nearKey && pickKey === nearKey && !isBoothKey(nearKey) ? '들어가기' : '상호작용'}
        </button>
        <button
          type="button"
          onClick={() => {
            if (chatOpen) {
              setChatOpen(false);
              return;
            }
            // 탭한 그 순간에 포커스해야 모바일(iOS) 키보드가 바로 올라온다
            flushSync(() => setChatOpen(true));
            if (meRef.current) focusChat();
          }}
          title="채팅 (엔터)"
          className={`relative shrink-0 w-[64px] h-[64px] sm:w-[76px] sm:h-[76px] rounded-full border-4 text-white font-black text-xs shadow-lg active:scale-95 ${chatOpen ? 'bg-gradient-to-b from-sky-300 to-sky-600 border-white/70' : 'bg-gradient-to-b from-sky-400 to-indigo-600 border-sky-200/60 shadow-indigo-900/40'}`}
        >
          💬<br />채팅
          {unread > 0 && !chatOpen && (
            <span className="absolute -top-1 -right-1 min-w-[22px] h-[22px] px-1 rounded-full bg-rose-500 border-2 border-slate-950 text-[11px] leading-[18px]">{unread > 99 ? '99+' : unread}</span>
          )}
        </button>
      </div>
      {!selectedMember && (
        <div className="px-3 pb-3 -mt-1 text-center text-[11px] text-slate-500">위에서 멤버를 선택하면 내 캐릭터(⭐)가 로비에 나타나요.</div>
      )}

      {/* 로비 채팅
          - 엔터/채팅 버튼 → 화면에 떠 있는 채팅 창 (스크롤 이동 없음). 모바일은 위쪽 팝업(키보드에 안 가리게), 데스크톱은 화면 아래 가운데.
          - 데스크톱은 로비 아래에 대화 기록을 항상 보여준다. */}
      {chatOpen && !isDesktop && <div className="fixed inset-0 z-[80] bg-black/60" onClick={() => setChatOpen(false)} />}
      {chatOpen && (
        <div
          className={
            isDesktop
              ? 'fixed left-1/2 -translate-x-1/2 bottom-5 z-[90] w-[min(560px,calc(100vw-2rem))] rounded-2xl border border-violet-400/70 bg-slate-900/95 backdrop-blur shadow-2xl shadow-violet-950/60 overflow-hidden'
              : 'fixed inset-x-2 top-3 z-[90] rounded-2xl border border-violet-400/60 bg-slate-900 shadow-2xl overflow-hidden'
          }
        >
          <div className="flex items-center justify-between px-3 py-1.5 border-b border-slate-800">
            <div className="text-sm font-black text-white">
              💬 로비 채팅 {isDesktop && <span className="ml-1 text-[10px] font-bold text-slate-400">엔터 전송 · 빈 칸에서 엔터/Esc 닫기</span>}
            </div>
            <button type="button" onClick={() => setChatOpen(false)} className="w-7 h-7 rounded-lg bg-slate-800 text-slate-300 font-black cursor-pointer">✕</button>
          </div>
          <div ref={chatListRef} className={`${isDesktop ? 'h-32' : 'h-[34vh]'} overflow-y-auto px-3 py-2 space-y-1.5`}>
            {renderMessages()}
          </div>
          {talkTo && (
            <div className="flex items-center justify-between gap-2 px-3 pt-2 text-[11px]">
              <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/50 text-amber-100 font-black">
                💬 → {talkTo} <span className="font-bold text-amber-200/70">(게임 중 · 그 사람 게임 화면에 떠요)</span>
              </span>
              <button type="button" onClick={() => setTalkTo('')} className="text-slate-400 hover:text-white font-black cursor-pointer">
                ✕ 모두에게
              </button>
            </div>
          )}
          <form
            className="flex gap-2 p-2 border-t border-slate-800"
            onSubmit={(e) => {
              e.preventDefault();
              sendChat();
            }}
          >
            <input
              ref={chatInputRef}
              enterKeyHint="send"
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing) return;
                if (e.key === 'Escape' || (e.key === 'Enter' && !chatText.trim())) {
                  e.preventDefault();
                  (e.target as HTMLInputElement).blur();
                  setChatOpen(false);
                }
              }}
              value={chatText}
              onChange={(e) => setChatText(e.target.value.slice(0, 80))}
              maxLength={80}
              placeholder={!selectedMember ? '멤버를 선택하면 채팅할 수 있어요' : talkTo ? `${talkTo}님에게 말 걸기 · 엔터로 전송` : isAdminNow ? `${selectedMember}(으)로 말하기 · 관리자: /전체 내용 = 전체 공지` : `${selectedMember}(으)로 말하기 · 엔터로 전송`}
              disabled={!selectedMember}
              className="flex-1 min-w-0 rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-white placeholder:text-slate-500 outline-none focus:border-violet-400 disabled:opacity-50"
            />
            <button type="submit" disabled={!selectedMember || !chatText.trim()} className="shrink-0 px-4 rounded-xl bg-violet-600 text-white text-sm font-black disabled:opacity-40 cursor-pointer">
              전송
            </button>
          </form>
          {chatErr && <div className="px-3 pb-2 text-[11px] text-rose-300">{chatErr}</div>}
        </div>
      )}
      {isDesktop && (
        <div className="border-t border-slate-800 bg-slate-900/60">
          <div className="flex items-center justify-between px-3 pt-2 text-[11px]">
            <span className="font-black text-slate-300">💬 로비 대화 기록</span>
            <span className="text-slate-500">엔터를 누르면 바로 채팅할 수 있어요</span>
          </div>
          <div ref={histListRef} className="h-44 overflow-y-auto px-3 py-2 space-y-1.5">
            {renderMessages()}
          </div>
        </div>
      )}
      {panel && (
        <ArcadePanel
          kind={panel}
          ctx={{ member: selectedMember, clientId, getAdminCreds }}
          isDesktop={isDesktop}
          onClose={() => setPanel(null)}
          onTitleChanged={loadTitles}
          lobbyMembers={info.avatars.map((a) => a.name)}
        />
      )}
      {cardGame && <CardGameModal kind={cardGame} ctx={{ member: selectedMember, clientId, getAdminCreds }} onClose={() => setCardGame(null)} />}
      {poolPanel && (
        <PoolPanel
          info={pool.info}
          me={selectedMember}
          onStart={() => {
            setPoolPanel(false);
            if (room) exitRoom();
            pool.start();
          }}
          onClose={() => setPoolPanel(false)}
        />
      )}
      {hoopsPanel && (
        <HoopsPanel
          info={hoops.info}
          me={selectedMember}
          onStart={() => {
            setHoopsPanel(false);
            if (room) exitRoom();
            hoops.start();
          }}
          onClose={() => setHoopsPanel(false)}
        />
      )}
      {hockeyPanel && (
        <HockeyPanel
          me={selectedMember}
          online={info.avatars.map((a) => a.name)}
          ai={hockey.ai}
          onAi={() => {
            setHockeyPanel(false);
            if (room) exitRoom();
            hockey.startAi();
          }}
          onChallenge={(to, stake) => {
            setHockeyPanel(false);
            hockey.challenge(to, stake);
          }}
          onClose={() => setHockeyPanel(false)}
        />
      )}
      {roomPicker && (
        <>
          <div className="fixed inset-0 z-[80] bg-black/60" onClick={() => setRoomPicker(false)} />
          <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[90] w-[min(420px,calc(100vw-2rem))] rounded-2xl border border-orange-400/60 bg-slate-900 p-4 shadow-2xl">
            <div className="text-base font-black text-white mb-1">🏠 누구 방에 놀러 갈까요?</div>
            <div className="text-[11px] text-slate-400 mb-3">멤버를 선택하면 내 방도 볼 수 있어요.</div>
            <div className="grid grid-cols-3 gap-1.5">
              {MEMBERS.map((m) => (
                <button key={m.name} type="button" onClick={() => openRoom(m.name)} className="px-2 py-2 rounded-xl bg-slate-800 border border-slate-600 text-xs font-black text-white cursor-pointer hover:border-orange-300" style={{ borderLeft: `4px solid ${memberColor(m.name)}` }}>
                  {m.name}
                </button>
              ))}
            </div>
          </div>
        </>
      )}
      {dressOpen && (
        <AvatarDresser
          member={selectedMember}
          clientId={clientId}
          getAdminCreds={getAdminCreds}
          baseColor={memberColor(selectedMember)}
          current={looks[selectedMember]}
          isDesktop={isDesktop}
          onClose={() => setDressOpen(false)}
          onSaved={(lk) => setLocalLook(selectedMember, lk)}
        />
      )}
    </div>
  );
}

/**
 * 🏛️ 게임 화면 위 오락실 메뉴 (로비와 같은 모양)
 *  - 기계 18대(#1~#17 + 메달 푸셔) 바로가기 + 시스템 부스 5개(룰렛·사다리·예측·명예의 전당·모의투자) + 미니게임
 *  - 2026-12-03: 기계에 들어가도 로비와 같은 메뉴가 보이도록 (예전 카테고리 탭 대체)
 */
export type ArcadeNavKey = string; // '0'~'16' | 'medal' | 'slot' | 'janken' | 'pachinko' | 'roulette' | 'spectate'
interface NavBarProps {
  machines: (MachineLite | undefined)[];
  reservations: Record<number, GachaReservationView>;
  viewers: LobbyViewer[];
  suspendedMachines: number[];
  allSuspended: boolean;
  medalSuspended?: boolean;
  serverClockOffset: number;
  selectedMember: string;
  clientId: string;
  getAdminCreds: () => { adminId: string; adminPw: string };
  /** 지금 보고 있는 화면 ('0'~'16' 기계, 'medal', 'slot' 등) */
  activeKey: string;
  /** 플레이 중이라 이동 불가 */
  locked: boolean;
  onPick: (key: ArcadeNavKey) => void;
  /** 12-07 마이룸·에어하키·농구슈팅 (로비 안에서만 열리는 부스): 로비로 돌아가서 연다 */
  onLobbyBooth?: (boothKey: string) => void;
}
/** booth: 로비 부스로 여는 게임 · card: 카드 게임 모달 (12-08 미니게임으로 모음) */
const NAV_MINIGAMES: { key: string; icon: string; title: string; accent: string; isNew?: boolean; booth?: string; card?: CardGameKind }[] = [
  { key: 'slot', icon: '🎰', title: '777', accent: '#ef4444' },
  { key: 'janken', icon: '✊', title: '짱켄맨', accent: '#3b82f6' },
  { key: 'pachinko', icon: '🪙', title: '파친코', accent: '#10b981' },
  { key: 'roulette', icon: '🎡', title: '룰렛', accent: '#f43f5e' },
  { key: 'holdem', icon: '🃏', title: '얼티밋 홀덤', accent: '#16a34a' },
  { key: 'darts', icon: '🎯', title: '다트', accent: '#f59e0b' },
  { key: 'medal', icon: '🪙', title: '메달 푸셔', accent: '#eab308' }, // 12-06: 메달 푸셔 → 미니게임 안으로
  // 12-08: 1:1 컴퓨터 카드 게임 + 로비 부스 게임들도 미니게임 안으로
  { key: 'ladder', icon: '🪜', title: '사다리타기', accent: '#eab308', booth: 'booth:ladder' },
  { key: 'hockey', icon: '🏒', title: '에어하키', accent: '#06b6d4', booth: 'booth:hockey' },
  { key: 'hoops', icon: '🏀', title: '농구 슈팅', accent: '#f97316', booth: 'booth:hoops' },
  { key: 'blackjack', icon: '🃏', title: '블랙잭', accent: '#16a34a', card: 'blackjack' },
  { key: 'matgo', icon: '🎴', title: '맞고', accent: '#dc2626', card: 'matgo' },
  { key: 'pool', icon: '🎱', title: '당구(포켓볼)', accent: '#10b981', booth: 'booth:pool' },
  { key: 'alkkagi', icon: '⚫', title: '알까기', accent: '#b45309', card: 'alkkagi' },
  { key: 'seotda', icon: '🎴', title: '섯다', accent: '#9333ea', card: 'seotda' },
  { key: 'mahjong', icon: '🀄', title: '마작', accent: '#059669', card: 'mahjong' },
];
/** 미니게임 메뉴에서 빠진 로비 부스 (부스 버튼 줄에는 안 보임) */
const MINI_BOOTHS = new Set(NAV_MINIGAMES.map((g) => g.booth).filter(Boolean) as string[]);
export function ArcadeNavBar({ machines, reservations, viewers, suspendedMachines, allSuspended, medalSuspended = false, serverClockOffset, selectedMember, clientId, getAdminCreds, activeKey, locked, onPick, onLobbyBooth }: NavBarProps) {
  const cabinets = useMemo(buildCabinets, []);
  const [panel, setPanel] = useState<LobbyBoothKind | null>(null);
  const [cardGame, setCardGame] = useState<CardGameKind | null>(null);
  const [dressOpen, setDressOpen] = useState(false);
  const looks = useLobbyLooks();
  const [isDesktop, setIsDesktop] = useState(() => typeof window !== 'undefined' && window.matchMedia('(min-width: 640px)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 640px)');
    const on = () => setIsDesktop(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  const now = Date.now() + serverClockOffset;
  const susp = new Set(suspendedMachines);
  const statusOf = (key: string) => {
    if (key === 'medal') return { status: allSuspended || medalSuspended ? 'off' : 'free', player: null as string | null, queue: 0 };
    const idx = Number(key);
    const m = machines[idx];
    const off = allSuspended || susp.has(idx);
    const player = !off && m?.lock?.active && (!m.lock.expiresAt || m.lock.expiresAt >= now) ? m.lock.member || null : null;
    const resv = reservations[idx];
    const queue = (resv?.queue?.length || 0) + (resv?.hold && resv.hold.until > now ? 1 : 0);
    const empty = m ? (m.items?.length ?? 0) === 0 : false;
    return { status: off ? 'off' : player ? 'busy' : empty ? 'empty' : 'free', player, queue };
  };
  const liveCount = cabinets.filter((c) => c.key !== 'medal' && statusOf(c.key).status === 'busy').length;
  const [gridOpen, setGridOpenRaw] = useState(() => mobileGridOpenShared);
  const toggleGrid = () =>
    setGridOpenRaw((v) => {
      mobileGridOpenShared = !v;
      return !v;
    });
  const activeCab = cabinets.find((c) => c.key === activeKey);
  return (
    <div className="w-full rounded-3xl border border-violet-500/40 bg-slate-950 overflow-hidden shadow-xl shadow-violet-900/20">
      {/* 모바일: 게임판 목록 접기/펼치기 (로비와 상태 공유, 기본 접힘) */}
      <button
        type="button"
        onClick={toggleGrid}
        className="sm:hidden w-full px-3 py-2 border-b border-slate-800 flex items-center justify-between gap-2 text-left cursor-pointer"
      >
        <span className="text-[11px] font-black text-slate-200 truncate">
          🎮 게임판 목록{activeCab ? ` · 현재 ${activeCab.number} ${activeCab.title}` : ''}
        </span>
        <span className="shrink-0 px-2.5 py-1 rounded-xl bg-violet-500/20 border border-violet-400/50 text-violet-100 text-[11px] font-black">
          {gridOpen ? '▲ 접기' : '▼ 게임판 펼치기'}
        </span>
      </button>
      <div className={`p-3 border-b border-slate-800 ${gridOpen ? 'block' : 'hidden sm:block'}`}>
        <CabinetGroupPicker
          cabinets={cabinets}
          activeKey={activeKey}
          statusOf={(k) => statusOf(k).status}
          onSingle={(k) => !locked && onPick(k)}
          onMinigame={(k) => {
            const g = NAV_MINIGAMES.find((x) => x.key === k);
            if (g?.card) setCardGame(g.card);
            else if (g?.booth === 'booth:ladder') setPanel('ladder');
            else if (g?.booth) onLobbyBooth?.(g.booth);
            else onPick(k);
          }}
          minigameLocked={locked}
          renderCabinet={(c) => {
            const v = statusOf(c.key);
            const active = activeKey === c.key;
            return (
              <button
                key={c.key}
                type="button"
                disabled={locked && !active}
                onClick={() => onPick(c.key)}
                className={`text-left px-2 py-1.5 rounded-xl border cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                  active ? 'border-violet-400 bg-violet-600/25 ring-1 ring-violet-400/60' : 'border-slate-700/80 bg-slate-900/80 hover:bg-slate-800'
                }`}
              >
                <div className="text-[10px] font-black text-amber-300 flex items-center justify-between gap-1">
                  <span>{c.number}{c.isNew && <NewBadge />}</span>
                  <span className={`w-2 h-2 rounded-full ${v.status === 'busy' ? 'bg-orange-400 animate-pulse' : v.status === 'free' ? 'bg-emerald-400' : 'bg-slate-600'}`} />
                </div>
                <div className="text-[11px] font-bold text-slate-200 truncate">{c.title}</div>
                <div className="text-[10px] text-slate-500 truncate">{v.player ? `🕹️ ${v.player}` : v.queue ? `⏳ ${v.queue}명` : v.status === 'off' ? '점검 중' : v.status === 'empty' ? '상품 없음' : ' '}</div>
              </button>
            );
          }}
        />
      </div>
      <div className="px-3 py-2 flex gap-1.5 overflow-x-auto items-center">
        {/* 🔔 12-07 알림: 전체 가챠권 소식 (관전(대기) 왼쪽) */}
        <NoticeBell member={selectedMember} getAdminCreds={getAdminCreds} />
        {/* 관전(대기) — 도감/업적 왼쪽 (2026-12-04) */}
        {[{ key: 'spectate', icon: '📡', title: '관전(대기)', accent: '#f59e0b' }].map((g) => (
          <button
            key={g.key}
            type="button"
            disabled={locked}
            onClick={() => onPick(g.key)}
            className="shrink-0 px-3 py-1.5 rounded-full border text-[11px] font-black cursor-pointer hover:brightness-125 disabled:opacity-40 disabled:cursor-not-allowed"
            style={{ borderColor: `${g.accent}99`, background: `${g.accent}1a`, color: '#fff' }}
          >
            <span>{g.icon} </span>
            <span className="hidden sm:inline">{g.title}</span>
            <span className="sm:hidden">관전</span>
            {liveCount > 0 ? ` (${liveCount})` : ''}
          </button>
        ))}
        <DailyQuestButton member={selectedMember} clientId={clientId} getAdminCreds={getAdminCreds} disabled={locked} />
        <DressButton onClick={() => setDressOpen(true)} />
        {/* 12-07: 로비와 같은 순서 — 마이룸은 치장실 오른쪽, 에어하키·농구슈팅은 맨 끝. 이 셋은 로비 안에서 열리므로 로비로 돌아가서 연다 */}
        {[...LOBBY_BOOTHS.filter((b) => b.kind === 'room'), ...LOBBY_BOOTHS.filter((b) => b.kind !== 'room' && !MINI_BOOTHS.has(b.key))].map((b) => {
          const inLobbyOnly = b.kind === 'room' || b.kind === 'hockey' || b.kind === 'hoops' || b.kind === 'pool';
          if (inLobbyOnly && !onLobbyBooth) return null;
          return (
            <button
              key={b.key}
              type="button"
              disabled={inLobbyOnly && locked}
              title={inLobbyOnly ? '로비로 돌아가서 열어요' : undefined}
              onClick={() => (inLobbyOnly ? onLobbyBooth?.(b.key) : setPanel(b.kind))}
              className="shrink-0 px-3 py-1.5 rounded-full border text-[11px] font-black cursor-pointer hover:brightness-125 disabled:opacity-40 disabled:cursor-not-allowed"
              style={{ borderColor: `${b.accent}99`, background: `${b.accent}22`, color: '#fff' }}
            >
              {b.icon} {b.title}
            </button>
          );
        })}
      </div>
      {panel && (
        <ArcadePanel
          kind={panel}
          ctx={{ member: selectedMember, clientId, getAdminCreds }}
          isDesktop={isDesktop}
          onClose={() => setPanel(null)}
          lobbyMembers={viewers.map((v) => v.member).filter(Boolean)}
        />
      )}
      {cardGame && <CardGameModal kind={cardGame} ctx={{ member: selectedMember, clientId, getAdminCreds }} onClose={() => setCardGame(null)} />}
      {dressOpen && (
        <AvatarDresser
          member={selectedMember}
          clientId={clientId}
          getAdminCreds={getAdminCreds}
          baseColor={memberColor(selectedMember)}
          current={looks[selectedMember]}
          isDesktop={isDesktop}
          onClose={() => setDressOpen(false)}
          onSaved={(lk) => setLocalLook(selectedMember, lk)}
        />
      )}
    </div>
  );
}

/** 👗 치장실 버튼 — 관전(대기) 오른쪽 */
function DressButton({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="shrink-0 px-3 py-1.5 rounded-full border text-[11px] font-black cursor-pointer hover:brightness-125"
      style={{ borderColor: '#d946ef99', background: '#d946ef22', color: '#fff' }}
    >
      👗 치장실
    </button>
  );
}
