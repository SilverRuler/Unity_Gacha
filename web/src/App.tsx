import { GameChatToast } from '@/components/GameChatToast';
import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  ArrowLeft,
  Sparkles,
  Ticket,
  ShieldCheck,
  Coins,
  Gift,
  Plus,
  Minus,
  Loader2,
  Trophy,
  RefreshCw,
  ArrowRightLeft,
  Megaphone,
  X,
  Clock,
  Info,
  Camera,
  ChevronDown,
  ChevronUp,
  ChevronLeft,
  ChevronRight,
  Lock,
  LogOut,
  Radio,
  ArrowDown,
  CheckCircle2,
  Wallet,
} from 'lucide-react';
import { MEMBERS } from '@/constants/members';
import {
  GACHA_MACHINE_COUNT,
  GACHA_SLOT_BOX_DIMS,
  GACHA_SLOT_DIFFICULTY_TEXT,
  GACHA_SLOT_LABELS,
  GACHA_SLOT_REWARD_AMOUNTS,
  GACHA_SLOT_SHORT_LABELS,
  getBoxRewardAmount,
  getMachineFullItemCount,
  getMachineLabel,
} from '@/constants/gacha';
import { getDefaultTuningForMachine } from '@/constants/prizes';
import { GachaMachineState, GachaReservationView, GachaTicketBalance, GachaWinRecord } from '@/types/gacha';
import { MemberWinStats } from '@/types/meal';
import { RapierUfoMachine3D, TurnFinishPayload } from '@/components/RapierUfoMachine3D';
import PersonalLogPanel from '@/components/PersonalLogPanel';
import ArcadeLobby, { ArcadeNavBar, type LobbyViewer } from '@/components/ArcadeLobby';
import AllPlaysFeed from '@/components/AllPlaysFeed';

