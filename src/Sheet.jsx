import { useEffect, useState } from 'react';
import Icon from './icons.jsx';
import { pushBack } from './back.js';
import { IS_ADMIN } from './appmode.js';
import { t } from './i18n.js';

// A panel that slides up from the bottom (like Android/iOS apps), with a close button.
// Back button, tapping outside, or ✕ all close it, with a short slide-down.
export default function Sheet({ title, onClose, children, footer, tall = false }) {
  const [leaving, setLeaving] = useState(false);
  const close = () => { setLeaving(true); setTimeout(onClose, 180); };
  useEffect(() => pushBack(close), []);
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);
  return (
    <div className={'sheet-back no-print' + (leaving ? ' leaving' : '')} onClick={close}>
      <div className={'sheet' + (tall ? ' tall' : '')} role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-handle" aria-hidden="true" />
        <div className="sheet-head">
          <h2>{title}</h2>
          <button className="icon-btn" onClick={close} aria-label="Close"><Icon name="close" /></button>
        </div>
        <div className="sheet-body">{children}</div>
        {footer && <div className="sheet-foot">{footer}</div>}
      </div>
    </div>
  );
}

// Phone app: a bottom sheet. POS / demo: the classic centred box (unchanged).
export function Panel({ title, icon, onClose, children }) {
  if (IS_ADMIN) return <Sheet title={title} onClose={onClose} tall>{children}</Sheet>;
  return (
    <div className="modal-back no-print" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>{icon} {title}</h2>
          <button className="btn small ghost" onClick={onClose}>✕ {t('close')}</button>
        </div>
        {children}
      </div>
    </div>
  );
}
