# RPE Pakkumised

RPE Liikluskorraldus OÜ hinnapakkumiste koostaja. Rakendus töötab Synology NAS-is ja seda kasutatakse brauseris.

## Mida see teeb

1. **Uus pakkumine päringust.** Kleebi Outlookist kogu kirjavahetus ja lisa manused. Rakendus leiab neist:
   - hanke numbri, objekti, kliendi, kontaktisiku, e-posti, tellija ja pakkumise tähtaja;
   - ehitusaja ja sulgemise kestuse (uuem kiri on täpsem kui vanem);
   - sobiva lahenduse (sulgemine ja ümbersõit, foorid, eesõigusmärgid või töömaa tähistus);
   - liikluskorralduse kohta käivad olulised laused ja lingid.

   Kui ühes kirjavahetuses on mitu hanget, tehakse igaühe jaoks eraldi pakkumine.
2. **Kliendi kululoend (.xlsx).** Kollasega märgitud read loetakse pakkumise ridadeks. Hiljem saad sama faili alla laadida nii, et ühikhinnad ja maksumused on sisse kirjutatud.
3. **Word (.docx), PDF ja .txt** loetakse tekstina. Neist leitakse näiteks sulgemise kestus, ümbersõidu pikkus ja teed, jalakäijate ja ühistranspordi nõuded ning liikluskorralduse peatükk. Joonist (DWG) ja skaneeritud PDF-i ei loeta.
4. **Küsimused kliendile.** Küsimused koostatakse puuduva info ja vastuolude põhjal. Näiteks kui kululoendis on tähiseid 23 tk ja projektis 21 tk, tehakse selle kohta küsimus. Küsimuste kirja saab Outlooki kleepida.
5. **Logi.** Iga analüüs salvestatakse: näha on etapid, loetud failid, leitud ja puuduv info ning vead. „Kopeeri logi“ annab teksti, mida saab edasi saata. Logi lehel on ka serveri logi.
6. **Tehisaru (valikuline).** Kui lisad seadetes Anthropic API võtme, loeb Claude kirja ja kõik manused läbi (PDF-id saadetakse otse). Seejärel täidab ta väljad, soovitab vahendid ja koostab küsimused. Võti on ainult NAS-is. Kui tehisaru analüüs ebaõnnestub, kasutatakse reegleid.
7. **Arvutus.** Rea 70901 summa koosneb vahendite rendist (kogus × kuud × kuuhind), paigaldusest, demontaažist, hooldustest, sõiduajast, transpordist (km), LK-projektist, kooskõlastusest, infotahvlitest ja juurdehindlusest.
8. **Väljund:**
   - kaaskiri kopeeritakse Outlooki koos tabeliga, avaneb e-kirjana või prinditakse PDF-iks;
   - kliendi kululoend tuleb tagasi täidetud kujul;
   - kululoendi saab alla laadida ka CSV-na.
9. **Pakkumiste nimekiri** staatustega mustand, saadetud, võidetud ja kaotatud. Seal on otsing ja koopia tegemine.
10. **Hinnakiri ja seaded** on ühised kõigile pakkumistele. Rakendusele saab panna ka parooli.

11. **Märgiloendaja** (leht „Märgid“). Lae üles liikluskorralduse skeem (vektor-PDF): rakendus loeb joonise tekstikihist iga märgi juures oleva tähise (351, 158, 686a …), loendab need kokku ja annab tabeli (märk, nimetus, rühm, kogus, info), mida saab muuta ja Excelina alla laadida. Legend ja tiitliplokk jäetakse välja. Märki, mille juures tähist pole, ja ühe tähise all virnastatud märke ei saa eristada – kontrolli arvud skeemi vastu. Pööratud lehed (tiitliplokk ja legend 90°) on toetatud, lisatahvlid (8xx) loetakse, kiiruspiirangu number (nt 351 30 km/h) võetakse märgi juurest. Programm hindab ka märgikohtade (postide) arvu – lähestikku olevad tähised on üks koht – ja saab sellega täita hinnapakkumise lisaread. Tundmatule tähisele tabelis antud nimi jääb kataloogi meelde. **Täpseim viis** on AutoCADi plokkide loend: käsk `DATAEXTRACTION` → ainult plokid → omadused Name, Count ja atribuudid (TÄHIS, MÕÕT, KIIRUS) → väljund .csv või .xlsx → lae see märgiloendajasse. Tähis võetakse atribuudist või ploki nimest (nt „LM_351“); ülejäänud plokid seod ühe korra tähisega või märgid „-“ (pole märk) ja seos jääb meelde. Märkide nimesid saab täiendada ka failiga `margikataloog.json` andmekaustas: `[{"kood":"351","nimi":"Kiiruspiirang","info":"…"}]`.

