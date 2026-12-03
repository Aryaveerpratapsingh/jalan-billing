import React, { useEffect, useState } from 'react';
import * as api from '@api';
import { t } from './i18n.js';
import { LOGO } from './brand.js';
import { getTheme, setTheme } from './theme.js';
import {
  isNetworkError, saveProfile, loadProfileCache, pendingCount, syncPending, onSafetyChange,
  listOutbox, setOutbox, logError,
} from './offline.js';
import Login from './screens/Login.jsx';
import NewBill from './screens/NewBill.jsx';
import TodayBills from './screens/TodayBills.jsx';
import Credit from './screens/Credit.jsx';
import Salesman from './screens/Salesman.jsx';
import StockIn from './screens/StockIn.jsx';
import CloseDay from './screens/CloseDay.jsx';
import Manage from './screens/Manage.jsx';
import Help from './screens/Help.jsx';

const STAFF_TABS = ['newBill', 'billsTab', 'creditTab', 'salesmanTab', 'stockTab', 'closeDay'];
const BOSS_TABS = [...STAFF_TABS, 'manageTab'];

// If a screen crashes, show a friendly message instead of a blank page
class ErrorBoundary extends React.Component {
  constructor(props) { super(props); this.state = { failed: false }; }
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error, info) { logError('Screen crash: ' + (error && error.message), info && info.componentStack); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="panel crash">
        <h2>{t('crashTitle')}</h2>
        <p className="muted">{t('crashText')}</p>
        <div className="row-btns">
          <button className="btn primary" onClick={() => window.location.reload()}>{t('reloadApp')}</button>
          <button className="btn" onClick={() => { this.setState({ failed: false }); this.props.onHelp(); }}>{t('reportProblem')}</button>
        </div>
      </div>
    );
  }
}

// Sends waiting bills and problem reports whenever the internet is back
async function sendEverythingWaiting() {
  if (pendingCount() > 0) await syncPending(api);
  const outbox = listOutbox();
  if (outbox.length) {
    const left = [];
    let stop = false;
    for (const r of outbox) {
      if (stop) { left.push(r); continue; }
      try { await api.reportProblem(r); } catch (e) { left.push(r); if (isNetworkError(e)) stop = true; }
    }
    setOutbox(left);
  }
}

