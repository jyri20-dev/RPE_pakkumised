'use strict';
// Ühised vormiabid (laaditakse enne app.js-i): kuupäevad alati pp.kk.aaaa brauseri keelest sõltumata, arvud komaga.
// Kuupäevaväli: <input ${RPEUI.dAttr(iso)}> – kasutaja kirjutab „16.12.2026“, „16.12“ või „2026-12-16“, programm hoiab ISO-kuupäeva
// atribuudis data-iso ja RPEUI.val(el) annab selle (kuni sisestus on poolik/vigane, jääb alles viimane korrektne väärtus).
(function (root) {
  const pad = n => String(n).padStart(2, '0');
  const escA = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const okDate = (y, m, d) => { const t = new Date(Date.UTC(y, m - 1, d)); return y >= 1900 && y <= 2200 && t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d; };
  // tekst → 'YYYY-MM-DD'; tühi → ''; vigane → null. Aastata kuupäev („16.12“) saab aasta refYear-ist (vaikimisi praegune aasta).
  function parseDate(s, refYear) {
    s = String(s ?? '').trim().replace(/\s+/g, '');
    if (!s) return '';
    let m, y = null, mo, d;
    if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(s))) { y = +m[1]; mo = +m[2]; d = +m[3]; }
    else if ((m = /^(\d{1,2})[./-](\d{1,2})(?:[./-](\d{4}|\d{2}))?\.?$/.exec(s))) { d = +m[1]; mo = +m[2]; if (m[3]) y = m[3].length === 2 ? 2000 + +m[3] : +m[3]; }
    else if ((m = /^(\d{2})(\d{2})(\d{4})$/.exec(s))) { d = +m[1]; mo = +m[2]; y = +m[3]; }
    else return null;
    if (y === null) y = +refYear || new Date().getFullYear();
    return okDate(y, mo, d) ? `${y}-${pad(mo)}-${pad(d)}` : null;
  }
  const fmtDate = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); return m ? `${m[3]}.${m[2]}.${m[1]}` : ''; };
  const isoOf = v => /^\d{4}-\d{2}-\d{2}/.test(String(v || '')) ? String(v).slice(0, 10) : '';
  const dAttr = iso => `type="text" inputmode="numeric" autocomplete="off" maxlength="10" placeholder="pp.kk.aaaa" title="Kuupäev: pp.kk.aaaa (nt 16.12.2026 või 16.12)" data-date="1" data-iso="${escA(isoOf(iso))}" value="${escA(fmtDate(iso))}"`;
  const val = el => el && el.dataset && el.dataset.date ? (el.dataset.iso || '') : (el ? el.value : '');

  // Arvud: sisestus komaga või punktiga; kuvamine komaga
  const parseNum = v => { const n = parseFloat(String(v ?? '').replace(/[\s  ]/g, '').replace(',', '.')); return isFinite(n) ? n : 0; };
  const nShow = (n, dec = 2) => { const v = Math.round((+n || 0) * 10 ** dec) / 10 ** dec; return String(v).replace('.', ','); };
  // tunnid/summad kahe komakohaga: 1 234,50
  const fh = n => { const v = (Math.round((+n || 0) * 100) / 100).toFixed(2); const [i, f] = v.split('.'); return i.replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ',' + f; };

  if (typeof document !== 'undefined') {
    const yr = el => (/^(\d{4})/.exec(el.dataset.iso || '') || [])[1];
    // enne rakenduse enda oninput-käsitlejaid (capture): uuenda data-iso
    document.addEventListener('input', e => {
      const el = e.target; if (!el || !el.dataset || !el.dataset.date) return;
      const p = parseDate(el.value, yr(el));
      if (p !== null) el.dataset.iso = p;
      el.classList.toggle('dbad', p === null);
    }, true);
    // välja lahkudes kuvatakse kuupäev ühtlaselt pp.kk.aaaa
    document.addEventListener('focusout', e => {
      const el = e.target; if (!el || !el.dataset || !el.dataset.date) return;
      const p = parseDate(el.value, yr(el));
      if (p !== null) { el.value = fmtDate(p); el.classList.remove('dbad'); }
      else el.classList.add('dbad');
    }, true);
  }
  const api = { parseDate, fmtDate, dAttr, val, parseNum, nShow, fh };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.RPEUI = api;
})(typeof window !== 'undefined' ? window : globalThis);
