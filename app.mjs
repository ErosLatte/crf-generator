import {getDocument, GlobalWorkerOptions} from './vendor/pdf.min.mjs';
import {parseInvoice} from './parser.mjs';
import {makeWorkbook} from './workbook.mjs';

GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.mjs', import.meta.url).href;
const $ = id => document.getElementById(id);
const reasons = ['Damaged', 'Shortage', 'Mispick', 'Overage', 'Defective', 'Other'];
let controls = [];
const extraItems = [];
let invoice;
let request = 0;

function status(message = '') {
  $('status').textContent = message;
  $('status').hidden = !message;
}

function suggestedValues({item, qty, reason}) {
  const affected = Number(qty.value);
  const missing = ['Shortage', 'Mispick'].includes(reason.value);
  const creditReasons = ['Shortage', 'Mispick', 'Damaged', 'Defective'];
  return {
    received: missing ? item.quantity - affected : item.quantity + (reason.value === 'Overage' ? affected : 0),
    credit: creditReasons.includes(reason.value) ? Math.round(item.totalCents * affected / item.quantity) / 100 : 0
  };
}

function update() {
  const selected = controls.filter(row => row.check.checked);
  const incomplete = selected.filter(row => !row.reason.value).length;
  for (const row of controls) {
    const {tr, check, qty, reason, received, credit} = row;
    row.detail.hidden = !check.checked || reason.value !== 'Mispick';
    row.fieldset.disabled = row.detail.hidden;
    row.shipped[0].quantity.placeholder = row.shipped.length === 1 ? qty.value : '';
    row.shipped[0].quantity.required = row.shipped.length > 1;
    tr.classList.toggle('selected', check.checked);
    qty.disabled = reason.disabled = received.disabled = credit.disabled = !check.checked;
    const defaults = suggestedValues(row);
    received.placeholder = String(defaults.received);
    credit.placeholder = defaults.credit.toFixed(2);
  }
  $('all').checked = controls.length > 0 && selected.length === controls.length;
  $('all').indeterminate = selected.length > 0 && selected.length < controls.length;
  $('summary').textContent = [
    `${selected.length} of ${controls.length} lines selected`,
    incomplete ? `${incomplete} still need a reason` : '',
    extraItems.length ? `${extraItems.length} extra item${extraItems.length === 1 ? '' : 's'}` : ''
  ].filter(Boolean).join(' · ');
  $('copy').disabled = $('excel').disabled = (!selected.length && !extraItems.length) || incomplete > 0;
  $('copy').textContent = 'Copy selected items';
}

function renderRow(item) {
  const tr = $('rows').insertRow();
  const check = document.createElement('input');
  check.type = 'checkbox';
  check.setAttribute('aria-label', `Select ${item.name}`);
  tr.insertCell().append(check);
  const title = document.createElement('strong');
  title.textContent = item.name;
  const code = document.createElement('small');
  code.textContent = [item.code, item.vendorCode].filter(Boolean).join(' · ');
  tr.insertCell().append(title, code);
  tr.insertCell().textContent = item.quantity.toLocaleString();
  const qty = document.createElement('select');
  qty.setAttribute('aria-label', `Quantity affected for ${item.name}`);
  for (let number = 1; number <= item.quantity; number++) qty.add(new Option(number, number));
  tr.insertCell().append(qty);
  const reason = document.createElement('select');
  reason.setAttribute('aria-label', `Reason for ${item.name}`);
  reason.add(new Option('Choose a reason', ''));
  for (const label of reasons) reason.add(new Option(label, label));
  tr.insertCell().append(reason);
  const numericInput = (label, step) => {
    const input = document.createElement('input');
    input.type = 'number';
    input.min = '0';
    input.step = step;
    input.setAttribute('aria-label', `${label} for ${item.name}`);
    tr.insertCell().append(input);
    return input;
  };
  const received = numericInput('Received quantity', '1');
  const credit = numericInput('Credit amount', '0.01');
  tr.addEventListener('change', update);
  return {tr, check, qty, reason, received, credit, item, ...renderMispick(item)};
}

