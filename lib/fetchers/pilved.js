'use strict';
// Muud failijagamised (parima võimaluse piires – avalikud lingid, ilma sisselogimiseta):
//  - Google Drive: fail (uc?export=download, suure faili viirusekontrolli kinnitusleht), kaust (embeddedfolderview),
//    Docs/Sheets/Slides eksport (PDF/XLSX);
//  - Dropbox: ?dl=1 (kaust tuleb ZIP-ina);
//  - OneDrive / SharePoint: SharePoint ?download=1; OneDrive isiklik „shares“ API (u!<base64url>);
//  - WeTransfer: mitteametlik API (sageli ei õnnestu – siis teade „ava brauseris“).
const H = require('./http');

const MANUAL = 'ava link brauseris, laadi failid alla ja lisa need manustena.';
const htmlDec = s => String(s || '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

// ---------- Google Drive ----------
const gFile = id => `https://drive.google.com/uc?export=download&id=${encodeURIComponent(id)}`;
async function gdriveList(link, ctx) {
  if (link.kind === 'document') return { olek: 'valmis', failid: [{ key: 'gd:' + link.id, name: '', size: null, dl: { url: `https://docs.google.com/document/d/${link.id}/export?format=pdf`, kind: 'gdoc' } }], teade: 'Google Docs → PDF' };
  if (link.kind === 'spreadsheets') return { olek: 'valmis', failid: [{ key: 'gd:' + link.id, name: '', size: null, dl: { url: `https://docs.google.com/spreadsheets/d/${link.id}/export?format=xlsx`, kind: 'gdoc' } }], teade: 'Google Sheets → XLSX' };
  if (link.kind === 'presentation') return { olek: 'valmis', failid: [{ key: 'gd:' + link.id, name: '', size: null, dl: { url: `https://docs.google.com/presentation/d/${link.id}/export/pdf`, kind: 'gdoc' } }], teade: 'Google Slides → PDF' };
  if (link.kind === 'file') return { olek: 'valmis', failid: [{ key: 'gd:' + link.id, name: '', size: null, dl: { url: gFile(link.id), kind: 'gdrive' } }], teade: 'Google Drive fail' };
  // kaust: avalik vaade (kuni 2 taset)
  const files = [];
  const walk = async (id, pathStr, depth) => {
    const r = await H.getText(`https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(id)}#list`, { signal: ctx.signal, limit: 4e6 });
    if (r.status !== 200) throw H.E('Google Drive vastas HTTP ' + r.status, 'RPE_HTTP', { status: r.status });
    for (const m of r.text.matchAll(/<div class="flip-entry" id="entry-([\w-]+)"[\s\S]*?<div class="flip-entry-title">([^<]*)<\/div>/g)) {
      const fid = m[1], name = htmlDec(m[2]).trim(), around = m[0];
      if (/\/drive\/folders\//.test(around) || /folder/i.test((/<img[^>]+src="([^"]+)"/.exec(around) || [])[1] || '') && !/\.\w{2,4}$/.test(name)) { if (depth < 2) await walk(fid, pathStr ? pathStr + '/' + name : name, depth + 1); continue; }
      files.push({ key: 'gd:' + fid, name, path: pathStr, size: null, dl: { url: gFile(fid), kind: 'gdrive' } });
      if (files.length >= 1000) return;
    }
  };
  try { await walk(link.id, '', 0); } catch (e) { return { olek: 'viga', teade: 'Google Drive kausta ei saanud lugeda: ' + H.netMsg(e) + ' – ' + MANUAL }; }
  if (!files.length) return { olek: 'viga', teade: 'Google Drive kaustas ei leitud faile (kaust võib olla privaatne) – ' + MANUAL };
  return { olek: 'valmis', failid: files, teade: `${files.length} faili (Google Drive kaust)` };
}
// Fail; suur fail annab HTML-kinnituslehe (vorm drive.usercontent.google.com/download, väljad id, export, confirm, uuid)
async function gdriveGet(f, dir, o) {
  const jar = H.makeJar();
  const r = await H.follow(f.dl.url, { signal: o.signal, jar });
  const ct = String(r.headers['content-type'] || '');
  if (r.status === 200 && !/text\/html/i.test(ct)) return saveResp(r, dir, f, o);
  const html = await H.readText(r, 2e6);
  if (r.status === 404 || /ServiceLogin|accounts\.google\.com/.test(r.url)) throw H.E('Fail pole avalik (Google küsib sisselogimist)', 'RPE_PRIVATE_SHARE');
  const form = /<form[^>]+id="download-form"[^>]+action="([^"]+)"[\s\S]*?<\/form>/i.exec(html);
  let next = '';
  if (form) {
    const u = new URL(htmlDec(form[1]));
    for (const m of form[0].matchAll(/<input[^>]+name="([^"]+)"[^>]+value="([^"]*)"/g)) u.searchParams.set(htmlDec(m[1]), htmlDec(m[2]));
    next = u.toString();
  } else {
    const m = /href="(\/uc\?export=download[^"]*confirm=[^"]+)"/.exec(html);
    if (m) next = 'https://drive.google.com' + htmlDec(m[1]);
  }
  if (!next) throw H.E('Google Drive ei andnud faili (kinnituslehte ei tuvastatud) – ' + MANUAL, 'RPE_FORMAT');
  const r2 = await H.follow(next, { signal: o.signal, jar });
  if (r2.status !== 200 || /text\/html/i.test(String(r2.headers['content-type'] || ''))) { r2.res && r2.res.resume(); throw H.E('Google Drive ei andnud faili (HTTP ' + r2.status + ') – ' + MANUAL, 'RPE_FORMAT'); }
  return saveResp(r2, dir, f, o);
}
async function saveResp(r, dir, f, o) {
  const len = parseInt(r.headers['content-length'] || '', 10);
  if (o.maxBytes && len > o.maxBytes) { r.res.destroy(); throw H.E(`Fail on ${Math.round(len / 1e6)} MB – lubatud kuni ${Math.round(o.maxBytes / 1e6)} MB`, 'RPE_TOO_BIG', { size: len }); }
  const name = H.safeName(H.dispositionName(r.headers['content-disposition']) || f.name || H.urlName(r.url) || 'fail');
  require('fs').mkdirSync(dir, { recursive: true });
  const file = H.uniquePath(dir, name);
  const size = await H.saveStream(r.res, file, o.maxBytes, o.onProgress);
  return { file, name: require('path').basename(file), size, type: String(r.headers['content-type'] || ''), url: r.url };
}