/** 🔒 멤버 중복 접속 방지용 기기(브라우저) id — 같은 브라우저의 탭끼리는 같은 기기로 본다 */
const CLIENT_ID = (() => {
  if (typeof window === 'undefined') return '';
  let id = localStorage.getItem('aial_client_id') || '';
  if (!/^[\w-]{8,64}$/.test(id)) {
    id = `c${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
    localStorage.setItem('aial_client_id', id);
  }
  return id;
})();
const claimMemberApi = async (action: 'claim' | 'release', member: string) => {
  const r = await fetch('/api/gacha/member-claim', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, member, cid: CLIENT_ID }),
  });
  return (await r.json().catch(() => ({}))) as { success?: boolean; ok?: boolean; message?: string; claimedMembers?: string[] };
};

/** 🏛️ 3D 오락실 로비: gacha3(oci2)·gacha2(GCP) 도메인 + oci2 4000 · gem 8888(시즌2 개발) 포트 (또는 ?lobby=1) */
const LOBBY_ENABLED =
  typeof window !== 'undefined' &&
  (/^gacha[23]\.silverruler\.(xyz|cloud)$/.test(window.location.hostname) ||
    ['4000', '8888'].includes(window.location.port) ||
    new URLSearchParams(window.location.search).has('lobby'));
import { GachaWinModal } from '@/components/GachaWinModal';
import { OperatorBalanceModal } from './components/OperatorBalanceModal';
import { LeaderboardModal } from '@/components/LeaderboardModal';
import { RewardModal } from '@/components/RewardModal';
import { AdminLoginModal } from '@/components/AdminLoginModal';
import { GachaLiveChat } from '@/components/GachaLiveChat';
import { GachaPrizeInfoModal } from '@/components/GachaPrizeInfoModal';
import { PresenceModal } from '@/components/PresenceModal';

const WINNER_SITE_URL = 'https://win.silverruler.cloud';
const NICK_CONFIRMED_UA_KEY = 'aial_gacha_nick_confirmed_ua_v1';

function getNextScheduledResetKst(nowMs: number): { ts: number; label: string } {
  const KST_OFFSET_MS = 9 * 3600 * 1000;
  const kstDate = new Date(nowMs + KST_OFFSET_MS);
  const y = kstDate.getUTCFullYear();
  const m = kstDate.getUTCMonth();
  const d = kstDate.getUTCDate();
  const makeKstMs = (year: number, month: number, day: number, hour: number, minute: number) =>
    Date.UTC(year, month, day, hour, minute, 0, 0) - KST_OFFSET_MS;
  const upcoming = [
    { label: '10:30', ts: makeKstMs(y, m, d, 10, 30) },
    { label: '14:00', ts: makeKstMs(y, m, d, 14, 0) },
    { label: '23:00', ts: makeKstMs(y, m, d, 23, 0) },
    { label: '10:30', ts: makeKstMs(y, m, d + 1, 10, 30) },
  ];
  return upcoming.find((c) => c.ts > nowMs) || upcoming[upcoming.length - 1];
}

function formatKstShortDateTime(ts?: number | null): string {
  if (!ts) return '';
  const kst = new Date(ts + 9 * 3600 * 1000);
  const mm = String(kst.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(kst.getUTCDate()).padStart(2, '0');
  const hh = String(kst.getUTCHours()).padStart(2, '0');
  const mi = String(kst.getUTCMinutes()).padStart(2, '0');
  return `${mm}/${dd} ${hh}:${mi}`;
}

function formatKstDateTime(ts?: number): string {
  if (!ts) return '';
  const kst = new Date(ts + 9 * 3600 * 1000);
  const yyyy = kst.getUTCFullYear();
  const mm = String(kst.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(kst.getUTCDate()).padStart(2, '0');
  const hh = String(kst.getUTCHours()).padStart(2, '0');
  const mi = String(kst.getUTCMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${mi}`;
}

interface RecentLogEntry {
  id: string;
  type: string;
  member: string;
  message: string;
  createdAt: number;
  machineIndex?: number;
}

// 미니게임 당첨(가챠권·쇠구슬 보상) 피드 항목 → 당첨 현황 카드 형식
function minigameWinToRecord(w: any): GachaWinRecord {
  return {
    id: String(w.id),
    member: w.member,
    boxId: '',
    boxLabel: w.boxLabel,
    colorTheme: 'cyan',
    rewardType: 'SOL',
    rewardAmount: 0,
    rewardText: w.rewardText,
    source: w.source,
    unboxed: true,
    claimStatus: 'completed',
    createdAt: Number(w.createdAt) || 0,
  } as GachaWinRecord;
}

export default function App() {
  const [isAdmin, setIsAdmin] = useState<boolean>(false);
  const [isAdminLoginOpen, setIsAdminLoginOpen] = useState<boolean>(false);
  const [authChecked, setAuthChecked] = useState<boolean>(false);

  const [machines, setMachines] = useState<GachaMachineState[]>([]);
  // 🏛️ 3D 오락실 로비 (gacha3 · 4000 · ?lobby=1)
  const [playerBarOpen, setPlayerBarOpen] = useState(false); // 모바일 플레이어 선택 영역 (기본 접힘)
  const [navRequest, setNavRequest] = useState<{ kind: string; nonce: number }>({ kind: 'machine', nonce: 0 });
  const [gameView, setGameView] = useState('machine');
  // 2026-12-04: 가챠 페이지는 항상 로비로 먼저 진입 (?machine= 은 기계 미리 선택용으로만 사용)
  const [inLobby, setInLobby] = useState<boolean>(() => LOBBY_ENABLED);
  // 12-06: 로비 → 게임으로 들어갈 때 보던 스크롤 위치를 기억했다가 [로비로 나가기] 때 그대로 돌려놓는다
  const lobbyScrollY = useRef<number | null>(null);
  const leaveLobby = () => {
    lobbyScrollY.current = window.scrollY;
    setInLobby(false);
  };
  const backToLobby = () => {
    const y = lobbyScrollY.current;
    setInLobby(true);
    if (y === null) return;
    // 로비(Unity) 화면이 다시 그려지며 높이가 잠깐 바뀌므로 몇 번에 걸쳐 같은 위치로 맞춘다
    const restore = () => window.scrollTo({ top: y, behavior: 'instant' as ScrollBehavior });
    requestAnimationFrame(() => requestAnimationFrame(restore));
    [120, 350, 800].forEach((ms) => setTimeout(restore, ms));
  };
  const [lobbyViewers, setLobbyViewers] = useState<LobbyViewer[]>([]);
  const [medalOpenNonce, setMedalOpenNonce] = useState(0);
  const [isLogsOpen, setIsLogsOpen] = useState(false); // 12-07 로그 보기 (기본 접힘)
  const [pendingLobbyBooth, setPendingLobbyBooth] = useState<string | null>(null); // 12-07 게임 화면 → 로비 부스 바로 열기
  // 다음 순번 예약 대기열 (가챠판별) — /api/gacha/state 폴링으로 갱신
  const [reservations, setReservations] = useState<Record<number, GachaReservationView>>({});
  const [isReserving, setIsReserving] = useState(false);
  const [selectedMachineIndex, setSelectedMachineIndex] = useState<number>(0);
  const machine = useMemo(
    () => machines[selectedMachineIndex] || null,
    [machines, selectedMachineIndex]
  );
  const updateMachineAt = useCallback((idx: number, nextMachine: GachaMachineState) => {
    setMachines((prev) => {
      if (!prev.length) return [nextMachine];
      const copy = [...prev];
      copy[idx] = nextMachine;
      return copy;
    });
  }, []);

  const [ticketsByMember, setTicketsByMember] = useState<Record<string, GachaTicketBalance>>({});
  const [recentWins, setRecentWins] = useState<GachaWinRecord[]>([]);
  const [showAllRecentWins, setShowAllRecentWins] = useState<boolean>(false);
  const [recentWinsPage, setRecentWinsPage] = useState<number>(1);
  // 당첨 현황 전체 건수(서버 집계)와 "더 보기" 페이지 내용 (/api/gacha/wins)
  const [winsFeedTotal, setWinsFeedTotal] = useState<number>(0);
  const [pagedWins, setPagedWins] = useState<GachaWinRecord[] | null>(null);
  // 당첨 현황 / 모든 플레이 현황 탭 (기본: 당첨 현황)
  const [winsTab, setWinsTab] = useState<'wins' | 'plays'>('wins');
  const [recentLogs, setRecentLogs] = useState<RecentLogEntry[]>([]);
  const [totalLogCount, setTotalLogCount] = useState<number>(0);
  const [isRecentLogsExpanded, setIsRecentLogsExpanded] = useState<boolean>(false);
  const [recentLogsPage, setRecentLogsPage] = useState<number>(1);
  const [pagedRecentLogs, setPagedRecentLogs] = useState<RecentLogEntry[]>([]);
  const [isLoadingRecentLogs, setIsLoadingRecentLogs] = useState<boolean>(false);
  const [allRecentLogs, setAllRecentLogs] = useState<RecentLogEntry[]>([]);
  const [allTotalLogCount, setAllTotalLogCount] = useState<number>(0);
  const [isAllLogsExpanded, setIsAllLogsExpanded] = useState<boolean>(false);
  const [allLogsPage, setAllLogsPage] = useState<number>(1);
  const [pagedAllLogs, setPagedAllLogs] = useState<RecentLogEntry[]>([]);
  const [isLoadingAllLogs, setIsLoadingAllLogs] = useState<boolean>(false);
  const [gachaWinStats, setGachaWinStats] = useState<MemberWinStats[]>([]);
  const [usedWinsByMember, setUsedWinsByMember] = useState<Record<string, number>>({});
  const [availableGachaSolByMember, setAvailableGachaSolByMember] = useState<Record<string, number>>({});
  const [mealWinSummaryByMember, setMealWinSummaryByMember] = useState<
    Record<string, { actualWins: number; rewardUsedWins: number; exchangedWins: number; availableMealWins: number }>
  >({});
  const [isExchangingWin, setIsExchangingWin] = useState<boolean>(false);
  const [isExchangingSol, setIsExchangingSol] = useState<boolean>(false);
  const [isSolExchangeModalOpen, setIsSolExchangeModalOpen] = useState<boolean>(false);
  const [solExchangeInput, setSolExchangeInput] = useState<string>('1');
  const [solExchangeError, setSolExchangeError] = useState<string>('');
  // 기본값은 "선택 안 함" — 다른 기기가 쓰는 멤버(예: 첫 번째 멤버)를 자동으로 잡지 않도록
  const [selectedMember, setSelectedMember] = useState<string>('');
  const [claimedMembers, setClaimedMembers] = useState<string[]>([]);
  const [memberClaimNotice, setMemberClaimNotice] = useState<string>('');

  const [isLeaderboardOpen, setIsLeaderboardOpen] = useState<boolean>(false);
  const [isUfoNoticeOpen, setIsUfoNoticeOpen] = useState<boolean>(false);
  const [noticeExpanded, setNoticeExpanded] = useState<Record<'261213' | '261210' | '261203', boolean>>({
    '261213': true,
    '261210': false,
    '261203': false,
  });
  const toggleNoticeCard = (k: '261213' | '261210' | '261203') =>
    setNoticeExpanded((prev) => ({ ...prev, [k]: !prev[k] }));
  const [isWalletOpen, setIsWalletOpen] = useState<boolean>(false);
  const [gachaSeason, setGachaSeason] = useState<{ season: number; startAt: number; prevSeasonWinStats: MemberWinStats[] } | null>(null);
  const [isPrizeInfoOpen, setIsPrizeInfoOpen] = useState<boolean>(false);
  const [isRewardModalOpen, setIsRewardModalOpen] = useState<boolean>(false);
  const [rewardInitialMember, setRewardInitialMember] = useState<string | null>(null);
  const [rewardStartApply, setRewardStartApply] = useState<boolean>(false);

  const [activeTurnId, setActiveTurnId] = useState<string | null>(null);
  const activeTurnIdRef = useRef(activeTurnId);
  activeTurnIdRef.current = activeTurnId;
  const [activeTurnKey, setActiveTurnKey] = useState<string | null>(null);
  // 🧵 12-07 대형 뽑기 줄 끊기: CUT 결과를 서버 줄 체력에 반영 (턴당 1번, 서버가 잠금으로 검증)
  const cutPostRef = useRef({ member: '', machine: 0 });
  cutPostRef.current = { member: selectedMember, machine: selectedMachineIndex };
  useEffect(() => {
    const on = (e: Event) => {
      const d = (e as CustomEvent).detail || {};
      const turnId = activeTurnIdRef.current;
      if (!d.grade || !turnId) return;
      fetch('/api/gacha/cutrope', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ machineIndex: cutPostRef.current.machine, turnId, member: cutPostRef.current.member, cid: CLIENT_ID, grade: d.grade }),
      }).catch(() => {});
    };
    window.addEventListener('aial-crane-cut', on);
    return () => window.removeEventListener('aial-crane-cut', on);
  }, []);
  const [pendingNextTurnKey, setPendingNextTurnKey] = useState<string | null>(null);
  const [sessionProgress, setSessionProgress] = useState<{
    current: number;
    total: number;
    bonusPlays: number;
  } | null>(null);
  const [isStartModalOpen, setIsStartModalOpen] = useState<boolean>(false);
  const [isNickConfirmOpen, setIsNickConfirmOpen] = useState<boolean>(false);
  const [stateLoaded, setStateLoaded] = useState<boolean>(false);
  const [isMachineSuspended, setIsMachineSuspended] = useState<boolean>(false);
  const [suspendedMachines, setSuspendedMachines] = useState<number[]>([]);
  // 머신 인덱스가 없는 별도 미니게임(777/짱켄맨/파친코)의 개별 운영 중단 목록
  const [suspendedMinigames, setSuspendedMinigames] = useState<string[]>([]);
  // 파친코 기기 공유 턴 락 (피규어/인형 크레인과 동일 — 성공할 때까지 1인 독점, 성공 시 초기화)
  const [pachinkoLock, setPachinkoLock] = useState<{
    active: boolean;
    member: string | null;
    expiresAt: number | null;
  } | null>(null);
  // 선택된 멤버의 파친코 "하루 발사(이용) 한도" 현재 사용량 — /api/gacha/state가 매 폴링마다
  // 서버 기준으로 내려주므로, 새로고침/다른 게임판 이동 후 재진입해도 한도 초과 상태가 즉시 반영된다
  // (예전엔 발사를 한 번 시도해서 실패 응답을 받기 전까지는 버튼이 계속 활성 상태였음 — 그 틈을 노려
  //  재진입할 때마다 1회씩 더 쏘는 악용이 가능했던 버그의 수정)
  const [pachinkoDailyLaunch, setPachinkoDailyLaunch] = useState<{ used: number; limit: number } | null>(
    null
  );
  const [isPresenceOpen, setIsPresenceOpen] = useState<boolean>(false);
  const [activeUsersCount, setActiveUsersCount] = useState<number>(0);
  const [resetCountdownSec, setResetCountdownSec] = useState<number | null>(null);
  const [resetTargetLabel, setResetTargetLabel] = useState<string>('');
  const [isResetLockdown, setIsResetLockdown] = useState<boolean>(false);
  const [pendingMultiPlayCount, setPendingMultiPlayCount] = useState<number | null>(null);
  const [startPlayInput, setStartPlayInput] = useState<string>('1');
  const [startModalError, setStartModalError] = useState<string>('');
  const [isStarting, setIsStarting] = useState<boolean>(false);
  const [isFinishing, setIsFinishing] = useState<boolean>(false);
  const [serverClockOffset, setServerClockOffset] = useState<number>(0);
  const serverClockOffsetRef = useRef<number>(0);
  serverClockOffsetRef.current = serverClockOffset;
  const fetchSeqRef = useRef<number>(0);
  // 12-03: 서버 응답이 폴링 간격(1~2초)보다 느리면 "최신 요청 응답만 반영" 규칙 때문에 모든 응답이 버려져
  // 영원히 로딩에 머물렀다. → 이미 반영한 것보다 새 요청의 응답이면 반영하고, 응답을 기다리는 중엔 주기 폴링을 건너뛴다.
  const appliedSeqRef = useRef<number>(0);
  const stateInFlightRef = useRef<number>(0);
  const logsFetchSeqRef = useRef<number>(0);
  const allLogsFetchSeqRef = useRef<number>(0);
  const [isRefilling, setIsRefilling] = useState<boolean>(false);
  const [isResetting, setIsResetting] = useState<boolean>(false);
  const [isGranting, setIsGranting] = useState<boolean>(false);
  const [statusMessage, setStatusMessage] = useState<string>('');
  const [statusMessageAt, setStatusMessageAt] = useState<number | null>(null);
  useEffect(() => {
    if (statusMessage) {
      setStatusMessageAt(Date.now() + serverClockOffsetRef.current);
    } else {
      setStatusMessageAt(null);
    }
  }, [statusMessage]);
  const [activeWinModal, setActiveWinModal] = useState<GachaWinRecord | null>(null);
  const [activeWinRefundedTickets, setActiveWinRefundedTickets] = useState<number>(0);

  // 초기 로드: URL 쿼리(?member=..., ?machine=...) 및 localStorage 세션 복원
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const paramMember = params.get('member');
    const paramMachine = params.get('machine');

    // 📌 12-06: "내 멤버" 고정 — 이 기기에서 한 번이라도 직접 고른 멤버(aial_home_member · 서버의 기기 기록)가
    // URL ?member= (위너 사이트에서 남의 식사를 등록하면 그 사람 이름이 넘어옴)보다 항상 우선한다.
    const isMem = (n: string | null | undefined): n is string => !!n && MEMBERS.some((m) => m.name === n);
    const useMember = (n: string) => {
      setSelectedMember(n);
      localStorage.setItem('aial_gacha_member', n);
    };
    const home = localStorage.getItem('aial_home_member');
    if (isMem(home)) {
      useMember(home);
    } else {
      // 이 기기 기록이 없으면 일단 URL·이전 값으로 보여 주고, 서버의 기기 기록(기기 id → User-Agent·IP)이 있으면 그걸로 바꾼다
      const savedMem = localStorage.getItem('aial_gacha_member');
      if (isMem(paramMember)) useMember(paramMember);
      else if (isMem(savedMem)) setSelectedMember(savedMem);
      fetch(`/api/gacha/device-member?cid=${encodeURIComponent(CLIENT_ID)}&_t=${Date.now()}`, { cache: 'no-store' })
        .then((r) => r.json())
        .then((d) => {
          if (!isMem(d?.member) || localStorage.getItem('aial_home_member')) return;
          localStorage.setItem('aial_home_member', d.member);
          useMember(d.member);
          // 기기 id 로도 묶어 둔다
          fetch('/api/gacha/device-member', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cid: CLIENT_ID, member: d.member }) }).catch(() => {});
        })
        .catch(() => {});
    }

    const parsedParamIdx = paramMachine !== null ? Number(paramMachine) : NaN;
    if (Number.isInteger(parsedParamIdx) && parsedParamIdx >= 0 && parsedParamIdx < GACHA_MACHINE_COUNT) {
      setSelectedMachineIndex(parsedParamIdx);
      localStorage.setItem('aial_gacha_machine_idx', String(parsedParamIdx));
    } else {
      const savedMachineIdx = Number(localStorage.getItem('aial_gacha_machine_idx'));
      if (Number.isInteger(savedMachineIdx) && savedMachineIdx >= 0 && savedMachineIdx < GACHA_MACHINE_COUNT) {
        setSelectedMachineIndex(savedMachineIdx);
      }
    }

    if (paramMember || paramMachine) {
      window.history.replaceState({}, '', window.location.pathname);
    }

    const savedAdmin =
      sessionStorage.getItem('aial_is_admin') === 'true' ||
      localStorage.getItem('aial_is_admin') === 'true';
    const hasCreds = Boolean(
      (sessionStorage.getItem('aial_admin_id') || localStorage.getItem('aial_admin_id')) &&
        (sessionStorage.getItem('aial_admin_pw') || localStorage.getItem('aial_admin_pw'))
    );
    setIsAdmin(Boolean(savedAdmin && hasCreds));
    setAuthChecked(true);
  }, []);

  const getAdminCreds = () => ({
    adminId: sessionStorage.getItem('aial_admin_id') || localStorage.getItem('aial_admin_id') || '',
    adminPw: sessionStorage.getItem('aial_admin_pw') || localStorage.getItem('aial_admin_pw') || '',
  });

  const handleAdminLogout = () => {
    sessionStorage.removeItem('aial_is_admin');
    sessionStorage.removeItem('aial_admin_id');
    sessionStorage.removeItem('aial_admin_pw');
    localStorage.removeItem('aial_is_admin');
    localStorage.removeItem('aial_admin_id');
    localStorage.removeItem('aial_admin_pw');
    setIsAdmin(false);
  };

  const presenceMetaRef = useRef({
    member: selectedMember,
    machineIndex: selectedMachineIndex,
    playing: false,
    lobby: inLobby,
    view: 'machine',
  });
  useEffect(() => {
    presenceMetaRef.current = {
      member: selectedMember,
      machineIndex: selectedMachineIndex,
      playing: Boolean(activeTurnId),
      lobby: inLobby,
      view: gameView, // 12-07: 지금 보고 있는 게임 (로비에서 내 캐릭을 그 게임 앞에 세움)
    };
  }, [selectedMember, selectedMachineIndex, activeTurnId, inLobby, gameView]);

  useEffect(() => {
    if (!showAllRecentWins) {
      setPagedWins(null);
      return;
    }
    let cancelled = false;
    const PAGE = 10;
    fetch(`/api/gacha/wins?offset=${(Math.max(1, recentWinsPage) - 1) * PAGE}&limit=${PAGE}`, { cache: 'no-store' })
      .then((r) => r.json())
      .then((d) => {
        if (cancelled || !d?.success || !Array.isArray(d.items)) return;
        setPagedWins(d.items.map((w: any) => (w.kind === 'minigame' ? minigameWinToRecord(w) : w)));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [showAllRecentWins, recentWinsPage, winsFeedTotal]);

  // 🎬 리플레이 재생 (당첨 현황·모든 플레이 현황 공용)
  const playReplay = useCallback(
    (replayId: string) => {
      if (inLobby) {
        // 로비에서는 크레인 화면이 없으므로 로비를 나간 뒤 크레인 화면이 뜨면 재생 (RapierUfoMachine3D 마운트 시 처리)
        (window as any).__aialPendingReplay = replayId;
        leaveLobby();
        setTimeout(() => document.getElementById('aial-machine-stage')?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 400);
        return;
      }
      document.getElementById('aial-machine-stage')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      window.dispatchEvent(new CustomEvent('aial-play-replay', { detail: { replayId } }));
    },
    [inLobby]
  );

  const fetchState = useCallback(async () => {
    const reqSeq = ++fetchSeqRef.current;
    stateInFlightRef.current += 1;
    try {
      const meta = presenceMetaRef.current;
      const qs = new URLSearchParams({
        _t: String(Date.now()),
        engine: meta.lobby ? 'Lobby' : 'Unity',
        machine: String(meta.machineIndex),
        member: meta.member || '',
        playing: meta.playing ? '1' : '0',
        view: meta.lobby ? '' : meta.view || 'machine',
        cid: CLIENT_ID,
        lite: '1', // 당첨 기록은 최근 몇 건만 (전체는 /api/gacha/wins 페이지 조회)
      });
      const resp = await fetch(`/api/gacha/state?${qs.toString()}`, { cache: 'no-store' });
      const data = await resp.json();
      if (reqSeq < appliedSeqRef.current) return; // 이미 더 새 응답을 반영함
      appliedSeqRef.current = reqSeq;
      if (data.success) {
        if (typeof data.serverNow === 'number') {
          setServerClockOffset(data.serverNow - Date.now());
        }
        if (typeof data.activeUsersCount === 'number') {
          setActiveUsersCount(data.activeUsersCount);
        }
        if (Array.isArray(data.viewers)) setLobbyViewers(data.viewers as LobbyViewer[]);
        if (Array.isArray(data.claimedMembers)) setClaimedMembers(data.claimedMembers as string[]);
        if (data.machineOps && typeof data.machineOps.suspended === 'boolean') {
          setIsMachineSuspended(data.machineOps.suspended);
          setSuspendedMachines(
            Array.isArray(data.machineOps.suspendedMachines)
              ? data.machineOps.suspendedMachines
              : []
          );
          setSuspendedMinigames(
            Array.isArray(data.machineOps.suspendedMinigames)
              ? data.machineOps.suspendedMinigames
              : []
          );
        }
        if (data.pachinkoLock) {
          setPachinkoLock(data.pachinkoLock);
        }
        if (
          data.pachinkoDailyLaunch &&
          typeof data.pachinkoDailyLaunch.used === 'number' &&
          typeof data.pachinkoDailyLaunch.limit === 'number'
        ) {
          setPachinkoDailyLaunch(data.pachinkoDailyLaunch);
        } else {
          setPachinkoDailyLaunch(null);
        }
        if (data.reservations && typeof data.reservations === 'object') {
          setReservations(data.reservations as Record<number, GachaReservationView>);
        }
        if (Array.isArray(data.machines) && data.machines.length > 0) {
          setMachines(data.machines);
        } else if (data.machine) {
          setMachines([data.machine]);
        }
        setTicketsByMember(data.ticketsByMember || {});
        {
          // SOL 당첨(gacha_wins) + 미니게임 당첨(가챠권·쇠구슬 보상) 피드를 시간순으로 합침
          const solWins: GachaWinRecord[] = Array.isArray(data.recentWins) ? data.recentWins : [];
          const miniWins: GachaWinRecord[] = Array.isArray(data.minigameWins)
            ? data.minigameWins.map(minigameWinToRecord)
            : [];
          if (typeof data.winsFeedTotal === 'number') setWinsFeedTotal(data.winsFeedTotal);
          setRecentWins([...solWins, ...miniWins].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0)));
        }
        if (Array.isArray(data.recentLogs)) {
          if (
            typeof data.recentLogsMachineIndex !== 'number' ||
            data.recentLogsMachineIndex === presenceMetaRef.current.machineIndex
          ) {
            setRecentLogs(data.recentLogs);
            if (typeof data.totalLogCount === 'number') {
              setTotalLogCount(data.totalLogCount);
            }
          }
        }
        if (Array.isArray(data.allRecentLogs)) {
          setAllRecentLogs(data.allRecentLogs);
          if (typeof data.allTotalLogCount === 'number') {
            setAllTotalLogCount(data.allTotalLogCount);
          }
        }
        if (data.gachaSeason) setGachaSeason(data.gachaSeason);
        if (Array.isArray(data.gachaWinStats)) {
          setGachaWinStats(data.gachaWinStats);
        }
        if (data.usedWinsByMember) {
          setUsedWinsByMember(data.usedWinsByMember);
        }
        if (data.availableGachaSolByMember) {
          setAvailableGachaSolByMember(data.availableGachaSolByMember);
        }
        if (data.mealWinSummaryByMember) {
          setMealWinSummaryByMember(data.mealWinSummaryByMember);
        }
      } else {
        console.warn('gacha/state responded with success=false:', data?.message);
      }
      // success 여부와 무관하게 로딩 스피너는 반드시 해제 (영구 로딩 방지)
      setStateLoaded(true);
    } catch (e) {
      console.warn('Failed to fetch gacha state:', e);
      setStateLoaded(true);
    } finally {
      stateInFlightRef.current = Math.max(0, stateInFlightRef.current - 1);
    }
  }, []);

  // 끌어당겨 새로고침 (Pull to Refresh) 상태
  const [pullDistance, setPullDistance] = useState<number>(0);
  const [isPullRefreshing, setIsPullRefreshing] = useState<boolean>(false);
  const [pullState, setPullState] = useState<'pull' | 'ready' | 'refreshing' | 'complete'>('pull');

  const touchStartRef = useRef<{ y: number; x: number; active: boolean }>({ y: 0, x: 0, active: false });
  const mouseStartRef = useRef<{ y: number; active: boolean }>({ y: 0, active: false });
  const isDraggingRef = useRef<boolean>(false);
  const pullDistanceRef = useRef<number>(0);

  useEffect(() => {
    pullDistanceRef.current = pullDistance;
  }, [pullDistance]);

  // 새로고침 실행 핸들러 (최신 가챠 상태 패치 및 완료 피드백)
  const triggerPullRefresh = useCallback(async () => {
    setIsPullRefreshing(true);
    setPullState('refreshing');
    setPullDistance(52);

    try {
      if (typeof navigator !== 'undefined' && navigator.vibrate) {
        navigator.vibrate(25);
      }
    } catch {}

    const startTime = Date.now();
    try {
      await fetchState();
    } catch (e) {
      console.warn('Pull-to-refresh fetch failed:', e);
    }

    const elapsed = Date.now() - startTime;
    if (elapsed < 500) {
      await new Promise((r) => setTimeout(r, 500 - elapsed));
    }

    setPullState('complete');
    await new Promise((r) => setTimeout(r, 350));

    setPullDistance(0);
    setIsPullRefreshing(false);
    setPullState('pull');
  }, [fetchState]);

  useEffect(() => {
    // 모달이 열려 있을 때는 새로고침 제스처 비활성화
    const isAnyModalOpen =
      isAdminLoginOpen ||
      isSolExchangeModalOpen ||
      isLeaderboardOpen ||
      isUfoNoticeOpen ||
      isPrizeInfoOpen ||
      isRewardModalOpen ||
      isStartModalOpen ||
      isNickConfirmOpen ||
      isPresenceOpen ||
      !!activeWinModal;

    if (isAnyModalOpen) return;

    const PULL_THRESHOLD = 65;
    const MAX_PULL = 90;

    // 터치 이벤트 핸들러 (모바일/태블릿)
    const handleTouchStart = (e: TouchEvent) => {
      if (window.scrollY > 5) return;
      if (isPullRefreshing) return;

      const touch = e.touches[0];
      touchStartRef.current = {
        y: touch.clientY,
        x: touch.clientX,
        active: true,
      };
      isDraggingRef.current = false;
    };

    const handleTouchMove = (e: TouchEvent) => {
      if (!touchStartRef.current.active) return;
      if (isPullRefreshing) return;

      const touch = e.touches[0];
      const deltaY = touch.clientY - touchStartRef.current.y;
      const deltaX = touch.clientX - touchStartRef.current.x;

      if (window.scrollY > 0) {
        touchStartRef.current.active = false;
        isDraggingRef.current = false;
        setPullDistance(0);
        return;
      }

      // 좌우 스와이프가 상하 드래그보다 큰 경우 제스처 무시
      if (Math.abs(deltaX) > deltaY && !isDraggingRef.current) {
        touchStartRef.current.active = false;
        return;
      }

      if (deltaY > 0) {
        isDraggingRef.current = true;
        if (e.cancelable) {
          e.preventDefault();
        }
        const damped = Math.min(Math.pow(deltaY, 0.82) * 1.6, MAX_PULL);
        setPullDistance(damped);
        setPullState(damped >= PULL_THRESHOLD ? 'ready' : 'pull');
      } else {
        setPullDistance(0);
        setPullState('pull');
      }
    };

    const handleTouchEnd = async () => {
      if (!touchStartRef.current.active && !isDraggingRef.current) return;
      touchStartRef.current.active = false;

      const currentDistance = pullDistanceRef.current;
      if (isDraggingRef.current && currentDistance >= PULL_THRESHOLD) {
        isDraggingRef.current = false;
        await triggerPullRefresh();
      } else {
        isDraggingRef.current = false;
        setPullDistance(0);
        setPullState('pull');
      }
    };

    // 마우스 드래그 핸들러 (데스크톱 마우스 지원)
    const handleMouseDown = (e: MouseEvent) => {
      if (window.scrollY > 5) return;
      if (isPullRefreshing) return;
      const target = e.target as HTMLElement;
      if (target.closest('button, input, textarea, select, a, [role="button"]')) {
        return;
      }
      if (e.clientY > 220) return;

      mouseStartRef.current = { y: e.clientY, active: true };
      isDraggingRef.current = false;
    };

    const handleMouseMove = (e: MouseEvent) => {
      if (!mouseStartRef.current.active) return;
      if (isPullRefreshing) return;

      if (window.scrollY > 0) {
        mouseStartRef.current.active = false;
        isDraggingRef.current = false;
        setPullDistance(0);
        return;
      }

      const deltaY = e.clientY - mouseStartRef.current.y;
      if (deltaY > 8) {
        isDraggingRef.current = true;
        const damped = Math.min(Math.pow(deltaY, 0.82) * 1.6, MAX_PULL);
        setPullDistance(damped);
        setPullState(damped >= PULL_THRESHOLD ? 'ready' : 'pull');
      }
    };

    const handleMouseUp = async () => {
      if (!mouseStartRef.current.active) return;
      mouseStartRef.current.active = false;

      const currentDistance = pullDistanceRef.current;
      if (isDraggingRef.current && currentDistance >= PULL_THRESHOLD) {
        isDraggingRef.current = false;
        await triggerPullRefresh();
      } else {
        isDraggingRef.current = false;
        setPullDistance(0);
        setPullState('pull');
      }
    };

    window.addEventListener('touchstart', handleTouchStart, { passive: true });
    window.addEventListener('touchmove', handleTouchMove, { passive: false });
    window.addEventListener('touchend', handleTouchEnd);
    window.addEventListener('touchcancel', handleTouchEnd);

    window.addEventListener('mousedown', handleMouseDown);
    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);

    return () => {
      window.removeEventListener('touchstart', handleTouchStart);
      window.removeEventListener('touchmove', handleTouchMove);
      window.removeEventListener('touchend', handleTouchEnd);
      window.removeEventListener('touchcancel', handleTouchEnd);

      window.removeEventListener('mousedown', handleMouseDown);
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
    };
  }, [
    isAdminLoginOpen,
    isSolExchangeModalOpen,
    isLeaderboardOpen,
    isUfoNoticeOpen,
    isPrizeInfoOpen,
    isRewardModalOpen,
    isStartModalOpen,
    isNickConfirmOpen,
    isPresenceOpen,
    activeWinModal,
    isPullRefreshing,
    triggerPullRefresh,
  ]);

  const fetchRecentLogsPage = useCallback(async (page: number, targetMachineIdx: number) => {
    const reqSeq = ++logsFetchSeqRef.current;
    setIsLoadingRecentLogs(true);
    try {
      const resp = await fetch(
        `/api/gacha/logs?machine=${targetMachineIdx}&page=${page}&limit=10&_t=${Date.now()}`,
        {
          cache: 'no-store',
        }
      );
      const data = await resp.json();
      if (reqSeq !== logsFetchSeqRef.current) return;
      if (data.success && Array.isArray(data.logs)) {
        setPagedRecentLogs(data.logs);
        if (typeof data.totalCount === 'number') {
          setTotalLogCount(data.totalCount);
        }
      }
    } catch (e) {
      console.warn('Failed to fetch gacha logs page:', e);
    } finally {
      if (reqSeq === logsFetchSeqRef.current) {
        setIsLoadingRecentLogs(false);
      }
    }
  }, []);

  const fetchAllLogsPage = useCallback(async (page: number) => {
    const reqSeq = ++allLogsFetchSeqRef.current;
    setIsLoadingAllLogs(true);
    try {
      const resp = await fetch(`/api/gacha/logs?page=${page}&limit=10&_t=${Date.now()}`, {
        cache: 'no-store',
      });
      const data = await resp.json();
      if (reqSeq !== allLogsFetchSeqRef.current) return;
      if (data.success && Array.isArray(data.logs)) {
        setPagedAllLogs(data.logs);
        if (typeof data.totalCount === 'number') {
          setAllTotalLogCount(data.totalCount);
        }
      }
    } catch (e) {
      console.warn('Failed to fetch all gacha logs page:', e);
    } finally {
      if (reqSeq === allLogsFetchSeqRef.current) {
        setIsLoadingAllLogs(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!isAllLogsExpanded) return;
    if (allLogsPage === 1) {
      setPagedAllLogs(allRecentLogs);
    } else {
      fetchAllLogsPage(allLogsPage);
    }
  }, [isAllLogsExpanded, allLogsPage, allRecentLogs, fetchAllLogsPage]);

  useEffect(() => {
    if (!isRecentLogsExpanded) return;
    if (recentLogsPage === 1) {
      setPagedRecentLogs(recentLogs);
    } else {
      fetchRecentLogsPage(recentLogsPage, selectedMachineIndex);
    }
  }, [isRecentLogsExpanded, recentLogsPage, recentLogs, selectedMachineIndex, fetchRecentLogsPage]);

  const handleSelectMember = async (name: string) => {
    if (name === selectedMember) return;
    // 관리자는 다른 멤버의 제한 초기화 등을 위해 잠금과 무관하게 고를 수 있다 (관리자 선택은 잠금도 걸지 않음)
    if (!isAdmin) {
      try {
        const r = await claimMemberApi('claim', name);
        if (Array.isArray(r.claimedMembers)) setClaimedMembers(r.claimedMembers);
        if (r.success && r.ok === false) {
          setMemberClaimNotice(r.message || `${name}님은 지금 다른 기기에서 접속 중이에요.`);
          return;
        }
      } catch {
        /* 네트워크 오류 시에는 막지 않음 (하트비트가 다시 확인) */
      }
      if (selectedMember) claimMemberApi('release', selectedMember).catch(() => {});
    }
    setMemberClaimNotice('');
    setSelectedMember(name);
    localStorage.setItem('aial_gacha_member', name);
    // 📌 직접 고른 멤버 = 이 기기의 "내 멤버" (마지막으로 직접 고른 멤버가 계속 유지됨)
    localStorage.setItem('aial_home_member', name);
    fetch('/api/gacha/device-member', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cid: CLIENT_ID, member: name }) }).catch(() => {});
  };

  // 🔒 선택한 멤버를 10초마다 잡아 둔다. 그 사이 다른 기기가 가져갔으면(예: 오래 자리를 비움) 선택을 해제한다.
  useEffect(() => {
    if (!selectedMember || isAdmin) return;
    let stop = false;
    const beat = async () => {
      try {
        const r = await claimMemberApi('claim', selectedMember);
        if (stop) return;
        if (Array.isArray(r.claimedMembers)) setClaimedMembers(r.claimedMembers);
        if (r.success && r.ok === false && !activeTurnIdRef.current) {
          setSelectedMember('');
          localStorage.removeItem('aial_gacha_member');
          setMemberClaimNotice(`${selectedMember}님은 지금 다른 기기에서 접속 중이라 선택이 해제됐어요. 내 이름을 다시 골라주세요.`);
        }
      } catch {
        /* 다음 주기에 재시도 */
      }
    };
    beat();
    const t = setInterval(beat, 10_000);
    const onHide = () => {
      try {
        navigator.sendBeacon('/api/gacha/member-claim', JSON.stringify({ action: 'release', member: selectedMember, cid: CLIENT_ID }));
      } catch {
        /* 무시 */
      }
    };
    window.addEventListener('pagehide', onHide);
    return () => {
      stop = true;
      clearInterval(t);
      window.removeEventListener('pagehide', onHide);
    };
  }, [selectedMember, isAdmin]);

  const selectedBalance = useMemo(() => {
    return (
      ticketsByMember[selectedMember] || {
        member: selectedMember,
        tickets: 0,
        totalEarned: 0,
        totalPlayed: 0,
        totalWins: 0,
        pachinkoBalls: 0,
        updatedAt: 0,
      }
    );
  }, [ticketsByMember, selectedMember]);

  const myAvailableGachaCount = useMemo(() => {
    const stat = gachaWinStats.find((s) => s.member === selectedMember);
    if (!stat) return 0;
    const used = usedWinsByMember[selectedMember] || 0;
    return Math.max(0, stat.totalWins - used);
  }, [gachaWinStats, usedWinsByMember, selectedMember]);

  const myAvailableGachaSol = useMemo(() => {
    if (typeof availableGachaSolByMember[selectedMember] === 'number') {
      return availableGachaSolByMember[selectedMember];
    }
    return Number((myAvailableGachaCount * 0.01).toFixed(4));
  }, [availableGachaSolByMember, selectedMember, myAvailableGachaCount]);

  const handleOpenGachaReward = (member: string, startApply = false) => {
    setIsLeaderboardOpen(false);
    setRewardInitialMember(member);
    setRewardStartApply(startApply);
    setIsRewardModalOpen(true);
  };

  const lockedByOther = useMemo(() => {
    if (!machine?.lock?.active) return null;
    if (activeTurnId && machine.lock.turnId === activeTurnId) return null;
    const approxServerNow = Date.now() + serverClockOffset;
    if (machine.lock.expiresAt && machine.lock.expiresAt < approxServerNow) return null;
    return machine.lock.member || '다른 멤버';
  }, [machine, activeTurnId, serverClockOffset]);

  const pachinkoLockedByOther = useMemo(() => {
    if (!pachinkoLock?.active) return null;
    const approxServerNow = Date.now() + serverClockOffset;
    if (pachinkoLock.expiresAt && pachinkoLock.expiresAt < approxServerNow) return null;
    if (pachinkoLock.member === selectedMember) return null;
    return pachinkoLock.member || '다른 멤버';
  }, [pachinkoLock, selectedMember, serverClockOffset]);

  const otherSessionProgress = useMemo(() => {
    if (!lockedByOther || !machine?.lock) return null;
    const total = Number(machine.lock.totalPlays) || 1;
    const current = Math.min(total, Math.max(1, Number(machine.lock.shotIndex) || 1));
    if (total <= 1) return null;
    return { current, total };
  }, [lockedByOther, machine]);

  useEffect(() => {
    fetchState();
  }, [fetchState]);

  useEffect(() => {
    if (activeTurnId || isStarting || isFinishing) return;
    const intervalMs = lockedByOther ? 1000 : 2000;
    const timer = setInterval(() => {
      if (stateInFlightRef.current > 0) return; // 앞 요청이 아직 안 끝남 (서버가 느릴 때 요청이 쌓이지 않게)
      fetchState();
    }, intervalMs);
    return () => clearInterval(timer);
  }, [activeTurnId, isStarting, isFinishing, lockedByOther, fetchState]);

  const handleSelectMachine = useCallback(
    (nextIdx: number) => {
      if (activeTurnId || isStarting || isFinishing) return;
      const wrapped = ((nextIdx % GACHA_MACHINE_COUNT) + GACHA_MACHINE_COUNT) % GACHA_MACHINE_COUNT;
      presenceMetaRef.current = { ...presenceMetaRef.current, machineIndex: wrapped };
      setSelectedMachineIndex(wrapped);
      setStatusMessage('');
      setRecentLogs([]);
      setPagedRecentLogs([]);
      setTotalLogCount(0);
      setRecentLogsPage(1);
      localStorage.setItem('aial_gacha_machine_idx', String(wrapped));
      fetchState();
    },
    [activeTurnId, isStarting, isFinishing, fetchState]
  );

  const handlePrevMachine = useCallback(() => {
    handleSelectMachine(selectedMachineIndex - 1);
  }, [handleSelectMachine, selectedMachineIndex]);

  const handleNextMachine = useCallback(() => {
    handleSelectMachine(selectedMachineIndex + 1);
  }, [handleSelectMachine, selectedMachineIndex]);

  const isSelectedMachineSuspended = useMemo(
    () => suspendedMachines.includes(selectedMachineIndex),
    [suspendedMachines, selectedMachineIndex]
  );

  const machineSummaries = useMemo(() => {
    const approxNow = Date.now() + serverClockOffset;
    const suspSet = new Set(suspendedMachines);
    return Array.from({ length: GACHA_MACHINE_COUNT }, (_, idx) => {
      const m = machines[idx];
      const suspended = suspSet.has(idx);
      const hasStock = suspended ? false : m ? (m.items?.length ?? 0) > 0 : true;
      const lockedBy =
        !suspended &&
        m?.lock?.active &&
        !(activeTurnId && m.lock.turnId === activeTurnId) &&
        (!m.lock.expiresAt || m.lock.expiresAt >= approxNow)
          ? m.lock.member || '다른 멤버'
          : null;
      const resv = reservations[idx];
      const hold = resv?.hold && resv.hold.until > approxNow ? resv.hold : null;
      return {
        index: idx,
        shortName: GACHA_SLOT_SHORT_LABELS[idx] || `${idx + 1}번`,
        hasStock,
        lockedBy,
        suspended,
        queue: resv?.queue || [],
        hold,
      };
    });
  }, [machines, serverClockOffset, activeTurnId, suspendedMachines, reservations]);

  // 현재 가챠판 예약 현황 / 내 시작권
  const selectedReservation = machineSummaries[selectedMachineIndex] || null;
  const reservedForOther =
    selectedReservation?.hold && selectedReservation.hold.member !== selectedMember
      ? selectedReservation.hold.member
      : null;
  const myHoldMachine = useMemo(() => {
    const hit = machineSummaries.find((m) => m.hold && m.hold.member === selectedMember);
    return hit ? { index: hit.index, until: hit.hold!.until } : null;
  }, [machineSummaries, selectedMember]);

  const handleReserve = useCallback(
    async (action: 'join' | 'leave') => {
      if (isReserving) return;
      setIsReserving(true);
      try {
        const resp = await fetch('/api/gacha/reserve', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ member: selectedMember, machineIndex: selectedMachineIndex, action }),
        });
        const data = await resp.json().catch(() => ({}));
        if (data?.reservation) {
          setReservations((prev) => ({ ...prev, [selectedMachineIndex]: data.reservation }));
        }
        if (data?.message) setStatusMessage(data.message);
        else if (action === 'leave') setStatusMessage('예약을 취소했습니다.');
        fetchState();
      } catch {
        setStatusMessage('예약 처리 중 오류가 발생했습니다.');
      } finally {
        setIsReserving(false);
      }
    },
    [isReserving, selectedMember, selectedMachineIndex, fetchState]
  );

  // 전 기기 또는 현재 기기 운영 중단 전환 시 진행 중인 로컬 턴 및 조작 모달 즉시 강제 종료
  useEffect(() => {
    if (!isMachineSuspended && !isSelectedMachineSuspended) return;
    setActiveTurnId(null);
    setActiveTurnKey(null);
    setPendingNextTurnKey(null);
    setSessionProgress(null);
    setIsStartModalOpen(false);
    setIsNickConfirmOpen(false);
    setIsSolExchangeModalOpen(false);
    setPendingMultiPlayCount(null);
  }, [isMachineSuspended, isSelectedMachineSuspended]);

  // 8초마다 하트비트 전송 (운영 중단 503 응답 시 즉시 턴 종료)
  useEffect(() => {
    if (!activeTurnId) return;
    const hb = setInterval(async () => {
      try {
        const resp = await fetch('/api/gacha/heartbeat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            turnId: activeTurnId,
            member: selectedMember,
            machineIndex: selectedMachineIndex,
            engine: 'Unity',
            cid: CLIENT_ID,
          }),
        });
        if (resp.status === 503) {
          setIsMachineSuspended(true);
          setActiveTurnId(null);
          setActiveTurnKey(null);
          setPendingNextTurnKey(null);
          setSessionProgress(null);
          fetchState();
        }
      } catch {}
    }, 8000);
    return () => clearInterval(hb);
  }, [activeTurnId, selectedMember, selectedMachineIndex, fetchState]);

  // 정기 자동 리셋(10:30, 14:00, 23:00 KST) 10초 전 카운트다운 브로드캐스트 & 5초 전 락다운
  useEffect(() => {
    let lastTriggeredResetTs = 0;
    const tick = () => {
      const approxNow = Date.now() + serverClockOffset;
      const next = getNextScheduledResetKst(approxNow);
      const diffMs = next.ts - approxNow;

      // 리셋 직후 2초간 락다운 유지하며 최신 상태 자동 동기화
      if (lastTriggeredResetTs > 0 && approxNow - lastTriggeredResetTs < 2200) {
        setResetCountdownSec(0);
        setIsResetLockdown(true);
        return;
      }

      if (diffMs > 0 && diffMs <= 10000) {
        const sec = Math.max(1, Math.min(10, Math.ceil(diffMs / 1000)));
        setResetCountdownSec(sec);
        setResetTargetLabel(next.label);
        setIsResetLockdown(diffMs <= 5000);
        if (diffMs <= 5000) {
          setIsStartModalOpen(false);
          setIsNickConfirmOpen(false);
          setPendingMultiPlayCount(null);
        }
        if (diffMs <= 350 && lastTriggeredResetTs !== next.ts) {
          lastTriggeredResetTs = next.ts;
          setTimeout(() => fetchState(), 600);
          setTimeout(() => fetchState(), 2300);
        }
      } else {
        setResetCountdownSec(null);
        setIsResetLockdown(false);
      }
    };
    tick();
    const timer = setInterval(tick, 250);
    return () => clearInterval(timer);
  }, [serverClockOffset, fetchState]);

  const hasConfirmedNickOnDevice = () => {
    try {
      const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
      return Boolean(ua && localStorage.getItem(NICK_CONFIRMED_UA_KEY) === ua);
    } catch {
      return false;
    }
  };

  const openStartModalDirectly = () => {
    setStartPlayInput('1');
    setStartModalError('');
    setIsStartModalOpen(true);
  };

  const handleConfirmDeviceNick = () => {
    try {
      const ua = typeof navigator !== 'undefined' ? navigator.userAgent : '';
      if (ua) localStorage.setItem(NICK_CONFIRMED_UA_KEY, ua);
    } catch {}
    setIsNickConfirmOpen(false);
    openStartModalDirectly();
  };

  const handleOpenStartModal = () => {
    if (isStarting || isFinishing || activeTurnId || lockedByOther || isMachineSuspended || isResetLockdown) return;
    if (reservedForOther) {
      setStatusMessage(`예약자 ${reservedForOther}님의 차례입니다. 잠시만 기다려주세요!`);
      return;
    }
    if (selectedMachineIndex === 19 && (machine?.seesawUsedWeights?.length ?? 0) >= 3) {
      setStatusMessage('[20번 가챠판] 텐조인 아스카(시소)의 자석 추가 모두 소진되어 리필 대기 중입니다.');
      return;
    }
    if (selectedBalance.tickets < 1) {
      setStatusMessage(`${selectedMember}님의 보유 가챠권이 부족합니다.`);
      return;
    }
    if (!hasConfirmedNickOnDevice()) {
      setIsNickConfirmOpen(true);
      return;
    }
    openStartModalDirectly();
  };

  const handleStartTurn = async (requestedPlayCount: number, confirmedMultiWarning = false) => {
    if (isStarting || isFinishing || activeTurnId || lockedByOther || isMachineSuspended || isResetLockdown) return;
    if (reservedForOther) {
      setStartModalError(`예약자 ${reservedForOther}님의 차례입니다.`);
      return;
    }
    const maxTickets = selectedBalance.tickets;
    if (!Number.isInteger(requestedPlayCount) || requestedPlayCount < 1) {
      setStartModalError('1 이상의 숫자를 입력해주세요.');
      return;
    }
    if (requestedPlayCount > maxTickets) {
      setStartModalError(`보유 가챠권(${maxTickets}장)을 초과하여 입력할 수 없습니다.`);
      return;
    }

    if (requestedPlayCount >= 2 && !confirmedMultiWarning) {
      setPendingMultiPlayCount(requestedPlayCount);
      return;
    }

    setPendingMultiPlayCount(null);
    setStartModalError('');
    setStatusMessage('');
    try {
      setIsStarting(true);
      const resp = await fetch('/api/gacha/start', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          member: selectedMember,
          cid: CLIENT_ID,
          playCount: requestedPlayCount,
          machineIndex: selectedMachineIndex,
        }),
      });
      const data = await resp.json();
      if (!resp.ok || !data.success) {
        setStartModalError(data.message || '가챠를 시작할 수 없습니다.');
        setStatusMessage(data.message || '가챠를 시작할 수 없습니다.');
        await fetchState();
        return;
      }

      if (typeof data.serverNow === 'number') {
        setServerClockOffset(data.serverNow - Date.now());
      }
      setIsStartModalOpen(false);
      if (data.machine) updateMachineAt(selectedMachineIndex, data.machine);
      if (data.ticketsByMember) setTicketsByMember(data.ticketsByMember);
      const total = Number(data.totalPlays) || requestedPlayCount;
      const bonus = Number(data.bonusPlays) || 0;
      setSessionProgress({ current: 1, total, bonusPlays: bonus });
      setPendingNextTurnKey(null);
      setActiveTurnId(data.turnId);
      setActiveTurnKey(`${data.turnId}_s1`);
      if (bonus > 0) {
        setStatusMessage(
          `🔥 ${selectedMember}님 연속 ${requestedPlayCount}가챠 시작! (+${bonus}회 무료 보너스 → 총 ${total}회 연속 플레이)`
        );
      } else if (total > 1) {
        setStatusMessage(`🕹️ ${selectedMember}님 ${total}회 연속 가챠를 시작합니다!`);
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : '가챠 시작 오류';
      setStartModalError(msg);
      setStatusMessage(msg);
    } finally {
      setIsStarting(false);
    }
  };

  // 예약 차례가 오면: 해당 가챠판으로 자동 이동 + 시작 창 자동 오픈 (바로 참여)
  const openStartModalRef = useRef(handleOpenStartModal);
  openStartModalRef.current = handleOpenStartModal;
  const lastHoldKeyRef = useRef('');
  const [autoOpenForMachine, setAutoOpenForMachine] = useState<number | null>(null);
  useEffect(() => {
    if (!myHoldMachine) {
      lastHoldKeyRef.current = '';
      return;
    }
    const key = `${myHoldMachine.index}:${myHoldMachine.until}`;
    if (lastHoldKeyRef.current === key) return;
    if (activeTurnId || isStarting || isFinishing) return;
    lastHoldKeyRef.current = key;
    if (selectedMachineIndex !== myHoldMachine.index) handleSelectMachine(myHoldMachine.index);
    const remain = Math.max(1, Math.ceil((myHoldMachine.until - (Date.now() + serverClockOffset)) / 1000));
    setStatusMessage(
      `🎉 예약하신 [${myHoldMachine.index + 1}번 가챠판] 차례입니다! ${remain}초 안에 시작하지 않으면 다음 순번으로 넘어갑니다.`
    );
    try {
      navigator.vibrate?.([90, 60, 90]);
    } catch {}
    setAutoOpenForMachine(myHoldMachine.index);
  }, [myHoldMachine, activeTurnId, isStarting, isFinishing, selectedMachineIndex, handleSelectMachine, serverClockOffset]);
  useEffect(() => {
    if (autoOpenForMachine === null) return;
    if (selectedMachineIndex !== autoOpenForMachine || lockedByOther) return;
    setAutoOpenForMachine(null);
    openStartModalRef.current();
  }, [autoOpenForMachine, selectedMachineIndex, lockedByOther]);

  const handleTurnFinish = useCallback(
    async (payload: TurnFinishPayload) => {
      const turnId = activeTurnId;
      if (!turnId) return;

      setIsFinishing(true);
      let keepSession = false;
      try {
        const resp = await fetch('/api/gacha/finish', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            turnId,
            member: selectedMember,
            cid: CLIENT_ID,
            machineIndex: selectedMachineIndex,
            updatedItems: payload.updatedItems,
            wonItemIds: payload.wonItemIds,
            actionSummary: payload.actionSummary,
            ...(Array.isArray(payload.seesawUsedWeights) ? { seesawUsedWeights: payload.seesawUsedWeights } : {}),
            ...(Array.isArray(payload.clearedMagnetBalls) ? { clearedMagnetBalls: payload.clearedMagnetBalls } : {}),
          }),
        });
        const data = await resp.json();
        if (data.success) {
          if (typeof data.serverNow === 'number') {
            setServerClockOffset(data.serverNow - Date.now());
          }
          if (data.machine) updateMachineAt(selectedMachineIndex, data.machine);
          if (data.ticketsByMember) setTicketsByMember(data.ticketsByMember);

          const hasWon = Array.isArray(data.wonRecords) && data.wonRecords.length > 0;
          if (hasWon) {
            setActiveWinModal(data.wonRecords[0]);
            setActiveWinRefundedTickets(Number(data.refundedTickets) || 0);
            const refundText =
              data.refundedTickets > 0
                ? ` (조기 당첨으로 미사용 가챠권 ${data.refundedTickets}장 자동 반환)`
                : '';
            setStatusMessage(
              `🎉 축하합니다! ${selectedMember}님이 ${data.wonRecords.map((w: GachaWinRecord) => `${w.rarity === 'rainbow' ? '🌈 무지개 ' : w.rarity === 'gold' ? '✨ 황금 ' : ''}${w.boxLabel}`).join(', ')}을 뽑았습니다!${refundText}`
            );
          }

          if (data.sessionContinue && data.nextShotIndex > 0) {
            keepSession = true;
            const nextKey = `${turnId}_s${data.nextShotIndex}`;
            const total = Number(data.totalPlays) || 1;
            const bonus = Number(data.bonusPlays) || 0;
            setSessionProgress({
              current: data.nextShotIndex,
              total,
              bonusPlays: bonus,
            });
            if (!hasWon) {
              setStatusMessage(
                `🔥 연속 가챠 ${data.nextShotIndex}/${total}회차 진행 중!${
                  bonus > 0 && data.nextShotIndex > total - bonus ? ' (🎁 보너스 무료 회차!)' : ''
                }`
              );
              setActiveTurnKey(nextKey);
            } else {
              setPendingNextTurnKey(nextKey);
            }
          } else {
            if (!hasWon) {
              if (data.refundedTickets > 0) {
                const reasonText = data.seesawOutOfWeights
                  ? '시소 자석 추 3개를 모두 소진하여'
                  : '남은 상품이 없어';
                setStatusMessage(
                  `⚖️ ${reasonText} 연속 가챠가 조기 종료되었습니다. 미사용 가챠권 ${data.refundedTickets}장이 자동 반환되었습니다!`
                );
                setTimeout(() => {
                  alert(`${reasonText} 연속 가챠가 조기 종료되었습니다.\n미사용 가챠권 ${data.refundedTickets}장이 자동 반환되었습니다!`);
                }, 80);
              } else {
                setStatusMessage('상자가 이동되어 모든 플레이어에게 반영되었습니다!');
              }
            } else if (data.seesawOutOfWeights && data.refundedTickets > 0) {
              setStatusMessage(
                `🎉 당첨! (시소 자석 추 모두 소진으로 조기 종료 · 미사용 가챠권 ${data.refundedTickets}장 자동 반환)`
              );
            }
            await fetchState();
          }
        } else {
          setStatusMessage(data.message || '결과 반영 실패');
          await fetchState();
        }
      } catch {
        setStatusMessage('결과 저장 중 오류가 발생했습니다.');
        await fetchState();
      } finally {
        if (!keepSession) {
          setActiveTurnId(null);
          setActiveTurnKey(null);
          setPendingNextTurnKey(null);
          setSessionProgress(null);
        }
        setIsFinishing(false);
      }
    },
    [activeTurnId, selectedMember, selectedMachineIndex, fetchState, updateMachineAt]
  );

  const handleAdminRefill = async () => {
    const curCount = machine?.items?.length ?? 0;
    const fullCount = getMachineFullItemCount(selectedMachineIndex);
    const label = getMachineLabel(selectedMachineIndex);
    if (curCount >= fullCount) {
      setStatusMessage(`[${selectedMachineIndex + 1}번 가챠판] ${label}은(는) 이미 상품이 채워져 있습니다.`);
      return;
    }
    if (!confirm(`[${selectedMachineIndex + 1}번 가챠판] ${label}을(를) 새로 리필하시겠습니까?`)) return;
    try {
      setIsRefilling(true);
      const { adminId, adminPw } = getAdminCreds();
      const resp = await fetch('/api/gacha/refill', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-id': adminId,
          'x-admin-pw': adminPw,
        },
        body: JSON.stringify({
          adminId,
          adminPw,
          machineIndex: selectedMachineIndex,
        }),
      });
      const data = await resp.json();
      if (data.success) {
        if (Array.isArray(data.machines)) setMachines(data.machines);
        else if (data.machine) updateMachineAt(selectedMachineIndex, data.machine);
        setStatusMessage(data.message || '📦 현재 가챠판이 새로 리필되었습니다!');
      } else {
        setStatusMessage(data.message || '리필 실패');
      }
    } finally {
      setIsRefilling(false);
    }
  };

  // 📦 12-07 관리자 [상품 리필] (게임 화면, 로비로 나가기 위): 모자라면 리필(새 상품이 처음 자리에), 가득 차 있으면 원위치 정렬
  const [isRestocking, setIsRestocking] = useState(false);
  const handleAdminRestock = async (target: 'machine' | 'medal') => {
    if (isRestocking) return;
    const { adminId, adminPw } = getAdminCreds();
    const headers = { 'Content-Type': 'application/json', 'x-admin-id': adminId, 'x-admin-pw': adminPw };
    try {
      setIsRestocking(true);
      if (target === 'medal') {
        if (!confirm('메달 푸셔 상품 캡슐 3개를 리필하고 원위치할까요? (메달 더미는 그대로)')) return;
        const d = await (await fetch('/api/gacha/medal', { method: 'POST', headers, body: JSON.stringify({ action: 'admin_refill', adminId, adminPw }) })).json();
        setStatusMessage(d.message || (d.success ? '📦 리필 완료' : '리필 실패'));
        if (d.success) window.dispatchEvent(new Event('aial-medal-admin-refill'));
        alert(d.message || (d.success ? '리필 완료' : '리필 실패'));
        return;
      }
      const idx = selectedMachineIndex;
      const label = getMachineLabel(idx);
      const cur = machine?.items?.length ?? 0;
      const full = getMachineFullItemCount(idx);
      const lockMember = machine?.lock?.active ? machine.lock.member : null;
      const hasUsedSeesawWeights = idx === 19 && Array.isArray(machine?.seesawUsedWeights) && machine.seesawUsedWeights.length > 0;
      const hasClearedMagnetBalls = idx === 20 && Array.isArray(machine?.clearedMagnetBalls) && machine.clearedMagnetBalls.length > 0;
      const emptyCapsulePrizes =
        idx === 14 &&
        Array.isArray(machine?.items) &&
        !machine.items.some((it) => !String(it?.label || '').includes('꽝'));
      const needRefill = cur < full || hasUsedSeesawWeights || hasClearedMagnetBalls || emptyCapsulePrizes;
      const what = needRefill ? `리필 (${cur}/${full}개 → ${full}개, 처음 자리에 새로 배치)` : `원위치 정렬 (${cur}/${full}개 가득 참)`;
      if (!confirm(`[${idx + 1}번] ${label}
${what} 할까요?${lockMember ? `

⚠️ 지금 ${lockMember}님이 플레이 중이에요. 진행하면 그 판이 끝납니다.` : ''}`)) return;
      const d = await (
        await fetch(needRefill ? '/api/gacha/refill' : '/api/gacha/reset', { method: 'POST', headers, body: JSON.stringify({ adminId, adminPw, machineIndex: idx }) })
      ).json();
      if (d.success) {
        if (Array.isArray(d.machines)) setMachines(d.machines);
        else if (d.machine) updateMachineAt(idx, d.machine);
        if (!needRefill) setActiveTurnId(null);
      }
      setStatusMessage(d.message || (d.success ? '📦 완료' : '실패'));
      alert(d.message || (d.success ? '완료' : '실패'));
    } catch {
      alert('요청 실패 — 잠시 후 다시 시도해 주세요.');
    } finally {
      setIsRestocking(false);
    }
  };

  const handleAdminReset = async () => {
    const currentCount = machine?.items?.length || 0;
    if (currentCount === 0) {
      setStatusMessage('현재 가챠판에 남은 상품이 없습니다. [가챠판 리필] 버튼을 눌러주세요.');
      return;
    }
    if (
      !confirm(
        `[${selectedMachineIndex + 1}번 가챠판] ${getMachineLabel(selectedMachineIndex)}을(를) 중앙 정위치로 재정렬하시겠습니까?`
      )
    )
      return;
    try {
      setIsResetting(true);
      const { adminId, adminPw } = getAdminCreds();
      const resp = await fetch('/api/gacha/reset', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-id': adminId,
          'x-admin-pw': adminPw,
        },
        body: JSON.stringify({
          adminId,
          adminPw,
          machineIndex: selectedMachineIndex,
        }),
      });
      const data = await resp.json();
      if (data.success) {
        if (Array.isArray(data.machines)) setMachines(data.machines);
        else if (data.machine) updateMachineAt(selectedMachineIndex, data.machine);
        setActiveTurnId(null);
        setStatusMessage(data.message || '🔄 현재 가챠판 상품을 중앙 정위치로 재정렬했습니다.');
      } else {
        setStatusMessage(data.message || '재정렬 실패');
      }
    } finally {
      setIsResetting(false);
    }
  };

  const handleExchangeWinForTickets = async () => {
    if (isExchangingWin || activeTurnId || isMachineSuspended) return;
    const summary = mealWinSummaryByMember[selectedMember];
    const actualWins = summary?.actualWins ?? 0;
    const exchangedWins = summary?.exchangedWins ?? 0;
    const availableMealWins = summary?.availableMealWins ?? 0;
    const availAfter = availableMealWins - 1;

    if (availableMealWins < 1) {
      setStatusMessage(
        `${selectedMember}님의 신청 가능 리워드 WIN은 ${availableMealWins}WIN으로 가챠권 교환이 불가능합니다. (1WIN 이상 필요)`
      );
      return;
    }

    const ok = confirm(
      `[${selectedMember}] 식사배틀 신청 가능 리워드 승점 1WIN을 소모하여 가챠권 5장으로 교환하시겠습니까?\n\n` +
        `• 식사배틀 총 승수(${actualWins}WIN) 표시는 그대로 유지됩니다.\n` +
        `• 신청 가능 리워드 WIN이 ${availableMealWins}WIN → ${availAfter}WIN으로 1 차감됩니다. (가챠권과 승수 교환 ${exchangedWins + 1}회 차감)`
    );
    if (!ok) return;

    try {
      setIsExchangingWin(true);
      const resp = await fetch('/api/gacha/exchange', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ member: selectedMember }),
      });
      const data = await resp.json();
      if (data.success) {
        if (data.ticketsByMember) setTicketsByMember(data.ticketsByMember);
        setStatusMessage(data.message);
        await fetchState();
      } else {
        setStatusMessage(data.message || '승점 교환 실패');
      }
    } catch {
      setStatusMessage('승점 교환 중 오류가 발생했습니다.');
    } finally {
      setIsExchangingWin(false);
    }
  };

  const maxSolExchangeTickets = useMemo(() => {
    return Math.max(0, Math.floor(Math.round(myAvailableGachaSol * 10000) / 10));
  }, [myAvailableGachaSol]);

  const handleOpenSolExchangeModal = () => {
    if (isExchangingSol || activeTurnId || isMachineSuspended) return;
    if (maxSolExchangeTickets < 1) {
      setStatusMessage(
        `${selectedMember}님의 신청 가능 가챠 리워드(${myAvailableGachaSol} SOL)가 부족합니다. (0.001 SOL당 가챠권 1장)`
      );
      return;
    }
    setSolExchangeInput(String(Math.min(maxSolExchangeTickets, 1)));
    setSolExchangeError('');
    setIsSolExchangeModalOpen(true);
  };

  const handleConfirmSolExchange = async (ticketCount: number) => {
    if (isExchangingSol || activeTurnId || isMachineSuspended) return;
    if (!Number.isInteger(ticketCount) || ticketCount < 1) {
      setSolExchangeError('1 이상의 숫자를 입력해주세요.');
      return;
    }
    if (ticketCount > maxSolExchangeTickets) {
      setSolExchangeError(`최대 ${maxSolExchangeTickets}장까지만 교환 가능합니다.`);
      return;
    }

    try {
      setIsExchangingSol(true);
      setSolExchangeError('');
      const resp = await fetch('/api/gacha/exchange-sol', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ member: selectedMember, ticketCount }),
      });
      const data = await resp.json();
      if (data.success) {
        if (data.ticketsByMember) setTicketsByMember(data.ticketsByMember);
        setIsSolExchangeModalOpen(false);
        setStatusMessage(data.message);
        await fetchState();
      } else {
        setSolExchangeError(data.message || '가챠 리워드 교환 실패');
      }
    } catch {
      setSolExchangeError('가챠 리워드 교환 중 오류가 발생했습니다.');
    } finally {
      setIsExchangingSol(false);
    }
  };

  const handleAdminGrantTicket = async (amount: number) => {
    try {
      setIsGranting(true);
      const { adminId, adminPw } = getAdminCreds();
      const resp = await fetch('/api/gacha/tickets', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-admin-id': adminId,
          'x-admin-pw': adminPw,
        },
        body: JSON.stringify({ member: selectedMember, amount, adminId, adminPw }),
      });
      const data = await resp.json();
      if (data.success) {
        if (data.ticketsByMember) setTicketsByMember(data.ticketsByMember);
        setStatusMessage(data.message);
      } else {
        setStatusMessage(data.message || '티켓 지급 실패');
      }
    } finally {
      setIsGranting(false);
    }
  };

  // 전역 모달/확인창 단축키: Enter = 확인, Escape = 취소/닫기
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      const isStartModalNavKey =
        isStartModalOpen &&
        !isMachineSuspended &&
        pendingMultiPlayCount === null &&
        !isNickConfirmOpen &&
        (e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight' ||
          e.key === 'ArrowUp' ||
          e.key === 'ArrowDown' ||
          e.key === 'Home' ||
          e.key === 'End' ||
          e.key === ' ' ||
          /^[1-9]$/.test(e.key));
      if (e.key !== 'Enter' && e.key !== 'Escape' && !isStartModalNavKey) return;
      const target = e.target as HTMLElement | null;
      const inTextarea = Boolean(target && target.tagName === 'TEXTAREA');

      // 1) 연속 다중 가챠 경고 확인창 (최상단)
      if (pendingMultiPlayCount !== null) {
        e.preventDefault();
        if (e.key === 'Escape') {
          if (!isStarting) setPendingMultiPlayCount(null);
        } else if (e.key === 'Enter' && !isStarting) {
          handleStartTurn(pendingMultiPlayCount, true);
        }
        return;
      }

      // 2) 기기 최초 1회 유저(닉) 확인 팝업
      if (isNickConfirmOpen && !isMachineSuspended) {
        e.preventDefault();
        if (e.key === 'Escape') setIsNickConfirmOpen(false);
        else if (e.key === 'Enter') handleConfirmDeviceNick();
        return;
      }

      // 3) 가챠 시작 횟수 선택 모달 (Enter/Space 시작 · 방향키/숫자키로 횟수 이동 · Esc 취소)
      if (isStartModalOpen && !isMachineSuspended) {
        const maxTickets = selectedBalance.tickets;
        const parsedCur = parseInt(startPlayInput, 10);
        const curCount = !isNaN(parsedCur) && parsedCur >= 1 && parsedCur <= maxTickets ? parsedCur : 1;
        if (e.key === 'Escape') {
          e.preventDefault();
          if (!isStarting) setIsStartModalOpen(false);
        } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
          e.preventDefault();
          const next = Math.max(1, curCount - 1);
          setStartPlayInput(String(next));
          setStartModalError('');
        } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
          e.preventDefault();
          const next = Math.min(Math.max(1, maxTickets), curCount + 1);
          setStartPlayInput(String(next));
          setStartModalError('');
        } else if (e.key === 'Home') {
          e.preventDefault();
          setStartPlayInput('1');
          setStartModalError('');
        } else if (e.key === 'End') {
          e.preventDefault();
          setStartPlayInput(String(Math.max(1, maxTickets)));
          setStartModalError('');
        } else if (/^[1-9]$/.test(e.key) && target?.tagName !== 'INPUT' && !inTextarea) {
          const digit = Number(e.key);
          e.preventDefault();
          if (digit <= maxTickets) {
            setStartPlayInput(String(digit));
            setStartModalError('');
          } else {
            setStartPlayInput(String(Math.max(1, maxTickets)));
            setStartModalError(`보유 가챠권(${maxTickets}장)을 넘을 수 없습니다.`);
          }
        } else if (
          (e.key === 'Enter' || (e.key === ' ' && target?.tagName !== 'INPUT' && target?.tagName !== 'BUTTON')) &&
          !inTextarea &&
          !isStarting
        ) {
          if (!isNaN(parsedCur) && parsedCur >= 1 && parsedCur <= maxTickets) {
            e.preventDefault();
            handleStartTurn(parsedCur);
          }
        }
        return;
      }

      // 4) SOL -> 가챠권 교환 모달
      if (isSolExchangeModalOpen && !isMachineSuspended) {
        if (e.key === 'Escape') {
          e.preventDefault();
          if (!isExchangingSol) setIsSolExchangeModalOpen(false);
        } else if (e.key === 'Enter' && !inTextarea && !isExchangingSol) {
          const parsed = parseInt(solExchangeInput, 10);
          if (!isNaN(parsed) && parsed >= 1 && parsed <= maxSolExchangeTickets) {
            e.preventDefault();
            handleConfirmSolExchange(parsed);
          }
        }
        return;
      }

      // 5) 당첨 축하 모달
      if (activeWinModal) {
        if (e.key === 'Escape' || (e.key === 'Enter' && !inTextarea)) {
          e.preventDefault();
          setActiveWinModal(null);
          setActiveWinRefundedTickets(0);
          if (pendingNextTurnKey) {
            setActiveTurnKey(pendingNextTurnKey);
            setPendingNextTurnKey(null);
          }
        }
        return;
      }

      // 6) 기타 정보/관리자 모달 (Esc 닫기 · 공지는 Enter로도 확인 닫기)
      if (e.key === 'Escape') {
        if (isAdminLoginOpen) { e.preventDefault(); setIsAdminLoginOpen(false); return; }
        if (isPresenceOpen) { e.preventDefault(); setIsPresenceOpen(false); return; }
        if (isUfoNoticeOpen) { e.preventDefault(); setIsUfoNoticeOpen(false); return; }
        if (isPrizeInfoOpen) { e.preventDefault(); setIsPrizeInfoOpen(false); return; }
        if (isRewardModalOpen) { e.preventDefault(); setIsRewardModalOpen(false); setRewardStartApply(false); return; }
        if (isLeaderboardOpen) { e.preventDefault(); setIsLeaderboardOpen(false); return; }
      } else if (e.key === 'Enter' && !inTextarea) {
        if (isUfoNoticeOpen) { e.preventDefault(); setIsUfoNoticeOpen(false); return; }
        if (isPrizeInfoOpen) { e.preventDefault(); setIsPrizeInfoOpen(false); return; }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  if (!authChecked) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center text-slate-400">
        <Loader2 className="w-7 h-7 animate-spin text-amber-400" />
      </div>
    );
  }

  return (
    <div
      className="min-h-screen bg-slate-950 text-slate-100 flex flex-col"
      style={{
        transform: pullDistance > 0 ? `translateY(${pullDistance}px)` : undefined,
        transition: isDraggingRef.current
          ? 'none'
          : 'transform 0.3s cubic-bezier(0.175, 0.885, 0.32, 1.275)',
      }}
    >
      {/* 상단 끌어당겨 새로고침 (Pull to Refresh) 플로팅 뱃지 */}
      {(pullDistance > 0 || isPullRefreshing) && (
        <div
          className="fixed top-2.5 left-0 right-0 z-50 flex justify-center pointer-events-none select-none transition-all duration-150"
          style={{
            transform: `translateY(${Math.max(pullDistance - 50, 0)}px)`,
            opacity: pullDistance > 10 ? Math.min((pullDistance - 10) / 25, 1) : 0,
          }}
        >
          <div
            className={`px-4 py-2 rounded-full backdrop-blur-md shadow-2xl flex items-center space-x-2 text-xs font-bold border transition-all ${
              pullState === 'complete'
                ? 'bg-emerald-950/95 border-emerald-500 text-emerald-300 shadow-emerald-500/30'
                : pullState === 'ready'
                ? 'bg-amber-950/95 border-amber-400 text-amber-200 shadow-amber-500/40 scale-105 ring-2 ring-amber-400/30'
                : pullState === 'refreshing'
                ? 'bg-slate-900/95 border-amber-500/80 text-amber-300 shadow-orange-500/30'
                : 'bg-slate-900/90 border-slate-700 text-slate-300 shadow-slate-950/80'
            }`}
          >
            {pullState === 'complete' ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-emerald-400 animate-bounce" />
                <span>새로고침 완료!</span>
              </>
            ) : pullState === 'refreshing' ? (
              <>
                <RefreshCw className="w-4 h-4 animate-spin text-amber-400" />
                <span>최신 가챠 데이터 갱신 중...</span>
              </>
            ) : pullState === 'ready' ? (
              <>
                <ArrowDown className="w-4 h-4 text-amber-300 -rotate-180 transition-transform duration-200" />
                <span className="text-amber-200 font-extrabold">손을 놓으면 새로고침</span>
              </>
            ) : (
              <>
                <ArrowDown
                  className="w-4 h-4 text-slate-400 transition-transform duration-100"
                  style={{
                    transform: `rotate(${Math.min((pullDistance / 65) * 180, 180)}deg)`,
                  }}
                />
                <span className="text-slate-300">당겨서 새로고침</span>
              </>
            )}
          </div>
        </div>
      )}

      {/* 상단 내비게이션 헤더 */}
      <header className="sticky top-0 z-30 bg-slate-950/90 backdrop-blur-md border-b border-slate-800">
        <div className="max-w-6xl mx-auto px-3 sm:px-6 py-3 flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-3">
            <a
              href={WINNER_SITE_URL}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 hover:border-slate-500 text-slate-300 hover:text-white text-xs font-bold transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>식사 배틀로 복귀</span>
            </a>
            <div>
              <h1 className="text-sm sm:text-lg font-black text-white flex items-center gap-1.5">
                <Sparkles className="w-4 h-4 text-emerald-400" />
                <span>AIAL Gacha · 먀미의 짱 오락실</span>
              </h1>
              <p className="text-[10px] sm:text-xs text-slate-400">
                크레인 17대 · 메달 푸셔 · 미니게임 · 통과 시{' '}
                <strong className="text-amber-300">0.0001 ~ 0.001 SOL</strong> 당첨! <span className="text-slate-500">(시즌2 · 리워드 1/10)</span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => setIsLeaderboardOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-gradient-to-r from-amber-500/20 to-orange-500/20 hover:from-amber-500/30 hover:to-orange-500/30 border border-amber-400/50 text-amber-300 hover:text-amber-200 text-xs font-black transition-all shadow-sm cursor-pointer"
              title="UFO 가챠 명예의 전당 및 리워드(SOL) 신청"
            >
              <Trophy className="w-3.5 h-3.5 text-amber-400" />
              <span>명예의 전당</span>
            </button>

            <button
              type="button"
              onClick={() => setIsUfoNoticeOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-400/50 text-cyan-300 hover:text-cyan-200 text-xs font-black transition-all shadow-sm cursor-pointer"
              title="가챠 공지사항 보기"
            >
              <Megaphone className="w-3.5 h-3.5 text-cyan-400" />
              <span>가챠 공지</span>
            </button>

            <button
              type="button"
              onClick={() => setIsWalletOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/50 text-emerald-300 hover:text-emerald-200 text-xs font-black transition-all shadow-sm cursor-pointer"
              title="가챠 운영자 지갑 잔고 (SOL)"
            >
              <Wallet className="w-3.5 h-3.5 text-emerald-400" />
              <span>운영자 지갑 (잔고)</span>
            </button>

            <button
              type="button"
              onClick={() => setIsPrizeInfoOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-violet-500/15 hover:bg-violet-500/25 border border-violet-400/50 text-violet-300 hover:text-violet-200 text-xs font-black transition-all shadow-sm cursor-pointer"
              title="현재 가챠판 상자 및 3D 인형 전체 스펙 보기"
            >
              <Info className="w-3.5 h-3.5 text-violet-400" />
              <span>가챠정보</span>
            </button>

            <button
              type="button"
              onClick={() => setIsPresenceOpen(true)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/50 text-emerald-200 text-xs font-black cursor-pointer transition-colors"
              title="실시간 IP별 동접 현황 보기"
            >
              <Radio className="w-3.5 h-3.5 text-emerald-300 animate-pulse" />
              <span>동접 {activeUsersCount}</span>
            </button>

            {isAdmin ? (
              <>
                <button
                  type="button"
                  onClick={() => handleAdminGrantTicket(1)}
                  disabled={isGranting}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-300 text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{selectedMember} 티켓 +1</span>
                </button>

                <button
                  type="button"
                  onClick={() => handleAdminGrantTicket(-1)}
                  disabled={isGranting || selectedBalance.tickets <= 0}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/40 text-rose-300 text-xs font-bold cursor-pointer disabled:opacity-40"
                >
                  <Minus className="w-3.5 h-3.5" />
                  <span>티켓 -1</span>
                </button>

                <button
                  type="button"
                  onClick={handleAdminLogout}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-rose-500/20 border border-emerald-500/40 hover:border-rose-400/50 text-emerald-300 hover:text-rose-300 text-[11px] font-bold cursor-pointer transition-colors"
                  title="관리자 로그아웃"
                >
                  <ShieldCheck className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">관리자</span>
                  <LogOut className="w-3 h-3" />
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => setIsAdminLoginOpen(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-400 hover:text-amber-300 text-xs font-bold cursor-pointer transition-colors"
                title="관리자 로그인"
              >
                <Lock className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">관리자</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* 메인 게임 영역 */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-3 sm:px-6 py-4 sm:py-6 space-y-5">
        {!stateLoaded ? (
          <section className="p-10 rounded-3xl bg-slate-900/90 border border-slate-800 text-center space-y-3">
            <Loader2 className="w-8 h-8 animate-spin text-amber-400 mx-auto" />
            <p className="text-sm font-bold text-slate-300">가챠판 운영 상태를 확인하고 있습니다...</p>
          </section>
        ) : isMachineSuspended ? (
          /* 전 기기 운영 중단 시 3D 머신·교환·시작 UI 자체를 DOM에서 완전히 언마운트하여 F12 우회 원천 차단 */
          <section className="p-6 sm:p-10 rounded-3xl bg-gradient-to-b from-slate-900 via-slate-900/95 to-slate-950 border border-amber-500/60 shadow-2xl text-center space-y-5">
            <div className="w-16 h-16 mx-auto rounded-2xl bg-amber-500/20 border border-amber-400/50 flex items-center justify-center text-3xl">
              🛠️
            </div>
            <div className="space-y-2 max-w-md mx-auto">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/15 border border-amber-400/40 text-amber-300 text-xs font-black">
                전 기기 운영 중단 · 점검중
              </div>
              <h2 className="text-xl sm:text-2xl font-black text-white">
                현재 전체 가챠판 점검중입니다
              </h2>
              <p className="text-xs sm:text-sm text-slate-300 leading-relaxed break-keep">
                관리자에 의해 모든 가챠 기기 운영이 일시 중단되었습니다.
                <br />
                점검 중에는 게임 실행·가챠권 교환이 서버와 화면 모두에서 완전히 차단되며,
                운영이 재개되면 별도 새로고침 없이 자동으로 복구됩니다.
              </p>
            </div>
            <div className="pt-1 flex items-center justify-center gap-2.5 flex-wrap">
              <a
                href={WINNER_SITE_URL}
                className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-bold transition-colors"
              >
                식사 배틀로 복귀
              </a>
              <button
                type="button"
                onClick={fetchState}
                className="px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black cursor-pointer transition-colors"
              >
                상태 새로고침
              </button>
            </div>
          </section>
        ) : (
          <>
        {/* 1. 플레이어 선택 및 보유 티켓 바 (12인 공유) */}
        <section className="p-3.5 sm:p-4 rounded-2xl bg-slate-900/80 border border-slate-800 space-y-3">
          {/* 모바일: 접기/펼치기 (기본 접힘 · 마지막으로 고른 닉은 자동 선택된 채로 요약 표시) */}
          <button
            type="button"
            onClick={() => setPlayerBarOpen((v) => !v)}
            className="sm:hidden w-full flex items-center gap-2 text-left cursor-pointer"
          >
            <Ticket className="w-4 h-4 text-amber-400 shrink-0" />
            <span className="text-xs font-black text-white shrink-0">플레이어</span>
            {selectedMember ? (
              <span className="min-w-0 truncate text-xs font-black text-amber-200">
                {selectedMember} · 🎟️ {ticketsByMember[selectedMember]?.tickets ?? 0}장
              </span>
            ) : (
              <span className="min-w-0 truncate text-[11px] font-bold text-amber-300">닉네임 미선택 · 눌러서 선택</span>
            )}
            <span className="ml-auto shrink-0 px-2 py-0.5 rounded-lg bg-slate-800 border border-slate-700 text-[11px] font-black text-slate-200">
              {playerBarOpen ? '▲ 접기' : '▼ 펼치기'}
            </span>
          </button>
          <div className={`${playerBarOpen ? 'flex' : 'hidden sm:flex'} items-center justify-between gap-2 flex-wrap`}>
            <div className="flex items-center gap-2">
              <Ticket className="w-4 h-4 text-amber-400 hidden sm:block" />
              <span className="text-xs sm:text-sm font-black text-white hidden sm:inline">플레이어 선택 & 보유 가챠권</span>
              <span className="text-[11px] text-slate-400 hidden sm:inline">
                (식사 사진 등록 시 승패 무관하게 가챠권 5회 자동 적립)
              </span>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={handleOpenSolExchangeModal}
                disabled={isExchangingSol || !!activeTurnId || maxSolExchangeTickets < 1}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/50 text-emerald-200 text-[11px] font-black transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {isExchangingSol ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <Coins className="w-3 h-3 text-emerald-300" />
                )}
                <span>리워드 0.001 SOL → 1가챠권 교환 (보유 {myAvailableGachaSol} SOL)</span>
              </button>
              <button
                type="button"
                onClick={handleExchangeWinForTickets}
                disabled={
                  isExchangingWin ||
                  !!activeTurnId ||
                  (mealWinSummaryByMember[selectedMember]?.availableMealWins ?? 0) < 1
                }
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl bg-purple-500/20 hover:bg-purple-500/30 border border-purple-400/50 text-purple-200 text-[11px] font-black transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
              >
                {isExchangingWin ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : (
                  <ArrowRightLeft className="w-3 h-3 text-purple-300" />
                )}
                <span>
                  승점 1WIN → 가챠권 5회 교환
                  {mealWinSummaryByMember[selectedMember]
                    ? ` (신청가능 ${mealWinSummaryByMember[selectedMember].availableMealWins}WIN)`
                    : ''}
                </span>
              </button>
              <button
                type="button"
                onClick={fetchState}
                className="inline-flex items-center gap-1 text-[11px] text-slate-400 hover:text-cyan-300 cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                <span>동기화</span>
              </button>
            </div>
          </div>

          {(memberClaimNotice || !selectedMember) && (
            <div className={`${!memberClaimNotice && !playerBarOpen ? 'hidden sm:block ' : ''}mb-2 px-3 py-2 rounded-xl text-[11px] font-bold border ${memberClaimNotice ? 'bg-rose-500/10 border-rose-400/40 text-rose-200' : 'bg-amber-500/10 border-amber-400/40 text-amber-200'}`}>
              {memberClaimNotice || '👆 내 이름을 골라주세요. 한 멤버는 한 기기에서만 선택할 수 있어요 (🔒 = 다른 기기에서 접속 중).'}
            </div>
          )}
          <div className={`${playerBarOpen ? 'grid' : 'hidden sm:grid'} grid-cols-3 sm:grid-cols-6 gap-2`}>
            {MEMBERS.map((m) => {
              const bal = ticketsByMember[m.name]?.tickets ?? 0;
              const isSelected = selectedMember === m.name;
              const takenElsewhere = !isSelected && claimedMembers.includes(m.name);
              return (
                <button
                  key={m.id}
                  type="button"
                  disabled={!!activeTurnId || (takenElsewhere && !isAdmin)}
                  onClick={() => handleSelectMember(m.name)}
                  title={takenElsewhere ? `${m.name}님은 다른 기기에서 접속 중이에요` : undefined}
                  className={`p-2 rounded-xl border text-left transition-all cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed ${
                    isSelected
                      ? 'bg-amber-500 text-slate-950 border-amber-300 shadow-md scale-[1.02]'
                      : takenElsewhere
                      ? 'bg-slate-900/80 border-slate-700 text-slate-500'
                      : `${m.avatarBg} ${m.borderColor} hover:border-slate-500`
                  }`}
                >
                  <div className="text-xs font-black truncate">{takenElsewhere ? '🔒 ' : ''}{m.name}</div>
                  <div
                    className={`text-[10px] font-mono mt-0.5 ${
                      isSelected ? 'text-slate-900 font-bold' : 'text-slate-300'
                    }`}
                  >
                    🎟️ {bal}장
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* 📜 12-07 로그 보기 (기본 접힘) — 펼치면 전체 최근 상황 · 기기별 최근 상황 · 개인 상황 */}
        <div className="rounded-xl bg-slate-900/90 border border-slate-800 overflow-hidden">
          <button
            type="button"
            onClick={() => setIsLogsOpen((v) => !v)}
            className="w-full px-3 sm:px-4 py-2.5 flex items-center justify-between gap-2 text-xs text-slate-300 hover:bg-slate-800/60 cursor-pointer transition-colors"
          >
            <span className="min-w-0 truncate whitespace-nowrap text-left">
              📜 <strong className="text-amber-200">로그 보기</strong>
              {/* 모바일에서도 한 줄 (12-07) */}
              <span className="ml-1.5 text-[9.5px] sm:text-[10px] tracking-tight text-slate-500">전체 최근 상황 · 기기별 최근 상황 · 개인 상황</span>
            </span>
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-800 border border-slate-700 text-amber-200 text-[10px] font-bold whitespace-nowrap">
              {isLogsOpen ? '접기' : '펼치기'}
              {isLogsOpen ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
            </span>
          </button>
          {isLogsOpen && (
            <div className="p-2 sm:p-2.5 pt-0 sm:pt-0 space-y-2">
          {/* 전체 가챠판 통합 최근 상황 로그 (평소 접기 1건 · 펼치기 시 10건/페이지 페이지네이션) */}
          {(() => {
            const LOGS_PAGE_SIZE = 10;
            const latestAllLog = allRecentLogs[0] || null;
            const collapsedMessage = latestAllLog?.message || '';
            const collapsedTs = latestAllLog?.createdAt || null;

            if (!collapsedMessage && allRecentLogs.length === 0) return null;

            const effectiveTotal = Math.max(allTotalLogCount, allRecentLogs.length);
            const totalPages = Math.max(1, Math.ceil(effectiveTotal / LOGS_PAGE_SIZE));
            const safePage = Math.min(Math.max(1, allLogsPage), totalPages);
            const displayed = safePage === 1 ? allRecentLogs.slice(0, LOGS_PAGE_SIZE) : pagedAllLogs;
            const startIdx = (safePage - 1) * LOGS_PAGE_SIZE;

            const getPages = (): Array<number | 'ellipsis'> => {
              if (totalPages <= 5) return Array.from({ length: totalPages }, (_, i) => i + 1);
              const pages: Array<number | 'ellipsis'> = [1];
              const ws = Math.max(2, safePage - 1);
              const we = Math.min(totalPages - 1, safePage + 1);
              if (ws > 2) pages.push('ellipsis');
              for (let p = ws; p <= we; p++) pages.push(p);
              if (we < totalPages - 1) pages.push('ellipsis');
              pages.push(totalPages);
              return pages;
            };

            const collapsedTimeText = formatKstShortDateTime(collapsedTs);

            return (
              <div className="rounded-xl bg-slate-900/90 border border-amber-500/30 text-xs text-slate-300 overflow-hidden">
                {!isAllLogsExpanded ? (
                  <div className="px-3 sm:px-4 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 sm:gap-3">
                    <div className="min-w-0 w-full sm:flex-1 leading-relaxed break-words">
                      🌐 <strong className="text-amber-300 whitespace-nowrap">전체 최근 상황:</strong>{' '}
                      <span>{collapsedMessage}</span>
                    </div>
                    <div className="flex items-center justify-end gap-2 shrink-0">
                      {collapsedTimeText ? (
                        <span className="text-[10px] text-slate-400 font-mono whitespace-nowrap">
                          {collapsedTimeText}
                        </span>
                      ) : null}
                      {effectiveTotal > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsAllLogsExpanded(true);
                            setAllLogsPage(1);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-amber-500/40 text-amber-300 hover:text-amber-200 text-[10px] font-bold cursor-pointer transition-colors whitespace-nowrap"
                        >
                          <span>펼치기 ({effectiveTotal})</span>
                          <ChevronDown className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="p-3 sm:p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        <span className="font-black text-amber-300">🌐 전체 가챠판 최근 상황 로그</span>
                        <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-200 text-[10px] font-mono font-bold">
                          총 {effectiveTotal}건
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setIsAllLogsExpanded(false);
                          setAllLogsPage(1);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white text-[11px] font-bold cursor-pointer transition-colors"
                      >
                        <ChevronUp className="w-3.5 h-3.5" />
                        <span>접기</span>
                      </button>
                    </div>

                    {isLoadingAllLogs ? (
                      <div className="py-6 flex items-center justify-center gap-2 text-slate-400">
                        <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
                        <span>전체 로그를 불러오는 중...</span>
                      </div>
                    ) : displayed.length === 0 ? (
                      <p className="py-3 text-center text-slate-500">기록된 로그가 없습니다.</p>
                    ) : (
                      <div className="divide-y divide-slate-800/80 rounded-lg bg-slate-950/70 border border-slate-800/80">
                        {displayed.map((log, idx) => {
                          const rowTime = formatKstShortDateTime(log.createdAt);
                          return (
                            <div
                              key={log.id || `all-${safePage}-${idx}`}
                              className="px-3 py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 sm:gap-3"
                            >
                              <span className="min-w-0 w-full sm:flex-1 text-slate-200 leading-snug break-words">
                                {log.message}
                              </span>
                              {rowTime ? (
                                <span className="text-[10px] text-slate-400 font-mono whitespace-nowrap shrink-0 self-end sm:self-center">
                                  {rowTime}
                                </span>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <div className="pt-1 flex flex-col sm:flex-row items-center justify-between gap-2">
                      <span className="text-[10px] text-slate-400 font-mono">
                        {effectiveTotal > 0
                          ? `${startIdx + 1}–${Math.min(startIdx + LOGS_PAGE_SIZE, effectiveTotal)} / 총 ${effectiveTotal}건 (${safePage}/${totalPages} 페이지)`
                          : '0건'}
                      </span>
                      {totalPages > 1 && (
                        <div className="flex items-center gap-1 flex-wrap justify-center">
                          <button
                            type="button"
                            disabled={safePage <= 1 || isLoadingAllLogs}
                            onClick={() => setAllLogsPage(Math.max(1, safePage - 1))}
                            className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white disabled:opacity-35 cursor-pointer"
                          >
                            <ChevronLeft className="w-3.5 h-3.5" />
                          </button>
                          {getPages().map((item, idx) =>
                            item === 'ellipsis' ? (
                              <span key={`all-log-ellipsis-${idx}`} className="px-1 text-xs text-slate-500">
                                …
                              </span>
                            ) : (
                              <button
                                key={`all-log-page-${item}`}
                                type="button"
                                disabled={isLoadingAllLogs}
                                onClick={() => setAllLogsPage(item)}
                                className={`min-w-[28px] h-7 px-1.5 rounded-lg border text-[11px] font-mono font-black transition-all cursor-pointer ${
                                  item === safePage
                                    ? 'bg-amber-500 text-slate-950 border-amber-300 shadow-sm'
                                    : 'bg-slate-950/80 hover:bg-slate-800 border-slate-800 text-slate-300 hover:text-white'
                                }`}
                              >
                                {item}
                              </button>
                            )
                          )}
                          <button
                            type="button"
                            disabled={safePage >= totalPages || isLoadingAllLogs}
                            onClick={() => setAllLogsPage(Math.min(totalPages, safePage + 1))}
                            className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white disabled:opacity-35 cursor-pointer"
                          >
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* 실시간 상태 알림 (평소 접기 1건 · 펼치기 시 10건/페이지 페이지네이션) */}
          {(() => {
            const LOGS_PAGE_SIZE = 10;
            const latestServerLog = recentLogs[0] || null;
            const useLocalStatus =
              Boolean(statusMessage) &&
              (!latestServerLog || (statusMessageAt || 0) >= (latestServerLog.createdAt || 0));
            const collapsedMessage = useLocalStatus
              ? statusMessage
              : latestServerLog?.message || '';
            const collapsedTs = useLocalStatus
              ? statusMessageAt
              : latestServerLog?.createdAt || null;

            if (!collapsedMessage && recentLogs.length === 0) return null;

            const effectiveTotalLogs = Math.max(totalLogCount, recentLogs.length);
            const totalLogPages = Math.max(1, Math.ceil(effectiveTotalLogs / LOGS_PAGE_SIZE));
            const safeLogPage = Math.min(Math.max(1, recentLogsPage), totalLogPages);
            const displayedLogs =
              safeLogPage === 1 ? recentLogs.slice(0, LOGS_PAGE_SIZE) : pagedRecentLogs;
            const logStartIdx = (safeLogPage - 1) * LOGS_PAGE_SIZE;

            const getLogPageNumbers = (): Array<number | 'ellipsis'> => {
              if (totalLogPages <= 5) {
                return Array.from({ length: totalLogPages }, (_, i) => i + 1);
              }
              const pages: Array<number | 'ellipsis'> = [1];
              const windowStart = Math.max(2, safeLogPage - 1);
              const windowEnd = Math.min(totalLogPages - 1, safeLogPage + 1);
              if (windowStart > 2) pages.push('ellipsis');
              for (let p = windowStart; p <= windowEnd; p++) pages.push(p);
              if (windowEnd < totalLogPages - 1) pages.push('ellipsis');
              pages.push(totalLogPages);
              return pages;
            };

            const collapsedTimeText = formatKstShortDateTime(collapsedTs);

            return (
              <div className="rounded-xl bg-slate-900/90 border border-slate-800 text-xs text-slate-300 overflow-hidden">
                {!isRecentLogsExpanded ? (
                  <div className="px-3 sm:px-4 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1.5 sm:gap-3">
                    <div className="min-w-0 w-full sm:flex-1 leading-relaxed break-words">
                      📢 <strong className="text-cyan-300 whitespace-nowrap">최근 상황 ({GACHA_SLOT_SHORT_LABELS[selectedMachineIndex]}):</strong>{' '}
                      <span>{collapsedMessage}</span>
                    </div>
                    <div className="flex items-center justify-end gap-2 shrink-0">
                      {collapsedTimeText ? (
                        <span className="text-[10px] text-slate-400 font-mono whitespace-nowrap">
                          {collapsedTimeText}
                        </span>
                      ) : null}
                      {effectiveTotalLogs > 1 && (
                        <button
                          type="button"
                          onClick={() => {
                            setIsRecentLogsExpanded(true);
                            setRecentLogsPage(1);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-cyan-300 hover:text-cyan-200 text-[10px] font-bold cursor-pointer transition-colors whitespace-nowrap"
                        >
                          <span>펼치기 ({effectiveTotalLogs})</span>
                          <ChevronDown className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                ) : (
                  <div className="p-3 sm:p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-2">
                        <span className="font-black text-cyan-300">📢 최근 상황 로그 ({GACHA_SLOT_SHORT_LABELS[selectedMachineIndex]})</span>
                        <span className="px-2 py-0.5 rounded-full bg-cyan-500/15 border border-cyan-500/30 text-cyan-200 text-[10px] font-mono font-bold">
                          총 {effectiveTotalLogs}건
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setIsRecentLogsExpanded(false);
                          setRecentLogsPage(1);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white text-[11px] font-bold cursor-pointer transition-colors"
                      >
                        <ChevronUp className="w-3.5 h-3.5" />
                        <span>접기</span>
                      </button>
                    </div>

                    {isLoadingRecentLogs ? (
                      <div className="py-6 flex items-center justify-center gap-2 text-slate-400">
                        <Loader2 className="w-4 h-4 animate-spin text-cyan-400" />
                        <span>로그를 불러오는 중...</span>
                      </div>
                    ) : displayedLogs.length === 0 ? (
                      <p className="py-3 text-center text-slate-500">기록된 로그가 없습니다.</p>
                    ) : (
                      <div className="divide-y divide-slate-800/80 rounded-lg bg-slate-950/70 border border-slate-800/80">
                        {displayedLogs.map((log, idx) => {
                          const rowTime = formatKstShortDateTime(log.createdAt);
                          return (
                            <div
                              key={log.id || `${safeLogPage}-${idx}`}
                              className="px-3 py-2 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-1 sm:gap-3"
                            >
                              <span className="min-w-0 w-full sm:flex-1 text-slate-200 leading-snug break-words">
                                {log.message}
                              </span>
                              {rowTime ? (
                                <span className="text-[10px] text-slate-400 font-mono whitespace-nowrap shrink-0 self-end sm:self-center">
                                  {rowTime}
                                </span>
                              ) : null}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <div className="pt-1 flex flex-col sm:flex-row items-center justify-between gap-2">
                      <span className="text-[10px] text-slate-400 font-mono">
                        {effectiveTotalLogs > 0
                          ? `${logStartIdx + 1}–${Math.min(logStartIdx + LOGS_PAGE_SIZE, effectiveTotalLogs)} / 총 ${effectiveTotalLogs}건 (${safeLogPage}/${totalLogPages} 페이지)`
                          : '0건'}
                      </span>
                      {totalLogPages > 1 && (
                        <div className="flex items-center gap-1 flex-wrap justify-center">
                          <button
                            type="button"
                            disabled={safeLogPage <= 1 || isLoadingRecentLogs}
                            onClick={() => setRecentLogsPage(Math.max(1, safeLogPage - 1))}
                            className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white disabled:opacity-35 cursor-pointer"
                          >
                            <ChevronLeft className="w-3.5 h-3.5" />
                          </button>

                          {getLogPageNumbers().map((item, idx) =>
                            item === 'ellipsis' ? (
                              <span key={`log-ellipsis-${idx}`} className="px-1 text-xs text-slate-500">
                                …
                              </span>
                            ) : (
                              <button
                                key={`log-page-${item}`}
                                type="button"
                                disabled={isLoadingRecentLogs}
                                onClick={() => setRecentLogsPage(item)}
                                className={`min-w-[28px] h-7 px-1.5 rounded-lg border text-[11px] font-mono font-black transition-all cursor-pointer ${
                                  item === safeLogPage
                                    ? 'bg-cyan-500 text-slate-950 border-cyan-300 shadow-sm'
                                    : 'bg-slate-950/80 hover:bg-slate-800 border-slate-800 text-slate-300 hover:text-white'
                                }`}
                              >
                                {item}
                              </button>
                            )
                          )}

                          <button
                            type="button"
                            disabled={safeLogPage >= totalLogPages || isLoadingRecentLogs}
                            onClick={() => setRecentLogsPage(Math.min(totalLogPages, safeLogPage + 1))}
                            className="inline-flex items-center justify-center w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white disabled:opacity-35 cursor-pointer"
                          >
                            <ChevronRight className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {/* 👤 12-07 개인 상황: 선택한 닉네임의 로그 전부 (개수 제한 없음) */}
          <PersonalLogPanel member={selectedMember} />
            </div>
          )}
        </div>

        {LOBBY_ENABLED && !inLobby && (
          <ArcadeNavBar
            machines={machines}
            reservations={reservations}
            viewers={lobbyViewers}
            suspendedMachines={suspendedMachines}
            allSuspended={isMachineSuspended}
            medalSuspended={suspendedMinigames.includes('medal')}
            serverClockOffset={serverClockOffset}
            selectedMember={selectedMember}
            clientId={CLIENT_ID}
            getAdminCreds={getAdminCreds}
            activeKey={gameView === 'machine' ? String(selectedMachineIndex) : gameView}
            locked={Boolean(activeTurnId) || isFinishing}
            onLobbyBooth={(boothKey) => {
              setPendingLobbyBooth(boothKey);
              backToLobby();
            }}
            onPick={(key) => {
              if (/^\d+$/.test(key)) {
                if (Number(key) !== selectedMachineIndex) handleSelectMachine(Number(key));
                setNavRequest((r) => ({ kind: 'machine', nonce: r.nonce + 1 }));
              } else {
                setNavRequest((r) => ({ kind: key, nonce: r.nonce + 1 }));
              }
            }}
          />
        )}

        {/* 2. Rapier3D 3D UFO 크레인 머신 (캡슐토이 포함, 내부에서 분기) */}
        {inLobby ? (
          <ArcadeLobby
            machines={machines}
            reservations={reservations}
            viewers={lobbyViewers}
            suspendedMachines={suspendedMachines}
            allSuspended={isMachineSuspended}
            medalSuspended={suspendedMinigames.includes('medal')}
            serverClockOffset={serverClockOffset}
            selectedMember={selectedMember}
            clientId={CLIENT_ID}
            getAdminCreds={getAdminCreds}
            initialBooth={pendingLobbyBooth}
            onInitialBoothDone={() => setPendingLobbyBooth(null)}
            onEnter={(key) => {
              if (key === 'medal') {
                setMedalOpenNonce((n) => n + 1);
                setNavRequest((r) => ({ kind: 'medal', nonce: r.nonce + 1 }));
              } else if (/^\d+$/.test(key)) {
                handleSelectMachine(Number(key));
                setNavRequest((r) => ({ kind: 'machine', nonce: r.nonce + 1 }));
              } else {
                // 관전(대기)·미니게임(777/짱켄맨/파친코/룰렛): 게임 화면으로 전환하며 해당 화면 열기
                setNavRequest((r) => ({ kind: key, nonce: r.nonce + 1 }));
              }
              leaveLobby();
            }}
          />
        ) : (
        <RapierUfoMachine3D
          openMedalNonce={medalOpenNonce}
          navRequest={navRequest}
          hideMachineNav={LOBBY_ENABLED}
          stageOverlay={<GameChatToast member={selectedMember} mode="game" clientId={CLIENT_ID} getAdminCreds={getAdminCreds} />}
          onViewChange={setGameView}
          onBackToLobby={LOBBY_ENABLED && !activeTurnId && !isFinishing ? backToLobby : undefined}
          items={machine?.items || []}
          tuning={getDefaultTuningForMachine(selectedMachineIndex)}
          isMyTurn={Boolean(activeTurnId) && !isFinishing && !pendingNextTurnKey}
          lockedByOther={lockedByOther}
          turnKey={activeTurnKey}
          onTurnFinish={handleTurnFinish}
          onStartTurnRequest={handleOpenStartModal}
          canStartTurn={selectedBalance.tickets >= 1 && !(selectedMachineIndex === 19 && (machine?.seesawUsedWeights?.length ?? 0) >= 3) && !activeTurnId && !isFinishing && !lockedByOther && !reservedForOther && !isMachineSuspended && !isSelectedMachineSuspended && !isResetLockdown}
          reservedForOther={reservedForOther}
          myReservationHold={myHoldMachine && myHoldMachine.index === selectedMachineIndex ? myHoldMachine.until : null}
          onReserve={handleReserve}
          isReserving={isReserving}
          serverClockOffset={serverClockOffset}
          isMachineSuspended={isSelectedMachineSuspended}
          selectedMember={selectedMember}
          selectedMemberTickets={selectedBalance.tickets}
          isStarting={isStarting}
          isFinishing={isFinishing}
          seesawUsedWeights={machine?.seesawUsedWeights}
          clearedMagnetBalls={machine?.clearedMagnetBalls}
          sessionProgress={sessionProgress}
          otherSessionProgress={otherSessionProgress}
          machineIndex={selectedMachineIndex}
          machineCount={GACHA_MACHINE_COUNT}
          machineLabel={GACHA_SLOT_LABELS[selectedMachineIndex] || getMachineLabel(selectedMachineIndex)}
          machineDifficulty={GACHA_SLOT_DIFFICULTY_TEXT[selectedMachineIndex] || '난이도 6.5'}
          machineRewardSol={getBoxRewardAmount(selectedMachineIndex)}
          onPrevMachine={handlePrevMachine}
          onNextMachine={handleNextMachine}
          onSelectMachine={handleSelectMachine}
          machineSummaries={machineSummaries}
          isAdmin={isAdmin}
          onAdminRefill={handleAdminRefill}
          onAdminRestock={isAdmin ? handleAdminRestock : undefined}
          isRestocking={isRestocking}
          onAdminReset={handleAdminReset}
          isRefilling={isRefilling}
          isResetting={isResetting}
          onCapsulePlayed={({ won, winRecord, refundedTickets, ticketsByMember, message }) => {
            if (ticketsByMember) setTicketsByMember(ticketsByMember);
            setStatusMessage(message);
            if (won && winRecord) { setActiveWinModal(winRecord); setActiveWinRefundedTickets(refundedTickets || 0); }
            fetchState();
          }}
          onSlotPlayed={({ won, winRecord, ticketsByMember, message }) => {
            if (ticketsByMember) setTicketsByMember(ticketsByMember);
            setStatusMessage(message);
            if (won && winRecord) { setActiveWinModal(winRecord); setActiveWinRefundedTickets(0); }
            fetchState();
          }}
          onJankenPlayed={({ ticketsByMember, message }) => {
            if (ticketsByMember) setTicketsByMember(ticketsByMember);
            setStatusMessage(message);
            fetchState();
          }}
          suspendedMinigames={suspendedMinigames}
          pachinkoLockedByOther={pachinkoLockedByOther}
          pachinkoBallsFromServer={selectedBalance.pachinkoBalls ?? 0}
          pachinkoBallsUpdatedAtFromServer={selectedBalance.updatedAt ?? 0}
          pachinkoDailyLaunchFromServer={pachinkoDailyLaunch}
          onPachinkoPlayed={({ won, winRecord, ticketsByMember, message }) => {
            if (ticketsByMember && Object.keys(ticketsByMember).length > 0) {
              setTicketsByMember(ticketsByMember);
            }
            setStatusMessage(message);
            if (won && winRecord) { setActiveWinModal(winRecord); setActiveWinRefundedTickets(0); }
            fetchState();
          }}
          onRoulettePlayed={({ ticketsByMember, message }) => {
            if (ticketsByMember) setTicketsByMember(ticketsByMember);
            setStatusMessage(message);
            fetchState();
          }}
        />
        )}
          </>
        )}

        {/* 3. 최근 UFO 가챠 당첨 현황 (기본 4건 -> 더 보기 시 10건/페이지) */}
        {(() => {
          const RECENT_PREVIEW_COUNT = 4;
          const RECENT_PAGE_SIZE = 10;
          const totalRecentCount = Math.max(winsFeedTotal, recentWins.length);
          const totalPages = Math.max(1, Math.ceil(totalRecentCount / RECENT_PAGE_SIZE));
          const safePage = Math.min(Math.max(1, recentWinsPage), totalPages);
          const startIdx = (safePage - 1) * RECENT_PAGE_SIZE;
          const displayedRecentWins = showAllRecentWins
            ? pagedWins ?? recentWins.slice(startIdx, startIdx + RECENT_PAGE_SIZE)
            : recentWins.slice(0, RECENT_PREVIEW_COUNT);

          const getPageNumbers = (): Array<number | 'ellipsis'> => {
            if (totalPages <= 7) {
              return Array.from({ length: totalPages }, (_, i) => i + 1);
            }
            const pages: Array<number | 'ellipsis'> = [1];
            const windowStart = Math.max(2, safePage - 1);
            const windowEnd = Math.min(totalPages - 1, safePage + 1);
            if (windowStart > 2) pages.push('ellipsis');
            for (let p = windowStart; p <= windowEnd; p++) pages.push(p);
            if (windowEnd < totalPages - 1) pages.push('ellipsis');
            pages.push(totalPages);
            return pages;
          };

          const winsTabs = (
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setWinsTab('wins')}
                className={`px-2.5 py-1.5 rounded-xl border text-xs sm:text-sm font-black flex items-center gap-1.5 cursor-pointer transition-colors ${winsTab === 'wins' ? 'bg-amber-500/15 border-amber-400/50 text-white' : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-slate-200'}`}
              >
                <Trophy className="w-4 h-4 text-amber-400" />
                <span>최근 UFO 가챠 당첨 현황</span>
                {totalRecentCount > 0 && (
                  <span className="px-2 py-0.5 rounded-full bg-amber-500/15 border border-amber-400/35 text-amber-300 text-[10px] font-mono font-bold">
                    총 {totalRecentCount}건
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => setWinsTab('plays')}
                className={`px-2.5 py-1.5 rounded-xl border text-xs sm:text-sm font-black flex items-center gap-1.5 cursor-pointer transition-colors ${winsTab === 'plays' ? 'bg-fuchsia-500/15 border-fuchsia-400/50 text-white' : 'bg-slate-950/60 border-slate-800 text-slate-400 hover:text-slate-200'}`}
              >
                <span>🎬</span>
                <span>최근 UFO 가챠 모든 플레이 현황</span>
              </button>
            </div>
          );
          if (winsTab === 'plays') {
            return (
              <section className="p-4 rounded-2xl bg-slate-900/80 border border-slate-800 space-y-3">
                {winsTabs}
                <AllPlaysFeed onReplay={playReplay} />
              </section>
            );
          }

          return (
            <section className="p-4 rounded-2xl bg-slate-900/80 border border-slate-800 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                {winsTabs}
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-slate-400">
                    상자별 당첨 리워드: 0.0001 ~ 0.0005 SOL (시즌2 · 1/10)
                  </span>
                  {showAllRecentWins && totalRecentCount > RECENT_PREVIEW_COUNT && (
                    <button
                      type="button"
                      onClick={() => {
                        setShowAllRecentWins(false);
                        setRecentWinsPage(1);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white text-[11px] font-bold cursor-pointer transition-colors"
                    >
                      <ChevronUp className="w-3.5 h-3.5" />
                      <span>접기</span>
                    </button>
                  )}
                </div>
              </div>

              {totalRecentCount === 0 ? (
                <p className="text-xs text-slate-500 py-4 text-center">
                  아직 가챠에 성공한 멤버가 없습니다. 첫 번째 당첨의 주인공이 되어보세요!
                </p>
              ) : (
                <>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {displayedRecentWins.map((w) => (
                      <div
                        key={w.id}
                        className="p-3 rounded-xl bg-slate-950/80 border border-slate-800 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="space-y-0.5 min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span className="font-black text-white">{w.member}</span>
                            {w.rarity && (
                              <span className={`px-1.5 py-0.5 rounded-md text-[10px] font-black ${w.rarity === 'rainbow' ? 'rl-rainbow-bg text-white' : 'bg-yellow-400 text-slate-950'}`}>
                                {w.rarity === 'rainbow' ? '🌈 무지개' : '✨ 황금'}
                              </span>
                            )}
                            <span className="text-slate-300">· {w.boxLabel}</span>
                            {w.createdAt ? (
                              <span className="text-[10px] text-slate-400 font-mono">
                                ({formatKstDateTime(w.createdAt)})
                              </span>
                            ) : null}
                          </div>
                          {w.rewardText ? (
                            <div className="text-[11px] text-cyan-300 font-mono font-bold flex items-center gap-1">
                              <Ticket className="w-3 h-3" />
                              <span>{w.rewardText}</span>
                            </div>
                          ) : (
                            <div className="text-[11px] text-amber-300 font-mono font-bold flex items-center gap-1">
                              <Coins className="w-3 h-3" />
                              <span>{w.rewardAmount} SOL</span>
                            </div>
                          )}
                        </div>
                        {w.hasReplay && (
                          <button
                            type="button"
                            onClick={() => playReplay(w.replayId || w.id)}
                            className="px-2.5 py-1 rounded-lg bg-fuchsia-500/15 hover:bg-fuchsia-500/25 border border-fuchsia-500/40 text-fuchsia-200 font-bold text-[10px] shrink-0 cursor-pointer transition-colors"
                            title="당첨 장면 다시 보기"
                          >
                            ▶ 리플레이
                          </button>
                        )}
                        {!w.rewardText && <button
                          type="button"
                          onClick={() => handleOpenGachaReward(w.member, false)}
                          className="px-2.5 py-1 rounded-lg bg-purple-500/15 hover:bg-purple-500/25 border border-purple-500/35 text-purple-300 font-bold text-[10px] shrink-0 cursor-pointer transition-colors"
                        >
                          리워드 현황
                        </button>}
                      </div>
                    ))}
                  </div>

                  {!showAllRecentWins && totalRecentCount > RECENT_PREVIEW_COUNT && (
                    <div className="pt-1 flex justify-center">
                      <button
                        type="button"
                        onClick={() => {
                          setShowAllRecentWins(true);
                          setRecentWinsPage(1);
                        }}
                        className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-5 py-2 rounded-xl bg-slate-800/90 hover:bg-slate-700/90 border border-slate-700 hover:border-cyan-500/50 text-slate-200 hover:text-cyan-200 text-xs font-black transition-all cursor-pointer"
                      >
                        <span>더 보기 (전체 {totalRecentCount}건 · 페이지당 {RECENT_PAGE_SIZE}건)</span>
                        <ChevronDown className="w-4 h-4" />
                      </button>
                    </div>
                  )}

                  {showAllRecentWins && totalRecentCount > RECENT_PREVIEW_COUNT && (
                    <div className="pt-2 border-t border-slate-800/80 flex flex-col sm:flex-row items-center justify-between gap-2.5">
                      <span className="text-[11px] text-slate-400 font-mono">
                        {startIdx + 1}–{Math.min(startIdx + RECENT_PAGE_SIZE, totalRecentCount)} / 총{' '}
                        {totalRecentCount}건 ({safePage}/{totalPages} 페이지)
                      </span>

                      {totalPages > 1 && (
                        <div className="flex items-center gap-1 flex-wrap justify-center">
                          <button
                            type="button"
                            disabled={safePage <= 1}
                            onClick={() => setRecentWinsPage(Math.max(1, safePage - 1))}
                            className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white disabled:opacity-35 cursor-pointer"
                          >
                            <ChevronLeft className="w-4 h-4" />
                          </button>

                          {getPageNumbers().map((item, idx) =>
                            item === 'ellipsis' ? (
                              <span key={`ellipsis-${idx}`} className="px-1.5 text-xs text-slate-500">
                                …
                              </span>
                            ) : (
                              <button
                                key={item}
                                type="button"
                                onClick={() => setRecentWinsPage(item)}
                                className={`min-w-[32px] h-8 px-2 rounded-lg border text-xs font-mono font-black transition-all cursor-pointer ${
                                  item === safePage
                                    ? 'bg-amber-500 text-slate-950 border-amber-300 shadow-sm'
                                    : 'bg-slate-950/80 hover:bg-slate-800 border-slate-800 text-slate-300 hover:text-white'
                                }`}
                              >
                                {item}
                              </button>
                            )
                          )}

                          <button
                            type="button"
                            disabled={safePage >= totalPages}
                            onClick={() => setRecentWinsPage(Math.min(totalPages, safePage + 1))}
                            className="inline-flex items-center justify-center w-8 h-8 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white disabled:opacity-35 cursor-pointer"
                          >
                            <ChevronRight className="w-4 h-4" />
                          </button>
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() => {
                          setShowAllRecentWins(false);
                          setRecentWinsPage(1);
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-300 hover:text-white text-[11px] font-bold cursor-pointer"
                      >
                        <ChevronUp className="w-3.5 h-3.5" />
                        <span>최근 4건만 보기</span>
                      </button>
                    </div>
                  )}
                </>
              )}
            </section>
          );
        })()}

        {/* 4. 실시간 가챠방 채팅 · 건의함 (익명닉 + 12인 스티커) */}
        <GachaLiveChat />
      </main>

      {/* 정기 리셋 10초 전 카운트다운 브로드캐스트 팝업 */}
      {resetCountdownSec !== null && resetCountdownSec >= 1 && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-[80] w-[calc(100%-24px)] max-w-md pointer-events-none">
          <div
            className={`px-5 py-3.5 rounded-2xl border shadow-2xl backdrop-blur-md text-center transition-all ${
              resetCountdownSec <= 5
                ? 'bg-rose-950/95 border-rose-400/80 text-rose-100 animate-pulse'
                : 'bg-amber-950/95 border-amber-400/80 text-amber-100'
            }`}
          >
            <div className="text-[11px] font-bold opacity-85 mb-0.5">
              ⏰ 정기 재정렬 · 리필 안내 ({resetTargetLabel} KST)
            </div>
            <div className="text-base sm:text-lg font-black tracking-tight">
              {resetCountdownSec}초 뒤에 가챠가 리셋됩니다.
            </div>
          </div>
        </div>
      )}

      {/* 정기 리셋 5초 전 락다운 오버레이 */}
      {isResetLockdown && (
        <div className="fixed inset-0 z-[75] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm">
          <div className="bg-slate-900 border border-rose-500/60 w-full max-w-sm rounded-3xl p-6 shadow-2xl text-center space-y-4">
            <div className="w-16 h-16 mx-auto rounded-2xl bg-rose-500/20 border border-rose-400/50 flex items-center justify-center text-3xl font-black text-rose-300 font-mono">
              {resetCountdownSec && resetCountdownSec > 0 ? resetCountdownSec : '⏳'}
            </div>
            <div className="space-y-1.5">
              <div className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-rose-500/20 border border-rose-400/40 text-rose-300 text-[11px] font-black">
                🔒 페이지 일시 잠금 (LOCKDOWN)
              </div>
              <h3 className="text-lg font-black text-white">
                {resetCountdownSec && resetCountdownSec > 0
                  ? `${resetCountdownSec}초 뒤에 가챠가 리셋됩니다.`
                  : '가챠판 리셋 진행 중...'}
              </h3>
              <p className="text-xs text-slate-300 leading-relaxed break-keep">
                정기 재정렬 및 리필({resetTargetLabel}) 적용을 위해 가챠 페이지가 잠시 잠겼습니다. 리셋이 완료되면 자동으로 해제됩니다.
              </p>
            </div>
          </div>
        </div>
      )}

      {/* 기기 최초 1회 유저(닉) 확인 팝업 (기기별 1회만 확인, 닉네임 고정 없음) */}
      {isNickConfirmOpen && !isMachineSuspended && (
        <div
          className="fixed inset-0 z-[65] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
          onClick={() => setIsNickConfirmOpen(false)}
        >
          <div
            className="bg-slate-900 border border-amber-400/60 w-full max-w-sm rounded-3xl p-6 shadow-2xl space-y-4 text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-500/20 border border-amber-400/50 flex items-center justify-center text-2xl">
              🙋
            </div>
            <div className="space-y-2">
              <h3 className="text-base sm:text-lg font-black text-white break-keep">
                반드시 올바른 유저(닉)를 선택했습니까?
              </h3>
              <div className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-amber-500/15 border border-amber-400/45 text-amber-300 text-sm font-black">
                <span>현재 선택된 닉네임:</span>
                <span className="text-white">{selectedMember}</span>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed break-keep">
                타인의 닉네임으로 실수하지 않도록 이 기기에서 최초 1회만 확인합니다. 확인 후에는 다시 묻지 않으며, 닉네임은 언제든 자유롭게 바꿀 수 있습니다.
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setIsNickConfirmOpen(false)}
                className="py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs sm:text-sm cursor-pointer"
              >
                다시 선택
              </button>
              <button
                type="button"
                onClick={handleConfirmDeviceNick}
                className="py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-slate-950 font-black text-xs sm:text-sm shadow-lg shadow-amber-500/20 cursor-pointer"
              >
                네, 맞습니다
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 가챠 시작 횟수 선택 & 연속 5가챠(+1 무료) 모달 */}
      {isStartModalOpen && !isMachineSuspended && (() => {
        const maxTickets = selectedBalance.tickets;
        const parsedInput = parseInt(startPlayInput, 10);
        const validCount =
          !isNaN(parsedInput) && parsedInput >= 1 && parsedInput <= maxTickets
            ? parsedInput
            : null;
        const inputBonus = validCount ? Math.floor(validCount / 5) : 0;
        const inputTotal = validCount ? validCount + inputBonus : 0;

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
            onClick={() => !isStarting && setIsStartModalOpen(false)}
          >
            <div
              className="bg-slate-900 border border-cyan-500/50 w-full max-w-sm rounded-3xl p-5 sm:p-6 shadow-2xl space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="text-center space-y-1">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/15 border border-amber-400/40 text-amber-300 text-xs font-black">
                  <Ticket className="w-3.5 h-3.5" />
                  <span>{selectedMember} · 보유 가챠권 {maxTickets}장</span>
                </div>
                <h3 className="text-base sm:text-lg font-black text-white pt-1">
                  {maxTickets >= 5 ? '연속 5가챠를 진행하겠습니까?' : '몇 회 하시겠습니까?'}
                </h3>
                {maxTickets >= 5 && (
                  <p className="text-xs text-cyan-300 font-bold">
                    (연속 5가챠시 1회 무료지급 → 총 6번 연속 플레이!)
                  </p>
                )}
              </div>

              {maxTickets >= 5 && (
                <button
                  type="button"
                  disabled={isStarting}
                  onClick={() => handleStartTurn(5)}
                  className={`w-full py-3.5 px-4 rounded-2xl bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500 hover:from-amber-400 hover:to-rose-400 text-slate-950 font-black text-sm shadow-lg shadow-orange-500/25 transition-all active:scale-95 disabled:opacity-50 cursor-pointer flex flex-col items-center leading-tight gap-0.5 ${
                    validCount === 5 ? 'ring-2 ring-yellow-300 scale-[1.01]' : ''
                  }`}
                >
                  <span>🔥 예! 연속 5가챠 진행 (총 6회)</span>
                  <span className="text-[11px] font-bold text-slate-900/90">
                    가챠권 5장 사용 + 1회 무료 보너스 지급
                  </span>
                </button>
              )}

              <div className="p-3.5 rounded-2xl bg-slate-950/90 border border-slate-800 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-300">
                    {maxTickets >= 5 ? '또는 직접 횟수 입력' : '진행할 가챠 횟수 입력'}
                  </span>
                  <span className="text-[11px] text-slate-400 font-mono">최대 {maxTickets}회</span>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={maxTickets}
                    value={startPlayInput}
                    onChange={(e) => {
                      const raw = e.target.value;
                      if (raw === '') {
                        setStartPlayInput('');
                        setStartModalError('');
                        return;
                      }
                      const num = parseInt(raw, 10);
                      if (isNaN(num)) return;
                      if (num > maxTickets) {
                        setStartPlayInput(String(maxTickets));
                        setStartModalError(`보유 가챠권(${maxTickets}장)을 넘을 수 없습니다.`);
                      } else if (num < 1) {
                        setStartPlayInput('1');
                        setStartModalError('');
                      } else {
                        setStartPlayInput(String(num));
                        setStartModalError('');
                      }
                    }}
                    className="w-full bg-slate-900 border border-slate-700 focus:border-cyan-400 rounded-xl px-3.5 py-2.5 text-center text-base font-black text-white font-mono outline-none"
                  />
                  <span className="text-xs font-bold text-slate-400 shrink-0">회</span>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  {[1, 2, 3, 4, 5].filter((n) => n <= maxTickets).map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => {
                        setStartPlayInput(String(n));
                        setStartModalError('');
                      }}
                      className={`flex-1 min-w-[44px] py-1.5 rounded-lg border text-xs font-bold cursor-pointer transition-colors ${
                        startPlayInput === String(n)
                          ? 'bg-cyan-500/25 border-cyan-400 text-cyan-200 ring-1 ring-cyan-400/50'
                          : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                      }`}
                    >
                      {n}회
                    </button>
                  ))}
                </div>
                <p className="text-[10px] text-slate-500 text-center">
                  ⌨️ ←/→·↑/↓ (또는 숫자키) 횟수 이동 · Enter 시작 · Esc 취소
                </p>

                {validCount !== null && inputBonus > 0 && (
                  <p className="text-[11px] text-amber-300 font-bold text-center">
                    🎁 {validCount}장 사용 → 보너스 +{inputBonus}회 무료 (총 {inputTotal}회 연속!)
                  </p>
                )}

                {maxTickets < 5 && (
                  <p className="text-[10px] text-slate-500 text-center">
                    💡 가챠권 5장 이상 보유 시 연속 5가챠(+1회 무료)를 이용할 수 있습니다.
                  </p>
                )}
              </div>

              {startModalError && (
                <p className="text-xs text-rose-400 font-bold text-center">{startModalError}</p>
              )}

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={isStarting}
                  onClick={() => setIsStartModalOpen(false)}
                  className="py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs sm:text-sm cursor-pointer disabled:opacity-50"
                >
                  취소
                </button>
                <button
                  type="button"
                  disabled={isStarting || validCount === null}
                  onClick={() => validCount !== null && handleStartTurn(validCount)}
                  className="py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white font-black text-xs sm:text-sm shadow-lg shadow-cyan-500/20 cursor-pointer disabled:opacity-40"
                >
                  {isStarting
                    ? '준비 중...'
                    : validCount
                    ? inputBonus > 0
                      ? `${validCount}장 시작 (총 ${inputTotal}회)`
                      : `${validCount}회 가챠 시작`
                    : '횟수 입력'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* 가챠 리워드(0.001 SOL = 1가챠권) 교환 모달 */}
      {isSolExchangeModalOpen && !isMachineSuspended && (() => {
        const parsedCount = parseInt(solExchangeInput, 10);
        const validCount =
          !isNaN(parsedCount) && parsedCount >= 1 && parsedCount <= maxSolExchangeTickets
            ? parsedCount
            : null;
        const solCost = validCount ? Math.round(validCount * 0.001 * 10000) / 10000 : 0;
        const solAfter = validCount
          ? Math.max(0, Math.round((myAvailableGachaSol - solCost) * 10000) / 10000)
          : myAvailableGachaSol;

        return (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm"
            onClick={() => !isExchangingSol && setIsSolExchangeModalOpen(false)}
          >
            <div
              className="bg-slate-900 border border-emerald-500/50 w-full max-w-sm rounded-3xl p-5 sm:p-6 shadow-2xl space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="text-center space-y-1">
                <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/15 border border-emerald-400/40 text-emerald-300 text-xs font-black font-mono">
                  <Coins className="w-3.5 h-3.5" />
                  <span>{selectedMember} · 보유 {myAvailableGachaSol} SOL</span>
                </div>
                <h3 className="text-base sm:text-lg font-black text-white pt-1">
                  가챠권을 몇 장 교환하시겠습니까?
                </h3>
                <p className="text-xs text-emerald-300 font-bold">
                  0.001 SOL당 가챠권 1장 (최대 {maxSolExchangeTickets}장 교환 가능)
                </p>
              </div>

              <div className="p-3.5 rounded-2xl bg-slate-950/90 border border-slate-800 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-300">교환할 가챠권 수량</span>
                  <span className="text-[11px] text-slate-400 font-mono">최대 {maxSolExchangeTickets}장</span>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={maxSolExchangeTickets}
                    value={solExchangeInput}
                    onChange={(e) => {
                      const raw = e.target.value;
                      if (raw === '') {
                        setSolExchangeInput('');
                        setSolExchangeError('');
                        return;
                      }
                      const num = parseInt(raw, 10);
                      if (isNaN(num)) return;
                      if (num > maxSolExchangeTickets) {
                        setSolExchangeInput(String(maxSolExchangeTickets));
                        setSolExchangeError(`최대 교환 가능 수량(${maxSolExchangeTickets}장)을 초과할 수 없습니다.`);
                      } else if (num < 1) {
                        setSolExchangeInput('1');
                        setSolExchangeError('');
                      } else {
                        setSolExchangeInput(String(num));
                        setSolExchangeError('');
                      }
                    }}
                    className="w-full bg-slate-900 border border-slate-700 focus:border-emerald-400 rounded-xl px-3.5 py-2.5 text-center text-base font-black text-white font-mono outline-none"
                  />
                  <span className="text-xs font-bold text-slate-400 shrink-0">장</span>
                </div>

                <div className="flex items-center gap-1.5 flex-wrap">
                  {[1, 5, 10, 15].filter((n) => n < maxSolExchangeTickets).map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => {
                        setSolExchangeInput(String(n));
                        setSolExchangeError('');
                      }}
                      className={`flex-1 min-w-[44px] py-1.5 rounded-lg border text-xs font-bold cursor-pointer ${
                        solExchangeInput === String(n)
                          ? 'bg-emerald-500/25 border-emerald-400 text-emerald-200'
                          : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-white'
                      }`}
                    >
                      {n}장
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      setSolExchangeInput(String(maxSolExchangeTickets));
                      setSolExchangeError('');
                    }}
                    className={`flex-1 min-w-[60px] py-1.5 rounded-lg border text-xs font-black cursor-pointer ${
                      solExchangeInput === String(maxSolExchangeTickets)
                        ? 'bg-emerald-500/30 border-emerald-400 text-emerald-200'
                        : 'bg-slate-900 border-emerald-500/30 text-emerald-300 hover:bg-emerald-500/15'
                    }`}
                  >
                    최대 ({maxSolExchangeTickets}장)
                  </button>
                </div>

                {validCount !== null && (
                  <div className="p-2.5 rounded-xl bg-slate-900 border border-slate-800 text-[11px] space-y-1">
                    <div className="flex items-center justify-between text-slate-300">
                      <span>차감 리워드</span>
                      <strong className="text-amber-300 font-mono">-{solCost} SOL</strong>
                    </div>
                    <div className="flex items-center justify-between text-slate-300">
                      <span>교환 후 남은 리워드</span>
                      <strong className="text-cyan-300 font-mono">{solAfter} SOL</strong>
                    </div>
                    <div className="flex items-center justify-between text-emerald-300 font-bold pt-0.5 border-t border-slate-800">
                      <span>획득 가챠권</span>
                      <strong className="font-mono">+{validCount}장</strong>
                    </div>
                  </div>
                )}
              </div>

              {solExchangeError && (
                <p className="text-xs text-rose-400 font-bold text-center">{solExchangeError}</p>
              )}

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={isExchangingSol}
                  onClick={() => setIsSolExchangeModalOpen(false)}
                  className="py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs sm:text-sm cursor-pointer disabled:opacity-50"
                >
                  취소
                </button>
                <button
                  type="button"
                  disabled={isExchangingSol || validCount === null}
                  onClick={() => validCount !== null && handleConfirmSolExchange(validCount)}
                  className="py-2.5 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 hover:from-emerald-400 hover:to-teal-400 text-slate-950 font-black text-xs sm:text-sm shadow-lg shadow-emerald-500/20 cursor-pointer disabled:opacity-40"
                >
                  {isExchangingSol ? '교환 중...' : validCount ? `${validCount}장 교환하기` : '수량 입력'}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* 연속 2회 이상 가챠 주의 안내 팝업 */}
      {pendingMultiPlayCount !== null && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-4 bg-black/85 backdrop-blur-sm"
          onClick={() => !isStarting && setPendingMultiPlayCount(null)}
        >
          <div
            className="bg-slate-900 border border-amber-500/60 w-full max-w-sm rounded-3xl p-6 shadow-2xl space-y-4 text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-12 h-12 mx-auto rounded-2xl bg-amber-500/20 border border-amber-400/50 flex items-center justify-center text-2xl">
              ⚠️
            </div>
            <div className="space-y-2">
              <h3 className="text-base font-black text-amber-300">연속 가챠 주의 안내</h3>
              <p className="text-xs sm:text-sm text-white font-bold leading-relaxed break-keep">
                연속 가챠를 시도합니다. 도중에 브라우져를 나가면 가챠는 무효가 되고 가챠권(티켓)은 반환받지 못 합니다.
              </p>
              <p className="text-[11px] text-emerald-300 font-bold">
                ※ 연속 가챠 도중 조기 당첨 시 남은 미사용 가챠권은 자동으로 정상 반환됩니다.
              </p>
              <p className="text-[11px] text-slate-400">
                (선택한 가챠권 {pendingMultiPlayCount}장
                {Math.floor(pendingMultiPlayCount / 5) > 0
                  ? ` + 무료 보너스 ${Math.floor(pendingMultiPlayCount / 5)}회 = 총 ${
                      pendingMultiPlayCount + Math.floor(pendingMultiPlayCount / 5)
                    }회 연속`
                  : ` = 총 ${pendingMultiPlayCount}회 연속`}
                )
              </p>
            </div>
            <div className="grid grid-cols-2 gap-2.5 pt-1">
              <button
                type="button"
                disabled={isStarting}
                onClick={() => setPendingMultiPlayCount(null)}
                className="py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs sm:text-sm cursor-pointer disabled:opacity-50"
              >
                취소
              </button>
              <button
                type="button"
                disabled={isStarting}
                onClick={() => handleStartTurn(pendingMultiPlayCount, true)}
                className="py-2.5 rounded-xl bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500 hover:from-amber-400 hover:to-rose-400 text-slate-950 font-black text-xs sm:text-sm shadow-lg shadow-orange-500/25 cursor-pointer disabled:opacity-50"
              >
                {isStarting ? '시작 중...' : '확인 · 시작하기'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 당첨 축하 폭죽 팝업 */}
      <GachaWinModal
        isOpen={!!activeWinModal}
        onClose={() => {
          setActiveWinModal(null);
          setActiveWinRefundedTickets(0);
          if (pendingNextTurnKey) {
            const nextKey = pendingNextTurnKey;
            setPendingNextTurnKey(null);
            setActiveTurnKey(nextKey);
          }
        }}
        winRecord={activeWinModal}
        refundedTickets={activeWinRefundedTickets}
      />

      {/* 가챠 공지사항 모달 (2026-12-03: 기존 공지 정리 · 가챠 시즌2 공지만) */}
      {isUfoNoticeOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm" onClick={() => setIsUfoNoticeOpen(false)}>
          <div className="bg-slate-900 border border-slate-700 w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]" onClick={(e) => e.stopPropagation()}>
            <div className="px-5 py-4 bg-gradient-to-r from-emerald-950/60 via-slate-900 to-slate-900 border-b border-emerald-500/25 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center text-emerald-300">
                  <Megaphone className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-black text-white">가챠 공지사항</h2>
                  <p className="text-[11px] text-slate-400">가챠 시즌2 안내</p>
                </div>
              </div>
              <button type="button" onClick={() => setIsUfoNoticeOpen(false)} className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 cursor-pointer">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="p-5 space-y-3 overflow-y-auto text-xs sm:text-sm text-slate-200">
              {/* 가챠판 리필 시간 (서버 정기 스케줄: lib/gachaServer.ts — KST 10:30 · 14:00 · 23:00) */}
              <div className="bg-slate-950/90 rounded-2xl border border-cyan-400/50 px-4 py-3.5">
                <div className="flex items-center gap-2 mb-2">
                  <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-cyan-400/15 text-cyan-200 border border-cyan-400/50 shrink-0">⏰ 가챠판 리필 시간</span>
                  <span className="text-[11px] text-slate-400">매일 · 한국 시간</span>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {['10:30', '14:00', '23:00'].map((t) => (
                    <div key={t} className="rounded-xl bg-cyan-500/10 border border-cyan-400/30 py-2 text-center text-base sm:text-lg font-black text-cyan-100 font-mono">{t}</div>
                  ))}
                </div>
                <p className="mt-2 text-[11px] text-slate-400 leading-relaxed">
                  전 가챠판 상품이 처음 배치로 재정렬되고 빈 자리가 채워집니다. (메달 푸셔 캡슐도 같은 시간에 리필 · 리필 직전 몇 초 동안은 가챠 시작이 잠시 막힙니다)
                </p>
              </div>
              <div className="bg-slate-950/90 rounded-2xl border border-cyan-400/60 overflow-hidden shadow-[0_0_24px_rgba(34,211,238,0.14)]">
                <button
                  type="button"
                  onClick={() => toggleNoticeCard('261213')}
                  className="w-full px-4 py-3.5 flex items-center justify-between gap-2 border-b border-slate-800/80 hover:bg-slate-900/60 transition-colors cursor-pointer text-left"
                >
                  <div className="flex items-center gap-2 min-w-0 overflow-x-auto no-scrollbar touch-pan-x">
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-cyan-400/20 text-cyan-200 border border-cyan-400/50 shrink-0">📌 261213 공지</span>
                    <span className="text-xs sm:text-sm font-bold text-white whitespace-nowrap shrink-0 pr-1">모의투자·인형뽑기·마작 업데이트</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] text-slate-400 font-mono hidden sm:inline">2026-12-13</span>
                    {noticeExpanded['261213'] ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
                  </div>
                </button>
                {noticeExpanded['261213'] && (
                  <div className="px-4 pb-4 pt-3 space-y-2 text-slate-200 leading-relaxed font-medium text-xs">
                    <p>• 명예의 전당 <strong className="text-slate-300">리워드 신청 버튼</strong>이 임시 비활성화(리워드 준비중입니다)되었습니다.</p>
                    <p>• <strong className="text-cyan-300">모의투자 개편</strong>: 단위 PT → AI(원화) 변경 및 <strong className="text-cyan-200">AL(달러화, 기본 50,000,000 AL 지급)</strong> 도입, <strong className="text-white">AI ↔ AL 환전</strong> 기능 추가</p>
                    <p>• <strong className="text-emerald-300">모의투자 신규 5종목</strong> 추가: SOXL, TQQQ, ANT, CRWV, AAPL (달러 단위 매매)</p>
                    <p>• 모든 <strong className="text-amber-300">3D 인형뽑기 상품투입구(ㄱ자)</strong> 가로·세로를 10%씩 확대했습니다.</p>
                    <p>• <strong className="text-violet-300">연속가챠</strong> 2회차 이후 크레인을 움직이기 전까지 <strong className="text-white">항공뷰·우측뷰</strong> 전환이 가능하며, <strong className="text-slate-300">start.mp3</strong>는 첫 판에만 재생됩니다.</p>
                    <p>• <strong className="text-pink-300">대형인형(란기쿠·수영복 레제)</strong> 품절 시 진열장 내부가 비어 보이도록 개선했습니다.</p>
                    <p>• 미니게임에 <strong className="text-emerald-300">정식 4인 리치마작(1 vs 3 AI · 멤버 4인 멀티 테이블 · 룰/족보 가이드)</strong>이 추가되었습니다.</p>
                    <p>• <strong className="text-amber-300">일일퀘스트(일퀘)</strong> 도입: 매일 랜덤 3종 완료 시 각 +1장 + 올클리어 보너스 +1장 (하루 최대 +4장)</p>
                    <p>• 명예의 전당 도감에 <strong className="text-cyan-300">전 멤버 피규어·인형 도감 수집률 랭킹</strong>이 추가되었습니다.</p>
                  </div>
                )}
              </div>
              <div className="bg-slate-950/90 rounded-2xl border border-emerald-400/50 overflow-hidden shadow-[0_0_24px_rgba(16,185,129,0.12)]">
                <button
                  type="button"
                  onClick={() => toggleNoticeCard('261210')}
                  className="w-full px-4 py-3.5 flex items-center justify-between gap-2 border-b border-slate-800/80 hover:bg-slate-900/60 transition-colors cursor-pointer text-left"
                >
                  <div className="flex items-center gap-2 min-w-0 overflow-x-auto no-scrollbar touch-pan-x">
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-400/20 text-emerald-200 border border-emerald-400/50 shrink-0">📌 261210 공지</span>
                    <span className="text-xs sm:text-sm font-bold text-white whitespace-nowrap shrink-0 pr-1">로비·미니게임 업데이트 안내</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] text-slate-400 font-mono hidden sm:inline">2026-12-10</span>
                    {noticeExpanded['261210'] ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
                  </div>
                </button>
                {noticeExpanded['261210'] && (
                  <div className="px-4 pb-4 pt-3 space-y-2 text-slate-200 leading-relaxed font-medium text-xs">
                    <p>• <strong className="text-amber-300">맞고 폭탄</strong> 도입(3장+바닥 1장 → 4장 쓸이·피 1장 뺏기·×2·폭탄 패스권 +2) 및 맞고·섯다 <strong className="text-white">실제 화투 이미지</strong> 적용</p>
                    <p>• <strong className="text-white">맞고·섯다 다이</strong> 시 일일 플레이 횟수 차감 제외 (전체 횟수 제한 게임 관리자 초기화 추가)</p>
                    <p>• <strong className="text-pink-300">대형인형(란기쿠·레제 수영복)</strong> 당첨 시 품절 처리 (정기 리필 10:30·14:00·23:00 및 관리자 리필)</p>
                    <p>• <strong className="text-cyan-300">리플레이</strong> 게임별 필터 탭 추가 (기본: 전체)</p>
                    <p>• 로비 <strong className="text-emerald-300">선물 상자</strong> 사각지대 드랍 좌표 개선 및 관리자 재위치 기능 추가</p>
                  </div>
                )}
              </div>
              <div className="bg-slate-950/90 rounded-2xl border border-yellow-400/60 overflow-hidden shadow-[0_0_24px_rgba(250,204,21,0.12)]">
                <button
                  type="button"
                  onClick={() => toggleNoticeCard('261203')}
                  className="w-full px-4 py-3.5 flex items-center justify-between gap-2 border-b border-slate-800/80 hover:bg-slate-900/60 transition-colors cursor-pointer text-left"
                >
                  <div className="flex items-center gap-2 min-w-0 overflow-x-auto no-scrollbar touch-pan-x">
                    <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-yellow-400/20 text-yellow-200 border border-yellow-400/50 shrink-0">📌 261203 공지</span>
                    <span className="text-xs sm:text-sm font-bold text-white whitespace-nowrap shrink-0 pr-1">가챠 강제 시즌2 진행 안내</span>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[11px] text-slate-400 font-mono hidden sm:inline">2026-12-03</span>
                    {noticeExpanded['261203'] ? <ChevronUp className="w-4 h-4 text-slate-400" /> : <ChevronDown className="w-4 h-4 text-slate-400" />}
                  </div>
                </button>
                {noticeExpanded['261203'] && (
                  <div className="px-4 pb-4 pt-3 space-y-2.5 text-slate-200 leading-relaxed font-medium">
                    <p className="flex items-start gap-2">
                      <Megaphone className="w-4 h-4 text-yellow-300 shrink-0 mt-0.5" />
                      <span>운영 미스(리워드 정책)로 인한 <strong className="text-yellow-200">강제 시즌2</strong>를 진행합니다.</span>
                    </p>
                    <p className="flex items-start gap-2">
                      <Sparkles className="w-4 h-4 text-violet-300 shrink-0 mt-0.5" />
                      <span>가챠의 재미 특성상 실제 리워드가 없으면 안된다는 것이 운영자의 생각.</span>
                    </p>
                    <p className="flex items-start gap-2">
                      <Clock className="w-4 h-4 text-cyan-300 shrink-0 mt-0.5" />
                      <span>모든 지급은 <strong className="text-white">'선착순'</strong>으로 이루어 지며, 어떠한 꼼수, 얌시, 버그 모두 혼용 사용 가능.</span>
                    </p>
                    <p className="flex items-start gap-2">
                      <Coins className="w-4 h-4 text-amber-300 shrink-0 mt-0.5" />
                      <span>모든 SOL 리워드는 시즌1의 <strong className="text-amber-300">1/10</strong>로 축소합니다.</span>
                    </p>
                    <p className="flex items-start gap-2">
                      <Info className="w-4 h-4 text-rose-300 shrink-0 mt-0.5" />
                      <span>가챠 지갑이 오링 나면 새로 잔고 채울 때까지 <strong className="text-rose-300">무기한 무보상 SOL 정책</strong>으로 전환하며 지갑 채워지면 시즌3으로 전환합니다.</span>
                    </p>
                    <p className="flex items-start gap-2">
                      <Trophy className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                      <span>가챠 시즌1의 상위 1,2,3 등에게 가챠권 <strong className="text-amber-300">30, 20, 10</strong>을 지급했습니다.</span>
                    </p>
                    <p className="flex items-start gap-2">
                      <Gift className="w-4 h-4 text-emerald-300 shrink-0 mt-0.5" />
                      <span><span className="block">버그바운티 : <strong className="text-emerald-300">+5 가챠권</strong></span><span className="block">적당하고 합당한 건의 및 요청 : <strong className="text-emerald-300">+3 가챠권</strong></span></span>
                    </p>
                  </div>
                )}
              </div>
              <div className="pt-1 flex justify-end">
                <button type="button" onClick={() => setIsUfoNoticeOpen(false)} className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs sm:text-sm font-bold cursor-pointer transition-colors">
                  확인
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 가챠 운영자 지갑 (2026-12-03 지갑 분리) */}
      <OperatorBalanceModal isOpen={isWalletOpen} onClose={() => setIsWalletOpen(false)} isAdmin={isAdmin} wallet="gacha" />

      {/* UFO 가챠 명예의 전당 모달 */}
      <LeaderboardModal
        isOpen={isLeaderboardOpen}
        onClose={() => setIsLeaderboardOpen(false)}
        stats={gachaWinStats}
        mode="gacha"
        season={gachaSeason?.season}
        prevSeasonStats={gachaSeason?.prevSeasonWinStats}
        usedWinsByMember={usedWinsByMember}
        availableSolByMember={availableGachaSolByMember}
        onSelectMemberReward={(member) => handleOpenGachaReward(member, false)}
      />

      {/* UFO 가챠 리워드 신청 & 지급 현황 모달 */}
      <RewardModal
        isOpen={isRewardModalOpen}
        onClose={() => {
          setIsRewardModalOpen(false);
          setRewardStartApply(false);
        }}
        initialMember={rewardInitialMember}
        isAdmin={isAdmin}
        memberWinStats={gachaWinStats}
        mode="gacha"
        initialStartApply={rewardStartApply}
        onApplySuccess={fetchState}
      />

      {/* 관리자 로그인 모달 (서버 /api/admin/verify 연동) */}
      <GachaPrizeInfoModal
        isOpen={isPrizeInfoOpen}
        onClose={() => setIsPrizeInfoOpen(false)}
        currentMachineIndex={selectedMachineIndex}
        onSelectMachine={handleSelectMachine}
      />

      <PresenceModal
        isOpen={isPresenceOpen}
        onClose={() => setIsPresenceOpen(false)}
      />

      <AdminLoginModal
        isOpen={isAdminLoginOpen}
        onClose={() => setIsAdminLoginOpen(false)}
        onSuccess={() => setIsAdmin(true)}
      />
    </div>
  );
}