function renderMispick(item) {
  const detail = $('rows').insertRow();
  detail.className = 'mispick-detail';
  detail.hidden = true;
  const cell = detail.insertCell();
  cell.colSpan = 7;
  const fieldset = document.createElement('fieldset');
  fieldset.disabled = true;
  const legend = document.createElement('legend');
  legend.textContent = `Items sent in place of ${item.name}`;
  const entries = document.createElement('div');
  const add = document.createElement('button');
  add.type = 'button';
  add.className = 'button';
  add.textContent = 'Add another item sent';
  fieldset.append(legend, entries, add);
  cell.append(fieldset);
  const shipped = [];


  addItemEntry(entries, shipped, false);
  add.addEventListener('click', () => {
    const code = addItemEntry(entries, shipped, true);
    update();
    code.focus();
  });
  return {detail, fieldset, shipped};
}

function addItemEntry(entries, items, removable) {
  const entry = document.createElement('div');
  entry.className = 'mispick-entry';
  function field(labelText, type) {
    const label = document.createElement('label');
    label.textContent = labelText;
    const input = document.createElement('input');
    input.type = type;
    input.required = true;
    label.append(input);
    entry.append(label);
    return input;
  }
  const code = field('Item sent code', 'text');
  const name = field('Item sent name', 'text');
  const quantity = field('Quantity received', 'number');
  quantity.min = '1';
  quantity.step = '1';
  const value = {code, name, quantity};
  if (removable) {
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'button';
    remove.textContent = 'Remove';
    remove.addEventListener('click', () => {
      items.splice(items.indexOf(value), 1);
      entry.remove();
      update();
    });
    entry.append(remove);
  }
  entries.append(entry);
  items.push(value);
  return code;
}


function validateItems(items) {
  for (const {code, name, quantity} of items) {
    code.value = code.value.trim();
    name.value = name.value.trim();
    if (!code.reportValidity() || !name.reportValidity() || !quantity.reportValidity()) return false;
  }
  return true;
}

$('add-extra').addEventListener('click', () => {
  const code = addItemEntry($('extra-entries'), extraItems, true);
  update();
  code.focus();
});

async function readFile(file) {
  if (!file) return;
  const current = ++request;
  $('results').hidden = true;
  $('count').hidden = true;
  $('empty').hidden = false;
  $('rows').replaceChildren();
  $('extra-entries').replaceChildren();
  extraItems.length = 0;
  $('metadata').textContent = 'Select the product lines to include in your claim.';
  $('filename').textContent = file.name;
  $('choose').textContent = 'Choose another PDF';
  $('filehint').textContent = 'Reading invoice…';
  $('empty').querySelector('p').textContent = 'Reading invoice…';
  status();
  let task;
  try {
    if (!/\.pdf$/i.test(file.name) && file.type !== 'application/pdf') throw new Error('Choose a sales invoice PDF.');
    task = getDocument({data: await file.arrayBuffer(), isEvalSupported: false});
    const pdf = await task.promise;
    const pages = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      if (current !== request) return;
      const page = await pdf.getPage(number);
      pages.push(await page.getTextContent());
    }
    if (current !== request) return;
    invoice = parseInvoice(pages);
    if (!invoice.items.length) throw new Error('No product lines found. Try an original Universal sales invoice PDF with selectable text.');
    controls = invoice.items.map(renderRow);
    const [month, day, year] = invoice.date?.split('/') ?? [];
    $('invoice-date').value = year ? `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}` : '';
    $('shipping-center').value = '';
    $('customer').value = invoice.customer || '';
    $('tracking').value = invoice.tracking;
    $('filehint').textContent = `${pdf.numPages} page${pdf.numPages === 1 ? '' : 's'}`;
    $('metadata').textContent = invoice.number || file.name;
    $('count').textContent = `${controls.length} product line${controls.length === 1 ? '' : 's'}`;
    $('count').hidden = false;
    $('empty').hidden = true;
    $('results').hidden = false;
    update();
  } catch (error) {
    if (current !== request) return;
    $('filehint').textContent = 'Choose a PDF to try again';
    $('empty').querySelector('p').textContent = 'Upload an invoice to see its items.';
    status(!task || error.message.startsWith('No product lines') ? error.message : 'Could not open this PDF. Check that it opens and is unlocked, then try again.');
  } finally {
    await task?.destroy().catch(() => {});
  }
}

