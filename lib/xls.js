'use strict';
// Vana Exceli vorming (.xls, BIFF8 OLE2/CFB konteineris) – ainult lugemine tekstiks/tabeliks.
// Riigihangete pakkumustabelid on sageli .xls-ina. Valemeid ei arvutata: võetakse salvestatud tulemus (FORMULA kirje).
// Ei toeta: krüpteeritud faile (FILEPASS), BIFF5 ja vanemaid vorminguid.

const FREE = 0xfffffffa;

// CFB (Compound File Binary) → nimetatud voo baidid (nt „Workbook“)
function cfbStream(buf, want) {
  if (buf.length < 512 || buf.readUInt32BE(0) !== 0xd0cf11e0 || buf.readUInt32BE(4) !== 0xa1b11ae1) throw new Error('Ei ole .xls (OLE2) fail');
  const ss = 1 << buf.readUInt16LE(30), mss = 1 << buf.readUInt16LE(32);
  if (ss < 512 || ss > 4096) throw new Error('Vigane .xls päis');
  const nFat = buf.readUInt32LE(44), dirStart = buf.readUInt32LE(48), cutoff = buf.readUInt32LE(56), miniStart = buf.readUInt32LE(60), difStart = buf.readUInt32LE(68);
  const sec = n => 512 + n * ss;
  const fatSecs = [];
  for (let i = 0; i < 109 && fatSecs.length < nFat; i++) fatSecs.push(buf.readUInt32LE(76 + i * 4));
  for (let d = difStart, guard = 0; fatSecs.length < nFat && d < FREE && guard < 1e4; guard++) {
    for (let i = 0; i < ss / 4 - 1 && fatSecs.length < nFat; i++) fatSecs.push(buf.readUInt32LE(sec(d) + i * 4));
    d = buf.readUInt32LE(sec(d) + ss - 4);
  }
  const fat = [];
  for (const s of fatSecs) { if (sec(s) + ss > buf.length) break; for (let i = 0; i < ss / 4; i++) fat.push(buf.readUInt32LE(sec(s) + i * 4)); }
  const chain = (s, f) => { const out = []; const seen = new Set(); while (s < FREE && !seen.has(s) && out.length < 200000) { seen.add(s); out.push(s); s = f[s]; } return out; };
  const read = s => { const c = chain(s, fat); const o = Buffer.alloc(c.length * ss); c.forEach((x, i) => buf.copy(o, i * ss, sec(x), Math.min(buf.length, sec(x) + ss))); return o; };
  const dir = read(dirStart); const ents = [];
  for (let o = 0; o + 128 <= dir.length; o += 128) {
    const nl = dir.readUInt16LE(o + 64); if (!nl) { ents.push(null); continue; }
    ents.push({ name: dir.toString('utf16le', o, o + Math.max(0, nl - 2)), type: dir[o + 66], start: dir.readUInt32LE(o + 116), size: dir.readUInt32LE(o + 120) });
  }
  const root = ents[0];
  const e = ents.find(x => x && x.type === 2 && want.includes(x.name));
  if (!e) throw new Error('Exceli tööraamatu voogu ei leitud');
  if (e.size >= cutoff) return read(e.start).subarray(0, e.size);
  const mf = read(miniStart); const mfat = []; for (let i = 0; i + 4 <= mf.length; i += 4) mfat.push(mf.readUInt32LE(i));
  const rs = read(root.start); const c = chain(e.start, mfat);
  const o = Buffer.alloc(c.length * mss); c.forEach((x, i) => rs.copy(o, i * mss, x * mss, x * mss + mss));
  return o.subarray(0, e.size);
}

const rk = v => {
  let n;
  if (v & 2) n = v >> 2;
  else { const b = Buffer.alloc(8); b.writeUInt32LE((v & 0xfffffffc) >>> 0, 4); n = b.readDoubleLE(0); }
  return (v & 1) ? n / 100 : n;
};