export default function App() {
  const [session, setSession] = useState(undefined); // undefined = still checking
  const [profile, setProfile] = useState(null);
  const [noRole, setNoRole] = useState(false);
  const [tab, setTab] = useState('newBill');
  const [theme, setThemeState] = useState(getTheme());
  const [helpOpen, setHelpOpen] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [waiting, setWaiting] = useState(pendingCount());
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  const [installEvt, setInstallEvt] = useState(null);
  useEffect(() => {
    const h = (e) => { e.preventDefault(); setInstallEvt(e); };
    window.addEventListener('beforeinstallprompt', h);
    window.addEventListener('appinstalled', () => setInstallEvt(null));
    return () => window.removeEventListener('beforeinstallprompt', h);
  }, []);
  const installBtn = installEvt && (
    <button className="btn small ghost" onClick={() => { installEvt.prompt(); setInstallEvt(null); }}>📲 Install app / ऐप इंस्टॉल करें</button>
  );

  useEffect(() => {
    api.getSession().then(setSession);
    return api.onAuthChange(setSession);
  }, []);

  // What is their role? Works offline too (uses the copy saved at the last login check)
  useEffect(() => {
    if (!session) { setProfile(null); setNoRole(false); setTab('newBill'); return; }
    api.getMyProfile(session.user.id)
      .then((p) => {
        if (!p || !p.active) { setNoRole(true); setProfile(null); }
        else { saveProfile(session.user.id, p); setNoRole(false); setProfile(p); }
      })
      .catch((e) => {
        const cached = isNetworkError(e) ? loadProfileCache(session.user.id) : null;
        if (cached) { setNoRole(false); setProfile(cached); } else { setNoRole(true); setProfile(null); }
      });
  }, [session]);

  // Keep the "waiting" badge current and send waiting bills every 20 seconds
  useEffect(() => onSafetyChange(() => setWaiting(pendingCount())), []);
  useEffect(() => {
    if (!profile) return undefined;
    const tick = () => { sendEverythingWaiting().catch((e) => logError('sync: ' + e.message)); };
    const up = () => { setOnline(true); tick(); };
    const down = () => setOnline(false);
    window.addEventListener('online', up);
    window.addEventListener('offline', down);
    tick();
    const timer = setInterval(tick, 20000);
    return () => { clearInterval(timer); window.removeEventListener('online', up); window.removeEventListener('offline', down); };
  }, [profile]);

  const toggleTheme = () => { const next = theme === 'dark' ? 'light' : 'dark'; setTheme(next); setThemeState(next); };
  const logout = () => api.signOut();

  const banner = api.isDemo && (
    <div className="demo-banner no-print">DEMO: dummy data, nothing is saved / डेमो: नमूना डेटा, कुछ भी सेव नहीं होता</div>
  );
  const themeBtn = (
    <button className="btn small ghost theme-btn" onClick={toggleTheme} title={theme === 'dark' ? t('light') : t('dark')}>
      {theme === 'dark' ? '☀️ ' + t('light') : '🌙 ' + t('dark')}
    </button>
  );

  if (session === undefined) return <div className="center muted">{t('loading')}</div>;
  if (!session) return <>{banner}<div className="login-theme">{installBtn}{themeBtn}</div><Login /></>;
  if (noRole) {
    return (
      <div className="center">
        <p className="error">{t('notStaff')}</p>
        <button className="btn" onClick={logout}>{t('logout')}</button>
      </div>
    );
  }
  if (!profile) return <div className="center muted">{t('loading')}</div>;

  const isBoss = profile.role === 'owner' || profile.role === 'cma';
  const TABS = isBoss ? BOSS_TABS : STAFF_TABS;
  const screens = {
    newBill: NewBill, billsTab: TodayBills, creditTab: Credit, salesmanTab: Salesman,
    stockTab: StockIn, closeDay: CloseDay, manageTab: Manage,
  };

  return (
    <div className="app">
      {banner}
      <header className="topbar no-print">
        <div className="brand">
          <img src={LOGO} alt="Jalan" className="brand-logo" />
          <span className="brand-text">{t('billingSystem')}</span>
        </div>
        <div className="who">
          {waiting > 0 && (
            <button className="sync-badge" onClick={() => setHelpOpen(true)}>⏳ {waiting} {t('pendingBills')}</button>
          )}
          {!online && <span className="offline-badge">● {t('offlineLabel')}</span>}
          <span className="who-name">{profile.full_name}</span>
          <span className="badge">{t('role_' + profile.role)}</span>
          {installBtn}
          {themeBtn}
          <button className="btn small ghost" onClick={() => setHelpOpen(true)}>🛟 {t('help')}</button>
          <button className="btn small ghost" onClick={logout}>{t('logout')}</button>
        </div>
      </header>

      <nav className="tabs no-print">
        {TABS.map((k) => (
          <button key={k} className={'tab' + (tab === k ? ' on' : '')} onClick={() => setTab(k)}>{t(k)}</button>
        ))}
      </nav>

      <main className="content" key={refreshKey}>
        <ErrorBoundary onHelp={() => setHelpOpen(true)}>
          {TABS.map((k) => {
            const Screen = screens[k];
            return <div key={k} hidden={tab !== k}><Screen active={tab === k} profile={profile} /></div>;
          })}
        </ErrorBoundary>
      </main>

      {helpOpen && (
        <Help profile={profile} screen={tab} onClose={() => setHelpOpen(false)}
              onRefresh={() => { setRefreshKey((n) => n + 1); setHelpOpen(false); }} />
      )}
    </div>
  );
}
