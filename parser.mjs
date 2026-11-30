export function parseInvoice(pages) {
  const items = [];
  const text = [];
  const trackingNumbers = new Set();
  let customer;

  for (const page of pages) {
    const lines = [];
    const fragments = page.items
      .filter(part => part.str?.trim())
      .sort((a, b) => b.transform[5] - a.transform[5]);

    for (const part of fragments) {
      const [, , , , x, y] = part.transform;
      if (!lines.length || Math.abs(lines.at(-1).y - y) > 2) {
        lines.push({ y, parts: [] });
      }
      lines.at(-1).parts.push({ x, value: part.str.trim() });
    }

    let columns;
    let totalStart;
    let trackingColumn;
    let previous;

    for (const { parts } of lines) {
      parts.sort((a, b) => a.x - b.x);
      const line = parts.map(part => part.value).join(' ');
      text.push(line);

      const customerRow = /^\d+-\d{3}$/.test(parts[0].value);
      if (customerRow) {
        customer ||= parts[0].value;
        if (trackingColumn !== undefined) {
          const tracking = parts
            .filter(part => part.x >= trackingColumn - 3)
            .map(part => part.value)
            .join(' ');
          if (/\d/.test(tracking)) trackingNumbers.add(tracking);
          trackingColumn = undefined;
        }
      }

      const trackingHeader = parts.find(part => /^Tracking\s*#$/i.test(part.value));
      if (trackingHeader) trackingColumn = trackingHeader.x;

      const labels = ['Item No.', 'Vendor No.', 'Item/Description', 'Qty.', 'Unit Price'];
      const positions = labels.map(label => parts.find(part => part.value === label)?.x);
      if (positions.every(position => position !== undefined)) {
        columns = positions;
        const discount = parts.find(part => /^Disc\.?$/i.test(part.value));
        const total = parts.find(part => /^Total$/i.test(part.value));
        totalStart = total && discount ? discount.x + 2 : undefined;
        previous = undefined;
        continue;
      }

      if (!columns) continue;
      if (/^(Packing List Reference|Remit Payment|Subtotal|NO RETURNS)/i.test(line)) break;

      const [item, vendor, description, quantity, price] = columns;
      const read = (start, end) => parts
        .filter(part => part.x >= start - 2 && part.x < end - 2)
        .map(part => part.value)
        .join(' ');

      const code = read(item, vendor);
      const vendorCode = read(vendor, description);
      const name = read(description, quantity);
      const qty = read(quantity, price);
      const invoicedQuantity = Number(qty.replaceAll(',', ''));

      if (code && name && /^\d[\d,]*$/.test(qty) && invoicedQuantity > 0) {
        const amounts = parts.filter(part =>
          part.x >= (totalStart ?? price - 2) &&
          /^\$\s*[\d,]+\.\d{2}$/.test(part.value)
        );
        const total = totalStart !== undefined || amounts.length >= 2
          ? amounts.at(-1)?.value
          : undefined;

        previous = {
          code,
          vendorCode,
          name,
          quantity: invoicedQuantity,
          totalCents: total ? Number(total.replace(/\D/g, '')) : 0
        };
        items.push(previous);
      } else if (
        previous && !code && !qty &&
        parts.every(part => part.x >= vendor - 2 && part.x < quantity - 2)
      ) {
        if (name) previous.name += ' ' + name;
        if (vendorCode) previous.vendorCode += vendorCode.replaceAll(' ', '');
      } else {
        previous = undefined;
      }
    }
  }

  const combined = text.join('\n');
  const number = combined.match(/\bSINV[-–]\s*\d+\b/i)?.[0]
    .replace(/–/g, '-')
    .replace(/\s/g, '');
  const date = combined.match(/^.*?\bDate:\s*(\d{1,2}\/\d{1,2}\/\d{4})/m)?.[1];

  return { number, date, customer, tracking: [...trackingNumbers].join(', '), items };
}