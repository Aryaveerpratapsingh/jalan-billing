import { useEffect, useRef, useState } from 'react';
import Icon from './icons.jsx';

// A tiny vibration on taps (Android phones; ignored elsewhere)
export function haptic(ms = 8) {
  try { if (navigator.vibrate) navigator.vibrate(ms); } catch (e) { /* ignore */ }
}

// Grey shimmering blocks shown while something loads (instead of "Loading…")
export function Skeleton({ lines = 3, hero = false }) {
  return (
    <div className="skel-wrap" aria-busy="true" aria-label="Loading">
      {hero && <div className="skel skel-hero" />}
      {Array.from({ length: lines }).map((_, i) => <div key={i} className="skel skel-card" style={{ animationDelay: i * 80 + 'ms' }} />)}
    </div>
  );
}

// A friendly empty screen
export function Empty({ icon = 'info', title, text }) {
  return (
    <div className="empty">
      <div className="empty-ico"><Icon name={icon} size={30} /></div>
      <div className="empty-title">{title}</div>
      {text && <div className="empty-text">{text}</div>}
    </div>
  );
}

// Pull down at the top of the page to refresh (phones)
export function usePullToRefresh(onRefresh, enabled = true) {
  const [pull, setPull] = useState(0);       // 0..1 how far pulled
  const [busy, setBusy] = useState(false);
  const start = useRef(null);
  useEffect(() => {
    if (!enabled) return undefined;
    const down = (e) => { start.current = window.scrollY <= 0 && e.touches.length === 1 && !document.querySelector('.sheet-back, .fpage') ? e.touches[0].clientY : null; };
    const move = (e) => {
      if (start.current == null || busy) return;
      const dy = e.touches[0].clientY - start.current;
      if (dy > 0 && window.scrollY <= 0) setPull(Math.min(1, dy / 110)); else setPull(0);
    };
    const up = async () => {
      if (start.current == null) return;
      start.current = null;
      if (pull >= 1 && !busy) {
        setBusy(true); haptic(12);
        try { await onRefresh(); } finally { setTimeout(() => { setBusy(false); setPull(0); }, 400); }
      } else setPull(0);
    };
    window.addEventListener('touchstart', down, { passive: true });
    window.addEventListener('touchmove', move, { passive: true });
    window.addEventListener('touchend', up);
    return () => { window.removeEventListener('touchstart', down); window.removeEventListener('touchmove', move); window.removeEventListener('touchend', up); };
  }, [enabled, pull, busy, onRefresh]);
  const indicator = (pull > 0 || busy) ? (
    <div className="ptr" style={{ transform: `translate(-50%, ${busy ? 18 : pull * 56 - 30}px)`, opacity: busy ? 1 : pull }}>
      <span className={'ptr-ico' + (busy ? ' spinning' : '')} style={{ transform: busy ? undefined : `rotate(${pull * 270}deg)` }}><Icon name="refresh" size={20} /></span>
    </div>
  ) : null;
  return indicator;
}
