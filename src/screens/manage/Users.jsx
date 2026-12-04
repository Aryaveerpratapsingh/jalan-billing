import { useEffect, useState } from 'react';
import * as api from '@api';
import { t, errorText } from '../../i18n.js';
import { dateIST, timeIST } from '../../util.js';
import { PERM_GROUPS } from '../../perms.js';
import { ENGLISH_ONLY } from '../../appmode.js';
import { Panel } from '../../Sheet.jsx';
import Icon from '../../icons.jsx';

const roleText = (r) => (r ? (r.name_hi && !ENGLISH_ONLY ? `${r.name} / ${r.name_hi}` : r.name) : '—');
const when = (ts) => (ts ? `${dateIST(ts)} ${timeIST(ts)}` : t('never'));
const newCode = () => String(Math.floor(100000 + Math.random() * 900000));
const initial = (n) => (String(n || '?').trim().slice(0, 1) || '?').toUpperCase();
const WHERE_ICON = { pos: '🖥️', admin: '📱', both: '🖥️📱' };

// Owner / Admin: approve new accounts, manage each login, and decide what each role can do.
export default function Users({ active, profile }) {
  const [users, setUsers] = useState(null);
  const [roles, setRoles] = useState([]);
  const [code, setCode] = useState(null);
  const [history, setHistory] = useState([]);
  const [pick, setPick] = useState({});          // chosen role per waiting account
  const [openUser, setOpenUser] = useState(null); // user id shown in the sheet
  const [roleEdit, setRoleEdit] = useState(null); // role being edited / created
  const [showAll, setShowAll] = useState({});       // roles whose full permission list is open
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const isOwner = profile.role === 'owner';

  async function load() {
    try {
      const [u, r] = await Promise.all([api.listUsers(), api.listRoles()]);
      setUsers(u); setRoles(r); setError('');
      try { const s = await api.getSettings(); setCode(s.signup_code || null); } catch (e) { setCode(null); }
      try { setHistory(await api.listAccountChanges()); } catch (e) { setHistory([]); }
    } catch (e) { setError(errorText(e)); }
  }
  useEffect(() => { if (active) load(); }, [active]);

  // Runs a change, reloads, shows "Saved"; returns true when it worked
  async function run(fn, okText) {
    setBusy(true); setMsg(''); setError('');
    let ok = false;
    try { await fn(); await load(); setMsg(okText || t('saved')); ok = true; } catch (e) { setError(errorText(e)); }
    setBusy(false);
    return ok;
  }

  if (!users) return <div className="panel muted">{error || t('loading')}</div>;
  const activeRoles = roles.filter((r) => r.active && (isOwner || r.code !== 'owner'));
  const waiting = users.filter((u) => u.pending);
  const rest = users.filter((u) => !u.pending);
  const nameOf = (id) => (users.find((u) => u.id === id) || {}).full_name || '—';
  const sel = users.find((u) => u.id === openUser);

  return (
    <div className="users-screen">
      {msg && !sel && !roleEdit && <div className="success">✔ {msg}</div>}
      {error && !sel && !roleEdit && <p className="error">{error}</p>}

      {code != null && (
        <section className="panel code-panel">
          <div>
            <div className="section-title">{t('signupCode')}</div>
            <div className="big-code">{code}</div>
            <div className="muted small">{t('signupCodeHelp')}</div>
          </div>
          <button className="btn" disabled={busy} onClick={() => run(() => api.updateSetting('signup_code', newCode(), true))}>{t('newCode')}</button>
        </section>
      )}

      <div className="section-title out">{t('waitingApproval')} · {waiting.length}</div>
      <section className="panel list-panel">
        {waiting.length === 0 && <div className="muted empty-row">{t('noneWaiting')}</div>}
        {waiting.map((u) => (
          <div key={u.id} className="user-item pending">
            <div className="user-line">
              <span className="who-avatar soft">{initial(u.full_name)}</span>
              <div className="user-main">
                <div className="user-name">{u.full_name}</div>
                <div className="muted small">@{u.username} · {u.email}{u.phone ? ' · ' + u.phone : ''}</div>
                <div className="muted small">{when(u.created_at)}</div>
              </div>
            </div>
            <div className="user-actions">
              <select value={pick[u.id] || ''} onChange={(e) => setPick({ ...pick, [u.id]: e.target.value })} aria-label={t('chooseRole')}>
                <option value="">{t('chooseRole')}</option>
                {activeRoles.map((r) => <option key={r.code} value={r.code}>{roleText(r)}</option>)}
              </select>
              <button className="btn primary" disabled={busy || !pick[u.id]} onClick={() => run(() => api.approveUser(u.id, pick[u.id]))}>{t('approve')}</button>
              <button className="btn danger" disabled={busy} onClick={() => run(() => api.setUserActive(u.id, false))}>{t('reject')}</button>
            </div>
          </div>
        ))}
      </section>

      <div className="section-title out">{t('allLogins')} · {rest.length}</div>
      <section className="panel list-panel">
        {rest.map((u) => {
          const r = roles.find((x) => x.code === u.role);
          return (
            <button key={u.id} className={'user-item tap' + (u.active ? '' : ' off')} onClick={() => { setMsg(''); setError(''); setOpenUser(u.id); }}>
              <span className={'who-avatar' + (u.role === 'owner' ? '' : ' soft')}>{initial(u.full_name)}</span>
              <span className="user-main">
                <span className="user-name">{u.full_name}{u.id === profile.id && <span className="badge">{t('you')}</span>}
                  {!u.active && <span className="badge red">{t('statusOff')}</span>}</span>
                <span className="muted small">@{u.username} · {roleText(r)}</span>
                <span className="muted small">{t('lastLogin')}: {when(u.last_sign_in_at)}</span>
              </span>
              <Icon name="chevron" size={18} className="menu-chev" />
            </button>
          );
        })}
      </section>

      <div className="section-title out">{t('rolesTitle')}</div>
      {!isOwner && <div className="warn-note">{t('ownerOnlyRoles')}</div>}
      <section className="panel list-panel">
        {roles.filter((r) => r.active).map((r) => {
          const n = users.filter((u) => u.role === r.code && u.active).length;
          const canEdit = isOwner && !r.is_system;
          return (
            <div key={r.code} className="role-card">
              <div className="role-head">
                <div className="role-main">
                  <b>{roleText(r)}</b>
                  <div className="muted small">
                    {WHERE_ICON[r.app_access || 'both']} {t('where_' + (r.app_access || 'both'))} · {r.is_system ? t('everything') : `${r.permissions.length} ${t('permissionsN')}`} · {n} 👤
                  </div>
                </div>
                {canEdit && (
                  <button className="btn small" onClick={() => setRoleEdit({ code: r.code, name: r.name, name_hi: r.name_hi, permissions: [...r.permissions], app_access: r.app_access || 'both' })}>{t('edit')}</button>
                )}
              </div>
              {!r.is_system && (
                <div className="perm-chips">
                  {(showAll[r.code] ? r.permissions : r.permissions.slice(0, 5)).map((k) => <span key={k} className="perm-chip">{t('perm_' + k)}</span>)}
                  {r.permissions.length > 5 && (
                    <button className="perm-more" onClick={() => setShowAll({ ...showAll, [r.code]: !showAll[r.code] })}>
                      {showAll[r.code] ? t('showLess') : `+${r.permissions.length - 5} ${t('more')}`}
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
        {isOwner && (
          <button className="btn new-role-btn" onClick={() => setRoleEdit({ code: '', name: '', name_hi: '', permissions: ['bill_new', 'bills_view'], app_access: 'pos' })}>＋ {t('newRole')}</button>
        )}
      </section>

      {history.length > 0 && (
        <>
          <div className="section-title out">{t('accountHistory')}</div>
          <section className="panel list-panel">
            {history.slice(0, 20).map((h, i) => (
              <div key={i} className="hist-row">
                <div><b>{nameOf(h.target)}</b> · {h.action.replace(/_/g, ' ').toLowerCase()}{h.detail ? ': ' + h.detail : ''}</div>
                <div className="muted small">{when(h.at)}{h.by_name ? ' · ' + h.by_name : ''}</div>
              </div>
            ))}
          </section>
        </>
      )}

      {sel && (
        <UserSheet user={sel} me={profile} isOwner={isOwner} roles={roles} busy={busy} msg={msg} error={error}
                   run={run} onClose={() => { setOpenUser(null); setMsg(''); setError(''); }} />
      )}
      {roleEdit && (
        <Panel title={roleEdit.code ? `${t('edit')}: ${roleEdit.name}` : t('newRole')} icon="🛡️" onClose={() => { setRoleEdit(null); setError(''); }}>
          <RoleEditor value={roleEdit} onChange={setRoleEdit} busy={busy} error={error}
            onSave={async () => { if (await run(() => api.saveRole(roleEdit.code, roleEdit.name, roleEdit.name_hi, roleEdit.permissions, true, roleEdit.app_access))) setRoleEdit(null); }}
            onRemove={roleEdit.code ? async () => { if (await run(() => api.saveRole(roleEdit.code, roleEdit.name, roleEdit.name_hi, roleEdit.permissions, false, roleEdit.app_access))) setRoleEdit(null); } : null} />
        </Panel>
      )}
    </div>
  );
}

// One person: role, details, email, password, turn off / on
function UserSheet({ user, me, isOwner, roles, busy, msg, error, run, onClose }) {
  const [f, setF] = useState({ full_name: user.full_name, username: user.username, phone: user.phone || '', email: user.email || '', password: '' });
  const self = user.id === me.id;
  const locked = self || (user.role === 'owner' && !isOwner);
  return (
    <Panel title={user.full_name} icon="👤" onClose={onClose}>
      <div className="profile-head small">
        <div className="who-avatar xl">{initial(user.full_name)}</div>
        <div className="muted small">@{user.username} · {user.email}</div>
        <div className="muted small">{t('lastLogin')}: {when(user.last_sign_in_at)}</div>
      </div>
      {msg && <div className="success">✔ {msg}</div>}
      {error && <p className="error">{error}</p>}
      {self && <div className="warn-note">{t('thisIsYou')}</div>}
      {!self && locked && <div className="warn-note">{t('ownerOnlyAdmin')}</div>}

      <section className="panel">
        <label>{t('role')}
          <select className="role-select" value={user.role || ''} disabled={busy || locked} onChange={(e) => run(() => api.setUserRole(user.id, e.target.value))}>
            {!user.role && <option value="">—</option>}
            {roles.filter((r) => r.active || r.code === user.role).filter((r) => isOwner || r.code !== 'owner' || r.code === user.role)
              .map((r) => <option key={r.code} value={r.code}>{roleText(r)}</option>)}
          </select>
        </label>
      </section>

      {!locked && (
        <>
          <section className="panel">
            <div className="section-title">{t('details')}</div>
            <label>{t('fullName')}<input value={f.full_name} onChange={(e) => setF({ ...f, full_name: e.target.value })} /></label>
            <label>{t('username')}<input value={f.username} autoCapitalize="none"
              onChange={(e) => setF({ ...f, username: e.target.value.toLowerCase().replace(/[^a-z0-9._]/g, '') })} /></label>
            <label>{t('phone')}<input inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></label>
            <button className="btn" disabled={busy} onClick={() => run(() => api.updateUser(user.id, f.full_name, f.username, f.phone))}>{t('save')}</button>
          </section>
          <section className="panel">
            <div className="section-title">{t('changeEmail')}</div>
            <label>{t('email')}<input type="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></label>
            <button className="btn" disabled={busy || f.email === user.email} onClick={() => run(() => api.adminSetEmail(user.id, f.email))}>{t('changeEmail')}</button>
          </section>
          <section className="panel">
            <div className="section-title">{t('setPassword')}</div>
            <label>{t('newPassword')}<input type="text" autoComplete="off" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></label>
            <div className="muted small">{t('passwordRule')} · {t('setPasswordNote')}</div>
            <button className="btn" disabled={busy || f.password.length < 8}
                    onClick={async () => { if (await run(() => api.adminSetPassword(user.id, f.password), t('passwordChanged'))) setF({ ...f, password: '' }); }}>{t('setPassword')}</button>
          </section>
          {user.active
            ? <button className="btn danger big wide" disabled={busy} onClick={() => run(() => api.setUserActive(user.id, false))}>{t('turnOff')}</button>
            : <button className="btn primary big wide" disabled={busy} onClick={() => run(() => api.setUserActive(user.id, true))}>{t('turnOn')}</button>}
        </>
      )}
    </Panel>
  );
}

function RoleEditor({ value, onChange, onSave, onRemove, busy, error }) {
  const toggle = (k) => onChange({ ...value, permissions: value.permissions.includes(k) ? value.permissions.filter((x) => x !== k) : [...value.permissions, k] });
  return (
    <div className="role-editor">
      {error && <p className="error">{error}</p>}
      <div className="tool-grid">
        <label>{t('roleNameEn')}<input value={value.name} onChange={(e) => onChange({ ...value, name: e.target.value })} /></label>
        <label>{t('roleNameHi')}<input value={value.name_hi} onChange={(e) => onChange({ ...value, name_hi: e.target.value })} /></label>
      </div>
      <div className="perm-group">
        <div className="section-title">{t('whereLogin')}</div>
        <div className="seg">
          {['pos', 'admin', 'both'].map((w) => (
            <button key={w} type="button" className={'seg-btn' + ((value.app_access || 'both') === w ? ' on' : '')}
                    onClick={() => onChange({ ...value, app_access: w })}>
              {WHERE_ICON[w]} {t('where_' + w)}
            </button>
          ))}
        </div>
      </div>
      {PERM_GROUPS.map(([g, keys]) => (
        <div key={g} className="perm-group">
          <div className="section-title">{t(g)}</div>
          <div className="perm-grid">
            {keys.map((k) => (
              <label key={k} className={'perm-check' + (value.permissions.includes(k) ? ' on' : '')}>
                <input type="checkbox" checked={value.permissions.includes(k)} onChange={() => toggle(k)} />
                <span>{t('perm_' + k)}</span>
              </label>
            ))}
          </div>
        </div>
      ))}
      <div className="row-btns">
        <button className="btn primary big" disabled={busy || !value.name.trim()} onClick={onSave}>{t('save')}</button>
        {onRemove && <button className="btn danger" disabled={busy} onClick={onRemove}>{t('removeRole')}</button>}
      </div>
    </div>
  );
}
