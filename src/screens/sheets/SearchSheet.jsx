import { useEffect, useRef, useState } from 'react';
import * as api from '@api';
import Sheet from '../../Sheet.jsx';
import Icon from '../../icons.jsx';
import { Empty } from '../../feel.jsx';
import { errorText } from '../../i18n.js';
import { money } from '../../util.js';
import { typeLabel } from '../../types.js';
import { openBill, openCustomer } from '../../open.js';

// One search box: bills, customers, products
export default function SearchSheet({ onClose }) {
  const [q, setQ] = useState('');
  const [r, setR] = useState(null);
  const [error, setError] = useState('');
  const box = useRef(null);
  const seq = useRef(0);
  useEffect(() => { setTimeout(() => box.current && box.current.focus(), 250); }, []);
  useEffect(() => {
    const text = q.trim();
    if (text.length < 2) { setR(null); return undefined; }
    const my = ++seq.current;
    const tm = setTimeout(async () => {
      try { const res = await api.searchAll(text); if (my === seq.current) { setR(res); setError(''); } }
      catch (e) { if (my === seq.current) setError(errorText(e)); }
    }, 250);
    return () => clearTimeout(tm);
  }, [q]);
  const none = r && !r.bills.length && !r.customers.length && !r.products.length;
  return (
    <Sheet title="Search" onClose={onClose} tall>
      <label className="search-box">
        <Icon name="search" size={20} />
        <input ref={box} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Bill no., customer, phone or product" aria-label="Search" enterKeyHint="search" />
        {q && <button className="icon-btn" onClick={() => setQ('')} aria-label="Clear"><Icon name="close" size={18} /></button>}
      </label>
      {error && <p className="error">{error}</p>}
      {!r && !error && <Empty icon="search" title="Find anything" text="Type at least 2 letters." />}
      {none && <Empty icon="search" title="No matches" text={`Nothing found for “${q.trim()}”.`} />}
      {r && r.customers.length > 0 && (
        <section className="search-sec"><div className="label">Customers</div>
          {r.customers.map((c) => (
            <button key={c.id} className="list-row" onClick={() => openCustomer(c.id)}>
              <span><b>{c.name}</b><span className="muted small"> · {typeLabel(c.customer_type)}{c.phone ? ' · ' + c.phone : ''}</span></span><Icon name="chevron" size={18} />
            </button>))}
        </section>)}
      {r && r.bills.length > 0 && (
        <section className="search-sec"><div className="label">Bills</div>
          {r.bills.map((b) => (
            <button key={b.id} className="list-row" onClick={() => openBill(b.id)}>
              <span><b>{b.bill_no}</b><span className="muted small"> · {b.customer_name} · {b.bill_date}{b.status === 'CANCELLED' ? ' · cancelled' : ''}</span></span><b>{money(b.total)}</b>
            </button>))}
        </section>)}
      {r && r.products.length > 0 && (
        <section className="search-sec"><div className="label">Products</div>
          {r.products.map((p) => (
            <div key={p.id} className="list-row static">
              <span><b>{p.name} {p.pack_size}</b>{p.barcode && <span className="muted small"> · {p.barcode}</span>}</span>{p.active === false && <span className="muted small">inactive</span>}
            </div>))}
        </section>)}
    </Sheet>
  );
}
