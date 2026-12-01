export const headings = ['DATE', 'SHIPPING CENTER', 'CUST#', 'SINV#', 'Invoiced QTY', 'Received QTY', 'CODE', 'ITEM NAME', 'CREDIT($ AMOUNT)', 'REASON', 'TRACKING'];

const escape = value => String(value).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/[<>&]/g, char => ({'<':'&lt;', '>':'&gt;', '&':'&amp;'}[char]));
const sheetNamespace = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const relNamespace = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const contentBase = 'application/vnd.openxmlformats-officedocument.spreadsheetml';
const excelDate = iso => Date.parse(iso + 'T00:00:00Z') / 86400000 + 25569;

export async function makeWorkbook(Zip, rows) {
  const zip = new Zip();
  zip.file('[Content_Types].xml', `<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="${contentBase}.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="${contentBase}.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="${contentBase}.styles+xml"/>
  </Types>`);
  const relationships = entries => `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${entries.map(([type, target], index) =>
    `<Relationship Id="rId${index + 1}" Type="${relNamespace}/${type}" Target="${target}"/>`).join('')}</Relationships>`;
  zip.file('_rels/.rels', relationships([['officeDocument', 'xl/workbook.xml']]));
  zip.file('xl/_rels/workbook.xml.rels', relationships([['worksheet', 'worksheets/sheet1.xml'], ['styles', 'styles.xml']]));
  zip.file('xl/workbook.xml', `<workbook xmlns="${sheetNamespace}" xmlns:r="${relNamespace}"><sheets><sheet name="CRF" sheetId="1" r:id="rId1"/></sheets></workbook>`);
  zip.file('xl/styles.xml', `<styleSheet xmlns="${sheetNamespace}">
    <fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>
    <fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>
    <borders count="1"><border/></borders>
    <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
    <cellXfs count="5"><xf xfId="0"/><xf xfId="0" numFmtId="14" applyNumberFormat="1"/><xf xfId="0" numFmtId="7" applyNumberFormat="1"/><xf xfId="0" fontId="1" applyFont="1"/><xf xfId="0" fontId="1" numFmtId="7" applyFont="1" applyNumberFormat="1"/></cellXfs>
    <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
  </styleSheet>`);
  const content = [headings, ...rows].map((row, index) => {
    const cells = row.map((value, column) => {
      const ref = String.fromCharCode(65 + column) + (index + 1);
      if (index && column === 0) return `<c r="${ref}" s="1"><v>${excelDate(value)}</v></c>`;
      if (index && typeof value === 'number') return `<c r="${ref}" s="${column === 8 ? 2 : 0}"><v>${value}</v></c>`;
      return `<c r="${ref}" s="${index ? 0 : 3}" t="inlineStr"><is><t xml:space="preserve">${escape(value)}</t></is></c>`;
    }).join('');
    return `<row r="${index + 1}">${cells}</row>`;
  }).join('');
  const lastLine = rows.length + 1;
  const totalRow = lastLine + 1;
  const totalCents = rows.reduce((total, row) => total + Math.round(row[8] * 100), 0);
  const total = `<row r="${totalRow}"><c r="H${totalRow}" s="3" t="inlineStr"><is><t>TOTAL CREDIT</t></is></c><c r="I${totalRow}" s="4"><f>ROUND(SUM(I2:I${lastLine}),2)</f><v>${totalCents / 100}</v></c></row>`;
  const widths = [14, 23, 16, 18, 16, 16, 18, 65, 23, 20, 26];
  const columns = widths.map((width, index) => `<col min="${index + 1}" max="${index + 1}" width="${width}" customWidth="1"/>`).join('');
  zip.file('xl/worksheets/sheet1.xml', `<worksheet xmlns="${sheetNamespace}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${columns}</cols><sheetData>${content}${total}</sheetData></worksheet>`);
  return zip.generateAsync({type:'uint8array', compression:'DEFLATE'});
}
