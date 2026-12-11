import { useCallback, useEffect, useRef, useState } from 'react';
import * as api from '@api';
import { t, errorText } from '../i18n.js';
import { money, todayIST, timeIST } from '../util.js';
import Icon from '../icons.jsx';
import Sheet from '../Sheet.jsx';
import { Skeleton, usePullToRefresh, haptic } from '../feel.jsx';
import ActivitySheet, { ActivityRow } from './sheets/ActivitySheet.jsx';
import { IS_ADMIN } from '../appmode.js';
import { createPortal } from 'react-dom';
import { elementToFile, sharePicture } from '../share.js';
import { LOGO } from '../brand.js';

const en = (k) => t(k).split(' / ')[0];
const hi = (k) => t(k).split(' / ')[1] || '';
const dayName = (d) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-IN', { weekday: 'short', timeZone: 'UTC' });
const short = (n) => { n = Number(n) || 0; return n >= 1e7 ? '₹' + (n / 1e7).toFixed(1) + 'Cr' : n >= 1e5 ? '₹' + (n / 1e5).toFixed(1) + 'L' : n >= 1e3 ? '₹' + (n / 1e3).toFixed(1) + 'k' : '₹' + Math.round(n); };

// The cards on Home, in their default order. People can hide or reorder them.
export const CARDS = [
  ['kpis', 'Money in & credit'],
  ['target', 'Monthly target'],
  ['products', 'Sales by product (day / month)'],
  ['attention', 'Needs you'],
  ['activity', 'Latest activity'],
  ['trend', '30-day trend'],
  ['mix', 'What sells (30 days)'],
  ['close', 'Day close'],
  ['expenses', 'Cash expenses (day / month)'],
  ['top', 'Top products today'],
];
function layoutFrom(prefs) {
  const saved = (prefs && Array.isArray(prefs.home_cards)) ? prefs.home_cards.filter((x) => x && CARDS.some(([k]) => k === x.id)) : [];
  const rest = CARDS.filter(([k]) => !saved.some((x) => x.id === k)).map(([k]) => ({ id: k, on: true }));
  return [...saved.map((x) => ({ id: x.id, on: x.on !== false })), ...rest];
}

function Change({ now, then, label }) {
  if (!(Number(then) > 0)) return null;
  const pct = Math.round(((Number(now) - Number(then)) / Number(then)) * 100);
  const cls = pct > 0 ? 'up' : pct < 0 ? 'down' : 'flat';
  return <span className={'chg ' + cls}>{pct > 0 ? '↑' : pct < 0 ? '↓' : '='}{Math.abs(pct)}% <span className="chg-l">vs {label}</span></span>;
}

function Ring({ value, max, size = 112 }) {
  const r = (size - 14) / 2; const c = 2 * Math.PI * r;
  const p = max > 0 ? Math.min(1, value / max) : 0;
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="ring" aria-hidden="true">
      <circle cx={size / 2} cy={size / 2} r={r} className="ring-bg" strokeWidth="12" fill="none" />
      <circle cx={size / 2} cy={size / 2} r={r} className="ring-fg" strokeWidth="12" fill="none" strokeLinecap="round"
              strokeDasharray={c} strokeDashoffset={c * (1 - p)} transform={`rotate(-90 ${size / 2} ${size / 2})`} />
      <text x="50%" y="50%" dominantBaseline="central" textAnchor="middle" className="ring-txt">{Math.round(p * 100)}%</text>
    </svg>
  );
}

function Trend({ rows }) {
  const w = 320; const h = 90;
  const vals = rows.map((x) => Number(x.total));
  const max = Math.max(1, ...vals);
  const pts = vals.map((v, i) => [(i / Math.max(1, vals.length - 1)) * w, h - 6 - (v / max) * (h - 14)]);
  const line = pts.map((p, i) => (i ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1)).join(' ');
  const total = vals.reduce((a, b) => a + b, 0);
  const best = rows[vals.indexOf(Math.max(...vals))];
  return (
    <>
      <svg viewBox={`0 0 ${w} ${h}`} className="trend" preserveAspectRatio="none" aria-label="Sales over the last 30 days">
        <defs><linearGradient id="tg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="currentColor" stopOpacity=".28" /><stop offset="1" stopColor="currentColor" stopOpacity="0" /></linearGradient></defs>
        <path d={line + ` L${w} ${h} L0 ${h} Z`} fill="url(#tg)" />
        <path d={line} fill="none" stroke="currentColor" strokeWidth="2.2" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="trend-foot">
        <span>30 days <b>{money(Math.round(total))}</b></span>
        <span>Avg/day <b>{short(total / Math.max(1, vals.length))}</b></span>
        {best && Number(best.total) > 0 && <span>Best <b>{dayName(best.date)} {best.date.slice(8)}</b></span>}
      </div>
    </>
  );
}

