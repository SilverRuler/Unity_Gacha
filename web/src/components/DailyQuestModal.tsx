import { useCallback, useEffect, useRef, useState } from 'react';
import { sfx } from '../lib/sfx';

type QuestItem = {
  id: string;
  title: string;
  desc: string;
  icon: string;
  target: number;
  reward: number;
  progress: number;
  completed: boolean;
  claimed: boolean;
};

export function DailyQuestButton({
  member,
  clientId,
  getAdminCreds,
  disabled = false,
}: {
  member: string;
  clientId: string;
  getAdminCreds: () => { adminId: string; adminPw: string };
  disabled?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [quests, setQuests] = useState<QuestItem[]>([]);
  const [allClaimed, setAllClaimed] = useState(false);
  const [bonusClaimed, setBonusClaimed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const credsRef = useRef(getAdminCreds);
  credsRef.current = getAdminCreds;

  const load = useCallback(async () => {
    if (!member) {
      setQuests([]);
      return;
    }
    const d = await fetch(`/api/arcade/quests?member=${encodeURIComponent(member)}&_t=${Date.now()}`, { cache: 'no-store' })
      .then((r) => r.json())
      .catch(() => null);
    if (d?.success) {
      setQuests(d.quests || []);
      setAllClaimed(Boolean(d.allClaimed));
      setBonusClaimed(Boolean(d.bonusClaimed));
    }
  }, [member]);

  useEffect(() => {
    load();
    const iv = setInterval(load, 15000);
    return () => clearInterval(iv);
  }, [load]);

  useEffect(() => {
    if (open) load();
  }, [open, load]);

  const claim = async (action: 'claim' | 'claim_bonus', questId?: string) => {
    if (busy || !member) return;
    setBusy(true);
    setMsg('');
    const r = await fetch('/api/arcade/quests', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, questId, member, cid: clientId, ...credsRef.current() }),
    }).catch(() => null);
    const data = r ? await r.json().catch(() => ({})) : { message: '네트워크 오류' };
    setBusy(false);
    if (!r || !r.ok) {
      setMsg(data?.message || '수령 실패');
      return;
    }
    sfx.win();
    setMsg(`🎟️ 가챠권 +${data.reward}장 지급 완료!`);
    load();
  };

  const claimableCount = quests.filter((q) => q.completed && !q.claimed).length + (allClaimed && !bonusClaimed ? 1 : 0);

  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen(true)}
        className="relative shrink-0 px-3 py-1.5 rounded-full border text-[11px] font-black cursor-pointer hover:brightness-125 disabled:opacity-40 disabled:cursor-not-allowed"
        style={{ borderColor: '#10b98199', background: '#10b9811a', color: '#fff' }}
      >
        <span>📋 </span>
        <span className="hidden sm:inline">일일퀘스트</span>
        <span className="sm:hidden">일퀘</span>
        {claimableCount > 0 && (
          <span className="ml-1 inline-flex items-center justify-center px-1.5 py-0.2 rounded-full bg-rose-500 text-[9px] font-black text-white animate-pulse">
            {claimableCount}
          </span>
        )}
      </button>

      {open && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-3" onClick={() => setOpen(false)}>
          <div className="w-full max-w-md rounded-2xl border border-emerald-500/40 bg-slate-950 p-4 text-white shadow-2xl space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-black text-emerald-300">📋 오늘의 일일 퀘스트</h3>
                <div className="text-[11px] text-slate-400">매일 랜덤 3종 · 각 +1장 · 올클리어 보너스 +1장</div>
              </div>
              <button type="button" onClick={() => setOpen(false)} className="px-3 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold cursor-pointer">
                닫기
              </button>
            </div>

            {!member ? (
              <div className="rounded-xl bg-slate-900 border border-slate-800 p-4 text-center text-xs text-slate-400">
                상단에서 멤버를 선택하면 오늘의 일일 퀘스트가 표시됩니다.
              </div>
            ) : (
              <div className="space-y-2">
                {quests.map((q) => (
                  <div key={q.id} className={`rounded-xl border p-3 flex items-center gap-3 ${q.claimed ? 'border-emerald-500/40 bg-emerald-500/10' : q.completed ? 'border-amber-400 bg-amber-500/10' : 'border-slate-800 bg-slate-900/70'}`}>
                    <div className="text-2xl shrink-0">{q.icon}</div>
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-black text-white">{q.title}</div>
                      <div className="text-[11px] text-slate-400">{q.desc}</div>
                      <div className="mt-1.5 flex items-center gap-2">
                        <div className="flex-1 h-1.5 rounded bg-slate-800 overflow-hidden">
                          <div className="h-full bg-emerald-400" style={{ width: `${Math.min(100, (q.progress / q.target) * 100)}%` }} />
                        </div>
                        <span className="text-[10px] font-mono text-slate-300">
                          {q.progress}/{q.target}
                        </span>
                      </div>
                    </div>
                    {q.claimed ? (
                      <span className="px-2.5 py-1 rounded-lg bg-emerald-600/30 text-emerald-200 text-[11px] font-black shrink-0">완료</span>
                    ) : q.completed ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => claim('claim', q.id)}
                        className="px-2.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 text-[11px] font-black shrink-0 cursor-pointer"
                      >
                        +{q.reward}장 받기
                      </button>
                    ) : (
                      <span className="text-[11px] font-bold text-slate-500 shrink-0">+{q.reward}장</span>
                    )}
                  </div>
                ))}

                <div className={`rounded-xl border p-3 flex items-center justify-between gap-2 ${bonusClaimed ? 'border-emerald-500/40 bg-emerald-500/10' : allClaimed ? 'border-amber-400 bg-amber-500/15' : 'border-slate-800 bg-slate-900/50'}`}>
                  <div>
                    <div className="text-xs font-black text-amber-200">🏆 3종 올클리어 보너스</div>
                    <div className="text-[11px] text-slate-400">오늘의 퀘스트 3개를 모두 수령하면 추가 +1장!</div>
                  </div>
                  {bonusClaimed ? (
                    <span className="px-2.5 py-1 rounded-lg bg-emerald-600/30 text-emerald-200 text-[11px] font-black shrink-0">수령 완료</span>
                  ) : allClaimed ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => claim('claim_bonus')}
                      className="px-3 py-1.5 rounded-lg bg-gradient-to-r from-amber-500 to-orange-500 text-slate-950 text-[11px] font-black shrink-0 cursor-pointer"
                    >
                      보너스 +1장
                    </button>
                  ) : (
                    <span className="text-[11px] font-bold text-slate-500 shrink-0">진행 중</span>
                  )}
                </div>
              </div>
            )}

            {msg && <div className="text-center text-xs font-black text-emerald-300">{msg}</div>}
          </div>
        </div>
      )}
    </>
  );
}
