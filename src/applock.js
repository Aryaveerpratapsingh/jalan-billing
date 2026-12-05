// Fingerprint / face lock for the phone app. The phone checks the finger or face itself;
// the app only gets "yes, it's the owner of this phone". Settings stay on this phone (per user).
const KEY = (uid) => 'jalan.lock.' + uid;
const b64 = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), (c) => c.charCodeAt(0));
const rand = (n) => crypto.getRandomValues(new Uint8Array(n));

export const LOCK_AFTER = [[0, 'Every time I open the app'], [60, 'After 1 minute away'], [300, 'After 5 minutes away'], [900, 'After 15 minutes away']];

export async function lockSupported() {
  try {
    return !!(window.PublicKeyCredential && PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable
      && await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
  } catch (e) { return false; }
}
export function getLock(uid) {
  try { return JSON.parse(localStorage.getItem(KEY(uid)) || 'null'); } catch (e) { return null; }
}
export function setLockAfter(uid, secs) {
  const l = getLock(uid); if (!l) return;
  try { localStorage.setItem(KEY(uid), JSON.stringify({ ...l, after: secs })); } catch (e) { /* ignore */ }
}
export async function enableLock(profile, after = 60) {
  const cred = await navigator.credentials.create({ publicKey: {
    challenge: rand(32),
    rp: { name: 'Jalan App', id: location.hostname },
    user: { id: rand(16), name: profile.username || 'jalan', displayName: profile.full_name || 'Jalan App' },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
    authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'discouraged' },
    timeout: 60000, attestation: 'none',
  } });
  if (!cred) throw new Error('Fingerprint was not set up');
  localStorage.setItem(KEY(profile.id), JSON.stringify({ id: b64(cred.rawId), after }));
}
export function disableLock(uid) { try { localStorage.removeItem(KEY(uid)); } catch (e) { /* ignore */ } }
export async function unlock(uid) {
  const l = getLock(uid); if (!l) return true;
  const ok = await navigator.credentials.get({ publicKey: {
    challenge: rand(32), rpId: location.hostname, userVerification: 'required', timeout: 60000,
    allowCredentials: [{ type: 'public-key', id: unb64(l.id), transports: ['internal'] }],
  } });
  return !!ok;
}
// When the app was last put away (to decide whether to lock again)
let hiddenAt = Date.now();
export function markHidden() { hiddenAt = Date.now(); }
export function shouldLock(uid) {
  const l = getLock(uid); if (!l) return false;
  return (Date.now() - hiddenAt) / 1000 >= (l.after || 0);
}