// ---------- Dropbox ----------
function dropboxList(link) {
  const u = new URL(link.url); u.searchParams.set('dl', '1');
  if (link.folder) return { olek: 'valmis', failid: [], pakett: { url: u.toString(), name: '' }, teade: 'Dropboxi kaust (ZIP)' };
  return { olek: 'valmis', failid: [{ key: 'db:' + u.pathname, name: decodeURIComponent(u.pathname.split('/').pop() || ''), size: null, dl: { url: u.toString(), kind: 'html-check' } }], teade: 'Dropboxi fail' };
}

// ---------- OneDrive / SharePoint ----------
const shareId = url => 'u!' + Buffer.from(url).toString('base64').replace(/=+$/, '').replace(/\//g, '_').replace(/\+/g, '-');
async function onedriveList(link, ctx) {
  const u = new URL(link.url);
  if (/\.sharepoint\.com$/i.test(u.hostname)) {
    u.searchParams.set('download', '1');
    return { olek: 'valmis', failid: [{ key: 'sp:' + u.pathname, name: '', size: null, dl: { url: u.toString(), kind: 'html-check' } }], teade: 'SharePoint (download=1)' };
  }
  // isiklik OneDrive: shares API (kaust → loetelu, fail → sisu)
  const api = `https://api.onedrive.com/v1.0/shares/${shareId(link.url)}`;
  try {
    const r = await H.getText(api + '/root?expand=children', { signal: ctx.signal, headers: { Accept: 'application/json' }, limit: 4e6 });
    if (r.status !== 200) throw H.E('HTTP ' + r.status, 'RPE_HTTP');
    const j = JSON.parse(r.text);
    if (j.folder && Array.isArray(j.children)) {
      const files = j.children.filter(c => c.file).map(c => ({ key: 'od:' + c.id, name: c.name, path: '', size: c.size || null, dl: { url: c['@content.downloadUrl'] || `${api}/items/${c.id}/content`, kind: 'html-check' } }));
      return { olek: 'valmis', failid: files, teade: `${files.length} faili (OneDrive kaust, alamkaustu ei loeta)` };
    }
    return { olek: 'valmis', failid: [{ key: 'od:' + (j.id || ''), name: j.name || '', size: j.size || null, dl: { url: j['@content.downloadUrl'] || api + '/root/content', kind: 'html-check' } }], teade: 'OneDrive fail' };
  } catch (e) { return { olek: 'viga', teade: 'OneDrive linki ei saanud avada (' + H.netMsg(e) + ') – ' + MANUAL }; }
}

// ---------- WeTransfer ----------
async function wetransferList(link, ctx) {
  try {
    let url = link.url;
    if (/we\.tl$/i.test(new URL(url).hostname)) { const r = await H.follow(url, { signal: ctx.signal, maxRedirects: 5, onRedirect: u => !/wetransfer\.com\/downloads\//.test(u) }); url = r.url; if (r.res) r.res.resume(); }
    const m = /\/downloads\/([0-9a-f]+)\/(?:([0-9a-f]+)\/)?([0-9a-f]+)/i.exec(new URL(url).pathname);
    if (!m) throw H.E('lingist ei leitud ülekande tunnust', 'RPE_FORMAT');
    const body = JSON.stringify(Object.assign({ security_hash: m[3], intent: 'entire_transfer' }, m[2] ? { recipient_id: m[2] } : {}));
    const r = await H.getText(`https://wetransfer.com/api/v4/transfers/${m[1]}/download`, { method: 'POST', body, signal: ctx.signal, headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' } });
    const j = JSON.parse(r.text || '{}');
    if (r.status !== 200 || !j.direct_link) throw H.E(j.message || 'HTTP ' + r.status, 'RPE_HTTP');
    return { olek: 'valmis', failid: [], pakett: { url: j.direct_link, name: 'WeTransfer.zip' }, teade: 'WeTransfer (ZIP)' };
  } catch (e) { return { olek: 'viga', teade: 'WeTransferist ei õnnestunud (' + H.netMsg(e) + ') – ' + MANUAL }; }
}

// Fail, mille asemel võib tulla HTML-leht (privaatne jagamine, sisselogimine)
async function checkedGet(f, dir, o) {
  const r = await H.follow(f.dl.url, { signal: o.signal, headers: f.dl.headers || {} });
  if (r.status === 401 || r.status === 403) { r.res && r.res.resume(); throw H.E('Fail pole avalik (HTTP ' + r.status + ') – ' + MANUAL, 'RPE_PRIVATE_SHARE', { status: r.status }); }
  if (r.status !== 200) { r.res && r.res.resume(); throw H.E('HTTP ' + r.status, 'RPE_HTTP', { status: r.status }); }
  if (/text\/html/i.test(String(r.headers['content-type'] || '')) && !/\.html?$/i.test(f.name || '')) { r.res.resume(); throw H.E('Faili asemel tuli veebileht (jagamine võib vajada sisselogimist) – ' + MANUAL, 'RPE_PRIVATE_SHARE'); }
  return saveResp(r, dir, f, o);
}

module.exports = { gdriveList, gdriveGet, dropboxList, onedriveList, wetransferList, checkedGet, saveResp, shareId };
