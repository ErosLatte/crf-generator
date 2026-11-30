export function parseInvoice(pages) {
  const items = [];
  const text = [];
  let customer;
  const trackingNumbers = new Set();
  for (const page of pages) {
    const lines = [];
    const fragments = page.items.filter(part => part.str?.trim()).sort((a, b) => b.transform[5] - a.transform[5]);
    for (const part of fragments) {
      const [, , , , x, y] = part.transform;
      if (!lines.length || Math.abs(lines.at(-1).y - y) > 2) lines.push({y, parts: []});
      lines.at(-1).parts.push({x, value: part.str.trim()});
    }
    let columns;
    let trackingColumn;
    let previous;
    for (const {parts} of lines) {
      parts.sort((a, b) => a.x - b.x);
      const line = parts.map(part => part.value).join(' ');
      text.push(line);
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
        columns = positions;
        previous = undefined;
        continue;
      }
      if (!columns) continue;
      if (/^(Packing List Reference|Remit Payment|Subtotal|NO RETURNS)/i.test(line)) break;
      const [, vendor, description, quantity, price] = columns;
      const read = (start, end) => parts.filter(part => part.x >= start - 2 && part.x < end - 2).map(part => part.value).join(' ');
      const code = read(columns[0], vendor);
      const vendorCode = read(vendor, description);
      const name = read(description, quantity);
      const qty = read(quantity, price);
      const costs = parts.filter(part => part.x >= price - 2 && /^\$[\d,.]+$/.test(part.value));
      if (code && name && /^\d[\d,]*$/.test(qty) && costs.length >= 2) {
        previous = {code, vendorCode, name, quantity: Number(qty.replaceAll(',', '')), totalCents: Number(costs.at(-1).value.replace(/[^0-9]/g, ''))};
        items.push(previous);
      } else if (previous && !code && !qty && !costs.length && parts.every(part => part.x >= vendor - 2 && part.x < quantity - 2)) {
        if (name) previous.name += ' ' + name;
        if (vendorCode) previous.vendorCode += vendorCode.replaceAll(' ', '');
      } else {
        previous = undefined;
      }
    }
  }
  const combined = text.join('\n');
  const number = combined.match(/\bSINV[-–]\s*\d+\b/i)?.[0].replace(/[–\s]/g, char => char === '–' ? '-' : '');
  const date = combined.match(/^.*?\bDate:\s*(\d{1,2}\/\d{1,2}\/\d{4})/m)?.[1];
  return {number, date, customer, tracking: [...trackingNumbers].join(', '), items};
}
