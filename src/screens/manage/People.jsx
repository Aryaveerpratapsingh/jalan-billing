import { useEffect, useState } from 'react';
import * as api from '@api';
import { t, errorText } from '../../i18n.js';
import { typeLabel, typeClass } from '../../types.js';

// Owner / CMA: customer types and customers
export default function People({ active }) {
  const [types, setTypes] = useState(null);
  const [customers, setCustomers] = useState(null);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);

  // editing a type
  const [editCode, setEditCode] = useState(null);
  const [eName, setEName] = useState('');
  const [eHi, setEHi] = useState('');
  // adding a type
  const [nName, setNName] = useState('');
  const [nHi, setNHi] = useState('');
  const [copyFrom, setCopyFrom] = useState('RETAIL');
  // customers
  const [cSearch, setCSearch] = useState('');
  const [pendingOnly, setPendingOnly] = useState(false);
  const [showInactive, setShowInactive] = useState(false);
  const [editCust, setEditCust] = useState(null);

  async function load() {
    setError('');
    try {
      const [ty, cu] = await Promise.all([api.listCustomerTypes(), api.listAllCustomers()]);
      setTypes(ty);
      setCustomers(cu.filter((c) => c.name !== 'Cash customer'));
    } catch (e) { setError(errorText(e)); }
  }
  useEffect(() => {
    if (active) { setMsg(''); setEditCode(null); setEditCust(null); load(); }
  }, [active]);

  async function run(fn, okText) {
    setBusy(true); setError(''); setMsg('');
    try { await fn(); await load(); setMsg(okText); return true; }
    catch (e) { setError(errorText(e)); return false; }
    finally { setBusy(false); }
  }

  if (!types || !customers) return <div className="panel muted">{error || t('loading')}</div>;

  const activeTypeList = types.filter((x) => x.active);
  const countFor = (code) => customers.filter((c) => c.customer_type === code && c.active).length
    + (code === 'RETAIL' ? 1 : 0); // + the built-in walk-in customer
  const pendingCount = customers.filter((c) => c.active && !c.approved).length;

  const sq = cSearch.trim().toLowerCase();
  const shownCustomers = customers
    .filter((c) => (showInactive || c.active) && (!pendingOnly || !c.approved) && (!sq || c.name.toLowerCase().includes(sq) || (c.phone || '').includes(sq)))
    .sort((a, b) => (a.approved - b.approved) || a.name.localeCompare(b.name));

  return (
    <div>
      {msg && <div className="success">✔ {msg}</div>}
      {error && <p className="error">{error}</p>}

      {/* Customer types */}
      <section className="panel">
        <h2>{t('customerTypes')}</h2>
        <div className="mlist">
          {types.map((x) => (
            <div key={x.code} className={'mrow' + (x.active ? '' : ' off')}>
              {editCode === x.code ? (
                <div className="medit">
                  <label>{t('nameEnglish')}<input value={eName} onChange={(e) => setEName(e.target.value)} /></label>
                  <label>{t('nameHindi')}<input value={eHi} onChange={(e) => setEHi(e.target.value)} /></label>
                  <div className="row-btns">
                    <button className="btn ghost" onClick={() => setEditCode(null)}>{t('cancel')}</button>
                    <button className="btn primary" disabled={busy || !eName.trim() || !eHi.trim()}
                            onClick={async () => { if (await run(() => api.updateCustomerType(x.code, { name: eName, name_hi: eHi }), t('saved'))) setEditCode(null); }}>
                      {t('save')}
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div>
                    <div className="bold">{typeLabel(x.code)}</div>
                    <div className="muted small">
                      {countFor(x.code)} {t('activeCustomers')} · {x.active ? t('activeLabel') : t('removedLabel')}
                    </div>
                  </div>
                  <div className="mrow-btns">
                    <button className="btn small" onClick={() => { setEditCode(x.code); setEName(x.name); setEHi(x.name_hi || ''); }}>{t('edit')}</button>
                    {x.active ? (
                      <button className="btn small ghost danger" disabled={busy}
                              onClick={() => run(() => api.updateCustomerType(x.code, { active: false }), t('removedLabel') + ': ' + typeLabel(x.code))}>
                        {t('removeType')}
                      </button>
                    ) : (
                      <button className="btn small" disabled={busy}
                              onClick={() => run(() => api.updateCustomerType(x.code, { active: true }), t('saved'))}>
                        {t('restoreType')}
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          ))}
        </div>

        <div className="madd">
          <div className="label">{t('addType')}</div>
          <div className="madd-grid">
            <input placeholder={t('nameEnglish')} value={nName} onChange={(e) => setNName(e.target.value)} />
            <input placeholder={t('nameHindi')} value={nHi} onChange={(e) => setNHi(e.target.value)} />
          </div>
          <label>{t('copyRatesFrom')}
            <select value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)}>
              {activeTypeList.map((x) => <option key={x.code} value={x.code}>{typeLabel(x.code)}</option>)}
            </select>
          </label>
          <div className="muted small">{t('ratesCopyNote')}</div>
          <button className="btn primary" disabled={busy || !nName.trim() || !nHi.trim()}
                  onClick={async () => { if (await run(() => api.addCustomerType(nName, nHi, copyFrom), t('typeAdded') + ': ' + nName.trim())) { setNName(''); setNHi(''); } }}>
            {t('addType')}
          </button>
        </div>
      </section>

      {/* Customers */}
      <section className="panel">
        <h2>{t('customers')} {pendingCount > 0 && <span className="pending-chip">{pendingCount} · {t('pendingApproval')}</span>}</h2>
        {editCust ? (
          <div className="medit">
            <label>{t('customerName')}<input value={editCust.name} onChange={(e) => setEditCust({ ...editCust, name: e.target.value })} /></label>
            <label>{t('phone')}<input inputMode="tel" value={editCust.phone || ''} onChange={(e) => setEditCust({ ...editCust, phone: e.target.value.replace(/[^0-9+ ]/g, '') })} /></label>
            <label>{t('customerType')}
              <select value={editCust.customer_type} onChange={(e) => setEditCust({ ...editCust, customer_type: e.target.value })}>
                {activeTypeList.map((x) => <option key={x.code} value={x.code}>{typeLabel(x.code)}</option>)}
                {!activeTypeList.some((x) => x.code === editCust.customer_type) && <option value={editCust.customer_type}>{typeLabel(editCust.customer_type)}</option>}
              </select>
            </label>
            <label>{t('creditLimit')} (₹)<input inputMode="decimal" placeholder={t('noLimit')} value={editCust.credit_limit ?? ''} onChange={(e) => setEditCust({ ...editCust, credit_limit: e.target.value.replace(/[^0-9.]/g, '') })} /></label>
            <label className="check"><input type="checkbox" checked={editCust.approved} onChange={(e) => setEditCust({ ...editCust, approved: e.target.checked })} /> {t('approvedLabel')}</label>
            <label className="check"><input type="checkbox" checked={editCust.credit_allowed} onChange={(e) => setEditCust({ ...editCust, credit_allowed: e.target.checked })} /> {t('creditAllowed')}</label>
            <label className="check"><input type="checkbox" checked={editCust.active} onChange={(e) => setEditCust({ ...editCust, active: e.target.checked })} /> {t('activeLabel')}</label>
            <div className="row-btns">
              <button className="btn ghost" onClick={() => setEditCust(null)}>{t('cancel')}</button>
              <button className="btn primary" disabled={busy || !editCust.name.trim()}
                      onClick={async () => {
                        const { id, name, phone, customer_type, approved, credit_allowed } = editCust;
                        const ok = await run(() => api.updateCustomer(id, {
                          name: name.trim().replace(/\s+/g, ' '), phone: (phone || '').trim() || null,
                          customer_type, approved, credit_allowed, active: editCust.active,
                          credit_limit: editCust.credit_limit === '' || editCust.credit_limit == null ? null : Number(editCust.credit_limit),
                        }), t('saved') + ': ' + name.trim());
                        if (ok) setEditCust(null);
                      }}>
                {t('save')}
              </button>
            </div>
          </div>
        ) : (
          <>
            <input placeholder={t('searchCustomer')} value={cSearch} onChange={(e) => setCSearch(e.target.value)} />
            <div className="mfilters">
              <label className="check"><input type="checkbox" checked={pendingOnly} onChange={(e) => setPendingOnly(e.target.checked)} /> {t('pendingOnly')}</label>
              <label className="check"><input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} /> {t('showInactive')}</label>
            </div>
            {shownCustomers.length === 0 ? <p className="muted">{t('noCustomers')}</p> : (
              <div className="bill-list">
                {shownCustomers.map((c) => (
                  <button key={c.id} className={'bill-row cust-row-btn' + (c.active ? '' : ' cancelled')} onClick={() => { setMsg(''); setEditCust({ ...c }); }}>
                    <div className="bill-left">
                      <div className="bold">{c.name}</div>
                      <div className="chips">
                        <span className={typeClass(c.customer_type)}>{typeLabel(c.customer_type)}</span>
                        {!c.approved && <span className="pending-chip">{t('pendingApproval')}</span>}
                        {!c.active && <span className="pending-chip">{t('inactiveLabel')}</span>}
                      </div>
                    </div>
                    <div className="right muted small">
                      {c.phone && <div>📞 {c.phone}</div>}
                      <div>{t('UDHAAR')}: {c.credit_allowed ? t('yes') : t('no')}</div>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
