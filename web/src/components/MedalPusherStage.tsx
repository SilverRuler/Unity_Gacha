import { useCallback, useEffect, useRef, useState } from 'react';
import { LobbyBackButton } from '@/components/LobbyBackButton';
import type { GachaTicketBalance, GachaWinRecord } from '@/types/gacha';
import { startUnityMedalEngine, type MedalControl, type MedalField, type MedalPrizeView } from '@/unity/unityMedalEngine';

/**
 * 🪙 메달 푸셔 (미니게임)
 *  - 가챠권 1장 → 메달 30개 (서버 영구 적립, 환전 불가)
 *  - [투입] 으로 좌우로 움직이는 투입기에서 메달을 떨어뜨리면 왕복 밀판이 더미를 밀어낸다
 *  - 앞으로 떨어진 메달은 다시 내 메달 / 옆 홈으로 빠지면 소멸
 *  - 포켓몬 캡슐(상품)을 앞으로 떨어뜨리면 SOL 당첨 (✨ 황금 ×2 / 🌈 무지개 ×5)
 *  - 1인 독점. 필드(메달 더미)는 서버에 저장되어 다음 사람에게 이어진다.
 */
const MEDAL_API = '/api/gacha/medal';
const SYNC_MS = 2500;
const SNAPSHOT_EVERY = 2; // 동기화 2번(5초)에 1번 필드 스냅샷을 서버에 저장 (로컬 스냅샷은 매번)
const AUTO_DROP_MS = 340;
const IDLE_LEAVE_MS = 90 * 1000;

interface Props {
  /** 로비 모드일 때 점검 안내에 [로비로 돌아가기] */
  onBackToLobby?: () => void;
  selectedMember: string;
  selectedMemberTickets: number;
  sandboxMode: boolean;
  suspended: boolean;
  playTone: (freq: number, dur?: number, type?: OscillatorType, gain?: number) => void;
  onPlayed?: (r: {
    won: boolean;
    winRecord: GachaWinRecord | null;
    ticketsByMember: Record<string, GachaTicketBalance>;
    message: string;
  }) => void;
  /** 🎬 리플레이 (12-05): Unity 녹화본을 재생 (서버 상태·세션과 무관, 조작 없음) */
  replay?: any | null;
  onReplayEnd?: () => void;
}

type Lock = { active: boolean; member: string | null; expiresAt: number };

const post = async (body: any) => {
  const resp = await fetch(MEDAL_API, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    keepalive: body?.action === 'leave',
  });
  const data = await resp.json().catch(() => ({}));
  return { ok: resp.ok && data?.success, status: resp.status, data };
};

