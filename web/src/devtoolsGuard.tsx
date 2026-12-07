/**
 * 🚫 개발자 도구 차단 (2026-12-06)
 *  F12 · Ctrl+Shift+I/J/C/K · Cmd+Opt+I/J/C · Ctrl+U(소스 보기)를 누르면 차단 쿠키를 심고 새로고침 → 화면 전체가 차단 안내로 바뀐다.
 *  쿠키는 만료일 없는 세션 쿠키: 탭만 닫으면 계속 차단, 쿠키 삭제 또는 브라우저를 완전히 껐다 켜야 풀린다.
 *  ※ 화면 쪽 억지력일 뿐이다. 실제 보안(가챠권·판정)은 모두 서버가 한다.
 */
const COOKIE = 'aial_blk';

export function isDevtoolsBlocked(): boolean {
  try {
    return document.cookie.split(';').some((c) => c.trim() === `${COOKIE}=1`);
  } catch {
    return false;
  }
}

function block() {
  try {
    document.cookie = `${COOKIE}=1; path=/; SameSite=Lax`;
  } catch {
    /* 쿠키 불가 */
  }
  window.location.reload();
}

export function installDevtoolsGuard() {
  const onKey = (e: KeyboardEvent) => {
    const k = (e.key || '').toUpperCase();
    const code = e.code || '';
    const ctrlShift = (e.ctrlKey || e.metaKey) && e.shiftKey && ['I', 'J', 'C', 'K'].includes(k);
    const macOpt = e.metaKey && e.altKey && ['I', 'J', 'C'].includes(k) || (e.metaKey && e.altKey && ['KeyI', 'KeyJ', 'KeyC'].includes(code));
    const viewSrc = (e.ctrlKey || e.metaKey) && !e.shiftKey && k === 'U';
    if (k === 'F12' || code === 'F12' || ctrlShift || macOpt || viewSrc) {
      e.preventDefault();
      e.stopImmediatePropagation();
      block();
    }
  };
  // Unity 캔버스 등 다른 리스너보다 먼저 (캡처 단계)
  window.addEventListener('keydown', onKey, true);
}

export function DevtoolsBlocked() {
  return (
    <div style={{ position: 'fixed', inset: 0, background: '#f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20, zIndex: 2147483647, fontFamily: "'Pretendard','Apple SD Gothic Neo','Malgun Gothic',sans-serif" }}>
      <div style={{ maxWidth: 560, width: '100%', background: '#fff', border: '1px solid #cbd5e1', borderTop: '6px solid #dc2626', borderRadius: 12, padding: '32px 28px', boxShadow: '0 10px 30px rgba(15,23,42,0.12)', textAlign: 'center', color: '#0f172a' }}>
        <div style={{ fontSize: 44, lineHeight: 1 }}>⛔</div>
        <h1 style={{ margin: '14px 0 18px', fontSize: 22, fontWeight: 800, color: '#b91c1c' }}>비정상 접근으로 인한 차단 알림</h1>
        <p style={{ margin: '0 0 12px', fontSize: 15, fontWeight: 700 }}>비정상 접근이 감지되어 서비스가 제한되었습니다.</p>
        <p style={{ margin: '0 0 18px', fontSize: 14, color: '#334155', lineHeight: 1.6 }}>반복적인 시도 시에는 관계 법령에 따라 수사 의뢰 등 조치될 수 있음을 알려드립니다.</p>
        <div style={{ background: '#fef2f2', border: '1px solid #fecaca', borderRadius: 8, padding: '12px 14px', fontSize: 13, color: '#7f1d1d', lineHeight: 1.6 }}>
          정상 접근을 위해서는 인터넷 쿠키를 삭제하고 브라우저 전체를 완전 종료 후 다시 접속하시기 바랍니다.
          <br />
          <b>(탭만 닫을 경우 계속 차단)</b>
        </div>
      </div>
    </div>
  );
}
