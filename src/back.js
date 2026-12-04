// Android back button / back gesture, like a normal app:
// it closes the top-most open sheet or page first. Screens register what "back" should do.
const stack = [];
export function pushBack(fn) {
  const entry = { fn };
  stack.push(entry);
  return () => { const i = stack.indexOf(entry); if (i >= 0) stack.splice(i, 1); };
}
// Runs the newest registered "back" action; returns false when there is nothing to close
export function runBack() {
  const entry = stack.pop();
  if (!entry) return false;
  entry.fn();
  return true;
}
