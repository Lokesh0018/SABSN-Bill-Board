/** Minimal Excel (.xlsx) writer, used by the bills export. */
import { zipSync, strToU8 } from 'fflate';
import { sendRaw, mbSubstr, mbLen } from '../core.js';

/** A PHP float in an xlsx cell (written with the 2-decimal number style); plain JS numbers are PHP ints. */
class XFloat { constructor(v) { this.v = v; } }
export const xFloat = v => new XFloat(Number(v));

/**
 * Minimal Excel writer: text is written as inline strings (never formulas), numbers as numbers. A cell ['b', text] is bold.
 * Cells: plain JS number = PHP int (no style), xFloat(n) = PHP float (style 2, #,##0.00), anything else = text (null → '').
 */
export function sendXlsx(filename, sheets) {
  const x = s => String(s).replace(/[^\x09\x0A\x0D\x20-퟿-�]/gu, '')
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');   // htmlspecialchars ENT_XML1|ENT_QUOTES
  const col = i => { let s = ''; for (i++; i > 0; i = Math.trunc((i - 1) / 26)) s = String.fromCharCode(65 + (i - 1) % 26) + s; return s; };
  const names = Object.keys(sheets); const n = names.length;
  const range = Array.from({ length: n }, (_, k) => k + 1);
  const z = {};
  z['[Content_Types].xml'] = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>'
    + range.map(i => '<Override PartName="/xl/worksheets/sheet' + i + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>').join('') + '</Types>';
  z['_rels/.rels'] = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>';
  z['xl/workbook.xml'] = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>'
    + range.map(i => '<sheet name="' + x(mbSubstr(names[i - 1], 0, 31)) + '" sheetId="' + i + '" r:id="rId' + i + '"/>').join('') + '</sheets></workbook>';
  z['xl/_rels/workbook.xml.rels'] = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
    + range.map(i => '<Relationship Id="rId' + i + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + i + '.xml"/>').join('')
    + '<Relationship Id="rId' + (n + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>';
  z['xl/styles.xml'] = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="3"><xf fontId="0"/><xf fontId="1" applyFont="1"/><xf fontId="0" numFmtId="4" applyNumberFormat="1"/></cellXfs></styleSheet>';
  names.forEach((sn, si) => {
    let rows = ''; const w = [];
    sheets[sn].forEach((row, ri) => {
      let cells = '';
      row.forEach((v0, ci) => {
        let v = v0;
        const ref = col(ci) + (ri + 1); const bold = Array.isArray(v); if (bold) v = v[1];
        let txt;
        if (v instanceof XFloat) { txt = String(v.v); cells += '<c r="' + ref + '" s="2"><v>' + txt + '</v></c>'; }
        else if (typeof v === 'number') { txt = String(v); cells += '<c r="' + ref + '"><v>' + txt + '</v></c>'; }
        else { txt = v === null || v === undefined ? '' : String(v); cells += '<c r="' + ref + '" t="inlineStr"' + (bold ? ' s="1"' : '') + '><is><t xml:space="preserve">' + x(txt) + '</t></is></c>'; }
        // width from what Excel SHOWS: numbers get thousands separators (Indian grouping adds the most) and 2 decimals,
        // so size them on that text, plus room for bold totals; a too-narrow number column shows ######
        const shown = v instanceof XFloat ? Number(v.v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
          : typeof v === 'number' ? Number(v).toLocaleString('en-IN') : txt;
        const pad = typeof v === 'number' || v instanceof XFloat ? 4 : 2;
        w[ci] = Math.max(w[ci] ?? 8, Math.min(60, mbLen(shown) + pad));
      });
      rows += '<row r="' + (ri + 1) + '">' + cells + '</row>';
    });
    const cols = w.length ? '<cols>' + w.map((v, i) => '<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + v + '" customWidth="1"/>').join('') + '</cols>' : '';
    z['xl/worksheets/sheet' + (si + 1) + '.xml'] = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' + cols + '<sheetData>' + rows + '</sheetData></worksheet>';
  });
  const zip = zipSync(Object.fromEntries(Object.entries(z).map(([k, v]) => [k, strToU8(v)])));
  sendRaw(Buffer.from(zip), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', { filename });
}
