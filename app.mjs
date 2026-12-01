import {getDocument, GlobalWorkerOptions} from './vendor/pdf.min.mjs';
import {parseInvoice} from './parser.mjs';
import {makeWorkbook} from './workbook.mjs';
import {recordExport} from './personal-progress.mjs';

GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.min.mjs', import.meta.url).href;
const $ = id => document.getElementById(id);
const reasons = ['Damaged', 'Shortage', 'Mispick', 'Overage', 'Defective', 'Other'];
const creditReasons = ['Shortage', 'Mispick', 'Damaged', 'Defective'];
const money = new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD'});
const dollars = cents => money.format(cents / 100);
let controls = [];
let shippingControls = [];
const extraItems = [];
let invoice;
let request = 0;

function status(message = '') {
  $('status').textContent = message;
  $('status').hidden = !message;
}

function claimValues({item, qty, reason, received, credit}) {
  const affected = Number(qty.value);
  const missing = ['Shortage', 'Mispick'].includes(reason.value);
  const creditApplies = creditReasons.includes(reason.value);
  const suggestedReceived = missing ? item.quantity - affected : item.quantity + (reason.value === 'Overage' ? affected : 0);
  const receivedQuantity = Number.isFinite(received.valueAsNumber) ? received.valueAsNumber : suggestedReceived;
  const creditedQuantity = missing ? Math.max(0, item.quantity - receivedQuantity) : affected;
  const suggestedCreditCents = creditApplies
    ? Math.round(item.totalCents * creditedQuantity / item.quantity) : 0;
  const creditCents = Number.isFinite(credit.valueAsNumber) ? Math.round(credit.valueAsNumber * 100) : suggestedCreditCents;
  return {missing, creditApplies, creditedQuantity, suggestedReceived, receivedQuantity, suggestedCreditCents, creditCents};
}

function creditTotals(selected) {
  const merchandise = selected.reduce((total, row) => total + claimValues(row).creditCents, 0);
  const shipping = shippingControls.reduce((total, {include, amount}) =>
    total + (include.checked ? Math.round(Number(amount.value) * 100) : 0), 0);
  const card = invoice?.cardFee && $('card-fee').checked ? Math.round((merchandise + shipping) / 50) : 0;
  return {merchandise, shipping, card, total: merchandise + shipping + card};
}

function renderCharges() {
  $('shipping-charges').replaceChildren();
  $('shipping-note').textContent = invoice.shipping.length
    ? 'Shipping and handling are selected automatically when every item is fully credited. You can also select or adjust them manually.'
    : 'No shipping or handling charges found on this invoice.';
  shippingControls = invoice.shipping.map(charge => {
    const row = document.createElement('div');
    row.className = 'charge-row';
    const label = document.createElement('label');
    label.className = 'charge-choice';
    const include = document.createElement('input');
    include.type = 'checkbox';
    label.append(include, charge.name);
    const billed = document.createElement('small');
    billed.textContent = `Billed ${dollars(charge.totalCents)}`;
    label.append(billed);
    const amount = document.createElement('input');
    amount.type = 'number';
    amount.min = '0';
    amount.max = (charge.totalCents / 100).toFixed(2);
    amount.step = '0.01';
    amount.required = true;
    amount.value = amount.max;
    amount.setAttribute('aria-label', `Credit for ${charge.name}`);
    row.append(label, amount);
    const control = {charge, include, amount, manuallySet: false};
    include.addEventListener('input', () => { control.manuallySet = true; });
    row.addEventListener('input', update);
    $('shipping-charges').append(row);
    return control;
  });
  const {cardFee} = invoice;
  $('card-fee').checked = Boolean(cardFee);
  $('card-fee-options').hidden = $('card-summary').hidden = !cardFee;
  $('card-note').textContent = cardFee
    ? `Found ${cardFee.name} (${dollars(cardFee.totalCents)}) on the invoice. The fee credit is 2% of the merchandise, shipping, handling, and delivery surcharges being credited.`
    : '';
}

