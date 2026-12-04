import { useEffect, useState } from 'react';
import * as api from '@api';
import { t, errorText } from '../i18n.js';
import { money, todayIST, timeIST } from '../util.js';

const en = (k) => t(k).split(' / ')[0];
const hi = (k) => t(k).split(' / ')[1] || '';
const dayLabel = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'Asia/Kolkata' });

// Owner home: how today is going, at one glance
export default function Home({ active, goTo }) {
  const [date, setDate] = useState(todayIST());
  const [d, setD] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function load(dt) {
    setBusy(true); setError('');
    try { setD(await api.dashboard(dt || date)); } catch (e) { setError(errorText(e)); }
    setBusy(false);
  }
  useEffect(() => { if (active) load(date); }, [active, date]);

  if (!d) return <div className="panel muted">{error || t('loading')}</div>;
  const s = d.sales || {};
  const max = Math.max(1, ...(d.week || []).map((w) => Number(w.total)));
  const todo = [
    [d.pending_accounts, 'pendingAccountsN', 'manageTab'],
    [d.pending_devices, 'pendingDevicesN', 'manageTab'],
    [d.open_problems, 'problemsN', 'manageTab'],
    [d.credit_due && d.credit_due.over_limit, 'overLimitN', 'creditTab'],
    [d.low_stock, 'lowStockN', 'stockTab'],
    [d.salesmen_out, 'salesmenOutN', null],
  ].filter(([n]) => Number(n) > 0);
  const share = (n) => (Number(s.total) > 0 ? Math.round((Number(n) / Number(s.total)) * 100) : 0);

  return (
    <div className="home">
      <div className="home-head">
        <label className="date-chip" title="Choose a date">
          📅 {date === todayIST() ? 'Today' : new Date(date + 'T12:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })} ▾
          <input type="date" value={date} max={todayIST()} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Choose a date" />
        </label>
        <button className="btn small" disabled={busy} onClick={() => load()}>{busy ? '…' : '↻'} {t('refresh')}</button>
      </div>
      {error && <p className="error">{error}</p>}

      {/* Big number */}
      <section className="hero-card">
        <div className="hero-label">{date === todayIST() ? t('todaySales') : `${t('salesOn')} ${date}`}</div>
        <div className="hero-amount">{money(s.total)}</div>
        <div className="hero-sub">{s.bills} {t('billsCount')}{Number(s.discount) > 0 ? ` · ${en('discountLbl')} ${money(s.discount)}` : ''}</div>
        <div className="mode-bar" aria-hidden="true">
          <span className="m-cash" style={{ width: share(s.cash) + '%' }} />
          <span className="m-upi" style={{ width: share(s.upi) + '%' }} />
          <span className="m-credit" style={{ width: share(s.credit) + '%' }} />
        </div>
        <div className="mode-legend">
          <span><i className="m-cash" />{t('cashLbl')} {money(s.cash)}</span>
          <span><i className="m-upi" />{t('upiLbl')} {money(s.upi)}</span>
          <span><i className="m-credit" />{t('creditLbl')} {money(s.credit)}</span>
        </div>
      </section>

      <div className="kpi-grid">
        <div className="kpi"><div className="kpi-l">{t('receivedLbl')}</div><div className="kpi-v">{money(d.received)}</div></div>
        <div className="kpi"><div className="kpi-l">{t('returnsLbl')}</div><div className="kpi-v">{money(d.returns)}</div></div>
        <div className="kpi"><div className="kpi-l">{t('creditDue')}</div><div className="kpi-v">{money(d.credit_due ? d.credit_due.total : 0)}</div>
          {d.credit_due && Number(d.credit_due.over_90) > 0 && <div className="kpi-warn">{money(d.credit_due.over_90)} {en('over90days')}</div>}</div>
        <div className="kpi"><div className="kpi-l">{t('cancelledLbl')}</div><div className={'kpi-v' + (s.cancelled ? ' warn' : '')}>{s.cancelled || 0}</div>
          {Number(s.offline) > 0 && <div className="kpi-note">📴 {s.offline} {en('offlineLbl')}</div>}</div>
      </div>

      {/* Day close */}
      <section className="panel">
        <div className="label">🔒 {t('dayCloseLbl')}</div>
        {d.closing ? (
          <div className="close-row">
            <span>{en('expectedLbl')} <b>{money(d.closing.expected)}</b></span>
            <span>{en('countedLbl')} <b>{money(d.closing.counted)}</b></span>
            <span className={Number(d.closing.difference) < 0 ? 'neg' : Number(d.closing.difference) > 0 ? 'pos' : ''}>
              {en('differenceLbl')} <b>{Number(d.closing.difference) > 0 ? '+' : ''}{money(d.closing.difference)}</b></span>
            <span className="muted small">{timeIST(d.closing.at)}</span>
          </div>
        ) : <div className="muted">{t('notClosedYet')}</div>}
      </section>

      {/* Needs attention */}
      <section className="panel">
        <div className="label">⚡ {t('needsYou')}</div>
        {todo.length === 0 && <div className="all-clear">✅ {t('allClear')}</div>}
        {todo.map(([n, k, tab]) => (
          <button key={k} className="todo-row" onClick={() => tab && goTo && goTo(tab)} disabled={!tab}>
            <span className="todo-n">{n}</span><span>{en(k)}{hi(k) && <span className="muted small"> · {hi(k)}</span>}</span>
            {tab && <span className="todo-go">›</span>}
          </button>
        ))}
      </section>

      {/* 7-day trend */}
      <section className="panel">
        <div className="label">📈 {t('last7')}</div>
        <div className="bars">
          {(d.week || []).map((w, i) => (
            <div key={w.date} className={'bar-col' + (w.date === d.date ? ' on' : '')} title={`${w.date}: ${money(w.total)}`}>
              <div className="bar-val">{Number(w.total) > 0 ? money(Math.round(Number(w.total))) : ''}</div>
              <div className="bar" style={{ height: Math.max(2, (Number(w.total) / max) * 100) + '%', animationDelay: i * 60 + 'ms' }} />
              <div className="bar-day">{dayLabel(w.date)}</div>
            </div>
          ))}
        </div>
      </section>

      {/* Top products */}
      {(d.top_products || []).length > 0 && (
        <section className="panel">
          <div className="label">🏆 {t('topToday')}</div>
          {(d.top_products || []).map((p, i) => (
            <div key={p.name} className="top-row">
              <span className="top-rank">{i + 1}</span><span className="top-name">{p.name}</span>
              <span className="muted">×{Number(p.qty)}</span><b>{money(p.amount)}</b>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
