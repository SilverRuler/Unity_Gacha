import { useState, type ComponentProps } from 'react';
import { HoldemStage } from '@/components/HoldemStage';
import { MultiHoldemTable } from '@/components/MultiHoldemTable';

/** 🃏 홀덤 화면 — [딜러 1:1 (얼티밋)] · [👥 멀티 테이블] 탭 (2026-12-05) */
type Props = ComponentProps<typeof HoldemStage> & { replayFrames?: ComponentProps<typeof MultiHoldemTable>['replayFrames'] };
let lastMode: 'uth' | 'multi' = 'uth';

export function HoldemHub({ replayFrames, ...props }: Props) {
  const [mode, setMode] = useState<'uth' | 'multi'>(props.replay ? 'uth' : replayFrames ? 'multi' : lastMode);
  if (props.replay && mode !== 'uth') setMode('uth');
  if (replayFrames && mode !== 'multi') setMode('multi');
  const pick = (m: 'uth' | 'multi') => {
    lastMode = m;
    setMode(m);
  };
  const tab = (m: 'uth' | 'multi', label: string) => (
    <button
      type="button"
      onClick={() => pick(m)}
      className={`flex-1 h-8 rounded-lg text-[11px] sm:text-xs font-black border cursor-pointer transition-colors ${mode === m ? 'bg-emerald-500/30 border-emerald-300 text-white' : 'bg-slate-900 border-slate-700 text-slate-400 hover:text-white'}`}
    >
      {label}
    </button>
  );
  return (
    <div className="relative w-full h-full flex flex-col">
      <div className="shrink-0 flex gap-1.5 px-2 py-1.5 bg-slate-950 border-b border-emerald-900/60">
        {tab('uth', '🃏 딜러 1:1 · 얼티밋')}
        {tab('multi', '👥 멀티 테이블 · 노리밋')}
      </div>
      <div className="relative flex-1 min-h-0">
        {mode === 'uth' ? (
          <HoldemStage {...props} />
        ) : (
          <MultiHoldemTable selectedMember={props.selectedMember} sandboxMode={props.sandboxMode} suspended={props.suspended} playTone={props.playTone} corner={props.corner} replayFrames={replayFrames} />
        )}
      </div>
    </div>
  );
}
