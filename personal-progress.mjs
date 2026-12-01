const titles = new Map([
  [1, 'The Box Was Empty, Your Honor'],
  [8, 'I’d Like to Speak to the Box'],
  [15, 'Certified Box Detective'],
  [22, 'The Box Is a Paid Actor'],
  [30, 'Professionally Disappointed'],
  [38, 'Per My Last Invoice'],
  [46, 'Fulfillment Is a Strong Word'],
  [55, 'Schrödinger’s Shipment'],
  [64, 'I Have Receipts. Unfortunately.'],
  [72, 'Rep 72.1'],
  [85, 'The Tracking Number Is a Dating Sim'],
  [100, 'Business Central Ate My Homework'],
  [120, 'My Other Spreadsheet Is a CRF'],
  [140, 'Do I Get a Credit for My Time?'],
  [165, 'The Warehouse Knows My Name'],
  [190, 'The Warehouse and I Are Seeing Other People'],
  [220, 'I Used to Sell Games'],
  [250, 'This Is My Life Now']
]);
const storeName = 'exports';
const button = document.getElementById('personal-progress-button');
const badgeCount = document.getElementById('personal-crf-count');
const dialog = document.getElementById('personal-progress');
const summary = document.getElementById('personal-progress-summary');
const earned = document.getElementById('earned-titles');
const empty = document.getElementById('earned-titles-empty');
const notice = document.getElementById('title-unlocked');
let connection;
let displayedCount = -1;
let noticeTimer;

function openDatabase() {
  connection ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('crf-personal-progress', 1);
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
  return connection;
}

async function exportCount(fingerprint) {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, fingerprint ? 'readwrite' : 'readonly');
    const store = transaction.objectStore(storeName);
    let added = false;
    let countRequest;
    transaction.oncomplete = () => resolve({count: countRequest.result, added});
    transaction.onabort = () => reject(transaction.error);
    if (!fingerprint) {
      countRequest = store.count();
      return;
    }
    const match = store.getKey(fingerprint);
    match.onsuccess = () => {
      added = match.result === undefined;
      if (added) store.add(true, fingerprint);
      countRequest = store.count();
    };
  });
}

function renderProgress(count) {
  if (count === displayedCount) return;
  displayedCount = count;
  badgeCount.textContent = count.toLocaleString();
  summary.textContent = `${count.toLocaleString()} distinct CRF${count === 1 ? '' : 's'} generated in this browser.`;
  const unlocked = [...titles].filter(([milestone]) => count >= milestone).reverse();
  const entries = unlocked.map(([milestone, title]) => {
    const item = document.createElement('li');
    const label = document.createElement('strong');
    const milestoneText = document.createElement('span');
    label.textContent = title;
    milestoneText.textContent = `${milestone.toLocaleString()} CRF${milestone === 1 ? '' : 's'}`;
    item.append(label, milestoneText);
    return item;
  });
  earned.replaceChildren(...entries);
  earned.hidden = unlocked.length === 0;
  empty.hidden = unlocked.length > 0;
}

function showUnavailable() {
  displayedCount = -1;
  badgeCount.textContent = '—';
  summary.textContent = 'Progress is unavailable in this browser.';
}

async function refreshProgress() {
  try {
    const {count} = await exportCount();
    renderProgress(count);
  } catch {
    showUnavailable();
  }
}

export async function recordExport(rows) {
  try {
    // Hash the worksheet cells so ZIP metadata does not affect duplicate detection.
    const contents = new TextEncoder().encode(JSON.stringify(rows));
    const digest = await crypto.subtle.digest('SHA-256', contents);
    const fingerprint = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('');
    const {count, added} = await exportCount(fingerprint);
    renderProgress(count);
    const title = added && titles.get(count);
    if (title) {
      clearTimeout(noticeTimer);
      notice.textContent = `Title unlocked · ${title}`;
      noticeTimer = setTimeout(() => { notice.textContent = ''; }, 6500);
    }
  } catch {
    showUnavailable();
  }
}

button.addEventListener('click', () => {
  void refreshProgress();
  dialog.showModal();
});
document.getElementById('personal-progress-close').addEventListener('click', () => dialog.close());
window.addEventListener('focus', refreshProgress);
void refreshProgress();
