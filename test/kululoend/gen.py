# Sünteetilised kululoendid parseKululoend/fillKululoend testimiseks (openpyxl).
# Käivita: python3 test/kululoend/gen.py  → kirjutab *.xlsx ja expected.json siia kausta.
# Iga variant jäljendab mõnda päriselus nähtud vormi: eri päiste sõnastus, päis mitte 1. real,
# mitu lehte, liidetud päised, kollane rgb / teema+tint / indekseeritud värv, valemid,
# vahesummad, peidetud read/veerud, tekstina salvestatud komaga arvud, x:-eesliitega XML.
import json, os, re, zipfile, io, sys
from openpyxl import Workbook
from openpyxl.styles import PatternFill, Font, Color
from openpyxl.writer.theme import theme_xml

D = os.path.dirname(os.path.abspath(__file__))
EXP = {}
YEL = PatternFill('solid', fgColor='FFFF00')
GRAY = PatternFill('solid', fgColor='D9D9D9')
NBSP = ' '


def fill_row(ws, r, cols, fill):
    for c in cols:
        ws[f'{c}{r}'].fill = fill


def save(wb, name, post=None):
    bio = io.BytesIO(); wb.save(bio)
    data = bio.getvalue()
    if post:
        zin = zipfile.ZipFile(io.BytesIO(data)); out = io.BytesIO()
        zout = zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED)
        for it in zin.infolist():
            b = zin.read(it.filename)
            b2 = post(it.filename, b)
            zout.writestr(it, b2 if b2 is not None else b)
        zout.close(); data = out.getvalue()
    open(os.path.join(D, name), 'wb').write(data)


# 1) Kood/Nimetus/Ühik/Kogus/Ühikuhind/Summa, päis 3. real, rgb kollane, tekstina kogused, olemasolevad summa valemid
wb = Workbook(); ws = wb.active; ws.title = 'Kululoend'
ws['A1'] = 'Objekt: Tulika tn ümberehitus'
for c, v in zip('ABCDEF', ['Kood', 'Nimetus', 'Ühik', 'Kogus', 'Ühikuhind', 'Summa']): ws[f'{c}3'] = v
ws['A4'] = '1 ÜLDKULUD'; ws.merge_cells('A4:F4'); fill_row(ws, 4, 'ABCDEF', GRAY)
ws.append([10201, 'Proovivõtt ja katsetamine', 'kogusumma', 1, None, '=D5*E5'])
ws['A6'] = '7 LIIKLUSKORRALDUS'; ws.merge_cells('A6:F6'); fill_row(ws, 6, 'ABCDEF', GRAY)
ws.append([70901, 'Ajutine liikluskorraldus', 'kogusumma', 1, None, '=D7*E7'])
ws.append([70902, 'Ajutised liiklusmärgid', 'tk', '12', None, '=D8*E8'])
ws.append([70903, 'Ajutine  teepiire\n(betoonplokid)', 'm' + NBSP, '1' + NBSP + '250,5', None, '=D9*E9'])
ws.append(['Kokku', None, None, None, None, '=SUM(F5:F9)'])
for r in (7, 8, 9): fill_row(ws, r, 'ABCDEF', YEL)
save(wb, 'v1_kood_rgb.xlsx')
EXP['v1_kood_rgb.xlsx'] = dict(sheet='Kululoend', col=dict(art='A', nm='B', u='C', q='D', p='E', s='F'), rows=[
    dict(xr=7, art='70901', nm='Ajutine liikluskorraldus', u='kogusumma', q=1, sec='7 LIIKLUSKORRALDUS'),
    dict(xr=8, art='70902', nm='Ajutised liiklusmärgid', u='tk', q=12),
    dict(xr=9, art='70903', nm='Ajutine teepiire (betoonplokid)', u='m', q=1250.5)],
    fill=[dict(xr=7, p=1500), dict(xr=8, p=35.5), dict(xr=9, text='ei paku')],
    expect={'E7': 1500, 'F7': 1500, 'E8': 35.5, 'F8': 426, 'E9': 'ei paku', 'F10': 1926})