const NICE = { lalghora: 'Lal Ghora', besan: 'Besan', sattu: 'Sattu', flour: 'Flour', mix: 'Ready mixes' };
const nice = (n) => NICE[n] || (n && n === n.toLowerCase() ? n.charAt(0).toUpperCase() + n.slice(1) : n);
const MIX_COLORS = ['var(--accent)', '#e2a400', '#2f9e6b', '#d0564b', '#7a5cc7', '#8a8fa3'];
function Mix({ rows }) {
  const total = rows.reduce((a, x) => a + Number(x.amount), 0) || 1;
  return (
    <>
      <div className="mix-bar">{rows.map((x, i) => <span key={x.name} style={{ width: (Number(x.amount) / total) * 100 + '%', background: MIX_COLORS[i % MIX_COLORS.length] }} />)}</div>
      <div className="mix-legend">
        {rows.map((x, i) => (
          <div key={x.name} className="mix-row"><i style={{ background: MIX_COLORS[i % MIX_COLORS.length] }} /><span className="mix-name">{nice(x.name)}</span>
            <span className="muted">{Math.round((Number(x.amount) / total) * 100)}%</span><b>{short(x.amount)}</b></div>
        ))}
      </div>
    </>
  );
}

function Customize({ layout, onSave, onClose }) {
  const [rows, setRows] = useState(layout);
  const move = (i, k) => { const j = i + k; if (j < 0 || j >= rows.length) return; haptic(); const n = [...rows]; [n[i], n[j]] = [n[j], n[i]]; setRows(n); };
  const flip = (i) => { haptic(); setRows(rows.map((x, j) => (j === i ? { ...x, on: !x.on } : x))); };
  return (
    <Sheet title="Customize Home" onClose={onClose}
           footer={<><button className="btn ghost" onClick={() => setRows(CARDS.map(([k]) => ({ id: k, on: true })))}>Reset</button>
                     <button className="btn primary" onClick={() => onSave(rows)}>Save</button></>}>
      <p className="muted small">Show, hide or move the cards. Today's sales always stays on top.</p>
      {rows.map((x, i) => (
        <div key={x.id} className={'cz-row' + (x.on ? '' : ' off')}>
          <button className={'switch' + (x.on ? ' on' : '')} onClick={() => flip(i)} aria-label={(x.on ? 'Hide ' : 'Show ') + CARDS.find(([k]) => k === x.id)[1]}><span /></button>
          <span className="cz-name">{CARDS.find(([k]) => k === x.id)[1]}</span>
          <button className="icon-btn" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up"><Icon name="up" size={18} /></button>
          <button className="icon-btn" disabled={i === rows.length - 1} onClick={() => move(i, 1)} aria-label="Move down"><Icon name="down" size={18} /></button>
        </div>
      ))}
    </Sheet>
  );
}

