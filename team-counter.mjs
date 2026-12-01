const route = 'https://sinv-crf-counter.plaidreed2.chatgpt.site/api/team-crfs';
// A publishable key scoped to this counter. It grants no access to invoices or the generator site.
const counterKey = '0c2297966d2038ec74d3a0b48c31018f57bc4002d4cf3ea0a6f4df80eb45bc8f';
const storagePrefix = 'crf.pending-export.v1.';
const pending = new Set();
const number = document.getElementById('team-count');
const message = document.getElementById('team-count-message');
let running = false;
let refreshRequested = false;
let synced = false;
let displayed = -1;

function queuedDrafts() {
  try {
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith(storagePrefix)) pending.add(key.slice(storagePrefix.length));
    }
  } catch {
    // The in-memory queue still works if browser storage is disabled.
  }
  return [...pending];
}

async function requestCount(path, method = 'GET') {
  const response = await fetch(path, {
    method,
    credentials: 'omit',
    headers: {Authorization: `Bearer ${counterKey}`},
    cache: 'no-store',
    signal: AbortSignal.timeout(8000)
  });
  if (!response.ok) throw new Error('Counter request failed');
  const {total} = await response.json();
  if (!Number.isSafeInteger(total) || total < 0) throw new Error('Invalid team total');
  displayed = Math.max(displayed, total);
  number.textContent = displayed.toLocaleString();
  synced = true;
}

async function sync() {
  if (running) {
    refreshRequested = true;
    return;
  }
  running = true;
  try {
    const drafts = queuedDrafts();
    for (const fingerprint of drafts) {
      await requestCount(`${route}/${fingerprint}`, 'POST');
      pending.delete(fingerprint);
      try {
        localStorage.removeItem(storagePrefix + fingerprint);
      } catch {
        // A retry of this draft ID is safe.
      }
    }
    if (drafts.length === 0) await requestCount(route);
    message.textContent = '';
  } catch {
    message.textContent = pending.size ? 'Waiting to sync' : (synced ? 'Last synced total' : 'Counter unavailable');
  } finally {
    running = false;
    if (refreshRequested) {
      refreshRequested = false;
      void sync();
    }
  }
}

export async function recordExport(rows) {
  let fingerprint;
  try {
    // Hash the exported cells so ZIP metadata and repeated downloads do not affect the count.
    const content = new TextEncoder().encode(JSON.stringify(rows));
    const hash = await crypto.subtle.digest('SHA-256', content);
    fingerprint = Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
  } catch {
    message.textContent = 'Could not count this export';
    return;
  }
  pending.add(fingerprint);
  try {
    localStorage.setItem(storagePrefix + fingerprint, '1');
  } catch {
    // The current page will retry while it remains open.
  }
  void sync();
}

window.addEventListener('online', sync);
window.addEventListener('focus', sync);
setInterval(() => { if (!document.hidden) void sync(); }, 30_000);
void sync();
