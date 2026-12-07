'use strict';
// Google Mapsi link (maps.app.goo.gl, goo.gl/maps, google.com/maps …) → koordinaadid ja kohanimi.
// Lühilink suunatakse ümber pika aadressini, kus on koordinaadid (!3d…!4d… = koha marker, @lat,lon = vaate kese,
// ?q=lat,lon / ll= / center=). ELi nõusolekuleht (consent.google.com?continue=…) – koordinaadid loetakse continue-aadressist.
// Kui aadressis koordinaate pole, loetakse lehe HTML (APP_INITIALIZATION_STATE, staticmap center, og:title).
const H = require('./http');

const okLL = (lat, lon) => isFinite(lat) && isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(lat === 0 && lon === 0);
const dec = s => { let t = String(s || ''); for (let i = 0; i < 3; i++) { try { const d = decodeURIComponent(t.replace(/\+/g, ' ')); if (d === t) break; t = d; } catch (e) { break; } } return t; };

// Tekstist (aadress või HTML) koordinaadid: { lat, lon, kuidas }
function coordsFrom(s) {
  const t = dec(s);
  const pats = [
    [/!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/, 'marker'],
    [/[?&](?:q|query|destination|daddr)=\s*(?:loc:)?(-?\d{1,2}\.\d+)\s*,\s*\+?(-?\d{1,3}\.\d+)/i, 'parameeter'],
    [/\/(?:search|place)\/(?:[^/]*\/)?(-?\d{1,2}\.\d+)\s*,\s*\+?(-?\d{1,3}\.\d+)/, 'tee'],
    [/[?&](?:ll|sll|center|cbll)=\s*(-?\d{1,2}\.\d+)\s*,\s*\+?(-?\d{1,3}\.\d+)/i, 'vaate kese'],
    [/@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/, 'vaate kese']
  ];
  for (const [re, how] of pats) { const m = re.exec(t); if (m) { const lat = +m[1], lon = +m[2]; if (okLL(lat, lon)) return { lat, lon, kuidas: how }; } }
  return null;
}
function coordsFromHtml(html) {
  const s = String(html || '');
  let m = /APP_INITIALIZATION_STATE\s*=\s*\[\[\[\s*[-\d.e]+\s*,\s*(-?\d{1,3}\.\d+)\s*,\s*(-?\d{1,2}\.\d+)\s*\]/.exec(s); // [suum, lon, lat]
  if (m && okLL(+m[2], +m[1])) return { lat: +m[2], lon: +m[1], kuidas: 'lehe kaart' };
  m = /staticmap\?[^"']*?center=(-?\d{1,2}\.\d+)(?:%2C|,)\s*(-?\d{1,3}\.\d+)/i.exec(s);
  if (m && okLL(+m[1], +m[2])) return { lat: +m[1], lon: +m[2], kuidas: 'lehe kaart' };
  m = /<meta[^>]+(?:itemprop|property)="(?:og:)?url"[^>]+content="([^"]+)"/i.exec(s);
  if (m) { const c = coordsFrom(m[1].replace(/&amp;/g, '&')); if (c) return c; }
  return coordsFrom(s.slice(0, 400000));
}
function placeFrom(u) {
  const t = dec(u);
  let m = /\/maps\/place\/([^/@?]+)/.exec(t);
  if (m && !/^-?\d+\.\d+,/.test(m[1])) return m[1].replace(/\+/g, ' ').trim();
  m = /[?&]q=([^&]+)/.exec(t);
  if (m && !coordsFrom('?q=' + m[1])) return m[1].replace(/\+/g, ' ').trim();
  return '';
}
function titleFrom(html) {
  const m = /<meta[^>]+property="og:title"[^>]+content="([^"]+)"/i.exec(html) || /<title>([^<]+)<\/title>/i.exec(html);
  const t = m ? m[1].replace(/&amp;/g, '&').replace(/\s*[-–·]\s*Google\s*Maps\s*$/i, '').trim() : '';
  return /^Google Maps$/i.test(t) ? '' : t;
}

// → { asukoht: { lat, lon, nimi, kuidas, url } } või { asukoht: { nimi } } (ainult nimi – geokodeeritakse) või viga
async function resolve(link, ctx = {}) {
  let found = coordsFrom(link.url), place = placeFrom(link.url), last = link.url;
  if (!found) {
    let r;
    try {
      r = await H.follow(link.url, { signal: ctx.signal, maxRedirects: 10, headers: { Accept: 'text/html' },
        onRedirect: u => { last = u; const c = coordsFrom(u); if (!place) place = placeFrom(u); if (c && c.kuidas !== 'vaate kese') { found = c; return false; } if (c && !found) found = c; return true; } });
    } catch (e) { if (!found) return { olek: 'viga', teade: 'Kaardilinki ei saanud avada: ' + H.netMsg(e) }; }
    if (r && r.res) {
      const html = await H.readText(r, 2e6).catch(() => '');
      if (!found || found.kuidas === 'vaate kese') { const c = coordsFromHtml(html); if (c) found = c; }
      if (!place) place = titleFrom(html);
    }
  }
  if (found) return { olek: 'valmis', asukoht: { lat: +found.lat.toFixed(6), lon: +found.lon.toFixed(6), nimi: place, kuidas: found.kuidas, url: last }, teade: `${found.lat.toFixed(5)}, ${found.lon.toFixed(5)}${place ? ' – ' + place : ''}` };
  if (place) return { olek: 'valmis', asukoht: { nimi: place, url: last }, teade: `Koordinaate ei leitud, kohanimi: ${place}` };
  return { olek: 'viga', teade: 'Lingist ei leitud koordinaate ega kohanime – ava link brauseris ja kopeeri koordinaadid (paremklõps kaardil).' };
}

// Muu kaardilink: koordinaadid ainult aadressist (mlat/mlon, #map=z/lat/lon, ll=, lat=&lon=, x/y L-EST ei toeta)
function resolveOther(link) {
  const t = dec(link.url);
  const marker = /[?&]mlat=(-?\d+\.\d+)&mlon=(-?\d+\.\d+)/.exec(t) || /[?&](?:lat|y)=(-?\d{1,2}\.\d+)&(?:lon|lng|x)=(-?\d{1,3}\.\d+)/.exec(t);
  const m = marker || /#map=\d+\/(-?\d+\.\d+)\/(-?\d+\.\d+)/.exec(t) || /[?&]ll=(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/.exec(t) || /[?&]cp=(-?\d{1,2}\.\d+)~(-?\d{1,3}\.\d+)/.exec(t);
  if (m && okLL(+m[1], +m[2])) return { olek: 'valmis', asukoht: { lat: +(+m[1]).toFixed(6), lon: +(+m[2]).toFixed(6), nimi: '', kuidas: marker ? 'marker' : 'vaate kese', url: link.url }, teade: `${(+m[1]).toFixed(5)}, ${(+m[2]).toFixed(5)}` };
  if (/^https?:\/\/kaart\.delfi\.ee\/?\?[^#]*\bbookmark=[a-f0-9]{32}\b/i.test(t)) return { olek: 'valmis', teade: 'Delfi järjehoidja. Ava algne kaart ja kontrolli objekti ligipääsu.' };
  return { olek: 'viga', teade: 'Kaardilingist ei leitud asukohta. Ava algne kaart ja sisesta sõidukaugus käsitsi.' };
}

module.exports = { resolve, resolveOther, coordsFrom, coordsFromHtml, placeFrom, titleFrom };
