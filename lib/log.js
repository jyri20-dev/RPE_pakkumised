'use strict';
// Analüüside logi: iga päringu lahtilugemine salvestatakse, et hiljem näha, mis leiti ja mis jäi puudu.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

function makeLog(dataDir) {
  const dir = path.join(dataDir, 'logid');
  fs.mkdirSync(dir, { recursive: true });
  return {
    write(rec) {
      const d = new Date();
      const id = d.toISOString().replace(/[-:T]/g, '').slice(0, 14) + '-' + crypto.randomBytes(3).toString('hex');
      rec.id = id; rec.aeg = d.toISOString();
      fs.writeFileSync(path.join(dir, id + '.json'), JSON.stringify(rec, null, 2));
      // hoia viimased 500
      const all = fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort();
      for (const f of all.slice(0, Math.max(0, all.length - 500))) fs.unlinkSync(path.join(dir, f));
      return id;
    },
    list() {
      return fs.readdirSync(dir).filter(f => f.endsWith('.json')).sort().reverse().slice(0, 200).map(f => {
        try { const r = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')); return { id: r.id, aeg: r.aeg, kokkuvote: r.kokkuvote, vead: (r.etapid || []).filter(e => !e.ok).length, ai: !!(r.ai && r.ai.kasutatud) }; } catch (e) { return null; }
      }).filter(Boolean);
    },
    get(id) {
      if (!/^[0-9]{14}-[a-f0-9]{6}$/.test(id)) return null;
      try { return JSON.parse(fs.readFileSync(path.join(dir, id + '.json'), 'utf8')); } catch (e) { return null; }
    }
  };
}
module.exports = { makeLog };