const SANDBOX_PRIZE_TYPES = ['see', 'ggobu', 'fire'];
const sandboxPrize = (i: number): MedalPrizeView => {
  const r = Math.random();
  return {
    id: `sbx_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
    type: SANDBOX_PRIZE_TYPES[Math.floor(Math.random() * 3)],
    ...(r < 0.1 ? { rarity: 'rainbow' as const } : r < 0.3 ? { rarity: 'gold' as const } : {}),
  };
};

export function MedalPusherStage({ selectedMember, selectedMemberTickets, sandboxMode, suspended, playTone, onPlayed, onBackToLobby, replay = null, onReplayEnd }: Props) {
  const replayRef = useRef(replay);
  const onReplayEndRef = useRef(onReplayEnd);
  onReplayEndRef.current = onReplayEnd;
  const mountRef = useRef<HTMLDivElement>(null);
  const ctrlRef = useRef<MedalControl | null>(null);
  const [engineReady, setEngineReady] = useState(false);
  const [engineError, setEngineError] = useState('');
  const [loaded, setLoaded] = useState(false);

  const [medals, setMedals] = useState(0);
  const [turnId, setTurnId] = useState<string | null>(null);
  const [lock, setLock] = useState<Lock>({ active: false, member: null, expiresAt: 0 });
  const [dailyBuy, setDailyBuy] = useState<{ used: number; limit: number | null }>({ used: 0, limit: null }); // 12-07: 제한 없음
  const [busy, setBusy] = useState(false);
  const [auto, setAuto] = useState(false);
  const [msg, setMsg] = useState<{ text: string; tone: 'info' | 'win' | 'error' } | null>(null);
  const [sessionStats, setSessionStats] = useState({ inserted: 0, returned: 0 });
  const [camView, setCamView] = useState<'front' | 'top'>('front');
  const [refill, setRefill] = useState<{ count: number; max: number; nextLabel: string } | null>(null);

  // 서버 반영 대기 중인 값 (동기화 때 비움)
  const pending = useRef({ inserted: 0, returned: 0, won: [] as string[] });
  const medalsRef = useRef(0);
  const turnIdRef = useRef<string | null>(null);
  const fieldRef = useRef<MedalField | null>(null);
  const lastFieldRef = useRef<any>(null);
  const syncTick = useRef(0);
  const syncing = useRef(false);
  const lastDropAt = useRef(Date.now());
  const memberRef = useRef(selectedMember);
  const prizesRef = useRef<MedalPrizeView[]>([]);
  // 상품 구성이 바뀌었으면(정기 리필 등) 엔진에 반영
  const applyPrizes = useCallback((list: MedalPrizeView[], force = false) => {
    const key = (l: MedalPrizeView[]) => l.map((p) => p.id).sort().join(',');
    const changed = key(list) !== key(prizesRef.current);
    prizesRef.current = list;
    if (changed || force) ctrlRef.current?.setPrizes(list);
  }, []);
  const onPlayedRef = useRef(onPlayed);
  onPlayedRef.current = onPlayed;
  memberRef.current = selectedMember;
  medalsRef.current = medals;
  turnIdRef.current = turnId;

  const inSession = Boolean(turnId);
  const lockedByOther = !sandboxMode && lock.active && lock.member && lock.member !== selectedMember ? lock.member : null;

  const flash = useCallback((text: string, tone: 'info' | 'win' | 'error' = 'info') => setMsg({ text, tone }), []);

  // ── 서버 상태 로드 ──
  const loadState = useCallback(async (enterField: boolean) => {
    try {
      const { ok, data } = await post({ action: 'state', member: memberRef.current });
      if (!ok) {
        // 서버 응답이 없으면 기본 필드로 보기만 (연습실은 그대로 플레이 가능)
        if (enterField && !fieldRef.current) {
          const field: MedalField = { medals: [], prizes: [0, 1, 2].map(sandboxPrize) };
          prizesRef.current = field.prizes;
          fieldRef.current = field;
          ctrlRef.current?.enter(field);
        }
        if (sandboxMode) setLoaded(true);
        return;
      }
      setLock(data.lock);
      if (data.dailyBuy) setDailyBuy(data.dailyBuy);
      if (data.refill) setRefill(data.refill);
      if (!sandboxMode) {
        setMedals(data.medals || 0);
        if (data.turnId && !turnIdRef.current) setTurnId(data.turnId);
      }
      if (enterField) {
        const field: MedalField = { medals: data.field?.medals || [], prizes: data.field?.prizes || [], pp: data.field?.pp };
        if (sandboxMode && field.prizes.length === 0) field.prizes = [0, 1, 2].map(sandboxPrize);
        prizesRef.current = field.prizes;
        fieldRef.current = field;
        ctrlRef.current?.enter(field);
      }
      setLoaded(true);
    } catch {
      /* 네트워크 오류: 다음 폴링에서 재시도 */
    }
  }, [sandboxMode]);

  // 📦 12-07 관리자가 상품 캡슐을 리필·원위치하면 필드를 다시 그린다
  useEffect(() => {
    const on = () => void loadState(true);
    window.addEventListener('aial-medal-admin-refill', on);
    return () => window.removeEventListener('aial-medal-admin-refill', on);
  }, [loadState]);

  // 🛠️ 관리자가 이 멤버의 하루 제한을 초기화하면 구매 한도 표시를 바로 갱신
  useEffect(() => {
    const onReset = (e: Event) => {
      const d = (e as CustomEvent).detail || {};
      if (d.game === 'medal' && d.member === memberRef.current) void loadState(false);
    };
    window.addEventListener('aial-quota-reset', onReset);
    return () => window.removeEventListener('aial-quota-reset', onReset);
  }, [loadState]);

  // ── 동기화 (투입/회수/상품/필드) ──
  const sync = useCallback(async (action: 'sync' | 'leave' = 'sync') => {
    if (sandboxMode) return;
    const tid = turnIdRef.current;
    if (!tid || syncing.current) return;
    syncing.current = true;
    try {
      let field: any = undefined;
      syncTick.current += 1;
      // 로컬 스냅샷은 매번 갱신해 두고(탭 이탈 대비), 서버에는 SNAPSHOT_EVERY 번에 1번 + 종료/당첨 때 보낸다
      const snap = action === 'leave' ? ctrlRef.current?.snapshotNow() || (await ctrlRef.current?.snapshot()) : await ctrlRef.current?.snapshot();
      if (snap) lastFieldRef.current = snap;
      if (action === 'leave' || pending.current.won.length > 0 || syncTick.current % SNAPSHOT_EVERY === 0) {
        field = lastFieldRef.current || undefined;
      }
      const sent = { ...pending.current, won: [...pending.current.won] };
      pending.current = { inserted: 0, returned: 0, won: [] };
      const { ok, data } = await post({
        action,
        member: memberRef.current,
        turnId: tid,
        inserted: sent.inserted,
        returned: sent.returned,
        wonPrizeIds: sent.won,
        field,
      });
      if (!ok) {
        if (data?.lost) {
          setTurnId(null);
          setAuto(false);
          ctrlRef.current?.run(false);
          if (action !== 'leave') flash('⏱️ 세션이 만료되어 종료되었습니다.', 'error');
          if (typeof data.medals === 'number') setMedals(data.medals);
        } else {
          // 일시 오류 → 다음 동기화에 다시 보냄
          pending.current.inserted += sent.inserted;
          pending.current.returned += sent.returned;
          pending.current.won.push(...sent.won);
        }
        return;
      }
      setMedals(Math.max(0, (data.medals || 0) - pending.current.inserted + pending.current.returned));
      if (data.lock) setLock(data.lock);
      if (data.refill) setRefill(data.refill);
      if (Array.isArray(data.prizes)) applyPrizes(data.prizes, sent.won.length > 0 || (data.rejected || []).length > 0);
      const wins = (data.wins || []) as GachaWinRecord[];
      if (wins.length > 0) {
        // 🎬 캡슐이 떨어진 뒤 1.3초 더 녹화한 다음, 최근 12초를 리플레이로 올린다
        const ids = wins.map((w) => w.id);
        const member = memberRef.current;
        setTimeout(() => {
          const rec = ctrlRef.current?.grabReplay();
          if (!rec) return;
          void post({ action: 'replay', member, turnId: tid, winIds: ids, replay: rec }).catch(() => {});
        }, 1300);
      }
      for (const w of wins) {
        onPlayedRef.current?.({
          won: true,
          winRecord: w,
          ticketsByMember: data.ticketsByMember || {},
          message: `🪙 메달 푸셔 당첨! ${w.boxLabel} (+${w.rewardAmount} SOL)`,
        });
        flash(`🎉 ${w.boxLabel} 당첨! +${w.rewardAmount} SOL`, 'win');
      }
      if ((data.rejected || []).length) {
        flash('상품이 떨어졌지만 인정되지 않았습니다 (상품마다 메달 8개 이상 투입 필요 · 하루 8회 한도) — 상품은 필드로 돌아갑니다', 'error');
      }
      if (action === 'leave') {
        setTurnId(null);
        setAuto(false);
      }
    } catch {
      /* 다음 주기에 재시도 */
    } finally {
      syncing.current = false;
    }
  }, [sandboxMode, flash]);

  // ── Unity 엔진 ──
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;
    const eng = startUnityMedalEngine({
      container,
      onReady: () => setEngineReady(true),
      onError: (m) => setEngineError(m),
      playTone,
      onReplayEnd: () => onReplayEndRef.current?.(),
      onOut: (ret, lost) => {
        if (!turnIdRef.current) return;
        if (ret > 0) {
          pending.current.returned += ret;
          setMedals((m) => m + ret);
        }
        setSessionStats((s) => ({ ...s, returned: s.returned + ret }));
        void lost;
      },
      onPrize: (id, rarity) => {
        if (!turnIdRef.current) return;
        if (sandboxMode) {
          const label = rarity === 'rainbow' ? '🌈 무지개 ' : rarity === 'gold' ? '✨ 황금 ' : '';
          flash(`🎉 (연습실) ${label}캡슐 당첨! 실제 보상은 없습니다`, 'win');
          const next = prizesRef.current.filter((p) => p.id !== id).concat(sandboxPrize(Date.now() % 1000));
          prizesRef.current = next;
          ctrlRef.current?.setPrizes(next);
          return;
        }
        pending.current.won.push(id);
        void sync('sync');
      },
    });
    ctrlRef.current = eng.control;
    if (replayRef.current) eng.control.replay(replayRef.current);
    else void loadState(true);
    return () => {
      // 언마운트(탭 전환) 시 세션 정리: 마지막 스냅샷과 남은 투입/회수를 함께 보내고 종료
      const tid = turnIdRef.current;
      if (tid && !sandboxMode) {
        const sent = { ...pending.current };
        pending.current = { inserted: 0, returned: 0, won: [] };
        // 엔진을 정리하기 전에 지금 판 그대로를 저장 (예전엔 최대 7.5초 묵은 스냅샷이 저장돼 다시 들어오면 판이 달랐다)
        const finalField = ctrlRef.current?.snapshotNow() || lastFieldRef.current || undefined;
        void post({
          action: 'leave',
          member: memberRef.current,
          turnId: tid,
          inserted: sent.inserted,
          returned: sent.returned,
          wonPrizeIds: sent.won,
          field: finalField,
        });
      }
      eng.dispose();
      ctrlRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 밀판은 세션 중에만 움직인다 (대기 중 더미가 변하지 않게)
  useEffect(() => {
    ctrlRef.current?.run(inSession && engineReady);
    if (inSession) lastDropAt.current = Date.now();
  }, [inSession, engineReady]);

  useEffect(() => {
    ctrlRef.current?.setCamera(camView);
  }, [camView, engineReady]);

  // 주기 동기화 + 방치 시 자동 종료
  useEffect(() => {
    if (!inSession || sandboxMode) return;
    const t = setInterval(() => {
      if (Date.now() - lastDropAt.current > IDLE_LEAVE_MS) {
        flash('💤 90초 동안 투입이 없어 자동 종료했습니다.', 'info');
        void sync('leave');
        return;
      }
      void sync('sync');
    }, SYNC_MS);
    return () => clearInterval(t);
  }, [inSession, sandboxMode, sync, flash]);

  // 세션이 아닐 때는 다른 사람 이용 여부/필드 변화를 5초마다 확인
  const prevLockMember = useRef<string | null>(null);
  useEffect(() => {
    if (inSession || sandboxMode || replayRef.current) return;
    const t = setInterval(async () => {
      const { ok, data } = await post({ action: 'state', member: memberRef.current }).catch(() => ({ ok: false, data: null } as any));
      if (!ok) return;
      setLock(data.lock);
      setMedals(data.medals || 0);
      if (data.dailyBuy) setDailyBuy(data.dailyBuy);
      if (data.refill) setRefill(data.refill);
      // 다른 사람이 끝냈으면 그 사람이 남긴 필드로 다시 그린다
      const holder = data.lock?.active ? data.lock.member : null;
      if (prevLockMember.current && !holder) {
        const field: MedalField = { medals: data.field?.medals || [], prizes: data.field?.prizes || [], pp: data.field?.pp };
        prizesRef.current = field.prizes;
        ctrlRef.current?.enter(field);
      } else if (!holder && Array.isArray(data.field?.prizes)) {
        applyPrizes(data.field.prizes); // 보고 있는 동안 정기 리필된 상품
      }
      prevLockMember.current = holder;
    }, 5000);
    return () => clearInterval(t);
  }, [inSession, sandboxMode]);

  // ── 조작 ──
  const dropOne = useCallback(() => {
    if (!turnIdRef.current || !engineReady) return false;
    if (medalsRef.current <= 0) {
      setAuto(false);
      flash('메달이 없습니다. 가챠권으로 메달을 구매하세요!', 'error');
      return false;
    }
    ctrlRef.current?.drop();
    medalsRef.current -= 1;
    setMedals((m) => Math.max(0, m - 1));
    pending.current.inserted += sandboxMode ? 0 : 1;
    setSessionStats((s) => ({ ...s, inserted: s.inserted + 1 }));
    lastDropAt.current = Date.now();
    return true;
  }, [engineReady, sandboxMode, flash]);

  useEffect(() => {
    if (!auto) return;
    const t = setInterval(() => {
      if (!dropOne()) setAuto(false);
    }, AUTO_DROP_MS);
    return () => clearInterval(t);
  }, [auto, dropOne]);

  const handleBuy = useCallback(async () => {
    if (busy) return;
    if (!selectedMember) return flash('유저를 먼저 선택하세요', 'error');
    if (sandboxMode) {
      setMedals((m) => m + 30);
      setTurnId((t) => t || 'sandbox');
      flash('🪙 (연습실) 메달 30개 지급 · 가챠권은 소모되지 않습니다', 'info');
      return;
    }
    if (selectedMemberTickets < 1) return flash('가챠권이 부족합니다', 'error');
    setBusy(true);
    try {
      const { ok, data } = await post({ action: 'buy', member: selectedMember });
      if (data?.turnId) setTurnId(data.turnId);
      if (!ok) return flash(data?.message || '메달 구매 실패', 'error');
      setMedals(Math.max(0, (data.medals || 0) - pending.current.inserted + pending.current.returned));
      if (data.lock) setLock(data.lock);
      if (data.dailyBuy) setDailyBuy(data.dailyBuy);
      setSessionStats((s) => s);
      flash(`🪙 메달 ${data.bought}개 구매 완료! [투입]을 눌러 메달을 떨어뜨리세요`, 'info');
      onPlayedRef.current?.({
        won: false,
        winRecord: null,
        ticketsByMember: data.ticketsByMember || {},
        message: `🪙 메달 푸셔 메달 ${data.bought}개 구매 (가챠권 1장)`,
      });
    } catch (e: any) {
      flash(e?.message || '네트워크 오류', 'error');
    } finally {
      setBusy(false);
    }
  }, [busy, selectedMember, selectedMemberTickets, sandboxMode, flash]);

  const handleStart = useCallback(async () => {
    if (busy || !selectedMember) return;
    if (sandboxMode) {
      setTurnId('sandbox');
      return;
    }
    setBusy(true);
    try {
      const { ok, data } = await post({ action: 'start', member: selectedMember });
      if (!ok) return flash(data?.message || '시작 실패', 'error');
      setTurnId(data.turnId);
      setMedals(data.medals || 0);
      if (data.lock) setLock(data.lock);
      setSessionStats({ inserted: 0, returned: 0 });
      flash('🪙 플레이 시작! [투입]을 눌러 메달을 떨어뜨리세요', 'info');
    } finally {
      setBusy(false);
    }
  }, [busy, selectedMember, sandboxMode, flash]);

  const handleLeave = useCallback(async () => {
    setAuto(false);
    if (sandboxMode) {
      setTurnId(null);
      return;
    }
    setBusy(true);
    try {
      await sync('leave');
      flash(`종료했습니다. 이번 판: 투입 ${sessionStats.inserted}개 · 회수 ${sessionStats.returned}개`, 'info');
      setSessionStats({ inserted: 0, returned: 0 });
    } finally {
      setBusy(false);
    }
  }, [sandboxMode, sync, flash, sessionStats]);

  // 스페이스/엔터 = 투입
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!inSession) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.code === 'Space') {
        e.preventDefault();
        dropOne();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [inSession, dropOne]);

  const canBuy = sandboxMode || (selectedMemberTickets >= 1 && (dailyBuy.limit == null || dailyBuy.used < dailyBuy.limit));

  if (replay) {
    return (
      <div className="relative w-full h-full">
        <div ref={mountRef} className="absolute inset-0" />
      </div>
    );
  }
  return (
    <div className="relative w-full h-full">
      <div ref={mountRef} className="absolute inset-0" />

      {/* 상단 정보 */}
      <div className="absolute top-2 left-2 right-2 flex items-start justify-between gap-2 pointer-events-none z-10">
        <div className="flex flex-col gap-1">
          <div className="px-2.5 py-1 rounded-xl bg-slate-950/85 border border-amber-400/50 text-amber-200 text-xs font-black shadow">
            🪙 내 메달 <span className="text-white text-sm">{medals}</span>개
          </div>
          {inSession && (
            <div className="px-2 py-0.5 rounded-lg bg-slate-950/75 border border-slate-700 text-[10px] text-slate-300 font-bold">
              투입 {sessionStats.inserted} · 회수 <span className="text-emerald-300">{sessionStats.returned}</span>
            </div>
          )}
          {!sandboxMode && refill && refill.count < refill.max && (
            <div className="px-2 py-0.5 rounded-lg bg-slate-950/80 border border-fuchsia-400/50 text-[10px] text-fuchsia-200 font-bold">
              🎁 남은 캡슐 {refill.count}/{refill.max} · 다음 리필 {refill.nextLabel}
            </div>
          )}
        </div>
        <div className="flex flex-col items-end gap-1 pointer-events-auto">
          <button
            type="button"
            onClick={() => setCamView((v) => (v === 'front' ? 'top' : 'front'))}
            className="px-2 py-1 rounded-lg bg-slate-950/85 border border-slate-700 text-slate-200 text-[10px] font-black cursor-pointer hover:border-cyan-400/60"
          >
            {camView === 'front' ? '🔭 위에서 보기' : '🎯 정면 보기'}
          </button>
          {!sandboxMode && (
            <div className="px-2 py-0.5 rounded-lg bg-slate-950/75 border border-slate-700 text-[10px] text-slate-300 font-bold">
              오늘 구매 {dailyBuy.used}{dailyBuy.limit != null ? `/${dailyBuy.limit}` : ''}장
            </div>
          )}
        </div>
      </div>

      {/* 메시지 */}
      {msg && (
        <div className="absolute top-14 left-1/2 -translate-x-1/2 z-10 max-w-[92%] pointer-events-none">
          <div
            className={`px-3 py-1.5 rounded-xl text-[11px] sm:text-xs font-black text-center shadow-lg border ${
              msg.tone === 'win'
                ? 'bg-amber-500/90 border-amber-200 text-slate-950'
                : msg.tone === 'error'
                ? 'bg-rose-950/90 border-rose-400/60 text-rose-100'
                : 'bg-slate-950/85 border-emerald-400/40 text-emerald-100'
            }`}
          >
            {msg.text}
          </div>
        </div>
      )}

      {/* 하단 조작 */}
      <div className="absolute bottom-2 left-2 right-2 z-10 flex flex-wrap items-center justify-center gap-2">
        {inSession ? (
          <>
            <button
              type="button"
              disabled={!engineReady || medals <= 0}
              onPointerDown={(e) => {
                e.preventDefault();
                dropOne();
              }}
              className="px-6 py-3 rounded-2xl bg-gradient-to-b from-amber-300 to-amber-500 text-slate-950 font-black text-sm sm:text-base shadow-lg shadow-amber-500/30 border-2 border-amber-100 active:scale-95 transition-transform cursor-pointer disabled:opacity-50 select-none touch-none"
            >
              🪙 투입
            </button>
            <button
              type="button"
              disabled={!engineReady || medals <= 0}
              onClick={() => setAuto((v) => !v)}
              className={`px-4 py-3 rounded-2xl font-black text-xs sm:text-sm border-2 cursor-pointer transition-colors disabled:opacity-50 ${
                auto ? 'bg-emerald-500 text-slate-950 border-emerald-200' : 'bg-slate-900/90 text-emerald-200 border-emerald-500/50'
              }`}
            >
              {auto ? '⏸ 연속 멈춤' : '⏩ 연속 투입'}
            </button>
            <button
              type="button"
              disabled={busy || !canBuy}
              onClick={handleBuy}
              className="px-3 py-3 rounded-2xl bg-slate-900/90 border-2 border-amber-500/50 text-amber-200 font-black text-xs cursor-pointer disabled:opacity-40"
            >
              +30개 (가챠권 1장)
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleLeave}
              className="px-3 py-3 rounded-2xl bg-slate-900/90 border-2 border-slate-600 text-slate-300 font-black text-xs cursor-pointer disabled:opacity-40"
            >
              그만하기
            </button>
          </>
        ) : (
          <>
            <button
              type="button"
              disabled={busy || !canBuy || !!lockedByOther || suspended || !engineReady || !loaded}
              onClick={handleBuy}
              className="px-5 py-3 rounded-2xl bg-gradient-to-b from-amber-300 to-amber-500 text-slate-950 font-black text-sm shadow-lg shadow-amber-500/30 border-2 border-amber-100 cursor-pointer disabled:opacity-50"
            >
              🪙 메달 30개 구매 (가챠권 1장)
            </button>
            {medals > 0 && (
              <button
                type="button"
                disabled={busy || !!lockedByOther || suspended || !engineReady}
                onClick={handleStart}
                className="px-4 py-3 rounded-2xl bg-emerald-500 text-slate-950 font-black text-sm border-2 border-emerald-200 cursor-pointer disabled:opacity-50"
              >
                ▶ 보유 메달로 시작
              </button>
            )}
          </>
        )}
      </div>

      {lockedByOther && !inSession && (
        <div className="absolute inset-x-0 top-1/3 z-20 flex justify-center pointer-events-none">
          <div className="px-4 py-3 rounded-2xl bg-slate-950/85 border border-rose-400/50 text-center shadow-xl">
            <div className="text-sm font-black text-white">
              🔒 <span className="text-rose-300">{lockedByOther}</span>님이 메달 푸셔 이용 중
            </div>
            <div className="text-[11px] text-slate-300 mt-0.5">끝나면 남긴 메달 더미 그대로 이어서 할 수 있어요!</div>
          </div>
        </div>
      )}

      {suspended && (
        <div className="absolute inset-0 z-30 bg-slate-950 flex flex-col items-center justify-center p-5 text-center space-y-3">
          <LobbyBackButton onClick={onBackToLobby} />
          <div className="text-3xl">🛠️</div>
          <h3 className="text-base sm:text-lg font-black text-white">메달 푸셔 점검중입니다</h3>
          <p className="text-xs text-slate-300">관리자에 의해 일시 운영 중단 상태입니다. 다른 가챠를 이용해주세요!</p>
        </div>
      )}

      {engineError && (
        <div className="absolute inset-0 z-30 bg-slate-950/90 flex items-center justify-center p-5 text-center text-rose-200 text-sm font-bold">
          Unity 엔진 오류: {engineError}
        </div>
      )}
    </div>
  );
}
