'use strict';
// Nextcloudi / ownCloudi avalik jagamislink (https://host/s/<token>, /index.php/s/<token>).
// Failide loetelu avaliku WebDAV-i kaudu (PROPFIND Depth: 1, kaustad rekursiivselt), allalaadimine GET-iga:
//  1) Nextcloud ≥ 29: /public.php/dav/files/<token>/, parooliga jagamisel Basic anonymous:<parool>,
//     mitte-GET päringutel päis X-Requested-With: XMLHttpRequest (docs.nextcloud.com → WebDAV → Basic APIs);
//  2) vanem Nextcloud/ownCloud: /public.php/webdav/, Basic <token>:<parool>;
//  3) kui WebDAV pole lubatud: /s/<token>/download (kogu kaust ZIP-ina või üksik fail; ainult paroolita jagamine).
const H = require('./http');

const basic = (u, p) => 'Basic ' + Buffer.from(`${u}:${p || ''}`).toString('base64');
const PROPFIND = '<?xml version="1.0" encoding="UTF-8"?><d:propfind xmlns:d="DAV:" xmlns:oc="http://owncloud.org/ns"><d:prop><d:resourcetype/><d:getcontentlength/><d:getcontenttype/><d:getlastmodified/><d:displayname/><oc:size/></d:prop></d:propfind>';
const xmlDec = s => String(s || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const encPath = rel => rel.split('/').map(encodeURIComponent).join('/');

// 207 Multi-Status → [{ href, dir, size, type, name }]
function parseMultistatus(xml) {
  const out = [];
  for (const part of String(xml).split(/<(?:[\w-]+:)?response\b[^>]*>/i).slice(1)) {
    const tag = n => { const m = new RegExp(`<(?:[\\w-]+:)?${n}\\b[^>]*>([\\s\\S]*?)</(?:[\\w-]+:)?${n}>`, 'i').exec(part); return m ? xmlDec(m[1].trim()) : ''; };
    const href = tag('href'); if (!href) continue;
    const dir = /<(?:[\w-]+:)?collection\b/i.test(part);
    const size = parseInt(tag('getcontentlength') || tag('size') || '', 10);
    out.push({ href, dir, size: isFinite(size) ? size : null, type: tag('getcontenttype'), name: tag('displayname') });
  }
  return out;
}

async function propfind(url, headers, signal) {
  const r = await H.follow(url, { method: 'PROPFIND', headers: Object.assign({ Depth: '1', 'Content-Type': 'application/xml; charset=utf-8', 'X-Requested-With': 'XMLHttpRequest' }, headers), body: PROPFIND, signal, maxRedirects: 3 });
  const text = await H.readText(r, 8e6);
  return { status: r.status, text };
}

// → { olek, teade, failid: [{ key, name, path, size, dl: { url, headers } }], pakett? }
async function list(link, ctx = {}) {
  const base = String(link.base || '').replace(/\/+$/, ''), token = link.token;
  const pass = (ctx.creds && ctx.creds.pass) || '';
  const variants = [
    { root: `${base}/public.php/dav/files/${token}`, headers: pass ? { Authorization: basic('anonymous', pass) } : {}, nimi: 'WebDAV' },
    { root: `${base}/public.php/webdav`, headers: { Authorization: basic(token, pass) }, nimi: 'WebDAV (vana)' }
  ];
  let need401 = false, notFound = 0, lastErr = '';
  for (const v of variants) {
    let first;
    try { first = await propfind(v.root + '/', v.headers, ctx.signal); } catch (e) { return { olek: 'viga', teade: 'Pilveserveriga ei saanud ühendust: ' + H.netMsg(e) }; }
    if (first.status === 401 || first.status === 403) { need401 = true; continue; }
    if (first.status === 404) { notFound++; continue; }
    if (first.status !== 207) { lastErr = 'HTTP ' + first.status; continue; }
    // kaustad läbi (laiuti), piirid: kaustu 300, faile 5000
    const rootPath = new URL(v.root + '/').pathname;
    const rel = href => { let p; try { p = decodeURIComponent(new URL(href, v.root + '/').pathname); } catch (e) { p = href; } const rp = decodeURIComponent(rootPath); return p.startsWith(rp) ? p.slice(rp.length).replace(/\/+$/, '') : p.replace(/^\/+|\/+$/g, ''); };
    const files = []; const queue = []; let folders = 0;
    const take = (items, here) => {
      for (const it of items) {
        const r = rel(it.href);
        if (r === here) { if (!it.dir && here === '') files.push({ key: 'nc:', name: it.name || '', path: '', size: it.size, dl: { url: v.root, headers: v.headers } }); continue; }
        if (it.dir) { if (folders < 300) { folders++; queue.push(r); } continue; }
        if (files.length >= 5000) continue;
        const parts = r.split('/');
        files.push({ key: 'nc:' + r, name: parts.pop(), path: parts.join('/'), size: it.size, dl: { url: v.root + '/' + encPath(r), headers: v.headers } });
      }
    };
    take(parseMultistatus(first.text), '');
    while (queue.length) {
      const dir = queue.shift();
      let r; try { r = await propfind(v.root + '/' + encPath(dir) + '/', v.headers, ctx.signal); } catch (e) { lastErr = H.netMsg(e); break; }
      if (r.status === 207) take(parseMultistatus(r.text), dir);
    }
    return { olek: 'valmis', teade: `${files.length} faili${folders ? `, ${folders} kausta` : ''} (${v.nimi})`, failid: files };
  }
  // vana server vastab tundmatule jagamisele samuti 401 – jagamise leht ütleb, kas see on olemas
  if (need401 && !pass) { try { const r = await H.follow(`${base}/s/${token}`, { signal: ctx.signal, maxRedirects: 3 }); r.res && r.res.resume(); if (r.status === 404) return { olek: 'viga', teade: 'Jagamist ei leitud (404) – link on aegunud, kustutatud või vale.' }; } catch (e) { /* jätka paroolitaotlusega */ } }
  if (need401) return { olek: 'parool', teade: pass ? 'Parool ei sobi (server vastas 401) – kontrolli parooli.' : 'Jagamine on parooliga kaitstud – sisesta kirjas antud parool.' };
  if (notFound === variants.length) return { olek: 'viga', teade: 'Jagamist ei leitud (404) – link on aegunud, kustutatud või vale.' };
  // WebDAV pole lubatud → kogu jagamine ZIP-ina (või üksik fail)
  if (!pass) return { olek: 'valmis', teade: 'WebDAV pole lubatud – laen kogu jagamise ühe failina' + (lastErr ? ` (${lastErr})` : ''), failid: [], pakett: { url: `${base}/s/${token}/download`, headers: {}, name: '' } };
  return { olek: 'viga', teade: 'Faile ei saanud loetleda' + (lastErr ? ': ' + lastErr : '') + ' – ava link brauseris ja lisa failid käsitsi.' };
}

module.exports = { list, parseMultistatus, basic };
