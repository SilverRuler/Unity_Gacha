/**
 * 🛠️ 관리자 전용: 선택된 멤버의 미니게임 하루 이용 제한 조회·초기화
 *  - 관리자 로그인 + 멤버 선택 상태에서 777 / 짱켄맨 / 파친코 / 메달 푸셔 탭에 표시된다.
 *  - 초기화 후 'aial-quota-reset' 이벤트를 보내 각 게임 화면이 바로 다시 불러오게 한다.
 */
import { useCallback, useEffect, useState } from 'react';

type Game = 'slot' | 'janken' | 'pachinko' | 'medal' | 'holdem' | 'darts' | 'blackjack' | 'matgo' | 'alkkagi' | 'seotda' | 'mahjong' | 'hockey' | 'hoops' | 'pool' | 'ladder';
const GAME_LABEL: Record<Game, string> = {
  slot: '777',
  janken: '짱켄맨',
  pachinko: '파친코',
  medal: '메달 푸셔',
  holdem: '얼티밋 홀덤',
  darts: '다트',
  blackjack: '블랙잭',
  matgo: '맞고',
  alkkagi: '알까기',
  seotda: '섯다',
  mahjong: '마작',
  hockey: '에어하키 AI',
  hoops: '농구 슈팅',
  pool: '당구(포켓볼)',
  ladder: '가챠권 사다리',
};
interface Quota {
  type: string;
  label: string;
  limit: number;
  used: number;
}

const creds = () => ({
  adminId: sessionStorage.getItem('aial_admin_id') || localStorage.getItem('aial_admin_id') || '',
  adminPw: sessionStorage.getItem('aial_admin_pw') || localStorage.getItem('aial_admin_pw') || '',
});

export default function AdminQuotaReset({ game, member }: { game: Game; member: string }) {
  const [quotas, setQuotas] = useState<Quota[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');

  const call = useCallback(
    async (action: 'status' | 'reset') => {
      const c = creds();
      const r = await fetch('/api/gacha/quota-reset', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-admin-id': c.adminId, 'x-admin-pw': c.adminPw },
        body: JSON.stringify({ action, member, game, ...c }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok || !d?.success) throw new Error(d?.message || '요청 실패');
      return d as { quotas: Quota[]; message?: string };
    },
    [member, game]
  );

  useEffect(() => {
    let stop = false;
    setQuotas(null);
    setNote('');
    if (!member || game === 'slot') return;
    call('status')
      .then((d) => !stop && setQuotas(d.quotas))
      .catch((e) => !stop && setNote(e.message));
    return () => {
      stop = true;
    };
  }, [member, game, call]);

  if (!member) {
    return <div className="text-[11px] text-slate-400">🛠️ 관리자: 멤버를 선택하면 이 게임의 하루 이용 제한을 초기화할 수 있어요.</div>;
  }
  if (game === 'slot') {
    return <div className="text-[11px] text-slate-400">🛠️ 관리자: 777 슬롯은 하루 이용 제한이 없습니다.</div>;
  }

  const reset = async () => {
    if (!window.confirm(`${member}님의 오늘 ${GAME_LABEL[game]} 이용 제한을 초기화할까요?`)) return;
    setBusy(true);
    setNote('');
    try {
      const d = await call('reset');
      setQuotas(d.quotas);
      setNote(`✅ ${d.message || '초기화했습니다.'}`);
      window.dispatchEvent(new CustomEvent('aial-quota-reset', { detail: { game, member } }));
    } catch (e: any) {
      setNote(`❌ ${e?.message || '초기화 실패'}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-wrap items-center gap-2 text-[11px]">
      <span className="font-black text-amber-300">🛠️ 관리자</span>
      <span className="text-slate-300">
        <b className="text-white">{member}</b>님 오늘 {GAME_LABEL[game]}:{' '}
        {quotas ? quotas.map((q) => `${q.label} ${q.used}/${q.limit}`).join(' · ') : '불러오는 중...'}
      </span>
      <button
        type="button"
        onClick={reset}
        disabled={busy}
        className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/50 text-amber-200 font-black cursor-pointer disabled:opacity-50"
      >
        {busy ? '초기화 중...' : '횟수 제한 초기화'}
      </button>
      {note && <span className="text-slate-300">{note}</span>}
    </div>
  );
}
