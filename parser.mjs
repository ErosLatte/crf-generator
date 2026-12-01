const money = /^(?:\$\s*)?\d[\d,]*\.\d{2}$/;
const cents = value => Number(value.replace(/[^0-9]/g, ''));
const chargeType = name => {
  if (/^(?:\d+(?:\.\d+)?\s*%\s*)?cash discount reversal\s*:?$/i.test(name)) return 'card';
  if (/\b(?:credit[ -]?card|card (?:processing|payment)|c\s*\.?\s*c\.?|merchant)\b/i.test(name) &&
      /\b(?:fee|surcharge|processing|charge)\b|%/i.test(name)) return 'card';
  if (/^(?:shipping(?:\s*(?:&|and|\/)\s*handling)?|s\s*&\s*h|handling|freight|extended area|delivery|fuel)(?:\s+(?:fee|charge|surcharge|cost)s?)?\s*:?$/i.test(name)) return 'shipping';
};

export function parseInvoice(pages) {
  const items = [];
  const charges = [];
  const text = [];
  let customer;
  let taxCents = 0;
  const trackingNumbers = new Set();
  for (const page of pages) {
    const lines = [];
    const fragments = page.items.filter(part => part.str?.trim()).sort((a, b) => b.transform[5] - a.transform[5]);
    for (const part of fragments) {
      const [, , , , x, y] = part.transform;
      if (!lines.length || Math.abs(lines.at(-1).y - y) > 2) lines.push({y, parts: []});
      lines.at(-1).parts.push({x, end: x + part.width, value: part.str.trim()});
    }
    let columns;
    let trackingColumn;
    let previous;
    let footer = false;
    for (const {parts} of lines) {
      parts.sort((a, b) => a.x - b.x);
      const line = parts.map(part => part.value).join(' ');
      text.push(line);
      if (/^(Packing List Reference|NO RETURNS)/i.test(line)) break;
      if (!customer && /^\d+-\d{3}$/.test(parts[0].value)) customer = parts[0].value;
      if (trackingColumn !== undefined && /^\d+-\d{3}$/.test(parts[0].value)) {
        const tracking = parts.filter(part => part.x >= trackingColumn - 3).map(part => part.value).join(' ');
        if (/\d/.test(tracking)) trackingNumbers.add(tracking);
        trackingColumn = undefined;
      }
      const trackingHeader = parts.find(part => /^Tracking\s*#$/i.test(part.value));
      if (trackingHeader) trackingColumn = trackingHeader.x;

      const header = ['Item No.', 'Vendor No.', 'Item/Description', 'Qty.', 'Unit Price'];
      const positions = header.map(label => parts.find(part => part.value === label)?.x);
      if (positions.every(value => value !== undefined)) {
        const total = parts.find(part => part.value === 'Total');
        const discount = parts.find(part => /^Disc\.?$/.test(part.value));
        columns = {positions, totalBoundary: total && discount ? (discount.end + total.end) / 2 : undefined};
        previous = undefined;
        continue;
      }

      if (parts.some(part => /^(?:Remit Payment|Subtotal\s*:)/i.test(part.value))) footer = true;
      if (footer) {
        const amount = parts.at(-1);
        const label = parts.slice(0, -1).find(part => chargeType(part.value));
        if (label && money.test(amount.value) && amount.x > label.x) {
          const entry = {name: label.value.replace(/:$/, ''), type: chargeType(label.value), totalCents: cents(amount.value)};
          // Some layouts repeat a line-item charge in the footer.
          if (!charges.some(charge => charge.type === entry.type && charge.totalCents === entry.totalCents &&
              charge.name.toLowerCase() === entry.name.toLowerCase())) charges.push(entry);
        }
        if (parts.some(part => /^Tax\s*:/i.test(part.value)) && money.test(amount.value)) taxCents = cents(amount.value);
        continue;
      }

      if (!columns) continue;
      const [item, vendor, description, quantity, price] = columns.positions;
      const read = (start, end) => parts.filter(part => part.x >= start - 2 && part.x < end - 2).map(part => part.value).join(' ');
      const code = read(item, vendor);
      const vendorCode = read(vendor, description);
      const name = read(description, quantity);
      const qty = read(quantity, price);
      const costs = parts.filter(part => part.x >= price - 2 && money.test(part.value));
      const total = columns.totalBoundary === undefined ? costs.at(-1) : costs.find(part => part.end > columns.totalBoundary);
      const type = chargeType(name);
      if (name && type && total) {
        previous = {type, code, name, totalCents: cents(total.value)};
        charges.push(previous);
      } else if (code && name && /^\d[\d,]*$/.test(qty) && Number(qty.replaceAll(',', '')) > 0) {
        previous = {code, vendorCode, name, quantity: Number(qty.replaceAll(',', '')), totalCents: total ? cents(total.value) : 0};
        items.push(previous);
      } else if (previous && !code && !qty && !costs.length && parts.every(part => part.x >= vendor - 2 && part.x < quantity - 2)) {
        if (name) previous.name += ' ' + name;
        if (vendorCode && previous.vendorCode !== undefined) previous.vendorCode += vendorCode.replaceAll(' ', '');
      } else {
        previous = undefined;
      }
    }
  }
  const combined = text.join('\n');
  const number = combined.match(/\bSINV[-–]\s*\d+\b/i)?.[0].replace(/\s/g, '').replace('–', '-').toUpperCase();
  const date = combined.match(/^.*?\bDate:\s*(\d{1,2}\/\d{1,2}\/\d{4})/m)?.[1];
  const shipping = charges.filter(charge => charge.type === 'shipping' && charge.totalCents > 0);
  const cardFees = charges.filter(charge => charge.type === 'card' && charge.totalCents > 0);
  const merchandise = items.reduce((total, item) => total + item.totalCents, 0);
  const delivery = shipping.reduce((total, charge) => total + charge.totalCents, 0);
  const cardFee = cardFees.find(fee => {
    const rate = fee.name.match(/(\d+(?:\.\d+)?)\s*%/);
    if (rate) return Number(rate[1]) === 2;
    return [merchandise, merchandise + delivery, merchandise + taxCents, merchandise + delivery + taxCents]
      .some(base => Math.round(base / 50) === fee.totalCents);
  });
  return {number, date, customer, tracking: [...trackingNumbers].join(', '), items, shipping, cardFee};
}
