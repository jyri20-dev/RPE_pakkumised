#!/usr/bin/env python3
"""Minimal hand-written PDF builder for sign-counter tests.
make_pdf(pages, xobjects=None, out=path, rotate=None, mediabox=None, cid=False, type3=False)
pages: list of content-stream strings. Font /F1 = Helvetica (WinAnsi), /F2 = CID Identity-H with ToUnicode
(glyph id = unicode codepoint), /F3 = Type3 font with ToUnicode (codes = ASCII).
xobjects: dict name -> (content, matrix or None, bbox)  (Form XObjects available on every page as /Name)
"""
import zlib, sys

def make_pdf(pages, out, xobjects=None, rotate=None, mediabox=(0, 0, 1190, 842), compress=True, nested_xobj=None):
    objs = []
    def add(b):
        objs.append(b if isinstance(b, bytes) else b.encode('latin1'))
        return len(objs)
    def stream(dict_s, data):
        if isinstance(data, str): data = data.encode('latin1')
        if compress:
            data = zlib.compress(data)
            dict_s += ' /Filter /FlateDecode'
        return ('<< %s /Length %d >>\nstream\n' % (dict_s, len(data))).encode('latin1') + data + b'\nendstream'
    catalog = add('')  # placeholder 1
    pages_id = add('')  # placeholder 2
    f1 = add('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>')
    # CID font: codes are 2-byte = unicode code point; ToUnicode identity over 0x0020-0x00FF
    tu = stream('', '/CIDInit /ProcSet findresource begin 12 dict begin begincmap\n1 begincodespacerange <0000> <FFFF> endcodespacerange\n1 beginbfrange <0020> <00FF> <0020> endbfrange\nendcmap CMapName currentdict /CMap defineresource pop end end')
    tu_id = add(tu)
    desc = add('<< /Type /Font /Subtype /CIDFontType2 /BaseFont /ArialMT /CIDSystemInfo << /Registry (Adobe) /Ordering (Identity) /Supplement 0 >> /DW 556 >>')
    f2 = add('<< /Type /Font /Subtype /Type0 /BaseFont /ArialMT /Encoding /Identity-H /DescendantFonts [%d 0 R] /ToUnicode %d 0 R >>' % (desc, tu_id))
    # Type3 font: one square glyph for every code, ToUnicode for ASCII 32..126
    sq = add(stream('', '600 0 0 0 600 700 d1 0 0 600 700 re f'))
    tu3 = add(stream('', '/CIDInit /ProcSet findresource begin 12 dict begin begincmap\n1 begincodespacerange <00> <FF> endcodespacerange\n1 beginbfrange <20> <7E> <0020> endbfrange\nendcmap CMapName currentdict /CMap defineresource pop end end'))
    diffs = ' '.join('/g' for _ in range(95))
    f3 = add('<< /Type /Font /Subtype /Type3 /FontBBox [0 0 600 700] /FontMatrix [0.001 0 0 0.001 0 0] /CharProcs << /g %d 0 R >> /Encoding << /Type /Encoding /Differences [32 %s] >> /FirstChar 32 /LastChar 126 /Widths [%s] /ToUnicode %d 0 R >>' % (sq, diffs, ' '.join(['600'] * 95), tu3))
    xo_ids = {}
    font_res = '/Font << /F1 %d 0 R /F2 %d 0 R /F3 %d 0 R >>' % (f1, f2, f3)
    # nested xobjects first (referenced by other xobjects)
    for coll in (nested_xobj or {}, xobjects or {}):
        for name, (content, matrix, bbox) in coll.items():
            inner = ''
            if coll is xobjects and nested_xobj:
                inner = ' /XObject << %s >>' % ' '.join('/%s %d 0 R' % (n, i) for n, i in xo_ids.items())
            d = '/Type /XObject /Subtype /Form /BBox [%s] /Resources << %s%s >>' % (' '.join(map(str, bbox)), font_res, inner)
            if matrix: d += ' /Matrix [%s]' % ' '.join(map(str, matrix))
            xo_ids[name] = add(stream(d, content))
    xo_res = (' /XObject << %s >>' % ' '.join('/%s %d 0 R' % (n, i) for n, i in xo_ids.items())) if xo_ids else ''
    res = add('<< %s%s >>' % (font_res, xo_res))
    kids = []
    for p in pages:
        c = add(stream('', p))
        rot = (' /Rotate %d' % rotate) if rotate else ''
        kids.append(add('<< /Type /Page /Parent %d 0 R /MediaBox [%s] /Resources %d 0 R /Contents %d 0 R%s >>' % (pages_id, ' '.join(map(str, mediabox)), res, c, rot)))
    objs[catalog - 1] = ('<< /Type /Catalog /Pages %d 0 R >>' % pages_id).encode()
    objs[pages_id - 1] = ('<< /Type /Pages /Kids [%s] /Count %d >>' % (' '.join('%d 0 R' % k for k in kids), len(kids))).encode()
    outb = bytearray(b'%PDF-1.5\n%\xe2\xe3\xcf\xd3\n'); offs = []
    for i, o in enumerate(objs):
        offs.append(len(outb)); outb += b'%d 0 obj\n' % (i + 1) + o + b'\nendobj\n'
    x = len(outb)
    outb += b'xref\n0 %d\n0000000000 65535 f \n' % (len(objs) + 1)
    for o in offs: outb += b'%010d 00000 n \n' % o
    outb += b'trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n' % (len(objs) + 1, x)
    open(out, 'wb').write(outb)

def tj(x, y, s, size=8, font='F1', extra=''):
    return 'BT /%s %g Tf %s %g %g Td (%s) Tj ET\n' % (font, size, extra, x, y, s)

def tm(a, b, c, d, e, f, s, size=8, font='F1', extra=''):
    return 'BT /%s %g Tf %s %g %g %g %g %g %g Tm (%s) Tj ET\n' % (font, size, extra, a, b, c, d, e, f, s)

def cid(s):
    return '<' + ''.join('%04X' % ord(c) for c in s) + '>'
