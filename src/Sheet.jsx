import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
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
  return createPortal(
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
    </div>,
    document.body,
  );
}

// Phone app: a bottom sheet. POS / demo: the classic centred box (unchanged).
export function Panel({ title, icon, onClose, children }) {
  if (IS_ADMIN) return <Sheet title={title} onClose={onClose} tall>{children}</Sheet>;
  return createPortal(
    <div className="modal-back no-print" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <div className="modal-head">
          <h2>{icon} {title}</h2>
          <button className="btn small ghost" onClick={onClose}>✕ {t('close')}</button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

// A full-screen page for forms (like a normal app's "Add item" screen): Back + title + Save on top,
// the page scrolls normally, nothing closes when you touch the edges. Phone back button closes it.
export function FullPage({ title, onClose, onSave, saveLabel, saveDisabled, children }) {
  useEffect(() => pushBack(onClose), []);
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);
  // drawn straight onto <body>: inside an animated screen "position: fixed" would follow the page, not the phone screen
  return createPortal(
    <div className="fpage no-print" role="dialog" aria-modal="true" aria-label={title}>
      <header className="fpage-head">
        <button className="icon-btn" onClick={onClose} aria-label="Back"><Icon name="back" /></button>
        <h2>{title}</h2>
        {onSave && <button className="btn primary fpage-save" disabled={saveDisabled} onClick={onSave}>{saveLabel || t('save')}</button>}
      </header>
      <div className="fpage-body"><div className="fpage-inner">{children}</div></div>
    </div>,
    document.body,
  );
}

// A yes/no question that pops up in the middle of the screen (always visible, whatever was scrolled).
export function ConfirmDialog({ title, text, yesLabel, noLabel, danger, busy, onYes, onNo }) {
  useEffect(() => pushBack(onNo), []);
  return createPortal(
    <div className="cdialog-back no-print" onClick={busy ? undefined : onNo}>
      <div className="cdialog" role="alertdialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="cdialog-title">{title}</div>
        {text && <div className="cdialog-text">{text}</div>}
        <div className="cdialog-btns">
          <button className="btn ghost" disabled={busy} onClick={onNo}>{noLabel || t('cancel')}</button>
          <button className={'btn ' + (danger ? 'danger' : 'primary')} disabled={busy} onClick={onYes}>{busy ? '…' : yesLabel}</button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
