import React, { useState } from 'react';
import { X, Info, Box, Sparkles, Coins, Scale, Ruler, ArrowRight, Layers, Dice5 } from 'lucide-react';
import { DEFAULT_PHYSICS_TUNING, getMachineProfile, PRIZE_SPECS } from '@/constants/prizes';
import { GACHA_PHYSICS, PLUSH_MOUND_COUNT, PUSHER_DECK_COUNT, PUSHER_PIT_COUNT, scaleGachaSol } from '@/constants/gacha';

interface GachaPrizeInfoModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentMachineIndex?: number;
  onSelectMachine?: (idx: number) => void;
}

export const GachaPrizeInfoModal: React.FC<GachaPrizeInfoModalProps> = ({
  isOpen,
  onClose,
  currentMachineIndex,
  onSelectMachine,
}) => {
  const [filter, setFilter] = useState<
    'all' | 'figure' | 'plush' | 'pusher' | 'capsule' | 'slot' | 'janken' | 'pachinko' | 'roulette'
  >('all');

  if (!isOpen) return null;

  const figureCount = PRIZE_SPECS.filter((s) => !s.isPlush && !s.isPusher && !s.isCapsule).length;
  const plushCount = PRIZE_SPECS.filter((s) => s.isPlush).length;
  const pusherCount = PRIZE_SPECS.filter((s) => s.isPusher).length;
  const capsuleCount = PRIZE_SPECS.filter((s) => s.isCapsule).length;
  const slotCount = 1; // 777 슬롯머신 (4600 프로토타입, PRIZE_SPECS와 무관한 별도 미니게임)
  const jankenCount = 1; // 짱켄맨 (PRIZE_SPECS와 무관한 별도 미니게임)
  const pachinkoCount = 1; // 파친코 (PRIZE_SPECS와 무관한 별도 미니게임)
  const rouletteCount = 1; // 룰렛 (PRIZE_SPECS와 무관한 별도 미니게임)
  const filtered = PRIZE_SPECS.filter((s) => {
    if (filter === 'figure') return !s.isPlush && !s.isPusher && !s.isCapsule;
    if (filter === 'plush') return s.isPlush;
    if (filter === 'pusher') return Boolean(s.isPusher);
    if (filter === 'capsule') return Boolean(s.isCapsule);
    if (filter === 'slot' || filter === 'janken' || filter === 'pachinko' || filter === 'roulette') return false;
    return true;
  });
  const showSlotCard = filter === 'all' || filter === 'slot';
  const showJankenCard = filter === 'all' || filter === 'janken';
  const showPachinkoCard = filter === 'all' || filter === 'pachinko';
  const showRouletteCard = filter === 'all' || filter === 'roulette';
  // 서버 /api/gacha/slot과 동일한 심볼/가중치/보상 테이블 (전체 당첨률 12%)
  const SLOT_PROB_TABLE = [
    { key: 'seven', label: '7⃣', pct: 0.36, reward: scaleGachaSol(0.01) },
    { key: 'diamond', label: '💎', pct: 0.84, reward: scaleGachaSol(0.007) },
    { key: 'star', label: '⭐', pct: 1.8, reward: scaleGachaSol(0.005) },
    { key: 'bell', label: '🔔', pct: 2.4, reward: scaleGachaSol(0.005) },
    { key: 'lemon', label: '🍋', pct: 3.0, reward: scaleGachaSol(0.003) },
    { key: 'cherry', label: '🍒', pct: 3.6, reward: scaleGachaSol(0.003) },
  ];
  // 2026-12-01 피버 휠 개편: 승리 시 12칸짜리 원판(서버 /api/gacha/janken의 FEVER_WHEEL과 동일,
  // 12시 방향부터 시계방향으로 4·1·2·7·4·2·20·1·2·4·7·2)이 돌아가다 한 칸에 멈춰 그 숫자만큼 가챠권 지급.
  // 원판 숫자 배치는 그대로 두되 칸별 당첨 가중치를 조정해 1·4가 더 잘 나오고 2·7·20은 덜 나오게 함.
  // 2026-12-01(2차): 1·4 비중을 더 늘리고 나머지는 줄이는 방향으로 재조정
  const JANKEN_REWARD_TABLE = [
    { key: '20', label: '가챠권 20장', pct: 1 },
    { key: '7', label: '가챠권 7장', pct: 4 },
    { key: '4', label: '가챠권 4장', pct: 14 },
    { key: '2', label: '가챠권 2장', pct: 25 },
    { key: '1', label: '가챠권 1장', pct: 56 },
  ];
  // 2026-12-01(2차): 서버 /api/gacha/pachinko의 JACKPOT_SYMBOL_RATES와 동일 (가장 희귀한
  // 심볼부터 순서대로 독립 판정 → 처음 적중한 심볼로 확정하는 방식이라, 표의 pct는 "그 심볼까지
  // 순서대로 걸렸을 때의 적중률"이며 뒤로 갈수록 앞에서 이미 걸러진 조건부 확률이라 실제 적중률은
  // 이보다 조금 낮음 — 전체 대당첨률은 약 78%로 크게 상향됨)
  // ballReward = 심볼을 3번 반복한 숫자만큼 보너스 쇠구슬 지급 (2026-12-01: SOL 보상 완전 폐지, 쇠구슬만 지급)
  const PACHINKO_PROB_TABLE = [
    { key: '7', label: '7', pct: 1.1, ballReward: 777 },
    { key: '6', label: '6', pct: 3.3, ballReward: 666 },
    { key: '5', label: '5', pct: 5.5, ballReward: 555 },
    { key: '3', label: '3', pct: 8.8, ballReward: 333 },
    { key: '2', label: '2', pct: 12.2, ballReward: 222 },
    { key: '1', label: '1', pct: 69.1, ballReward: 111 },
  ];
  // 2026-12-02 재설계: 서버 /api/gacha/roulette의 ROULETTE_WHEEL/ROULETTE_WHEEL_WEIGHTS와 동일
  // (12칸 원판, 입장료 가챠권 1장 소모 · 득/실이 섞인 하이리스크 구성)
  const ROULETTE_PROB_TABLE = [
    { key: 'blank', label: '꽝', pct: 60 },
    { key: 'sub3', label: '가챠권 -3장', pct: 10 },
    { key: 'add3', label: '가챠권 +3장', pct: 10 },
    { key: 'sub6', label: '가챠권 -6장', pct: 5 },
    { key: 'add6', label: '가챠권 +6장', pct: 5 },
    { key: 'sub10', label: '가챠권 -10장', pct: 4 },
    { key: 'add10', label: '가챠권 +10장', pct: 4 },
    { key: 'subAll', label: '보유 가챠권 전액 차감', pct: 1 },
    { key: 'double', label: '보유 가챠권 전액 2배', pct: 1 },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-black/80 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="bg-slate-900 border border-violet-500/45 w-full max-w-3xl rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* 헤더 */}
        <div className="px-5 py-4 bg-gradient-to-r from-violet-950/70 via-slate-900 to-slate-900 border-b border-violet-500/30 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-violet-500/20 border border-violet-400/40 flex items-center justify-center text-violet-300">
              <Info className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-base sm:text-lg font-black text-white flex items-center gap-2 flex-wrap">
                <span>가챠 상품 전체 스펙 정보</span>
                <span className="px-2 py-0.5 rounded-full bg-violet-500/20 border border-violet-400/40 text-violet-200 text-[10px] font-mono">
                  총 {PRIZE_SPECS.length + slotCount + jankenCount + pachinkoCount + rouletteCount}종 (피규어 {figureCount} · 인형 {plushCount} · 밀판 {pusherCount} · 캡슐 {capsuleCount} · 슬롯 {slotCount} · 짱켄맨 {jankenCount} · 파친코 {pachinkoCount} · 룰렛 {rouletteCount})
                </span>
              </h2>
              <p className="text-[11px] text-slate-400">
                피규어 {figureCount}종(하시와타시 4-Bar) · 인형 {plushCount}종(산개 5개·WIN 구멍 운반) · 밀판 {pusherCount}종(캡슐 밀어내기) · 캡슐토이 {capsuleCount}종(레버 확률가챠) · 777 슬롯머신 {slotCount}종(레버 확률가챠) · 짱켄맨 {jankenCount}종(반응속도 대결) · 파친코 {pachinkoCount}종(쇠구슬+릴 확률가챠) · 룰렛 {rouletteCount}종(12칸 원판 확률가챠)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
            aria-label="닫기"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 크레인 공통 세팅 요약 + 필터 */}
        <div className="px-5 py-3 bg-slate-950/70 border-b border-slate-800 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            <button
              type="button"
              onClick={() => setFilter('all')}
              className={`px-3 py-1 rounded-xl text-xs font-black border cursor-pointer transition-colors ${
                filter === 'all'
                  ? 'bg-violet-500 text-slate-950 border-violet-300'
                  : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
              }`}
            >
              전체 ({PRIZE_SPECS.length})
            </button>
            <button
              type="button"
              onClick={() => setFilter('figure')}
              className={`inline-flex items-center gap-1 px-3 py-1 rounded-xl text-xs font-black border cursor-pointer transition-colors ${
                filter === 'figure'
                  ? 'bg-emerald-500 text-slate-950 border-emerald-300'
                  : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
              }`}
            >
              <Box className="w-3.5 h-3.5" />
              <span>피규어 ({figureCount})</span>
            </button>
            <button
              type="button"
              onClick={() => setFilter('plush')}
              className={`inline-flex items-center gap-1 px-3 py-1 rounded-xl text-xs font-black border cursor-pointer transition-colors ${
                filter === 'plush'
                  ? 'bg-pink-500 text-slate-950 border-pink-300'
                  : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>인형 ({plushCount})</span>
            </button>
            <button
              type="button"
              onClick={() => setFilter('pusher')}
              className={`inline-flex items-center gap-1 px-3 py-1 rounded-xl text-xs font-black border cursor-pointer transition-colors ${
                filter === 'pusher'
                  ? 'bg-amber-400 text-slate-950 border-amber-200'
                  : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>밀판 ({pusherCount})</span>
            </button>
            <button
              type="button"
              onClick={() => setFilter('capsule')}
              className={`inline-flex items-center gap-1 px-3 py-1 rounded-xl text-xs font-black border cursor-pointer transition-colors ${
                filter === 'capsule'
                  ? 'bg-rose-500 text-slate-950 border-rose-300'
                  : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
              }`}
            >
              <Dice5 className="w-3.5 h-3.5" />
              <span>캡슐 ({capsuleCount})</span>
            </button>
            <button
              type="button"
              onClick={() => setFilter('slot')}
              className={`inline-flex items-center gap-1 px-3 py-1 rounded-xl text-xs font-black border cursor-pointer transition-colors ${
                filter === 'slot'
                  ? 'bg-red-500 text-slate-950 border-red-300'
                  : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
              }`}
            >
              <span>🎰</span>
              <span>슬롯 ({slotCount})</span>
            </button>
            <button
              type="button"
              onClick={() => setFilter('janken')}
              className={`inline-flex items-center gap-1 px-3 py-1 rounded-xl text-xs font-black border cursor-pointer transition-colors ${
                filter === 'janken'
                  ? 'bg-blue-500 text-slate-950 border-blue-300'
                  : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
              }`}
            >
              <span>✊</span>
              <span>짱켄맨 ({jankenCount})</span>
            </button>
            <button
              type="button"
              onClick={() => setFilter('pachinko')}
              className={`inline-flex items-center gap-1 px-3 py-1 rounded-xl text-xs font-black border cursor-pointer transition-colors ${
                filter === 'pachinko'
                  ? 'bg-emerald-500 text-slate-950 border-emerald-300'
                  : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
              }`}
            >
              <span>🪙</span>
              <span>파친코 ({pachinkoCount})</span>
            </button>
            <button
              type="button"
              onClick={() => setFilter('roulette')}
              className={`inline-flex items-center gap-1 px-3 py-1 rounded-xl text-xs font-black border cursor-pointer transition-colors ${
                filter === 'roulette'
                  ? 'bg-rose-500 text-slate-950 border-rose-300'
                  : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
              }`}
            >
              <span>🎡</span>
              <span>룰렛 ({rouletteCount})</span>
            </button>
          </div>

          <div className="text-[10px] font-mono text-slate-400 flex items-center gap-2 flex-wrap">
            <span>기준(#1 페른) 잡는힘 <strong className="text-emerald-300">{DEFAULT_PHYSICS_TUNING.closeTorque.toFixed(1)}</strong></span>
            <span>·</span>
            <span>유지 <strong className="text-amber-300">{DEFAULT_PHYSICS_TUNING.liftTorque.toFixed(1)}</strong></span>
            <span>·</span>
            <span>누르기 <strong className="text-cyan-300">{DEFAULT_PHYSICS_TUNING.downPressForce}N</strong></span>
            <span>·</span>
            <span className="text-violet-300">판별 개별 세팅</span>
          </div>
        </div>

        {/* 상품 스펙 카드 목록 */}
        <div className="p-4 sm:p-5 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-3">
          {filtered.map((spec) => {
            const prof = getMachineProfile(spec.index);
            const redInnerGap = Math.max(0.1, (prof.redBarHalfZ - GACHA_PHYSICS.BAR_RADIUS) * 2);
            const effectiveMass = (
              spec.isPusher
                ? spec.mass
                : spec.mass * (spec.isPlush ? 0.32 : 1) * DEFAULT_PHYSICS_TUNING.massScale
            ).toFixed(2);
            const isCurrent = currentMachineIndex === spec.index;
            return (
              <div
                key={spec.index}
                className={`p-3.5 rounded-2xl border flex flex-col justify-between gap-2.5 transition-all ${
                  isCurrent
                    ? 'bg-violet-950/30 border-violet-400/70 ring-1 ring-violet-400/30'
                    : 'bg-slate-950/85 border-slate-800 hover:border-slate-700'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div className="w-16 h-20 rounded-xl bg-slate-900 border border-slate-800 overflow-hidden shrink-0 flex items-center justify-center p-1">
                    {spec.isCapsule ? (
                      <div className="relative w-full h-full">
                        <div className="absolute left-0 top-0 w-[62%] aspect-square rounded-full overflow-hidden border-2 border-rose-400 bg-slate-950">
                          <img src="/assets/capsule_zerotwo.png" alt="" className="w-full h-full object-cover" />
                        </div>
                        <div className="absolute right-0 top-0 w-[62%] aspect-square rounded-full overflow-hidden border-2 border-amber-400 bg-slate-950">
                          <img src="/assets/capsule_nami.png" alt="" className="w-full h-full object-cover" />
                        </div>
                        <div className="absolute left-[19%] bottom-0 w-[62%] aspect-square rounded-full overflow-hidden border-2 border-sky-400 bg-slate-950">
                          <img src="/assets/capsule_yor.png" alt="" className="w-full h-full object-cover" />
                        </div>
                      </div>
                    ) : (
                      <img
                        src={spec.imgSrc}
                        alt={spec.label}
                        className="w-full h-full object-contain"
                        loading="lazy"
                      />
                    )}
                  </div>
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="px-1.5 py-0.5 rounded-md bg-slate-800 text-slate-200 text-[10px] font-mono font-black">
                        #{spec.index + 1}
                      </span>
                      <span
                        className={`px-1.5 py-0.5 rounded-md text-[10px] font-black border ${
                          spec.isCapsule
                            ? 'bg-rose-500/15 border-rose-400/50 text-rose-300'
                            : spec.isPusher
                            ? 'bg-amber-500/15 border-amber-400/50 text-amber-300'
                            : spec.isPlush
                            ? 'bg-pink-500/15 border-pink-400/40 text-pink-300'
                            : spec.isSquare
                            ? 'bg-rose-500/15 border-rose-400/40 text-rose-300'
                            : 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300'
                        }`}
                      >
                        {spec.isCapsule ? '🎲 캡슐토이' : spec.isPusher ? '⚡ 밀판 (캡슐)' : spec.isPlush ? '🧸 인형' : spec.isSquare ? '📦 피규어(정사각)' : '📦 피규어'}
                      </span>
                      {isCurrent && (
                        <span className="px-1.5 py-0.5 rounded-md bg-violet-500/25 text-violet-200 text-[10px] font-black">
                          현재 선택
                        </span>
                      )}
                    </div>
                    <h3 className="text-sm font-black text-white truncate">{spec.label}</h3>
                    <div className="flex items-center gap-2 flex-wrap text-[11px]">
                      <span className="font-bold text-slate-300">{spec.difficultyText}</span>
                      <span className="inline-flex items-center gap-0.5 font-mono font-black text-amber-300">
                        <Coins className="w-3 h-3" />
                        {scaleGachaSol(spec.rewardSol)} SOL
                      </span>
                    </div>
                  </div>
                </div>

                {/* 물리 제원 그리드 */}
                <div className="grid grid-cols-2 gap-1.5 text-[10px] font-mono">
                  <div className="px-2.5 py-1.5 rounded-lg bg-slate-900/90 border border-slate-800 flex items-center justify-between gap-1">
                    <span className="text-slate-400 flex items-center gap-1">
                      <Ruler className="w-3 h-3 text-emerald-400" />
                      크기
                    </span>
                    <span className="text-slate-200 font-bold">
                      {spec.w.toFixed(2)}×{spec.h.toFixed(2)}×{spec.d.toFixed(2)}
                    </span>
                  </div>
                  <div className="px-2.5 py-1.5 rounded-lg bg-slate-900/90 border border-slate-800 flex items-center justify-between gap-1">
                    <span className="text-slate-400 flex items-center gap-1">
                      <Scale className="w-3 h-3 text-purple-400" />
                      실전무게
                    </span>
                    <span className="text-purple-200 font-bold">
                      {effectiveMass}kg
                    </span>
                  </div>
                  <div className="px-2.5 py-1.5 rounded-lg bg-slate-900/90 border border-slate-800 flex items-center justify-between gap-1">
                    <span className="text-slate-400">{spec.isCapsule || spec.isPusher || spec.isPlush ? '가챠 방식' : '빨간Bar 내경'}</span>
                    <span className={spec.isCapsule ? 'text-rose-300 font-bold' : spec.isPusher ? 'text-amber-300 font-bold' : spec.isPlush ? 'text-pink-300 font-bold' : 'text-rose-300 font-bold'}>
                      {spec.isCapsule
                        ? '레버 확률가챠 (10/25/40%)'
                        : spec.isPusher
                        ? `밀판 ${PUSHER_DECK_COUNT}+우측 ${PUSHER_PIT_COUNT}`
                        : spec.isPlush
                        ? `산개 ${PLUSH_MOUND_COUNT}개·WIN구멍`
                        : `${redInnerGap.toFixed(2)}m (외곽 ${(prof.outerBarHalfZ * 2).toFixed(2)})`}
                    </span>
                  </div>
                  <div className="px-2.5 py-1.5 rounded-lg bg-slate-900/90 border border-slate-800 flex items-center justify-between gap-1">
                    <span className="text-slate-400">잡기/유지</span>
                    <span className="text-amber-300 font-bold">
                      {prof.closeTorque.toFixed(1)} / {prof.liftTorque.toFixed(1)}
                    </span>
                  </div>
                  <div className="px-2.5 py-1.5 rounded-lg bg-slate-900/90 border border-slate-800 flex items-center justify-between gap-1">
                    <span className="text-slate-400">헤드/집게</span>
                    <span className="text-cyan-300 font-bold">
                      {prof.headScale.toFixed(2)}× / {prof.armLengthScale.toFixed(2)}×
                    </span>
                  </div>
                  <div className="px-2.5 py-1.5 rounded-lg bg-slate-900/90 border border-slate-800 flex items-center justify-between gap-1">
                    <span className="text-slate-400">팁 마찰</span>
                    <span className="text-emerald-300 font-bold">{prof.clawTipFriction.toFixed(2)} μ</span>
                  </div>
                </div>

                <p className="text-[11px] text-slate-300 leading-relaxed bg-slate-900/60 rounded-xl px-2.5 py-2 border border-slate-800/80">
                  💡 {spec.strategyTip}
                </p>

                {onSelectMachine && (
                  <button
                    type="button"
                    onClick={() => {
                      onSelectMachine(spec.index);
                      onClose();
                    }}
                    className="w-full py-1.5 rounded-xl bg-slate-800 hover:bg-violet-600/80 border border-slate-700 hover:border-violet-400 text-slate-200 hover:text-white text-xs font-black flex items-center justify-center gap-1 transition-colors cursor-pointer"
                  >
                    <span>#{spec.index + 1}번 가챠판으로 이동</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            );
          })}

          {showSlotCard && (
            <div className="p-3.5 rounded-2xl border bg-gradient-to-br from-red-950/50 to-slate-950/90 border-red-500/40 flex flex-col gap-2.5 sm:col-span-2">
              <div className="flex items-center gap-3">
                <div className="w-14 h-14 rounded-xl bg-red-500/15 border border-red-400/50 flex items-center justify-center text-2xl shrink-0">
                  🎰
                </div>
                <div>
                  <div className="text-sm font-black text-white">777 슬롯머신</div>
                  <div className="text-[11px] text-slate-400">
                    레버 1회 = 가챠권 1장 소모 · 3릴 전부 일치 시 당첨 (전체 당첨률 12%)
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                {SLOT_PROB_TABLE.map((row) => (
                  <div
                    key={row.key}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-900/90 border border-slate-800 flex items-center justify-between gap-1.5 text-[11px]"
                  >
                    <span className="text-base">
                      {row.label}
                      {row.label}
                      {row.label}
                    </span>
                    <span className="font-mono text-amber-300 font-bold">
                      {row.pct}% · {row.reward} SOL
                    </span>
                  </div>
                ))}
              </div>
              <div className="text-[10px] text-slate-500">
                ※ 심볼별 확률의 합이 전체 당첨률(12%)입니다. 현재 4600(개발/배포 포트) 전용 프로토타입입니다.
              </div>
            </div>
          )}

          {showJankenCard && (
            <div className="p-3.5 rounded-2xl border bg-gradient-to-br from-blue-950/50 to-slate-950/90 border-blue-500/40 flex flex-col gap-2.5 sm:col-span-2">
              <div className="flex items-center gap-3">
                <div className="w-14 h-14 rounded-xl bg-blue-500/15 border border-blue-400/50 flex items-center justify-center text-2xl shrink-0">
                  ✊
                </div>
                <div>
                  <div className="text-sm font-black text-white">짱켄맨</div>
                  <div className="text-[11px] text-slate-400">
                    가위바위보 1회 = 가챠권 1장 소모 · 상대 손을 이기면 승리 (손이 매우 빠르게·완전 랜덤으로 바뀌어 운이 크게 작용)
                    · 승리 시 아케이드 원판의 피버 휠이 돌아 멈춘 칸의 숫자만큼 가챠권 지급
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                {JANKEN_REWARD_TABLE.map((row) => (
                  <div
                    key={row.key}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-900/90 border border-slate-800 flex items-center justify-between gap-1.5 text-[11px]"
                  >
                    <span className="font-bold text-slate-200">{row.label}</span>
                    <span className="font-mono text-amber-300 font-bold">{row.pct}%</span>
                  </div>
                ))}
              </div>
              <div className="text-[10px] text-slate-500">
                ※ 비기면 패배로 처리됩니다(재대결 없음). 피버 휠은 12칸짜리 원판(12시 방향부터 시계방향으로 4·1·2·7·4·2·20·1·2·4·7·2)이며,
                위 표는 칸 수가 아니라 숫자별로 조정된 당첨 가중치 기준 확률입니다. 가위바위보 승률은 약 1/3입니다(비겨도 승리로 이어지지 않음).
              </div>
            </div>
          )}

          {showPachinkoCard && (
            <div className="p-3.5 rounded-2xl border bg-gradient-to-br from-emerald-950/50 to-slate-950/90 border-emerald-500/40 flex flex-col gap-2.5 sm:col-span-2">
              <div className="flex items-center gap-3">
                <div className="w-14 h-14 rounded-xl bg-emerald-500/15 border border-emerald-400/50 flex items-center justify-center text-2xl shrink-0">
                  🪙
                </div>
                <div>
                  <div className="text-sm font-black text-white">파친코</div>
                  <div className="text-[11px] text-slate-400">
                    가챠권 1장 = 쇠구슬 10개 · 스타트 챠카에 들어가면 릴이 돌아가고, <strong className="text-emerald-300">3칸이 전부 같은 숫자일 때만</strong> 대당첨 (두 자리만 같으면 "리치"일 뿐 꽝)
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                {PACHINKO_PROB_TABLE.map((row) => (
                  <div
                    key={row.key}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-900/90 border border-slate-800 flex items-center justify-between gap-1.5 text-[11px]"
                  >
                    <span className="text-base font-mono">
                      {row.label}
                      {row.label}
                      {row.label}
                    </span>
                    <div className="text-right">
                      <div className="font-mono text-amber-300 font-bold">{row.pct}%</div>
                      <div className="font-mono text-emerald-300 font-bold">🪙 +{row.ballReward}개</div>
                    </div>
                  </div>
                ))}
              </div>
              <div className="text-[10px] text-slate-500">
                ※ 가장 희귀한 7부터 순서대로 독립 판정해 처음 적중한 심볼로 확정합니다(뒤 심볼일수록 앞에서 걸러진 조건부
                확률이라 표의 숫자보다 실제 적중률은 조금 낮습니다). 전체 대당첨률은 약 78%. 대당첨 보상은 <strong className="text-emerald-300">쇠구슬뿐(SOL 보상 없음)</strong>이며,
                당첨 심볼을 3번 반복한 숫자만큼 지급됩니다(예: 777 적중 → 쇠구슬 +777개). 보유 쇠구슬
                50개를 가챠권 1장으로 역교환할 수 있습니다(구입의 5배 불리한 환율).
              </div>
            </div>
          )}

          {showRouletteCard && (
            <div className="p-3.5 rounded-2xl border bg-gradient-to-br from-rose-950/50 to-slate-950/90 border-rose-500/40 flex flex-col gap-2.5 sm:col-span-2">
              <div className="flex items-center gap-3">
                <div className="w-14 h-14 rounded-xl bg-rose-500/15 border border-rose-400/50 flex items-center justify-center text-2xl shrink-0">
                  🎡
                </div>
                <div>
                  <div className="text-sm font-black text-white">룰렛</div>
                  <div className="text-[11px] text-slate-400">
                    가챠권 1장(입장료) = 1회 스핀 · <strong className="text-rose-300">득과 실이 섞인 하이리스크 원판</strong> — 당첨뿐 아니라 보유 가챠권이 차감될 수도 있습니다
                  </div>
                </div>
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                {ROULETTE_PROB_TABLE.map((row) => (
                  <div
                    key={row.key}
                    className="px-2.5 py-1.5 rounded-lg bg-slate-900/90 border border-slate-800 flex items-center justify-between gap-1.5 text-[11px]"
                  >
                    <span className="font-bold text-slate-200">{row.label}</span>
                    <span className="font-mono text-amber-300 font-bold">{row.pct}%</span>
                  </div>
                ))}
              </div>
              <div className="text-[10px] text-slate-500">
                ※ 원판은 12칸(12시 방향부터 시계방향)이며, 위 표는 숫자별로 조정된 당첨 가중치 기준 확률입니다.
                "전액 차감"은 입장료를 낸 후 남은 가챠권을 전부 잃고, "전액 2배"는 남은 가챠권이 그대로 두 배가 됩니다
                (보유량이 차감분보다 적으면 0까지만 차감되며 음수가 되지 않습니다).
              </div>
            </div>
          )}
        </div>

        {/* 푸터 */}
        <div className="px-5 py-3 bg-slate-950/70 border-t border-slate-800 flex justify-end shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white text-xs sm:text-sm font-bold cursor-pointer transition-colors"
          >
            닫기
          </button>
        </div>
      </div>
    </div>
  );
};