// Owner home: how today is going, at one glance
// The picture that gets shared on WhatsApp ("Share report")
// Sales by product: every product sold on the chosen day, or from the 1st of that month to that day.
// Uses the same server report as Reports (needs the "reports" permission; hidden otherwise).
// Cash taken out of the galla (salary, tea, coffee packs...): day or month, biggest heads first
const EXP_ICON = { SALARY: '👷', TEA: '☕', SUPPLIES: '🧴', TRANSPORT: '🛺', REPAIR: '🔧', OTHER: '📝' };
function ExpensesCard({ date, active, isToday }) {
  const [mode, setMode] = useState('day');
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const [all, setAll] = useState(false);
  const from = mode === 'day' ? date : date.slice(0, 8) + '01';
  useEffect(() => {
    if (!active) return undefined;
    let live = true; setErr(''); setRows(null);
    api.listExpenses(from, date)
      .then((r) => { if (live) setRows(r || []); })
      .catch((e) => { if (live) setErr(errorText(e)); });
    return () => { live = false; };
  }, [from, date, active]);
  const ok = (rows || []).filter((x) => !x.cancelled_at);
  const total = ok.reduce((a, x) => a + Number(x.amount || 0), 0);
  const byCat = {};
  ok.forEach((x) => { byCat[x.category] = (byCat[x.category] || 0) + Number(x.amount); });
  const heads = Object.entries(byCat).sort((a, b) => b[1] - a[1]);
  const monthName = new Date(date + 'T12:00:00Z').toLocaleDateString('en-IN', { month: 'long', timeZone: 'UTC' });
  const dayLbl = isToday ? 'Today' : new Date(date + 'T12:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const list = rows || [];
  const shown = all ? list : list.slice(0, 6);
  const when = (x) => (mode === 'month' ? new Date(x.exp_date + 'T12:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' }) + ' · ' : '') + timeIST(x.created_at);
  return (
    <section className="panel hexp">
      <div className="label-row">
        <span className="label">💸 Cash expenses</span>
        <div className="psales-seg" role="tablist" aria-label="Day or month">
          <button role="tab" aria-selected={mode === 'day'} className={mode === 'day' ? 'on' : ''} onClick={() => { haptic(); setMode('day'); setAll(false); }}>{dayLbl}</button>
          <button role="tab" aria-selected={mode === 'month'} className={mode === 'month' ? 'on' : ''} onClick={() => { haptic(); setMode('month'); setAll(false); }}>{monthName}</button>
        </div>
      </div>
      {err && <p className="error">{err}</p>}
      {!rows && !err && <Skeleton lines={2} />}
      {rows && (
        <>
          <div className="hexp-total">{money(total)}</div>
          <div className="muted small">Taken from the galla {mode === 'day' ? (isToday ? 'today' : 'on ' + dayLbl) : `1 ${monthName} – ${dayLbl}`} · {ok.length} {ok.length === 1 ? 'entry' : 'entries'}</div>
          {heads.length > 1 && (
            <div className="hexp-cats">{heads.map(([c, v]) => <span key={c} className="chip">{EXP_ICON[c]} {en('exp_' + c)} {money(v)}</span>)}</div>
          )}
          {list.length === 0 && <div className="muted psales-empty">No cash expenses {mode === 'day' ? 'on this day' : 'this month'}</div>}
          {shown.map((x) => (
            <div key={x.id} className={'hexp-row' + (x.cancelled_at ? ' strike' : '')}>
              <span aria-hidden="true">{EXP_ICON[x.category]}</span>
              <div className="hexp-main">
                <div>{en('exp_' + x.category)}{x.paid_to ? ' · ' + x.paid_to : ''}</div>
                <div className="muted small">{[x.note, when(x), x.created_by_name, x.cancelled_at ? 'Cancelled: ' + (x.cancel_reason || '') : ''].filter(Boolean).join(' · ')}</div>
              </div>
              <b>{money(x.amount)}</b>
            </div>
          ))}
          {list.length > 6 && <button className="link-btn" onClick={() => setAll(!all)}>{all ? 'Show less' : `Show all ${list.length}`}</button>}
        </>
      )}
    </section>
  );
}

