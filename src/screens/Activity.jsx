import { useEffect, useState } from 'react';
import * as api from '@api';
import { errorText } from '../i18n.js';
import { Skeleton, Empty, haptic } from '../feel.jsx';
import { ActivityRow } from './sheets/ActivitySheet.jsx';

// Jalan App → Activity: everything every login did, newest first. Filter by person and by type.
export const GROUPS = [
  ['all', 'All', null],
  ['bills', 'Bills', ['BILL', 'CANCEL', 'RETURN']],
  ['stock', 'Stock', ['STOCK_IN', 'DAMAGE', 'CORRECTION']],
  ['money', 'Cash & day close', ['PAYMENT', 'EXPENSE', 'EXPENSE_CANCEL', 'DAY_CLOSE', 'HISAB']],
  ['changes', 'Rates & settings', ['RATE', 'PRODUCT', 'ACCOUNT']],
  ['app', 'Logins & problems', ['CHECKIN', 'PROBLEM']],
];
const PAGE = 40;
const dayLabel = (at) => {
  const d = new Date(at).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const yest = new Date(Date.now() - 864e5).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  if (d === today) return 'Today';
  if (d === yest) return 'Yesterday';
  return new Date(at).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'Asia/Kolkata' });
};

export default function Activity({ active }) {
  const [people, setPeople] = useState([]);
  const [who, setWho] = useState('');
  const [group, setGroup] = useState('all');
  const [rows, setRows] = useState(null);
  const [more, setMore] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const kinds = (GROUPS.find((g) => g[0] === group) || [])[2];

  async function load(before) {
    setBusy(true); setError('');
    try {
      const r = await api.activityLog(PAGE, before, who || null, kinds);
      setRows((old) => (before ? [...(old || []), ...r] : r)); setMore(r.length === PAGE);
    } catch (e) { setError(errorText(e)); }
    setBusy(false);
  }
  useEffect(() => { if (active) api.activityPeople().then(setPeople).catch(() => {}); }, [active]);
  useEffect(() => { if (active) { setRows(null); load(); } }, [active, who, group]);

  let lastDay = '';
  return (
    <div className="activity-screen">
      <section className="panel act-filters">
        <label className="act-who">Person
          <select value={who} onChange={(e) => { haptic(); setWho(e.target.value); }} aria-label="Person">
            <option value="">Everyone</option>
            {people.map((p) => <option key={p.id} value={p.id}>{p.name}{p.role_name ? ' · ' + p.role_name : ''}</option>)}
          </select>
        </label>
        <div className="chips act-groups" role="tablist" aria-label="Type">
          {GROUPS.map(([k, label]) => (
            <button key={k} role="tab" aria-selected={group === k} className={'chip' + (group === k ? ' on' : '')} onClick={() => { haptic(); setGroup(k); }}>{label}</button>
          ))}
        </div>
      </section>
      {error && <p className="error">{error}</p>}
      {!rows && !error && <section className="panel"><Skeleton lines={6} /></section>}
      {rows && rows.length === 0 && <section className="panel"><Empty icon="pulse" title="Nothing here yet" text="Try Everyone or All to see more." /></section>}
      {rows && rows.length > 0 && (
        <section className="panel">
          <div className="act-list">
            {rows.map((x, i) => {
              const d = dayLabel(x.at); const head = d !== lastDay; lastDay = d;
              return (
                <div key={x.kind + x.at + i}>
                  {head && <div className="act-day">{d}</div>}
                  <ActivityRow x={x} />
                </div>
              );
            })}
          </div>
          {more && <button className="btn wide" disabled={busy} onClick={() => load(rows[rows.length - 1].at)}>{busy ? 'Loading…' : 'Load more'}</button>}
        </section>
      )}
    </div>
  );
}
