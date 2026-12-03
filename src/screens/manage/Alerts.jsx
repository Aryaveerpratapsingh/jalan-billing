import { useEffect, useState } from 'react';
import * as api from '@api';
import { t, errorText } from '../../i18n.js';
import { money, dateIST, timeIST } from '../../util.js';
import { typeLabel } from '../../types.js';

const ORDER = ['PROBLEM_REPORT', 'CASH_SHORT', 'SALESMAN_SHORT', 'CREDIT_OVER_LIMIT', 'OVERDUE_90', 'CANCELLED_BILL', 'BIG_DISCOUNT',
  'RETURN', 'DAMAGE', 'LATE_SYNC', 'PENDING_CUSTOMER', 'LOW_STOCK'];

// Everything the owner should look at, in one list
export default function Alerts({ active }) {
  const [alerts, setAlerts] = useState(null);
  const [problems, setProblems] = useState([]);
  const [error, setError] = useState('');

  async function load() {
    setError('');
    try {
      const [a, p] = await Promise.all([api.listAlerts(), api.listProblems()]);
      setAlerts(a);
      setProblems(p.filter((x) => x.status === 'OPEN'));
    } catch (e) { setError(errorText(e)); }
  }
  useEffect(() => { if (active) load(); }, [active]);

  async function fixed(id) {
    try { await api.markProblemFixed(id); await load(); } catch (e) { setError(errorText(e)); }
  }

  if (!alerts) return <div className="panel muted">{error || t('loading')}</div>;
  const groups = ORDER.map((k) => [k, alerts.filter((a) => a.kind === k && k !== 'PROBLEM_REPORT')]).filter(([, list]) => list.length);

  return (
    <div>
      {error && <p className="error">{error}</p>}
      {problems.length > 0 && (
        <section className="panel alert-group bad-border">
          <div className="label">🛟 {t('alert_PROBLEM_REPORT')} ({problems.length})</div>
          {problems.map((p) => (
            <div key={p.id} className="alert-row">
              <div>
                <b>{p.message}</b>
                <div className="muted small">{p.reporter_name} · {dateIST(p.created_at)} {timeIST(p.created_at)} · {p.screen} · v{p.app_version}</div>
                {p.details && p.details.errors && p.details.errors.length > 0 && (
                  <details className="small"><summary>errors ({p.details.errors.length})</summary>
                    {p.details.errors.map((e, i) => <div key={i} className="mono">{e.at}: {e.message}</div>)}
                  </details>
                )}
              </div>
              <button className="btn small" onClick={() => fixed(p.id)}>{t('markFixed')}</button>
            </div>
          ))}
        </section>
      )}
      {groups.length === 0 && problems.length === 0 && <div className="panel success">✔ {t('noAlerts')}</div>}
      {groups.map(([k, list]) => (
        <section key={k} className="panel alert-group">
          <div className="label">{t('alert_' + k)} ({list.length})</div>
          {list.slice(0, 20).map((a, i) => (
            <div key={i} className="alert-row">
              <div>
                <b>{a.title}</b>
                {a.detail && <span className="muted small"> · {k === 'PENDING_CUSTOMER' ? typeLabel(a.detail) : a.detail}</span>}
                {a.at && !['LOW_STOCK', 'CREDIT_OVER_LIMIT', 'OVERDUE_90', 'PENDING_CUSTOMER'].includes(k) && (
                  <div className="muted small">{dateIST(a.at)} {timeIST(a.at)}</div>
                )}
              </div>
              {a.amount != null && <div className="num bold">{k === 'LOW_STOCK' || k === 'DAMAGE' ? a.amount : money(a.amount)}</div>}
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}