# 2) Pos/Tööde kirjeldus/Mõõtühik/Maht/Hind/Maksumus, päis 6. real, kollane teemavärv + tint
THEME = theme_xml.replace('<a:srgbClr val="8064A2"/>', '<a:srgbClr val="FFC000"/>')  # Office 2013+ accent4 = kuldne
wb = Workbook(); wb.loaded_theme = THEME.encode(); ws = wb.active; ws.title = 'Hinnatabel'
ws['A1'] = 'Hinnapäring'; ws['A2'] = 'Tellija: Nordecon AS'; ws['A3'] = 'Objekt: Tallinna tee'; ws['A4'] = 'Tähtaeg 16.12.2026'
for c, v in zip('ABCDEF', ['Pos.', 'Tööde kirjeldus', 'Mõõtühik', 'Maht', 'Hind', 'Maksumus']): ws[f'{c}6'] = v
rows = [('7.1', 'Liikluskorraldusprojekt', 'kompl', 1), ('7.2', 'Ajutised foorid', 'kuu', 3),
        ('7.3', 'Teekatte märgistus', 'm²', 420), ('7.4', 'Ajutised märgid', 'tk', 18), ('7.5', 'Valgustõkked', 'tk', 6)]
for i, (a, b, c, d) in enumerate(rows):
    r = 7 + i; ws[f'A{r}'] = a; ws[f'B{r}'] = b; ws[f'C{r}'] = c; ws[f'D{r}'] = d; ws[f'F{r}'] = f'=D{r}*E{r}'
th = lambda t, tint: PatternFill('solid', fgColor=Color(theme=t, tint=tint))
fill_row(ws, 7, 'ABCDEF', th(7, 0.5999938962981048))   # accent4 heledam 60% → FFE699
fill_row(ws, 8, 'ABCDEF', th(9, 0.7999816888943144))   # accent6 heledam 80% → virsik (ei ole kollane)
fill_row(ws, 9, 'ABCDEF', th(7, 0.7999816888943144))   # accent4 heledam 80% → FFF2CC
fill_row(ws, 10, 'ABCDEF', th(2, -0.0999))             # lt2 tumedam 10% → beež (ei ole kollane)
fill_row(ws, 11, 'ABCDEF', th(7, 0))                    # accent4 → FFC000
ws['E12'] = 'KOKKU'; ws['F12'] = '=SUM(F7:F11)'
save(wb, 'v2_pos_theme.xlsx')
EXP['v2_pos_theme.xlsx'] = dict(sheet='Hinnatabel', col=dict(art='A', nm='B', u='C', q='D', p='E', s='F'), rows=[
    dict(xr=7, art='7.1', nm='Liikluskorraldusprojekt', u='kompl', q=1),
    dict(xr=9, art='7.3', nm='Teekatte märgistus', u='m²', q=420),
    dict(xr=11, art='7.5', nm='Valgustõkked', u='tk', q=6)],
    fill=[dict(xr=7, p=800), dict(xr=9, p=2.15), dict(xr=11, p=12)],
    expect={'F7': 800, 'F9': 903, 'F11': 72, 'F12': 1775})

# 3) Nr / liidetud „Nimetus“ (B:C) / Ühik / Kogus / Ühiku hind / Kokku, indekseeritud värvid, vertikaalselt liidetud kood
wb = Workbook(); ws = wb.active; ws.title = 'Leht1'
ws['A1'] = 'KULULOEND'
for c, v in zip('ABDEFG', ['Nr', 'Nimetus', 'Ühik', 'Kogus', 'Ühiku hind', 'Kokku']): ws[f'{c}2'] = v
ws.merge_cells('B2:C2')
data = [(70401, 'Põrkepiire', 'N2W5', 'm', 320), (None, 'Põrkepiire sillal', 'H2W3', 'm', 56),
        (70405, 'Ankurdav mahaviik', '', 'tk', 4), (70500, 'Tähispost', 'kollane', 'tk', 23)]
for i, (a, b, c, d, e) in enumerate(data):
    r = 3 + i
    if a is not None: ws[f'A{r}'] = a
    ws[f'B{r}'] = b; ws[f'C{r}'] = c or None; ws[f'D{r}'] = d; ws[f'E{r}'] = e
ws.merge_cells('A3:A4')
ix = lambda n: PatternFill('solid', fgColor=Color(indexed=n))
fill_row(ws, 3, 'ABCDEFG', ix(13)); fill_row(ws, 4, 'BCDEFG', ix(13)); fill_row(ws, 5, 'ABCDEFG', ix(22)); fill_row(ws, 6, 'ABCDEFG', ix(43))
save(wb, 'v3_indexed_merged.xlsx')
EXP['v3_indexed_merged.xlsx'] = dict(sheet='Leht1', col=dict(art='A', nm='B', u='D', q='E', p='F', s='G'), rows=[
    dict(xr=3, art='70401', nm='Põrkepiire – N2W5', u='m', q=320),
    dict(xr=4, art='70401', nm='Põrkepiire sillal – H2W3', u='m', q=56),
    dict(xr=6, art='70500', nm='Tähispost – kollane', u='tk', q=23)],
    fill=[dict(xr=3, p=45), dict(xr=4, p=120), dict(xr=6, p=18)],
    expect={'G3': 14400, 'G4': 6720, 'G6': 414})