$('file').addEventListener('change', event => {
  const [file] = event.target.files;
  event.target.value = '';
  readFile(file);
});
$('drop').addEventListener('dragover', event => {
  event.preventDefault();
  $('drop').classList.add('drag');
});
$('drop').addEventListener('dragleave', event => {
  if (!$('drop').contains(event.relatedTarget)) $('drop').classList.remove('drag');
});
$('drop').addEventListener('drop', event => {
  event.preventDefault();
  $('drop').classList.remove('drag');
  readFile(event.dataTransfer.files[0]);
});
$('all').addEventListener('change', event => {
  controls.forEach(row => { row.check.checked = event.target.checked; });
  update();
});
$('copy').addEventListener('click', async () => {
  const rows = controls.filter(row => row.check.checked).map(({item, qty, reason}) =>
    [invoice.number || '', item.code, item.name, item.quantity, qty.value, reason.value, $('tracking').value.trim()]);
  if (!validateItems(extraItems)) return;
  for (const {code, name, quantity} of extraItems) {
    rows.push([invoice.number || '', code.value, name.value, 0, quantity.value, 'Mispick', $('tracking').value.trim()]);
  }
  const heading = ['Invoice', 'Item No.', 'Description', 'Invoiced', 'Quantity affected', 'Reason', 'TRACKING'];
  try {
    await navigator.clipboard.writeText([heading, ...rows].map(row => row.join('\t')).join('\n'));
    $('copy').textContent = 'Copied';
    status();
  } catch {
    status('Clipboard access was blocked by your browser.');
  }
});


$('excel').addEventListener('click', async () => {
  const selected = controls.filter(row => row.check.checked);
  const fields = [$('invoice-date'), $('shipping-center'), $('customer')];
  for (const field of fields) {
    field.value = field.value.trim();
    if (!field.reportValidity()) return;
  }
  for (const row of selected) {
    if (!row.received.reportValidity() || !row.credit.reportValidity()) return;
    if (row.reason.value === 'Mispick' && !validateItems(row.shipped)) return;
  }
  if (!validateItems(extraItems)) return;
  const [date, shippingCenter, customer] = fields.map(field => field.value);
  const invoiceNumber = invoice.number || $('filename').textContent.replace(/\.pdf$/i, '');
  const tracking = $('tracking').value.trim();
  const header = [date, shippingCenter, customer, invoiceNumber];
  const rows = selected.flatMap(row => {
    const {item, received, credit, reason, shipped, qty} = row;
    const defaults = suggestedValues(row);
    const invoiced = [...header, item.quantity,
      received.value === '' ? defaults.received : received.valueAsNumber,
      item.code, item.name, credit.value === '' ? defaults.credit : credit.valueAsNumber, reason.value, tracking];
    if (reason.value !== 'Mispick') return [invoiced];
    return [invoiced, ...shipped.map(({code, name, quantity}) => [
      ...header, 0, quantity.value === '' ? Number(qty.value) : quantity.valueAsNumber,
      code.value, name.value, 0, reason.value, tracking
    ])];
  });
  for (const {code, name, quantity} of extraItems) {
    rows.push([...header, 0, quantity.valueAsNumber, code.value, name.value, 0, 'Mispick', tracking]);
  }
  try {
    const bytes = await makeWorkbook(window.JSZip, rows);
    const url = URL.createObjectURL(new Blob([bytes], {type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
    const link = document.createElement('a');
    link.href = url;
    link.download = `CRF_${customer}_${invoiceNumber}.xlsx`.replace(/[\/:*?"<>|]/g, '_');
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    status();
  } catch {
    status('Could not create the Excel file. Reload the site and try again.');
  }
});
