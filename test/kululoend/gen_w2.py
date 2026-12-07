# Kululoendi nõrkade kohtade sünteetilised juhtumid (openpyxl), lisatakse expected.json-isse gen.py juhtumite kõrvale.
# Käivita: python3 test/kululoend/gen_w2.py  → v11…v15 *.xlsx ja expected.json (olemasolevad kirjed jäävad alles).
#  v11 kollane tingimusvormingu valemiga (expression, $H2="LK"), punane reegel ei loe
#  v12 kollane tingimusvorminguga tühjal hinnalahtril (containsBlanks) → hinnalahtri režiim
#  v13 kaks koguse veergu: projekti maht ja pakkuja kogus → pakkuja oma; tühi pakkuja kogus → projekti maht
#  v14 kaks võrdset koguse veergu (Kogus, Maht) → esimene + märkus
#  v15 kollased read ilma koodi ja koguseta: hinnalahter/summavalem → rida; kollane peatüki pealkiri jääb pealkirjaks
import json, os
from openpyxl import Workbook
from openpyxl.styles import PatternFill
from openpyxl.formatting.rule import FormulaRule, CellIsRule, Rule
from openpyxl.styles.differential import DifferentialStyle

D = os.path.dirname(os.path.abspath(__file__))
EXP = json.load(open(os.path.join(D, 'expected.json')))
YEL = PatternFill('solid', fgColor='FFFF00')
CF_YEL = PatternFill(start_color='FFFF00', end_color='FFFF00', fill_type='solid', bgColor='FFFF00')
CF_RED = PatternFill(start_color='FFC7CE', end_color='FFC7CE', fill_type='solid', bgColor='FFC7CE')


def fill_row(ws, r, cols, fill):
    for c in cols:
        ws[f'{c}{r}'].fill = fill


def save(wb, name):
    wb.save(os.path.join(D, name))


# 11) tingimusvorming: valem $H="LK" värvib read A:F kollaseks; punane reegel (kogus > 100) ei tähenda midagi
wb = Workbook(); ws = wb.active; ws.title = 'Kululoend'
ws.append(['Kood', 'Nimetus', 'Ühik', 'Kogus', 'Ühikhind', 'Summa', None, 'Osa'])
data = [(10201, 'Proovivõtt', 'kogusumma', 1, ''), (70901, 'Ajutine liikluskorraldus', 'kogusumma', 1, 'LK'),
        (70902, 'Ajutised liiklusmärgid', 'tk', 14, 'LK'), (70401, 'Põrkepiire', 'm', 320, 'PP'), (70500, 'Tähispost', 'tk', 23, 'LK')]
for i, (a, b, c, d, h) in enumerate(data):
    r = 2 + i; ws.append([a, b, c, d, None, f'=D{r}*E{r}', None, h or None])
ws.conditional_formatting.add('A2:F6', FormulaRule(formula=['$H2="LK"'], fill=CF_YEL))
ws.conditional_formatting.add('D2:D6', CellIsRule(operator='greaterThan', formula=['100'], fill=CF_RED))
save(wb, 'v11_cond_expr.xlsx')
EXP['v11_cond_expr.xlsx'] = dict(sheet='Kululoend', col=dict(art='A', nm='B', u='C', q='D', p='E', s='F'), rows=[
    dict(xr=3, art='70901', nm='Ajutine liikluskorraldus', u='kogusumma', q=1),
    dict(xr=4, art='70902', nm='Ajutised liiklusmärgid', u='tk', q=14),
    dict(xr=6, art='70500', nm='Tähispost', u='tk', q=23)],
    fill=[dict(xr=3, p=2500), dict(xr=4, p=12), dict(xr=6, p=20)],
    expect={'E3': 2500, 'F3': 2500, 'F4': 168, 'F6': 460, 'E5': None})

# 12) tingimusvorming: tühi hinnalahter kollane (containsBlanks), täidetud hinnaga read mitte
wb = Workbook(); ws = wb.active; ws.title = 'Hinnad'
ws.append(['Pos', 'Nimetus', 'Ühik', 'Kogus', 'Ühikhind', 'Summa'])
data = [('1.1', 'Mullatööd', 'm3', 400, 12.5), ('7.1', 'Ajutine liikluskorraldus', 'kompl', 1, None), ('7.2', 'Liiklusreguleerija', 'h', 40, None), ('8.1', 'Haljastus', 'm2', 120, 4)]
for i, (a, b, c, d, e) in enumerate(data):
    r = 2 + i; ws.append([a, b, c, d, e, f'=D{r}*E{r}'])
ws.conditional_formatting.add('E2:E5', Rule(type='containsBlanks', formula=['LEN(TRIM(E2))=0'], dxf=DifferentialStyle(fill=CF_YEL)))
save(wb, 'v12_cond_blanks.xlsx')
EXP['v12_cond_blanks.xlsx'] = dict(sheet='Hinnad', col=dict(art='A', nm='B', u='C', q='D', p='E', s='F'), rows=[
    dict(xr=3, art='7.1', nm='Ajutine liikluskorraldus', u='kompl', q=1),
    dict(xr=4, art='7.2', nm='Liiklusreguleerija', u='h', q=40)],
    fill=[dict(xr=3, p=3000), dict(xr=4, p=32)],
    expect={'F3': 3000, 'F4': 1280, 'F2': 5000})

