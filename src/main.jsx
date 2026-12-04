import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import { initTheme } from './theme.js';
import { IS_ADMIN } from './appmode.js';
import { logError } from './offline.js';
import './styles.css';

initTheme(IS_ADMIN ? 'system' : 'light');

// Remember unexpected errors so "Report a problem" can send them to the owner
window.addEventListener('error', (e) => logError(e.message || 'error', e.filename ? `${e.filename}:${e.lineno}` : ''));
window.addEventListener('unhandledrejection', (e) => logError('promise: ' + ((e.reason && e.reason.message) || String(e.reason))));

createRoot(document.getElementById('root')).render(<App />);

// Install-as-app support (real app only; the demo page cannot use it)
if (!import.meta.env.MODE.includes('demo') && 'serviceWorker' in navigator && location.protocol === 'https:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch((e) => logError('sw: ' + e.message)));
}
