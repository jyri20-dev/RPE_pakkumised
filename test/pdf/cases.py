from mkpdf import *
import math
import os
O=os.path.dirname(os.path.abspath(__file__))+'/'
# 1 baseline: 3 signs, plain
make_pdf([tj(100,100,'351')+tj(200,100,'158')+tj(300,100,'686a')], O+'01_base.pdf')
# 2 Form XObject with sign code (block), used 3 times via Do with cm
xo={'Blk':(tj(0,0,'158'),None,(-50,-50,50,50))}
make_pdf(['q 1 0 0 1 100 100 cm /Blk Do Q q 1 0 0 1 300 300 cm /Blk Do Q q 1 0 0 1 500 500 cm /Blk Do Q '+tj(700,100,'351')], O+'02_xobject.pdf', xobjects=xo)
# 3 rotated text: 90, 180, -45 via Tm
c=math.cos(math.radians(-45)); s=math.sin(math.radians(-45))
make_pdf([tm(0,1,-1,0,100,100,'351')+tm(-1,0,0,-1,300,300,'158')+tm(c,s,-s,c,500,500,'686a')+tm(1,0,0,1,700,100,'421')], O+'03_rotated.pdf')
# 3b rotation via cm instead of Tm
make_pdf(['q 0 1 -1 0 100 100 cm '+tj(0,0,'351')+'Q q -1 0 0 -1 300 300 cm '+tj(0,0,'158')+'Q '+tj(700,100,'421')], O+'03b_rot_cm.pdf')
# 4 char-by-char placement, font size 8, char advance ~4.45 (Helvetica digits 556)
def cbc(x,y,s,size=8,adv=None):
    adv=adv or size*0.556; return ''.join(tj(x+i*adv,y,ch,size) for i,ch in enumerate(s))
