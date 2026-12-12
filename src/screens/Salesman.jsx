import { useEffect, useState } from 'react';
import * as api from '@api';
import { t, errorText } from '../i18n.js';
import { money, qtyText, todayIST, timeIST } from '../util.js';
import { typeLabel } from '../types.js';

const round2 = (n) => Math.round(n * 100) / 100;

// Replaces the WhatsApp hisab: goods out in the morning, returns + money in the evening.
// Sold = given - returned, valued at the salesman's rate type. The difference is saved.
export default function Salesman({ active }) {
  const [salesmen, setSalesmen] = useState(null);
  const [cat, setCat] = useState(null);
  const [trips, setTrips] = useState([]);
  const [sid, setSid] = useState('');
  const [loadQty, setLoadQty] = useState({});
  const [retQty, setRetQty] = useState({});
  const [cash, setCash] = useState('');
  const [upi, setUpi] = useState('');
  const [credit, setCredit] = useState('');
  const [creditDetails, setCreditDetails] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  async function load() {
    setError('');
    try {
      const [s, c, tr] = await Promise.all([api.listSalesmen(), api.loadCatalog(), api.tripsForDate(todayIST())]);
      setSalesmen(s.filter((x) => x.active));
      setCat(c);
      setTrips(tr);
    } catch (e) { setError(errorText(e)); }
  }
  useEffect(() => { if (active) { setMsg(''); load(); } }, [active]);

  if (!salesmen || !cat) return <div className="panel muted">{error || t('loading')}</div>;
  if (salesmen.length === 0) return <div className="panel muted">{t('noSalesmen')}</div>;

  const sm = salesmen.find((s) => String(s.id) === String(sid));
  const openTrip = sm ? trips.find((x) => x.salesman_id === sm.id && !x.settlement) : null;
  const prodName = (pid) => { const p = cat.products.find((x) => x.id === pid); return p ? `${p.name} ${p.pack_size}` : '#' + pid; };
  const rateOf = (pid) => { const r = cat.prices.find((x) => x.product_id === pid && x.customer_type === (sm ? sm.rate_type : '')); return r ? Number(r.rate) : null; };
  const givenMap = {};
  if (openTrip) openTrip.trip_moves.filter((m) => m.kind === 'OUT').forEach((m) => { givenMap[m.product_id] = (givenMap[m.product_id] || 0) + Number(m.qty); });
  const given = Object.entries(givenMap).map(([pid, q]) => ({ product_id: Number(pid), qty: q }));
  const expected = round2(given.reduce((s, g) => {
    const sold = g.qty - Number(retQty[g.product_id] || 0);
    const r = rateOf(g.product_id);
    return s + (sold > 0 && r != null ? round2(sold * r) : 0);
  }, 0));
  const brought = round2(Number(cash || 0) + Number(upi || 0) + Number(credit || 0));
  const diff = round2(brought - expected);

  async function doLoad() {
    setBusy(true); setError(''); setMsg('');
    try {
      const items = Object.entries(loadQty).map(([pid, q]) => ({ product_id: Number(pid), qty: Number(q) })).filter((x) => x.qty > 0);
      await api.tripLoad(sm.id, items);
      setLoadQty({});
      setMsg(`${t('goodsGiven')}: ${sm.name}`);
      await load();
    } catch (e) { setError(errorText(e)); }
    setBusy(false);
  }
  async function doSettle() {
    setBusy(true); setError(''); setMsg('');
    try {
      const returns = given.map((g) => ({ product_id: g.product_id, qty: Number(retQty[g.product_id] || 0) }));
      const s = await api.tripSettle(openTrip.id, returns, Number(cash || 0), Number(upi || 0), Number(credit || 0), creditDetails, note);
      setRetQty({}); setCash(''); setUpi(''); setCredit(''); setCreditDetails(''); setNote('');
      const d = Number(s.difference);
      setMsg(`${t('settled')}: ${sm.name} · ${t('difference')} ${money(d)} (${d < 0 ? t('short') : d > 0 ? t('excess') : t('matched')})`);
      await load();
    } catch (e) { setError(errorText(e)); }
    setBusy(false);
  }

  return (
    <div>
      <section className="panel">
        <label>{t('chooseSalesman')}
          <select value={sid} onChange={(e) => { setSid(e.target.value); setMsg(''); setRetQty({}); setLoadQty({}); }}>
            <option value="">{salesmen.length ? t('selectSalesman') : t('noSalesmen')}</option>
            {salesmen.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </label>
        {sm && <div className="muted small">{t('rateUsed')}: {typeLabel(sm.rate_type)}</div>}
        {msg && <div className="success">✔ {msg}</div>}
        {error && <p className="error">{error}</p>}
      </section>

      {sm && (
        <section className="panel">
          <h2>☀️ {t('morningLoad')}</h2>
          <div className="load-grid">
            {cat.products.map((p) => (
              <label key={p.id} className="load-cell">
                <span>{p.name} <b>{p.pack_size}</b></span>
                <input inputMode="decimal" placeholder="0" value={loadQty[p.id] || ''}
                       onChange={(e) => setLoadQty({ ...loadQty, [p.id]: e.target.value.replace(/[^0-9.]/g, '') })} />
              </label>
            ))}
          </div>
          <button className="btn primary big" disabled={busy || !Object.values(loadQty).some((v) => Number(v) > 0)} onClick={doLoad}>{t('loadGoods')}</button>
        </section>
      )}

      {sm && openTrip && (
        <section className="panel">
          <h2>🌙 {t('eveningHisab')}</h2>
          <table className="stock-table">
            <thead><tr><th>{t('product')}</th><th>{t('loaded')}</th><th>{t('returned')}</th><th>{t('sold')}</th><th>{t('value')}</th></tr></thead>
            <tbody>
              {given.map((g) => {
                const sold = g.qty - Number(retQty[g.product_id] || 0);
                const r = rateOf(g.product_id);
                return (
                  <tr key={g.product_id}>
                    <td>{prodName(g.product_id)}</td>
                    <td className="num">{qtyText(g.qty)}</td>
                    <td><input className="qty" inputMode="decimal" placeholder="0" value={retQty[g.product_id] || ''}
                               onChange={(e) => setRetQty({ ...retQty, [g.product_id]: e.target.value.replace(/[^0-9.]/g, '') })} /></td>
                    <td className={'num' + (sold < 0 ? ' low' : '')}>{qtyText(sold)}</td>
                    <td className="num">{r != null ? money(Math.max(sold, 0) * r) : t('noRate')}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="sum-row bold"><span>{t('expectedMoney')}</span><span>{money(expected)}</span></div>
          <div className="pay-grid">
            <label>{t('CASH')}<input inputMode="decimal" value={cash} onChange={(e) => setCash(e.target.value.replace(/[^0-9.]/g, ''))} /></label>
            <label>{t('UPI')}<input inputMode="decimal" value={upi} onChange={(e) => setUpi(e.target.value.replace(/[^0-9.]/g, ''))} /></label>
            <label>{t('creditGiven')}<input inputMode="decimal" value={credit} onChange={(e) => setCredit(e.target.value.replace(/[^0-9.]/g, ''))} /></label>
          </div>
          {Number(credit) > 0 && <input placeholder={t('creditDetails')} value={creditDetails} onChange={(e) => setCreditDetails(e.target.value)} />}
          <input placeholder={t('note')} value={note} onChange={(e) => setNote(e.target.value)} />
          <div className={'diff ' + (diff < 0 ? 'bad' : diff > 0 ? 'warn' : 'good')}>
            {t('difference')}: {money(diff)} ({diff < 0 ? t('short') : diff > 0 ? t('excess') : t('matched')})
          </div>
          <button className="btn primary big" disabled={busy} onClick={doSettle}>{t('settle')}</button>
        </section>
      )}

      {trips.length > 0 && (
        <section className="panel">
          <div className="label">{t('todaysTrips')}</div>
          <table className="stock-table">
            <tbody>
              {trips.map((tr) => {
                const s = salesmen.find((x) => x.id === tr.salesman_id);
                const st = tr.settlement;
                return (
                  <tr key={tr.id} className={st ? (Number(st.difference) < 0 ? 'bad' : 'good') : ''}>
                    <td>{s ? s.name : '#' + tr.salesman_id}</td>
                    <td className="small">{st ? `${t('settled')} ${timeIST(st.settled_at)}` : '⏳'}</td>
                    <td className="num">{st ? money(st.expected_value) : ''}</td>
                    <td className="num">{st ? money(st.difference) : ''}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}
    </div>
  );
}
