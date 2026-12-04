import { useEffect, useState } from 'react';
import * as api from '@api';
import Sheet from '../../Sheet.jsx';
import Icon from '../../icons.jsx';
import { Skeleton, haptic } from '../../feel.jsx';
import { errorText } from '../../i18n.js';
import { money } from '../../util.js';
import { typeLabel } from '../../types.js';
import { openBill, telLink, waLink } from '../../open.js';
import { short } from '../Home.jsx';

const fmtDate = (d) => (d ? new Date(d + 'T12:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—');

// A customer's page: contact, what they buy, what they owe
export default function CustomerSheet({ id, onClose }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => { (async () => { try { setD(await api.customerProfile(id)); } catch (e) { setError(errorText(e)); } })(); }, [id]);
  const c = d && d.customer;
  const due = d && d.ledger ? Number(d.ledger.balance || 0) : 0;
  const maxM = d ? Math.max(1, ...(d.monthly || []).map((m) => Number(m.total))) : 1;
  const waText = c && due > 0 ? `Namaste ${c.name} ji, Jalan Flour Mills se. Aapka baaki ${money(due)} hai. Dhanyavaad.` : '';
  return (
    <Sheet title={c ? c.name : 'Customer'} onClose={onClose} tall>
      {error && <p className="error">{error}</p>}
      {!d && !error && <Skeleton hero lines={2} />}
      {d && (
        <div className="cust">
          <div className="cust-head">
            <div className="cust-avatar">{c.name.slice(0, 1).toUpperCase()}</div>
            <div>
              <div className="cust-type">{typeLabel(c.customer_type)}{c.active === false ? ' · inactive' : ''}</div>
              <div className="muted small">{c.phone || 'No phone saved'}</div>
            </div>
          </div>
          {c.phone && (
            <div className="cust-actions">
              <a className="btn" href={telLink(c.phone)} onClick={() => haptic()}><Icon name="phone" size={18} /> Call</a>
              <a className="btn wa" href={waLink(c.phone, waText)} target="_blank" rel="noopener noreferrer" onClick={() => haptic()}><Icon name="chat" size={18} /> WhatsApp</a>
            </div>
          )}
          <div className="kpi-grid">
            <div className="kpi"><div className="kpi-l">Total bought</div><div className="kpi-v">{money(d.stats.total)}</div></div>
            <div className="kpi"><div className="kpi-l">Bills</div><div className="kpi-v">{d.stats.bills}</div></div>
            <div className="kpi"><div className="kpi-l">Average bill</div><div className="kpi-v">{money(d.stats.avg)}</div></div>
            <div className="kpi"><div className="kpi-l">Credit due</div><div className={'kpi-v' + (due > 0 ? ' warn' : '')}>{money(due)}</div>
              {due > 0 && d.ledger.oldest_due_date && <div className="kpi-note">since {fmtDate(d.ledger.oldest_due_date)}</div>}</div>
          </div>
          <div className="muted small cust-dates">First bill {fmtDate(d.stats.first)} · Last bill {fmtDate(d.stats.last)}</div>

          <section className="panel">
            <div className="label">Last 6 months</div>
            <div className="bars short">
              {(d.monthly || []).map((m, i) => (
                <div key={m.month + i} className="bar-col">
                  <div className="bar-val">{Number(m.total) > 0 ? short(m.total) : ''}</div>
                  <div className="bar" style={{ height: Math.max(2, (Number(m.total) / maxM) * 100) + '%' }} />
                  <div className="bar-day">{m.month}</div>
                </div>
              ))}
            </div>
          </section>

          {(d.top_products || []).length > 0 && (
            <section className="panel">
              <div className="label">Buys most</div>
              {d.top_products.map((p, i) => (
                <div key={p.name} className="top-row"><span className="top-rank">{i + 1}</span><span className="top-name">{p.name}</span>
                  <span className="muted">×{Number(p.qty)}</span><b>{money(p.amount)}</b></div>
              ))}
            </section>
          )}

          <section className="panel">
            <div className="label">Recent bills</div>
            {(d.recent || []).length === 0 && <div className="muted">No bills yet</div>}
            {(d.recent || []).map((b) => (
              <button key={b.bill_no} className="list-row" onClick={() => b.id && openBill(b.id)} disabled={!b.id}>
                <span><b>{b.bill_no}</b><span className="muted small"> · {fmtDate(b.date)} · {b.mode}</span></span><b>{money(b.total)}</b>
              </button>
            ))}
          </section>
        </div>
      )}
    </Sheet>
  );
}
