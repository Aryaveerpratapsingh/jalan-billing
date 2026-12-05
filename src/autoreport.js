// Sends a problem report by itself when the app hits an unexpected error, so the Admins get the
// "Problem reported" alert without staff having to tell anyone. At most 3 per session, never the same twice.
import * as api from '@api';
import { APP_VERSION, deviceId, deviceInfo } from './offline.js';

let who = null;
const sent = new Set();
let count = 0;
const NOISE = /ResizeObserver|Failed to fetch|NetworkError|Load failed|network|AbortError|The user aborted|Script error\.?$/i;

export function setReporter(profile) { who = profile ? (profile.full_name || profile.username || null) : null; }

export async function autoReport(message, extra = {}) {
  const msg = String(message || '').slice(0, 300);
  if (!who || !msg || NOISE.test(msg) || count >= 3 || sent.has(msg)) return;
  sent.add(msg); count += 1;
  try {
    await api.reportProblem({
      reporter_name: who, message: '[Automatic] ' + msg, screen: location.pathname + location.search,
      device_info: `${deviceId()} · ${deviceInfo()}`, app_version: APP_VERSION, details: { automatic: true, ...extra },
    });
  } catch (e) { /* never let reporting cause more trouble */ }
}
