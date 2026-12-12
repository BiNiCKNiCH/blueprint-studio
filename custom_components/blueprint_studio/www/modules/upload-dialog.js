import { showConfirmDialog } from './ui.js';

// A cancelled waiter resolves immediately without disturbing the current dialog.
let pending = Promise.resolve();
export function queueUploadDialog(show, signal = null) {
  let settle;
  const result = new Promise((resolve, reject) => {
    let done = false;
    const onAbort = () => finish(null);
    function finish(value, error = false) {
      if (done) return;
      done = true;
      signal?.removeEventListener('abort', onAbort);
      if (error) reject(value); else resolve(value);
    }
    settle = finish;
    signal?.addEventListener('abort', onAbort, { once: true });
    if (signal?.aborted) onAbort();
  });
  const slot = pending.then(async () => {
    if (signal?.aborted) return;
    try { settle(await show()); } catch (error) { settle(error, true); }
  });
  pending = slot.catch(() => {});
  return result;
}
export function confirmUploadDialog(options, signal = null) {
  return queueUploadDialog(() => showConfirmDialog({ ...options, signal }), signal);
}
