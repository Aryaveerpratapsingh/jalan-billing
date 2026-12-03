import { useEffect, useState } from 'react';
import * as api from '@api';
import { t, errorText } from '../../i18n.js';
import { dateIST, timeIST } from '../../util.js';
import { PERM_GROUPS } from '../../perms.js';

const roleText = (r) => (r ? (r.name_hi ? `${r.name} / ${r.name_hi}` : r.name) : '—');
const when = (ts) => (ts ? `${dateIST(ts)} ${timeIST(ts)}` : t('never'));
const newCode = () => String(Math.floor(100000 + Math.random() * 900000));

// Owner (or anyone with the Users permission): approve new accounts, give roles,
// turn logins off, reset passwords; owner also decides what each role can do.
export default function Users({ active, profile }) {
  const [users, setUsers] = useState(null);
  const [roles, setRoles] = useState([]);
  const [code, setCode] = useState(null);
  const [history, setHistory] = useState([]);
  const [pick, setPick] = useState({});         // chosen role per waiting account
  const [open, setOpen] = useState(null);       // user id whose tools are open
  const [edit, setEdit] = useState({});
  const [roleEdit, setRoleEdit] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const isOwner = profile.role === 'owner';

  async function load() {
    setError('');
    try {
      const [u, r] = await Promise.all([api.listUsers(), api.listRoles()]);
      setUsers(u); setRoles(r);
      try { const s = await api.getSettings(); setCode(s.signup_code || null); } catch (e) { setCode(null); }
      try { setHistory(await api.listAccountChanges()); } catch (e) { setHistory([]); }
    } catch (e) { setError(errorText(e)); }
  }
  useEffect(() => { if (active) load(); }, [active]);

  async function run(fn, okText) {
    setBusy(true); setMsg(''); setError('');
    try { await fn(); await load(); setMsg(okText || t('saved')); } catch (e) { setError(errorText(e)); }
    setBusy(false);
  }

  if (!users) return <div className="panel muted">{error || t('loading')}</div>;
  const activeRoles = roles.filter((r) => r.active && (isOwner || r.code !== 'owner'));
  const waiting = users.filter((u) => u.pending);
  const rest = users.filter((u) => !u.pending);
  const nameOf = (id) => (users.find((u) => u.id === id) || {}).full_name || '—';

  function openTools(u) {
    setOpen(open === u.id ? null : u.id);
    setEdit({ full_name: u.full_name, username: u.username, phone: u.phone || '', email: u.email || '', password: '' });
    setMsg(''); setError('');
  }

  return (
    <div>
      {msg && <div className="success">✔ {msg}</div>}
      {error && <p className="error">{error}</p>}

      {/* Sign-up code */}
      {code != null && (
        <section className="panel code-panel">
          <div>
            <div className="label">🔑 {t('signupCode')}</div>
            <div className="big-code">{code}</div>
            <div className="muted small">{t('signupCodeHelp')}</div>
          </div>
          <button className="btn" disabled={busy} onClick={() => run(() => api.updateSetting('signup_code', newCode(), true))}>{t('newCode')}</button>
        </section>
      )}

      {/* Waiting accounts */}
      <section className="panel">
        <div className="label">⏳ {t('waitingApproval')} ({waiting.length})</div>
        {waiting.length === 0 && <div className="muted">{t('noneWaiting')}</div>}
        {waiting.map((u) => (
          <div key={u.id} className="user-row pending">
            <div className="user-main">
              <div className="user-name">{u.full_name}</div>
              <div className="muted small">@{u.username} · {u.email}{u.phone ? ' · ' + u.phone : ''} · {when(u.created_at)}</div>
            </div>
            <div className="user-actions">
              <select value={pick[u.id] || ''} onChange={(e) => setPick({ ...pick, [u.id]: e.target.value })}>
                <option value="">{t('chooseRole')}</option>
                {activeRoles.map((r) => <option key={r.code} value={r.code}>{roleText(r)}</option>)}
              </select>
              <button className="btn primary" disabled={busy || !pick[u.id]} onClick={() => run(() => api.approveUser(u.id, pick[u.id]))}>{t('approve')}</button>
              <button className="btn danger" disabled={busy} onClick={() => run(() => api.setUserActive(u.id, false))}>{t('reject')}</button>
            </div>
          </div>
        ))}
      </section>

      {/* Everyone */}
      <section className="panel">
        <div className="label">👥 {t('allLogins')} ({rest.length})</div>
        {rest.map((u) => {
          const me = u.id === profile.id;
          const locked = me || (u.role === 'owner' && !isOwner);
          return (
            <div key={u.id} className={'user-row' + (u.active ? '' : ' off')}>
              <div className="user-main">
                <div className="user-name">{u.full_name} {me && <span className="badge">{t('you')}</span>}
                  {!u.active && <span className="badge red">{t('statusOff')}</span>}</div>
                <div className="muted small">@{u.username} · {u.email} · {t('lastLogin')}: {when(u.last_sign_in_at)}</div>
              </div>
              <div className="user-actions">
                <select value={u.role || ''} disabled={busy || locked}
                        onChange={(e) => run(() => api.setUserRole(u.id, e.target.value))}>
                  {!u.role && <option value="">—</option>}
                  {roles.filter((r) => r.active || r.code === u.role).filter((r) => isOwner || r.code !== 'owner' || r.code === u.role)
                    .map((r) => <option key={r.code} value={r.code}>{roleText(r)}</option>)}
                </select>
                {!locked && <button className="btn" onClick={() => openTools(u)}>{open === u.id ? '▲' : '⚙️'} {t('edit')}</button>}
              </div>
              {open === u.id && !locked && (
                <div className="user-tools">
                  <div className="tool-grid">
                    <label>{t('fullName')}<input value={edit.full_name} onChange={(e) => setEdit({ ...edit, full_name: e.target.value })} /></label>
                    <label>{t('username')}<input value={edit.username} autoCapitalize="none"
                      onChange={(e) => setEdit({ ...edit, username: e.target.value.toLowerCase().replace(/[^a-z0-9._]/g, '') })} /></label>
                    <label>{t('phone')}<input value={edit.phone} onChange={(e) => setEdit({ ...edit, phone: e.target.value })} /></label>
                  </div>
                  <button className="btn" disabled={busy} onClick={() => run(() => api.updateUser(u.id, edit.full_name, edit.username, edit.phone))}>{t('save')}</button>
                  <div className="tool-grid">
                    <label>{t('changeEmail')}<input type="email" value={edit.email} onChange={(e) => setEdit({ ...edit, email: e.target.value })} /></label>
                  </div>
                  <button className="btn" disabled={busy || edit.email === u.email} onClick={() => run(() => api.adminSetEmail(u.id, edit.email))}>{t('changeEmail')}</button>
                  <div className="tool-grid">
                    <label>{t('setPassword')}<input type="text" autoComplete="off" value={edit.password} onChange={(e) => setEdit({ ...edit, password: e.target.value })} /></label>
                  </div>
                  <div className="muted small">{t('passwordRule')} · {t('setPasswordNote')}</div>
                  <button className="btn" disabled={busy || edit.password.length < 8} onClick={() => run(async () => { await api.adminSetPassword(u.id, edit.password); setEdit({ ...edit, password: '' }); }, t('passwordChanged'))}>{t('setPassword')}</button>
                  <div className="row-btns">
                    {u.active
                      ? <button className="btn danger" disabled={busy} onClick={() => run(() => api.setUserActive(u.id, false))}>⛔ {t('turnOff')}</button>
                      : <button className="btn primary" disabled={busy} onClick={() => run(() => api.setUserActive(u.id, true))}>✅ {t('turnOn')}</button>}
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </section>

      {/* Roles */}
      <section className="panel">
        <div className="label">🛡️ {t('rolesTitle')}</div>
        {!isOwner && <div className="warn-note">{t('ownerOnlyRoles')}</div>}
        {roles.filter((r) => r.active).map((r) => (
          <div key={r.code} className="role-card">
            <div className="role-head">
              <b>{roleText(r)}</b>
              <span className="muted small">{users.filter((u) => u.role === r.code && u.active).length} 👤</span>
              {isOwner && !r.is_system && (
                <button className="btn small" onClick={() => setRoleEdit(roleEdit && roleEdit.code === r.code ? null
                  : { code: r.code, name: r.name, name_hi: r.name_hi, permissions: [...r.permissions], app_access: r.app_access || 'both' })}>{t('edit')}</button>
              )}
            </div>
            <div className="where-chip">{r.app_access === 'pos' ? '🖥️' : r.app_access === 'admin' ? '📱' : '🖥️📱'} {t('where_' + (r.app_access || 'both'))}</div>
            {r.is_system
              ? <div className="muted small">{t('everything')}</div>
              : <div className="perm-chips">{r.permissions.map((k) => <span key={k} className="perm-chip">{t('perm_' + k)}</span>)}</div>}
            {roleEdit && roleEdit.code === r.code && <RoleEditor value={roleEdit} onChange={setRoleEdit} busy={busy}
              onSave={() => run(async () => { await api.saveRole(roleEdit.code, roleEdit.name, roleEdit.name_hi, roleEdit.permissions, true, roleEdit.app_access); setRoleEdit(null); })}
              onRemove={() => run(async () => { await api.saveRole(roleEdit.code, roleEdit.name, roleEdit.name_hi, roleEdit.permissions, false, roleEdit.app_access); setRoleEdit(null); })} />}
          </div>
        ))}
        {isOwner && (roleEdit && roleEdit.code === '' ? (
          <div className="role-card">
            <RoleEditor value={roleEdit} onChange={setRoleEdit} busy={busy}
              onSave={() => run(async () => { await api.saveRole('', roleEdit.name, roleEdit.name_hi, roleEdit.permissions, true, roleEdit.app_access); setRoleEdit(null); })} />
          </div>
        ) : (
          <button className="btn" onClick={() => setRoleEdit({ code: '', name: '', name_hi: '', permissions: ['bill_new', 'bills_view'], app_access: 'pos' })}>➕ {t('newRole')}</button>
        ))}
      </section>

      {/* History */}
      {history.length > 0 && (
        <section className="panel">
          <div className="label">🕘 {t('accountHistory')}</div>
          <table className="stock-table">
            <tbody>
              {history.map((h, i) => (
                <tr key={i}><td className="muted small">{when(h.at)}</td><td>{nameOf(h.target)}</td><td>{h.action}{h.detail ? ': ' + h.detail : ''}</td><td className="muted small">{h.by_name}</td></tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}

function RoleEditor({ value, onChange, onSave, onRemove, busy }) {
  const toggle = (k) => onChange({ ...value, permissions: value.permissions.includes(k) ? value.permissions.filter((x) => x !== k) : [...value.permissions, k] });
  return (
    <div className="role-editor">
      <div className="tool-grid">
        <label>{t('roleNameEn')}<input value={value.name} onChange={(e) => onChange({ ...value, name: e.target.value })} /></label>
        <label>{t('roleNameHi')}<input value={value.name_hi} onChange={(e) => onChange({ ...value, name_hi: e.target.value })} /></label>
      </div>
      <div className="perm-group">
        <div className="muted small">{t('whereLogin')}</div>
        <div className="seg">
          {['pos', 'admin', 'both'].map((w) => (
            <button key={w} type="button" className={'seg-btn' + ((value.app_access || 'both') === w ? ' on' : '')}
                    onClick={() => onChange({ ...value, app_access: w })}>
              {w === 'pos' ? '🖥️' : w === 'admin' ? '📱' : '🖥️📱'} {t('where_' + w)}
            </button>
          ))}
        </div>
      </div>
      {PERM_GROUPS.map(([g, keys]) => (
        <div key={g} className="perm-group">
          <div className="muted small">{t(g)}</div>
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
        <button className="btn primary" disabled={busy || !value.name.trim()} onClick={onSave}>{t('save')}</button>
        {onRemove && <button className="btn danger" disabled={busy} onClick={onRemove}>{t('removeRole')}</button>}
      </div>
    </div>
  );
}
