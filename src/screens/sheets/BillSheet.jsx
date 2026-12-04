import { useEffect, useState } from 'react';
import * as api from '@api';
import Sheet from '../../Sheet.jsx';
import Receipt from '../Receipt.jsx';
import { Skeleton } from '../../feel.jsx';
import { errorText } from '../../i18n.js';
import { money } from '../../util.js';
import { openCustomer } from '../../open.js';

let productCache = null;
async function products() {
  if (!productCache) productCache = await api.listProducts();
  return productCache;
}

// One bill, opened from search, a customer page or the activity list
export default function BillSheet({ id, onClose }) {
  const [b, setB] = useState(null);
  const [prods, setProds] = useState([]);
  const [error, setError] = useState('');
  useEffect(() => {
    (async () => {
      try { const [bill, ps] = await Promise.all([api.getBill(id), products().catch(() => [])]); setProds(ps); setB(bill); }
      catch (e) { setError(errorText(e)); }
    })();
  }, [id]);
  const productName = (pid) => { const p = prods.find((x) => x.id === pid); return p ? `${p.name} ${p.pack_size}` : '#' + pid; };
  return (
    <Sheet title={b ? 'Bill ' + b.bill_no : 'Bill'} onClose={onClose} tall>
      {error && <p className="error">{error}</p>}
      {!b && !error && <Skeleton lines={3} />}
      {b && (
        <>
          <div className="bill-sheet-top">
            <span className={'status-pill ' + (b.status === 'CANCELLED' ? 'bad' : 'ok')}>{b.status === 'CANCELLED' ? 'Cancelled' : 'Active'}</span>
            <b>{money(b.total)}</b>
            {b.customer_id && <button className="btn small" onClick={() => openCustomer(b.customer_id)}>Customer page</button>}
          </div>
          <Receipt bill={b} items={b.items || []} productName={productName} />
          {b.status === 'CANCELLED' && b.cancel_reason && <p className="muted">Reason: {b.cancel_reason}</p>}
          {Number(b.discount) > 0 && b.discount_reason && <p className="muted">Discount: {b.discount_reason}</p>}
        </>
      )}
    </Sheet>
  );
}
