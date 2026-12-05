import { useState } from 'react';
import Sheet from '../Sheet.jsx';
import Icon from '../icons.jsx';
import { t } from '../i18n.js';
import { roleLabel } from '../perms.js';
import { APP_VERSION } from '../offline.js';
import { haptic } from '../feel.jsx';

function Row({ icon, label, sub, onClick, right, danger }) {
  return (
    <button className={'menu-row' + (danger ? ' danger' : '')} onClick={onClick}>
      <span className="menu-ico"><Icon name={icon} /></span>
      <span className="menu-text"><span>{label}</span>{sub && <span className="menu-sub">{sub}</span>}</span>
      {right !== undefined ? right : <Icon name="chevron" size={18} className="menu-chev" />}
    </button>
  );
}

// Tap your picture (top right) → this sheet
export default function ProfileSheet({ profile, theme, themeMode, onThemeMode, onToggleTheme, onAccount, onNotifications, onHelp, installEvt, onInstall, onLogout, onClose }) {
  const [confirm, setConfirm] = useState(false);
  const initial = (profile.full_name || '?').trim().slice(0, 1).toUpperCase();
  return (
    <>
      <Sheet title="Profile" onClose={onClose}>
        <div className="profile-head">
          <div className="who-avatar xl">{initial}</div>
          <div className="profile-name">{profile.full_name}</div>
          <div className="muted small">@{profile.username}{profile.email ? ' · ' + profile.email : ''}</div>
          <span className="role-pill">{roleLabel(profile)}</span>
        </div>
        <div className="menu-group">
          <Row icon="user" label={t('myAccount')} sub="Name, phone, password" onClick={onAccount} />
          {onNotifications && <Row icon="bell" label="Notifications" sub="Shop alerts on this phone" onClick={onNotifications} />}
          <div className="menu-row static">
            <span className="menu-ico"><Icon name="moon" /></span>
            <span className="menu-text"><span>Appearance</span><span className="menu-sub">System follows your phone's setting</span></span>
          </div>
          <div className="theme-seg" role="radiogroup" aria-label="Appearance">
            {[['system', 'System'], ['light', 'Light'], ['dark', 'Dark']].map(([k, l]) => (
              <button key={k} role="radio" aria-checked={themeMode === k} className={'seg-btn' + (themeMode === k ? ' on' : '')}
                      onClick={() => { haptic(); onThemeMode(k); }}>{l}</button>
            ))}
          </div>
          <Row icon="help" label="Help & troubleshooting" sub="Connection check, waiting bills, report a problem" onClick={onHelp} />
          {installEvt && <Row icon="download" label="Install Jalan App" sub="Add to your home screen" onClick={onInstall} />}
        </div>
        <div className="menu-group">
          <Row icon="logout" label={t('logout')} danger onClick={() => setConfirm(true)} right={null} />
        </div>
        <div className="app-foot">Jalan App · Version {APP_VERSION}<br />Jalan Flour Mills · Since 1949</div>
      </Sheet>
      {confirm && (
        <Sheet title="Log out?" onClose={() => setConfirm(false)}>
          <p className="confirm-text">You'll need your username and password to open Jalan App again on this phone.</p>
          <div className="confirm-btns">
            <button className="btn big" onClick={() => setConfirm(false)}>Cancel</button>
            <button className="btn danger big" onClick={onLogout}>Log out</button>
          </div>
        </Sheet>
      )}
    </>
  );
}
