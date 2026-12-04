// Android back button / back gesture, like a normal app.
// Each open sheet or sub-page adds one step to the browser's history while the user is tapping
// (Chrome skips history steps that a page adds on its own, which made the app jump out and reload).
// Back closes the newest one; at the top level the app decides (go Home, "press back again to close").
import { IS_ADMIN } from './appmode.js';

const stack = [];        // things that back should close, newest last
let depth = 0;           // history steps this app has added that are still there
let ignore = 0;          // history steps we remove ourselves (closed with ✕), not real back presses
let rootHandler = null;  // what back does when nothing is open

function addStep() {
  if (!IS_ADMIN) return;
  try { window.history.pushState({ jalan: depth + 1 }, ''); depth += 1; } catch (e) { /* ignore */ }
}

// Register something back should close. Returns a remover for when it closes some other way.
export function pushBack(fn) {
  const entry = { fn };
  stack.push(entry);
  addStep();
  return () => {
    const i = stack.indexOf(entry);
    if (i < 0) return; // already closed by the back button
    stack.splice(i, 1);
    if (IS_ADMIN && depth > 0) { ignore += 1; window.history.back(); }
  };
}

// Runs the newest registered "back" action; returns false when there is nothing to close
export function runBack() {
  const entry = stack.pop();
  if (!entry) return false;
  entry.fn();
  return true;
}

// Phone app only: call once. onRoot() runs when back is pressed with nothing open;
// The app stays open; the next tap adds a fresh step, so back works again.
export function startBackHandling(onRoot) {
  if (!IS_ADMIN) return () => {};
  rootHandler = onRoot;
  // two spare steps at the top level: one to go Home, one for "press back again to close"
  const arm = () => { while (depth < stack.length + 2) addStep(); };
  const onPop = () => {
    depth = Math.max(0, depth - 1);
    if (ignore > 0) { ignore -= 1; return; }
    if (runBack()) return;
    if (rootHandler) rootHandler();
  };
  window.addEventListener('pointerdown', arm, true);
  window.addEventListener('keydown', arm, true);
  window.addEventListener('popstate', onPop);
  arm(); // usually right after the login tap, so Chrome keeps it
  return () => {
    window.removeEventListener('pointerdown', arm, true);
    window.removeEventListener('keydown', arm, true);
    window.removeEventListener('popstate', onPop);
    rootHandler = null;
  };
}
