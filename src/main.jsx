import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { initTheme } from './theme.js';
import { IS_ADMIN } from './appmode.js';
import { logError } from './offline.js';
import { autoReport } from './autoreport.js';
import './styles.css';

initTheme(IS_ADMIN ? 'system' : 'light');
// came from "update ready": tidy the address bar
if (location.search.includes('fresh=')) history.replaceState(history.state, '', location.pathname);

// Remember unexpected errors so "Report a problem" can send them to the owner
window.addEventListener('error', (e) => {
  logError(e.message || 'error', e.filename ? `${e.filename}:${e.lineno}` : '');
  autoReport('App error: ' + (e.message || 'unknown'), { at: e.filename ? `${e.filename}:${e.lineno}` : '' });
});
window.addEventListener('unhandledrejection', (e) => {
  const m = (e.reason && e.reason.message) || String(e.reason);
  logError('promise: ' + m);
  if (!(e.reason && (e.reason.code || e.reason.status))) autoReport('App error: ' + m); // database refusals are shown to the user already
});

createRoot(document.getElementById('root')).render(<App />);

// Install-as-app support (real app only; the demo page cannot use it)
if (!import.meta.env.MODE.includes('demo') && 'serviceWorker' in navigator && window.isSecureContext) {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch((e) => logError('sw: ' + e.message)));
}
