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
3. **Eritingimused (.docx) ja .txt** loetakse tekstina, näiteks sulgemise kestuse ja ümbersõidu pikkuse leidmiseks. PDF-ist kopeeri vajalik lõik eraldi tekstikasti.
4. **Arvutus.** Rea 70901 summa koosneb vahendite rendist (kogus × kuud × kuuhind), paigaldusest, demontaažist, hooldustest, sõiduajast, transpordist (km), LK-projektist, kooskõlastusest, infotahvlitest ja juurdehindlusest.
5. **Väljund:**
   - kaaskiri kopeeritakse Outlooki koos tabeliga, avaneb e-kirjana või prinditakse PDF-iks;
   - kliendi kululoend tuleb tagasi täidetud kujul;
   - kululoendi saab alla laadida ka CSV-na.
6. **Pakkumiste nimekiri** staatustega mustand, saadetud, võidetud ja kaotatud. Seal on otsing ja koopia tegemine.
7. **Hinnakiri ja seaded** on ühised kõigile pakkumistele. Rakendusele saab panna ka parooli.

Kõik, mida rakendus leiab, tuleb üle vaadata. Lugemine on reeglipõhine, mitte tehisintellekt.

## Paigaldamine Synology NAS-i (SPK)

1. **Package Center → Node.js v20**: paigalda, kui see puudub.
2. Laadi alla `RPEPakkumised-*.spk`. Selle leiad GitHubi **Actions → SPK pakett → Artifacts** alt või **Releases** alt. Paketi saad ehitada ka ise käsuga `sh build-spk.sh`.
3. **Package Center → Manual Install (Käsitsi paigaldamine)** → vali .spk fail. Kinnita hoiatus kolmanda osapoole paketi kohta.
4. Ava `http://<NAS-i-IP>:8573` või DSM-i peamenüüst **RPE Pakkumised**.
5. Ava **Seaded** ja määra parool. Seejärel täida **Hinnakiri**.

Andmed asuvad kaustas `/var/packages/RPEPakkumised/var/data`. Need säilivad uuendamisel. Varukoopia saad alla laadida lehelt **Seaded → Varukoopia**.

Pordi muutmiseks kirjuta uus number faili `/var/packages/RPEPakkumised/var/port` ja taaskäivita pakett.

## Varuvariant: Container Manager (Docker)

```
docker compose up -d --build
```

## Arendus

```
node server.js          # http://localhost:8573, andmed ./data
node test/run.js        # e-kirja lahtilugemise test
sh build-spk.sh         # dist/RPEPakkumised-<versioon>.spk
```

Rakendusel pole väliseid sõltuvusi, vaja on ainult Node.js 18 või uuemat.
