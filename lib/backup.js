'use strict';
// Varukoopia: kogu andmekaust zip-failina (sama sisu mis „Laadi varukoopia alla“) ning öine automaatne varukoopia
// valitud kausta (vaikimisi andmekausta kõrval „varukoopiad“ või NAS-i ühiskaust), alles jäetakse viimased N.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { writeZip } = require('./zip');
const { backupRows } = require('./storage');
const { tallinn } = require('./scheduler');

// outlook-tokenid.json = Microsofti sisselogimise tokenid – varukoopiasse ei lähe (pärast taastamist ühenda Outlook uuesti)
// allalaadimised/ = e-kirja linkidest laaditud ajutised failid (lib/lingid.js) – varukoopiasse ei lähe
const SKIP = n => /(^|\/)(rpe\.sqlite3(?:-wal|-shm)?|sessioonid\.json|outlook-tokenid\.json|[^/]*\.tmp|[^/]*\.log(\.\d+)?|[^/]*\.part)$/.test(n) || /^(allalaadimised|hange-ai)\//.test(n);
const AUTO_RE = /^rpe-pakkumised-varukoopia-\d{4}-\d{2}-\d{2}-\d{4}\.zip$/;

// Andmekausta failid: Map(suhteline tee → Buffer). exclude = kaustad, mida mitte lisada (nt varukoopiate kaust andmekausta sees)
function collect(dataDir, version, opt = {}) {
  const files = new Map();
  const excl = (opt.exclude || []).map(d => path.resolve(d));
  const walk = (dir, rel) => {
    for (const n of fs.readdirSync(dir)) {
      const fp = path.join(dir, n), r = rel ? rel + '/' + n : n;
      if (excl.some(e => fp === e)) continue;
      let st; try { st = fs.lstatSync(fp); } catch (e) { continue; }
      if (st.isDirectory()) walk(fp, r);
      else if (st.isFile() && !SKIP(r) && st.size < 200e6) { try { files.set(r, fs.readFileSync(fp)); } catch (e) { /* kadus vahepeal */ } }
    }
  };
  walk(dataDir, '');
  if (process.env.RPE_SQLITE === '1') for (const [key, body] of backupRows(dataDir)) files.set(key, body);
  files.set('VARUKOOPIA.txt', `RPE Haldus ${version} varukoopia ${new Date(opt.now || Date.now()).toISOString()}\nTaastamine: Seaded → Varukoopia → Taasta varukoopiast.\nNB! Sisaldab kasutajate paroolide räsisid ning e-posti ja tehisaru võtmeid – hoia turvaliselt.\n`);
  return files;
}
const zipBuffer = (dataDir, version, opt) => { const files = collect(dataDir, version, opt); return { buf: writeZip(files), count: files.size }; };

const defaultDir = dataDir => process.env.RPE_BACKUP_DIR || path.resolve(dataDir, '..', 'varukoopiad');
const dsmHint = 'DSM-is: Juhtpaneel → Jagatud kaust → vali kaust → Muuda → Õigused → vali rippmenüüst „Süsteemi sisekasutaja“ → RPEPakkumised → Loe/Kirjuta.';

// Kontrollib, et kaust on olemas (või luuakse) ja sinna saab kirjutada. Tagastab absoluutse tee.
function checkDir(dir, dataDir) {
  const d = String(dir || '').trim() || defaultDir(dataDir);
  if (!path.isAbsolute(d)) throw Object.assign(new Error('Kausta tee peab olema täielik, nt /volume1/backup/rpe'), { code: 400 });
  if (/\0/.test(d)) throw Object.assign(new Error('Vigane kausta tee'), { code: 400 });
  const abs = path.resolve(d);
  if (abs === path.resolve(dataDir) || abs.startsWith(path.resolve(dataDir) + path.sep)) throw Object.assign(new Error('Varukoopiaid ei saa hoida andmekaustas endas – vali teine kaust.'), { code: 400 });
  try { fs.mkdirSync(abs, { recursive: true }); } catch (e) { throw Object.assign(new Error(`Kausta ${abs} ei saa luua (${e.code || e.message}). ${dsmHint}`), { code: 400 }); }
  const probe = path.join(abs, '.rpe-kirjutustest-' + crypto.randomBytes(4).toString('hex'));
  try { fs.writeFileSync(probe, 'ok'); fs.unlinkSync(probe); } catch (e) { throw Object.assign(new Error(`Kausta ${abs} ei saa kirjutada (${e.code || e.message}). ${dsmHint}`), { code: 400 }); }
  return abs;
}
function listBackups(dir) {
  try {
    return fs.readdirSync(dir).filter(n => AUTO_RE.test(n)).map(n => { const st = fs.statSync(path.join(dir, n)); return { nimi: n, suurus: st.size, aeg: st.mtime.toISOString() }; }).sort((a, b) => b.nimi.localeCompare(a.nimi));
  } catch (e) { return []; }
}
// failinimes Eesti aeg (NAS-i ajavööndist sõltumata)
const stamp = ms => { const t = tallinn(ms); return `${t.date}-${t.time.replace(':', '')}`; };

// Teeb varukoopia kausta ja kustutab vanemad kui viimased `keep`. Kirjutab .part-faili ja nimetab ümber (pooleli jäänud fail ei asenda head).
function runBackup({ dataDir, dir, keep = 14, version = '', now = Date.now() }) {
  const t0 = Date.now();
  const abs = checkDir(dir, dataDir);
  const { buf, count } = zipBuffer(dataDir, version, { now, exclude: [abs] });
  let name = `rpe-pakkumised-varukoopia-${stamp(now)}.zip`;
  const tmp = path.join(abs, '.' + name + '.' + process.pid + '.part');
  const fd = fs.openSync(tmp, 'w'); try { fs.writeSync(fd, buf); fs.fsyncSync(fd); } finally { fs.closeSync(fd); }
  fs.renameSync(tmp, path.join(abs, name));
  const all = listBackups(abs); const pruned = [];
  for (const b of all.slice(Math.max(1, Math.min(365, keep | 0 || 14)))) { try { fs.unlinkSync(path.join(abs, b.nimi)); pruned.push(b.nimi); } catch (e) { /* */ } }
  return { t: new Date(now).toISOString(), fail: name, kaust: abs, suurus: buf.length, faile: count, kustutatud: pruned, ms: Date.now() - t0 };
}

module.exports = { collect, zipBuffer, runBackup, checkDir, listBackups, defaultDir, SKIP, AUTO_RE, dsmHint };
