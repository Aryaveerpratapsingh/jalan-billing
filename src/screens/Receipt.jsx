import { t, customerLabel } from '../i18n.js';
import { money, dateIST, timeIST, qtyText } from '../util.js';
import { SHOP } from '../config.js';
import { LOGO } from '../brand.js';
import { typeLabel } from '../types.js';
import { byRate, pctText } from '../gst.js';

// The printed bill. On paper only this part prints (see styles.css).
export default function Receipt({ bill, items, productName }) {
  const discount = Number(bill.discount || 0);
  const subtotal = bill.subtotal != null ? Number(bill.subtotal) : Number(bill.total) + discount;
  const withGst = bill.gst_mode === 'ADD' || bill.gst_mode === 'INCL';
  const rates = withGst ? byRate(items) : [];
  const roundOff = Number(bill.round_off || 0);
  return (
    <div className="receipt">
      <div className="r-center"><img src={LOGO} alt="Jalan" className="r-logo" /></div>
      <div className="r-center r-bold">{SHOP.name} / {SHOP.nameHi}</div>
      <div className="r-center r-small">{SHOP.address}</div>
      <div className="r-center r-small">{t('phone')}: {SHOP.phone}</div>
      <hr />
      {bill.provisional && <div className="r-center r-bold r-prov">{t('provisional')}</div>}
      <div className="r-row"><span>{t('billNo')}</span><span className="r-bold">{bill.bill_no}</span></div>
      <div className="r-row"><span>{t('dateTime')}</span><span className="r-right">{dateIST(bill.bill_time)} {timeIST(bill.bill_time)}</span></div>
      <div className="r-row"><span>{t('customer')}</span><span className="r-bold r-right">{customerLabel(bill.customer_name)}</span></div>
      <div className="r-row"><span>{t('customerType')}</span><span className="r-right">{typeLabel(bill.customer_type)}</span></div>
      {bill.billed_by_name && (
        <div className="r-row"><span>{t('billedBy')}</span><span className="r-right">{bill.billed_by_name}</span></div>
      )}
      <hr />
      <table className="r-items">
        <thead>
          <tr><th>{t('product')}</th><th>{t('qty')}</th><th>{t('rate')}</th>{withGst && <th>GST</th>}<th>{t('amount')}</th></tr>
        </thead>
        <tbody>
          {items.map((it, i) => (
            <tr key={i}>
              <td>{productName(it.product_id)}</td>
              <td className="num">{qtyText(it.qty)}</td>
              <td className="num">{it.is_free ? '' : money(it.rate)}</td>
              {withGst && <td className="num">{it.is_free ? '' : pctText(it.gst_rate || 0)}</td>}
              <td className="num">{it.is_free ? t('free') : money(it.amount)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <hr />
      {(discount > 0 || withGst || roundOff !== 0) && <div className="r-row"><span>{t('subtotal')}</span><span>{money(subtotal)}</span></div>}
      {discount > 0 && <div className="r-row"><span>{t('discount')}</span><span>− {money(discount)}</span></div>}
      {withGst && (
        <>
          <div className="r-row"><span>{t('taxableValue')}</span><span>{money(bill.taxable)}</span></div>
          {rates.map((r) => (
            <div key={r.rate}>
              <div className="r-row r-small"><span>CGST {pctText(r.rate / 2)} on {money(r.taxable)}</span><span>{money(Math.round(r.gst * 50) / 100)}</span></div>
              <div className="r-row r-small"><span>SGST {pctText(r.rate / 2)} on {money(r.taxable)}</span><span>{money(r.gst - Math.round(r.gst * 50) / 100)}</span></div>
            </div>
          ))}
          <div className="r-row"><span>{bill.gst_mode === 'INCL' ? t('gstIncludedShort') : t('totalGst')}</span><span>{money(bill.gst_amount)}</span></div>
        </>
      )}
      {roundOff !== 0 && <div className="r-row"><span>{t('roundOff')}</span><span>{roundOff > 0 ? '+' : '−'} {money(Math.abs(roundOff))}</span></div>}
      <div className="r-row r-total"><span>{t('total')}</span><span>{money(bill.total)}</span></div>
      <div className="r-row"><span>{t('payment')}</span><span>{t(bill.payment_mode)}</span></div>
      {bill.status === 'CANCELLED' && (
        <div className="r-center r-bold r-cancel">{t('CANCELLED')}</div>
      )}
      <hr />
      <div className="r-center r-small">{t('thankYou')}</div>
      <div className="r-center r-small r-tag">{SHOP.tagline}</div>
    </div>
  );
}
