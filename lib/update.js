'use strict';
// Uuenduste kontroll GitHubist: viimane release (või silt), privaatse repo jaoks tokeniga (fine-grained, Contents: Read-only).
// Võrguühenduse puudumisel ebaõnnestub vaikselt – tulemus salvestatakse ja kuvatakse ainult haldajale.
const DEFAULT_REPO = 'jyri20-dev/RPE_pakkumised';
const validRepo = r => /^[A-Za-z0-9_.-]{1,100}\/[A-Za-z0-9_.-]{1,100}$/.test(String(r || ''));
const parseVer = v => { const m = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(String(v || '').trim()); return m ? [+m[1], +(m[2] || 0), +(m[3] || 0)] : null; };
function cmpVer(a, b) {
  const x = parseVer(a), y = parseVer(b); if (!x || !y) return 0;
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] > y[i] ? 1 : -1;
  return 0;
}

async function check({ repo, token, current, apiBase, fetchImpl, timeout = 15000 }) {
  repo = String(repo || DEFAULT_REPO).trim();
  if (!validRepo(repo)) throw Object.assign(new Error('Repo nimi peab olema kujul omanik/nimi, nt ' + DEFAULT_REPO), { code: 400 });
  const base = String(apiBase || process.env.RPE_GITHUB_API || 'https://api.github.com').replace(/\/+$/, '');
  const f = fetchImpl || fetch;
  const headers = { 'Accept': 'application/vnd.github+json', 'User-Agent': 'RPE-Pakkumised', 'X-GitHub-Api-Version': '2022-11-28' };
  if (token) headers.Authorization = 'Bearer ' + String(token).trim();
  const get = async p => {
    let r; try { r = await f(base + p, { headers, signal: AbortSignal.timeout(timeout) }); }
    catch (e) { throw Object.assign(new Error('GitHubiga ei saa ühendust (' + ((e.cause && e.cause.code) || e.name || e.message) + ')'), { offline: true }); }
    const j = await r.json().catch(() => null);
    return { status: r.status, j };
  };
  const out = { t: new Date().toISOString(), repo, praegune: current, uusim: null, silt: null, url: `https://github.com/${repo}/releases`, fail: null, uuem: false };
  let r = await get(`/repos/${repo}/releases/latest`);
  if (r.status === 401) throw new Error('GitHubi token ei kehti (aegunud või vale).');
  if (r.status === 403) throw new Error('GitHub keeldus (tokenil pole õigust või päringute limiit täis): ' + ((r.j && r.j.message) || ''));
  if (r.status === 200 && r.j && r.j.tag_name) {
    out.silt = r.j.tag_name; out.uusim = (parseVer(r.j.tag_name) || []).join('.') || r.j.tag_name; out.url = r.j.html_url || out.url; out.nimi = r.j.name || '';
    out.avaldatud = r.j.published_at || null;
    const a = (r.j.assets || []).find(x => /\.spk$/i.test(x.name));
    if (a) out.fail = { nimi: a.name, url: a.browser_download_url, suurus: a.size };
  } else if (r.status === 404) {
    // release puudub → suurim versioonisilt
    const t = await get(`/repos/${repo}/tags?per_page=50`);
    if (t.status === 404) throw new Error(token ? 'Repot ei leitud – kontrolli nime ja tokeni õigusi (Contents: Read-only sellele repole).' : 'Repot ei leitud. Privaatse repo jaoks lisa GitHubi token.');
    if (t.status !== 200 || !Array.isArray(t.j)) throw new Error('GitHubi vastus: HTTP ' + t.status);
    const tags = t.j.map(x => x.name).filter(n => parseVer(n)).sort((a, b) => cmpVer(b, a));
    if (tags.length) { out.silt = tags[0]; out.uusim = parseVer(tags[0]).join('.'); out.url = `https://github.com/${repo}/releases/tag/${encodeURIComponent(tags[0])}`; }
  } else throw new Error('GitHubi vastus: HTTP ' + r.status);
  out.uuem = !!(out.uusim && cmpVer(out.uusim, current) > 0);
  return out;
}

module.exports = { check, cmpVer, parseVer, validRepo, DEFAULT_REPO };
