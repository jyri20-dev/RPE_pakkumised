'use strict';
// Otsene faililink (…/fail.pdf) ja tavaline veebileht: lehe tekst analüüsi jaoks ning lehel olevad dokumendilingid.
const H = require('./http');
const { trimUrl } = require('../links');

const DOC_EXT = /\.(pdf|zip|xlsx|xlsm|xls|docx|doc|dwg|dxf|txt|csv)(?:$|[?#])/i;
const htmlDec = s => String(s || '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (m, n) => String.fromCharCode(+n));
function htmlText(html) {
  return htmlDec(String(html || '').replace(/<(script|style|noscript|svg|head)\b[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>|<\/(p|div|li|tr|h\d|section|article)>/gi, '\n').replace(/<[^>]+>/g, ' '))
    .replace(/[ \t ]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
}

function fileList(link) {
  let name = ''; try { name = decodeURIComponent(new URL(link.url).pathname.split('/').pop() || ''); } catch (e) { /* */ }
  return { olek: 'valmis', failid: [{ key: 'url:' + link.url, name, path: '', size: null, dl: { url: link.url, kind: 'html-check' } }], teade: 'Otsene faililink' };
}

// Veebileht: kui vastus on hoopis fail, salvestatakse see kohe (ctx.save(r) → fail kettal)
async function webList(link, ctx = {}) {
  let r;
  try { r = await H.follow(link.url, { signal: ctx.signal, headers: { Accept: 'text/html,*/*' } }); }
  catch (e) { return { olek: 'viga', teade: 'Lehte ei saanud avada: ' + H.netMsg(e) }; }
  if (r.status === 401 || r.status === 403) { r.res && r.res.resume(); return { olek: 'parool', teade: `Leht vajab sisselogimist (HTTP ${r.status}) – ava link brauseris ja lisa failid käsitsi.` }; }
  if (r.status !== 200) { r.res && r.res.resume(); return { olek: 'viga', teade: 'Leht vastas HTTP ' + r.status }; }
  const ct = String(r.headers['content-type'] || '');
  if (!/text\/html|application\/xhtml/i.test(ct)) {
    if (!ctx.save) { r.res.resume(); return { olek: 'viga', teade: 'Link annab faili, mitte veebilehe' }; }
    try { const saved = await ctx.save(r); return { olek: 'valmis', failid: [Object.assign({ key: 'url:' + link.url, path: '' }, saved)], teade: 'Link andis faili' }; }
    catch (e) { return { olek: 'viga', teade: H.netMsg(e) }; }
  }
  const html = await H.readText(r, 2e6);
  const text = htmlText(html);
  const title = htmlDec((/<title[^>]*>([^<]*)<\/title>/i.exec(html) || [])[1] || '').trim();
  const failid = []; const seen = new Set();
  for (const m of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"'#]+)["'][^>]*>([\s\S]*?)<\/a>/gi)) {
    let u; try { u = new URL(htmlDec(m[1]), r.url).toString(); } catch (e) { continue; }
    if (!/^https?:/i.test(u) || !DOC_EXT.test(u) || seen.has(u)) continue;
    seen.add(u);
    const label = htmlText(m[2]).slice(0, 120);
    let name = ''; try { name = decodeURIComponent(new URL(trimUrl(u)).pathname.split('/').pop()); } catch (e) { /* */ }
    failid.push({ key: 'url:' + u, name: name || label || 'fail', path: label && label !== name ? label : '', size: null, dl: { url: u, kind: 'html-check' } });
    if (failid.length >= 300) break;
  }
  let host = ''; try { host = new URL(r.url).hostname; } catch (e) { /* */ }
  const tekstid = text.length >= 200 ? [{ name: H.safeName(`${host} – ${title || 'veebileht'}`).slice(0, 120) + '.txt', text: `VEEBILEHT: ${r.url}\n${title}\n\n${text.slice(0, 200000)}` }] : [];
  return { olek: 'valmis', failid, tekstid, teade: `${title || host}${failid.length ? ` – ${failid.length} dokumendilinki` : ''}` };
}

module.exports = { fileList, webList, htmlText };
