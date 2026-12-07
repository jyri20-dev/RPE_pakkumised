'use strict';
// Hinnapakkumise Excel RPE põhja (templates/hinnapakkumine.xlsx) järgi.
// Põhjas: päis (logo, rekvisiidid), tabel alates reast 15 (Kood | Teenus B–F | Mõõt | Materjal | Kogus | Hind | Summa),
// eraldusjooned ridadel 31–32, vahesumma/käibemaks/kokku ridadel 33–35, jalus. Ridu lisatakse vajadusel juurde.
const { readZip, writeZip } = require('./zip');

const X = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
  .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, '');
const FIRST = 15, SLOTS = 16;               // tabeli read 15..30 põhjas
const SEP = FIRST + SLOTS;                   // 31: esimene rida pärast tabelit

// Kõik rea numbrid >= from nihutatakse delta võrra (lahtrid, valemid, liidetud alad)
function shiftRefs(str, from, delta) {
  return str.replace(/(\$?[A-Z]{1,3}\$?)(\d+)(?![\d(])/g, (m, c, r) => (+r >= from ? c + (+r + delta) : m));
}

function cell(ref, style, kind, v) {
  const s = style ? ` s="${style}"` : '';
  if (v === undefined || v === null || v === '') return `<c r="${ref}"${s}/>`;
  if (kind === 'n') return `<c r="${ref}"${s}><v>${+v}</v></c>`;
  if (kind === 'f') return `<c r="${ref}"${s}><f>${X(v.f || v)}</f>${v.v !== undefined ? `<v>${+v.v}</v>` : ''}</c>`;
  return `<c r="${ref}"${s} t="inlineStr"><is><t xml:space="preserve">${X(v)}</t></is></c>`;
}
const styleOf = (rowXml, col) => { const m = new RegExp(`<c r="${col}\\d+" s="(\\d+)"`).exec(rowXml || ''); return m ? m[1] : ''; };

// items: [{ kood, teenus, mood, materjal, kogus, hind }], meta: { nr, klient, regkood, kontakt, kuupaev, objekt, km }
function buildQuote(template, items, meta = {}) {
  const z = readZip(template);
  const sheetPath = 'xl/worksheets/sheet1.xml';
  let xml = z.get(sheetPath).toString('utf8');
  const rowRe = r => new RegExp(`<row r="${r}"[^>]*?(?:/>|>[\\s\\S]*?</row>)`);
  const rowXml = r => (rowRe(r).exec(xml) || [''])[0];

  const dataStyle = rowXml(FIRST);              // rida 15: andmerea stiilid
  const st = c => styleOf(dataStyle, c);
  const n = items.length, rowsNeeded = Math.max(n, SLOTS), delta = rowsNeeded - SLOTS;

  // 1) Ridade 31+ nihutamine allapoole (valemid, liidetud alad, mõõtmed)
  if (delta > 0) {
    xml = xml.replace(/<row r="(\d+)"([^>]*?)(\/?>)([\s\S]*?)(?=<row |<\/sheetData>)/g, (m, r, attrs, close, body) => {
      if (+r < SEP) return m;
      const nr = +r + delta;
      body = body.replace(/<c r="([A-Z]+)(\d+)"/g, (mm, c) => `<c r="${c}${nr}"`).replace(/<f>([^<]*)<\/f>/g, (mm, f) => `<f>${shiftRefs(f, SEP, delta)}</f>`);
      return `<row r="${nr}"${attrs}${close}${body}`;
    });
  }
  // Vahesumma: SUM(K15:K31) → kogu tabel
  xml = xml.replace(/SUM\(K15:K\d+\)/, `SUM(K${FIRST}:K${FIRST + rowsNeeded})`);

  // 2) Tabeli read uuesti. Pikk kirjeldus murtakse B:F alas mitmele reale (muidu lõikab „Mõõt“ selle pooleks).
  const WRAP_AT = 46;
  // Uus lahtristiil põhja stiili põhjal, millel on reamurdmine (pikk tekst mitmel real)
  const addWrapStyle = (baseIdx, align) => {
    const sx = z.get('xl/styles.xml') && z.get('xl/styles.xml').toString('utf8');
    const m = sx && /<cellXfs count="(\d+)">([\s\S]*?)<\/cellXfs>/.exec(sx);
    const xfs = m ? m[2].match(/<xf\b[^>]*?(?:\/>|>[\s\S]*?<\/xf>)/g) || [] : [];
    const base = xfs[+baseIdx]; if (!base) return baseIdx;
    const al = `<alignment ${align || 'vertical="center"'} wrapText="1"/>`;
    let clone = base.replace(/<alignment\b[^>]*\/>/, '');
    clone = /\/>$/.test(clone) ? clone.replace(/\/>$/, `>${al}</xf>`) : clone.replace(/<\/xf>$/, `${al}</xf>`);
    clone = /applyAlignment=/.test(clone) ? clone.replace(/applyAlignment="\d"/, 'applyAlignment="1"') : clone.replace('<xf ', '<xf applyAlignment="1" ');
    z.set('xl/styles.xml', sx.replace(m[0], `<cellXfs count="${xfs.length + 1}">${m[2]}${clone}</cellXfs>`));
    return String(xfs.length);
  };
  const wrapStyle = items.some(i => String(i.teenus || '').length > WRAP_AT) ? addWrapStyle(st('B')) : st('B');
  let rows = '';
  for (let i = 0; i < rowsNeeded; i++) {
    const r = FIRST + i, it = items[i];
    const codeNum = it && /^\d+$/.test(String(it.kood || '').trim());
    const lines = it ? Math.max(1, Math.ceil(String(it.teenus || '').length / WRAP_AT)) : 1;
    rows += `<row r="${r}" spans="1:14" ht="${lines > 1 ? 13 * lines + 4 : 18}" customHeight="1">` +
      cell('A' + r, st('A'), codeNum ? 'n' : 's', it ? String(it.kood || '').trim() : '') +
      cell('B' + r, lines > 1 ? wrapStyle : st('B'), 's', it ? it.teenus : '') + ['C', 'D', 'E', 'F'].map(c => cell(c + r, st('B'))).join('') +
      cell('G' + r, st('G'), 's', it ? it.mood : '') +
      cell('H' + r, st('H'), 's', it ? it.materjal : '') +
      cell('I' + r, st('I'), 'n', it ? it.kogus : '') +
      cell('J' + r, st('J'), 'n', it ? it.hind : '') +
      cell('K' + r, st('K'), 'f', it ? { f: `I${r}*J${r}`, v: Math.round(it.kogus * it.hind * 100) / 100 } : '') + '</row>';
  }
  xml = xml.replace(/<row r="(\d+)"[^>]*?(?:\/>|>[\s\S]*?<\/row>)/g, (m, r) => (+r >= FIRST && +r < SEP ? '' : m));
  const at = xml.search(new RegExp(`<row r="${SEP + delta}"`));
  xml = xml.slice(0, at) + rows + xml.slice(at);

  // 3) Liidetud alad: tabeli vanad eemaldada, iga rea B:F liita, ülejäänud nihutada
  xml = xml.replace(/<mergeCells[^>]*>([\s\S]*?)<\/mergeCells>/, (m, inner) => {
    const keep = [...inner.matchAll(/<mergeCell ref="([^"]+)"\/>/g)].map(x => x[1]).filter(ref => { const r = +ref.match(/\d+/)[0]; return r < FIRST || r >= SEP; }).map(ref => shiftRefs(ref, SEP, delta));
    for (let i = 0; i < rowsNeeded; i++) keep.push(`B${FIRST + i}:F${FIRST + i}`);
    return `<mergeCells count="${keep.length}">${keep.map(r => `<mergeCell ref="${r}"/>`).join('')}</mergeCells>`;
  });
  xml = xml.replace(/<dimension ref="([^"]+)"\/>/, (m, ref) => `<dimension ref="${shiftRefs(ref, SEP, delta)}"/>`);

  // 4) Päis: number, klient, kontakt, kuupäev, objekt; käibemaks
  const setText = (ref, text) => {
    const r = +ref.match(/\d+/)[0];
    const re = new RegExp(`<c r="${ref}"([^>]*?)(?:/>|>[\\s\\S]*?</c>)`);
    const s = (re.exec(xml) || [])[1] || '';
    const sty = (/ s="(\d+)"/.exec(s) || [])[1];
    const nc = cell(ref, sty, 's', text);
    if (re.test(xml)) xml = xml.replace(re, () => nc);
    else xml = xml.replace(rowRe(r), m => m.replace('</row>', () => nc + '</row>'));
  };
  if (meta.draft || meta.nr) setText('K5', (meta.draft ? 'MUSTAND · ' : '') + 'Hinnapakkumine nr. ' + (meta.nr || ''));
  if (meta.klient) setText('I6', meta.klient);
  if (meta.regkood) setText('J7', meta.regkood);
  if (meta.kontakt) setText('J8', meta.kontakt);
  setText('J9', meta.kuupaev || '');
  setText('A12', 'OBJEKT: ' + (meta.objekt || ''));
  // Lühikokkuvõte (mida soovitakse, mida pakume, mis on hinnas) objekti all, rida 13 kogu laiuses
  const kv = (Array.isArray(meta.kokkuvote) ? meta.kokkuvote : meta.kokkuvote ? [meta.kokkuvote] : []).map(x => String(x).trim()).filter(Boolean);
  if (kv.length) {
    const sty = addWrapStyle(st('B'), 'vertical="top" horizontal="left"');
    const text = kv.join('\n');
    const re13 = /<c r="A13"([^>]*?)(?:\/>|>[\s\S]*?<\/c>)/;
    const nc = cell('A13', sty, 's', text);
    if (re13.test(xml)) xml = xml.replace(re13, () => nc);
    else if (rowRe(13).test(xml)) xml = xml.replace(rowRe(13), m => m.replace(/(<row r="13"[^>]*?)(\/?)>/, (mm, a, sl) => sl ? `${a}>${nc}</row>` : `${a}>${nc}`));
    const lines = kv.reduce((t, l) => t + Math.max(1, Math.ceil(l.length / 118)), 0);
    xml = xml.replace(/<row r="13"([^>]*?)>/, (m, a) => `<row r="13"${a.replace(/\s*(ht|customHeight)="[^"]*"/g, '')} ht="${lines * 13 + 8}" customHeight="1">`);
    xml = /<mergeCell ref="B13:K13"\/>/.test(xml) ? xml.replace('<mergeCell ref="B13:K13"/>', '<mergeCell ref="A13:K13"/>')
      : xml.replace(/<mergeCells count="(\d+)">/, (m, n) => `<mergeCells count="${+n + 1}"><mergeCell ref="A13:K13"/>`);
    // B13…K13 tühjad lahtrid liidetud alas jäävad, A13 kannab teksti
  }
  if (meta.km !== undefined && meta.km !== null && meta.km !== '') xml = xml.replace(new RegExp(`(<c r="I${34 + delta}"[^>]*>)<v>[^<]*</v>`), (m, a) => `${a}<v>${(+meta.km) / 100}</v>`);
  // Põhja vanad arvutatud väärtused eemaldada ja kokkuvõtte väärtused kirjutada (eelvaated ja LibreOffice näitavad muidu põhja summasid)
  const kmCell = new RegExp(`<c r="I${34 + delta}"[^>]*>(?:<f>[^<]*</f>)?<v>([^<]*)</v>`).exec(xml);
  const kmRate = kmCell && isFinite(+kmCell[1]) ? +kmCell[1] : 0.24;
  const sub = Math.round(items.reduce((t, i) => t + i.kogus * i.hind, 0) * 100) / 100;
  const vat = Math.round(sub * kmRate * 100) / 100;
  const known = { [`K${33 + delta}`]: sub, [`K${34 + delta}`]: vat, [`J${35 + delta}`]: Math.round((sub + vat) * 100) / 100, [`K${35 + delta}`]: Math.round((sub + vat) * 100) / 100 };
  xml = xml.replace(/<c r="([A-Z]+)(\d+)"([^>]*)>(<f[^>]*>[^<]*<\/f>|<f[^>]*\/>)<v>[^<]*<\/v><\/c>/g, (m, c, r, a, f) => {
    if (+r >= FIRST && +r < SEP + delta) return m;            // tabeli read: väärtus juba õige
    const ref = c + r, val = known[ref];
    const a2 = a.replace(/\s*t="(str|e|b)"/, '');
    return val !== undefined ? `<c r="${ref}"${a2}>${f}<v>${val}</v></c>` : `<c r="${ref}"${a2}>${f}</c>`;
  });
  // Käsitsi lehevahetused nihkuvad koos ridadega
  if (delta > 0) xml = xml.replace(/<brk id="(\d+)"/g, (m, r) => (+r >= SEP ? `<brk id="${+r + delta}"` : m));
  xml = xml.replace(/ topLeftCell="[^"]*"/, '');
  // Prindib ühe lehe laiuselt (põhja veerg K jäi muidu A4-lt üle teisele lehele)
  if (!/<sheetPr\b/.test(xml)) xml = xml.replace(/(<worksheet\b[^>]*>)/, '$1<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>');
  else if (!/fitToPage=/.test(xml)) xml = xml.replace(/<sheetPr\b([^>]*?)(\/?)>/, (m, a, sl) => sl ? `<sheetPr${a}><pageSetUpPr fitToPage="1"/></sheetPr>` : `<sheetPr${a}><pageSetUpPr fitToPage="1"/>`);
  xml = xml.replace(/<pageSetup\b([^>]*?)\/>/, (m, a) => `<pageSetup${a.replace(/\s*(?:fitToWidth|fitToHeight|scale)="[^"]*"/g, '')} fitToWidth="1" fitToHeight="0"/>`);
  z.set(sheetPath, xml);

  // 5) Valemid arvutatakse avamisel; calcChain eemaldatakse
  let wb = z.get('xl/workbook.xml').toString('utf8');
  if (delta > 0) wb = wb.replace(/(<definedName[^>]*>)([^<]*)(<\/definedName>)/g, (m, a, ref, b) => a + shiftRefs(ref, SEP, delta) + b);
  wb = /<calcPr\b/.test(wb) ? wb.replace(/<calcPr\b([^>]*?)\/?>/, (m, a) => `<calcPr${a.replace(/\s*fullCalcOnLoad="[^"]*"/, '')} fullCalcOnLoad="1"/>`) : wb.replace('</workbook>', '<calcPr fullCalcOnLoad="1"/></workbook>');
  z.set('xl/workbook.xml', wb);
  z.delete('xl/calcChain.xml');
  z.set('[Content_Types].xml', z.get('[Content_Types].xml').toString('utf8').replace(/<Override[^>]*calcChain[^>]*\/>/, ''));
  const rels = z.get('xl/_rels/workbook.xml.rels');
  if (rels) z.set('xl/_rels/workbook.xml.rels', rels.toString('utf8').replace(/<Relationship[^>]*calcChain[^>]*\/>/, ''));
  return writeZip(z);
}

module.exports = { buildQuote };
