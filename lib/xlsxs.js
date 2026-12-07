'use strict';
// Kujundusega xlsx kirjutaja (ilma sõltuvusteta): lahtrite font (paks, kaldkiri, suurus, värv), täide, äärised,
// murtud tekst, joondus, numbrivormingud, ühendatud lahtrid, veerulaiused, rea kõrgused, külmutatud päis, valemid.
// Kasutus: const b = new Book(); const s = b.sheet('Leht', { widths: [30, 80] }); s.set(1, 1, 'Tekst', { b: true }); b.toBuffer()
const { writeZip } = require('./zip');

const X = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '');
const col = i => { let s = ''; while (i > 0) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
const argb = c => { const h = String(c || '').replace('#', '').toUpperCase(); return h.length === 6 ? 'FF' + h : h || 'FF000000'; };

class Sheet {
  constructor(name, o = {}) { this.name = String(name).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31); this.cells = new Map(); this.merges = []; this.widths = o.widths || []; this.heights = {}; this.freeze = o.freeze || null; }
  // r, c 1-põhised; v: tekst, arv, { f: 'VALEM' } või null; st: stiil
  set(r, c, v, st) { this.cells.set(r + ':' + c, { r, c, v, st: st || null }); return this; }
  merge(r1, c1, r2, c2) { if (r2 > r1 || c2 > c1) this.merges.push(`${col(c1)}${r1}:${col(c2)}${r2}`); return this; }
  height(r, h) { this.heights[r] = h; return this; }
}

class Book {
  constructor(o = {}) { this.sheets = []; this.font = o.font || 'Arial'; this.size = o.size || 10; }
  sheet(name, o) { const s = new Sheet(name, o); this.sheets.push(s); return s; }
  toBuffer() {
    const fonts = [], fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'], borders = ['<border><left/><right/><top/><bottom/><diagonal/></border>'], fmts = [], xfs = [];
    const idx = (arr, x) => { let i = arr.indexOf(x); if (i < 0) { arr.push(x); i = arr.length - 1; } return i; };
    const fontXml = st => `<font>${st.b ? '<b/>' : ''}${st.i ? '<i/>' : ''}<sz val="${st.sz || this.size}"/><color rgb="${argb(st.color || '000000')}"/><name val="${X(this.font)}"/></font>`;
    idx(fonts, fontXml({}));
    const fmtId = f => { if (!f) return 0; const builtIn = { '0': 1, '0.00': 2, '#,##0': 3, '#,##0.00': 4, '0%': 9, '0.00%': 10 }; if (builtIn[f] !== undefined) return builtIn[f]; return 164 + idx(fmts, f); };
    const xfKey = new Map(); xfs.push('<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>');
    const styleId = st => {
      if (!st) return 0;
      const k = JSON.stringify(st); if (xfKey.has(k)) return xfKey.get(k);
      const fo = idx(fonts, fontXml(st));
      const fi = st.fill ? idx(fills, `<fill><patternFill patternType="solid"><fgColor rgb="${argb(st.fill)}"/><bgColor indexed="64"/></patternFill></fill>`) : 0;
      const bc = argb(st.borderColor || 'B7C2CC');
      const bo = st.border ? idx(borders, `<border><left style="thin"><color rgb="${bc}"/></left><right style="thin"><color rgb="${bc}"/></right><top style="thin"><color rgb="${bc}"/></top><bottom style="thin"><color rgb="${bc}"/></bottom><diagonal/></border>`) : 0;
      const nf = fmtId(st.fmt);
      const al = st.wrap || st.h || st.v ? `<alignment${st.h ? ` horizontal="${st.h}"` : ''} vertical="${st.v || 'top'}"${st.wrap ? ' wrapText="1"' : ''}/>` : '';
      xfs.push(`<xf numFmtId="${nf}" fontId="${fo}" fillId="${fi}" borderId="${bo}" xfId="0" applyFont="1"${fi ? ' applyFill="1"' : ''}${bo ? ' applyBorder="1"' : ''}${nf ? ' applyNumberFormat="1"' : ''}${al ? ' applyAlignment="1">' + al + '</xf>' : '/>'}`);
      xfKey.set(k, xfs.length - 1); return xfs.length - 1;
    };
    const sheetXml = sh => {
      const rows = new Map();
      for (const c of sh.cells.values()) { if (!rows.has(c.r)) rows.set(c.r, []); rows.get(c.r).push(c); }
      const body = [...rows.keys()].sort((a, b) => a - b).map(r => {
        const cs = rows.get(r).sort((a, b) => a.c - b.c).map(c => {
          const ref = col(c.c) + r, s = styleId(c.st), sa = s ? ` s="${s}"` : '';
          const v = c.v;
          if (v === null || v === undefined || v === '') return `<c r="${ref}"${sa}/>`;
          if (typeof v === 'number') return isFinite(v) ? `<c r="${ref}"${sa}><v>${v}</v></c>` : `<c r="${ref}"${sa}/>`;
          if (typeof v === 'object' && v.f) return `<c r="${ref}"${sa}><f>${X(String(v.f).replace(/^=/, ''))}</f></c>`;
          return `<c r="${ref}"${sa} t="inlineStr"><is><t xml:space="preserve">${X(v)}</t></is></c>`;
        }).join('');
        const h = sh.heights[r]; return `<row r="${r}"${h ? ` ht="${h}" customHeight="1"` : ''}>${cs}</row>`;
      }).join('');
      const cols = sh.widths.map((w, i) => w ? `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>` : '').join('');
      const fr = sh.freeze ? (() => { const m = /^([A-Z]+)(\d+)$/.exec(sh.freeze); const y = +m[2] - 1; return y > 0 ? `<sheetViews><sheetView workbookViewId="0"><pane ySplit="${y}" topLeftCell="${sh.freeze}" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` : ''; })() : '<sheetViews><sheetView workbookViewId="0"/></sheetViews>';
      return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${fr}<sheetFormatPr defaultRowHeight="15"/>${cols ? `<cols>${cols}</cols>` : ''}<sheetData>${body}</sheetData>${sh.merges.length ? `<mergeCells count="${sh.merges.length}">${sh.merges.map(m => `<mergeCell ref="${m}"/>`).join('')}</mergeCells>` : ''}<pageMargins left="0.5" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="landscape" fitToWidth="1" fitToHeight="0"/></worksheet>`;
    };
    const sheetXmls = this.sheets.map(sheetXml); // stiilid kogutakse siin
    const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${fmts.length ? `<numFmts count="${fmts.length}">${fmts.map((f, i) => `<numFmt numFmtId="${164 + i}" formatCode="${X(f)}"/>`).join('')}</numFmts>` : ''}<fonts count="${fonts.length}">${fonts.join('')}</fonts><fills count="${fills.length}">${fills.join('')}</fills><borders count="${borders.length}">${borders.join('')}</borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xfs.length}">${xfs.join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
    const n = this.sheets.length;
    const files = new Map([
      ['[Content_Types].xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>${this.sheets.map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join('')}<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
      ['_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
      ['xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${this.sheets.map((s, i) => `<sheet name="${X(s.name)}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('')}</sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`],
      ['xl/_rels/workbook.xml.rels', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${this.sheets.map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`).join('')}<Relationship Id="rId${n + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`],
      ['xl/styles.xml', styles],
    ]);
    sheetXmls.forEach((x, i) => files.set(`xl/worksheets/sheet${i + 1}.xml`, x));
    return writeZip(files);
  }
}

module.exports = { Book, col };
