'use strict';
// Pakkumiste indeks mälus: failinimi → nimekirja väljad ja number. Ehitatakse käivitusel ning uuendatakse iga
// salvestuse, kustutamise ja taastamise järel, nii et nimekiri ja järgmine number ei pea kõiki faile lugema.
// Kaitse väliste muudatuste vastu (nt varukoopia taastamine, käsitsi kopeeritud failid): kausta muutmisaja kontroll
// igal päringul ja failide muutmisaegade kontroll vähemalt iga `verifyMs` järel – muutunud failid loetakse uuesti.
const fs = require('fs');
const path = require('path');

function makeIndex({ offersDir, trashDir, readJSON, fields, verifyMs = 5000, now = Date.now }) {
  const mk = () => ({ files: new Map(), dirMtime: -1, verified: 0 });
  const live = mk(), trash = mk();
  const nrOf = o => String((o && o.nr) || '');
  const stat = f => { try { return fs.statSync(f); } catch (e) { return null; } };
  const dirStat = d => { const s = stat(d); return s ? s.mtimeMs : -2; };

  function scan(dir, ix, isTrash) {
    let names; try { names = fs.readdirSync(dir).filter(f => f.endsWith('.json')); } catch (e) { names = []; }
    const seen = new Set();
    for (const f of names) {
      seen.add(f);
      const st = stat(path.join(dir, f)); if (!st) continue;
      const cur = ix.files.get(f);
      if (cur && cur.mtimeMs === st.mtimeMs && cur.size === st.size) continue;
      const o = readJSON(path.join(dir, f), null);
      if (!o) { ix.files.delete(f); continue; }
      ix.files.set(f, { mtimeMs: st.mtimeMs, size: st.size, nr: nrOf(o), item: isTrash ? null : fields(o) });
    }
    for (const f of [...ix.files.keys()]) if (!seen.has(f)) ix.files.delete(f);
    ix.verified = now();
  }
  function ensure(dir, ix, isTrash) {
    const m = dirStat(dir);
    if (m !== ix.dirMtime || now() - ix.verified > verifyMs) { scan(dir, ix, isTrash); ix.dirMtime = dirStat(dir); }
  }
  // Salvestuse järel: üks fail uuesti (kausta muutmisaeg jäetakse meelde, et oma salvestus ei põhjustaks täisskannimist)
  function touch(dir, ix, f, o, isTrash) {
    const st = stat(path.join(dir, f));
    if (st && o) ix.files.set(f, { mtimeMs: st.mtimeMs, size: st.size, nr: nrOf(o), item: isTrash ? null : fields(o) });
    else ix.files.delete(f);
    ix.dirMtime = dirStat(dir);
  }
  const api = {
    build() { live.files.clear(); trash.files.clear(); scan(offersDir, live, false); live.dirMtime = dirStat(offersDir); scan(trashDir, trash, true); trash.dirMtime = dirStat(trashDir); return api; },
    rebuild() { return api.build(); },
    // nimekirja väljad (koopiad), järjestus nagu failisüsteemis
    list() { ensure(offersDir, live, false); return [...live.files.values()].map(e => Object.assign({}, e.item)); },
    count() { ensure(offersDir, live, false); return live.files.size; },
    // suurim number kujul RPE-<aasta>-NNN (ka kustutatud pakkumistes)
    maxNr(year) {
      ensure(offersDir, live, false); ensure(trashDir, trash, true);
      const re = new RegExp('^RPE-' + year + '-(\\d+)$'); let max = 0;
      for (const ix of [live, trash]) for (const e of ix.files.values()) { const m = re.exec(e.nr); if (m) max = Math.max(max, +m[1]); }
      return max;
    },
    put(o) { if (o && o.id) touch(offersDir, live, o.id + '.json', o, false); },
    remove(id, trashFile, o) { touch(offersDir, live, id + '.json', null, false); if (trashFile) touch(trashDir, trash, trashFile, o || {}, true); },
    restore(trashFile, o) { touch(trashDir, trash, trashFile, null, true); if (o && o.id) touch(offersDir, live, o.id + '.json', o, false); },
    stats: () => ({ pakkumisi: live.files.size, kustutatud: trash.files.size })
  };
  return api;
}

module.exports = { makeIndex };
