import { useEffect, useState } from 'react';
import * as api from '@api';
import { t, errorText } from '../../i18n.js';
import { can } from '../../perms.js';

const FIELDS = [
  ['max_staff_discount_pct', 'staffDiscountPct', false],
  ['big_discount_alert_pct', 'bigDiscountPct', false],
  ['low_stock_level', 'lowStockLevel', false],
  ['monthly_target', 'monthlyTarget', false],
  ['upi_id', 'upiId', true],
  ['upi_name', 'upiName', true],
  ['signup_code', 'signupCode', true],
];

// Owner: shop settings
export default function Settings({ active, profile }) {
  const [vals, setVals] = useState(null);
  const [orig, setOrig] = useState({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const isOwner = can(profile, 'settings');

  async function load() {
    setError('');
    try {
      const s = await api.getSettings();
      const v = {};
      FIELDS.forEach(([k]) => { v[k] = s[k] == null ? '' : String(s[k]); });
      setVals(v); setOrig(v);
    } catch (e) { setError(errorText(e)); }
  }
  useEffect(() => { if (active) load(); }, [active]);

  async function save() {
    setBusy(true); setError(''); setMsg('');
    try {
      for (const [k, , isText] of FIELDS) {
        if (vals[k] !== orig[k]) await api.updateSetting(k, isText ? vals[k].trim() : Number(vals[k] || 0), isText);
      }
      await load();
      setMsg(t('saved'));
    } catch (e) { setError(errorText(e)); }
    setBusy(false);
  }

  if (!vals) return <div className="panel muted">{error || t('loading')}</div>;
  return (
    <section className="panel">
      <h2>{t('settingsTab')}</h2>
      {!isOwner && <div className="warn-note">{t('ownerOnlySettings')}</div>}
      {FIELDS.map(([k, label, isText]) => (
        <label key={k}>{t(label)}
          <input disabled={!isOwner} inputMode={isText ? 'text' : 'decimal'} value={vals[k]}
                 onChange={(e) => setVals({ ...vals, [k]: isText ? e.target.value : e.target.value.replace(/[^0-9.]/g, '') })} />
        </label>
      ))}
      {msg && <div className="success">✔ {msg}</div>}
      {error && <p className="error">{error}</p>}
      {isOwner && <button className="btn primary" disabled={busy} onClick={save}>{t('save')}</button>}
    </section>
  );
}
