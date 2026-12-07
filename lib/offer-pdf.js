'use strict';
// Pakkumine PDF-ina RPE Exceli põhja ilmega: sama logo ja ikoonide riba, rekvisiidid, OBJEKT, lühikokkuvõte,
// read (Kood, Teenus, Mõõt, Kogus, Hind, Summa), vahesumma, käibemaks, KOKKU ja jalus.
// Firma andmed ja pildid võetakse Exceli põhjast (Märgiloendi „Exceli põhi“), nii et põhja vahetus muudab ka PDF-i.
const { readZip } = require('./zip');
const { Pdf, wrap } = require('./pdfw');
const { offerQuoteItems } = require('./offer-excel');

const ORANGE = '#f39200', INK = '#1d1d1b', MUT = '#55524d', LINE = '#1d1d1b';
const money = v => (Math.round((+v || 0) * 100) / 100).toLocaleString('et-EE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const qty = v => (Math.round((+v || 0) * 100) / 100).toLocaleString('et-EE', { maximumFractionDigits: 2 });

// Exceli põhjast: lahtrite tekstid ja pildid (logo = laiuse ja kõrguse suhe < 5, ikoonide riba = väga lai)
function templateInfo(template) {
  const z = readZip(template);
  const ss = (z.get('xl/sharedStrings.xml') || Buffer.from('')).toString('utf8');
  const strings = [...ss.matchAll(/<si>([\s\S]*?)<\/si>/g)].map(m => [...m[1].matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map(t => t[1]).join(''))
    .map(s => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#(\d+);/g, (m, n) => String.fromCharCode(+n)).replace(/ /g, ' ').replace(/ {2,}/g, ' ').trim());
  const sheet = (z.get('xl/worksheets/sheet1.xml') || Buffer.from('')).toString('utf8');
  const cellText = ref => { const m = new RegExp(`<c r="${ref}"([^>]*)>(?:<f>[^<]*</f>)?<v>([^<]*)</v>`).exec(sheet) || new RegExp(`<c r="${ref}"[^>]*t="inlineStr"[^>]*><is><t[^>]*>([^<]*)</t>`).exec(sheet); if (!m) return ''; if (m.length === 2) return m[1]; return /t="s"/.test(m[1]) ? strings[+m[2]] || '' : m[2]; };
  const imgs = [];
  for (const k of z.keys()) if (/^xl\/media\/.+\.jpe?g$/i.test(k)) imgs.push(z.get(k));
  return {
    firma: cellText('A6') || 'RPE Liikluskorraldus OÜ',
    rekv: ['A7', 'A8', 'A9', 'A10'].map(cellText).filter(Boolean),
    jalus: ['A37', 'A38', 'A39'].map(cellText).filter(Boolean),
    veeb: cellText('I39') || 'www.rpe.ee',
    imgs
  };
}

function offerPdf(template, o, prices, opt = {}) {
  const { items, meta } = offerQuoteItems(o, prices, opt);
  if (!items.length) { const e = new Error('Pakkumises pole ühtegi pakutud rida.'); e.code = 400; throw e; }
  const T = templateInfo(template);
  const heading = (meta.draft ? 'MUSTAND · ' : '') + 'Hinnapakkumine';
  const doc = new Pdf({ title: heading + ' ' + (meta.nr || '') });
  let banner = null, logo = null;
  T.imgs.forEach((b, i) => { try { const inf = doc.addJpeg('Im' + i, b); const r = inf.w / inf.h; if (r > 5 && !banner) banner = Object.assign({ n: 'Im' + i }, inf); else if (r <= 5 && !logo) logo = Object.assign({ n: 'Im' + i }, inf); } catch (e) { /* mitte JPEG */ } });

  const L = 40, R = 555, Wd = R - L, BOTTOM = 770;
  const cols = [{ k: 'kood', t: 'Kood', w: 40, a: 'left' }, { k: 'teenus', t: 'Teenus / Toode / Kirjeldus', w: 245, a: 'left' }, { k: 'mood', t: 'Mõõt', w: 45, a: 'center' }, { k: 'kogus', t: 'Kogus', w: 50, a: 'right' }, { k: 'hind', t: 'Hind', w: 65, a: 'right' }, { k: 'summa', t: 'Summa', w: 70, a: 'right' }];
  let x0 = L; for (const c of cols) { c.x = x0; x0 += c.w; }
  const cx = c => c.a === 'right' ? c.x + c.w - 4 : c.a === 'center' ? c.x + c.w / 2 : c.x + 4;

  let pg = doc.page(), y = 28, pageNo = 1;
  const footer = (p, last) => {
    if (last) { let fy = 790; for (const l of T.jalus) { p.text(L, fy, l, { size: 8.5, color: MUT }); fy += 11; } p.text(R, 812, T.veeb, { size: 13, bold: true, color: ORANGE, align: 'right' }); }
    p.text(R, 825, `Lk ${pageNo}`, { size: 7.5, color: MUT, align: 'right' });
  };
  const tableHead = () => {
    pg.line(L, y, R, y, { w: 0.8, color: LINE }); y += 7;
    for (const c of cols) pg.text(cx(c), y, c.t, { size: 8.5, bold: true, align: c.a, color: INK });
    y += 15; pg.line(L, y, R, y, { w: 0.8, color: LINE }); y += 6;
  };

  // päis
  if (banner) { const h = Wd * banner.h / banner.w; pg.image(banner.n, L, y, Wd, h); y += h + 10; }
  if (logo) { const w = 130, h = w * logo.h / logo.w; pg.image(logo.n, L, y, w, h); pg.text(R, y + h / 2 - 8, heading + ' nr. ' + (meta.nr || ''), { size: 16, bold: true, color: ORANGE, align: 'right' }); y += h + 12; }
  else { pg.text(R, y, heading + ' nr. ' + (meta.nr || ''), { size: 16, bold: true, color: ORANGE, align: 'right' }); y += 30; }
  const top = y;
  pg.text(L, y, T.firma, { size: 11.5, bold: true, color: INK }); y += 17;
  for (const l of T.rekv) { pg.text(L, y, l, { size: 8.5, color: INK }); y += 12; }
  let ry = top; const RX = 330;
  if (meta.klient) { ry = pg.para(RX, ry, meta.klient, { size: 11.5, bold: true, width: R - RX, color: INK }) + 4; }
  for (const [lab, v] of [['Registrikood:', meta.regkood], ['Kontaktisik:', meta.kontakt], ['Kuupäev:', meta.kuupaev]]) { pg.text(RX, ry, lab, { size: 8.5, color: MUT }); pg.text(RX + 70, ry, v || '', { size: 8.5, color: INK }); ry += 12; }
  y = Math.max(y, ry) + 14;
  y = pg.para(L, y, 'OBJEKT: ' + (meta.objekt || ''), { size: 10.5, bold: true, color: ORANGE, width: Wd, lh: 13.5 }) + 6;

  // kokkuvõte
  const kv = meta.kokkuvote || [];
  if (kv.length) {
    const blocks = kv.map(l => { const m = /^([^:]{3,20}):\s*(.*)$/.exec(l); return m ? { lab: m[1], txt: m[2] } : { lab: '', txt: l }; });
    const LW = 78;
    const h = blocks.reduce((t, b) => t + wrap(b.txt, 8.5, false, Wd - 20 - (b.lab ? LW : 0)).length * 11.2 + 3, 0) + 14;
    pg.rect(L, y, Wd, h, { fill: '#fdf3e4' }); pg.rect(L, y, 3, h, { fill: ORANGE });
    let ky = y + 8;
    for (const b of blocks) {
      if (b.lab) pg.text(L + 10, ky, b.lab, { size: 8.5, bold: true, color: INK });
      ky = pg.para(L + 10 + (b.lab ? LW : 0), ky, b.txt, { size: 8.5, width: Wd - 20 - (b.lab ? LW : 0), lh: 11.2, color: INK }) + 3;
    }
    y += h + 14;
  }

  // read
  tableHead();
  let sub = 0;
  for (const it of items) {
    const s = Math.round(it.kogus * it.hind * 100) / 100; sub += s;
    const lines = wrap(it.teenus, 9, false, cols[1].w - 8);
    const rh = Math.max(1, lines.length) * 11.5 + 5;
    if (y + rh > BOTTOM) { footer(pg, false); pg = doc.page(); pageNo++; y = 40; tableHead(); }
    pg.text(cx(cols[0]), y, it.kood || '', { size: 9, color: INK });
    lines.forEach((l, i) => pg.text(cx(cols[1]), y + i * 11.5, l, { size: 9, color: INK }));
    pg.text(cx(cols[2]), y, it.mood || '', { size: 9, align: 'center', color: INK });
    pg.text(cx(cols[3]), y, qty(it.kogus), { size: 9, align: 'right', color: INK });
    pg.text(cx(cols[4]), y, money(it.hind), { size: 9, align: 'right', color: INK });
    pg.text(cx(cols[5]), y, money(s), { size: 9, align: 'right', color: INK });
    y += rh;
  }
  sub = Math.round(sub * 100) / 100;
  const km = meta.km === undefined ? 24 : +meta.km;
  const vat = Math.round(sub * km) / 100;
  if (y + 90 > BOTTOM) { footer(pg, false); pg = doc.page(); pageNo++; y = 40; }
  y += 6; pg.line(L, y, R, y, { w: 0.8, color: LINE }); y += 12;
  const TX = 330;
  pg.text(TX, y, 'Vahesumma EUR:', { size: 9, color: INK }); pg.text(R, y, money(sub), { size: 9, align: 'right', color: INK }); y += 14;
  pg.text(TX, y, 'Käibemaks:', { size: 9, color: INK }); pg.text(TX + 75, y, `${qty(km)}%`, { size: 9, color: INK }); pg.text(R, y, money(vat), { size: 9, align: 'right', color: INK }); y += 18;
  pg.text(TX, y, 'KOKKU EUR:', { size: 14, bold: true, color: INK }); pg.text(R, y, money(sub + vat), { size: 14, bold: true, align: 'right', color: INK });
  footer(pg, true);
  return doc.toBuffer();
}

module.exports = { offerPdf, templateInfo };
