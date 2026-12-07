import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import SandboxApp from './SandboxApp';
import './index.css';
import { DevtoolsBlocked, installDevtoolsGuard, isDevtoolsBlocked } from './devtoolsGuard';

// [gacha2] ?sandbox=1 → 가챠권 차감 없는 무료 연습실 (서버 호출 없음)
const isSandbox =
  import.meta.env.VITE_APP_MODE === 'sandbox' || new URLSearchParams(window.location.search).get('sandbox') === '1';

// 🚫 12-06 개발자 도구(F12 등) 차단 — 차단 쿠키가 있으면 게임을 아예 띄우지 않는다
const blocked = isDevtoolsBlocked();
if (!blocked) installDevtoolsGuard();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {blocked ? <DevtoolsBlocked /> : isSandbox ? <SandboxApp /> : <App />}
  </React.StrictMode>
);
