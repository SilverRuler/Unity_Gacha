/** 🏛️ 기계 화면(특히 점검 중 안내)에서 로비로 돌아가는 버튼 — 부모의 오른쪽 위에 붙는다 */
export function LobbyBackButton({ onClick, className = '' }: { onClick?: () => void; className?: string }) {
  if (!onClick) return null;
  return (
    <button
      type="button"
      onClick={onClick}
      className={`absolute top-3 right-3 z-50 inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-violet-600 hover:bg-violet-500 border border-violet-300/60 text-white text-xs font-black shadow-lg cursor-pointer ${className}`}
    >
      🏛️ 로비로 돌아가기
    </button>
  );
}