function ProductSales({ date, active, isToday }) {
  const [mode, setMode] = useState('day');
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState('');
  const [denied, setDenied] = useState(false);
  const [all, setAll] = useState(false);
  const from = mode === 'day' ? date : date.slice(0, 8) + '01';
  useEffect(() => {
    if (!active) return undefined;
    let live = true; setErr('');
    api.salesReport(from, date)
      .then((r) => { if (live) setRows((r && r.by_product) || []); })
      .catch((e) => { if (!live) return; if (/permission|not allowed|reports/i.test(String(e && e.message))) setDenied(true); else setErr(errorText(e)); });
    return () => { live = false; };
  }, [from, date, active]);
  if (denied) return null;
  const total = (rows || []).reduce((a, r) => a + Number(r.amount || 0), 0);
  const kg = (rows || []).reduce((a, r) => a + Number(r.qty || 0), 0);
  const monthName = new Date(date + 'T12:00:00Z').toLocaleDateString('en-IN', { month: 'long', timeZone: 'UTC' });
  const dayLbl = isToday ? 'Today' : new Date(date + 'T12:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const shown = rows ? (all ? rows : rows.slice(0, 8)) : [];
  const q = (n) => { n = Number(n) || 0; return (Math.round(n * 100) / 100).toLocaleString('en-IN'); };
  return (
    <section className="panel psales">
      <div className="label-row">
        <span className="label">📦 Sales by product</span>
        <div className="psales-seg" role="tablist" aria-label="Day or month">
          <button role="tab" aria-selected={mode === 'day'} className={mode === 'day' ? 'on' : ''} onClick={() => { haptic(); setMode('day'); }}>{dayLbl}</button>
          <button role="tab" aria-selected={mode === 'month'} className={mode === 'month' ? 'on' : ''} onClick={() => { haptic(); setMode('month'); }}>{monthName}</button>
        </div>
      </div>
      <div className="muted small">{mode === 'day' ? (isToday ? 'Sold today' : 'Sold on ' + dayLbl) : `1 ${monthName} – ${dayLbl}`}</div>
      {err && <p className="error">{err}</p>}
      {!rows && !err && <Skeleton lines={3} />}
      {rows && rows.length === 0 && <div className="muted psales-empty">No sales {mode === 'day' ? 'on this day' : 'this month'} yet</div>}
      {shown.map((r) => {
        const pct = total > 0 ? Math.round((Number(r.amount) / total) * 100) : 0;
        return (
          <div key={r.name} className="psales-row">
            <div className="psales-top">
              <span className="psales-name">{r.name}</span>
              <b className="num">{money(r.amount)}</b>
            </div>
            <div className="psales-sub">
              <span>{q(r.qty)} kg{Number(r.free) > 0 ? ` + ${q(r.free)} kg free` : ''}</span>
              <span className="muted">{pct}%</span>
            </div>
            <div className="psales-bar" aria-hidden="true"><i style={{ width: pct + '%' }} /></div>
          </div>
        );
      })}
      {rows && rows.length > 8 && <button className="link-btn psales-more" onClick={() => setAll(!all)}>{all ? 'Show less' : `Show all ${rows.length} products`}</button>}
      {rows && rows.length > 0 && (
        <div className="psales-total"><span>Total · {rows.length} product{rows.length > 1 ? 's' : ''} · {q(kg)} kg</span><b className="num">{money(total)}</b></div>
      )}
    </section>
  );
}

function ReportCard({ d, date }) {
  const s = d.sales || {};
  const nice = new Date(date + 'T12:00:00Z').toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
  return (
    <div className="rcard">
      <div className="rcard-head"><img src={LOGO} alt="" /><div><b>Jalan Flour Mills</b><span>Daily sales report · {nice}</span></div></div>
      <div className="rcard-total"><span>Total sales</span><b>{money(s.total)}</b><span>{s.bills || 0} bills{Number(s.discount) > 0 ? ` · discount ${money(s.discount)}` : ''}</span></div>
      <div className="rcard-grid">
        <div><span>Cash</span><b>{money(s.cash)}</b></div><div><span>UPI</span><b>{money(s.upi)}</b></div>
        <div><span>Credit</span><b>{money(s.credit)}</b></div><div><span>Received (dues)</span><b>{money(d.received)}</b></div>
        <div><span>Returns</span><b>{money(d.returns)}</b></div><div><span>Cancelled bills</span><b>{s.cancelled || 0}</b></div>
      </div>
      <div className="rcard-close">{d.closing
        ? <>Day closed · counted {money(d.closing.counted)} · {Number(d.closing.difference) === 0 ? 'cash matched ✓' : Number(d.closing.difference) > 0 ? `over ${money(d.closing.difference)}` : `short ${money(Math.abs(d.closing.difference))}`}</>
        : 'Day not closed yet'}</div>
      {(d.top_products || []).length > 0 && (
        <div className="rcard-top"><b>Top products</b>{d.top_products.slice(0, 5).map((p, i) => <div key={p.name}><span>{i + 1}. {p.name} ×{Number(p.qty)}</span><span>{money(p.amount)}</span></div>)}</div>
      )}
      <div className="rcard-foot">Sent from Jalan App</div>
    </div>
  );
}

export { short };
export default function Home({ active, goTo, profile }) {
  const [date, setDate] = useState(todayIST());
  const [d, setD] = useState(null);
  const [ins, setIns] = useState(null);
  const [feed, setFeed] = useState(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [layout, setLayout] = useState(() => layoutFrom(profile && profile.prefs));
  const [custom, setCustom] = useState(false);
  const [feedOpen, setFeedOpen] = useState(false);
  const [sharing, setSharing] = useState(false);
  const cardRef = useRef(null);
  async function shareReport() {
    setSharing(true); setError(''); haptic();
    try {
      await new Promise((r) => setTimeout(r, 60)); // let the card draw
      const s0 = d.sales || {};
      const file = await elementToFile(cardRef.current, `Jalan-report-${date}.png`);
      const text = `Jalan Flour Mills · ${date}\nSales ${money(s0.total)} · ${s0.bills || 0} bills\nCash ${money(s0.cash)} · UPI ${money(s0.upi)} · Credit ${money(s0.credit)}`
        + (d.closing ? `\nDay closed · cash ${Number(d.closing.difference) === 0 ? 'matched' : (Number(d.closing.difference) > 0 ? 'over ' : 'short ') + money(Math.abs(d.closing.difference))}` : '');
      await sharePicture(file, text, 'Daily report ' + date);
    } catch (e) { setError(errorText(e)); }
    setSharing(false);
  }

  const load = useCallback(async (dt) => {
    setBusy(true); setError('');
    const day = dt || date;
    const [a, b, c] = await Promise.allSettled([api.dashboard(day), api.insights(day), api.activityFeed(5)]);
    if (a.status === 'fulfilled') setD(a.value); else setError(errorText(a.reason));
    setIns(b.status === 'fulfilled' ? b.value : null);
    setFeed(c.status === 'fulfilled' ? c.value : null);
    setBusy(false);
  }, [date]);
  useEffect(() => { if (active) load(date); }, [active, date]);
  const ptr = usePullToRefresh(() => load(), active && IS_ADMIN);

  async function saveLayout(rows) {
    setLayout(rows); setCustom(false);
    try { await api.updateMyPrefs({ home_cards: rows }); } catch (e) { setError(errorText(e)); }
  }

  if (!d) return <div className="home">{ptr}{error ? <p className="error">{error}</p> : <Skeleton hero lines={3} />}</div>;
  const s = d.sales || {};
  const isToday = date === todayIST();
  const todo = [
    [d.pending_accounts, 'pendingAccountsN', 'manageTab'],
    [d.pending_devices, 'pendingDevicesN', 'manageTab'],
    [d.open_problems, 'problemsN', 'manageTab'],
    [d.credit_due && d.credit_due.over_limit, 'overLimitN', 'creditTab'],
    [d.low_stock, 'lowStockN', 'stockTab'],
    [d.salesmen_out, 'salesmenOutN', null],
  ].filter(([n]) => Number(n) > 0);
  const share = (n) => (Number(s.total) > 0 ? Math.round((Number(n) / Number(s.total)) * 100) : 0);

  const card = {
    kpis: () => (
      <div className="kpi-grid">
        <div className="kpi"><div className="kpi-l">{t('receivedLbl')}</div><div className="kpi-v">{money(d.received)}</div></div>
        <div className="kpi"><div className="kpi-l">{t('returnsLbl')}</div><div className="kpi-v">{money(d.returns)}</div></div>
        <div className="kpi"><div className="kpi-l">{t('creditDue')}</div><div className="kpi-v">{money(d.credit_due ? d.credit_due.total : 0)}</div>
          {d.credit_due && Number(d.credit_due.over_90) > 0 && <div className="kpi-warn">{money(d.credit_due.over_90)} {en('over90days')}</div>}</div>
        <div className="kpi"><div className="kpi-l">{t('cancelledLbl')}</div><div className={'kpi-v' + (s.cancelled ? ' warn' : '')}>{s.cancelled || 0}</div>
          {Number(s.offline) > 0 && <div className="kpi-note">📴 {s.offline} {en('offlineLbl')}</div>}</div>
      </div>
    ),
    target: () => {
      if (!ins) return null;
      const tg = Number(ins.target); const mtd = Number(ins.mtd);
      const monthName = new Date(ins.date + 'T12:00:00Z').toLocaleDateString('en-IN', { month: 'long', timeZone: 'UTC' });
      if (!(tg > 0)) {
        return (
          <section className="panel target-card">
            <div className="label">This month</div>
            <div className="target-row"><div><div className="target-big">{money(mtd)}</div><div className="muted small">{ins.mtd_bills} bills in {monthName}</div>
              <Change now={mtd} then={ins.last_mtd} label="same days last month" /></div></div>
            <div className="muted small target-hint"><Icon name="target" size={16} /> Set a monthly target in Manage → Settings to see progress here.</div>
          </section>
        );
      }
      const pace = tg * (ins.day_of_month / ins.days_in_month);
      const gap = mtd - pace;
      const left = Math.max(0, tg - mtd); const daysLeft = Math.max(1, ins.days_in_month - ins.day_of_month + (isToday ? 1 : 0));
      return (
        <section className="panel target-card">
          <div className="label">{monthName} target</div>
          <div className="target-row">
            <Ring value={mtd} max={tg} />
            <div>
              <div className="target-big">{money(mtd)}</div>
              <div className="muted small">of {money(tg)}</div>
              <div className={'pace ' + (gap >= 0 ? 'ok' : 'behind')}>{gap >= 0 ? `Ahead of pace by ${short(gap)}` : `Behind pace by ${short(-gap)}`}</div>
              {left > 0 && <div className="muted small">Need {short(left / daysLeft)}/day for {daysLeft} more day{daysLeft > 1 ? 's' : ''}</div>}
              <Change now={mtd} then={ins.last_mtd} label="last month" />
            </div>
          </div>
        </section>
      );
    },
    attention: () => (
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
    ),
    activity: () => (feed ? (
      <section className="panel">
        <div className="label-row"><span className="label">Latest activity</span><button className="link-btn" onClick={() => setFeedOpen(true)}>See all</button></div>
        {feed.length === 0 ? <div className="muted">Nothing yet</div> : <div className="act-list">{feed.map((x, i) => <ActivityRow key={x.kind + x.at + i} x={x} />)}</div>}
      </section>
    ) : null),
    products: () => <ProductSales date={date} active={active} isToday={isToday} />,
    expenses: () => <ExpensesCard date={date} active={active} isToday={isToday} />,
    trend: () => (ins && ins.trend30 ? (
      <section className="panel trend-card"><div className="label">📈 Last 30 days</div><Trend rows={ins.trend30} /></section>
    ) : null),
    mix: () => (ins && (ins.mix30 || []).length > 0 ? (
      <section className="panel"><div className="label">What sells · 30 days</div><Mix rows={ins.mix30} /></section>
    ) : null),
    close: () => (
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
    ),
    top: () => ((d.top_products || []).length > 0 ? (
      <section className="panel">
        <div className="label">🏆 {isToday ? t('topToday') : 'Top products that day'}</div>
        {d.top_products.map((p, i) => (
          <div key={p.name} className="top-row"><span className="top-rank">{i + 1}</span><span className="top-name">{p.name}</span>
            <span className="muted">×{Number(p.qty)}</span><b>{money(p.amount)}</b></div>
        ))}
      </section>
    ) : null),
  };

  return (
    <div className="home">
      {ptr}
      <div className="home-head">
        <label className="date-chip" title="Choose a date">
          📅 {isToday ? 'Today' : new Date(date + 'T12:00:00Z').toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })} ▾
          <input type="date" value={date} max={todayIST()} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Choose a date" />
        </label>
        <div className="home-tools">
          <button className="icon-btn" disabled={sharing} onClick={shareReport} aria-label="Share report"><Icon name="share" size={20} /></button>
          <button className="icon-btn" onClick={() => { haptic(); setCustom(true); }} aria-label="Customize Home"><Icon name="sliders" size={20} /></button>
          <button className="btn small" disabled={busy} onClick={() => { haptic(); load(); }}>{busy ? '…' : '↻'} {t('refresh')}</button>
        </div>
      </div>
      {error && <p className="error">{error}</p>}

      <section className="hero-card">
        <div className="hero-label">{isToday ? t('todaySales') : `${t('salesOn')} ${date}`}</div>
        <div className="hero-amount">{money(s.total)}</div>
        <div className="hero-sub">{s.bills} {t('billsCount')}{Number(s.discount) > 0 ? ` · ${en('discountLbl')} ${money(s.discount)}` : ''}</div>
        {ins && !(isToday && Number(ins.today) === 0) && (
          <div className="chg-row">
            <Change now={ins.today} then={ins.yesterday} label={isToday ? 'yesterday' : 'day before'} />
            <Change now={ins.today} then={ins.last_week_day} label={'last ' + dayName(date)} />
          </div>
        )}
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

      {layout.filter((x) => x.on).map((x) => { const C = card[x.id]; const el = C ? C() : null; return el ? <div key={x.id} className="home-card" data-card={x.id}>{el}</div> : null; })}

      {sharing && createPortal(<div className="rcard-stage" aria-hidden="true"><div ref={cardRef}><ReportCard d={d} date={date} /></div></div>, document.body)}
      {custom && <Customize layout={layout} onSave={saveLayout} onClose={() => setCustom(false)} />}
      {feedOpen && <ActivitySheet onClose={() => setFeedOpen(false)} />}
    </div>
  );
}

