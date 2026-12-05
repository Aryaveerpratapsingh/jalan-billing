import { useEffect, useRef, useState } from 'react';
import Icon from '../../icons.jsx';
import { elementToFile, sharePicture } from '../../share.js';
import { haptic } from '../../feel.jsx';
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
  const [sharing, setSharing] = useState(false);
  const pic = useRef(null);
  async function share() {
    setSharing(true); setError(''); haptic();
    try {
      const file = await elementToFile(pic.current, `Bill-${b.bill_no.replace(/\//g, '-')}.png`);
      await sharePicture(file, `Jalan Flour Mills · Bill ${b.bill_no} · ${money(b.total)}`, 'Bill ' + b.bill_no);
    } catch (e) { setError(errorText(e)); }
    setSharing(false);
  }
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
            <button className="btn small primary share-btn" disabled={sharing} onClick={share}><Icon name="share" size={16} /> {sharing ? '…' : 'Share'}</button>
          </div>
          <div ref={pic} className="share-pic"><Receipt bill={b} items={b.items || []} productName={productName} /></div>
          {b.status === 'CANCELLED' && b.cancel_reason && <p className="muted">Reason: {b.cancel_reason}</p>}
          {Number(b.discount) > 0 && b.discount_reason && <p className="muted">Discount: {b.discount_reason}</p>}
        </>
      )}
    </Sheet>
  );
}