// BIFF8 Workbook voog → [{ name, rows: [[väärtus…]] }]
function readXls(buf) {
  const wb = cfbStream(buf, ['Workbook', 'Book']);
  const recs = [];
  for (let p = 0; p + 4 <= wb.length;) { const t = wb.readUInt16LE(p), l = wb.readUInt16LE(p + 2); recs.push({ t, d: wb.subarray(p + 4, p + 4 + l) }); p += 4 + l; }
  if (recs.some(r => r.t === 0x002F)) throw new Error('Excel on parooliga kaitstud – salvesta ilma paroolita');
  const sst = [], names = [], sheets = []; let cur = null;
  const put = (r, c, v) => { (cur.cells[r] = cur.cells[r] || [])[c] = v; };
  for (let i = 0; i < recs.length; i++) {
    const { t, d } = recs[i];
    if (t === 0x0085 && d.length >= 8) { // BOUNDSHEET
      const cch = d[6], wide = d[7] & 1;
      names.push({ name: wide ? d.toString('utf16le', 8, 8 + cch * 2) : d.toString('latin1', 8, 8 + cch), hidden: (d[4] & 3) !== 0, type: d[5] });
    } else if (t === 0x00FC) { // SST + CONTINUE
      const parts = [d]; for (let j = i + 1; j < recs.length && recs[j].t === 0x003C; j++) parts.push(recs[j].d);
      let pi = 0, off = 8, pd = parts[0];
      const next = () => { pi++; pd = parts[pi]; off = 0; if (!pd) throw new Error('SST katki'); };
      const byte = () => { if (off >= pd.length) next(); return pd[off++]; };
      const n = d.readUInt32LE(4);
      try {
        for (let k = 0; k < n; k++) {
          let cch = byte() | (byte() << 8); const fl = byte(); let rt = 0, sz = 0;
          if (fl & 8) rt = byte() | (byte() << 8);
          if (fl & 4) sz = (byte() | (byte() << 8) | (byte() << 16) | (byte() << 24)) >>> 0;
          let s = '', wide = fl & 1;
          while (cch > 0) {
            if (off >= pd.length) { next(); wide = pd[off++] & 1; }
            if (wide) { s += String.fromCharCode(pd[off] | (pd[off + 1] << 8)); off += 2; } else s += String.fromCharCode(pd[off++]);
            cch--;
          }
          for (let q = 0; q < rt * 4 + sz; q++) byte();
          sst.push(s);
        }
      } catch (e) { /* katkine SST – kasuta, mis loeti */ }
    } else if (t === 0x0809 && d.length >= 4) { // BOF
      if (d.readUInt16LE(2) === 0x0010) { cur = { cells: [] }; sheets.push(cur); } else cur = null;
    } else if (!cur) continue;
    else if (t === 0x00FD && d.length >= 10) put(d.readUInt16LE(0), d.readUInt16LE(2), sst[d.readUInt32LE(6)] ?? '');
    else if (t === 0x0203 && d.length >= 14) put(d.readUInt16LE(0), d.readUInt16LE(2), d.readDoubleLE(6));
    else if (t === 0x027E && d.length >= 10) put(d.readUInt16LE(0), d.readUInt16LE(2), rk(d.readUInt32LE(6)));
    else if (t === 0x00BD && d.length >= 6) { const r = d.readUInt16LE(0); let c = d.readUInt16LE(2); for (let q = 4; q + 6 <= d.length - 2; q += 6) put(r, c++, rk(d.readUInt32LE(q + 2))); }
    else if (t === 0x0204 && d.length >= 9) { const cch = d.readUInt16LE(6); put(d.readUInt16LE(0), d.readUInt16LE(2), d[8] & 1 ? d.toString('utf16le', 9, 9 + cch * 2) : d.toString('latin1', 9, 9 + cch)); } // LABEL
    else if (t === 0x0006 && d.length >= 20) { // FORMULA: tulemus
      const r = d.readUInt16LE(0), c = d.readUInt16LE(2);
      if (d.readUInt16LE(12) !== 0xffff) put(r, c, d.readDoubleLE(6));
      else if (d[6] === 0 && recs[i + 1] && recs[i + 1].t === 0x0207) { const s = recs[i + 1].d; const cch = s.readUInt16LE(0); put(r, c, s[2] & 1 ? s.toString('utf16le', 3, 3 + cch * 2) : s.toString('latin1', 3, 3 + cch)); }
      else if (d[6] === 1) put(r, c, d[8] ? 'TRUE' : 'FALSE');
    }
  }
  return sheets.map((s, k) => ({ name: (names[k] || {}).name || 'Leht' + (k + 1), hidden: !!(names[k] || {}).hidden, rows: s.cells.map(r => r || []) }));
}

const fmt = v => typeof v === 'number' ? String(Math.round(v * 100) / 100) : String(v ?? '').replace(/\s+/g, ' ').trim();
// Tekst: [Lehe nimi] ja rida = lahtrid „ | “ (nagu xlsxText)
function xlsText(buf, max = 150000) {
  const out = [];
  for (const sh of readXls(buf)) {
    if (sh.hidden) continue;
    const lines = sh.rows.map(r => Array.from(r, fmt).join(' | ').replace(/(\s*\|\s*)+$/, '').replace(/^(\s*\|\s*)+/, '')).filter(l => l.replace(/[\s|]/g, ''));
    if (lines.length) out.push(`[${sh.name}]`, ...lines);
  }
  return out.join('\n').slice(0, max);
}

module.exports = { readXls, xlsText, cfbStream };
