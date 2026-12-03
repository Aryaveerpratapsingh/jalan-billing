import { useState } from 'react';
import { t } from '../i18n.js';
import Alerts from './manage/Alerts.jsx';
import Products from './manage/Products.jsx';
import Schemes from './manage/Schemes.jsx';
import People from './manage/People.jsx';
import Salesmen from './manage/Salesmen.jsx';
import Settings from './manage/Settings.jsx';
import Backup from './manage/Backup.jsx';

// Owner / CMA area, one section at a time
const SECTIONS = [
  ['alertsTab', Alerts], ['productsRates', Products], ['schemes', Schemes], ['customers', People],
  ['salesmen', Salesmen], ['settingsTab', Settings], ['backupTab', Backup],
];

export default function Manage({ active, profile }) {
  const [sec, setSec] = useState('alertsTab');
  const [, Current] = SECTIONS.find(([k]) => k === sec);
  return (
    <div>
      <div className="fam-chips manage-nav">
        {SECTIONS.map(([k]) => (
          <button key={k} className={'fam-chip' + (sec === k ? ' on' : '')} onClick={() => setSec(k)}>{t(k)}</button>
        ))}
      </div>
      <Current key={sec} active={active} profile={profile} />
    </div>
  );
}
