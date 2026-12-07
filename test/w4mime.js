'use strict';
// MIME-lugeja (lib/mime.js), kirja → päringu sisendi teisendus (lib/intake.js) ning kuupäeva-/arvuabid (public/ui.js, public/ext.js).
// Käivita: node test/w4mime.js
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const mime = require('../lib/mime');
const { mailToInput, senderAllowed } = require('../lib/intake');
const { analyse } = require('../lib/parse');
const { t, done } = require('./_w4abi');

const F = n => fs.readFileSync(path.join(__dirname, 'mime', n));
const xlsx = fs.readFileSync(path.join(__dirname, 'kululoend', 'v1_kood_rgb.xlsx'));
const pdf = fs.readFileSync(path.join(__dirname, 'pdf', '02_xobject.pdf'));

(async () => {
  await t('päised: kodeeritud sõnad (B/Q, jätkurida, kõrvuti sõnad), aadressid', () => {
    assert.strictEqual(mime.decodeWords('=?utf-8?Q?Hinnap=C3=A4ring_=E2=80=93?= =?utf-8?Q?_RH?= 318466'), 'Hinnapäring – RH 318466');
    assert.strictEqual(mime.decodeWords('=?UTF-8?B?w7U=?==?UTF-8?B?w6Q=?='), 'õä');
    // mitmebaidine täht kahe sõna vahel
    assert.strictEqual(mime.decodeWords('=?utf-8?B?' + Buffer.from([0xc3]).toString('base64') + '?= =?utf-8?B?' + Buffer.from([0xb5]).toString('base64') + '?='), 'õ');
    assert.strictEqual(mime.decodeWords('=?windows-1257?Q?=D0midt?='), 'Šmidt');
    assert.strictEqual(mime.decodeWords('=?iso-8859-13*et?Q?K=F5rge?='), 'Kõrge');
    const a = mime.parseAddrs('"Maasikas, Mari" <Mari@Nordecon.EE>, info@rpe.ee, =?utf-8?Q?J=C3=BCri?= <juri@rpe.ee>'.replace(/=\?utf-8\?Q\?J=C3=BCri\?=/, 'Jüri'));
    assert.deepStrictEqual(a.map(x => x.email), ['mari@nordecon.ee', 'info@rpe.ee', 'juri@rpe.ee']);
    assert.strictEqual(a[0].name, 'Maasikas, Mari');
  });
  await t('parameetrid: RFC 2231 (jätkud, %XX), Outlooki =?…?= nimi, 8-bitine UTF-8', () => {
    assert.strictEqual(mime.parseParams("attachment; filename*0*=utf-8''K%C3%BCla; filename*1*=_sild.xlsx").params.filename, 'Küla_sild.xlsx');
    assert.strictEqual(mime.parseParams("attachment; filename*=iso-8859-1'et'J%F5e.pdf").params.filename, 'Jõe.pdf');
    assert.strictEqual(mime.parseParams('application/pdf; name="=?utf-8?B?U2VsZXRza2lyaS5wZGY=?="').params.name, 'Seletskiri.pdf');
    assert.strictEqual(mime.parseParams('attachment; filename="' + Buffer.from('Ülevaade.docx').toString('latin1') + '"').params.filename, 'Ülevaade.docx');
    assert.strictEqual(mime.parseParams('multipart/mixed; boundary="a;b"').params.boundary, 'a;b');
  });
  await t('kooditabelid: utf-8, iso-8859-1 (=1252), windows-1257, iso-8859-13, tundmatu → utf-8', () => {
    assert.strictEqual(mime.decodeBytes(Buffer.from([0xf5, 0xe4, 0xf6, 0xfc, 0xd0, 0xde, 0xf0, 0xfe]), 'windows-1257'), 'õäöüŠŽšž');
    assert.strictEqual(mime.decodeBytes(Buffer.from([0xf5, 0x80]), 'iso-8859-1'), 'õ€');
    assert.strictEqual(mime.decodeBytes(Buffer.from([0xd5, 0x8a]), 'cp1252'), 'ÕŠ');
    assert.strictEqual(mime.decodeBytes(Buffer.from([0xf5, 0xd0]), 'ISO-8859-13'), 'õŠ');
    assert.strictEqual(mime.decodeBytes(Buffer.from('õun', 'utf8'), 'x-tundmatu'), 'õun');
    assert.strictEqual(mime.decodeBytes(Buffer.from([0xf5, 0x75, 0x6e]), 'us-ascii'), 'õun', 'vale silt → 1252');
  });
  await t('HTML → tekst (Outlooki lõigud, tabel, olemid, style/script välja)', () => {
    const s = mime.htmlToText('<html><head><style>p{x}</style><script>x()</script></head><body><p class=MsoNormal>Tere,<o:p></o:p></p>\r\n<p>Rida&nbsp;2 &amp; &otilde; &#8222;x&#8220; &#x20ac;</p><table><tr><td>Tähtaeg</td><td>16.12.2026</td></tr></table><ul><li>üks</li></ul>Ü<br>lõpp</body></html>');
    assert.strictEqual(s, 'Tere,\nRida 2 & õ „x“ €\n\nTähtaeg | 16.12.2026\n\n• üks\n\nÜ\nlõpp');
  });
  await t('Outlooki kiri: multipart/mixed → related → alternative, QP tekst, xlsx (RFC 2231) ja pdf manused, inline logo', () => {
    const m = mime.parse(F('outlook-multipart.eml'));
    assert.strictEqual(m.subject, 'Hinnapäring – hange nr 318466 „Kulli silla ümberehitus“');
    assert.strictEqual(mime.addrText(m.from), 'Mari Maasikas <mari.maasikas@nordecon.ee>');
    assert.strictEqual(mime.addrText(m.cc[0]), 'Jüri Kähr <juri@rpe.ee>');
    assert.strictEqual(m.dateObj.toISOString(), '2026-12-07T07:42:10.000Z');
    assert.ok(m.messageId.startsWith('<AM6PR05MB6118'));
    assert.ok(/Pakkumise tähtaeg on 16\. detsember 2026/.test(m.text), 'tekst text/plain osast');
    assert.ok(!/MsoNormal|<p/.test(m.text));
    assert.ok(/WordSection1/.test(m.html), 'HTML jääb alles');
    const names = m.attachments.map(a => a.filename);
    assert.deepStrictEqual(names, ['image001.png', 'Kulli_kululoend_Märt.xlsx', 'Seletskiri Kulli.pdf']);
    assert.ok(m.attachments[1].data.equals(xlsx), 'xlsx baitide kaupa sama');
    assert.ok(m.attachments[2].data.equals(pdf), 'pdf baitide kaupa sama');
    assert.strictEqual(m.attachments[0].inline, true);
    assert.strictEqual(m.attachments[0].cid, 'image001.png@01DB4C1A.5E6F7A80');
    const inp = mailToInput(m);
    assert.deepStrictEqual(inp.files.map(f => f.name), ['Kulli_kululoend_Märt.xlsx', 'Seletskiri Kulli.pdf'], 'logo jäetakse välja, xlsx enne pdf-i');
    assert.ok(Buffer.from(inp.files[0].data, 'base64').equals(xlsx));
    assert.ok(/^From: Mari Maasikas <mari.maasikas@nordecon.ee>\nSent: Mon, 7 Dec 2026 07:42:10 \+0000\nTo: RPE Liikluskorraldus <paringud@rpe.ee>\nCc: Jüri Kähr <juri@rpe.ee>\nSubject: Hinnapäring/.test(inp.text), inp.text.slice(0, 300));
    const g = analyse(inp.text, { ownDomain: 'rpe.ee' });
    assert.strictEqual(g[0].rh, '318466'); assert.strictEqual(g[0].dl, '2026-12-16'); assert.strictEqual(g[0].kl, 'Nordecon AS'); assert.strictEqual(g[0].email, 'mari.maasikas@nordecon.ee');
  });
  await t('edastatud kiri manusena (message/rfc822): sisemine kiri ja selle xlsx', () => {
    const m = mime.parse(F('forward-rfc822.eml'));
    assert.strictEqual(m.forwarded.length, 1);
    assert.strictEqual(m.forwarded[0].subject, 'RH 318356 Uru silla remont - hinnapakkumine');
    assert.strictEqual(m.forwarded[0].from.email, 'mari.maasikas@nordecon.ee');
    assert.strictEqual(m.attachments.length, 1);
    assert.strictEqual(m.attachments[0].forwarded, true);
    assert.ok(m.attachments[0].data.equals(xlsx));
    const inp = mailToInput(m);
    assert.ok(/Saadan edasi[\s\S]*-----Original Message-----\nFrom: Mari Maasikas <mari.maasikas@nordecon.ee>\nSent: Wed, 2 Dec 2026/.test(inp.text));
    const g = analyse(inp.text, { ownDomain: 'rpe.ee' });
    assert.strictEqual(g.length, 1); assert.strictEqual(g[0].rh, '318356'); assert.strictEqual(g[0].dl, '2026-12-14'); assert.strictEqual(g[0].la, 'Ajutised foorid'); assert.strictEqual(g[0].ki, 'Mari Maasikas');
  });
  await t('windows-1257 8-bitine kiri ja teema', () => {
    const m = mime.parse(F('win1257.eml'));
    assert.strictEqual(m.subject, 'Põltsamaa jõe sild – hinnapäring');
    assert.strictEqual(m.from.name, 'Tõnu Šmidt');
    assert.ok(m.text.includes('Šahti ja Žõgova teelõik suletakse 2 kuuks.'));
    assert.ok(!m.text.includes('\r'));
    assert.strictEqual(analyse(mailToInput(m).text, { ownDomain: 'rpe.ee' })[0].dl, '2026-12-18');
  });
  await t('ainult HTML (iso-8859-13, quoted-printable), 8-bitine saatja nimi', () => {
    const m = mime.parse(F('html-only.eml'));
    assert.strictEqual(m.subject, 'Kõrgessaare tee remont');
    assert.strictEqual(m.from.name, 'Ööbik, Ülle');
    assert.ok(m.text.includes('Pakkumise tähtaeg | 21.12.2026'));
    assert.ok(m.text.includes('Parimat\nÜlle Ööbik'));
  });
  await t('erijuhud: .eml manusena, winmail.dat, .msg manus, allkiri, puuduv lõpupiir, LF-reavahetused', () => {
    const inner = 'From: a@b.ee\nSubject: Sisemine\n\nSisu õ\n';
    const raw = ['From: x@rpe.ee', 'Subject: Test', 'Content-Type: multipart/mixed; boundary=zz', '', 'preambul', '--zz', 'Content-Type: text/plain; charset=utf-8', '', 'Põhitekst', '--zz',
      'Content-Type: application/octet-stream; name="paring.eml"', 'Content-Disposition: attachment; filename="paring.eml"', 'Content-Transfer-Encoding: base64', '', Buffer.from(inner).toString('base64'), '--zz',
      'Content-Type: application/ms-tnef; name="winmail.dat"', 'Content-Transfer-Encoding: base64', '', 'eJ8+IgAA', '--zz',
      'Content-Type: application/vnd.ms-outlook; name="vana.msg"', 'Content-Disposition: attachment; filename="vana.msg"', '', 'xx', '--zz',
      'Content-Type: application/pkcs7-signature; name="smime.p7s"', '', 'xx', '--zz', 'Content-Type: text/csv; name="a.csv"', '', 'a;b', ''].join('\n');
    const m = mime.parse(Buffer.from(raw));
    assert.strictEqual(m.text, 'Põhitekst');
    assert.strictEqual(m.forwarded[0].subject, 'Sisemine');
    assert.strictEqual(m.forwarded[0].text.trim(), 'Sisu õ');
    assert.ok(m.notes.some(n => /winmail\.dat/.test(n)));
    const inp = mailToInput(m);
    assert.deepStrictEqual(inp.files.map(f => f.name), ['a.csv'], 'p7s ja msg välja');
    assert.ok(inp.notes.some(n => /vana\.msg/.test(n)));
    assert.ok(/-----Original Message-----\nFrom: a@b.ee/.test(inp.text));
  });
  await t('lubatud saatjad', () => {
    assert.ok(senderAllowed('', 'kes@iganes.ee'));
    assert.ok(senderAllowed('@rpe.ee, nordecon.ee', 'mati@rpe.ee'));
    assert.ok(senderAllowed('@rpe.ee, nordecon.ee', 'mari@mail.nordecon.ee'));
    assert.ok(!senderAllowed('@rpe.ee, nordecon.ee', 'x@notnordecon.ee'));
    assert.ok(senderAllowed('mari@merko.ee', 'Mari@Merko.ee'));
    assert.ok(!senderAllowed('mari@merko.ee', 'juri@merko.ee'));
    assert.ok(!senderAllowed('rpe.ee', ''));
  });
  await t('ui.js: kuupäevad pp.kk.aaaa ja arvud komaga', () => {
    const U = require('../public/ui.js');
    const y = new Date().getFullYear();
    assert.strictEqual(U.parseDate('16.12.2026'), '2026-12-16');
    assert.strictEqual(U.parseDate(' 6.1.2027 '), '2027-01-06');
    assert.strictEqual(U.parseDate('16.12'), `${y}-12-16`);
    assert.strictEqual(U.parseDate('16.12.', 2030), '2030-12-16', 'aastata → olemasoleva väärtuse aasta');
    assert.strictEqual(U.parseDate('16.12.26'), '2026-12-16');
    assert.strictEqual(U.parseDate('2026-12-16'), '2026-12-16');
    assert.strictEqual(U.parseDate('16/12/2026'), '2026-12-16');
    assert.strictEqual(U.parseDate('16122026'), '2026-12-16');
    assert.strictEqual(U.parseDate(''), '');
    assert.strictEqual(U.parseDate('31.02.2026'), null);
    assert.strictEqual(U.parseDate('16.1'), `${y}-01-16`);
    assert.strictEqual(U.parseDate('16.'), null);
    assert.strictEqual(U.parseDate('homme'), null);
    assert.strictEqual(U.fmtDate('2026-12-16'), '16.12.2026');
    assert.strictEqual(U.fmtDate('2026-12-16T10:00:00Z'), '16.12.2026');
    assert.ok(U.dAttr('2026-12-16').includes('value="16.12.2026"') && U.dAttr('2026-12-16').includes('data-iso="2026-12-16"') && U.dAttr('').includes('value=""'));
    assert.strictEqual(U.val({ dataset: { date: '1', iso: '2026-12-16' }, value: '16.12' }), '2026-12-16');
    assert.strictEqual(U.val({ dataset: {}, value: 'x' }), 'x');
    assert.strictEqual(U.nShow(10.333), '10,33'); assert.strictEqual(U.nShow(8), '8'); assert.strictEqual(U.nShow(7.5), '7,5');
    assert.strictEqual(U.fh(10.333), '10,33'); assert.strictEqual(U.fh(1234.5), '1 234,50'); assert.strictEqual(U.fh(0), '0,00');
    assert.strictEqual(U.parseNum('10,5'), 10.5); assert.strictEqual(U.parseNum('10.5'), 10.5); assert.strictEqual(U.parseNum('1 234,5'), 1234.5); assert.strictEqual(U.parseNum('x'), 0);
  });
  await t('ext.js: tähtaegade bänner', () => {
    global.window = {}; require('../public/ext.js'); const X = global.window.RPEExt;
    const list = [{ id: 'a', nr: 'RPE-2026-001', nm: 'Kulli', dl: '2026-12-05', staatus: 'mustand' }, { id: 'b', nr: 'RPE-2026-002', nm: 'Uru', dl: '2026-12-09', staatus: 'saadetud' },
      { id: 'c', nr: 'RPE-2026-003', nm: 'Kauge', dl: '2027-01-30', staatus: 'mustand' }, { id: 'd', nr: 'RPE-2026-004', nm: 'Võidetud', dl: '2026-12-06', staatus: 'voidetud' }, { id: 'e', nr: 'RPE-2026-005', nm: 'Saadetud vana', dl: '2026-12-01', staatus: 'saadetud' }];
    const h = X.dlBanner(list, '2026-12-07', 3);
    assert.ok(/1 pakkumise tähtaeg on möödas, 1 pakkumise tähtaeg 3 päeva jooksul/.test(h), h);
    assert.ok(h.includes('#/p/a') && h.includes('#/p/b') && !h.includes('#/p/c') && !h.includes('#/p/d') && !h.includes('#/p/e'));
    assert.ok(h.includes('05.12.2026') && h.includes('möödas 2 p') && h.includes('2 p pärast'));
    assert.strictEqual(X.dlBanner([list[2]], '2026-12-07', 3), '');
  });
  done('MIME ja kuupäevade testid');
})();
