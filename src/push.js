// Phone notifications: switch on / off for this phone, and a test.
import * as api from '@api';

export const KINDS = [
  ['checkin', 'Cashier signed in', 'A desi good-morning ping when a cashier opens the billing app for the day'],
  ['summary', 'Day close summary', 'Sales, bills and cash check when the day is closed'],
  ['cash', 'Cash short', 'When counted cash is less than expected'],
  ['expense', 'Cash expense', 'When cash taken from the galla is at or above the amount in Settings'],
  ['cancel', 'Bill cancelled', 'Who cancelled which bill, and why'],
  ['discount', 'Big discount', 'Discounts above the alert % in Settings'],
  ['stock', 'Low / out of stock', 'When a product runs low or runs out'],
  ['correction', 'Stock corrected', 'When the owner or CMA changes a stock figure, with the reason'],
  ['unclosed', 'Day not closed', 'At 9:30 pm if bills were made but the day is not closed'],
  ['problem', 'Problem reported', 'When anyone reports a problem or the app hits an error'],
  ['account', 'New account waiting', 'When someone signs up and needs approval'],
];

export function pushSupport() {
  const ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const standalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone;
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
    return { ok: false, why: ios && !standalone ? 'On iPhone: first add Jalan App to the Home Screen (Share → Add to Home Screen), then open it from there.' : 'This browser cannot show notifications. Use Chrome.' };
  }
  if (Notification.permission === 'denied') return { ok: false, blocked: true, why: 'Notifications are blocked for this app. Allow them in the phone\'s settings (Chrome → Site settings → Notifications), then come back.' };
  return { ok: true };
}

function keyBytes(b64) {
  const pad = '='.repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

export async function currentSubscription() {
  if (!('serviceWorker' in navigator)) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return reg && reg.pushManager ? reg.pushManager.getSubscription() : null;
}

export async function enablePush() {
  const s = pushSupport(); if (!s.ok) throw new Error(s.why);
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') throw new Error('Notifications were not allowed. Tap “Switch on” again and choose Allow.');
  const reg = await navigator.serviceWorker.ready;
  const key = await api.vapidPublicKey();
  if (!key) throw new Error('Notifications are not set up on the server yet.');
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
  const j = sub.toJSON();
  const device = (navigator.userAgentData && navigator.userAgentData.platform) || (/android/i.test(navigator.userAgent) ? 'Android' : /iphone|ipad/i.test(navigator.userAgent) ? 'iPhone' : 'Computer');
  await api.savePushSubscription(j.endpoint, j.keys.p256dh, j.keys.auth, device);
  return true;
}

export async function disablePush() {
  const sub = await currentSubscription();
  if (sub) { try { await api.deletePushSubscription(sub.endpoint); } catch (e) { /* still unsubscribe locally */ } await sub.unsubscribe(); }
}
