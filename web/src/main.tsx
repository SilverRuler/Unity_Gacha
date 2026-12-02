import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import SandboxApp from './SandboxApp';
import './index.css';

// [gacha2] ?sandbox=1 → 가챠권 차감 없는 무료 연습실 (서버 호출 없음)
const isSandbox =
  import.meta.env.VITE_APP_MODE === 'sandbox' || new URLSearchParams(window.location.search).get('sandbox') === '1';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {isSandbox ? <SandboxApp /> : <App />}
  </React.StrictMode>
);
