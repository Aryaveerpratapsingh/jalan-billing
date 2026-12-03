import { useState } from 'react';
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

export default function Manage({ active, profile }) {
  const mine = SECTIONS.filter(([k]) => can(profile, MANAGE_SECTIONS[k]));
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
