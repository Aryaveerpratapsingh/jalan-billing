import { useEffect, useState } from 'react';
import * as api from '@api';
import { t, errorText } from '../../i18n.js';
import { activeTypes, typeLabel } from '../../types.js';

// Owner / CMA: salesmen and which rates their hisab uses
export default function Salesmen({ active }) {
  const [list, setList] = useState(null);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [rateType, setRateType] = useState('RETAIL');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  async function load() {
    setError('');
    try { await api.listCustomerTypes(); setList(await api.listSalesmen()); } catch (e) { setError(errorText(e)); }
  }
  useEffect(() => { if (active) load(); }, [active]);
  async function run(fn, ok) {
    setBusy(true); setError(''); setMsg('');
    try { await fn(); await load(); setMsg(ok); return true; } catch (e) { setError(errorText(e)); return false; } finally { setBusy(false); }
  }
  if (!list) return <div className="panel muted">{error || t('loading')}</div>;
  const types = activeTypes();

  return (
    <section className="panel">
      {msg && <div className="success">✔ {msg}</div>}
      {error && <p className="error">{error}</p>}
      <h2>{t('salesmen')}</h2>
      {list.map((s) => (
        <div key={s.id} className={'mrow' + (s.active ? '' : ' off')}>
          <div>
            <div className="bold">{s.name}</div>
            <div className="muted small">{s.phone || ''}</div>
          </div>
          <div className="mrow-btns">
            <select value={s.rate_type} onChange={(e) => run(() => api.updateSalesman(s.id, { rate_type: e.target.value }), t('saved'))}>
              {types.map((x) => <option key={x.code} value={x.code}>{typeLabel(x.code)}</option>)}
            </select>
            <button className={'btn small' + (s.active ? ' ghost danger' : '')} disabled={busy}
                    onClick={() => run(() => api.updateSalesman(s.id, { active: !s.active }), t('saved'))}>
              {s.active ? t('activeOff') : t('activeOn')}
            </button>
          </div>
        </div>
      ))}
      <div className="madd">
        <div className="label">{t('addSalesman')}</div>
        <div className="madd-grid">
          <input placeholder={t('customerName')} value={name} onChange={(e) => setName(e.target.value)} />
          <input inputMode="tel" placeholder={t('phoneOptional')} value={phone} onChange={(e) => setPhone(e.target.value.replace(/[^0-9+ ]/g, ''))} />
        </div>
        <label>{t('rateType')}
          <select value={rateType} onChange={(e) => setRateType(e.target.value)}>
            {types.map((x) => <option key={x.code} value={x.code}>{typeLabel(x.code)}</option>)}
          </select>
        </label>
        <button className="btn primary" disabled={busy || !name.trim()}
                onClick={async () => {
                  const ok = await run(() => api.addSalesman({ name: name.trim().replace(/\s+/g, ' '), phone: phone.trim() || null, rate_type: rateType }), t('saved') + ': ' + name.trim());
                  if (ok) { setName(''); setPhone(''); }
                }}>{t('addSalesman')}</button>
      </div>
    </section>
  );
}
