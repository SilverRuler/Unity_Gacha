import React, { useState } from 'react';
import { X, Info, Box, Sparkles, Coins, Scale, Ruler, ArrowRight, Layers, Dice5 } from 'lucide-react';
import { DEFAULT_PHYSICS_TUNING, getMachineProfile, PRIZE_SPECS } from '@/constants/prizes';
import { GACHA_PHYSICS, PLUSH_MOUND_COUNT, BIG_CRANE_COUNT, isBigCraneSlot, isSpecialSlot, isPlushSlot, isPusherSlot, isCapsuleSlot, PUSHER_DECK_COUNT, PUSHER_PIT_COUNT, scaleGachaSol } from '@/constants/gacha';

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
  const [filter, setFilter] = useState<'all' | SectionKey>('all');

  if (!isOpen) return null;

  // 12-07: 미니게임 · 로비 부스 (서버 각 API 의 현재 규칙과 같게)
  const ALL_MINI_CARDS: InfoCardData[] = [
    {
      icon: '🪙', title: '메달 푸셔', tone: 'yellow',
      sub: '가챠권 1장 = 메달 30개 · 메달을 떨어뜨려 밀판으로 밀어내고, 앞으로 떨어진 메달은 다시 내 것',
      rows: [
        ['포켓몬 캡슐 당첨', `${scaleGachaSol(0.001)} SOL`], ['✨ 황금 캡슐', '×2'], ['🌈 무지개 캡슐', '×5'],
        ['하루 메달 구매', '가챠권 3장(90개)'], ['하루 상품 당첨', '최대 8회'], ['상품 1개당', '메달 8개 이상 투입'],
      ],
      note: '1명씩 이용하며 메달 더미·상품 위치는 다음 사람에게 그대로 이어집니다. 당첨된 캡슐은 매일 10:30 · 14:00 · 23:00 에 다시 채워집니다. 메달은 SOL·가챠권으로 바꿀 수 없습니다.',
    },
    {
      icon: '🃏', title: '얼티밋 텍사스 홀덤 (딜러 1:1)', tone: 'green',
      sub: '가챠권 1장 ↔ 칩 10개 (구매는 하루 가챠권 5장까지 · 환전은 언제든 10칩 → 1장) · 하루 20판',
      rows: [
        ['앤티', '2 / 4 / 6칩 (블라인드 = 앤티)'], ['트립스 (선택)', '앤티와 같은 칩'],
        ['블라인드 배당', '로열 500 · SF 50 · 포카드 10 · 풀하우스 3 · 플러시 1.5 · 스트레이트 1'],
        ['트립스 배당', '로열 50 · SF 40 · 포카드 30 · 풀하우스 8 · 플러시 7 · 스트레이트 4 · 트리플 3'],
      ],
      note: '덱은 서버에만 있고, 판 시작 때 sha256(덱+salt)를 먼저 보여준 뒤 판이 끝나면 덱 전체와 salt 를 공개해 조작 여부를 검증할 수 있습니다.',
    },
    {
      icon: '🎯', title: '다트 카운트업', tone: 'amber',
      sub: '가챠권 1장 = 다트 3발 · 하루 5판 · 다트판이 돌면서 천천히 떠다님 (트리플 ×3 · 더블 ×2 · 불 50 · 초록 25)',
      rows: [['150점 이상', '가챠권 10장'], ['130점 이상', '가챠권 5장'], ['110점 이상', '가챠권 3장'], ['90점 이상', '가챠권 2장'], ['70점 이상', '가챠권 1장']],
      note: '3발 합계로 보상합니다. 던진 시각(서버 기준)의 판 위치로 점수를 계산해요.',
    },
    {
      icon: '🧸', title: '대형 피규어 10초 맞추기 (란기쿠 · 레제 수영복)', tone: 'pink',
      sub: '가챠권 1장 = 1판 · 숫자가 5.00 → 15.00 → 5.00 으로 계속 오감 (란기쿠 느림 · 레제 수영복 빠름)',
      rows: [['성공 범위', '9.95 ~ 10.05'], ['보상', '0.008 SOL (유리문이 열리고 인형 획득)'], ['제한 시간', '60초 안에 STOP']],
      note: '12-07 변경: 정확히 10.00 → 9.95 ~ 10.05 면 성공.',
    },
  ];
  // 10초 맞추기(란기쿠·레제)는 로비에서 🎁 대형 뽑기 섹션
  const BIG_CARDS = ALL_MINI_CARDS.filter((c) => c.title.includes('10초'));
  const MINI_CARDS = ALL_MINI_CARDS.filter((c) => !c.title.includes('10초'));
  const LOBBY_CARDS: InfoCardData[] = [
    {
      icon: '🎡', title: '데일리 룰렛 (무료)', tone: 'rose',
      sub: '하루 1회 무료 · 오늘 출석했거나 식사를 1번 이상 올린 멤버만',
      rows: [['꽝', '55%'], ['가챠권 +1장', '33%'], ['가챠권 +2장', '9%'], ['잭팟', `3% · ${scaleGachaSol(0.002)} SOL`]],
    },
    {
      icon: '🪜', title: '가챠권 사다리', tone: 'violet',
      sub: '1~3장을 걸고 8개 출발점 중 하나 선택 · 도착 칸 배수만큼 돌려받음 · 하루 10회',
      rows: [['꽝', '8칸 중 4칸'], ['×1', '2칸'], ['×2', '1칸'], ['×3', '1칸']],
      note: '기대값 0.875배. 결과는 고른 순간 서버가 만들고 저장합니다. (가챠권을 걸지 않는 현실 내기용 사다리도 있어요)',
    },
    {
      icon: '🎯', title: '식사배틀 우승 예측', tone: 'cyan',
      sub: '끼니 업로드 시작 전까지 1인 1베팅 (가챠권 1~3장) · 적중자에게 전체 풀을 건 비율대로',
      rows: [['전원 환불', '참가자 1명 · 모두 같은 후보 · 적중자 0명 · 식사 0개 · 6시간 내 우승자 없음'], ['공동 우승', '누구에게 걸었든 적중']],
    },
    {
      icon: '📈', title: '모의투자 (주간)', tone: 'emerald',
      sub: '월~일 주간 시즌 · 시드 1,000만 PT · BTC·ETH·SOL·DOGE·XRP (업비트 시세, 5분 갱신) · 롱/숏',
      rows: [['1위', '가챠권 10장'], ['2위', '가챠권 5장'], ['3위', '가챠권 3장'], ['수수료', '0.05% · 같은 종목 재매매 30초']],
    },
    {
      icon: '🏒', title: '에어하키', tone: 'sky',
      sub: '3점 먼저 내면 승리',
      rows: [['🤖 AI 대전', '하루 5판 · 이기면 가챠권 3장'], ['⚔️ 1:1 내기', '가챠권 1~5장씩 걸고 승자가 전부']],
      note: '서버가 재시작되어 경기가 사라지면 판돈은 자동 환불, AI 대전 승리도 그대로 인정됩니다.',
    },
    {
      icon: '🏀', title: '농구 슈팅', tone: 'orange',
      sub: '가챠권 1장 = 30초 · 하루 5판 · 골 2점, 마지막 10초는 3점',
      rows: [['30점 이상', '가챠권 4장'], ['20점 이상', '가챠권 3장'], ['10점 이상', '가챠권 2장'], ['6점 이상', '가챠권 1장']],
    },
    {
      icon: '🎁', title: '로비 보물상자', tone: 'amber',
      sub: '09~24시에 하루 최대 8번, 30~90분 간격으로 로비 어딘가에 떨어짐 (10분 뒤 사라짐) · 먼저 주운 사람',
      rows: [['가챠권 1장', '60%'], ['가챠권 2장', '30%'], ['가챠권 3장', '10%']],
    },
    {
      icon: '⭕', title: 'OX 퀴즈쇼', tone: 'teal',
      sub: '매일 12:30 · 21:00 자동 시작 · 모집 60초 (로비에 있는 2명 이상) · 문제당 12초 안에 ⭕/❌ 원으로 이동 · 최대 7문제',
      rows: [['생존자 1명', '가챠권 5장'], ['생존자 2~3명', '각 3장'], ['생존자 4명 이상', '각 2장']],
    },
  ];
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

  const renderSpec = (spec: (typeof PRIZE_SPECS)[number]) => {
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
                        {SECTION_BADGE[sectionOf(spec.index)]}
                      </span>
                      {isCurrent && (
                        <span className="px-1.5 py-0.5 rounded-md bg-violet-500/25 text-violet-200 text-[10px] font-black">
                          현재 선택
                        </span>
                      )}
                    </div>
                    <h3 className="text-sm font-black text-white truncate">{spec.label}</h3>
                    {machineFeature(prof) && (
                      <div className="text-[10px] font-black text-sky-300">{machineFeature(prof)}</div>
                    )}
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
                        ? isBigCraneSlot(spec.index) ? `🔪 줄 끊기 CUT · 대형 ${BIG_CRANE_COUNT}개` : `산개 ${PLUSH_MOUND_COUNT}개·WIN구멍`
                        : `${redInnerGap.toFixed(2)}m (외곽 ${(prof.outerBarHalfZ * 2).toFixed(2)})`}
                    </span>
                  </div>
                  {prof.cut ? (
                    <>
                      <div className="px-2.5 py-1.5 rounded-lg bg-slate-900/90 border border-slate-800 flex items-center justify-between gap-1">
                        <span className="text-slate-400">CUT 판정</span>
                        <span className="text-amber-300 font-bold">PERFECT 2단계 / GOOD 1단계</span>
                      </div>
                      <div className="px-2.5 py-1.5 rounded-lg bg-slate-900/90 border border-slate-800 flex items-center justify-between gap-1">
                        <span className="text-slate-400">줄 체력</span>
                        <span className="text-cyan-300 font-bold">흰→회→갈→주황→빨강 · 1시간마다 1단계 회복</span>
                      </div>
                      <div className="px-2.5 py-1.5 rounded-lg bg-slate-900/90 border border-slate-800 flex items-center justify-between gap-1">
                        <span className="text-slate-400">WIN 구역</span>
                        <span className="text-emerald-300 font-bold">바닥 뒤쪽 45% (레이저 초록)</span>
                      </div>
                    </>
                  ) : (
                  <>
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
                  </>
                  )}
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
  };
  const slotCard = (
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
                ※ 심볼별 확률의 합이 전체 당첨률(12%)입니다.
              </div>
            </div>
  );
  const jankenCard = (
            <div className="p-3.5 rounded-2xl border bg-gradient-to-br from-blue-950/50 to-slate-950/90 border-blue-500/40 flex flex-col gap-2.5 sm:col-span-2">
              <div className="flex items-center gap-3">
                <div className="w-14 h-14 rounded-xl bg-blue-500/15 border border-blue-400/50 flex items-center justify-center text-2xl shrink-0">
                  ✊
                </div>
                <div>
                  <div className="text-sm font-black text-white">짱켄맨</div>
                  <div className="text-[11px] text-slate-400">
                    가위바위보 1회 = 가챠권 1장 소모 · 하루 5회 · 상대 손을 이기면 승리 (손이 매우 빠르게·완전 랜덤으로 바뀌어 운이 크게 작용)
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
  );
  const pachinkoCard = (
            <div className="p-3.5 rounded-2xl border bg-gradient-to-br from-emerald-950/50 to-slate-950/90 border-emerald-500/40 flex flex-col gap-2.5 sm:col-span-2">
              <div className="flex items-center gap-3">
                <div className="w-14 h-14 rounded-xl bg-emerald-500/15 border border-emerald-400/50 flex items-center justify-center text-2xl shrink-0">
                  🪙
                </div>
                <div>
                  <div className="text-sm font-black text-white">파친코</div>
                  <div className="text-[11px] text-slate-400">
                    가챠권 1장 = 쇠구슬 10개 (하루 구매 30개 · 발사 20회) · 스타트 챠카에 들어가면 릴이 돌아가고, <strong className="text-emerald-300">3칸이 전부 같은 숫자일 때만</strong> 대당첨 (두 자리만 같으면 "리치"일 뿐 꽝)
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
  );
  const rouletteCard = (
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
  );

  // 12-07: 로비(게임판 카테고리·미니게임·시스템 부스)와 같은 섹션으로
  const specsOf = (sec: SectionKey) => PRIZE_SPECS.filter((sp) => sectionOf(sp.index) === sec);
  const SECTIONS: { key: SectionKey; icon: string; title: string; desc: string; specs: (typeof PRIZE_SPECS)[number][]; extra?: React.ReactNode }[] = [
    { key: 'figure', icon: '🗿', title: '피규어 뽑기', desc: '하시와타시 Bar · 렘·레제는 경사 당기기', specs: specsOf('figure') },
    { key: 'plush', icon: '🧸', title: '인형 뽑기', desc: '집게로 들어 배출구로 운반 · 기계마다 집게가 달라요', specs: specsOf('plush') },
    {
      key: 'big', icon: '🎁', title: '대형 뽑기', desc: '도어락 2대(10초 맞추기) + 줄 끊기 크레인 2대', specs: specsOf('big'),
      extra: BIG_CARDS.map((c) => <InfoCard key={c.title} c={c} />),
    },
    { key: 'pusher', icon: '🪝', title: '밀판 뽑기', desc: '캡슐을 밀판 위로 올려 밀어내기', specs: specsOf('pusher') },
    { key: 'capsule', icon: '💊', title: '캡슐토이 가챠', desc: '레버 확률가챠', specs: specsOf('capsule') },
    { key: 'special', icon: '🌀', title: '특수 크레인', desc: '회전판 · 기믹 상품', specs: specsOf('special') },
    {
      key: 'mini', icon: '🎰', title: '미니게임', desc: '777 · 짱켄맨 · 파친코 · 룰렛 · 얼티밋 홀덤 · 다트 · 메달 푸셔', specs: [],
      extra: (
        <>
          {slotCard}
          {jankenCard}
          {pachinkoCard}
          {rouletteCard}
          {MINI_CARDS.map((c) => <InfoCard key={c.title} c={c} />)}
        </>
      ),
    },
    { key: 'booth', icon: '🏛️', title: '로비 부스 · 이벤트', desc: '데일리 룰렛 · 사다리 · 우승 예측 · 모의투자 · 에어하키 · 농구 · 보물상자 · OX 퀴즈', specs: [], extra: LOBBY_CARDS.map((c) => <InfoCard key={c.title} c={c} />) },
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
                  가챠판 {PRIZE_SPECS.length}대 · 대형 도어락 2대 · 미니게임 7종 · 로비 부스 {LOBBY_CARDS.length}종
                </span>
              </h2>
              <p className="text-[11px] text-slate-400">
                로비와 같은 섹션: 🗿 피규어 · 🧸 인형 · 🎁 대형 · 🪝 밀판 · 💊 캡슐토이 · 🌀 특수 크레인 · 🎰 미니게임 · 🏛️ 로비 부스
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
            {[{ key: 'all' as const, label: '전체' }, ...SECTIONS.map((sec) => ({ key: sec.key, label: `${sec.icon} ${sec.title}` }))].map((b) => (
              <button
                key={b.key}
                type="button"
                onClick={() => setFilter(b.key)}
                className={`px-3 py-1 rounded-xl text-xs font-black border cursor-pointer transition-colors ${
                  filter === b.key ? 'bg-violet-500 text-slate-950 border-violet-300' : 'bg-slate-900 text-slate-300 border-slate-700 hover:border-slate-500'
                }`}
              >
                {b.label}
              </button>
            ))}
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
          {SECTIONS.filter((sec) => filter === 'all' || filter === sec.key).map((sec) => (
            <React.Fragment key={sec.key}>
              <div className="sm:col-span-2 flex items-center gap-2 pt-1 first:pt-0">
                <span className="text-sm font-black text-white">{sec.icon} {sec.title}</span>
                <span className="text-[10px] text-slate-400">{sec.desc}</span>
                <span className="flex-1 h-px bg-slate-800" />
              </div>
              {sec.specs.map((spec) => renderSpec(spec))}
              {sec.extra}
            </React.Fragment>
          ))}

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

// ───────── 12-07 미니게임·로비 부스 카드 ─────────
type InfoCardData = { icon: string; title: string; sub: string; rows: [string, string][]; note?: string; tone: string };
const TONE: Record<string, string> = {
  yellow: 'from-yellow-950/50 border-yellow-500/40', green: 'from-green-950/50 border-green-500/40', amber: 'from-amber-950/50 border-amber-500/40',
  pink: 'from-pink-950/50 border-pink-500/40', rose: 'from-rose-950/50 border-rose-500/40', violet: 'from-violet-950/50 border-violet-500/40',
  cyan: 'from-cyan-950/50 border-cyan-500/40', emerald: 'from-emerald-950/50 border-emerald-500/40', sky: 'from-sky-950/50 border-sky-500/40',
  orange: 'from-orange-950/50 border-orange-500/40', teal: 'from-teal-950/50 border-teal-500/40',
};
function InfoCard({ c }: { c: InfoCardData }) {
  return (
    <div className={`p-3.5 rounded-2xl border bg-gradient-to-br to-slate-950/90 ${TONE[c.tone] || TONE.violet} flex flex-col gap-2.5 sm:col-span-2`}>
      <div className="flex items-center gap-3">
        <div className="w-14 h-14 rounded-xl bg-slate-900/80 border border-slate-700 flex items-center justify-center text-2xl shrink-0">{c.icon}</div>
        <div>
          <div className="text-sm font-black text-white">{c.title}</div>
          <div className="text-[11px] text-slate-400">{c.sub}</div>
        </div>
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
        {c.rows.map(([k, v]) => (
          <div key={k} className="px-2.5 py-1.5 rounded-lg bg-slate-900/90 border border-slate-800 flex items-center justify-between gap-2 text-[11px]">
            <span className="font-bold text-slate-200 shrink-0">{k}</span>
            <span className="font-mono text-amber-300 font-bold text-right">{v}</span>
          </div>
        ))}
      </div>
      {c.note && <div className="text-[10px] text-slate-500">※ {c.note}</div>}
    </div>
  );
}

/** 기계별 특징 한 줄 (MachineProfile 의 특수 세팅) */
function machineFeature(p: ReturnType<typeof getMachineProfile>): string {
  if (p.cut) return '🔪 줄 끊기 · CUT 1번/판 · 줄 체력이 다음 판으로 이어짐';
  const f: string[] = [];
  if (p.slopeHold !== undefined || p.slopeCarryRelax !== undefined) f.push('⛰️ 경사 당기기 (든 채로 내려와서 놓음)');
  if (p.prongs === 3) f.push('🦀 삼발이 집게');
  if (p.prongs === 2) f.push('✌️ 양갈래 집게');
  if (p.strongChance !== undefined && p.prongs !== 2) f.push('🎲 확률기 (가끔 꽉 쥠)');
  if (p.chute) f.push('🕳️ 좁고 높은 배출구');
  return f.join(' · ');
}

// ───────── 12-07 섹션 (로비 게임판 카테고리와 같게) ─────────
type SectionKey = 'figure' | 'plush' | 'big' | 'pusher' | 'capsule' | 'special' | 'mini' | 'booth';
function sectionOf(idx: number): SectionKey {
  if (isBigCraneSlot(idx)) return 'big';
  if (isSpecialSlot(idx)) return 'special';
  if (isCapsuleSlot(idx)) return 'capsule';
  if (isPusherSlot(idx)) return 'pusher';
  if (isPlushSlot(idx)) return 'plush';
  return 'figure';
}
const SECTION_BADGE: Record<SectionKey, string> = {
  figure: '🗿 피규어', plush: '🧸 인형', big: '🎁 대형 (줄 끊기)', pusher: '🪝 밀판', capsule: '💊 캡슐토이', special: '🌀 특수 크레인', mini: '🎰 미니게임', booth: '🏛️ 로비',
};