make_pdf([cbc(100,100,'351')+cbc(200,100,'158')+cbc(300,100,'537bk')+cbc(400,100,'686a')], O+'04_charbychar.pdf')
# 4b char-by-char with Td relative moves inside one BT (AutoCAD SHX-like)
make_pdf(['BT /F1 8 Tf 100 100 Td (3) Tj 4.448 0 Td (5) Tj 4.448 0 Td (1) Tj ET\n'+tj(300,100,'158')], O+'04b_cbc_td.pdf')
# 5 non-sign numbers at the same font size as codes
noise = [tj(100,400,'120'),tj(150,400,'350 m'),tj(220,400,'km 5,200'),tj(320,400,'PK 158+20'),tj(420,400,'2024-11-05'),tj(520,400,'SP2401'),tj(620,400,'Leht 1/3'),tj(700,400,'R=250'),tj(780,400,'300'),tj(830,400,'L=120 m'),tj(900,400,'12.04.2025')]
make_pdf([tj(100,100,'351')+tj(200,100,'158')+tj(300,100,'686a')+''.join(noise)], O+'05_noise.pdf')
# 5b noise numbers with NO known codes at all (size filter ref=0)
make_pdf([tj(100,100,'999')+tj(200,100,'120')+tj(300,100,'350')+tj(400,100,'215')+tj(500,100,'251',size=20)], O+'05b_noknown.pdf')
# 6 legend table repeating every code + title block far away (bottom right) + legend at left
legend = tj(30,780,'TINGMÄRGID',10)+''.join(tj(40,760-i*15,c,8)+tj(70,760-i*15,'kirjeldus',8) for i,c in enumerate(['351','158','686a','421','684']))
title = tj(1000,40,'Projekteeritud',6)+tj(1000,30,'Joonise nr SP-01',6)+tj(1100,30,'Kuupäev 11.2026',6)
make_pdf([legend+title+tj(500,400,'351')+tj(600,400,'158')+tj(700,400,'158')], O+'06_legend.pdf')
# 6b legend word near map + title block -> giant box swallows map
make_pdf([tj(30,800,'Tingmärgid',10)+tj(40,780,'351')+tj(1100,30,'Koostas',6)+tj(500,400,'351')+tj(600,400,'158')+tj(700,200,'158')], O+'06b_legend_box.pdf')
# 6c legend in a Form XObject placed at left, map codes direct
# 7 multi-page
make_pdf([tj(100,100,'351')+tj(200,100,'158'), tj(100,100,'351')+tj(300,100,'686a'), tj(100,100,'421')], O+'07_multipage.pdf')
# 8 suffixes
make_pdf([tj(100,100,'351k')+tj(200,100,'537bk')+tj(300,100,'686a')+tj(400,100,'351s')+tj(500,100,'537ak')+tj(600,100,'111v')], O+'08_suffix.pdf')
# 9 stacked notation
make_pdf([tj(100,100,'2x 158')+tj(200,100,'2x158')+tj(300,100,'158 (2tk)')+tj(400,100,'351+158')+tj(500,100,'158/351')], O+'09_stacked.pdf')
# 10 split across TJ elements (kerning) and across two Tj
make_pdf(['BT /F1 8 Tf 100 100 Td [(3) -20 (51)] TJ ET\n'+'BT /F1 8 Tf 200 100 Td (15) Tj (8) Tj ET\n'+'BT /F1 8 Tf 300 100 Td [(686) 10 (a)] TJ ET\n'], O+'10_split.pdf')
# 10b two codes in one TJ separated by big kerning (should be 2 codes)
make_pdf(['BT /F1 8 Tf 100 100 Td [(351) -3000 (158)] TJ ET\n'+'BT /F1 8 Tf 300 100 Td (351) Tj 40 0 Td (158) Tj ET\n'], O+'10b_kern.pdf')
# 11 Tz horizontal scaling 50% and 200%, Tc char spacing
make_pdf([tj(100,100,'351',extra='50 Tz')+tj(200,100,'158',extra='200 Tz')+tj(350,100,'686a',extra='3 Tc')+tj(500,100,'421',extra='100 Tz 0 Tc')], O+'11_tz.pdf')
# 12 CID font (2-byte Identity-H)
make_pdf(['BT /F2 8 Tf 100 100 Td %s Tj ET\nBT /F2 8 Tf 200 100 Td %s Tj ET\nBT /F2 8 Tf 300 100 Td %s Tj ET\n' % (cid('351'),cid('158'),cid('686a'))], O+'12_cid.pdf')
# 13 Type3 font (FontMatrix 0.001) size 1 with Tm scale 8 (common in CAD exports)
make_pdf(['BT /F3 1 Tf 8 0 0 8 100 100 Tm (351) Tj ET\nBT /F3 1 Tf 8 0 0 8 200 100 Tm (158) Tj ET\n'], O+'13_type3.pdf')
# 13b font size 1 with Tm scaling, char-by-char (DWG TrueView style)
make_pdf([''.join('BT /F1 1 Tf 8 0 0 8 %g 100 Tm (%s) Tj ET\n' % (100+i*4.448,ch) for i,ch in enumerate('351'))+''.join('BT /F1 1 Tf 8 0 0 8 %g 100 Tm (%s) Tj ET\n' % (200+i*4.448,ch) for i,ch in enumerate('158'))], O+'13b_tm_scaled_cbc.pdf')
# 14 page /Rotate 90 and MediaBox offset
make_pdf([tj(100,100,'351')+tj(200,100,'158')], O+'14_rotate.pdf', rotate=90, mediabox=(-500,-300,690,542))
# 15 XObject with /Matrix and nested XObject
make_pdf(['q 1 0 0 1 100 100 cm /Outer Do Q'], O+'15_nested_xobj.pdf', xobjects={'Outer':('/Inner Do '+tj(0,50,'351'),(2,0,0,2,10,10),(-100,-100,100,100))}, nested_xobj={'Inner':(tj(0,0,'158'),None,(-50,-50,50,50))})
# 16 mirrored text
make_pdf([tm(-1,0,0,1,100,100,'351')+tm(1,0,0,-1,300,100,'158')], O+'16_mirror.pdf')
# 17 cm inside BT (illegal-ish but seen) and q/Q around text
make_pdf(['q 2 0 0 2 0 0 cm BT /F1 4 Tf 50 50 Td (351) Tj ET Q BT /F1 8 Tf 200 100 Td (158) Tj ET\n'], O+'17_cm_scale.pdf')
# 18 TL/T*/' operators: multi-line labels
make_pdf(["BT /F1 8 Tf 10 TL 100 100 Td (351) Tj T* (158) Tj (686a) ' ET\n"], O+'18_tstar.pdf')
# 19 code with leading/trailing text in same run: "351 30" , "M:351", "351."
make_pdf([tj(100,100,'351 30')+tj(200,100,'351.')+tj(300,100,'M 351')+tj(400,100,'(351)')], O+'19_attached.pdf')
# 20 group 7 sign
make_pdf([tj(100,100,'711')+tj(200,100,'721')+tj(300,100,'351')], O+'20_group7.pdf')
# 21 Ts rise / Tw word spacing
make_pdf([tj(100,100,'351',extra='3 Ts')+tj(200,100,'15 8',extra='-2.2 Tw')], O+'21_ts_tw.pdf')
# 22 uncompressed
make_pdf([tj(100,100,'351')], O+'22_uncompressed.pdf', compress=False)