# 4) Mitu lehte: peidetud juhend, kollaseta leht, kaks kollaste ridadega lehte
wb = Workbook(); ws = wb.active; ws.title = 'Juhend'; ws.sheet_state = 'hidden'
HDR = ['Artikli nr', 'Nimetus', 'Mõõtühik', 'Maht', 'Ühikhind', 'Maksumus']
ws.append(HDR); ws.append([99999, 'Näidisrida', 'tk', 1]); fill_row(ws, 2, 'ABCDEF', YEL)
ws = wb.create_sheet('Üldkulud'); ws.append(HDR); ws.append([10201, 'Proovivõtt', 'kogusumma', 1])
ws = wb.create_sheet('LK'); ws.append(HDR)
ws.append([70901, 'Ajutine liikluskorraldus', 'kogusumma', 1, None, '=D2*E2']); ws.append([70902, 'Liiklusmärgid', 'tk', 8, None, '=D3*E3'])
fill_row(ws, 2, 'ABCDEF', YEL); fill_row(ws, 3, 'ABCDEF', YEL)
ws = wb.create_sheet('Piirded'); ws.append(HDR)
ws.append([70401, 'Põrkepiire', 'm', 100, None, '=D2*E2']); ws.append([70405, 'Mahaviik', 'tk', 2, None, '=D3*E3'])
fill_row(ws, 3, 'ABCDEF', YEL)
save(wb, 'v4_multisheet.xlsx')
EXP['v4_multisheet.xlsx'] = dict(sheet='LK', col=dict(art='A', nm='B', u='C', q='D', p='E', s='F'), rows=[
    dict(xr=2, art='70901', nm='Ajutine liikluskorraldus', u='kogusumma', q=1),
    dict(xr=3, art='70902', nm='Liiklusmärgid', u='tk', q=8),
    dict(sheet='Piirded', row=3, art='70405', nm='Mahaviik', u='tk', q=2)],
    fill=[dict(xr=2, p=1000), dict(xr=3, p=20), dict(sheet='Piirded', row=3, p=300)],
    expect={'LK!F2': 1000, 'LK!F3': 160, 'Piirded!E3': 300, 'Piirded!F3': 600, 'Piirded!E2': None})

# 5) Kaherealine päis (liidetud „Maksumus, EUR“ → Ühikuhind | Kokku), Jrk + Kood, peidetud rida ja veerg
wb = Workbook(); ws = wb.active; ws.title = 'Pakkumus'
ws['A1'] = 'Kulude loend'; ws['A2'] = 'Hange 318466'
for c, v in zip('ABCDEF', ['Jrk', 'Kood', 'Nimetus', 'Ühik', 'Kogus', 'Maksumus, EUR']): ws[f'{c}4'] = v
for c in 'ABCDE': ws.merge_cells(f'{c}4:{c}5')
ws.merge_cells('F4:G4'); ws['F5'] = 'Ühikuhind'; ws['G5'] = 'Kokku'; ws['H4'] = 'Sisemine märkus'
data = [(1, 70901, 'Ajutine liikluskorraldus', 'kogusumma', 1), (2, 70902, 'Ajutised märgid (peidetud)', 'tk', 10),
        (3, 70903, 'Ajutine teekate', 'm2', 150), (4, 30103, 'Kaevetööd', 'm3', 1218)]
for i, row in enumerate(data):
    r = 6 + i
    for c, v in zip('ABCDE', row): ws[f'{c}{r}'] = v
    ws[f'G{r}'] = f'=E{r}*F{r}'; ws[f'H{r}'] = 'x'
for r in (6, 7, 8): fill_row(ws, r, 'ABCDEFG', YEL)
ws.row_dimensions[7].hidden = True; ws.column_dimensions['H'].hidden = True
ws['F10'] = 'Kokku'; ws['G10'] = '=SUM(G6:G9)'
save(wb, 'v5_tworow_header.xlsx')
EXP['v5_tworow_header.xlsx'] = dict(sheet='Pakkumus', col=dict(art='B', nm='C', u='D', q='E', p='F', s='G'), rows=[
    dict(xr=6, art='70901', nm='Ajutine liikluskorraldus', u='kogusumma', q=1),
    dict(xr=8, art='70903', nm='Ajutine teekate', u='m2', q=150)],
    fill=[dict(xr=6, p=2500), dict(xr=8, p=9.9)],
    expect={'G6': 2500, 'G8': 1485, 'G10': 3985})

