import React, { useCallback, useEffect, useRef, useState } from 'react';
import * as api from '@api';
import { t } from './i18n.js';
import { LOGO } from './brand.js';
import { getTheme, setTheme, getThemeMode, setThemeMode } from './theme.js';
import { watchForUpdates } from './update.js';
import {
  isNetworkError, saveProfile, loadProfileCache, pendingCount, syncPending, onSafetyChange,
  listOutbox, setOutbox, logError,
} from './offline.js';
import Login, { Splash, AuthFrame, PosPairing } from './screens/Login.jsx';
import Home from './screens/Home.jsx';
import Reports from './screens/Reports.jsx';
import { IS_POS, IS_ALL, IS_ADMIN } from './appmode.js';
import Icon from './icons.jsx';
import ProfileSheet from './screens/ProfileSheet.jsx';
import SearchSheet from './screens/sheets/SearchSheet.jsx';
import Notifications from './screens/Notifications.jsx';
import AppLock from './screens/AppLock.jsx';
import LockScreen from './screens/LockScreen.jsx';
import { getLock, shouldLock, markHidden } from './applock.js';
import Avatar from './avatar.jsx';
import { setReporter, autoReport } from './autoreport.js';
import { openBill, openCustomer } from './open.js';
import BillSheet from './screens/sheets/BillSheet.jsx';
import CustomerSheet from './screens/sheets/CustomerSheet.jsx';
import { haptic, usePullToRefresh } from './feel.jsx';
import { startBackHandling } from './back.js';
import Account from './screens/Account.jsx';
import { can, canAny, withPermissions, roleLabel, MANAGE_SECTIONS } from './perms.js';
import NewBill from './screens/NewBill.jsx';
import TodayBills from './screens/TodayBills.jsx';
import Credit from './screens/Credit.jsx';
import Salesman from './screens/Salesman.jsx';
import StockIn from './screens/StockIn.jsx';
import CloseDay from './screens/CloseDay.jsx';
import Expenses from './screens/Expenses.jsx';
import Activity from './screens/Activity.jsx';
import Manage from './screens/Manage.jsx';
import Help from './screens/Help.jsx';