# 13) projekti maht ja pakkuja kogus: pakkuja oma; kui see on tühi, projekti maht
wb = Workbook(); ws = wb.active; ws.title = 'KL'
ws.append(['Kood', 'Nimetus', 'Ühik', 'Projekti maht', 'Pakkuja kogus', 'Ühikhind', 'Summa'])
ws.append([70901, 'Ajutine liikluskorraldus', 'kompl', 1, 1, None, '=E2*F2'])
ws.append([70902, 'Ajutised märgid', 'tk', 20, 24, None, '=E3*F3'])
ws.append([70903, 'Vilkurid', 'tk', 8, None, None, '=E4*F4'])
for r in (2, 3, 4): fill_row(ws, r, 'ABCDEFG', YEL)
save(wb, 'v13_two_qty_bidder.xlsx')
EXP['v13_two_qty_bidder.xlsx'] = dict(sheet='KL', col=dict(art='A', nm='B', u='C', q='E', p='F', s='G'), rows=[
    dict(xr=2, art='70901', nm='Ajutine liikluskorraldus', u='kompl', q=1),
    dict(xr=3, art='70902', nm='Ajutised märgid', u='tk', q=24),
    dict(xr=4, art='70903', nm='Vilkurid', u='tk', q=8)],
    fill=[dict(xr=2, p=1800), dict(xr=3, p=10)],
    expect={'F2': 1800, 'G2': 1800, 'G3': 240})

# 14) kaks võrdset koguse veergu → esimene, märkus kahtluse kohta
wb = Workbook(); ws = wb.active; ws.title = 'KL'
ws.append(['Kood', 'Nimetus', 'Ühik', 'Kogus', 'Maht', 'Hind', 'Summa'])
ws.append([70901, 'Ajutine liikluskorraldus', 'kompl', 1, 1, None, '=D2*F2'])
ws.append([70902, 'Tõkkepiirded', 'tk', 12, 10, None, '=D3*F3'])
for r in (2, 3): fill_row(ws, r, 'ABCDEFG', YEL)
save(wb, 'v14_two_qty_ambig.xlsx')
EXP['v14_two_qty_ambig.xlsx'] = dict(sheet='KL', col=dict(art='A', nm='B', u='C', q='D', p='F', s='G'), rows=[
    dict(xr=2, art='70901', nm='Ajutine liikluskorraldus', u='kompl', q=1),
    dict(xr=3, art='70902', nm='Tõkkepiirded', u='tk', q=12)],
    fill=[dict(xr=2, p=900), dict(xr=3, p=7)],
    expect={'G2': 900, 'G3': 84})

# 15) kollased read ilma koodi/koguseta: kollane hinnalahter → rida; oma rea summavalem → rida; kollane pealkiri (liidetud) → peatükk
wb = Workbook(); ws = wb.active; ws.title = 'Kululoend'
ws.append(['Kood', 'Nimetus', 'Ühik', 'Kogus', 'Ühikhind', 'Summa'])
ws['A2'] = 'LIIKLUSKORRALDUS'; ws.merge_cells('A2:F2'); fill_row(ws, 2, 'ABCDEF', YEL)
ws.append([None, 'Liikluskorraldusprojekti koostamine ja kooskõlastamine', None, None, None, None])
ws.append([None, 'Ajutise liikluskorralduse vahendid ja hooldus', None, None, None, '=E4*1'])
ws.append([70902, 'Ajutised märgid', 'tk', 6, None, '=D5*E5'])
ws.append([None, 'Märkus: hinnad km-ta', None, None, None, None])
for r in (3, 4, 5): fill_row(ws, r, 'ABCDEF', YEL)
save(wb, 'v15_yellow_no_code.xlsx')
EXP['v15_yellow_no_code.xlsx'] = dict(sheet='Kululoend', col=dict(art='A', nm='B', u='C', q='D', p='E', s='F'), rows=[
    dict(xr=3, art='', nm='Liikluskorraldusprojekti koostamine ja kooskõlastamine', u='', q=1, sec='LIIKLUSKORRALDUS'),
    dict(xr=4, art='', nm='Ajutise liikluskorralduse vahendid ja hooldus', u='', q=1, sec='LIIKLUSKORRALDUS'),
    dict(xr=5, art='70902', nm='Ajutised märgid', u='tk', q=6, sec='LIIKLUSKORRALDUS')],
    fill=[dict(xr=3, p=600), dict(xr=4, p=2400), dict(xr=5, p=9)],
    expect={'E3': 600, 'F4': 2400, 'F5': 54})

json.dump(EXP, open(os.path.join(D, 'expected.json'), 'w'), ensure_ascii=False, indent=1)
print('ok', len(EXP))