# 6) Jagatud valemid (t="shared") maksumuse veerus; kollased read algavad jagatud valemi peamisest lahtrist
wb = Workbook(); ws = wb.active; ws.title = 'KULULOEND'
ws.append(['Artikli nr', 'Makseartikli nimetus', 'Parameetrid', 'Mõõtühik', 'Maht', 'Ühikhind', 'Maksumus'])
data = [(70901, 'Ajutine liikluskorraldus', '', 'kogusumma', 1, None), (70102, 'Tekstiline juhatusmärk', '641', 'm2', 2, None),
        (70405, 'Ankurdav mahaviik', 'L=12m', 'tk', 4, None), (90305, 'Haljastustööd', '', 'kogusumma', 1, 5000), (90306, 'Muru', '', 'm2', 100, 3)]
for i, (a, b, c, d, e, f) in enumerate(data):
    r = 2 + i; ws.append([a, b, c or None, d, e, f, f'=E{r}*F{r}'])
for r in (2, 3, 4): fill_row(ws, r, 'ABCDEFG', YEL)
ws.append(['SUMMA KANTUD KOKKUVÕTTESSE', None, None, None, None, None, '=SUM(G2:G6)'])
def shared(fn, b):
    if fn != 'xl/worksheets/sheet1.xml': return None
    s = b.decode()
    s = s.replace('<f>E2*F2</f>', '<f t="shared" ref="G2:G6" si="0">E2*F2</f>')
    for r in range(3, 7): s = s.replace(f'<f>E{r}*F{r}</f>', '<f t="shared" si="0"/>')
    return s.encode()
save(wb, 'v6_shared_formulas.xlsx', shared)
EXP['v6_shared_formulas.xlsx'] = dict(sheet='KULULOEND', col=dict(art='A', nm='B', par='C', u='D', q='E', p='F', s='G'), rows=[
    dict(xr=2, art='70901', nm='Ajutine liikluskorraldus', u='kogusumma', q=1),
    dict(xr=3, art='70102', nm='Tekstiline juhatusmärk – 641', u='m2', q=2),
    dict(xr=4, art='70405', nm='Ankurdav mahaviik – L=12m', u='tk', q=4)],
    fill=[dict(xr=2, p=3000), dict(xr=3, p=150), dict(xr=4, text='ei paku')],
    expect={'G2': 3000, 'G3': 300, 'G5': 5000, 'G6': 300, 'G7': 8600})

# 7) Kollane on ainult hinnaveerg (täidetavad lahtrid), kogused tekstina komaga, kogus valemiga ilma vahemäluta
wb = Workbook(); ws = wb.active; ws.title = 'Hinnad'
ws.append(['Kood', 'Nimetus', 'Ühik', 'Kogus', 'Ühikhind', 'Summa'])
ws.append(['LK', 'Liikluskorraldus'])
data = [('LK-01', 'Ajutised liiklusmärgid', 'tk', '2,5'), ('LK-02', 'Ajutised piirded', 'jm', '1 218,50'),
        ('LK-03', 'Valvekaamera', 'kuu', '=2*3'), ('LK-04', 'Liiklusreguleerija', 'h', 160)]
for i, (a, b, c, d) in enumerate(data):
    r = 3 + i; ws.append([a, b, c, d, None, f'=D{r}*E{r}']); ws[f'E{r}'].fill = YEL
ws.append([None, 'Kokku', None, None, None, '=SUM(F3:F6)'])
save(wb, 'v7_pricecol_yellow.xlsx')
EXP['v7_pricecol_yellow.xlsx'] = dict(sheet='Hinnad', col=dict(art='A', nm='B', u='C', q='D', p='E', s='F'), rows=[
    dict(xr=3, art='LK-01', nm='Ajutised liiklusmärgid', u='tk', q=2.5),
    dict(xr=4, art='LK-02', nm='Ajutised piirded', u='jm', q=1218.5),
    dict(xr=5, art='LK-03', nm='Valvekaamera', u='kuu', q=6),
    dict(xr=6, art='LK-04', nm='Liiklusreguleerija', u='h', q=160)],
    fill=[dict(xr=3, p=10), dict(xr=4, p=2), dict(xr=5, p=100), dict(xr=6, p=30)],
    expect={'F3': 25, 'F4': 2437, 'F5': 600, 'F6': 4800, 'F7': 7862})