// Each tab and the permission(s) that show it.
// POS (counter machine): billing work only. Admin (phones): home, bills, reports, control.
const POS_TABS = [
  ['newBill', ['bill_new']], ['billsTab', ['bills_view']], ['creditTab', ['credit']], ['salesmanTab', ['salesman']],
  ['stockTab', ['stock_in', 'damage']], ['expensesTab', ['expenses']], ['closeDay', ['close_day']],
];
const ADMIN_TABS = [
  ['homeTab', ['reports', 'alerts']], ['billsTab', ['bills_view']], ['reportsTab', ['reports']], ['creditTab', ['credit']],
  ['stockTab', ['stock_in', 'damage', 'rates']], ['activityTab', ['reports', 'alerts']], ['manageTab', Object.values(MANAGE_SECTIONS)],
];
const ALL_TABS = [ADMIN_TABS[0], ...POS_TABS, ...ADMIN_TABS.slice(1).filter(([k]) => !POS_TABS.some(([p]) => p === k))];
const TAB_PERMS = IS_ALL ? ALL_TABS : IS_POS ? POS_TABS : ADMIN_TABS;
const DEVICE_OK = 'jalan.posDeviceOk';
const firstName = (n) => String(n || '').split(/[\s(]/)[0];
const NAV_ICON = { homeTab: 'home', billsTab: 'bills', reportsTab: 'reports', creditTab: 'credit', stockTab: 'stock', activityTab: 'pulse', manageTab: 'manage' };
const greeting = () => { const h = Number(new Date().toLocaleString('en-IN', { hour: 'numeric', hour12: false, timeZone: 'Asia/Kolkata' })); return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'; };
const TAB_ICON = { homeTab: '🏠', newBill: '🧾', billsTab: '📋', reportsTab: '📊', creditTab: '💳', salesmanTab: '🛵', stockTab: '📦', expensesTab: '💸', activityTab: '📜', closeDay: '🔒', manageTab: '⚙️' };

// If a screen crashes, show a friendly message instead of a blank page
class ErrorBoundary extends React.Component {
  constructor(props) { super(props); this.state = { failed: false }; }
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(error, info) {
    logError('Screen crash: ' + (error && error.message), info && info.componentStack);
    autoReport('Screen crash: ' + (error && error.message), { stack: String((info && info.componentStack) || '').slice(0, 800) });
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="panel crash">
        <h2>{t('crashTitle')}</h2>
        <p className="muted">{t('crashText')}</p>
        <div className="row-btns">
          <button className="btn primary" onClick={() => window.location.replace(location.pathname + '?fresh=' + Date.now())}>{t('reloadApp')}</button>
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
  const [noRole, setNoRole] = useState(false);   // false, 'pending' or 'off'
  const [recovery, setRecovery] = useState(api.isRecovery());
  const [linkError] = useState(() => api.takeLinkError());
  const [accountOpen, setAccountOpen] = useState(false);
  const [hello, setHello] = useState(false);
  const [updateReady, setUpdateReady] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  useEffect(() => { setReporter(profile); }, [profile]);
  // cashier opened the app: tell the server once a day -> "Galla chalu ho gaya!" ping to the owners (server skips repeats)
  useEffect(() => {
    if (!profile || can(profile, 'alerts')) return undefined;
    const today = () => new Date(Date.now() + 330 * 60000).toISOString().slice(0, 10); // India date
    const key = 'jalan.checkin.' + profile.id;
    const go = () => {
      if (document.visibilityState === 'hidden' || !navigator.onLine) return;
      let done = null; try { done = localStorage.getItem(key); } catch (e) { /* private mode */ }
      if (done === today()) return;
      const d = today();
      api.staffCheckin().then(() => { try { localStorage.setItem(key, d); } catch (e) { /* ignore */ } }).catch(() => {});
    };
    go();
    document.addEventListener('visibilitychange', go); window.addEventListener('online', go);
    return () => { document.removeEventListener('visibilitychange', go); window.removeEventListener('online', go); };
  }, [profile && profile.id]);
  const [lockOpen, setLockOpen] = useState(false);
  const [locked, setLocked] = useState(false);
  // fingerprint lock: lock when the app opens / comes back after the chosen time away
  useEffect(() => {
    if (!IS_ADMIN || !profile) return undefined;
    if (getLock(profile.id) && !sessionStorage.getItem('jalan.unlocked')) setLocked(true);
    const vis = () => {
      if (document.visibilityState === 'hidden') markHidden();
      else if (shouldLock(profile.id)) { sessionStorage.removeItem('jalan.unlocked'); setLocked(true); }
    };
    document.addEventListener('visibilitychange', vis);
    return () => document.removeEventListener('visibilitychange', vis);
  }, [profile && profile.id]);
  // opened from a notification: /?open=bill:123 (or a message from the background worker)
  useEffect(() => {
    if (!profile) return undefined;
    const go = (u) => {
      try {
        const v = new URL(u, location.origin).searchParams.get('open') || '';
        const [kind, id] = v.split(':');
        if (kind === 'bill' && Number(id)) openBill(Number(id));
        if (kind === 'customer' && Number(id)) openCustomer(Number(id));
      } catch (e) { /* ignore */ }
    };
    if (location.search.includes('open=')) { go(location.href); history.replaceState(history.state, '', location.pathname); }
    const onMsg = (e) => { if (e.data && e.data.type === 'open') go(e.data.url); };
    if (navigator.serviceWorker) navigator.serviceWorker.addEventListener('message', onMsg);
    return () => { if (navigator.serviceWorker) navigator.serviceWorker.removeEventListener('message', onMsg); };
  }, [!!profile]);
  const [opened, setOpened] = useState([]); // stack of { kind, id } sheets (bill / customer)
  useEffect(() => {
    const on = (e) => { haptic(); setOpened((st) => [...st, { ...e.detail, key: Date.now() + Math.random() }]); };
    window.addEventListener('jalan-open', on);
    return () => window.removeEventListener('jalan-open', on);
  }, []);
  const [toast, setToast] = useState('');
  // Netlify's free-plan badge sits in the bottom-right corner; keep our menu above it
  useEffect(() => {
    if (!IS_ADMIN) return undefined;
    const look = () => {
      const f = document.getElementById('nl-badge-frame');
      const shown = !!f && f.offsetWidth > 0 && f.offsetHeight > 0 && getComputedStyle(f).display !== 'none' && getComputedStyle(f).visibility !== 'hidden';
      document.body.classList.toggle('has-host-badge', shown);
    };
    look();
    const mo = new MutationObserver(look);
    mo.observe(document.body, { childList: true, subtree: false, attributes: true, attributeFilter: ['style', 'class'] });
    const id = setInterval(look, 3000);
    return () => { mo.disconnect(); clearInterval(id); };
  }, []);
  useEffect(() => (api.isDemo ? undefined : watchForUpdates(() => setUpdateReady(true))), []);
  const [tab, setTab] = useState(TAB_PERMS[0][0]);
  // pull down to refresh on every phone screen: reloads just the screen you are on (Home has its own)
  const [tabKeys, setTabKeys] = useState({});
  const pullRefresh = useCallback(async () => { setTabKeys((k) => ({ ...k, [tab]: (k[tab] || 0) + 1 })); await new Promise((r) => setTimeout(r, 500)); }, [tab]);
  const tabRef = useRef(tab);
  useEffect(() => { tabRef.current = tab; }, [tab]);
  // POS: is this counter machine approved? (remembered, so a short internet cut doesn't block the screen)
  const [deviceOk, setDeviceOk] = useState(() => { try { return !IS_POS || localStorage.getItem(DEVICE_OK) === '1'; } catch (e) { return !IS_POS; } });
  const markDevice = (ok) => { try { if (ok) localStorage.setItem(DEVICE_OK, '1'); else localStorage.removeItem(DEVICE_OK); } catch (e) { /* ignore */ } setDeviceOk(ok); };
  const [theme, setThemeState] = useState(getTheme());
  const [themeMode, setThemeModeState] = useState(getThemeMode());
  useEffect(() => {
    const h = () => { setThemeState(getTheme()); setThemeModeState(getThemeMode()); };
    window.addEventListener('jalan-theme', h);
    return () => window.removeEventListener('jalan-theme', h);
  }, []);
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
    const peek = api.peekSession ? api.peekSession() : null;
    if (peek) setSession((cur) => cur || peek); // open at once with the saved login
    api.getSession().then((s) => setSession((cur) => (s && cur && cur.user && cur.user.id === s.user.id ? cur : s)));
    const off1 = api.onAuthChange(setSession);
    const off2 = api.onRecovery(() => setRecovery(true));
    return () => { off1(); off2(); };
  }, []);

  // What is their role? Works offline too (uses the copy saved at the last login check)
  useEffect(() => {
    if (!session) { setProfile(null); setNoRole(false); setTab(TAB_PERMS[0][0]); return; }
    // Open straight away with the details saved on this phone; the server check below confirms or corrects them
    const saved = loadProfileCache(session.user.id);
    if (saved && saved.active !== false) {
      const full0 = withPermissions(saved);
      setNoRole(false); setProfile((cur) => cur || full0);
      const first0 = TAB_PERMS.find(([, keys]) => canAny(full0, keys));
      if (first0) setTab((cur) => (TAB_PERMS.some(([k, keys]) => k === cur && canAny(full0, keys)) ? cur : first0[0]));
    }
    api.getMyProfile(session.user.id)
      .then((p) => {
        if (p && p.wrong_app && !IS_POS) { setNoRole('posOnly'); setProfile(null); }
        else if (p && p.wrong_app && IS_POS) { markDevice(false); api.signOut(); }
        else if (!p || !p.active) { setNoRole(p && p.pending ? 'pending' : 'off'); setProfile(null); }
        else {
          const full = withPermissions(p);
          saveProfile(session.user.id, full); setNoRole(false); setProfile(full);
          if (saved) return; // already showing; no welcome animation again
          const first = TAB_PERMS.find(([, keys]) => canAny(full, keys));
          if (first) setTab((cur) => (TAB_PERMS.some(([k, keys]) => k === cur && canAny(full, keys)) ? cur : first[0]));
          setHello(true); setTimeout(() => setHello(false), 2600);
        }
      })
      .catch((e) => {
        const cached = isNetworkError(e) ? withPermissions(loadProfileCache(session.user.id)) : null;
        if (cached) { setNoRole(false); setProfile(cached); } else { setNoRole('off'); setProfile(null); }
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
  const logout = () => {
    setAccountOpen(false); setHelpOpen(false); setProfileOpen(false);
    try { sessionStorage.setItem('jalan.signedOut', '1'); } catch (e) { /* ignore */ }
    return api.signOut();
  };
  const flash = (m) => { setToast(m); setTimeout(() => setToast(''), 2200); };

  // Phone app: the Android back button closes sheets first, then goes Home, then "press back again to exit"
  const lastBack = useRef(0);
  useEffect(() => {
    if (!IS_ADMIN || !profile) return undefined;
    return startBackHandling(() => {
      const home = TAB_PERMS.find(([, keys]) => canAny(profile, keys));
      if (home && tabRef.current !== home[0]) { setTab(home[0]); return; }
      if (Date.now() - lastBack.current < 2000) { window.history.back(); return; }
      lastBack.current = Date.now();
      flash('Press back again to close Jalan App');
    });
  }, [profile]);

  const banner = api.isDemo && (
    <div className="demo-banner no-print">DEMO: dummy data, nothing is saved / डेमो: नमूना डेटा, कुछ भी सेव नहीं होता</div>
  );
  const themeBtn = (
    <button className="btn small ghost theme-btn" onClick={toggleTheme} title={theme === 'dark' ? t('light') : t('dark')}>
      <span className="ico">{theme === 'dark' ? '☀️' : '🌙'}</span><span className="lbl"> {theme === 'dark' ? t('light') : t('dark')}</span>
    </button>
  );

  const updateBar = updateReady && (
    <button className="update-bar no-print" onClick={() => window.location.replace(location.pathname + '?fresh=' + Date.now())}>
      ✨ {t('updateReady')}
    </button>
  );
  const authActions = <>{installBtn}{themeBtn}</>;
  const ptr = usePullToRefresh(pullRefresh, IS_ADMIN && !!profile && tab !== 'homeTab' && !locked && opened.length === 0
    && !profileOpen && !searchOpen && !notifOpen && !accountOpen && !helpOpen && !lockOpen);
  if (session === undefined) return <Splash />;
  if (recovery && session) {
    return <>{banner}<Login actions={authActions} recovery onRecoveryDone={() => setRecovery(false)} /></>;
  }
  if (!session && IS_POS && !deviceOk) return <>{banner}{updateBar}<PosPairing actions={authActions} onApproved={() => markDevice(true)} /></>;
  if (!session) return <>{banner}{updateBar}<Login actions={authActions} linkError={linkError} onDeviceRefused={() => markDevice(false)} /></>;
  if (noRole) {
    return (
      <AuthFrame actions={authActions} cardKey="norole">
        <div className="auth-form">
          <h1 className="auth-h">{noRole === 'pending' ? t('pendingTitle') : noRole === 'posOnly' ? t('appPos') : t('statusOff')}</h1>
          <p className="auth-p">{noRole === 'pending' ? t('accountCreated') : noRole === 'posOnly' ? t('posOnlyHere') : t('notStaff')}</p>
          <button className="auth-btn" onClick={logout}>{t('logout')}</button>
        </div>
      </AuthFrame>
    );
  }
  if (!profile) return <Splash />;

  const TABS = TAB_PERMS.filter(([, keys]) => canAny(profile, keys)).map(([k]) => k);
  const screens = {
    newBill: NewBill, billsTab: TodayBills, creditTab: Credit, salesmanTab: Salesman,
    stockTab: StockIn, expensesTab: Expenses, activityTab: Activity, closeDay: CloseDay, manageTab: Manage, homeTab: Home, reportsTab: Reports,
  };

  if (IS_ADMIN) {
    const first = profile.full_name ? firstName(profile.full_name) : '';
    const today = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Asia/Kolkata' });
    return (
      <div className="app app-admin">
        {banner}
        {updateBar}
        <header className="appbar no-print">
          <div className="appbar-left">
            <img src={LOGO} alt="Jalan" className="appbar-logo" />
            <div className="appbar-titles">
              {tab === TABS[0]
                ? <><div className="appbar-kicker">{greeting()}{first ? ', ' + first : ''}</div><h1 className="appbar-title">{today}</h1></>
                : <><div className="appbar-kicker">Jalan App</div><h1 className="appbar-title">{t(tab)}</h1></>}
            </div>
          </div>
          <div className="appbar-right">
            {!online && <span className="pill-offline">Offline</span>}
            <button className="icon-btn appbar-search" onClick={() => { haptic(); setSearchOpen(true); }} aria-label="Search"><Icon name="search" /></button>
            <button className="avatar-btn" onClick={() => setProfileOpen(true)} aria-label="Profile">
              <Avatar name={first} url={profile.avatar_url} />
            </button>
          </div>
        </header>
        {TABS.length === 0 && <div className="panel muted">{t('notStaff')}</div>}
        {ptr}
        <main className="content admin-content" key={refreshKey}>
          <ErrorBoundary onHelp={() => setHelpOpen(true)}>
            {TABS.map((k) => {
              const Screen = screens[k];
              return <div key={k} hidden={tab !== k} className="screen"><Screen key={tabKeys[k] || 0} active={tab === k} profile={profile} goTo={setTab} /></div>;
            })}
          </ErrorBoundary>
        </main>
        <nav className="navbar no-print" aria-label="Main menu">
          {TABS.map((k) => (
            <button key={k} className={'nav-item' + (tab === k ? ' on' : '')} aria-label={t(k)} aria-current={tab === k ? 'page' : undefined}
                    onClick={() => { haptic(); if (tab === k) window.scrollTo({ top: 0, behavior: 'smooth' }); setTab(k); }}>
              <span className="nav-ico"><Icon name={NAV_ICON[k] || 'home'} /></span>
              <span className="nav-label">{t(k)}</span>
            </button>
          ))}
        </nav>
        {toast && <div className="app-toast no-print">{toast}</div>}
        {profileOpen && (
          <ProfileSheet profile={profile} theme={theme} themeMode={themeMode} onThemeMode={setThemeMode} onToggleTheme={toggleTheme}
                        onNotifications={() => { setProfileOpen(false); setNotifOpen(true); }} onAvatar={(url) => setProfile((p) => ({ ...p, avatar_url: url }))} onAppLock={IS_ADMIN ? () => { setProfileOpen(false); setLockOpen(true); } : null} onAccount={() => setAccountOpen(true)} onHelp={() => setHelpOpen(true)}
                        installEvt={installEvt} onInstall={() => { installEvt.prompt(); setInstallEvt(null); }}
                        onLogout={logout} onClose={() => setProfileOpen(false)} />
        )}
        {searchOpen && <SearchSheet onClose={() => setSearchOpen(false)} />}
        {notifOpen && <Notifications profile={profile} onClose={() => setNotifOpen(false)} />}
        {lockOpen && <AppLock profile={profile} onClose={() => setLockOpen(false)} />}
        {locked && <LockScreen profile={profile} onUnlocked={() => { sessionStorage.setItem('jalan.unlocked', '1'); setLocked(false); }} onUsePassword={() => { setLocked(false); logout(); }} />}
        {opened.map((o) => (o.kind === 'bill'
          ? <BillSheet key={o.key} id={o.id} onClose={() => setOpened((st) => st.filter((x) => x.key !== o.key))} />
          : <CustomerSheet key={o.key} id={o.id} onClose={() => setOpened((st) => st.filter((x) => x.key !== o.key))} />))}
        {accountOpen && <Account profile={profile} onClose={() => setAccountOpen(false)} onLogout={logout}
                                 onSaved={(p) => setProfile({ ...profile, ...p })} />}
        {helpOpen && (
          <Help profile={profile} screen={tab} onClose={() => setHelpOpen(false)}
                onRefresh={() => { setRefreshKey((n) => n + 1); setHelpOpen(false); }} />
        )}
      </div>
    );
  }

  return (
    <div className={'app ' + (IS_POS ? 'app-pos' : 'app-admin')}>
      {banner}
      {updateBar}
      <header className="topbar no-print">
        <div className="brand">
          <img src={LOGO} alt="Jalan" className="brand-logo" />
          <span className="brand-text">{IS_ALL ? t('billingSystem') : t(IS_POS ? 'appPos' : 'appAdmin')}</span>
        </div>
        <div className="who">
          {waiting > 0 && (
            <button className="sync-badge" onClick={() => setHelpOpen(true)}>⏳ {waiting} {t('pendingBills')}</button>
          )}
          {!online && <span className="offline-badge">● {t('offlineLabel')}</span>}
          <button className="who-btn" onClick={() => setAccountOpen(true)} title={t('myAccount')}>
            <span className="who-avatar">{firstName(profile.full_name).slice(0, 1).toUpperCase()}</span>
            <span className="who-name">{profile.full_name}</span>
            <span className="badge">{roleLabel(profile)}</span>
          </button>
          {installBtn}
          {themeBtn}
          <button className="btn small ghost" onClick={() => setHelpOpen(true)} title={t('help')}><span className="ico">🛟</span><span className="lbl"> {t('help')}</span></button>
          <button className="btn small ghost hide-sm" onClick={logout}>{t('logout')}</button>
        </div>
      </header>

      <nav className="tabs no-print">
        {TABS.map((k, i) => (
          <button key={k} style={{ animationDelay: (i * 45) + 'ms' }} className={'tab' + (tab === k ? ' on' : '')} aria-label={t(k)} onClick={() => setTab(k)}>
            <span className="tab-ico">{TAB_ICON[k]}</span><span className="tab-full">{t(k)}</span>
            <span className="tab-stack"><span>{t(k).split(' / ')[0]}</span><span>{t(k).split(' / ')[1]}</span></span>
          </button>
        ))}
      </nav>
      {hello && <div className="hello-toast no-print">👋 {t('welcome').split(' / ')[0]}, {firstName(profile.full_name)} · {t('welcome').split(' / ')[1]}, {firstName(profile.full_name)}</div>}
      {TABS.length === 0 && <div className="panel muted">{t('notStaff')}</div>}

      <main className="content" key={refreshKey}>
        <ErrorBoundary onHelp={() => setHelpOpen(true)}>
          {TABS.map((k) => {
            const Screen = screens[k];
            return <div key={k} hidden={tab !== k}><Screen active={tab === k} profile={profile} goTo={setTab} /></div>;
          })}
        </ErrorBoundary>
      </main>

      {accountOpen && <Account profile={profile} onClose={() => setAccountOpen(false)} onLogout={logout}
                               onSaved={(p) => setProfile({ ...profile, ...p })} />}
      {helpOpen && (
        <Help profile={profile} screen={tab} onClose={() => setHelpOpen(false)}
              onRefresh={() => { setRefreshKey((n) => n + 1); setHelpOpen(false); }} />
      )}
    </div>
  );
}