12. **Märkide hinnapakkumine.** Märgiloendaja tabelist saab koostada hinnapakkumise RPE Exceli põhjal: logo, rekvisiidid ja kokkuvõte jäävad alles, märgiread ja lisaread (kujundus, klamber, post, vundament, paigaldus, transport) täidetakse ja vajadusel lisatakse ridu. Iga märgi hind, mõõt ja materjal jäävad meelde. Põhja saab vahetada lehel Seaded.
13. **Pakkumiste kustutamine.** Nimekirjas saab märkida mitu pakkumist ja need kustutada. Kustutatud pakkumised leiad filtrist „Kustutatud“ ja saad need taastada.

14. **Kasutajad.** Esimesel avamisel luuakse admin. Admin lisab menüüs **Kasutajad** teisi kasutajaid (admin või tavakasutaja), muudab rolli, lülitab kasutaja välja, kustutab, määrab parooli või saadab kutse/taastamislingi e-postiga. Tavakasutaja teeb pakkumisi ja kasutab märgiloendajat; seadeid, kasutajaid ja hinnakirja muuta ei saa. Iga pakkumise juures on koostaja nimi. DSM-i peamenüüs on adminidele eraldi otsetee **RPE Pakkumised – kasutajad**.
15. **Parooli taastamine.** Sisselogimisel „Unustasid parooli?“ saadab e-postiga lingi (kehtib 2 tundi). E-posti saatmiseks seadista **Seaded → E-post** SMTP server (nt smtp.zone.eu 465 SSL või smtp.office365.com 587 STARTTLS) ja vajuta „Saada testkiri“.

Kõik, mida rakendus leiab, tuleb üle vaadata. Lugemine on reeglipõhine; tehisaru kasutatakse ainult siis, kui see on seadetes sisse lülitatud.

## Paigaldamine Synology NAS-i (SPK)

1. **Package Center → Node.js v20**: paigalda, kui see puudub.
2. Laadi alla `RPEPakkumised-*.spk`. Selle leiad GitHubi **Actions → SPK pakett → Artifacts** alt või **Releases** alt. Paketi saad ehitada ka ise käsuga `sh build-spk.sh`.
3. **Package Center → Manual Install (Käsitsi paigaldamine)** → vali .spk fail. Kinnita hoiatus kolmanda osapoole paketi kohta.
4. Ava `http://<NAS-i-IP>:8573` või DSM-i peamenüüst **RPE Pakkumised**.
5. Ava **Seaded** ja määra parool. Seejärel täida **Hinnakiri**.

Andmed asuvad kaustas `/var/packages/RPEPakkumised/var/data`. Need säilivad uuendamisel. Varukoopia saad alla laadida lehelt **Seaded → Varukoopia**.

Port valitakse paigaldusviisardis: viisard näitab NAS-i vabu porte ja pordi saab ka ise sisestada. Hiljem saab porti muuta lehel **Seaded → Port** ilma taaskäivituseta. Teine võimalus on kirjutada number faili `/var/packages/RPEPakkumised/var/port` ja paketi taaskäivitada.

## Varuvariant: Container Manager (Docker)

```
docker compose up -d --build
```

## Arendus

```
node server.js          # http://localhost:8573, andmed ./data
node test/run.js        # e-kirja, märgiloendaja ja Exceli testid
node test/users.js      # kasutajad, sisselogimine, parooli taastamine (võlts-SMTP)
node test/office.js     # kululoendi (xlsx) lugemine/täitmine, docx ja pdf tekst (soffice olemasolul ka valemite kontroll)
node test/parse.js      # päringu lahtilugemise täpsus kuldstandardi vastu (-v erinevused, --update uus piir)
node test/offer.js      # pakkumise arvutus ja kaaskiri
sh build-spk.sh         # dist/RPEPakkumised-<versioon>.spk
```

Rakendusel pole väliseid sõltuvusi, vaja on ainult Node.js 18 või uuemat.