# 8) Kollaseta loend (nagu RPE enda pakkumise põhi, hinnad täidetud) → kululoendit pole
wb = Workbook(); ws = wb.active
ws.append(['Kood', 'Teenus / Toode / Kirjeldus', 'Mõõt', 'Kogus', 'Hind', 'Summa'])
ws.append([331, 'Liiklusmärk', '1SGP', 1, 84.5, '=D2*E2'])
save(wb, 'v8_no_yellow.xlsx')
EXP['v8_no_yellow.xlsx'] = None

# 9) x:-eesliitega SpreadsheetML (nt .NET OpenXML SDK / ERP eksport) + jagatud stringid rikasteksti ja tühja <si/>-ga
def prefixed(fn, b):
    if not fn.startswith('xl/') or not fn.endswith('.xml') or 'theme' in fn: return None
    s = b.decode()
    if 'spreadsheetml/2006/main"' not in s: return None
    s = s.replace('xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"', 'xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main"')
    s = re.sub(r'<(/?)([A-Za-z][\w]*)(?=[\s/>])', lambda m: f'<{m.group(1)}x:{m.group(2)}', s)
    if fn == 'xl/sharedStrings.xml':
        s = s.replace('<x:sst ', '<x:sst ').replace('<x:si><x:t>Ajutine liikluskorraldus</x:t></x:si>', '<x:si><x:r><x:t>Ajutine </x:t></x:r><x:r><x:rPr><x:b/></x:rPr><x:t>liikluskorraldus</x:t></x:r><x:rPh sb="0" eb="1"><x:t>XX</x:t></x:rPh></x:si>')
    return s.encode()
wb = Workbook(); ws = wb.active; ws.title = 'Export'
ws.append(['Artikli nr', 'Nimetus', 'Ühik', 'Kogus', 'Ühikhind', 'Summa'])
ws.append([70901, 'Ajutine liikluskorraldus', 'kogusumma', 1, None, '=D2*E2']); fill_row(ws, 2, 'ABCDEF', YEL)
ws.append([70902, 'Märgid', 'tk', 4, None, '=D3*E3']); fill_row(ws, 3, 'ABCDEF', YEL)
save(wb, 'v9_prefixed.xlsx', prefixed)
EXP['v9_prefixed.xlsx'] = dict(sheet='Export', col=dict(art='A', nm='B', u='C', q='D', p='E', s='F'), rows=[
    dict(xr=2, art='70901', nm='Ajutine liikluskorraldus', u='kogusumma', q=1),
    dict(xr=3, art='70902', nm='Märgid', u='tk', q=4)],
    fill=[dict(xr=2, p=700), dict(xr=3, p=25)],
    expect={'F2': 700, 'F3': 100})

# 10) Kaks hinnaveergu: tellija eelarve (täidetud) ja pakkuja oma (täita), ühik „Ü/M“
wb = Workbook(); ws = wb.active; ws.title = 'Eelarve'
ws.append(['Kood', 'Nimetus', 'Ü/M', 'Kogus', 'Eelarve ühikhind', 'Eelarve summa', 'Pakkuja ühikhind', 'Pakkuja summa'])
ws.append([70901, 'Ajutine liikluskorraldus', 'kompl', 1, 4000, '=D2*E2', None, '=D2*G2']); fill_row(ws, 2, 'ABCDEFGH', YEL)
ws.append([70902, 'Ajutised märgid', 'tk', 10, 30, '=D3*E3', None, '=D3*G3']); fill_row(ws, 3, 'ABCDEFGH', YEL)
ws.append([None, 'Kokku', None, None, None, '=SUM(F2:F3)', None, '=SUM(H2:H3)'])
save(wb, 'v10_two_price_cols.xlsx')
EXP['v10_two_price_cols.xlsx'] = dict(sheet='Eelarve', col=dict(art='A', nm='B', u='C', q='D', p='G', s='H'), rows=[
    dict(xr=2, art='70901', nm='Ajutine liikluskorraldus', u='kompl', q=1),
    dict(xr=3, art='70902', nm='Ajutised märgid', u='tk', q=10)],
    fill=[dict(xr=2, p=3500), dict(xr=3, p=25)],
    expect={'E2': 4000, 'G2': 3500, 'H2': 3500, 'H3': 250, 'H4': 3750, 'F4': 4300})

json.dump(EXP, open(os.path.join(D, 'expected.json'), 'w'), ensure_ascii=False, indent=1)
print('ok', len(EXP))