function update() {
  const selected = controls.filter(row => row.check.checked);
  const incomplete = selected.filter(row => !row.reason.value).length;
  for (const row of controls) {
    const {tr, check, qty, reason, received, credit} = row;
    row.detail.hidden = !check.checked || reason.value !== 'Mispick';
    row.fieldset.disabled = row.detail.hidden;
    tr.classList.toggle('selected', check.checked);
    qty.disabled = reason.disabled = received.disabled = credit.disabled = !check.checked;
    const values = claimValues(row);
    received.max = values.missing ? String(row.item.quantity) : '';
    received.placeholder = String(values.suggestedReceived);
    credit.placeholder = (values.suggestedCreditCents / 100).toFixed(2);
    const defaultShipped = row.shipped.length === 1 && values.creditedQuantity > 0;
    row.shipped[0].quantity.placeholder = defaultShipped ? String(values.creditedQuantity) : '';
    row.shipped[0].quantity.required = !defaultShipped;
  }
  $('all').checked = controls.length > 0 && selected.length === controls.length;
  $('all').indeterminate = selected.length > 0 && selected.length < controls.length;
  $('summary').textContent = [
    `${selected.length} of ${controls.length} lines selected`,
    incomplete ? `${incomplete} still need a reason` : '',
    extraItems.length ? `${extraItems.length} extra item${extraItems.length === 1 ? '' : 's'}` : ''
  ].filter(Boolean).join(' · ');
  const fullMerchandiseCredit = !incomplete && controls.length > 0 && selected.length === controls.length &&
    selected.every(row => {
      const values = claimValues(row);
      return row.received.validity.valid && row.credit.validity.valid &&
        (values.creditApplies || values.creditCents > 0) &&
        values.creditedQuantity >= row.item.quantity && values.creditCents >= row.item.totalCents;
    });
  for (const {include, amount, manuallySet} of shippingControls) {
    if (!manuallySet) include.checked = fullMerchandiseCredit;
    amount.disabled = !include.checked;
  }
  const totals = creditTotals(selected);
  $('merchandise-total').textContent = dollars(totals.merchandise);
  $('shipping-total').textContent = dollars(totals.shipping);
  $('card-credit').textContent = $('card-total').textContent = dollars(totals.card);
  $('credit-total').textContent = dollars(totals.total);
  $('copy').disabled = (!selected.length && !extraItems.length) || incomplete > 0;
  $('excel').disabled = incomplete > 0 || (!selected.length && !extraItems.length && !totals.shipping);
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
  tr.addEventListener('input', update);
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
  controls = [];
  shippingControls = [];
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
    if (!invoice.items.length && !invoice.shipping.length) throw new Error('No invoice lines found. Try an original Universal sales invoice PDF with selectable text.');
    controls = invoice.items.map(renderRow);
    renderCharges();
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
    status(!task || error.message.startsWith('No invoice lines') ? error.message : 'Could not open this PDF. Check that it opens and is unlocked, then try again.');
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
$('card-fee').addEventListener('change', update);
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
  for (const {include, amount} of shippingControls) {
    if (include.checked && !amount.reportValidity()) return;
  }
  const [date, shippingCenter, customer] = fields.map(field => field.value);
  const invoiceNumber = invoice.number || $('filename').textContent.replace(/\.pdf$/i, '');
  const tracking = $('tracking').value.trim();
  const header = [date, shippingCenter, customer, invoiceNumber];
  const rows = selected.flatMap(row => {
    const {item, reason, shipped} = row;
    const values = claimValues(row);
    const invoiced = [...header, item.quantity, values.receivedQuantity,
      item.code, item.name, values.creditCents / 100, reason.value, tracking];
    if (reason.value !== 'Mispick') return [invoiced];
    return [invoiced, ...shipped.map(({code, name, quantity}) => [
      ...header, 0, quantity.value === '' ? values.creditedQuantity : quantity.valueAsNumber,
      code.value, name.value, 0, reason.value, tracking
    ])];
  });
  for (const {code, name, quantity} of extraItems) {
    rows.push([...header, 0, quantity.valueAsNumber, code.value, name.value, 0, 'Mispick', tracking]);
  }
  for (const {charge, include, amount} of shippingControls) {
    if (include.checked) rows.push([...header, '', '', charge.code || '', charge.name, amount.valueAsNumber, 'Shipping & handling credit', tracking]);
  }
  if (invoice.cardFee && $('card-fee').checked) {
    const {card} = creditTotals(selected);
    rows.push([...header, '', '', invoice.cardFee.code || '', invoice.cardFee.name, card / 100, '2% of credited subtotal', tracking]);
  }
  try {
    const bytes = await makeWorkbook(window.JSZip, rows);
    const url = URL.createObjectURL(new Blob([bytes], {type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}));
    const link = document.createElement('a');
    link.href = url;
    link.download = `CRF_${customer}_${invoiceNumber}.xlsx`.replace(/[\/:*?"<>|]/g, '_');
    link.click();
    void recordExport(rows);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    status();
  } catch {
    status('Could not create the Excel file. Reload the site and try again.');
  }
});
