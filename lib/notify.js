'use strict';
// Tähtaegade meeldetuletused: mustandid ja saadetud pakkumised, mille tähtaeg on N päeva jooksul (mustandid ka siis, kui möödas).
// Iga koostaja saab oma pakkumised; adminid (seadistuse järgi) kõik ning need, mille koostajat ei leitud.
const DAY = 864e5;
const isoDays = (a, b) => Math.round((Date.parse(a + 'T00:00:00Z') - Date.parse(b + 'T00:00:00Z')) / DAY);
const fmtD = s => s ? String(s).slice(0, 10).split('-').reverse().join('.') : '';
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const STAT = { mustand: 'Mustand', saadetud: 'Saadetud' };

// list: nimekirja väljad (id, nr, nm, kl, dl, staatus, koostaja); today: 'YYYY-MM-DD'
function dueOffers(list, today, days, maxPast = 30) {
  const out = [];
  for (const o of list || []) {
    if (!o || !/^\d{4}-\d{2}-\d{2}$/.test(String(o.dl || '').slice(0, 10))) continue;
    const d = isoDays(String(o.dl).slice(0, 10), today);
    if (o.staatus === 'mustand' && d <= days && d >= -maxPast) out.push(Object.assign({ paevi: d }, o));
    else if (o.staatus === 'saadetud' && d >= 0 && d <= days) out.push(Object.assign({ paevi: d }, o));
  }
  return out.sort((a, b) => a.paevi - b.paevi || String(a.nr).localeCompare(String(b.nr)));
}

// cfg: { kellele: 'koostaja'|'adminid'|'molemad', lisa: 'a@b.ee, …' }; users: users.list() (pub)
function recipients(items, users, cfg) {
  const act = (users || []).filter(u => u.aktiivne !== false && u.email);
  const admins = act.filter(u => u.roll === 'admin');
  const norm = s => String(s || '').trim().toLowerCase();
  const byKey = k => act.find(u => norm(u.nimi) === norm(k) || norm(u.email) === norm(k));
  const mode = cfg.kellele || 'koostaja';
  const map = new Map(); // email → { nimi, items: Map(id → item) }
  const add = (u, it) => { const k = norm(u.email); if (!map.has(k)) map.set(k, { email: u.email, nimi: u.nimi || '', items: new Map() }); map.get(k).items.set(it.id || it.nr, it); };
  for (const it of items) {
    const owner = it.koostaja ? byKey(it.koostaja) : null;
    if (mode !== 'adminid' && owner) add(owner, it);
    if (mode !== 'koostaja' || !owner) for (const a of admins) add(a, it);
  }
  for (const e of String(cfg.lisa || '').split(/[\s,;]+/).filter(x => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x))) for (const it of items) add({ email: e, nimi: '' }, it);
  return [...map.values()].map(r => Object.assign(r, { items: [...r.items.values()].sort((a, b) => a.paevi - b.paevi) }));
}

const when = d => d < 0 ? `möödas ${-d} ${-d === 1 ? 'päev' : 'päeva'}` : d === 0 ? 'täna' : d === 1 ? 'homme' : `${d} päeva pärast`;
function mailFor(r, ctx = {}) {
  const late = r.items.filter(i => i.paevi < 0).length, soon = r.items.length - late;
  const subject = `RPE Pakkumised: ${[late ? `${late} tähtaeg möödas` : '', soon ? `${soon} tähtaeg ${ctx.days === 0 ? 'täna' : 'lähiajal'}` : ''].filter(Boolean).join(', ')}`;
  const link = it => ctx.appUrl ? `${ctx.appUrl}/#/p/${it.id}` : '';
  const text = `Tere${r.nimi ? ', ' + r.nimi : ''}!\n\nNende pakkumiste tähtaeg on möödas või lähiajal (${ctx.days} päeva):\n\n` +
    r.items.map(i => `• ${i.nr} ${i.nm || 'Nimetu'}${i.kl ? ' – ' + i.kl : ''}\n  tähtaeg ${fmtD(i.dl)} (${when(i.paevi)}), ${STAT[i.staatus] || i.staatus}${i.koostaja ? ', koostaja ' + i.koostaja : ''}${link(i) ? '\n  ' + link(i) : ''}`).join('\n') +
    `\n\nMeeldetuletusi saab muuta: Seaded → Teavitused.\n${ctx.firma || ''}`;
  const td = 'style="padding:6px 10px;border-bottom:1px solid #eee;text-align:left"';
  const html = `<p>Tere${r.nimi ? ', ' + esc(r.nimi) : ''}!</p><p>Nende pakkumiste tähtaeg on möödas või lähiajal (${esc(ctx.days)} päeva):</p>
<table style="border-collapse:collapse;font-family:sans-serif;font-size:14px"><tr><th ${td}>Nr</th><th ${td}>Objekt</th><th ${td}>Klient</th><th ${td}>Tähtaeg</th><th ${td}>Staatus</th><th ${td}>Koostaja</th></tr>
${r.items.map(i => `<tr><td ${td}>${link(i) ? `<a href="${esc(link(i))}">${esc(i.nr)}</a>` : esc(i.nr)}</td><td ${td}>${esc(i.nm || 'Nimetu')}</td><td ${td}>${esc(i.kl)}</td><td ${i.paevi < 0 ? td.replace('"', '"color:#c0392b;font-weight:bold;') : td}>${esc(fmtD(i.dl))} (${esc(when(i.paevi))})</td><td ${td}>${esc(STAT[i.staatus] || i.staatus)}</td><td ${td}>${esc(i.koostaja)}</td></tr>`).join('\n')}</table>
<p style="font-size:12px;color:#666">Meeldetuletusi saab muuta: Seaded → Teavitused.</p><p>${esc(ctx.firma || '')}</p>`;
  return { to: r.email, subject, text, html };
}

// Saadab meeldetuletused. send = async ({ to, subject, text, html }) => …
async function runReminders({ list, users, cfg, today, send, appUrl, firma }) {
  const days = Math.max(0, Math.min(60, Number.isFinite(+cfg.paevi) ? +cfg.paevi : 3));
  const items = dueOffers(list, today, days);
  const rec = recipients(items, users, cfg);
  const sent = [], failed = [];
  for (const r of rec) {
    try { await send(mailFor(r, { days, appUrl, firma })); sent.push(`${r.email} (${r.items.length})`); }
    catch (e) { failed.push(`${r.email}: ${e.message}`); }
  }
  if (failed.length && !sent.length) throw new Error('Meeldetuletusi ei saanud saata: ' + failed.join('; '));
  return { pakkumisi: items.length, saadetud: sent, vead: failed };
}

module.exports = { dueOffers, recipients, mailFor, runReminders, isoDays };
