import { useEffect, useState } from 'react';
import { IS_ADMIN } from '../appmode.js';
import Icon from '../icons.jsx';
import { pushBack } from '../back.js';
import { t } from '../i18n.js';
import { can, MANAGE_SECTIONS } from '../perms.js';
import Alerts from './manage/Alerts.jsx';
import Products from './manage/Products.jsx';
import Schemes from './manage/Schemes.jsx';
import People from './manage/People.jsx';
import Salesmen from './manage/Salesmen.jsx';
import Settings from './manage/Settings.jsx';
import Backup from './manage/Backup.jsx';
import Users from './manage/Users.jsx';
import Devices from './manage/Devices.jsx';

// Manage area, one section at a time. Each section shows only if the role has its permission.
const SECTIONS = [
  ['alertsTab', Alerts], ['usersTab', Users], ['devicesTab', Devices], ['productsRates', Products], ['schemes', Schemes], ['customers', People],
  ['salesmen', Salesmen], ['settingsTab', Settings], ['backupTab', Backup],
];

// Phone app: each section as a row in a settings-style list
const MENU = {
  alertsTab: ['bell', 'Problems, short cash, big discounts, late bills'],
  usersTab: ['users', 'Approve people, roles and permissions'],
  devicesTab: ['device', 'Approve or turn off counter machines'],
  productsRates: ['tag', 'Products, packs and rates for each customer type'],
  schemes: ['gift', 'Buy X get Y free offers'],
  customers: ['person', 'Customers, types and credit limits'],
  salesmen: ['scooter', 'Salesmen and their rate type'],
  settingsTab: ['sliders', 'Discount limit, alerts, UPI, shop code'],
  backupTab: ['save', 'Download bills, payments and returns'],
};
const GROUPS = [['People & access', ['usersTab', 'devicesTab']], ['Selling', ['productsRates', 'schemes', 'customers', 'salesmen']],
  ['Shop', ['alertsTab', 'settingsTab', 'backupTab']]];

function AdminManage({ active, profile, mine }) {
  const [sec, setSec] = useState(null);
  useEffect(() => (sec ? pushBack(() => setSec(null)) : undefined), [sec]);
  useEffect(() => { if (!active) setSec(null); }, [active]);
  const found = sec && mine.find(([k]) => k === sec);
  if (found) {
    const [key, Current] = found;
    return (
      <div className="subpage" key={key}>
        <div className="subpage-head">
          <button className="icon-btn" onClick={() => setSec(null)} aria-label="Back to Manage"><Icon name="back" /></button>
          <h2>{t(key)}</h2>
        </div>
        <Current active={active} profile={profile} />
      </div>
    );
  }
  const keys = mine.map(([k]) => k);
  return (
    <div className="manage-menu">
      {GROUPS.map(([g, ks]) => {
        const here = ks.filter((k) => keys.includes(k));
        if (!here.length) return null;
        return (
          <div key={g}>
            <div className="menu-title">{g}</div>
            <div className="menu-group card">
              {here.map((k) => (
                <button key={k} className="menu-row" onClick={() => { setSec(k); window.scrollTo({ top: 0 }); }}>
                  <span className="menu-ico"><Icon name={MENU[k][0]} /></span>
                  <span className="menu-text"><span>{t(k)}</span><span className="menu-sub">{MENU[k][1]}</span></span>
                  <Icon name="chevron" size={18} className="menu-chev" />
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

export default function Manage({ active, profile }) {
  const mine = SECTIONS.filter(([k]) => can(profile, MANAGE_SECTIONS[k]));
  if (IS_ADMIN) return <AdminManage active={active} profile={profile} mine={mine} />;
  const [sec, setSec] = useState(mine.length ? mine[0][0] : null);
  const found = mine.find(([k]) => k === sec) || mine[0];
  if (!found) return null;
  const [key, Current] = found;
  return (
    <div>
      <div className="fam-chips manage-nav">
        {mine.map(([k]) => (
          <button key={k} className={'fam-chip' + (key === k ? ' on' : '')} onClick={() => setSec(k)}>{t(k)}</button>
        ))}
      </div>
      <Current key={key} active={active} profile={profile} />
    </div>
  );
}
